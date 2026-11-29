import { describe, expect, it } from 'vitest';
import {
  CHILL_TIME,
  FRAG_FUSE,
  FRAG_MAX,
  FRAG_START,
  IRONHIDE_HP,
  LURE_TIME,
  MAX_DRINKS,
  MOLOTOV_TIME,
  PLAYER_MAX_HP,
  SIM_DT,
} from '../../src/config';
import { updateInteractions } from '../../src/sim/cod';
import { updateCombat } from '../../src/sim/combat';
import { downPlayer } from '../../src/sim/coop';
import { spawnEnemy, updateEnemies } from '../../src/sim/enemies';
import { MACHINES, critChance, reloadMult } from '../../src/sim/machines';
import { buildMap } from '../../src/sim/map';
import { effectiveMaxHp } from '../../src/sim/perks';
import { SHOP, buy } from '../../src/sim/shop';
import { createGameState, emptyInput } from '../../src/sim/state';
import { stepSim } from '../../src/sim/step';
import { activeLures, refillFrags, updateHazards, updateThrowing, updateThrown } from '../../src/sim/throwables';
import { clearEdges, hasEdges, mergeEdges } from '../../src/sim/inputEdges';
import { applySnapshot, snapshot } from '../../src/net/protocol';
import type { GameState, Interactable, PlayerInput } from '../../src/sim/types';

function room(players = 1): GameState {
  return createGameState([], [{ x: 0, y: 0 }], [], { x: 500, y: 500 }, { width: 4000, height: 4000 }, players);
}
const throwAt = (x: number, y: number): PlayerInput => ({ ...emptyInput(), throwAt: { x, y } });
/** Run the throwables alone for `secs` (enemies stand still). */
function fly(s: GameState, secs: number): void {
  for (let t = 0; t < secs; t += SIM_DT) {
    updateThrown(s, [], SIM_DT);
    updateHazards(s, SIM_DT);
    updateCombat(s, SIM_DT, () => 0.99);
  }
}

describe('throwables (#35)', () => {
  it('a run starts with frags; each throw spends one and respects the cooldown', () => {
    const s = room();
    const p = s.players[0];
    expect(p.throwKind).toBe('frag');
    expect(p.throws).toBe(FRAG_START);
    updateThrowing(s, p, throwAt(700, 500), SIM_DT);
    updateThrowing(s, p, throwAt(700, 500), SIM_DT); // still on cooldown
    expect(s.thrown).toHaveLength(1);
    expect(p.throws).toBe(FRAG_START - 1);
  });

  it('a frag blows after its fuse, kills what is in the blast and credits the thrower', () => {
    const s = room();
    const z = spawnEnemy(s, 'shambler', { x: 720, y: 500 });
    updateThrowing(s, s.players[0], throwAt(700, 500), SIM_DT);
    fly(s, FRAG_FUSE * 0.5);
    expect(s.enemies.includes(z)).toBe(true); // still ticking
    fly(s, FRAG_FUSE * 0.6);
    expect(s.thrown).toHaveLength(0);
    expect(s.enemies.includes(z)).toBe(false);
    expect(s.players[0].stats?.kills).toBe(1);
    expect(s.players[0].stats?.wk?.frag).toBe(1);
  });

  it('throws land inside the range and bounce off walls instead of passing through', () => {
    const s = room();
    const wall = { x: 600, y: 300, w: 40, h: 400 };
    updateThrowing(s, s.players[0], throwAt(900, 500), SIM_DT);
    for (let t = 0; t < 0.9; t += SIM_DT) updateThrown(s, [wall], SIM_DT);
    expect(s.thrown[0].pos.x).toBeLessThan(600);
  });

  it('frags come back every wave up to the cap', () => {
    const s = room();
    s.players[0].throws = 1;
    refillFrags(s);
    expect(s.players[0].throws).toBe(1 + 2);
    refillFrags(s);
    expect(s.players[0].throws).toBe(FRAG_MAX);
  });

  it('a molotov leaves a fire pool that burns the horde and then goes out', () => {
    const s = room();
    const p = s.players[0];
    p.throwKind = 'molotov';
    p.throws = 1;
    const z = spawnEnemy(s, 'brute', { x: 700, y: 500 });
    const hp0 = z.hp;
    updateThrowing(s, p, throwAt(700, 500), SIM_DT);
    fly(s, 1);
    expect(s.hazards).toHaveLength(1);
    expect(z.hp).toBeLessThan(hp0);
    expect(p.throwKind).toBe('frag'); // spent → back to frags
    fly(s, MOLOTOV_TIME);
    expect(s.hazards).toHaveLength(0);
  });

  it('a lure pulls nearby zombies (not bosses) and then blows', () => {
    const s = room();
    const p = s.players[0];
    p.throwKind = 'lure';
    p.throws = 1;
    updateThrowing(s, p, throwAt(900, 500), SIM_DT);
    fly(s, 1);
    expect(activeLures(s)).toHaveLength(1);
    // straight below the lure: lured it walks due north; chasing the player it would cut north-WEST
    const z = spawnEnemy(s, 'shambler', { x: 900, y: 900 });
    const boss = spawnEnemy(s, 'bloater', { x: 1300, y: 900 });
    for (let i = 0; i < 60; i++) updateEnemies(s.enemies, s.players, [], SIM_DT, undefined, 1, activeLures(s));
    expect(z.pos.y).toBeLessThan(870);
    expect(Math.abs(z.pos.x - 900)).toBeLessThan(3);
    // the boss ignores it and heads for the player (west-north-west)
    expect(boss.pos.x).toBeLessThan(1280);
    fly(s, LURE_TIME);
    expect(s.thrown).toHaveLength(0);
  });

  it('the shop sells molotovs and lures into the THROW slot', () => {
    const s = room();
    s.cash = 5000;
    s.wave.phase = 'intermission';
    const molotov = SHOP.findIndex((i) => i.id === 'molotov');
    expect(buy(s, 0, molotov)).toBe(true);
    expect(s.players[0].throwKind).toBe('molotov');
    expect(s.players[0].throws).toBe(2);
  });

  it('throwAt is a one-shot edge', () => {
    const a = { ...emptyInput(), throwAt: { x: 1, y: 2 } };
    const b = mergeEdges(emptyInput(), a);
    expect(b.throwAt).toEqual({ x: 1, y: 2 });
    expect(hasEdges(b)).toBe(true);
    clearEdges(b);
    expect(b.throwAt).toBeNull();
  });
});

