export interface Vec2 {
  x: number;
  y: number;
}

/** Everything the simulation is allowed to know about a player's intent for one tick. */
export interface PlayerInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimWorldX: number; // cursor position in world coords
  aimWorldY: number;
  fire: boolean;
  dash: boolean;
  sprint: boolean;
  weaponSlot: number; // equip owned[slot] this tick; -1 = no change
  weaponCycle: number; // cycle owned weapons: -1 prev, +1 next, 0 none
  buy: number; // shop purchase index this tick (intermission only); -1 = none
  perk: number; // perk-draft choice this tick (0..PERK_CHOICES-1); -1 = none
  reroll: boolean; // reroll the current perk draft for cash this tick (intermission only)
  banish: number; // banish draft option i (0..PERK_CHOICES-1) from the run's pool; -1 = none
  use: boolean; // interact with the nearest buyable (door/box/PaP/wall/power) this tick
  ability: boolean; // A9: trigger Zed-Time this tick (fires only when the shared meter is full)
  ping: { x: number; y: number } | null; // world point the player pinged this tick; null = no ping
  place: { x: number; y: number; kind: DeployableKind } | null; // A7: request to build a deployable at a world point; null = none
  reload: boolean; // start a reload of the equipped weapon this tick (R / tap the weapon panel); auto-reload also kicks in when empty or idle
  throwAt?: { x: number; y: number } | null; // #35: lob the held throwable at this world point this tick (one-shot)
  chat?: number; // #35: quick-chat phrase index this tick (one-shot); -1 / absent = none
  viewTick: number; // B10: sim tick of the snapshot the sender was viewing when it built this input. A guest stamps its last-applied snapshot tick; the host derives per-bullet rewind (lag) from currentTick - viewTick. 0 = live/host/solo view → no rewind. Off-wire host-internal derivation; carried on the input only.
}

/**
 * B6 — draft rarity tier (RoR2 / Killing-Floor style). Each draft option rolls a
 * rarity via the threaded rng; the rarity decides HOW MANY perk levels the pick
 * grants (see LEVELS_FOR in config). Weighted heavily toward `common`.
 */
export type Rarity = 'common' | 'rare' | 'legendary';

/** A single perk-draft option: a perk id plus the rarity it rolled this draft. */
export interface DraftOption {
  id: string; // PerkId
  rarity: Rarity;
}

/** A7 — buildable defence the squad spends points to place (host-authoritative). */
export type DeployableKind = 'barricade' | 'trap' | 'turret'; // #35: + the sentry turret built at the bench

/**
 * A placed deployable. A barricade is SOLID (folds into mapSolids, so pathing /
 * bullets / LOS all route around it) and has `hp` enemies chew through. A trap is
 * an armed electric floor zone (not solid) that pulses damage on a `cd`.
 * Host-authoritative and serialized so every client renders it.
 */
export interface Deployable {
  id: number;
  kind: DeployableKind;
  x: number;
  y: number;
  hp?: number; // barricade: structure left (removed at 0)
  cd?: number; // trap: seconds until it can zap again · turret: until its next shot
  ttl?: number; // #35 turret: seconds of fire left
  aim?: number; // #35 turret: where the gun points (render)
  owner: number; // player slot that placed it
}

/** Apex-style ping kind — auto-chosen by the host from what's near the ping point. */
export type PingKind = 'enemy' | 'loot' | 'go' | 'danger';

/** A live co-op ping in the world. Host-authoritative, serialized so every client renders it. */
export interface PingState {
  id: number;
  x: number;
  y: number;
  kind: PingKind;
  owner: number; // player slot that placed it (drives the TEAM_TINT)
  ttl: number; // seconds left before it fades out
}

export type WeaponId =
  | 'pistol'
  | 'smg'
  | 'shotgun'
  | 'machinegun'
  | 'minigun'
  | 'rpg'
  | 'katana'
  | 'bat'
  | 'chainsaw'
  | 'raygun' // wonder weapon — Mystery Box only
  // ── Evolved super-weapons (A6): a Pack-a-Punched base + a catalyst evolves here.
  // Not sold or box-rolled directly; only reachable through the evolution recipe.
  | 'wunderwaffe' // raygun evolved — chain-splash energy cannon
  | 'dragonsbreath' // shotgun evolved — incendiary flak that clears crowds
  | 'deathmachine'; // minigun evolved — a walking wall of lead

