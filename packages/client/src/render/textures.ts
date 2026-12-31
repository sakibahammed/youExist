import Phaser from 'phaser';
import { bakeMucosa } from './Mucosa';

/** Microscopy photos in public/textures (sources and licences: CREDITS.md). */
const FILES = {
  wall: 'tunnel-wall-cilia-field.jpg',
  mesh: 'tunnel-wall-epithelium-mesh.jpg',
  glow: 'bg-fluorescent-cells.jpg',
  fibrin: 'fibrin-mesh-sem.jpg',
  neutrophil: 'neutrophil-sem-mrsa.jpg',
  rbc: 'blood-cells-sem-grey.jpg',
  acidA: 'hazard-bacteria-orange.jpg',
  acidB: 'hazard-bacteria-red-rod.jpg',
} as const;

type TextureName = keyof typeof FILES;

/** Wall photos are flattened to greyscale so the stage's tissue colour, not the photo's own purple or teal, sets the hue. */
const GREY: readonly TextureName[] = ['wall', 'mesh', 'fibrin'];

/** Textures that also get a soft round cut-out, for cells and pools. */
const ROUND: readonly TextureName[] = ['neutrophil', 'rbc', 'acidA', 'acidB'];

/** Square power-of-two size the photos are baked to: tiles cleanly on the GPU and keeps memory small. */
const TILE = 1024;
const DISC = 256;

const raw = (name: TextureName): string => `raw-${name}`;
export const tileKey = (name: TextureName): string => `tex-${name}`;
export const discKey = (name: TextureName): string => `disc-${name}`;

export function preloadTextures(scene: Phaser.Scene): void {
  const base = import.meta.env.BASE_URL;
  for (const [name, file] of Object.entries(FILES)) {
    if (!scene.textures.exists(raw(name as TextureName))) scene.load.image(raw(name as TextureName), `${base}textures/${file}`);
  }
}

/** Do we have this texture (the photo may have failed to load)? */
export function hasTexture(scene: Phaser.Scene, name: TextureName, round = false): boolean {
  return scene.textures.exists(round ? discKey(name) : tileKey(name));
}

/** Turn each loaded photo into a square tile, plus a round cut-out where needed. Safe to call on every restart. */
export function bakeTextures(scene: Phaser.Scene): void {
  bakeMucosa(scene);
  for (const name of Object.keys(FILES) as TextureName[]) {
    if (!scene.textures.exists(raw(name))) continue;
    const source = scene.textures.get(raw(name)).getSourceImage() as HTMLImageElement;

    if (!scene.textures.exists(tileKey(name))) {
      const tile = scene.textures.createCanvas(tileKey(name), TILE, TILE);
      if (tile) {
        const ctx = tile.getContext();
        drawMirrored(ctx, source, TILE);
        if (GREY.includes(name)) toGrey(ctx, TILE);
        tile.refresh();
      }
    }

    if (ROUND.includes(name) && !scene.textures.exists(discKey(name))) {
      const disc = scene.textures.createCanvas(discKey(name), DISC, DISC);
      if (disc) {
        const ctx = disc.getContext();
        drawCover(ctx, source, DISC);
        // Feather the edge so the photo melts into the scene instead of showing a hard circle.
        ctx.globalCompositeOperation = 'destination-in';
        const fade = ctx.createRadialGradient(DISC / 2, DISC / 2, DISC * 0.3, DISC / 2, DISC / 2, DISC / 2);
        fade.addColorStop(0, 'rgba(0,0,0,1)');
        fade.addColorStop(0.82, 'rgba(0,0,0,1)');
        fade.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, DISC, DISC);
        ctx.globalCompositeOperation = 'source-over';
        disc.refresh();
      }
    }
  }
}

/** Fill a square with the photo mirrored in four quadrants, so repeating the tile never shows a seam. */
function drawMirrored(ctx: CanvasRenderingContext2D, img: HTMLImageElement, size: number): void {
  const half = size / 2;
  for (const fx of [1, -1]) {
    for (const fy of [1, -1]) {
      ctx.save();
      ctx.translate(fx === 1 ? 0 : size, fy === 1 ? 0 : size);
      ctx.scale(fx, fy);
      const side = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, half, half);
      ctx.restore();
    }
  }
}

/** Centre-crop the photo to fill a square canvas. */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, size: number): void {
  const side = Math.min(img.width, img.height);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
}

/** Greyscale with a gentle contrast lift, done by hand because canvas filters are missing on some phones. */
function toGrey(ctx: CanvasRenderingContext2D, size: number): void {
  const image = ctx.getImageData(0, 0, size, size);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
    const v = Math.max(0, Math.min(255, (lum - 128) * 1.25 + 140));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
}
