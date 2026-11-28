import Phaser from 'phaser';
import { RES } from './res';

/**
 * Premium HUD primitives: rounded "glass" panels and simple vector icons.
 * Phaser shapes have no rounded rectangles, so panels are either drawn into a
 * Graphics object (dynamic sizes: bars, chips, the USE pill) or baked once into a
 * texture (fixed sizes: shop cells, cards, buttons) and reused as Images.
 */

export interface GlassStyle {
  fill: number;
  fillAlpha: number;
  stroke?: number;
  strokeAlpha?: number;
  strokeWidth?: number;
  radius: number;
  /** soft top highlight (0 = none) — reads as a glossy glass edge */
  sheen?: number;
}

export const GLASS: GlassStyle = { fill: 0x0a0e14, fillAlpha: 0.78, stroke: 0xffffff, strokeAlpha: 0.12, strokeWidth: 1.5, radius: 12, sheen: 0.05 };

/** The HUD accent: a warm amber, like worn hazard paint. */
export const ACCENT = 0xffb347;

/**
 * Draw a tactical plate into `g` (top-left x,y): dark translucent fill with the
 * top-left and bottom-right corners cut (`radius` sets the cut), a hairline edge,
 * a soft top sheen, and an amber accent riding the top-left cut — the HUD reads as
 * kit bolted onto a survivor's gear, not a generic rounded mobile card.
 */
export function drawGlass(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, s: GlassStyle): void {
  const c = Math.max(2, Math.min(s.radius * 0.8, h * 0.34, w * 0.34));
  const plate = (inset: number): Phaser.Types.Math.Vector2Like[] => [
    { x: x + c + inset * 0.4, y: y + inset },
    { x: x + w - inset, y: y + inset },
    { x: x + w - inset, y: y + h - c - inset * 0.4 },
    { x: x + w - c - inset * 0.4, y: y + h - inset },
    { x: x + inset, y: y + h - inset },
    { x: x + inset, y: y + c + inset * 0.4 },
  ];
  g.fillStyle(s.fill, s.fillAlpha);
  g.fillPoints(plate(0), true);
  if (s.sheen) {
    // soft top sheen in a few bands (no hard edge mid-panel)
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const sh = Math.max(2, h * 0.45 * (1 - i / steps));
      g.fillStyle(0xffffff, s.sheen / steps);
      // follows the cut corner: below the cut the band spans the full width
      const pts =
        sh > c
          ? [{ x: x + c, y: y + 1 }, { x: x + w - 1, y: y + 1 }, { x: x + w - 1, y: y + sh }, { x: x + 1, y: y + sh }, { x: x + 1, y: y + c }]
          : [{ x: x + c, y: y + 1 }, { x: x + w - 1, y: y + 1 }, { x: x + w - 1, y: y + sh }, { x: x + c - sh, y: y + sh }];
      g.fillPoints(
        pts,
        true,
      );
    }
  }
  if (s.stroke !== undefined && (s.strokeWidth ?? 0) > 0) {
    const sw = s.strokeWidth ?? 1;
    g.lineStyle(sw, s.stroke, s.strokeAlpha ?? 1);
    g.strokePoints(plate(sw / 2), true, true);
    // the amber accent along the cut corner
    const a = Math.min(18, h * 0.32);
    const b = Math.min(26, w * 0.22);
    g.lineStyle(sw * 1.5, ACCENT, 0.75);
    g.beginPath();
    g.moveTo(x + sw / 2, y + c + a);
    g.lineTo(x + sw / 2, y + c);
    g.lineTo(x + c, y + sw / 2);
    g.lineTo(x + c + b, y + sw / 2);
    g.strokePath();
  }
}

/**
 * Bake a rounded glass rect into a reusable texture (once per key), rasterised at RES×
 * so it stays crisp on the high-res canvas. Returns the key — show it with
 * `glassImage` (which sizes it back to w×h design units).
 */
export function glassTexture(scene: Phaser.Scene, key: string, w: number, h: number, s: GlassStyle): string {
  if (scene.textures.exists(key)) return key;
  const k = RES;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  drawGlass(g, 0, 0, w * k, h * k, { ...s, radius: s.radius * k, strokeWidth: (s.strokeWidth ?? 0) * k });
  g.generateTexture(key, Math.ceil(w * k), Math.ceil(h * k));
  g.destroy();
  return key;
}

/** A baked glass panel as an Image of w×h design units. */
export function glassImage(scene: Phaser.Scene, x: number, y: number, key: string, w: number, h: number, s: GlassStyle): Phaser.GameObjects.Image {
  return scene.add.image(x, y, glassTexture(scene, key, w, h, s)).setDisplaySize(w, h);
}

/**
 * A horizontal slanted bar (HP / Zed / boss / progress): track + fill (+ optional
 * trailing "chip"), parallelogram ends and optional segment ticks — instrument-panel
 * style to match the plates.
 */
