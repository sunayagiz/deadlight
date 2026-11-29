/**
 * #35 — watches one run from the render side (works the same on a guest: it only
 * reads the state it is shown) and turns it into RunFacts for the local player:
 * which bosses went down, which twists were survived, how far the build went.
 */
import { emptyFacts, type RunFacts } from './facts';
import type { GameState } from '../../sim/types';

const EVOLVED = ['wunderwaffe', 'dragonsbreath', 'deathmachine'];

export class RunTracker {
  private bossKills: Record<string, number> = {};
  private specials: Record<string, number> = {};
  private bosses = new Map<number, string>();
  private twist: string | null = null;
  private wave = 0;
  private maxDrinks = 0;
  private papMax = 0;
  private evolved = false;

  /** Call once per frame. */
  observe(s: GameState, local: number): void {
    if (this.wave === 0) this.wave = s.wave.index;
    // bosses: one that disappears from the field was brought down (they never despawn)
    const live = new Set<number>();
    for (const e of s.enemies) {
      if (!e.boss) continue;
      live.add(e.id);
      if (!this.bosses.has(e.id)) this.bosses.set(e.id, e.type);
    }
    if (!s.gameOver) {
      for (const [id, type] of this.bosses) {
        if (live.has(id)) continue;
        this.bossKills[type] = (this.bossKills[type] ?? 0) + 1;
        this.bosses.delete(id);
      }
    }
    // twists: remember the one this wave wears; when the wave count moves on, it was survived
    if (s.special) this.twist = s.special;
    if (s.wave.index > this.wave) {
      if (this.twist) this.specials[this.twist] = (this.specials[this.twist] ?? 0) + 1;
      this.twist = null;
      this.wave = s.wave.index;
    }
    const p = s.players[local];
    if (p) {
      this.maxDrinks = Math.max(this.maxDrinks, p.drinks?.length ?? 0);
      for (const w of p.owned) {
        this.papMax = Math.max(this.papMax, s.papTier[w] ?? 0);
        if (EVOLVED.includes(w)) this.evolved = true;
      }
    }
  }

  /** #45 resume: the tracker's own memory as plain data (it lives outside GameState). */
  save(): unknown {
    return { bk: this.bossKills, sp: this.specials, bo: [...this.bosses], tw: this.twist, w: this.wave, md: this.maxDrinks, pm: this.papMax, ev: this.evolved };
  }

  restore(o: unknown): void {
    const d = o as { bk?: Record<string, number>; sp?: Record<string, number>; bo?: [number, string][]; tw?: string | null; w?: number; md?: number; pm?: number; ev?: boolean } | null;
    if (!d || typeof d !== 'object') return;
    this.bossKills = { ...(d.bk ?? {}) };
    this.specials = { ...(d.sp ?? {}) };
    this.bosses = new Map(Array.isArray(d.bo) ? d.bo : []);
    this.twist = d.tw ?? null;
    this.wave = d.w ?? 0;
    this.maxDrinks = d.md ?? 0;
    this.papMax = d.pm ?? 0;
    this.evolved = !!d.ev;
  }

  /** The run so far, for the local player. */
  facts(s: GameState, local: number, chainBest: number, seconds: number, quest = false): RunFacts {
    const f = emptyFacts();
    const st = s.players[local]?.stats;
    if (st) {
      f.kills = st.kills;
      f.crits = st.crits;
      f.revives = st.revives;
      f.downs = st.downs;
      f.props = st.props;
      f.thrown = st.thrown ?? 0;
      f.drinks = st.drinks ?? 0;
      f.wk = { ...(st.wk ?? {}) };
    }
    f.wave = s.wave.index;
    f.mode = s.mode;
    f.difficulty = s.difficulty ?? 'normal';
    f.won = s.won;
    f.players = s.players.length;
    f.bossKills = { ...this.bossKills };
    f.specials = { ...this.specials };
    f.chainBest = chainBest;
    f.maxDrinks = this.maxDrinks;
    f.papMax = this.papMax;
    f.evolved = this.evolved;
    f.quest = quest;
    f.seconds = seconds;
    return f;
  }
}
