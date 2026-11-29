/**
 * #45 the run log: every finished run leaves a line — where it ended, what got you,
 * which wave. The last 20 live in localStorage; PROGRESS → RUNS shows the last 10 and
 * what keeps killing you (so balance can follow real deaths, not guesses).
 * Profile layer only: nothing here touches GameState.
 */
export interface RunRecord {
  at: string; // ISO time the run ended
  map: string;
  mode: string;
  diff: string;
  coop: boolean;
  wave: number;
  kills: number;
  secs: number;
  won: boolean;
  by?: string; // what downed you last (enemy type / 'blast' / 'fire' / 'acid')
  room?: string; // the room it ended in (decor room name)
}

const KEY = 'deadlight.runs.v1';
export const RUNS_KEPT = 20;

export const ROOM_LABEL: Record<string, string> = {
  lobby: 'THE LOBBY',
  hall: 'THE GRAND HALL',
  west: 'THE WEST WING',
  east: 'THE EAST WING',
  parking: 'THE PARKING',
  warehouse: 'THE WAREHOUSE',
  sewer: 'THE SEWER',
  cave: 'THE CAVE',
  generator: 'THE GENERATOR ROOM',
  vault: 'THE VAULT',
  platform_n: 'THE NORTH PLATFORM',
  platform_s: 'THE SOUTH PLATFORM',
  tracks: 'THE TRACK BED',
  ticket: 'THE TICKET HALL',
  offices_w: 'THE WEST OFFICES',
  offices_e: 'THE EAST OFFICES',
  flooded: 'THE FLOODED LINE',
  service: 'THE SERVICE ROOM',
  depot: 'THE DEPOT',
  siding: 'THE SIDING',
  corridors: 'THE CORRIDORS',
};

/** "what got you", in words. */
export function causeLabel(by: string | undefined): string {
  if (!by) return 'UNKNOWN';
  if (by === 'blast') return 'AN EXPLOSION';
  if (by === 'fire') return 'FIRE';
  if (by === 'acid') return 'ACID';
  if (by === 'train') return 'THE TRAIN';
  return `A ${by.toUpperCase()}`;
}

export const roomLabel = (r: string | undefined): string => (r ? (ROOM_LABEL[r] ?? r.toUpperCase()) : 'THE CORRIDORS');

export function loadRuns(): RunRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? (v.filter((r) => r && typeof r === 'object' && typeof (r as RunRecord).wave === 'number') as RunRecord[]) : [];
  } catch {
    return [];
  }
}

/** Newest first; keeps the last RUNS_KEPT. Returns the new list (also saved). */
export function addRun(r: RunRecord, list = loadRuns()): RunRecord[] {
  const next = [r, ...list].slice(0, RUNS_KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

export interface RunInsights {
  runs: number;
  bestWave: number;
  avgWave: number;
  deadliest?: { by: string; n: number };
  room?: { room: string; n: number };
}

/** What the log says: best / average wave, the enemy and the room that end most runs. */
export function runInsights(runs: RunRecord[]): RunInsights {
  const lost = runs.filter((r) => !r.won);
  const top = (keys: (string | undefined)[]): { k: string; n: number } | undefined => {
    const c = new Map<string, number>();
    for (const k of keys) if (k) c.set(k, (c.get(k) ?? 0) + 1);
    let best: { k: string; n: number } | undefined;
    for (const [k, n] of c) if (!best || n > best.n) best = { k, n };
    return best;
  };
  const d = top(lost.map((r) => r.by));
  const room = top(lost.map((r) => r.room ?? 'corridors'));
  return {
    runs: runs.length,
    bestWave: runs.reduce((m, r) => Math.max(m, r.wave), 0),
    avgWave: runs.length ? Math.round((runs.reduce((s, r) => s + r.wave, 0) / runs.length) * 10) / 10 : 0,
    deadliest: d ? { by: d.k, n: d.n } : undefined,
    room: room ? { room: room.k, n: room.n } : undefined,
  };
}
