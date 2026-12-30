import Phaser from 'phaser';
import { CONFIG, clamp } from '@youexist/shared';
import { Controls, STICK_RADIUS } from '../input/Controls';
import { LocalMatch, type MatchConnection, type Pose } from '../match/LocalMatch';
import { Backdrop } from '../render/Backdrop';
import { SwimmerRenderer } from '../render/SwimmerRenderer';
import { drawTrack } from '../render/drawTrack';

const CAMERA = {
  /** Look this many seconds ahead along the player's velocity. */
  leadSeconds: 0.35,
  /** How quickly the camera catches up (1/s). */
  response: 6,
  /** Keep the player below centre so you see more track ahead. */
  aheadFraction: 0.12,
  /** Extra world shown beyond the walls before the camera stops sliding sideways. */
  wallMargin: 60,
} as const;

const HINT_FADE_DELAY_MS = 2500;

export class MatchScene extends Phaser.Scene {
  private match!: MatchConnection;
  private controls!: Controls;
  private backdrop!: Backdrop;
  private swimmerRenderer!: SwimmerRenderer;
  private trackGfx!: Phaser.GameObjects.Graphics;
  private swimmerGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;
  private debugText!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private hintFading = false;
  private poses: Pose[] = [];
  private camX = 0;
  private camY = 0;

  constructor() {
    super('Match');
  }

  create(): void {
    this.match = new LocalMatch(Date.now() >>> 0);
    this.poses = this.match.state.swimmers.map((s) => ({ x: s.x, y: s.y, angle: s.angle }));
    this.controls = new Controls(this);
    this.swimmerRenderer = new SwimmerRenderer(this.match.state.swimmers.length);

    this.backdrop = new Backdrop(this);
    this.trackGfx = this.add.graphics();
    this.swimmerGfx = this.add.graphics();
    this.hudGfx = this.add.graphics().setScrollFactor(0);

    const touch = this.sys.game.device.input.touch;
    this.hint = this.add
      .text(0, 0, touch ? 'Drag anywhere to swim' : 'Move the mouse to swim  ·  WASD works too', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '26px',
        color: '#ffffff',
        align: 'center',
      })
      .setOrigin(0.5)
      .setAlpha(0.85)
      .setScrollFactor(0);

    this.debugText = this.add
      .text(16, 0, '', { fontFamily: 'ui-monospace, monospace', fontSize: '16px', color: '#cfd8ff' })
      .setOrigin(0, 1)
      .setAlpha(0.7)
      .setScrollFactor(0);

    const player = this.playerPose();
    this.camX = this.cameraTargetX(player.x);
    this.camY = player.y - this.scale.height * CAMERA.aheadFraction;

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
    for (const s of this.match.state.swimmers) this.match.pose(s.id, alpha, this.poses[s.id]!);

    this.updateCamera(dt);
    this.backdrop.update(camera);

    this.trackGfx.clear();
    drawTrack(this.trackGfx, camera);
    this.swimmerGfx.clear();
    this.swimmerRenderer.draw(this.swimmerGfx, this.match.state.swimmers, this.poses, this.match.playerId, dt);
    this.drawHud();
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
    const targetY = pose.y + p.vy * CAMERA.leadSeconds - this.scale.height * CAMERA.aheadFraction;
    const k = 1 - Math.exp(-CAMERA.response * dt);
    this.camX += (targetX - this.camX) * k;
    this.camY += (targetY - this.camY) * k;
    this.cameras.main.centerOn(this.camX, this.camY);
  }

  /** Follow sideways only as far as needed to keep the walls in view. */
  private cameraTargetX(x: number): number {
    const half = CONFIG.track.width / 2 + CAMERA.wallMargin;
    const maxOffset = Math.max(0, half - this.scale.width / 2);
    return clamp(x, -maxOffset, maxOffset);
  }

  private drawHud(): void {
    const g = this.hudGfx.clear();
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
    this.debugText.setText(
      `seed ${this.match.state.seed} · tick ${this.match.state.tick} · speed ${Math.round(Math.hypot(p.vx, p.vy))} · ${Math.round(this.game.loop.actualFps)} fps`,
    );
  }

  private layout(gameSize: Phaser.Structs.Size): void {
    this.backdrop.resize(gameSize.width, gameSize.height);
    this.hint.setPosition(gameSize.width / 2, gameSize.height * 0.9);
    this.hint.setWordWrapWidth(gameSize.width - 64);
    this.debugText.y = gameSize.height - 12;
  }
}
