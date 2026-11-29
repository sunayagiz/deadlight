import { describe, expect, it } from 'vitest';
import { SIM_DT, TX_HOLD, TURRET_TIME, VALVE_TURN, VALVE_WINDOW } from '../../src/config';
import { updateInteractions } from '../../src/sim/cod';
import { canPlaceDeployable, placeDeployables, updateTurrets } from '../../src/sim/deployables';
import { spawnEnemy } from '../../src/sim/enemies';
import { updateExtraction } from '../../src/sim/extraction';
import { computeFlowField, pathDistance } from '../../src/sim/flowfield';
import { buildMap, mapSolids } from '../../src/sim/map';
import { initQuest, questLine, questLure, questTarget, txPartsFound, updateQuest } from '../../src/sim/quest';
import { createGameState, emptyInput } from '../../src/sim/state';
import { applySnapshot, snapshot } from '../../src/net/protocol';
import type { GameState } from '../../src/sim/types';

const map = buildMap();
function run(players = 1): GameState {
  const s = createGameState(map.walls, map.spawnZones, map.doors, map.playerStart, { width: map.width, height: map.height }, players, map.extractionPoint, map.interactables, 'endless', map.generatorPoint, map.props);
  s.quest = initQuest(map.quest!, () => 0.37);
  return s;
}
const tick = (s: GameState, secs: number) => {
  for (let t = 0; t < secs; t += SIM_DT) updateQuest(s, SIM_DT);
};
const stand = (s: GameState, i: number, at: { x: number; y: number }) => (s.players[i].pos = { x: at.x, y: at.y });
const useAt = (s: GameState, at: { x: number; y: number }) => {
  stand(s, 0, { x: at.x + 50, y: at.y });
  updateInteractions(s, [{ ...emptyInput(), use: true }], () => 0.5);
};

describe('THE SIGNAL — the main quest (#35)', () => {
  it('places five parts on distinct candidate spots, seeded', () => {
    const q = initQuest(map.quest!, () => 0.37);
    expect(q.parts).toHaveLength(5);
    expect(new Set(q.parts.map((p) => `${p.x},${p.y}`)).size).toBe(5);
    expect(initQuest(map.quest!, () => 0.37).parts).toEqual(q.parts);
  });

  it('the vault is sealed until the quest opens it, then every room still paths', () => {
    const s = run();
    const door = s.doors[s.quest!.door];
    expect(door.open).toBe(false);
    s.doors.forEach((d, i) => (d.open = i !== s.quest!.door));
    s.wave.index = 50; // no wave ever opens it
    const f0 = computeFlowField(s.mapW, s.mapH, mapSolids(s), [map.playerStart]);
    expect(pathDistance(f0, s.quest!.tx.x, s.quest!.tx.y)).toBe(-1); // unreachable
    door.open = true;
    const f1 = computeFlowField(s.mapW, s.mapH, mapSolids(s), [map.playerStart]);
    expect(pathDistance(f1, s.quest!.tx.x, s.quest!.tx.y)).toBeGreaterThan(0);
  });

  it('runs end to end: power → parts → bench → valves → vault → hold → boss → evac = won', () => {
    const s = run();
    const q = s.quest!;
    tick(s, 0.1);
    expect(q.step).toBe('power');
    s.powerOn = true;
    tick(s, SIM_DT);
    expect(q.step).toBe('parts');
    expect(questTarget(s, s.players[0].pos)).not.toBeNull();
    for (const p of q.parts.filter((p) => ['fuse', 'antenna', 'circuit'].includes(p.kind))) {
      stand(s, 0, p);
      tick(s, SIM_DT);
    }
    expect(txPartsFound(q)).toBe(3);
    expect(q.step).toBe('build');
    useAt(s, q.bench);
    expect(q.step).toBe('valves');
    // one valve alone: the window runs out and both slam shut
    stand(s, 0, q.valves[0]);
    tick(s, VALVE_TURN + 0.1);
    expect(q.valves[0].turn).toBe(1);
    stand(s, 0, { x: q.valves[0].x, y: q.valves[0].y - 400 });
    tick(s, VALVE_WINDOW + 0.2);
    expect(q.valves.every((v) => v.turn === 0)).toBe(true);
    // two survivors, one per valve
    const s2 = run(2);
    Object.assign(s2.quest!, { ...q, valves: q.valves.map((v) => ({ ...v, turn: 0 })), valveT: 0 });
    stand(s2, 0, q.valves[0]);
    stand(s2, 1, q.valves[1]);
    tick(s2, VALVE_TURN + 0.1);
    expect(s2.quest!.step).toBe('vault');
    expect(s2.doors[q.door].open).toBe(true);
    stand(s2, 0, s2.quest!.tx);
    tick(s2, SIM_DT);
    expect(s2.quest!.step).toBe('defend');
    expect(s2.objective).not.toBeNull();
    expect(questLure(s2)).toEqual(s2.quest!.tx);
    // the transmitter going down resets the hold
    tick(s2, 10);
    s2.objective!.hp = 0;
    tick(s2, SIM_DT);
    expect(s2.quest!.hold).toBeLessThan(1);
    tick(s2, TX_HOLD + 0.2);
    expect(s2.quest!.step).toBe('boss');
    const boss = s2.enemies.find((e) => e.id === s2.quest!.bossId)!;
    expect(boss.type).toBe('warden');
    s2.enemies = [];
    tick(s2, SIM_DT);
    expect(s2.quest!.step).toBe('evac');
    stand(s2, 0, s2.extraction!);
    for (let t = 0; t < 15; t += SIM_DT) updateExtraction(s2, SIM_DT);
    expect(s2.won).toBe(true);
    expect(s2.quest!.step).toBe('done');
    expect(questLine(s2)).toContain('complete');
  });

  it('the tripod + barrel build a sentry turret that fires for a while, then folds', () => {
    const s = run();
    const q = s.quest!;
    s.powerOn = true;
    tick(s, SIM_DT);
    for (const p of q.parts.filter((p) => p.kind === 'tripod' || p.kind === 'barrel')) {
      stand(s, 0, p);
      tick(s, SIM_DT);
    }
    useAt(s, q.bench);
    expect(q.turretKits).toBe(1);
    stand(s, 0, map.playerStart); // out in the open lobby
    const at = { x: s.players[0].pos.x + 90, y: s.players[0].pos.y };
    expect(canPlaceDeployable(s, s.players[0], at.x, at.y, 'turret')).toBe(true);
    placeDeployables(s, [{ ...emptyInput(), place: { ...at, kind: 'turret' } }]);
    expect(s.deployables.some((d) => d.kind === 'turret')).toBe(true);
    expect(q.turretKits).toBe(0);
    spawnEnemy(s, 'shambler', { x: at.x - 260, y: at.y });
    for (let i = 0; i < 30; i++) updateTurrets(s, SIM_DT);
    expect(s.bullets.length).toBeGreaterThan(0);
    for (let t = 0; t < TURRET_TIME + 1; t += 0.5) updateTurrets(s, 0.5);
    expect(s.deployables.some((d) => d.kind === 'turret')).toBe(false);
  });

  it('travels to guests', () => {
    const s = run();
    s.powerOn = true;
    tick(s, SIM_DT);
    const g = createGameState(map.walls, map.spawnZones, map.doors, map.playerStart, { width: map.width, height: map.height }, 4);
    applySnapshot(g, JSON.parse(JSON.stringify(snapshot(s))));
    expect(g.quest?.step).toBe('parts');
    expect(g.quest?.parts).toHaveLength(5);
  });
});
