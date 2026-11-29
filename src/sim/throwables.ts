import {
  FIRE_PLAYER_DPS,
  FRAG_DMG,
  FRAG_FUSE,
  FRAG_MAX,
  FRAG_PER_WAVE,
  FRAG_PLAYER_DMG,
  FRAG_RADIUS,
  LURE_DMG_MULT,
  LURE_MAX,
  LURE_RADIUS,
  LURE_TIME,
  MOLOTOV_DPS,
  MOLOTOV_MAX,
  MOLOTOV_RADIUS,
  MOLOTOV_TIME,
  THROW_AIR_MAX,
  THROW_AIR_MIN,
  THROW_BOUNCE,
  THROW_CD,
  THROW_RANGE,
  THROW_ROLL_DRAG,
  THROW_SPEED,
} from '../config';
import { blast, hurtPlayer, isHittable } from './combat';
import { enemyHpScale, ZOMBIES } from './enemies';
import { statsOf } from './props';
import { isUp, type GameState, type Hazard, type PlayerInput, type PlayerState, type ThrowKind, type ThrownState, type Wall } from './types';

/**
 * #35 — throwables. One THROW slot per player: frags by default (handed out every
 * wave), or a molotov / lure bought in the shop, which replaces the frags until it
 * runs out. Thrown objects fly an arc to the aim point (clamped to THROW_RANGE),
 * bounce off walls, roll to a stop, and resolve by kind:
 *  - frag: blows FRAG_FUSE after the throw (landed or not);
 *  - molotov: shatters on landing or on its first wall hit → a fire pool;
 *  - lure: lands, beeps for LURE_TIME pulling the horde (enemies.ts), then blows.
 * Everything is host-authoritative plain data; the render draws the height from t/flight.
 */
export const THROW_NAME: Record<ThrowKind, string> = { frag: 'FRAG', molotov: 'MOLOTOV', lure: 'LURE' };
export const THROW_MAX: Record<ThrowKind, number> = { frag: FRAG_MAX, molotov: MOLOTOV_MAX, lure: LURE_MAX };

/** Blast / fire damage grows with the wave so a frag never turns into a firecracker late on. */
export function throwableScale(state: GameState): number {
  return Math.max(1, enemyHpScale(state.wave.index) * 0.55);
}

/** Wave start: everyone on frags gets FRAG_PER_WAVE more, up to FRAG_MAX. */
export function refillFrags(state: GameState): void {
  for (const p of state.players) {
    if (!p.alive) continue;
    if ((p.throwKind ?? 'frag') !== 'frag') continue;
    p.throwKind = 'frag';
    p.throws = Math.min(FRAG_MAX, (p.throws ?? 0) + FRAG_PER_WAVE);
  }
}

/** Shop: load the slot with a bought throwable (adds to the same kind, replaces another). */
export function giveThrowable(p: PlayerState, kind: ThrowKind, n: number): boolean {
  const same = (p.throwKind ?? 'frag') === kind;
  const have = same ? p.throws ?? 0 : 0;
  if (same && have >= THROW_MAX[kind]) return false;
  p.throwKind = kind;
  p.throws = Math.min(THROW_MAX[kind], have + n);
  return true;
}

/** Clamp a requested landing point to the throw range. */
export function throwTarget(from: { x: number; y: number }, at: { x: number; y: number }): { x: number; y: number } {
  const dx = at.x - from.x;
  const dy = at.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d <= THROW_RANGE || d < 1e-6) return { x: at.x, y: at.y };
  return { x: from.x + (dx / d) * THROW_RANGE, y: from.y + (dy / d) * THROW_RANGE };
}

/** A standing player with a charge and no cooldown lobs the slot's throwable at input.throwAt. */
export function updateThrowing(state: GameState, p: PlayerState, input: PlayerInput, dt: number): void {
  p.throwCd = Math.max(0, (p.throwCd ?? 0) - dt);
  const at = input.throwAt;
  if (!at || !isUp(p) || (p.throws ?? 0) <= 0 || (p.throwCd ?? 0) > 0) return;
  const kind = p.throwKind ?? 'frag';
  const to = throwTarget(p.pos, at);
  const dx = to.x - p.pos.x;
  const dy = to.y - p.pos.y;
  const dist = Math.hypot(dx, dy);
  const flight = Math.min(THROW_AIR_MAX, Math.max(THROW_AIR_MIN, dist / THROW_SPEED));
  state.thrown.push({
    id: state.nextThrownId++,
    kind,
    owner: state.players.indexOf(p),
    pos: { x: p.pos.x, y: p.pos.y },
    vel: { x: dx / flight, y: dy / flight },
    t: 0,
    flight,
    landed: false,
  });
  p.throws = (p.throws ?? 0) - 1;
  p.throwCd = THROW_CD;
  statsOf(p).thrown = (statsOf(p).thrown ?? 0) + 1;
  if (p.throws <= 0 && kind !== 'frag') {
    p.throwKind = 'frag'; // the bought ones are spent: back to frags (handed out next wave)
    p.throws = 0;
  }
}

