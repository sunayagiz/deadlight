/**
 * World lighting data + shadow geometry (render-only, Phaser-free → unit-tested).
 *
 * The building is dark, but never a flat black screen: every room carries its own
 * lamps. Before the power switch only red emergency lamps, burn barrels and a broken
 * flickering tube glow; flipping the power wakes each room's fluorescent banks in
 * that room's own colour (lab green, ward white, sodium orange parking …).
 *
 * Every light — lamps and each survivor's flashlight — is occluded by the solid
 * rects (walls, clutter, closed doors): the shadow of a rect is the union of the
 * quads its light-facing edges cast away from the light.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LightWhen = 'always' | 'nopower' | 'power';
export type LightFlicker = 'none' | 'tube' | 'fire' | 'pulse';

export interface WorldLight {
  x: number;
  y: number;
  r: number; // reach in world px
  color: number;
  /** how much darkness it lifts at its core (0..1) */
  power: number;
  when: LightWhen;
  flicker: LightFlicker;
}

const CELL = 60;
const C = (c: number): number => c * CELL + CELL / 2;

// colours
const EMERGENCY = 0xff3a2e;
const FIRE = 0xff8a3a;
const LAB = 0x9dffb8;
const WARD = 0xd8f2ff;
const SODIUM = 0xffb35a;
const WARM = 0xffd9a0;
const BULB = 0xffe08a;
const AMBER = 0xffb040;

const L = (cx: number, cy: number, r: number, color: number, power: number, when: LightWhen, flicker: LightFlicker = 'none'): WorldLight => ({
  x: C(cx),
  y: C(cy),
  r,
  color,
  power,
  when,
  flicker,
});

