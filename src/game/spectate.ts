/**
 * #45 spectating: a fully-dead survivor in co-op borrows a living teammate's eyes.
 * Pure picking rules (unit-tested); GameScene does the camera / sight / ears.
 */
export interface Watchable {
  alive: boolean;
  away?: boolean;
}

const watchable = (ps: Watchable[], local: number, i: number): boolean => i !== local && !!ps[i] && ps[i].alive && !ps[i].away;

/** Who to watch: keep the current pick while it's still up, else the first living teammate (-1 = none). */
export function watchTarget(ps: Watchable[], local: number, current: number): number {
  if (ps[local]?.alive) return -1;
  if (current >= 0 && watchable(ps, local, current)) return current;
  return ps.findIndex((_, i) => watchable(ps, local, i));
}

/** The next (dir 1) / previous (dir -1) living teammate after `current`, wrapping; stays put when alone. */
export function nextWatch(ps: Watchable[], local: number, current: number, dir: 1 | -1): number {
  const n = ps.length;
  if (current < 0) return watchTarget(ps, local, -1);
  for (let k = 1; k < n; k++) {
    const j = (((current + dir * k) % n) + n) % n;
    if (watchable(ps, local, j)) return j;
  }
  return current;
}
