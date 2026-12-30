import Phaser from 'phaser';
import { CONFIG, type Swimmer } from '@youexist/shared';
import type { Pose } from '../match/LocalMatch';

const COLORS = {
  head: 0xf4f7ff,
  glow: 0xb9c6ff,
  player: 0xffd166,
  tail: 0xdfe6ff,
  dead: 0x6b7194,
  pupil: 0x1b1f3b,
  ready: 0x7cf2ff,
} as const;

const R = CONFIG.swimmer.radius;
const TAIL_LENGTH = 34;
const TAIL_SEGMENTS = 10;
/** Tail beats per second at rest and extra per px/s of speed. */
const TAIL_IDLE_RATE = 5;
const TAIL_SPEED_RATE = 0.06;
/** Squash/stretch spring: how fast it wobbles and settles. */
const SQUASH_FREQ = 22;
const SQUASH_DECAY = 9;

/** Placeholder swimmers: glowing head with eyes, plus a code-drawn sine-wave tail. */
export class SwimmerRenderer {
  private readonly tailPhase: Float64Array;
  /** Squash impulse per swimmer: amplitude and time since it started. */
  private readonly squashAmp: Float64Array;
  private readonly squashAge: Float64Array;
  private readonly points = Array.from({ length: TAIL_SEGMENTS + 1 }, () => new Phaser.Math.Vector2());
  private clock = 0;
  private playerWasReady = true;
  private readyFlash = 0;

  constructor(count: number) {
    this.tailPhase = new Float64Array(count);
    this.squashAmp = new Float64Array(count);
    this.squashAge = new Float64Array(count).fill(99);
  }

  /** Positive stretches along the heading (dash); negative squashes (impact). */
  impulse(id: number, amount: number): void {
    this.squashAmp[id] = amount;
    this.squashAge[id] = 0;
  }

  draw(
    g: Phaser.GameObjects.Graphics,
    swimmers: readonly Swimmer[],
    poses: readonly Pose[],
    playerId: number,
    frameSeconds: number,
  ): void {
    this.clock += frameSeconds;
    for (let i = 0; i < this.squashAge.length; i++) this.squashAge[i]! += frameSeconds;

    // Knocked-out swimmers underneath, then everyone else, then the player on top.
    for (const s of swimmers) if (!s.alive) this.drawOne(g, s, poses[s.id]!, false, frameSeconds);
    for (const s of swimmers) if (s.alive && s.id !== playerId) this.drawOne(g, s, poses[s.id]!, false, frameSeconds);
    const player = swimmers[playerId];
    if (player?.alive) {
      this.drawOne(g, player, poses[playerId]!, true, frameSeconds);
      this.drawCooldownRing(g, player, poses[playerId]!, frameSeconds);
    }
    for (const s of swimmers) if (s.alive) this.drawHealthBar(g, s, poses[s.id]!, s.id === playerId);
  }

