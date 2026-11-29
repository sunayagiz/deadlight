/**
 * 2.5D depth (#43) — the pure maths behind the perspective walls (no Phaser here, so
 * it is unit-tested).
 *
 * The camera looks straight down from above the middle of the view. Anything with
 * height is drawn "risen": a point at height h moves AWAY from the view centre by a
 * fraction of its distance, `top = c + (p − c)·(1 + k·h)`. A wall's top therefore
 * leans outward toward the screen edges, and the face on its near side (the side the
 * centre is on) shows between the base line and the top line. Walls near the middle
 * of the screen stand almost flat; walls at the edges show tall faces, and they
 * swing as the camera moves — the parallax is what reads as depth.
 */

/** How far a full-height wall top leans out, as a fraction of its distance from the view centre. */
export const WALL_RISE = 0.15;

export interface Pt {
  x: number;
  y: number;
}

/** Where a point at relative height `h` (1 = full wall) appears, seen from above `c`. */
export function rise(x: number, y: number, cx: number, cy: number, k: number, h = 1): Pt {
  const s = 1 + k * h;
  return { x: cx + (x - cx) * s, y: cy + (y - cy) * s };
}

/**
 * The solid-rock grid in cells (closed doors can be stamped in and out). `los` walks
 * the cells a segment crosses (Amanatides–Woo) — a cheap "can this light see that".
 */
export class SolidGrid {
  readonly data: Uint8Array;
  constructor(
    readonly cols: number,
    readonly rows: number,
    readonly cell: number,
  ) {
    this.data = new Uint8Array(cols * rows);
  }

  static fromRects(rects: { x: number; y: number; w: number; h: number }[], cols: number, rows: number, cell: number): SolidGrid {
    const g = new SolidGrid(cols, rows, cell);
    for (const r of rects) g.stamp(r, 1);
    return g;
  }

  /** Mark every cell a rect touches (by its interior) with `v`. */
  stamp(r: { x: number; y: number; w: number; h: number }, v: number): void {
    const c = this.cell;
    const x0 = Math.max(0, Math.floor((r.x + 0.5) / c));
    const y0 = Math.max(0, Math.floor((r.y + 0.5) / c));
    const x1 = Math.min(this.cols - 1, Math.floor((r.x + r.w - 0.5) / c));
    const y1 = Math.min(this.rows - 1, Math.floor((r.y + r.h - 0.5) / c));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.data[y * this.cols + x] = v;
  }

  solid(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return true;
    return this.data[cy * this.cols + cx] !== 0;
  }

  solidAtPx(x: number, y: number): boolean {
    return this.solid(Math.floor(x / this.cell), Math.floor(y / this.cell));
  }

  /** True when the straight line a→b crosses no solid cell (the end cells included). */
  los(ax: number, ay: number, bx: number, by: number): boolean {
    const c = this.cell;
    let cx = Math.floor(ax / c);
    let cy = Math.floor(ay / c);
    const ex = Math.floor(bx / c);
    const ey = Math.floor(by / c);
    const dx = bx - ax;
    const dy = by - ay;
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(c / dx) : Infinity;
    const tdy = dy !== 0 ? Math.abs(c / dy) : Infinity;
    let tmx = dx !== 0 ? ((sx > 0 ? (cx + 1) * c - ax : ax - cx * c) / Math.abs(dx)) : Infinity;
    let tmy = dy !== 0 ? ((sy > 0 ? (cy + 1) * c - ay : ay - cy * c) / Math.abs(dy)) : Infinity;
    for (let n = 0; n < 512; n++) {
      if (this.solid(cx, cy)) return false;
      if (cx === ex && cy === ey) return true;
      if (tmx < tmy) {
        tmx += tdx;
        cx += sx;
      } else {
        tmy += tdy;
        cy += sy;
      }
    }
    return true;
  }
}

/**
 * One cell-long piece of a wall's outline: the line between a solid cell and an open
 * one. (x0,y0)→(x1,y1) runs along the wall; (nx,ny) points out into the open cell.
 * `u` is how far along its straight run the piece starts (for the face texture).
 */
export interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  nx: number;
  ny: number;
  u: number;
}

/** Every boundary piece between solid and open cells (the map's outer rim is skipped). */
export function boundaryEdges(g: SolidGrid): Edge[] {
  const out: Edge[] = [];
  const c = g.cell;
  const open = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < g.cols && y < g.rows && !g.solid(x, y);
  for (let y = 0; y < g.rows; y++) {
    for (let x = 0; x < g.cols; x++) {
      if (!g.solid(x, y)) continue;
      // u runs along the wall so the face texture flows across neighbouring pieces
      if (open(x, y - 1)) out.push({ x0: x * c, y0: y * c, x1: (x + 1) * c, y1: y * c, nx: 0, ny: -1, u: x });
      if (open(x, y + 1)) out.push({ x0: (x + 1) * c, y0: (y + 1) * c, x1: x * c, y1: (y + 1) * c, nx: 0, ny: 1, u: -x - 1 });
      if (open(x - 1, y)) out.push({ x0: x * c, y0: (y + 1) * c, x1: x * c, y1: y * c, nx: -1, ny: 0, u: -y - 1 });
      if (open(x + 1, y)) out.push({ x0: (x + 1) * c, y0: y * c, x1: (x + 1) * c, y1: (y + 1) * c, nx: 1, ny: 0, u: y });
    }
  }
  return out;
}

