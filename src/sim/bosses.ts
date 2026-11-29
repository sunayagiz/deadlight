import {
  ACID_GLOBS,
  BOSS_ATTACK_CD,
  BOSS_SUMMON_COUNT,
  BOSS_TELEGRAPH,
  BOSS_TELEGRAPHS,
  BROOD_COUNT,
  CHARGE_DMG,
  CHARGE_TIME,
  CLEAVE_ARC,
  CLEAVE_DMG,
  CLEAVE_RANGE,
  HURL_DMG,
  HURL_SPEED,
  PLAYER_RADIUS,
  SLAM_DMG,
  SLAM_RANGE,
  SLAM_SPEED,
  SLAM_BAND,
} from '../config';
import { hurtPlayer, isHittable } from './combat';
import { ZOMBIES, enemyDmgMult, spawnEnemy } from './enemies';
import { hitProp, propSize } from './props';
import type { BossAttack, EnemyState, EnemyType, GameState, PlayerState } from './types';

/** Which attacks each boss can pick from. */
const ATTACKS: Partial<Record<EnemyType, BossAttack[]>> = {
  bloater: ['spew'],
  screamer: ['spit', 'summon'],
  butcher: ['charge', 'cleave'],
  broodmother: ['brood', 'acid'],
  warden: ['slam', 'hurl'],
};

interface HostileOpts {
  acid?: boolean;
  big?: boolean;
  by?: EnemyType; // #45 the boss that fired it
}

function hostileBullet(
  state: GameState,
  x: number,
  y: number,
  angle: number,
  speed: number,
  damage: number,
  ttl: number,
  o: HostileOpts = {},
): void {
  state.bullets.push({
    id: state.nextBulletId++,
    pos: { x, y },
    vel: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
    ttl,
    damage: damage * enemyDmgMult(state),
    splashRadius: 0,
    splashDamage: 0,
    hostile: true,
    owner: -1,
    lag: 0, // hostile projectiles never lag-compensate (they hit players, not history-tracked enemies)
    ...(o.acid ? { acid: true } : {}),
    ...(o.big ? { big: true } : {}),
    ...(o.by ? { by: o.by } : {}),
  });
}

/** The standing player nearest the boss (falls back to anyone). */
function targetOf(state: GameState, e: EnemyState): PlayerState {
  const up = state.players.filter((q) => q.alive && !q.downed && !q.away);
  const pool = up.length > 0 ? up : state.players;
  return pool.reduce((a, b) =>
    (a.pos.x - e.pos.x) ** 2 + (a.pos.y - e.pos.y) ** 2 <= (b.pos.x - e.pos.x) ** 2 + (b.pos.y - e.pos.y) ** 2 ? a : b,
  );
}

/**
 * Pick the next attack. Ranged bosses choose by distance: the Butcher cleaves what is
 * in reach and charges what isn't; the Warden slams when you're close, hurls when not.
 */
export function chooseAttack(type: EnemyType, dist: number, rng: () => number): BossAttack | null {
  const opts = ATTACKS[type] ?? [];
  if (opts.length === 0) return null;
  if (type === 'butcher') return dist < CLEAVE_RANGE + 40 ? 'cleave' : 'charge';
  if (type === 'warden') return dist < SLAM_RANGE * 0.8 ? 'slam' : 'hurl';
  return opts[Math.floor(rng() * opts.length) % opts.length];
}

function executeAttack(state: GameState, e: EnemyState, attack: BossAttack, rng: () => number): void {
  const p = targetOf(state, e);
  const brain = e.boss!;
  const tx = brain.tx ?? p.pos.x;
  const ty = brain.ty ?? p.pos.y;
  const aim = Math.atan2(ty - e.pos.y, tx - e.pos.x);
  if (attack === 'spew') {
    const n = 14; // radial ring of projectiles
    for (let i = 0; i < n; i++) hostileBullet(state, e.pos.x, e.pos.y, (i / n) * Math.PI * 2, 240, 16, 1.8, { by: e.type });
  } else if (attack === 'spit') {
    hostileBullet(state, e.pos.x, e.pos.y, aim, 340, 22, 2.0, { by: e.type });
  } else if (attack === 'summon') {
    for (let i = 0; i < BOSS_SUMMON_COUNT; i++) {
      const type: EnemyType = rng() < 0.5 ? 'shambler' : 'runner';
      const ang = rng() * Math.PI * 2;
      spawnEnemy(state, type, { x: e.pos.x + Math.cos(ang) * 40, y: e.pos.y + Math.sin(ang) * 40 });
    }
  } else if (attack === 'charge') {
    // the rush goes where you WERE when it wound up — sidestep it
    brain.dashT = CHARGE_TIME;
    brain.dashX = Math.cos(aim);
    brain.dashY = Math.sin(aim);
    brain.hit = 0;
  } else if (attack === 'cleave') {
    const reach = CLEAVE_RANGE + ZOMBIES[e.type].radius;
    state.players.forEach((q) => {
      if (!isHittable(q)) return;
      const dx = q.pos.x - e.pos.x;
      const dy = q.pos.y - e.pos.y;
      if (dx * dx + dy * dy > reach * reach) return;
      let d = Math.atan2(dy, dx) - aim;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) <= CLEAVE_ARC) hurtPlayer(state, q, CLEAVE_DMG * enemyDmgMult(state), e.type);
    });
  } else if (attack === 'brood') {
    for (let i = 0; i < BROOD_COUNT; i++) {
      const type: EnemyType = i % 4 === 3 ? 'stalker' : 'runner';
      const ang = (i / BROOD_COUNT) * Math.PI * 2 + rng();
      spawnEnemy(state, type, { x: e.pos.x + Math.cos(ang) * 46, y: e.pos.y + Math.sin(ang) * 46 });
    }
  } else if (attack === 'acid') {
    // three globs lobbed around where you stood: each one becomes a pool where it lands
    for (let i = 0; i < ACID_GLOBS; i++) {
      const ox = i === 0 ? 0 : (rng() - 0.5) * 220;
      const oy = i === 0 ? 0 : (rng() - 0.5) * 220;
      const gx = tx + ox;
      const gy = ty + oy;
      const d = Math.hypot(gx - e.pos.x, gy - e.pos.y);
      const speed = 330;
      hostileBullet(state, e.pos.x, e.pos.y, Math.atan2(gy - e.pos.y, gx - e.pos.x), speed, 12, Math.max(0.2, d / speed), { acid: true, by: e.type });
    }
  } else if (attack === 'slam') {
    state.shocks.push({ id: state.nextShockId++, x: e.pos.x, y: e.pos.y, r: ZOMBIES[e.type].radius, max: SLAM_RANGE, speed: SLAM_SPEED, dmg: SLAM_DMG * enemyDmgMult(state), hit: 0 });
  } else if (attack === 'hurl') {
    hostileBullet(state, e.pos.x, e.pos.y, aim, HURL_SPEED, HURL_DMG, 2.2, { big: true, by: e.type });
  }
}

