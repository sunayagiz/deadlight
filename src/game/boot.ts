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

/**
 * Drop the WebGL context and the game's textures before the page goes away, so the GPU
 * memory is free before the next page (the lobby → a new run) allocates its own.
 */
export function releaseGpu(game: { canvas?: HTMLCanvasElement; destroy: (removeCanvas: boolean, noReturn?: boolean) => void }): void {
  try {
    const gl = (game.canvas?.getContext('webgl2') ?? game.canvas?.getContext('webgl')) as WebGLRenderingContext | null;
    game.destroy(true, true);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* already gone */
  }
}
