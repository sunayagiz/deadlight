import { beforeEach, describe, expect, it } from 'vitest';
import { nextWatch, watchTarget } from '../../src/game/spectate';
import { fireEnvelope } from '../../src/game/persp';
import { addRun, causeLabel, loadRuns, roomLabel, runInsights, RUNS_KEPT, type RunRecord } from '../../src/game/progress/runlog';
import { cardStats } from '../../src/game/sharecard';
import { createGameState, emptyInput } from '../../src/sim/state';
import { spawnEnemy } from '../../src/sim/enemies';
import { stepSim } from '../../src/sim/step';
import { blast } from '../../src/sim/combat';
import { SIM_DT } from '../../src/config';

describe('spectating a teammate (#45)', () => {
  const P = (alive: boolean, away = false) => ({ alive, away });
  it('only a dead survivor watches, and only living, connected teammates', () => {
    expect(watchTarget([P(true), P(true)], 0, -1)).toBe(-1); // alive: own eyes
    expect(watchTarget([P(false), P(false), P(true)], 0, -1)).toBe(2);
    expect(watchTarget([P(false), P(true, true), P(true)], 0, -1)).toBe(2); // skips a dropped one
    expect(watchTarget([P(false), P(false)], 0, -1)).toBe(-1); // nobody left
  });
  it('keeps the pick while it stands, moves on when it falls, and cycles both ways', () => {
    const ps = [P(false), P(true), P(true), P(true)];
    expect(watchTarget(ps, 0, 2)).toBe(2);
    ps[2].alive = false;
    expect(watchTarget(ps, 0, 2)).toBe(1);
    ps[2].alive = true;
    expect(nextWatch(ps, 0, 1, 1)).toBe(2);
    expect(nextWatch(ps, 0, 3, 1)).toBe(1); // wraps past our own slot
    expect(nextWatch(ps, 0, 1, -1)).toBe(3);
    expect(nextWatch([P(false), P(true)], 0, 1, 1)).toBe(1); // alone: stays
  });
});

describe('the walls’ fire glow (#45)', () => {
  it('rises during sustained fire and never ripples like a strobe at any fire rate', () => {
    const dt = 1 / 60;
    for (const rate of [2, 3, 5, 8, 12]) {
      let g = 0;
      let since = 99;
      let lo = 1;
      let hi = 0;
      let maxStep = 0;
      for (let f = 0; f < 60 * 4; f++) {
        since += dt;
        if (since >= 1 / rate) since = 0;
        const prev = g;
        g = fireEnvelope(g, since < 0.14, dt);
        maxStep = Math.max(maxStep, Math.abs(g - prev));
        if (f > 120) (lo = Math.min(lo, g)), (hi = Math.max(hi, g));
      }
      expect(hi, `rate ${rate}`).toBeGreaterThan(0.3); // it really glows
      expect(hi - lo, `ripple at ${rate}/s`).toBeLessThan(0.36);
      expect(maxStep, `step at ${rate}/s`).toBeLessThan(0.06); // no frame-to-frame jumps
    }
    let g = 1;
    for (let f = 0; f < 90; f++) g = fireEnvelope(g, false, 1 / 60);
    expect(g).toBeLessThan(0.1); // fades out after the last shot
  });
});

describe('the run log (#45)', () => {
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
  const run = (o: Partial<RunRecord>): RunRecord => ({ at: '2026-11-29T12:00:00Z', map: 'facility', mode: 'endless', diff: 'normal', coop: false, wave: 5, kills: 40, secs: 300, won: false, ...o });

  it('keeps the newest RUNS_KEPT runs, newest first', () => {
    for (let i = 0; i < RUNS_KEPT + 5; i++) addRun(run({ wave: i }));
    const runs = loadRuns();
    expect(runs).toHaveLength(RUNS_KEPT);
    expect(runs[0].wave).toBe(RUNS_KEPT + 4);
  });

  it('names what keeps killing you and where', () => {
    const list = [run({ by: 'runner', room: 'hall', wave: 9 }), run({ by: 'runner', room: 'hall', wave: 3 }), run({ by: 'brute', room: 'west', wave: 12 }), run({ won: true, wave: 20 })];
    const ins = runInsights(list);
    expect(ins.deadliest).toEqual({ by: 'runner', n: 2 });
    expect(ins.room).toEqual({ room: 'hall', n: 2 });
    expect(ins.bestWave).toBe(20);
    expect(ins.avgWave).toBe(11);
    expect(causeLabel('runner')).toBe('A RUNNER');
    expect(causeLabel('blast')).toBe('AN EXPLOSION');
    expect(roomLabel('platform_n')).toBe('THE NORTH PLATFORM');
    expect(roomLabel(undefined)).toBe('THE CORRIDORS');
  });

  it('survives garbage in storage', () => {
    store.set('deadlight.runs.v1', '{nope');
    expect(loadRuns()).toEqual([]);
  });
});

describe('what downed you (#45)', () => {
  const room = () => createGameState([], [{ x: 0, y: 0 }], [], { x: 500, y: 500 }, { width: 3000, height: 3000 }, 1);
  it('a zombie’s bite records its type', () => {
    const s = room();
    const p = s.players[0];
    p.hp = 0.5;
    spawnEnemy(s, 'runner', { x: p.pos.x + 5, y: p.pos.y });
    for (let i = 0; i < 30 && !p.downed; i++) stepSim(s, [emptyInput()], SIM_DT);
    expect(p.downed).toBe(true);
    expect(p.downedBy).toBe('runner');
  });
  it('your own rocket records a blast', () => {
    const s = room();
    const p = s.players[0];
    p.hp = 1;
    blast(s, { x: p.pos.x, y: p.pos.y }, 120, 200, 0);
    expect(p.downedBy).toBe('blast');
  });
});

describe('the share card (#45)', () => {
  it('reads like a scoreboard line', () => {
    expect(cardStats({ wave: 12, kills: 154, secs: 872 })).toBe('WAVE 12  ·  154 KILLS  ·  14:32');
  });
});
