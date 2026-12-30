# Microscopic Battle Royale (working title): Build Spec v3

## 1. Product
Cartoon .io battle royale. 30 little swimmers race up a living tunnel, bump each other into hazards, outrun a rising acid tide, and fight to be the one who reaches the egg. Play solo against bots, online against strangers, or in a private room with friends.

**Core loop (the fun):** race → shove → grab items → survive the tide → brawl at the egg → get born (or get a funny "what could have been" card) → earn rewards → play again in under 5 seconds.

**Style rule:** cute, microscopic-adventure art. No explicit anatomy or sexual imagery or text. Stage names in the UI are stylised. Real cell biology (cilia, mucus, currents, chemical scent trails, white blood cells) inspires mechanics, never anatomy.

## 2. Modes
| Mode | Players | Phase | Notes |
|---|---|---|---|
| **Solo Royale** | You + 29 bots | 1 | Works offline. Same rules as online. |
| **Daily Egg** | You + 29 bots, same seed for everyone that day | 1 | One track per day; race your own best-run ghost |
| **Quick Match** | Up to 30 online, bots fill | 2 | Starts after 15 s or when full |
| **Friends Room** | Private code / invite link, bots fill | 2 | Host picks mode and mutator; rematch in one tap |
| **Twins (Duos)** | 15 teams of 2 | 2 (solo with a bot partner in 1) | If either twin wins, both are born, as twins |

**Weekly mutator** (any mode, seeded, one rule changed): Big Heads, Slippery Week (double currents), White Cell Party, Sugar Storm (double items), Low Gravity (huge knockback), Tiny Tunnel.

## 3. Scope
| In | Out (later) |
|---|---|
| Phase 1: Solo Royale, Daily Egg, Twins with bot partner, web, portrait-first | Accounts, database (progress is kept on the device) |
| Phase 2: Quick Match, Friends Room, online Twins, web | Paid skins, shop with real money, ads, payments, mobile/desktop builds |
| Phase 3: polish and progression | Ranked, global leaderboards |
| Phase 4: optional voice chat | |

## 4. Stack
- TypeScript (strict), pnpm workspaces
- Client: Phaser + Vite
- Server: Node.js + Colyseus (Phase 2)
- Tests: Vitest
- Use current stable versions and check their docs before writing API calls

## 5. Structure
```
packages/
  shared/   # pure simulation: movement, collisions, hazards, tide, items, win rules, bot AI, life story, config
  client/   # rendering, input, camera, HUD, menus, audio
  server/   # Colyseus rooms (Phase 2)
```

**Architecture rules (built for multiplayer from day one)**
- `shared` imports nothing from Phaser, Colyseus or the DOM.
- Fixed timestep: `step(state, inputs, dt)` at 30 Hz. Client renders at display rate and interpolates between the last two sim states.
- Seeded random only, no `Math.random()` in the simulation.
- Client sends inputs only: `{ seq, angle, throttle, dash, useItem, emote }`.
- Solo mode runs the same `step()` locally through a `LocalMatch` adapter; online uses a `NetworkMatch` adapter with the same interface. The game scene never knows which one it has.
- All tuning values live in `shared/config.ts`. Mutators are config overrides.
- Every match is `seed + input log`. Save the last 5 locally; used for bug replays, Daily Egg ghosts and highlight clips.

## 6. Game rules (starting values, tune by playing)

### Basics
| Item | Value |
|---|---|
| Swimmers per match | 30 (bots fill empty slots) |
| Match length | 150 s target, 180 s hard cap |
| Health | 100 |
| Base speed | Derive track length from target time (sections ~30 s each, egg ~20 s) |
| Dash | 2x speed for 0.6 s, 3 s cooldown |
| Bump damage | 20 to the swimmer hit by a dasher, plus strong knockback |
| Wall slam | +10 if knockback throws you into a wall or hazard |
| Clash | Both dashing head-on: no damage, both bounce hard, big spark |
| Perfect dodge | Dash out of the way within 0.2 s of being hit: dash refills instantly, "NOPE!" pop-up |

**Design note:** knockback is the real weapon, damage is secondary. Shoving someone into a white blood cell or the tide should be the best moment in the game. Credit the shover for environmental knockouts.

### Controls
- Desktop: swimmer follows the mouse; left click or Space to dash, right click or E for item, 1–4 for emotes. WASD also works.
- Touch: drag anywhere to steer (distance from thumb = throttle); dash button and item button bottom-right.
- First match: 5 s calm start, short hints ("Drag to swim", "Tap to dash into someone", "Grab a bubble for an item").

