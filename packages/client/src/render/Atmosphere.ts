import Phaser from 'phaser';
import type { Mood } from './moods';

const STREAKS = 26;

/** Quality knob for weaker phones: `?quality=low` (or localStorage `quality`) skips the camera filter. */
function lowQuality(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get('quality') ?? window.localStorage.getItem('quality');
    return q === 'low';
  } catch {
    return false;
  }
}

/**
 * Screen-space mood on top of the world: a tinted vignette that fogs the edges, and speed streaks
 * that rush past when you swim fast or dash. Purely visual; reads the player's speed and nothing else.
 */
export class Atmosphere {
  private readonly streaks: Phaser.GameObjects.Graphics;
  private readonly vignette: Phaser.Filters.Vignette | null;

  constructor(scene: Phaser.Scene, world: Phaser.Cameras.Scene2D.Camera) {
    // Drawn by the HUD camera, so it ignores the world's zoom.
    this.streaks = scene.add.graphics().setScrollFactor(0);
    this.vignette = lowQuality() ? null : world.filters.external.addVignette(0.5, 0.5, 0.95, 0.4, 0x000000);
  }

  /** Objects the unzoomed HUD camera should draw (and the world camera should skip). */
  objects(): Phaser.GameObjects.GameObject[] {
    return [this.streaks];
  }

  update(width: number, height: number, mood: Mood, vx: number, vy: number, maxSpeed: number, seconds: number, dashing: boolean): void {
    this.vignette?.color.setFromRGB(Phaser.Display.Color.IntegerToRGB(mood.rock));

    const g = this.streaks.clear();
    const speed = Math.hypot(vx, vy);
    const ratio = Math.min(1.4, speed / maxSpeed);
    const amount = Math.max(0, ratio - 0.55) / 0.85 + (dashing ? 0.35 : 0);
    if (amount <= 0.02 || speed < 1) return;
    // Streaks slide opposite to the swimming direction.
    const dx = vx / speed;
    const dy = vy / speed;
    const reach = Math.hypot(width, height);
    const count = Math.round(STREAKS * Math.min(1, amount));
    for (let i = 0; i < count; i++) {
      // Stable pseudo-random lane per streak, so they look like particles, not noise.
      const lane = (Math.sin(i * 91.7) * 43758.5453) % 1;
      const across = (lane < 0 ? lane + 1 : lane) - 0.5;
      const phase = (seconds * (1.4 + (i % 5) * 0.25) + i * 0.37) % 1;
      const along = (0.5 - phase) * reach;
      // Perpendicular offset across the screen, along-track position along the motion.
      const cx = width / 2 + dx * along * -1 + -dy * across * reach * 0.9;
      const cy = height / 2 + dy * along * -1 + dx * across * reach * 0.9;
      const len = 40 + 90 * amount;
      g.lineStyle(2 + (i % 3), 0xffffff, Math.min(0.5, 0.12 + 0.3 * amount) * (1 - Math.abs(phase - 0.5) * 1.2));
      g.lineBetween(cx, cy, cx + dx * len, cy + dy * len);
    }
  }
}
