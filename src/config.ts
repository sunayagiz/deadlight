/** All feel/tuning constants. Tune here, nowhere else. */
export const SIM_DT = 1 / 60; // fixed simulation timestep (seconds)
/**
 * Global pace: the sim advances this many seconds per real second (1 = original).
 * Applied where wall time feeds the fixed loop, so every sim step is still exactly
 * SIM_DT (seeded runs stay deterministic) — the whole world just runs a touch slower.
 */
export const GAME_SPEED = 0.85;

export const PLAYER_SPEED = 240; // px/s
export const SPRINT_MULT = 1.45; // hold Shift
export const PLAYER_RADIUS = 14;
export const PLAYER_MAX_HP = 100;

export const BULLET_KNOCKBACK = 26; // px shove on a standard-radius enemy per hit

// --- Co-op ---
export const MAX_PLAYERS = 4;
export const REVIVE_RADIUS = 56; // px: a standing teammate this close revives a downed one
export const REVIVE_TIME = 2.4; // s of proximity to fully revive
export const REVIVE_HP = 45; // hp restored on revive
export const BLEEDOUT_TIME = 24; // s a downed player survives before dying
export const DOWNED_CRAWL_SPEED = 90; // px/s a downed (but alive) player can crawl toward safety — defenseless, no sprint/dash
// Solo self-revive (COD "Quick Revive"): a solo run no longer ends on the first
// lethal hit — the player goes down and, if a charge remains, revives themselves.
export const SELF_REVIVE_CHARGES = 2; // self-revives available on a solo run
export const SELF_REVIVE_TIME = 4; // s a downed solo player takes to self-revive

export const DASH_SPEED = 640; // px/s
export const DASH_DURATION = 0.15; // s
export const DASH_COOLDOWN = 0.8; // s

// --- Enemies ---
export const ENEMY_SEPARATION_RADIUS = 26; // px: enemies within this push apart
export const ENEMY_SEPARATION_FORCE = 90; // px/s steering to avoid stacking

// --- Waves ---
export const WAVE_BUDGET_BASE = 12; // bigger map wants a denser horde
export const WAVE_BUDGET_GROWTH = 8; // added per wave index (steeper linear ramp — no cliff)
export const WAVE_SPAWN_INTERVAL = 0.26; // s between spawns within a wave
export const WAVE_INTERMISSION = 6; // s of calm between waves (keep — time to buy/reposition)
export const BRUTE_MIN_WAVE = 3; // brutes only from this wave on
export const GUARANTEED_AMMO_EVERY = 5; // drop a Max Ammo every Nth cleared wave (endless sustain)

// --- Special enemy behaviours ---
export const SPITTER_STANDOFF = 240; // px: spitters try to hold this range from a player
export const SPITTER_RANGE = 470; // px: max range they'll lob acid
export const SPITTER_FIRE_CD = 2.4; // s between acid shots
export const SPITTER_WINDUP = 0.4; // s the spitter visibly charges before an acid glob launches (telegraph → sidestep it)
export const SPITTER_ACID_SPEED = 380; // px/s
export const SPITTER_ACID_DMG = 14; // per acid glob
export const SPITTER_ACID_TTL = 2.0; // s
export const BOOMER_BLAST_RADIUS = 95; // px: AoE when a boomer dies
export const BOOMER_BLAST_DMG = 32; // damage to players caught in the blast
export const STALKER_LUNGE_RANGE = 300; // px: within this a stalker may lunge
export const STALKER_LUNGE_CD = 3.2; // s between lunges
export const STALKER_LUNGE_TIME = 0.28; // s the lunge dash lasts
export const STALKER_LUNGE_SPEED = 470; // px/s during a lunge
export const STALKER_WINDUP = 0.22; // s the stalker braces (a readable wind-up) before the lunge dash fires
export const STALKER_BRACE_MULT = 0.12; // during wind-up the stalker near-stops / slightly retreats (× base speed) — coiling to pounce
export const STALKER_FLANK = 0.55; // lateral steering bias (× seek) toward the player's dark side, away from their flashlight aim
export const SPAWN_JITTER = 46; // px: random offset around a spawn zone so spawns don't stack
export const ARMOR_MELEE_BONUS = 1.35; // melee damage multiplier vs armored enemies (melee is the answer)

