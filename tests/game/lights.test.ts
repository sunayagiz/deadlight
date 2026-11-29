import { describe, it, expect } from 'vitest';
import { flickerAt, hordeFlicker, lightOn, rectNear, shadowQuads, worldLights } from '../../src/game/lights';
import { buildMap } from '../../src/sim/map';

const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }): boolean =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

describe('world lights', () => {
  const map = buildMap();
  const lights = worldLights();

  it('every lamp sits on open floor inside the map (never inside rock or clutter)', () => {
    for (const l of lights) {
      expect(l.x).toBeGreaterThan(0);
      expect(l.y).toBeGreaterThan(0);
      expect(l.x).toBeLessThan(map.width);
      expect(l.y).toBeLessThan(map.height);
      // a burn barrel holds its own fire; every other lamp hangs over open floor
      const barrel = map.clutter.find((c) => c.kind === 'firebarrel' && inside(l.x, l.y, c));
      const hit = map.walls.find((w) => inside(l.x, l.y, w));
      if (!barrel) expect(hit, `light at ${l.x},${l.y} is inside a wall`).toBeUndefined();
    }
  });

  it('the power switch changes which lamps burn', () => {
    const off = lights.filter((l) => lightOn(l, false)).length;
    const on = lights.filter((l) => lightOn(l, true)).length;
    expect(off).toBeGreaterThan(8); // the dark building is never pitch-black
    expect(on).toBeGreaterThan(off); // power floods it
    expect(lights.filter((l) => l.when === 'always').every((l) => lightOn(l, false) && lightOn(l, true))).toBe(true);
  });

  it('flicker stays in a sane brightness band', () => {
    for (const k of ['none', 'tube', 'fire', 'pulse'] as const)
      for (let t = 0; t < 10; t += 0.07) {
        const f = flickerAt(k, t, 1.3);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1.0001);
      }
  });
});

describe('shadow quads', () => {
  const r = { x: 100, y: 100, w: 50, h: 50 };

  it('a light straight west of a rect shadows only from its west face', () => {
    const q = shadowQuads(r, 0, 125, 500);
    expect(q).toHaveLength(1);
    const [ax, ay, bx, by, cx, , dx] = q[0];
    expect([ax, ay, bx, by]).toEqual([100, 100, 100, 150]);
    expect(cx).toBeGreaterThan(500); // extruded away from the light
    expect(dx).toBeGreaterThan(500);
  });

  it('a diagonal light casts from both faces it can see (rect body stays dark)', () => {
    expect(shadowQuads(r, 0, 0, 500)).toHaveLength(2);
  });

  it("a low object's shadow starts BEHIND it (its top stays lit)", () => {
    // light straight north: the back faces are west, east and south
    const q = shadowQuads(r, 125, 0, 500, 'behind');
    expect(q).toHaveLength(3);
    // no quad touches the lit north face (y = 100 along its whole length)
    for (const s of q) expect(s[1] === 100 && s[3] === 100).toBe(false);
  });

  it('a light inside the rect casts nothing', () => {
    expect(shadowQuads(r, 120, 120, 500)).toHaveLength(0);
  });

  it('rectNear culls rects outside the reach box', () => {
    expect(rectNear(r, 0, 0, 90)).toBe(false);
    expect(rectNear(r, 0, 0, 120)).toBe(true);
  });
});

describe('grazing shadows', () => {
  it('a light hugging a long wall still shadows the area straight behind it', () => {
    // wall face at x=1320 from y=240..1200; light 20 px west of it at mid-height
    const wall = { x: 1320, y: 240, w: 400, h: 960 };
    const [q] = shadowQuads(wall, 1300, 800, 20000);
    // point-in-polygon: (1600, 800) — right behind the wall — must be inside the shadow
    const pts = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]];
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > 800 !== yj > 800 && 1600 < ((xj - xi) * (800 - yi)) / (yj - yi) + xi) inside = !inside;
    }
    expect(inside).toBe(true);
  });
});

describe('photosensitive-safe flicker', () => {
  it('no lamp ever jumps in brightness between frames (no strobe)', () => {
    for (const k of ['tube', 'fire', 'pulse'] as const)
      for (let t = 0; t < 30; t += 1 / 60) {
        const d = Math.abs(flickerAt(k, t + 1 / 60, 0.7) - flickerAt(k, t, 0.7));
        expect(d, `${k} at ${t.toFixed(2)}s`).toBeLessThan(0.12);
      }
  });
});

describe('horde flicker (#33)', () => {
  it('dims a lamp with the horde near, never below 55%, and leaves calm lamps alone', () => {
    for (let t = 0; t < 20; t += 0.05) {
      expect(hordeFlicker(0, t, 1)).toBe(1);
      const k = hordeFlicker(1, t, 1);
      expect(k).toBeGreaterThanOrEqual(0.55);
      expect(k).toBeLessThanOrEqual(1);
    }
  });

  it('is photosensitive-safe: no frame-to-frame jump, even at full stress', () => {
    for (let t = 0; t < 30; t += 1 / 60) {
      const d = Math.abs(hordeFlicker(1, t + 1 / 60, 2.2) * flickerAt('tube', t + 1 / 60, 2.2) - hordeFlicker(1, t, 2.2) * flickerAt('tube', t, 2.2));
      expect(d, `at ${t.toFixed(2)}s`).toBeLessThan(0.12);
    }
  });
});

describe('content-pack blinks (#35)', () => {
  it('lure / fuse / boss-tell pulses stay under 3 Hz', async () => {
    const { BLINK_SLOW, BLINK_FAST, TELL_PULSE } = await import('../../src/game/lights');
    for (const w of [BLINK_SLOW, BLINK_FAST, TELL_PULSE]) expect(w / (2 * Math.PI)).toBeLessThan(3);
  });
});
