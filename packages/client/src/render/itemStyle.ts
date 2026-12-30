import type Phaser from 'phaser';
import type { ItemKind } from '@youexist/shared';

export interface ItemStyle {
  name: string;
  color: number;
  css: string;
  /** One line shown when you pick it up. */
  tip: string;
}

export const ITEM_STYLES: Record<ItemKind, ItemStyle> = {
  sugar: { name: 'Sugar Rush', color: 0xffd166, css: '#ffd166', tip: 'Speed boost!' },
  shield: { name: 'Bubble Shield', color: 0x7cf2ff, css: '#7cf2ff', tip: 'Blocks the next bump' },
  shockwave: { name: 'Shockwave', color: 0xc9a0ff, css: '#c9a0ff', tip: 'Blasts nearby swimmers away' },
  blob: { name: 'Mucus Blob', color: 0xb6e04a, css: '#b6e04a', tip: 'Throw it to slow someone' },
  decoy: { name: 'Decoy', color: 0xff9f9f, css: '#ff9f9f', tip: 'Cells chase the fake you' },
  magnet: { name: 'Cell Magnet', color: 0xff6fb5, css: '#ff6fb5', tip: 'Sends a cell after the swimmer ahead' },
};

/** Draw a small icon for an item, centred at (x, y), roughly `size` px across. */
export function drawItemIcon(g: Phaser.GameObjects.Graphics, kind: ItemKind, x: number, y: number, size: number): void {
  const r = size / 2;
  const c = ITEM_STYLES[kind].color;
  switch (kind) {
    case 'sugar': {
      // Lightning bolt.
      g.fillStyle(c, 1);
      g.fillPoints(
        [
          { x: x + r * 0.15, y: y - r },
          { x: x - r * 0.55, y: y + r * 0.1 },
          { x: x - r * 0.05, y: y + r * 0.1 },
          { x: x - r * 0.2, y: y + r },
          { x: x + r * 0.55, y: y - r * 0.2 },
          { x: x + r * 0.05, y: y - r * 0.2 },
        ] as Phaser.Math.Vector2[],
        true,
      );
      break;
    }
    case 'shield':
      g.lineStyle(Math.max(2, r * 0.2), c, 1);
      g.strokeCircle(x, y, r * 0.85);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(x - r * 0.3, y - r * 0.3, r * 0.2);
      break;
    case 'shockwave':
      g.lineStyle(Math.max(2, r * 0.16), c, 1);
      g.strokeCircle(x, y, r * 0.35);
      g.strokeCircle(x, y, r * 0.68);
      g.lineStyle(Math.max(2, r * 0.16), c, 0.55);
      g.strokeCircle(x, y, r);
      break;
    case 'blob':
      g.fillStyle(c, 1);
      g.fillCircle(x, y - r * 0.1, r * 0.62);
      g.fillCircle(x - r * 0.4, y + r * 0.45, r * 0.22);
      g.fillCircle(x + r * 0.35, y + r * 0.6, r * 0.16);
      g.fillStyle(0xffffff, 0.7);
      g.fillCircle(x - r * 0.2, y - r * 0.3, r * 0.15);
      break;
    case 'decoy':
      g.fillStyle(c, 0.55);
      g.fillCircle(x, y - r * 0.15, r * 0.5);
      g.lineStyle(Math.max(2, r * 0.14), c, 0.55);
      g.lineBetween(x, y + r * 0.3, x - r * 0.2, y + r * 0.9);
      g.lineStyle(2, 0xffffff, 0.9);
      g.strokeCircle(x, y - r * 0.15, r * 0.5);
      break;
    case 'magnet':
      // A horseshoe: two legs joined by an arc.
      g.lineStyle(Math.max(3, r * 0.3), c, 1);
      g.beginPath();
      g.arc(x, y - r * 0.05, r * 0.6, Math.PI, 0, false);
      g.strokePath();
      g.lineBetween(x - r * 0.6, y - r * 0.05, x - r * 0.6, y + r * 0.7);
      g.lineBetween(x + r * 0.6, y - r * 0.05, x + r * 0.6, y + r * 0.7);
      g.lineStyle(Math.max(3, r * 0.3), 0xffffff, 1);
      g.lineBetween(x - r * 0.6, y + r * 0.45, x - r * 0.6, y + r * 0.7);
      g.lineBetween(x + r * 0.6, y + r * 0.45, x + r * 0.6, y + r * 0.7);
      break;
  }
}
