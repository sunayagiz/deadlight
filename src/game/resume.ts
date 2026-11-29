import type { Difficulty, GameMode, GameState, MapId } from '../sim/types';

/**
 * #45 resume: an interrupted solo run (a phone call, a dead battery, iOS closing the
 * app) continues where it was saved. GameState is plain serializable data by design
 * (the netcode needs that), so a save is the state itself + a little run metadata.
 * Saved at every wave start, when the app goes to the background, and on quit-to-lobby;
 * cleared when the run ends or a new one starts. Seeded / daily runs never resume
 * (closing the app at a bad moment must not buy a do-over on a scored seed).
 */
export const SAVE_VERSION = 1;
const KEY = 'deadlight.resume.v1';

export interface SavedRun {
  v: number;
  at: string; // ISO time of the save
  map: MapId;
  mode: GameMode;
  difficulty: Difficulty;
  loadout?: string;
  wave: number;
  elapsed: number; // seconds of play so far (the end screen's clock)
  chainBest: number;
  tracker?: unknown; // RunTracker.save()
  state: GameState;
}

export function saveRun(r: Omit<SavedRun, 'v' | 'at'>): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...r, v: SAVE_VERSION, at: new Date().toISOString() }));
    return true;
  } catch {
    return false; // storage full / unavailable: the run just isn't resumable
  }
}

/** The saved run, or null (none, unreadable, or written by an older build). */
export function loadRun(): SavedRun | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as SavedRun;
    if (!r || r.v !== SAVE_VERSION || !r.state || !Array.isArray(r.state.players) || !r.state.wave) return null;
    return r;
  } catch {
    return null;
  }
}

export function clearRun(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** A saved state, live again: JSON drops object identity, so re-link `player`. */
export function reviveState(s: GameState): GameState {
  s.player = s.players[0];
  return s;
}
