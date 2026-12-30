import Phaser from 'phaser';
import {
  CONFIG,
  SIM_DT,
  advanceFrame,
  createFixedLoop,
  createMatch,
  step,
  type FixedLoop,
  type MatchState,
} from '@youexist/shared';

const COLORS = {
  head: 0xf4f7ff,
  headShade: 0xb9c6ff,
  player: 0xffd166,
  tail: 0xdfe6ff,
  hud: '#cfd8ff',
} as const;

const HEAD_RADIUS = 11;
const TAIL_LENGTH = 34;
const TAIL_SEGMENTS = 10;

/**
 * Milestone 1.1 placeholder: shows the start grid from the shared sim and
 * runs the fixed 30 Hz loop. Real movement and input arrive in 1.2.
 */
export class MatchScene extends Phaser.Scene {
  private match!: MatchState;
  private loop!: FixedLoop;
  private gfx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Text;
  private title!: Phaser.GameObjects.Text;
  private readonly tailPoints = Array.from(
    { length: TAIL_SEGMENTS + 1 },
    () => new Phaser.Math.Vector2(),
  );

  constructor() {
    super('Match');
  }

  create(): void {
    this.match = createMatch(Date.now() >>> 0, [0]);
    this.loop = createFixedLoop(SIM_DT, CONFIG.sim.maxStepsPerFrame);

    this.drawBackdrop();
    this.gfx = this.add.graphics();

    this.title = this.add
      .text(0, 48, 'MICROSCOPIC BATTLE ROYALE', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0);

    this.hud = this.add
      .text(16, 0, '', {
        fontFamily: 'ui-monospace, monospace',
        fontSize: '16px',
        color: COLORS.hud,
      })
      .setOrigin(0, 1)
      .setScrollFactor(0);

    // The Scale Manager outlives the scene, so remove the listener on shutdown.
    this.layout(this.scale.gameSize);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    });
  }

  private layout(gameSize: Phaser.Structs.Size): void {
    this.title.x = gameSize.width / 2;
    this.hud.y = gameSize.height - 16;
    this.cameras.main.centerOn(0, 100);
  }

  override update(_time: number, deltaMs: number): void {
    const { steps } = advanceFrame(this.loop, deltaMs / 1000);
    for (let i = 0; i < steps; i++) step(this.match, new Map(), SIM_DT);

    this.drawSwimmers(this.time.now / 1000);
    this.hud.setText(
      `seed ${this.match.seed}  ·  tick ${this.match.tick}  ·  ${this.match.time.toFixed(1)}s  ·  ${Math.round(this.game.loop.actualFps)} fps`,
    );
  }

  private drawBackdrop(): void {
    // Deterministic decoration only, so no Math.random here either.
    const g = this.add.graphics().setScrollFactor(0.3);
    for (let i = 0; i < 70; i++) {
      const x = ((i * 397) % 1400) - 700;
      const y = ((i * 613) % 2000) - 900;
      const r = 2 + (i % 5) * 2;
      g.fillStyle(0x3a4a9a, 0.08 + (i % 4) * 0.04);
      g.fillCircle(x, y, r);
    }
  }

  private drawSwimmers(seconds: number): void {
    const g = this.gfx.clear();
    for (const s of this.match.swimmers) {
      const isPlayer = !s.isBot;
      const dirX = Math.cos(s.angle);
      const dirY = Math.sin(s.angle);
      // Perpendicular to the swim direction, for the tail wiggle.
      const perpX = -dirY;
      const perpY = dirX;

      // Tail: a sine wave behind the head; amplitude grows toward the tip.
      const points = this.tailPoints;
      for (let i = 0; i <= TAIL_SEGMENTS; i++) {
        const t = i / TAIL_SEGMENTS;
        const along = HEAD_RADIUS * 0.6 + t * TAIL_LENGTH;
        const wave = Math.sin(seconds * 10 + s.id - t * 6) * 6 * t;
        points[i]!.set(s.x - dirX * along + perpX * wave, s.y - dirY * along + perpY * wave);
      }
      g.lineStyle(3, isPlayer ? COLORS.player : COLORS.tail, 0.85);
      g.strokePoints(points, false);

      // Head: soft glow, body, highlight.
      g.fillStyle(isPlayer ? COLORS.player : COLORS.headShade, 0.18);
      g.fillCircle(s.x, s.y, HEAD_RADIUS * 1.9);
      g.fillStyle(isPlayer ? COLORS.player : COLORS.head, 1);
      g.fillCircle(s.x, s.y, HEAD_RADIUS);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(s.x - 3, s.y - 4, HEAD_RADIUS * 0.3);
    }
  }
}