### The Acid Tide (the "closing circle")
A glowing acid wave rises from the bottom of the track and chases the pack.
- Starts after a 10 s grace period, speeds up over time.
- Inside it: 15 damage/s and 30% slow.
- Guarantees the match ends, keeps the pack bunched up for bumping, and turns "last place" into real danger.

### Stages (vertical scrolling track, built from seeded hand-made chunks so every match differs)
| # | UI name | Colour mood | Main hazards | Signature mechanic |
|---|---|---|---|---|
| 1 | The Acid Bay | Sour green / teal | Acid pools | Mass start; hundreds of decorative background swimmers fizzle out ("300,000,000 started. 30 remain.") |
| 2 | The Gate | Amber / honey | Mucus walls | Mucus has fast **channels**: find the lane and fly, miss it and crawl |
| 3 | The Great Chamber | Rose / violet | White blood cells, currents, bounce pads | Wide open arena; the main brawl zone |
| 4 | The Tunnel | Deep blue / gold glow | Cilia currents pushing back, the Fork | Swim upstream; pick the right branch |
| — | The Egg Arena | Warm gold | Pulsing shockwaves from the egg | Final brawl (see Egg) |

**Random event per match** (one of, seeded, announced on screen): *Sugar Rain* (items everywhere for 10 s), *White Cell Stampede*, *Current Reversal* (currents help for 8 s), *Fog Bloom* (low visibility, only glows show).

### Hazards
- **Acid pool:** damage over time.
- **White blood cell:** big, slow, chases the nearest swimmer, swallows on contact (heavy damage, holds you 1 s, then spits you out). Lure it onto rivals or shove them into it.
- **Mucus:** slows, except inside channels.
- **Current:** pushes. Swimming straight against it is slow but steady; edges are weaker.
- **Bounce pad (squishy cell):** throws anyone who hits it. Great for combos and shoves.
- **Fork:** two branches, the egg is in one (seeded). A faint **scent trail** of drifting gold particles leaks from the correct branch; observant players read it. The dead end holds a rare item cache and a slow loop back.

### Slipstream ("swim trains")
Swimming close behind another swimmer gives +15% speed (+25% behind your twin). Groups form trains, then betray each other with a dash.

### Pickups and items
Floating bubbles. **Vitamin Snack** (+35 health) applies instantly. Everything else goes into **one item slot**; use it when you choose.

| Item | Effect |
|---|---|
| Sugar Rush | +40% speed for 4 s |
| Bubble Shield | Blocks the next bump or 3 s of hazard damage |
| Shockwave | Knocks back everyone near you. Best in crowds and at the egg |
| Mucus Blob | Thrown forward; slows whoever it hits for 3 s |
| Decoy | Spawns a fake you for 4 s; white blood cells and bots chase it |
| Cell Magnet (rare) | Pulls the nearest white blood cell toward the swimmer ahead of you |

**Catch-up:** swimmers at the back get better items and more spawns; the leader mostly gets Shields and Vitamins.

### The Crown and the bounty
- The leader wears a crown and leaves a faint glowing trail (everyone can see where they are).
- Knocking out or wall-slamming the crown holder gives you a 3 s Sugar Rush and coins.
- Stops one runaway player from deciding every match.

### The Egg (finale)
- Each swimmer has **their own** egg progress: 5 dash-hits on the egg to break in. The 5th wins. In Twins, the pair shares progress.
- Getting bumped while touching the egg costs 1 progress. Defending is as good as attacking.
- **Hyperactivation:** inside the egg arena, dash cooldown drops to 1.5 s. Fast, chaotic, loud.
- The egg pulses a shockwave every 6 s: stay close and time your hits between pulses.
- On the winning hit: the egg seals (glow ripple pushes everyone away), slow-motion, camera zoom, crown.

### Elimination and endings
- At 0 health: knocked out. Instantly show your "what could have been" card, with **Play Again** as the biggest button.
- **Second Wind:** once per match, if knocked out in stages 1–2, you respawn at the tide edge with 50 health.
- **Be a Godparent:** after a knockout, tap any swimmer still racing to back them. If they win, you get bonus coins and a "Godparent" card in your Family Album. Spectating becomes cheering.
- If the 180 s cap is hit: highest egg progress wins, then furthest ahead.

### Bots (fill every mode)
- Personalities, each with a cute name: **Bully** (hunts nearby swimmers), **Drafter** (rides slipstreams, betrays at the end), **Speedrunner** (avoids fights, takes risky lines), **Coward** (flees, grabs items), **Chaos** (dashes at everything).
- Bots use items, emote, and occasionally make mistakes so the race feels alive.
- Skill rises with player experience: in a player's first 3 matches bots are gentler, so new players can win early.
- Bots never gang up on a human in last place.
- Online, bots are labelled subtly (no lying about player count). Disconnected players are taken over by a bot.

