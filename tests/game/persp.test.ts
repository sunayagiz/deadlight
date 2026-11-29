import { describe, expect, it } from 'vitest';
import { boundaryEdges, castShadow, faceVisible, flashOn, pointOn, rise, Rgb, SolidGrid, sliceCount, WALL_RISE, type Flash } from '../../src/game/persp';
import { buildMap, MAP_IDS } from '../../src/sim/map';
import { worldLights } from '../../src/game/lights';
import { PROP_RISE } from '../../src/game/decor';

const C = 60;

describe('2.5D perspective (#43)', () => {
  it('a top leans away from the view centre, more the further out it is; the centre itself stays put', () => {
    expect(rise(100, 100, 100, 100, WALL_RISE)).toEqual({ x: 100, y: 100 });
    const near = rise(160, 100, 100, 100, WALL_RISE);
    const far = rise(600, 100, 100, 100, WALL_RISE);
    expect(near.x).toBeGreaterThan(160);
    expect(far.x - 600).toBeGreaterThan(near.x - 160);
    expect(rise(600, 100, 100, 100, WALL_RISE, 0.5).x - 600).toBeCloseTo((far.x - 600) / 2, 5);
    // pointing left of the centre leans left
    expect(rise(-200, 100, 100, 100, WALL_RISE).x).toBeLessThan(-200);
  });

  it('finds every solid/open boundary piece, normals pointing into the open cell', () => {
    // a single pillar cell in the middle of a 3×3 open room
    const g = new SolidGrid(3, 3, C);
    g.stamp({ x: C, y: C, w: C, h: C }, 1);
    const es = boundaryEdges(g);
    expect(es).toHaveLength(4);
    for (const e of es) {
      const mx = (e.x0 + e.x1) / 2 + e.nx * 5;
      const my = (e.y0 + e.y1) / 2 + e.ny * 5;
      expect(g.solidAtPx(mx, my)).toBe(false); // one step along the normal is open floor
      expect(g.solidAtPx(mx - e.nx * 10, my - e.ny * 10)).toBe(true); // one step back is the pillar
    }
  });

  it('only the faces turned toward the view centre are drawn', () => {
    const g = new SolidGrid(3, 3, C);
    g.stamp({ x: C, y: C, w: C, h: C }, 1);
    const es = boundaryEdges(g);
    // camera above-left of the pillar: its north and west faces show, not the others
    const shown = es.filter((e) => faceVisible(e, 10, 10)).map((e) => `${e.nx},${e.ny}`).sort();
    expect(shown).toEqual(['-1,0', '0,-1']);
  });

  it('neighbouring pieces of one wall run on a continuous texture coordinate', () => {
    const g = new SolidGrid(6, 3, C);
    g.stamp({ x: 0, y: C, w: 6 * C, h: C }, 1); // a long wall, open above and below
    const north = boundaryEdges(g).filter((e) => e.ny === -1).sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < north.length; i++) {
      expect(north[i].x0).toBe(north[i - 1].x1);
      expect(north[i].u).toBe(north[i - 1].u + 1);
    }
  });

  it('the grid line of sight stops at rock', () => {
    const g = new SolidGrid(5, 1, C);
    g.stamp({ x: 2 * C, y: 0, w: C, h: C }, 1);
    expect(g.los(30, 30, 90, 30)).toBe(true);
    expect(g.los(30, 30, 4 * C + 30, 30)).toBe(false);
    g.stamp({ x: 2 * C, y: 0, w: C, h: C }, 0); // the door opens
    expect(g.los(30, 30, 4 * C + 30, 30)).toBe(true);
  });

  it('a flashlight lights the face it points at, not the one it is behind or turned away from', () => {
    const f: Flash = { x: 0, y: 0, ang: 0, len: 400, half: 0.7, halo: 80, color: 0xffffff };
    expect(flashOn(f, 200, 0, -1, 0)).toBeGreaterThan(0.5); // a wall ahead, its face toward us
    expect(flashOn(f, 200, 0, 1, 0)).toBe(0); // the back of that wall
    expect(flashOn(f, -200, 0, 1, 0)).toBe(0); // a wall behind us (outside the cone and the halo)
    expect(flashOn(f, 120, 0, -1, 0)).toBeGreaterThan(flashOn(f, 330, 0, -1, 0)); // falls off with distance
    expect(flashOn({ ...f, ang: null }, 40, 0, -1, 0)).toBeGreaterThan(0); // downed: the halo still glows
    expect(pointOn({ x: 0, y: 0, r: 200, power: 1, color: 0 }, 100, 0, -1, 0)).toBeGreaterThan(0);
    expect(pointOn({ x: 0, y: 0, r: 200, power: 1, color: 0 }, 300, 0, -1, 0)).toBe(0);
  });

  it('light colours add up and clamp', () => {
    const c = new Rgb().set(0.5, 0xffffff).add(0.8, 0xff0000);
    expect(c.hex()).toBe(0xff8080);
    expect(new Rgb().set(0.2, 0xffffff).hex(0.5)).toBe(0x1a1a1a);
  });

  it('a character’s shadow falls away from the light on it; its own light casts none', () => {
    const s = castShadow(200, 0, 13, [{ x: 0, y: 0, reach: 400, power: 1, ang: 0, half: 0.7 }]);
    expect(s).not.toBeNull();
    expect(Math.abs(s!.ang)).toBeLessThan(1e-9); // straight away from the light
    const far = castShadow(350, 0, 13, [{ x: 0, y: 0, reach: 400, power: 1, ang: 0, half: 0.7 }])!;
    expect(far.len).toBeGreaterThan(s!.len); // longer further out
    expect(castShadow(5, 0, 13, [{ x: 0, y: 0, reach: 400, power: 1, ang: 0 }])).toBeNull(); // the holder
    expect(castShadow(0, 200, 13, [{ x: 0, y: 0, reach: 400, power: 1, ang: 0, half: 0.7 }])).toBeNull(); // outside the cone
  });

  it('props stack enough slices to look solid, never an unbounded number', () => {
    expect(sliceCount(0)).toBe(0);
    expect(sliceCount(10)).toBeGreaterThan(2);
    expect(sliceCount(10_000)).toBe(14);
    for (const h of Object.values(PROP_RISE)) expect(h).toBeGreaterThan(0), expect(h).toBeLessThan(1);
  });

  it('both maps: every lamp sits in open floor, and the walls have faces to stand up', () => {
    for (const id of MAP_IDS) {
      const m = buildMap(id);
      const rock = m.walls.filter((w) => !m.clutter.some((c) => c.x === w.x && c.y === w.y && c.w === w.w && c.h === w.h));
      const g = SolidGrid.fromRects(rock, Math.ceil(m.width / C), Math.ceil(m.height / C), C);
      expect(boundaryEdges(g).length).toBeGreaterThan(300);
      for (const l of worldLights(id)) if (l.flicker !== 'fire') expect(g.solidAtPx(l.x, l.y), `${id} lamp ${l.x},${l.y}`).toBe(false);
    }
  });
});
