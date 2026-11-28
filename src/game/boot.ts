/**
 * Boot breadcrumbs: the last start-up stage reached, kept in localStorage
 * (`deadlight.boot`). If iOS kills the web view (memory) mid-start, the next launch —
 * or devicectl pulling the app container — still shows how far the game got.
 */
export function bootMark(stage: string): void {
  try {
    const prev = JSON.parse(localStorage.getItem('deadlight.boot') ?? '{"log":[]}') as { log: string[] };
    const log = [...(prev.log ?? []).slice(-14), `${new Date().toISOString().slice(11, 19)} ${stage}`];
    localStorage.setItem('deadlight.boot', JSON.stringify({ stage, log }));
  } catch {
    /* storage unavailable */
  }
}
