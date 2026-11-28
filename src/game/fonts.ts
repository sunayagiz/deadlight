/**
 * Fonts.
 * - DISPLAY: Rajdhani (SIL OFL, bundled Latin+Turkish subset in public/fonts) — the
 *   game's HUD / title face: condensed, technical, reads instantly on a phone.
 * - MONO: Menlo (macOS + iOS) for small readouts where fixed width helps (FPS, seeds).
 * Canvas text can't wait for a webfont by itself, so main.ts awaits loadFonts()
 * before Phaser draws anything.
 */
export const DISPLAY = 'Rajdhani, Menlo, sans-serif';
export const MONO = 'Menlo, monospace';

/** Resolve once the bundled Rajdhani weights are ready (never rejects; 2.5s cap). */
export function loadFonts(): Promise<void> {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts) return Promise.resolve();
  const want = ['500 16px Rajdhani', '600 16px Rajdhani', '700 16px Rajdhani'].map((f) => fonts.load(f).catch(() => []));
  const cap = new Promise<void>((r) => setTimeout(r, 2500));
  return Promise.race([Promise.all(want).then(() => undefined), cap]);
}
