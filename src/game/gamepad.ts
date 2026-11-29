/**
 * #35 gamepad (Gamepad API — PS / Xbox / MFi pads, browser and iOS WKWebView alike).
 * A small poller of our own (no Phaser plugin): each frame it reads the first pad and
 * turns the standard layout into intents. The mapping is pure so it is unit-tested
 * with fake pads.
 *
 *   left stick  move (push to the rim = sprint)      right stick  aim
 *   R2          fire (right stick idle = auto-aim)   L2           throw
 *   A           dash        B  reload                X  use / buy      Y  next weapon
 *   L1          prev weapon R1 Zed-Time              Start pause      Select  ping
 *   D-pad       quick chat (co-op) · menus: move the focus, A = press, B = back
 */
export interface PadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

export interface PadState {
  moveX: number;
  moveY: number;
  sprint: boolean;
  aimX: number; // right stick (0,0 = idle)
  aimY: number;
  fire: boolean;
  /** buttons that went down THIS frame */
  down: Set<PadButton>;
}

export type PadButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'select' | 'start' | 'l3' | 'r3' | 'up' | 'down' | 'left' | 'right';

/** Standard Gamepad API button order. */
export const PAD_BUTTONS: PadButton[] = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];

export const MOVE_DEAD = 0.18;
export const AIM_DEAD = 0.28;
const TRIGGER = 0.3;

/** Radial dead zone, rescaled so the response starts at 0 just outside it. */
export function deadzone(x: number, y: number, dz: number): [number, number] {
  const m = Math.hypot(x, y);
  if (m < dz) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * k, y * k];
}

function held(p: PadLike, i: number): boolean {
  const b = p.buttons[i];
  if (!b) return false;
  return i === 6 || i === 7 ? b.value > TRIGGER || b.pressed : b.pressed;
}

/** Read one pad against last frame's held set (for the edges). */
export function readPad(p: PadLike, prevHeld: Set<PadButton>): { state: PadState; held: Set<PadButton> } {
  const [mx, my] = deadzone(p.axes[0] ?? 0, p.axes[1] ?? 0, MOVE_DEAD);
  const [ax, ay] = deadzone(p.axes[2] ?? 0, p.axes[3] ?? 0, AIM_DEAD);
  const now = new Set<PadButton>();
  PAD_BUTTONS.forEach((b, i) => held(p, i) && now.add(b));
  const down = new Set<PadButton>([...now].filter((b) => !prevHeld.has(b)));
  return {
    state: { moveX: mx, moveY: my, sprint: Math.hypot(mx, my) > 0.92 || now.has('l3'), aimX: ax, aimY: ay, fire: now.has('rt'), down },
    held: now,
  };
}

/** D-pad → quick-chat line (co-op): up GO GO GO, right NEED AMMO, down REVIVE ME, left HELP. */
export const DPAD_CHAT: Partial<Record<PadButton, number>> = { up: 5, right: 2, down: 3, left: 0 };

/** Polls navigator.getGamepads() once a frame. */
export class GamepadPoller {
  private held = new Set<PadButton>();
  connected = false;

  poll(): PadState | null {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const p = Array.from(pads ?? []).find((g): g is Gamepad => !!g && g.connected !== false);
    if (!p) {
      this.connected = false;
      this.held.clear();
      return null;
    }
    this.connected = true;
    const r = readPad(p, this.held);
    this.held = r.held;
    return r.state;
  }
}