## 7. Rewards and progression (kept on the device until accounts exist)
- **Coins:** earned every match (placing, KOs, bounty, Godparent, missions).
- **Earned cosmetics** bought with coins: hats, tail trail colours, eye styles, egg-hit effects, emotes. No real money.
- **Level:** XP per match; each level unlocks a cosmetic or emote.
- **Daily missions** (3 per day): "Shove 2 swimmers into a white blood cell", "Win the egg fight in Twins", "Ride a swim train for 15 s".
- **Family Album:** collectible career cards from Life Stories, with Common / Rare / Legendary frames and completion badges per career family.
- **Highlights:** after the match, a 5 s replay of your best moment (biggest shove, closest finish), built from the input log. Shareable.

## Life Story (end of match)
**Winner:** a "You're Born!" card with a baby name, career, short life story, rarity and reward. In Twins: a twin card with two linked stories.
**Everyone else:** a one-line "what could have been" joke with their placing and a smaller reward.

**Generation:** templates in `shared`, seeded by match and player. No AI calls: free, instant, works offline.

```
name + childhood moment + career + plot twist + ending
```

| Part | Starting count |
|---|---|
| Names | 100 |
| Childhood moments | 40 |
| Careers | 60 |
| Plot twists | 40 |
| Endings | 40 |
| Loser one-liners | 40 |
| Twin links ("and their twin...") | 20 |

- Don't repeat a player's last 20 careers or twists
- Match play affects the story via tags: many bumps → "professional queue jumper", lots of slipstream → "carpool legend", survived a white blood cell → "unkillable", won by a hair → "late to everything, still won", many Decoys → "master of disguise"
- Rarity: Common, Rare, Legendary (Legendary tied to great play, not just luck)
- Share button saves the card as an image with the game link (Web Share API on mobile, download on desktop)
- Content: family-friendly; no real people, religion, politics, disability or appearance jokes
- Online: the server picks the seed and the reward

**Example:** *Baby Bablu. Aged 6, sold the same mango to three neighbours. Became Chief Nap Inspector. Plot twist: a goat was promoted above him. Retired happily, still undefeated at carrom.*

## Audio and Voice
**Game audio**
- Music loop per stage mood; intensity rises when the tide is close and at the egg
- Funny announcer and swimmer sounds: start, dash, hit, clash, perfect dodge, item use, elimination, crown change, egg, birth card
- Start with sound effects and placeholder announcer clips; record or license final voices only after the fun gate
- Short clips with several variants each, lazy loaded
- Separate music / effects / announcer volume and mute; subtitles for announcer lines

**Emotes and quick-chat (all modes; bots use them too)**
- 8 preset emotes and lines ("Train?", "Sorry!", "Not sorry!", "Wrong way!", "GG"). No free text. Rate-limited online.

**Voice chat (Phase 4, optional, only if players ask for it)**
- LiveKit (WebRTC); the server issues short-lived room tokens
- Friends Rooms only. Never in Quick Match.
- Push to talk, off by default; mute, block, report and leave, one tap each
- Age check before the mic is enabled; no recording without clear notice and consent
- Note: moderation and child-safety rules make this the most expensive feature for the least gameplay. Emotes cover most of the fun.

## Graphics
**Direction:** "living microscope": semi-realistic, glowing, soft depth of field, expressive swimmers. 2D WebGL in Phaser, no 3D engine.

| Element | Technique |
|---|---|
| Swimmers | Glossy shaded head; tail drawn in code as a sine wave that speeds up on dash; cosmetics layered on top |
| Depth | 3 parallax layers; background and foreground pre-blurred |
| Tunnel walls | Soft organic shapes that pulse slowly |
| Fluid | Drifting particles, bubbles, current streaks, scent trail |
| Lighting | Additive glow sprites, vignette; one light distortion shader on high quality |
| Impact | Squash and stretch, small screen shake, particle burst, short hit-pause (visual only) |
| Tide | Bright animated edge with bubbles; screen edge tints when it's close |
| Stages | Own colour mood for each section (see Stages) |

**Fun cues:** eyes that react (angry on dash, dizzy when hit, scared near the tide, smug with the crown), a crown on the leader, a slow-motion finish at the egg, a funny KO feed ("Bablu bonked Mishti into a white cell"), name tags with your friends highlighted.

**Performance budget**
- 60 fps on a mid-range Android phone, never below 30
- First load under 5 MB (audio and cosmetics lazy loaded after)
- Texture atlases, pooled particles, off-screen culling
- Low and high quality settings, chosen automatically from frame rate
- Settings: reduce screen shake, reduce flashing

