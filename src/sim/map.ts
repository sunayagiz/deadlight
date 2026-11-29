import { BARRICADE_SIZE, DOOR_OPEN_RADIUS, QUEST_LOCK_WAVE } from '../config';
import type { QuestDef } from './quest';
import { propSolids, type PropSpot } from './props';
import { MACHINES } from './machines';
import type { Door, GameState, Interactable, MachinePerk, MapId, SpawnZone, Wall } from './types';

/** What a solid cover block is (the render layer draws the matching prop over it). */
export type ClutterKind = 'car' | 'crates' | 'bench' | 'gurney' | 'planter' | 'counter' | 'barrels' | 'generator' | 'firebarrel' | 'machine' | 'workbench' | 'train' | 'turnstile' | 'booth' | 'seats';

export interface MapDef {
  id: MapId; // #35
  name: string; // shown in the lobby
  look: { floor: string; wall: string; face: string }; // #35 corridor floor + rock textures; #43 the walls' standing faces
  width: number;
  height: number;
  walls: Wall[];
  /** the free-standing cover blocks (also inside `walls`): low objects, not rock */
  clutter: (Wall & { kind: ClutterKind })[];
  doors: Door[];
  spawnZones: SpawnZone[];
  playerStart: { x: number; y: number };
  extractionPoint: { x: number; y: number }; // the escape exit (extraction-mode win point)
  generatorPoint: { x: number; y: number }; // A8 defend-mode: where the protected generator stands
  interactables: Interactable[]; // COD buyables: Mystery Box / Pack-a-Punch / wall guns / power
  props: PropSpot[]; // breakable supply crates + explosive red barrels (#33)
  quest?: QuestDef; // #35 the main quest's fixed pieces (vault, bench, valves, part spots)
  track?: import('./types').TrackDef; // #45 the metro's live line (the train runs it)
}

// ── Carving engine ───────────────────────────────────────────────────────────
// The map is SOLID ROCK; rooms and necks are carved out. Every door fills a
// carved NECK exactly (full cross-section), flanked by rock, so doors are always
// flush — never floating bars you can walk around. Leftover solid cells are
// compressed into wall rects.

const CELL = 60;
const COLS = 144; // 8640 px
const ROWS = 64; // 3840 px

class Carver {
  grid = new Uint8Array(COLS * ROWS).fill(1);
  private set(x: number, y: number, v: number): void {
    if (x >= 0 && y >= 0 && x < COLS && y < ROWS) this.grid[y * COLS + x] = v;
  }
  rect(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.set(x, y, 0);
  }
  fill(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.set(x, y, 1);
  }
  disc(cx: number, cy: number, r: number): void {
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.set(x, y, 0);
  }
  private corner(cx: number, cy: number, s: number, dx: 1 | -1, dy: 1 | -1): void {
    for (let i = 0; i < s; i++) for (let j = 0; j < s - i; j++) this.set(cx + i * dx, cy + j * dy, 1);
  }
  octagon(x0: number, y0: number, x1: number, y1: number, ch: number): void {
    this.rect(x0, y0, x1, y1);
    this.corner(x0, y0, ch, 1, 1);
    this.corner(x1 - 1, y0, ch, -1, 1);
    this.corner(x0, y1 - 1, ch, 1, -1);
    this.corner(x1 - 1, y1 - 1, ch, -1, -1);
  }
  toWalls(): Wall[] {
    const used = new Uint8Array(COLS * ROWS);
    const walls: Wall[] = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x;
        if (!this.grid[i] || used[i]) continue;
        let w = 1;
        while (x + w < COLS && this.grid[i + w] && !used[i + w]) w++;
        let h = 1;
        outer: while (y + h < ROWS) {
          for (let k = 0; k < w; k++) {
            const j = (y + h) * COLS + x + k;
            if (!this.grid[j] || used[j]) break outer;
          }
          h++;
        }
        for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) used[(y + yy) * COLS + x + xx] = 1;
        walls.push({ x: x * CELL, y: y * CELL, w: w * CELL, h: h * CELL });
      }
    }
    return walls;
  }
}

const px = (c: number): number => c * CELL;

