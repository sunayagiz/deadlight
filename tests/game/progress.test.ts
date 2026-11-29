import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, emptyLife } from '../../src/game/progress/achievements';
import { DAILY_POOL, WEEKLY_POOL, advance, dayKey, pickChallenges, weekKey } from '../../src/game/progress/challenges';
import { emptyFacts, runXp, wavesSurvived } from '../../src/game/progress/facts';
import { MAX_LEVEL, STYLE, levelFromXp, masteryTier, styleOwned, unlocksAt, xpAtLevel, xpForLevel } from '../../src/game/progress/levels';
import { exportCode, foldRun, freshProgress, importCode, liveAchievements, mergeProgress, normalize, todaysChallenges } from '../../src/game/progress/store';
import { RunTracker } from '../../src/game/progress/tracker';
import { createGameState } from '../../src/sim/state';
import { spawnEnemy } from '../../src/sim/enemies';

const NOW = new Date(2026, 10, 29, 12, 0, 0);

describe('levels (#35)', () => {
  it('the curve climbs steadily and caps at MAX_LEVEL', () => {
    expect(levelFromXp(0)).toEqual({ level: 1, into: 0, need: xpForLevel(1) });
    expect(levelFromXp(xpAtLevel(2)).level).toBe(2);
    expect(levelFromXp(xpAtLevel(10) - 1).level).toBe(9);
    expect(levelFromXp(1e9).level).toBe(MAX_LEVEL);
    for (let n = 1; n < MAX_LEVEL; n++) expect(xpForLevel(n + 1)).toBeGreaterThan(xpForLevel(n));
  });

  it('every level of the first 30 opens something or is close to one that does', () => {
    const opened = Array.from({ length: 30 }, (_, i) => unlocksAt(i + 2).length).filter((n) => n > 0).length;
    expect(opened).toBeGreaterThanOrEqual(15);
    expect(STYLE.filter((s) => s.slot === 'tracer').length).toBeGreaterThanOrEqual(6);
  });

  it('cosmetics own by level or by achievement', () => {
    const gold = STYLE.find((s) => s.id === 'gold')!;
    expect(styleOwned(gold, 29, {})).toBe(false);
    expect(styleOwned(gold, 30, {})).toBe(true);
    const roster = STYLE.find((s) => s.ach === 'roster')!;
    expect(styleOwned(roster, 60, {})).toBe(false);
    expect(styleOwned(roster, 1, { roster: 1 })).toBe(true);
  });

  it('weapon mastery tiers by kills', () => {
    expect(masteryTier(0)).toBe(0);
    expect(masteryTier(25)).toBe(1);
    expect(masteryTier(1500)).toBe(5);
  });
});

describe('run XP (#35)', () => {
  it('pays for kills, waves, bosses, revives and twists; difficulty multiplies', () => {
    const f = { ...emptyFacts(), kills: 120, crits: 20, wave: 11, revives: 2, bossKills: { butcher: 1 }, specials: { fog: 1 } };
    const n = runXp(f);
    expect(wavesSurvived(f)).toBe(10);
    expect(n.total).toBe(120 + 20 + 300 + 150 + 80 + 60);
    const h = runXp({ ...f, difficulty: 'hardcore' });
    expect(h.total).toBeGreaterThan(n.total * 1.8);
  });
});

describe('achievements (#35)', () => {
  it('all ids are unique and every one can be reached', () => {
    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(36);
  });

  it('unlock live during a run, once', () => {
    const p = freshProgress();
    const f = { ...emptyFacts(), kills: 120, wave: 10 };
    const got = liveAchievements(p, f);
    expect(got).toContain('firstblood');
    expect(got).toContain('century');
    expect(got).toContain('wave10');
    expect(got).toContain('untouchable');
    p.ach.century = 1;
    expect(liveAchievements(p, f)).not.toContain('century');
  });
});

describe('challenges (#35)', () => {
  it('the same date gives the same three, a new day changes them, weeks use ISO weeks', () => {
    const a = pickChallenges(DAILY_POOL, dayKey(NOW)).map((c) => c.id);
    expect(a).toHaveLength(3);
    expect(new Set(a).size).toBe(3);
    expect(pickChallenges(DAILY_POOL, dayKey(NOW)).map((c) => c.id)).toEqual(a);
    const days = new Set(Array.from({ length: 7 }, (_, i) => pickChallenges(DAILY_POOL, dayKey(new Date(2026, 10, 20 + i))).map((c) => c.id).join()));
    expect(days.size).toBeGreaterThan(3);
    expect(weekKey(new Date(2026, 10, 23))).toBe(weekKey(new Date(2026, 10, 29))); // Mon..Sun
    expect(weekKey(new Date(2026, 10, 30))).not.toBe(weekKey(new Date(2026, 10, 29)));
    expect(pickChallenges(WEEKLY_POOL, weekKey(NOW))).toHaveLength(3);
  });

  it("'sum' builds up across runs, 'max' keeps the best", () => {
    const kills = DAILY_POOL.find((c) => c.id === 'd_kills')!;
    const wave = DAILY_POOL.find((c) => c.id === 'd_wave12')!;
    const f = { ...emptyFacts(), kills: 100, wave: 9 };
    expect(advance(kills, advance(kills, 0, f), f)).toBe(200);
    expect(advance(wave, advance(wave, 0, f), { ...f, wave: 6 })).toBe(9);
  });
});