/** A face shows when the view centre is on its open side. */
export function faceVisible(e: Edge, cx: number, cy: number): boolean {
  const mx = (e.x0 + e.x1) / 2;
  const my = (e.y0 + e.y1) / 2;
  return e.nx * (cx - mx) + e.ny * (cy - my) > 0.5;
}

// ── lighting of a wall face (per vertex; summed in linear 0..1 RGB) ──────────────────

export interface Flash {
  x: number;
  y: number;
  ang: number | null; // null = downed: only the small halo
  len: number;
  half: number; // cone half-angle (rad)
  halo: number; // halo radius
  color: number;
}

export interface PointLight {
  x: number;
  y: number;
  r: number;
  power: number;
  color: number;
}

const wrapPi = (a: number): number => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** How much a flashlight lights a face point with outward normal (nx,ny). 0..~1.2 */
export function flashOn(f: Flash, px: number, py: number, nx: number, ny: number): number {
  const dx = px - f.x;
  const dy = py - f.y;
  const d = Math.hypot(dx, dy) || 1;
  const facing = -(nx * dx + ny * dy) / d; // the face must turn toward the light
  if (facing <= 0) return 0;
  const lambert = 0.35 + 0.65 * facing;
  let v = 0;
  if (d < f.halo) v += 0.7 * (1 - d / f.halo);
  if (f.ang !== null && d < f.len) {
    const off = Math.abs(wrapPi(Math.atan2(dy, dx) - f.ang));
    const cone = 1 - smooth(f.half * 0.75, f.half * 1.3, off);
    if (cone > 0) v += 2.1 * cone * Math.pow(1 - d / f.len, 0.75);
  }
  return v * lambert;
}

/** A round light (a lamp, a muzzle flash, a fire) on a face point. */
export function pointOn(l: PointLight, px: number, py: number, nx: number, ny: number): number {
  const dx = px - l.x;
  const dy = py - l.y;
  const d = Math.hypot(dx, dy) || 1;
  if (d >= l.r) return 0;
  const facing = -(nx * dx + ny * dy) / d;
  if (facing <= -0.2) return 0;
  return l.power * Math.pow(1 - d / l.r, 1.25) * (0.4 + 0.6 * Math.max(0, facing));
}

/** Accumulates coloured light: rgb in 0..1 per channel. */
export class Rgb {
  r = 0;
  g = 0;
  b = 0;
  set(v: number, color: number): this {
    this.r = ((color >> 16) & 255) / 255 * v;
    this.g = ((color >> 8) & 255) / 255 * v;
    this.b = (color & 255) / 255 * v;
    return this;
  }
  add(v: number, color: number): this {
    if (v <= 0) return this;
    this.r += ((color >> 16) & 255) / 255 * v;
    this.g += ((color >> 8) & 255) / 255 * v;
    this.b += (color & 255) / 255 * v;
    return this;
  }
  /** Packed 0xRRGGBB, scaled by `m`, each channel clamped to 1. */
  hex(m = 1): number {
    const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v * m * 255)));
    return (c(this.r) << 16) | (c(this.g) << 8) | c(this.b);
  }
}

/** Sprite stacking: how many slices make a prop of this screen-space rise look solid. */
export function sliceCount(shiftPx: number): number {
  return Math.max(0, Math.min(14, Math.ceil(shiftPx / 2.4)));
}

// ── character shadows ────────────────────────────────────────────────────────────────

/** A light a character's shadow can fall away from: a flashlight (with a cone) or a lamp. */
export interface ShadowLight {
  x: number;
  y: number;
  reach: number;
  power: number;
  ang?: number | null; // a flashlight's aim (null / undefined = all round)
  half?: number;
}

export interface CastShadow {
  ang: number; // direction the shadow falls (rad)
  len: number; // world px
  alpha: number;
}

/**
 * The shadow a standing character of radius r casts: away from the strongest light on
 * it, longer the further it stands from that light, fainter at the light's edge.
 * Its own flashlight (a light sitting on the character) casts nothing.
 */
export function castShadow(x: number, y: number, r: number, lights: ShadowLight[]): CastShadow | null {
  let best: ShadowLight | null = null;
  let bestS = 0;
  let bestD = 0;
  for (const l of lights) {
    const dx = x - l.x;
    const dy = y - l.y;
    const d = Math.hypot(dx, dy);
    if (d < r * 1.6 || d >= l.reach) continue;
    let s = l.power * Math.pow(1 - d / l.reach, 0.9);
    if (l.ang !== undefined && l.ang !== null) {
      const off = Math.abs(wrapPi(Math.atan2(dy, dx) - l.ang));
      s *= 1 - smooth((l.half ?? 0.7) * 0.8, (l.half ?? 0.7) * 1.25, off);
    }
    if (s > bestS) (bestS = s), (best = l), (bestD = d);
  }
  if (!best || bestS < 0.04) return null;
  const t = bestD / best.reach;
  return { ang: Math.atan2(y - best.y, x - best.x), len: r * (4.6 + 6 * t), alpha: Math.min(0.62, 0.85 * bestS) };
}

/**
 * #45 the walls' glow from sustained fire: a one-pole envelope that rises over ~0.3 s
 * while shots keep coming and fades over ~0.5 s. Its ripple at any fire rate stays
 * small and slow — the wall never strobes with the muzzle (≤ 3 flashes/s rule).
 */
export function fireEnvelope(g: number, firing: boolean, dt: number): number {
  const tau = firing ? 0.3 : 0.5;
  return g + ((firing ? 1 : 0) - g) * (1 - Math.exp(-dt / tau));
}
