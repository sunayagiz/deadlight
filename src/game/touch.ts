import Phaser from 'phaser';
import { RES } from './res';
import { DISPLAY } from './fonts';
import type { PlayerInput } from '../sim/types';
import type { InputCollector } from './input';
import { place, type Layout } from './layout';
import type { AimCandidate } from './aimassist';
import { GLASS, drawGlass, drawIcon, type IconKind } from './ui';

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

// Screen-space layout, authored on the base 960×540 view; the action buttons pin to the
// bottom-right (inside the safe area), PING to the top-right; the stick split follows the
// view centre — see relayout().
const HALF_W = 480;
const DEPTH = 30; // above every HUD element (DEPTH_HUD = 20)
const STICK_RADIUS = 70; // left move stick travel
const AIM_RADIUS = 60; // right aim stick travel
const MOVE_DEADZONE = 0.12; // ignore tiny wobble
const SPRINT_AT = 0.9; // near-full push also sprints
/** Right thumb held but barely dragged (< this) = auto-target the nearest zombie. */
const AUTO_AIM_MAG = 0.35;
/** Right thumb up + walking: per-frame blend of the gun/flashlight toward the walk direction. */
const FACE_MOVE_LERP = 0.22;
// Build placement on touch (kept for the keyboard B build mode on a touch laptop).
const PLACE_MIN = 70;
const PLACE_MAX = 200; // < DEPLOY_PLACE_RANGE (220) so a full push is always in range
/** Apple HIG minimum hit target, in CSS px (= pt): buttons scale up so none is ever smaller. */
const MIN_TARGET_PT = 46;

/**
 * The simplified mobile control scheme (2026-11-28, "fewer buttons"):
 *   left thumb  → move (push far = sprint)
 *   right thumb → HOLD = auto-target the nearest visible zombie + fire;
 *                 DRAG = aim yourself, with a light snap onto zombies in the cone
 *   DASH        → the one always-on button
 *   USE         → appears only next to something you can buy/use, labelled with it
 *   ZED         → appears only when the Zed-Time meter is full
 *   PING        → co-op only, small, top-right
 * Weapons switch by tapping the weapon chips; barricades/traps are bought in the shop.
 */
export interface TouchContext {
  use: string | null; // label of the nearby interaction ("OPEN DOOR  $750"), or null
  zedReady: boolean;
  coop: boolean;
  throws?: number; // #35: charges in the THROW slot (button shows while > 0)
  throwKey?: string; // texture of the held throwable
}

/** #35: how far a touch throw goes when there is no zombie to aim it at. */
const THROW_DIST = 260;
/** #35: hold PING this long (ms) and the quick-chat wheel opens. */
const WHEEL_HOLD_MS = 300;

/** The quick-chat wheel the scene owns (src/game/chatwheel.ts). */
export interface WheelLike {
  open: boolean;
  show(cx: number, cy: number): void;
  point(dx: number, dy: number): void;
  close(): number;
}

type AimAssistFn = (dirX: number, dirY: number, mode: 'auto' | 'assist', stickyId: number | null) => AimCandidate | null;

interface Btn {
  id: 'dash' | 'use' | 'ability' | 'ping' | 'throw';
  color: number;
  bx: number; // authored base position (centre)
  by: number;
  r: number; // base radius (circles) / half-height (pill)
  anchor: 'br' | 'tr';
  pill: boolean;
  shape: Phaser.GameObjects.Arc | Phaser.GameObjects.Rectangle; // hit area + glass body (pill: invisible hit rect)
  pillG?: Phaser.GameObjects.Graphics; // pill body (rounded glass, redrawn on label change)
  ring?: Phaser.GameObjects.Arc; // soft outer glow ring
  icon?: Phaser.GameObjects.Graphics;
  iconKind?: IconKind;
  text: Phaser.GameObjects.Text;
  shown: boolean; // context says this button should be on screen
  img?: Phaser.GameObjects.Image; // #35 THROW: the throwable's own sprite as the icon
  count?: Phaser.GameObjects.Text; // #35 THROW: charges left
}

