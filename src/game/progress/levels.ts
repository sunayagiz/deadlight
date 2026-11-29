/**
 * #35 progression — account level, what each level unlocks, and weapon mastery.
 * Pure data + math (Phaser-free, storage-free) so it is unit-tested directly.
 */

export const MAX_LEVEL = 60;

/** XP needed to go from level n to n+1. */
export function xpForLevel(n: number): number {
  return 400 + 150 * (Math.max(1, n) - 1);
}

/** Total XP at which level n starts (level 1 = 0). */
export function xpAtLevel(n: number): number {
  let t = 0;
  for (let i = 1; i < Math.min(n, MAX_LEVEL); i++) t += xpForLevel(i);
  return t;
}

/** Level reached with `xp` total, plus progress into it (into / need; need 0 at the cap). */
export function levelFromXp(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (level < MAX_LEVEL && left >= xpForLevel(level)) {
    left -= xpForLevel(level);
    level++;
  }
  return level >= MAX_LEVEL ? { level: MAX_LEVEL, into: 0, need: 0 } : { level, into: left, need: xpForLevel(level) };
}

// ── cosmetics ───────────────────────────────────────────────────────────────
export type StyleSlot = 'tracer' | 'light' | 'outfit' | 'title';

export interface StyleItem {
  slot: StyleSlot;
  id: string;
  name: string;
  /** tracer: [glow, core] · light: beam tint · outfit: body tint · title: none */
  color?: number;
  core?: number;
  level?: number; // unlocked at this level
  ach?: string; // …or by this achievement
}

export const STYLE: StyleItem[] = [
  // bullet tracers (your rounds only)
  { slot: 'tracer', id: 'amber', name: 'AMBER', color: 0xffb347, core: 0xffe8b0, level: 1 },
  { slot: 'tracer', id: 'crimson', name: 'CRIMSON', color: 0xff3a3a, core: 0xffc0b0, level: 3 },
  { slot: 'tracer', id: 'toxic', name: 'TOXIC', color: 0x6aff3a, core: 0xe0ffc8, level: 7 },
  { slot: 'tracer', id: 'ice', name: 'ICE', color: 0x5ac8ff, core: 0xe6f8ff, level: 12 },
  { slot: 'tracer', id: 'violet', name: 'VIOLET', color: 0xb05aff, core: 0xf0e0ff, level: 18 },
  { slot: 'tracer', id: 'gold', name: 'GOLD', color: 0xffd24a, core: 0xfff6c8, level: 30 },
  { slot: 'tracer', id: 'void', name: 'VOID', color: 0x8a4aff, core: 0xffffff, ach: 'roster' },
  // flashlight beam tint
  { slot: 'light', id: 'warm', name: 'WARM', color: 0xffcf8f, level: 1 },
  { slot: 'light', id: 'cold', name: 'COLD LED', color: 0xbfdcff, level: 5 },
  { slot: 'light', id: 'sodium', name: 'SODIUM', color: 0xffb060, level: 9 },
  { slot: 'light', id: 'nightvision', name: 'NIGHT VISION', color: 0x9aff9a, level: 15 },
  { slot: 'light', id: 'tactical', name: 'TACTICAL RED', color: 0xff8a8a, level: 22 },
  { slot: 'light', id: 'uv', name: 'BLACKLIGHT', color: 0xc8a0ff, level: 35 },
  // survivor outfit tint
  { slot: 'outfit', id: 'standard', name: 'STANDARD', level: 1 },
  { slot: 'outfit', id: 'desert', name: 'DESERT', color: 0xe8d0a0, level: 4 },
  { slot: 'outfit', id: 'arctic', name: 'ARCTIC', color: 0xd8ecff, level: 10 },
  { slot: 'outfit', id: 'crimson', name: 'BLOODSTAINED', color: 0xff9a9a, level: 16 },
  { slot: 'outfit', id: 'shadow', name: 'SHADOW', color: 0x8a90a0, level: 24 },
  { slot: 'outfit', id: 'gilded', name: 'GILDED', color: 0xffe08a, level: 40 },
  { slot: 'outfit', id: 'hazard', name: 'HAZMAT', color: 0xd8ff8a, ach: 'hardcore10' },
  // titles (shown in the lobby, on the end screen and over your head in co-op)
  { slot: 'title', id: 'survivor', name: 'SURVIVOR', level: 1 },
  { slot: 'title', id: 'scavenger', name: 'SCAVENGER', level: 6 },
  { slot: 'title', id: 'gravedigger', name: 'GRAVEDIGGER', level: 11 },
  { slot: 'title', id: 'exterminator', name: 'EXTERMINATOR', level: 20 },
  { slot: 'title', id: 'nightwalker', name: 'NIGHTWALKER', level: 27 },
  { slot: 'title', id: 'warlord', name: 'WARLORD', level: 33 },
  { slot: 'title', id: 'deadlight', name: 'DEADLIGHT', level: 50 },
  { slot: 'title', id: 'lastone', name: 'THE LAST ONE', level: 60 },
  { slot: 'title', id: 'bosshunter', name: 'BOSS HUNTER', ach: 'roster' },
  { slot: 'title', id: 'untouchable', name: 'UNTOUCHABLE', ach: 'untouchable' },
  { slot: 'title', id: 'signal', name: 'SIGNAL SENT', ach: 'signal' },
];

export const DEFAULT_STYLE: Record<StyleSlot, string> = { tracer: 'amber', light: 'warm', outfit: 'standard', title: 'survivor' };

export function styleItem(slot: StyleSlot, id: string): StyleItem {
  return STYLE.find((s) => s.slot === slot && s.id === id) ?? STYLE.find((s) => s.slot === slot && s.id === DEFAULT_STYLE[slot])!;
}

/** Is this cosmetic yours at `level` with these achievements? */
export function styleOwned(item: StyleItem, level: number, ach: Record<string, number>): boolean {
  if (item.ach) return !!ach[item.ach];
  return level >= (item.level ?? 1);
}

/** Loadouts that a level also opens (currency still works as the early shortcut). */
export const LOADOUT_LEVEL: Record<string, number> = { gunner: 3, brawler: 4, medic: 6, demolition: 10, marksman: 14 };

/** Everything that opens exactly at `level` (for the level-up callout). */
export function unlocksAt(level: number): string[] {
  const out: string[] = [];
  for (const s of STYLE) if (s.level === level && level > 1) out.push(`${s.slot === 'title' ? 'TITLE' : s.slot === 'light' ? 'FLASHLIGHT' : s.slot.toUpperCase()} · ${s.name}`);
  for (const [id, lv] of Object.entries(LOADOUT_LEVEL)) if (lv === level) out.push(`LOADOUT · ${id.toUpperCase()}`);
  return out;
}

// ── weapon mastery ──────────────────────────────────────────────────────────
export const MASTERY_KILLS = [25, 100, 300, 750, 1500];
export const MASTERY_NAME = ['', 'BRONZE', 'SILVER', 'GOLD', 'CRIMSON', 'VOID'];
export const MASTERY_TINT = [0, 0xd99a5a, 0xd8e0ea, 0xffd24a, 0xff5a4a, 0xb48aff];

/** Mastery tier (0..5) for `kills` with one weapon. */
export function masteryTier(kills: number): number {
  let t = 0;
  for (const k of MASTERY_KILLS) if (kills >= k) t++;
  return t;
}

/** Progress toward the next tier: [have, need] (need 0 when maxed). */
export function masteryNext(kills: number): [number, number] {
  const t = masteryTier(kills);
  if (t >= MASTERY_KILLS.length) return [kills, 0];
  return [kills, MASTERY_KILLS[t]];
}
