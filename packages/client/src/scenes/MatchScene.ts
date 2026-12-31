import Phaser from 'phaser';
import {
  CONFIG,
  IDLE_INPUT,
  clamp,
  halfWidthAt,
  inArena,
  placings,
  sectionAt,
  skillFor,
  swimmerName,
  type KnockoutCause,
  type MatchEvent,
  type Persona,
} from '@youexist/shared';
import { Controls, STICK_RADIUS } from '../input/Controls';
import { LocalMatch, type MatchConnection, type Pose } from '../match/LocalMatch';
import { Atmosphere } from '../render/Atmosphere';
import { Backdrop } from '../render/Backdrop';
import { Effects } from '../render/Effects';
import { Hud } from '../render/Hud';
import { ITEM_STYLES } from '../render/itemStyle';
import { addCoins, recordMatchStarted } from '../progress';
import { loadReplays, saveReplay } from '../replays';
import { SwimmerRenderer } from '../render/SwimmerRenderer';
import { MOODS, moodAt, type Mood } from '../render/moods';
import { bakeTextures, preloadTextures } from '../render/textures';
import { TrackRenderer } from '../render/TrackRenderer';

const CAMERA = {
  /** World magnification, so swimmers read clearly on a phone. Presentation only. */
  zoom: 1.35,
  /** Look this many seconds ahead along the player's velocity. */
  leadSeconds: 0.35,
  /** How quickly the camera catches up (1/s). */
  response: 6,
  /** Keep the player below centre so you see more track ahead. */
  aheadFraction: 0.12,
  /** Extra world shown beyond the walls before the camera stops sliding sideways. */
  wallMargin: 60,
} as const;

/** Impact feel. Shake intensity is a fraction of the view size. Hit-pause is visual only. */
const JUICE = {
  shakeHitTaken: { ms: 160, intensity: 0.012 },
  shakeHitDealt: { ms: 90, intensity: 0.006 },
  shakeClash: { ms: 150, intensity: 0.012 },
  shakeWallSlam: { ms: 180, intensity: 0.016 },
  shakeKnockedOut: { ms: 320, intensity: 0.02 },
  pauseHit: 0.07,
  pauseClash: 0.09,
  pauseKnockout: 0.12,
} as const;

/** Head tint per bot personality, so you can tell the bullies from the cowards at a glance. */
const PERSONA_TINTS: Record<Persona, number> = {
  bully: 0xffb3b3,
  drafter: 0xb3d9ff,
  speedrunner: 0xfff3b3,
  coward: 0xc4ffc4,
  chaos: 0xe6c2ff,
};

const HINT_FADE_DELAY_MS = 3500;
/** Taps on a card are ignored for this long, so a stray tap can't skip it. */
const CARD_DELAY_MS = 700;
/** The finish: slow motion and a zoom on the winner, then the result card. */
const FINISH = { slowScale: 0.25, slowMs: 1800, cardMs: 2800, zoom: 2.1 } as const;
const GODPARENT_COINS = 50;
/** The egg counts as "in sight" (SMASH prompt) inside this distance, and gets an arrow inside the second. */
const EGG_NEAR = 480;
const EGG_ARROW_RANGE = 2400;
/** In the arena the camera pulls back and leans toward the egg so you never lose it. */
const ARENA_ZOOM = 1.1;

export class MatchScene extends Phaser.Scene {
  private match!: MatchConnection;
  private controls!: Controls;
  private backdrop!: Backdrop;
  private atmosphere!: Atmosphere;
  private swimmerRenderer!: SwimmerRenderer;
  private effects!: Effects;
  private hud!: Hud;
  private trackRenderer!: TrackRenderer;
  private readonly mood: Mood = { ...MOODS[0]! };
  private cellPoses: Pose[] = [];
  private stage = -1;
  private tints: number[] = [];
  private tideAlarm = 0;
  private swimmerGfx!: Phaser.GameObjects.Graphics;
  private stickGfx!: Phaser.GameObjects.Graphics;
  private debugText!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private hintFading = false;
  private poses: Pose[] = [];
  private camX = 0;
  private camY = 0;
  /** Seconds left of hit-pause: rendering holds still while the sim keeps running. */
  private freeze = 0;
  private local!: LocalMatch;
  private replayMode = false;
  private zoom: number = CAMERA.zoom;
  private zoomTarget: number = CAMERA.zoom;
  /** Sim speed: 1 normally, slowed for the finish. */
  private timeScale = 1;
  private slowUntil = 0;
  private cardAt = 0;
  private resultAt = 0;
  private ended = false;
  /** The swimmer the player is cheering for after being knocked out (-1 = nobody). */
  private backedId = -1;
  private knockouts = 0;