// --- Elite / affix modifiers (RoR2-style) ---
// A fraction of spawned enemies carry an affix (see affix.ts). Chance is zero
// through the early waves, then ramps up with the wave index toward a cap so
// endless late rounds stay fresh without turning into an all-elite meat grinder.
export const AFFIX_MIN_WAVE = 3; // no affixes before this wave (learn the base roster first)
export const AFFIX_CHANCE_BASE = 0.08; // affix chance at AFFIX_MIN_WAVE
export const AFFIX_CHANCE_PER_WAVE = 0.012; // added per wave past AFFIX_MIN_WAVE
export const AFFIX_CHANCE_MAX = 0.35; // cap so most of the horde is still "normal"

// --- Co-op pings (Apex-style coordination) ---
export const PING_TTL = 5; // s a ping marker stays before it fades
export const PING_MAX_PER_PLAYER = 3; // cap concurrent pings per player (spam can't flood)
export const PING_ENEMY_RADIUS = 120; // px: enemy within this of the ping point → 'enemy' ping
export const PING_LOOT_RADIUS = 120; // px: loot within this (and no enemy) → 'loot' ping

// --- Loot ---
export const LOOT_DROP_CHANCE = 0.22; // chance a killed enemy drops something
export const LOOT_TTL = 15; // s before a dropped item despawns
export const LOOT_RADIUS = 12; // px pickup range (plus the player radius)

// --- Bosses ---
export const BOSS_WAVE_INTERVAL = 6; // a boss every Nth wave (less fatigue; offset from dog rounds@5)
export const BOSS_TELEGRAPH = 0.7; // s of wind-up before an attack lands
export const BOSS_ATTACK_CD = 2.6; // s between boss attacks
export const BOSS_SUMMON_COUNT = 3; // adds summoned per screamer summon

// --- Doors & vision ---
export const DOOR_OPEN_RADIUS = 46; // px: doors swing open when the player gets this close
export const FLASHLIGHT_RANGE = 430; // px reach of the flashlight cone
export const FLASHLIGHT_HALF_ANGLE = 0.74; // radians: half-width of the cone (~42°)
export const AMBIENT_RADIUS = 100; // px of dim light around the player regardless of aim

// --- Spawning (L4D-style: never in the player's face) ---
export const SPAWN_MIN_DIST = 300; // px: never spawn closer than this to a player
/**
 * Spawn distance band (walking px to the nearest player): zones in the band are
 * preferred, so the horde arrives within ~10-30 s instead of trekking 50-100 s from
 * the far end of the building (research 2026-11-28; L4D "spawn just out of sight").
 */
export const SPAWN_BAND_MIN = 550;
export const SPAWN_BAND_MAX = 1600;
export const SPAWN_SIGHT_DIST = 1.27; // × FLASHLIGHT_RANGE (≈546px, unchanged when the beam grew): inside this + in cone + clear LOS = rejected
export const SPAWN_RETRY = 0.2; // s before retrying when no valid zone exists

// --- Flow field pathfinding ---
export const FLOW_CELL = 40; // px grid cell for the zombie flow field

// --- COD-Zombies-style per-wave scaling ---
// Zombies never idle — the flow field already routes every one to the nearest
// player — so difficulty rides on HP (the signature bullet-sponge ramp), speed,
// and a max-alive cap that turns big waves into a relentless advancing stream.
export const ENEMY_HP_LINEAR = 0.18; // +18% of base HP per wave through the linear phase
export const ENEMY_HP_EXP_WAVE = 9; // HP compounds after this wave (COD: round 10+)
export const ENEMY_HP_EXP = 1.1; // ×1.1 per wave, waves 10–25 (the fun COD ramp)
// Past this wave, soften the compounding so it doesn't become an unkillable
// bullet-sponge wall — late threat comes from cap growth + speed + enemy MIX.
export const ENEMY_HP_EXP_LATE_WAVE = 25;
export const ENEMY_HP_EXP_LATE = 1.06; // gentler compounding after the late threshold
export const BOSS_HP_SCALE_FRAC = 0.5; // bosses take half the per-wave HP ramp (already tanky)
export const ENEMY_SPEED_PER_WAVE = 0.035; // +3.5% move speed per wave (walkers → sprinters)
export const ENEMY_SPEED_SCALE_MAX = 1.6; // speed cap so they stay catchable/kite-able (≈0.87× walk)
// Concurrent on-screen cap GROWS each wave so late rounds are visibly denser,
// with a browser-safe ceiling (Phaser + flow-field is comfortable to ~55 agents).
export const MAX_ALIVE_BASE = 30; // concurrent enemy cap, solo, wave 1
export const MAX_ALIVE_PER_PLAYER = 8; // +this many to the cap per extra player
export const MAX_ALIVE_PER_WAVE = 1.5; // +this many to the cap per wave cleared
export const MAX_ALIVE_CEIL = 55; // hard ceiling (perf + fairness)

