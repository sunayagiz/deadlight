import { describe, it, expect } from 'vitest';
import { CRIT_MULT, SIM_DT } from '../../src/config';
import { createGameState, emptyInput } from '../../src/sim/state';
import { updateCombat } from '../../src/sim/combat';
import { spawnEnemy } from '../../src/sim/enemies';
import { WEAPONS, loadedRounds, magSize, updateFiring } from '../../src/sim/weapons';
import type { GameState, PlayerInput, WeaponId } from '../../src/sim/types';

const fireIn = (over: Partial<PlayerInput> = {}): PlayerInput => ({ ...emptyInput(), fire: true, aimWorldX: 999, aimWorldY: 0, ...over });

function armed(id: WeaponId, ammo?: number): GameState {
  const s = createGameState([]);
  const p = s.player;
  p.owned = [id];
  p.weapon = id;
  if (ammo !== undefined) p.ammo[id] = ammo;
  return s;
}

/** Step the firing logic for `sec` seconds with the given input; returns shots fired. */
function run(s: GameState, input: PlayerInput, sec: number): number {
  const before = s.nextBulletId;
  const n = Math.round(sec / SIM_DT);
  for (let i = 0; i < n; i++) updateFiring(s, s.player, input, SIM_DT, () => 0.5);
  const pellets = WEAPONS[s.player.weapon].pellets ?? 1;
  return (s.nextBulletId - before) / pellets;
}

describe('magazines + reload', () => {
  it('a pistol empties its 15-round mag, then must reload before firing again', () => {
    const s = armed('pistol');
    const size = magSize(s, WEAPONS.pistol);
    expect(size).toBe(15);
    const shots = run(s, fireIn(), size / WEAPONS.pistol.fireRate + 0.05);
    expect(shots).toBe(size);
    expect(loadedRounds(s, s.player, WEAPONS.pistol)).toBe(0);
    // held trigger on an empty mag → auto-reload, no shots during it
    expect(run(s, fireIn(), WEAPONS.pistol.reloadTime! - 0.1)).toBe(0);
    expect(s.player.reloadW).toBe('pistol');
    run(s, emptyInput(), 0.15);
    expect(loadedRounds(s, s.player, WEAPONS.pistol)).toBe(size);
  });

  it('a limited weapon reloads only from what is left (RPG, 1-round mag)', () => {
    const s = armed('rpg', 2);
    expect(run(s, fireIn(), 0.05)).toBe(1);
    expect(s.player.ammo.rpg).toBe(1);
    run(s, emptyInput(), WEAPONS.rpg.reloadTime! + 0.05);
    expect(loadedRounds(s, s.player, WEAPONS.rpg)).toBe(1);
    expect(run(s, fireIn(), 0.05)).toBe(1);
    expect(s.player.ammo.rpg).toBe(0);
    run(s, fireIn(), 3); // nothing left → no reload, no shots
    expect(s.player.reloadW).toBe('');
  });

  it('the shotgun loads shell by shell, and a trigger pull interrupts once one is in', () => {
    const s = armed('shotgun');
    run(s, fireIn(), 6 / WEAPONS.shotgun.fireRate + 0.1); // empty all 6
    expect(loadedRounds(s, s.player, WEAPONS.shotgun)).toBe(0);
    run(s, emptyInput(), WEAPONS.shotgun.reloadTime! * 2 + 0.02); // two shells in
    expect(loadedRounds(s, s.player, WEAPONS.shotgun)).toBe(2);
    expect(run(s, fireIn(), 0.05)).toBe(1); // interrupts and fires
    expect(s.player.reloadW).toBe('');
  });

  it('[R] tops up a partly spent mag; switching weapons cancels a reload', () => {
    const s = armed('smg');
    s.player.owned = ['smg', 'pistol'];
    run(s, fireIn(), 0.5);
    const left = loadedRounds(s, s.player, WEAPONS.smg);
    expect(left).toBeLessThan(40);
    run(s, { ...emptyInput(), reload: true }, SIM_DT);
    expect(s.player.reloadW).toBe('smg');
    s.player.weapon = 'pistol';
    run(s, emptyInput(), SIM_DT);
    expect(s.player.reloadW).toBe('');
    s.player.weapon = 'smg';
    expect(loadedRounds(s, s.player, WEAPONS.smg)).toBe(left); // untouched by the cancelled reload
  });

  it('a low mag tops itself up after a moment of not firing', () => {
    const s = armed('pistol');
    run(s, fireIn(), 11 / WEAPONS.pistol.fireRate); // 15 → ~4 left (≤ 40%)
    expect(loadedRounds(s, s.player, WEAPONS.pistol)).toBeLessThanOrEqual(6);
    run(s, emptyInput(), 1.3); // idle → auto reload starts
    expect(s.player.reloadW).toBe('pistol');
  });

  it('Pack-a-Punch tiers enlarge the magazine', () => {
    const s = armed('smg');
    s.papTier.smg = 2;
    expect(magSize(s, WEAPONS.smg)).toBe(80);
    expect(magSize(s, WEAPONS.katana)).toBe(0); // melee has no magazine
  });
});

describe('headshots', () => {
  function shotAt(rngVal: number): { s: GameState; hpLost: number } {
    const s = createGameState([]);
    s.player.pos = { x: 0, y: 0 };
    spawnEnemy(s, 'brute', { x: 40, y: 0 });
    const e = s.enemies[0];
    const hp0 = e.hp;
    s.bullets.push({ id: 1, pos: { x: 40, y: 0 }, vel: { x: 900, y: 0 }, ttl: 1, damage: 25, splashRadius: 0, splashDamage: 0, hostile: false, owner: 0, lag: 0 });
    updateCombat(s, SIM_DT, () => rngVal);
    return { s, hpLost: hp0 - e.hp };
  }

  it('a lucky roll is a headshot: double damage + a logged crit event', () => {
    const crit = shotAt(0);
    const plain = shotAt(0.99);
    expect(crit.hpLost).toBeCloseTo(plain.hpLost * CRIT_MULT, 5);
    expect(crit.s.crits).toHaveLength(1);
    expect(plain.s.crits).toHaveLength(0);
  });
});