export type WeaponKind = 'gun' | 'rpg' | 'melee';

export interface PlayerState {
  pos: Vec2;
  vel: Vec2;
  aimAngle: number; // radians
  hp: number;
  weapon: WeaponId; // currently equipped
  owned: WeaponId[]; // everything the player can switch to
  ammo: Record<string, number>; // reserve for limited weapons; absent = infinite
  spin: number; // minigun spin-up, 0..1
  heat?: number; // #55 sustained-fire bloom 0..1 (absent = cold): the first shot is tight, held fire opens to the weapon's spread
  meleeSwing: number; // seconds left in the current melee swing (view + re-hit gate)
  fireCooldown: number; // seconds until next shot/swing allowed
  dash: {
    timeLeft: number; // >0 means currently dashing (i-frames)
    cooldownLeft: number;
    dirX: number;
    dirY: number;
  };
  // co-op state
  alive: boolean; // false = fully dead (bled out), a spectator
  downed: boolean; // true = on the ground, revivable by a teammate
  bleedout: number; // seconds left before a downed player dies
  reviveProgress: number; // 0..1 while a teammate (or a solo self-revive) is reviving this one
  selfReviveCharges: number; // solo "Quick Revive" charges left; a downed solo player self-revives while >0
  catalysts: number; // A6: unspent Weapon Catalyst tokens — each fuels one weapon evolution at Pack-a-Punch (serialized wholesale with the player)
  // magazines (weapons with a `mag` in their def): rounds loaded per weapon id; absent = full.
  // For limited weapons `ammo[id]` stays the TOTAL left (loaded included), so every refill
  // path (shop / Max Ammo / loot / PaP) keeps working unchanged.
  mag: Record<string, number>;
  reload: number; // seconds left in the current reload step (0 = not reloading)
  reloadW: string; // weapon id being reloaded ('' = none); a switch cancels it
  sinceFire: number; // seconds since this player last fired (drives the idle auto-reload)
  /** #45 what put this player down last (an enemy type, 'blast' or 'fire') — the run log reads it */
  downedBy?: string;
  stats?: PlayerStats; // run tallies for the end-of-run awards + multi-kill callouts (created on first use)
  // ── #35 content pack ──
  throwKind?: ThrowKind; // the throwable in the THROW slot (frag unless a molotov / lure was bought)
  throws?: number; // charges of it left
  throwCd?: number; // seconds until the next throw is allowed
  drinks?: MachinePerk[]; // machine perks this player drank (newest last; max MAX_DRINKS)
  away?: boolean; // #35 co-op: this survivor's connection dropped — held for a rejoin, out of the fight meanwhile
  chatCd?: number; // #35 quick-chat cooldown
}

/** #35 — the main quest "THE SIGNAL". */
export type QuestStep = 'power' | 'parts' | 'build' | 'valves' | 'vault' | 'defend' | 'boss' | 'evac' | 'done';
export type QuestPartKind = 'fuse' | 'antenna' | 'circuit' | 'tripod' | 'barrel' | 'coupler' | 'brakes' | 'battery'; // #45 + LAST TRAIN's coupling parts
export interface QuestPart {
  kind: QuestPartKind;
  x: number;
  y: number;
  got: boolean;
}
export interface QuestState {
  kind?: 'signal' | 'lasttrain'; // #45 which main quest (absent = THE SIGNAL)
  evac?: { x: number; y: number } | null; // #45 where the escape is (absent = the map's extraction point)
  step: QuestStep;
  parts: QuestPart[];
  bench: { x: number; y: number };
  valves: { x: number; y: number; turn: number }[]; // turn 0..1
  valveT: number; // seconds left to finish the other valve once one is done (0 = idle)
  vault: { x: number; y: number; w: number; h: number };
  door: number; // index of the vault door in state.doors
  tx: { x: number; y: number }; // where the transmitter stands in the vault
  hold: number; // seconds the transmitter has been held
  bossId: number;
  turretKits: number; // sentry turrets built and not yet placed
  turretBuilt: boolean;
}