// --- AI Director (L4D-style intensity pacing) ---
// A single 0..1 stress value paces the horde: it RISES from live pressure
// (nearby enemies + damage taken) and DECAYS toward calm, then wraps the
// spawner (throttle at the peak, breathe on the way down) and biases supply
// drops upward when the squad is genuinely starved. Everything is dt-driven and
// rng-gated — no wall-clock — so seeded daily runs stay reproducible.
export const DIRECTOR_PRESSURE_RADIUS = 260; // px: enemies this close to any standing player count as pressure
export const DIRECTOR_PRESSURE_FULL = 8; // this many nearby enemies ⇒ full (1.0) pressure term
export const DIRECTOR_DAMAGE_FULL = 12; // squad HP lost in ONE tick that ⇒ full (1.0) damage term
export const DIRECTOR_RISE = 3.0; // approach rate toward a higher stress target (per second)
export const DIRECTOR_DECAY = 0.6; // approach rate back toward calm when stress drops (per second — slower = lingering tension)
export const DIRECTOR_PEAK = 0.85; // at/above this the Director throttles the spawner (build-up crested)
export const DIRECTOR_RELAX = 0.55; // once it falls below this AFTER a peak, open a brief calm window
export const DIRECTOR_RELAX_TIME = 5; // s of eased spawns after a peak so the squad can reposition/loot
export const DIRECTOR_PEAK_CAP_MULT = 0.6; // × the concurrent max-alive cap while at peak (fewer on screen — not buried)
export const DIRECTOR_PEAK_INTERVAL_MULT = 1.8; // × the spawn interval while at peak (arrivals slow down)
export const DIRECTOR_RELAX_INTERVAL_MULT = 1.5; // × the spawn interval during the post-peak calm window
export const DIRECTOR_STARVED_HP_FRAC = 0.35; // any standing player below this fraction of max HP ⇒ starved
export const DIRECTOR_STARVED_DROP_MULT = 2.0; // × the power-up / loot drop chance while starved (capped, deterministic)

// --- COD-Zombies layer ---
export const CASH_PER_HIT = 10; // COD: +10 points for a non-lethal damaging hit
export const INTERACT_RADIUS = 90; // px: how close a player must be to use a buyable
export const COST_MYSTERY_BOX = 950; // COD Mystery Box spin
export const COST_MYSTERY_BOX_FIRESALE = 10; // Fire Sale price
export const COST_PACK_A_PUNCH = 5000; // COD Pack-a-Punch
export const COST_POWER = 0; // power switch is free to flip (a lever, not a purchase)
export const BOX_TEDDY_MIN_USES = 3; // earliest spin the teddy can relocate the box
export const BOX_TEDDY_CHANCE = 0.28; // per-spin chance (after the minimum) the box moves
// --- Magazines / reload / headshots ---
export const PAP_MAG_PER_TIER = 0.5; // each Pack-a-Punch tier adds +50% magazine size
export const AUTO_RELOAD_IDLE = 1.1; // s without firing before a partly-empty mag tops itself up
export const AUTO_RELOAD_FRAC = 0.4; // ... but only when the mag is at or below this fraction
export const CRIT_CHANCE = 0.12; // chance a bullet that hits is a headshot
export const CRIT_MULT = 2; // headshot damage multiplier
export const CRIT_LOG = 12; // rolling headshot events kept in state (render/audio cues)
// --- #55 gunplay ---
export const FIRST_SHOT_SPREAD = 0.3; // a cold first shot uses this share of the weapon's spread (held fire blooms to all of it)
export const HEAT_HOLD = 0.15; // s off the trigger before the bloom starts to settle
export const HEAT_COOL = 3; // bloom shed per second once settling (full → cold in ≈ 0.5 s)
export const STEADY_HEAT = 0.2; // at or below this heat a shot counts as steady ...
export const STEADY_CRIT = 1.5; // ... and its headshot chance is multiplied by this
export const PIERCE_FALLOFF = 0.65; // a round keeps this share of its damage per body it goes through

