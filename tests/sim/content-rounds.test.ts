import { describe, expect, it } from 'vitest';
import { BOSS_WAVE_INTERVAL, CHARGE_DMG, DIFFICULTY, SIM_DT, SLAM_DMG, SPECIAL_WAVES } from '../../src/config';
import { chooseAttack, updateBosses, updateShocks } from '../../src/sim/bosses';
import { updateCombat } from '../../src/sim/combat';
import { ZOMBIES, spawnEnemy, updateEnemies } from '../../src/sim/enemies';
import { createGameState } from '../../src/sim/state';
import { updateHazards } from '../../src/sim/throwables';
import { buildWaveQueue, isBossWave, isDogRound, specialFor, specialQueue, updateWaves } from '../../src/sim/waves';
import { applySnapshot, snapshot } from '../../src/net/protocol';
import type { Difficulty, EnemyState, GameState } from '../../src/sim/types';

function room(players = 1, difficulty: Difficulty = 'normal'): GameState {
  return createGameState([], [{ x: 50, y: 50 }], [], { x: 600, y: 600 }, { width: 4000, height: 4000 }, players, undefined, [], 'endless', undefined, [], difficulty);
}
const seeded = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Wind a boss up for `attack`, then let it fire. */
function fire(s: GameState, e: EnemyState, attack: NonNullable<EnemyState['boss']>['pending'], at = s.players[0].pos): void {
  const b = e.boss!;
  b.pending = attack;
  b.telegraph = 0.01;
  b.tx = at.x;
  b.ty = at.y;
  updateBosses(s, SIM_DT, () => 0.5);
}

describe('special rounds (#35)', () => {
  it('follow a fixed schedule that never lands on a boss or dog wave', () => {
    for (let w = 1; w <= 90; w++) {
      const sp = specialFor(w);
      if (isBossWave(w)) expect(sp, `wave ${w}`).toBeNull();
      else if (isDogRound(w)) expect(sp).toBe('dogs');
      else if (sp) expect(['blackout', 'fog', 'rush']).toContain(sp);
    }
    for (const w of Object.keys(SPECIAL_WAVES).map(Number)) {
      expect(isBossWave(w)).toBe(false);
      expect(isDogRound(w)).toBe(false);
    }
    expect(specialFor(7)).toBe('blackout');
    expect(specialFor(37)).toBe('blackout'); // the cycle repeats
    expect(new Set(Object.values(SPECIAL_WAVES))).toEqual(new Set(['blackout', 'fog', 'rush']));
  });

  it('reshape the horde: stalkers in the dark, runners in the fog, a sprint in the rush', () => {
    const base = buildWaveQueue(12, seeded(), 1);
    const count = (q: string[], t: string) => q.filter((x) => x === t).length;
    expect(count(specialQueue('blackout', base, seeded()), 'stalker')).toBeGreaterThan(count(base, 'stalker'));
    expect(count(specialQueue('fog', base, seeded()), 'runner')).toBeGreaterThan(count(base, 'runner'));
    const rush = specialQueue('rush', base, seeded());
    expect(rush.every((t) => t === 'runner' || t === 'stalker')).toBe(true);
    expect(rush.length).toBeGreaterThan(base.length);
  });

  it('a special wave announces itself and pays out a Max Ammo when cleared', () => {
    const s = room();
    s.wave.index = 7;
    s.wave.timer = 0;
    updateWaves(s, SIM_DT, seeded());
    expect(s.special).toBe('blackout');
    expect(s.notice).toBe('BLACKOUT');
    s.wave.spawnQueue = [];
    s.enemies = [];
    updateWaves(s, SIM_DT, seeded());
    expect(s.special).toBeNull();
    expect(s.powerups.some((p) => p.kind === 'maxammo')).toBe(true);
  });
});

