/**
 * #35 progression store — XP, lifetime stats, weapon mastery, achievements, the
 * daily / weekly challenge state and the chosen cosmetics, in localStorage. Render /
 * session layer only (never in GameState). Guarded like profile.ts: storage off or
 * bad JSON → a fresh profile, never a crash.
 *
 * The core (`foldRun`) is pure — it takes the old progress + a run + the date and
 * returns the new progress and the run summary — so it is unit-tested end to end.
 */
import { ACHIEVEMENTS, emptyLife, newlyUnlocked, type LifeStats } from './achievements';
import { DAILY_CURRENCY, DAILY_POOL, DAILY_XP, WEEKLY_CURRENCY, WEEKLY_POOL, WEEKLY_XP, advance, challengeText, dayKey, pickChallenges, weekKey, type ChallengeDef } from './challenges';
import { runXp, wavesSurvived, type RunFacts, type XpLine } from './facts';
import { DEFAULT_STYLE, levelFromXp, unlocksAt, type StyleSlot } from './levels';

const KEY = 'deadlight.progress.v1';

export interface ChallengeState {
  key: string; // day / week it belongs to
  prog: Record<string, number>;
  done: string[];
}

export interface Progress {
  v: 1;
  xp: number;
  life: LifeStats;
  wk: Record<string, number>;
  ach: Record<string, number>; // id → unlocked at (epoch ms)
  daily: ChallengeState;
  weekly: ChallengeState;
  style: Record<StyleSlot, string>;
  best: Record<string, number>; // "mode:difficulty" → best wave
}

export function freshProgress(): Progress {
  return {
    v: 1,
    xp: 0,
    life: emptyLife(),
    wk: {},
    ach: {},
    daily: { key: '', prog: {}, done: [] },
    weekly: { key: '', prog: {}, done: [] },
    style: { ...DEFAULT_STYLE },
    best: {},
  };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numMap = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (Number.isFinite(x)) out[k] = x as number;
  return out;
};

/** Shape-check anything (old saves, a pasted transfer code) into a valid Progress. */
export function normalize(raw: unknown): Progress {
  const p = freshProgress();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Partial<Progress>;
  p.xp = Math.max(0, num(r.xp));
  const l = (r.life ?? {}) as Partial<LifeStats>;
  for (const k of Object.keys(p.life) as (keyof LifeStats)[]) {
    if (k === 'bossKills' || k === 'specials') p.life[k] = numMap(l[k]);
    else p.life[k] = Math.max(0, num(l[k])) as never;
  }
  p.wk = numMap(r.wk);
  p.ach = numMap(r.ach);
  p.best = numMap(r.best);
  for (const slot of ['daily', 'weekly'] as const) {
    const c = r[slot] as Partial<ChallengeState> | undefined;
    if (c && typeof c.key === 'string') p[slot] = { key: c.key, prog: numMap(c.prog), done: Array.isArray(c.done) ? c.done.filter((x) => typeof x === 'string') : [] };
  }
  if (r.style && typeof r.style === 'object') for (const s of Object.keys(DEFAULT_STYLE) as StyleSlot[]) if (typeof r.style[s] === 'string') p.style[s] = r.style[s];
  return p;
}

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? normalize(JSON.parse(raw)) : freshProgress();
  } catch {
    return freshProgress();
  }
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable: progress lives for this session only */
  }
}

/** Roll the challenge buckets over to today / this week (progress resets with the new set). */
export function rollChallenges(p: Progress, now: Date): Progress {
  const d = dayKey(now);
  const w = weekKey(now);
  if (p.daily.key !== d) p.daily = { key: d, prog: {}, done: [] };
  if (p.weekly.key !== w) p.weekly = { key: w, prog: {}, done: [] };
  return p;
}

export function todaysChallenges(now: Date): { daily: ChallengeDef[]; weekly: ChallengeDef[] } {
  return { daily: pickChallenges(DAILY_POOL, dayKey(now)), weekly: pickChallenges(WEEKLY_POOL, weekKey(now)) };
}

export interface RunSummary {
  lines: XpLine[];
  xp: number; // total gained (run + challenge rewards)
  levelBefore: number;
  levelAfter: number;
  xpBefore: number;
  xpAfter: number;
  unlocked: string[]; // what the level-ups opened
  achievements: string[]; // newly unlocked ids
  challenges: { text: string; weekly: boolean }[]; // finished this run
  currency: number; // challenge currency earned
}

/** The lifetime stats with this run folded in (pure). */
export function addRun(life: LifeStats, f: RunFacts): LifeStats {
  const l: LifeStats = { ...life, bossKills: { ...life.bossKills }, specials: { ...life.specials } };
  l.runs += 1;
  l.kills += f.kills;
  l.crits += f.crits;
  l.revives += f.revives;
  l.downs += f.downs;
  l.thrown += f.thrown;
  for (const [k, n] of Object.entries(f.bossKills)) l.bossKills[k] = (l.bossKills[k] ?? 0) + n;
  for (const [k, n] of Object.entries(f.specials)) l.specials[k] = (l.specials[k] ?? 0) + n;
  if (f.won) l.wins += 1;
  if (f.quest) l.quests += 1;
  if (f.players > 1) l.coopRuns += 1;
  l.bestWave = Math.max(l.bestWave, f.wave);
  return l;
}

export function addWeapons(wk: Record<string, number>, f: RunFacts): Record<string, number> {
  const out = { ...wk };
  for (const [k, n] of Object.entries(f.wk)) out[k] = (out[k] ?? 0) + n;
  return out;
}

