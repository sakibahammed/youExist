import Phaser from 'phaser';
import { CONFIG, halfWidthAt, type Cell, type Egg, type PickupState, type Solid, type Track, type Zone } from '@youexist/shared';
import type { Pose } from '../match/LocalMatch';
import type { Mood } from './moods';
import { MUCOSA_KEY, hasMucosa } from './Mucosa';
import { discKey, hasTexture, tileKey } from './textures';

const BIG = 4000;
/** Wall rock stays see-through enough for the photo texture beneath it to show. */
const ROCK_ALPHA_TEXTURED = 0.45;
const ROCK_ALPHA_PLAIN = 0.94;

type Sprite = Phaser.GameObjects.Image | Phaser.GameObjects.TileSprite;

/** Cheap deterministic 0..1 value from an integer, for varying the folds. */
function rand(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Scale a colour's brightness, to tint a photo down to a stage mood. */
function dim(color: number, f: number): number {
  const c = (shift: number) => Math.min(255, Math.round(((color >> shift) & 255) * f));
  return (c(16) << 16) | (c(8) << 8) | c(0);
}
const TAU = Math.PI * 2;
const ROCK_TILE_SCALE = 0.7;

/** Crack paths in egg-local units (x in half-widths, y in half-heights); one more appears per hit. */
const EGG_CRACKS: readonly number[][] = [
  [-0.1, -0.95, 0.05, -0.6, -0.2, -0.4, 0.0, -0.15],
  [0.55, -0.7, 0.35, -0.4, 0.5, -0.15, 0.3, 0.1],
  [-0.7, 0.1, -0.4, 0.2, -0.5, 0.5, -0.2, 0.62],
  [0.1, 0.95, 0.0, 0.6, 0.25, 0.4, 0.1, 0.15],
  [0.9, 0.2, 0.55, 0.3, 0.6, 0.6, 0.3, 0.75],
];

/** Draws the walls, obstacles, hazard zones, white blood cells, tide and scent trail. Culled to the camera. */
export class TrackRenderer {
  private readonly under: Phaser.GameObjects.Graphics;
  private readonly over: Phaser.GameObjects.Graphics;
  /** Paints the open water over the rock photo, so the photo only shows outside the walls. */
  private readonly channel: Phaser.GameObjects.Graphics;
  private readonly rock: Phaser.GameObjects.TileSprite | null;
  private readonly solidSprites: (Sprite | null)[];
  private readonly zoneSprites: (Sprite | null)[];
  private readonly cellSprites: Phaser.GameObjects.Image[] = [];
  private readonly rockAlpha: number;
  private readonly poly = Array.from({ length: 4 }, () => new Phaser.Math.Vector2());
  private readonly wavePoints: Phaser.Math.Vector2[] = Array.from({ length: 28 }, () => new Phaser.Math.Vector2());

  constructor(scene: Phaser.Scene, private readonly track: Track, cellCount: number) {
    // Zones and solids draw under swimmers, the tide and walls over them.
    this.under = scene.add.graphics().setDepth(0);
    this.over = scene.add.graphics().setDepth(5);
    this.channel = scene.add.graphics().setDepth(-4);
    this.rock = hasMucosa(scene)
      ? scene.add.tileSprite(0, 0, 16, 16, MUCOSA_KEY).setOrigin(0).setDepth(-5).setTileScale(ROCK_TILE_SCALE)
      : null;
    this.rockAlpha = this.rock ? ROCK_ALPHA_TEXTURED : ROCK_ALPHA_PLAIN;
    this.solidSprites = track.solids.map((s) => this.solidSprite(scene, s));
    this.zoneSprites = track.zones.map((z, i) => this.zoneSprite(scene, z, i));
    if (hasTexture(scene, 'neutrophil', true)) {
      for (let i = 0; i < cellCount; i++) {
        this.cellSprites.push(scene.add.image(0, 0, discKey('neutrophil')).setDepth(4.9).setVisible(false));
      }
    }
  }

  private solidSprite(scene: Phaser.Scene, s: Solid): Sprite | null {
    if (s.kind === 'block' && hasMucosa(scene)) {
      return scene.add
        .tileSprite(s.x, s.y, s.w, s.h, MUCOSA_KEY)
        .setDepth(-0.5)
        .setTileScale(0.6)
        .setVisible(false);
    }
    if (s.kind === 'pillar' && hasTexture(scene, 'rbc', true)) {
      return scene.add.image(s.x, s.y, discKey('rbc')).setDisplaySize(s.r * 2.1, s.r * 2.1).setDepth(-0.5).setVisible(false);
    }
    return null;
  }

  private zoneSprite(scene: Phaser.Scene, z: Zone, index: number): Sprite | null {
    if (z.kind === 'acid') {
      const key = index % 2 === 0 ? 'acidA' : 'acidB';
      if (!hasTexture(scene, key, true)) return null;
      return scene.add
        .image(z.x, z.y, discKey(key))
        .setDisplaySize((z.r + 6) * 2, (z.r + 6) * 2)
        .setDepth(-0.4)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(0x9dffb4)
        .setAlpha(0.6)
        .setVisible(false);
    }
    if (z.kind === 'mucus' && hasTexture(scene, 'fibrin')) {
      return scene.add
        .tileSprite(z.x, z.y, z.w, z.h, tileKey('fibrin'))
        .setDepth(-0.45)
        .setTileScale(0.35)
        .setTint(0xffe2a8)
        .setAlpha(0.28)
        .setVisible(false);
    }
    return null;
  }

  objects(): Phaser.GameObjects.GameObject[] {
    const sprites = [...this.solidSprites, ...this.zoneSprites].filter((o): o is Sprite => o !== null);
    return [this.under, this.over, this.channel, ...(this.rock ? [this.rock] : []), ...sprites, ...this.cellSprites];
  }

  draw(camera: Phaser.Cameras.Scene2D.Camera, mood: Mood, seconds: number, tideY: number, cells: readonly Pose[], cellData: readonly Cell[], pickups: readonly PickupState[], egg: Egg, eggHits: number): void {
    const view = camera.worldView;
    const top = view.y - 80;
    const bottom = view.bottom + 80;
    const u = this.under.clear();
    const o = this.over.clear();

    this.drawBackground(view, mood, top, bottom);
    this.drawZones(u, top, bottom, seconds);
    this.drawSolids(u, top, bottom, seconds, mood);
    this.drawScent(u, top, bottom, seconds);
    this.drawPickups(u, pickups, top, bottom, seconds);
    this.drawEgg(u, egg, eggHits, top, bottom, seconds);
    this.drawCells(o, cells, cellData, top, bottom, seconds);
    this.drawTide(o, camera, tideY, seconds);
    this.drawWalls(o, view, mood, seconds);
  }

  /** Rock photo across the whole view, then the open water painted over it between the walls. */
  private drawBackground(view: Phaser.Geom.Rectangle, mood: Mood, top: number, bottom: number): void {
    if (this.rock) {
      this.rock.setPosition(view.x, view.y).setSize(view.width, view.height).setTint(dim(mood.tissue, 0.62));
      // Keep the photo fixed to the world, not the screen.
      this.rock.tilePositionX = view.x / ROCK_TILE_SCALE;
      this.rock.tilePositionY = view.y / ROCK_TILE_SCALE;
    }
    const c = this.channel.clear();
    const t = this.track;
    c.fillStyle(mood.bg, 1);
    const p = this.poly;
    for (let i = 0; i < t.wallY.length - 1; i++) {
      const y0 = t.wallY[i]!;
      const y1 = t.wallY[i + 1]!;
      if (y0 < top || y1 > bottom) continue;
      const h0 = t.wallHalf[i]!;
      const h1 = t.wallHalf[i + 1]!;
      p[0]!.x = -h0; p[0]!.y = y0;
      p[1]!.x = h0; p[1]!.y = y0;
      p[2]!.x = h1; p[2]!.y = y1;
      p[3]!.x = -h1; p[3]!.y = y1;
      c.fillPoints(p, true);
    }
  }

  private drawWalls(g: Phaser.GameObjects.Graphics, view: Phaser.Geom.Rectangle, mood: Mood, seconds: number): void {
    const t = this.track;
    const top = view.y - 40;
    const bottom = view.bottom + 40;
    const left = view.x - 40;
    const right = view.right + 40;
    const pulse = 0.5 + 0.5 * Math.sin(seconds * 0.9);

    for (let i = 0; i < t.wallY.length - 1; i++) {
      const y0 = t.wallY[i]!;
      const y1 = t.wallY[i + 1]!;
      if (y0 < top || y1 > bottom) continue; // wallY decreases: segment spans [y1, y0]
      const h0 = t.wallHalf[i]!;
      const h1 = t.wallHalf[i + 1]!;

      g.fillStyle(mood.rock, this.rockAlpha);
      for (const side of [-1, 1]) {
        const p = this.poly;
        p[0]!.x = side * h0; p[0]!.y = y0;
        p[1]!.x = side * h1; p[1]!.y = y1;
        p[2]!.x = side * BIG; p[2]!.y = y1;
        p[3]!.x = side * BIG; p[3]!.y = y0;
        if (side < 0 ? left < -Math.min(h0, h1) : right > Math.min(h0, h1)) g.fillPoints(p, true);
      }
      // Soft pulsing glow, then the crisp edge.
      for (const side of [-1, 1]) {
        // Depth: the rock darkens in steps going back from the lip, like looking into a fold.
        for (let k = 0; k < 4; k++) {
          g.lineStyle(26, 0x1a0306, 0.13);
          g.lineBetween(side * (h0 + 8 + k * 22), y0, side * (h1 + 8 + k * 22), y1);
        }
        g.lineStyle(10 + pulse * 3, mood.edge, 0.07 + pulse * 0.03);
        g.lineBetween(side * (h0 + 2), y0, side * (h1 + 2), y1);
      }
    }
    this.drawLips(g, view, mood, seconds);

    // Start and top caps.
    for (const y of [t.bottom, t.top]) {
      if (y < top || y > bottom) continue;
      const half = t.wallHalf[y === t.bottom ? 0 : t.wallHalf.length - 1]!;
      g.fillStyle(mood.rock, this.rockAlpha);
      g.fillRect(-half - 8, y === t.bottom ? y : y - BIG, half * 2 + 16, BIG);
      g.lineStyle(3, mood.edge, 0.65);
      g.lineBetween(-half, y, half, y);
    }
  }

  /** One lobe of wet tissue; `rot` turns its long axis (radians). */
  private lobe(g: Phaser.GameObjects.Graphics, x: number, y: number, rx: number, ry: number, rot: number, mood: Mood, r1: number, r2: number): void {
    g.save();
    g.translateCanvas(x, y);
    g.rotateCanvas(rot);
    g.fillStyle(0x2a070c, 0.55);
    g.fillEllipse(0, 0, rx * 2.3, ry * 2.3);
    g.fillStyle(dim(mood.tissue, 0.45 + 0.35 * r1), 0.92);
    g.fillEllipse(0, -ry * 0.05, rx * 2, ry * 2);
    g.fillStyle(dim(mood.tissue, 0.95), 0.55);
    g.fillEllipse(-rx * 0.1, -ry * 0.4, rx * 1.2, ry * 0.8);
    g.fillStyle(0xffe3e8, 0.5);
    g.fillEllipse(-rx * 0.3, -ry * 0.55, rx * 0.6, ry * 0.35);
    g.restore();
  }

  /** A solid's rim: tissue lobes all the way round, so it reads as a lump of flesh and not a drawn shape. */
  private rimBlock(g: Phaser.GameObjects.Graphics, s: Extract<Solid, { kind: 'block' }>, mood: Mood, seconds: number): void {
    const hw = s.w / 2;
    const hh = s.h / 2;
    const step = 24;
    // Fill the middle with lobes first, so the block is a solid lump with no hollow in it.
    const rows = Math.max(1, Math.round(s.h / 22) - 1);
    const cols = Math.max(2, Math.round(s.w / 26) - 1);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const k = Math.round(s.x * 3 + s.y * 5 + row * 101 + col * 17);
        const r1 = rand(k);
        const r2 = rand(k + 1);
        const x = s.x - hw + ((col + 0.5 + (row % 2) * 0.3) / cols) * s.w * 0.96 + 3;
        const y = s.y - hh + ((row + 0.5) / rows) * s.h;
        const swell = 1 + 0.06 * Math.sin(seconds * 1.2 + k);
        this.lobe(g, x, y, (s.w / cols) * (0.7 + 0.3 * r1) * swell, (13 + 8 * r2) * swell, (r2 - 0.5) * 0.5, mood, r1, r2);
      }
    }
    const sides: Array<[number, number, number, number, number]> = [
      // x0, y0, dx, dy (unit along the side), normal angle
      [s.x - hw, s.y - hh, 1, 0, -Math.PI / 2],
      [s.x + hw, s.y - hh, 0, 1, 0],
      [s.x + hw, s.y + hh, -1, 0, Math.PI / 2],
      [s.x - hw, s.y + hh, 0, -1, Math.PI],
    ];
    for (const [x0, y0, dx, dy, normal] of sides) {
      const len = dx !== 0 ? s.w : s.h;
      const count = Math.max(2, Math.round(len / step));
      for (let i = 0; i < count; i++) {
        const f = (i + 0.5) / count;
        const k = Math.round(s.x * 3 + s.y * 5 + i * 13 + normal * 7);
        const r1 = rand(k);
        const r2 = rand(k + 1);
        const swell = 1 + 0.06 * Math.sin(seconds * 1.2 + k);
        const out = 1 + 3 * r2;
        const cx = x0 + dx * len * f + Math.cos(normal) * out;
        const cy = y0 + dy * len * f + Math.sin(normal) * out;
        this.lobe(g, cx, cy, (len / count) * (0.8 + 0.4 * r1) * swell, (12 + 10 * r2) * swell, normal + Math.PI / 2, mood, r1, r2);
      }
    }
  }

  private rimPillar(g: Phaser.GameObjects.Graphics, s: Extract<Solid, { kind: 'pillar' }>, mood: Mood, seconds: number): void {
    const count = Math.max(8, Math.round((Math.PI * 2 * s.r) / 22));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const k = Math.round(s.x * 3 + s.y * 5 + i * 11);
      const r1 = rand(k);
      const r2 = rand(k + 1);
      const swell = 1 + 0.06 * Math.sin(seconds * 1.2 + k);
      const d = s.r + 3 + 3 * r2;
      this.lobe(g, s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, ((Math.PI * s.r) / count) * (0.9 + 0.3 * r1) * swell, (9 + 8 * r2) * swell, a + Math.PI / 2, mood, r1, r2);
    }
  }

  /** The wall's lip: soft, wet lobes of tissue that swell slowly, so the edge never reads as a straight line. */
  private drawLips(g: Phaser.GameObjects.Graphics, view: Phaser.Geom.Rectangle, mood: Mood, seconds: number): void {
    const t = this.track;
    const SPACING = 28;
    const first = Math.ceil((view.y - 60) / SPACING);
    const last = Math.floor((view.bottom + 60) / SPACING);
    for (let i = first; i <= last; i++) {
      const y = i * SPACING;
      if (y > t.bottom || y < t.top) continue;
      const hw = halfWidthAt(t, y);
      for (const side of [-1, 1]) {
        const r1 = rand(i * 2 + (side > 0 ? 1 : 0));
        const r2 = rand(i * 7 + 3 + (side > 0 ? 5 : 0));
        const swell = 1 + 0.07 * Math.sin(seconds * 1.1 + i * 0.9 + side);
        const rx = (8 + 12 * r1 * r1) * swell;
        const ry = (28 + 26 * r2) * swell;
        const cx = side * (hw + 6 + 5 * r2);
        const cy = y + (r1 - 0.5) * 18;
        // Dark crease behind, then the pink body of the fold, then a wet highlight on its lit side.
        g.fillStyle(0x2a070c, 0.5);
        g.fillEllipse(cx, cy, rx * 2.3, ry * 2.2);
        g.fillStyle(dim(mood.tissue, 0.45 + 0.35 * r1), 0.9);
        g.fillEllipse(cx - side * 2, cy, rx * 2, ry * 1.9);
        g.fillStyle(dim(mood.tissue, 0.95), 0.55);
        g.fillEllipse(cx - side * rx * 0.35, cy - ry * 0.2, rx * 1.1, ry * 1.0);
        g.fillStyle(0xffe3e8, 0.5);
        g.fillEllipse(cx - side * rx * 0.55, cy - ry * 0.45, rx * 0.5, ry * 0.4);
      }
    }
  }

  private drawZones(g: Phaser.GameObjects.Graphics, top: number, bottom: number, seconds: number): void {
    for (const [i, z] of this.track.zones.entries()) {
      const sprite = this.zoneSprites[i];
      const shown = visible(z, top, bottom);
      sprite?.setVisible(shown);
      if (!shown) continue;
      if (sprite && z.kind === 'acid') sprite.setRotation(seconds * 0.12 + i);
      switch (z.kind) {
        case 'acid': {
          const wob = Math.sin(seconds * 2 + z.x) * 3;
          g.fillStyle(0x4dff7a, 0.07);
          g.fillCircle(z.x, z.y, z.r + 26 + wob);
          g.fillStyle(0x4dff7a, 0.18);
          g.fillCircle(z.x, z.y, z.r + 8 + wob);
          g.fillStyle(0x7dff9b, sprite ? 0.14 : 0.38);
          g.fillCircle(z.x, z.y, z.r - 4);
          g.lineStyle(3, 0xc6ffd5, 0.7);
          g.strokeCircle(z.x, z.y, z.r);
          break;
        }
        case 'mucus':
          g.fillStyle(0xe8b84a, sprite ? 0.1 : 0.22);
          g.fillRoundedRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h, 28);
          g.lineStyle(6, 0xffe08a, 0.16);
          g.strokeRoundedRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h, 28);
          break;
        case 'channel': {
          g.fillStyle(0xfff3b0, 0.3);
          g.fillRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
          // Streaks flowing up the channel.
          g.lineStyle(3, 0xffffff, 0.55);
          for (let i = 0; i < 6; i++) {
            const f = ((seconds * 0.9 + i / 6) % 1);
            const y = z.y + z.h / 2 - f * z.h;
            g.lineBetween(z.x - z.w * 0.2 * (i % 2 ? 1 : -1), y, z.x - z.w * 0.2 * (i % 2 ? 1 : -1), y - 26);
          }
          break;
        }
        case 'current':
          this.drawCurrent(g, z, seconds);
          break;
      }
    }
  }

  private drawCurrent(g: Phaser.GameObjects.Graphics, z: Extract<Zone, { kind: 'current' }>, seconds: number): void {
    g.fillStyle(0x6aa7ff, 0.05);
    g.fillRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
    const mag = Math.hypot(z.fx, z.fy);
    const dx = z.fx / mag;
    const dy = z.fy / mag;
    const speed = 0.35 + mag / 500;
    const lanes = Math.max(2, Math.round((Math.abs(dy) > Math.abs(dx) ? z.w : z.h) / 70));
    const run = Math.abs(dy) > Math.abs(dx) ? z.h : z.w;
    g.lineStyle(3, 0xbcd6ff, 0.4);
    for (let lane = 0; lane < lanes; lane++) {
      for (let k = 0; k < 4; k++) {
        const f = (seconds * speed + k / 4 + lane * 0.17) % 1;
        const along = (f - 0.5) * run;
        const across = ((lane + 0.5) / lanes - 0.5) * (Math.abs(dy) > Math.abs(dx) ? z.w : z.h);
        const x = z.x + (Math.abs(dy) > Math.abs(dx) ? across : along * Math.sign(dx));
        const y = z.y + (Math.abs(dy) > Math.abs(dx) ? along * Math.sign(dy) : across);
        g.lineBetween(x, y, x + dx * 34, y + dy * 34);
      }
    }
  }

  private drawSolids(g: Phaser.GameObjects.Graphics, top: number, bottom: number, seconds: number, mood: Mood): void {
    const tint = dim(mood.tissue, 0.5);
    for (const [i, s] of this.track.solids.entries()) {
      const reach = s.kind === 'block' ? s.h / 2 : s.r;
      const sprite = this.solidSprites[i];
      const shown = s.y + reach >= top && s.y - reach <= bottom;
      sprite?.setVisible(shown);
      if (!shown) continue;
      sprite?.setTint(tint);
      this.drawSolid(g, s, seconds, mood, sprite != null);
    }
  }

  private drawSolid(g: Phaser.GameObjects.Graphics, s: Solid, seconds: number, mood: Mood, textured: boolean): void {
    if (s.kind === 'block') {
      if (textured) {
        // Inner shadow so the mass looks thick, then a rim of lobes.
        g.fillStyle(mood.rock, 0.55);
        g.fillRoundedRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, Math.min(16, s.h / 2));
        g.lineStyle(14, 0x2a070c, 0.4);
        g.strokeRoundedRect(s.x - s.w / 2 + 5, s.y - s.h / 2 + 5, s.w - 10, s.h - 10, Math.min(12, s.h / 2));
        this.rimBlock(g, s, mood, seconds);
        return;
      }
      g.fillStyle(mood.rock, 0.96);
      g.fillRoundedRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, Math.min(16, s.h / 2));
      g.fillStyle(mood.edge, 0.16);
      g.fillRoundedRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, Math.min(16, s.h / 2));
      g.lineStyle(3, mood.edge, 0.6);
      g.strokeRoundedRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, Math.min(16, s.h / 2));
    } else if (s.kind === 'pillar') {
      g.fillStyle(mood.edge, 0.1);
      g.fillCircle(s.x, s.y, s.r + 14);
      if (textured) {
        g.fillStyle(mood.rock, 0.25);
        g.fillCircle(s.x, s.y, s.r);
        this.rimPillar(g, s, mood, seconds);
        return;
      }
      g.fillStyle(mood.rock, 0.96);
      g.fillCircle(s.x, s.y, s.r);
      g.fillStyle(mood.edge, 0.2);
      g.fillCircle(s.x, s.y, s.r);
      g.lineStyle(3, mood.edge, 0.6);
      g.strokeCircle(s.x, s.y, s.r);
    } else {
      // Bounce pad: a squishy pink cell that pulses.
      const pulse = 1 + Math.sin(seconds * 4 + s.x) * 0.06;
      g.fillStyle(0xff6fb5, 0.14);
      g.fillCircle(s.x, s.y, (s.r + 20) * pulse);
      g.fillStyle(0xff6fb5, 0.75);
      g.fillCircle(s.x, s.y, s.r * pulse);
      g.fillStyle(0xffd0e6, 0.8);
      g.fillCircle(s.x - s.r * 0.25, s.y - s.r * 0.3, s.r * 0.35);
      g.lineStyle(3, 0xffd0e6, 0.9);
      g.strokeCircle(s.x, s.y, s.r * pulse);
    }
  }

  /** The egg: a warm glowing oval that cracks as someone nears winning, and warns before it shoves. */
  private drawEgg(g: Phaser.GameObjects.Graphics, egg: Egg, hits: number, top: number, bottom: number, seconds: number): void {
    if (egg.r <= 0 || egg.y + 320 < top || egg.y - 320 > bottom) return;
    const { x, y, r } = egg;
    const cfg = CONFIG.egg;
    const warn = egg.pulseTimer < 1 ? 1 - egg.pulseTimer : 0; // 0 -> 1 over the last second
    const breathe = 1 + Math.sin(seconds * 2) * 0.03 + warn * 0.06;

    // Halo, brighter as a pulse approaches.
    g.fillStyle(0xffd36b, 0.07 + warn * 0.1);
    g.fillCircle(x, y, r * 4.4);
    g.fillStyle(0xffd36b, 0.1 + warn * 0.12);
    g.fillCircle(x, y, r * 2.6);
    g.fillStyle(0xfff0b0, 0.16 + warn * 0.14);
    g.fillCircle(x, y, r * 1.6 * breathe);

    // Warning ring closing in on the egg: the shove is coming.
    if (warn > 0) {
      g.lineStyle(4, 0xffe9a0, 0.2 + warn * 0.6);
      g.strokeCircle(x, y, cfg.pulseRadius - (cfg.pulseRadius - r - 14) * warn);
    }

    // The egg cell: a ring of small cells around a thick translucent shell, around a speckled interior.
    const w = r * 0.9 * breathe;
    const h = r * 1.12 * breathe;
    const CUMULUS = 22;
    for (let i = 0; i < CUMULUS; i++) {
      const a = (i / CUMULUS) * TAU + Math.sin(seconds * 0.4 + i) * 0.03;
      const d = 1.2 + 0.07 * Math.sin(i * 2.3 + seconds * 0.8);
      const cx = x + Math.cos(a) * w * d;
      const cy = y + Math.sin(a) * h * d;
      const cr = r * (0.17 + 0.04 * Math.sin(i * 1.7));
      g.fillStyle(0xb9742b, 0.55);
      g.fillCircle(cx, cy, cr * 1.15);
      g.fillStyle(0xffd08a, 0.75);
      g.fillCircle(cx - cr * 0.15, cy - cr * 0.15, cr * 0.85);
      g.fillStyle(0xfff3d6, 0.7);
      g.fillCircle(cx - cr * 0.35, cy - cr * 0.35, cr * 0.28);
    }
    // Shell (thick, glassy) then the interior.
    g.fillStyle(0xd99a2b, 0.9);
    g.fillEllipse(x, y, w * 2.18, h * 2.18);
    g.fillStyle(0xffe2a0, 0.6);
    g.fillEllipse(x, y, w * 2.04, h * 2.04);
    g.fillStyle(0xe8a640, 1);
    g.fillEllipse(x, y, w * 1.82, h * 1.82);
    g.fillStyle(0xffc857, 1);
    g.fillEllipse(x - 2, y - 2, w * 1.68, h * 1.68);
    g.fillStyle(0xffe9a8, 0.95);
    g.fillEllipse(x - w * 0.14, y - h * 0.18, w * 1.18, h * 1.22);
    // Granular cytoplasm and a faint nucleus.
    for (let i = 0; i < 26; i++) {
      const a = i * 2.399963;
      const d = Math.sqrt((i + 0.5) / 26) * 0.78;
      g.fillStyle(i % 3 === 0 ? 0xc98524 : 0xfff6dc, i % 3 === 0 ? 0.3 : 0.45);
      g.fillCircle(x + Math.cos(a) * w * d, y + Math.sin(a) * h * d, 1.4 + (i % 4) * 0.5);
    }
    g.fillStyle(0xd99a2b, 0.35);
    g.fillCircle(x + w * 0.12, y + h * 0.1, r * 0.3);
    g.lineStyle(1.5, 0xb9742b, 0.4);
    g.strokeCircle(x + w * 0.12, y + h * 0.1, r * 0.3);
    // Glassy shine and rim.
    g.fillStyle(0xffffff, 0.85);
    g.fillEllipse(x - w * 0.46, y - h * 0.52, w * 0.4, h * 0.22);
    g.fillStyle(0xffffff, 0.4);
    g.fillCircle(x - w * 0.7, y - h * 0.2, r * 0.07);
    g.lineStyle(3, 0xfff3c4, 0.9);
    g.strokeEllipse(x, y, w * 2.18, h * 2.18);

    // Cracks grow with the best player's progress.
    g.lineStyle(3, 0x6b3d05, 0.9);
    for (let i = 0; i < Math.min(hits, EGG_CRACKS.length); i++) {
      const pts = EGG_CRACKS[i]!;
      g.beginPath();
      g.moveTo(x + pts[0]! * w, y + pts[1]! * h);
      for (let k = 2; k < pts.length; k += 2) g.lineTo(x + pts[k]! * w, y + pts[k + 1]! * h);
      g.strokePath();
    }
    if (hits > 0) {
      // Light leaking through the cracks.
      g.lineStyle(7, 0xfff3c4, 0.15 + 0.05 * hits);
      for (let i = 0; i < Math.min(hits, EGG_CRACKS.length); i++) {
        const pts = EGG_CRACKS[i]!;
        g.beginPath();
        g.moveTo(x + pts[0]! * w, y + pts[1]! * h);
        for (let k = 2; k < pts.length; k += 2) g.lineTo(x + pts[k]! * w, y + pts[k + 1]! * h);
        g.strokePath();
      }
    }

    // Sparkles orbiting.
    for (let i = 0; i < 6; i++) {
      const a = seconds * 0.7 + (i / 6) * TAU;
      const d = r * (2 + 0.25 * Math.sin(seconds * 1.3 + i));
      g.fillStyle(0xfff0b0, 0.7);
      g.fillCircle(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, 3.2);
    }
  }

  /** Floating bubbles: mystery (iridescent), vitamin (green cross) and rare (gold). */
  private drawPickups(g: Phaser.GameObjects.Graphics, state: readonly PickupState[], top: number, bottom: number, seconds: number): void {
    const spawns = this.track.pickups;
    const r = CONFIG.items.pickupRadius;
    for (let i = 0; i < spawns.length; i++) {
      const p = spawns[i]!;
      if (p.y < top || p.y > bottom) continue;
      const st = state[i]!;
      const bob = Math.sin(seconds * 2.2 + p.x * 0.05 + i) * 5;
      const x = p.x;
      const y = p.y + bob;
      if (!st.active) {
        // A faint ring where it will return.
        g.lineStyle(2, 0xffffff, 0.12);
        g.strokeCircle(p.x, p.y, r * 0.7);
        continue;
      }
      const hue = p.kind === 'vitamin' ? 0x6ee787 : p.rare ? 0xffd36b : 0x9fc4ff;
      g.fillStyle(hue, 0.12);
      g.fillCircle(x, y, r * 1.9);
      g.fillStyle(hue, 0.28);
      g.fillCircle(x, y, r);
      g.lineStyle(3, hue, 0.95);
      g.strokeCircle(x, y, r);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(x - r * 0.35, y - r * 0.4, r * 0.2);
      if (p.kind === 'vitamin') {
        g.fillStyle(0xffffff, 0.95);
        g.fillRoundedRect(x - 3, y - 11, 6, 22, 2);
        g.fillRoundedRect(x - 11, y - 3, 22, 6, 2);
      } else {
        // A "?" made of an arc, a stem and a dot.
        g.lineStyle(4, 0xffffff, 0.95);
        g.beginPath();
        g.arc(x, y - 4, 7, Math.PI, Math.PI * 2.6, false);
        g.strokePath();
        g.lineBetween(x + 4, y + 2, x, y + 5);
        g.fillStyle(0xffffff, 0.95);
        g.fillCircle(x, y + 11, 2.4);
      }
      if (p.rare) {
        const a = seconds * 1.5 + i;
        g.fillStyle(0xfff0b0, 0.9);
        g.fillCircle(x + Math.cos(a) * (r + 8), y + Math.sin(a) * (r + 8), 2.6);
      }
    }
  }

  /** Gold specks drifting down the correct fork branch toward the player. */
  private drawScent(g: Phaser.GameObjects.Graphics, top: number, bottom: number, seconds: number): void {
    const { scent, top: forkTop, bottom: forkBottom } = this.track.fork;
    if (forkBottom < top || forkTop - 500 > bottom) return;
    const length = forkBottom - scent.y + 500;
    for (let i = 0; i < 26; i++) {
      const f = (seconds * 0.07 + i / 26) % 1;
      const y = scent.y + f * length;
      const x = scent.x * (1 - f * 0.3) + Math.sin(seconds * 1.3 + i * 2.1) * 36;
      const a = Math.sin(f * Math.PI) * 0.55;
      g.fillStyle(0xffd36b, a * 0.4);
      g.fillCircle(x, y, 9);
      g.fillStyle(0xfff0b0, a);
      g.fillCircle(x, y, 3.2);
    }
  }

  private drawCells(g: Phaser.GameObjects.Graphics, poses: readonly Pose[], cells: readonly Cell[], top: number, bottom: number, seconds: number): void {
    const r = CONFIG.cell.radius;
    for (const c of cells) {
      const p = poses[c.id]!;
      const sprite = this.cellSprites[c.id];
      const shown = p.y + r >= top && p.y - r <= bottom;
      sprite?.setVisible(shown);
      if (!shown) continue;
      const swollen = c.holding >= 0;
      const wob = 1 + Math.sin(seconds * 3 + c.id) * 0.04 + (swollen ? 0.1 : 0);
      g.fillStyle(0xffe6f0, 0.1);
      g.fillCircle(p.x, p.y, r * 1.9);
      if (sprite) {
        // The cell skin is a real white-blood-cell photo, slowly turning; eyes and outline stay on top.
        sprite.setPosition(p.x, p.y).setRotation(seconds * 0.25 + c.id).setDisplaySize(r * wob * 2.3, r * wob * 2.3);
        sprite.setTint(swollen ? 0xffb0b0 : 0xffffff);
      } else {
        g.fillStyle(0xf6d6e4, 0.9);
        g.fillCircle(p.x, p.y, r * wob);
        // Nucleus: a three-lobed blob.
        g.fillStyle(0xb06aff, 0.85);
        for (let i = 0; i < 3; i++) {
          const a = seconds * 0.6 + (i / 3) * TAU;
          g.fillCircle(p.x + Math.cos(a) * r * 0.32, p.y + Math.sin(a) * r * 0.32, r * 0.3);
        }
      }
      g.lineStyle(3, 0xffffff, 0.8);
      g.strokeCircle(p.x, p.y, r * wob);
      // Eyes glare toward the target; angry brows when hunting.
      const hunting = c.target !== -1 || swollen;
      for (const side of [-1, 1]) {
        const ex = p.x + side * r * 0.36;
        const ey = p.y - r * 0.5;
        g.fillStyle(0xffffff, 1);
        g.fillCircle(ex, ey, 6);
        g.fillStyle(0x2a1030, 1);
        g.fillCircle(ex, ey + 1, 3);
        if (hunting) {
          g.lineStyle(3, 0x2a1030, 1);
          g.lineBetween(ex - 7, ey - 8 + (side < 0 ? 0 : 5), ex + 7, ey - 8 + (side < 0 ? 5 : 0));
        }
      }
    }
  }

  private drawTide(g: Phaser.GameObjects.Graphics, camera: Phaser.Cameras.Scene2D.Camera, tideY: number, seconds: number): void {
    const view = camera.worldView;
    if (tideY > view.bottom + 60) return;
    const left = view.x - 60;
    const width = view.width + 120;
    const bottom = view.bottom + 60;

    // Wavy front, built from a sine across the view.
    const n = this.wavePoints.length;
    for (let i = 0; i < n; i++) {
      const x = left + (i / (n - 1)) * width;
      this.wavePoints[i]!.set(x, tideY + Math.sin(x * 0.02 + seconds * 2.2) * 8 + Math.sin(x * 0.045 - seconds * 1.4) * 4);
    }
    g.fillStyle(0x3dff7a, 0.3);
    g.fillRect(left, tideY + 10, width, Math.max(0, bottom - tideY - 10));
    g.fillStyle(0x3dff7a, 0.14);
    g.fillRect(left, tideY - 60, width, 60);
    g.lineStyle(10, 0xb6ffca, 0.22);
    g.strokePoints(this.wavePoints, false);
    g.lineStyle(4, 0xe4ffec, 0.9);
    g.strokePoints(this.wavePoints, false);

    // Bubbles rising from the acid.
    for (let i = 0; i < 18; i++) {
      const f = (seconds * 0.35 + i * 0.173) % 1;
      const x = left + ((i * 0.618) % 1) * width + Math.sin(seconds + i) * 14;
      const y = tideY + 30 + (1 - f) * Math.min(300, bottom - tideY);
      if (y > bottom) continue;
      g.lineStyle(2, 0xd8ffe2, 0.55 * f);
      g.strokeCircle(x, y, 3 + (i % 4) * 2.5);
    }
  }
}

function visible(z: Zone, top: number, bottom: number): boolean {
  const reach = z.kind === 'acid' ? z.r + 30 : z.h / 2;
  return z.y + reach >= top && z.y - reach <= bottom;
}
