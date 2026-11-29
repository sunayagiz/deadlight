import type {
  QuestState,
  ChatEvent,
  Difficulty,
  ShockRing,
  SpecialRound,
  Element,
  Hazard,
  ThrownState,
  ZapEvent,
  BulletState,
  CritEvent,
  Deployable,
  DraftOption,
  EnemyState,
  ExtractionState,
  GameMode,
  GameState,
  Interactable,
  ObjectiveState,
  LootState,
  PingState,
  PlayerState,
  PowerUp,
  WaveState,
  WeaponId,
} from '../sim/types';

/**
 * Host→guest snapshot: only the DYNAMIC state. Walls/spawn zones/map size are
 * static and identical on both ends (both call buildMap()), so they're never
 * sent — keeping messages small enough to broadcast every tick.
 */
export interface Snapshot {
  t: number; // sim time
  cid?: (string | null)[]; // #45 each slot's device id (a guest that takes over hands slots back by it)
  ep?: number; // #45 the room's hand-over count
  hs?: number; // #45 the host's own slot
  over: boolean;
  players: PlayerState[];
  enemies: EnemyState[];
  bullets: BulletState[];
  loot: LootState[];
  pings: PingState[]; // active co-op pings
  npi: number; // nextPingId
  doors: boolean[]; // open flags, index-aligned with state.doors
  wave: WaveState;
  nb: number; // nextBulletId
  ne: number;
  nl: number;
  won: boolean;
  tk: number; // totalKills (co-op score display)
  cash: number;
  perks: Record<string, number>;
  draft: DraftOption[] | null; // perkDraft (each option carries id + rolled rarity)
  rr: number; // rerollCount (drives the reroll cost on guests)
  ban: string[]; // banished perk ids
  extract: ExtractionState | null;
  mode: GameMode; // A8: run objective (set at run start; host defines the match)
  obj: ObjectiveState | null; // A8: defend-mode generator (hp bar) — null in endless/extraction
  inter: Interactable[]; // buyables (mystery box moves, so send them)
  pups: PowerUp[];
  power: boolean;
  ik: number; // instaKillT
  dp: number; // doublePtsT
  fs: number; // fireSaleT
  papTier: Record<string, number>; // B7: weapon id → Pack-a-Punch tier (0..3)
  dog: boolean;
  notice: string;
  noticeT: number;
  boxR: { weapon: WeaponId; t: number } | null;
  int: number; // AI Director intensity 0..1 (B5 dynamic music reads it client-side)
  zt: number; // A9: zedTime — slow-mo seconds remaining (all clients slow identically)
  zc: number; // A9: zedCharge — 0..1 meter (all clients render the same HUD gauge)
  dep: Deployable[]; // A7: placed barricades + traps (all clients render them)
  ndep: number; // nextDeployableId
  crits: CritEvent[]; // rolling headshot log (guests pop HEADSHOT cues off new ids)
  nci: number; // nextCritId
  pr?: number[]; // #33: breakable prop hp, index-aligned with state.props (the set itself is static)
  prl?: number[]; // #33: last hitter slot per prop (blast credit)
  // #35 content pack
  th?: ThrownState[]; // thrown grenades / molotovs / lures
  nth?: number;
  hz?: Hazard[]; // fire / acid pools
  nhz?: number;
  pe?: Record<string, Element>; // Pack-a-Punch element per weapon
  zp?: ZapEvent[]; // rolling shock-arc log
  nzp?: number;
  sp?: SpecialRound | null; // this wave's twist
  df?: Difficulty;
  sk?: ShockRing[]; // Warden shockwaves
  nsk?: number;
  ch?: ChatEvent[]; // quick-chat log
  nch?: number;
  nm?: string[]; // survivors' titles by slot (co-op name tags)
  qs?: QuestState | null; // #35 the main quest
  tr?: import('../sim/types').TrainState | null; // #45 the metro train
}

