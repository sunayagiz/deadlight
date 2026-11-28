import Phaser from 'phaser';
import { MONO } from './fonts';
import type { PlayerInput } from '../sim/types';
import type { InputCollector } from './input';
import { place, type Layout } from './layout';

/**
 * Pure helper: turn a raw thumb offset (dx,dy from the stick origin) into a unit
 * DIRECTION plus a 0..1 magnitude clamped at `radius`. Direction is undefined for a
 * zero offset, so callers get {0,0,0} (no NaN). Unit-tested in tests/game/touch.test.ts.
 */
export function stickVector(dx: number, dy: number, radius: number): { x: number; y: number; mag: number } {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: 0, y: 0, mag: 0 };
  return { x: dx / len, y: dy / len, mag: Math.min(1, len / radius) };
}

/**
 * Pure: the touch build-placement point — along the (unit) aim direction from the
 * player, PLACE_MIN at a light push up to PLACE_MAX at full push (always in range).
 */
export function buildPlacePoint(player: { x: number; y: number }, dirX: number, dirY: number, mag: number): { x: number; y: number } {
  const m = Math.max(0, Math.min(1, mag));
  const d = PLACE_MIN + (PLACE_MAX - PLACE_MIN) * m;
  return { x: player.x + dirX * d, y: player.y + dirY * d };
}

// Screen-space layout, authored on the base 960×540 view. The buttons are pinned to the
// bottom-right (inside the safe area) and the stick split follows the view centre — see relayout().
const HALF_W = 480;
const DEPTH = 30; // above every HUD element (DEPTH_HUD = 20)
const STICK_RADIUS = 70; // left move stick travel
const AIM_RADIUS = 60; // right aim stick travel
const MOVE_DEADZONE = 0.12; // ignore tiny wobble
const SPRINT_AT = 0.9; // near-full push also sprints
const BTN_R = 27;
// Build placement on touch: the preview sits along the aim stick, nearer → farther with push.
const PLACE_MIN = 70;
const PLACE_MAX = 200; // < DEPLOY_PLACE_RANGE (220) so a full push is always in range

type BtnId = 'dash' | 'use' | 'ability' | 'ping' | 'build' | 'switch';
interface ButtonDef {
  id: BtnId;
  label: string;
  x: number;
  y: number;
  color: number;
}

// Compact 3×2 cluster in the bottom-right corner — thumb-reachable, out of the
// top-of-screen action sightline.
const BUTTONS: ButtonDef[] = [
  { id: 'ability', label: 'ZED', x: 778, y: 398, color: 0x2b6bff },
  { id: 'build', label: 'BLD', x: 848, y: 398, color: 0xffcf7a },
  { id: 'switch', label: 'WPN', x: 918, y: 398, color: 0x8affbf },
  { id: 'ping', label: 'PING', x: 778, y: 466, color: 0xff8a3a },
  { id: 'use', label: 'USE', x: 848, y: 466, color: 0x4ec6ff },
  { id: 'dash', label: 'DASH', x: 918, y: 466, color: 0xffe08a },
];
/** Apple HIG minimum hit target, in CSS px (= pt): the cluster scales up so a button is never smaller. */
const MIN_TARGET_PT = 46;

interface ButtonNode {
  def: ButtonDef;
  circle: Phaser.GameObjects.Arc;
  text: Phaser.GameObjects.Text;
}

/**
 * A10 — twin-stick virtual touch controls. A pure INPUT-layer adapter: it reads
 * multi-touch pointers and OVERLAYS the existing PlayerInput (left stick → move,
 * right stick → aim + auto-fire, buttons → discrete actions) so the deterministic
 * sim + co-op netcode need zero changes. Hidden on non-touch devices, so desktop
 * keyboard/mouse is completely unaffected.
 */