/**
 * Fold a finished run into the progress (pure): stats, mastery, challenge progress
 * (+ their rewards), achievements, XP, best waves. Returns the new progress and what
 * to show on the end screen.
 */
export function foldRun(prev: Progress, f: RunFacts, now: Date): { next: Progress; summary: RunSummary } {
  const p = rollChallenges(normalize(JSON.parse(JSON.stringify(prev))), now);
  const before = p.xp;
  const lvBefore = levelFromXp(before).level;
  const xp = runXp(f);
  const lines = xp.lines.slice();
  let gained = xp.total;
  let currency = 0;
  p.life = addRun(p.life, f);
  p.wk = addWeapons(p.wk, f);
  const bestKey = `${f.mode}:${f.difficulty}`;
  p.best[bestKey] = Math.max(p.best[bestKey] ?? 0, f.wave);
  // challenges
  const finished: { text: string; weekly: boolean }[] = [];
  const sets = todaysChallenges(now);
  for (const [bucket, defs, weekly] of [[p.daily, sets.daily, false], [p.weekly, sets.weekly, true]] as const) {
    for (const c of defs) {
      if (bucket.done.includes(c.id)) continue;
      const v = advance(c, bucket.prog[c.id] ?? 0, f);
      bucket.prog[c.id] = v;
      if (v >= c.goal) {
        bucket.done.push(c.id);
        finished.push({ text: challengeText(c), weekly });
        const add = weekly ? WEEKLY_XP : DAILY_XP;
        gained += add;
        currency += weekly ? WEEKLY_CURRENCY : DAILY_CURRENCY;
        lines.push({ label: weekly ? 'WEEKLY CHALLENGE' : 'DAILY CHALLENGE', xp: add });
        if (weekly) p.life.weeklies += 1;
        else p.life.dailies += 1;
      }
    }
  }
  // achievements (after the stats, so lifetime goals count this run)
  const fresh = newlyUnlocked({ run: f, life: p.life, wk: p.wk }, p.ach);
  const stamp = now.getTime();
  for (const id of fresh) p.ach[id] = stamp;
  p.xp = before + gained;
  const lvAfter = levelFromXp(p.xp).level;
  const unlocked: string[] = [];
  for (let lv = lvBefore + 1; lv <= lvAfter; lv++) unlocked.push(...unlocksAt(lv));
  return {
    next: p,
    summary: { lines, xp: gained, levelBefore: lvBefore, levelAfter: lvAfter, xpBefore: before, xpAfter: p.xp, unlocked, achievements: fresh, challenges: finished, currency },
  };
}

/** Live (mid-run) achievement check: what this run has earned so far that isn't saved yet. */
export function liveAchievements(p: Progress, f: RunFacts): string[] {
  const life = addRun(p.life, { ...f, won: false, quest: false });
  life.runs = p.life.runs; // the run isn't over
  return newlyUnlocked({ run: f, life, wk: addWeapons(p.wk, f) }, p.ach).filter((id) => id !== 'squad' || f.players > 1);
}

// ── save transfer (copy a code on one device, paste it on another) ───────────
const TAG = 'DL1.';

function b64(s: string): string {
  return btoa(unescape(encodeURIComponent(s)));
}
function unb64(s: string): string {
  return decodeURIComponent(escape(atob(s)));
}
function check(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** A copy-pasteable code holding the progress + the meta profile (loadouts, currency). */
export function exportCode(p: Progress, profile: unknown): string {
  const body = b64(JSON.stringify({ p, profile }));
  return `${TAG}${check(body)}.${body}`;
}

/** Decode a transfer code (null if it's not one / it was mangled). */
export function importCode(code: string): { p: Progress; profile: unknown } | null {
  const c = code.trim().replace(/\s+/g, '');
  if (!c.startsWith(TAG)) return null;
  const rest = c.slice(TAG.length);
  const dot = rest.indexOf('.');
  if (dot < 0) return null;
  const sum = rest.slice(0, dot);
  const body = rest.slice(dot + 1);
  if (check(body) !== sum) return null;
  try {
    const d = JSON.parse(unb64(body)) as { p?: unknown; profile?: unknown };
    return { p: normalize(d.p), profile: d.profile ?? null };
  } catch {
    return null;
  }
}

/** Merge two progresses (nothing is ever lost: maxima and unions). */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const m = freshProgress();
  m.xp = Math.max(a.xp, b.xp);
  const maxMap = (x: Record<string, number>, y: Record<string, number>) => {
    const o: Record<string, number> = { ...x };
    for (const [k, v] of Object.entries(y)) o[k] = Math.max(o[k] ?? 0, v);
    return o;
  };
  for (const k of Object.keys(m.life) as (keyof LifeStats)[]) {
    if (k === 'bossKills' || k === 'specials') m.life[k] = maxMap(a.life[k], b.life[k]);
    else m.life[k] = Math.max(a.life[k] as number, b.life[k] as number) as never;
  }
  m.wk = maxMap(a.wk, b.wk);
  m.ach = { ...b.ach, ...a.ach };
  m.best = maxMap(a.best, b.best);
  m.daily = a.daily.key >= b.daily.key ? a.daily : b.daily;
  m.weekly = a.weekly.key >= b.weekly.key ? a.weekly : b.weekly;
  m.style = { ...a.style };
  return m;
}

export const ACHIEVEMENT_COUNT = ACHIEVEMENTS.length;
export { wavesSurvived };
