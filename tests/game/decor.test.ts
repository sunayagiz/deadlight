import { describe, it, expect } from 'vitest';
import { PROP_KEY, ROOMS, propFit, scatterDecals } from '../../src/game/decor';
import { buildMap } from '../../src/sim/map';

describe('room decor', () => {
  const map = buildMap();
  const keep = [map.playerStart, ...map.interactables, ...map.spawnZones];

  it('every room lies inside the map', () => {
    for (const r of ROOMS) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(map.width);
      expect(r.y + r.h).toBeLessThanOrEqual(map.height);
    }
  });

  it('decals land on open floor, clear of spawns/buyables, and the same every run', () => {
    const a = scatterDecals(map.walls, keep);
    const b = scatterDecals(map.walls, keep);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(80);
    for (const d of a) {
      const inWall = map.walls.some((w) => d.x > w.x && d.x < w.x + w.w && d.y > w.y && d.y < w.y + w.h);
      expect(inWall).toBe(false);
      for (const k of keep) expect(Math.hypot(k.x - d.x, k.y - d.y)).toBeGreaterThan(90);
    }
  });

  it('every cover block has a prop', () => {
    expect(map.clutter.length).toBeGreaterThan(20);
    for (const c of map.clutter) {
      if (c.kind === 'machine') {
        // #35: a perk machine block is drawn from the machine that stands on it
        const m = map.interactables.find((it) => it.kind === 'perkmachine' && it.x === c.x + c.w / 2 && it.y === c.y + c.h / 2);
        expect(m?.perk, `machine block at ${c.x},${c.y}`).toBeTruthy();
      } else if (c.kind === 'workbench') {
        // #35: the quest workbench is drawn by the quest renderer, over its own interactable
        expect(map.interactables.some((it) => it.kind === 'bench' && it.x === c.x + c.w / 2 && it.y === c.y + c.h / 2)).toBe(true);
      } else expect(PROP_KEY[c.kind]).toBeTruthy();
    }
  });

  it('props cover their block without overhanging by more than 25%', () => {
    // wide car art on a tall block → quarter turn
    const f = propFit({ x: 0, y: 0, w: 120, h: 180 }, 400, 187);
    expect(f.rot).toBeCloseTo(Math.PI / 2);
    expect(f.w).toBeLessThanOrEqual(180 * 1.25 + 1e-6);
    expect(f.h).toBeLessThanOrEqual(120 * 1.25 + 1e-6);
    const g = propFit({ x: 0, y: 0, w: 120, h: 120 }, 268, 280);
    expect(g.rot).toBe(0);
    expect(Math.min(g.w, g.h)).toBeGreaterThan(110);
  });
});
