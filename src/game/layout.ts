/**
 * Screen-space HUD layout for a variable-size view (Phaser Scale.EXPAND).
 *
 * The HUD was authored on a fixed 960×540 canvas. With EXPAND the logical view
 * keeps 960×540 as its MINIMUM and grows in one axis to fill wider phones (e.g.
 * ~1173×540 on a 19.5:9 iPhone) or taller tablets (960×720 on 4:3). Every HUD
 * element keeps its authored base position and declares which screen edge it
 * hugs (an Anchor); this module maps base → actual position, inside the device
 * safe area (Dynamic Island / notch / home indicator), in GAME units.
 *
 * Identity guarantee: at exactly 960×540 with zero insets every anchor returns
 * the base position unchanged, so the desktop 16:9 layout is pixel-identical.
 *
 * Pure (no Phaser, no DOM) except readSafeInsetsCss(), so it is unit-testable.
 */

export const BASE_W = 960;
export const BASE_H = 540;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/** Horizontal edge (l/c/r) + vertical edge (t/m/b) the element hugs. */
export type Anchor = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';

export interface Layout {
  /** logical view size in game units (≥ BASE_W × BASE_H) */
  w: number;
  h: number;
  /** safe-area insets in game units */
  safe: Insets;
  /** view centre */
  cx: number;
  cy: number;
}

export function makeLayout(w: number, h: number, safe: Insets = NO_INSETS): Layout {
  return { w, h, safe, cx: w / 2, cy: h / 2 };
}

/** Offset to add to a base-authored position for the given anchor. */
export function anchorOffset(l: Layout, a: Anchor): { dx: number; dy: number } {
  const hx = a[1];
  const vy = a[0];
  const dx = hx === 'l' ? l.safe.left : hx === 'r' ? l.w - BASE_W - l.safe.right : (l.w - BASE_W) / 2;
  const dy = vy === 't' ? l.safe.top : vy === 'b' ? l.h - BASE_H - l.safe.bottom : (l.h - BASE_H) / 2;
  return { dx, dy };
}

/** Map a base (960×540-authored) position to the live view for an anchor. */
export function place(l: Layout, a: Anchor, bx: number, by: number): { x: number; y: number } {
  const o = anchorOffset(l, a);
  return { x: bx + o.dx, y: by + o.dy };
}

/** Convert CSS-pixel insets to game units given the CSS and game widths of the canvas. */
export function cssInsetsToGame(css: Insets, cssWidth: number, gameWidth: number): Insets {
  if (!(cssWidth > 0) || !(gameWidth > 0)) return { ...NO_INSETS };
  const k = gameWidth / cssWidth;
  const r = (v: number): number => Math.max(0, Math.round((Number.isFinite(v) ? v : 0) * k));
  return { top: r(css.top), right: r(css.right), bottom: r(css.bottom), left: r(css.left) };
}

/**
 * Read env(safe-area-inset-*) in CSS pixels via a hidden probe element (JS can't
 * read env() directly). Needs `viewport-fit=cover` (set in index.html). Returns
 * zeros on desktop / when unsupported.
 */
export function readSafeInsetsCss(): Insets {
  if (typeof document === 'undefined' || !document.body) return { ...NO_INSETS };
  let probe = document.getElementById('safe-area-probe');
  if (!probe) {
    probe = document.createElement('div');
    probe.id = 'safe-area-probe';
    probe.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
    document.body.appendChild(probe);
  }
  const cs = getComputedStyle(probe);
  const px = (v: string): number => parseFloat(v) || 0;
  return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
}