export class TouchControls {
  private enabled: boolean;
  // stick output (consumed by apply())
  private moveX = 0;
  private moveY = 0;
  private sprint = false;
  private aimActive = false;
  private aimDirX = 1; // last aim direction (persists so PING has a target when the stick is idle)
  private aimDirY = 0;
  private aimMag = 0; // right-stick push 0..1 (build preview distance)
  private lastPlayer = { x: 0, y: 0 }; // local player pos from the last apply() (build placement)
  // one-shot edge flags for the discrete buttons
  private dashPressed = false;
  private usePressed = false;
  private abilityPressed = false;
  private pingPressed = false;
  // multi-touch bookkeeping: which pointer id owns each stick
  private leftId: number | null = null;
  private rightId: number | null = null;
  private leftOrigin = { x: 0, y: 0 };
  private rightOrigin = { x: 0, y: 0 };
  // visuals
  private leftBase!: Phaser.GameObjects.Arc;
  private leftKnob!: Phaser.GameObjects.Arc;
  private rightBase!: Phaser.GameObjects.Arc;
  private rightKnob!: Phaser.GameObjects.Arc;
  private buttonNodes: ButtonNode[] = [];
  private splitX = HALF_W; // left half = move stick, right half = aim stick
  private btnR = BTN_R; // live button radius (game units), grows on small phones
  private suppressed = false;

