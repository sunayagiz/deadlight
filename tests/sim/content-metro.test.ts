import { describe, expect, it } from 'vitest';
import { computeFlowField, pathDistance } from '../../src/sim/flowfield';
import { MAP_IDS, buildMap, mapSolids } from '../../src/sim/map';
import { propRect } from '../../src/sim/props';
import { createGameState } from '../../src/sim/state';
import { ROOM_REVERB, ROOM_SURFACE } from '../../src/game/audiomix';
import { PROP_KEY, roomsFor } from '../../src/game/decor';
import { worldLights } from '../../src/game/lights';

describe('BLACKWATER METRO (#35)', () => {
  const map = buildMap('metro');

  it('is its own map with the same footprint and every system the Facility has', () => {
    expect(map.id).toBe('metro');
    expect(map.width).toBe(buildMap('facility').width);
    const kinds = new Set(map.interactables.map((i) => i.kind));
    for (const k of ['mysterybox', 'wallbuy', 'power', 'packapunch', 'perkmachine']) expect(kinds.has(k as never), k).toBe(true);
    expect(map.interactables.filter((i) => i.kind === 'perkmachine')).toHaveLength(6);
    expect(map.quest?.kind).toBe('lasttrain'); // #45 the metro has its own main quest
    expect(map.props.length).toBeGreaterThan(20);
    for (const c of map.clutter) if (c.kind !== 'machine' && c.kind !== 'workbench') expect(PROP_KEY[c.kind], c.kind).toBeTruthy(); // (the quest renderer draws the bench)
  });

  it('every prop stands on open floor, clear of doors, spawns, buyables and the start', () => {
    const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }, pad = 0) =>
      x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
    for (const p of map.props) {
      const r = propRect(p);
      for (const w of map.walls) {
        const hit = r.x < w.x + w.w && r.x + r.w > w.x && r.y < w.y + w.h && r.y + r.h > w.y;
        expect(hit, `${p.kind} at ${p.x},${p.y} overlaps a wall`).toBe(false);
      }
      for (const d of map.doors) expect(inside(p.x, p.y, d, 150), `${p.kind} at ${p.x},${p.y} blocks a door`).toBe(false);
      const keep = [...map.spawnZones, ...map.interactables, map.playerStart, map.extractionPoint, map.generatorPoint];
      for (const k of keep) expect(Math.hypot(k.x - p.x, k.y - p.y), `${p.kind} at ${p.x},${p.y} too close to ${k.x},${k.y}`).toBeGreaterThan(110);
    }
  });

  it('nothing important sits inside rock; with every door open, everything reaches the start', () => {
    const solidAt = (x: number, y: number) => map.walls.some((w) => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h);
    for (const z of map.spawnZones) expect(solidAt(z.x, z.y), `spawn ${z.x},${z.y}`).toBe(false);
    for (const it of map.interactables) if (it.kind !== 'perkmachine' && it.kind !== 'bench') expect(solidAt(it.x, it.y), it.label).toBe(false); // (machines + the bench are solid blocks)
    expect(solidAt(map.playerStart.x, map.playerStart.y)).toBe(false);
    const s = createGameState(map.walls, map.spawnZones, map.doors, map.playerStart, { width: map.width, height: map.height }, 1, map.extractionPoint, map.interactables, 'endless', map.generatorPoint, map.props);
    for (const d of s.doors) d.open = true;
    const field = computeFlowField(s.mapW, s.mapH, mapSolids(s), [map.playerStart]);
    for (const z of map.spawnZones) expect(pathDistance(field, z.x, z.y), `spawn ${z.x},${z.y}`).toBeGreaterThan(0);
    for (const it of map.interactables) {
      // a perk machine / the bench is a solid block: check the floor right next to it
      const y = it.kind === 'perkmachine' || it.kind === 'bench' ? it.y + 60 : it.y;
      expect(pathDistance(field, it.x, y), it.label).toBeGreaterThan(0);
    }
    expect(pathDistance(field, map.extractionPoint.x, map.extractionPoint.y)).toBeGreaterThan(0);
  });

  it('only the ticket hall is open on wave 1 (the stairs are pay doors)', () => {
    const s = createGameState(map.walls, map.spawnZones, map.doors, map.playerStart, { width: map.width, height: map.height }, 1);
    const field = computeFlowField(s.mapW, s.mapH, mapSolids(s), [map.playerStart]);
    const w1 = map.spawnZones.filter((z) => (z.minWave ?? 0) <= 1);
    for (const z of w1) expect(pathDistance(field, z.x, z.y)).toBeGreaterThan(0);
    const later = map.spawnZones.filter((z) => (z.minWave ?? 0) > 1);
    for (const z of later) expect(pathDistance(field, z.x, z.y), `spawn ${z.x},${z.y}`).toBe(-1);
  });

  it('every room has a floor, a reverb, a surface; the map has lamps', () => {
    for (const id of MAP_IDS) for (const r of roomsFor(id)) {
      expect(ROOM_REVERB[r.name], `${id}:${r.name}`).toBeDefined();
      expect(ROOM_SURFACE[r.name], `${id}:${r.name}`).toBeDefined();
    }
    expect(worldLights('metro').length).toBeGreaterThan(30);
    expect(worldLights('metro').some((l) => l.when === 'power')).toBe(true);
  });

  it('no lamp hangs inside rock or cover (a buried lamp bakes to pure shadow)', () => {
    for (const id of MAP_IDS) {
      const m = buildMap(id);
      for (const l of worldLights(id)) {
        if (l.flicker === 'fire') continue; // a burn barrel's fire IS the barrel
        const hit = m.walls.find((w) => l.x > w.x && l.x < w.x + w.w && l.y > w.y && l.y < w.y + w.h);
        expect(hit, `${id} lamp ${(l.x - 30) / 60},${(l.y - 30) / 60}`).toBeUndefined();
      }
    }
  });

  it('with the power on, every stretch of the platforms and the track bed has a lamp within reach', () => {
    const m = buildMap('metro');
    const lamps = worldLights('metro').filter((l) => l.when !== 'nopower');
    for (const row of [29, 36, 43]) {
      for (let cx = 6; cx <= 138; cx += 3) {
        const x = cx * 60 + 30;
        const y = row * 60 + 30;
        if (m.walls.some((w) => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h)) continue; // a pillar / a train
        const lit = lamps.some((l) => (l.x - x) ** 2 + (l.y - y) ** 2 < (l.r * 0.8) ** 2);
        expect(lit, `dark at ${cx},${row}`).toBe(true);
      }
    }
  });
});
