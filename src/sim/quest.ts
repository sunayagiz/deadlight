import {
  FINAL_BOSS_HP,
  PART_PICKUP,
  TX_HOLD,
  TX_HP,
  VALVE_RADIUS,
  VALVE_TURN,
  VALVE_WINDOW,
} from '../config';
import { setNotice } from './cod';
import { spawnEnemy } from './enemies';
import type { Rng } from './waves';
import { isUp, type GameState, type QuestPartKind, type QuestState } from './types';

/**
 * #35 — the main quest, "THE SIGNAL" (endless mode on the Facility):
 *   power on → find the three transmitter parts → build it at the warehouse bench →
 *   turn both sewer valves within VALVE_WINDOW of each other (two players, or one fast
 *   one) → the vault opens → hold the transmitter for TX_HOLD s → the Warden answers →
 *   evac in the generator room = the run is WON.
 * Side job: a tripod + a gun barrel make a sentry turret at the same bench.
 * Host-authoritative plain data; everything renders from `state.quest`.
 */
export interface QuestDef {
  spots: { x: number; y: number }[]; // candidate part spots (five are picked)
  bench: { x: number; y: number };
  valves: { x: number; y: number }[];
  vault: { x: number; y: number; w: number; h: number };
  door: number;
  tx: { x: number; y: number };
}

export const PART_NAME: Record<QuestPartKind, string> = { fuse: 'FUSE', antenna: 'ANTENNA', circuit: 'CIRCUIT BOARD', tripod: 'TURRET TRIPOD', barrel: 'TURRET BARREL' };
const TX_PARTS: QuestPartKind[] = ['fuse', 'antenna', 'circuit'];
const ALL_PARTS: QuestPartKind[] = ['fuse', 'antenna', 'circuit', 'tripod', 'barrel'];

/** Set the quest up for a run: five of the candidate spots get a part (seeded). */
export function initQuest(def: QuestDef, rng: Rng): QuestState {
  const spots = def.spots.slice();
  const parts = ALL_PARTS.map((kind) => {
    const i = Math.floor(rng() * spots.length) % spots.length;
    const s = spots.splice(i, 1)[0];
    return { kind, x: s.x, y: s.y, got: false };
  });
  return {
    step: 'power',
    parts,
    bench: { ...def.bench },
    valves: def.valves.map((v) => ({ x: v.x, y: v.y, turn: 0 })),
    valveT: 0,
    vault: { ...def.vault },
    door: def.door,
    tx: { ...def.tx },
    hold: 0,
    bossId: -1,
    turretKits: 0,
    turretBuilt: false,
  };
}

export const txPartsFound = (q: QuestState): number => q.parts.filter((p) => TX_PARTS.includes(p.kind) && p.got).length;
const turretReady = (q: QuestState): boolean => !q.turretBuilt && q.parts.filter((p) => !TX_PARTS.includes(p.kind) && p.got).length === 2;

/** USE at the workbench: build the transmitter (quest) and / or the sentry turret (side job). */
export function useBench(state: GameState): boolean {
  const q = state.quest;
  if (!q) return false;
  let did = false;
  if (q.step === 'build' && txPartsFound(q) === 3) {
    q.step = 'valves';
    setNotice(state, 'TRANSMITTER BUILT — OPEN BOTH SEWER VALVES');
    did = true;
  }
  if (turretReady(q)) {
    q.turretBuilt = true;
    q.turretKits += 1;
    if (!did) setNotice(state, 'SENTRY TURRET BUILT — PLACE IT FROM THE SHOP');
    did = true;
  }
  return did;
}

/** Can the bench do anything for this squad right now? (drives the USE prompt) */
export function benchReady(state: GameState): boolean {
  const q = state.quest;
  return !!q && ((q.step === 'build' && txPartsFound(q) === 3) || turretReady(q));
}

