import { BARREL_BLAST_DMG, BARREL_BLAST_RADIUS, BARREL_PLAYER_DMG, BOOMER_BLAST_DMG, BOOMER_BLAST_RADIUS, BULLET_KNOCKBACK, BURN_DPS_MAX, BURN_FRAC, BURN_TIME, CASH_BOSS, CHILL_TIME, CRATE_CASH, CRATE_LOOT_MULT, EXPLOSION_PUSH, CASH_PER_HIT, CASH_PER_KILL, CRIT_LOG, CRIT_MULT, GENERATOR_RADIUS, PIERCE_FALLOFF, STEADY_CRIT, PLAYER_RADIUS, POWERUP_DROP_CHANCE, SHOCK_FRAC, SHOCK_JUMPS, SHOCK_RANGE, ZAP_LOG, ZED_CHARGE_PER_KILL } from '../config';
import { critChance } from './machines';
import { ACID_DPS, ACID_RADIUS, ACID_TIME, DIFFICULTY } from '../config';
import { affixBulletResist, affixExplodesOnDeath } from './affix';
import { cashMult, dropPowerUp, rollPowerUp } from './cod';
import { directorDropMult } from './director';
import { downPlayer } from './coop';
import { ZOMBIES, enemyDmgMult } from './enemies';
import { rewoundEnemyPos } from './lagcomp';
import { dropLoot } from './loot';
import { mapSolids } from './map';
import { hitProp, propAt, propSize, resolveBrokenProps, statsOf } from './props';
import { isInvulnerable } from './movement';
import { applyLifesteal, greedMult, thornsDamage } from './perks';
import { isUp, type BulletState, type Element, type EnemyState, type GameState, type PlayerState, type Vec2, type Wall } from './types';

const HIT_FLASH = 0.08; // seconds an enemy flashes white after taking a hit

/** A player is hittable only while standing and not dashing (i-frames). */
function hittable(p: PlayerState): boolean {
  return isUp(p) && p.hp > 0 && !isInvulnerable(p);
}
export const isHittable = hittable;

/**
 * Apply damage; a lethal hit downs the player (co-op: a teammate revives; solo:
 * self-revive via Quick Revive charges). Only when a downed player finally bleeds
 * out do they die — that death path lives in updateRevives, not here.
 */
export function hurtPlayer(state: GameState, p: PlayerState, dmg: number, by?: string): void {
  hurt(state, p, dmg, by);
}

function hurt(state: GameState, p: PlayerState, dmg: number, by?: string): void {
  p.hp -= dmg;
  const st = statsOf(p);
  st.taken += dmg;
  if (p.hp <= 0) {
    if (!p.downed) {
      st.downs += 1;
      if (by) p.downedBy = by; // #45 the run log's "what got you"
    }
    downPlayer(p, DIFFICULTY[state.difficulty ?? 'normal'].bleed);
  }
}

/** Damage-dealt + last-hitter credit for a player-sourced hit (`what` = weapon / throwable, for mastery). */
function credit(state: GameState, e: { lh?: number; lw?: string }, owner: number, dealt: number, what?: string): void {
  const by = state.players[owner];
  if (!by) return;
  e.lh = owner;
  if (what) e.lw = what;
  statsOf(by).dealt += dealt;
}

/**
 * #35 — Pack-a-Punch element on a hit: FIRE sets the enemy burning (strongest burn
 * wins), FROST slows it, SHOCK arcs a share of the hit into up to SHOCK_JUMPS
 * neighbours (logged for the render). Bosses take the effects too, softened elsewhere.
 */
