/**
 * #35 progression — the facts of one run (for the local player), built from sim
 * state the render already has, plus the XP they are worth. Pure → unit-tested.
 */
import { DIFFICULTY } from '../../config';
import type { Difficulty, GameMode } from '../../sim/types';

export interface RunFacts {
  kills: number;
  crits: number;
  revives: number;
  downs: number;
  thrown: number;
  drinks: number; // machine perks bought
  props: number;
  wk: Record<string, number>; // kills per weapon / throwable / 'barrel' / 'molotov'
  wave: number; // the wave the run reached
  mode: GameMode;
  difficulty: Difficulty;
  won: boolean;
  players: number;
  bossKills: Record<string, number>; // bosses the squad brought down, by type
  specials: Record<string, number>; // special rounds survived, by kind
  chainBest: number;
  maxDrinks: number;
  papMax: number;
  evolved: boolean;
  quest: boolean; // the main quest was completed
  seconds: number;
}

export function emptyFacts(): RunFacts {
  return {
    kills: 0, crits: 0, revives: 0, downs: 0, thrown: 0, drinks: 0, props: 0, wk: {}, wave: 1, mode: 'endless', difficulty: 'normal',
    won: false, players: 1, bossKills: {}, specials: {}, chainBest: 0, maxDrinks: 0, papMax: 0, evolved: false, quest: false, seconds: 0,
  };
}

const sum = (o: Record<string, number>, keys: string[]): number => keys.reduce((s, k) => s + (o[k] ?? 0), 0);
export const MELEE_IDS = ['katana', 'bat', 'chainsaw'];
export const EXPLOSIVE_IDS = ['frag', 'lure', 'barrel', 'rpg', 'molotov'];
export const meleeKills = (f: RunFacts): number => sum(f.wk, MELEE_IDS);
export const explosiveKills = (f: RunFacts): number => sum(f.wk, EXPLOSIVE_IDS);
export const bossTotal = (f: RunFacts): number => Object.values(f.bossKills).reduce((s, n) => s + n, 0);
export const specialTotal = (f: RunFacts): number => Object.values(f.specials).reduce((s, n) => s + n, 0);

/** Waves actually survived: the one you died in doesn't count; a won run counts its last. */
export function wavesSurvived(f: RunFacts): number {
  return Math.max(0, f.wave - (f.won ? 0 : 1));
}

export interface XpLine {
  label: string;
  xp: number;
}

/** What a run is worth, line by line (the end screen shows the breakdown). */
export function runXp(f: RunFacts): { lines: XpLine[]; total: number } {
  const lines: XpLine[] = [];
  const add = (label: string, xp: number): void => {
    if (xp > 0) lines.push({ label, xp: Math.round(xp) });
  };
  add(`${f.kills} KILLS`, f.kills);
  add(`${f.crits} HEADSHOTS`, f.crits);
  add(`${wavesSurvived(f)} WAVES`, wavesSurvived(f) * 30);
  add(`${bossTotal(f)} BOSSES`, bossTotal(f) * 150);
  add(`${f.revives} REVIVES`, f.revives * 40);
  add(`${specialTotal(f)} SPECIAL ROUNDS`, specialTotal(f) * 60);
  if (f.won) add(f.quest ? 'THE SIGNAL' : 'VICTORY', f.quest ? 1500 : 500);
  const base = lines.reduce((s, l) => s + l.xp, 0);
  const mult = DIFFICULTY[f.difficulty].xp;
  if (mult !== 1 && base > 0) lines.push({ label: `${DIFFICULTY[f.difficulty].label} ×${mult}`, xp: Math.round(base * (mult - 1)) });
  return { lines, total: lines.reduce((s, l) => s + l.xp, 0) };
}