function solidAt(x: number, y: number, solids: Wall[]): boolean {
  return solids.some((w) => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h);
}

function addFire(state: GameState, x: number, y: number, owner: number): void {
  const h: Hazard = { id: state.nextHazardId++, kind: 'fire', x, y, r: MOLOTOV_RADIUS, ttl: MOLOTOV_TIME, max: MOLOTOV_TIME, dps: MOLOTOV_DPS * throwableScale(state), owner };
  state.hazards.push(h);
}

/** Integrate every thrown object (arc + wall bounce + roll) and resolve the ones that go off. */
export function updateThrown(state: GameState, solids: Wall[], dt: number): void {
  const keep: ThrownState[] = [];
  for (const th of state.thrown) {
    th.t += dt;
    let wallHit = false;
    // per-axis move with a damped bounce off whatever is solid
    const nx = th.pos.x + th.vel.x * dt;
    if (solidAt(nx, th.pos.y, solids)) {
      th.vel.x = -th.vel.x * THROW_BOUNCE;
      wallHit = true;
    } else th.pos.x = nx;
    const ny = th.pos.y + th.vel.y * dt;
    if (solidAt(th.pos.x, ny, solids)) {
      th.vel.y = -th.vel.y * THROW_BOUNCE;
      wallHit = true;
    } else th.pos.y = ny;
    if (!th.landed && th.t >= th.flight) {
      th.landed = true;
      th.vel.x *= 0.3; // the arc ends: it skids a little, then stops
      th.vel.y *= 0.3;
      if (th.kind === 'lure') th.lureT = LURE_TIME;
    }
    if (th.landed) {
      const k = Math.max(0, 1 - THROW_ROLL_DRAG * dt);
      th.vel.x *= k;
      th.vel.y *= k;
    }
    const scale = throwableScale(state);
    if (th.kind === 'frag' && th.t >= FRAG_FUSE) {
      blast(state, th.pos, FRAG_RADIUS, FRAG_DMG * scale, th.owner, FRAG_PLAYER_DMG, 'frag');
      continue;
    }
    if (th.kind === 'molotov' && (th.landed || wallHit)) {
      addFire(state, th.pos.x, th.pos.y, th.owner);
      continue;
    }
    if (th.kind === 'lure' && th.landed) {
      th.lureT = (th.lureT ?? LURE_TIME) - dt;
      if (th.lureT <= 0) {
        blast(state, th.pos, LURE_RADIUS, FRAG_DMG * scale * LURE_DMG_MULT, th.owner, FRAG_PLAYER_DMG, 'lure');
        continue;
      }
    }
    keep.push(th);
  }
  state.thrown = keep;
}

/** Points the horde is drawn to right now (beeping lures on the floor). */
export function activeLures(state: GameState): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const th of state.thrown) if (th.kind === 'lure' && th.landed && (th.lureT ?? 0) > 0) out.push(th.pos);
  return out;
}

/** Fire pools burn the horde (and a little of anyone standing in them); acid pools hurt players. */
export function updateHazards(state: GameState, dt: number): void {
  const keep: Hazard[] = [];
  for (const h of state.hazards) {
    h.ttl -= dt;
    if (h.ttl <= 0) continue;
    const r2 = h.r * h.r;
    if (h.kind === 'fire') {
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const rr = h.r + ZOMBIES[e.type].radius * 0.5;
        if ((e.pos.x - h.x) ** 2 + (e.pos.y - h.y) ** 2 > rr * rr) continue;
        const dealt = h.dps * dt * (e.boss ? 0.5 : 1);
        e.hp -= dealt;
        if (h.owner >= 0 && state.players[h.owner]) {
          e.lh = h.owner;
          e.lw = 'molotov';
          statsOf(state.players[h.owner]).dealt += dealt;
        }
      }
    }
    for (const p of state.players) {
      if (!isHittable(p)) continue;
      if ((p.pos.x - h.x) ** 2 + (p.pos.y - h.y) ** 2 > r2) continue;
      hurtPlayer(state, p, (h.kind === 'fire' ? FIRE_PLAYER_DPS : h.dps) * dt, h.kind === 'fire' ? 'fire' : 'acid');
    }
    keep.push(h);
  }
  state.hazards = keep;
}
