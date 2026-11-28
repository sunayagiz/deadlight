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
export const RES: number =
  typeof window === 'undefined' ? 1 : Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 2) / 2));
