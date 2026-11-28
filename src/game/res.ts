/**
 * Render resolution. The game is DESIGNED on a 960×540 grid (layout, HUD, hit tests,
 * touch sticks all think in those units), but the canvas is RES× bigger so a 3×
 * phone panel no longer upsamples a 540-line image 2.4× (soft text, mushy edges).
 *  - the canvas backing store is RES× the design size (src/main.ts);
 *  - the world camera zooms by RES × the framing zoom, the UI camera by RES;
 *  - pointer coordinates are divided by RES at the source (src/main.ts), so every
 *    screen-space hit test keeps working in design units;
 *  - Text and baked UI textures rasterise at RES so they stay crisp.
 * Capped at 2 (≈ 2× the phone's point grid) to keep the per-pixel cost sane.
 */
/** Boot stages that mean "the game was starting" (src/game/boot.ts). */
const STARTING = ['preload', 'create', 'frame 1', 'frame 61'];

/**
 * Safe mode (self-healing): if the last session died while the game was STARTING (iOS
 * killed the web view — the page reloads back to the lobby), every later launch renders
 * at 1× so the game can always start. Sticky (localStorage `deadlight.safe`).
 */
export const SAFE_MODE: boolean = (() => {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem('deadlight.safe') === '1') return true;
    const boot = JSON.parse(localStorage.getItem('deadlight.boot') ?? '{}') as { stage?: string };
    if (boot.stage && STARTING.includes(boot.stage)) {
      localStorage.setItem('deadlight.safe', '1');
      return true;
    }
  } catch {
    /* storage unavailable */
  }
  return false;
})();

export const RES: number = (() => {
  if (typeof window === 'undefined') return 1;
  // ?res=1|1.5|2 overrides (playtests / memory checks)
  const q = Number(new URLSearchParams(window.location.search).get('res'));
  if (q >= 1 && q <= 2) return q;
  if (SAFE_MODE) return 1;
  return Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 2) / 2));
})();