export function snapshot(s: GameState): Snapshot {
  return {
    t: s.time,
    over: s.gameOver,
    players: s.players,
    enemies: s.enemies,
    bullets: s.bullets,
    loot: s.loot,
    pings: s.pings,
    npi: s.nextPingId,
    doors: s.doors.map((d) => d.open),
    wave: s.wave,
    nb: s.nextBulletId,
    ne: s.nextEnemyId,
    nl: s.nextLootId,
    won: s.won,
    tk: s.totalKills,
    cash: s.cash,
    perks: s.perks,
    draft: s.perkDraft,
    rr: s.rerollCount,
    ban: s.banished,
    extract: s.extraction,
    mode: s.mode,
    obj: s.objective,
    inter: s.interactables,
    pups: s.powerups,
    power: s.powerOn,
    ik: s.instaKillT,
    dp: s.doublePtsT,
    fs: s.fireSaleT,
    papTier: s.papTier,
    dog: s.dogRound,
    notice: s.notice,
    noticeT: s.noticeT,
    boxR: s.boxReveal,
    int: s.intensity,
    zt: s.zedTime,
    zc: s.zedCharge,
    dep: s.deployables,
    ndep: s.nextDeployableId,
    crits: s.crits,
    nci: s.nextCritId,
    pr: s.props.map((p) => Math.ceil(p.hp)),
    prl: s.props.map((p) => p.lh),
    th: s.thrown,
    nth: s.nextThrownId,
    hz: s.hazards,
    nhz: s.nextHazardId,
    pe: s.papElem,
    zp: s.zaps,
    nzp: s.nextZapId,
    sp: s.special,
    df: s.difficulty,
    sk: s.shocks,
    nsk: s.nextShockId,
    ch: s.chats,
    nch: s.nextChatId,
    qs: s.quest,
    tr: s.train ?? null,
  };
}

/** Apply a snapshot onto a guest's local state (which already holds the static map). */
export function applySnapshot(s: GameState, snap: Snapshot): void {
  s.time = snap.t;
  s.gameOver = snap.over;
  s.players = snap.players;
  s.player = snap.players[0];
  s.enemies = snap.enemies;
  s.bullets = snap.bullets;
  s.loot = snap.loot;
  s.pings = snap.pings;
  s.nextPingId = snap.npi;
  snap.doors.forEach((open, i) => {
    if (s.doors[i]) s.doors[i].open = open;
  });
  s.wave = snap.wave;
  s.nextBulletId = snap.nb;
  s.nextEnemyId = snap.ne;
  s.nextLootId = snap.nl;
  s.won = snap.won;
  s.totalKills = snap.tk;
  s.cash = snap.cash;
  s.perks = snap.perks;
  s.perkDraft = snap.draft;
  s.rerollCount = snap.rr;
  s.banished = snap.ban;
  s.extraction = snap.extract;
  s.mode = snap.mode;
  s.objective = snap.obj;
  s.interactables = snap.inter;
  s.powerups = snap.pups;
  s.powerOn = snap.power;
  s.instaKillT = snap.ik;
  s.doublePtsT = snap.dp;
  s.fireSaleT = snap.fs;
  s.papTier = snap.papTier;
  s.dogRound = snap.dog;
  s.notice = snap.notice;
  s.noticeT = snap.noticeT;
  s.boxReveal = snap.boxR;
  s.intensity = snap.int;
  s.zedTime = snap.zt;
  s.crits = snap.crits ?? [];
  s.nextCritId = snap.nci ?? s.nextCritId;
  s.zedCharge = snap.zc;
  s.deployables = snap.dep;
  s.nextDeployableId = snap.ndep;
  s.thrown = snap.th ?? [];
  s.nextThrownId = snap.nth ?? s.nextThrownId;
  s.hazards = snap.hz ?? [];
  s.nextHazardId = snap.nhz ?? s.nextHazardId;
  s.papElem = snap.pe ?? {};
  s.zaps = snap.zp ?? [];
  s.nextZapId = snap.nzp ?? s.nextZapId;
  s.special = snap.sp ?? null;
  s.difficulty = snap.df ?? s.difficulty;
  s.shocks = snap.sk ?? [];
  s.nextShockId = snap.nsk ?? s.nextShockId;
  s.chats = snap.ch ?? [];
  s.nextChatId = snap.nch ?? s.nextChatId;
  s.quest = snap.qs ?? null;
  s.train = snap.tr ?? null;
  snap.pr?.forEach((hp, i) => {
    if (s.props[i]) {
      s.props[i].hp = hp;
      s.props[i].lh = snap.prl?.[i] ?? -1;
    }
  });
}

// Wire messages
export type NetMsg =
  | { t: 'hello'; id: string; title?: string } // #35 guest → host: who I am (a rejoin gets its old slot back)
  | { t: 'hb' } // #35 guest heartbeat (once a second) — silence means the guest is gone
  | { t: 'welcome'; you: number } // host tells a guest its player slot
  | { t: 'start'; players: number; map?: import('../sim/types').MapId } // host started the match (sent again to anyone joining mid-match); #35 + the map
  | { t: 'snap'; s: Snapshot } // host→guest per-tick state
  | { t: 'input'; i: import('../sim/types').PlayerInput }; // guest→host per-tick intent