/** #45 the metro's live line (px): where the train runs, tunnel mouth to tunnel mouth. */
export interface TrackDef {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** #45 the train on the live line. `x` is its front; the cars trail behind it (against `dir`). */
export interface TrainState {
  phase: 'idle' | 'warn' | 'pass';
  t: number; // seconds left in idle / warn
  x: number;
  dir: 1 | -1;
  n: number; // passes so far (alternates the direction)
  hit: number[]; // enemy ids this pass already struck
  hitP: number[]; // player slots this pass already struck
}

/** #35 — a quick-chat line said this tick (rolling log; the render pops a bubble + voice). */
export interface ChatEvent {
  id: number;
  slot: number;
  msg: number; // index into QUICK_CHAT
}

/** #35 — what the THROW slot holds. */
export type ThrowKind = 'frag' | 'molotov' | 'lure';

/** #35 — a thrown object in flight or at rest (host-authoritative, serialized). */
export interface ThrownState {
  id: number;
  kind: ThrowKind;
  owner: number; // thrower's slot
  pos: Vec2;
  vel: Vec2;
  t: number; // seconds since it left the hand
  flight: number; // airtime of the arc (render draws the height from t / flight)
  landed: boolean;
  lureT?: number; // lure: seconds of beeping left once it has landed
}

/** #35 — a ground hazard: a molotov fire pool (hurts the horde) or a boss acid pool (hurts players). */
export type HazardKind = 'fire' | 'acid';
export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  r: number;
  ttl: number; // seconds left
  max: number; // starting ttl (render fades with ttl / max)
  dps: number; // damage per second to whatever it hurts
  owner: number; // player slot that lit it (kill credit), -1 = enemy
}

/** #35 — machine perks (one machine each on the map, per-player). */
export type MachinePerk = 'ironhide' | 'quickhands' | 'lifeline' | 'hairtrigger' | 'stride' | 'deadeye';

/** #35 — Pack-a-Punch element rounds. */
export type Element = 'fire' | 'frost' | 'shock';