export const PAP_DMG_MULT = 2.0; // Pack-a-Punch damage multiplier (tier I — kept for A6 comparisons)
export const PAP_AMMO_MULT = 2.0; // Pack-a-Punch reserve-ammo multiplier (tier I)
// B7 — Pack-a-Punch TIERS. Index by tier (0 = un-packed, 1..3 = I/II/III). The
// upgrade is a chase: each tier hits harder and carries a fatter reserve, at a
// rising cost. Damage/ammo arrays are 0-indexed (tier 0 = the ×1 baseline); the
// cost array is indexed by the CURRENT tier (cost to buy the NEXT one), so
// PAP_TIER_COST[0] buys I, [1] buys II, [2] buys III.
export const PAP_MAX_TIER = 3; // highest Pack-a-Punch tier
export const PAP_TIER_DMG = [1, 2, 3, 4]; // damage multiplier by tier (0..3)
export const PAP_TIER_AMMO = [1, 2, 3, 4]; // reserve-ammo multiplier by tier (0..3)
export const PAP_TIER_COST = [5000, 7500, 10000]; // cost to upgrade FROM tier i to i+1
export const PAP_ROMAN = ['', 'I', 'II', 'III']; // tier → display numeral (tier 0 shows nothing)
// A6 — Weapon Evolutions. A catalyst is the gate for turning a Pack-a-Punched
// weapon into its evolved super-form. Pricey on purpose: the catalyst + a prior
// PaP (5000) are the whole cost, so the evolve at the machine itself is free.
export const COST_WEAPON_CATALYST = 2500; // shop price of one Weapon Catalyst token
export const POWERUP_DROP_CHANCE = 0.04; // per kill chance to drop a power-up (ammo sustain for long runs)
export const POWERUP_TTL = 18; // seconds a dropped power-up lasts
export const POWERUP_MAX_ALIVE = 3; // cap concurrent drops (COD ~4/round)
export const POWERUP_EFFECT_TIME = 30; // Insta-Kill / Double Points / Fire Sale duration
export const NUKE_CASH = 400; // Nuke bonus to the squad
export const DOG_ROUND_FIRST = 5; // earliest wave a hellhound round can occur
export const DOG_ROUND_EVERY = 5; // roughly every Nth wave after that
export const NOTICE_TIME = 2.6; // seconds an announcer line stays on screen

// --- A7: buildable barricades + placeable traps (spend points on space control) ---
// ── Breakable props (#33 feel pack) ──
export const CRATE_SIZE = 46; // px: solid square footprint of a supply crate
export const BARREL_SIZE = 40; // px: solid square footprint of a red barrel
export const CRATE_HP = 45;
export const BARREL_HP = 30;
export const CRATE_LOOT_MULT = 3.2; // × LOOT_DROP_CHANCE when a crate breaks (≈70% something spills out)
export const CRATE_CASH = 40; // cash for smashing one
export const BARREL_BLAST_RADIUS = 170; // px
export const BARREL_BLAST_DMG = 170; // to enemies in the blast (armor still resists)
export const BARREL_PLAYER_DMG = 34; // to players caught in it (dash dodges)
export const EXPLOSION_PUSH = 44; // px shove on a standard-radius enemy at the blast centre
export const BARRICADE_SIZE = 46; // px: side of the square barricade footprint (its solid AABB)
export const BARRICADE_HP = 500; // structure hp; enemies chew this down at their contactDamage
export const BARRICADE_ATTACK_REACH = 8; // px past the enemy radius at which it can claw an adjacent barricade
export const COST_BARRICADE = 500; // COD points to raise a barricade
export const COST_TRAP = 750; // COD points to arm an electric-floor trap
export const MAX_BARRICADES = 6; // per-squad cap (anti-spam)
export const MAX_TRAPS = 4; // per-squad cap (anti-spam)
export const TRAP_RADIUS = 90; // px: electric-floor zap radius
export const TRAP_DAMAGE = 120; // damage per pulse to every enemy in the zone (bosses take half)
export const TRAP_PULSE_CD = 0.6; // s between zaps — permanent-with-cooldown model (no charges/expiry)
export const DEPLOY_PLACE_RANGE = 220; // px: a deployable must be placed within this of the player

