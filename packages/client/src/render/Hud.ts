import Phaser from 'phaser';
import { CONFIG, type Swimmer } from '@youexist/shared';
import { ITEM_STYLES, drawItemIcon } from './itemStyle';
import type { DashButton, DPad } from '../input/Controls';

/** 0 = the start line, 1 = the egg. `leader` is -1 when the player leads. */
export interface Progress {
  player: number;
  leader: number;
  tide: number;
  /** Egg hits (of 5) for the player and for whoever is closest to winning. */
  eggMine: number;
  eggBest: number;
  eggBestName: string;
  /** Show the egg pips (once anyone has scored or the player is in the arena). */
  showEgg: boolean;
  /** The egg is close enough to smash: the button says SMASH and a prompt appears. */
  eggNear: boolean;
  /** Screen-space spot on the edge pointing at the egg while it is off-screen, else null. */
  eggArrow: { x: number; y: number; angle: number } | null;
}

type Mode = 'play' | 'ko' | 'spectate' | 'result';

const FONT = 'system-ui, sans-serif';
const FEED_LINES = 4;
const FEED_SECONDS = 4;
const DASH_BUTTON_RADIUS = 78;
const DPAD_RADIUS = 92;

/** Screen-space UI: health, dash button, knockout feed and the knocked-out card. */
export class Hud {
  private readonly scene: Phaser.Scene;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly dashLabel: Phaser.GameObjects.Text;
  private readonly feed: { text: Phaser.GameObjects.Text; age: number }[] = [];
  private readonly koTitle: Phaser.GameObjects.Text;
  private readonly koSub: Phaser.GameObjects.Text;
  private readonly banner: Phaser.GameObjects.Text;
  private readonly againLabel: Phaser.GameObjects.Text;
  private readonly creditsLabel: Phaser.GameObjects.Text;
  private readonly hintLabel: Phaser.GameObjects.Text;
  private readonly eggLabel: Phaser.GameObjects.Text;
  private readonly promptLabel: Phaser.GameObjects.Text;
  private readonly arrowLabel: Phaser.GameObjects.Text;
  private mode: Mode = 'play';
  private again = { x: 0, y: 0, w: 0, h: 0 };
  private readonly slotLabel: Phaser.GameObjects.Text;
  private readonly draftLabel: Phaser.GameObjects.Text;
  private dpadPos = { x: 0, y: 0 };
  private slot = { x: 0, y: 0, r: 0 };
  private bannerTween: Phaser.Tweens.Tween | undefined;
  private readonly showDashButton: boolean;
  private width = 0;
  private height = 0;

  constructor(scene: Phaser.Scene, touch: boolean) {
    this.scene = scene;
    this.showDashButton = touch;
    this.gfx = scene.add.graphics().setScrollFactor(0).setDepth(20);
    this.dashLabel = this.text(0, 0, 'DASH', 26).setOrigin(0.5).setVisible(touch);
    for (let i = 0; i < FEED_LINES; i++) {
      this.feed.push({ text: this.text(0, 0, '', 20).setOrigin(1, 0).setVisible(false), age: 99 });
    }
    this.koTitle = this.text(0, 0, 'KNOCKED OUT', 64).setOrigin(0.5).setVisible(false);
    this.koSub = this.text(0, 0, '', 26).setOrigin(0.5).setVisible(false).setAlign('center');
    this.banner = this.text(0, 0, '', 46).setOrigin(0.5).setAlpha(0);
    this.creditsLabel = this.text(0, 0, 'Image credits', 20).setOrigin(0.5).setAlpha(0.6).setVisible(false);
    this.againLabel = this.text(0, 0, 'PLAY AGAIN', 34).setOrigin(0.5).setVisible(false).setColor('#1b1405').setStroke('#ffd166', 0);
    this.hintLabel = this.text(0, 0, '', 20).setOrigin(0.5).setVisible(false).setAlign('center');
    this.eggLabel = this.text(0, 0, '', 17).setOrigin(0.5, 0).setVisible(false);
    this.promptLabel = this.text(0, 0, 'SMASH INTO THE EGG!', 40).setOrigin(0.5).setColor('#ffd36b').setVisible(false);
    this.arrowLabel = this.text(0, 0, 'THE EGG', 18).setOrigin(0.5).setColor('#ffd36b').setVisible(false);
    this.slotLabel = this.text(0, 0, '', 18).setOrigin(0.5, 0);
    this.draftLabel = this.text(244, 36, 'DRAFT +15%', 15).setOrigin(0, 0.5).setColor('#9fe8ff').setVisible(false);
  }