/**
 * "The Facility" — 8640×3840 (9×7 screens). Octagonal LOBBY dead-center is the
 * only wave-1 space; its four exits are all GATE doors (CoD unlock pacing):
 * D1 west wing + parking (w2), D2 east wing + warehouse (w2), D5 sewer + cave +
 * generator (w3), D6 "power" grand hall (w6). Every door fills a carved neck
 * exactly. A spawn zone activates with the gate that connects its room, so no
 * enemy is ever spawned in a room the player can't reach (which would stall the
 * wave).
 */
/** #35: the map for a run (the Facility unless the host picked another). */
export function buildMap(id: MapId = 'facility'): MapDef {
  return id === 'metro' ? buildMetro() : buildFacility();
}

export const MAP_IDS: MapId[] = ['facility', 'metro'];
export const MAP_NAME: Record<MapId, string> = { facility: 'THE FACILITY', metro: 'BLACKWATER METRO' };

function buildFacility(): MapDef {
  const c = new Carver();
  const doors: Door[] = [];

  // horizontal neck (E/W passage) + a vertical door filling its full height
  const hneck = (xL: number, xR: number, y0: number, y1: number, minWave: number, cost = 0): void => {
    c.rect(xL, y0, xR, y1);
    doors.push({ x: px((xL + xR) / 2) - 12, y: px(y0), w: 24, h: px(y1 - y0), open: false, minWave, cost });
  };
  // vertical neck (N/S passage) + a horizontal door filling its full width
  const vneck = (x0: number, x1: number, yT: number, yB: number, minWave: number, cost = 0): void => {
    c.rect(x0, yT, x1, yB);
    doors.push({ x: px(x0), y: px((yT + yB) / 2) - 12, w: px(x1 - x0), h: 24, open: false, minWave, cost });
  };

  // ── chambers ──────────────────────────────────────────────────────────────
  c.octagon(58, 24, 86, 40, 5); // LOBBY (start)
  c.octagon(40, 4, 106, 20, 6); // GRAND HALL (behind D6)
  c.fill(58, 8, 62, 12); // hall training pillars
  c.fill(84, 8, 88, 12);
  c.rect(4, 23, 48, 42); // WEST WING
  c.rect(96, 23, 140, 42); // EAST WING
  c.rect(4, 4, 22, 20); // PARKING (NW)
  c.rect(122, 4, 140, 20); // WAREHOUSE (NE)
  c.rect(8, 46, 140, 53); // SEWER service tunnel (full width; overlaps cave + generator)
  c.disc(15, 56, 6); // CAVE collapse (SW) — organic, opens straight into the sewer
  c.disc(23, 54, 5);
  c.disc(10, 60, 4);
  c.rect(116, 52, 140, 62); // GENERATOR room (SE) — top row overlaps the sewer
  c.rect(54, 57, 90, 62); // #35 THE VAULT under the sewer — sealed until the quest opens it

  // ── necks + doors (each door fills its neck exactly) ────────────────────────
  // Pay-to-open doors (COD debris): buy your way deeper.
  vneck(70, 74, 20, 24, 0, 1250); // D6: lobby ↔ hall (leads to power/PaP)
  hneck(48, 58, 30, 33, 0, 750); // D1: lobby ↔ west wing
  hneck(86, 96, 30, 33, 0, 750); // D2: lobby ↔ east wing
  vneck(70, 74, 40, 46, 0, 1000); // D5: lobby ↔ sewer
  vneck(10, 14, 20, 23, 0, 750); // parking ↔ west wing
  vneck(129, 133, 20, 23, 0, 750); // warehouse ↔ east wing
  vneck(24, 28, 42, 46, 0, 1000); // west wing ↔ sewer (loop)
  vneck(116, 120, 42, 46, 0, 1000); // east wing ↔ sewer (loop)
  const vaultDoor = doors.length;
  vneck(70, 74, 53, 57, QUEST_LOCK_WAVE, 0); // #35 sewer ↔ vault: only the quest's valves open it
  // cave + generator open directly into the sewer (organic mouths, no doors)

  // ── clutter (solid cover, de-boxes the rooms) ───────────────────────────────
  // Each block is a real object the render layer draws over it (wrecked cars, crate
  // stacks, lab benches, gurneys …); its footprint follows the object's shape.
  const clutter: [number, number, number, number, ClutterKind][] = [
    [8, 8, 11, 10, 'car'], [14, 5, 16, 8, 'car'], [9, 15, 12, 17, 'car'], // parking
    [126, 8, 128, 10, 'crates'], [132, 14, 134, 16, 'crates'], [137, 7, 139, 9, 'crates'], // warehouse
    [12, 27, 14, 29, 'bench'], [20, 33, 22, 35, 'bench'], [30, 26, 32, 28, 'bench'], [40, 36, 42, 38, 'bench'], // west wing (lab)
    [104, 27, 106, 30, 'gurney'], [114, 33, 116, 36, 'gurney'], [124, 26, 126, 29, 'gurney'], [134, 36, 136, 39, 'gurney'], // east wing (ward)
    [50, 8, 52, 10, 'planter'], [94, 8, 96, 10, 'planter'], [70, 14, 74, 16, 'counter'], // hall
    [66, 29, 68, 31, 'planter'], [76, 34, 78, 36, 'crates'], // lobby
    [46, 48, 48, 50, 'barrels'], [72, 48, 74, 50, 'barrels'], [108, 48, 110, 50, 'barrels'], // sewer (clear of spawn zones)
    [122, 55, 124, 58, 'generator'], [134, 55, 136, 58, 'generator'], // generator
    [66, 17, 67, 18, 'firebarrel'], [19, 13, 20, 14, 'firebarrel'], [17, 58, 18, 59, 'firebarrel'], // burn barrels (lit)
  ];
  // #35 perk machines: one solid cell each (cover too), drawn as the machine, used from any side
  for (const [, mx, my] of MACHINE_SPOTS) clutter.push([mx, my, mx + 1, my + 1, 'machine']);
  clutter.push([BENCH[0], BENCH[1], BENCH[0] + 1, BENCH[1] + 1, 'workbench']); // #35 the quest workbench (warehouse)
  for (const [a, b, d, e] of clutter) c.fill(a, b, d, e);

  return {
    id: 'facility',
    name: MAP_NAME.facility,
    look: { floor: 'floor', wall: 'wall', face: 'wallface_facility' },
    width: COLS * CELL,
    height: ROWS * CELL,
    walls: c.toWalls(),
    clutter: clutter.map(([a, b, d, e, kind]) => ({ x: px(a), y: px(b), w: px(d - a), h: px(e - b), kind })),
    doors,
    spawnZones: [
      { x: px(64) + 30, y: px(27) + 30, minWave: 1 }, // lobby
      { x: px(80) + 30, y: px(37) + 30, minWave: 1 },
      { x: px(16) + 30, y: px(32) + 30, minWave: 2 }, // west wing
      { x: px(10) + 30, y: px(10) + 30, minWave: 2 }, // parking
      { x: px(128) + 30, y: px(32) + 30, minWave: 2 }, // east wing
      { x: px(131) + 30, y: px(10) + 30, minWave: 2 }, // warehouse
      { x: px(20) + 30, y: px(48) + 30, minWave: 3 }, // sewer
      { x: px(100) + 30, y: px(48) + 30, minWave: 3 },
      { x: px(14) + 30, y: px(56) + 30, minWave: 3 }, // cave
      { x: px(128) + 30, y: px(57) + 30, minWave: 3 }, // generator
      { x: px(48) + 30, y: px(10) + 30, minWave: 6 }, // hall (only once D6 opens)
      { x: px(98) + 30, y: px(10) + 30, minWave: 6 },
    ],
    playerStart: { x: px(72) + 30, y: px(32) + 30 },
    // deep in the generator room (SE), reachable via the sewer — the run's exit
    extractionPoint: { x: px(130) + 30, y: px(57) + 30 },
    // A8 defend: the generator sits in the LOBBY beside the spawn, so the squad
    // holds a defensible starting room from wave 1 rather than a gated deep room.
    generatorPoint: { x: px(78) + 30, y: px(30) + 30 },
    interactables: buildInteractables(),
    props: buildProps(),
    quest: {
      // five of these get a part each run (seeded): three transmitter parts + the turret's two
      spots: [[20, 30], [33, 38], [110, 36], [130, 26], [8, 12], [50, 14], [96, 14], [40, 50], [100, 50], [14, 58], [128, 60]].map(([x, y]) => ({ x: px(x) + 30, y: px(y) + 30 })),
      bench: { x: px(BENCH[0]) + 30, y: px(BENCH[1]) + 30 },
      valves: [{ x: px(63) + 30, y: px(49) + 30 }, { x: px(81) + 30, y: px(49) + 30 }],
      vault: { x: px(54), y: px(57), w: px(36), h: px(5) },
      door: vaultDoor,
      tx: { x: px(72), y: px(59) + 30 },
    },
  };
}

