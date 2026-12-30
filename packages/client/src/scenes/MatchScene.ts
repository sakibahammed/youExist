import Phaser from 'phaser';
import { CONFIG, clamp, type MatchEvent } from '@youexist/shared';
import { Controls, STICK_RADIUS } from '../input/Controls';
import { LocalMatch, type MatchConnection, type Pose } from '../match/LocalMatch';
import { Backdrop } from '../render/Backdrop';
import { Effects } from '../render/Effects';
import { Hud } from '../render/Hud';
import { SwimmerRenderer } from '../render/SwimmerRenderer';
import { drawTrack } from '../render/drawTrack';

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

const HINT_FADE_DELAY_MS = 3500;
const RESTART_DELAY_MS = 900;

export class MatchScene extends Phaser.Scene {
  private match!: MatchConnection;
  private controls!: Controls;
  private backdrop!: Backdrop;
  private swimmerRenderer!: SwimmerRenderer;
  private effects!: Effects;
  private hud!: Hud;
  private trackGfx!: Phaser.GameObjects.Graphics;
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
    this.match = new LocalMatch(Date.now() >>> 0);
    this.poses = this.match.state.swimmers.map((s) => ({ x: s.x, y: s.y, angle: s.angle }));
    this.controls = new Controls(this);
    this.swimmerRenderer = new SwimmerRenderer(this.match.state.swimmers.length);

    this.backdrop = new Backdrop(this);
    this.trackGfx = this.add.graphics();
    this.swimmerGfx = this.add.graphics();
    this.effects = new Effects(this);
    this.stickGfx = this.add.graphics().setScrollFactor(0);

    const touch = this.sys.game.device.input.touch;
    this.hud = new Hud(this, touch);
    this.hint = this.add
      .text(
        0,
        0,
        touch
          ? 'Drag anywhere to swim\nTap DASH to bump someone'
          : 'Move the mouse to swim  ·  WASD works too\nClick or Space to DASH into someone',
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
      .ignore([...this.backdrop.objects(), this.trackGfx, this.swimmerGfx, ...this.effects.objects()]);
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
    }

    this.updateCamera(dt);
    this.backdrop.update(camera);

    this.trackGfx.clear();
    drawTrack(this.trackGfx, camera);
    this.swimmerGfx.clear();
    this.swimmerRenderer.draw(this.swimmerGfx, this.match.state.swimmers, this.poses, this.match.playerId, dt);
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
      case 'knockout': {
        const v = swimmers[e.victim]!;
        fx.burst(v.x, v.y, { count: 28, color: e.victim === me ? 0xffd166 : 0xdfe6ff, speed: 300, size: 4, life: 0.7 });
        this.hud.report(
          e.by >= 0 ? `${this.name(e.by)} bonked ${this.name(e.victim, true)}` : `${this.name(e.victim)} fizzled out`,
        );
        if (e.by === me) {
          fx.float(v.x, v.y - 40, 'BONKED!', '#ffd166', 38);
          this.freeze = Math.max(this.freeze, JUICE.pauseKnockout);
        }
        if (e.victim === me) this.onPlayerKnockedOut(e.by);
        break;
      }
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
    if (id === this.match.playerId) return asObject ? 'you' : 'You';
    return `Bot ${id}`;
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
    const targetX = this.cameraTargetX(pose.x + p.vx * CAMERA.leadSeconds);
    const targetY = pose.y + p.vy * CAMERA.leadSeconds - this.viewHeight() * CAMERA.aheadFraction;
    const k = 1 - Math.exp(-CAMERA.response * dt);
    this.camX += (targetX - this.camX) * k;
    this.camY += (targetY - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
  }

  /** Follow sideways only as far as needed to keep the walls in view. */
  private cameraTargetX(x: number): number {
    const half = CONFIG.track.width / 2 + CAMERA.wallMargin;
    const maxOffset = Math.max(0, half - this.scale.width / CAMERA.zoom / 2);
    return clamp(x, -maxOffset, maxOffset);
  }

  /** Visible world height. */
  private viewHeight(): number {
    return this.scale.height / CAMERA.zoom;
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
    this.hud.update(p, this.controls.dashButton, dt);
    const alive = this.match.state.swimmers.filter((s) => s.alive).length;
    this.debugText.setText(
      `${alive} alive · speed ${Math.round(Math.hypot(p.vx, p.vy))} · ${Math.round(this.game.loop.actualFps)} fps · seed ${this.match.state.seed}`,
    );
  }

  private layout(gameSize: Phaser.Structs.Size): void {
    this.backdrop.resize(gameSize.width, gameSize.height);
    this.hud.layout(gameSize.width, gameSize.height, (x, y, r) => this.controls.setDashButton(x, y, r));
    this.hint.setPosition(gameSize.width / 2, gameSize.height * 0.88);
    this.hint.setWordWrapWidth(gameSize.width - 64);
    this.debugText.y = gameSize.height - 12;
  }
}
