import { describe, expect, it } from 'vitest';
import { SIM_DT, TRAIN_EVERY, TRAIN_FIRST, TRAIN_FROM_WAVE, TRAIN_WARN } from '../../src/config';
import { computeFlowField, pathDistance } from '../../src/sim/flowfield';
import { buildMap, mapSolids } from '../../src/sim/map';
import { createGameState } from '../../src/sim/state';
import { spawnEnemy } from '../../src/sim/enemies';
import { updateTrain, trainRect } from '../../src/sim/train';
import { initQuest, MAIN_PARTS, questLine } from '../../src/sim/quest';
import type { GameState } from '../../src/sim/types';

const metro = (): GameState => {
  const m = buildMap('metro');
  const s = createGameState(m.walls, m.spawnZones, m.doors, m.playerStart, { width: m.width, height: m.height }, 2, m.extractionPoint, m.interactables, 'endless', m.generatorPoint, m.props);
  s.track = m.track!;
  return s;
};
const run = (s: GameState, secs: number) => {
  for (let t = 0; t < secs; t += SIM_DT) updateTrain(s, SIM_DT);
};
const lineY = (s: GameState) => (s.track!.y0 + s.track!.y1) / 2;

describe('the metro train (#45)', () => {
  it('the live line is clear: no parked car, prop or cover sits on it', () => {
    const m = buildMap('metro');
    const t = m.track!;
    for (const c of m.clutter) expect(c.y + c.h <= t.y0 || c.y >= t.y1, `${c.kind} at ${c.x},${c.y}`).toBe(true);
    for (const p of m.props) expect(p.y < t.y0 - 20 || p.y > t.y1 + 20, `${p.kind} at ${p.x},${p.y}`).toBe(true);
  });

  it('runs only from wave 3: horn first, then the pass, then the next one later', () => {
    const s = metro();
    s.wave.index = TRAIN_FROM_WAVE - 1;
    run(s, 200);
    expect(s.train ?? null).toBeNull();
    s.wave.index = TRAIN_FROM_WAVE;
    run(s, TRAIN_FIRST - 1);
    expect(s.train!.phase).toBe('idle');
    run(s, 1.5);
    expect(s.train!.phase).toBe('warn');
    expect(s.notice).toContain('TRAIN');
    run(s, TRAIN_WARN);
    expect(s.train!.phase).toBe('pass');
    run(s, 12);
    expect(s.train!.phase).toBe('idle');
    expect(s.train!.t).toBeGreaterThan(TRAIN_EVERY - 13);
    expect(s.train!.n).toBe(1);
  });

  it('wipes the horde off the line, staggers a boss, downs a survivor who stayed — and spares the platform', () => {
    const s = metro();
    s.wave.index = TRAIN_FROM_WAVE;
    run(s, TRAIN_FIRST + TRAIN_WARN + 0.2); // the train has just come out of the west tunnel
    expect(s.train!.phase).toBe('pass');
    const y = lineY(s);
    const z = spawnEnemy(s, 'shambler', { x: 3000, y });
    const safe = spawnEnemy(s, 'shambler', { x: 3000, y: s.track!.y0 - 120 }); // on the platform edge
    const boss = spawnEnemy(s, 'butcher', { x: 3400, y });
    const bossHp = boss.hp;
    const [stayed, smart] = s.players;
    stayed.pos = { x: 3200, y };
    smart.pos = { x: 3200, y: s.track!.y1 + 200 };
    run(s, 4);
    expect(z.hp).toBeLessThanOrEqual(0);
    expect(safe.hp).toBeGreaterThan(0);
    expect(boss.hp).toBeGreaterThan(0);
    expect(boss.hp).toBeLessThan(bossHp * 0.7);
    expect(stayed.downed).toBe(true);
    expect(stayed.downedBy).toBe('train');
    expect(smart.downed).toBe(false);
  });

  it('alternates direction and its footprint trails behind the front', () => {
    const s = metro();
    s.wave.index = TRAIN_FROM_WAVE;
    run(s, TRAIN_FIRST + TRAIN_WARN + 1);
    const a = trainRect(s.train!, s.track!);
    expect(s.train!.dir).toBe(1);
    expect(a.x + a.w).toBeCloseTo(s.train!.x, 5);
    run(s, 12 + TRAIN_EVERY + TRAIN_WARN + 0.5);
    expect(s.train!.dir).toBe(-1);
  });
});

describe('LAST TRAIN (#45)', () => {
  it('uses the coupling parts and speaks its own lines', () => {
    const m = buildMap('metro');
    const q = initQuest(m.quest!, () => 0.4);
    expect(q.kind).toBe('lasttrain');
    for (const k of MAIN_PARTS.lasttrain) expect(q.parts.some((p) => p.kind === k)).toBe(true);
    const s = metro();
    s.quest = q;
    expect(questLine(s)).toMatch(/^LAST TRAIN · /);
    expect(q.evac).toBeTruthy();
  });

  it('every quest spot, both levers, the bench and the rescue car are reachable once the siding opens', () => {
    const m = buildMap('metro');
    const s = metro();
    for (const d of s.doors) d.open = true;
    const field = computeFlowField(s.mapW, s.mapH, mapSolids(s), [m.playerStart]);
    const q = m.quest!;
    for (const p of [...q.spots, ...q.valves, q.tx, q.evac!]) expect(pathDistance(field, p.x, p.y), `${p.x},${p.y}`).toBeGreaterThan(0);
    expect(pathDistance(field, q.bench.x, q.bench.y + 60)).toBeGreaterThan(0);
    // and the siding is shut until then (its door is quest-locked)
    const shut = metro();
    const f2 = computeFlowField(shut.mapW, shut.mapH, mapSolids(shut), [m.playerStart]);
    for (const d of shut.doors) d.open = true;
    shut.doors[q.door].open = false;
    const f3 = computeFlowField(shut.mapW, shut.mapH, mapSolids(shut), [m.playerStart]);
    expect(pathDistance(f3, q.tx.x, q.tx.y)).toBe(-1);
    void f2;
  });
});