  constructor() {
    super('Match');
  }

  preload(): void {
    preloadTextures(this);
  }

  create(): void {
    bakeTextures(this);
    this.hintFading = false;
    this.freeze = 0;
    this.zoom = CAMERA.zoom;
    this.zoomTarget = CAMERA.zoom;
    this.timeScale = 1;
    this.slowUntil = 0;
    this.cardAt = 0;
    this.resultAt = 0;
    this.ended = false;
    this.backedId = -1;
    this.knockouts = 0;

    // `?replay=N` plays back the N-th most recent saved match exactly (0 = latest).
    const wanted = new URLSearchParams(window.location.search).get('replay');
    const saved = wanted === null ? undefined : loadReplays()[Number(wanted) || 0];
    this.replayMode = saved !== undefined;
    if (saved) {
      this.local = new LocalMatch(saved.seed, 'ai', saved.skill, saved);
    } else {
      // Bots start gentle and get tougher as this device plays more matches.
      const played = recordMatchStarted() - 1;
      this.local = new LocalMatch(Date.now() >>> 0, 'ai', skillFor(played));
    }
    this.match = this.local;
    this.tints = this.match.state.brains.map((b) => (b ? PERSONA_TINTS[b.persona] : 0));
    this.poses = this.match.state.swimmers.map((s) => ({ x: s.x, y: s.y, angle: s.angle }));
    this.cellPoses = this.match.state.cells.map((c) => ({ x: c.x, y: c.y, angle: 0 }));
    this.stage = -1;
    this.tideAlarm = 0;
    this.controls = new Controls(this);
    this.swimmerRenderer = new SwimmerRenderer(this.match.state.swimmers.length);

    this.backdrop = new Backdrop(this);
    this.trackRenderer = new TrackRenderer(this, this.match.state.track, this.match.state.cells.length);
    this.swimmerGfx = this.add.graphics().setDepth(2);
    this.effects = new Effects(this);
    this.stickGfx = this.add.graphics().setScrollFactor(0);

    const touch = this.sys.game.device.input.touch;
    this.hud = new Hud(this, touch);
    this.atmosphere = new Atmosphere(this, this.cameras.main);
    this.hint = this.add
      .text(
        0,
        0,
        touch
          ? 'Use the D-pad to swim\nTap DASH to bump  ·  grab bubbles for items'
          : 'Move the mouse to swim  ·  WASD works too\nClick or Space to DASH  ·  E or right-click uses your item',
        { fontFamily: 'system-ui, sans-serif', fontSize: '26px', color: '#ffffff', align: 'center' },
      )
      .setOrigin(0.5)
      .setAlpha(0.85)
      .setScrollFactor(0);

    this.debugText = this.add
      .text(16, 0, '', { fontFamily: 'ui-monospace, monospace', fontSize: '16px', color: '#cfd8ff' })
      .setOrigin(0, 1)
      .setAlpha(0.6)
      .setScrollFactor(0);

    // The main camera zooms the world; an unzoomed UI camera draws the HUD on top,
    // since zoom would otherwise scale screen-pinned objects too.
    const ui = [this.stickGfx, this.hint, this.debugText, ...this.hud.objects(), ...this.atmosphere.objects()];
    this.cameras.main.setZoom(this.zoom).ignore(ui);
    this.cameras
      .add(0, 0, this.scale.width, this.scale.height, false, 'ui')
      .ignore([...this.backdrop.objects(), ...this.trackRenderer.objects(), this.swimmerGfx, ...this.effects.objects()]);
    const player = this.playerPose();
    this.camX = this.cameraTargetX(player.x);
    this.camY = player.y - this.viewHeight() * CAMERA.aheadFraction;

    // The Scale Manager outlives the scene, so remove the listener on shutdown.
    this.layout(this.scale.gameSize);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onTap, this);
    this.input.keyboard?.on('keydown-SPACE', this.onSpace, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
      this.input.off(Phaser.Input.Events.POINTER_DOWN, this.onTap, this);
      this.input.keyboard?.off('keydown-SPACE', this.onSpace, this);
    });
  }

  private restart(): void {
    if (this.replayMode) window.location.assign(window.location.pathname);
    else this.scene.restart();
  }

  /** Cards: Play Again button, or tap a swimmer to be their godparent. */
  private onTap(pointer: Phaser.Input.Pointer): void {
    const mode = this.hud.overlay;
    if (mode === 'play' || this.time.now < this.cardAt) return;
    if (this.hud.hitCredits(pointer.x, pointer.y)) {
      window.open(`${import.meta.env.BASE_URL}credits.html`, '_blank');
      return;
    }
    if (this.hud.hitAgain(pointer.x, pointer.y)) {
      this.restart();
      return;
    }
    if (mode === 'result') {
      this.restart();
      return;
    }
    // Godparent: back the swimmer nearest the tap.
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    let best = -1;
    let bestD = (70 / this.zoom) ** 2 + 2500;
    for (const s of this.match.state.swimmers) {
      if (!s.alive || s.id === this.match.playerId) continue;
      const pose = this.poses[s.id]!;
      const d2 = (pose.x - world.x) ** 2 + (pose.y - world.y) ** 2;
      if (d2 < bestD) {
        bestD = d2;
        best = s.id;
      }
    }
    if (best >= 0) {
      this.backedId = best;
      this.hud.showSpectating(this.name(best));
      this.effects.float(this.poses[best]!.x, this.poses[best]!.y - 36, 'GODPARENT!', '#ffd36b', 28);
    }
  }

  private onSpace(): void {
    if (this.hud.overlay !== 'play' && this.time.now >= this.cardAt) this.restart();
  }

  override update(): void {
    // Raw frame time, not Phaser's smoothed delta: the fixed-step accumulator already
    // absorbs jitter, and smoothing would make sim time drift from real time on slow
    // devices (fatal for multiplayer sync). Long stalls are capped by maxStepsPerFrame.
    const realDt = this.game.loop.rawDelta / 1000;
    const camera = this.cameras.main;

    // The finish plays in slow motion, then eases back to normal speed.
    const now = this.time.now;
    const wantScale = now < this.slowUntil ? FINISH.slowScale : 1;
    this.timeScale += (wantScale - this.timeScale) * (1 - Math.exp(-(wantScale < this.timeScale ? 12 : 2.5) * realDt));
    const dt = realDt * this.timeScale;

    const before = this.playerPose();
    const playing = this.hud.overlay === 'play' && !this.replayMode;
    this.match.setInput(playing ? this.controls.read(before.x, before.y, camera) : { ...IDLE_INPUT });
    const alpha = this.match.update(dt);
    for (const e of this.match.drainEvents()) this.onEvent(e);

    if (this.freeze > 0) {
      this.freeze -= dt;
    } else {
      for (const s of this.match.state.swimmers) this.match.pose(s.id, alpha, this.poses[s.id]!);
      for (const c of this.match.state.cells) this.match.cellPose(c.id, alpha, this.cellPoses[c.id]!);
    }

    this.updateCamera(realDt);
    this.updateMood();
    if (this.ended && this.hud.overlay !== 'result' && now >= this.resultAt) this.showResult();
    this.backdrop.update(camera);

    const tideY = this.match.tideY(alpha);
    this.trackRenderer.draw(camera, this.mood, this.time.now / 1000, tideY, this.cellPoses, this.match.state.cells, this.match.state.pickups, this.match.state.egg, this.maxEggHits());
    this.swimmerGfx.clear();
    const state = this.match.state;
    this.swimmerRenderer.draw(this.swimmerGfx, state.swimmers, this.poses, this.match.playerId, dt, state.leader, this.tints);
    for (const d of state.decoys) this.swimmerRenderer.drawDecoy(this.swimmerGfx, d, alpha, dt);
    for (const b of state.blobs) this.swimmerRenderer.drawBlob(this.swimmerGfx, b, alpha);
    this.effects.update(dt);
    this.drawOverlay(realDt);
  }

  private onEvent(e: MatchEvent): void {
    const me = this.match.playerId;
    const fx = this.effects;
    const sq = this.swimmerRenderer;
    const swimmers = this.match.state.swimmers;

    switch (e.type) {
      case 'dash': {
        const s = swimmers[e.id]!;
        sq.impulse(e.id, 0.35);
        fx.burst(s.x, s.y, { count: 6, color: 0x9fb4ff, speed: 120, size: 3, angle: s.angle + Math.PI, spread: 1.2 });
        break;
      }
      case 'hit': {
        const mine = e.attacker === me || e.victim === me;
        sq.impulse(e.victim, -0.5);
        sq.impulse(e.attacker, -0.2);
        fx.burst(e.x, e.y, { count: mine ? 18 : 10, color: 0xffffff, speed: 260, size: 3 });
        fx.burst(e.x, e.y, { count: mine ? 10 : 5, color: 0xff6b7a, speed: 180, size: 4 });
        if (e.victim === me) this.shake(JUICE.shakeHitTaken);
        if (e.attacker === me) this.shake(JUICE.shakeHitDealt);
        if (mine) {
          const v = swimmers[e.victim]!;
          fx.float(v.x, v.y - 30, `-${e.damage}`, e.victim === me ? '#ff6b7a' : '#ffd166');
          this.freeze = Math.max(this.freeze, JUICE.pauseHit);
        }
        break;
      }
      case 'clash': {
        const mine = e.a === me || e.b === me;
        sq.impulse(e.a, -0.55);
        sq.impulse(e.b, -0.55);
        fx.burst(e.x, e.y, { count: mine ? 26 : 12, color: 0xffd166, speed: 340, size: 3, life: 0.5 });
        if (mine) {
          fx.float(e.x, e.y - 34, 'CLASH!', '#ffd166', 34);
          this.shake(JUICE.shakeClash);
          this.freeze = Math.max(this.freeze, JUICE.pauseClash);
        }
        break;
      }
      case 'dodge': {
        const s = swimmers[e.id]!;
        sq.impulse(e.id, 0.3);
        fx.burst(s.x, s.y, { count: 12, color: 0x7cf2ff, speed: 200, size: 3 });
        if (e.id === me) fx.float(s.x, s.y - 34, 'NOPE!', '#7cf2ff', 34);
        break;
      }
      case 'wallSlam': {
        const mine = e.victim === me || e.by === me;
        sq.impulse(e.victim, -0.6);
        const awayFromWall = e.x > 0 ? Math.PI : 0;
        fx.burst(e.x, e.y, { count: mine ? 16 : 8, color: 0xff9f43, speed: 260, size: 4, angle: awayFromWall, spread: 2.2 });
        if (e.victim === me) this.shake(JUICE.shakeWallSlam);
        if (mine) fx.float(e.x - Math.sign(e.x) * 60, e.y - 30, 'WALL SLAM!', '#ff9f43', 30);
        break;
      }
      case 'bounce': {
        sq.impulse(e.id, -0.45);
        fx.burst(e.x, e.y, { count: 10, color: 0xff6fb5, speed: 220, size: 3.5 });
        if (e.id === me) {
          this.shake({ ms: 90, intensity: 0.006 });
          fx.float(e.x, e.y - 30, 'BOING!', '#ff9fd0', 30);
        }
        break;
      }
      case 'swallow': {
        fx.burst(e.x, e.y, { count: 14, color: 0xffd0e6, speed: 200, size: 4 });
        if (e.victim === me) {
          this.shake({ ms: 200, intensity: 0.014 });
          fx.float(e.x, e.y - 50, 'GULP!', '#ffd0e6', 34);
        }
        break;
      }
      case 'spit': {
        const v = swimmers[e.victim]!;
        sq.impulse(e.victim, 0.4);
        fx.burst(v.x, v.y, { count: 12, color: 0xffd0e6, speed: 260, size: 3 });
        break;
      }
      case 'pickup': {
        const hue = e.kind === 'vitamin' ? 0x6ee787 : ITEM_STYLES[e.kind].color;
        fx.burst(e.x, e.y, { count: 12, color: hue, speed: 190, size: 3.5 });
        if (e.id === me) {
          const p = swimmers[me]!;
          if (e.kind === 'vitamin') fx.float(p.x, p.y - 36, `+${CONFIG.items.vitaminHeal}`, '#6ee787', 32);
          else fx.float(p.x, p.y - 36, ITEM_STYLES[e.kind].name, ITEM_STYLES[e.kind].css, 28);
        }
        break;
      }
      case 'itemUsed': {
        const u = swimmers[e.id]!;
        const st = ITEM_STYLES[e.kind];
        sq.impulse(e.id, 0.25);
        if (e.kind === 'sugar') fx.burst(u.x, u.y, { count: 14, color: st.color, speed: 240, size: 3, angle: u.angle + Math.PI, spread: 1.6 });
        else if (e.kind === 'shield') fx.ring(u.x, u.y, 44, st.color, 0.35);
        else if (e.kind === 'decoy') fx.burst(u.x, u.y, { count: 14, color: st.color, speed: 170, size: 3 });
        else if (e.kind === 'magnet') fx.ring(u.x, u.y, 70, st.color, 0.5);
        if (e.id === me && (e.kind === 'magnet' || e.kind === 'decoy')) fx.float(u.x, u.y - 36, st.name.toUpperCase() + '!', st.css, 28);
        break;
      }
      case 'shockwave': {
        const st = ITEM_STYLES.shockwave;
        fx.ring(e.x, e.y, e.radius, st.color, 0.5);
        fx.ring(e.x, e.y, e.radius * 0.6, 0xffffff, 0.35);
        fx.burst(e.x, e.y, { count: 22, color: st.color, speed: 380, size: 3.5 });
        const p = swimmers[me]!;
        if (e.id === me) this.shake({ ms: 140, intensity: 0.01 });
        else if (Math.hypot(p.x - e.x, p.y - e.y) < e.radius) this.shake({ ms: 200, intensity: 0.014 });
        break;
      }
      case 'blobHit': {
        fx.burst(e.x, e.y, { count: 14, color: ITEM_STYLES.blob.color, speed: 200, size: 3.5 });
        if (e.victim === me) fx.float(e.x, e.y - 30, 'SPLAT!', ITEM_STYLES.blob.css, 32);
        break;
      }
      case 'decoyPop': {
        fx.burst(e.x, e.y, { count: 12, color: ITEM_STYLES.decoy.color, speed: 220, size: 3 });
        fx.float(e.x, e.y - 26, 'POP!', '#9fe8ff', 24);
        break;
      }
      case 'shieldBreak': {
        const c = ITEM_STYLES.shield.color;
        fx.ring(e.x, e.y, 56, c, 0.35);
        fx.burst(e.x, e.y, { count: 14, color: c, speed: 240, size: 3 });
        if (e.id === me) fx.float(e.x, e.y - 40, e.reason === 'hazard' ? 'Shield popped' : 'BLOCKED!', ITEM_STYLES.shield.css, 28);
        if (e.by === me && e.reason === 'bump') fx.float(e.x, e.y - 40, 'Blocked!', '#8d97c7', 22);
        break;
      }
      case 'crown': {
        if (e.id === me) this.hud.report('You took the crown');
        if (e.id === me) {
          const p = swimmers[me]!;
          fx.float(p.x, p.y - 44, 'YOU HAVE THE CROWN!', '#ffd36b', 30);
        }
        break;
      }
      case 'bounty': {
        const w = swimmers[e.id]!;
        fx.burst(w.x, w.y, { count: 24, color: 0xffd36b, speed: 320, size: 4 });
        this.hud.report(`${this.name(e.id)} claimed the bounty on ${this.name(e.victim, true)}`);
        if (e.id === me) {
          fx.float(w.x, w.y - 50, `BOUNTY! +${e.coins}`, '#ffd36b', 36);
          this.freeze = Math.max(this.freeze, JUICE.pauseHit);
        }
        break;
      }
      case 'eggHit': {
        sq.impulse(e.id, -0.4);
        fx.burst(e.x, e.y, { count: 16, color: 0xffd36b, speed: 280, size: 3.5 });
        fx.ring(e.x, e.y, 70, 0xfff0b0, 0.35);
        if (e.id === me) {
          fx.float(e.x, e.y - 50, `EGG ${e.hits}/${CONFIG.egg.hitsToWin}`, '#ffd36b', 34);
          this.shake({ ms: 140, intensity: 0.01 });
          this.freeze = Math.max(this.freeze, JUICE.pauseHit);
        }
        break;
      }
      case 'eggLoss': {
        if (e.id === me) {
          const p = swimmers[me]!;
          fx.float(p.x, p.y - 44, 'LOST AN EGG HIT!', '#ff6b7a', 28);
        }
        break;
      }
      case 'eggPulse': {
        fx.ring(e.x, e.y, e.radius, 0xffd36b, 0.6);
        fx.ring(e.x, e.y, e.radius * 0.55, 0xffffff, 0.4);
        fx.burst(e.x, e.y, { count: 24, color: 0xffd36b, speed: 360, size: 3.5 });
        const p = swimmers[this.followId()]!;
        if (Math.hypot(p.x - e.x, p.y - e.y) < e.radius * 1.3) this.shake({ ms: 220, intensity: 0.014 });
        break;
      }
      case 'secondWind': {
        fx.ring(e.x, e.y, 90, 0xffd36b, 0.5);
        fx.burst(e.x, e.y, { count: 26, color: 0xffd36b, speed: 320, size: 4 });
        if (e.id === me) {
          fx.float(e.x, e.y - 50, 'SECOND WIND!', '#ffd36b', 38);
          this.hud.report('Second Wind! You get one more try');
          this.shake({ ms: 200, intensity: 0.012 });
          this.snapCamera();
        }
        break;
      }
      case 'win': {
        const w = swimmers[e.id]!;
        this.ended = true;
        this.slowUntil = this.time.now + FINISH.slowMs;
        this.resultAt = this.time.now + FINISH.cardMs;
        this.zoomTarget = FINISH.zoom;
        fx.ring(this.match.state.egg.x, this.match.state.egg.y, CONFIG.egg.winRippleRadius, 0xfff0b0, 0.9);
        fx.burst(w.x, w.y, { count: 50, color: 0xffd36b, speed: 420, size: 4.5, life: 0.9 });
        this.shake({ ms: 380, intensity: 0.02 });
        this.hud.showBanner(e.reason === 'egg' ? 'THE EGG HATCHES!' : "TIME'S UP!", '#ffd36b');
        this.hud.report(e.reason === 'egg' ? `${this.name(e.id)} broke the egg!` : `${this.name(e.id)} was furthest ahead`);
        break;
      }
      case 'knockout': {
        const v = swimmers[e.victim]!;
        fx.burst(v.x, v.y, { count: 28, color: e.victim === me ? 0xffd166 : 0xdfe6ff, speed: 300, size: 4, life: 0.7 });
        this.hud.report(this.koLine(e.cause, e.by, e.victim));
        if (e.by === me) {
          this.knockouts++;
          fx.float(v.x, v.y - 40, 'BONKED!', '#ffd166', 38);
          this.freeze = Math.max(this.freeze, JUICE.pauseKnockout);
        }
        if (e.victim === me) this.onPlayerKnockedOut(e.by);
        break;
      }
    }
  }

  /** One feed line: who did what to whom. */
  private koLine(cause: KnockoutCause, by: number, victim: number): string {
    const v = this.name(victim);
    const a = by >= 0 ? this.name(by) : '';
    if (by >= 0) {
      switch (cause) {
        case 'acid': return `${a} pushed ${v} into acid`;
        case 'tide': return `${a} shoved ${v} into the tide`;
        case 'cell': return `${a} fed ${v} to a white cell`;
        case 'wallSlam': return `${a} slammed ${v} into a wall`;
        default: return `${a} bonked ${v}`;
      }
    }
    switch (cause) {
      case 'acid': return `${v} melted in acid`;
      case 'tide': return `${v} was swept away`;
      case 'cell': return `${v} got eaten`;
      case 'wallSlam': return `${v} hit the wall too hard`;
      default: return `${v} fizzled out`;
    }
  }

  private onPlayerKnockedOut(by: number): void {
    this.shake(JUICE.shakeKnockedOut);
    this.freeze = Math.max(this.freeze, JUICE.pauseKnockout);
    this.cardAt = this.time.now + CARD_DELAY_MS;
    this.hud.showKnockedOut(by >= 0 ? this.name(by) : null);
  }

  /** Plain-text result card: who won, your placing, and what you earned. */
  private showResult(): void {
    const st = this.match.state;
    const me = this.match.playerId;
    const player = st.swimmers[me]!;
    const order = placings(st);
    const place = order.indexOf(me) + 1;
    const won = st.winner === me;
    const winnerName = this.name(st.winner);

    const title = won ? "YOU'RE BORN!" : st.endReason === 'time' ? "TIME'S UP!" : `${winnerName} WON`;
    const lines: string[] = [];
    if (won) lines.push(st.endReason === 'egg' ? 'You broke the egg first!' : 'You were furthest ahead!');
    else lines.push(st.endReason === 'egg' ? `${winnerName} broke the egg first.` : `${winnerName} was furthest ahead.`);
    lines.push(`You placed ${ordinal(place)} of ${st.swimmers.length}`);
    const seconds = Math.round(st.finishedAt);
    lines.push(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}  ·  Knockouts ${this.knockouts}  ·  Egg hits ${player.eggHits}`);

    let coins = (won ? 100 : place <= 3 ? 50 : place <= 10 ? 25 : 10) + this.knockouts * 10 + player.coins;
    if (this.backedId >= 0) {
      if (this.backedId === st.winner) {
        coins += GODPARENT_COINS;
        lines.push(`Your godchild ${this.name(this.backedId)} won!  +${GODPARENT_COINS} bonus`);
      } else lines.push(`You cheered for ${this.name(this.backedId)}.`);
    }
    if (this.replayMode) lines.push('(replay)');
    else {
      const total = addCoins(coins);
      lines.push(`Coins +${coins}  (total ${total})`);
      saveReplay(this.local.log);
    }
    this.cardAt = this.time.now + CARD_DELAY_MS;
    this.hud.showResult(title, won ? '#ffd36b' : '#ffffff', lines.join('\n'));
  }

  private name(id: number, asObject = false): string {
    return swimmerName(id, this.match.playerId, asObject);
  }

  private shake(s: { ms: number; intensity: number }): void {
    this.cameras.main.shake(s.ms, s.intensity, true);
  }

  private playerPose(): Pose {
    return this.poses[this.match.playerId]!;
  }

  private player() {
    return this.match.state.swimmers[this.match.playerId]!;
  }

  /** Who the camera is on: you, else who you are cheering for, else the leader; the winner at the finish. */
  private followId(): number {
    const st = this.match.state;
    const me = st.swimmers[this.match.playerId]!;
    if (st.phase === 'finished' && st.winner >= 0) return st.winner;
    if (me.alive) return me.id;
    const backed = st.swimmers[this.backedId];
    if (backed?.alive) return backed.id;
    const lead = st.swimmers[st.leader];
    return lead?.alive ? lead.id : me.id;
  }

  private snapCamera(): void {
    const pose = this.poses[this.followId()]!;
    this.camX = this.cameraTargetX(pose.x, pose.y);
    this.camY = pose.y - this.viewHeight() * CAMERA.aheadFraction;
  }

  private updateCamera(dt: number): void {
    const id = this.followId();
    const pose = this.poses[id]!;
    const p = this.match.state.swimmers[id]!;
    const st = this.match.state;
    // In the arena: pull back, and lean the view toward the egg so it stays on screen.
    const inEggRoom = st.phase === 'racing' && inArena(st, p);
    if (st.phase === 'racing') this.zoomTarget = inEggRoom ? ARENA_ZOOM : CAMERA.zoom;
    const eggDist = Math.hypot(st.egg.x - pose.x, st.egg.y - pose.y);
    const lean = inEggRoom ? clamp((1100 - eggDist) / 600, 0, 1) * 0.55 : 0;
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-3 * dt));
    this.cameras.main.setZoom(this.zoom);
    const aheadX = pose.x + p.vx * CAMERA.leadSeconds;
    const aheadY = pose.y + p.vy * CAMERA.leadSeconds - this.viewHeight() * CAMERA.aheadFraction * (1 - lean);
    const targetX = this.cameraTargetX(aheadX + (st.egg.x - aheadX) * lean, pose.y);
    const targetY = aheadY + (st.egg.y - aheadY) * lean;
    const k = 1 - Math.exp(-CAMERA.response * dt);
    this.camX += (targetX - this.camX) * k;
    this.camY += (targetY - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
  }

  /** Follow sideways only as far as needed to keep the walls in view. */
  private cameraTargetX(x: number, y = this.poses[this.followId()]!.y): number {
    const half = halfWidthAt(this.match.state.track, y) + CAMERA.wallMargin;
    const maxOffset = Math.max(0, half - this.scale.width / this.zoom / 2);
    return clamp(x, -maxOffset, maxOffset);
  }

  /** Visible world height. */
  private viewHeight(): number {
    return this.scale.height / this.zoom;
  }

  /** Colour mood follows the player's stage; announce each new stage once. */
  private updateMood(): void {
    const track = this.match.state.track;
    const y = this.poses[this.followId()]!.y;
    moodAt(track, y, this.mood);
    this.cameras.main.setBackgroundColor(this.mood.bg);
    this.backdrop.tint(this.mood.motes);
    this.backdrop.tintTissue(this.mood.tissue);

    const section = sectionAt(track, y);
    if (section.stage !== this.stage) {
      const first = this.stage < 0;
      this.stage = section.stage;
      if (!first || section.stage > 0) this.hud.showBanner(section.name.toUpperCase(), hex(MOODS[section.stage]!.edge));
      else this.hud.showBanner(section.name.toUpperCase(), hex(MOODS[0]!.edge));
    }
  }

  private progress() {
    const t = this.match.state.track;
    const span = t.bottom - t.top;
    const f = (y: number) => (t.bottom - y) / span;
    let leader = -1;
    let best = Infinity;
    for (const s of this.match.state.swimmers) if (s.alive && s.y < best) { best = s.y; leader = s.id; }
    const me = this.match.state.swimmers[this.match.playerId]!;
    const egg = this.match.state.egg;
    const mePose = this.playerPose();
    let eggBest = 0;
    let eggBestName = '';
    for (const s of this.match.state.swimmers) {
      if (s.alive && s.id !== me.id && s.eggHits > eggBest) {
        eggBest = s.eggHits;
        eggBestName = this.name(s.id);
      }
    }
    return {
      player: f(this.playerPose().y),
      leader: leader === this.match.playerId ? -1 : f(best),
      tide: f(this.match.state.tide.y),
      eggMine: me.eggHits,
      eggBest,
      eggBestName,
      showEgg: me.alive && (me.eggHits > 0 || eggBest > 0 || inArena(this.match.state, me)),
      eggNear: this.match.state.phase === 'racing' && Math.hypot(egg.x - mePose.x, egg.y - mePose.y) < EGG_NEAR,
      eggArrow: this.eggArrow(mePose),
    };
  }

  /** Where on the screen edge to point at the egg, or null if it is on screen or far away. */
  private eggArrow(from: Pose): { x: number; y: number; angle: number } | null {
    const st = this.match.state;
    if (st.phase !== 'racing' || st.egg.r <= 0) return null;
    const dist = Math.hypot(st.egg.x - from.x, st.egg.y - from.y);
    if (dist > EGG_ARROW_RANGE) return null;
    const cam = this.cameras.main;
    const view = cam.worldView;
    const w = this.scale.width;
    const h = this.scale.height;
    // World to screen for the zoomed main camera.
    const sx = (st.egg.x - view.x) * this.zoom;
    const sy = (st.egg.y - view.y) * this.zoom;
    const margin = 70;
    if (sx > margin && sx < w - margin && sy > margin + 40 && sy < h - margin - 120) return null; // already visible
    const cx = w / 2;
    const cy = h / 2;
    const dx = sx - cx;
    const dy = sy - cy;
    const len = Math.hypot(dx, dy) || 1;
    // Slide along the direction until it hits the inset screen rectangle.
    const halfW = w / 2 - margin;
    const halfH = h / 2 - margin - 70;
    const t = Math.min(dx !== 0 ? halfW / Math.abs(dx) : Infinity, dy !== 0 ? halfH / Math.abs(dy) : Infinity);
    return { x: cx + dx * t, y: cy + dy * t + 20, angle: Math.atan2(dy / len, dx / len) };
  }

  /** Most egg progress anyone has, for the egg's cracks. */
  private maxEggHits(): number {
    let m = 0;
    for (const s of this.match.state.swimmers) if (s.alive) m = Math.max(m, s.eggHits);
    return m;
  }

  private drawOverlay(dt: number): void {
    const g = this.stickGfx.clear();
    const stick = this.controls.stick;
    if (stick.active) {
      g.lineStyle(3, 0xffffff, 0.25);
      g.strokeCircle(stick.baseX, stick.baseY, STICK_RADIUS);
      g.fillStyle(0xffffff, 0.08);
      g.fillCircle(stick.baseX, stick.baseY, STICK_RADIUS);
      g.fillStyle(0xffffff, 0.45);
      g.fillCircle(stick.knobX, stick.knobY, 34);
    }

    if (this.controls.touched && !this.hintFading) {
      this.hintFading = true;
      this.tweens.add({ targets: this.hint, alpha: 0, delay: HINT_FADE_DELAY_MS, duration: 600 });
    }

    const p = this.player();
    this.atmosphere.update(this.scale.width, this.scale.height, this.mood, p.vx, p.vy, CONFIG.swim.maxSpeed, this.time.now / 1000, p.dashTime > 0);
    this.hud.update(p, this.controls.dashButton, this.controls.itemButton, this.controls.dpad, dt, this.progress());
    this.drawTideAlarm(g, p.y, dt);
    const alive = this.match.state.swimmers.filter((s) => s.alive).length;
    this.debugText.setText(
      `${alive} alive · speed ${Math.round(Math.hypot(p.vx, p.vy))} · ${Math.round(this.game.loop.actualFps)} fps · seed ${this.match.state.seed}`,
    );
  }

  /** Red-green edge glow that grows as the acid closes in. */
  private drawTideAlarm(g: Phaser.GameObjects.Graphics, playerY: number, dt: number): void {
    const gap = this.match.state.tide.y - playerY; // px between the tide front and you
    const want = p01((700 - gap) / 700);
    this.tideAlarm += (want - this.tideAlarm) * (1 - Math.exp(-5 * dt));
    if (this.tideAlarm < 0.02) return;
    const w = this.scale.width;
    const h = this.scale.height;
    const pulse = 0.75 + 0.25 * Math.sin(this.time.now / (260 - 160 * this.tideAlarm));
    const a = this.tideAlarm * 0.35 * pulse;
    const edge = 70 * this.tideAlarm + 20;
    g.fillStyle(0x3dff7a, a);
    g.fillRect(0, h - edge * 2.4, w, edge * 2.4);
    g.fillStyle(0xff3b4a, a * 0.5);
    g.fillRect(0, 0, edge * 0.5, h);
    g.fillRect(w - edge * 0.5, 0, edge * 0.5, h);
  }

  private layout(gameSize: Phaser.Structs.Size): void {
    this.backdrop.resize(gameSize.width, gameSize.height);
    this.hud.layout(gameSize.width, gameSize.height, {
      dpad: (x, y, r) => this.controls.setDPad(x, y, r),
      dash: (x, y, r) => this.controls.setDashButton(x, y, r),
      item: (x, y, r) => this.controls.setItemButton(x, y, r),
    });
    this.hint.setPosition(gameSize.width / 2, gameSize.height * 0.88);
    this.hint.setWordWrapWidth(gameSize.width - 64);
    this.debugText.y = gameSize.height - 12;
    // On touch the bottom edge belongs to the controls; the debug line would sit under them.
    this.debugText.setVisible(!this.sys.game.device.input.touch);
  }
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const p01 = (n: number): number => clamp(n, 0, 1);