// --- Endless survival ---
// No win condition: waves continue forever, each round harder. The old extraction
// exit is pushed out of reach (9999) so the ENDLESS run only ends when the squad
// falls. Objective modes (A8) below reuse the same extraction machinery at a
// reachable wave, or add a generator to defend.
export const EXTRACTION_WAVE = 9999; // effectively unreachable → endless mode (legacy debug exit / ?ext)
export const EXTRACT_HOLD = 14; // s a standing player must hold the extraction point
export const EXTRACT_RADIUS = 110; // px radius of the extraction zone

// --- A8: objective game modes (Deep-Rock-style variety over the same combat) ---
// `extraction`: the exit lights up after surviving this many waves; reach + hold
// it (EXTRACT_HOLD) to escape. `defend`: protect a generator (GENERATOR_HP) for
// DEFEND_WAVES waves — enemies claw it down at their contact damage.
export const EXTRACT_OPEN_WAVE = 10; // extraction mode: the exit opens once this wave is reached
export const DEFEND_WAVES = 15; // defend mode: survive this many waves with the generator alive to win
export const GENERATOR_HP = 3000; // defend mode: generator structure HP (enemies chew it at their contactDamage)
export const GENERATOR_RADIUS = 34; // px: contact reach at which an adjacent enemy claws the generator

// --- A9: Zed-Time field ability (Killing-Floor-style shared slow-mo) ---
// A chargeable power spike: fill the meter with kills, trigger it, and every
// ENEMY (and their projectiles) crawls at ZED_TIMESCALE while the squad stays
// full speed — a co-op moment to make plays. Lives in serialized GameState so
// the host's sim slows every client identically. All timing is dt-driven (the
// window counts down in REAL time), no wall-clock, so seeded runs reproduce.
export const ZED_DURATION = 5; // s the slow-mo window lasts once triggered (real time)
export const ZED_TIMESCALE = 0.4; // enemies + hostile projectiles run at 40% speed while active
export const ZED_CHARGE_PER_KILL = 0.05; // meter fill per kill (0..1) → ~20 kills to charge fully
// Gentle bleed on PARTIAL progress only (a full, banked meter never drains, so an
// activation is always honoured and a hard-earned charge can be held for the right
// moment). Partial charge bleeds so it can't be trickled up over a long lull.
export const ZED_DRAIN_PER_SEC = 0.01; // 0 = never drains; here a half-full meter empties in ~50 s

// --- B10: host-side lag compensation for guest shots (favor-the-shooter) ---
// The host keeps a short rolling history of enemy positions. When it spawns a
// bullet for a GUEST (a player viewing a slightly stale snapshot), it rewinds
// the enemies to where that guest SAW them for the overlap test only. Bounded to
// this many ticks (≈0.2s at 60Hz) so a rewind can never reach through walls or
// across the map. Host/solo local shots view the live world → lag 0 → no rewind.
export const LAGCOMP_HISTORY = 12; // ticks of enemy-position history kept on the host

// --- Economy (between-wave shop) ---
export const CASH_PER_KILL = 7; // base cash per kill, scaled by the enemy's budget cost
export const CASH_BOSS = 240; // flat bounty for downing a boss