function inside(r: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function updateQuest(state: GameState, dt: number): void {
  const q = state.quest;
  if (!q || state.gameOver || q.step === 'done') return;
  const up = state.players.filter(isUp);

  if (q.step === 'power' && state.powerOn) {
    q.step = 'parts';
    setNotice(state, 'THE SIGNAL — FIND 3 TRANSMITTER PARTS');
  }
  // parts can be picked up any time the power is on
  if (q.step !== 'power') {
    for (const part of q.parts) {
      if (part.got) continue;
      if (!up.some((p) => (p.pos.x - part.x) ** 2 + (p.pos.y - part.y) ** 2 <= PART_PICKUP * PART_PICKUP)) continue;
      part.got = true;
      const tx = TX_PARTS.includes(part.kind);
      setNotice(state, tx ? `${PART_NAME[part.kind]} FOUND  ${txPartsFound(q)}/3` : `${PART_NAME[part.kind]} FOUND`);
    }
    if (q.step === 'parts' && txPartsFound(q) === 3) {
      q.step = 'build';
      setNotice(state, 'ALL PARTS — BUILD THE TRANSMITTER AT THE WORKBENCH');
    }
  }

  if (q.step === 'valves') {
    for (const v of q.valves) {
      if (v.turn >= 1) continue;
      const on = up.some((p) => (p.pos.x - v.x) ** 2 + (p.pos.y - v.y) ** 2 <= VALVE_RADIUS * VALVE_RADIUS);
      v.turn = on ? Math.min(1, v.turn + dt / VALVE_TURN) : Math.max(0, v.turn - dt / (VALVE_TURN * 3));
      if (v.turn >= 1 && q.valveT <= 0) q.valveT = VALVE_WINDOW; // the clock starts with the first one
    }
    const done = q.valves.filter((v) => v.turn >= 1).length;
    if (done === q.valves.length) {
      q.valveT = 0;
      state.doors[q.door].open = true;
      q.step = 'vault';
      setNotice(state, 'THE VAULT IS OPEN');
    } else if (q.valveT > 0) {
      q.valveT = Math.max(0, q.valveT - dt);
      if (q.valveT === 0) {
        for (const v of q.valves) v.turn = 0;
        setNotice(state, 'THE VALVES SLAMMED SHUT — TURN BOTH TOGETHER');
      }
    }
  }

  if (q.step === 'vault' && up.some((p) => inside(q.vault, p.pos.x, p.pos.y))) {
    q.step = 'defend';
    q.hold = 0;
    state.objective = { x: q.tx.x, y: q.tx.y, hp: TX_HP, maxHp: TX_HP };
    setNotice(state, 'DEFEND THE TRANSMITTER');
  }

  if (q.step === 'defend' && state.objective) {
    if (state.objective.hp <= 0) {
      state.objective.hp = state.objective.maxHp;
      q.hold = 0;
      setNotice(state, 'TRANSMITTER DOWN — REBOOTING, HOLD IT AGAIN');
    } else {
      q.hold += dt;
      if (q.hold >= TX_HOLD) {
        state.objective = null;
        q.step = 'boss';
        // the answer to the signal: a Warden twice as tough, at the far end of the vault
        const b = spawnEnemy(state, 'warden', { x: q.vault.x + q.vault.w - 80, y: q.vault.y + q.vault.h / 2 });
        b.hp = Math.round(b.hp * FINAL_BOSS_HP);
        b.maxHp = b.hp;
        q.bossId = b.id;
        setNotice(state, 'SIGNAL SENT — SOMETHING ANSWERED');
      }
    }
  }

  if (q.step === 'boss' && !state.enemies.some((e) => e.id === q.bossId)) {
    q.step = 'evac';
    state.extraction = { x: state.extractPoint.x, y: state.extractPoint.y, progress: 0 };
    setNotice(state, 'EVAC INBOUND — REACH THE GENERATOR ROOM');
  }
}

/** The quest's own pull on the horde: while defending, the transmitter draws them like a lure. */
export function questLure(state: GameState): { x: number; y: number } | null {
  const q = state.quest;
  return q && q.step === 'defend' && state.objective ? { x: q.tx.x, y: q.tx.y } : null;
}

/** Where the HUD marker points for the current step (null = nothing to point at). */
export function questTarget(state: GameState, from: { x: number; y: number }): { x: number; y: number } | null {
  const q = state.quest;
  if (!q) return null;
  const near = (pts: { x: number; y: number }[]) =>
    pts.reduce<{ x: number; y: number } | null>((b, p) => (!b || (p.x - from.x) ** 2 + (p.y - from.y) ** 2 < (b.x - from.x) ** 2 + (b.y - from.y) ** 2 ? p : b), null);
  switch (q.step) {
    case 'power':
      return near(state.interactables.filter((i) => i.kind === 'power'));
    case 'parts':
      return near(q.parts.filter((p) => !p.got && TX_PARTS.includes(p.kind)));
    case 'build':
      return q.bench;
    case 'valves':
      return near(q.valves.filter((v) => v.turn < 1));
    case 'vault':
    case 'defend':
      return q.tx;
    case 'boss': {
      const b = state.enemies.find((e) => e.id === q.bossId);
      return b ? b.pos : null;
    }
    case 'evac':
      return state.extraction ? { x: state.extraction.x, y: state.extraction.y } : null;
    default:
      return null;
  }
}

/** One line for the HUD tracker. */
export function questLine(state: GameState): string {
  const q = state.quest;
  if (!q) return '';
  switch (q.step) {
    case 'power':
      return 'THE SIGNAL · turn on the power';
    case 'parts':
      return `THE SIGNAL · find the transmitter parts ${txPartsFound(q)}/3`;
    case 'build':
      return 'THE SIGNAL · build the transmitter at the workbench';
    case 'valves': {
      const done = q.valves.filter((v) => v.turn >= 1).length;
      return q.valveT > 0 ? `THE SIGNAL · second valve — ${Math.ceil(q.valveT)}s!` : `THE SIGNAL · turn both sewer valves together ${done}/2`;
    }
    case 'vault':
      return 'THE SIGNAL · get into the vault';
    case 'defend':
      return `THE SIGNAL · hold the transmitter ${Math.floor(q.hold)}/${TX_HOLD}s`;
    case 'boss':
      return 'THE SIGNAL · kill what answered';
    case 'evac':
      return 'THE SIGNAL · evac in the generator room';
    default:
      return 'THE SIGNAL · complete';
  }
}