export function applyElement(state: GameState, e: EnemyState, elem: Element | undefined, dealt: number, owner: number, what?: string): void {
  if (!elem || dealt <= 0) return;
  if (elem === 'fire') {
    e.burn = BURN_TIME;
    e.burnDps = Math.max(e.burnDps ?? 0, Math.min(BURN_DPS_MAX, dealt * BURN_FRAC));
    if (owner >= 0) e.lh = owner;
  } else if (elem === 'frost') {
    e.chill = CHILL_TIME;
  } else if (elem === 'shock') {
    const near = state.enemies
      .filter((o) => o !== e && o.hp > 0 && (o.pos.x - e.pos.x) ** 2 + (o.pos.y - e.pos.y) ** 2 <= SHOCK_RANGE * SHOCK_RANGE)
      .sort((a, b) => (a.pos.x - e.pos.x) ** 2 + (a.pos.y - e.pos.y) ** 2 - ((b.pos.x - e.pos.x) ** 2 + (b.pos.y - e.pos.y) ** 2))
      .slice(0, SHOCK_JUMPS);
    for (const o of near) {
      const d = dealt * SHOCK_FRAC * (1 - (ZOMBIES[o.type].bulletResist ?? 0) * 0.5);
      o.hp -= d;
      o.hitFlash = HIT_FLASH;
      credit(state, o, owner, d, what);
      state.zaps.push({ id: state.nextZapId++, x1: e.pos.x, y1: e.pos.y, x2: o.pos.x, y2: o.pos.y });
    }
    if (state.zaps.length > ZAP_LOG) state.zaps.splice(0, state.zaps.length - ZAP_LOG);
  }
}

/** A death detonation (boomer, or a volatile elite): every standing player in the blast takes damage (dash dodges it). */
function boomerBlast(state: GameState, at: Vec2): void {
  const r2 = BOOMER_BLAST_RADIUS * BOOMER_BLAST_RADIUS;
  for (const p of state.players) {
    if (!hittable(p)) continue;
    const dx = p.pos.x - at.x;
    const dy = p.pos.y - at.y;
    if (dx * dx + dy * dy <= r2) hurt(state, p, BOOMER_BLAST_DMG * enemyDmgMult(state));
  }
}