  private drawOne(g: Phaser.GameObjects.Graphics, s: Swimmer, pose: Pose, isPlayer: boolean, dt: number): void {
    const speed = Math.hypot(s.vx, s.vy);
    const speedRatio = Math.min(1, speed / CONFIG.swim.maxSpeed);
    const dashing = s.dashTime > 0;
    const dizzy = s.knockTime > 0 || !s.alive;

    // Tail beats faster the faster you swim; frantic on a dash, lazy when idle.
    const rate = s.alive ? TAIL_IDLE_RATE + speed * TAIL_SPEED_RATE : 0.6;
    this.tailPhase[s.id] = (this.tailPhase[s.id]! + dt * rate) % 1000;
    const phase = this.tailPhase[s.id]! + s.id;

    const color = !s.alive ? COLORS.dead : isPlayer ? COLORS.player : COLORS.head;
    // Blink while immune after a hit, so it's clear you can't be hit again yet.
    const blink = s.invulnTime > 0 && Math.floor(this.clock * 16) % 2 === 0;
    const alpha = !s.alive ? 0.35 : blink ? 0.45 : 1;

    // Dash afterimages trail behind.
    if (dashing) {
      for (let i = 1; i <= 3; i++) {
        g.fillStyle(color, 0.16 / i);
        g.fillCircle(pose.x - (s.vx * i) / 45, pose.y - (s.vy * i) / 45, R * (1 - i * 0.1));
      }
    }

    g.save();
    g.translateCanvas(pose.x, pose.y);
    g.rotateCanvas(pose.angle);

    // Tail, in local space: along -x, waving in y.
    const amplitude = (4 + speedRatio * 4) * (dashing ? 1.3 : 1);
    for (let i = 0; i <= TAIL_SEGMENTS; i++) {
      const t = i / TAIL_SEGMENTS;
      const along = R * 0.6 + t * TAIL_LENGTH * (1 + speedRatio * 0.15);
      const wave = Math.sin(phase * Math.PI * 2 - t * 6) * amplitude * t;
      this.points[i]!.set(-along, wave);
    }
    g.lineStyle(3, isPlayer ? COLORS.player : s.alive ? COLORS.tail : COLORS.dead, 0.85 * alpha);
    g.strokePoints(this.points, false);

    g.fillStyle(isPlayer ? COLORS.player : COLORS.glow, (isPlayer ? 0.22 : 0.15) * alpha);
    g.fillCircle(0, 0, R * 1.9);

    // Head with squash and stretch.
    const age = this.squashAge[s.id]!;
    const sq = this.squashAmp[s.id]! * Math.exp(-age * SQUASH_DECAY) * Math.cos(age * SQUASH_FREQ);
    const stretch = (dashing ? 0.12 : 0) + sq;
    g.fillStyle(color, alpha);
    g.fillEllipse(0, 0, 2 * R * (1 + stretch), 2 * R * (1 - stretch * 0.6));
    g.fillStyle(0xffffff, 0.8 * alpha);
    g.fillCircle(R * 0.15, -R * 0.4, R * 0.28);

    this.drawEyes(g, dashing, dizzy, alpha);
    g.restore();
  }

  private drawEyes(g: Phaser.GameObjects.Graphics, angry: boolean, dizzy: boolean, alpha: number): void {
    const ex = R * 0.38;
    for (const side of [-1, 1]) {
      const ey = side * R * 0.42;
      if (dizzy) {
        const k = 2.6;
        g.lineStyle(2, COLORS.pupil, alpha);
        g.lineBetween(ex - k, ey - k, ex + k, ey + k);
        g.lineBetween(ex - k, ey + k, ex + k, ey - k);
        continue;
      }
      g.fillStyle(0xffffff, alpha);
      g.fillCircle(ex, ey, 3.4);
      g.fillStyle(COLORS.pupil, alpha);
      g.fillCircle(ex + 1.1, ey, 1.9);
      if (angry) {
        // Brows slant down toward the middle.
        g.lineStyle(2.2, COLORS.pupil, alpha);
        g.lineBetween(ex - 3.5, ey + side * 4.8, ex + 3.5, ey + side * 1.8);
      }
    }
  }

  private drawCooldownRing(g: Phaser.GameObjects.Graphics, s: Swimmer, pose: Pose, dt: number): void {
    const ready = s.dashCooldown <= 0;
    if (ready && !this.playerWasReady) this.readyFlash = 1;
    this.playerWasReady = ready;
    this.readyFlash = Math.max(0, this.readyFlash - dt * 3);

    const radius = R + 8;
    if (!ready) {
      const progress = 1 - s.dashCooldown / CONFIG.dash.cooldownSeconds;
      g.lineStyle(3, 0xffffff, 0.12);
      g.strokeCircle(pose.x, pose.y, radius);
      g.lineStyle(3, COLORS.player, 0.7);
      g.beginPath();
      g.arc(pose.x, pose.y, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      g.strokePath();
    } else if (this.readyFlash > 0) {
      g.lineStyle(3, COLORS.ready, this.readyFlash);
      g.strokeCircle(pose.x, pose.y, radius + (1 - this.readyFlash) * 10);
    }
  }

  private drawHealthBar(g: Phaser.GameObjects.Graphics, s: Swimmer, pose: Pose, isPlayer: boolean): void {
    const max = CONFIG.swimmer.maxHealth;
    if (s.health >= max && !isPlayer) return;
    const w = 30;
    const h = 4;
    const x = pose.x - w / 2;
    const y = pose.y - R - 16;
    const f = s.health / max;
    g.fillStyle(0x000000, 0.5);
    g.fillRect(x - 1, y - 1, w + 2, h + 2);
    g.fillStyle(f > 0.6 ? 0x6ee787 : f > 0.3 ? 0xffd166 : 0xff5d6c, 0.95);
    g.fillRect(x, y, w * f, h);
  }
}
