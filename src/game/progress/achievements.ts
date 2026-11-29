/**
 * #35 achievements — 36 goals across combat, survival, bosses, the twists and the
 * systems. Each one reads the current run's facts and the lifetime totals (which
 * already include everything up to this run). Pure → unit-tested.
 */
import { bossTotal, explosiveKills, meleeKills, type RunFacts } from './facts';
import { masteryTier } from './levels';

export interface LifeStats {
  runs: number;
  kills: number;
  crits: number;
  revives: number;
  downs: number;
  thrown: number;
  bossKills: Record<string, number>;
  specials: Record<string, number>;
  wins: number;
  bestWave: number;
  quests: number;
  coopRuns: number;
  dailies: number;
  weeklies: number;
}

export function emptyLife(): LifeStats {
  return { runs: 0, kills: 0, crits: 0, revives: 0, downs: 0, thrown: 0, bossKills: {}, specials: {}, wins: 0, bestWave: 0, quests: 0, coopRuns: 0, dailies: 0, weeklies: 0 };
}

export interface AchCtx {
  run: RunFacts;
  life: LifeStats; // lifetime totals INCLUDING this run so far
  wk: Record<string, number>; // lifetime kills per weapon INCLUDING this run
}

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  test: (c: AchCtx) => boolean;
}

const hard = (r: RunFacts) => r.difficulty === 'hard' || r.difficulty === 'hardcore';