/** The standing player nearest a point (for contact/blast targeting), or undefined. */
function nearestHittable(state: GameState, x: number, y: number): PlayerState | undefined {
  let best: PlayerState | undefined;
  let bd = Infinity;
  for (const p of state.players) {
    if (!hittable(p)) continue;
    const d = (p.pos.x - x) ** 2 + (p.pos.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function insideWall(pos: Vec2, walls: Wall[]): boolean {
  return walls.some((w) => pos.x > w.x && pos.x < w.x + w.w && pos.y > w.y && pos.y < w.y + w.h);
}

/**
 * #55 the enemies a player round meets on the stretch it flew this tick, nearest first.
 *
 * The round moved `vel · dt` this tick (every round is spawned before updateBullets, so
 * the start is exact). Testing only the end point let a fast round step clean over a
 * small body (4–12 % of shots through a runner never registered); this tests the whole
 * segment against each body's circle. Bodies past the first wall on the way are out,
 * and bodies a piercing round already went through are skipped.
 *
 * B10: a guest bullet (lag > 0) tests against each enemy's position AS OF the tick the
 * shooter saw (favor-the-shooter). lag === 0 (host/solo/live) uses the CURRENT pos. Only
 * the overlap POSITION is rewound; damage, knockback and payout land on the live enemy.
 */
function enemyHitsAlong(state: GameState, b: BulletState, dt: number, solids: Wall[]): EnemyState[] {
  const lag = b.lag ?? 0;
  const ex = b.pos.x;
  const ey = b.pos.y;
  const dx = b.vel.x * dt;
  const dy = b.vel.y * dt;
  const sx = ex - dx;
  const sy = ey - dy;
  const dd = dx * dx + dy * dy;
  const found: { t: number; e: EnemyState }[] = [];
  for (const e of state.enemies) {
    if (e.hp <= 0 || b.hit?.includes(e.id)) continue;
    const r = ZOMBIES[e.type].radius;
    const ep = lag > 0 ? rewoundEnemyPos(state, e, lag) : e.pos;
    const t = segCircle(sx, sy, dx, dy, dd, ep.x, ep.y, r);
    if (t !== null) found.push({ t, e });
  }
  if (found.length === 0) return [];
  if (dd > 0) {
    const wall = wallEntry(sx, sy, dx, dy, solids);
    if (wall < 1) {
      const kept = found.filter((f) => f.t <= wall);
      if (kept.length === 0) return [];
      found.length = 0;
      found.push(...kept);
    }
  }
  if (found.length > 1) found.sort((a, c) => a.t - c.t || a.e.id - c.e.id);
  return found.map((f) => f.e);
}

/** First touch (0..1 along start + t·d) of a segment with a circle, or null. Starting inside = 0. */
export function segCircle(sx: number, sy: number, dx: number, dy: number, dd: number, cx: number, cy: number, r: number): number | null {
  const fx = sx - cx;
  const fy = sy - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  if (dd <= 0) return null;
  const bq = fx * dx + fy * dy;
  if (bq >= 0) return null; // moving away
  const disc = bq * bq - dd * c;
  if (disc < 0) return null;
  const t = (-bq - Math.sqrt(disc)) / dd;
  return t <= 1 ? t : null;
}

/** Where (0..1) a segment first enters any solid box (1 = it doesn't). Starting inside one = 0. */
function wallEntry(sx: number, sy: number, dx: number, dy: number, solids: Wall[]): number {
  let best = 1;
  for (const w of solids) {
    let t0 = 0;
    let t1 = best;
    if (dx === 0) {
      if (sx <= w.x || sx >= w.x + w.w) continue;
    } else {
      let a = (w.x - sx) / dx;
      let c = (w.x + w.w - sx) / dx;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, c);
      if (t0 > t1) continue;
    }
    if (dy === 0) {
      if (sy <= w.y || sy >= w.y + w.h) continue;
    } else {
      let a = (w.y - sy) / dy;
      let c = (w.y + w.h - sy) / dy;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, c);
      if (t0 > t1) continue;
    }
    best = Math.min(best, t0);
  }
  return best;
}

/** Record a headshot for the render/audio layer (rolling log, newest last). */
function logCrit(state: GameState, x: number, y: number, kill: boolean): void {
  state.crits.push({ id: state.nextCritId++, x, y, kill });
  if (state.crits.length > CRIT_LOG) state.crits.splice(0, state.crits.length - CRIT_LOG);
}

/**
 * Area damage to every enemy in radius (+ a shove outward that fades with distance),
 * to breakable props it reaches (a rocket sets off barrels), and to players caught
 * in it (RPG self-harm / barrels: `playerDmg`, default half the blast).
 */
export function blast(state: GameState, at: Vec2, radius: number, damage: number, owner: number, playerDmg = damage * 0.5, what?: string): void {
  explode(state, at, radius, damage, owner, playerDmg, what);
}

function explode(state: GameState, at: Vec2, radius: number, damage: number, owner: number, playerDmg = damage * 0.5, what?: string): void {
  const r2 = radius * radius;
  const shooter = state.players[owner];
  for (const e of state.enemies) {
    const dx = e.pos.x - at.x;
    const dy = e.pos.y - at.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r2) {
      // armor resists blasts too, and a shielded elite stacks on top of that
      const dealt = damage * (1 - (ZOMBIES[e.type].bulletResist ?? 0)) * (1 - affixBulletResist(e));
      e.hp -= dealt;
      e.hitFlash = HIT_FLASH;
      credit(state, e, owner, dealt, what);
      applyLifesteal(state, shooter, dealt);
      // blast shove: strongest at the centre, heavier bodies (and bosses) budge less
      const d = Math.sqrt(d2);
      if (d > 0.5) {
        const k = EXPLOSION_PUSH * (1 - d / radius) * (13 / ZOMBIES[e.type].radius) * (e.boss ? 0.3 : 1);
        e.pos.x += (dx / d) * k;
        e.pos.y += (dy / d) * k;
      }
    }
  }
  for (const pr of state.props) {
    if (pr.hp <= 0) continue;
    const reach = radius + propSize(pr.kind) / 2;
    if ((pr.x - at.x) ** 2 + (pr.y - at.y) ** 2 <= reach * reach) hitProp(state, pr, damage, owner);
  }
  for (const p of state.players) {
    if (!hittable(p)) continue;
    const dx = p.pos.x - at.x;
    const dy = p.pos.y - at.y;
    if (dx * dx + dy * dy <= r2) hurt(state, p, playerDmg, 'blast'); // self/friendly-fire risk
  }
}

/**
 * Resolve all damage for one tick, using final post-movement positions.
 * Order: bullets (hit / wall / expire, with explosions), clear the dead,
 * then living enemies deal contact damage to a non-dashing player.
 *
 * `enemyScale` (A9 Zed-Time) slows ONLY the enemy-driven half of the tick: the
 * contact-damage DPS (and the thorns it triggers) integrate with `dt * enemyScale`
 * so a slowed horde claws slower, while bullet resolution, kills, cash and drops
 * are position-based and stay full-rate. Player bullets already flew full-speed.
 */