  /** Big stage-name banner that fades in and out. */
  showBanner(title: string, color: string): void {
    this.bannerTween?.stop();
    this.banner.setText(title).setColor(color).setAlpha(0).setScale(0.8);
    this.bannerTween = this.scene.tweens.add({
      targets: this.banner,
      alpha: { from: 0, to: 1 },
      scale: 1,
      duration: 350,
      hold: 1500,
      yoyo: true,
      ease: 'Cubic.Out',
    });
  }

  layout(
    width: number,
    height: number,
    place: { dpad: (x: number, y: number, r: number) => void; dash: (x: number, y: number, r: number) => void; item: (x: number, y: number, r: number) => void },
  ): void {
    this.width = width;
    this.height = height;
    // Touch: anchor the buttons to the bottom-right corner so they stay put under the thumb.
    const bx = width - DASH_BUTTON_RADIUS - 28;
    const by = height - DASH_BUTTON_RADIUS - 96;
    this.dashLabel.setPosition(bx, by);
    // D-pad in the bottom-left corner for the left thumb.
    this.dpadPos = { x: DPAD_RADIUS + 28, y: height - DPAD_RADIUS - 96 };
    place.dpad(this.dpadPos.x, this.dpadPos.y, this.showDashButton ? DPAD_RADIUS : 0);
    place.dash(bx, by, this.showDashButton ? DASH_BUTTON_RADIUS : 0);
    // The item slot is a button on touch, and a plain indicator (keys E / right click) on desktop.
    this.slot = this.showDashButton ? { x: bx - 150, y: by + 20, r: 52 } : { x: 56, y: height - 120, r: 34 };
    place.item(this.slot.x, this.slot.y, this.showDashButton ? this.slot.r : 0);
    // Centred under the touch button; left-aligned with the screen edge on desktop so it never clips.
    this.slotLabel
      .setOrigin(this.showDashButton ? 0.5 : 0, 0)
      .setPosition(this.showDashButton ? this.slot.x : 16, this.slot.y + this.slot.r + 8);
    this.feed.forEach((f, i) => f.text.setPosition(width - 16, 16 + i * 28));
    this.banner.setPosition(width / 2, height * 0.28);
    this.koTitle.setPosition(width / 2, height * 0.26);
    this.koSub.setPosition(width / 2, height * 0.26 + 120);
    this.hintLabel.setPosition(width / 2, height * 0.66 + 80);
    this.eggLabel.setPosition(width / 2, 52);
    this.promptLabel.setPosition(width / 2, height * 0.2);
    this.placeAgain();
    this.creditsLabel.setPosition(width / 2, height - 150);
  }

  /** The Play Again button is big on the cards and a small pill while spectating. */
  private placeAgain(): void {
    const pill = this.mode === 'spectate';
    this.again = pill
      ? { x: this.width / 2, y: this.height - 56, w: 250, h: 56 }
      : { x: this.width / 2, y: this.height * 0.66, w: 380, h: 88 };
    this.againLabel.setPosition(this.again.x, this.again.y).setFontSize(pill ? 24 : 36);
  }

  /** Is a tap at (x, y) on the small credits link under the cards? */
  hitCredits(x: number, y: number): boolean {
    if (this.mode !== 'result') return false;
    return Math.abs(x - this.width / 2) <= 90 && Math.abs(y - (this.height - 150)) <= 28;
  }

  /** Is a tap at (x, y) on the Play Again button? */
  hitAgain(x: number, y: number): boolean {
    if (this.mode === 'play') return false;
    const a = this.again;
    return Math.abs(x - a.x) <= a.w / 2 + 12 && Math.abs(y - a.y) <= a.h / 2 + 12;
  }

  get overlay(): Mode {
    return this.mode;
  }

  /** Everything this HUD draws, for camera assignment. */
  objects(): Phaser.GameObjects.GameObject[] {
    return [this.gfx, this.dashLabel, this.koTitle, this.koSub, this.banner, this.againLabel, this.creditsLabel, this.hintLabel, this.eggLabel, this.promptLabel, this.arrowLabel, this.slotLabel, this.draftLabel, ...this.feed.map((f) => f.text)];
  }

