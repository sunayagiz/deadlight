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

/** Draw a rounded glass rect into `g` (top-left x,y). */
export function drawGlass(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, s: GlassStyle): void {
  const r = Math.min(s.radius, h / 2, w / 2);
  g.fillStyle(s.fill, s.fillAlpha);
  g.fillRoundedRect(x, y, w, h, r);
  if (s.sheen) {
    // soft top sheen: stacked strips fading out, so there is no hard edge mid-panel
    const steps = 5;
    for (let i = 0; i < steps; i++) {
      const sh = Math.max(2, h * 0.5 * (1 - i / steps));
      g.fillStyle(0xffffff, s.sheen / steps);
      g.fillRoundedRect(x + 1, y + 1, w - 2, sh, { tl: Math.max(0, r - 1), tr: Math.max(0, r - 1), bl: Math.min(r, sh / 2), br: Math.min(r, sh / 2) });
    }
  }
  if (s.stroke !== undefined && (s.strokeWidth ?? 0) > 0) {
    const sw = s.strokeWidth ?? 1;
    g.lineStyle(sw, s.stroke, s.strokeAlpha ?? 1);
    g.strokeRoundedRect(x + sw / 2, y + sw / 2, w - sw, h - sw, Math.max(0, r - sw / 2));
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

/** A horizontal rounded bar (HP / Zed / boss): track + fill (+ optional trailing "chip"). */
export function drawBar(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  frac: number,
  color: number,
  opts: { track?: number; trackAlpha?: number; chip?: number; chipColor?: number; glow?: number } = {},
): void {
  const r = h / 2;
  g.fillStyle(opts.track ?? 0x1b2330, opts.trackAlpha ?? 0.82);
  g.fillRoundedRect(x, y, w, h, r);
  const inset = 2;
  const iw = w - inset * 2;
  const ih = h - inset * 2;
  const ir = ih / 2;
  const fw = (f: number): number => Math.max(0, Math.min(1, f)) * iw;
  if (opts.chip !== undefined && opts.chip > frac) {
    const cw = fw(opts.chip);
    if (cw > 1) {
      g.fillStyle(opts.chipColor ?? 0xffffff, 0.55);
      g.fillRoundedRect(x + inset, y + inset, cw, ih, Math.min(ir, cw / 2));
    }
  }
  const w1 = fw(frac);
  if (w1 > 1) {
    if (opts.glow) {
      g.fillStyle(color, opts.glow);
      g.fillRoundedRect(x + inset - 2, y + inset - 2, w1 + 4, ih + 4, ir + 2);
    }
    g.fillStyle(color, 1);
    g.fillRoundedRect(x + inset, y + inset, w1, ih, Math.min(ir, w1 / 2));
    // glossy top third
    g.fillStyle(0xffffff, 0.22);
    g.fillRoundedRect(x + inset, y + inset, w1, Math.max(1, ih * 0.38), { tl: Math.min(ir, w1 / 2), tr: Math.min(ir, w1 / 2), bl: 0, br: 0 });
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
