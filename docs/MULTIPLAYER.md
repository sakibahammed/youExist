# Online Battle Royale: how to build it here

A public, anonymous battle royale on top of the game we already have. People open the link, type a **7-character name**, and are dropped into a match of up to 30 swimmers. Nothing about them is saved.

This doc says what to build, in what order, and what to watch out for. It matches the architecture rules in `SPEC.md` (section 5 and Phase 2), so none of it needs a rewrite of the game.

---

## 1. What the player sees

1. Open the link. One screen: a name box, a **PLAY** button.
2. Type exactly 7 characters (letters and digits). The button lights up when the name is valid.
3. A short lobby: "Finding swimmers... 12/30". It starts when the room is full or after **15 seconds**; bots fill the empty slots.
4. 3-2-1, then the same race and egg brawl as solo play.
5. Result card with the winner and your placing. **Play again** puts you in the next lobby. Close the tab and you are gone, with no trace.

No sign-up, no email, no password, no profile.

## 2. Ground rules

| Rule | What it means in practice |
|---|---|
| No accounts | A player is a name for the length of one match. There is no login and no player id that survives the match. |
| No data saved | The server has **no database**. Rooms live in memory and disappear when the match ends. No replays, no stats, no leaderboards, no name history. |
| Server decides | Clients send inputs only. The server runs the real simulation and is the only source of truth for positions, hits, damage and winners. |
| Same game as solo | Online uses the same `step()` from `packages/shared` as the solo mode. Every feature works in both. |

## 3. Architecture

```
 Phone / browser                          Game server (Node + Colyseus)
 +--------------------------+             +--------------------------------+
 | MatchScene (unchanged)   |             | Room "battle"                  |
 |   talks to               |             |   MatchState (shared/createMatch)
 | MatchConnection  <-------+--- WS -----+-> every 1/30 s: step(state, inputs)
 |   NetworkMatch           | inputs  ->  |   bots fill empty slots        |
 |   (interpolates, predicts)| <- snapshots|   validates every message     |
 +--------------------------+  15-20 Hz   |   rate limits, name rules      |
                                           +--------------------------------+
                                                no database, no disk writes
```

Why this is cheap to build: the code already has the seams.

- `packages/shared` is pure simulation: it imports nothing from Phaser, Colyseus or the DOM (enforced by `architecture.test.ts`), uses a seeded RNG only, and runs at a fixed 30 Hz.
- `MatchConnection` (in `packages/client/src/match/LocalMatch.ts`) is the interface the game scene talks to. Solo uses `LocalMatch`. Online will use a new `NetworkMatch` with the same shape, so the scene never knows which one it has.
- `createMatch(seed, { humanIds })` already supports several human swimmers. Everyone not in `humanIds` is a bot.
- `sanitizeInput()` already cleans untrusted input (NaN angles, out-of-range throttle, bad emotes).

### What gets added

```
packages/server/            new: Colyseus room
  src/index.ts              starts the server
  src/BattleRoom.ts         the room: join, tick, snapshot, finish
  src/names.ts              7-char name rules and profanity check
packages/client/src/
  match/NetworkMatch.ts     new: implements MatchConnection over WebSocket
  scenes/MenuScene.ts       new: name entry + PLAY
packages/shared/src/
  protocol.ts               new: message types shared by client and server
```

`shared` stays free of Colyseus. Message types are plain TypeScript, so both sides import them.

## 4. The 7-character name

**Rule:** exactly 7 characters, `A-Z a-z 0-9`. No spaces, symbols, emoji or other scripts.

Why so strict: no accounts means nobody to hold responsible, and free text is where abuse lives. A tiny alphabet is easy to validate and hard to abuse.

Validate on **both** sides. The client check is for friendliness; the server check is the real one.

```ts
const NAME = /^[A-Za-z0-9]{7}$/;
```

Server-side checks, in order:

1. Matches `NAME`. Otherwise reject with a clear message.
2. **Profanity and slurs.** Compare a lowercased, leet-normalised copy (`0->o`, `1->i`, `3->e`, `4->a`, `5->s`, `7->t`) against a blocklist, also checking substrings across the 7 characters. Keep the list in `names.ts`.
3. **Impersonation.** Reject names equal to the bot names (`BOT_NAMES` in `shared/src/bots/names.ts`) or to reserved words (`SYSTEM`, `ADMIN`, and so on), so a human cannot pose as a bot or staff.
4. **Unique in the room.** If taken, reject so the player can pick another. Compare case-insensitively.

A rejected name never creates a seat. The player is told why and can retry.

> Limitation: a blocklist is never perfect. See "Risks" below for the plan when something slips through.

## 5. Match flow (server)

1. **Lobby.** A player joins with `{ name }`. The room validates it, assigns the next free swimmer id, and tells everyone the roster.
2. **Fill.** The room starts when it has 30 humans, or **15 s** after the first player joined. Empty slots become bots.
3. **Create the match.**
   ```ts
   const seed = serverRandomSeed();           // the server picks it
   const state = createMatch(seed, { humanIds, bots: 'ai' });
   ```
   The seed comes from the server so no client can choose a friendly track.
