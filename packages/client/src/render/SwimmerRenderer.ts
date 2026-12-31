import Phaser from 'phaser';
import { CONFIG, createSwimmer, type Blob, type Decoy, type Swimmer } from '@youexist/shared';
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

/** Mix a 0xRRGGBB colour toward white (t > 0) or black (t < 0). */
function shade(color: number, t: number): number {
  const target = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  const mix = (c: number) => Math.round(c + (target - c) * k);
  return (mix((color >> 16) & 255) << 16) | (mix((color >> 8) & 255) << 8) | mix(color & 255);
}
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
  private tints: readonly number[] = [];
  private readonly trail: { x: number; y: number }[] = [];
  private trailOwner = -1;
  private readonly ghost: Swimmer = createSwimmer(0, true, 0, 0);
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
    leaderId: number,
    tints: readonly number[],
  ): void {
    this.tints = tints;
    this.clock += frameSeconds;
    for (let i = 0; i < this.squashAge.length; i++) this.squashAge[i]! += frameSeconds;
    this.drawLeaderTrail(g, poses[leaderId], leaderId);

    // Knocked-out swimmers underneath, then everyone else, then the player on top.
    for (const s of swimmers) if (!s.alive) this.drawOne(g, s, poses[s.id]!, false, frameSeconds);
    for (const s of swimmers) if (s.alive && s.id !== playerId) this.drawOne(g, s, poses[s.id]!, false, frameSeconds);
    const player = swimmers[playerId];
    if (player?.alive) {
      this.drawOne(g, player, poses[playerId]!, true, frameSeconds);
      this.drawCooldownRing(g, player, poses[playerId]!, frameSeconds);
    }
    for (const s of swimmers) if (s.alive) this.drawHealthBar(g, s, poses[s.id]!, s.id === playerId);
    for (const s of swimmers) if (s.alive && s.id === leaderId) this.drawCrown(g, poses[s.id]!);
  }

  /** A fake swimmer: translucent, cyan, no health bar. */
  drawDecoy(g: Phaser.GameObjects.Graphics, d: Decoy, alpha: number, dt: number): void {
    const s = this.ghost;
    s.id = d.owner;
    s.vx = d.vx;
    s.vy = d.vy;
    s.angle = d.angle;
    s.alive = true;
    s.dashTime = 0;
    s.knockTime = 0;
    s.invulnTime = 0;
    // Draw where it is between ticks: back off along its velocity by the unplayed part of the tick.
    const lag = (1 - alpha) / CONFIG.sim.hz;
    this.drawOne(g, s, { x: d.x - d.vx * lag, y: d.y - d.vy * lag, angle: d.angle }, false, dt, true);
    // Fade out in the last second so it reads as expiring.
    if (d.life < 1) {
      g.fillStyle(0x070b1a, 0.5 * (1 - d.life));
      g.fillCircle(d.x - d.vx * lag, d.y - d.vy * lag, R * 1.6);
    }
  }

  drawBlob(g: Phaser.GameObjects.Graphics, b: Blob, alpha: number): void {
    const lag = (1 - alpha) / CONFIG.sim.hz;
    const x = b.x - b.vx * lag;
    const y = b.y - b.vy * lag;
    const wob = 1 + Math.sin(this.clock * 24) * 0.08;
    g.fillStyle(0xb6e04a, 0.2);
    g.fillCircle(x, y, CONFIG.items.blob.radius * 1.9);
    g.fillStyle(0xb6e04a, 0.95);
    g.fillCircle(x, y, CONFIG.items.blob.radius * 0.8 * wob);
    g.fillStyle(0xeaffb0, 0.9);
    g.fillCircle(x - 3, y - 3, 3.5);
    // Drips trailing behind.
    g.fillStyle(0xb6e04a, 0.6);
    g.fillCircle(x - b.vx * 0.022, y - b.vy * 0.022, 4);
    g.fillCircle(x - b.vx * 0.04, y - b.vy * 0.04, 2.5);
  }

  private drawCrown(g: Phaser.GameObjects.Graphics, pose: Pose): void {
    const x = pose.x;
    const y = pose.y - R - 15 + Math.sin(this.clock * 3) * 1.5;
    g.fillStyle(0xffd36b, 0.25);
    g.fillCircle(x, y, 16);
    g.fillStyle(0xffd36b, 1);
    g.fillPoints(
      [
        { x: x - 11, y: y + 7 },
        { x: x - 11, y: y - 6 },
        { x: x - 5, y: y },
        { x: x, y: y - 9 },
        { x: x + 5, y: y },
        { x: x + 11, y: y - 6 },
        { x: x + 11, y: y + 7 },
      ] as Phaser.Math.Vector2[],
      true,
    );
    g.fillStyle(0xff6b7a, 1);
    g.fillCircle(x, y + 2, 2);
  }

  /** A glowing wake behind the crown holder so everyone can see where they've been heading. */
  private drawLeaderTrail(g: Phaser.GameObjects.Graphics, pose: Pose | undefined, leaderId: number): void {
    if (leaderId !== this.trailOwner) {
      this.trail.length = 0;
      this.trailOwner = leaderId;
    }
    if (!pose) return;
    const last = this.trail[this.trail.length - 1];
    if (!last || Math.hypot(pose.x - last.x, pose.y - last.y) > 14) {
      this.trail.push({ x: pose.x, y: pose.y });
      if (this.trail.length > 40) this.trail.shift();
    }
    const n = this.trail.length;
    for (let i = 1; i < n; i++) {
      const f = i / n;
      const a = this.trail[i - 1]!;
      const b = this.trail[i]!;
      g.lineStyle(12 * f + 2, 0xffd36b, 0.12 * f);
      g.lineBetween(a.x, a.y, b.x, b.y);
      g.lineStyle(3 * f + 1, 0xfff0b0, 0.5 * f);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
  }

  private drawOne(g: Phaser.GameObjects.Graphics, s: Swimmer, pose: Pose, isPlayer: boolean, dt: number, isGhost = false): void {
    const speed = Math.hypot(s.vx, s.vy);
    const speedRatio = Math.min(1, speed / CONFIG.swim.maxSpeed);
    const dashing = s.dashTime > 0;
    const dizzy = s.knockTime > 0 || !s.alive;

    // Tail beats faster the faster you swim; frantic on a dash, lazy when idle.
    const rate = s.alive ? TAIL_IDLE_RATE + speed * TAIL_SPEED_RATE : 0.6;
    this.tailPhase[s.id] = (this.tailPhase[s.id]! + dt * rate) % 1000;
    const phase = this.tailPhase[s.id]! + s.id;

    const color = isGhost ? 0x9fe8ff : !s.alive ? COLORS.dead : isPlayer ? COLORS.player : (this.tints[s.id] ?? COLORS.head);
    // Blink while immune after a hit, so it's clear you can't be hit again yet.
    const blink = s.invulnTime > 0 && Math.floor(this.clock * 16) % 2 === 0;
    const alpha = isGhost ? 0.55 : !s.alive ? 0.35 : blink ? 0.45 : 1;

    // Dash afterimages trail behind.
    if (dashing) {
      for (let i = 1; i <= 3; i++) {
        g.fillStyle(color, 0.16 / i);
        g.fillCircle(pose.x - (s.vx * i) / 45, pose.y - (s.vy * i) / 45, R * (1 - i * 0.1));
      }
    }

    if (s.rushTime > 0) {
      // Sugar Rush: golden speed lines streaming behind.
      for (let i = 0; i < 4; i++) {
        const off = ((this.clock * 5 + i * 0.27) % 1) * 38;
        g.fillStyle(0xffd166, 0.5 * (1 - off / 38));
        g.fillCircle(pose.x - Math.cos(pose.angle) * (R + off) + Math.sin(pose.angle) * (i - 1.5) * 5, pose.y - Math.sin(pose.angle) * (R + off) - Math.cos(pose.angle) * (i - 1.5) * 5, 2.8);
      }
      g.fillStyle(0xffd166, 0.18);
      g.fillCircle(pose.x, pose.y, R * 2.2);
    }
    if (s.draft > 0.15) {
      // Slipstream: cyan streaks pointing at the swimmer being drafted.
      const a = 0.7 * s.draft;
      g.lineStyle(2.5, 0x9fe8ff, a);
      for (let i = -1; i <= 1; i++) {
        const side = i * 7;
        const x0 = pose.x + Math.cos(pose.angle) * (R + 6) - Math.sin(pose.angle) * side;
        const y0 = pose.y + Math.sin(pose.angle) * (R + 6) + Math.cos(pose.angle) * side;
        const flow = (this.clock * 3 + i * 0.3) % 1;
        const len = 14 + flow * 10;
        g.lineBetween(x0, y0, x0 + Math.cos(pose.angle) * len, y0 + Math.sin(pose.angle) * len);
      }
    }
    if (s.slowTime > 0) {
      // Mucus: a sticky green coat with drips.
      g.fillStyle(0xb6e04a, 0.35);
      g.fillCircle(pose.x, pose.y, R * 1.45);
      g.fillCircle(pose.x + Math.sin(this.clock * 6) * 4, pose.y + R * 1.3 + Math.abs(Math.sin(this.clock * 3)) * 4, 3);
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
    // Tail: thick near the head, tapering to a wisp, with a bright core so it looks wet and glossy.
    const tailColor = isPlayer ? COLORS.player : s.alive ? COLORS.tail : COLORS.dead;
    for (let i = 1; i <= TAIL_SEGMENTS; i++) {
      const f = i / TAIL_SEGMENTS;
      const a = this.points[i - 1]!;
      const b = this.points[i]!;
      g.lineStyle(5.2 * (1 - f) + 1, shade(tailColor, -0.25), 0.55 * alpha * (1 - f * 0.5));
      g.lineBetween(a.x, a.y, b.x, b.y);
      g.lineStyle(2.6 * (1 - f) + 0.6, shade(tailColor, 0.35), 0.9 * alpha * (1 - f * 0.4));
      g.lineBetween(a.x, a.y, b.x, b.y);
    }

    if (isPlayer) {
      // Pulsing golden halo so you can always find yourself in a crowd.
      const pulse = 0.5 + 0.5 * Math.sin(this.clock * 5);
      g.fillStyle(COLORS.player, (0.14 + 0.1 * pulse) * alpha);
      g.fillCircle(0, 0, R * 2.8);
      g.fillStyle(COLORS.player, 0.3 * alpha);
      g.fillCircle(0, 0, R * 1.9);
    } else {
      g.fillStyle(COLORS.glow, 0.15 * alpha);
      g.fillCircle(0, 0, R * 1.9);
    }

    // Head with squash and stretch.
    const age = this.squashAge[s.id]!;
    const sq = this.squashAmp[s.id]! * Math.exp(-age * SQUASH_DECAY) * Math.cos(age * SQUASH_FREQ);
    const stretch = (dashing ? 0.12 : 0) + sq;
    const hw = 2 * R * (1 + stretch);
    const hh = 2 * R * (1 - stretch * 0.6);
    // Soft translucent body: dark rim, main colour, then a lighter core shifted toward the lit side.
    g.fillStyle(shade(color, -0.45), alpha);
    g.fillEllipse(0, 0, hw * 1.06, hh * 1.06);
    g.fillStyle(color, alpha);
    g.fillEllipse(-R * 0.04, -R * 0.04, hw * 0.94, hh * 0.94);
    g.fillStyle(shade(color, 0.35), 0.8 * alpha);
    g.fillEllipse(-R * 0.1, -R * 0.2, hw * 0.66, hh * 0.58);
    // Cap at the front of the head, like the glossy tip of a real cell.
    g.fillStyle(shade(color, 0.55), 0.35 * alpha);
    g.fillEllipse(R * 0.45, 0, hw * 0.4, hh * 0.7);
    if (isPlayer) {
      g.lineStyle(3, 0xffffff, 0.95 * alpha);
      g.strokeEllipse(0, 0, hw * 1.06, hh * 1.06);
    } else {
      g.lineStyle(1.5, shade(color, 0.6), 0.5 * alpha);
      g.strokeEllipse(0, 0, hw * 1.04, hh * 1.04);
    }
    // Wet specular glint.
    g.fillStyle(0xffffff, 0.9 * alpha);
    g.fillEllipse(-R * 0.2, -R * 0.52, R * 0.55, R * 0.26);
    g.fillStyle(0xffffff, 0.55 * alpha);
    g.fillCircle(-R * 0.55, -R * 0.22, R * 0.1);

    this.drawEyes(g, dashing, dizzy, alpha);
    g.restore();

    if (isPlayer && s.alive) {
      // A bobbing arrow above the head, past the health bar, pointing down at you.
      const ax = pose.x;
      const ay = pose.y - R - 34 + Math.sin(this.clock * 6) * 3;
      g.fillStyle(0x070b1a, 0.55);
      g.fillTriangle(ax - 11, ay - 8, ax + 11, ay - 8, ax, ay + 10);
      g.fillStyle(COLORS.player, 1);
      g.fillTriangle(ax - 8, ay - 5, ax + 8, ay - 5, ax, ay + 7);
    }

    if (s.shield) {
      // Bubble Shield: shimmering ring that flickers as its hazard time runs out.
      const low = s.shieldBudget < 1 && s.shieldBudget < CONFIG.items.shield.hazardSeconds;
      const flicker = low ? 0.5 + 0.5 * Math.sin(this.clock * 30) : 1;
      g.fillStyle(0x7cf2ff, 0.1 * flicker);
      g.fillCircle(pose.x, pose.y, R * 2.1);
      g.lineStyle(3, 0xbff8ff, 0.85 * flicker);
      g.strokeCircle(pose.x, pose.y, R * 2.1);
      g.fillStyle(0xffffff, 0.7 * flicker);
      g.fillCircle(pose.x - R * 1.2, pose.y - R * 1.3, 3);
    }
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
      g.fillCircle(ex, ey, 3.7);
      g.fillStyle(COLORS.pupil, alpha);
      g.fillCircle(ex + 1.2, ey, 2.2);
      g.fillStyle(0xffffff, 0.95 * alpha);
      g.fillCircle(ex + 0.6, ey - 0.9, 0.8);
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