/** #35 — a shock arc jumped between two points this tick (render log, rolling like crits). */
export interface ZapEvent {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Per-player run tallies (serialized with the player; render reads them for callouts / awards). */
export interface PlayerStats {
  kills: number;
  crits: number; // headshots landed
  revives: number; // teammates picked up
  downs: number; // times this player went down
  taken: number; // damage taken
  dealt: number; // damage dealt
  props: number; // crates smashed + barrels blown
  wk?: Record<string, number>; // #35: kills per weapon id (or throwable kind) — mastery + challenges
  thrown?: number; // #35: throwables used
  drinks?: number; // #35: machine perks bought
}

/**
 * A breakable world prop (host-authoritative). Crates are smashable cover that
 * spill supplies; red barrels explode (chain reactions included). Both are SOLID
 * while standing (folded into mapSolids like a barricade). The set is fixed by the
 * map — only `hp` changes — so the snapshot carries just the hp list.
 */
export type PropKind = 'crate' | 'barrel';
export interface PropState {
  kind: PropKind;
  x: number; // centre
  y: number;
  hp: number; // <= 0 = broken / blown (stays in the list, no longer solid)
  lh: number; // last player slot that damaged it (-1 = none) — kill credit for its blast
}

/** A player is a live combat threat only while up. */
export function isUp(p: PlayerState): boolean {
  return p.alive && !p.downed && !p.away;
}

export interface BulletState {
  id: number;
  pos: Vec2;
  vel: Vec2;
  ttl: number; // seconds
  damage: number;
  splashRadius: number; // 0 = non-explosive
  splashDamage: number;
  hostile: boolean; // true = enemy projectile that damages the player
  acid?: boolean; // #35: a Broodmother glob — leaves an acid pool where it lands
  big?: boolean; // #35: hurled debris (render: a chunk of rubble, not a glob)
  by?: EnemyType; // #45 who fired a hostile shot (the run log's "what got you")
  owner: number; // firing player's slot (-1 = enemy/hostile); used for life-steal credit
  wpn?: WeaponId; // render-only: which weapon fired it (energy bolts vs rockets vs incendiary pellets)
  elem?: Element; // #35: Pack-a-Punch element carried by the round
  pierce?: number; // #55 bodies this round can still go through after the next hit (absent = stops at the first)
  hit?: number[]; // #55 enemy ids a piercing round already went through (never hits one twice)
  aim?: 1; // #55 a steady (first / controlled) shot: likelier to be a headshot
  lag: number; // B10: ticks to rewind the enemy overlap test for this bullet (favor-the-shooter). 0 = host/solo/live-view — the unchanged current-position path. Only guest shots with a stale view get lag > 0 (clamped to LAGCOMP_HISTORY).
}

export interface LootState {
  id: number;
  pos: Vec2;
  kind: 'ammo' | 'health'; // zombies only drop ammo boxes and health packs
  amount: number; // health: HP restored; ammo: unused (generic resupply)
  ttl: number; // seconds before it despawns
}

export type EnemyType =
  | 'shambler'
  | 'runner'
  | 'brute'
  | 'bloater'
  | 'screamer'
  | 'hound'
  | 'spitter' // ranged: keeps its distance and lobs acid
  | 'boomer' // fast rusher that explodes on death
  | 'stalker' // lean lurker that periodically lunges
  | 'armored' // riot-plated: shrugs off bullets, cut down only by melee
  // #35 bosses
  | 'butcher' // telegraphed charge + cleave
  | 'broodmother' // summons + acid pools
  | 'warden'; // armoured: shockwave ring + hurled debris

/**
 * Elite modifier (Risk of Rain 2 style): a fraction of spawned enemies carry one,
 * tweaking their stats and sometimes adding an on-death effect. Data lives in affix.ts.
 */
export type AffixId = 'swift' | 'tank' | 'volatile' | 'shielded' | 'vampiric';

/** A fixed buyable in the world (COD-style): doors, Mystery Box, Pack-a-Punch, wall guns, power. */
export type InteractKind = 'mysterybox' | 'packapunch' | 'wallbuy' | 'power' | 'perkmachine' | 'bench';

export interface Interactable {
  kind: InteractKind;
  x: number;
  y: number;
  cost: number;
  label: string;
  weapon?: WeaponId; // wall-buy: the gun sold here
  needsPower?: boolean; // Mystery Box / Pack-a-Punch stay dark until power is on
  boxUses?: number; // Mystery Box: spins so far (drives the teddy-bear relocate)
  homes?: { x: number; y: number }[]; // Mystery Box: the spots it can teleport between
  perk?: MachinePerk; // #35 perk machine: the perk it sells
}

export type PowerUpKind = 'maxammo' | 'instakill' | 'nuke' | 'doublepoints' | 'firesale';

/** A dropped power-up the players run over (COD drops). */
export interface PowerUp {
  id: number;
  kind: PowerUpKind;
  x: number;
  y: number;
  ttl: number;
}

export type BossAttack = 'spew' | 'spit' | 'summon' | 'charge' | 'cleave' | 'brood' | 'acid' | 'slam' | 'hurl';

export interface BossBrain {
  attackCd: number; // seconds until the next attack is chosen
  telegraph: number; // >0 = winding up (visual warning); attack fires when it hits 0
  pending: BossAttack | null;
  // #35 — where the attack is aimed (set when the wind-up starts, so the render can warn there)
  tx?: number;
  ty?: number;
  dashT?: number; // charge: seconds of the rush left
  dashX?: number; // charge direction (unit)
  dashY?: number;
  hit?: number; // charge: bitmask of player slots already struck this rush
}

/** #35 — an expanding shockwave ring (the Warden's slam). Dash through it. */
export interface ShockRing {
  id: number;
  x: number;
  y: number;
  r: number; // current radius
  max: number;
  speed: number; // px/s
  dmg: number;
  hit: number; // bitmask of player slots it already hit
}

/** #35 — which map a run is played on. */
export type MapId = 'facility' | 'metro';

/** #35 — the round's twist (dogs predate it; `dogRound` stays for the old readers). */
export type SpecialRound = 'dogs' | 'blackout' | 'fog' | 'rush';

/** #35 — difficulty, chosen by the host / solo player at run start. */
export type Difficulty = 'easy' | 'normal' | 'hard' | 'hardcore';

export interface EnemyState {
  id: number;
  type: EnemyType;
  pos: Vec2;
  vel: Vec2;
  hp: number;
  hitFlash: number; // seconds of hit-flash left — pure view hint, still part of sim state
  boss?: BossBrain; // present only on boss enemies
  cd?: number; // generic ability cooldown — spitter acid shot / stalker lunge
  windup?: number; // seconds left in a telegraphed wind-up (stalker brace before lunge / spitter charge before spit); serialized so clients render the tell
  lunge?: number; // stalker: seconds left in an active lunge (dash toward the player)
  affix?: AffixId; // elite modifier (stats + on-death effect); absent = a normal enemy
  maxHp?: number; // spawn HP (post-affix) — caps vampiric self-regen; present on affixed enemies
  lh?: number; // last player slot that damaged it — kill credit for the awards / multi-kill callouts
  lw?: string; // #35: what landed that last hit (weapon id / throwable / 'fire') — mastery credit
  burn?: number; // #35: seconds of burning left (fire element / molotov)
  burnDps?: number;
  chill?: number; // #35: seconds of frost slow left
}

/** Axis-aligned solid rectangle. */
export interface Wall {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A door is a wall-shaped AABB that stops being solid (and see-through) once opened. */
export interface Door {
  x: number;
  y: number;
  w: number;
  h: number;
  open: boolean;
  minWave: number; // 0 = interior door (always openable); gate doors unlock at this wave
  cost: number; // 0 = auto-open on proximity; >0 = COD-style pay-to-open (needs `use`)
}

/** Where enemies enter the map. Never spawn on top of the players. */
export interface SpawnZone {
  x: number;
  y: number;
  minWave?: number; // zone activates at this wave (rooms behind gates)
}

/** The final-wave escape objective: reach the exit and hold it to win the run. */
export interface ExtractionState {
  x: number;
  y: number;
  progress: number; // seconds held so far (0..EXTRACT_HOLD)
}

/**
 * A8 — the run's objective mode (chosen at run start, part of the initial state).
 * `endless` = survive forever (default, die = game over); `extraction` = the exit
 * opens after EXTRACT_OPEN_WAVE and holding it wins; `defend` = protect a
 * generator for DEFEND_WAVES waves.
 */
export type GameMode = 'endless' | 'extraction' | 'defend';

/**
 * A8 — defend-mode objective: a generator the squad protects. Serialized so every
 * client renders its HP bar. `null` on GameState in endless/extraction modes.
 */
export interface ObjectiveState {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

/**
 * AI Director bookkeeping (host-internal pacing state). `intensity` itself lives
 * on GameState (serialized, client-facing); this holds only the cross-tick state
 * the Director needs to compute it. Not serialized — guests never run the sim.
 */
export interface DirectorState {
  peaked: boolean; // crested DIRECTOR_PEAK and not yet relaxed (arms the post-peak calm window)
  relaxT: number; // seconds left in the eased post-peak spawn window
  hpRef: number; // standing-squad HP at the end of last tick (damage-this-tick baseline)
}

export type WavePhase = 'intermission' | 'active';

export interface WaveState {
  index: number; // 1-based; the wave currently running or being counted down to
  phase: WavePhase;
  timer: number; // seconds left in the current intermission (unused while active)
  spawnQueue: EnemyType[]; // enemies still to spawn this wave
  spawnCooldown: number; // seconds until the next spawn
  killsThisWave: number;
  spawnCursor: number; // round-robins the spawn across zones so they don't cluster
}

/**
 * B10 — host-only rolling history of enemy positions for lag compensation.
 * One `LagFrame` per past tick; `pos` is a flat snapshot of every live enemy's
 * id + position AS OF that tick. Host-internal: NOT serialized (snapshot() never
 * copies it), so it never bloats the wire. Reconstructed each tick from the sim.
 */
export interface EnemyPosRec {
  id: number;
  x: number;
  y: number;
}
export interface LagFrame {
  tick: number; // sim tick these positions belong to (round(time / SIM_DT))
  pos: EnemyPosRec[]; // every live enemy's id + position at that tick
}
export interface LagHistory {
  frames: LagFrame[]; // rolling buffer, oldest first, capped at LAGCOMP_HISTORY
}

/** Serializable plain data — this is what will go over the wire in the netcode slice. */
/** A critical (head) shot landed this tick — a render/audio cue, kept as a short rolling log so 30 Hz snapshots never drop one. */
export interface CritEvent {
  id: number;
  x: number;
  y: number;
  kill: boolean; // the headshot finished the enemy
}

export interface GameState {
  time: number; // seconds
  mode: GameMode; // A8: run objective (set at run start; part of the initial serialized state)
  objective: ObjectiveState | null; // A8: defend-mode generator (hp bar), null in endless/extraction
  mapW: number;
  mapH: number;
  players: PlayerState[]; // 1..4; host-authoritative
  player: PlayerState; // alias to players[0], kept live by the sim (host/solo convenience)
  bullets: BulletState[];
  crits: CritEvent[]; // last few headshots (rolling, newest last)
  nextCritId: number;
  nextBulletId: number;
  enemies: EnemyState[];
  nextEnemyId: number;
  loot: LootState[];
  nextLootId: number;
  pings: PingState[]; // active co-op pings (host-authoritative, serialized)
  nextPingId: number;
  wave: WaveState;
  spawnZones: SpawnZone[];
  walls: Wall[];
  doors: Door[];
  intensity: number; // AI Director stress accumulator, 0..1 (serialized; B5 dynamic music reads it)
  // ── A9: Zed-Time (shared slow-mo) — both serialized so every client slows identically ──
  zedTime: number; // seconds of slow-mo remaining (0 = off); counts down in REAL time
  zedCharge: number; // 0..1 charge meter; fills on kills, spent to 0 on activation
  director: DirectorState; // host-internal Director pacing bookkeeping (not serialized)
  gameOver: boolean;
  won: boolean; // true = the squad escaped (extraction complete)
  totalKills: number; // running kill tally across all waves (drives the run score)
  cash: number; // shared squad currency, spent in the between-wave shop
  perks: Record<string, number>; // shared squad perk levels (perk id → stacks)
  perkDraft: DraftOption[] | null; // PERK_CHOICES options (id + rolled rarity) offered right now, or null when no draft is pending
  rerollCount: number; // rerolls spent on the CURRENT draft (drives the rising reroll cost); resets per draft
  banished: string[]; // perk ids banished for the rest of the run; rollDraft excludes these forever
  extractPoint: { x: number; y: number }; // static exit location (from the map; off-wire)
  extraction: ExtractionState | null; // live escape progress once the final wave begins
  // ── COD-Zombies layer ──
  interactables: Interactable[]; // fixed buyables (box / PaP / wall guns / power)
  powerups: PowerUp[]; // dropped power-ups on the ground
  nextPowerUpId: number;
  powerOn: boolean; // has the power switch been flipped?
  instaKillT: number; // seconds of Insta-Kill left (every hit one-shots)
  doublePtsT: number; // seconds of Double Points left (all cash ×2)
  fireSaleT: number; // seconds of Fire Sale left (Mystery Box costs 10)
  papTier: Record<string, number>; // B7: weapon id → Pack-a-Punch tier (0 = un-packed, 1..3 = I/II/III)
  dogRound: boolean; // is the current wave a hellhound special round?
  notice: string; // transient announcer line ("MAX AMMO", "POWER ON", …)
  noticeT: number; // seconds the notice stays up
  boxReveal: { weapon: WeaponId; t: number } | null; // Mystery Box spin animation
  // ── A7: buildable defences ──
  deployables: Deployable[]; // placed barricades + traps (host-authoritative, serialized)
  nextDeployableId: number;
  props: PropState[]; // breakable crates + explosive barrels (fixed set from the map; hp serialized)
  // ── #35 content pack ──
  thrown: ThrownState[]; // grenades / molotovs / lures in flight or on the floor
  nextThrownId: number;
  hazards: Hazard[]; // fire + acid pools
  nextHazardId: number;
  papElem: Record<string, Element>; // weapon id → element rolled at its first Pack-a-Punch
  zaps: ZapEvent[]; // last few shock arcs (rolling, newest last)
  nextZapId: number;
  special: SpecialRound | null; // the current wave's twist (null = a normal wave)
  difficulty: Difficulty;
  shocks: ShockRing[]; // live shockwave rings
  nextShockId: number;
  chats: ChatEvent[]; // #35 rolling quick-chat log
  nextChatId: number;
  quest: QuestState | null; // #35 the main quest (endless mode on the Facility), null when off
  /** #45 the metro's live line: the train's timer / warning / pass (null until wave 3; absent off the metro) */
  train?: TrainState | null;
  /** #45 the live line itself (static, from the map — never in snapshots) */
  track?: TrackDef | null;
  // ── B10: host-side lag compensation ──
  lagHistory?: LagHistory; // rolling enemy-position history (host-only; NOT serialized — snapshot() skips it). Absent on guests (they never run the sim / hit test).
}