4. **Countdown**, then tick.
5. **Tick loop** (30 Hz, a fixed timestep like the client uses):
   - collect the latest sanitized input for each human (`sanitizeInput`);
   - `step(state, inputs, SIM_DT)`;
   - every 2nd tick (15 Hz) broadcast a snapshot; broadcast events (hits, pickups, knockouts) as they happen.
6. **Finish.** On the win event, send the result card data, hold the room for a few seconds, then **dispose it**. Nothing is written anywhere.

If a player closes the tab mid-match, their swimmer is handed to a bot (spec milestone 2.5). The name stays on screen for that match, then disappears with the room.

## 6. Messages

Keep them small and typed (`shared/src/protocol.ts`).

**Client to server**

| Message | Fields | Notes |
|---|---|---|
| `join` | `name` | Sent once, in the join options. |
| `input` | `seq, angle, throttle, dash, useItem, emote` | The existing `PlayerInput` shape. Sent about 30 times a second. |
| `rematch` | none | Ask for the next lobby. |

**Server to client**

| Message | Purpose |
|---|---|
| `roster` | Names and swimmer ids, sent when the lobby changes and at match start. |
| `start` | `seed`, `humanIds`, countdown time. The client builds its local picture from the same seed. |
| `snapshot` | Swimmer poses and key state, cells, tide, egg, plus `lastSeq` (the last input the server applied for this player). |
| `event` | The existing `MatchEvent`s, so the client can play effects. |
| `end` | Winner, placings, reason. |

Send **positions and a few flags**, not whole objects. Round values (positions to 0.1, angles to 0.01) to keep a 30-player snapshot small enough for mobile data.

## 7. Client side: `NetworkMatch`

Implements the existing `MatchConnection` interface, so `MatchScene` does not change:

- `setInput(draft)`: stamp it with the next `seq`, send it, and remember it for prediction.
- `update(frameSeconds)`: advance the render clock and return the interpolation `alpha`.
- `pose(id, alpha, out)`: blend between snapshots.
- `drainEvents()`: hand over the events the server sent.

Two techniques make it feel right:

1. **Interpolation for other swimmers.** Render them about **100 ms in the past**, blended between the two nearest snapshots. They move smoothly even though snapshots arrive at 15 Hz.
2. **Prediction for your own swimmer.** Apply your input immediately with the shared movement code. When a snapshot arrives with `lastSeq`, replay any inputs the server has not yet confirmed on top of the server position. If the server disagrees, ease toward its answer instead of snapping.

**Predict only movement, dash and item use.** Bumps, damage, egg hits and knockouts are decided by the server. The client may start the hit effect early and correct itself (spec note).

## 8. Anti-cheat without accounts

You cannot ban accounts that do not exist, so the design must make cheating **useless** instead of punishable:

- Clients never send positions, damage or results. Only inputs.
- `sanitizeInput` on every message. Drop anything malformed.
- **Rate limit** per connection (for example 60 messages/s). Disconnect repeat offenders.
- Movement speed is capped by the sim itself, so a modified client cannot go faster than the rules allow.
- The server picks the seed, so tracks cannot be chosen.
- Per-IP limits on **joins**, held **in memory only** and cleared on a timer, so one script cannot fill every room. Do not log IP addresses.

## 9. "No data saved": what that covers

| Item | Where it lives | When it goes away |
|---|---|---|
| Player name | Room memory | When the room is disposed after the match |
| Inputs, positions, results | Room memory | Same |
| Join rate counters | Server memory | Rolling window, minutes |
| Replays / stats / leaderboards | Not built | n/a |
| Server logs | Counts and errors only; **no names, no IPs** | Normal log rotation |

Two details to decide on purpose:

- **Local device data.** `packages/client/src/progress.ts` keeps matches played and coins in the browser's `localStorage`. That never leaves the device. For online play, either keep it (it is the player's own device) or turn it off in online mode. Do not send it to the server.
- **Name memory.** Pre-filling the last name from `localStorage` is friendly but is also "saved". Make it a deliberate choice, and say so in the privacy line.

Put one honest line on the menu: *"We don't save anything. Your name disappears when the match ends."*

## 10. Capacity for 100,000 players overall

**What this means:** 100,000 different people will play over time, in rooms of 30. Not all at once. What sets the server size is **how many play at the same moment (peak concurrency)**, and that is a small share of total users.

### How many at once?

Typical online games see roughly **2-10% of their total users online at the busiest hour**. Casual mobile web games are often at the low end.

| Scenario | Peak at once | Rooms running (30 each) |
|---|---|---|
| Quiet (2%) | 2,000 | about 70 |
| Normal (5%) | 5,000 | about 170 |
| Busy / viral day (10%) | 10,000 | about 330 |

These are planning assumptions. Real numbers come from watching your own traffic.

### What that costs in servers (estimates, to confirm with a load test)

A 30-player room should use a few percent of one CPU core, and each player needs about 4-5 KB/s of snapshot data.