**Art pipeline:** placeholder shapes plus basic juice (shake, squash, particles) until the fun gate, then a visual pass on one stage, approved before doing the rest.

## 8. Phase 1: single player (core game)
| # | Milestone | Done when |
|---|---|---|
| 1.1 | Repo scaffold | `pnpm dev` shows a canvas; `pnpm test` and `pnpm typecheck` pass |
| 1.2 | Movement, camera, `LocalMatch` | Swimming follows mouse and touch smoothly; render interpolation works |
| 1.3 | Dash, bumping, basic juice | Damage, knockback, clash, wall slam, perfect dodge work, with tests; hits feel punchy |
| 1.4 | Track, hazards, tide | All 4 sections playable from seeded chunks; tide chases |
| 1.5 | Pickups, items, crown bounty | All items work, with tests; catch-up distribution |
| 1.6 | Bots | 29 bots with personalities race, slipstream, use items, avoid hazards and attack |
| 1.7 | Egg, win/lose, restart, Godparent | A full match works end to end with a plain-text result card; replay from seed + inputs |
| 1.8 | Twins (bot partner), Daily Egg + ghost, mutators | All three playable from the menu |
| **Gate 1** | **Fun test** | **5 people play with placeholder art; most ask for another round. If not, fix the fun before going on.** |

**Playtest notes to record:** match length, how players were knocked out (bump / hazard / tide), item use, win rate of first-time players, "play again" taps.

## 9. Phase 2: multiplayer
Comes straight after Gate 1, before the heavy polish: playing with friends is the biggest fun multiplier, and netcode shapes everything else.

| # | Milestone | Done when |
|---|---|---|
| 2.1 | Colyseus room running `shared`; `NetworkMatch` adapter | Two browsers see the same match |
| 2.2 | Quick Match matchmaking | Starts after 15 s or when full; bots fill the rest |
| 2.3 | Prediction and reconciliation | Own swimmer feels instant at 150 ms latency |
| 2.4 | Interpolation | Other swimmers move smoothly |
| 2.5 | Disconnects | A bot takes over; rejoin within 10 s |
| 2.6 | Friends Room | Invite link joins the room; host picks mode/mutator; one-tap rematch keeps the group together |
| 2.7 | Online Twins | Party of 2 queues together; random pairing if solo |
| 2.8 | Emotes online | Presets only, rate-limited |
| 2.9 | Deploy (Docker) | A public link works on phone and desktop |
| **Gate 2** | **Friends test** | **A group of 4+ friends plays a Friends Room for 20 minutes without being asked to.** |

**Prediction note:** predict your own movement, dash and item use only. Bumps, damage, item hits and egg hits are decided by the server; the client may play the hit effect early and correct if the server disagrees.

**Server authority:** validate every input, rate-limit messages, never trust client position, damage or rewards. Server sends state at 15–20 Hz; the sim still runs at 30 Hz.

## 10. Phase 3: polish and progression
| # | Milestone | Done when |
|---|---|---|
| 3.1 | Visual pass (one stage) | Approved look; then the remaining stages |
| 3.2 | Life Story, Family Album, share | Cards generate, collect and share as images |
| 3.3 | Coins, levels, cosmetics, daily missions | Earn and equip cosmetics; they show in online matches |
| 3.4 | Highlights replay | Best-moment clip plays after the match and can be shared |
| 3.5 | Audio and announcer | Sounds, music, subtitles, volume controls |
| 3.6 | Performance pass | Budget met on a real mid-range Android phone |

## 11. Working rules
- One milestone at a time. Show a short plan first.
- Run tests and type check before calling a milestone done.
- Commit after each milestone.

---

## Appendix: changes from v2
- **Modes:** Solo Royale, Daily Egg (with ghost), Quick Match, Friends Room (invite link), Twins (duos: if one wins, both are born as twins). Weekly mutators.
- **Single and multiplayer share one game:** `LocalMatch` / `NetworkMatch` adapters over the same `step()`, so every feature works in both.
- **Multiplayer moved earlier**, straight after the first fun test; polish now comes after both.
- **Items:** one held slot with Shockwave, Mucus Blob, Decoy, Cell Magnet, plus Sugar Rush and Shield. Better items for players at the back.
- **Crown bounty**, **perfect dodge**, **bounce pads**, **egg shockwaves**, **random match events**.
- **Be a Godparent:** knocked-out players back a swimmer and win if they win.
- **Progression:** coins now buy earned cosmetics (no real money), levels, daily missions, highlights replay.
- **Second fun gate** for friends play.