export const ACHIEVEMENTS: Achievement[] = [
  // combat
  { id: 'firstblood', name: 'FIRST BLOOD', desc: 'Kill your first zombie', test: (c) => c.life.kills >= 1 },
  { id: 'century', name: 'CENTURY', desc: '100 kills in one run', test: (c) => c.run.kills >= 100 },
  { id: 'thousand', name: 'THOUSAND', desc: '1,000 kills in total', test: (c) => c.life.kills >= 1000 },
  { id: 'tenthousand', name: 'TEN THOUSAND', desc: '10,000 kills in total', test: (c) => c.life.kills >= 10000 },
  { id: 'headhunter', name: 'HEADHUNTER', desc: '50 headshots in one run', test: (c) => c.run.crits >= 50 },
  { id: 'rampage', name: 'RAMPAGE', desc: 'A chain of 8 kills', test: (c) => c.run.chainBest >= 8 },
  { id: 'unstoppable', name: 'UNSTOPPABLE', desc: 'A chain of 12 kills', test: (c) => c.run.chainBest >= 12 },
  { id: 'melee', name: 'UP CLOSE', desc: '50 melee kills in one run', test: (c) => meleeKills(c.run) >= 50 },
  { id: 'demolition', name: 'DEMOLITIONIST', desc: '25 explosive kills in one run', test: (c) => explosiveKills(c.run) >= 25 },
  { id: 'firestarter', name: 'FIRESTARTER', desc: '30 molotov kills in total', test: (c) => (c.wk.molotov ?? 0) >= 30 },
  { id: 'piper', name: 'PIED PIPER', desc: '15 lure-bomb kills in total', test: (c) => (c.wk.lure ?? 0) >= 15 },
  { id: 'chainreaction', name: 'CHAIN REACTION', desc: '8 red-barrel kills in one run', test: (c) => (c.run.wk.barrel ?? 0) >= 8 },
  // survival
  { id: 'wave10', name: 'DOUBLE DIGITS', desc: 'Reach wave 10', test: (c) => c.run.wave >= 10 },
  { id: 'wave20', name: 'VETERAN', desc: 'Reach wave 20', test: (c) => c.run.wave >= 20 },
  { id: 'wave30', name: 'IRON LUNGS', desc: 'Reach wave 30', test: (c) => c.run.wave >= 30 },
  { id: 'wave50', name: 'DEADLIGHT', desc: 'Reach wave 50', test: (c) => c.run.wave >= 50 },
  { id: 'untouchable', name: 'UNTOUCHABLE', desc: 'Reach wave 10 without going down', test: (c) => c.run.wave >= 10 && c.run.downs === 0 },
  { id: 'hard15', name: 'IRON WILL', desc: 'Reach wave 15 on HARD or HARDCORE', test: (c) => c.run.wave >= 15 && hard(c.run) },
  { id: 'hardcore10', name: 'HARDCORE', desc: 'Reach wave 10 on HARDCORE', test: (c) => c.run.wave >= 10 && c.run.difficulty === 'hardcore' },
  { id: 'escaped', name: 'ESCAPE ARTIST', desc: 'Win an EXTRACT run', test: (c) => c.run.won && c.run.mode === 'extraction' },
  { id: 'defended', name: 'THE WALL', desc: 'Win a DEFEND run', test: (c) => c.run.won && c.run.mode === 'defend' },
  { id: 'signal', name: 'SIGNAL SENT', desc: 'Finish the main quest', test: (c) => c.run.quest || c.life.quests > 0 },
  // bosses + twists
  { id: 'boss', name: 'BOSS HUNTER', desc: 'Bring down a boss', test: (c) => bossTotal(c.run) >= 1 },
  { id: 'butcher', name: 'BUTCHERED', desc: 'Kill the Butcher', test: (c) => (c.life.bossKills.butcher ?? 0) >= 1 },
  { id: 'broodmother', name: 'EVICTION', desc: 'Kill the Broodmother', test: (c) => (c.life.bossKills.broodmother ?? 0) >= 1 },
  { id: 'warden', name: 'JAILBREAK', desc: 'Kill the Warden', test: (c) => (c.life.bossKills.warden ?? 0) >= 1 },
  { id: 'roster', name: 'FULL ROSTER', desc: 'Kill all five bosses', test: (c) => ['bloater', 'screamer', 'butcher', 'broodmother', 'warden'].every((b) => (c.life.bossKills[b] ?? 0) >= 1) },
  { id: 'blackout', name: 'LIGHTS OUT', desc: 'Survive a BLACKOUT', test: (c) => (c.life.specials.blackout ?? 0) >= 1 },
  { id: 'fog', name: 'FOGBOUND', desc: 'Survive THE FOG', test: (c) => (c.life.specials.fog ?? 0) >= 1 },
  { id: 'rush', name: 'ROAD RUNNER', desc: 'Survive a RUSH', test: (c) => (c.life.specials.rush ?? 0) >= 1 },
  { id: 'dogs', name: 'DOG CATCHER', desc: 'Survive a hellhound round', test: (c) => (c.life.specials.dogs ?? 0) >= 1 },
  // systems
  { id: 'fourpack', name: 'FOUR PACK', desc: 'Hold 4 machine perks', test: (c) => c.run.maxDrinks >= 4 },
  { id: 'packed', name: 'FULLY PACKED', desc: 'Pack-a-Punch a weapon to III', test: (c) => c.run.papMax >= 3 },
  { id: 'evolved', name: 'EVOLUTION', desc: 'Evolve a weapon', test: (c) => c.run.evolved },
  { id: 'master', name: 'GUNSMITH', desc: 'Get a weapon to GOLD mastery', test: (c) => Object.values(c.wk).some((k) => masteryTier(k) >= 3) },
  { id: 'medic', name: 'FIELD MEDIC', desc: 'Revive teammates 10 times', test: (c) => c.life.revives >= 10 },
  { id: 'squad', name: 'SQUAD UP', desc: 'Play a co-op run', test: (c) => c.run.players > 1 || c.life.coopRuns > 0 },
  { id: 'daily7', name: 'DAILY GRIND', desc: 'Complete 7 daily challenges', test: (c) => c.life.dailies >= 7 },
];

export function achievement(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}

/** Ids that pass now and aren't unlocked yet. */
export function newlyUnlocked(c: AchCtx, have: Record<string, number>): string[] {
  return ACHIEVEMENTS.filter((a) => !have[a.id] && a.test(c)).map((a) => a.id);
}
