import Phaser from 'phaser';
import { CONFIG, clamp, halfWidthAt, sectionAt, skillFor, swimmerName, type KnockoutCause, type MatchEvent, type Persona } from '@youexist/shared';
import { Controls, STICK_RADIUS } from '../input/Controls';
import { LocalMatch, type MatchConnection, type Pose } from '../match/LocalMatch';
import { Backdrop } from '../render/Backdrop';
import { Effects } from '../render/Effects';
import { Hud } from '../render/Hud';
import { ITEM_STYLES } from '../render/itemStyle';
import { recordMatchStarted } from '../progress';
import { SwimmerRenderer } from '../render/SwimmerRenderer';
import { MOODS, moodAt, type Mood } from '../render/moods';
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
const RESTART_DELAY_MS = 900;

export class MatchScene extends Phaser.Scene {
  private match!: MatchConnection;
  private controls!: Controls;
  private backdrop!: Backdrop;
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

  constructor() {
    super('Match');
  }

  create(): void {
    this.hintFading = false;
    this.freeze = 0;
    // Bots start gentle and get tougher as this device plays more matches.
    const played = recordMatchStarted() - 1;
    this.match = new LocalMatch(Date.now() >>> 0, 'ai', skillFor(played));
    this.tints = this.match.state.brains.map((b) => (b ? PERSONA_TINTS[b.persona] : 0));
    this.poses = this.match.state.swimmers.map((s) => ({ x: s.x, y: s.y, angle: s.angle }));
    this.cellPoses = this.match.state.cells.map((c) => ({ x: c.x, y: c.y, angle: 0 }));
    this.stage = -1;
    this.tideAlarm = 0;
    this.controls = new Controls(this);
    this.swimmerRenderer = new SwimmerRenderer(this.match.state.swimmers.length);

    this.backdrop = new Backdrop(this);
    this.trackRenderer = new TrackRenderer(this, this.match.state.track);
    this.swimmerGfx = this.add.graphics().setDepth(2);
    this.effects = new Effects(this);
    this.stickGfx = this.add.graphics().setScrollFactor(0);

    const touch = this.sys.game.device.input.touch;
    this.hud = new Hud(this, touch);
    this.hint = this.add
      .text(
        0,
        0,
        touch
          ? 'Drag anywhere to swim\nTap DASH to bump  ·  grab bubbles for items'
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
    const ui = [this.stickGfx, this.hint, this.debugText, ...this.hud.objects()];
    this.cameras.main.setZoom(CAMERA.zoom).ignore(ui);
    this.cameras
      .add(0, 0, this.scale.width, this.scale.height, false, 'ui')
      .ignore([...this.backdrop.objects(), ...this.trackRenderer.objects(), this.swimmerGfx, ...this.effects.objects()]);
    const player = this.playerPose();
    this.camX = this.cameraTargetX(player.x);
    this.camY = player.y - this.viewHeight() * CAMERA.aheadFraction;

    // The Scale Manager outlives the scene, so remove the listener on shutdown.
    this.layout(this.scale.gameSize);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    });
  }

  override update(): void {
    // Raw frame time, not Phaser's smoothed delta: the fixed-step accumulator already
    // absorbs jitter, and smoothing would make sim time drift from real time on slow
    // devices (fatal for multiplayer sync). Long stalls are capped by maxStepsPerFrame.
    const dt = this.game.loop.rawDelta / 1000;
    const camera = this.cameras.main;

    const before = this.playerPose();
    this.match.setInput(this.controls.read(before.x, before.y, camera));
    const alpha = this.match.update(dt);
    for (const e of this.match.drainEvents()) this.onEvent(e);

    if (this.freeze > 0) {
      this.freeze -= dt;
    } else {
      for (const s of this.match.state.swimmers) this.match.pose(s.id, alpha, this.poses[s.id]!);
      for (const c of this.match.state.cells) this.match.cellPose(c.id, alpha, this.cellPoses[c.id]!);
    }

    this.updateCamera(dt);
    this.updateMood();
    this.backdrop.update(camera);

    const tideY = this.match.tideY(alpha);
    this.trackRenderer.draw(camera, this.mood, this.time.now / 1000, tideY, this.cellPoses, this.match.state.cells, this.match.state.pickups);
    this.swimmerGfx.clear();
    const state = this.match.state;
    this.swimmerRenderer.draw(this.swimmerGfx, state.swimmers, this.poses, this.match.playerId, dt, state.leader, this.tints);
    for (const d of state.decoys) this.swimmerRenderer.drawDecoy(this.swimmerGfx, d, alpha, dt);
    for (const b of state.blobs) this.swimmerRenderer.drawBlob(this.swimmerGfx, b, alpha);
    this.effects.update(dt);
    this.drawOverlay(dt);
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
      case 'knockout': {
        const v = swimmers[e.victim]!;
        fx.burst(v.x, v.y, { count: 28, color: e.victim === me ? 0xffd166 : 0xdfe6ff, speed: 300, size: 4, life: 0.7 });
        this.hud.report(this.koLine(e.cause, e.by, e.victim));
        if (e.by === me) {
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
    this.hud.showKnockedOut(by >= 0 ? this.name(by) : null);
    this.time.delayedCall(RESTART_DELAY_MS, () => {
      const restart = () => this.scene.restart();
      this.input.once(Phaser.Input.Events.POINTER_DOWN, restart);
      this.input.keyboard?.once('keydown-SPACE', restart);
    });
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

  private updateCamera(dt: number): void {
    const pose = this.playerPose();
    const p = this.player();
    const targetX = this.cameraTargetX(pose.x + p.vx * CAMERA.leadSeconds, pose.y);
    const targetY = pose.y + p.vy * CAMERA.leadSeconds - this.viewHeight() * CAMERA.aheadFraction;
    const k = 1 - Math.exp(-CAMERA.response * dt);
    this.camX += (targetX - this.camX) * k;
    this.camY += (targetY - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
  }

  /** Follow sideways only as far as needed to keep the walls in view. */
  private cameraTargetX(x: number, y = this.playerPose().y): number {
    const half = halfWidthAt(this.match.state.track, y) + CAMERA.wallMargin;
    const maxOffset = Math.max(0, half - this.scale.width / CAMERA.zoom / 2);
    return clamp(x, -maxOffset, maxOffset);
  }

  /** Visible world height. */
  private viewHeight(): number {
    return this.scale.height / CAMERA.zoom;
  }

  /** Colour mood follows the player's stage; announce each new stage once. */
  private updateMood(): void {
    const track = this.match.state.track;
    const y = this.playerPose().y;
    moodAt(track, y, this.mood);
    this.cameras.main.setBackgroundColor(this.mood.bg);
    this.backdrop.tint(this.mood.motes);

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
    return {
      player: f(this.playerPose().y),
      leader: leader === this.match.playerId ? -1 : f(best),
      tide: f(this.match.state.tide.y),
    };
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
    this.hud.update(p, this.controls.dashButton, this.controls.itemButton, dt, this.progress());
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
      dash: (x, y, r) => this.controls.setDashButton(x, y, r),
      item: (x, y, r) => this.controls.setItemButton(x, y, r),
    });
    this.hint.setPosition(gameSize.width / 2, gameSize.height * 0.88);
    this.hint.setWordWrapWidth(gameSize.width - 64);
    this.debugText.y = gameSize.height - 12;
  }
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const p01 = (n: number): number => clamp(n, 0, 1);
