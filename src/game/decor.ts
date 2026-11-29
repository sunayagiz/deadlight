/**
 * Room identity (render-only, Phaser-free → unit-tested): which floor each room
 * wears, which prop stands on each cover block, and the set dressing scattered
 * over the floor (papers, glass, blood trails, puddles …). The scatter uses its own
 * seeded RNG, so every run and every co-op screen dresses the building the same.
 */
import type { ClutterKind } from '../sim/map';
import type { Rect } from './lights';

export type DecalKey =
  | 'decal_bloodtrail' | 'decal_papers' | 'decal_glass' | 'decal_puddle' | 'decal_oil'
  | 'decal_debris' | 'decal_bones' | 'decal_cables' | 'decal_grate' | 'decal_hazard';

export interface Room extends Rect {
  name: string;
  floor: string; // texture key
  tileScale: number;
  decals: DecalKey[];
  /** decals per 100k px² of floor */
  density: number;
}

const CELL = 60;
const R = (name: string, x0: number, y0: number, x1: number, y1: number, floor: string, tileScale: number, decals: DecalKey[], density = 0.55): Room => ({
  name,
  x: x0 * CELL,
  y: y0 * CELL,
  w: (x1 - x0) * CELL,
  h: (y1 - y0) * CELL,
  floor,
  tileScale,
  decals,
  density,
});

/**
 * Rooms in draw order (later ones overlap earlier ones: the cave and the generator
 * room cut into the sewer tunnel). Cell coords match src/sim/map.ts.
 */
export const ROOMS: Room[] = [
  R('lobby', 58, 24, 86, 40, 'floor_lobby', 0.5, ['decal_papers', 'decal_glass', 'decal_bloodtrail', 'decal_debris']),
  R('hall', 40, 4, 106, 20, 'floor_hall', 0.55, ['decal_papers', 'decal_debris', 'decal_glass', 'decal_bloodtrail']),
  R('west', 4, 23, 48, 42, 'floor_west', 0.5, ['decal_papers', 'decal_glass', 'decal_cables', 'decal_bloodtrail', 'decal_puddle']),
  R('east', 96, 23, 140, 42, 'floor_east', 0.5, ['decal_bloodtrail', 'decal_papers', 'decal_glass', 'decal_bones']),
  R('parking', 4, 4, 22, 20, 'floor_parking', 0.6, ['decal_oil', 'decal_glass', 'decal_debris', 'decal_puddle']),
  R('warehouse', 122, 4, 140, 20, 'floor_warehouse', 0.6, ['decal_oil', 'decal_cables', 'decal_debris', 'decal_hazard']),
  R('sewer', 8, 46, 140, 53, 'floor_sewer', 0.45, ['decal_puddle', 'decal_grate', 'decal_bones', 'decal_debris'], 0.7),
  R('cave', 8, 53, 29, 62, 'floor_cave', 0.55, ['decal_bones', 'decal_debris'], 0.6),
  R('generator', 116, 53, 140, 62, 'floor_generator', 0.5, ['decal_oil', 'decal_cables', 'decal_hazard', 'decal_grate']),
  R('vault', 54, 57, 90, 62, 'floor_generator', 0.42, ['decal_cables', 'decal_hazard', 'decal_grate', 'decal_bones'], 0.5), // #35
];

/** Display footprint of each decal (world px, long side) + whether it may spin freely. */
export const DECAL_SIZE: Record<DecalKey, { len: number; spin: boolean }> = {
  decal_bloodtrail: { len: 170, spin: true },
  decal_papers: { len: 74, spin: true },
  decal_glass: { len: 62, spin: true },
  decal_puddle: { len: 120, spin: true },
  decal_oil: { len: 96, spin: true },
  decal_debris: { len: 70, spin: true },
  decal_bones: { len: 82, spin: true },
  decal_cables: { len: 84, spin: true },
  decal_grate: { len: 58, spin: false },
  decal_hazard: { len: 170, spin: false },
};

/** Prop texture for each kind of cover block. */
export const PROP_KEY: Record<ClutterKind, string> = {
  car: 'prop_car',
  crates: 'prop_crates',
  bench: 'prop_desk',
  gurney: 'prop_bed',
  planter: 'prop_planter',
  counter: 'prop_counter',
  barrels: 'prop_barrels',
  generator: 'prop_genunit',
  firebarrel: 'prop_firebarrel',
  machine: '', // #35: drawn per perk by GameScene (mach_<perk>)
  workbench: '', // #35: drawn by the quest renderer (q_bench)
};

export interface Decal {
  key: DecalKey;
  x: number;
  y: number;
  rot: number;
  len: number;
  alpha: number;
}

/** mulberry32 — tiny deterministic RNG for the scatter. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const overlaps = (x: number, y: number, pad: number, r: Rect): boolean =>
  x + pad > r.x && x - pad < r.x + r.w && y + pad > r.y && y - pad < r.y + r.h;

/**
 * Scatter set dressing over each room's open floor: never on rock / cover / a
 * keep-clear point (spawns, buyables), never piled on another decal.
 */
export function scatterDecals(solids: Rect[], keepClear: { x: number; y: number }[], seed = 1337): Decal[] {
  const rand = rng(seed);
  const out: Decal[] = [];
  for (const room of ROOMS) {
    const want = Math.round(((room.w * room.h) / 100_000) * room.density);
    let tries = want * 12;
    let placed = 0;
    while (placed < want && tries-- > 0) {
      const key = room.decals[Math.floor(rand() * room.decals.length)];
      const size = DECAL_SIZE[key];
      const len = size.len * (0.8 + rand() * 0.4);
      const x = room.x + rand() * room.w;
      const y = room.y + rand() * room.h;
      const pad = len * 0.45;
      if (solids.some((s) => overlaps(x, y, pad, s))) continue;
      if (keepClear.some((k) => Math.hypot(k.x - x, k.y - y) < 90 + pad)) continue;
      if (out.some((d) => Math.hypot(d.x - x, d.y - y) < (d.len + len) * 0.45)) continue;
      const rot = size.spin ? rand() * Math.PI * 2 : (Math.floor(rand() * 2) * Math.PI) / 2;
      out.push({ key, x, y, rot, len, alpha: 0.78 + rand() * 0.2 });
      placed++;
    }
  }
  return out;
}

/**
 * How a prop image covers its block: scale to cover, but never overhang more than
 * 25% (so the art never lies much about where the solid edge is); rotate a quarter
 * turn when the art and the block disagree on orientation.
 */
export function propFit(block: Rect, imgW: number, imgH: number): { w: number; h: number; rot: number } {
  const squareish = (a: number, b: number): boolean => Math.max(a, b) / Math.min(a, b) < 1.15;
  const turn = !squareish(block.w, block.h) && !squareish(imgW, imgH) && block.w > block.h !== imgW > imgH;
  const rot = turn ? Math.PI / 2 : 0;
  // in the image's own frame
  const bw = rot ? block.h : block.w;
  const bh = rot ? block.w : block.h;
  const s = Math.max(bw / imgW, bh / imgH) * 0.98;
  return { w: Math.min(imgW * s, bw * 1.25), h: Math.min(imgH * s, bh * 1.25), rot };
}