  constructor(
    private scene: Phaser.Scene,
    private input: InputCollector,
    /** Returns true when a touch at (x,y) belongs to the HUD (shop, buttons, modals) — never start a stick there. */
    private uiClaims: (x: number, y: number) => boolean = () => false,
  ) {
    // Enough simultaneous pointers for move + aim + a button tap at once.
    scene.input.addPointer(3);
    this.enabled = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

    this.leftBase = scene.add.circle(0, 0, STICK_RADIUS, 0xffffff, 0.06).setStrokeStyle(2, 0x9fb4d8, 0.4).setScrollFactor(0).setDepth(DEPTH).setVisible(false);
    this.leftKnob = scene.add.circle(0, 0, 30, 0xcfe8ff, 0.22).setStrokeStyle(2, 0x9fb4d8, 0.7).setScrollFactor(0).setDepth(DEPTH).setVisible(false);
    this.rightBase = scene.add.circle(0, 0, AIM_RADIUS, 0xff8a7a, 0.06).setStrokeStyle(2, 0xff9090, 0.4).setScrollFactor(0).setDepth(DEPTH).setVisible(false);
    this.rightKnob = scene.add.circle(0, 0, 26, 0xffd0c8, 0.22).setStrokeStyle(2, 0xff9090, 0.7).setScrollFactor(0).setDepth(DEPTH).setVisible(false);

    for (const def of BUTTONS) {
      const circle = scene.add.circle(def.x, def.y, BTN_R, def.color, 0.18).setStrokeStyle(2, def.color, 0.7).setScrollFactor(0).setDepth(DEPTH);
      const text = scene.add
        .text(def.x, def.y, def.label, { fontFamily: MONO, fontSize: '11px', color: '#e8eef5', fontStyle: 'bold' })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH + 1);
      this.buttonNodes.push({ def, circle, text });
    }
    this.setVisible(this.enabled);

    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
  }

  /**
   * Re-anchor the button cluster to the bottom-right of the live view (safe-area
   * aware). `ptPerUnit` = CSS px per game unit: on small phones (iPhone SE ≈ 0.69)
   * the cluster scales up around its bottom-right corner so every button stays at
   * least MIN_TARGET_PT across (Apple HIG 44 pt).
   */
  relayout(lay: Layout, ptPerUnit = 1): void {
    this.splitX = lay.cx;
    const f = Math.max(1, MIN_TARGET_PT / 2 / Math.max(0.01, ptPerUnit) / BTN_R);
    this.btnR = BTN_R * f;
    for (const b of this.buttonNodes) {
      // scale each button's offset from the cluster's bottom-right corner (950, 500)
      const q = place(lay, 'br', 950 + (b.def.x - 950) * f, 500 + (b.def.y - 500) * f);
      b.circle.setPosition(q.x, q.y).setRadius(this.btnR);
      b.text.setPosition(q.x, q.y).setFontSize(Math.round(11 * f));
    }
  }

  /** True once touch is engaged (device heuristic or first touch) — drives visibility. */
  get active(): boolean {
    return this.enabled;
  }

  private setVisible(v: boolean): void {
    for (const b of this.buttonNodes) {
      b.circle.setVisible(v);
      b.text.setVisible(v);
    }
    if (!v) {
      this.leftBase.setVisible(false);
      this.leftKnob.setVisible(false);
      this.rightBase.setVisible(false);
      this.rightKnob.setVisible(false);
    }
  }

  /** Drop both sticks + any pending presses (pause / background / modal screens). */
  reset(): void {
    this.leftId = null;
    this.rightId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.aimActive = false;
    this.aimMag = 0;
    this.dashPressed = this.usePressed = this.abilityPressed = this.pingPressed = false;
    this.leftBase.setVisible(false);
    this.leftKnob.setVisible(false);
    this.rightBase.setVisible(false);
    this.rightKnob.setVisible(false);
  }

  /** Hide + disarm the controls while a modal screen (pause, perk draft, game over) is up. */
  setSuppressed(v: boolean): void {
    if (v === this.suppressed) return;
    this.suppressed = v;
    if (v) this.reset();
    if (this.enabled) this.setVisible(!v);
  }

  private enable(): void {
    this.enabled = true;
    this.setVisible(!this.suppressed);
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (!this.enabled) {
      if (!p.wasTouch) return; // desktop mouse: stay hidden, never intercept
      this.enable();
    }
    // HUD/UI taps (shop rows, perk cards, pause, game-over buttons) are not stick input.
    if (this.suppressed || this.uiClaims(p.x, p.y)) return;
    // Buttons win over the sticks (any finger), so a tap in the aim zone still fires them.
    for (const b of this.buttonNodes) {
      const dx = p.x - b.circle.x;
      const dy = p.y - b.circle.y;
      if (dx * dx + dy * dy <= (this.btnR + 6) * (this.btnR + 6)) {
        this.pressButton(b);
        return;
      }
    }
    if (p.x < this.splitX && this.leftId === null) {
      this.leftId = p.id;
      this.leftOrigin = { x: p.x, y: p.y };
      this.moveX = 0;
      this.moveY = 0;
      this.sprint = false;
      this.leftBase.setPosition(p.x, p.y).setVisible(true);
      this.leftKnob.setPosition(p.x, p.y).setVisible(true);
    } else if (p.x >= this.splitX && this.rightId === null) {
      this.rightId = p.id;
      this.rightOrigin = { x: p.x, y: p.y };
      this.aimActive = true; // auto-fire begins; direction holds until the thumb slides
      this.rightBase.setPosition(p.x, p.y).setVisible(true);
      this.rightKnob.setPosition(p.x, p.y).setVisible(true);
    }
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (p.id === this.leftId) {
      const v = stickVector(p.x - this.leftOrigin.x, p.y - this.leftOrigin.y, STICK_RADIUS);
      if (v.mag < MOVE_DEADZONE) {
        this.moveX = 0;
        this.moveY = 0;
        this.sprint = false;
      } else {
        this.moveX = v.x * v.mag; // velocity-mapped: magnitude grows with push distance
        this.moveY = v.y * v.mag;
        this.sprint = v.mag >= SPRINT_AT;
      }
      this.leftKnob.setPosition(this.leftOrigin.x + v.x * v.mag * STICK_RADIUS, this.leftOrigin.y + v.y * v.mag * STICK_RADIUS);
    } else if (p.id === this.rightId) {
      const v = stickVector(p.x - this.rightOrigin.x, p.y - this.rightOrigin.y, AIM_RADIUS);
      if (v.mag > 0.001) {
        this.aimDirX = v.x;
        this.aimDirY = v.y;
      }
      this.aimMag = v.mag;
      this.rightKnob.setPosition(this.rightOrigin.x + v.x * v.mag * AIM_RADIUS, this.rightOrigin.y + v.y * v.mag * AIM_RADIUS);
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (p.id === this.leftId) {
      this.leftId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.sprint = false;
      this.leftBase.setVisible(false);
      this.leftKnob.setVisible(false);
    } else if (p.id === this.rightId) {
      this.rightId = null;
      // build mode: releasing the aim stick places the deployable at the previewed spot
      if (this.input.buildKind()) {
        const at = this.buildPoint();
        this.input.requestPlace(at.x, at.y);
      }
      this.aimActive = false; // stop auto-firing
      this.aimMag = 0;
      this.rightBase.setVisible(false);
      this.rightKnob.setVisible(false);
    }
  }

  private pressButton(b: ButtonNode): void {
    switch (b.def.id) {
      case 'dash':
        this.dashPressed = true;
        break;
      case 'use':
        this.usePressed = true;
        break;
      case 'ability':
        this.abilityPressed = true;
        break;
      case 'ping':
        this.pingPressed = true;
        break;
      case 'build':
        this.input.requestBuildCycle(); // same path as the [B] key
        break;
      case 'switch':
        this.input.requestWeaponCycle(1); // same path as [E] / next weapon
        break;
    }
    // brief press flash, then settle back to the idle fill
    b.circle.setFillStyle(b.def.color, 0.5);
    this.scene.time.delayedCall(90, () => b.circle.setFillStyle(b.def.color, 0.18));
  }

  /** World point the build preview / placement uses on touch: along the aim direction, push-scaled. */
  buildPoint(): { x: number; y: number } {
    return buildPlacePoint(this.lastPlayer, this.aimDirX, this.aimDirY, this.aimMag);
  }

  /** Screen x of the button cluster's left edge (HUD rows must stop before it). */
  get clusterLeft(): number {
    let x = Infinity;
    for (const b of this.buttonNodes) x = Math.min(x, b.circle.x - this.btnR);
    return Number.isFinite(x) ? x : this.scene.scale.width;
  }

  /** True while the right stick is held (build preview follows it). */
  get aiming(): boolean {
    return this.rightId !== null;
  }

  /**
   * Overlay the current touch state onto a freshly-sampled PlayerInput. No-op on
   * desktop. The right stick is a DIRECTION; we convert it to the world point the
   * sim expects, relative to the LOCAL player, so aimWorld → angle is exact:
   *   aimWorldX = playerPos.x + dir.x*300,  aimWorldY = playerPos.y + dir.y*300.
   */
  apply(input: PlayerInput, playerPos: { x: number; y: number }): void {
    if (!this.enabled) return;
    this.lastPlayer = { x: playerPos.x, y: playerPos.y };
    const building = this.input.buildKind() !== null;
    if (this.moveX !== 0 || this.moveY !== 0) {
      input.moveX = this.moveX;
      input.moveY = this.moveY;
      if (this.sprint) input.sprint = true;
    }
    const aimX = playerPos.x + this.aimDirX * 300;
    const aimY = playerPos.y + this.aimDirY * 300;
    if (this.aimActive) {
      input.aimWorldX = aimX;
      input.aimWorldY = aimY;
      input.fire = !building; // auto-fire while the right stick is held (never while building)
    }
    if (this.dashPressed) input.dash = true;
    if (this.usePressed) input.use = true;
    if (this.abilityPressed) input.ability = true;
    if (this.pingPressed) input.ping = { x: aimX, y: aimY }; // ping the current aim point
    this.dashPressed = false;
    this.usePressed = false;
    this.abilityPressed = false;
    this.pingPressed = false;
  }
}