describe('new bosses (#35)', () => {
  it('the Butcher cleaves what is close and charges what is far', () => {
    expect(chooseAttack('butcher', 100, () => 0.5)).toBe('cleave');
    expect(chooseAttack('butcher', 600, () => 0.5)).toBe('charge');
    expect(chooseAttack('warden', 200, () => 0.5)).toBe('slam');
    expect(chooseAttack('warden', 900, () => 0.5)).toBe('hurl');
  });

  it('a charge rushes where you stood, tramples you once, and a sidestep dodges it', () => {
    const s = room();
    const p = s.players[0];
    const e = spawnEnemy(s, 'butcher', { x: 600, y: 200 });
    fire(s, e, 'charge');
    expect(e.boss!.dashT).toBeGreaterThan(0);
    const hp0 = p.hp;
    for (let i = 0; i < 60; i++) {
      updateEnemies(s.enemies, s.players, [], SIM_DT);
      updateBosses(s, SIM_DT, () => 0.5);
    }
    expect(p.hp).toBeCloseTo(hp0 - CHARGE_DMG, 5); // hit exactly once
    expect(e.pos.y).toBeGreaterThan(500);

    const s2 = room();
    const e2 = spawnEnemy(s2, 'butcher', { x: 600, y: 200 });
    fire(s2, e2, 'charge');
    s2.players[0].pos.x = 800; // stepped aside after the wind-up
    for (let i = 0; i < 60; i++) {
      updateEnemies(s2.enemies, s2.players, [], SIM_DT);
      updateBosses(s2, SIM_DT, () => 0.5);
    }
    expect(s2.players[0].hp).toBe(100);
  });

  it('a cleave only hits what is in front, in reach', () => {
    const s = room(2);
    const [a, b] = s.players;
    a.pos = { x: 700, y: 600 };
    b.pos = { x: 500, y: 600 }; // behind the boss
    const e = spawnEnemy(s, 'butcher', { x: 600, y: 600 });
    fire(s, e, 'cleave', a.pos);
    expect(a.hp).toBeLessThan(100);
    expect(b.hp).toBe(100);
  });

  it('the Broodmother brings friends and leaves acid pools that hurt', () => {
    const s = room();
    const e = spawnEnemy(s, 'broodmother', { x: 600, y: 300 });
    fire(s, e, 'brood');
    expect(s.enemies.length).toBeGreaterThan(1);
    fire(s, e, 'acid');
    const globs = s.bullets.filter((b) => b.acid);
    expect(globs.length).toBe(3);
    for (let i = 0; i < 90; i++) {
      for (const b of s.bullets) (b.pos.x += b.vel.x * SIM_DT), (b.pos.y += b.vel.y * SIM_DT), (b.ttl -= SIM_DT);
      updateCombat(s, SIM_DT, () => 0.99);
    }
    expect(s.hazards.filter((h) => h.kind === 'acid').length).toBe(3);
    const p = s.players[0];
    const hp0 = p.hp;
    s.hazards[0].x = p.pos.x;
    s.hazards[0].y = p.pos.y;
    for (let i = 0; i < 30; i++) updateHazards(s, SIM_DT);
    expect(p.hp).toBeLessThan(hp0);
  });

  it("the Warden's shockwave hits once as it passes; a dash through it is safe", () => {
    const s = room(2);
    const [a, b] = s.players;
    a.pos = { x: 800, y: 600 };
    b.pos = { x: 600, y: 800 };
    const e = spawnEnemy(s, 'warden', { x: 600, y: 600 });
    fire(s, e, 'slam', a.pos);
    expect(s.shocks).toHaveLength(1);
    b.dash.timeLeft = 99; // b dashes through it
    for (let i = 0; i < 80; i++) updateShocks(s, SIM_DT);
    expect(a.hp).toBeCloseTo(100 - SLAM_DMG, 5);
    expect(b.hp).toBe(100);
    expect(s.shocks).toHaveLength(0);
  });

  it('every boss is in the rotation and has art-sized collision', () => {
    for (const t of ['butcher', 'broodmother', 'warden'] as const) {
      expect(ZOMBIES[t].boss).toBe(true);
      expect(ZOMBIES[t].radius).toBeGreaterThan(20);
    }
    const s = room();
    s.wave.index = BOSS_WAVE_INTERVAL * 2;
    s.wave.timer = 0;
    updateWaves(s, SIM_DT, seeded());
    expect(s.enemies.some((e) => e.type === 'butcher')).toBe(true);
  });
});

describe('difficulty (#35)', () => {
  it('scales enemy HP, damage, wave size and self-revives', () => {
    const easy = room(1, 'easy');
    const hard = room(1, 'hardcore');
    const ze = spawnEnemy(easy, 'shambler', { x: 0, y: 0 });
    const zh = spawnEnemy(hard, 'shambler', { x: 0, y: 0 });
    expect(zh.hp / ze.hp).toBeCloseTo(DIFFICULTY.hardcore.hp / DIFFICULTY.easy.hp, 1);
    expect(easy.players[0].selfReviveCharges).toBe(3);
    expect(hard.players[0].selfReviveCharges).toBe(0);
    expect(buildWaveQueue(10, seeded(), 1, DIFFICULTY.hardcore.count).length).toBeGreaterThan(buildWaveQueue(10, seeded(), 1, DIFFICULTY.easy.count).length);
    // contact damage
    for (const s of [easy, hard]) {
      const z = spawnEnemy(s, 'brute', { x: 600, y: 600 });
      z.hp = 1e6;
    }
    updateCombat(easy, 0.5, () => 0.99);
    updateCombat(hard, 0.5, () => 0.99);
    expect(100 - hard.players[0].hp).toBeGreaterThan((100 - easy.players[0].hp) * 2);
  });

  it('travels to guests with the special round and the shockwaves', () => {
    const s = room(1, 'hard');
    s.special = 'fog';
    s.shocks.push({ id: 1, x: 1, y: 2, r: 30, max: 400, speed: 400, dmg: 20, hit: 0 });
    const g = room();
    applySnapshot(g, JSON.parse(JSON.stringify(snapshot(s))));
    expect(g.difficulty).toBe('hard');
    expect(g.special).toBe('fog');
    expect(g.shocks).toHaveLength(1);
  });
});