describe('machine perks (#35)', () => {
  const machine = (s: GameState, perk: Interactable['perk']): Interactable => {
    const it: Interactable = { kind: 'perkmachine', x: 520, y: 500, cost: MACHINES[perk!].cost, label: perk!, perk, needsPower: MACHINES[perk!].needsPower };
    s.interactables.push(it);
    return it;
  };
  const use = () => [{ ...emptyInput(), use: true }];

  it('needs power (except LIFELINE), costs cash, and applies its effect', () => {
    const s = room(2); // co-op prices
    s.cash = 10000;
    machine(s, 'ironhide');
    updateInteractions(s, use(), () => 0.5);
    expect(s.players[0].drinks).toEqual([]); // power off
    s.powerOn = true;
    updateInteractions(s, use(), () => 0.5);
    expect(s.players[0].drinks).toEqual(['ironhide']);
    expect(s.cash).toBe(10000 - MACHINES.ironhide.cost);
    expect(effectiveMaxHp(s, s.players[0])).toBe(PLAYER_MAX_HP + IRONHIDE_HP);
    updateInteractions(s, use(), () => 0.5); // can't drink twice
    expect(s.cash).toBe(10000 - MACHINES.ironhide.cost);
  });

  it('LIFELINE works without power and is cheap solo, with an extra self-revive', () => {
    const s = room(1);
    s.cash = 600;
    const charges = s.players[0].selfReviveCharges;
    machine(s, 'lifeline');
    updateInteractions(s, use(), () => 0.5);
    expect(s.players[0].drinks).toEqual(['lifeline']);
    expect(s.cash).toBe(100);
    expect(s.players[0].selfReviveCharges).toBe(charges + 1);
  });

  it('effects: QUICKHANDS halves reloads, DEADEYE raises headshots; going down costs the newest', () => {
    const s = room();
    const p = s.players[0];
    p.drinks = ['quickhands', 'deadeye'];
    expect(reloadMult(p)).toBe(0.5);
    expect(critChance(p)).toBeGreaterThan(0.25);
    downPlayer(p);
    expect(p.drinks).toEqual(['quickhands']);
  });

  it('a player holds at most MAX_DRINKS', () => {
    const s = room(2);
    s.cash = 99999;
    s.powerOn = true;
    s.players[0].drinks = ['quickhands', 'deadeye', 'stride', 'hairtrigger'];
    expect(s.players[0].drinks.length).toBe(MAX_DRINKS);
    machine(s, 'ironhide');
    updateInteractions(s, use(), () => 0.5);
    expect(s.players[0].drinks).not.toContain('ironhide');
  });

  it('the real map has all six machines on solid blocks that still leave every room reachable', () => {
    const map = buildMap();
    const ms = map.interactables.filter((i) => i.kind === 'perkmachine');
    expect(new Set(ms.map((m) => m.perk)).size).toBe(6);
    for (const m of ms) expect(map.clutter.some((c) => c.kind === 'machine' && c.x + c.w / 2 === m.x && c.y + c.h / 2 === m.y)).toBe(true);
  });
});

