import Phaser from 'phaser';
import { IDLE_INPUT, clamp } from '@youexist/shared';
import type { InputDraft } from '../match/LocalMatch';

/** Distances in game pixels (the 720-wide portrait base). */
const MOUSE = { deadZone: 14, fullThrottleAt: 160 } as const;
const STICK = { deadZone: 10, radius: 110 } as const;

/** Floating thumb-stick state, in screen space, for the HUD to draw. */
export interface StickView {
  active: boolean;
  baseX: number;
  baseY: number;
  knobX: number;
  knobY: number;
}

type Keys = Record<'up' | 'down' | 'left' | 'right' | 'dash', Phaser.Input.Keyboard.Key[]>;

/** On-screen dash button for touch, in screen space. */
export interface DashButton {
  x: number;
  y: number;
  radius: number;
  pressed: boolean;
}

/**
 * Turns mouse, keyboard and touch into a swim angle + throttle.
 * - Mouse: the swimmer follows the cursor; distance from it sets speed.
 * - Keyboard: WASD / arrows at full speed; wins while any key is held.
 * - Touch: press anywhere to place a floating stick; drag to steer.
 * Dash: Space or left click on desktop; the DASH button on touch.
 */
export class Controls {
  readonly stick: StickView = { active: false, baseX: 0, baseY: 0, knobX: 0, knobY: 0 };
  /** True once the player has given any input; used to fade the hint. */
  touched = false;

  private readonly scene: Phaser.Scene;
  private readonly keys: Keys | null;
  readonly dashButton: DashButton = { x: 0, y: 0, radius: 0, pressed: false };
  private stickPointerId = -1;
  private dashPointerId = -1;
  private dashQueued = false;
  private mouseActive = false;
  private readonly worldPoint = new Phaser.Math.Vector2();

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.keys = this.createKeys();

    const input = scene.input;
    input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    input.on(Phaser.Input.Events.GAME_OUT, this.onGameOut, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
      input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
      input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
      input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
      input.off(Phaser.Input.Events.GAME_OUT, this.onGameOut, this);
    });
  }

  /** Current input, given where the player's swimmer is in the world. */
  read(playerX: number, playerY: number, camera: Phaser.Cameras.Scene2D.Camera): InputDraft {
    const keyDash = this.keys?.dash.some((k) => Phaser.Input.Keyboard.JustDown(k)) ?? false;
    const dash = this.dashQueued || keyDash;
    this.dashQueued = false;
    if (dash) this.touched = true;
    return { ...this.readMovement(playerX, playerY, camera), dash };
  }

  /** Place the touch dash button (screen space). Radius 0 hides it. */
  setDashButton(x: number, y: number, radius: number): void {
    Object.assign(this.dashButton, { x, y, radius });
  }

  private readMovement(playerX: number, playerY: number, camera: Phaser.Cameras.Scene2D.Camera): InputDraft {
    const kb = this.readKeyboard();
    if (kb) return kb;

    if (this.stick.active) {
      const dx = this.stick.knobX - this.stick.baseX;
      const dy = this.stick.knobY - this.stick.baseY;
      const dist = Math.hypot(dx, dy);
      return {
        ...IDLE_INPUT,
        angle: Math.atan2(dy, dx),
        throttle: clamp((dist - STICK.deadZone) / (STICK.radius - STICK.deadZone), 0, 1),
      };
    }

    if (this.mouseActive) {
      const mouse = this.scene.input.mousePointer;
      if (!mouse) return IDLE_INPUT;
      const world = camera.getWorldPoint(mouse.x, mouse.y, this.worldPoint);
      const dx = world.x - playerX;
      const dy = world.y - playerY;
      const dist = Math.hypot(dx, dy) * camera.zoom;
      return {
        ...IDLE_INPUT,
        angle: Math.atan2(dy, dx),
        throttle: clamp((dist - MOUSE.deadZone) / (MOUSE.fullThrottleAt - MOUSE.deadZone), 0, 1),
      };
    }

    return IDLE_INPUT;
  }

  private createKeys(): Keys | null {
    const kb = this.scene.input.keyboard;
    if (!kb) return null;
    const K = Phaser.Input.Keyboard.KeyCodes;
    const add = (...codes: number[]) => codes.map((c) => kb.addKey(c));
    return {
      up: add(K.W, K.UP),
      down: add(K.S, K.DOWN),
      left: add(K.A, K.LEFT),
      right: add(K.D, K.RIGHT),
      dash: add(K.SPACE),
    };
  }

  private readKeyboard(): InputDraft | null {
    if (!this.keys) return null;
    const held = (keys: Phaser.Input.Keyboard.Key[]) => keys.some((k) => k.isDown);
    const dx = Number(held(this.keys.right)) - Number(held(this.keys.left));
    const dy = Number(held(this.keys.down)) - Number(held(this.keys.up));
    if (dx === 0 && dy === 0) return null;
    this.touched = true;
    return { ...IDLE_INPUT, angle: Math.atan2(dy, dx), throttle: 1 };
  }

  private onPointerDown(p: Phaser.Input.Pointer): void {
    this.touched = true;
    if (!p.wasTouch) {
      this.mouseActive = true;
      if (p.leftButtonDown()) this.dashQueued = true;
      return;
    }
    const b = this.dashButton;
    if (b.radius > 0 && Math.hypot(p.x - b.x, p.y - b.y) <= b.radius * 1.15) {
      this.dashQueued = true;
      this.dashPointerId = p.id;
      b.pressed = true;
      return;
    }
    if (this.stickPointerId !== -1) return;
    this.stickPointerId = p.id;
    Object.assign(this.stick, { active: true, baseX: p.x, baseY: p.y, knobX: p.x, knobY: p.y });
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (p.id === this.stickPointerId) {
      const s = this.stick;
      s.knobX = p.x;
      s.knobY = p.y;
      // Drag the base along behind the thumb so the stick never "runs out".
      const dx = s.knobX - s.baseX;
      const dy = s.knobY - s.baseY;
      const dist = Math.hypot(dx, dy);
      if (dist > STICK.radius) {
        s.baseX = s.knobX - (dx / dist) * STICK.radius;
        s.baseY = s.knobY - (dy / dist) * STICK.radius;
      }
    } else if (!p.wasTouch) {
      this.mouseActive = true;
      this.touched = true;
    }
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    if (p.id === this.dashPointerId) {
      this.dashPointerId = -1;
      this.dashButton.pressed = false;
      return;
    }
    if (p.id !== this.stickPointerId) return;
    this.stickPointerId = -1;
    this.stick.active = false;
  }

  /** Mouse left the game: stop instead of swimming off toward the last cursor spot. */
  private onGameOut(): void {
    this.mouseActive = false;
  }
}

export const STICK_RADIUS = STICK.radius;
