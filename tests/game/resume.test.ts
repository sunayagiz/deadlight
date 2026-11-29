import { beforeEach, describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/config';
import { buildMap } from '../../src/sim/map';
import { createGameState, emptyInput } from '../../src/sim/state';
import { stepSim } from '../../src/sim/step';
import { hashSeed, mulberry32 } from '../../src/sim/rng';
import { clearRun, loadRun, reviveState, saveRun, SAVE_VERSION } from '../../src/game/resume';
import { RunTracker } from '../../src/game/progress/tracker';
import type { GameState, MapId } from '../../src/sim/types';

const fresh = (id: MapId): GameState => {
  const m = buildMap(id);
  return createGameState(m.walls, m.spawnZones, m.doors, m.playerStart, { width: m.width, height: m.height }, 1, m.extractionPoint, m.interactables, 'endless', m.generatorPoint, m.props, 'normal');
};

/** A scripted player: runs about, fires, opens what it can. */
const input = (f: number) => ({ ...emptyInput(), moveX: Math.sin(f / 50), moveY: Math.cos(f / 70), fire: f % 40 < 25, aimWorldX: 4000 + 300 * Math.sin(f / 30), aimWorldY: 1900, use: f % 300 === 0 });

describe('resume: a saved run plays on exactly as if it never stopped (#45)', () => {
  for (const id of ['facility', 'metro'] as MapId[]) {
    it(`${id}: state → JSON → state is lossless for the sim`, () => {
      const a = fresh(id);
      const b = fresh(id);
      const ra = mulberry32(hashSeed('resume-test'));
      const rb = mulberry32(hashSeed('resume-test'));
      a.powerOn = b.powerOn = true;
      for (let f = 0; f < 900; f++) {
        stepSim(a, [input(f)], SIM_DT, ra);
        stepSim(b, [input(f)], SIM_DT, rb);
      }
      // b goes through a save + a cold start; a just keeps going
      const restored = reviveState(JSON.parse(JSON.stringify(b)) as GameState);
      expect(restored.player).toBe(restored.players[0]);
      for (let f = 900; f < 2400; f++) {
        stepSim(a, [input(f)], SIM_DT, ra);
        stepSim(restored, [input(f)], SIM_DT, rb);
      }
      expect(JSON.stringify(restored)).toBe(JSON.stringify(a));
      expect(a.time).toBeGreaterThan(30);
    });
  }
});

describe('the resume save slot (#45)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
  });

  it('saves, loads, clears', () => {
    const s = fresh('facility');
    expect(saveRun({ map: 'facility', mode: 'endless', difficulty: 'hard', wave: 7, elapsed: 431, chainBest: 9, state: s })).toBe(true);
    const r = loadRun()!;
    expect(r.v).toBe(SAVE_VERSION);
    expect(r.wave).toBe(7);
    expect(r.difficulty).toBe('hard');
    expect(r.state.players).toHaveLength(1);
    clearRun();
    expect(loadRun()).toBeNull();
  });

  it('ignores a save from an older build or a broken one', () => {
    store.set('deadlight.resume.v1', JSON.stringify({ v: SAVE_VERSION - 1, state: {} }));
    expect(loadRun()).toBeNull();
    store.set('deadlight.resume.v1', '{broken');
    expect(loadRun()).toBeNull();
  });

  it('a whole run fits comfortably in browser storage', () => {
    const s = fresh('metro');
    for (let f = 0; f < 600; f++) stepSim(s, [input(f)], SIM_DT);
    expect(JSON.stringify(s).length).toBeLessThan(1_500_000);
  });
});

describe('the run tracker survives a resume (#45)', () => {
  it('keeps boss kills, twists and the build records', () => {
    const s = fresh('facility');
    const t = new RunTracker();
    s.enemies.push({ id: 900, type: 'butcher', boss: {} } as unknown as GameState['enemies'][number]);
    t.observe(s, 0);
    s.enemies.length = 0;
    t.observe(s, 0); // the boss went down
    const copy = new RunTracker();
    copy.restore(JSON.parse(JSON.stringify(t.save())));
    expect(copy.facts(s, 0, 0, 0).bossKills).toEqual({ butcher: 1 });
  });
});