/**
 * A10 — twin-stick virtual touch controls. A pure INPUT-layer adapter: it reads
 * multi-touch pointers and OVERLAYS the existing PlayerInput, so the deterministic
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
  private aimMag = 0; // right-stick push 0..1
  private lastPlayer = { x: 0, y: 0 }; // local player pos from the last apply()
  private targetId: number | null = null;
  private targetPos: { x: number; y: number } | null = null;
  private assist: AimAssistFn | null = null;
  // one-shot edge flags for the discrete buttons
  private dashPressed = false;
  private usePressed = false;
  private abilityPressed = false;
  private pingPressed = false;
  private throwPressed = false;
  private pingHold: { id: number; x: number; y: number; t: number } | null = null; // #35 PING held → chat wheel
  private wheel: WheelLike | null = null;
  private chatPick = -1;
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
  private btns: Btn[] = [];
  private splitX = HALF_W; // left half = move stick, right half = aim stick
  private minR = 0; // smallest allowed button radius (game units) for a ≥ MIN_TARGET_PT target
  private lay: Layout | null = null;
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

    // glass sticks: a dark translucent well + a bright glossy knob (move = cool, aim = warm rim)
    this.leftBase = scene.add.circle(0, 0, STICK_RADIUS, 0x0a0e14, 0.38).setStrokeStyle(2, 0xc8d6ea, 0.22).setScrollFactor(0).setDepth(DEPTH).setVisible(false);
    this.leftKnob = scene.add.circle(0, 0, 28, 0xe8f0fb, 0.2).setStrokeStyle(2.5, 0xe8f0fb, 0.75).setScrollFactor(0).setDepth(DEPTH).setVisible(false);
    this.rightBase = scene.add.circle(0, 0, AIM_RADIUS, 0x0a0e14, 0.38).setStrokeStyle(2, 0xffb0a0, 0.25).setScrollFactor(0).setDepth(DEPTH).setVisible(false);
    this.rightKnob = scene.add.circle(0, 0, 25, 0xffe2d8, 0.2).setStrokeStyle(2.5, 0xffc2b2, 0.8).setScrollFactor(0).setDepth(DEPTH).setVisible(false);

    this.addBtn('dash', 'DASH', 0xffe08a, 892, 454, 44, 'br', false, true, 13);
    this.addBtn('ability', 'ZED', 0x4f8bff, 790, 474, 30, 'br', false, false, 12);
    this.addBtn('use', '', 0x4ec6ff, 0, 300, 24, 'br', true, false, 14);
    this.addBtn('throw', '', 0xffb060, 884, 362, 27, 'br', false, false, 12);
    this.addBtn('ping', 'PING', 0xff8a3a, 642, 34, 22, 'tr', false, false, 10);
    this.applyVisibility();

    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
  }

  private addBtn(id: Btn['id'], label: string, color: number, bx: number, by: number, r: number, anchor: Btn['anchor'], pill: boolean, shown: boolean, font: number): void {
    const sc = this.scene;
    const iconKind: IconKind | undefined = id === 'dash' ? 'dash' : id === 'ability' ? 'zed' : id === 'ping' ? 'ping' : undefined;
    let shape: Btn['shape'];
    let pillG: Phaser.GameObjects.Graphics | undefined;
    let ring: Phaser.GameObjects.Arc | undefined;
    if (pill) {
      // invisible hit rect + a rounded glass body drawn in placeBtn()
      shape = sc.add.rectangle(bx, by, 120, r * 2, 0x000000, 0.001);
      pillG = sc.add.graphics().setScrollFactor(0).setDepth(DEPTH);
    } else {
      // dark glass disc with a coloured rim + a faint outer glow ring
      ring = sc.add.circle(bx, by, r + 5, color, 0).setStrokeStyle(6, color, 0.14).setScrollFactor(0).setDepth(DEPTH);
      shape = sc.add.circle(bx, by, r, 0x0a0e14, 0.62).setStrokeStyle(2.5, color, 0.9);
    }
    shape.setScrollFactor(0).setDepth(DEPTH);
    const icon = iconKind ? sc.add.graphics().setScrollFactor(0).setDepth(DEPTH + 1) : undefined;
    const text = sc.add
      .text(bx, by, iconKind ? '' : label, { fontFamily: DISPLAY, fontSize: `${font + 2}px`, color: '#eef3f8', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setLetterSpacing(1)
      .setScrollFactor(0)
      .setDepth(DEPTH + 1);
    const b: Btn = { id, color, bx, by, r, anchor, pill, shape, pillG, ring, icon, iconKind, text, shown };
    if (id === 'throw') {
      b.img = sc.add.image(bx, by, 'thr_frag').setScrollFactor(0).setDepth(DEPTH + 1);
      b.count = sc.add
        .text(bx, by, '', { fontFamily: DISPLAY, fontSize: '13px', color: '#ffe3b0', fontStyle: 'bold', backgroundColor: '#0a0e14d8' })
        .setOrigin(0.5)
        .setPadding(3, 0, 3, 0)
        .setScrollFactor(0)
        .setDepth(DEPTH + 2);
    }
    this.btns.push(b);
  }

  private btn(id: Btn['id']): Btn {
    return this.btns.find((b) => b.id === id)!;
  }

  /**
   * Re-anchor the buttons to the live view (safe-area aware). `ptPerUnit` = CSS px per
   * game unit: on small phones (iPhone SE ≈ 0.69) any button that would drop below
   * MIN_TARGET_PT across (Apple HIG 44 pt) is enlarged; bigger ones stay as authored.
   */
  relayout(lay: Layout, ptPerUnit = 1): void {
    this.lay = lay;
    this.splitX = lay.cx;
    this.minR = MIN_TARGET_PT / 2 / Math.max(0.01, ptPerUnit);
    for (const b of this.btns) this.placeBtn(b);
  }

  private placeBtn(b: Btn): void {
    if (!this.lay) return;
    const r = Math.max(b.r, this.minR);
    if (b.pill) {
      // USE pill: right edge aligned with the DASH button's right edge, sized to its label
      const dash = this.btn('dash');
      const w = Math.max(130, b.text.width + 36);
      const right = dash.bx + Math.max(dash.r, this.minR);
      const q = place(this.lay, 'br', right - w / 2, b.by);
      (b.shape as Phaser.GameObjects.Rectangle).setPosition(q.x, q.y).setSize(w, r * 2);
      b.pillG?.clear();
      if (b.pillG) {
        drawGlass(b.pillG, q.x - w / 2 - 3, q.y - r - 3, w + 6, r * 2 + 6, { fill: b.color, fillAlpha: 0.1, radius: r + 3 });
        drawGlass(b.pillG, q.x - w / 2, q.y - r, w, r * 2, { ...GLASS, fillAlpha: 0.72, stroke: b.color, strokeAlpha: 0.9, strokeWidth: 2.5, radius: r });
      }
      b.text.setPosition(q.x, q.y);
      return;
    }
    const q = place(this.lay, b.anchor, b.bx, b.by);
    (b.shape as Phaser.GameObjects.Arc).setPosition(q.x, q.y).setRadius(r);
    b.ring?.setPosition(q.x, q.y).setRadius(r + 5);
    if (b.icon && b.iconKind) {
      drawIcon(b.icon, b.iconKind, r, 0xf4f7fb, 0.95);
      b.icon.setPosition(q.x, q.y);
    }
    b.text.setPosition(q.x, q.y);
    if (b.img) {
      const k = (r * 1.25) / Math.max(1, b.img.width, b.img.height);
      b.img.setPosition(q.x, q.y).setScale(k);
    }
    b.count?.setPosition(q.x + r * 0.72, q.y + r * 0.72);
  }

  /** Per-frame context from the scene: which contextual buttons exist right now. */
  setContext(ctx: TouchContext): void {
    const use = this.btn('use');
    const label = ctx.use ?? '';
    if (use.text.text !== label) {
      use.text.setText(label);
      this.placeBtn(use); // pill width follows the label
    }
    const was = { use: use.shown, zed: this.btn('ability').shown };
    use.shown = !!ctx.use;
    this.btn('ability').shown = ctx.zedReady;
    this.btn('ping').shown = ctx.coop;
    const thr = this.btn('throw');
    const n = ctx.throws ?? 0;
    if (n > 0 && !thr.shown) this.pop(thr);
    thr.shown = n > 0;
    if (thr.count && thr.count.text !== String(n)) thr.count.setText(String(n));
    if (thr.img && ctx.throwKey && thr.img.texture.key !== ctx.throwKey) {
      thr.img.setTexture(ctx.throwKey);
      this.placeBtn(thr);
    }
    // a contextual button popping in gets a short "look here" pulse
    if (use.shown && !was.use) this.pop(use);
    if (ctx.zedReady && !was.zed) this.pop(this.btn('ability'));
    this.applyVisibility();
    // ZED breathes while it's ready, so a full meter is impossible to miss
    const zed = this.btn('ability');
    if (zed.shown) zed.ring?.setStrokeStyle(6 + 3 * Math.sin(this.scene.time.now / 160), zed.color, 0.25 + 0.15 * Math.sin(this.scene.time.now / 160));
  }

  private pop(b: Btn): void {
    const parts = [b.shape, b.text, b.ring, b.icon].filter(Boolean) as Phaser.GameObjects.Components.Transform[];
    this.scene.tweens.killTweensOf(parts);
    for (const o of parts) o.setScale(1.2);
    this.scene.tweens.add({ targets: parts, scale: 1, duration: 260, ease: 'Back.easeOut' });
    if (b.img) {
      const k = b.img.scaleX;
      b.img.setScale(k * 1.2);
      this.scene.tweens.add({ targets: b.img, scale: k, duration: 260, ease: 'Back.easeOut' });
    }
    if (b.pillG) {
      b.pillG.setAlpha(0.3);
      this.scene.tweens.add({ targets: b.pillG, alpha: 1, duration: 220 });
    }
  }

  /** #35: the quick-chat wheel (opened by holding PING). */
  setWheel(w: WheelLike): void {
    this.wheel = w;
  }

  /** The scene's targeting query (visible zombies only); see aimassist.ts. */
  setAimAssist(fn: AimAssistFn): void {
    this.assist = fn;
  }

  /** World position of the current aim target (drawn as a reticle), or null. */
  get target(): { x: number; y: number } | null {
    return this.aimActive ? this.targetPos : null;
  }

  /** True once touch is engaged (device heuristic or first touch) — drives visibility. */
  get active(): boolean {
    return this.enabled;
  }

  private applyVisibility(): void {
    const on = this.enabled && !this.suppressed;
    for (const b of this.btns) {
      const v = on && b.shown;
      b.shape.setVisible(v);
      b.text.setVisible(v);
      b.pillG?.setVisible(v);
      b.ring?.setVisible(v);
      b.icon?.setVisible(v);
      b.img?.setVisible(v);
      b.count?.setVisible(v);
    }
    if (!on) {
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
    this.targetId = null;
    this.targetPos = null;
    this.dashPressed = this.usePressed = this.abilityPressed = this.pingPressed = this.throwPressed = false;
    if (this.wheel?.open) this.wheel.close();
    this.pingHold = null;
    this.chatPick = -1;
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
    this.applyVisibility();
  }

  private enable(): void {
    this.enabled = true;
    this.applyVisibility();
  }

  private hitBtn(x: number, y: number): Btn | null {
    for (const b of this.btns) {
      if (!b.shape.visible) continue;
      if (b.pill) {
        const s = b.shape as Phaser.GameObjects.Rectangle;
        if (Math.abs(x - s.x) <= s.width / 2 + 6 && Math.abs(y - s.y) <= s.height / 2 + 6) return b;
      } else {
        const s = b.shape as Phaser.GameObjects.Arc;
        const dx = x - s.x;
        const dy = y - s.y;
        if (dx * dx + dy * dy <= (s.radius + 8) * (s.radius + 8)) return b;
      }
    }
    return null;
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (!this.enabled) {
      if (!p.wasTouch) return; // desktop mouse: stay hidden, never intercept
      this.enable();
    }
    // HUD/UI taps (shop rows, perk cards, pause, game-over buttons) are not stick input.
    if (this.suppressed || this.uiClaims(p.x, p.y)) return;
    // Buttons win over the sticks (any finger), so a tap in the aim zone still fires them.
    const b = this.hitBtn(p.x, p.y);
    if (b) {
      // #35: PING decides on release — a tap pings, a hold opens the chat wheel
      if (b.id === 'ping') this.pingHold = { id: p.id, x: p.x, y: p.y, t: this.scene.time.now };
      else this.press(b);
      return;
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
      this.aimActive = true; // held = auto-target + fire; dragging takes manual aim
      this.aimMag = 0;
      this.rightBase.setPosition(p.x, p.y).setVisible(true);
      this.rightKnob.setPosition(p.x, p.y).setVisible(true);
    }
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (this.pingHold && p.id === this.pingHold.id) {
      if (this.wheel?.open) this.wheel.point(p.x - this.pingHold.x, p.y - this.pingHold.y);
      return;
    }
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
      if (v.mag >= AUTO_AIM_MAG) {
        this.aimDirX = v.x;
        this.aimDirY = v.y;
      }
      this.aimMag = v.mag;
      this.rightKnob.setPosition(this.rightOrigin.x + v.x * v.mag * AIM_RADIUS, this.rightOrigin.y + v.y * v.mag * AIM_RADIUS);
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (this.pingHold && p.id === this.pingHold.id) {
      if (this.wheel?.open) this.chatPick = this.wheel.close();
      else this.press(this.btn('ping'));
      this.pingHold = null;
      return;
    }
    if (p.id === this.leftId) {
      this.leftId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.sprint = false;
      this.leftBase.setVisible(false);
      this.leftKnob.setVisible(false);
    } else if (p.id === this.rightId) {
      this.rightId = null;
      // keyboard build mode on a touch laptop: releasing the aim stick places it
      if (this.input.buildKind()) {
        const at = this.buildPoint();
        this.input.requestPlace(at.x, at.y);
      }
      this.aimActive = false; // stop firing
      this.aimMag = 0;
      this.targetId = null;
      this.targetPos = null;
      this.rightBase.setVisible(false);
      this.rightKnob.setVisible(false);
    }
  }

  private press(b: Btn): void {
    if (b.id === 'dash') this.dashPressed = true;
    else if (b.id === 'use') this.usePressed = true;
    else if (b.id === 'ability') this.abilityPressed = true;
    else if (b.id === 'throw') this.throwPressed = true;
    else this.pingPressed = true;
    // brief press flash + squash, then settle back
    if (!b.pill) {
      b.shape.setFillStyle(b.color, 0.45);
      this.scene.time.delayedCall(90, () => b.shape.setFillStyle(0x0a0e14, 0.62));
    }
    const parts = (b.pill ? [b.text] : [b.shape, b.ring, b.icon, b.text]).filter(Boolean) as Phaser.GameObjects.Components.Transform[];
    for (const o of parts) o.setScale(0.9);
    this.scene.tweens.add({ targets: parts, scale: 1, duration: 140, ease: 'Quad.easeOut' });
  }

  /** World point the keyboard build preview uses on touch: along the aim direction, push-scaled. */
  buildPoint(): { x: number; y: number } {
    return buildPlacePoint(this.lastPlayer, this.aimDirX, this.aimDirY, this.aimMag);
  }

  /** Screen x where the bottom-right buttons begin (HUD rows like the weapon chips stop before it). */
  get clusterLeft(): number {
    let x = Infinity;
    for (const b of this.btns) {
      if (b.anchor !== 'br' || b.pill) continue;
      const s = b.shape as Phaser.GameObjects.Arc;
      x = Math.min(x, s.x - s.radius);
    }
    return Number.isFinite(x) ? x : this.scene.scale.width / RES;
  }

  /**
   * Safety net: if the OS swallowed a touchend (app switch, notification, edge gesture),
   * a stick would stay "held" — and a held right stick means firing. Release any stick
   * whose finger Phaser no longer reports as down.
   */
  private releaseLostTouches(): void {
    const pointers = this.scene.input.manager.pointers;
    if (this.pingHold) {
      const ptr = pointers.find((q) => q.id === this.pingHold!.id);
      if (!ptr || !ptr.isDown) {
        this.wheel?.close();
        this.pingHold = null;
      }
    }
    for (const id of [this.rightId, this.leftId]) {
      if (id === null) continue;
      const ptr = pointers.find((q) => q.id === id);
      if (!ptr || !ptr.isDown) this.onUp(ptr ?? ({ id } as Phaser.Input.Pointer));
    }
  }

  /** True while the right stick is held. */
  get aiming(): boolean {
    return this.rightId !== null;
  }

  /**
   * Overlay the current touch state onto a freshly-sampled PlayerInput. No-op on
   * desktop. The sim expects an aim POINT: either the auto/assist target's position,
   * or the stick direction projected 300px from the LOCAL player.
   */
  apply(input: PlayerInput, playerPos: { x: number; y: number }): void {
    if (!this.enabled) return;
    this.releaseLostTouches();
    // #35: a PING held long enough becomes the chat wheel (centred on screen)
    if (this.pingHold && this.wheel && !this.wheel.open && this.scene.time.now - this.pingHold.t >= WHEEL_HOLD_MS) {
      this.wheel.show(this.lay?.cx ?? HALF_W, this.lay?.cy ?? 270);
    }
    if (this.chatPick >= 0) input.chat = this.chatPick;
    this.chatPick = -1;
    this.lastPlayer = { x: playerPos.x, y: playerPos.y };
    const building = this.input.buildKind() !== null;
    if (this.moveX !== 0 || this.moveY !== 0) {
      input.moveX = this.moveX;
      input.moveY = this.moveY;
      if (this.sprint) input.sprint = true;
    }
    // Right thumb up: never fire. The sampled mouse state would otherwise read the
    // LEFT thumb (or a button tap) as "pointer down" → firing + aiming at that finger.
    // Instead the gun/flashlight turn smoothly toward where the player walks.
    if (!this.aimActive) {
      input.fire = false;
      const ml = Math.hypot(this.moveX, this.moveY);
      if (ml > 1e-3) {
        const cur = Math.atan2(this.aimDirY, this.aimDirX);
        const want = Math.atan2(this.moveY, this.moveX);
        const diff = Math.atan2(Math.sin(want - cur), Math.cos(want - cur)); // wrapped to (-π, π]
        const a = cur + diff * FACE_MOVE_LERP;
        this.aimDirX = Math.cos(a);
        this.aimDirY = Math.sin(a);
      }
    }
    let aimX = playerPos.x + this.aimDirX * 300;
    let aimY = playerPos.y + this.aimDirY * 300;
    input.aimWorldX = aimX;
    input.aimWorldY = aimY;
    if (this.aimActive) {
      const mode = this.aimMag < AUTO_AIM_MAG ? 'auto' : 'assist';
      const t = this.assist ? this.assist(this.aimDirX, this.aimDirY, mode, this.targetId) : null;
      this.targetId = t ? t.id : null;
      this.targetPos = t ? { x: t.x, y: t.y } : null;
      if (t) {
        aimX = t.ax ?? t.x; // #55 lead a moving target (the reticle stays on the zombie)
        aimY = t.ay ?? t.y;
        // remember where we're facing so a lost target doesn't snap the gun back
        const dx = aimX - playerPos.x;
        const dy = aimY - playerPos.y;
        const len = Math.hypot(dx, dy);
        if (len > 1e-3 && mode === 'auto') {
          this.aimDirX = dx / len;
          this.aimDirY = dy / len;
        }
      }
      input.aimWorldX = aimX;
      input.aimWorldY = aimY;
      input.fire = !building; // held right thumb = firing (never while building)
    }
    if (this.dashPressed) input.dash = true;
    if (this.usePressed) input.use = true;
    if (this.abilityPressed) input.ability = true;
    if (this.pingPressed) input.ping = { x: aimX, y: aimY }; // ping the current aim point
    if (this.throwPressed) {
      // #35: lob it at the zombie you're shooting, else the nearest one in front, else ahead
      const t = this.targetPos ?? this.assist?.(this.aimDirX, this.aimDirY, 'auto', null) ?? null;
      input.throwAt = t ? { x: t.x, y: t.y } : { x: playerPos.x + this.aimDirX * THROW_DIST, y: playerPos.y + this.aimDirY * THROW_DIST };
    }
    this.throwPressed = false;
    this.dashPressed = false;
    this.usePressed = false;
    this.abilityPressed = false;
    this.pingPressed = false;
  }
}