| Peak at once | Servers (4 vCPU each) | Outbound traffic |
|---|---|---|
| 2,000 | 1-2 | about 9 MB/s (about 70 Mbit/s) |
| 5,000 | 2-4 | about 23 MB/s (about 180 Mbit/s) |
| 10,000 | 4-8 | about 45 MB/s (about 360 Mbit/s) |

That is a small fleet. A single well-chosen server handles early traffic comfortably.

### Recommended setup (start simple)

- **One region, one or two game servers** running Colyseus rooms in Docker. Each room is a match; a server runs many rooms.
- **A load balancer or reverse proxy** that supports WebSockets, with TLS (WSS).
- **No Redis and no matchmaker service at first.** Colyseus's built-in matchmaking on a single server is enough for the early days.
- **Add more servers only when needed.** At that point add the Colyseus multi-server setup (Redis presence/driver, which keeps only expiring room-routing keys and still stores no player data). Check the current Colyseus docs when you get there.
- **A second region** only if players far from the first one complain about lag.
- **DDoS protection** from your host or CDN. Even a small game gets hit.
- **A queue screen** for the day it goes viral: "Lots of swimmers tonight, you're in line", instead of errors.

### Keeping each room cheap

- **Quantize snapshots** (positions to 0.1, angles to 0.01) and send at 15 Hz while the sim runs at 30 Hz.
- **Compact binary messages** instead of JSON (client and server share `protocol.ts`).
- **Bots fill empty slots,** so a quiet hour still gives a full-feeling match.
- If you later want rooms bigger than 30, send each player only the swimmers near them.

### Cost shape

Two things drive cost: **CPU** and **outbound bandwidth**. At your size, both are modest, and many hosts include a lot of bandwidth. Load-test one room, then use the table above and your host's pricing for a real number.

### What "no data saved" still allows

Everything stays in memory. If you later add Redis for several servers, it holds only room routing with expiry. Logs hold counts and errors, never names or IPs. Nothing needs a database.

## 11. Build order

Each step ends with something you can demo.

| # | Step | Done when |
|---|---|---|
| 1 | `packages/server` + `BattleRoom` running `createMatch` and `step` | A test client joins and receives snapshots |
| 2 | `protocol.ts` and `NetworkMatch` with snapshots only | Two browsers see the same match |
| 3 | `MenuScene`: name entry, validation, PLAY | A valid name gets you in; bad names show a reason |
| 4 | Lobby: 30 slots, 15 s fill timer, bots fill the rest | A lone player starts a full match after 15 s |
| 5 | Interpolation | Other swimmers move smoothly at 150 ms ping |
| 6 | Prediction and reconciliation | Your own swimmer feels instant |
| 7 | Disconnects: bot takes over | Closing a tab does not break the match |
| 8 | Name rules, blocklist, rate limits | Abuse tests are rejected |
| 9 | Deploy one node (Docker, WSS) | A public link works on a phone |
| 10 | Playtest with real people | 10+ strangers finish a match without help |
| 11 | Load test one server with fake clients | CPU and bandwidth per room are known; servers needed are calculated |
| 12 | Queue screen, DDoS protection, monitoring | A traffic spike degrades politely instead of crashing |
| 13 | Later, only if traffic needs it: second server (Redis routing) or second region | Two servers share players; a room can start on either |

## 12. Testing

- **Determinism test:** run `step()` on the same seed and inputs twice and compare states. The shared package already has tests like this; add one that runs through the server wrapper.
- **Bot-client load test:** a script that opens 30 fake clients sending random inputs, to measure CPU and bandwidth per room.
- **Latency test:** put a proxy in front that adds 150 ms and 5% packet loss; check prediction and interpolation still look right.
- **Name tests:** a table of valid, invalid, leet-speak and impersonation names.
- **Hostile client test:** send NaN angles, huge throttle, 1000 messages/s and bad JSON; the room must stay healthy.

## 13. Risks and open decisions

| Risk | Plan |
|---|---|
| Offensive names slip past the blocklist | Keep the list growing; add a "report" button that only logs a count (no name stored) so you know it is happening; consider a stricter allowed set if abuse grows. |
| Cheaters with no ban path | Rely on server authority, rate limits and the sim's own speed caps. Accept that some trolling is possible and keep rooms short. |
| One player can fill rooms with scripts | Per-IP join limits in memory; lobby fill timer so empty rooms still start. |
| Mobile data cost | Quantize snapshots, send at 15 Hz, only send what changed if needed. |
| Looks vs. app-store rules | Online play does not change the art rules already in `SPEC.md` (cell-level, no anatomy shown). |
| "Nothing saved" vs. fairness | Without saved data there is no ranking or rewards. If you add them later, they need accounts and a database, which is a separate decision. |

## 14. Decisions I need from you

1. **Fill timer:** 15 s (spec) or shorter while there are few players?
2. **Name uniqueness:** reject duplicates (recommended), or auto-add a symbol?
3. **Local coins online:** keep earning them on the device, or disable in online mode?
4. **Peak guess:** what share of your 100,000 do you expect online at the busiest hour? (I assumed 2-10%.)
5. **Reconnect:** allow a returning player to reclaim their swimmer within 10 s (needs a temporary in-memory token), or just let a bot take over?
