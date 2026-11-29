import { describe, it, expect } from 'vitest';
import { CRIT_CHANCE, FIRST_SHOT_SPREAD, HEAT_HOLD, PIERCE_FALLOFF, SIM_DT, STEADY_CRIT } from '../../src/config';
import { segCircle, updateCombat } from '../../src/sim/combat';
import { ZOMBIES, spawnEnemy } from '../../src/sim/enemies';
import { createGameState, emptyInput } from '../../src/sim/state';
import { WEAPONS, shotOffset, updateBullets, updateFiring } from '../../src/sim/weapons';
import type { BulletState, GameState } from '../../src/sim/types';

/** #55 gunplay: reliable hits, penetration, shotgun pattern, controlled fire. */

const held = { ...emptyInput(), fire: true, aimWorldX: 99999, aimWorldY: 270 }; // the player starts at (480, 270): aim due east

function round(x: number, y: number, vx: number, extra: Partial<BulletState> = {}): BulletState {
  return { id: 1, pos: { x, y }, vel: { x: vx, y: 0 }, ttl: 2, damage: 10, splashRadius: 0, splashDamage: 0, hostile: false, owner: 0, lag: 0, ...extra };
}

/** Fly the round tick by tick (the sim's own order: move, then resolve). */
function fly(s: GameState, ticks: number): void {
  for (let t = 0; t < ticks && s.bullets.length; t++) {
    updateBullets(s, SIM_DT);
    updateCombat(s, SIM_DT, () => 0.99);
  }
}

describe('#55 swept hits', () => {
  it('a fast round never steps over a small body it passes through', () => {
    for (const [type, speed] of [['runner', 1000], ['stalker', 1150], ['hound', 1050]] as const) {
      const r = ZOMBIES[type].radius;
      for (let off = 0; off < r - 0.05; off += 0.5)
        for (let ph = 0; ph < 12; ph++) {
          const s = createGameState([]);
          const e = spawnEnemy(s, type, { x: 600, y: 300 + off });
          e.hp = 1e9;
          s.bullets = [round(100 + (ph * speed * SIM_DT) / 12, 300, speed)];
          fly(s, 60);
          expect(e.hp, `${type} offset ${off} phase ${ph}`).toBeLessThan(1e9);
        }
    }
  });

  it('the nearest body on the stretch takes the round, not whichever is listed first', () => {
    const s = createGameState([]);
    const far = spawnEnemy(s, 'shambler', { x: 90, y: 300 }); // listed first; the round's end point is inside it
    const near = spawnEnemy(s, 'runner', { x: 66, y: 300 });
    far.hp = near.hp = 1000;
    s.bullets = [round(60, 300, 19 / SIM_DT)];
    s.bullets[0].pos.x = 79; // as if it just flew 60 → 79
    updateCombat(s, SIM_DT, () => 0.99);
    expect(near.hp).toBe(990);
    expect(far.hp).toBe(1000);
  });

  it('a body behind a wall on the same stretch is not hit', () => {
    const s = createGameState([{ x: 66, y: 280, w: 4, h: 40 }]); // a thin slab the stretch crosses
    const e = spawnEnemy(s, 'shambler', { x: 84, y: 300 }); // behind it; the round's end point is inside the body
    e.hp = 1000;
    s.bullets = [round(60, 300, 19 / SIM_DT)];
    s.bullets[0].pos.x = 79;
    updateCombat(s, SIM_DT, () => 0.99);
    expect(e.hp).toBe(1000);
  });

  it('segCircle: entry along the segment, inside = 0, a miss = null', () => {
    expect(segCircle(0, 0, 20, 0, 400, 15, 0, 5)).toBeCloseTo(0.5);
    expect(segCircle(14, 0, 20, 0, 400, 15, 0, 5)).toBe(0);
    expect(segCircle(0, 0, 20, 0, 400, 15, 6, 5)).toBeNull();
    expect(segCircle(0, 0, 20, 0, 400, 40, 0, 5)).toBeNull(); // past the end
  });
});

describe('#55 penetration', () => {
  it('a machine-gun round goes through one body (lighter) and stops in the next', () => {
    const s = createGameState([]);
    const a = spawnEnemy(s, 'shambler', { x: 200, y: 300 });
    const b = spawnEnemy(s, 'shambler', { x: 260, y: 300 });
    const c = spawnEnemy(s, 'shambler', { x: 320, y: 300 });
    for (const e of [a, b, c]) e.hp = 1000;
    s.bullets = [round(100, 300, 1000, { pierce: WEAPONS.machinegun.pierce, damage: 20 })];
    fly(s, 30);
    expect(a.hp).toBeCloseTo(980);
    expect(b.hp).toBeCloseTo(1000 - 20 * PIERCE_FALLOFF);
    expect(c.hp).toBe(1000);
  });

  it('never hits the same body twice while passing through it', () => {
    const s = createGameState([]);
    const brute = spawnEnemy(s, 'brute', { x: 200, y: 300 }); // r 20: the round spends ~3 ticks inside it
    brute.hp = 1000;
    s.bullets = [round(150, 300, 600, { pierce: 2 })];
    fly(s, 30);
    expect(brute.hp).toBe(990);
  });

  it('armour and bosses stop a piercing round', () => {
    for (const type of ['armored', 'bloater'] as const) {
      const s = createGameState([]);
      const wall = spawnEnemy(s, type, { x: 200, y: 300 });
      const behind = spawnEnemy(s, 'shambler', { x: 280, y: 300 });
      wall.hp = behind.hp = 5000;
      s.bullets = [round(100, 300, 1000, { pierce: 2 })];
      fly(s, 30);
      expect(wall.hp, type).toBeLessThan(5000);
      expect(behind.hp, type).toBe(5000);
    }
  });

  it('the piercing guns carry it, the rest do not', () => {
    const fire = (w: keyof typeof WEAPONS) => {
      const s = createGameState([]);
      s.player.weapon = w;
      s.player.owned = [w];
      s.player.spin = 1;
      s.player.ammo[w] = 999;
      updateFiring(s, s.player, held, SIM_DT, () => 0.5);
      return s.bullets[0];
    };
    expect(fire('machinegun').pierce).toBe(1);
    expect(fire('deathmachine').pierce).toBe(2);
    expect(fire('pistol').pierce).toBeUndefined();
    expect(fire('shotgun').pierce).toBeUndefined();
  });
});

