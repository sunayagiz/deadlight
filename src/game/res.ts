/**
 * Render resolution. The game is DESIGNED on a 960×540 grid (layout, HUD, hit tests,
 * touch sticks all think in those units), but the canvas is RES× bigger so a 3×
 * phone panel no longer upsamples a 540-line image 2.4× (soft text, mushy edges).
 *  - the canvas backing store is RES× the design size (src/main.ts);
 *  - the world camera zooms by RES × the framing zoom, the UI camera by RES;
 *  - pointer coordinates are divided by RES at the source (src/main.ts), so every
 *    screen-space hit test keeps working in design units;
 *  - Text and baked UI textures rasterise at RES so they stay crisp.
 * Capped at 2, and 1 on phones/tablets (iOS WebKit killed the page at 2× — see below).
 */
/** Boot stages that mean "the game was starting" (src/game/boot.ts). */
const STARTING = ['preload', 'create', 'frame 1', 'frame 61'];

/**
 * Safe mode (self-healing): if the last session died while the game was STARTING (iOS
 * killed the web view — the page reloads back to the lobby), every later launch renders
 * at 1× so the game can always start. Sticky (localStorage `deadlight.safe`).
 */
// #51 a fresh key: the old flag dates from the double-page bug (fixed since) and would
// otherwise pin a phone at 1× forever
const SAFE_KEY = 'deadlight.safe.v2';
export const SAFE_MODE: boolean = (() => {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(SAFE_KEY) === '1') return true;
    const boot = JSON.parse(localStorage.getItem('deadlight.boot') ?? '{}') as { stage?: string };
    if (boot.stage && STARTING.includes(boot.stage)) {
      localStorage.setItem(SAFE_KEY, '1');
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
  const dpr = Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 2) / 2));
  // #51 phones / tablets render sharp again (2×). The kill that once forced 1× came from
  // the old page's GPU memory lingering (fixed: releaseGpu); safe mode still drops to 1×
  // after a crash while starting, and a device that can't hold 48 fps steps itself down
  // (2 → 1.5 → 1) for its next launch (resCap, written by the scene's frame-time log).
  const ua = navigator.userAgent;
  const mobile = /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform));
  if (mobile) return Math.min(dpr, resCap());
  return dpr;
})();

/** #51 the self-tuned resolution ceiling for this device (2 until it proves too slow). */
export const RES_CAP_KEY = 'deadlight.resCap';
function resCap(): number {
  try {
    const v = Number(localStorage.getItem(RES_CAP_KEY));
    return v >= 1 && v <= 2 ? v : 2;
  } catch {
    return 2;
  }
}

/** #51 this device couldn't keep 48 fps at RES: render one step softer from its next launch. */
export function lowerResCap(current: number): void {
  if (current <= 1) return;
  try {
    localStorage.setItem(RES_CAP_KEY, String(Math.max(1, current - 0.5)));
  } catch {
    /* storage unavailable */
  }
}
