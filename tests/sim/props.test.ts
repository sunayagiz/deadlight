import { describe, it, expect } from 'vitest';
import { BARREL_BLAST_RADIUS, CRATE_HP, SIM_DT } from '../../src/config';
import { updateCombat } from '../../src/sim/combat';
import { spawnEnemy } from '../../src/sim/enemies';
import { computeFlowField, pathDistance } from '../../src/sim/flowfield';
import { buildMap, mapSolids } from '../../src/sim/map';
import { propRect } from '../../src/sim/props';
import { createGameState } from '../../src/sim/state';
import type { BulletState, GameState } from '../../src/sim/types';

const bullet = (s: GameState, x: number, y: number, damage: number, owner = 0, vx = 600): BulletState => ({
  id: s.nextBulletId++,
  pos: { x, y },
  vel: { x: vx, y: 0 },
  ttl: 1,
  damage,
  splashRadius: 0,
  splashDamage: 0,
  hostile: false,
  owner,
  lag: 0,
});

function room(props: { kind: 'crate' | 'barrel'; x: number; y: number }[]): GameState {
  return createGameState([], [{ x: 0, y: 0 }], [], { x: 100, y: 100 }, { width: 3000, height: 3000 }, 1, undefined, [], 'endless', undefined, props);
}

describe('breakable props', () => {
  it('a standing prop is solid; a broken one is not', () => {
    const s = room([{ kind: 'crate', x: 800, y: 800 }]);
    const r = propRect(s.props[0]);
    expect(mapSolids(s)).toContainEqual(r);
    s.props[0].hp = 0;
    expect(mapSolids(s)).not.toContainEqual(r);
  });

  it('bullets that stop in a crate break it: cash + (likely) supplies spill out', () => {
    const s = room([{ kind: 'crate', x: 800, y: 800 }]);
    const cash = s.cash;
    s.bullets.push(bullet(s, 800, 800, CRATE_HP + 1));
    updateCombat(s, SIM_DT, () => 0.01); // low roll → the loot roll succeeds
    expect(s.props[0].hp).toBe(0);
    expect(s.cash).toBeGreaterThan(cash);
    expect(s.loot.length).toBe(1);
    expect(s.players[0].stats?.props).toBe(1);
  });

  it('a barrel blast kills nearby zombies, credits the shooter and sets off the barrel next to it', () => {
    const s = room([
      { kind: 'barrel', x: 800, y: 800 },
      { kind: 'barrel', x: 900, y: 800 }, // within the first one's blast → chain
      { kind: 'barrel', x: 800 + BARREL_BLAST_RADIUS * 3, y: 800 }, // far away → untouched
    ]);
    const z = spawnEnemy(s, 'shambler', { x: 1000, y: 820 }); // only inside the SECOND barrel's blast
    s.bullets.push(bullet(s, 800, 800, 999));
    updateCombat(s, SIM_DT, () => 0.99);
    expect(s.props[0].hp).toBe(0);
    expect(s.props[1].hp).toBe(0); // chain reaction
    expect(s.props[2].hp).toBeGreaterThan(0);
    expect(s.enemies.includes(z)).toBe(false);
    expect(s.players[0].stats?.kills).toBe(1); // the chain's kill is the shooter's
  });

  it('a blast shoves enemies outward (lighter bodies further)', () => {
    const s = room([{ kind: 'barrel', x: 800, y: 800 }]);
    const tank = spawnEnemy(s, 'brute', { x: 860, y: 800 });
    tank.hp = 1e6;
    const runner = spawnEnemy(s, 'runner', { x: 740, y: 800 });
    runner.hp = 1e6;
    s.bullets.push(bullet(s, 800, 800, 999));
    updateCombat(s, SIM_DT, () => 0.99);
    expect(tank.pos.x).toBeGreaterThan(860);
    expect(runner.pos.x).toBeLessThan(740);
    expect(740 - runner.pos.x).toBeGreaterThan(tank.pos.x - 860);
  });

  it('kills are credited to the player who landed the last hit', () => {
    const s = createGameState([], [{ x: 0, y: 0 }], [], { x: 100, y: 100 }, { width: 3000, height: 3000 }, 2);
    const z = spawnEnemy(s, 'shambler', { x: 600, y: 600 });
    z.hp = 5;
    s.bullets.push(bullet(s, 600, 600, 50, 1));
    updateCombat(s, SIM_DT, () => 0.99);
    expect(s.players[1].stats?.kills).toBe(1);
    expect(s.players[0].stats?.kills ?? 0).toBe(0);
    expect(s.players[1].stats?.dealt).toBeGreaterThan(0);
  });
});

describe('prop placement on the real map', () => {
  const map = buildMap();
  const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }, pad = 0) =>
    x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

  it('every prop stands on open floor, clear of doors, spawns, buyables and the start', () => {
    expect(map.props.length).toBeGreaterThan(20);
    for (const p of map.props) {
      const r = propRect(p);
      for (const w of map.walls) {
        const hit = r.x < w.x + w.w && r.x + r.w > w.x && r.y < w.y + w.h && r.y + r.h > w.y;
        expect(hit, `${p.kind} at ${p.x},${p.y} overlaps a wall`).toBe(false);
      }
      for (const d of map.doors) expect(inside(p.x, p.y, d, 150), `${p.kind} at ${p.x},${p.y} blocks a door`).toBe(false);
      const keep = [...map.spawnZones, ...map.interactables, map.playerStart, map.extractionPoint, map.generatorPoint];
      for (const k of keep) expect(Math.hypot(k.x - p.x, k.y - p.y), `${p.kind} at ${p.x},${p.y} is too close to ${k.x},${k.y}`).toBeGreaterThan(110);
    }
  });

  it('with every prop standing and every door open, all spawns still reach the start', () => {
    const s = createGameState(map.walls, map.spawnZones, map.doors, map.playerStart, { width: map.width, height: map.height }, 1, map.extractionPoint, map.interactables, 'endless', map.generatorPoint, map.props);
    for (const d of s.doors) d.open = true;
    const field = computeFlowField(s.mapW, s.mapH, mapSolids(s), [map.playerStart]);
    for (const z of map.spawnZones) expect(pathDistance(field, z.x, z.y), `spawn ${z.x},${z.y}`).toBeLessThan(Infinity);
    for (const it of map.interactables) expect(pathDistance(field, it.x, it.y), `${it.label}`).toBeLessThan(Infinity);
  });
});