describe('#55 shotgun pattern', () => {
  it('one pellet dead on the aim, the rest fanned evenly across the spread', () => {
    for (const w of ['shotgun', 'dragonsbreath'] as const) {
      const def = WEAPONS[w];
      for (const r of [0, 0.5, 0.999]) {
        const offs = Array.from({ length: def.pellets! }, (_, i) => shotOffset(def, i, 1, () => r));
        expect(offs[0]).toBe(0);
        const rest = offs.slice(1).sort((a, b) => a - b);
        const slot = def.spread! / (def.pellets! - 1);
        for (let i = 0; i < rest.length; i++) {
          const centre = (i + 0.5) * slot - def.spread! / 2;
          expect(Math.abs(rest[i] - centre)).toBeLessThanOrEqual(slot * 0.35 + 1e-9); // inside its own slot
        }
        expect(Math.max(...offs.map(Math.abs))).toBeLessThanOrEqual(def.spread! / 2);
      }
    }
  });

  it('heat never changes the shotgun pattern', () => {
    const def = WEAPONS.shotgun;
    expect(shotOffset(def, 3, 0, () => 0.2)).toBe(shotOffset(def, 3, 1, () => 0.2));
  });
});

describe('#55 controlled fire', () => {
  const widest = (def: (typeof WEAPONS)['smg'], heat: number) => Math.max(Math.abs(shotOffset(def, 0, heat, () => 0)), Math.abs(shotOffset(def, 0, heat, () => 0.999999)));

  it('a cold first shot uses a fraction of the spread; full heat is exactly the old spread', () => {
    const def = WEAPONS.smg;
    expect(widest(def, 0)).toBeCloseTo((def.spread! / 2) * FIRST_SHOT_SPREAD, 5);
    expect(widest(def, 1)).toBeCloseTo(def.spread! / 2, 5);
    expect(widest(def, 5)).toBeCloseTo(def.spread! / 2, 5); // capped: never looser than today
  });

  it('held fire builds heat, letting go settles it', () => {
    const s = createGameState([]);
    const p = s.player;
    p.weapon = 'smg';
    p.owned = ['smg'];
    for (let t = 0; t < 60; t++) updateFiring(s, p, held, SIM_DT, () => 0.5); // a second of full-auto
    expect(p.heat).toBe(1);
    p.sinceFire = 0; // (as if that last tick fired)
    const idle = { ...held, fire: false };
    for (let t = 0; t < Math.round(HEAT_HOLD / SIM_DT) - 1; t++) updateFiring(s, p, idle, SIM_DT, () => 0.5);
    expect(p.heat).toBe(1); // a beat before it settles
    for (let t = 0; t < 40; t++) updateFiring(s, p, idle, SIM_DT, () => 0.5);
    expect(p.heat).toBe(0);
  });

  it('a steady shot is flagged and likelier to be a headshot; a burst is not', () => {
    const s = createGameState([]);
    const p = s.player;
    p.weapon = 'smg';
    p.owned = ['smg'];
    updateFiring(s, p, held, SIM_DT, () => 0.5);
    expect(s.bullets[0].aim).toBe(1);
    for (let t = 0; t < 30; t++) updateFiring(s, p, held, SIM_DT, () => 0.5);
    expect(s.bullets[s.bullets.length - 1].aim).toBeUndefined();
    // the roll: just over the base chance is a crit only for a steady shot
    const roll = CRIT_CHANCE * (1 + (STEADY_CRIT - 1) / 2);
    for (const aim of [1, undefined] as const) {
      const t = createGameState([]);
      const e = spawnEnemy(t, 'shambler', { x: 100, y: 100 });
      e.hp = 1000;
      t.bullets = [{ ...round(100, 100, 0), aim }];
      updateCombat(t, SIM_DT, () => roll);
      expect(t.crits.length, String(aim)).toBe(aim ? 1 : 0);
    }
  });

  it('shotgun pellets are never "steady" (no headshot bonus per pellet)', () => {
    const s = createGameState([]);
    s.player.weapon = 'shotgun';
    s.player.owned = ['shotgun'];
    updateFiring(s, s.player, held, SIM_DT, () => 0.5);
    expect(s.bullets.every((b) => b.aim === undefined)).toBe(true);
  });
});
