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

/** On-screen D-pad for touch, in screen space. Radius 0 means hidden. `dx`/`dy` are the held direction (-1, 0 or 1). */
export interface DPad {
  x: number;
  y: number;
  radius: number;
  dx: number;
  dy: number;
}

type Keys = Record<'up' | 'down' | 'left' | 'right' | 'dash' | 'item', Phaser.Input.Keyboard.Key[]>;

/** On-screen button for touch, in screen space. Radius 0 means hidden. */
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
 * - Touch: hold the D-pad (8 directions) to steer; slide your thumb to change direction.
 * Dash: Space or left click on desktop; the DASH button on touch.
 * Item: E or right click on desktop; the item button on touch.
 */
export class Controls {
  readonly stick: StickView = { active: false, baseX: 0, baseY: 0, knobX: 0, knobY: 0 };
  /** True once the player has given any input; used to fade the hint. */
  touched = false;

  private readonly scene: Phaser.Scene;
  private readonly keys: Keys | null;
  readonly dashButton: DashButton = { x: 0, y: 0, radius: 0, pressed: false };
  readonly dpad: DPad = { x: 0, y: 0, radius: 0, dx: 0, dy: 0 };
  private dpadPointerId = -1;
  private stickPointerId = -1;
  readonly itemButton: DashButton = { x: 0, y: 0, radius: 0, pressed: false };
  private dashPointerId = -1;
  private itemPointerId = -1;
  private dashQueued = false;
  private itemQueued = false;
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

    // Latch presses from the key-down event itself. `Key.JustDown` is cleared when the
    // key-up is handled first, so a quick tap that starts and ends within one frame would be lost.
    const kb = input.keyboard;
    const onDash = (e: KeyboardEvent) => { if (!e.repeat) this.dashQueued = true; };
    const onItem = (e: KeyboardEvent) => { if (!e.repeat) this.itemQueued = true; };
    kb?.on('keydown-SPACE', onDash);
    kb?.on('keydown-E', onItem);

    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      kb?.off('keydown-SPACE', onDash);
      kb?.off('keydown-E', onItem);
      input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
      input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
      input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
      input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
      input.off(Phaser.Input.Events.GAME_OUT, this.onGameOut, this);
    });
  }

  /** Current input, given where the player's swimmer is in the world. */
  read(playerX: number, playerY: number, camera: Phaser.Cameras.Scene2D.Camera): InputDraft {
    const dash = this.dashQueued;
    this.dashQueued = false;
    const useItem = this.itemQueued;
    this.itemQueued = false;
    if (dash || useItem) this.touched = true;
    return { ...this.readMovement(playerX, playerY, camera), dash, useItem };
  }

  /** Place the touch item button (screen space). Radius 0 hides it. */
  setItemButton(x: number, y: number, radius: number): void {
    Object.assign(this.itemButton, { x, y, radius });
  }

  /** Place the touch dash button (screen space). Radius 0 hides it. */
  setDashButton(x: number, y: number, radius: number): void {
    Object.assign(this.dashButton, { x, y, radius });
  }

  /** Place the touch D-pad (screen space). Radius 0 hides it. */
  setDPad(x: number, y: number, radius: number): void {
    Object.assign(this.dpad, { x, y, radius });
  }

  private readMovement(playerX: number, playerY: number, camera: Phaser.Cameras.Scene2D.Camera): InputDraft {
    const kb = this.readKeyboard();
    if (kb) return kb;

    if (this.dpad.dx !== 0 || this.dpad.dy !== 0) {
      return { ...IDLE_INPUT, angle: Math.atan2(this.dpad.dy, this.dpad.dx), throttle: 1 };
    }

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
      item: add(K.E),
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
      if (p.rightButtonDown()) this.itemQueued = true;
      return;
    }
    const hit = (b: DashButton) => b.radius > 0 && Math.hypot(p.x - b.x, p.y - b.y) <= b.radius * 1.15;
    if (hit(this.dashButton)) {
      this.dashQueued = true;
      this.dashPointerId = p.id;
      this.dashButton.pressed = true;
      return;
    }
    if (hit(this.itemButton)) {
      this.itemQueued = true;
      this.itemPointerId = p.id;
      this.itemButton.pressed = true;
      return;
    }
    if (this.dpad.radius > 0) {
      if (this.dpadPointerId === -1 && Math.hypot(p.x - this.dpad.x, p.y - this.dpad.y) <= this.dpad.radius * 1.3) {
        this.dpadPointerId = p.id;
        this.setDPadDirection(p);
      }
      return;
    }
    if (this.stickPointerId !== -1) return;
    this.stickPointerId = p.id;
    Object.assign(this.stick, { active: true, baseX: p.x, baseY: p.y, knobX: p.x, knobY: p.y });
  }

  /** Snap the thumb's offset from the pad centre to one of 8 directions (none inside the dead centre). */
  private setDPadDirection(p: Phaser.Input.Pointer): void {
    const dx = p.x - this.dpad.x;
    const dy = p.y - this.dpad.y;
    if (Math.hypot(dx, dy) < this.dpad.radius * 0.2) {
      this.dpad.dx = 0;
      this.dpad.dy = 0;
      return;
    }
    const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const a = step * (Math.PI / 4);
    this.dpad.dx = Math.round(Math.cos(a));
    this.dpad.dy = Math.round(Math.sin(a));
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (p.id === this.dpadPointerId) {
      this.setDPadDirection(p);
      return;
    }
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
    if (p.id === this.dpadPointerId) {
      this.dpadPointerId = -1;
      this.dpad.dx = 0;
      this.dpad.dy = 0;
      return;
    }
    if (p.id === this.dashPointerId) {
      this.dashPointerId = -1;
      this.dashButton.pressed = false;
      return;
    }
    if (p.id === this.itemPointerId) {
      this.itemPointerId = -1;
      this.itemButton.pressed = false;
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