// --- Perks (in-run roguelite drafting) ---
export const PERK_INTERVAL = 3; // offer a perk draft after every Nth wave cleared
export const PERK_MAX_LEVEL = 5; // stack cap per perk
export const PERK_CHOICES = 3; // options shown per draft
// Draft agency (Brotato-style): pay to reroll the offered options or banish a
// perk from the run's pool entirely. Reroll gets pricier each time within the
// SAME draft (rerollCount resets when a new draft opens); banish is a flat cost.
export const REROLL_BASE = 150; // cash for the first reroll of a draft
export const REROLL_STEP = 150; // added per reroll already spent this draft (150 → 300 → 450 …)
export const BANISH_COST = 250; // cash to permanently remove a perk from the run's pool
// B6 — Perk depth: rarity tiers on the draft (RoR2 / Killing-Floor style). Every
// draft option rolls a rarity via the threaded rng, weighted HEAVILY toward
// common; the rarity decides how many levels the pick grants. Weights are
// integer "points" summed into a total the rng picks against (deterministic).
export const RARITY_WEIGHTS: Record<import('./sim/types').Rarity, number> = {
  common: 70, // ~70% of options
  rare: 24, //  ~24%
  legendary: 6, //  ~6%
};
// The weights drift slightly toward the shinier tiers as the run wears on, so a
// late-game trivial wave still dangles the occasional legendary. `shift` points
// are lifted from common each wave (capped) and split 70/30 into rare/legendary.
export const RARITY_SHIFT_PER_WAVE = 0.8; // weight points moved off common per wave cleared
export const RARITY_SHIFT_MAX = 30; // cap on the total shift (keeps common the default)
// How many perk levels each rarity grants when chosen (clamped at PERK_MAX_LEVEL).
export const LEVELS_FOR: Record<import('./sim/types').Rarity, number> = {
  common: 1,
  rare: 2,
  legendary: 3,
};

// --- #35 content pack: throwables ---
export const THROW_RANGE = 430; // px: the farthest a throwable lands from the thrower
export const THROW_SPEED = 560; // px/s average arc speed (sets the airtime)
export const THROW_AIR_MIN = 0.28; // s
export const THROW_AIR_MAX = 0.75; // s
export const THROW_CD = 0.55; // s between throws
export const THROW_BOUNCE = 0.42; // velocity kept off a wall bounce
export const THROW_ROLL_DRAG = 7; // 1/s: how fast a landed throwable stops rolling
export const FRAG_START = 2; // frags at run start
export const FRAG_PER_WAVE = 2; // frags handed out at every wave start…
export const FRAG_MAX = 4; // …up to this many
export const FRAG_FUSE = 1.3; // s from the throw to the bang
export const FRAG_RADIUS = 150; // px
export const FRAG_DMG = 220; // wave-1 blast damage (scales with throwableScale)
export const FRAG_PLAYER_DMG = 30; // to players caught in it (dash dodges)
export const MOLOTOV_RADIUS = 105; // px fire pool
export const MOLOTOV_TIME = 5.5; // s the pool burns
export const MOLOTOV_DPS = 60; // wave-1 damage per second to enemies in the fire (scales)
export const FIRE_PLAYER_DPS = 8; // players standing in their own fire
export const MOLOTOV_MAX = 3;
export const LURE_TIME = 6; // s a landed lure beeps before it blows
export const LURE_PULL = 760; // px: non-boss enemies this close (with sight of it) go for the lure
export const LURE_RADIUS = 170; // px blast at the end
export const LURE_DMG_MULT = 1.3; // × the frag blast
export const LURE_MAX = 2;
export const COST_MOLOTOV = 450; // shop: 2 molotovs
export const COST_LURE = 700; // shop: 1 lure

// --- #35: machine perks ---
export const MAX_DRINKS = 4; // machine perks one player can hold
export const IRONHIDE_HP = 100; // +max HP
export const QUICKHANDS_RELOAD = 0.5; // × reload time
export const LIFELINE_REVIVE = 2; // × revive speed (giving or self)
export const HAIRTRIGGER_RATE = 1.25; // × fire rate
export const STRIDE_SPEED = 1.12; // × move speed
export const STRIDE_DASH_CD = 0.6; // × dash cooldown
export const DEADEYE_CRIT = 0.3; // headshot chance with DEADEYE

// --- #35: Pack-a-Punch element rounds ---
export const BURN_TIME = 2.5; // s a fire round keeps a zombie burning
export const BURN_FRAC = 0.4; // burn dps = this × the hit's damage (strongest burn wins)
export const BURN_DPS_MAX = 600;
export const CHILL_TIME = 1.4; // s of frost slow per hit
export const CHILL_SPEED = 0.55; // × speed while chilled (bosses: halfway to 1)
export const SHOCK_JUMPS = 2; // extra enemies a shock round arcs into
export const SHOCK_RANGE = 140; // px from the struck enemy
export const SHOCK_FRAC = 0.5; // × the hit's damage per arc
export const ZAP_LOG = 16; // rolling shock-arc events kept in state (render)