export function drawBar(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  frac: number,
  color: number,
  opts: { track?: number; trackAlpha?: number; chip?: number; chipColor?: number; glow?: number; ticks?: number } = {},
): void {
  const sk = Math.min(h * 0.7, 8); // slant
  const para = (px: number, py: number, pw: number, ph: number): Phaser.Types.Math.Vector2Like[] => [
    { x: px + sk, y: py },
    { x: px + pw, y: py },
    { x: px + pw - sk, y: py + ph },
    { x: px, y: py + ph },
  ];
  g.fillStyle(opts.track ?? 0x161a1f, opts.trackAlpha ?? 0.85);
  g.fillPoints(para(x, y, w, h), true);
  const inset = 2;
  const ih = h - inset * 2;
  const iw = w - inset * 2;
  const fw = (f: number): number => Math.max(0, Math.min(1, f)) * iw;
  const fillTo = (wid: number, col: number, alpha: number, grow = 0): void => {
    if (wid <= 1) return;
    g.fillStyle(col, alpha);
    g.fillPoints(para(x + inset - grow, y + inset - grow, Math.max(wid, sk + 1) + grow * 2, ih + grow * 2), true);
  };
  if (opts.chip !== undefined && opts.chip > frac) fillTo(fw(opts.chip), opts.chipColor ?? 0xffffff, 0.55);
  const w1 = fw(frac);
  if (opts.glow) fillTo(w1, color, opts.glow, 2);
  fillTo(w1, color, 1);
  if (w1 > 1) {
    // glossy top third
    g.fillStyle(0xffffff, 0.2);
    g.fillPoints(para(x + inset, y + inset, Math.max(w1, sk + 1), Math.max(1, ih * 0.38)), true);
  }
  if (opts.ticks && opts.ticks > 1) {
    // segment ticks (every 1/ticks of the bar)
    g.lineStyle(1.5, 0x000000, 0.45);
    for (let i = 1; i < opts.ticks; i++) {
      const tx = x + inset + (iw * i) / opts.ticks;
      g.beginPath();
      g.moveTo(tx + sk * 0.9, y + inset);
      g.lineTo(tx - sk * 0.1, y + h - inset);
      g.strokePath();
    }
  }
}

export type IconKind = 'dash' | 'zed' | 'ping' | 'pause';

/** Draw a simple vector icon centred at (0,0) into `g`, sized to radius r. */
export function drawIcon(g: Phaser.GameObjects.Graphics, kind: IconKind, r: number, color: number, alpha = 1): void {
  g.clear();
  const s = r * 0.42;
  g.lineStyle(Math.max(2.5, r * 0.11), color, alpha);
  if (kind === 'dash') {
    // double chevron »
    for (const dx of [-s * 0.55, s * 0.35]) {
      g.beginPath();
      g.moveTo(dx - s * 0.35, -s * 0.7);
      g.lineTo(dx + s * 0.35, 0);
      g.lineTo(dx - s * 0.35, s * 0.7);
      g.strokePath();
    }
  } else if (kind === 'zed') {
    // hourglass
    g.beginPath();
    g.moveTo(-s * 0.6, -s * 0.8);
    g.lineTo(s * 0.6, -s * 0.8);
    g.lineTo(-s * 0.6, s * 0.8);
    g.lineTo(s * 0.6, s * 0.8);
    g.closePath();
    g.strokePath();
    g.fillStyle(color, alpha * 0.8);
    g.fillTriangle(-s * 0.32, s * 0.62, s * 0.32, s * 0.62, 0, s * 0.18);
  } else if (kind === 'ping') {
    // crosshair
    g.strokeCircle(0, 0, s * 0.62);
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      g.beginPath();
      g.moveTo(ax * s * 0.35, ay * s * 0.35);
      g.lineTo(ax * s * 0.95, ay * s * 0.95);
      g.strokePath();
    }
  } else {
    // pause ‖
    g.fillStyle(color, alpha);
    g.fillRoundedRect(-s * 0.55, -s * 0.7, s * 0.36, s * 1.4, 2);
    g.fillRoundedRect(s * 0.19, -s * 0.7, s * 0.36, s * 1.4, 2);
  }
}

/** Thousands separators for currency readouts (9073 → "9,073"). */
export function money(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * A centred rounded glass box drawn into its own Graphics, repainted only when its
 * style changes (hover / affordable / rarity…). Used for shop cells, perk cards and
 * modal buttons. `band` adds a coloured header strip (perk rarity).
 */
export class GlassBox {
  readonly g: Phaser.GameObjects.Graphics;
  private key = '';

  constructor(
    scene: Phaser.Scene,
    public cx: number,
    public cy: number,
    public w: number,
    public h: number,
  ) {
    this.g = scene.add.graphics();
  }

  paint(style: GlassStyle & { band?: number; bandAlpha?: number }): this {
    const k = JSON.stringify(style);
    if (k === this.key) return this;
    this.key = k;
    const x = this.cx - this.w / 2;
    const y = this.cy - this.h / 2;
    this.g.clear();
    drawGlass(this.g, x, y, this.w, this.h, style);
    if (style.band !== undefined) {
      const r = Math.min(style.radius, this.h / 2);
      // rarity header: a tinted strip that fades downward
      for (let i = 0; i < 4; i++) {
        this.g.fillStyle(style.band, (style.bandAlpha ?? 0.18) / 4);
        this.g.fillRoundedRect(x + 2, y + 2, this.w - 4, 46 - i * 9, { tl: r - 1, tr: r - 1, bl: 8, br: 8 });
      }
    }
    return this;
  }

  setVisible(v: boolean): this {
    this.g.setVisible(v);
    return this;
  }
}
