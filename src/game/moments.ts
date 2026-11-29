/**
 * Big moments (pure, Phaser-free → unit-tested): multi-kill callouts and the
 * end-of-run awards. Both read the per-player tallies the sim keeps
 * (PlayerStats: kills / headshots / revives / damage taken / props).
 */
import type { PlayerStats } from '../sim/types';

/** Kills inside this window (s, sim time) of the previous one keep a chain alive. */
export const CHAIN_WINDOW = 0.9;

/** Callout for a chain of `n` quick kills (null below 2). */
export function chainLabel(n: number): string | null {
  if (n < 2) return null;
  if (n === 2) return 'DOUBLE KILL';
  if (n === 3) return 'TRIPLE KILL';
  if (n === 4) return 'QUAD KILL';
  if (n < 8) return 'MULTI KILL';
  if (n < 12) return 'MASSACRE';
  return 'UNSTOPPABLE';
}

/** Tier of a chain (drives the sting's pitch; a new tier re-stings). */
export function chainTier(n: number): number {
  return n < 2 ? 0 : n === 2 ? 1 : n === 3 ? 2 : n === 4 ? 3 : n < 8 ? 4 : n < 12 ? 5 : 6;
}

/** Track kill chains from a rising kill counter. */
export class KillChain {
  count = 0;
  best = 0;
  private last = -Infinity;

  /** Register `n` new kills at sim time `t`; returns the live chain length. */
  add(n: number, t: number): number {
    if (n <= 0) return this.count;
    this.count = t - this.last <= CHAIN_WINDOW ? this.count + n : n;
    this.last = t;
    this.best = Math.max(this.best, this.count);
    return this.count;
  }
}

export interface Award {
  title: string;
  slot: number;
  value: string;
}

type NumStat = 'kills' | 'crits' | 'revives' | 'taken' | 'props';
const CATEGORIES: { title: string; key: NumStat; unit: string }[] = [
  { title: 'BUTCHER', key: 'kills', unit: 'KILLS' },
  { title: 'SHARPSHOOTER', key: 'crits', unit: 'HEADSHOTS' },
  { title: 'MEDIC', key: 'revives', unit: 'REVIVES' },
  { title: 'HUMAN SHIELD', key: 'taken', unit: 'DAMAGE TAKEN' },
  { title: 'DEMOLITION', key: 'props', unit: 'SMASHED' },
];

/** One award per category to whoever led it (ties → lowest slot); categories nobody scored in are skipped. */
export function runAwards(stats: (PlayerStats | undefined)[]): Award[] {
  const out: Award[] = [];
  for (const c of CATEGORIES) {
    let slot = -1;
    let best = 0;
    stats.forEach((s, i) => {
      const v = s ? s[c.key] ?? 0 : 0;
      if (v > best) {
        best = v;
        slot = i;
      }
    });
    if (slot >= 0) out.push({ title: c.title, slot, value: `${Math.round(best)} ${c.unit}` });
  }
  return out;
}

/** The solo end-screen line: your run in numbers. */
export function soloSummary(s: PlayerStats | undefined, bestChain: number): string {
  const st = s ?? { kills: 0, crits: 0, revives: 0, downs: 0, taken: 0, dealt: 0, props: 0 };
  const parts = [`${st.kills} KILLS`, `${st.crits} HEADSHOTS`];
  if (st.props > 0) parts.push(`${st.props} SMASHED`);
  if (bestChain >= 2) parts.push(`BEST CHAIN ${bestChain}`);
  return parts.join('  ·  ');
}
