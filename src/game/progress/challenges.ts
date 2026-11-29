/**
 * #35 daily / weekly challenges. The set is picked from the date (everyone gets the
 * same three today), progress builds up across runs, and finishing one pays XP +
 * currency. Pure (the date comes in as an argument) → unit-tested.
 */
import { bossTotal, explosiveKills, meleeKills, specialTotal, wavesSurvived, type RunFacts } from './facts';

export interface ChallengeDef {
  id: string;
  text: string; // "{n}" is replaced by the goal
  goal: number;
  /** how much of the goal this run adds: 'sum' adds up across runs, 'max' keeps the best */
  mode: 'sum' | 'max';
  read: (f: RunFacts) => number;
}

const kind = (k: string) => (f: RunFacts) => f.wk[k] ?? 0;

export const DAILY_POOL: ChallengeDef[] = [
  { id: 'd_kills', text: 'Kill {n} zombies', goal: 250, mode: 'sum', read: (f) => f.kills },
  { id: 'd_heads', text: 'Land {n} headshots', goal: 40, mode: 'sum', read: (f) => f.crits },
  { id: 'd_wave12', text: 'Reach wave {n}', goal: 12, mode: 'max', read: (f) => f.wave },
  { id: 'd_boom', text: 'Get {n} explosive kills', goal: 20, mode: 'sum', read: explosiveKills },
  { id: 'd_melee', text: 'Get {n} melee kills', goal: 40, mode: 'sum', read: meleeKills },
  { id: 'd_fire', text: 'Burn {n} zombies with molotovs', goal: 15, mode: 'sum', read: kind('molotov') },
  { id: 'd_drinks', text: 'Drink {n} machine perks', goal: 3, mode: 'sum', read: (f) => f.drinks },
  { id: 'd_special', text: 'Survive {n} special rounds', goal: 2, mode: 'sum', read: specialTotal },
  { id: 'd_boss', text: 'Bring down {n} boss', goal: 1, mode: 'sum', read: bossTotal },
  { id: 'd_props', text: 'Smash {n} crates or barrels', goal: 12, mode: 'sum', read: (f) => f.props },
  { id: 'd_throw', text: 'Throw {n} grenades', goal: 15, mode: 'sum', read: (f) => f.thrown },
  { id: 'd_pap', text: 'Pack-a-Punch a weapon', goal: 1, mode: 'max', read: (f) => (f.papMax >= 1 ? 1 : 0) },
  { id: 'd_waves', text: 'Survive {n} waves in total', goal: 25, mode: 'sum', read: wavesSurvived },
  { id: 'd_smg', text: 'Get {n} SMG kills', goal: 60, mode: 'sum', read: kind('smg') },
  { id: 'd_shotgun', text: 'Get {n} shotgun kills', goal: 50, mode: 'sum', read: kind('shotgun') },
  { id: 'd_hard', text: 'Reach wave {n} on HARD or HARDCORE', goal: 8, mode: 'max', read: (f) => (f.difficulty === 'hard' || f.difficulty === 'hardcore' ? f.wave : 0) },
];

export const WEEKLY_POOL: ChallengeDef[] = [
  { id: 'w_kills', text: 'Kill {n} zombies', goal: 2500, mode: 'sum', read: (f) => f.kills },
  { id: 'w_bosses', text: 'Bring down {n} bosses', goal: 5, mode: 'sum', read: bossTotal },
  { id: 'w_waves', text: 'Survive {n} waves', goal: 120, mode: 'sum', read: wavesSurvived },
  { id: 'w_heads', text: 'Land {n} headshots', goal: 400, mode: 'sum', read: (f) => f.crits },
  { id: 'w_wave25', text: 'Reach wave {n}', goal: 25, mode: 'max', read: (f) => f.wave },
  { id: 'w_win', text: 'Win an EXTRACT or DEFEND run', goal: 1, mode: 'sum', read: (f) => (f.won ? 1 : 0) },
  { id: 'w_specials', text: 'Survive {n} special rounds', goal: 10, mode: 'sum', read: specialTotal },
  { id: 'w_boom', text: 'Get {n} explosive kills', goal: 150, mode: 'sum', read: explosiveKills },
];

export const DAILY_XP = 400;
export const DAILY_CURRENCY = 25;
export const WEEKLY_XP = 1500;
export const WEEKLY_CURRENCY = 100;

/** "YYYY-MM-DD" of a date (local calendar). */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "YYYY-Www": the ISO week (Monday start) of a date. */
export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const wk = Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(wk).padStart(2, '0')}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Three distinct challenges for this key (deterministic). */
export function pickChallenges(pool: ChallengeDef[], key: string, n = 3): ChallengeDef[] {
  const left = pool.slice();
  const out: ChallengeDef[] = [];
  let h = hash(key);
  while (out.length < n && left.length > 0) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    out.push(left.splice(h % left.length, 1)[0]);
  }
  return out;
}

export function challengeText(c: ChallengeDef): string {
  return c.text.replace('{n}', c.goal.toLocaleString('en-US'));
}

/** Fold one run into a progress value. */
export function advance(c: ChallengeDef, have: number, f: RunFacts): number {
  const v = c.read(f);
  return c.mode === 'sum' ? have + v : Math.max(have, v);
}
