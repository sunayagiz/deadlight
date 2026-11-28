/**
 * World camera framing (pure → unit-tested). Numbers from the camera research
 * (docs/specs/ios-mobile.md, 2026-11-28 world polish):
 *  - every device sees AT LEAST 1067×600 world px → zoom 0.90 on a phone (1304×600),
 *    on 16:9 desktop (1067×600) and on 4:3 tablets; the vertical 600 px is the axis
 *    that decides how much warning you get, so co-op players get the same;
 *  - the view leads the aim (an ellipse, wider than tall — the screen is landscape)
 *    instead of trailing behind a deadzone;
 *  - all smoothing is time-based (1 − e^(−dt/τ)) so 60 Hz and 120 Hz feel the same;
 *  - small, eased zoom-outs when the fight needs room (bosses, hellhound packs).
 */
export const CAM_MIN_VIEW_W = 1067;
export const CAM_MIN_VIEW_H = 600;
export const LEAD_X = 120;
export const LEAD_Y = 90;
export const FOLLOW_TAU = 0.1;
export const LEAD_TAU = 0.25;
export const ZOOM_TAU = 0.6;
/** situational zoom, relative to the base framing */
export const ZOOM_BOSS = 0.8 / 0.9;
export const ZOOM_HOUNDS = 0.85 / 0.9;
/** the widest the camera ever gets, relative to base (sizes the darkness texture) */
export const ZOOM_MIN_FACTOR = ZOOM_BOSS;

/** Zoom that shows at least the minimum world rect in a view of viewW×viewH game units. */
export function baseZoom(viewW: number, viewH: number): number {
  return Math.min(viewW / CAM_MIN_VIEW_W, viewH / CAM_MIN_VIEW_H);
}

/** Frame-rate independent smoothing factor. */
export function smoothK(dt: number, tau: number): number {
  return 1 - Math.exp(-Math.max(0, dt) / tau);
}

/**
 * Touch lead: along the aim, scaled by intent — 1 while aiming / firing, 0.5 when
 * only moving (the aim follows the walk), 0 when idle.
 */
export function leadVector(aim: number, intent: number): { x: number; y: number } {
  return { x: Math.cos(aim) * LEAD_X * intent, y: Math.sin(aim) * LEAD_Y * intent };
}

/** Desktop lead: 30% of the way to the cursor, clamped into the lead ellipse. */
export function cursorLead(dx: number, dy: number): { x: number; y: number } {
  const x = dx * 0.3;
  const y = dy * 0.3;
  const e = (x / LEAD_X) ** 2 + (y / LEAD_Y) ** 2;
  if (e <= 1) return { x, y };
  const k = 1 / Math.sqrt(e);
  return { x: x * k, y: y * k };
}

/** How far the fight pulls the camera out (multiplies the base zoom). */
export function situationZoom(bossNear: boolean, houndRound: boolean): number {
  if (bossNear) return ZOOM_BOSS;
  if (houndRound) return ZOOM_HOUNDS;
  return 1;
}
