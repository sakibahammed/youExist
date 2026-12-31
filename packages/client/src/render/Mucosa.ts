import Phaser from 'phaser';

/** Tile size in pixels. The texture wraps in both directions, so it repeats without seams. */
const N = 1024;
/** Transverse ridges (rugae) per tile. Whole number, so the pattern tiles. */
const RIDGES = 16;

export const MUCOSA_KEY = 'tex-mucosa';

export function hasMucosa(scene: Phaser.Scene): boolean {
  return scene.textures.exists(MUCOSA_KEY);
}

// ---- Wrapping value noise ----------------------------------------------------------------

function hash(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Value noise on a lattice of `period` cells that wraps, so tiles join up. */
function noise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u * period, v * period, period, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Bake a wet, pink mucosal wall: soft transverse folds, blood-rich red in the creases, a faint network of
 * fine vessels under the surface, and glossy highlights on the ridge tops.
 */
export function bakeMucosa(scene: Phaser.Scene): void {
  if (hasMucosa(scene)) return;
  const tex = scene.textures.createCanvas(MUCOSA_KEY, N, N);
  if (!tex) return;
  const ctx = tex.getContext();
  const image = ctx.createImageData(N, N);
  const d = image.data;

  // Pass 1: height of the folds. Ridges run across the tunnel, wobbling so no two look alike.
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const warp = (fbm(u, v, 3, 4, 11) - 0.5) * 2.4;
      // Uneven spacing: some folds crowd together, others spread, and they fork across the width.
      const spread = (fbm(u, v, 2, 2, 41) - 0.5) * 1.6;
      const phase = v * RIDGES + warp + spread + (fbm(u, v, 7, 3, 29) - 0.5) * 0.6;
      const wave = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
      height[y * N + x] = Math.pow(wave, 1.35);
    }
  }

  // Pass 2: light the folds from above and colour them.
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const i = y * N + x;
      const h = height[i]!;
      const below = height[((y + 1) % N) * N + x]!;
      const slope = (below - h) * 8; // negative where the surface faces up toward the light

      const blush = fbm(u, v, 2, 3, 53); // large patches that are redder (more blood close to the surface)
      const ridged = 1 - Math.abs(2 * fbm(u, v, 5, 3, 71) - 1);
      const vessel = clamp01((ridged - 0.84) * 7) * 0.75; // thin, branching, darker red
      const grain = (hash(x, y, 97) - 0.5) * 0.06;
      // Fine wrinkles criss-crossing the folds, and tiny pits, so close up it is never smooth.
      const wrinkle = (fbm(u, v, 24, 3, 131) - 0.5) * 0.34;
      const pit = Math.pow(clamp01(1 - Math.abs(2 * noise(x / 8, y / 8, N / 8, 151) - 1) * 3), 3) * 0.16;

      // Creases are deep red, crowns light pink, blushed patches shift toward red.
      const crown = 0.35 + 0.65 * h;
      let r = mix(150, 245, crown);
      let g = mix(46, 168, crown);
      let b = mix(62, 178, crown);
      r = mix(r, 215, blush * 0.35);
      g = mix(g, 90, blush * 0.35);
      b = mix(b, 105, blush * 0.35);

      const light = 0.8 - slope * 0.55 + grain + wrinkle - pit;
      r *= light;
      g *= light;
      b *= light;

      // Vessels: dark red threads under the surface.
      r = mix(r, 120, vessel);
      g = mix(g, 20, vessel);
      b = mix(b, 36, vessel);

      // Wet gloss: a tight white highlight where the fold faces the light and is near its crown.
      const gloss = Math.pow(clamp01(-slope - 0.2), 2) * 3.4 * (0.25 + h) * (0.5 + blush);
      r += gloss * 255;
      g += gloss * 235;
      b += gloss * 235;

      const o = i * 4;
      d[o] = r > 255 ? 255 : r;
      d[o + 1] = g > 255 ? 255 : g;
      d[o + 2] = b > 255 ? 255 : b;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  tex.refresh();
}
