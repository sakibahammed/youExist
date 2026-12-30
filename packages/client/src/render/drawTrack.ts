import type Phaser from 'phaser';
import { CONFIG } from '@youexist/shared';

const OUTSIDE = 0x03050d;
const EDGE = 0x6a7cff;
/** Spacing of the bumps along the walls; they move 1:1 with the world so speed reads clearly. */
const NUB_SPACING = 120;

/** Placeholder walls for the temporary straight arena (real track in 1.4). */
export function drawTrack(g: Phaser.GameObjects.Graphics, camera: Phaser.Cameras.Scene2D.Camera): void {
  const view = camera.worldView;
  const half = CONFIG.track.width / 2;
  const top = view.y - 20;
  const height = view.height + 40;

  g.fillStyle(OUTSIDE, 0.88);
  if (view.x < -half) g.fillRect(view.x, top, -half - view.x, height);
  if (view.right > half) g.fillRect(half, top, view.right - half, height);

  for (const x of [-half, half]) {
    g.lineStyle(14, EDGE, 0.08);
    g.lineBetween(x, top, x, top + height);
    g.lineStyle(3, EDGE, 0.6);
    g.lineBetween(x, top, x, top + height);
  }

  const first = Math.floor(top / NUB_SPACING) * NUB_SPACING;
  g.fillStyle(EDGE, 0.35);
  for (let y = first; y < top + height; y += NUB_SPACING) {
    const r = 6 + (Math.abs(y / NUB_SPACING) % 3) * 2;
    g.fillCircle(-half, y, r);
    g.fillCircle(half, y + NUB_SPACING / 2, r);
  }
}