/** #35 the quest workbench (warehouse, cell coords). */
const BENCH: [number, number] = [134, 10];

/**
 * Breakable props on open floor (cell coords, centred in the cell): red barrels
 * where the fights happen (some in pairs so one blast sets off the next) and
 * supply crates tucked along the walls. Kept off doors, spawns and buyables —
 * tests/sim/props.test.ts checks every room still paths with all of them standing.
 */
function buildProps(): PropSpot[] {
  const B = (cx: number, cy: number): PropSpot => ({ kind: 'barrel', x: px(cx) + 30, y: px(cy) + 30 });
  const K = (cx: number, cy: number): PropSpot => ({ kind: 'crate', x: px(cx) + 30, y: px(cy) + 30 });
  return [
    // lobby
    B(60, 35), K(67, 38), K(83, 31),
    // west wing (lab) + parking
    B(26, 38), B(44, 25), K(7, 24), K(36, 31), K(17, 40), B(6, 18), K(19, 12),
    // east wing (ward) + warehouse
    B(101, 40), B(137, 25), K(110, 24), K(127, 40), K(121, 31), B(124, 18), B(126, 18), K(125, 5), K(138, 12),
    // grand hall
    B(45, 16), K(47, 12), B(100, 15), K(78, 6),
    // sewer, cave, generator
    B(36, 51), B(38, 52), K(56, 47), K(84, 47), B(92, 51), K(20, 57), B(118, 61), B(138, 60), K(131, 61),
  ];
}

