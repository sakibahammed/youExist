import Phaser from 'phaser';
import { CONFIG, type Swimmer } from '@youexist/shared';
import type { Pose } from '../match/LocalMatch';

const COLORS = {
  head: 0xf4f7ff,
  glow: 0xb9c6ff,
  player: 0xffd166,
  tail: 0xdfe6ff,
} as const;

const HEAD_RADIUS = CONFIG.swimmer.radius;
const TAIL_LENGTH = 34;
const TAIL_SEGMENTS = 10;
/** Tail beats per second at rest and extra per px/s of speed. */
const TAIL_IDLE_RATE = 5;
const TAIL_SPEED_RATE = 0.06;

/** Placeholder swimmers: glowing head plus a code-drawn sine-wave tail. */
export class SwimmerRenderer {
  private readonly tailPhase: Float64Array;
  private readonly points = Array.from({ length: TAIL_SEGMENTS + 1 }, () => new Phaser.Math.Vector2());

  constructor(count: number) {
    this.tailPhase = new Float64Array(count);
  }

  draw(
    g: Phaser.GameObjects.Graphics,
    swimmers: readonly Swimmer[],
    poses: readonly Pose[],
    playerId: number,
    frameSeconds: number,
  ): void {
    for (const s of swimmers) {
      if (s.id !== playerId) this.drawOne(g, s, poses[s.id]!, false, frameSeconds);
    }
    const player = swimmers[playerId];
    if (player) this.drawOne(g, player, poses[playerId]!, true, frameSeconds);
  }

  private drawOne(
    g: Phaser.GameObjects.Graphics,
    s: Swimmer,
    pose: Pose,
    isPlayer: boolean,
    frameSeconds: number,
  ): void {
    const speed = Math.hypot(s.vx, s.vy);
    const speedRatio = Math.min(1, speed / CONFIG.swim.maxSpeed);
    // Tail beats faster the faster you swim; a lazy wiggle when idle.
    this.tailPhase[s.id] = (this.tailPhase[s.id]! + frameSeconds * (TAIL_IDLE_RATE + speed * TAIL_SPEED_RATE)) % 1000;
    const phase = this.tailPhase[s.id]! + s.id;

    const dirX = Math.cos(pose.angle);
    const dirY = Math.sin(pose.angle);
    const amplitude = 4 + speedRatio * 4;

    for (let i = 0; i <= TAIL_SEGMENTS; i++) {
      const t = i / TAIL_SEGMENTS;
      const along = HEAD_RADIUS * 0.6 + t * TAIL_LENGTH * (1 + speedRatio * 0.15);
      const wave = Math.sin(phase * Math.PI * 2 - t * 6) * amplitude * t;
      this.points[i]!.set(pose.x - dirX * along - dirY * wave, pose.y - dirY * along + dirX * wave);
    }
    g.lineStyle(3, isPlayer ? COLORS.player : COLORS.tail, 0.85);
    g.strokePoints(this.points, false);

    g.fillStyle(isPlayer ? COLORS.player : COLORS.glow, isPlayer ? 0.22 : 0.15);
    g.fillCircle(pose.x, pose.y, HEAD_RADIUS * 1.9);
    g.fillStyle(isPlayer ? COLORS.player : COLORS.head, 1);
    g.fillCircle(pose.x, pose.y, HEAD_RADIUS);
    // Highlight sits toward the front so the head reads as pointing somewhere.
    g.fillStyle(0xffffff, 0.85);
    g.fillCircle(pose.x + dirX * 3 - 2, pose.y + dirY * 3 - 3, HEAD_RADIUS * 0.3);
  }
}