/** Butcher mid-rush: it tramples whoever it runs into (once per rush) and smashes props in the way. */
function updateCharge(state: GameState, e: EnemyState, dt: number): void {
  const b = e.boss!;
  if ((b.dashT ?? 0) <= 0) return;
  b.dashT = Math.max(0, (b.dashT ?? 0) - dt);
  const reach = ZOMBIES[e.type].radius + PLAYER_RADIUS + 6;
  state.players.forEach((q, i) => {
    if (!isHittable(q) || ((b.hit ?? 0) & (1 << i))) return;
    if ((q.pos.x - e.pos.x) ** 2 + (q.pos.y - e.pos.y) ** 2 <= reach * reach) {
      b.hit = (b.hit ?? 0) | (1 << i);
      hurtPlayer(state, q, CHARGE_DMG * enemyDmgMult(state), e.type);
    }
  });
  for (const pr of state.props) {
    if (pr.hp <= 0) continue;
    const r = ZOMBIES[e.type].radius + propSize(pr.kind) / 2 + 4;
    if ((pr.x - e.pos.x) ** 2 + (pr.y - e.pos.y) ** 2 <= r * r) hitProp(state, pr, 999, -1);
  }
  for (const d of state.deployables) {
    if (d.kind !== 'barricade' || (d.hp ?? 0) <= 0) continue;
    const r = ZOMBIES[e.type].radius + 30;
    if ((d.x - e.pos.x) ** 2 + (d.y - e.pos.y) ** 2 <= r * r) d.hp = 0; // splinters a barricade outright
  }
}

/** Warden shockwaves: each ring grows; a standing, non-dashing player inside its band takes the hit once. */
export function updateShocks(state: GameState, dt: number): void {
  const keep = [];
  for (const s of state.shocks) {
    s.r += s.speed * dt;
    if (s.r > s.max) continue;
    state.players.forEach((q, i) => {
      if (!isHittable(q) || (s.hit & (1 << i))) return;
      const d = Math.hypot(q.pos.x - s.x, q.pos.y - s.y);
      if (d <= s.r + PLAYER_RADIUS && d >= s.r - SLAM_BAND - PLAYER_RADIUS) {
        s.hit |= 1 << i;
        hurtPlayer(state, q, s.dmg, 'warden');
      }
    });
    keep.push(s);
  }
  state.shocks = keep;
}

/**
 * Boss attack loop: each boss counts down to an attack, telegraphs it (a visible
 * wind-up the player can react to — and the aim point is fixed at the START of the
 * wind-up, so moving dodges it), then executes. Movement is handled by updateEnemies
 * (the Butcher's rush included); this drives the patterns.
 */
export function updateBosses(state: GameState, dt: number, rng: () => number = Math.random): void {
  const bosses = state.enemies.filter((e) => e.boss); // snapshot: summon mutates state.enemies
  for (const e of bosses) {
    const brain = e.boss!;
    updateCharge(state, e, dt);
    if ((brain.dashT ?? 0) > 0) continue; // mid-rush: nothing else
    if (brain.telegraph > 0) {
      brain.telegraph -= dt;
      if (brain.telegraph <= 0 && brain.pending) {
        executeAttack(state, e, brain.pending, rng);
        brain.pending = null;
        brain.attackCd = BOSS_ATTACK_CD;
      }
      continue;
    }
    brain.attackCd -= dt;
    if (brain.attackCd <= 0) {
      const p = targetOf(state, e);
      const pick = chooseAttack(e.type, Math.hypot(p.pos.x - e.pos.x, p.pos.y - e.pos.y), rng);
      if (pick) {
        brain.pending = pick;
        brain.telegraph = BOSS_TELEGRAPHS[pick] ?? BOSS_TELEGRAPH;
        brain.tx = p.pos.x;
        brain.ty = p.pos.y;
      } else {
        brain.attackCd = BOSS_ATTACK_CD;
      }
    }
  }
  updateShocks(state, dt);
}