/** #35 — where each perk machine stands (cell coords): one per wing, LIFELINE in the lobby. */
const MACHINE_SPOTS: [MachinePerk, number, number][] = [
  ['lifeline', 62, 32], // lobby (no power needed)
  ['ironhide', 8, 37], // west wing
  ['quickhands', 136, 33], // east wing
  ['hairtrigger', 54, 6], // grand hall
  ['stride', 18, 8], // parking
  ['deadeye', 60, 50], // sewer
];

/** COD buyables placed on open floor across the building. */
function buildInteractables(): Interactable[] {
  const P = (cx: number, cy: number) => ({ x: px(cx) + 30, y: px(cy) + 30 });
  const machines: Interactable[] = MACHINE_SPOTS.map(([perk, mx, my]) => ({
    kind: 'perkmachine',
    ...P(mx, my),
    cost: MACHINES[perk].cost,
    label: MACHINES[perk].name,
    perk,
    needsPower: MACHINES[perk].needsPower,
  }));
  const boxHomes = [P(80, 28), P(20, 34), P(122, 34), P(72, 12)]; // lobby / wings / hall
  return [
    // Mystery Box — starts in the lobby, teleports between the homes on a teddy
    { kind: 'mysterybox', ...boxHomes[0], cost: 950, label: 'Mystery Box', boxUses: 0, homes: boxHomes },
    // wall guns near the early rooms (a leg-up, but you must travel + pay)
    { kind: 'wallbuy', ...P(62, 26), cost: 900, label: 'Shotgun', weapon: 'shotgun' },
    { kind: 'wallbuy', ...P(10, 28), cost: 650, label: 'SMG', weapon: 'smg' },
    { kind: 'wallbuy', ...P(132, 28), cost: 1600, label: 'Machine Gun', weapon: 'machinegun' },
    // power switch (sewer) gates the Pack-a-Punch
    { kind: 'power', ...P(70, 49), cost: 0, label: 'Power' },
    // Pack-a-Punch — deep in the generator room, needs power
    { kind: 'packapunch', ...P(124, 57), cost: 5000, label: 'Pack-a-Punch', needsPower: true },
    ...machines,
    { kind: 'bench', ...P(BENCH[0], BENCH[1]), cost: 0, label: 'Workbench' }, // #35 builds the transmitter / the turret
  ];
}

