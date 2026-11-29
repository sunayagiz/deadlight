import { makeProps, newStats, type PropSpot } from './props';
import { DIFFICULTY, FRAG_START, GENERATOR_HP, PLAYER_MAX_HP, WAVE_INTERMISSION } from '../config';
import type { Difficulty, Door, GameMode, GameState, Interactable, PlayerInput, PlayerState, SpawnZone, Wall } from './types';

export function createPlayer(x: number, y: number, difficulty: Difficulty = 'normal'): PlayerState {
  return {
    pos: { x, y },
    vel: { x: 0, y: 0 },
    aimAngle: 0,
    hp: PLAYER_MAX_HP,
    weapon: 'pistol',
    owned: ['pistol', 'katana'], // start with a sidearm and a blade; find the rest as loot
    ammo: {},
    spin: 0,
    meleeSwing: 0,
    fireCooldown: 0,
    dash: { timeLeft: 0, cooldownLeft: 0, dirX: 1, dirY: 0 },
    alive: true,
    downed: false,
    bleedout: 0,
    reviveProgress: 0,
    selfReviveCharges: DIFFICULTY[difficulty].revives, // #35: EASY 3 … HARDCORE 0
    catalysts: 0,
    mag: {},
    reload: 0,
    reloadW: '',
    sinceFire: 99,
    stats: newStats(),
    throwKind: 'frag',
    throws: FRAG_START,
    throwCd: 0,
    drinks: [],
  };
}

export function createGameState(
  walls: Wall[],
  spawnZones: SpawnZone[] = [],
  doors: Door[] = [],
  playerStart: { x: number; y: number } = { x: 480, y: 270 },
  dims: { width: number; height: number } = { width: 960, height: 540 },
  numPlayers = 1,
  extractPoint: { x: number; y: number } = { x: dims.width - 220, y: dims.height - 220 },
  interactables: Interactable[] = [],
  mode: GameMode = 'endless', // A8: run objective; endless keeps every existing entry point unchanged
  generatorPoint: { x: number; y: number } = playerStart, // A8: defend-mode generator location
  props: PropSpot[] = [], // #33: breakable crates + explosive barrels
  difficulty: Difficulty = 'normal', // #35
): GameState {
  // fan the co-op squad out slightly around the start so they don't stack
  const players = Array.from({ length: Math.max(1, numPlayers) }, (_, i) => {
    const a = (i / 4) * Math.PI * 2;
    return createPlayer(playerStart.x + Math.cos(a) * 26 * (i > 0 ? 1 : 0), playerStart.y + Math.sin(a) * 26 * (i > 0 ? 1 : 0), difficulty);
  });
  return {
    time: 0,
    mode,
    // Defend: stand up the generator at its fixed point with full HP. Other modes carry no objective.
    objective:
      mode === 'defend'
        ? { x: generatorPoint.x, y: generatorPoint.y, hp: GENERATOR_HP, maxHp: GENERATOR_HP }
        : null,
    mapW: dims.width,
    mapH: dims.height,
    players,
    player: players[0],
    bullets: [],
    nextBulletId: 1,
    crits: [],
    nextCritId: 1,
    enemies: [],
    nextEnemyId: 1,
    loot: [],
    nextLootId: 1,
    pings: [],
    nextPingId: 1,
    wave: {
      index: 1,
      phase: 'intermission', // start with a short breather before wave 1
      timer: WAVE_INTERMISSION,
      spawnQueue: [],
      spawnCooldown: 0,
      killsThisWave: 0,
      spawnCursor: 0,
    },
    spawnZones: [...spawnZones],
    walls: [...walls], // copy: each GameState must be an independent snapshot (netcode)
    doors: doors.map((d) => ({ ...d })),
    intensity: 0,
    zedTime: 0,
    zedCharge: 0,
    director: { peaked: false, relaxT: 0, hpRef: players.reduce((s, p) => s + p.hp, 0) },
    gameOver: false,
    won: false,
    totalKills: 0,
    cash: 0,
    perks: {},
    perkDraft: null,
    rerollCount: 0,
    banished: [],
    extractPoint: { ...extractPoint },
    extraction: null,
    interactables: interactables.map((it) => ({ ...it })),
    powerups: [],
    nextPowerUpId: 1,
    powerOn: false,
    instaKillT: 0,
    doublePtsT: 0,
    fireSaleT: 0,
    papTier: {},
    dogRound: false,
    notice: '',
    noticeT: 0,
    boxReveal: null,
    deployables: [],
    nextDeployableId: 1,
    props: makeProps(props),
    thrown: [],
    nextThrownId: 1,
    hazards: [],
    nextHazardId: 1,
    papElem: {},
    zaps: [],
    nextZapId: 1,
    special: null,
    difficulty,
    shocks: [],
    nextShockId: 1,
    chats: [],
    nextChatId: 1,
    quest: null,
    lagHistory: { frames: [] }, // B10: host-only rolling enemy-position buffer (never serialized)
  };
}

export function emptyInput(): PlayerInput {
  return {
    moveX: 0,
    moveY: 0,
    aimWorldX: 0,
    aimWorldY: 0,
    fire: false,
    dash: false,
    sprint: false,
    weaponSlot: -1,
    weaponCycle: 0,
    buy: -1,
    perk: -1,
    reroll: false,
    banish: -1,
    use: false,
    ability: false,
    ping: null,
    place: null,
    reload: false,
    throwAt: null,
    chat: -1,
    viewTick: 0, // B10: no view stamp → host/solo/live → no lag compensation
  };
}