/** Every lamp on a map (cell coords match src/sim/map.ts). */
export function worldLights(map: 'facility' | 'metro' = 'facility'): WorldLight[] {
  if (map === 'metro') return metroLights();
  return [
    // LOBBY (start) — a dying emergency lamp; fluorescent banks with power
    L(62, 27, 300, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(82, 37, 300, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(72, 29, 260, WARD, 0.55, 'nopower', 'tube'),
    L(64, 28, 440, WARD, 0.6, 'power'),
    L(80, 28, 440, WARD, 0.6, 'power'),
    L(64, 36, 440, WARD, 0.6, 'power'),
    L(80, 36, 440, WARD, 0.6, 'power'),
    // GRAND HALL — burn barrel by the counter; warm chandeliers with power
    L(66, 17, 330, FIRE, 0.62, 'always', 'fire'),
    L(47, 12, 520, WARM, 0.55, 'power'),
    L(73, 9, 520, WARM, 0.55, 'power'),
    L(99, 12, 520, WARM, 0.55, 'power'),
    // WEST WING (lab) — one sick green tube stutters; green banks with power
    L(22, 30, 300, LAB, 0.5, 'nopower', 'tube'),
    L(6, 41, 260, EMERGENCY, 0.52, 'nopower', 'pulse'),
    L(12, 29, 430, LAB, 0.55, 'power'),
    L(26, 29, 430, LAB, 0.55, 'power'),
    L(40, 29, 430, LAB, 0.55, 'power'),
    L(18, 37, 430, LAB, 0.55, 'power'),
    L(34, 37, 430, LAB, 0.55, 'power'),
    // EAST WING (ward) — emergency red; cold white banks with power
    L(98, 25, 280, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(138, 40, 280, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(118, 32, 260, WARD, 0.5, 'nopower', 'tube'),
    L(101, 29, 430, WARD, 0.6, 'power'),
    L(118, 29, 430, WARD, 0.6, 'power'),
    L(132, 29, 430, WARD, 0.6, 'power'),
    L(110, 37, 430, WARD, 0.6, 'power'),
    L(126, 37, 430, WARD, 0.6, 'power'),
    // PARKING — a burn barrel; sodium lamps with power
    L(19, 13, 320, FIRE, 0.62, 'always', 'fire'),
    L(7, 6, 460, SODIUM, 0.55, 'power'),
    L(18, 6, 460, SODIUM, 0.55, 'power'),
    L(12, 17, 460, SODIUM, 0.55, 'power'),
    // WAREHOUSE — emergency red; high-bay lamps with power
    L(131, 5, 300, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(126, 12, 480, WARM, 0.55, 'power'),
    L(136, 12, 480, WARM, 0.55, 'power'),
    // SEWER — sparse red; caged bulbs every few metres with power
    L(16, 47, 260, EMERGENCY, 0.5, 'nopower', 'pulse'),
    L(40, 52, 260, EMERGENCY, 0.5, 'nopower', 'pulse'),
    L(88, 52, 260, EMERGENCY, 0.5, 'nopower', 'pulse'),
    L(112, 47, 260, EMERGENCY, 0.5, 'nopower', 'pulse'),
    L(30, 49, 330, BULB, 0.5, 'power'),
    L(52, 49, 330, BULB, 0.5, 'power'),
    L(92, 49, 330, BULB, 0.5, 'power'),
    L(114, 49, 330, BULB, 0.5, 'power'),
    L(134, 49, 330, BULB, 0.5, 'power'),
    // the power switch always has its own little work lamp (it is the goal down here)
    L(70, 47, 260, AMBER, 0.55, 'always'),
    // CAVE — the survivors' camp fire
    L(17, 58, 360, FIRE, 0.66, 'always', 'fire'),
    // GENERATOR — a pulsing red alarm; amber floods with power
    L(128, 54, 320, EMERGENCY, 0.58, 'nopower', 'pulse'),
    L(121, 59, 470, AMBER, 0.6, 'power'),
    L(133, 59, 470, AMBER, 0.6, 'power'),
    // #35 THE VAULT — red alarm lamps at both ends; a cold bank over the transmitter with power
    L(58, 59, 380, EMERGENCY, 0.6, 'always', 'pulse'),
    L(86, 59, 380, EMERGENCY, 0.6, 'always', 'pulse'),
    L(72, 58, 420, LAB, 0.55, 'power'),
  ];
}

/** Is this light lit right now? */
export function lightOn(l: WorldLight, powerOn: boolean): boolean {
  return l.when === 'always' || (l.when === 'power' ? powerOn : !powerOn);
}

/**
 * Flicker multiplier for a light at time t (seconds). Deterministic per light so two
 * co-op screens agree; `seed` decorrelates lights of the same kind.
 */
export function flickerAt(kind: LightFlicker, t: number, seed: number): number {
  switch (kind) {
    case 'fire':
      return 0.86 + 0.08 * Math.sin(t * 9.1 + seed) + 0.06 * Math.sin(t * 23.7 + seed * 2.3);
    case 'pulse':
      return 0.55 + 0.45 * Math.max(0, Math.sin(t * 2.2 + seed));
    case 'tube': {
      // a failing tube: mostly on, now and then two slow dips (never a strobe —
      // at most ~3 changes a second, the photosensitive-safe limit)
      const cycle = (t + seed * 1.7) % 5.5;
      if (cycle < 0.7) return 0.62 + 0.33 * Math.cos(cycle * Math.PI * 2 * 2.8) ** 2;
      return 0.95;
    }
    default:
      return 1;
  }
}

/** Does the rect overlap the light's reach box? */
/**
 * #33 — a lamp with the horde close by starts to struggle: slow, smooth dips (no
 * strobe — under ~1.5 Hz, eased) that deepen with `stress` 0..1. Multiplier 0.55..1.
 */
export function hordeFlicker(stress: number, t: number, seed: number): number {
  if (stress <= 0) return 1;
  const a = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 1.25 + seed * 7.1);
  const b = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 0.37 + seed * 3.3);
  return 1 - Math.min(1, stress) * 0.45 * a * b;
}

export function rectNear(r: Rect, x: number, y: number, reach: number): boolean {
  return r.x < x + reach && r.x + r.w > x - reach && r.y < y + reach && r.y + r.h > y - reach;
}

/**
 * Shadow quads cast by `r` from a point light at (lx, ly), extruded `far` px away
 * from it. Returns flat [x0,y0,x1,y1,x2,y2,x3,y3] arrays.
 *  - 'body' (tall rock / doors): one quad per edge FACING the light — the union
 *    covers the rect itself and everything behind it.
 *  - 'behind' (low clutter: cars, crates …): one quad per edge facing AWAY — the
 *    object's top stays lit and only the floor behind it falls into shadow.
 * A light inside the rect casts nothing (burn barrels hold their own fire).
 */
export function shadowQuads(r: Rect, lx: number, ly: number, far: number, mode: 'body' | 'behind' = 'body'): number[][] {
  const x0 = r.x;
  const y0 = r.y;
  const x1 = r.x + r.w;
  const y1 = r.y + r.h;
  const out: number[][] = [];
  const quad = (ax: number, ay: number, bx: number, by: number): void => {
    const pa = project(ax, ay, lx, ly, far);
    const pb = project(bx, by, lx, ly, far);
    out.push([ax, ay, bx, by, pb[0], pb[1], pa[0], pa[1]]);
  };
  if (lx >= x0 && lx <= x1 && ly >= y0 && ly <= y1) return out;
  const body = mode === 'body';
  if (body ? lx < x0 : lx > x0) quad(x0, y0, x0, y1); // west face
  if (body ? lx > x1 : lx < x1) quad(x1, y0, x1, y1); // east face
  if (body ? ly < y0 : ly > y0) quad(x0, y0, x1, y0); // north face
  if (body ? ly > y1 : ly < y1) quad(x0, y1, x1, y1); // south face
  return out;
}

function project(px: number, py: number, lx: number, ly: number, far: number): [number, number] {
  const dx = px - lx;
  const dy = py - ly;
  const d = Math.hypot(dx, dy) || 1;
  return [px + (dx / d) * far, py + (dy / d) * far];
}

/**
 * #35 blink speeds (rad/s). Lures, frag fuses and boss wind-up tells all pulse, and
 * every one of them stays under the 3-flashes-a-second photosensitive limit.
 */
export const BLINK_SLOW = 2 * Math.PI * 1.5;
export const BLINK_FAST = 2 * Math.PI * 2.8;
export const TELL_PULSE = 2 * Math.PI * 2.5;

/** #35 BLACKWATER METRO: dead station lighting; the power brings the platforms back. */
function metroLights(): WorldLight[] {
  const out: WorldLight[] = [
    // TICKET HALL (start) — a red alarm, a stuttering tube; with power, warm hall lamps
    L(60, 7, 300, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(84, 18, 300, EMERGENCY, 0.55, 'nopower', 'pulse'),
    L(72, 12, 280, WARD, 0.5, 'nopower', 'tube'),
    L(62, 10, 460, WARM, 0.6, 'power'),
    L(82, 10, 460, WARM, 0.6, 'power'),
    L(72, 17, 460, WARM, 0.6, 'power'),
    L(66, 9, 320, FIRE, 0.62, 'always', 'fire'), // a burn barrel by the booths
    // OFFICES
    L(16, 10, 280, WARD, 0.5, 'nopower', 'tube'),
    L(128, 10, 280, EMERGENCY, 0.52, 'nopower', 'pulse'),
    L(12, 12, 400, WARD, 0.55, 'power'),
    L(22, 12, 400, WARD, 0.55, 'power'),
    L(124, 12, 400, WARD, 0.55, 'power'),
    L(134, 12, 400, WARD, 0.55, 'power'),
    // FLOODED LINE — a camp fire on the dry corner; SERVICE ROOM — the power switch's work lamp
    L(44, 58, 360, FIRE, 0.66, 'always', 'fire'),
    L(12, 54, 420, SODIUM, 0.5, 'power'),
    L(26, 57, 420, SODIUM, 0.5, 'power'),
    L(38, 53, 420, SODIUM, 0.5, 'power'),
    L(72, 51, 260, AMBER, 0.55, 'always'),
    L(72, 55, 420, LAB, 0.5, 'power'),
    // DEPOT — red alarm; amber floods with power
    L(116, 52, 300, EMERGENCY, 0.56, 'nopower', 'pulse'),
    L(104, 56, 480, AMBER, 0.6, 'power'),
    L(124, 56, 480, AMBER, 0.6, 'power'),
    L(134, 56, 480, AMBER, 0.6, 'power'),
    // #45 THE SIDING — red alarm lamps either end; a work lamp over the rescue car with power
    L(58, 61, 300, EMERGENCY, 0.55, 'always', 'pulse'),
    L(86, 61, 300, EMERGENCY, 0.55, 'always', 'pulse'),
    L(72, 61, 420, AMBER, 0.55, 'power'),
  ];
  // the platforms: a red emergency bulb every so often; with power a row of sodium lamps
  // down each platform and work lamps strung over the track bed. The colonnade's pillars
  // stand on every 12th cell, so every lamp hangs between two of them (x ≡ 6 mod 12).
  for (let x = 18; x < 136; x += 24) {
    out.push(L(x, 29, 300, EMERGENCY, 0.45, 'nopower', 'pulse'));
    out.push(L(x + 12, 43, 300, EMERGENCY, 0.45, 'nopower', 'pulse'));
  }
  for (let x = 6; x <= 138; x += 12) {
    out.push(L(x, 29, 420, SODIUM, 0.5, 'power'));
    out.push(L(x, 43, 420, SODIUM, 0.5, 'power'));
  }
  for (let x = 6; x <= 138; x += 12) out.push(L(x, 36, 460, WARD, 0.36, 'power'));
  // signal lamps glowing red down the tunnels
  out.push(L(4, 36, 260, EMERGENCY, 0.4, 'always', 'pulse'), L(140, 36, 260, EMERGENCY, 0.4, 'always', 'pulse'));
  return out;
}