  /** Add a line to the knockout feed (newest on top). */
  report(message: string): void {
    for (let i = this.feed.length - 1; i > 0; i--) {
      this.feed[i]!.text.setText(this.feed[i - 1]!.text.text);
      this.feed[i]!.age = this.feed[i - 1]!.age;
    }
    this.feed[0]!.text.setText(message);
    this.feed[0]!.age = 0;
  }

  private pop(title: string, color: string): void {
    this.koTitle.setText(title).setColor(color).setVisible(true).setAlpha(0).setScale(1.6);
    this.scene.tweens.add({ targets: this.koTitle, alpha: 1, scale: 1, duration: 350, ease: 'Back.Out' });
  }

  /** Knocked out: say who, offer Play Again, and invite a Godparent pick. */
  showKnockedOut(by: string | null): void {
    this.mode = 'ko';
    this.placeAgain();
    this.pop('KNOCKED OUT', '#ffffff');
    this.koSub.setText(by ? `by ${by}` : 'what could have been...').setVisible(true).setAlpha(0);
    this.scene.tweens.add({ targets: this.koSub, alpha: 1, delay: 400, duration: 300 });
    this.hintLabel.setText('or tap any swimmer to be their godparent').setVisible(true);
    this.againLabel.setVisible(true);
  }

  /** Watching the rest of the match, optionally cheering for someone. */
  showSpectating(cheeringFor: string | null): void {
    this.mode = 'spectate';
    this.placeAgain();
    this.koTitle.setVisible(false);
    this.koSub.setVisible(false);
    this.againLabel.setVisible(true);
    this.hintLabel
      .setText(cheeringFor ? `Godparent of ${cheeringFor}!  If they win, you earn a bonus.` : 'Tap a swimmer to be their godparent')
      .setPosition(this.width / 2, 150)
      .setVisible(true);
  }

  /** The plain-text result card at the end of a match. */
  showResult(title: string, color: string, body: string): void {
    this.mode = 'result';
    this.placeAgain();
    this.pop(title, color);
    this.koSub.setText(body).setVisible(true).setAlpha(0).setFontSize(26).setLineSpacing(8);
    this.scene.tweens.add({ targets: this.koSub, alpha: 1, delay: 350, duration: 300 });
    this.hintLabel.setText('Space or tap to go again').setPosition(this.width / 2, this.height * 0.66 + 80).setVisible(true);
    this.againLabel.setVisible(true);
    this.creditsLabel.setVisible(true);
  }

  update(player: Swimmer, button: DashButton, itemButton: DashButton, dpad: DPad, dt: number, progress: Progress): void {
    const g = this.gfx.clear();
    this.drawHealth(g, player);
    this.drawProgress(g, progress);
    this.drawSlot(g, player, itemButton);
    this.drawDraft(g, player);
    if (this.showDashButton && player.alive) {
      this.drawDashButton(g, player, button);
      this.drawDPad(g, dpad);
    }
    this.dashLabel.setVisible(this.showDashButton && player.alive);

    for (const f of this.feed) {
      f.age += dt;
      const visible = f.age < FEED_SECONDS && f.text.text !== '';
      f.text.setVisible(visible).setAlpha(Math.min(1, (FEED_SECONDS - f.age) * 2));
    }

    this.drawEgg(g, progress);
    this.drawEggGuide(g, player, progress);

    if (this.mode === 'ko' || this.mode === 'result') {
      g.fillStyle(0x000000, 0.5);
      g.fillRect(0, 0, this.width, this.height);
    }
    if (this.mode !== 'play') this.drawAgain(g);
  }

  private drawAgain(g: Phaser.GameObjects.Graphics): void {
    const a = this.again;
    const pulse = 0.5 + 0.5 * Math.sin(this.scene.time.now / 260);
    g.fillStyle(0xffd166, 0.18 + 0.1 * pulse);
    g.fillRoundedRect(a.x - a.w / 2 - 8, a.y - a.h / 2 - 8, a.w + 16, a.h + 16, a.h / 2 + 8);
    g.fillStyle(0xffd166, 1);
    g.fillRoundedRect(a.x - a.w / 2, a.y - a.h / 2, a.w, a.h, a.h / 2);
  }

