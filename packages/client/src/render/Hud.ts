import Phaser from 'phaser';
import { CONFIG, type Swimmer } from '@youexist/shared';
import { ITEM_STYLES, drawItemIcon } from './itemStyle';
import type { DashButton } from '../input/Controls';

/** 0 = the start line, 1 = the egg. `leader` is -1 when the player leads. */
export interface Progress {
  player: number;
  leader: number;
  tide: number;
}

const FONT = 'system-ui, sans-serif';
const FEED_LINES = 4;
const FEED_SECONDS = 4;
const DASH_BUTTON_RADIUS = 78;

/** Screen-space UI: health, dash button, knockout feed and the knocked-out card. */
export class Hud {
  private readonly scene: Phaser.Scene;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly dashLabel: Phaser.GameObjects.Text;
  private readonly feed: { text: Phaser.GameObjects.Text; age: number }[] = [];
  private readonly koTitle: Phaser.GameObjects.Text;
  private readonly koSub: Phaser.GameObjects.Text;
  private readonly banner: Phaser.GameObjects.Text;
  private readonly slotLabel: Phaser.GameObjects.Text;
  private readonly draftLabel: Phaser.GameObjects.Text;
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
    place: { dash: (x: number, y: number, r: number) => void; item: (x: number, y: number, r: number) => void },
  ): void {
    this.width = width;
    this.height = height;
    const bx = width - DASH_BUTTON_RADIUS - 36;
    const by = height - DASH_BUTTON_RADIUS - 90;
    this.dashLabel.setPosition(bx, by);
    place.dash(bx, by, this.showDashButton ? DASH_BUTTON_RADIUS : 0);
    // The item slot is a button on touch, and a plain indicator (keys E / right click) on desktop.
    this.slot = this.showDashButton ? { x: bx - 150, y: by + 40, r: 54 } : { x: 56, y: height - 120, r: 34 };
    place.item(this.slot.x, this.slot.y, this.showDashButton ? this.slot.r : 0);
    // Centred under the touch button; left-aligned with the screen edge on desktop so it never clips.
    this.slotLabel
      .setOrigin(this.showDashButton ? 0.5 : 0, 0)
      .setPosition(this.showDashButton ? this.slot.x : 16, this.slot.y + this.slot.r + 8);
    this.feed.forEach((f, i) => f.text.setPosition(width - 16, 16 + i * 28));
    this.banner.setPosition(width / 2, height * 0.28);
    this.koTitle.setPosition(width / 2, height * 0.4);
    this.koSub.setPosition(width / 2, height * 0.4 + 80);
  }

  /** Everything this HUD draws, for camera assignment. */
  objects(): Phaser.GameObjects.GameObject[] {
    return [this.gfx, this.dashLabel, this.koTitle, this.koSub, this.banner, this.slotLabel, this.draftLabel, ...this.feed.map((f) => f.text)];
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

  showKnockedOut(by: string | null): void {
    this.koTitle.setVisible(true).setAlpha(0).setScale(1.6);
    this.koSub
      .setText(`${by ? `by ${by}\n\n` : '\n\n'}Tap or click to swim again`)
      .setVisible(true)
      .setAlpha(0);
    this.scene.tweens.add({ targets: this.koTitle, alpha: 1, scale: 1, duration: 350, ease: 'Back.Out' });
    this.scene.tweens.add({ targets: this.koSub, alpha: 1, delay: 500, duration: 300 });
  }

  update(player: Swimmer, button: DashButton, itemButton: DashButton, dt: number, progress: Progress): void {
    const g = this.gfx.clear();
    this.drawHealth(g, player);
    this.drawProgress(g, progress);
    this.drawSlot(g, player, itemButton);
    this.drawDraft(g, player);
    if (this.showDashButton && player.alive) this.drawDashButton(g, player, button);
    this.dashLabel.setVisible(this.showDashButton && player.alive);

    for (const f of this.feed) {
      f.age += dt;
      const visible = f.age < FEED_SECONDS && f.text.text !== '';
      f.text.setVisible(visible).setAlpha(Math.min(1, (FEED_SECONDS - f.age) * 2));
    }

    if (!player.alive) {
      g.fillStyle(0x000000, 0.45);
      g.fillRect(0, 0, this.width, this.height);
    }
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