// --- #35: special rounds ---
export const BLACKOUT_SPEED = 1.12; // × horde speed while the lights are out
export const RUSH_SPEED = 1.1;
export const FOG_SIGHT = 0.55; // × the spawn sight distance in the fog (they appear much closer)
export const SPECIAL_CYCLE = 30; // the schedule below repeats every this many waves
/** Wave (within the cycle) → its twist. Never a boss wave (×6) or a dog wave (×5). */
export const SPECIAL_WAVES: Record<number, 'blackout' | 'fog' | 'rush'> = {
  7: 'blackout', 9: 'rush', 13: 'fog', 16: 'blackout', 19: 'rush', 22: 'fog', 26: 'blackout', 28: 'rush',
};

// --- #35: new bosses ---
export const BOSS_TELEGRAPHS: Record<string, number> = { spew: 0.7, spit: 0.7, summon: 0.7, charge: 0.9, cleave: 0.6, brood: 0.8, acid: 0.75, slam: 1.0, hurl: 0.7 };
export const CHARGE_SPEED = 560; // px/s Butcher rush
export const CHARGE_TIME = 0.7; // s
export const CHARGE_DMG = 34;
export const CLEAVE_RANGE = 150; // px
export const CLEAVE_ARC = 1.2; // radians half-width
export const CLEAVE_DMG = 30;
export const BROOD_COUNT = 4; // runners / stalkers per brood call
export const ACID_GLOBS = 3;
export const ACID_RADIUS = 80;
export const ACID_DPS = 16;
export const ACID_TIME = 5;
export const SLAM_RANGE = 420; // ring max radius
export const SLAM_SPEED = 430; // ring growth px/s
export const SLAM_BAND = 28; // ring thickness that hurts
export const SLAM_DMG = 26;
export const HURL_SPEED = 400;
export const HURL_DMG = 28;

// --- #35: difficulty ---
export const DIFFICULTY: Record<import('./sim/types').Difficulty, { hp: number; dmg: number; count: number; revives: number; cash: number; bleed: number; label: string; xp: number }> = {
  easy: { hp: 0.72, dmg: 0.65, count: 0.8, revives: 3, cash: 1, bleed: 1.3, label: 'EASY', xp: 0.6 },
  normal: { hp: 1, dmg: 1, count: 1, revives: 2, cash: 1, bleed: 1, label: 'NORMAL', xp: 1 },
  hard: { hp: 1.3, dmg: 1.25, count: 1.15, revives: 1, cash: 1.1, bleed: 0.8, label: 'HARD', xp: 1.4 },
  hardcore: { hp: 1.5, dmg: 1.5, count: 1.3, revives: 0, cash: 1.2, bleed: 0.6, label: 'HARDCORE', xp: 1.9 },
};

// --- #35: the main quest "THE SIGNAL" + the sentry turret ---
export const QUEST_LOCK_WAVE = 99999; // the vault door: never opens by wave — only the quest opens it
export const PART_PICKUP = 46; // px
export const VALVE_RADIUS = 56; // px: stand this close to turn a valve
export const VALVE_TURN = 1.1; // s of standing to turn one valve
export const VALVE_WINDOW = 9; // s to finish the second valve after the first
export const TX_HP = 2600; // transmitter structure
export const TX_HOLD = 75; // s to hold it
export const FINAL_BOSS_HP = 2.2; // × the final Warden's HP
// #45 the metro's live line
export const TRAIN_FROM_WAVE = 3; // the trains start running from this wave
export const TRAIN_FIRST = 25; // s into that wave before the first one
export const TRAIN_EVERY = 90; // s between trains
export const TRAIN_WARN = 6; // s of horn + headlight before it arrives
export const TRAIN_SPEED = 1500; // px/s
export const TRAIN_LEN = 1680; // px: two cars
export const TRAIN_BOSS_DMG = 0.4; // × a boss's max HP, once per pass (bosses survive a train — barely)
export const TURRET_TIME = 75; // s of fire per kit
export const TURRET_RANGE = 440; // px
export const TURRET_RATE = 7; // shots / s
export const TURRET_DMG = 22; // wave-1 damage per round (scales like the throwables)
export const MAX_TURRETS = 2;