/**
 * Rects that currently block movement, bullets and sight: all walls + still-closed
 * doors + every alive barricade (A7). Because movement, the flow field and LOS all
 * read this list, a placed barricade automatically reroutes enemies AROUND it and
 * stops players/bullets — no extra wiring needed anywhere else.
 */
export function mapSolids(state: GameState): Wall[] {
  const solids: Wall[] = state.walls.slice();
  for (const d of state.doors) {
    if (!d.open) solids.push({ x: d.x, y: d.y, w: d.w, h: d.h });
  }
  for (const r of propSolids(state)) solids.push(r); // standing crates + barrels (#33)
  const half = BARRICADE_SIZE / 2;
  for (const dp of state.deployables) {
    if (dp.kind === 'barricade' && (dp.hp ?? 0) > 0) {
      solids.push({ x: dp.x - half, y: dp.y - half, w: BARRICADE_SIZE, h: BARRICADE_SIZE });
    }
  }
  return solids;
}

/**
 * Doors swing open (permanently) once the player is close enough — but gate
 * doors stay locked until their wave milestone (CoD-style progression).
 */
export function updateDoors(state: GameState): void {
  for (const d of state.doors) {
    if (d.open) continue;
    if (d.cost > 0) continue; // pay-doors open via `use` (see cod.ts), not proximity
    if (d.minWave > 0 && state.wave.index < d.minWave) continue; // still sealed
    const cx = d.x + d.w / 2;
    const cy = d.y + d.h / 2;
    const reach = DOOR_OPEN_RADIUS + Math.max(d.w, d.h) / 2;
    // any standing player can open it
    const near = state.players.some((p) => {
      if (!p.alive || p.downed || p.away) return false;
      const dx = p.pos.x - cx;
      const dy = p.pos.y - cy;
      return dx * dx + dy * dy <= reach * reach;
    });
    if (near) d.open = true;
  }
}

// ── #35 BLACKWATER METRO ─────────────────────────────────────────────────────
/**
 * An abandoned subway station (same 144×64-cell footprint as the Facility):
 * the TICKET HALL up top is the wave-1 space; two stairwells (pay doors) drop to
 * the NORTH PLATFORM; the TRACK BED (two lines, parked train cars as cover) runs the
 * whole width into tunnel mouths at both ends; the SOUTH PLATFORM leads to the
 * FLOODED LINE (SW), the SERVICE ROOM (power) and the DEPOT (Pack-a-Punch, the exit).
 * Staff OFFICES hang off both ends of the north platform.
 */
