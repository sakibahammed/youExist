import Phaser from 'phaser';
import { createRng, nextRange } from '@youexist/shared';
import { MUCOSA_KEY, hasMucosa } from './Mucosa';

interface LayerSpec {
  key: string;
  /** How fast the layer scrolls relative to the world (1 = with the world). */
  factor: number;
  motes: number;
  minRadius: number;
  maxRadius: number;
  color: number;
  alpha: number;
}

const TILE = 512;

// Far layer: small, dim, slow. Near layer: big, soft, faster. Sells depth.
const LAYERS: readonly LayerSpec[] = [
  { key: 'motes-far', factor: 0.25, motes: 46, minRadius: 1, maxRadius: 3, color: 0x34449a, alpha: 0.35 },
  { key: 'motes-near', factor: 0.6, motes: 12, minRadius: 4, maxRadius: 9, color: 0x5a6cd0, alpha: 0.14 },
];

/** Screen-sized tiling layers of drifting particles, scrolled for parallax. */
export class Backdrop {
  private tissue: Phaser.GameObjects.TileSprite | null = null;
  private scene!: Phaser.Scene;
  private readonly layers: { sprite: Phaser.GameObjects.TileSprite; factor: number }[] = [];

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    // Far wall: the same wet tissue as the walls, drifting slowly behind the action for depth.
    if (hasMucosa(scene)) {
      this.tissue = scene.add
        .tileSprite(0, 0, scene.scale.width, scene.scale.height, MUCOSA_KEY)
        .setOrigin(0)
        .setScrollFactor(0)
        .setDepth(-3.5)
        .setAlpha(0.7)
        .setTileScale(0.85);
    }
    for (const [i, spec] of LAYERS.entries()) {
      if (!scene.textures.exists(spec.key)) bakeLayer(scene, spec, 1000 + i);
      const sprite = scene.add
        .tileSprite(0, 0, scene.scale.width, scene.scale.height, spec.key)
        .setOrigin(0)
        .setScrollFactor(0)
        .setDepth(-3);
      this.layers.push({ sprite, factor: spec.factor });
    }
  }

  /** Colour the motes to match the stage mood. */
  tint(color: number): void {
    for (const { sprite } of this.layers) sprite.setTint(color);
  }

  /** Colour the far wall to match the stage's tissue. */
  tintTissue(color: number): void {
    this.tissue?.setTint(color);
  }

  objects(): Phaser.GameObjects.GameObject[] {
    return [...(this.tissue ? [this.tissue] : []), ...this.layers.map((l) => l.sprite)];
  }

  resize(width: number, height: number): void {
    this.tissue?.setSize(width, height);
    for (const { sprite } of this.layers) sprite.setSize(width, height);
  }

  update(camera: Phaser.Cameras.Scene2D.Camera): void {
    if (this.tissue) {
      // Slow drift plus a gentle swell, like the wall breathing.
      const t = this.scene.time.now / 1000;
      this.tissue.tilePositionX = camera.scrollX * 0.18;
      this.tissue.tilePositionY = camera.scrollY * 0.18 + Math.sin(t * 0.7) * 6;
      this.tissue.setAlpha(0.66 + 0.06 * Math.sin(t * 0.9));
    }
    for (const { sprite, factor } of this.layers) {
      sprite.tilePositionX = camera.scrollX * factor;
      sprite.tilePositionY = camera.scrollY * factor;
    }
  }
}

function bakeLayer(scene: Phaser.Scene, spec: LayerSpec, seed: number): void {
  const rng = createRng(seed);
  const g = scene.add.graphics();
  for (let i = 0; i < spec.motes; i++) {
    const x = nextRange(rng, 0, TILE);
    const y = nextRange(rng, 0, TILE);
    const r = nextRange(rng, spec.minRadius, spec.maxRadius);
    // Draw wrapped copies so motes on the edge tile seamlessly.
    for (const ox of [-TILE, 0, TILE]) {
      for (const oy of [-TILE, 0, TILE]) {
        g.fillStyle(spec.color, spec.alpha * 0.5);
        g.fillCircle(x + ox, y + oy, r * 1.8);
        g.fillStyle(spec.color, spec.alpha);
        g.fillCircle(x + ox, y + oy, r);
      }
    }
  }
  g.generateTexture(spec.key, TILE, TILE);
  g.destroy();
}
