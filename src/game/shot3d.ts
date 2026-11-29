/**
 * #53 where a round is drawn on the leaning 3D cast (pure math, no Phaser / three).
 *
 * The sim flies rounds along the floor, from the shooter's feet. The 3D cast holds its
 * guns at the shoulder, leaning back toward the camera, so a point `h` px off the floor
 * shows `rise(h)` px up the screen. A round is drawn `lift` px up (gun height: the plane
 * every leaning body's chest is on, so it meets a zombie at the torso) and, over its
 * first `blend` px, eases out of the gun's real muzzle onto that line.
 */

export interface Pt {
  x: number;
  y: number;
}

/** Fixed when a round is first seen: where it left from (sim) + the muzzle offset it eases out of. */
export interface ShotOrigin {
  ox: number; // sim spawn point
  oy: number;
  dx: number; // drawn start − (spawn on the lifted line)
  dy: number;
  sx: number; // drawn start (no tracer behind it)
  sy: number;
}

/**
 * A survivor's round: from `shooter`'s position out of `tip` (its 3D muzzle on screen).
 * Without a muzzle: zombie spit starts on the line (their chests), anything else (a
 * turret on the floor) rises off the floor.
 */
export function shotOrigin(pos: Pt, lift: number, hostile: boolean, shooter: Pt | null, tip: Pt | null): ShotOrigin {
  const o = tip && shooter ? shooter : pos;
  const sx = tip && shooter ? tip.x : pos.x;
  const sy = tip && shooter ? tip.y : hostile ? pos.y - lift : pos.y;
  return { ox: o.x, oy: o.y, dx: sx - o.x, dy: sy - (o.y - lift), sx, sy };
}

/** The drawn point for a round at sim `pos`; `back`: how much tracer fits behind it (none behind the gun). */
export function shotPoint(pos: Pt, o: ShotOrigin, lift: number, blend: number): { x: number; y: number; back: number } {
  const f = Math.max(0, 1 - Math.hypot(pos.x - o.ox, pos.y - o.oy) / blend);
  const x = pos.x + o.dx * f;
  const y = pos.y - lift + o.dy * f;
  return { x, y, back: Math.hypot(x - o.sx, y - o.sy) };
}