function buildMetro(): MapDef {
  const c = new Carver();
  const doors: Door[] = [];
  const hneck = (xL: number, xR: number, y0: number, y1: number, minWave: number, cost = 0): void => {
    c.rect(xL, y0, xR, y1);
    doors.push({ x: px((xL + xR) / 2) - 12, y: px(y0), w: 24, h: px(y1 - y0), open: false, minWave, cost });
  };
  const vneck = (x0: number, x1: number, yT: number, yB: number, minWave: number, cost = 0): void => {
    c.rect(x0, yT, x1, yB);
    doors.push({ x: px(x0), y: px((yT + yB) / 2) - 12, w: px(x1 - x0), h: 24, open: false, minWave, cost });
  };
  void hneck;
  // ── chambers ──
  c.octagon(54, 5, 90, 20, 5); // TICKET HALL (start)
  c.rect(6, 5, 26, 18); // NW OFFICES
  c.rect(118, 5, 138, 18); // NE OFFICES
  c.rect(4, 26, 140, 32); // NORTH PLATFORM
  c.rect(2, 32, 142, 40); // TRACK BED — out into the tunnels at both ends
  c.rect(4, 40, 140, 46); // SOUTH PLATFORM
  c.rect(6, 50, 50, 61); // FLOODED LINE (SW)
  c.rect(60, 50, 84, 58); // SERVICE ROOM
  c.rect(92, 50, 140, 61); // DEPOT (SE)
  c.rect(54, 60, 90, 63); // #45 THE SIDING under the service room: the rescue car (LAST TRAIN), locked until the levers are thrown
  // platform pillars (rock): a colonnade down both platforms
  for (let x = 12; x < 136; x += 12) {
    c.fill(x, 28, x + 1, 30);
    c.fill(x, 42, x + 1, 44);
  }
  // ── stairs + doors ──
  vneck(62, 66, 20, 26, 0, 750); // ticket hall ↔ north platform (west stairs)
  vneck(78, 82, 20, 26, 0, 750); // ticket hall ↔ north platform (east stairs)
  vneck(14, 18, 18, 26, 0, 750); // NW offices ↔ north platform
  vneck(126, 130, 18, 26, 0, 750); // NE offices ↔ north platform
  vneck(26, 30, 46, 50, 0, 1000); // south platform ↔ flooded line
  vneck(70, 74, 46, 50, 0, 1000); // south platform ↔ service room
  vneck(114, 118, 46, 50, 0, 1000); // south platform ↔ depot
  const sidingDoor = doors.length;
  vneck(70, 74, 58, 60, QUEST_LOCK_WAVE, 0); // #45 service room ↔ the siding: only the quest's levers open it
  // ── clutter: parked train cars on the SOUTH line (#45 the north line is live — the train runs it),
  //    turnstiles, booths, platform seats, depot gear ──
  const clutter: [number, number, number, number, ClutterKind][] = [
    [20, 37, 34, 39, 'train'], [52, 37, 66, 39, 'train'], [90, 37, 104, 39, 'train'], [122, 37, 136, 39, 'train'],
    [59, 16, 62, 17, 'turnstile'], [82, 16, 85, 17, 'turnstile'],
    [57, 8, 59, 10, 'booth'], [85, 8, 87, 10, 'booth'],
    [30, 27, 33, 28, 'seats'], [100, 27, 103, 28, 'seats'], [44, 44, 47, 45, 'seats'], [94, 44, 97, 45, 'seats'],
    [9, 9, 11, 11, 'bench'], [20, 13, 22, 15, 'bench'], [122, 9, 124, 11, 'bench'], [133, 13, 135, 15, 'bench'], // office desks
    [97, 56, 99, 59, 'generator'], [135, 52, 137, 55, 'crates'], [106, 53, 108, 55, 'crates'], // depot
    [36, 55, 38, 57, 'crates'], [14, 52, 16, 54, 'barrels'], // flooded line
    [METRO_BENCH[0], METRO_BENCH[1], METRO_BENCH[0] + 1, METRO_BENCH[1] + 1, 'workbench'], // #45 LAST TRAIN's bench (depot)
    [66, 9, 67, 10, 'firebarrel'], [44, 58, 45, 59, 'firebarrel'], // burn barrels (lit)
  ];
  for (const [, mx, my] of METRO_MACHINES) clutter.push([mx, my, mx + 1, my + 1, 'machine']);
  for (const [a, b, d, e] of clutter) c.fill(a, b, d, e);
  const P = (cx: number, cy: number) => ({ x: px(cx) + 30, y: px(cy) + 30 });
  const boxHomes = [P(68, 12), P(40, 29), P(100, 42), P(104, 57)];
  const B = (cx: number, cy: number): PropSpot => ({ kind: 'barrel', x: px(cx) + 30, y: px(cy) + 30 });
  const K = (cx: number, cy: number): PropSpot => ({ kind: 'crate', x: px(cx) + 30, y: px(cy) + 30 });
  return {
    id: 'metro',
    name: MAP_NAME.metro,
    look: { floor: 'floor_platform', wall: 'wall_metro', face: 'wallface_metro' },
    width: COLS * CELL,
    height: ROWS * CELL,
    walls: c.toWalls(),
    clutter: clutter.map(([a, b, d, e, kind]) => ({ x: px(a), y: px(b), w: px(d - a), h: px(e - b), kind })),
    doors,
    spawnZones: [
      { ...P(60, 8), minWave: 1 }, // ticket hall
      { ...P(84, 17), minWave: 1 },
      { ...P(8, 28), minWave: 2 }, // platform ends
      { ...P(136, 30), minWave: 2 },
      { ...P(3, 36), minWave: 2 }, // tunnel mouths
      { ...P(140, 35), minWave: 2 },
      { ...P(8, 44), minWave: 2 },
      { ...P(136, 43), minWave: 2 },
      { ...P(8, 7), minWave: 2 }, // offices
      { ...P(136, 7), minWave: 2 },
      { ...P(20, 59), minWave: 3 }, // flooded line
      { ...P(80, 56), minWave: 3 }, // service room
      { ...P(138, 59), minWave: 3 }, // depot
    ],
    playerStart: P(72, 13),
    extractionPoint: P(128, 58), // the depot's loading dock
    // #45 the live line (north line, rows 33-34), tunnel mouth to tunnel mouth
    track: { x0: px(2), x1: px(142), y0: px(33), y1: px(35) },
    // #45 LAST TRAIN: coupling parts → the depot bench → both switch levers → the siding → hold the car → board it
    quest: {
      kind: 'lasttrain',
      spots: [[14, 10], [130, 10], [86, 14], [100, 29], [20, 44], [30, 56], [66, 54], [120, 58]].map(([x, y]) => ({ x: px(x) + 30, y: px(y) + 30 })),
      bench: P(METRO_BENCH[0], METRO_BENCH[1]),
      valves: [P(42, 30), P(42, 42)], // one lever per platform: the live line runs between them
      vault: { x: px(54), y: px(60), w: px(36), h: px(3) },
      door: sidingDoor,
      tx: { x: px(72), y: px(61) + 30 },
      evac: { x: px(72), y: px(61) + 30 },
    },
    generatorPoint: P(80, 11),
    interactables: [
      { kind: 'mysterybox', ...boxHomes[0], cost: 950, label: 'Mystery Box', boxUses: 0, homes: boxHomes },
      { kind: 'wallbuy', ...P(56, 13), cost: 900, label: 'Shotgun', weapon: 'shotgun' },
      { kind: 'wallbuy', ...P(8, 15), cost: 650, label: 'SMG', weapon: 'smg' },
      { kind: 'wallbuy', ...P(60, 44), cost: 1600, label: 'Machine Gun', weapon: 'machinegun' },
      { kind: 'power', ...P(72, 51), cost: 0, label: 'Power' },
      { kind: 'packapunch', ...P(124, 55), cost: 5000, label: 'Pack-a-Punch', needsPower: true },
      { kind: 'bench', ...P(METRO_BENCH[0], METRO_BENCH[1]), cost: 0, label: 'Workbench' }, // #45 rigs the coupling / the turret
      ...METRO_MACHINES.map(([perk, mx, my]): Interactable => ({ kind: 'perkmachine', ...P(mx, my), cost: MACHINES[perk].cost, label: MACHINES[perk].name, perk, needsPower: MACHINES[perk].needsPower })),
    ],
    props: [
      B(66, 18), K(76, 7), K(88, 14),
      B(26, 28), K(50, 30), B(70, 27), B(71, 28), K(118, 30), B(132, 27),
      B(40, 36), K(60, 36), B(96, 36), K(114, 36), B(140, 37),
      K(16, 41), B(38, 43), K(80, 41), B(82, 42), K(126, 44),
      K(12, 8), B(16, 6), K(120, 15), B(136, 10),
      B(22, 52), K(30, 59), B(46, 54),
      K(64, 56), B(82, 52),
      B(96, 52), B(97, 52), K(110, 59), K(132, 51), B(120, 52),
    ],
  };
}

/** #45 LAST TRAIN's workbench (depot, cell coords). */
const METRO_BENCH: [number, number] = [101, 52];

/** #35 the metro's perk machines (cell coords). */
const METRO_MACHINES: [MachinePerk, number, number][] = [
  ['lifeline', 84, 12], // ticket hall
  ['ironhide', 23, 8], // NW offices
  ['quickhands', 121, 7], // NE offices
  ['hairtrigger', 90, 27], // north platform
  ['stride', 20, 41], // south platform
  ['deadeye', 40, 52], // flooded line
];