  /** Near the egg: say what to do. Far but close by: point the way. */
  private drawEggGuide(g: Phaser.GameObjects.Graphics, player: Swimmer, p: Progress): void {
    const playing = this.mode === 'play' && player.alive;
    const near = playing && p.eggNear;
    // The touch button changes its label to match.
    this.dashLabel.setText(near ? 'SMASH!' : 'DASH');
    this.promptLabel.setVisible(near);
    if (near) {
      const pulse = 1 + 0.06 * Math.sin(this.scene.time.now / 160);
      this.promptLabel.setScale(pulse);
    }

    const a = playing ? p.eggArrow : null;
    this.arrowLabel.setVisible(a !== null);
    if (!a) return;
    const pulse = 0.7 + 0.3 * Math.sin(this.scene.time.now / 220);
    const cos = Math.cos(a.angle);
    const sin = Math.sin(a.angle);
    g.fillStyle(0xffd36b, 0.25 * pulse);
    g.fillCircle(a.x, a.y, 38);
    g.fillStyle(0xffd36b, 1);
    g.fillTriangle(
      a.x + cos * 26, a.y + sin * 26,
      a.x - cos * 14 - sin * 20, a.y - sin * 14 + cos * 20,
      a.x - cos * 14 + sin * 20, a.y - sin * 14 - cos * 20,
    );
    this.arrowLabel.setPosition(a.x - cos * 46, a.y - sin * 46 - 4);
  }