export function updateCombat(state: GameState, dt: number, rng: () => number = Math.random, enemyScale = 1): void {
  const solids = mapSolids(state);
  // #35 status effects: burning zombies take their DoT (credited to whoever lit them), frost thaws
  for (const e of state.enemies) {
    if ((e.burn ?? 0) > 0) {
      e.burn = Math.max(0, (e.burn ?? 0) - dt);
      const d = (e.burnDps ?? 0) * dt * (e.boss ? 0.5 : 1);
      e.hp -= d;
      if (e.lh !== undefined && state.players[e.lh]) statsOf(state.players[e.lh]).dealt += d;
      if (e.burn === 0) e.burnDps = 0;
    }
    if ((e.chill ?? 0) > 0) e.chill = Math.max(0, (e.chill ?? 0) - dt);
  }
  const surviving: BulletState[] = [];
  for (const b of state.bullets) {
    const blocked = insideWall(b.pos, solids);
    const expired = b.ttl <= 0;
    let struck = false;

    if (b.hostile) {
      // Enemy projectile: hits any standing player; dash i-frames dodge it.
      for (const p of state.players) {
        if (!hittable(p)) continue;
        const dx = b.pos.x - p.pos.x;
        const dy = b.pos.y - p.pos.y;
        if (dx * dx + dy * dy <= PLAYER_RADIUS * PLAYER_RADIUS) {
          hurt(state, p, b.damage, b.by ?? 'spitter');
          struck = true;
          break;
        }
      }
    } else {
      // #55 every body on the stretch this round flew this tick, nearest first (no tunnelling)
      for (const hit of enemyHitsAlong(state, b, dt, solids)) {
        // headshot: a random share of hits are crits (deterministic — the sim's own rng); a steady shot is likelier
        const crit = rng() < critChance(state.players[b.owner]) * (b.aim ? STEADY_CRIT : 1);
        // armored bodies shrug off bullets — melee is the answer; shielded elites resist further
        const dealt = b.damage * (crit ? CRIT_MULT : 1) * (1 - (ZOMBIES[hit.type].bulletResist ?? 0)) * (1 - affixBulletResist(hit));
        if (state.instaKillT > 0 && !hit.boss) hit.hp = 0; // Insta-Kill power-up ignores armor
        else hit.hp -= dealt;
        if (crit) {
          logCrit(state, hit.pos.x, hit.pos.y, hit.hp <= 0);
          const by = state.players[b.owner];
          if (by) statsOf(by).crits += 1;
        }
        hit.hitFlash = HIT_FLASH;
        credit(state, hit, b.owner, dealt, b.wpn);
        applyElement(state, hit, b.elem, dealt, b.owner, b.wpn); // #35 Pack-a-Punch element
        applyLifesteal(state, state.players[b.owner], dealt); // leech perk credit
        if (hit.hp > 0) state.cash += Math.round(CASH_PER_HIT * cashMult(state)); // COD points-per-hit
        // Shove along the bullet's travel direction; heavier bodies budge less.
        const vlen = Math.hypot(b.vel.x, b.vel.y);
        if (vlen > 0) {
          const k = BULLET_KNOCKBACK * (13 / ZOMBIES[hit.type].radius);
          hit.pos.x += (b.vel.x / vlen) * k;
          hit.pos.y += (b.vel.y / vlen) * k;
        }
        // #55 a piercing round goes on through (lighter) unless armour or a boss stops it
        if ((b.pierce ?? 0) > 0 && !hit.boss && !ZOMBIES[hit.type].bulletResist && !affixBulletResist(hit)) {
          b.pierce! -= 1;
          (b.hit ??= []).push(hit.id);
          b.damage *= PIERCE_FALLOFF;
          continue;
        }
        struck = true;
        break;
      }
    }

    if (struck || blocked || expired) {
      // #35 a Broodmother glob splashes into an acid pool wherever it ends up
      if (b.hostile && b.acid) {
        state.hazards.push({ id: state.nextHazardId++, kind: 'acid', x: b.pos.x - (blocked ? b.vel.x * 0.03 : 0), y: b.pos.y - (blocked ? b.vel.y * 0.03 : 0), r: ACID_RADIUS, ttl: ACID_TIME, max: ACID_TIME, dps: ACID_DPS * enemyDmgMult(state), owner: -1 });
      }
      // a player round that stopped inside a crate / barrel damages it
      if (blocked && !struck && !b.hostile) {
        const pr = propAt(state, b.pos.x, b.pos.y);
        if (pr) hitProp(state, pr, b.damage, b.owner);
      }
      if (b.splashRadius > 0) explode(state, b.pos, b.splashRadius, b.splashDamage, b.owner, undefined, b.wpn);
      continue; // bullet consumed
    }
    surviving.push(b);
  }
  state.bullets = surviving;

  // Props that broke this tick (bullets, blasts, melee): crates spill supplies +
  // cash, barrels detonate — a blast can break more barrels, which resolve in the
  // same sweep (chain reaction), all before the dead are cleared below.
  resolveBrokenProps(
    state,
    (pr) => {
      state.cash += Math.round(CRATE_CASH * cashMult(state));
      dropLoot(state, { x: pr.x, y: pr.y }, rng, CRATE_LOOT_MULT);
    },
    (pr) => explode(state, { x: pr.x, y: pr.y }, BARREL_BLAST_RADIUS, BARREL_BLAST_DMG, pr.lh, BARREL_PLAYER_DMG, 'barrel'),
  );

  // Clear the dead, tally kills, award cash, drop loot / power-ups.
  const greed = greedMult(state);
  const cm = cashMult(state);
  // AI Director supply relief: when the squad is starved it biases drops upward.
  // Same rng() draw as before (deterministic) — only the threshold moves.
  const dropMult = directorDropMult(state);
  const alive = [];
  for (const e of state.enemies) {
    if (e.hp > 0) {
      alive.push(e);
    } else {
      state.wave.killsThisWave += 1;
      state.totalKills += 1; // run-wide tally for the daily score
      const killer = e.lh !== undefined ? state.players[e.lh] : undefined;
      if (killer) {
        const st = statsOf(killer);
        st.kills += 1;
        if (e.lw) (st.wk ??= {})[e.lw] = (st.wk[e.lw] ?? 0) + 1; // #35: mastery / challenges
      }
      state.zedCharge = Math.min(1, state.zedCharge + ZED_CHARGE_PER_KILL); // A9: kills charge the Zed-Time meter
      const bounty = ZOMBIES[e.type].boss ? CASH_BOSS : CASH_PER_KILL * ZOMBIES[e.type].cost;
      state.cash += Math.round(bounty * greed * cm); // Double Points doubles kill cash too
      dropLoot(state, e.pos, rng, dropMult);
      if (rng() < POWERUP_DROP_CHANCE * dropMult) dropPowerUp(state, e.pos.x, e.pos.y, rollPowerUp(rng));
      // Boomers and volatile elites detonate on death (same AoE) — mind your kills.
      if (e.type === 'boomer' || affixExplodesOnDeath(e)) boomerBlast(state, e.pos);
    }
  }
  state.enemies = alive;

  // Enemy contact damage (DPS) — each enemy claws the nearest standing player it
  // overlaps; the thorns perk reflects damage back onto the attacker.
  const thorns = thornsDamage(state);
  const edt = dt * enemyScale; // A9: contact DPS (and the thorns it triggers) slow with the horde
  const dmgMult = enemyDmgMult(state); // #35 difficulty
  for (const e of state.enemies) {
    const def = ZOMBIES[e.type];
    const rr = def.radius + PLAYER_RADIUS;
    const p = nearestHittable(state, e.pos.x, e.pos.y);
    if (!p) continue;
    const dx = p.pos.x - e.pos.x;
    const dy = p.pos.y - e.pos.y;
    if (dx * dx + dy * dy <= rr * rr) {
      hurt(state, p, def.contactDamage * edt * dmgMult, e.type);
      if (thorns > 0) {
        e.hp -= thorns * edt;
        e.hitFlash = HIT_FLASH;
      }
    }
  }

  // A8 defend: any enemy overlapping the generator claws it down at its contact
  // DPS (the same model as clawing a player). The win/lose read of the result
  // lives in updateDefend; here we only drain HP. Bosses hit it too.
  const gen = state.objective;
  if (gen && gen.hp > 0) {
    for (const e of state.enemies) {
      const rr = ZOMBIES[e.type].radius + GENERATOR_RADIUS;
      const dx = gen.x - e.pos.x;
      const dy = gen.y - e.pos.y;
      if (dx * dx + dy * dy <= rr * rr) gen.hp = Math.max(0, gen.hp - ZOMBIES[e.type].contactDamage * edt);
    }
  }
  // gameOver (all players down/dead) is decided in stepSim.
}
