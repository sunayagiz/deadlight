/**
 * Touch/click ownership: does a pointer-down belong to the HUD (a button, the shop,
 * a modal) or to the twin-stick controls / the gun? Pure so it is unit-testable.
 *
 * Why it exists: on touch, a tap on a shop row used to ALSO start the right aim
 * stick (TouchControls listens to every pointerdown), so you fired while buying.
 * Now TouchControls asks uiClaims() first and never starts a stick on UI.
 */

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface UiFlags {
  gameOver: boolean; // end screen: the whole screen is UI (no sticks, no fire)
  draftOpen: boolean; // perk draft is modal
  paused: boolean; // pause overlay is modal
  shopOpen: boolean;
}

export function inRect(x: number, y: number, r: Rect, pad = 0): boolean {
  return x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;
}

/**
 * @param base   pointer in base 960×540 coords (centre-pinned overlays: shop/draft)
 * @param screen pointer in live screen coords (edge-pinned HUD buttons)
 * @param shopPanel shop panel rect, base coords
 * @param buttons visible HUD tap-button rects, screen coords
 */
export function uiClaims(
  f: UiFlags,
  base: { x: number; y: number },
  screen: { x: number; y: number },
  shopPanel: Rect | null,
  buttons: readonly Rect[],
): boolean {
  if (f.gameOver || f.draftOpen || f.paused) return true;
  for (const r of buttons) if (inRect(screen.x, screen.y, r)) return true;
  return f.shopOpen && !!shopPanel && inRect(base.x, base.y, shopPanel);
}

/**
 * Hit box of a sized, centred container (x,y = centre; width/height before scale).
 * Used instead of Container.getBounds(), which only unions children that HAVE bounds —
 * a button drawn purely with Graphics (the glass pause button) would come back 0×0.
 */
export function sizedRect(o: { x: number; y: number; width: number; height: number; scaleX: number; scaleY: number }): Rect | null {
  if (!(o.width > 0 && o.height > 0)) return null;
  const w = o.width * Math.abs(o.scaleX);
  const h = o.height * Math.abs(o.scaleY);
  return { x0: o.x - w / 2, y0: o.y - h / 2, x1: o.x + w / 2, y1: o.y + h / 2 };
}