  /** Five pips for egg progress: yours, and the closest rival's. */
  private drawEgg(g: Phaser.GameObjects.Graphics, p: Progress): void {
    this.eggLabel.setVisible(p.showEgg && this.mode === 'play');
    if (!p.showEgg || this.mode !== 'play') return;
    const n = CONFIG.egg.hitsToWin;
    const gap = 30;
    const x0 = this.width / 2 - ((n - 1) * gap) / 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * gap;
      g.lineStyle(3, 0xffd36b, 0.9);
      g.strokeCircle(x, 24, 10);
      if (i < p.eggMine) {
        g.fillStyle(0xffd36b, 1);
        g.fillCircle(x, 24, 10);
      } else if (i < p.eggBest) {
        g.fillStyle(0xff6b7a, 0.55);
        g.fillCircle(x, 24, 6);
      }
    }
    this.eggLabel.setText(p.eggBest > p.eggMine ? `${p.eggBestName} is ahead: ${p.eggBest}/${n}` : p.eggMine > 0 ? 'EGG' : '');
  }

  /** A thin cyan bar under the health bar while you are drafting. */
  private drawDraft(g: Phaser.GameObjects.Graphics, s: Swimmer): void {
    const on = s.alive && s.draft >= 0.05;
    this.draftLabel.setVisible(on && s.draft > 0.3).setAlpha(s.draft);
    if (!on) return;
    g.fillStyle(0x9fe8ff, 0.25 + 0.65 * s.draft);
    g.fillRoundedRect(16, 40, 220 * s.draft, 6, 3);
  }

  private drawSlot(g: Phaser.GameObjects.Graphics, s: Swimmer, button: DashButton): void {
    const { x, y, r } = this.slot;
    const show = s.alive && r > 0;
    this.slotLabel.setVisible(show);
    if (!show) return;
    const rad = r * (button.pressed ? 0.92 : 1);
    if (s.item) {
      const st = ITEM_STYLES[s.item];
      const pulse = 0.5 + 0.5 * Math.sin(this.scene.time.now / 220);
      g.fillStyle(st.color, 0.2 + 0.12 * pulse);
      g.fillCircle(x, y, rad);
      g.lineStyle(4, st.color, 0.95);
      g.strokeCircle(x, y, rad);
      drawItemIcon(g, s.item, x, y, rad * 1.1);
      this.slotLabel.setText(this.showDashButton ? st.name : `${st.name}\n[E] / right-click`).setColor(st.css);
    } else {
      g.fillStyle(0x000000, 0.3);
      g.fillCircle(x, y, rad);
      g.lineStyle(3, 0xffffff, 0.25);
      g.strokeCircle(x, y, rad);
      this.slotLabel.setText(this.showDashButton ? 'ITEM' : 'no item').setColor('#8d97c7');
    }
  }

  /** Slim vertical bar down the right edge: top = the egg, bottom = the start. */
  private drawProgress(g: Phaser.GameObjects.Graphics, p: Progress): void {
    const x = this.width - 18;
    const top = 120;
    const bottom = this.height - 190;
    const at = (f: number) => bottom - (bottom - top) * Math.min(1, Math.max(0, f));
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(x - 5, top - 8, 10, bottom - top + 16, 5);
    // Everything below the tide is acid.
    g.fillStyle(0x3dff7a, 0.55);
    g.fillRoundedRect(x - 5, at(p.tide), 10, bottom - at(p.tide) + 8, 4);
    g.fillStyle(0xffd36b, 1);
    g.fillCircle(x, top - 14, 6); // the egg
    if (p.leader >= 0) {
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(x, at(p.leader), 4);
    }
    g.fillStyle(0xffd166, 1);
    g.fillCircle(x, at(p.player), 6);
    g.lineStyle(2, 0x000000, 0.7);
    g.strokeCircle(x, at(p.player), 6);
  }

  private drawHealth(g: Phaser.GameObjects.Graphics, s: Swimmer): void {
    const w = 220;
    const h = 16;
    const f = s.health / CONFIG.swimmer.maxHealth;
    g.fillStyle(0x000000, 0.5);
    g.fillRoundedRect(14, 14, w + 4, h + 4, 6);
    g.fillStyle(f > 0.6 ? 0x6ee787 : f > 0.3 ? 0xffd166 : 0xff5d6c, 1);
    if (f > 0) g.fillRoundedRect(16, 16, w * f, h, 5);
  }

  private drawDPad(g: Phaser.GameObjects.Graphics, d: DPad): void {
    const { x, y, radius: r } = d;
    const arm = r * 0.34; // half-width of each arm of the cross
    // A plus-shaped pad with rounded arms, translucent so it doesn't hide the swimmers behind it.
    g.fillStyle(0xffffff, 0.1);
    g.fillRoundedRect(x - r, y - arm, r * 2, arm * 2, arm);
    g.fillRoundedRect(x - arm, y - r, arm * 2, r * 2, arm);
    g.lineStyle(3, 0xffffff, 0.3);
    g.strokeRoundedRect(x - r, y - arm, r * 2, arm * 2, arm);
    g.strokeRoundedRect(x - arm, y - r, arm * 2, r * 2, arm);
    // Chevrons; each lights up while the held direction includes it.
    const arrows: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (const [ax, ay] of arrows) {
      const on = (ax !== 0 && d.dx === ax) || (ay !== 0 && d.dy === ay);
      const cx = x + ax * r * 0.66;
      const cy = y + ay * r * 0.66;
      const s = r * 0.14;
      g.fillStyle(on ? 0xffd166 : 0xffffff, on ? 0.95 : 0.45);
      g.fillTriangle(
        cx + ax * s, cy + ay * s,
        cx - ax * s + ay * s, cy - ay * s + ax * s,
        cx - ax * s - ay * s, cy - ay * s - ax * s,
      );
    }
  }

  private drawDashButton(g: Phaser.GameObjects.Graphics, s: Swimmer, b: DashButton): void {
    const ready = s.dashCooldown <= 0;
    const r = b.radius * (b.pressed ? 0.92 : 1);
    g.fillStyle(ready ? 0xffd166 : 0xffffff, ready ? 0.35 : 0.1);
    g.fillCircle(b.x, b.y, r);
    g.lineStyle(4, 0xffffff, ready ? 0.8 : 0.25);
    g.strokeCircle(b.x, b.y, r);
    if (!ready) {
      const progress = 1 - s.dashCooldown / CONFIG.dash.cooldownSeconds;
      g.lineStyle(8, 0xffd166, 0.8);
      g.beginPath();
      g.arc(b.x, b.y, r - 6, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      g.strokePath();
    }
    this.dashLabel.setAlpha(ready ? 1 : 0.5);
  }

  private text(x: number, y: number, value: string, size: number): Phaser.GameObjects.Text {
    return this.scene.add
      .text(x, y, value, {
        fontFamily: FONT,
        fontSize: `${size}px`,
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0b0f24',
        strokeThickness: 5,
      })
      .setScrollFactor(0)
      .setDepth(21);
  }
}