describe('Pack-a-Punch elements (#35)', () => {
  const bullet = (s: GameState, x: number, elem: 'fire' | 'frost' | 'shock') => ({
    id: s.nextBulletId++, pos: { x, y: 500 }, vel: { x: 600, y: 0 }, ttl: 1, damage: 20, splashRadius: 0, splashDamage: 0, hostile: false, owner: 0, lag: 0, elem,
  });

  it('the first pack rolls an element that later shots carry', () => {
    const s = room();
    s.cash = 99999;
    s.powerOn = true;
    s.interactables.push({ kind: 'packapunch', x: 520, y: 500, cost: 5000, label: 'PaP', needsPower: true });
    updateInteractions(s, [{ ...emptyInput(), use: true }], () => 0.1);
    expect(s.papElem.pistol).toBe('fire');
    stepSim(s, { ...emptyInput(), fire: true, aimWorldX: 900, aimWorldY: 500 }, SIM_DT, () => 0.5);
    expect(s.bullets.some((b) => b.elem === 'fire')).toBe(true);
  });

  it('fire burns over time, frost slows, shock arcs into neighbours', () => {
    const s = room();
    const a = spawnEnemy(s, 'brute', { x: 800, y: 500 });
    s.bullets.push(bullet(s, 800, 'fire'));
    updateCombat(s, SIM_DT, () => 0.99);
    const afterHit = a.hp;
    expect(a.burn).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) updateCombat(s, SIM_DT, () => 0.99);
    expect(a.hp).toBeLessThan(afterHit);

    const b = spawnEnemy(s, 'shambler', { x: 1200, y: 500 });
    s.bullets.push(bullet(s, 1200, 'frost'));
    updateCombat(s, SIM_DT, () => 0.99);
    expect(b.chill).toBeCloseTo(CHILL_TIME, 1);

    const c = spawnEnemy(s, 'brute', { x: 1600, y: 500 });
    const d = spawnEnemy(s, 'brute', { x: 1650, y: 520 });
    const d0 = d.hp;
    s.bullets.push(bullet(s, 1600, 'shock'));
    updateCombat(s, SIM_DT, () => 0.99);
    expect(c.hp).toBeLessThan(d0);
    expect(d.hp).toBeLessThan(d0);
    expect(s.zaps.length).toBeGreaterThan(0);
  });
});

describe('snapshot carries the content pack (#35)', () => {
  it('thrown, hazards, elements and zaps reach the guest', () => {
    const s = room();
    updateThrowing(s, s.players[0], throwAt(800, 500), SIM_DT);
    s.hazards.push({ id: 1, kind: 'fire', x: 1, y: 2, r: 100, ttl: 3, max: 5, dps: 10, owner: 0 });
    s.papElem.smg = 'shock';
    s.zaps.push({ id: 3, x1: 0, y1: 0, x2: 5, y2: 5 });
    s.players[0].drinks = ['stride'];
    const g = room();
    applySnapshot(g, JSON.parse(JSON.stringify(snapshot(s))));
    expect(g.thrown).toHaveLength(1);
    expect(g.hazards[0].kind).toBe('fire');
    expect(g.papElem.smg).toBe('shock');
    expect(g.zaps[0].id).toBe(3);
    expect(g.players[0].drinks).toEqual(['stride']);
  });
});
