/**
 * Touch aim help (input layer only — the sim still just receives an aim point).
 *
 * Phones can't aim like a mouse, so the right thumb gets two behaviours:
 *  - 'auto'   (thumb held, barely dragged): lock onto the NEAREST visible zombie.
 *             Sticky: keeps the current target unless another is clearly closer,
 *             so the gun doesn't flicker between two equidistant zombies.
 *  - 'assist' (thumb dragged to aim): the player's direction wins, but snaps onto
 *             a zombie within a narrow cone of it (classic mobile aim assist).
 *
 * Callers pass only candidates the player can actually SEE (on screen + clear line
 * of sight), so this never reveals anything hidden. Pure → unit-tested.
 */

export interface AimCandidate {
  id: number;
  x: number;
  y: number;
  /** #55 where to point to hit it on the move (a lead on a moving target); absent = at it */
  ax?: number;
  ay?: number;
}

/** Longest lead (s of bullet flight) — past this the guess is worth less than aiming at it. */
const MAX_LEAD = 0.6;

/**
 * #55 the intercept: where a round fired now at `speed` from `from` meets a target at
 * `at` moving with `vel` (both straight lines). A few fixed-point steps of
 * t = |at + vel·t − from| / speed converge fast for any target slower than the round.
 */
export function leadPoint(from: { x: number; y: number }, at: { x: number; y: number }, vel: { x: number; y: number }, speed: number): { x: number; y: number } {
  if (!(speed > 0) || (!vel.x && !vel.y)) return { x: at.x, y: at.y };
  let t = Math.hypot(at.x - from.x, at.y - from.y) / speed;
  for (let i = 0; i < 4; i++) t = Math.min(MAX_LEAD, Math.hypot(at.x + vel.x * t - from.x, at.y + vel.y * t - from.y) / speed);
  return { x: at.x + vel.x * t, y: at.y + vel.y * t };
}

export interface AimOpts {
  range: number; // max distance (px)
  cone: number; // assist half-angle (radians)
  stickyId?: number | null; // current target (auto mode keeps it unless another is clearly closer)
}

/** Keep the current auto-target unless the nearest one is at least this much closer. */
const STICKY_RATIO = 1.3;

export function pickTarget(
  player: { x: number; y: number },
  dir: { x: number; y: number } | null,
  mode: 'auto' | 'assist',
  candidates: readonly AimCandidate[],
  opts: AimOpts,
): AimCandidate | null {
  const r2 = opts.range * opts.range;
  let nearest: AimCandidate | null = null;
  let nearestD2 = Infinity;
  let sticky: AimCandidate | null = null;
  let stickyD2 = Infinity;
  let best: AimCandidate | null = null;
  let bestScore = Infinity;
  const dl = dir ? Math.hypot(dir.x, dir.y) : 0;
  for (const c of candidates) {
    const dx = c.x - player.x;
    const dy = c.y - player.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > r2 || d2 < 1e-6) continue;
    if (d2 < nearestD2) (nearestD2 = d2), (nearest = c);
    if (opts.stickyId != null && c.id === opts.stickyId) (sticky = c), (stickyD2 = d2);
    if (mode === 'assist' && dir && dl > 1e-6) {
      const d = Math.sqrt(d2);
      const cos = (dx * dir.x + dy * dir.y) / (d * dl);
      const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
      if (ang > opts.cone) continue;
      // mostly "closest to where I'm pointing", lightly preferring nearer zombies
      const score = ang + (d / opts.range) * 0.12;
      if (score < bestScore) (bestScore = score), (best = c);
    }
  }
  if (mode === 'assist') return best;
  if (sticky && nearest && stickyD2 <= nearestD2 * STICKY_RATIO * STICKY_RATIO) return sticky;
  return nearest;
}
