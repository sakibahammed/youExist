import Phaser from 'phaser';
import { CONFIG, type Swimmer } from '@youexist/shared';
import type { DashButton } from '../input/Controls';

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
  }

  layout(width: number, height: number, dashButton: (x: number, y: number, r: number) => void): void {
    this.width = width;
    this.height = height;
    const bx = width - DASH_BUTTON_RADIUS - 36;
    const by = height - DASH_BUTTON_RADIUS - 90;
    this.dashLabel.setPosition(bx, by);
    dashButton(bx, by, this.showDashButton ? DASH_BUTTON_RADIUS : 0);
    this.feed.forEach((f, i) => f.text.setPosition(width - 16, 16 + i * 28));
    this.koTitle.setPosition(width / 2, height * 0.4);
    this.koSub.setPosition(width / 2, height * 0.4 + 80);
  }

  /** Everything this HUD draws, for camera assignment. */
  objects(): Phaser.GameObjects.GameObject[] {
    return [this.gfx, this.dashLabel, this.koTitle, this.koSub, ...this.feed.map((f) => f.text)];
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

  update(player: Swimmer, button: DashButton, dt: number): void {
    const g = this.gfx.clear();
    this.drawHealth(g, player);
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