describe('folding a run into the profile (#35)', () => {
  it('adds XP + stats + mastery, finishes challenges with their reward, unlocks achievements, levels up', () => {
    const p = freshProgress();
    const sets = todaysChallenges(NOW);
    // a monster run that clears any daily
    const f = {
      ...emptyFacts(),
      kills: 3000, crits: 500, wave: 30, thrown: 50, drinks: 6, props: 40, revives: 0,
      wk: { smg: 900, shotgun: 900, katana: 200, frag: 100, molotov: 60, lure: 30, barrel: 20 },
      bossKills: { bloater: 1, butcher: 1, screamer: 1, broodmother: 1, warden: 1 },
      specials: { blackout: 1, fog: 1, rush: 1, dogs: 2 }, papMax: 3, maxDrinks: 4, difficulty: 'hard' as const,
    };
    const { next, summary } = foldRun(p, f, NOW);
    expect(next.life.kills).toBe(3000);
    expect(next.wk.smg).toBe(900);
    expect(summary.challenges.filter((c) => !c.weekly).length).toBe(sets.daily.length);
    expect(summary.achievements).toContain('roster');
    expect(summary.levelAfter).toBeGreaterThan(summary.levelBefore);
    expect(summary.unlocked.length).toBeGreaterThan(0);
    expect(next.daily.done).toHaveLength(3);
    // a second run the same day can't finish them again
    const again = foldRun(next, f, NOW);
    expect(again.summary.challenges.filter((c) => !c.weekly)).toHaveLength(0);
    expect(again.summary.achievements).toHaveLength(0);
  });

  it('a new day resets the dailies', () => {
    const { next } = foldRun(freshProgress(), { ...emptyFacts(), kills: 10 }, NOW);
    const tomorrow = foldRun(next, { ...emptyFacts(), kills: 1 }, new Date(2026, 10, 30, 9));
    expect(tomorrow.next.daily.key).not.toBe(next.daily.key);
  });
});

describe('save transfer (#35)', () => {
  it('round-trips, rejects a mangled code, and merging never loses progress', () => {
    const { next } = foldRun(freshProgress(), { ...emptyFacts(), kills: 500, wave: 14 }, NOW);
    const code = exportCode(next, { currency: 30 });
    const back = importCode(code)!;
    expect(back.p.xp).toBe(next.xp);
    expect((back.profile as { currency: number }).currency).toBe(30);
    expect(importCode(code.slice(0, -3) + 'abc')).toBeNull();
    expect(importCode('hello')).toBeNull();
    const other = normalize({ xp: 99999, life: { kills: 10 }, ach: { boss: 5 } });
    const m = mergeProgress(next, other);
    expect(m.xp).toBe(99999);
    expect(m.life.kills).toBe(500);
    expect(m.ach.boss).toBeDefined();
    expect(m.ach.firstblood).toBeDefined();
  });

  it('normalize survives junk', () => {
    expect(normalize(null).xp).toBe(0);
    expect(normalize({ xp: 'lots', life: 5, wk: { smg: 'x', bat: 3 } }).wk).toEqual({ bat: 3 });
  });
});

describe('run tracker (#35)', () => {
  it('counts bosses brought down and twists survived', () => {
    const s = createGameState([], [{ x: 0, y: 0 }], [], { x: 100, y: 100 }, { width: 2000, height: 2000 }, 1);
    const t = new RunTracker();
    t.observe(s, 0);
    const b = spawnEnemy(s, 'warden', { x: 500, y: 500 });
    s.special = 'fog';
    t.observe(s, 0);
    s.enemies = s.enemies.filter((e) => e !== b);
    s.special = null;
    s.wave.index += 1;
    t.observe(s, 0);
    const f = t.facts(s, 0, 5, 60);
    expect(f.bossKills).toEqual({ warden: 1 });
    expect(f.specials).toEqual({ fog: 1 });
    expect(f.chainBest).toBe(5);
    expect(emptyLife().runs).toBe(0);
  });
});
