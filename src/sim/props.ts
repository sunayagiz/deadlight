/**
 * Breakable world props (#33): supply crates you smash for supplies and red
 * barrels that explode — chain reactions included. Host-authoritative sim data;
 * the render layer only reads `hp` transitions to play the break / blast.
 *
 * Damage arrives from bullets that stop inside a prop, from blasts (rockets,
 * other barrels, boomers) and from melee swings. A prop that reaches 0 hp is
 * queued and resolved once per tick by `resolveBrokenProps` so a chain of
 * barrels goes off in one deterministic sweep.
 */
import { BARREL_HP, BARREL_SIZE, CRATE_HP, CRATE_SIZE } from '../config';
import type { GameState, PlayerStats, PlayerState, PropKind, PropState, Wall } from './types';

export interface PropSpot {
  kind: PropKind;
  x: number;
  y: number;
}

export function propSize(kind: PropKind): number {
  return kind === 'crate' ? CRATE_SIZE : BARREL_SIZE;
}

export function makeProps(spots: PropSpot[]): PropState[] {
  return spots.map((s) => ({ kind: s.kind, x: s.x, y: s.y, hp: s.kind === 'crate' ? CRATE_HP : BARREL_HP, lh: -1 }));
}

export function propRect(p: { kind: PropKind; x: number; y: number }): Wall {
  const h = propSize(p.kind) / 2;
  return { x: p.x - h, y: p.y - h, w: h * 2, h: h * 2 };
}

/** A standing prop containing (x, y) (pad px of slack), or undefined. */
export function propAt(state: GameState, x: number, y: number, pad = 2): PropState | undefined {
  for (const p of state.props) {
    if (p.hp <= 0) continue;
    const h = propSize(p.kind) / 2 + pad;
    if (x >= p.x - h && x <= p.x + h && y >= p.y - h && y <= p.y + h) return p;
  }
  return undefined;
}

/** Fresh tallies; `statsOf` lazily attaches them so old saves / test fixtures keep working. */
export function newStats(): PlayerStats {
  return { kills: 0, crits: 0, revives: 0, downs: 0, taken: 0, dealt: 0, props: 0 };
}
export function statsOf(p: PlayerState): PlayerStats {
  return (p.stats ??= newStats());
}

// props that hit 0 hp this tick, waiting for resolveBrokenProps (module-local, cleared every resolve)
const pending: PropState[] = [];

/** Damage a prop; a prop that breaks is queued (once) for this tick's resolve. */
export function hitProp(state: GameState, p: PropState, dmg: number, owner: number): void {
  if (p.hp <= 0 || dmg <= 0) return;
  p.hp -= dmg;
  if (owner >= 0) p.lh = owner;
  if (p.hp <= 0) {
    p.hp = 0;
    const by = state.players[p.lh];
    if (by) statsOf(by).props += 1;
    pending.push(p);
  }
}

/**
 * Resolve everything that broke this tick: crates spill supplies, barrels
 * detonate through `blast` (which may break more barrels → they join the queue).
 */
export function resolveBrokenProps(state: GameState, onCrate: (p: PropState) => void, blast: (p: PropState) => void): void {
  let guard = 0;
  while (pending.length > 0 && guard++ < 256) {
    const p = pending.shift()!;
    if (!state.props.includes(p)) continue; // stale entry from another state (tests)
    if (p.kind === 'crate') onCrate(p);
    else blast(p);
  }
  pending.length = 0;
}

/** Walls-as-rects for every standing prop (folded into mapSolids). */
export function propSolids(state: GameState): Wall[] {
  const out: Wall[] = [];
  for (const p of state.props) if (p.hp > 0) out.push(propRect(p));
  return out;
}
