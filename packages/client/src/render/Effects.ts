import Phaser from 'phaser';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

interface FloatText {
  text: Phaser.GameObjects.Text;
  life: number;
  maxLife: number;
  vy: number;
}

export interface BurstOptions {
  count: number;
  color: number;
  speed: number;
  size?: number;
  life?: number;
  /** Optional direction bias (radians) and spread; default is all around. */
  angle?: number;
  spread?: number;
}

interface Ring {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: number;
}

const MAX_RINGS = 8;
const MAX_PARTICLES = 400;
const MAX_TEXTS = 16;
/** Water drag on particles (1/s). */
const DRAG = 4;

/** Pooled world-space particles and floating combat text. Nothing is allocated per hit. */
export class Effects {
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly particles: Particle[];
  private readonly texts: FloatText[];
  private readonly rings: Ring[] = Array.from({ length: MAX_RINGS }, () => ({
    active: false, x: 0, y: 0, radius: 0, life: 0, maxLife: 1, color: 0xffffff,
  }));
  private nextRing = 0;
  private nextParticle = 0;
  private nextText = 0;
  /** Cheap deterministic-enough variation for visuals (not the sim). */
  private seed = 1;

  constructor(scene: Phaser.Scene) {
    this.gfx = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, color: 0xffffff,
    }));
    this.texts = Array.from({ length: MAX_TEXTS }, () => ({
      text: scene.add
        .text(0, 0, '', {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '28px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#0b0f24',
          strokeThickness: 6,
        })
        .setOrigin(0.5)
        .setVisible(false)
        .setDepth(10),
      life: 0,
      maxLife: 1,
      vy: 0,
    }));
  }

  /** Everything this draws, for camera assignment. */
  objects(): Phaser.GameObjects.GameObject[] {
    return [this.gfx, ...this.texts.map((t) => t.text)];
  }

  burst(x: number, y: number, o: BurstOptions): void {
    for (let i = 0; i < o.count; i++) {
      const p = this.particles[this.nextParticle]!;
      this.nextParticle = (this.nextParticle + 1) % MAX_PARTICLES;
      const angle = o.angle === undefined ? this.rand() * Math.PI * 2 : o.angle + (this.rand() - 0.5) * (o.spread ?? 1);
      const speed = o.speed * (0.4 + this.rand() * 0.8);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.maxLife = p.life = (o.life ?? 0.45) * (0.6 + this.rand() * 0.8);
      p.size = (o.size ?? 3) * (0.6 + this.rand() * 0.8);
      p.color = o.color;
    }
  }

  /** An expanding ring, e.g. a shockwave. */
  ring(x: number, y: number, radius: number, color: number, life = 0.45): void {
    const r = this.rings[this.nextRing]!;
    this.nextRing = (this.nextRing + 1) % MAX_RINGS;
    Object.assign(r, { active: true, x, y, radius, life, maxLife: life, color });
  }

  float(x: number, y: number, message: string, color: string, size = 28): void {
    const t = this.texts[this.nextText]!;
    this.nextText = (this.nextText + 1) % MAX_TEXTS;
    t.text.setText(message).setColor(color).setFontSize(size).setPosition(x, y).setVisible(true).setAlpha(1).setScale(1.4);
    t.life = t.maxLife = 0.9;
    t.vy = -70;
  }

  update(dt: number): void {
    const g = this.gfx.clear();
    const drag = Math.exp(-DRAG * dt);
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const f = p.life / p.maxLife;
      g.fillStyle(p.color, f);
      g.fillCircle(p.x, p.y, p.size * (0.5 + f * 0.5));
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        continue;
      }
      const f = 1 - r.life / r.maxLife; // 0 -> 1
      const radius = r.radius * (1 - (1 - f) ** 3);
      g.lineStyle(10 * (1 - f) + 2, r.color, (1 - f) * 0.9);
      g.strokeCircle(r.x, r.y, radius);
    }

    for (const t of this.texts) {
      if (t.life <= 0) continue;
      t.life -= dt;
      const f = Math.max(0, t.life / t.maxLife);
      t.text.y += t.vy * dt;
      t.vy *= Math.exp(-3 * dt);
      // Pop in big, settle, then fade out at the end.
      t.text.setScale(1 + Math.max(0, f - 0.8) * 2).setAlpha(Math.min(1, f * 3));
      if (t.life <= 0) t.text.setVisible(false);
    }
  }

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }
}
