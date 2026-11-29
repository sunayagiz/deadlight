import Phaser from 'phaser';
import { DISPLAY, MONO } from './fonts';
import { GLASS, GlassBox, drawBar, drawGlass, drawIcon, glassImage, glassTexture, money } from './ui';
import { CinematicFX } from './cinematic';
import { CHAR_ART, DEATH_PLAY_SEC, PLAYER_LOOP_SEC, attackLoopSec, charFrameSize, frameAt, seedPhase, stepPhase } from './charanim';
import {
  AMBIENT_RADIUS,
  BANISH_COST,
  BARRICADE_HP,
  BARRICADE_SIZE,
  COST_BARRICADE,
  COST_TRAP,
  DEFEND_WAVES,
  EXTRACT_HOLD,
  EXTRACT_OPEN_WAVE,
  EXTRACT_RADIUS,
  EXTRACTION_WAVE,
  GENERATOR_RADIUS,
  FLASHLIGHT_HALF_ANGLE,
  FLASHLIGHT_RANGE,
  GAME_SPEED,
  INTERACT_RADIUS,
  LEVELS_FOR,
  PAP_MAX_TIER,
  PAP_ROMAN,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SIM_DT,
  TRAP_RADIUS,
} from '../config';
import { AFFIXES, affixExplodesOnDeath } from '../sim/affix';
import { ELEMENT_NAME, evolutionReady, interactCost, interactReady, nearestBuyable } from '../sim/cod';
import { canPlaceDeployable, deployCost, deployCount, deployMax } from '../sim/deployables';
import { leadPoint, pickTarget, type AimCandidate } from './aimassist';
import { ZOMBIES, spawnEnemy } from '../sim/enemies';
import { buildMap, mapSolids, MAP_NAME } from '../sim/map';
import { PERKS, effectiveMaxHp, rerollCost, type PerkId } from '../sim/perks';
import { SHOP } from '../sim/shop';
import { hashSeed, mulberry32 } from '../sim/rng';
import { createGameState } from '../sim/state';
import { stepSim } from '../sim/step';
import { recordScore } from './scores';
import { tipText, createTipQueue, enqueueTip, loadSeenTips, markTipSeen, tickTipQueue, type TipId, type TipQueueState } from './tips';
import { affixTint, getSettings, powerupColor, scaledFlash, scaledShake, type Settings } from './settings';
import { BED_BASE, bedVolume, lerpTo, tensionVolume } from './music';
import { SoundEngine, type VoiceGroup, type WebAudioHost } from './audio';
import { lowHpMuffle } from './audiomix';
import { Soundscape, footfall, roomAt } from './soundscape';
import { addRun } from './progress/runlog';
import { clearRun, loadRun, reviveState, saveRun, type SavedRun } from './resume';
import { KillChain, chainLabel, chainTier, runAwards, soloSummary } from './moments';
import { applyLoadout } from './loadouts';
import { addCurrency, runReward } from './profile';
import { lerp } from '../sim/vec';
import { segmentClear } from '../sim/vision';
import { propAt, propRect, propSize } from '../sim/props';
import { loadedRounds, magSize, updateAim } from '../sim/weapons';
import { updateDash, updateMovement } from '../sim/movement';
import { WEAPONS } from '../sim/weapons';
import { isUp, type AffixId, type BulletState, type DeployableKind, type Difficulty, type Door, type EnemyType, type GameState, type MapId, type PlayerInput, type PlayerState, type WeaponId } from '../sim/types';

/** Static base for runtime asset URLs so the build works under any deploy path. */
const ASSET_BASE = import.meta.env.BASE_URL;
/*
 * World camera zoom is computed (src/game/camera.ts). The world renders through the
 * zoomed main camera; every screen-space HUD object renders through a separate,
 * unzoomed UI camera (see routeCameras), so text/buttons stay crisp and the HUD
 * never shakes with the world.
 */
/** Anything with screen-space bounds + visibility (text, shapes, containers) — a tap target. */
type Bounded = { getBounds(): Phaser.Geom.Rectangle; visible: boolean };
import type { GuestNet, HostNet } from '../net/net';
import { applySnapshot, snapshot } from '../net/protocol';
import { getSession } from '../net/session';
import { InputCollector } from './input';
import { TouchControls } from './touch';
import { uiClaims, inRect, sizedRect, type Rect } from './uihit';
import { BASE_H, BASE_W, anchorOffset, cssInsetsToGame, makeLayout, place, readSafeInsetsCss, type Anchor, type Layout } from './layout';
import { FixedLoop } from './loop';
import { onAppHidden } from '../platform/lifecycle';
import { haptic, setHapticsEnabled, type HapticKind } from '../platform/haptics';
import { emptyInput } from '../sim/state';
import { clearEdges, mergeEdges } from '../sim/inputEdges';
import { LightRig } from './lightrig';
import { Walls3D } from './walls3d';
import { PropStack } from './stack3d';
import { WALL_RISE, fireEnvelope, type Flash, type PointLight, type ShadowLight } from './persp';
import { CastShadows, type Caster } from './castshadow';
import { TrainFx } from './trainfx';
import { Chars3D, rise, type Actor3D, type Light3D } from './chars3d';
import { shotOrigin, shotPoint, type ShotOrigin } from './shot3d';
import { bootMark, releaseGpu } from './boot';
import { RES, lowerResCap } from './res';
import { FOLLOW_TAU, LEAD_TAU, ZOOM_MIN_FACTOR, ZOOM_TAU, baseZoom, cursorLead, leadVector, situationZoom, smoothK } from './camera';
import { PROP_KEY, PROP_RISE, ROOMS, SIM_PROP_RISE, WET_ROOMS, propFit, scatterDecals, useRooms } from './decor';
import { worldLights, type WorldLight } from './lights';
import { ContentFx } from './contentfx';
import { QuestFx } from './questfx';
import { benchReady, initQuest } from '../sim/quest';
import { VOICE_KEYS, VoiceDirector } from './voices';
import { DPAD_CHAT, GamepadPoller, type PadState } from './gamepad';
import { ChatWheel } from './chatwheel';
import { createGuest, createHost, successor } from '../net/net';
import { createPlayer } from '../sim/state';
import { setNotice } from '../sim/cod';
import { MAX_PLAYERS } from '../config';
import { RunTracker } from './progress/tracker';
import { ProgressUi } from './progress/ui';
import { foldRun, liveAchievements, loadProgress, rollChallenges, saveProgress, todaysChallenges, type Progress } from './progress/store';
import { advance, type ChallengeDef } from './progress/challenges';
import { MASTERY_TINT, levelFromXp, masteryTier, styleItem } from './progress/levels';
import { canvasBase64, drawCard } from './sharecard';
import { nextWatch, watchTarget } from './spectate';
import { shareImage } from '../platform/share';
import { causeLabel, roomLabel } from './progress/runlog';
import { MACHINES, hasDrink } from '../sim/machines';
import { DIFFICULTY, FIRST_SHOT_SPREAD, MAX_DRINKS } from '../config';
import type { Rect as LightRect } from './lights';

/** Per-slot accent so teammates are distinguishable. */
const TEAM_TINT = [0xffffff, 0x6fb8ff, 0xffd45e, 0x8affa0];

const COLORS = {
  bullet: 0xffe08a,
  hostileBullet: 0x8aff7a,
  dashTint: 0x9fb4d8,
  telegraphTint: 0xff9090,
  stalkerWindup: 0xff2a2a, // stalker bracing to lunge — menacing red flash
  spitterCharge: 0x8aff5a, // spitter charging an acid glob — sickly green glow
  dangerAura: 0xff4a1a, // "about to blow" pulse behind boomers / volatile elites
  melee: 0xe8eaed,
  hpBack: 0x3a0d0d,
  hpFill: 0xc23b3b,
  bossBarBack: 0x33111a,
  bossBarFill: 0xd23b5a,
};

/** All character art faces east (+x) at rotation 0 — same as aimAngle 0. */
const ART_FACING = 0;

/**
 * A6 — evolved weapons ship NO new art. Each renders as its BASE weapon's
 * `wpn_<base>` sprite under a distinct tint, so the held sprite / HUD icon / box
 * reveal never try to load a missing `wpn_<evolvedid>` texture. Render-only.
 */
const WEAPON_SKIN: Partial<Record<WeaponId, { base: WeaponId; tint: number }>> = {
  wunderwaffe: { base: 'raygun', tint: 0x66ccff }, // electric blue
  dragonsbreath: { base: 'shotgun', tint: 0xff7a1a }, // incendiary orange
  deathmachine: { base: 'minigun', tint: 0xffe14a }, // molten gold
};

/** Texture key + tint for a weapon id (evolved ids fall back to their base sprite). */
function weaponSkin(id: WeaponId): { key: string; tint: number | null } {
  const s = WEAPON_SKIN[id];
  return { key: `wpn_${s ? s.base : id}`, tint: s ? s.tint : null };
}

/**
 * B7 — Mystery Box rarity flavour (render-only; no gameplay change). The box-reveal
 * glow + a short label riff on the rolled weapon's rarity: the Ray Gun and its
 * evolutions are LEGENDARY gold, the heavy hardware is RARE blue, the basics COMMON.
 */
const WEAPON_RARITY: Record<WeaponId, { label: string; color: number }> = {
  pistol: { label: 'COMMON', color: 0xbfc4cc },
  katana: { label: 'COMMON', color: 0xbfc4cc },
  bat: { label: 'COMMON', color: 0xbfc4cc },
  smg: { label: 'COMMON', color: 0xbfc4cc },
  shotgun: { label: 'COMMON', color: 0xbfc4cc },
  machinegun: { label: 'RARE', color: 0x4ec6ff },
  minigun: { label: 'RARE', color: 0x4ec6ff },
  rpg: { label: 'RARE', color: 0x4ec6ff },
  chainsaw: { label: 'RARE', color: 0x4ec6ff },
  raygun: { label: 'LEGENDARY', color: 0xffd24a },
  wunderwaffe: { label: 'LEGENDARY', color: 0xffd24a },
  dragonsbreath: { label: 'LEGENDARY', color: 0xffd24a },
  deathmachine: { label: 'LEGENDARY', color: 0xffd24a },
};

/** COD interactable marker colours + floating power-up icon styles. */
const KIND_COLOR: Record<string, number> = { mysterybox: 0xffcf4e, packapunch: 0xb060ff, wallbuy: 0x4ec6ff, power: 0xff5a5a };
const PU_STYLE: Record<string, { c: number; s: string }> = {
  maxammo: { c: 0x4ec6ff, s: 'MAX' },
  instakill: { c: 0xff5a5a, s: 'INSTA' },
  nuke: { c: 0xff8a3a, s: 'NUKE' },
  doublepoints: { c: 0xffcf4e, s: 'x2' },
  firesale: { c: 0x8affa0, s: 'SALE' },
};

/**
 * Colour-blind aid: a short letter tag drawn on each elite aura so affixes are
 * distinguishable WITHOUT relying on hue (info is never colour-only).
 * S=Swift · T=Tank · D=shielDed · B=Blast (volatile) · V=Vampiric.
 */
const AFFIX_TAG: Record<AffixId, string> = { swift: 'S', tank: 'T', shielded: 'D', volatile: 'B', vampiric: 'V' };

/** Co-op ping styling: kind → marker colour + short emoji-free label. */
const PING_KIND_COLOR: Record<string, number> = { enemy: 0xff5a5a, loot: 0x4ec6ff, go: 0xffffff, danger: 0xff8a3a };
const PING_KIND_LABEL: Record<string, string> = { enemy: 'ENEMY', loot: 'LOOT', go: 'GO', danger: '!' };

const DEPTH_FLOOR = -3;
const DEPTH_BLOOD = -2;
const DEPTH_DARK = 10;
/** #43 2.5D: standing props draw over the characters (a zombie behind a train is behind it), under the dark. */
const DEPTH_PROPS = 4.5;
/** #43 2.5D: the standing walls light themselves, so they sit over the darkness + the coloured light passes. */
const DEPTH_WALLS3D = DEPTH_DARK + 0.27;
/** #51 the 3D cast lights itself and stands over the walls (LOS already hides whoever is behind one). */
const DEPTH_CHARS3D = DEPTH_DARK + 0.28;
/** #51 how tall a character stands, in collision radii (the hound is long, not tall). */
const CHAR_HEIGHT_RADII: Record<string, number> = { hound: 3.4, bloater: 4.6, boomer: 5.4, broodmother: 5, butcher: 5.4, warden: 5.6 };
/** #51 how tall a character stands (world px) */
const charHeight = (type: string, radius: number): number => radius * (CHAR_HEIGHT_RADII[type] ?? 6.2);
/** #53 a held gun stands this share of a survivor's height off the floor (measured: the rifle walk carries it at the shoulder): rounds fly at that height */
const SHOT_H = 0.74;
/** #53 a round eases from the muzzle onto that line over its first … px */
const SHOT_BLEND = 140;
/** #55 the 3D gun's recoil envelope for a gun's heft (WeaponDef.recoil: SMG 0.55 … RPG 3.4) → 0..1 */
const gunKickOf = (recoil: number): number => Math.min(1, 0.3 + 0.22 * recoil);
const GUN_KICK_EASE = 16; // /s: the gun settles back in ≈ 0.15 s
const LOW_MAG_FRAC = 0.2; // the last fifth of a box mag ticks
/** #53 a round strikes a body at gun height, but no higher than this share of it (a hound is short) */
const HIT_TOP = 0.85;
const CORPSES_3D = 14;
const CORPSE_3D_SEC = 22;
/** Kill hitstop (solo only — in co-op a freeze would stall everyone's sim). */
const HITSTOP_BIG = 0.06;
const HITSTOP_CD = 0.6;
/** Wave-clear slow motion (solo) — real seconds, and the slowest speed reached. */
const SLOWMO_LEN = 1.15;
const SLOWMO_MIN = 0.22;
/** How much of the world the darkness hides outside any light (lamps + flashlights cut it). */
const DARKNESS_ALPHA = 0.86;
const DEPTH_HUD = 20;

/** Characters: 4×4 walk-cycle spritesheets + a corpse pose each (rendered from Meshy models, tools/art). */
const CHARS = ['player', 'shambler', 'runner', 'brute', 'bloater', 'screamer', 'hound', 'spitter', 'boomer', 'stalker', 'armored', 'butcher', 'broodmother', 'warden'] as const;

/** Held-weapon length in world px (the art has real proportions, so size by length, not height). */
const WEAPON_LEN: Record<string, number> = {
  wpn_pistol: 20, wpn_smg: 27, wpn_shotgun: 36, wpn_machinegun: 38, wpn_minigun: 38,
  wpn_rpg: 40, wpn_katana: 42, wpn_bat: 36, wpn_chainsaw: 38, wpn_raygun: 24,
};

const ASSETS = [
  'wpn_pistol', 'wpn_smg', 'wpn_shotgun', 'wpn_machinegun', 'wpn_minigun',
  'wpn_rpg', 'wpn_katana', 'wpn_bat', 'wpn_chainsaw', 'wpn_raygun',
  'crate', 'ammo', 'health', 'muzzle', 'explosion', 'rocket', 'blood',
  'floor', 'wall', 'door_closed', 'door_open', 'wallface_facility', 'wallface_metro', // #43 wall faces
  // #35 BLACKWATER METRO
  'floor_ticket', 'floor_platform', 'floor_tracks', 'floor_flooded', 'floor_depot', 'floor_office', 'wall_metro',
  'prop_train', 'prop_turnstile', 'prop_booth', 'prop_seats',
  'light_glow', 'light_cone',
  // room identity (tools/art/world.json): per-room floors, cover props, set dressing
  'floor_lobby', 'floor_hall', 'floor_west', 'floor_east', 'floor_parking', 'floor_warehouse',
  'floor_sewer', 'floor_cave', 'floor_generator',
  'prop_car', 'prop_crates', 'prop_desk', 'prop_bed', 'prop_planter', 'prop_counter', 'prop_barrels',
  'prop_genunit', 'prop_firebarrel',
  'decal_bloodtrail', 'decal_papers', 'decal_glass', 'decal_puddle', 'decal_oil', 'decal_debris',
  'decal_bones', 'decal_cables', 'decal_grate', 'decal_hazard',
  // #33: breakable props + lasting blood / scorch
  'prop_xbarrel', 'prop_wcrate', 'prop_wcrate_broken', 'decal_splat', 'decal_scorch',
  // #35 content pack: throwables, perk machines + HUD badges, fire, fog
  'thr_frag', 'thr_molotov', 'thr_lure',
  'mach_ironhide', 'mach_quickhands', 'mach_lifeline', 'mach_hairtrigger', 'mach_stride', 'mach_deadeye',
  'icon_ironhide', 'icon_quickhands', 'icon_lifeline', 'icon_hairtrigger', 'icon_stride', 'icon_deadeye',
  'fx_flame', 'fx_fog',
  // #35 the main quest
  'q_fuse', 'q_antenna', 'q_circuit', 'q_tripod', 'q_barrel', 'q_bench', 'q_valve', 'q_transmitter', 'q_turret',
  'q_coupler', 'q_brakes', 'q_battery', 'q_lever', 'q_railcar', // #45 LAST TRAIN
] as const;

const SOUNDS = [
  'shot', 'rpglaunch',
  // real CC0 gunshot recordings, 2-3 variants per gun (tools/art/pack_sfx.py)
  'pistol_a', 'pistol_b', 'pistol_c', 'smg_a', 'smg_b', 'shotgun_a', 'shotgun_b', 'shotgun_c',
  'mg_a', 'mg_b', 'mini_a', 'mini_b', 'rpg_boom', 'ray', 'wunder',
  // bullet impacts on rock (synth, tools/art/pack_sfx.py)
  'impact', 'ricochet',
  // reloads + headshot
  'reload_out', 'reload_in', 'rifle_out', 'rifle_in', 'shell', 'pump', 'rpg_load', 'dryfire', 'headshot',
  'explosion', 'squelch', 'whoosh', 'hurt', 'door', 'heartbeat',
  'growl', 'snarl', 'baby', 'knock', 'creak',
  // B5 — dynamic music: a boss/dog-round stinger (one-shot) + the tension stem.
  // `music_tension` is loaded here but driven as a persistent looping LAYER (see
  // loadAudioDeferred / updateDynamicMusic), not fired via sfx().
  'sting_boss', 'music_tension',
  // #33 feel pack (tools/art/pack_sfx.py FX): footsteps per floor, zombie voices, world
  'step_con_1', 'step_con_2', 'step_con_3', 'step_con_4', 'step_wood_1', 'step_wood_2', 'step_wood_3',
  'step_tile_1', 'step_tile_2', 'step_tile_3', 'step_metal_1', 'step_metal_2', 'step_metal_3',
  'step_water_1', 'step_water_2', 'step_water_3', 'step_grav_1', 'step_grav_2', 'step_grav_3', 'thud_1', 'thud_2',
  'zv_moan_1', 'zv_moan_2', 'zv_moan_3', 'zv_moan_4', 'zv_moan_5', 'zv_snarl_1', 'zv_snarl_2', 'zv_snarl_3',
  'zv_brute_1', 'zv_brute_2', 'zv_brute_3', 'zv_shriek_1', 'zv_shriek_2', 'zv_gurgle_1', 'zv_gurgle_2', 'zv_gurgle_3',
  'zv_spit_1', 'zv_hiss_1', 'zv_hiss_2', 'zv_armor_1', 'zv_armor_2', 'zv_attack_1', 'zv_attack_2', 'zv_attack_3',
  'zv_death_1', 'zv_death_2', 'zv_death_3', 'zv_death_4',
  'crate_hit_1', 'crate_hit_2', 'crate_break_1', 'crate_break_2', 'barrel_hit_1', 'barrel_hit_2', 'debris',
  'glass_1', 'glass_2', 'steam_1', 'steam_2', 'splat_1', 'splat_2', 'slam', 'mk_sting', 'drips', 'gen_hum',
  'horn', 'train_rumble', 'train_pass', // #45 the metro train
  // #35 content pack (tools/art/pack_sfx.py --cp)
  'pin', 'drink', 'freeze', 'clink', 'fire_loop', 'ignite', 'beep', 'jingle', 'zap', 'powerdown',
] as const;

type SoundKey = (typeof SOUNDS)[number];

/**
 * Per-weapon fire voice: several real recordings rotated (never the same one twice in
 * a row) with a little pitch/volume jitter, so sustained fire never sounds looped.
 */
const GUN_VOICE: Record<string, { keys: SoundKey[]; vol: number; rate?: number }> = {
  pistol: { keys: ['pistol_a', 'pistol_b', 'pistol_c'], vol: 0.5 },
  smg: { keys: ['smg_a', 'smg_b'], vol: 0.36 },
  shotgun: { keys: ['shotgun_a', 'shotgun_b', 'shotgun_c'], vol: 0.6 },
  dragonsbreath: { keys: ['shotgun_a', 'shotgun_b', 'shotgun_c'], vol: 0.62, rate: 0.9 },
  machinegun: { keys: ['mg_a', 'mg_b'], vol: 0.42 },
  minigun: { keys: ['mini_a', 'mini_b'], vol: 0.3, rate: 1.06 },
  deathmachine: { keys: ['mini_a', 'mini_b'], vol: 0.32, rate: 0.94 },
  rpg: { keys: ['rpg_boom'], vol: 0.55 },
  raygun: { keys: ['ray'], vol: 0.42 },
  wunderwaffe: { keys: ['wunder'], vol: 0.55 },
};

/** #33: how each gun kicks in the hand (Taptic). The gate in haptics.ts keeps full-auto from mushing. */
const FIRE_HAPTIC: Partial<Record<WeaponId, HapticKind>> = {
  pistol: 'light', smg: 'tick', shotgun: 'heavy', dragonsbreath: 'heavy', machinegun: 'light',
  minigun: 'tick', deathmachine: 'tick', rpg: 'heavy', raygun: 'medium', wunderwaffe: 'heavy',
};

/** Reload voice per weapon: [start, finish]; tube-fed guns add a shell per round + a pump. */
const RELOAD_VOICE: Record<string, [SoundKey | null, SoundKey]> = {
  pistol: ['reload_out', 'reload_in'],
  raygun: ['reload_out', 'reload_in'],
  wunderwaffe: ['rifle_out', 'rifle_in'],
  smg: ['rifle_out', 'rifle_in'],
  machinegun: ['rifle_out', 'rifle_in'],
  minigun: ['rifle_out', 'rifle_in'],
  deathmachine: ['rifle_out', 'rifle_in'],
  rpg: [null, 'rpg_load'],
  shotgun: [null, 'pump'],
  dragonsbreath: [null, 'pump'],
};

/** #35 Pack-a-Punch element tracers: [glow, core]. */
const ELEM_TRACER: Record<string, [number, number]> = { fire: [0xff5a1a, 0xffc070], frost: [0x5ac8ff, 0xe0f6ff], shock: [0x9a7aff, 0xeae0ff] };

/** Muzzle flash / light tint for the energy and incendiary weapons (others burn warm). */
const MUZZLE_TINT: Record<string, number> = { raygun: 0x6dff7a, wunderwaffe: 0x6ac8ff, dragonsbreath: 0xff8a3a };


interface SpriteItem {
  id: number;
  x: number;
  y: number;
  texture: string;
  height: number; // display height in px, aspect preserved
  rotation: number;
  visible: boolean;
  tintFill?: number; // solid flash colour (hit/telegraph)
  tint?: number;
  wobble?: number; // walk-sway amplitude in radians (0/undefined = none)
  frame?: number; // spritesheet frame (walk cycle)
  size?: number; // square display size (spritesheet frames) — overrides `height`
}

export class GameScene extends Phaser.Scene {
  private state!: GameState;
  private loop = new FixedLoop(SIM_DT);
  private inputCollector!: InputCollector;
  private touch!: TouchControls; // A10: mobile twin-stick overlay (inert on desktop)
  private role: 'solo' | 'host' | 'guest' = 'solo';
  private localIndex = 0;
  // Daily/seeded run: one stateful rng instance per run, threaded to every stepSim
  // call so the whole run is reproducible from `seed`. Undefined ⇒ normal run
  // (stepSim falls back to Math.random). Only the solo/host sim consumes it.
  private seed?: string;
  private simRng?: () => number;
  private dailyHud?: Phaser.GameObjects.Text; // seed + live score, daily runs only
  private hostNet?: HostNet;
  private guestNet?: GuestNet;
  private bcastAccum = 0; // host: throttle snapshots to ~30 Hz
  private predicted?: PlayerState; // guest: locally-predicted own player (kills input lag)
  private camTarget!: Phaser.GameObjects.Image; // invisible; camera follows it
  private playerBodies = new Map<number, Phaser.GameObjects.Image>();
  private playerWeapons = new Map<number, Phaser.GameObjects.Image>();
  private reviveRings = new Map<number, Phaser.GameObjects.Arc>();
  private prevLocalFireCd = 0;
  private meleeArc!: Phaser.GameObjects.Arc;
  private doorSprites: Phaser.GameObjects.Image[] = [];
  /** Tracers / energy bolts / acid globs, redrawn each frame ABOVE the dark (they glow). */
  private tracerG!: Phaser.GameObjects.Graphics;
  /** Reload progress ring around the local player. */
  private reloadG!: Phaser.GameObjects.Graphics;
  private reloadBarG!: Phaser.GameObjects.Graphics;
  private reserveText!: Phaser.GameObjects.Text;
  private lastCritId = 0;
  private critPopT = 0; // throttle HEADSHOT popups (a shotgun can crit several pellets at once)
  private prevReload = { w: '', mag: -1, weapon: '' }; // local reload state last frame (drives reload sounds)
  private dryFireT = 0;
  private xhGap = 0; // #55 the crosshair's eased spread ticks (screen px)
  private gunKick = new Map<number, number>(); // #55 slot → the held 3D gun's recoil envelope (1 = the shot, eases to 0)
  private rocketSprites = new Map<number, Phaser.GameObjects.Image>();
  private enemySprites = new Map<number, Phaser.GameObjects.Image>();
  /** Walk-cycle phase per enemy id / player slot (render-only). */
  private enemyPhase = new Map<number, number>();
  private enemyAtk = new Map<number, number>(); // attack-loop phase (0..1) while clawing at a survivor
  private playerPhase = new Map<number, number>();
  private playerLastPos = new Map<number, { x: number; y: number }>();
  private affixAuras = new Map<number, Phaser.GameObjects.Arc>(); // faint elite glow behind affixed enemies
  private affixTags = new Map<number, Phaser.GameObjects.Text>(); // letter tag on each elite aura (colour-blind aid: never colour-only)
  private hcOutlines = new Map<number, Phaser.GameObjects.Arc>(); // high-contrast: bright ring around every on-screen enemy
  private dangerAuras = new Map<number, Phaser.GameObjects.Arc>(); // pulsing "about to blow" rings behind boomers / volatile elites
  private chargingIds = new Set<number>(); // enemies mid wind-up last frame, so we sound the tension cue only on the rising edge
  private volatileIds = new Set<number>(); // volatile elites, so their death fires the boomer blast fx
  private lootSprites = new Map<number, Phaser.GameObjects.Image>();
  private bloodDecals: Phaser.GameObjects.Image[] = [];
  private explosiveBullets = new Map<number, { x: number; y: number; wpn?: string }>();
  private prevPlayerPos = { x: 0, y: 0 };
  private darkRT!: Phaser.GameObjects.RenderTexture;
  private glowImg!: Phaser.GameObjects.Image;
  private lightPulses: { x: number; y: number; life: number; max: number; size: number; tint?: number; fx?: number; fy?: number }[] = []; // (fx, fy: where the bloom sits, if not on the floor spot it lights)
  private recoil = 0;
  private dashGhostCd = 0;
  private hurtFx = 0;
  private hurtOverlay!: Phaser.GameObjects.Image; // red EDGE vignette (clear centre) on hits
  private hurtPopCd = 0; // ≤ 3 hit pops a second (photosensitive-safe)
  private hurtShown = 0; // eased vignette level actually drawn
  private perfMs: number[] = []; // passive frame-time log (perfSample)
  private bootFrames = 0; // boot breadcrumbs for the first frames (src/game/boot.ts)
  private perfZeds = 0;
  // Accessibility settings (render-layer, localStorage). Loaded once in create()
  // — they change only in the lobby, never mid-run, so no netcode/determinism risk.
  private settings: Settings = { colorblind: 'off', captions: true, shake: 1, flash: 1, highContrast: false, haptics: true, showFps: false, cinematic: true, depth3d: true, chars3d: true, voice: true, volMaster: 1, volMusic: 0.8, volSfx: 1, volVoice: 1 };
  // Captions: a small pooled stack of fading lines under the HUD for key audio cues.
  private captionRoot!: Phaser.GameObjects.Container;
  private captionLines: { t: Phaser.GameObjects.Text; life: number; max: number }[] = [];
  private captionLast = ''; // dedupe: suppress the same caption fired again immediately
  private captionLastAt = -1;
  private downOverlay!: Phaser.GameObjects.Rectangle; // desaturating vignette while the local player is downed
  private downedHud!: Phaser.GameObjects.Text; // centered "GET UP" / self-revive prompt when downed
  private zedOverlay!: Phaser.GameObjects.Rectangle; // A9: cool-blue vignette while Zed-Time is active
  private zedMeterBack!: Phaser.GameObjects.Rectangle; // A9: charge-meter track
  private zedMeterFill!: Phaser.GameObjects.Rectangle; // A9: charge-meter fill
  private zedMeterLabel!: Phaser.GameObjects.Text; // A9: "ZED n%" / "[X] READY" / countdown
  private prevZedActive = false; // A9: rising-edge detect to pop the activation flash
  private edgeCarry: PlayerInput | null = null; // local one-shots a zero-step frame didn't consume yet
  private prevNotice = ''; // rising-edge detect for announcer callouts → captions
  /** Announcer line timeline (render-only): queued behind a wave banner so the two never print on top of each other. */
  private noticeShow = { text: '', from: 0, until: 0 };
  private bannerUntil = 0; // time.now when the current big banner has faded
  private prevBossCount = 0; // rising-edge detect for boss spawns → caption
  private prevHp = 0;
  private prevWavePhase = '';
  private prevOpenDoors = 0;
  private prevMeleeSwing = 0;
  private prevDashLeft = 0;
  private heartbeat?: Phaser.Sound.BaseSound;
  // B5 — dynamic music: a persistent `music_tension` layer created once (like the
  // bed) and volume-driven per frame from state.intensity, plus the smoothed
  // current volumes for both layers (lerped so nothing jumps).
  private tensionMusic?: Phaser.Sound.BaseSound;
  private tensionVol = 0; // smoothed tension-layer volume
  private bedVol = BED_BASE; // smoothed base-bed volume
  private prevDogRound = false; // rising-edge detect for the hellhound-round stinger
  private stingerCd = 0; // shared cooldown so mood stingers can't spam
  private growlCd = 2;
  private eng: SoundEngine | null = null; // #33 spatial voice engine (null without WebAudio)
  private scape: Soundscape | null = null;
  private tallWalls: { x: number; y: number; w: number; h: number }[] = []; // rock walls (not clutter) for sound occlusion
  private audioSolids: { x: number; y: number; w: number; h: number }[] = [];
  private earPos = { x: 0, y: 0 };
  private watchIdx = -1; // #45 the teammate a fully-dead survivor is watching
  private fireGlow = new Map<number, number>(); // #45 per-slot smoothed fire glow on the walls
  private doorWasShut: boolean[] = []; // #45
  private mapId: MapId = 'facility'; // #45
  private resumed: SavedRun | null = null; // #45 the save this run was continued from
  private savedWave = -1; // #45 the wave the last autosave saw
  private resumePause = false; // #45 a continued run opens paused
  private loadoutId?: string; // #45
  private watchText?: Phaser.GameObjects.Text;
  private attackingIds = new Set<number>();
  private barkCd = 0;
  private remoteFireCd = new Map<number, number>();
  private propSprites: Phaser.GameObjects.Image[] = []; // #33 breakable crates / barrels (index = state.props)
  private propShadows: Phaser.GameObjects.Image[] = [];
  private propPrevHp: number[] = [];
  private propHitT = new Map<number, number>(); // prop index → shake seconds left
  private smokePool: Phaser.GameObjects.Image[] = [];
  private stagger = new Map<number, { x: number; y: number; r: number }>(); // #33 hit stagger (render offset)
  private dmgArrows: { a: number; life: number }[] = []; // #33 damage-direction markers
  private dmgArrowG!: Phaser.GameObjects.Graphics;
  private motesG!: Phaser.GameObjects.Graphics;
  private ripples: Phaser.GameObjects.Arc[] = [];
  private rippleCd = 0;
  private genSpots: { x: number; y: number; cd: number }[] = [];
  private chain = new KillChain(); // #33 multi-kill callouts
  private awardH = 0;
  private prevKills = 0;
  private chainText?: Phaser.GameObjects.Text;
  private chainTierShown = 0;
  private chainHideAt = 0;
  private bossFocus: { id: number; t: number } | null = null; // #33 boss intro camera
  private bossCard?: Phaser.GameObjects.Container;
  private ambientCd = 8;
  private cfx!: ContentFx; // #35 machines, throwables, fire, status effects, perk badges
  private fogK = 0; // #35 eased fog-round amount
  private blackK = 0; // #35 eased blackout amount
  private fogImg?: Phaser.GameObjects.TileSprite;
  // #35 progression: this run's tracker, the saved profile, live toasts
  private tracker = new RunTracker();
  private progress: Progress = loadProgress();
  private progressUi!: ProgressUi;
  private progT = 0;
  private runAch = new Set<string>();
  private runChal = new Set<string>();
  private todays: { daily: ChallengeDef[]; weekly: ChallengeDef[] } = { daily: [], weekly: [] };
  private runStartMs = 0;
  private questDone = false; // #35 part 6 sets it
  private voices!: VoiceDirector; // #35 survivor voices + quick-chat bubbles
  private qfx!: QuestFx; // #35 the main quest on screen
  private hasQuest = false;
  private pad = new GamepadPoller(); // #35 gamepad
  private padAim = { x: 1, y: 0 };
  private padAimT = 0; // seconds the pad keeps owning the aim after it last aimed / fired
  private padFocus = 0; // focused shop cell / draft card / button while a pad drives a menu
  private padFocusG?: Phaser.GameObjects.Graphics;
  private wheel!: ChatWheel;
  private reconnect: { since: number; next: number; busy: boolean; fails: number; ended: boolean; plan: 'host' | 'join' | 'old'; tried: boolean } | null = null;
  private hiddenAt = 0; // #45 when the app went to the background (a host away too long rejoins as a guest)
  private reconnectText?: Phaser.GameObjects.Text;
  private myStyle = { tracer: [0xffb347, 0xffe8b0] as [number, number], light: 0xffcf8f, outfit: undefined as number | undefined };
  private prevSpecial: string | null = null;
  private steadyLights: { x: number; y: number; size: number; alpha: number; tint?: number }[] = []; // this frame's extra lights (#35)
  private minimapG!: Phaser.GameObjects.Graphics; // static part: walls/doors/fog
  private minimapDot!: Phaser.GameObjects.Graphics; // per-frame player dot
  private explored = new Set<number>(); // fog-of-war cells the player has seen
  private minimapDirty = true;
  private mapW = 960;
  private mapH = 540;
  private hpFill!: Phaser.GameObjects.Rectangle;
  private hud!: Phaser.GameObjects.Text;
  private weaponHud!: Phaser.GameObjects.Text;
  private weaponIcon!: Phaser.GameObjects.Image;
  private bossBarBack!: Phaser.GameObjects.Rectangle;
  private bossBarFill!: Phaser.GameObjects.Rectangle;
  private bossLabel!: Phaser.GameObjects.Text;
  private overlay?: Phaser.GameObjects.Text;
  // Screen-space layout (Scale.EXPAND): live view size + safe area, and every HUD
  // element pinned to the screen edge it hugs (authored at 960×540, re-placed on resize).
  private lay: Layout = makeLayout(BASE_W, BASE_H);
  private pinned: { obj: Phaser.GameObjects.Components.Transform; a: Anchor; bx: number; by: number }[] = [];
  private fullRects: Phaser.GameObjects.Rectangle[] = []; // full-screen vignettes, sized to the view
  private draftDim?: Phaser.GameObjects.Rectangle;
  // Touch-first HUD buttons (screen space, edge-pinned): tapped via handleUiClick and
  // claimed in uiClaimsAt() so a tap on them never starts an aim stick / fires.
  private tapTargets: { obj: Bounded; onTap: () => void; pad: number; modal: boolean }[] = [];
  private shopPanelRect: Rect | null = null; // base coords
  private paused = false;
  private uiCam!: Phaser.Cameras.Scene2D.Camera; // unzoomed camera for screen-space HUD
  // premium HUD pieces
  private hpG!: Phaser.GameObjects.Graphics;
  private hpText!: Phaser.GameObjects.Text;
  private zedG!: Phaser.GameObjects.Graphics;
  private bossG!: Phaser.GameObjects.Graphics;
  private waveNum!: Phaser.GameObjects.Text;
  private weaponPanel!: Phaser.GameObjects.Image;
  private weaponTags!: Phaser.GameObjects.Text;
  private ammoText!: Phaser.GameObjects.Text;
  private hpShown = 1; // last frame's HP fraction (detects a hit → chip trail)
  private hpChip = 1; // white "damage chip" fraction trailing the real HP
  private hpChipHold = 0; // seconds before the chip starts draining
  private lastCash = -1;
  private hitMarkT = 0; // >0 while the reticle / crosshair flashes a confirmed hit
  private crosshair?: Phaser.GameObjects.Graphics; // desktop: drawn reticle replaces the OS cursor
  private casings: Phaser.GameObjects.Rectangle[] = []; // pooled brass
  // warm additive light drawn OVER the darkness: flashlight pools + muzzle/explosion flares
  private lightRig!: LightRig; // lamps + occluded flashlights (src/game/lightrig.ts)
  private clutterKeys = new Set<string>(); // "x,y,w,h" of the low cover blocks (props, not rock)
  private bulletLast = new Map<number, { x: number; y: number; vx: number; vy: number; w?: string; splash: number }>(); // last frame's player rounds → wall impacts
  /** #53 per round: where it left from (sim) + the muzzle offset it eases out of (see shotAt) */
  private shotView = new Map<number, ShotOrigin>();
  private shotLift = 0; // #53 this frame: how far up the screen rounds fly (0 = flat sprites)
  private impactSfxCd = 0;
  private burnBarrels: { x: number; y: number }[] = []; // burn-barrel centres (embers)
  private emberT = 0;
  private hitstopT = 0; // >0: sim frozen (kill punch)
  private hitstopCd = 0;
  private slowmoT = 0; // >0: wave-clear slow motion
  private lookX = 0; // eased camera look-ahead offset
  private lookY = 0;
  private zoomBase = 0.9; // shows ≥1067×600 world px on this screen (relayout)
  private zoomCur = 0.9; // eased toward base × situation (bosses / hounds pull out)
  private zoomPunch = 0; // tweened push-in (wave clear)
  private darkX0 = 0; // where the darkness texture sits in screen space (it is sized for the widest zoom)
  private darkY0 = 0;
  private lastInput: PlayerInput | null = null; // this frame's local intent (camera lead)
  private worldCamScreen = new Set<Phaser.GameObjects.GameObject>(); // screen-space but drawn by the world camera
  private selfDrawn = new Set<Phaser.GameObjects.GameObject>(); // #43 drawn by the PropStack, never by a camera
  private walls3d?: Walls3D; // #43
  private stack!: PropStack; // #43
  private shadows!: CastShadows; // #43 character shadows
  private trainFx?: TrainFx; // #45 the metro train
  private depthFlashes: Flash[] = []; // #43 this frame's flashlights (walls + shadows)
  private depthPoints: (PointLight & { los?: boolean })[] = []; // #51 this frame's round lights (fire glow, blasts, glows)
  private depthAmbient = 0.14; // #51
  private chars3d?: Chars3D; // #51 the real-time 3D cast
  private chars3dOff = false; // #51 dropped back to sprites for this session (too slow)
  private hidden3d = new Set<Phaser.GameObjects.GameObject>(); // #51 sprites the 3D cast stands in for
  private corpses3d: { key: string; type: string; x: number; y: number; face: number; t: number }[] = []; // #51
  private perf3d = { t: 0, n: 0, ms: 0 }; // #51 frame-time watch while the cast draws
  private worldLamps: WorldLight[] = []; // #43 the map's lamps (same order as the LightRig's levels)
  private warmFlares: Phaser.GameObjects.Image[] = [];
  private routed = new WeakSet<Phaser.GameObjects.GameObject>();
  private fpsText?: Phaser.GameObjects.Text;
  private fpsAcc = 0;
  private bench?: { t: number; frames: number[]; done: boolean };
  private pauseUi: { show: (on: boolean) => void } | null = null;
  private pauseBtn?: Phaser.GameObjects.Container;
  private weaponChips: { c: Phaser.GameObjects.Container; bg: Phaser.GameObjects.Graphics; t: Phaser.GameObjects.Text; key: string }[] = [];
  private touchUse: string | null = null; // touch: label of the actionable interaction nearby (USE button)
  private reticle?: Phaser.GameObjects.Arc; // touch: ring on the auto/assist aim target
  private frameSolids: ReturnType<typeof mapSolids> | null = null; // LOS blockers, computed once per frame on demand
  private static readonly CHIP_W = 92;
  private cashHud!: Phaser.GameObjects.Text;
  // B9 — onboarding: contextual just-in-time tips. A pure queue (one tip at a time)
  // + an in-memory mirror of the localStorage "seen" set so first-time detection runs
  // each frame without touching storage. Render/localStorage-only; sim untouched.
  private tipQueue: TipQueueState = createTipQueue();
  private tipsSeen = new Set<string>();
  private tipText!: Phaser.GameObjects.Text; // upper-centre toast under the wave HUD
  // guest render smoothing (entity interpolation) — targets updated per snapshot,
  // render positions eased toward them so 30 Hz snapshots look like 60 fps motion.
  private smoothEnemy = new Map<number, { x: number; y: number }>();
  private smoothRemote = new Map<number, { x: number; y: number }>();
  // reusable circle pool (bullet tracers + blood particles) — kills GC churn.
  private circlePool: Phaser.GameObjects.Arc[] = [];
  // between-wave shop (Phaser-native, host-authoritative buys via InputCollector)
  private shopRoot!: Phaser.GameObjects.Container;
  private shopButtons: { bg: GlassBox; label: Phaser.GameObjects.Text; cost: Phaser.GameObjects.Text; item: number; def?: DeployableKind }[] = [];
  // screen-space hit rects (manual hit-testing — Phaser input on a scrollFactor-0
  // container mis-tests once the camera scrolls, so we test pointer.x/y ourselves)
  private shopHit: { x0: number; y0: number; x1: number; y1: number; i: number; def?: DeployableKind }[] = [];
  private draftHit: { x0: number; y0: number; x1: number; y1: number; i: number }[] = [];
  private banishHit: { x0: number; y0: number; x1: number; y1: number; i: number }[] = []; // ✕ per card
  private rerollHit: { x0: number; y0: number; x1: number; y1: number } | null = null; // reroll button
  // perk draft overlay
  private draftRoot!: Phaser.GameObjects.Container;
  private draftCards: {
    bg: GlassBox;
    title: Phaser.GameObjects.Text;
    body: Phaser.GameObjects.Text;
    banish: Phaser.GameObjects.Text;
  }[] = [];
  private rerollBtn!: { bg: GlassBox; label: Phaser.GameObjects.Text };
  private pointerOverUI = false; // true while the cursor is over a shop/draft button (suppress fire)
  // extraction beacon (world-space) + on-screen escape bar
  private extractBeacon!: Phaser.GameObjects.Arc;
  private extractArrow!: Phaser.GameObjects.Triangle;
  private extractBarBack!: Phaser.GameObjects.Rectangle;
  private extractBarFill!: Phaser.GameObjects.Rectangle;
  private extractLabel!: Phaser.GameObjects.Text;
  // A8 defend: the generator body (world-space), its HP bar over it, and a top HUD line
  private genBody!: Phaser.GameObjects.Rectangle;
  private genGlow!: Phaser.GameObjects.Arc;
  private genBarBack!: Phaser.GameObjects.Rectangle;
  private genBarFill!: Phaser.GameObjects.Rectangle;
  private genHud!: Phaser.GameObjects.Text; // "DEFEND · GENERATOR 80%  ·  WAVE 4 / 15"
  // COD layer render
  private codMarkers: { icon: Phaser.GameObjects.Star; label: Phaser.GameObjects.Text }[] = [];
  private codPrompt!: Phaser.GameObjects.Text; // screen-space "[F] buy …" line
  private codNotice!: Phaser.GameObjects.Text; // announcer banner (MAX AMMO, POWER ON, …)
  private codStatus!: Phaser.GameObjects.Text; // active power-up timers
  private powerupNodes = new Map<number, { g: Phaser.GameObjects.Star; t: Phaser.GameObjects.Text }>();
  private boxRevealIcon!: Phaser.GameObjects.Image;
  private boxRevealLabel!: Phaser.GameObjects.Text; // B7: rarity flavour under the box reveal
  private boxPrevXY: { x: number; y: number } | null = null; // B7: last box spot, to telegraph the teddy relocate
  // co-op ping markers (world-space, pooled by ping id) + teammate status + off-screen threat arrows
  private pingNodes = new Map<number, { chevron: Phaser.GameObjects.Triangle; dot: Phaser.GameObjects.Arc; label: Phaser.GameObjects.Text }>();
  private teammateHud = new Map<number, { back: Phaser.GameObjects.Rectangle; fill: Phaser.GameObjects.Rectangle; name: Phaser.GameObjects.Text }>();
  private threatArrows = new Map<number, Phaser.GameObjects.Triangle>();
  // A7 deployables: pooled barricade bodies (+ hp bars) and pulsing trap rings, plus a build bar + placement preview
  private barricadeSprites = new Map<number, Phaser.GameObjects.Image>();
  private barricadeBars = new Map<number, { back: Phaser.GameObjects.Rectangle; fill: Phaser.GameObjects.Rectangle }>();
  private trapRings = new Map<number, { ring: Phaser.GameObjects.Arc; core: Phaser.GameObjects.Arc }>();
  private prevTrapCd = new Map<number, number>(); // detect the zap edge (cd jumps up) to flash the ring
  private buildBar!: Phaser.GameObjects.Text; // screen-space "[B] BARRICADE $500" bar
  private buildPreviewBox!: Phaser.GameObjects.Rectangle; // barricade footprint preview at the aim point
  private buildPreviewRing!: Phaser.GameObjects.Arc; // trap radius preview at the aim point

  // Each run (and each restart) gets a FRESH scene instance under a new key —
  // see restartRun(). Reusing one instance via scene.restart() kept every per-run
  // field (object pools, hit-rect arrays, the game-over overlay ref) stale.
  private static runSeq = 0;

  constructor(key = 'game') {
    super(key);
  }

  preload(): void {
    bootMark('preload');
    // Only images block first render; audio is loaded in the background after
    // create() so a slow/stalled audio decode can never keep the game black.
    for (const key of ASSETS) this.load.image(key, `${ASSET_BASE}assets/${key}.png`);
    for (const key of CHARS) {
      const f = CHAR_ART[key].frame;
      this.load.spritesheet(key, `${ASSET_BASE}assets/chars/${key}.png`, { frameWidth: f, frameHeight: f });
      const art = CHAR_ART[key];
      // the claw / lunge loop + the fall (its last frame is the corpse — no separate pose)
      if (art.attack) this.load.spritesheet(`${key}_attack`, `${ASSET_BASE}assets/chars/${key}_attack.png`, { frameWidth: f, frameHeight: f });
      if (art.death) {
        const df = art.death.frame ?? f;
        this.load.spritesheet(`${key}_death`, `${ASSET_BASE}assets/chars/${key}_death.png`, { frameWidth: df, frameHeight: df });
      }
      if (!art.death || key === 'player') this.load.image(`${key}_dead`, `${ASSET_BASE}assets/chars/${key}_dead.png`);
    }
  }

  /** Load all sound assets in the background; play the music bed once ready. */
  private loadAudioDeferred(): void {
    for (const key of SOUNDS) this.load.audio(key, `${ASSET_BASE}assets/audio/${key}.wav`);
    for (const key of VOICE_KEYS) this.load.audio(key, `${ASSET_BASE}assets/audio/${key}.wav`); // #35 survivor voices
    this.load.audio('music', `${ASSET_BASE}assets/audio/music.wav`);
    const startMusic = () => {
      if (this.sound.locked || !this.cache.audio.exists('music')) return;
      // The bed is global and survives a run restart; the per-run tension layer is torn
      // down on shutdown/destroy, so (re)create it even when the bed is already playing.
      if (!this.sound.get('music')) this.sound.play('music', { loop: true, volume: BED_BASE });
      // B5 — start the tension LAYER looping in sync with the bed, silent to begin
      // (near-0 intensity), then faded up per frame by updateDynamicMusic. Created
      // once and kept persistent (guarded like the bed so it never double-starts).
      if (this.cache.audio.exists('music_tension') && !this.sound.get('music_tension')) {
        this.tensionMusic = this.sound.add('music_tension', { loop: true, volume: 0 });
        this.tensionMusic.play();
        this.tensionVol = 0;
        this.bedVol = BED_BASE;
      }
    };
    this.load.once(Phaser.Loader.Events.COMPLETE, startMusic);
    this.sound.once(Phaser.Sound.Events.UNLOCKED, startMusic);
    this.load.start();
  }

  /** One-shot sound. `jitter` (± fraction) varies the pitch every play so repeats never sound looped. */
  private sfx(key: SoundKey, volume = 0.5, rate = 1, jitter = 0.04, at?: { x: number; y: number }, group: VoiceGroup = 'world', reverb = 1): void {
    // #33: positioned through the spatial engine (pan / distance / walls / room reverb)
    if (this.eng) {
      this.eng.play(key, { vol: volume, rate, jitter, at, group, reverb });
      return;
    }
    if (!this.cache.audio.exists(key)) return; // skip until loaded
    let v = volume;
    if (at) v *= Math.max(0, 1 - Math.hypot(at.x - this.earPos.x, at.y - this.earPos.y) / 1150);
    if (v > 0.01) this.sound.play(key, { volume: v, rate: rate * (1 - jitter + Math.random() * 2 * jitter) });
  }

  private lastGunKey = '';
  /** One shot of a weapon's voice: a random recording (not the last one) with pitch/level jitter. */
  private playGun(weapon: string, at?: { x: number; y: number }): void {
    const v = GUN_VOICE[weapon];
    if (!v) return this.sfx('shot', 0.42, 1, 0.04, at, 'gun');
    let k = v.keys[Math.floor(Math.random() * v.keys.length)];
    if (k === this.lastGunKey && v.keys.length > 1) k = v.keys[(v.keys.indexOf(k) + 1) % v.keys.length];
    this.lastGunKey = k;
    // your own gun rings around the room you're in (a sewer shot echoes down the tunnel)
    this.sfx(k, v.vol * (0.9 + Math.random() * 0.15), v.rate ?? 1, 0.05, at, 'gun', 1.35);
    if (weapon === 'rpg') this.sfx('rpglaunch', 0.3, 1, 0.04, at, 'gun'); // the rocket motor whoosh on top of the blast
  }

  create(): void {
    bootMark('create');
    this.settings = getSettings(); // accessibility prefs (shake/flash/colour-blind/captions/contrast)
    setHapticsEnabled(this.settings.haptics);
    const session = getSession();
    // #35: the host picks the map (guests are told in the start message); ?map=metro for playtests
    const qmap = new URLSearchParams(window.location.search).get('map');
    const map = buildMap(qmap === 'metro' || qmap === 'facility' ? qmap : session.map ?? 'facility');
    useRooms(map.id);
    this.mapId = map.id; // #45
    this.role = session.role;
    if (session.role === 'host') {
      this.hostNet = session.net;
      this.localIndex = 0;
    } else if (session.role === 'guest') {
      this.guestNet = session.net;
      this.localIndex = session.you;
    }
    // Seeded (daily) run: build ONE rng from the seed for this whole run. On a
    // scene.restart() create() runs again → a fresh rng from the same seed → the
    // run replays identically, which is exactly what a daily challenge wants.
    if (session.role === 'solo' && session.seed) {
      this.seed = session.seed;
      this.simRng = mulberry32(hashSeed(session.seed));
    }
    const numPlayers = session.role === 'host' ? session.players : session.role === 'guest' ? 4 : 1;
    // A8: the host/solo player's chosen objective mode. Guests init endless and get
    // the real mode + objective from the very first snapshot (both are serialized).
    const mode = session.role === 'solo' || session.role === 'host' ? session.mode ?? 'endless' : 'endless';
    // #35 difficulty: the host decides (guests read it from the snapshot); ?diff=hard for playtests
    const qd = new URLSearchParams(window.location.search).get('diff');
    const difficulty: Difficulty =
      session.role === 'guest' ? 'normal' : qd === 'easy' || qd === 'hard' || qd === 'hardcore' || qd === 'normal' ? qd : session.difficulty ?? 'normal';
    this.state = createGameState(
      map.walls,
      map.spawnZones,
      map.doors,
      map.playerStart,
      { width: map.width, height: map.height },
      numPlayers,
      map.extractionPoint,
      map.interactables,
      mode,
      map.generatorPoint,
      map.props,
      difficulty,
    );
    if (session.role === 'guest') this.state.players.forEach((p, i) => (p.alive = i === this.localIndex));
    this.state.track = map.track ?? null; // #45 the metro's live line (static: every peer builds it from the map)
    // #35 THE SIGNAL: the main quest runs in endless mode (guests get it from the snapshot)
    this.hasQuest = !!map.quest && mode === 'endless' && !(session.role === 'solo' && session.seed);
    if (this.hasQuest && session.role !== 'guest') this.state.quest = initQuest(map.quest!, this.simRng ?? Math.random);

    // Meta-progression: the host/solo player applies its unlocked starting loadout to
    // its OWN player before any snapshot exists. Guests keep the default start (the
    // host's loadout is not synced — this is a render/session-layer choice, never
    // part of the netcoded Snapshot). See src/game/loadouts.ts.
    if (session.role !== 'guest' && session.loadout) {
      applyLoadout(this.state, this.state.players[this.localIndex], session.loadout);
    }
    // #45 resume: CONTINUE brings the saved solo run back exactly as it was saved;
    // any other solo start begins a new run, so the old save goes
    if (session.role === 'solo') {
      this.loadoutId = session.loadout;
      const saved = session.resume ? loadRun() : null;
      if (saved && saved.map === map.id) {
        this.state = reviveState(saved.state);
        this.resumed = saved;
      } else if (!session.seed) clearRun();
    }

    // Debug/playtest: ?wave=N jumps straight to wave N with a short countdown;
    // ?zoo=1 lines up one of every enemy type; ?at=x,y teleports the start.
    const qs = new URLSearchParams(window.location.search);
    if (import.meta.env.VITE_BENCH === '1') qs.set('bench', '1');
    const at = (qs.get('at') ?? '').split(',').map(Number);
    if (at.length === 2 && at.every(Number.isFinite)) {
      this.state.player.pos = { x: at[0], y: at[1] };
    }
    if (qs.has('power')) this.state.powerOn = true; // ?power — lights on from the start
    if (qs.has('mute')) this.sound.mute = true; // ?mute — automated checks run the whole audio graph silently
    this.sound.volume = this.settings.volMaster; // #35 master volume
    if (qs.has('diag')) {
      // ?diag — print any runtime error on screen (WebKit / simulator checks have no console)
      const box = this.add.text(8, 120, '', { fontFamily: 'monospace', fontSize: '11px', color: '#ff5050', backgroundColor: '#000000c0', wordWrap: { width: 900 } }).setScrollFactor(0).setDepth(DEPTH_HUD + 5);
      const show = (m: string): void => void box.setText(`${box.text}\n${m}`.slice(-1500));
      window.addEventListener('error', (e) => show(`ERR ${e.message} @${e.filename?.split('/').pop()}:${e.lineno}`));
      window.addEventListener('unhandledrejection', (e) => show(`REJ ${String((e as PromiseRejectionEvent).reason).slice(0, 200)}`));
      this.time.delayedCall(6000, () => show(`DIAG eng=${!!this.eng} ctx=${this.eng?.ctx.state} sr=${this.eng?.ctx.sampleRate} pan=${typeof this.eng?.ctx.createStereoPanner} snd=${this.cache.audio.exists('zv_moan_1')} props=${this.state.props.length} play=${this.eng?.play('step_con_1', { vol: 0.3 })} voices=${(this.eng as unknown as { voices?: unknown[] })?.voices?.length}`));
    }
    if (qs.has('open')) for (const d of this.state.doors) d.open = true; // ?open — every door open
    const debugWave = Number(qs.get('wave'));
    if (debugWave > 0) {
      this.state.wave.index = debugWave;
      this.state.wave.timer = 0.8;
    }
    const wpn = qs.get('wpn');
    if (wpn === 'all') {
      // ?wpn=all: playtest convenience — every weapon in the arsenal, fully loaded.
      (Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]).forEach((id) => {
        if (!this.state.player.owned.includes(id)) this.state.player.owned.push(id);
        if (WEAPONS[id].startAmmo !== undefined) this.state.player.ammo[id] = 999;
      });
    } else if (wpn && wpn in WEAPONS) {
      const id = wpn as keyof typeof WEAPONS;
      if (!this.state.player.owned.includes(id)) this.state.player.owned.push(id);
      this.state.player.weapon = id;
      this.state.player.ammo[id] = 999;
    }
    if (qs.get('zoo')) {
      const types = ['shambler', 'runner', 'brute', 'bloater', 'screamer', 'hound', 'spitter', 'boomer', 'stalker', 'armored', 'butcher', 'broodmother', 'warden'] as const;
      types.forEach((t, i) =>
        spawnEnemy(this.state, t, { x: map.playerStart.x - 420 + i * 95, y: map.playerStart.y - 200 }),
      );
      this.state.wave.phase = 'active'; // active so no shop overlay hides the lineup
      this.state.wave.spawnQueue = [];
    }
    // ?ext jumps to the final escape wave next to the exit; ?cash/?perk seed the shop/draft.
    if (qs.has('ext')) {
      this.state.wave.index = EXTRACTION_WAVE;
      this.state.wave.timer = 0.5;
      this.state.doors.forEach((d) => (d.open = true));
      this.state.player.pos = { x: map.extractionPoint.x - 260, y: map.extractionPoint.y };
    }
    // ?hp=N: start the local player at N HP (playtest the death / game-over flow fast)
    const debugHp = Number(qs.get('hp'));
    if (debugHp > 0) this.state.players[this.localIndex].hp = debugHp;
    // ?bench: automated perf benchmark — a wave-12 horde, invulnerable auto-firing player,
    // FPS sampled after a warm-up and logged as one `BENCH {json}` console line.
    if (qs.has('bench')) {
      this.bench = { t: 0, frames: [], done: false };
      this.state.wave.index = 12;
      this.state.wave.timer = 0.3;
      this.state.cash = 99999;
      this.settings.showFps = true;
    }
    // ?die=N — checks on a device / simulator: the local survivor falls N s in (a runner got them)
    const dieAt = Number(qs.get('die'));
    if (dieAt > 0)
      this.time.delayedCall(dieAt * 1000, () => {
        const me = this.local();
        me.downedBy = 'runner';
        me.alive = false;
        me.downed = false;
        me.hp = 0;
      });
    const debugCash = Number(qs.get('cash'));
    if (debugCash > 0) this.state.cash = debugCash;
    if (qs.has('perk'))
      this.state.perkDraft = [
        { id: 'damage', rarity: 'common' },
        { id: 'firerate', rarity: 'rare' },
        { id: 'vigor', rarity: 'legendary' },
      ];
    // ?cod: drop the player at the Mystery Box with cash, some power-ups, and a hound
    if (qs.has('cod')) {
      this.state.cash = 9999;
      const box = this.state.interactables.find((it) => it.kind === 'mysterybox');
      if (box) this.state.player.pos = { x: box.x - 20, y: box.y + 60 };
      const kinds = ['maxammo', 'instakill', 'nuke', 'doublepoints', 'firesale'] as const;
      kinds.forEach((k, i) =>
        this.state.powerups.push({ id: this.state.nextPowerUpId++, kind: k, x: this.state.player.pos.x - 120 + i * 60, y: this.state.player.pos.y - 90, ttl: 999 }),
      );
      spawnEnemy(this.state, 'hound', { x: this.state.player.pos.x + 140, y: this.state.player.pos.y });
      // active phase with a lone hound holds the wave open (no shop overlay)
      this.state.wave.phase = 'active';
      this.state.wave.spawnQueue = [];
    }

    this.mapW = map.width;
    this.mapH = map.height;

    // Floor: the corridors' concrete, then each room's own floor over it (src/game/decor.ts).
    this.add
      .tileSprite(map.width / 2, map.height / 2, map.width, map.height, map.look.floor)
      .setTileScale(0.5)
      .setDepth(DEPTH_FLOOR);
    for (const r of ROOMS) {
      this.add
        .tileSprite(r.x + r.w / 2, r.y + r.h / 2, r.w, r.h, r.floor)
        .setTileScale(r.tileScale)
        .setTilePosition(r.name === 'tracks' ? 0 : r.x * 0.37, r.name === 'tracks' ? 0 : r.y * 0.61) // de-align the repeats room to room (the track bed stays aligned)
        .setDepth(DEPTH_FLOOR + 0.05);
    }
    // set dressing: papers, glass, blood trails, puddles … (seeded → identical every run)
    const keepClear = [map.playerStart, ...map.interactables, ...map.spawnZones];
    for (const d of scatterDecals(map.walls, keepClear)) {
      const img = this.add.image(d.x, d.y, d.key).setRotation(d.rot).setAlpha(d.alpha).setDepth(DEPTH_FLOOR + 0.2);
      const k = d.len / Math.max(img.width, img.height);
      img.setDisplaySize(img.width * k, img.height * k);
    }
    // #43 2.5D: props stand up (sprite stacking); the walls get faces (see Walls3D below)
    this.stack = new PropStack(DEPTH_PROPS, this);
    this.shadows = new CastShadows(this, DEPTH_BLOOD + 0.5);
    // Rock: tiling rubble with a crisp edge. Cover blocks are real objects instead.
    const clutterKey = (r: { x: number; y: number; w: number; h: number }): string => `${r.x},${r.y},${r.w},${r.h}`;
    this.clutterKeys = new Set(map.clutter.map(clutterKey));
    const edges = this.add.graphics().setDepth(DEPTH_FLOOR + 0.5);
    for (const w of this.state.walls) {
      if (this.clutterKeys.has(clutterKey(w))) continue;
      this.add.tileSprite(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, map.look.wall).setTileScale(0.36).setTilePosition(w.x * 1.7, w.y * 1.3);
      // crisp boundary: dark outer stroke + lit inner top/left bevel, so walls
      // read as solid edges even at the dim edge of the flashlight.
      edges.lineStyle(3, 0x090a0e, 0.95);
      edges.strokeRect(w.x, w.y, w.w, w.h);
      edges.lineStyle(2, 0x878f9f, 0.75);
      edges.beginPath();
      edges.moveTo(w.x + 1.5, w.y + w.h - 1.5);
      edges.lineTo(w.x + 1.5, w.y + 1.5);
      edges.lineTo(w.x + w.w - 1.5, w.y + 1.5);
      edges.strokePath();
    }
    for (const c of map.clutter) {
      if (c.kind === 'machine' || c.kind === 'workbench') continue; // #35: drawn by ContentFx / QuestFx
      if (c.kind === 'firebarrel') this.burnBarrels.push({ x: c.x + c.w / 2, y: c.y + c.h / 2 });
      const key = PROP_KEY[c.kind];
      const tex = this.textures.get(key).getSourceImage() as { width: number; height: number };
      const fit = propFit(c, tex.width, tex.height);
      const cx = c.x + c.w / 2;
      const cy = c.y + c.h / 2;
      // soft contact shadow so the object sits ON the floor
      this.add
        .image(cx + 6, cy + 8, 'light_glow')
        .setTint(0x000000)
        .setAlpha(0.75)
        .setDisplaySize(c.w * 1.6, c.h * 1.6)
        .setDepth(DEPTH_FLOOR + 0.3);
      this.standUp(this.add.image(cx, cy, key).setRotation(fit.rot).setDisplaySize(fit.w, fit.h).setDepth(DEPTH_FLOOR + 0.4), PROP_RISE[c.kind]);
    }
    // #33: breakable crates + red barrels (sim props; the sprite follows their hp)
    this.state.props.forEach((pr, i) => {
      const sz = propSize(pr.kind);
      this.propShadows[i] = this.add.image(pr.x + 5, pr.y + 7, 'light_glow').setTint(0x000000).setAlpha(0.7).setDisplaySize(sz * 1.7, sz * 1.7).setDepth(DEPTH_FLOOR + 0.3);
      this.propSprites[i] = this.add
        .image(pr.x, pr.y, pr.kind === 'crate' ? 'prop_wcrate' : 'prop_xbarrel')
        .setRotation(pr.kind === 'crate' ? ((i * 1.7) % 0.5) - 0.25 : i * 2.3)
        .setDisplaySize(sz * 1.12, sz * 1.12)
        .setDepth(DEPTH_FLOOR + 0.45);
      this.standUp(this.propSprites[i], SIM_PROP_RISE[pr.kind]);
      this.propPrevHp[i] = pr.hp;
    });
    this.doorSprites = this.state.doors.map((d) => {
      const img = this.add.image(d.x + d.w / 2, d.y + d.h / 2, 'door_closed');
      this.sizeDoor(img, d);
      return img;
    });
    // #51 the real-time 3D cast (WebGL only; the sprites stay underneath as the fallback)
    if (this.game.renderer.type === Phaser.WEBGL && this.settings.chars3d && !new URLSearchParams(window.location.search).has('sprites')) {
      try {
        this.chars3d = new Chars3D(this, DEPTH_CHARS3D);
        this.chars3d.supersample = RES < 1.5 ? 2 : 1; // a 1× screen gets smooth edges; a 2× phone already has them
        void this.chars3d.load(['player', 'shambler', 'runner'], ASSET_BASE);
      } catch (e) {
        console.warn('chars3d: unavailable', e);
        this.chars3d = undefined;
      }
    }
    // #45 the metro train (its own lights, sounds and the two moving cars)
    if (map.track)
      this.trainFx = new TrainFx({
        scene: this,
        depth: DEPTH_FLOOR + 0.4,
        steady: (x, y, size, alpha, tint) => void this.steadyLights.push({ x, y, size, alpha, tint }),
        sfx: (k, v, r, at) => this.sfx(k as SoundKey, v, r ?? 1, 0.02, at, 'world', 1.2),
        shake: (ms, i) => this.shakeCam(ms, i),
        stack: (img, h) => void this.standUp(img, h),
        camera: () => this.cameras.main.midPoint,
      });
    this.worldLamps = worldLights(map.id); // #43 shared by the standing walls, the shadows and the LightRig
    this.walls3d = new Walls3D(this, {
      rock: this.state.walls.filter((w) => !this.clutterKeys.has(clutterKey(w))),
      doors: this.state.doors,
      lamps: this.worldLamps,
      width: map.width,
      height: map.height,
      cell: 60,
      faceKey: map.look.face,
      capKey: map.look.wall,
      doorKey: 'door_closed',
      decalKey: 'decal_splat',
      depth: DEPTH_WALLS3D,
    });

    this.meleeArc = this.add.circle(0, 0, 60, COLORS.melee, 0.25).setVisible(false);
    // Player bodies/weapons are created per slot on demand in renderState.
    this.camTarget = this.add.image(map.playerStart.x, map.playerStart.y, 'player').setVisible(false);
    this.inputCollector = new InputCollector(this);
    // #45 spectating: a tap / click or Q·E·←→ switches the watched teammate
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.spectating() >= 0 && !this.paused && !this.state.gameOver && !this.uiClaimsAt(p.x, p.y)) this.cycleWatch(1);
    });
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (this.spectating() < 0) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyQ') this.cycleWatch(-1);
      else if (e.code === 'ArrowRight' || e.code === 'KeyE') this.cycleWatch(1);
    });
    // A10: virtual touch controls. Reads multi-touch and overlays PlayerInput in
    // update(); hidden + inert on non-touch devices so desktop is unaffected.
    this.touch = new TouchControls(this, this.inputCollector, (x, y) => this.uiClaimsAt(x, y));
    this.touch.setAimAssist((dx, dy, mode, sticky) => this.touchAimTarget(dx, dy, mode, sticky));
    this.reticle = this.add.circle(0, 0, 20, 0xff4a4a, 0).setStrokeStyle(2, 0xff6a5a, 0.9).setDepth(DEPTH_HUD - 4).setVisible(false);

    // Darkness overlay: fill a screen-sized render texture pinned to the camera,
    // erase soft light textures out of it (in screen space). Screen-sized + camera
    // -relative scales to any map size. (RenderTexture.erase works identically on
    // WebGL and Canvas; geometry-mask invertAlpha silently fails on Canvas.)
    this.darkRT = this.makeDarkRT(this.scale.width, this.scale.height); // re-made at its real size in relayout
    this.tracerG = this.add.graphics().setDepth(DEPTH_DARK + 0.3).setBlendMode(Phaser.BlendModes.ADD);
    this.reloadG = this.add.graphics().setDepth(DEPTH_DARK + 0.4);
    this.motesG = this.add.graphics().setDepth(DEPTH_DARK + 0.25).setBlendMode(Phaser.BlendModes.ADD); // #33 dust in the beam
    this.dmgArrowG = this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD - 1); // #33 where the hit came from
    this.genSpots = map.clutter.filter((c) => c.kind === 'generator').map((c) => ({ x: c.x + c.w / 2, y: c.y + 6, cd: 1 + Math.random() * 2 }));
    this.glowImg = this.make.image({ key: 'light_glow', add: false });
    this.lightRig = new LightRig(this, this.darkRT, DEPTH_DARK + 0.2, (o) => this.worldCamScreen.add(o), this.worldLamps);

    // Camera: follow the player across the building (lerp + deadzone per the
    // Phaser top-down recipe; roundPixels kills sub-pixel shimmer).
    this.cameras.main.setBounds(0, 0, map.width, map.height);
    // follow lerp is set per frame from dt (time-based); the aim lead replaces a deadzone
    this.cameras.main.startFollow(this.camTarget, true, 1, 1);
    this.cameras.main.setZoom(RES * this.zoomCur);
    // cinematic grade/vignette/grain on the WORLD only (WebGL); the HUD camera stays clean
    if (this.settings.cinematic && this.game.renderer.type === Phaser.WEBGL) this.cameras.main.setPostPipeline(CinematicFX.KEY);
    // UI camera: design units → canvas pixels (zoom RES about the top-left corner)
    this.uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, 'ui').setOrigin(0, 0).setZoom(RES);
    this.events.on(Phaser.Scenes.Events.PRE_RENDER, this.routeCameras, this);
    // Weapon switching is handled inside InputCollector (netcode-safe via PlayerInput).

    // HUD — glass panels + Rajdhani. Top-left: HP bar (with a trailing damage chip) + number.
    this.hpG = this.pin(this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD), 'tl');
    this.hpFill = this.add.rectangle(0, 0, 1, 1).setVisible(false); // legacy handle (kept for the high-contrast hook)
    this.hpText = this.pin(
      this.add.text(262, 24, '', { fontFamily: DISPLAY, fontSize: '19px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0, 0.5).setScrollFactor(0).setDepth(DEPTH_HUD),
      'tl',
    );
    // Top-centre wave badge: glass plate, "WAVE", the big number, and a status line (this.hud).
    this.pin(
      glassImage(this, 480, 6, 'hud_wave_plate', 184, 70, { ...GLASS, fillAlpha: 0.5, radius: 16 }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(DEPTH_HUD),
      'tc',
    );
    this.pin(
      this.add.text(480, 11, 'WAVE', { fontFamily: DISPLAY, fontSize: '11px', color: '#8f99a8', fontStyle: 'bold' }).setLetterSpacing(5).setOrigin(0.5, 0).setScrollFactor(0).setDepth(DEPTH_HUD),
      'tc',
    );
    this.waveNum = this.pin(
      this.add.text(480, 20, '', { fontFamily: DISPLAY, fontSize: '34px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(DEPTH_HUD),
      'tc',
    );
    this.hud = this.add
      .text(480, 56, '', { fontFamily: DISPLAY, fontSize: '13px', color: '#cfd2d6', fontStyle: 'bold' })
      .setOrigin(0.5, 0)
      .setLetterSpacing(1)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD);
    this.pin(this.hud, 'tc');
    // Bottom-left weapon panel: icon, name, upgrade tags, big ammo count; cash above it.
    this.weaponPanel = this.pin(
      glassImage(this, 16, 462, 'hud_wpn_panel', 264, 56, { ...GLASS, radius: 14 }).setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH_HUD),
      'bl',
    );
    this.pin(
      glassImage(this, 43, 490, 'hud_icon_well', 40, 40, { fill: 0x8a98ad, fillAlpha: 0.16, radius: 10 }).setScrollFactor(0).setDepth(DEPTH_HUD),
      'bl',
    );
    this.weaponIcon = this.add
      .image(43, 490, 'wpn_pistol')
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD);
    this.pin(this.weaponIcon, 'bl');
    this.setSpriteFit(this.weaponIcon, 36, 28);
    this.weaponHud = this.add
      .text(70, 468, '', { fontFamily: DISPLAY, fontSize: '17px', color: '#f4ead2', fontStyle: 'bold' })
      .setLetterSpacing(1)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD);
    this.pin(this.weaponHud, 'bl');
    this.weaponTags = this.pin(
      this.add.text(70, 491, '', { fontFamily: DISPLAY, fontSize: '12px', color: '#c9a86a', fontStyle: 'bold' }).setScrollFactor(0).setDepth(DEPTH_HUD),
      'bl',
    );
    this.ammoText = this.pin(
      this.add.text(268, 496, '', { fontFamily: DISPLAY, fontSize: '28px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(1, 0.5).setScrollFactor(0).setDepth(DEPTH_HUD),
      'bl',
    );
    // reserve ("/ 120", "/ ∞") sits small above the loaded count, FPS-HUD style
    this.reserveText = this.pin(
      this.add.text(268, 471, '', { fontFamily: DISPLAY, fontSize: '12px', color: '#9aa6b5', fontStyle: 'bold' }).setOrigin(1, 0.5).setScrollFactor(0).setDepth(DEPTH_HUD),
      'bl',
    );
    // reload progress bar along the panel's bottom edge. Touch reloads are automatic (empty
    // mag, or a low mag once you stop firing) — no extra button under the move thumb; [R] on keys.
    this.reloadBarG = this.pin(this.add.graphics({ x: 16, y: 462 }).setScrollFactor(0).setDepth(DEPTH_HUD + 0.5), 'bl');
    this.cashHud = this.add
      .text(18, 426, '', { fontFamily: DISPLAY, fontSize: '25px', color: '#7dffa0', fontStyle: 'bold' })
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD);
    this.pin(this.cashHud, 'bl');
    // Daily "seed of the day" + live score strip (only on a seeded run).
    if (this.seed) {
      this.dailyHud = this.add
        .text(480, 524, '', { fontFamily: DISPLAY, fontSize: '12px', color: '#8affbf', fontStyle: 'bold' })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH_HUD);
      this.pin(this.dailyHud, 'bc');
    }

    this.bossBarBack = this.add.rectangle(0, 0, 1, 1, COLORS.bossBarBack).setVisible(false); // legacy handle
    this.bossG = this.pin(this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD).setVisible(false), 'tc');
    this.bossBarFill = this.add.rectangle(0, 0, 1, 1, COLORS.bossBarFill).setVisible(false); // legacy handle
    this.bossLabel = this.add
      .text(480, 96, '', { fontFamily: DISPLAY, fontSize: '13px', color: '#ffb3c0', fontStyle: 'bold' })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD)
      .setVisible(false);
    this.pin(this.bossLabel, 'tc');

    // Damage vignette (flashes red as you take hits).
    // A real vignette: the screen EDGES redden, the centre (where you look) stays clear.
    // It used to be a flat full-screen red fill — with a horde clawing at you the whole
    // screen strobed red.
    this.hurtOverlay = this.add
      .image(480, 270, this.vignetteTexture())
      .setTint(0xff1a1a)
      .setAlpha(0)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD - 1);
    // Downed vignette: a dark, desaturated overlay while the local player is on the ground.
    this.downOverlay = this.add
      .rectangle(480, 270, 960, 540, 0x120204, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD - 1);
    this.fullRects.push(this.downOverlay);
    this.downedHud = this.add
      .text(480, 300, '', { fontFamily: DISPLAY, fontSize: '18px', color: '#ff6b80', fontStyle: 'bold', align: 'center' })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD)
      .setVisible(false);
    this.pin(this.downedHud, 'mc');
    // A9: Zed-Time — a cool-blue slow-mo vignette (reuses the hurt-vignette pattern)
    // plus a charge meter under the HP bar that glows [X] READY when full.
    this.zedOverlay = this.add
      .rectangle(480, 270, 960, 540, 0x2b6bff, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD - 1);
    this.fullRects.push(this.zedOverlay);
    this.zedMeterBack = this.add.rectangle(0, 0, 1, 1, 0x0a1626).setVisible(false); // legacy handles
    this.zedMeterFill = this.add.rectangle(0, 0, 1, 1, 0x2b6bff).setVisible(false);
    this.zedG = this.pin(this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD), 'tl');
    this.zedMeterLabel = this.add
      .text(262, 41, '', { fontFamily: DISPLAY, fontSize: '12px', color: '#6f9fd0', fontStyle: 'bold' })
      .setOrigin(0, 0.5)
      .setLetterSpacing(1)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD);
    this.pin(this.zedMeterLabel, 'tl');

    this.prevHp = this.local().hp;
    this.prevWavePhase = this.state.wave.phase;

    // Minimap (top-right): fogged — only explored areas show; player dot on top.
    this.minimapG = this.pin(this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD), 'tr');
    this.minimapDot = this.pin(this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD), 'tr');
    this.explored.clear(); // fresh fog on (re)start
    this.minimapDirty = true;

    // Extraction beacon (world space) + off-screen arrow + on-screen escape bar.
    // Placed below the boss bar (the final wave is also a boss wave) so the two never collide.
    this.extractBeacon = this.add.circle(0, 0, EXTRACT_RADIUS, 0x2effa0, 0.08).setStrokeStyle(3, 0x38ffb0, 0.8).setDepth(DEPTH_FLOOR + 0.6).setVisible(false);
    this.extractArrow = this.add.triangle(480, 176, 0, 16, 22, 16, 11, 0, 0x38ffb0, 0.9).setScrollFactor(0).setDepth(DEPTH_HUD).setVisible(false);
    this.extractBarBack = this.pin(this.add.rectangle(480, 156, 360, 14, 0x0c221a).setScrollFactor(0).setDepth(DEPTH_HUD).setVisible(false), 'tc');
    this.extractBarFill = this.pin(this.add.rectangle(480 - 180, 156, 360, 14, 0x38ffb0).setOrigin(0, 0.5).setScrollFactor(0).setDepth(DEPTH_HUD).setVisible(false), 'tc');
    this.extractLabel = this.pin(this.add.text(480, 134, '', { fontFamily: DISPLAY, fontSize: '14px', color: '#8affbf', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH_HUD).setVisible(false), 'tc');

    // A8 defend: the generator (world space) — a glowing amber core the squad
    // protects, with an HP bar floating over it and a DEFEND status line up top.
    const gp = map.generatorPoint;
    this.genGlow = this.add.circle(gp.x, gp.y, GENERATOR_RADIUS + 14, 0xffb020, 0.12).setDepth(DEPTH_FLOOR + 0.55).setVisible(false);
    this.genBody = this.add.rectangle(gp.x, gp.y, GENERATOR_RADIUS * 2, GENERATOR_RADIUS * 2, 0x3a2c10).setStrokeStyle(3, 0xffb020, 0.9).setDepth(DEPTH_FLOOR + 0.6).setVisible(false);
    this.genBarBack = this.add.rectangle(gp.x, gp.y - GENERATOR_RADIUS - 14, 78, 8, 0x2a1c06).setDepth(DEPTH_HUD - 1).setVisible(false);
    this.genBarFill = this.add.rectangle(gp.x - 39, gp.y - GENERATOR_RADIUS - 14, 78, 8, 0xffc94a).setOrigin(0, 0.5).setDepth(DEPTH_HUD - 1).setVisible(false);
    this.genHud = this.pin(this.add.text(480, 134, '', { fontFamily: DISPLAY, fontSize: '14px', color: '#ffc94a', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH_HUD).setVisible(false), 'tc');

    // Captions: a bottom-centre stack of fading lines (built even when off; the
    // caption() call is gated so nothing is added unless the setting is on).
    this.captionRoot = this.pin(this.add.container(0, 0).setScrollFactor(0).setDepth(DEPTH_HUD + 2), 'bc');

    // B9 — onboarding tip toast (upper-centre, under the boss bar / above the
    // announcer): a small dark panel with mono amber text, hidden until a tip fires.
    // Load the once-ever "seen" set into memory so per-frame detection never hits storage.
    this.tipsSeen = loadSeenTips();
    this.tipText = this.add
      .text(480, 148, '', { fontFamily: DISPLAY, fontSize: '16px', color: '#ffe08a', fontStyle: 'bold', backgroundColor: '#000b', align: 'center', wordWrap: { width: 620 } }) // #45 below the quest tracker (y 103) + the WATCHING tag
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD + 2)
      .setPadding(10, 6, 10, 6)
      .setVisible(false);
    this.pin(this.tipText, 'tc');

    this.buildShopUI();
    this.buildDraftUI();
    this.buildPauseUI();
    this.fpsText = this.pin(
      this.add.text(16, 78, '', { fontFamily: MONO, fontSize: '11px', color: '#7dffa0', backgroundColor: '#0008' }).setScrollFactor(0).setDepth(DEPTH_HUD + 2).setVisible(false),
      'tl',
    );
    this.buildCodRender();
    this.buildDeployUI();
    this.cfx = new ContentFx(
      {
        scene: this,
        depthFloor: DEPTH_FLOOR,
        depthDark: DEPTH_DARK,
        depthHud: DEPTH_HUD,
        sfx: (k, v, r, j, at, g, rev) => this.sfx(k as SoundKey, v, r ?? 1, j ?? 0.04, at, g ?? 'world', rev ?? 1),
        loop: (k) => this.eng?.loop(k, 0.7) ?? null,
        ear: () => this.earPos,
        pulse: (x, y, life, size, tint) => void this.lightPulses.push({ x, y, life, max: life, size, tint }),
        steady: (x, y, size, alpha, tint) => void this.steadyLights.push({ x, y, size, alpha, tint }),
        stack: (img, h) => void this.standUp(img, h),
        blast: (x, y, size) => this.blastFx(x, y, size),
        shake: (ms, i) => this.shakeCam(ms, i),
        haptic: (k) => haptic(k),
        caption: (t) => this.caption(t),
        pin: (o, a) => this.pin(o, a),
        enemySprite: (id) => this.enemySprites.get(id),
        localIndex: () => this.localIndex,
      },
      this.state,
      !this.touch.active,
    );
    // #35 progression: today's challenges, my cosmetics, the toast queue
    this.progress = rollChallenges(loadProgress(), new Date());
    this.todays = todaysChallenges(new Date());
    this.runStartMs = this.time.now;
    if (this.resumed) {
      // #45 the clock, the tracker and the chain record carry on; start paused so the
      // player picks the run back up with a tap
      this.runStartMs -= this.resumed.elapsed * 1000;
      this.tracker.restore(this.resumed.tracker);
      this.chain.best = this.resumed.chainBest;
      this.savedWave = this.state.wave.index;
      this.resumePause = true; // paused before the first sim step (see update)
    }
    {
      const tr = styleItem('tracer', this.progress.style.tracer);
      this.myStyle = { tracer: [tr.color ?? 0xffb347, tr.core ?? 0xffe8b0], light: styleItem('light', this.progress.style.light).color ?? 0xffcf8f, outfit: styleItem('outfit', this.progress.style.outfit).color };
    }
    this.progressUi = new ProgressUi({
      scene: this,
      depthHud: DEPTH_HUD,
      pin: (o, a) => this.pin(o, a),
      sfx: (k, v, r) => this.sfx(k as SoundKey, v, r ?? 1, 0, undefined, 'ui'),
      haptic: (k) => haptic(k),
    });
    // #35 co-op voices + quick chat
    this.voices = new VoiceDirector({
      scene: this,
      depth: DEPTH_DARK + 0.6,
      play: (key, vol, at) => {
        if (this.eng) this.eng.play(key, { vol, at, group: 'speech', reverb: 0.4, jitter: 0 });
        else if (this.cache.audio.exists(key)) this.sound.play(key, { volume: vol });
      },
      caption: (t) => this.caption(t),
      enabled: () => this.settings.voice,
      localIndex: () => this.localIndex,
    });
    this.wheel = new ChatWheel(this, DEPTH_HUD + 4);
    if (this.role !== 'solo') {
      this.touch.setWheel(this.wheel);
      this.inputCollector.setWheel(this.wheel, this.lay.cx, this.lay.cy);
    }
    if (this.hostNet) this.hostNet.names[0] = styleItem('title', this.progress.style.title).name;
    this.qfx = new QuestFx(
      {
        scene: this,
        depthFloor: DEPTH_FLOOR,
        depthDark: DEPTH_DARK,
        depthHud: DEPTH_HUD,
        steady: (x, y, size, alpha, tint) => void this.steadyLights.push({ x, y, size, alpha, tint }),
        stack: (img, h) => void this.standUp(img, h),
        pin: (o, a) => this.pin(o, a),
        view: () => this.cameras.main.worldView,
        toScreen: (x, y) => {
          const cam = this.cameras.main;
          return { x: ((x - cam.worldView.x) * cam.zoom) / RES, y: ((y - cam.worldView.y) * cam.zoom) / RES };
        },
        screen: () => ({ w: this.scale.width / RES, h: this.scale.height / RES }),
        sfx: (k, v, r, at) => this.sfx(k as SoundKey, v, r ?? 1, 0.04, at, 'world'),
      },
      this.state,
    );
    this.applyHighContrastHud(); // brighten HP bar + HUD text when high-contrast is on

    // All sound (SFX + music) loads in the background now that the scene is up.
    this.loadAudioDeferred();
    // #33: our own spatial voice engine on Phaser's AudioContext (WebAudio only)
    const host = this.sound as unknown as Partial<WebAudioHost>;
    if (host.context && host.masterVolumeNode && host.destination) {
      this.eng = SoundEngine.for(host as WebAudioHost, (k) => {
        const b = this.cache.audio.get(k);
        return typeof AudioBuffer !== 'undefined' && b instanceof AudioBuffer ? b : null;
      });
      this.scape = new Soundscape(this.eng);
      this.eng.sfxLevel = this.settings.volSfx; // #35 volume sliders
      this.eng.voiceLevel = this.settings.volVoice;
      const clutter = new Set(map.clutter.map((c) => `${c.x},${c.y},${c.w},${c.h}`));
      this.tallWalls = map.walls.filter((w) => !clutter.has(`${w.x},${w.y},${w.w},${w.h}`));
      this.eng.setOcclusion((x, y) => !segmentClear(this.earPos, { x, y }, this.audioSolids));
    }
    // Robust autoplay unlock: the first click/key resumes a suspended AudioContext
    // (some browsers hold it suspended even after the lobby gesture).
    const unlock = (): void => {
      const anySound = this.sound as unknown as { context?: AudioContext; unlock?: () => void };
      if (this.sound.locked && anySound.unlock) anySound.unlock();
      if (anySound.context && anySound.context.state === 'suspended') void anySound.context.resume();
    };
    this.input.once('pointerdown', unlock);
    this.input.keyboard!.once('keydown', unlock);

    // R restarts after death.
    this.input.keyboard!.on('keydown-R', () => {
      if (this.state.gameOver) this.restartRun();
    });

    // B5 — clean up the persistent tension layer on scene shutdown/restart so it
    // never leaks a second looping instance (startMusic recreates it next create()).
    const cleanup = (): void => {
      if (this.tensionMusic) {
        this.tensionMusic.stop();
        this.tensionMusic.destroy();
        this.tensionMusic = undefined;
      }
      if (this.heartbeat) {
        this.heartbeat.stop();
        this.heartbeat.destroy();
        this.heartbeat = undefined;
      }
      this.scale.off(Phaser.Scale.Events.RESIZE, this.relayout, this);
      offHidden();
      this.scape?.stopLoops();
      this.cfx?.destroy();
      this.eng?.stopAll();
      this.eng?.setMuffle(0);
    };
    const offHidden = onAppHidden(() => this.onAppHidden());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);

    // Fill-the-screen layout: place the HUD now, on every resize, and once more after
    // boot (iOS reports safe-area insets a beat late after launch/rotation).
    this.relayout();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.time.delayedCall(350, () => this.relayout());

    // Shop/perk clicks: hit-test the pointer in SCREEN space ourselves. Phaser's
    // input mis-tests a scrollFactor-0 container once the camera scrolls, so the
    // buttons never register — this path is camera-independent and reliable.
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.handleUiClick(p.x, p.y));
  }

  private static hit(px: number, py: number, r: { x0: number; y0: number; x1: number; y1: number }): boolean {
    return px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1;
  }

  /** Pin a screen-space object to a view edge; its current x/y is the 960×540-authored base. */
  private pin<T extends Phaser.GameObjects.Components.Transform>(obj: T, a: Anchor): T {
    this.pinned.push({ obj, a, bx: obj.x, by: obj.y });
    return obj;
  }

  /** Register a screen-space HUD button (any shape/text): tap → onTap, and claimed from the sticks. */
  private addTap<T extends Bounded>(obj: T, onTap: () => void, pad = 6, modal = false): T {
    this.tapTargets.push({ obj, onTap, pad, modal });
    return obj;
  }

  /** While a modal screen (pause / game over) is up, only its own buttons take taps. */
  private tapLive(t: { obj: Bounded; modal: boolean }): boolean {
    return t.obj.visible && (t.modal || !(this.paused || this.state.gameOver));
  }

  private static boundsRect(o: Bounded): Rect {
    // A sized Container is its own hit box (centred on x,y). Container.getBounds() only
    // unions children that HAVE bounds — Graphics don't — so a glass-drawn button (pause)
    // would otherwise come back 0×0 and could never be tapped.
    if (o instanceof Phaser.GameObjects.Container) {
      const r = sizedRect(o);
      if (r) return r;
    }
    const b = o.getBounds();
    return { x0: b.x, y0: b.y, x1: b.right, y1: b.bottom };
  }

  /** Does a pointer at screen (sx,sy) belong to the UI rather than the sticks / the gun? */
  private uiClaimsAt(sx: number, sy: number): boolean {
    if (!this.state) return false;
    const shopOpen = this.state.wave.phase === 'intermission' && !this.state.perkDraft && !this.state.gameOver;
    const buttons = this.tapTargets.filter((t) => this.tapLive(t)).map((t) => {
      const r = GameScene.boundsRect(t.obj);
      return { x0: r.x0 - t.pad, y0: r.y0 - t.pad, x1: r.x1 + t.pad, y1: r.y1 + t.pad };
    });
    return uiClaims(
      { gameOver: this.state.gameOver, draftOpen: !!this.state.perkDraft, paused: this.paused, shopOpen },
      this.toBase(sx, sy),
      { x: sx, y: sy },
      this.shopPanelRect,
      buttons,
    );
  }

  /**
   * A screen-space button: rounded-feel panel + mono label in a container pinned to the
   * view centre ('mc', authored at base bx,by) and registered as a tap target.
   */
  private makeButton(bx: number, by: number, w: number, h: number, label: string, color: number, onTap: () => void): Phaser.GameObjects.Container {
    const css = '#' + color.toString(16).padStart(6, '0');
    const bg = new GlassBox(this, 0, 0, w, h).paint({ fill: 0x0a0e14, fillAlpha: 0.88, stroke: color, strokeAlpha: 0.9, strokeWidth: 2, radius: h / 2, sheen: 0.06 });
    const t = this.add.text(0, 0, label, { fontFamily: DISPLAY, fontSize: '19px', color: css, fontStyle: 'bold' }).setLetterSpacing(3).setOrigin(0.5);
    const c = this.add.container(bx, by, [bg.g, t]).setScrollFactor(0).setDepth(DEPTH_HUD + 4).setSize(w, h);
    this.pin(c, 'mc');
    this.addTap(
      c,
      () => {
        c.setScale(0.94); // press squash
        this.tweens.add({ targets: c, scale: 1, duration: 140, ease: 'Quad.easeOut' });
        onTap();
      },
      6,
      true, // modal-screen button (pause / game over)
    );
    return c;
  }

  /**
   * Touch: owned weapons as a row of tappable chips, bottom-centre (above the home
   * indicator). Pool of 9 built on demand; each taps straight to its slot.
   */
  private updateWeaponChips(lp: PlayerState): void {
    const show = !this.state.gameOver;
    const n = show ? Math.min(9, lp.owned.length) : 0;
    while (this.weaponChips.length < n) {
      const i = this.weaponChips.length;
      const bg = this.add.graphics();
      const t = this.add.text(0, 0, '', { fontFamily: DISPLAY, fontSize: '13px', color: '#cfd8d2', fontStyle: 'bold' }).setOrigin(0.5);
      const c = this.add.container(0, 0, [bg, t]).setScrollFactor(0).setDepth(DEPTH_HUD + 1).setSize(GameScene.CHIP_W, 40);
      this.addTap(c, () => this.inputCollector.requestWeaponSlot(i), 5);
      this.weaponChips.push({ c, bg, t, key: '' });
    }
    // The row lives between the weapon name/ammo text and the touch-button cluster;
    // chips shrink (min 54) to fit, and any that still don't fit stay reachable via WPN.
    const gap = 6;
    const left = this.weaponPanel.x + this.weaponPanel.displayWidth + 12;
    const right = this.touch.active ? this.touch.clusterLeft - 12 : this.lay.w - this.lay.safe.right - 16;
    const avail = right - left;
    const cw = n > 0 ? Math.max(54, Math.min(GameScene.CHIP_W, Math.floor((avail - (n - 1) * gap) / n))) : GameScene.CHIP_W;
    const fit = Math.max(1, Math.min(n, Math.floor((avail + gap) / (cw + gap))));
    const y = this.weaponPanel.y + this.weaponPanel.displayHeight / 2;
    const maxChars = Math.max(3, Math.floor((cw - 10) / 7.8));
    this.weaponChips.forEach((chip, i) => {
      if (i >= n || i >= fit) {
        chip.c.setVisible(false);
        return;
      }
      const id = lp.owned[i];
      const sel = id === lp.weapon;
      const name = this.touch.active ? WEAPONS[id].name : `${i + 1}  ${WEAPONS[id].name}`;
      chip.c.setPosition(left + i * (cw + gap) + cw / 2, y).setVisible(true).setSize(cw, 40);
      chip.t.setText((name.length > maxChars ? name.slice(0, maxChars - 1) + '…' : name).toUpperCase()).setColor(sel ? '#ffe08a' : '#b9c2cc');
      const key = `${cw}|${sel}`;
      if (chip.key !== key) {
        chip.key = key;
        chip.bg.clear();
        drawGlass(chip.bg, -cw / 2, -20, cw, 40, sel
          ? { fill: 0x3a2a08, fillAlpha: 0.85, stroke: 0xf2c14e, strokeAlpha: 0.95, strokeWidth: 2, radius: 12, sheen: 0.07 }
          : { ...GLASS, fillAlpha: 0.7, radius: 12 });
      }
    });
    // seeded-run strip sits above the chip row on touch
    if (this.dailyHud && this.touch.active) {
      const d = place(this.lay, 'bc', 480, 478);
      this.dailyHud.setPosition(d.x, d.y);
    }
  }

  /** HUD FPS readout (Settings → FPS counter, or the benchmark), refreshed 4×/s. */
  private updateFps(dt: number): void {
    if (!this.fpsText) return;
    this.fpsText.setVisible(this.settings.showFps);
    if (!this.settings.showFps) return;
    this.fpsAcc += dt;
    if (this.fpsAcc < 0.25) return;
    this.fpsAcc = 0;
    const n = this.state.enemies.length;
    this.fpsText.setText(` ${Math.round(this.game.loop.actualFps)} fps · ${n} zeds `);
  }

  /** Benchmark driver: keep the player alive + shooting the nearest zombie, then report. */
  private benchTick(input: PlayerInput, deltaMs: number): void {
    const b = this.bench!;
    const p = this.state.players[this.localIndex];
    p.hp = Math.max(p.hp, 90);
    p.downed = false;
    let best: { x: number; y: number } | null = null;
    let bd = Infinity;
    for (const e of this.state.enemies) {
      const d = (e.pos.x - p.pos.x) ** 2 + (e.pos.y - p.pos.y) ** 2;
      if (d < bd) (bd = d), (best = e.pos);
    }
    if (best) {
      input.aimWorldX = best.x;
      input.aimWorldY = best.y;
      input.fire = true;
    }
    if (this.state.wave.phase !== 'active' && this.state.wave.timer > 0.5) this.state.wave.timer = 0.5; // skip shop waits
    b.t += deltaMs / 1000;
    if (b.done || b.t < 5) return; // warm-up: textures, audio decode, first horde
    b.frames.push(deltaMs);
    if (b.t < 35) return;
    b.done = true;
    const ms = b.frames.slice().sort((x, y) => x - y);
    const avgMs = ms.reduce((a, v) => a + v, 0) / ms.length;
    const pct = (q: number) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))];
    const out = {
      frames: ms.length,
      avgFps: +(1000 / avgMs).toFixed(1),
      p95FrameMs: +pct(0.95).toFixed(1),
      p99FrameMs: +pct(0.99).toFixed(1),
      worstFrameMs: +ms[ms.length - 1].toFixed(1),
      zeds: this.state.enemies.length,
      wave: this.state.wave.index,
      view: `${this.scale.width}x${this.scale.height}`,
      renderer: this.game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
    };
    console.log('BENCH ' + JSON.stringify(out));
    // also persist it: over a wireless device connection the JS console isn't streamed,
    // but the app container's WebKit localStorage can be pulled with devicectl
    try {
      localStorage.setItem('deadlight.bench', JSON.stringify({ ...out, at: new Date().toISOString() }));
    } catch {
      /* storage blocked — the console line still has it */
    }
    this.banner(`BENCH ${out.avgFps} FPS`, '#7dffa0');
  }

  /** Build the pause overlay (dim + title + RESUME / LOBBY) and the touch pause button. */
  private buildPauseUI(): void {
    const dim = this.add.rectangle(480, 270, 960, 540, 0x02040a, 0.9).setScrollFactor(0).setDepth(DEPTH_HUD + 3).setVisible(false); // dark enough that the shop behind never competes
    this.fullRects.push(dim);
    const title = this.pin(
      this.add.text(480, 205, 'PAUSED', { fontFamily: DISPLAY, fontSize: '52px', color: '#e8eef2', fontStyle: 'bold' }).setLetterSpacing(12).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH_HUD + 4).setVisible(false),
      'mc',
    );
    const note = this.pin(
      this.add
        .text(480, 248, this.role === 'solo' ? '' : 'co-op: the world keeps running while this menu is open', { fontFamily: DISPLAY, fontSize: '13px', color: '#8a9a90' })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH_HUD + 4)
        .setVisible(false),
      'mc',
    );
    const resume = this.makeButton(480 - 115, 305, 210, 46, '▶ RESUME', 0x7dffa0, () => this.setPaused(false));
    const lobby = this.makeButton(480 + 115, 305, 210, 46, '⌂ LOBBY', 0x8fc4ff, () => this.backToLobby());
    const parts = [dim, title, note, resume, lobby];
    this.pauseUi = { show: (on) => parts.forEach((o) => o.setVisible(on)) };
    this.pauseUi.show(false);
    // touch pause button, top-right just left of the minimap
    const bg = this.add.graphics();
    drawGlass(bg, -22, -22, 44, 44, { ...GLASS, fillAlpha: 0.7, radius: 14 });
    const t = this.add.graphics();
    drawIcon(t, 'pause', 22, 0xe8eef2, 0.95);
    this.pauseBtn = this.pin(this.add.container(708, 34, [bg, t]).setScrollFactor(0).setDepth(DEPTH_HUD + 1).setSize(44, 44).setVisible(false), 'tr');
    this.addTap(this.pauseBtn, () => this.setPaused(true), 8);
    this.input.keyboard!.on('keydown-ESC', () => this.setPaused(!this.paused));
    this.input.keyboard!.on('keydown-P', () => this.setPaused(!this.paused));
  }

  private setPaused(on: boolean): void {
    if (this.state.gameOver) on = false;
    if (on === this.paused) return;
    this.paused = on;
    this.pauseUi?.show(on);
    if (on) this.scape?.ambience(0, this.earPos.x, this.earPos.y, this.state.powerOn, true); // room tone hushes
    this.touch.reset();
    if (this.role === 'solo') {
      if (on) this.sound.pauseAll();
      else this.sound.resumeAll();
      if (on) this.eng?.stopAll();
    }
  }

  /**
   * App went to the background (call, home gesture, tab hidden). Solo: pause the run.
   * Guest: tell the host we let go of everything, or it would keep replaying our last
   * input (still running/firing) until we come back. Host: iOS suspends us — nothing to do.
   */
  private onAppHidden(): void {
    this.hiddenAt = Date.now(); // #45
    this.autosave(true); // #45 iOS may not let the app come back: save the run right now
    this.touch.reset();
    if (this.role === 'solo' && !this.state.gameOver) this.setPaused(true);
    if (this.role === 'guest') this.guestNet?.sendInput(emptyInput());
  }

  /**
   * Touch aim help: the zombies the player can actually SEE (on screen, clear line of
   * sight, in weapon reach) handed to pickTarget(). Input layer only — the sim still
   * just receives an aim point.
   */
  private touchAimTarget(dirX: number, dirY: number, mode: 'auto' | 'assist', sticky: number | null): AimCandidate | null {
    const lp = this.local();
    if (!isUp(lp)) return null;
    const def = WEAPONS[lp.weapon];
    const range = def.kind === 'melee' ? (def.range ?? 60) + 110 : 560;
    const view = this.cameras.main.worldView;
    const solids = (this.frameSolids ??= mapSolids(this.state));
    const cands: AimCandidate[] = [];
    for (const e of this.state.enemies) {
      if (e.hp <= 0) continue;
      if (e.pos.x < view.x - 20 || e.pos.x > view.right + 20 || e.pos.y < view.y - 20 || e.pos.y > view.bottom + 20) continue;
      const dx = e.pos.x - lp.pos.x;
      const dy = e.pos.y - lp.pos.y;
      if (dx * dx + dy * dy > range * range) continue;
      if (!segmentClear(lp.pos, e.pos, solids)) continue;
      cands.push({ id: e.id, x: e.pos.x, y: e.pos.y });
    }
    const t = pickTarget(lp.pos, { x: dirX, y: dirY }, mode, cands, { range, cone: 0.26, stickyId: sticky });
    // #55 a gun leads a moving target: aim where its round will meet it
    if (t && def.kind !== 'melee' && def.bulletSpeed) {
      const e = this.state.enemies.find((z) => z.id === t.id);
      if (e) {
        const p = leadPoint(lp.pos, e.pos, e.vel, def.bulletSpeed);
        t.ax = p.x;
        t.ay = p.y;
      }
    }
    return t;
  }

  /**
   * Touch shop: buy a barricade / trap and drop it on the nearest free spot in front of
   * the player (facing first, then fanning out to the sides, then behind). Sends the
   * sim's normal place request, so cost / cap / range rules and notices all still apply.
   */
  private placeDefense(kind: DeployableKind): void {
    const lp = this.local();
    const a0 = lp.aimAngle;
    for (const dist of [100, 140, 70]) {
      for (const da of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
        const x = lp.pos.x + Math.cos(a0 + da) * dist;
        const y = lp.pos.y + Math.sin(a0 + da) * dist;
        if (canPlaceDeployable(this.state, lp, x, y, kind)) {
          this.inputCollector.requestPlaceKind(kind, x, y);
          return;
        }
      }
    }
    // nothing valid (no cash / at the cap / boxed in): still ask, so the sim says why
    this.inputCollector.requestPlaceKind(kind, lp.pos.x + Math.cos(a0) * 100, lp.pos.y + Math.sin(a0) * 100);
  }

  /**
   * Desktop: a drawn reticle follows the mouse (the OS cursor is hidden over the game)
   * and snaps into an X for a moment on every confirmed hit. Touch devices use the
   * target ring instead, so nothing is drawn there.
   */
  private updateCrosshair(hit: boolean): void {
    if (this.touch.active) {
      this.crosshair?.setVisible(false);
      return;
    }
    if (!this.crosshair) {
      this.crosshair = this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD + 6);
      this.game.canvas.style.cursor = 'none';
    }
    const p = this.input.activePointer;
    const g = this.crosshair.clear().setPosition(p.x, p.y).setVisible(true);
    const col = hit ? 0xffffff : 0xffd2c8;
    g.lineStyle(2, 0x000000, 0.45);
    g.strokeCircle(0, 0, 9);
    g.lineStyle(1.5, col, 0.95);
    g.strokeCircle(0, 0, 9);
    g.fillStyle(col, 1).fillCircle(0, 0, 1.6);
    // #55 four ticks sit at the edge of where the next round can go: tight on a cold first shot, opening with held fire
    const gap = this.spreadGap(p.x, p.y);
    if (gap > 0) {
      for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.lineStyle(3, 0x000000, 0.4).lineBetween(ux * gap, uy * gap, ux * (gap + 6), uy * (gap + 6));
        g.lineStyle(1.5, col, 0.9).lineBetween(ux * gap, uy * gap, ux * (gap + 6), uy * (gap + 6));
      }
    }
    if (hit) {
      g.lineStyle(2.5, 0xffffff, 1);
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.lineBetween(a * 6, b * 6, a * 13, b * 13);
    }
  }

  /**
   * #55 the crosshair's spread ticks: how far (screen px) from the cursor the next round
   * can land, at the cursor's range — the sim's own bloom (heat) over the weapon's spread.
   * Eased so it breathes instead of jumping. 0 = a gun with no spread (pistol) / melee.
   */
  private spreadGap(cx: number, cy: number): number {
    const lp = this.local();
    const def = WEAPONS[lp.weapon];
    const spread = def.kind === 'melee' ? 0 : def.spread ?? 0;
    let want = 0;
    if (spread > 0 && isUp(lp)) {
      const half = (spread / 2) * ((def.pellets ?? 1) > 1 ? 1 : FIRST_SHOT_SPREAD + (1 - FIRST_SHOT_SPREAD) * Math.min(1, lp.heat ?? 0));
      const cam = this.cameras.main;
      const k = cam.zoom / RES;
      const dist = Math.hypot(cx - (lp.pos.x - cam.worldView.x) * k, cy - (lp.pos.y - cam.worldView.y) * k);
      // pellets: the true cone; a single round's bloom is small in degrees, so it reads at 2× (a cue, not a ruler)
      want = Math.min(64, Math.max(11, 9 + Math.tan(half) * dist * ((def.pellets ?? 1) > 1 ? 1 : 2)));
    }
    if (!want) return (this.xhGap = 0);
    this.xhGap = this.xhGap ? this.xhGap + (want - this.xhGap) * 0.35 : want;
    return this.xhGap;
  }

  /** Brass: a casing kicks out sideways from the gun, spins, drops and fades (pooled). */
  private ejectCasing(x: number, y: number, aim: number): void {
    const c = this.casings.find((k) => !k.visible) ?? (this.casings.length < 40 ? this.add.rectangle(0, 0, 5, 2.4, 0xd8ac4e).setDepth(DEPTH_FLOOR + 0.8) : null);
    if (!c) return;
    if (!this.casings.includes(c)) this.casings.push(c);
    const side = aim + Math.PI / 2 + (Math.random() - 0.5) * 0.6; // ejection port: to the right of the aim
    const d = 22 + Math.random() * 18;
    const lift = this.liftOf('player', PLAYER_RADIUS, SHOT_H * 0.9); // #53 the 3D gun is up at the hip: the brass pops up, then drops
    const gx = x + Math.cos(aim) * 10;
    const gy = y + Math.sin(aim) * 10;
    c.setPosition(gx, gy - lift).setRotation(Math.random() * 6).setAlpha(1).setVisible(true).setFillStyle(0xd8ac4e);
    this.tweens.killTweensOf(c);
    this.tweens.add({
      targets: c,
      x: gx + Math.cos(side) * d,
      y: { value: gy + Math.sin(side) * d, ease: lift ? 'Back.easeIn' : 'Quad.easeOut', duration: lift ? 330 : 260 },
      rotation: c.rotation + 7 + Math.random() * 5,
      duration: 260,
      ease: 'Quad.easeOut',
    });
    this.tweens.add({ targets: c, alpha: 0, delay: 700, duration: 500, onComplete: () => c.setVisible(false) });
  }

  /** Leave the run and go back to the lobby (drops any co-op connection). */
  private backToLobby(): void {
    this.autosave(true); // #45 quit = save & quit (CONTINUE waits in the lobby)
    this.hostNet?.destroy();
    this.guestNet?.destroy();
    // Free the GPU NOW: the old page's WebGL context + textures otherwise linger while
    // the lobby reloads, and an immediate SOLO stacked a second game on top — on iOS
    // that got the web view killed (page reload). replace() keeps the old page out of
    // the back/forward cache too.
    releaseGpu(this.game);
    window.location.replace(window.location.pathname); // strip debug params → lobby
  }

  /**
   * Split rendering between the two cameras, once per new object: screen-space objects
   * (scrollFactor 0) draw only on the unzoomed UI camera; everything in the world draws
   * only on the zoomed main camera. The darkness RT is the exception — it is screen-space
   * but must zoom with the world, because its light holes are cut in world units.
   */
  private routeCameras(): void {
    if (!this.uiCam) return;
    const main = this.cameras.main.id;
    const ui = this.uiCam.id;
    for (const o of this.children.list) {
      if (this.routed.has(o)) continue;
      this.routed.add(o);
      const sf = (o as unknown as { scrollFactorX?: number }).scrollFactorX;
      if (this.selfDrawn.has(o)) {
        o.cameraFilter = main | ui; // #43 the PropStack draws it
        continue;
      }
      o.cameraFilter = sf === 0 && o !== this.darkRT && !this.worldCamScreen.has(o) ? main : ui; // the camera(s) that must NOT draw it
    }
  }

  /**
   * Passive frame-time log for real play (no bench build needed): while a wave is on,
   * every ~40 s of play the stats land in localStorage `deadlight.perf` (read off the
   * device with devicectl). Costs one array push per frame.
   */
  private perfSample(deltaMs: number): void {
    if (this.state.wave.phase !== 'active' || this.state.gameOver || this.paused) return;
    this.perfMs.push(deltaMs);
    this.perfZeds = Math.max(this.perfZeds, this.state.enemies.length);
    if (this.perfMs.length < 2400) return;
    const ms = this.perfMs.slice().sort((a, b) => a - b);
    const q = (f: number): number => Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * f))] * 10) / 10;
    const avg = ms.reduce((a, b) => a + b, 0) / ms.length;
    if (1000 / avg < 48 && !this.bench) lowerResCap(RES); // #51 too slow at this resolution: softer next launch
    try {
      localStorage.setItem('deadlight.perf', JSON.stringify({ frames: ms.length, avgFps: Math.round(1000 / avg), p95FrameMs: q(0.95), p99FrameMs: q(0.99), worstFrameMs: q(1), zeds: this.perfZeds, wave: this.state.wave.index, view: `${this.scale.width}x${this.scale.height}`, at: new Date().toISOString() }));
    } catch {
      /* storage unavailable */
    }
    this.perfMs = [];
    this.perfZeds = 0;
  }

  /** White edge vignette (alpha 0 in the middle → 1 at the rim), made once; tint it per use. */
  private vignetteTexture(): string {
    const key = 'fx_vignette';
    if (this.textures.exists(key)) return key;
    const W = 256;
    const H = 144;
    const tex = this.textures.createCanvas(key, W, H);
    if (!tex) return key;
    const ctx = tex.getContext();
    // elliptical: draw a circular gradient into a squashed context
    ctx.save();
    ctx.scale(1, H / W);
    const g = ctx.createRadialGradient(W / 2, W / 2, W * 0.28, W / 2, W / 2, W * 0.62);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, W);
    ctx.restore();
    tex.refresh();
    return key;
  }

  /** #43 2.5D: hand a sprite to the PropStack (it draws it as a standing prop; no camera draws the original). */
  private standUp(img: Phaser.GameObjects.Image, h: number): Phaser.GameObjects.Image {
    if (this.game.renderer.type !== Phaser.WEBGL) return img; // Canvas: the flat sprite draws itself
    this.stack.add(img, h);
    this.selfDrawn.add(img);
    this.routed.delete(img);
    return img;
  }

  /**
   * #43 2.5D: this frame's light for the standing walls (they sit over the darkness, so
   * they light themselves): every survivor's flashlight, muzzle flashes / blasts, the
   * steady glows and the lamps' live levels.
   */
  private feedDepth(
    players: PlayerState[],
    srcOf: (i: number, p: PlayerState) => PlayerState,
    posOf: (i: number, p: PlayerState) => { x: number; y: number },
    coneLen: number,
    dt: number,
  ): void {
    const k = this.settings.depth3d ? WALL_RISE : 0;
    this.stack.k = k;
    const w = this.walls3d;
    const flashes: Flash[] = [];
    players.forEach((pl, i) => {
      if (!pl.alive) return;
      const src = srcOf(i, pl);
      const p = posOf(i, pl);
      flashes.push({ x: p.x, y: p.y, ang: src.downed ? null : src.aimAngle, len: coneLen, half: FLASHLIGHT_HALF_ANGLE, halo: AMBIENT_RADIUS * 1.7, color: i === this.localIndex ? this.myStyle.light : 0xffcf8f });
    });
    const points: (PointLight & { los?: boolean })[] = [];
    // #45 sustained fire lights the walls around the shooter through a slow envelope
    // (rise ~0.3 s, fall ~0.5 s): a steady warm glow, never a strobe (≤ 3 Hz rule)
    players.forEach((pl, i) => {
      const src = srcOf(i, pl);
      const firing = pl.alive && !src.downed && src.sinceFire < 0.14 && WEAPONS[src.weapon].kind !== 'melee';
      const g0 = this.fireGlow.get(i) ?? 0;
      const g = fireEnvelope(g0, firing, dt);
      this.fireGlow.set(i, g);
      if (g < 0.03) return;
      const p = posOf(i, pl);
      const a = src.aimAngle;
      points.push({ x: p.x + Math.cos(a) * 22, y: p.y + Math.sin(a) * 22, r: 460, power: 0.8 * g, color: MUZZLE_TINT[src.weapon] ?? 0xffb060, los: true });
    });
    // blasts light the walls; muzzle flashes (short, rapid) don't — a wall strobing at an
    // SMG's fire rate would break the ≤ 3 flashes/s photosensitive rule
    for (const pulse of this.lightPulses) {
      const f = Math.max(0, pulse.life / pulse.max);
      if (pulse.max >= 0.15 && f > 0.02) points.push({ x: pulse.x, y: pulse.y, r: pulse.size * 0.6, power: 1.9 * f, color: pulse.tint ?? 0xffb060, los: true });
    }
    for (const L of this.steadyLights) points.push({ x: L.x, y: L.y, r: L.size * 0.5, power: L.alpha * 0.9, color: L.tint ?? 0xfff0d8 });
    const dark = DARKNESS_ALPHA + (0.96 - DARKNESS_ALPHA) * this.blackK;
    this.depthFlashes = flashes;
    this.depthPoints = points;
    this.depthAmbient = 1 - dark;
    if (!w) return;
    w.enabled = k > 0;
    if (!w.enabled) return;
    w.syncDoors(this.state.doors);
    w.update({ k, ambient: 1 - dark, flashes, points, lampLevel: this.lightRig.levels }, this.time.now);
  }

  /** #51 is the 3D cast drawing right now? */
  private chars3dLive(): boolean {
    return !!this.chars3d && this.chars3d.ready && this.settings.chars3d && !this.chars3dOff;
  }

  /** #53 how far up the screen a point `frac` of this character's height off the floor shows (0 with the flat sprites). */
  private liftOf(type: string, radius: number, frac: number): number {
    return this.chars3dLive() ? rise(charHeight(type, radius) * frac) : 0;
  }

  /** #53 survivor `i`'s 3D gun muzzle on screen (null with the flat sprites, a blade, or no model yet). */
  private muzzleOf(i: number): { x: number; y: number; ang: number } | null {
    return this.chars3dLive() ? (this.chars3d?.muzzle(`p${i}`) ?? null) : null;
  }

  /**
   * #53 where a round is drawn: out of the 3D gun's muzzle, then at gun height (see
   * shot3d.ts) — the floor path as before with the flat sprites.
   */
  private shotAt(b: BulletState): { x: number; y: number; back: number } {
    const L = this.shotLift;
    if (L === 0) return { x: b.pos.x, y: b.pos.y, back: Infinity };
    let o = this.shotView.get(b.id);
    if (!o) {
      const shooter = !b.hostile && b.wpn ? this.state.players[b.owner] : undefined; // (a turret's rounds carry no weapon)
      o = shotOrigin(b.pos, L, b.hostile, shooter?.pos ?? null, shooter ? this.muzzleOf(b.owner) : null);
      this.shotView.set(b.id, o);
    }
    return shotPoint(b.pos, o, L, SHOT_BLEND);
  }

  /** #51 a sprite the 3D cast stands in for: kept (game code still drives it), drawn by no camera. */
  private hide3d(o: Phaser.GameObjects.GameObject): void {
    if (this.hidden3d.has(o)) return;
    this.hidden3d.add(o);
    o.cameraFilter = this.cameras.main.id | (this.uiCam?.id ?? 0);
    this.routed.add(o);
  }

  private unhide3d(): void {
    for (const o of this.hidden3d) if (o.active) o.cameraFilter = this.uiCam?.id ?? 0;
    this.hidden3d.clear();
  }

  /**
   * #51 the 3D cast this frame: every survivor, every zombie you can see (whose model is
   * in), the fallen; lit by the same flashlights, lamps, fire glow and blasts as the
   * world. Their sprites keep running underneath (hit flash, wobble, LOS) but are not drawn.
   * A device that can't keep up drops back to the sprites for the rest of the session.
   */
  private feedChars3d(
    players: PlayerState[],
    srcOf: (i: number, p: PlayerState) => PlayerState,
    posOf: (i: number, p: PlayerState) => { x: number; y: number },
    dt: number,
  ): void {
    const c = this.chars3d;
    if (!c) return;
    if (!this.chars3dLive()) {
      c.enabled = false;
      if (this.hidden3d.size) this.unhide3d();
      return;
    }
    c.enabled = true;
    for (const o of this.hidden3d) if (!o.active) this.hidden3d.delete(o);
    const actors: Actor3D[] = [];
    const size = charHeight;
    players.forEach((pl, i) => {
      const body = this.playerBodies.get(i);
      if (pl.away && !pl.alive) return;
      const src = srcOf(i, pl);
      const p = posOf(i, pl);
      if (!c.has('player')) return;
      const firing = src.sinceFire < 0.3 && WEAPONS[src.weapon].kind !== 'melee';
      const wskin = weaponSkin(src.weapon);
      const camo = i === this.localIndex ? this.masteryCamo(src.weapon) : 0;
      actors.push({
        key: `p${i}`,
        type: 'player',
        x: p.x,
        y: p.y,
        face: src.aimAngle,
        speed: Math.hypot(src.vel?.x ?? 0, src.vel?.y ?? 0) / PLAYER_SPEED,
        mode: !pl.alive ? 'death' : src.downed ? 'downed' : firing ? 'shoot' : 'move',
        flash: 0,
        tint: i !== this.localIndex ? TEAM_TINT[i % 4] : (this.myStyle.outfit ?? 0xffffff), // teammates in their team colour, as on the sprites
        size: size('player', PLAYER_RADIUS),
        alpha: pl.away ? 0.4 : 1,
        weapon: { key: wskin.key, len: WEAPON_LEN[wskin.key] ?? 28, tint: wskin.tint ?? (camo || 0xffffff), melee: WEAPONS[src.weapon].kind === 'melee', kick: this.gunKick.get(i) ?? 0 },
      });
      if (body) this.hide3d(body);
      const wpn = this.playerWeapons.get(i);
      if (wpn) this.hide3d(wpn);
    });
    for (const e of this.state.enemies) {
      const img = this.enemySprites.get(e.id);
      if (!img || !img.visible) continue;
      if (!c.has(e.type)) {
        c.ensure(e.type, ASSET_BASE); // the sprite stands in until its model is loaded
        continue;
      }
      const def = ZOMBIES[e.type];
      actors.push({
        key: `e${e.id}`,
        type: e.type,
        x: img.x,
        y: img.y,
        face: img.rotation + ART_FACING,
        speed: Math.hypot(e.vel.x, e.vel.y) / def.speed,
        mode: img.texture.key.endsWith('_attack') ? 'attack' : 'move',
        flash: e.hitFlash > 0 ? 0.85 : 0,
        tint: e.affix ? affixTint(e.affix, AFFIXES[e.affix].tint, this.settings.colorblind) : 0xffffff,
        size: size(e.type, def.radius),
        alpha: img.alpha,
      });
      this.hide3d(img);
    }
    const now = this.state.time;
    this.corpses3d = this.corpses3d.filter((k) => now - k.t < CORPSE_3D_SEC);
    for (const k of this.corpses3d) {
      const left = CORPSE_3D_SEC - (now - k.t);
      actors.push({ key: k.key, type: k.type, x: k.x, y: k.y, face: k.face, speed: 0, mode: 'death', flash: 0, tint: 0xffffff, size: size(k.type, ZOMBIES[k.type as EnemyType]?.radius ?? 13), alpha: Math.min(1, left / 3) });
    }
    // the lights: flashlights (spots), each survivor's halo, the nearest lit lamps, fire glow + blasts
    const lights: Light3D[] = [];
    for (const f of this.depthFlashes) {
      if (f.ang !== null) lights.push({ kind: 'spot', x: f.x, y: f.y, h: 110, color: f.color, power: 1, reach: f.len, ang: f.ang, half: f.half });
      // the survivor's own key light: above and in front (screen-south), where the 3/4 view faces —
      // whoever holds the flashlight stands outside its cone, this keeps them readable
      lights.push({ kind: 'point', x: f.x, y: f.y + 40, h: 130, color: 0xffe6c8, power: 0.85, reach: f.halo * 1.5 });
    }
    const cam = this.cameras.main.midPoint;
    const lv = this.lightRig.levels;
    const lamps = this.worldLamps
      .map((l, i) => ({ l, k: lv[i] ?? 0, d: (l.x - cam.x) ** 2 + (l.y - cam.y) ** 2 }))
      .filter((o) => o.k > 0.05)
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    for (const { l, k } of lamps) lights.push({ kind: 'point', x: l.x, y: l.y, h: 170, color: l.color, power: k * l.power * 1.4, reach: l.r * 1.25 });
    for (const p of this.depthPoints) if (p.r > 200) lights.push({ kind: 'point', x: p.x, y: p.y, h: 55, color: p.color, power: Math.min(1.6, p.power), reach: p.r });
    c.update(actors, lights, this.depthAmbient, dt);
    // can this device keep up? (a short grace after the start, then a rolling 4 s window)
    if (actors.length && document.visibilityState === 'visible' && now > 4) {
      const ms = this.game.loop.delta;
      this.perf3d.t += ms;
      this.perf3d.n++;
      this.perf3d.ms += ms;
      if (this.perf3d.t >= 4000) {
        const avg = this.perf3d.ms / this.perf3d.n;
        this.perf3d = { t: 0, n: 0, ms: 0 };
        if (avg > 28 && !this.bench) {
          this.chars3dOff = true;
          console.warn(`chars3d: ${avg.toFixed(1)} ms/frame — back to sprites for this session`);
        }
      }
    }
  }

  /** #43 every visible character's contact shadow + the long one thrown by the strongest light on it. */
  private updateShadows(): void {
    const on = this.settings.depth3d;
    const casters: Caster[] = [];
    const lights: ShadowLight[] = [];
    if (on) {
      for (const [, img] of this.playerBodies) if (img.visible) casters.push({ x: img.x, y: img.y, r: PLAYER_RADIUS });
      for (const e of this.state.enemies) {
        const img = this.enemySprites.get(e.id);
        if (img?.visible) casters.push({ x: img.x, y: img.y, r: ZOMBIES[e.type].radius });
      }
      for (const f of this.depthFlashes) if (f.ang !== null) lights.push({ x: f.x, y: f.y, reach: f.len, power: 1, ang: f.ang, half: f.half });
      const lv = this.lightRig.levels;
      this.worldLamps.forEach((l, i) => {
        if ((lv[i] ?? 0) > 0.05) lights.push({ x: l.x, y: l.y, reach: l.r * 0.95, power: lv[i] * l.power * 1.1 });
      });
    }
    this.shadows.update(casters, lights, on);
  }

  /** The darkness overlay: screen-pinned, drawn by the (zoomed) world camera — see routeCameras. */
  private makeDarkRT(w: number, h: number): Phaser.GameObjects.RenderTexture {
    return this.add.renderTexture(0, 0, w, h).setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH_DARK);
  }

  /** Screen point → base (960×540) coords of the centre-pinned overlays (shop/draft). */
  private toBase(sx: number, sy: number): { x: number; y: number } {
    const o = anchorOffset(this.lay, 'mc');
    return { x: sx - o.dx, y: sy - o.dy };
  }

  /**
   * Re-read the view size + device safe area and re-place every pinned HUD element.
   * Runs at create, on every Scale RESIZE (window resize / rotation), and once more
   * shortly after boot (iOS can report safe-area insets a beat late).
   */
  private relayout(): void {
    if (this.wheel && this.role !== 'solo') this.inputCollector?.setWheel(this.wheel, this.lay.cx, this.lay.cy);
    // canvas pixels vs DESIGN units (the RES× canvas, src/game/res.ts): layout, hit
    // tests and the world framing think in design units; cameras are sized in pixels
    const pw = this.scale.width;
    const ph = this.scale.height;
    const w = pw / RES;
    const h = ph / RES;
    const cssW = this.game.canvas?.getBoundingClientRect().width ?? w;
    this.lay = makeLayout(w, h, cssInsetsToGame(readSafeInsetsCss(), cssW, w));
    this.cameras.main.setSize(pw, ph);
    this.uiCam?.setSize(pw, ph);
    for (const p of this.pinned) {
      const q = place(this.lay, p.a, p.bx, p.by);
      p.obj.setPosition(q.x, q.y);
    }
    for (const r of this.fullRects) r.setPosition(this.lay.cx, this.lay.cy).setSize(w, h);
    this.hurtOverlay?.setPosition(this.lay.cx, this.lay.cy).setDisplaySize(w, h);
    this.draftDim?.setSize(w, h);
    // the darkness is pinned to the screen but zooms with the world: size it for the
    // widest the camera ever gets, centred, so it always covers the view
    this.zoomBase = baseZoom(w, h);
    if (!this.zoomCur || Math.abs(this.zoomCur - this.zoomBase) > 0.25) this.zoomCur = this.zoomBase;
    const zMin = this.zoomBase * ZOOM_MIN_FACTOR * 0.98;
    const dw = Math.ceil(w / zMin);
    const dh = Math.ceil(h / zMin);
    this.darkX0 = (pw - dw) / 2;
    this.darkY0 = (ph - dh) / 2;
    if (this.darkRT) {
      // re-create rather than resize: Phaser 3.90's RenderTexture.resize keeps the old
      // draw projection, so fills/erases would land in a corner of the new texture
      if (Math.abs(this.darkRT.width - dw) > 2 || Math.abs(this.darkRT.height - dh) > 2) {
        this.darkRT.destroy();
        this.darkRT = this.makeDarkRT(dw, dh);
        this.lightRig?.setDark(this.darkRT);
      }
      this.darkRT.setPosition(this.darkX0, this.darkY0);
    }
    this.lightRig?.resize(dw, dh, this.darkX0, this.darkY0);
    this.touch?.relayout(this.lay, cssW / w);
  }

  /**
   * Start a fresh run with the same session (solo seed / co-op net / mode). Uses a
   * brand-new scene instance so no per-run field (pools, hit rects, overlay) leaks.
   */
  private restartRun(): void {
    // #45 RESTART is always a fresh run, even when this one was continued from a save
    const ses = getSession();
    if (ses.role === 'solo') {
      ses.resume = false;
      clearRun();
    }
    const next = new GameScene(`game-${++GameScene.runSeq}`);
    this.game.scene.remove(this.scene.key);
    this.game.scene.add(next.sys.settings.key, next, true);
  }

  /**
   * Render-only "power" factor from a weapon's base damage (~0.7 for the SMG up to
   * a 2.0 cap for the RPG/Ray Gun). Modulates muzzle-flash size, camera shake, and
   * blood/gib intensity so heavier guns simply LOOK heavier — never touches the sim.
   */
  private static dmgFeel(damage: number): number {
    return Math.min(2, 0.7 + damage / 60);
  }

  /**
   * Camera shake that never *weakens* a bigger one already playing. Fire recoil and
   * per-hit impact both kick the camera; without this a tiny hit-kick fired the same
   * frame as a shotgun blast would stomp the big shake down to nothing.
   */
  private kickCamera(duration: number, intensity: number): void {
    const i = scaledShake(intensity, this.settings); // accessibility: 0 = no shake
    if (i <= 0) return;
    const eff = this.cameras.main.shakeEffect;
    if (eff.isRunning && eff.intensity.x >= i) return;
    this.cameras.main.shake(duration, i);
  }

  /**
   * Forced camera shake (explosions / big hits) that still honours the
   * accessibility shake multiplier. Every shake in the game routes through here
   * or kickCamera, so `shake = 0` reliably removes ALL screen-shake.
   */
  private shakeCam(duration: number, intensity: number): void {
    const i = scaledShake(intensity, this.settings);
    if (i <= 0) return;
    this.cameras.main.shake(duration, i);
  }

  /** High-contrast: brighten the HP bar + core HUD text for low-vision / high-glare play. */
  private applyHighContrastHud(): void {
    if (!this.settings.highContrast) return;
    this.hpFill.setFillStyle(0xff4d4d);
    this.hud.setColor('#ffffff');
    this.weaponHud.setColor('#ffe14a');
    this.cashHud.setColor('#b6ffce');
  }

  /**
   * Caption a key non-speech audio cue (e.g. "[explosion]"). No-op unless the
   * captions setting is on. Fired from the SAME render events that play the
   * sound, so audio-only information is mirrored on screen. Deduped (the same
   * caption within a short window is suppressed), time-limited and pooled into a
   * bottom-centre stack of at most a few fading lines.
   */
  private caption(text: string): void {
    if (!this.settings.captions) return;
    const now = this.state ? this.state.time : 0;
    if (text === this.captionLast && now - this.captionLastAt < 0.9) return; // dedupe rapid repeats
    this.captionLast = text;
    this.captionLastAt = now;
    const t = this.add
      .text(0, 0, text, { fontFamily: DISPLAY, fontSize: '15px', color: '#e8eef2', fontStyle: 'bold', backgroundColor: '#0a0e14d0', align: 'center' })
      .setOrigin(0.5, 1)
      .setPadding(8, 4, 8, 4)
      .setAlpha(0.98);
    this.captionRoot.add(t);
    this.captionLines.push({ t, life: 2.6, max: 2.6 });
    while (this.captionLines.length > 4) this.captionLines.shift()!.t.destroy(); // pool cap
  }

  /** Age caption lines: fade over their lifetime and stack upward from the bottom. */
  private updateCaptions(dt: number): void {
    if (this.captionLines.length === 0) return;
    // Desktop: a bottom-centre stack growing upward. Touch: the bottom is the thumbs'
    // zone (chips, build bar, prompts), so captions stack DOWN from under the minimap.
    const touch = this.touch.active;
    if (touch) {
      const o = place(this.lay, 'tr', 0, 0);
      this.captionRoot.setPosition(o.x, o.y);
    }
    const baseY = touch ? 124 : 470;
    let y = baseY;
    for (let i = this.captionLines.length - 1; i >= 0; i--) {
      const line = this.captionLines[i];
      line.life -= dt;
      if (line.life <= 0) {
        line.t.destroy();
        this.captionLines.splice(i, 1);
        continue;
      }
      const fade = Math.min(1, line.life / 0.5); // fade out over the last 0.5s
      if (touch) line.t.setOrigin(1, 0).setPosition(944, y).setAlpha(0.98 * fade);
      else line.t.setPosition(480, y).setAlpha(0.98 * fade);
      y += touch ? 24 : -22;
    }
  }

  /** Route a click to a shop row or a perk card (screen-space). */
  private handleUiClick(sx: number, sy: number): void {
    for (const t of this.tapTargets) {
      if (this.tapLive(t) && inRect(sx, sy, GameScene.boundsRect(t.obj), t.pad)) {
        haptic('tick');
        t.onTap();
        return;
      }
    }
    if (this.state.gameOver || this.paused) return; // no shop buys / perk picks behind a modal
    // shop/draft hit rects are authored in base 960×540 coords inside 'mc'-pinned containers
    const { x: px, y: py } = this.toBase(sx, sy);
    if (this.state.perkDraft) {
      // banish ✕ sits inside its card, so test it before the card-pick rects
      const canBanish = this.state.cash >= BANISH_COST;
      if (canBanish) for (const c of this.banishHit) if (GameScene.hit(px, py, c)) { this.inputCollector.requestBanish(c.i); return; }
      if (this.rerollHit && GameScene.hit(px, py, this.rerollHit)) {
        if (this.state.cash >= rerollCost(this.state)) this.inputCollector.requestReroll();
        return; // swallow the click even when unaffordable (don't fall through to a pick)
      }
      for (const c of this.draftHit) if (GameScene.hit(px, py, c)) { this.inputCollector.requestPerk(c.i); haptic('medium'); return; }
      return;
    }
    if (this.state.wave.phase === 'intermission') {
      for (const c of this.shopHit) {
        if (!GameScene.hit(px, py, c)) continue;
        if (c.def) this.placeDefense(c.def);
        else this.inputCollector.requestBuy(c.i);
        haptic('light');
        return;
      }
    }
  }

  // ── circle pool (bullets + blood particles) ────────────────────────────────
  private getCircle(x: number, y: number, r: number, color: number, alpha: number, depth: number): Phaser.GameObjects.Arc {
    const c = this.circlePool.pop() ?? this.add.circle(0, 0, 1, 0xffffff);
    // reset object alpha (a prior tween may have faded it) — translucency comes from fillStyle
    c.setPosition(x, y).setRadius(r).setFillStyle(color, alpha).setAlpha(1).setDepth(depth).setScale(1).setActive(true).setVisible(true);
    return c;
  }
  private freeCircle(c: Phaser.GameObjects.Arc): void {
    c.setVisible(false).setActive(false);
    if (this.circlePool.length < 256) this.circlePool.push(c);
    else c.destroy();
  }

  /**
   * Guest render smoothing: ease a stored position toward the latest snapshot
   * target so 30 Hz authoritative updates look like 60 fps motion. Big jumps
   * (spawns/teleports) snap instantly so nothing slides across the map.
   */
  private smooth(map: Map<number, { x: number; y: number }>, id: number, tx: number, ty: number, dt: number): { x: number; y: number } {
    let s = map.get(id);
    if (!s || (tx - s.x) ** 2 + (ty - s.y) ** 2 > 260 * 260) {
      s = { x: tx, y: ty };
      map.set(id, s);
      return s;
    }
    const k = 1 - Math.exp(-dt / 0.05); // ~100 ms settle; kills the 30 Hz stutter
    s.x += (tx - s.x) * k;
    s.y += (ty - s.y) * k;
    return s;
  }

  // ── between-wave shop (interactive HUD) ─────────────────────────────────────
  private buildShopUI(): void {
    // Two-column grid of thumb-sized cells (40 units ≈ 33 pt on a Pro Max) so all
    // items fit a landscape phone — the old single column ran off the bottom even
    // on a 960×540 desktop. Authored in base coords inside an 'mc'-pinned container.
    const cellW = 250;
    const cellH = 40;
    const gapX = 10;
    const gapY = 6;
    // touch: the build bar has no button any more — barricades / traps are bought here and
    // dropped in front of you (placeDefense). Keyboard players keep [B] build mode.
    const cells: { item: number; def?: DeployableKind }[] = SHOP.map((_x, i) => ({ item: i }));
    if (this.touch.active) cells.push({ item: -1, def: 'barricade' }, { item: -1, def: 'trap' });
    if (this.hasQuest) cells.push({ item: -1, def: 'turret' }); // #35 sentry turret (kit from the workbench)
    const rows = Math.ceil(cells.length / 2);
    const gridW = 2 * cellW + gapX;
    const gridH = rows * cellH + (rows - 1) * gapY;
    const panelW = gridW + 24;
    const panelH = gridH + 36 + 26 + 12;
    const top = 282 - panelH / 2;
    const gridTop = top + 36;
    this.shopRoot = this.pin(this.add.container(0, 0).setScrollFactor(0).setDepth(DEPTH_HUD + 2).setVisible(false), 'mc');
    const panel = this.add
      .image(480, top + panelH / 2, glassTexture(this, `shop_panel_${panelW}x${panelH}`, panelW, panelH, { ...GLASS, fillAlpha: 0.88, radius: 18, sheen: 0.035 }))
      .setDisplaySize(panelW, panelH)
      .setOrigin(0.5);
    const title = this.add
      .text(480, top + 19, 'SHOP  ·  BETWEEN WAVES', { fontFamily: DISPLAY, fontSize: '15px', color: '#dfe9e2', fontStyle: 'bold' })
      .setLetterSpacing(4)
      .setOrigin(0.5);
    this.shopRoot.add([panel, title]);
    this.shopPanelRect = { x0: 480 - panelW / 2, y0: top, x1: 480 + panelW / 2, y1: top + panelH };
    cells.forEach((cell, i) => {
      const r = Math.floor(i / 2);
      const lastAlone = i === cells.length - 1 && cells.length % 2 === 1;
      const cx = lastAlone ? 480 : 480 - gridW / 2 + (i % 2) * (cellW + gapX) + cellW / 2;
      const cy = gridTop + r * (cellH + gapY) + cellH / 2;
      const bg = new GlassBox(this, cx, cy, cellW, cellH);
      const label = this.add.text(cx - cellW / 2 + 12, cy, '', { fontFamily: DISPLAY, fontSize: '16px', color: '#cfe8d4', fontStyle: 'bold' }).setOrigin(0, 0.5);
      const cost = this.add.text(cx + cellW / 2 - 12, cy, '', { fontFamily: DISPLAY, fontSize: '16px', color: '#cfe8d4', fontStyle: 'bold' }).setOrigin(1, 0.5);
      this.shopRoot.add([bg.g, label, cost]);
      this.shopButtons.push({ bg, label, cost, item: cell.item, def: cell.def });
      this.shopHit.push({ x0: cx - cellW / 2, y0: cy - cellH / 2 - gapY / 2, x1: cx + cellW / 2, y1: cy + cellH / 2 + gapY / 2, i: cell.item, def: cell.def });
    });
    const hint = this.add
      .text(480, gridTop + gridH + 15, this.touch.active ? 'TAP TO BUY' : 'CLICK TO BUY', { fontFamily: DISPLAY, fontSize: '11px', color: '#6f7d74', fontStyle: 'bold' })
      .setLetterSpacing(3)
      .setOrigin(0.5);
    this.shopRoot.add(hint);
  }

  // ── perk draft overlay ──────────────────────────────────────────────────────
  private buildDraftUI(): void {
    this.draftRoot = this.pin(this.add.container(0, 0).setScrollFactor(0).setDepth(DEPTH_HUD + 3).setVisible(false), 'mc');
    // dim stays centred at local (480,270) under the 'mc' pin; relayout() sizes it to the full view
    const dim = this.add.rectangle(480, 270, 960, 540, 0x02040a, 0.62);
    this.draftDim = dim;
    const title = this.add.text(480, 150, 'CHOOSE A PERK', { fontFamily: DISPLAY, fontSize: '32px', color: '#ffe3a0', fontStyle: 'bold' }).setLetterSpacing(6).setOrigin(0.5);
    this.draftRoot.add([dim, title]);
    const cw = 220;
    const gap = 24;
    const total = 3 * cw + 2 * gap;
    const startX = 480 - total / 2;
    for (let i = 0; i < 3; i++) {
      const cx = startX + i * (cw + gap) + cw / 2;
      const bg = new GlassBox(this, cx, 300, cw, 170);
      const t = this.add.text(cx, 247, '', { fontFamily: DISPLAY, fontSize: '19px', color: '#cfe8d4', fontStyle: 'bold', align: 'center', wordWrap: { width: cw - 44 } }).setLetterSpacing(1).setOrigin(0.5);
      const b = this.add.text(cx, 322, '', { fontFamily: DISPLAY, fontSize: '15px', color: '#b9c4bd', fontStyle: 'bold', align: 'center', wordWrap: { width: cw - 28 } }).setOrigin(0.5);
      // banish (✕) affordance in the card's top-right corner
      const bxX = cx + cw / 2 - 18;
      const bxY = 300 - 85 + 18;
      const banish = this.add.text(bxX, bxY, '✕', { fontFamily: DISPLAY, fontSize: '20px', color: '#c0554d', fontStyle: 'bold' }).setOrigin(0.5);
      this.draftRoot.add([bg.g, t, b, banish]);
      this.draftCards.push({ bg, title: t, body: b, banish });
      this.draftHit.push({ x0: cx - cw / 2, y0: 300 - 85, x1: cx + cw / 2, y1: 300 + 85, i });
      // thumb-sized ✕ target (40 units ≈ 33 pt); tested before the card pick
      this.banishHit.push({ x0: bxX - 20, y0: bxY - 20, x1: bxX + 20, y1: bxY + 20, i });
    }
    // reroll button below the cards
    const ry = 300 + 85 + 36;
    const rbg = new GlassBox(this, 480, ry, 220, 42);
    const rlabel = this.add.text(480, ry, '', { fontFamily: DISPLAY, fontSize: '16px', color: '#cfe8d4', fontStyle: 'bold' }).setLetterSpacing(2).setOrigin(0.5);
    this.draftRoot.add([rbg.g, rlabel]);
    this.rerollBtn = { bg: rbg, label: rlabel };
    this.rerollHit = { x0: 480 - 110, y0: ry - 21, x1: 480 + 110, y1: ry + 21 };
    const hint = this.add.text(480, ry + 34, 'reroll rolls new options  ·  ✕ banishes a perk for the run', { fontFamily: DISPLAY, fontSize: '11px', color: '#4d6b55' }).setOrigin(0.5);
    this.draftRoot.add(hint);
  }

  // ── COD layer: interactables / power-ups / announcer ────────────────────────
  private buildCodRender(): void {
    for (const it of this.state.interactables) {
      const machine = it.kind === 'perkmachine' && it.perk ? MACHINES[it.perk] : null;
      const color = KIND_COLOR[it.kind] ?? 0xffffff;
      const icon = this.add.star(it.x, it.y, 4, 6, 15, color, 0.9).setDepth(DEPTH_FLOOR + 0.7).setVisible(!machine);
      const label = this.add
        .text(it.x, it.y - (machine ? 50 : 28), machine ? `${machine.name}\n${machine.desc.toUpperCase()}` : it.label.toUpperCase(), {
          fontFamily: DISPLAY,
          fontSize: '12px',
          color: machine ? '#' + machine.color.toString(16).padStart(6, '0') : '#cfe8d4',
          fontStyle: 'bold',
          align: 'center',
        })
        .setOrigin(0.5)
        .setDepth(DEPTH_HUD - 2);
      this.codMarkers.push({ icon, label });
    }
    this.boxRevealIcon = this.add.image(0, 0, 'wpn_pistol').setDepth(DEPTH_HUD - 1).setVisible(false);
    this.boxRevealLabel = this.add
      .text(0, 0, '', { fontFamily: DISPLAY, fontSize: '11px', color: '#ffffff', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setDepth(DEPTH_HUD - 1)
      .setVisible(false);
    this.codPrompt = this.add
      .text(480, 424, '', { fontFamily: DISPLAY, fontSize: '16px', color: '#ffe08a', fontStyle: 'bold', backgroundColor: '#0a0e14d0' })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH_HUD + 1).setPadding(7, 4, 7, 4).setVisible(false);
    this.pin(this.codPrompt, 'bc');
    this.codNotice = this.add
      .text(480, 200, '', { fontFamily: DISPLAY, fontSize: '34px', color: '#ffcf4e', fontStyle: 'bold' })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH_HUD + 1).setVisible(false);
    this.pin(this.codNotice, 'tc');
    this.codStatus = this.add
      .text(16, 82, '', { fontFamily: DISPLAY, fontSize: '14px', color: '#8affbf', fontStyle: 'bold' })
      .setScrollFactor(0).setDepth(DEPTH_HUD);
    this.pin(this.codStatus, 'tl');
  }

  // ── A7 build bar + placement preview ────────────────────────────────────────
  private buildDeployUI(): void {
    // screen-space build bar (bottom-centre); shown only while a build kind is selected
    this.buildBar = this.add
      .text(480, 452, '', { fontFamily: DISPLAY, fontSize: '14px', color: '#ffe08a', fontStyle: 'bold', backgroundColor: '#0a0e14d0', align: 'center' })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH_HUD + 1)
      .setPadding(8, 5, 8, 5)
      .setVisible(false);
    this.pin(this.buildBar, 'bc');
    // world-space translucent previews (one for each kind); coloured by validity
    this.buildPreviewBox = this.add
      .rectangle(0, 0, BARRICADE_SIZE, BARRICADE_SIZE, 0x8a5a2a, 0.35)
      .setStrokeStyle(2, 0xffcf7a, 0.9)
      .setDepth(DEPTH_HUD - 3)
      .setVisible(false);
    this.buildPreviewRing = this.add
      .circle(0, 0, TRAP_RADIUS, 0x4ec6ff, 0.14)
      .setStrokeStyle(2, 0x8affff, 0.9)
      .setDepth(DEPTH_HUD - 3)
      .setVisible(false);
  }

  /**
   * A7 — render placed barricades (a scrap-plank box reusing the `crate` texture,
   * tinted redder as it takes damage, with a slim HP bar) and traps (a pulsing
   * electric ring that flashes on each zap). Then the build bar + a placement
   * preview at the aim point that turns red when placement is invalid.
   */
  private updateDeployRender(): void {
    const s = this.state;
    const t = s.time;
    const seenBar = new Set<number>();
    const seenTrap = new Set<number>();
    for (const d of s.deployables) {
      if (d.kind === 'barricade') {
        seenBar.add(d.id);
        const frac = Math.max(0, Math.min(1, (d.hp ?? 0) / BARRICADE_HP));
        let img = this.barricadeSprites.get(d.id);
        if (!img) {
          img = this.add.image(d.x, d.y, 'crate').setDepth(DEPTH_FLOOR + 0.6);
          this.setSpriteHeight(img, BARRICADE_SIZE);
          img.setDisplaySize(BARRICADE_SIZE, BARRICADE_SIZE);
          this.standUp(img, 0.32); // #43 a barricade is a box you can hide behind
          this.barricadeSprites.set(d.id, img);
        }
        // healthy = pale timber, battered = charred red
        const dmg = 1 - frac;
        const r = 0xff, g = Math.round(0xff - dmg * 0xc0), b = Math.round(0xff - dmg * 0xe0);
        img.setPosition(d.x, d.y).setTint((r << 16) | (g << 8) | b);
        let bar = this.barricadeBars.get(d.id);
        if (!bar) {
          const back = this.add.rectangle(d.x, d.y - BARRICADE_SIZE / 2 - 6, BARRICADE_SIZE, 4, 0x1a0505, 0.85).setDepth(DEPTH_HUD - 5);
          const fill = this.add.rectangle(d.x - BARRICADE_SIZE / 2, d.y - BARRICADE_SIZE / 2 - 6, BARRICADE_SIZE, 4, 0x4bd06a, 1).setOrigin(0, 0.5).setDepth(DEPTH_HUD - 5);
          bar = { back, fill };
          this.barricadeBars.set(d.id, bar);
        }
        bar.back.setPosition(d.x, d.y - BARRICADE_SIZE / 2 - 6);
        bar.fill.setPosition(d.x - BARRICADE_SIZE / 2, d.y - BARRICADE_SIZE / 2 - 6);
        bar.fill.width = BARRICADE_SIZE * frac;
        bar.fill.setFillStyle(frac < 0.3 ? 0xc23b3b : frac < 0.6 ? 0xe0b040 : 0x4bd06a);
      } else if (d.kind === 'trap') {
        seenTrap.add(d.id);
        const prev = this.prevTrapCd.get(d.id) ?? 0;
        const zapped = (d.cd ?? 0) > prev + 0.001; // cd jumped up → it just fired
        this.prevTrapCd.set(d.id, d.cd ?? 0);
        let node = this.trapRings.get(d.id);
        if (!node) {
          const ring = this.add.circle(d.x, d.y, TRAP_RADIUS, 0x4ec6ff, 0.08).setStrokeStyle(2, 0x8affff, 0.7).setDepth(DEPTH_FLOOR + 0.55);
          const core = this.add.circle(d.x, d.y, 10, 0x8affff, 0.9).setDepth(DEPTH_FLOOR + 0.56);
          node = { ring, core };
          this.trapRings.set(d.id, node);
        }
        const pulse = 0.5 + 0.5 * Math.sin(t * 6 + d.id);
        const flash = zapped ? 0.5 : 0;
        node.ring.setPosition(d.x, d.y).setFillStyle(0x4ec6ff, 0.06 + 0.08 * pulse + flash).setStrokeStyle(2, 0x8affff, 0.55 + 0.35 * pulse + flash);
        node.core.setPosition(d.x, d.y).setScale(0.8 + 0.4 * pulse + (zapped ? 0.6 : 0)).setFillStyle(0x8affff, 0.75 + 0.25 * pulse);
        if (zapped) this.sfx('shot', 0.28, 1.8); // sharp electric crack on each zap
      }
    }
    for (const [id, img] of this.barricadeSprites) if (!seenBar.has(id)) (img.destroy(), this.barricadeSprites.delete(id));
    for (const [id, bar] of this.barricadeBars) if (!seenBar.has(id)) (bar.back.destroy(), bar.fill.destroy(), this.barricadeBars.delete(id));
    for (const [id, n] of this.trapRings) if (!seenTrap.has(id)) (n.ring.destroy(), n.core.destroy(), this.trapRings.delete(id), this.prevTrapCd.delete(id));

    // build bar + placement preview at the aim point (local player)
    const kind = this.inputCollector.buildKind();
    if (kind) {
      const lp = this.local();
      const ptr = this.input.activePointer;
      const touch = this.touch.active;
      // touch: preview rides the aim stick (placed on release); mouse: preview under the cursor
      const world = touch ? this.touch.buildPoint() : this.cameras.main.getWorldPoint(ptr.x * RES, ptr.y * RES);
      const valid = canPlaceDeployable(s, lp, world.x, world.y, kind);
      this.buildBar
        .setText(
          touch
            ? `BUILD: ${kind.toUpperCase()}  $${deployCost(kind)}   ·   aim + release to place   ·   BLD cycle / off`
            : `BUILD: ${kind.toUpperCase()}  $${deployCost(kind)}     [B] cycle / off   ·   click to place`,
        )
        .setVisible(true)
        .setColor(s.cash >= deployCost(kind) ? '#ffe08a' : '#c07a6a');
      const okC = kind === 'barricade' ? 0xffcf7a : 0x8affff;
      if (kind === 'barricade') {
        this.buildPreviewBox.setPosition(world.x, world.y).setVisible(true)
          .setFillStyle(valid ? 0x8a5a2a : 0x8a1414, 0.35).setStrokeStyle(2, valid ? okC : 0xff4a4a, 0.95);
        this.buildPreviewRing.setVisible(false);
      } else {
        this.buildPreviewRing.setPosition(world.x, world.y).setVisible(true)
          .setFillStyle(valid ? 0x4ec6ff : 0x8a1414, 0.14).setStrokeStyle(2, valid ? okC : 0xff4a4a, 0.95);
        this.buildPreviewBox.setVisible(false);
      }
    } else {
      this.buildBar.setVisible(false);
      this.buildPreviewBox.setVisible(false);
      this.buildPreviewRing.setVisible(false);
    }
  }

  private nearestPayDoor(p: PlayerState): Door | null {
    for (const d of this.state.doors) {
      if (d.open || d.cost <= 0) continue;
      const cx = d.x + d.w / 2;
      const cy = d.y + d.h / 2;
      const reach = INTERACT_RADIUS + Math.max(d.w, d.h) / 2;
      if ((p.pos.x - cx) ** 2 + (p.pos.y - cy) ** 2 <= reach * reach) return d;
    }
    return null;
  }

  private updateCodRender(): void {
    const s = this.state;
    const lp = this.local();
    // markers follow their interactable (the Mystery Box teleports); pulse; dim when power-gated
    s.interactables.forEach((it, i) => {
      const m = this.codMarkers[i];
      if (!m) return;
      const gated = !!it.needsPower && !s.powerOn;
      if (it.kind === 'perkmachine' || it.kind === 'bench') {
        m.icon.setVisible(false);
        // #35: only label the machine when you're near it (they're bright enough on their own)
        const d = Math.hypot(it.x - lp.pos.x, it.y - lp.pos.y);
        m.label.setAlpha(d < 260 ? (gated ? 0.45 : 0.95) : 0);
        return;
      }
      m.icon.setPosition(it.x, it.y).setRotation(s.time * 1.5).setScale(1 + 0.12 * Math.sin(s.time * 4)).setAlpha(gated ? 0.3 : 0.9);
      m.label.setPosition(it.x, it.y - 28).setAlpha(gated ? 0.4 : 0.95);
    });
    // Mystery Box reveal: pop the rolled weapon above the box, tagged with its rarity (B7)
    const box = s.interactables.find((it) => it.kind === 'mysterybox');
    if (s.boxReveal && box) {
      const skin = weaponSkin(s.boxReveal.weapon);
      const rar = WEAPON_RARITY[s.boxReveal.weapon] ?? { label: 'COMMON', color: 0xbfc4cc };
      this.boxRevealIcon.setVisible(true).setTexture(skin.key).setPosition(box.x, box.y - 48);
      // rarity glow: legendary/rare tint the icon; commons keep their own skin colour
      if (rar.label === 'COMMON') skin.tint !== null ? this.boxRevealIcon.setTint(skin.tint) : this.boxRevealIcon.clearTint();
      else this.boxRevealIcon.setTint(rar.color);
      const pop = 1 + 0.1 * Math.sin(s.time * 10);
      this.setSpriteFit(this.boxRevealIcon, 64 * pop, 30 * pop);
      this.boxRevealLabel
        .setVisible(true)
        .setText(rar.label)
        .setColor('#' + rar.color.toString(16).padStart(6, '0'))
        .setPosition(box.x, box.y - 28);
    } else {
      this.boxRevealIcon.setVisible(false);
      this.boxRevealLabel.setVisible(false);
    }
    // B7 — teddy-bear relocate TELL: when the box teleports, leave a fading ghost
    // marker at the OLD spot so players learn the box left (the move itself is
    // host-authoritative in the sim; this is a pure render reaction).
    if (box) {
      if (this.boxPrevXY && (this.boxPrevXY.x !== box.x || this.boxPrevXY.y !== box.y)) {
        this.spawnBoxMovedTell(this.boxPrevXY.x, this.boxPrevXY.y);
      }
      this.boxPrevXY = { x: box.x, y: box.y };
    }
    // proximity buy prompt (nearest buyable, else a nearby pay-door)
    const near = nearestBuyable(s, lp);
    let prompt = '';
    if (near) {
      const evo = near.kind === 'packapunch' ? evolutionReady(s, lp) : undefined;
      const papTier = near.kind === 'packapunch' ? (s.papTier[lp.weapon] ?? 0) : 0;
      if (near.needsPower && !s.powerOn) prompt = `${near.label.toUpperCase()} — NEEDS POWER`;
      else if (near.kind === 'power') prompt = s.powerOn ? '' : '[F] Turn on POWER';
      else if (evo) prompt = `[F] EVOLVE — ${evo.name}`;
      else if (near.kind === 'packapunch' && papTier >= PAP_MAX_TIER) prompt = `${WEAPONS[lp.weapon].name} ✦${PAP_ROMAN[PAP_MAX_TIER]} — MAX`;
      else if (near.kind === 'packapunch') prompt = `[F] PACK-A-PUNCH ${PAP_ROMAN[papTier + 1]} — $${interactCost(s, near)}`;
      else if (near.kind === 'bench') prompt = benchReady(s) ? `[F] BUILD AT THE WORKBENCH` : s.quest ? 'WORKBENCH — bring the parts' : '';
      else if (near.kind === 'perkmachine' && near.perk && hasDrink(lp, near.perk)) prompt = `${near.label} — YOURS`;
      else if (near.kind === 'perkmachine' && (lp.drinks?.length ?? 0) >= MAX_DRINKS) prompt = `${near.label} — ${MAX_DRINKS} PERKS MAX`;
      else if (interactReady(s, near, lp) || near.kind === 'wallbuy' || near.kind === 'mysterybox')
        prompt = `[F] ${near.label} — $${interactCost(s, near)}`;
    } else {
      const door = this.nearestPayDoor(lp);
      if (door) prompt = `[F] Open Door — $${door.cost}`;
    }
    // Touch: an actionable "[F] …" prompt becomes the contextual USE button's label
    // (tap it); info-only prompts (NEEDS POWER / MAX) stay as text.
    const actionable = prompt.startsWith('[F] ');
    this.touchUse = this.touch.active && actionable ? prompt.slice(4).toUpperCase() : null;
    this.codPrompt.setText(prompt).setVisible(prompt !== '' && !this.touchUse);
    // announcer banner (+ caption its callouts on the rising edge, e.g. "[MAX AMMO]")
    const now = this.time.now;
    if (s.noticeT > 0 && s.notice && s.notice !== this.prevNotice) {
      const from = Math.max(now, this.bannerUntil);
      this.noticeShow = { text: s.notice, from, until: from + Math.max(1800, s.noticeT * 1000) };
      this.caption(`[${s.notice}]`);
    }
    const ns = this.noticeShow;
    if (ns.text && now >= ns.from && now < ns.until) {
      this.codNotice.setText(ns.text).setVisible(true).setAlpha(Math.min(1, (ns.until - now) / 450, (now - ns.from) / 150));
    } else this.codNotice.setVisible(false);
    this.prevNotice = s.noticeT > 0 ? s.notice : '';
    // active power-up timers + power state
    const chips: string[] = [];
    if (s.instaKillT > 0) chips.push(`INSTA-KILL ${Math.ceil(s.instaKillT)}s`);
    if (s.doublePtsT > 0) chips.push(`x2 ${Math.ceil(s.doublePtsT)}s`);
    if (s.fireSaleT > 0) chips.push(`FIRE SALE ${Math.ceil(s.fireSaleT)}s`);
    if (s.powerOn) chips.push('POWER ON');
    this.codStatus.setText(chips.join('   '));
    // floating power-up pickups
    this.syncPowerups();
  }

  /**
   * B7 — teddy-bear relocate telegraph. Fires when the Mystery Box teleports:
   * a distinct whoosh + a fading "☒ BOX LEFT" ghost that lifts and dissolves at
   * the OLD spot, so the disappearance reads as an event, not a silent surprise.
   */
  private spawnBoxMovedTell(x: number, y: number): void {
    this.sfx('whoosh', 0.6, 0.7); // low, packing-up whoosh — distinct from a spin
    const ghost = this.add.star(x, y, 4, 6, 15, 0xffcf4e, 0.9).setDepth(DEPTH_HUD - 2);
    const tag = this.add
      .text(x, y - 30, '☒ BOX LEFT', { fontFamily: DISPLAY, fontSize: '13px', color: '#ffcf4e', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setDepth(DEPTH_HUD - 2);
    this.tweens.add({
      targets: [ghost, tag],
      alpha: 0,
      y: '-=26',
      duration: 1400,
      ease: 'Cubic.easeOut',
      onComplete: () => { ghost.destroy(); tag.destroy(); },
    });
    this.tweens.add({ targets: ghost, scale: 1.6, duration: 1400, ease: 'Cubic.easeOut' });
  }

  private syncPowerups(): void {
    const seen = new Set<number>();
    const t = this.state.time;
    for (const pu of this.state.powerups) {
      seen.add(pu.id);
      const style = PU_STYLE[pu.kind] ?? { c: 0xffffff, s: '?' };
      const puColor = powerupColor(pu.kind, style.c, this.settings.colorblind); // colour-blind-safe remap
      let node = this.powerupNodes.get(pu.id);
      if (!node) {
        const g = this.add.star(pu.x, pu.y, 5, 7, 16, puColor, 0.95).setDepth(1);
        const tx = this.add
          .text(pu.x, pu.y, style.s, { fontFamily: DISPLAY, fontSize: '10px', color: '#101010', fontStyle: 'bold' })
          .setOrigin(0.5).setDepth(2);
        node = { g, t: tx };
        this.powerupNodes.set(pu.id, node);
      }
      const bob = Math.sin(t * 4 + pu.id) * 4;
      node.g.setPosition(pu.x, pu.y + bob).setRotation(t * 2).setScale(1 + 0.15 * Math.sin(t * 6));
      node.t.setPosition(pu.x, pu.y + bob);
    }
    for (const [id, n] of this.powerupNodes) {
      if (!seen.has(id)) {
        n.g.destroy();
        n.t.destroy();
        this.powerupNodes.delete(id);
      }
    }
  }

  /** Run score = wave reached ×100 + total kills. (Reaching a new wave is the main driver; kills break ties.) */
  private runScore(): number {
    return this.state.wave.index * 100 + this.state.totalKills;
  }

  /** The player this client controls (host/solo = 0, guest = its slot). */
  private local(): PlayerState {
    return this.state.players[this.localIndex] ?? this.state.players[0];
  }

  /**
   * #45 the share card: one frame of the world with the HUD camera off, then the card
   * (canvas → PNG) is ready before anyone taps SHARE (Web Share needs the tap's gesture).
   */
  private shareCard: { blob: Blob; b64: string } | null = null;
  private prepareShareCard(info: import('./sharecard').CardInfo): Promise<{ blob: Blob; b64: string } | null> {
    this.shareCard = null;
    return new Promise((resolve) => {
      const r = this.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer | Phaser.Renderer.Canvas.CanvasRenderer;
      const ui = this.uiCam;
      ui?.setVisible(false);
      r.snapshot((img) => {
        ui?.setVisible(true);
        try {
          const c = drawCard(img as HTMLImageElement, info);
          c.toBlob((blob) => {
            this.shareCard = blob ? { blob, b64: canvasBase64(c) } : null;
            if (new URLSearchParams(window.location.search).has('diag')) (window as unknown as { __card?: string }).__card = c.toDataURL('image/png');
            resolve(this.shareCard);
          }, 'image/png');
        } catch {
          resolve(null);
        }
      });
    });
  }

  /**
   * #45 save the solo run: at every wave start (`force` = now — the app is going to
   * the background or the player is quitting). Seeded / daily runs never save.
   */
  private autosave(force: boolean): void {
    if (this.role !== 'solo' || this.seed || this.bench || !this.state || this.state.gameOver) return;
    const w = this.state.wave.index;
    if (!force && (w === this.savedWave || this.state.wave.phase !== 'active')) return;
    this.savedWave = w;
    saveRun({
      map: this.mapId,
      mode: this.state.mode,
      difficulty: this.state.difficulty ?? 'normal',
      loadout: this.loadoutId,
      wave: w,
      elapsed: Math.round((this.time.now - this.runStartMs) / 1000),
      chainBest: this.chain.best,
      tracker: this.tracker.save(),
      state: this.state,
    });
  }

  /** #45 grit shaken loose as a door rolls up: soft grey puffs along its frame. */
  private doorDust(d: { x: number; y: number; w: number; h: number }): void {
    for (let i = 0; i < 10; i++) {
      const x = d.x + Math.random() * d.w;
      const y = d.y + Math.random() * d.h;
      const puff = this.add.image(x, y, 'light_glow').setTint(0xa49c90).setAlpha(0).setDepth(DEPTH_DARK - 0.4).setDisplaySize(20, 20);
      this.tweens.add({ targets: puff, alpha: 0.32, duration: 160 + Math.random() * 120, yoyo: true, hold: 220, onComplete: () => puff.destroy() });
      this.tweens.add({ targets: puff, displayWidth: 64 + Math.random() * 30, displayHeight: 64 + Math.random() * 30, x: x + (Math.random() - 0.5) * 50, y: y + (Math.random() - 0.5) * 50, duration: 900 });
    }
  }

  /** #45 fully dead in co-op → the slot whose eyes we borrow (-1 = our own). */
  private spectating(): number {
    if (this.role === 'solo' || !this.state) return -1;
    this.watchIdx = watchTarget(this.state.players, this.localIndex, this.watchIdx);
    return this.watchIdx;
  }

  /** #45 switch to the next / previous living teammate. */
  private cycleWatch(dir: 1 | -1): void {
    const cur = this.spectating();
    if (cur < 0) return;
    const nx = nextWatch(this.state.players, this.localIndex, cur, dir);
    if (nx !== cur) haptic('light');
    this.watchIdx = nx;
  }

  /** #45 "WATCHING <name>" while spectating. */
  private drawWatchHud(watch: number): void {
    if (!this.watchText) {
      this.watchText = this.pin(
        this.add
          .text(480, 92, '', { fontFamily: DISPLAY, fontSize: '15px', color: '#e8eef6', fontStyle: 'bold', backgroundColor: '#0a0c12b0', padding: { x: 10, y: 4 } })
          .setOrigin(0.5, 0)
          .setLetterSpacing(1)
          .setScrollFactor(0)
          .setDepth(DEPTH_HUD),
        'tc',
      );
    }
    if (watch < 0 || this.state.gameOver) {
      this.watchText.setVisible(false);
      return;
    }
    const nm = (this.role === 'host' ? this.hostNet?.names[watch] : this.guestNet?.latest?.nm?.[watch]) || `SURVIVOR ${watch + 1}`;
    const how = this.touch.active ? 'TAP TO SWITCH' : this.pad.connected ? 'L1 / R1 TO SWITCH' : 'Q / E TO SWITCH';
    const others = this.state.players.filter((p, i) => i !== this.localIndex && p.alive && !p.away).length;
    this.watchText.setText(others > 1 ? `WATCHING ${nm.toUpperCase()}  ·  ${how}` : `WATCHING ${nm.toUpperCase()}`).setVisible(true);
  }

  /** Guest: advance the locally-predicted own player so movement/aim feels instant. */
  private predictLocal(input: PlayerInput, dt: number): void {
    const auth = this.state.players[this.localIndex];
    if (!auth || !isUp(auth)) {
      this.predicted = undefined; // downed/dead → render authoritative
      return;
    }
    if (!this.predicted) this.predicted = structuredClone(auth);
    const p = this.predicted;
    updateDash(p, input, dt);
    updateMovement(p, input, mapSolids(this.state), dt);
    updateAim(p, input);
  }

  /** Guest: pull the prediction back toward the host's authoritative state (error correction). */
  private reconcilePrediction(): void {
    const auth = this.state.players[this.localIndex];
    if (!auth || !this.predicted || !isUp(auth)) {
      this.predicted = undefined;
      return;
    }
    const p = this.predicted;
    p.pos.x += (auth.pos.x - p.pos.x) * 0.25; // smooth correction, not a snap
    p.pos.y += (auth.pos.y - p.pos.y) * 0.25;
    // combat/inventory are host-authoritative; only position + aim stay local
    p.hp = auth.hp;
    p.weapon = auth.weapon;
    p.owned = auth.owned;
    p.ammo = auth.ammo;
    p.spin = auth.spin;
    p.meleeSwing = auth.meleeSwing;
    p.fireCooldown = auth.fireCooldown;
    p.mag = auth.mag;
    p.reload = auth.reload;
    p.reloadW = auth.reloadW;
    p.sinceFire = auth.sinceFire;
    p.downed = auth.downed;
    p.alive = auth.alive;
  }

  update(_time: number, deltaMs: number): void {
    if (this.bootFrames < 121 && ++this.bootFrames % 60 === 1) bootMark(`frame ${this.bootFrames}`);
    if (this.resumePause) {
      this.resumePause = false;
      this.setPaused(true); // #45 a continued run waits for the player's tap
    }
    const dt = deltaMs / 1000;
    // modal screens hide + disarm the touch controls; the touch pause button shows in play
    const modal = this.paused || !!this.state.perkDraft || this.state.gameOver;
    this.touch.setSuppressed(modal);
    this.pauseBtn?.setVisible(this.touch.active && !this.state.gameOver && !this.paused);
    // Solo pause freezes the world (no sim step, no input). Co-op never freezes the room:
    // the pause menu is an overlay while the shared world keeps running.
    if (this.paused && this.role === 'solo') return;
    // pointer-over-UI (screen space) — suppresses firing while shopping/drafting
    const ptr = this.input.activePointer;
    this.pointerOverUI = this.uiClaimsAt(ptr.x, ptr.y);
    const input = this.inputCollector.sample();
    this.lastInput = input;
    // A10: overlay virtual-stick + button state onto the sampled input (no-op on
    // desktop). Right stick: held = auto-target, dragged = aim (+assist) — see touch.ts.
    this.frameSolids = null;
    this.impactSfxCd -= dt;
    const me = this.local();
    this.touch.setContext({
      use: this.touchUse,
      zedReady: this.state.zedCharge >= 1 && !(this.state.zedTime > 0),
      coop: this.role !== 'solo',
      throws: isUp(me) ? me.throws ?? 0 : 0,
      throwKey: `thr_${me.throwKind ?? 'frag'}`,
    });
    this.touch.apply(input, this.local().pos);
    const pad = this.pad.poll();
    this.applyPad(pad, input, dt);
    const tgt = this.touch.target;
    this.hitMarkT = Math.max(0, this.hitMarkT - dt);
    const hit = this.hitMarkT > 0;
    if (this.reticle) {
      this.reticle.setVisible(!!tgt);
      if (tgt) {
        this.reticle
          .setPosition(tgt.x, tgt.y)
          .setScale(hit ? 1.25 : 1 + 0.08 * Math.sin(this.time.now / 90))
          .setStrokeStyle(hit ? 3 : 2, hit ? 0xffffff : 0xff6a5a, hit ? 1 : 0.9);
      }
    }
    this.updateCrosshair(hit);
    this.updateFps(dt);
    if (this.bench) this.benchTick(input, deltaMs);
    else this.perfSample(deltaMs);
    // don't fire the weapon when clicking a shop button or picking a perk
    if (this.pointerOverUI) {
      input.fire = false;
      input.dash = false;
    }
    const lp = this.local();
    this.prevPlayerPos = { x: lp.pos.x, y: lp.pos.y };
    this.prevLocalFireCd = lp.fireCooldown;

    let alpha = 1;
    if (this.role === 'guest') {
      // Guests send intent and render the host's snapshots, but PREDICT their own
      // player locally so their movement/aim feels instant despite round-trip lag.
      // B10: stamp the input with the tick of the snapshot the guest is currently
      // viewing. The host uses currentTick - viewTick to rewind enemies to where
      // this guest SAW them when it fired (favor-the-shooter). Host/solo leave
      // viewTick 0 → no rewind, so their shots keep the exact live-world path.
      input.viewTick = this.guestNet!.latest ? Math.round(this.guestNet!.latest.t / SIM_DT) : 0;
      this.guestNet!.sendInput(input);
      if (this.guestNet!.latest) {
        applySnapshot(this.state, this.guestNet!.latest);
        this.reconcilePrediction();
      }
      this.predictLocal(input, dt * GAME_SPEED);
    } else {
      if (this.role === 'host') this.hostNet!.inputs[this.localIndex] = input;
      const inputs = this.role === 'host' ? this.hostNet!.inputs : [input];
      // Seeded run threads this.simRng; a normal run passes undefined so stepSim's
      // default (Math.random) kicks in — normal play is unchanged.
      // one-shots (buy / dash / switch / reload…) reach the sim exactly once: carried over a
      // frame that runs no step, cleared after the first step that consumes them
      mergeEdges(input, this.edgeCarry);
      let steps = 0;
      alpha = this.loop.tick(dt * GAME_SPEED * this.timeFx(dt), () => {
        stepSim(this.state, inputs, SIM_DT, this.simRng);
        steps++;
        for (const inp of inputs) if (inp) clearEdges(inp);
      });
      this.edgeCarry = steps === 0 ? input : null;
      if (this.role === 'host') {
        this.bcastAccum += dt;
        if (this.bcastAccum >= 1 / 30) {
          this.bcastAccum = 0;
          const snap = snapshot(this.state);
          snap.nm = this.hostNet!.names; // #35 name tags
          snap.cid = this.hostNet!.ids; // #45 the roster a new host would hand slots back by
          snap.ep = this.hostNet!.epoch;
          snap.hs = this.hostNet!.self;
          this.hostNet!.broadcast(snap);
        }
      }
    }

    // muzzle/recoil/sound off the LOCAL player firing (cooldown jumped up this frame)
    const now = this.local();
    if (now.fireCooldown > this.prevLocalFireCd + 0.001 && WEAPONS[now.weapon].kind !== 'melee') {
      const wdef = WEAPONS[now.weapon];
      const kick = wdef.recoil ?? 1; // per-weapon heft (data-driven): shotgun/RPG punch, SMG barely nudges
      const dmgFeel = GameScene.dmgFeel(wdef.damage); // damage-scaled magnitudes (flash/shake/light)
      // camera kick + weapon-sprite pushback both ride the per-weapon recoil (kickCamera
      // won't let a light shot weaken a heavier shake already running).
      this.kickCamera(38 + kick * 14, Math.min(0.004, 0.0007 * kick * dmgFeel));
      const fx = now.pos.x + Math.cos(now.aimAngle) * 30; // (the floor under the muzzle: what its light falls on)
      const fy = now.pos.y + Math.sin(now.aimAngle) * 30;
      const tip = this.muzzleOf(this.localIndex); // #53 the 3D gun's real muzzle (null with the flat sprites)
      const mx = tip?.x ?? fx;
      const my = tip?.y ?? fy;
      if (wdef.kind !== 'melee' && now.weapon !== 'raygun' && now.weapon !== 'wunderwaffe' && now.weapon !== 'rpg') this.ejectCasing(now.pos.x, now.pos.y, now.aimAngle);
      const flash = this.add.image(mx, my, 'muzzle').setRotation(tip?.ang ?? now.aimAngle).setAlpha(0.95);
      if (tip) flash.setDepth(DEPTH_CHARS3D + 0.01); // in front of the gun that fired it
      const mtint = MUZZLE_TINT[now.weapon];
      if (mtint !== undefined) flash.setTint(mtint);
      this.setSpriteHeight(flash, 16 + 11 * dmgFeel); // bigger guns flash bigger
      this.time.delayedCall(45, () => flash.destroy());
      this.recoil = 5 * kick; // sprite shoved back along aim, decays fast in renderState
      this.gunKick.set(this.localIndex, gunKickOf(kick)); // #55 the 3D gun kicks too
      this.lowMagTick(now);
      this.lightPulses.push({ x: fx, y: fy, life: 0.09, max: 0.09, size: 110 + 60 * dmgFeel, tint: mtint, fx: mx, fy: my });
      this.playGun(now.weapon);
      this.muzzleSmoke(mx, my, now.aimAngle, kick);
      haptic(FIRE_HAPTIC[now.weapon] ?? (kick >= 2 ? 'medium' : 'tick')); // each gun has its own kick in the hand
    }
    this.reloadAudio(input.fire, dt);
    // headshots (host log → every client): cue each new one once
    this.critPopT = Math.max(0, this.critPopT - dt);
    for (const c of this.state.crits) {
      if (c.id > this.lastCritId) {
        this.lastCritId = c.id;
        this.onCrit(c);
      }
    }
    this.updateAudio(dt);
    this.specialEvents(); // #35
    this.tracker.observe(this.state, this.localIndex);
    this.autosave(false); // #45 every wave start
    if (!this.state.gameOver && !this.bench && (this.progT += dt) >= 1) {
      this.progT = 0;
      this.liveProgress();
    }
    if (!this.state.gameOver) this.progressUi.update(); // (the end screen lists them instead)
    this.voices.update(this.state, dt);
    // #45 back from the background: a host gone longer than the guests' patience checks
    // whether one of them took the room over, and if so joins it
    if (this.hiddenAt && document.visibilityState === 'visible') {
      const away = Date.now() - this.hiddenAt;
      this.hiddenAt = 0;
      if (this.role === 'host' && away > 4500) void this.rejoinAfterHandover();
    }
    if (this.role === 'host') this.syncRoster();
    if (this.role === 'guest') this.guestLink();
    this.gameFeelEvents(dt);
    this.updateTips(dt);
    this.renderState(this.role === 'guest' ? 1 : alpha, dt);
  }

  /**
   * B9 — queue a contextual tip the FIRST time its situation is relevant, then never
   * again (persisted once-ever). Reads existing sim state only — no sim/netcode touch.
   * The in-memory `tipsSeen` mirror gates re-fires without a per-frame localStorage read;
   * markTipSeen persists so the flag survives runs/sessions.
   */
  private maybeTip(id: TipId): void {
    if (this.tipsSeen.has(id)) return;
    this.tipsSeen.add(id);
    markTipSeen(id);
    enqueueTip(this.tipQueue, id, tipText(id, this.touch.active));
  }

  /** B9 — detect first-time onboarding situations, drive the tip queue, render the toast. */
  private updateTips(dt: number): void {
    const s = this.state;
    if (!s.gameOver) {
      const lp = this.local();
      // near a pay-door (only when up — a downed player can't buy)
      if (isUp(lp) && this.nearestPayDoor(lp)) this.maybeTip('paydoor');
      // any power-up on the ground
      if (s.powerups.length > 0) this.maybeTip('powerup');
      // near a buyable → the tip for that specific kind
      const near = isUp(lp) ? nearestBuyable(s, lp) : null;
      if (near) {
        if (near.kind === 'mysterybox') this.maybeTip('mysterybox');
        else if (near.kind === 'packapunch') this.maybeTip('packapunch');
        else if (near.kind === 'wallbuy') this.maybeTip('wallbuy');
        else if (near.kind === 'power') this.maybeTip('power');
        else if (near.kind === 'perkmachine') this.maybeTip('machine');
      }
      // perk draft is open
      if (s.perkDraft) this.maybeTip('perkdraft');
      // local player just went down
      if (lp.downed) this.maybeTip('downed');
      // a boss is on the field
      if (s.enemies.some((e) => e.boss)) this.maybeTip('boss');
      // a hellhound special round
      if (s.dogRound) this.maybeTip('doground');
      // the shared Zed-Time meter is full and ready
      if (s.zedCharge >= 1) this.maybeTip('zedtime');
      // #35: a horde to throw at, and frags in the pocket
      if (s.wave.phase === 'active' && s.enemies.length >= 6 && (lp.throws ?? 0) > 0) this.maybeTip('throwable');
      if (s.quest && s.quest.step === 'parts') this.maybeTip('quest');
    }
    // advance the queue (age the current tip, promote the next) and render it — but hold it
    // while a big banner / boss card owns the top of the screen (they used to stack up)
    if (this.time.now < this.bannerUntil || this.shopRoot.visible || s.gameOver) {
      this.tipText.setVisible(false); // (the shop panel covers the tip's spot too)
      return;
    }
    tickTipQueue(this.tipQueue, dt);
    // the perk draft fills the top half: its tip moves to the bottom edge instead of over the title
    this.tipText.setY(place(this.lay, s.perkDraft ? 'bc' : 'tc', 480, s.perkDraft ? 506 : 148).y);
    const cur = this.tipQueue.current;
    if (cur) {
      // fade out over the last 0.6 s so dismissal reads as intentional, not a pop
      const fade = Math.min(1, cur.life / 0.6);
      this.tipText.setText(cur.text).setVisible(true).setAlpha(fade);
    } else {
      this.tipText.setVisible(false);
    }
  }

  /**
   * B5 — fire a one-shot mood stinger, deduped by a shared cooldown so a burst of
   * transitions (e.g. two bosses at once) can't stack stingers into a wall of noise.
   * Guarded by `cache.audio.exists` via sfx(); never plays before the audio loads.
   */
  private stinger(key: (typeof SOUNDS)[number], volume: number, rate = 1): void {
    if (this.stingerCd > 0) return;
    this.sfx(key, volume, rate);
    this.stingerCd = 1.6; // s until another mood stinger may play
  }

  /**
   * B5 — client-side dynamic soundtrack. Reads the already-serialized AI-Director
   * `state.intensity` (0..1) locally and drives the persistent `music_tension`
   * layer's volume (silent when calm → up to a capped max at peak), smoothly
   * lerped each frame so nothing jumps. The base bed swells slightly at the top
   * end. Ducks the tension layer under the near-death heartbeat so the two don't
   * pile up. Pure math lives in ./music (unit-tested); this only applies it.
   */
  private updateDynamicMusic(dt: number): void {
    if (!this.tensionMusic) this.tensionMusic = this.sound.get('music_tension') ?? undefined;
    const intensity = Math.max(0, Math.min(1, this.state.intensity ?? 0));
    let tensionTarget = tensionVolume(intensity);
    if (this.heartbeat) tensionTarget *= 0.6; // duck under the heartbeat when near death
    const duck = 1 - 0.5 * (this.eng?.muffle ?? 0); // #33: blasts / near-death pull the music back
    tensionTarget *= duck;
    const bedTarget = bedVolume(intensity) * duck;
    // Frame-rate-independent ease toward the targets (~0.7 s settle — musical, no pops).
    this.tensionVol = lerpTo(this.tensionVol, tensionTarget, dt, 0.7);
    this.bedVol = lerpTo(this.bedVol, bedTarget, dt, 0.7);
    const tension = this.tensionMusic as (Phaser.Sound.BaseSound & { setVolume?: (v: number) => void }) | undefined;
    const mus = this.settings.volMusic; // #35 music slider
    if (tension && tension.isPlaying && tension.setVolume) tension.setVolume(this.tensionVol * mus);
    const bed = this.sound.get('music') as (Phaser.Sound.BaseSound & { setVolume?: (v: number) => void }) | null;
    if (bed && bed.isPlaying && bed.setVolume) bed.setVolume(this.bedVol * mus);
  }

  /**
   * #33 — per-frame audio: the listener rides the local player, walls/closed doors
   * occlude, the room picks the reverb, low HP (or being downed) muffles the mix,
   * and the building's room tone + distant noises tick along.
   */
  private updateAudio(dt: number): void {
    const lp = this.local();
    const w = this.spectating(); // #45 a spectator hears from the watched teammate
    const src = w >= 0 ? this.state.players[w] : this.role === 'guest' && this.predicted ? this.predicted : lp;
    this.earPos.x = src.pos.x;
    this.earPos.y = src.pos.y;
    if (!this.eng) return;
    this.audioSolids = this.tallWalls.slice();
    for (const d of this.state.doors) if (!d.open) this.audioSolids.push(d);
    this.eng.setListener(src.pos.x, src.pos.y);
    this.eng.setMuffle(lp.downed ? 0.7 : isUp(lp) && !this.state.gameOver ? lowHpMuffle(lp.hp, effectiveMaxHp(this.state)) : 0);
    this.eng.update(dt);
    this.barkCd = Math.max(0, this.barkCd - dt);
    const cap = this.scape?.ambience(dt, src.pos.x, src.pos.y, this.state.powerOn, false);
    if (cap) this.caption(cap);
  }

  /** Sound + feedback triggers derived from sim-state transitions (local player). */
  private gameFeelEvents(dt: number): void {
    const p = this.local();

    // took damage → bright red screen flash + shake + grunt (clear "I'm hit" feedback)
    this.hurtPopCd -= dt;
    if (p.hp < this.prevHp - 0.01) {
      const lost = this.prevHp - p.hp;
      this.hurtFx = Math.min(1, this.hurtFx + lost * 0.05);
      // a real hit pops clearly — but at most ~3 times a second, so a horde clawing at
      // you reads as a building red edge, never a strobe
      if (lost > 1 && this.hurtPopCd <= 0) {
        this.hurtFx = Math.max(this.hurtFx, 0.6);
        this.hurtPopCd = 0.34;
      }
      // #33: mark where it came from (the nearest enemy that could have done it)
      if (lost > 0.5) {
        let src: { x: number; y: number } | undefined;
        let sd = 700 * 700;
        for (const e of this.state.enemies) {
          const k = (e.pos.x - p.pos.x) ** 2 + (e.pos.y - p.pos.y) ** 2;
          if (k < sd) (sd = k), (src = e.pos);
        }
        if (src) this.addDmgArrow(Math.atan2(src.y - p.pos.y, src.x - p.pos.x));
      }
      if (lost > 2) {
        this.shakeCam(110, 0.005);
        this.sfx('hurt', 0.55);
        this.caption('[hurt]');
        haptic(lost >= 20 ? 'heavy' : 'medium');
      }
    }
    this.prevHp = p.hp;
    this.hurtFx = Math.max(0, this.hurtFx - dt * 1.4);
    // the shown level EASES toward the target (~0.1 s rise): a hit reads as a red pulse
    // swelling at the edges, never a hard flash
    this.hurtShown += (this.hurtFx - this.hurtShown) * smoothK(dt, this.hurtFx > this.hurtShown ? 0.07 : 0.2);
    // Red edge vignette, scaled by the flash setting (0 = none — photosensitivity).
    this.hurtOverlay.setAlpha(scaledFlash(this.hurtShown * 0.6, this.settings));

    // #33: multi-kill chains (the sim credits each kill to its shooter)
    const kills = p.stats?.kills ?? 0;
    if (kills > this.prevKills) {
      const n = this.chain.add(kills - this.prevKills, this.state.time);
      if (n >= 2) this.showChain(n);
      if (n >= 5) this.voices.chain(this.state, n);
    }
    this.prevKills = kills;
    if (this.chainText && this.time.now > this.chainHideAt && this.chainText.alpha > 0) {
      this.chainText.setAlpha(Math.max(0, this.chainText.alpha - dt * 3));
      if (this.chainText.alpha <= 0) this.chainTierShown = 0;
    }
    this.drawDmgArrows(dt);

    // A9: Zed-Time — cool-blue slow-mo vignette + a one-shot pop on activation.
    const zedActive = this.state.zedTime > 0;
    if (zedActive && !this.prevZedActive) {
      // Full-screen activation flash, dimmed by the flash setting (skipped entirely at 0).
      const ff = scaledFlash(1, this.settings);
      if (ff > 0) this.cameras.main.flash(180, Math.round(30 * ff), Math.round(90 * ff), Math.round(200 * ff));
      this.sfx('whoosh', 0.6, 0.7); // deep, pitched-down time-dilation whoosh
      haptic('heavy');
      this.caption('[zed-time]');
      this.lightPulses.push({ x: p.pos.x, y: p.pos.y, life: 0.45, max: 0.45, size: 340 }); // radial shockwave
    }
    this.prevZedActive = zedActive;
    // Subtle breathing tint, also scaled by the flash setting (full-screen colour effect).
    const zedA = zedActive ? scaledFlash(0.13 + 0.05 * Math.sin(this.state.time * 8), this.settings) : 0;
    this.zedOverlay.setFillStyle(0x2b6bff, zedA);

    // heartbeat when near death
    const dying = p.hp > 0 && p.hp < 30 && !this.state.gameOver;
    // guard: low HP can hit before the deferred audio finishes loading (sound.add would throw and kill the loop)
    if (dying && !this.heartbeat && this.cache.audio.exists('heartbeat')) {
      this.heartbeat = this.sound.add('heartbeat', { loop: true, volume: 0.6 });
      this.heartbeat.play();
    } else if (!dying && this.heartbeat) {
      this.heartbeat.stop();
      this.heartbeat.destroy();
      this.heartbeat = undefined;
    }

    // wave transitions → banner
    const phase = this.state.wave.phase;
    if (phase !== this.prevWavePhase) {
      if (phase === 'active') {
        this.banner(`WAVE ${this.state.wave.index}`, '#c23b3b');
        haptic('light');
      } else {
        this.banner('WAVE CLEARED', '#7a9c6a');
        haptic('success');
        if (this.prevWavePhase === 'active' && !this.state.gameOver) this.onWaveCleared();
      }
      this.prevWavePhase = phase;
    }

    // B5 — mood stingers: shared cooldown ticks down so bursts can't spam.
    this.stingerCd = Math.max(0, this.stingerCd - dt);

    // boss spawn → caption + boss sting (rising edge on the live boss count)
    const bossCount = this.state.enemies.reduce((n, e) => (e.boss ? n + 1 : n), 0);
    if (bossCount > this.prevBossCount) {
      const b = this.state.enemies.find((e) => e.boss);
      this.caption(b ? `[${ZOMBIES[b.type].name.toUpperCase()} INCOMING]` : '[boss incoming]');
      if (b) this.bossIntro(b.id, ZOMBIES[b.type].name);
      this.stinger('sting_boss', 0.6); // dread hit under the boss bar reveal
      haptic('warn');
    }
    this.prevBossCount = bossCount;

    // hellhound round begins → a rising snarl-driven stinger (ties to the HELLHOUNDS notice)
    if (this.state.dogRound && !this.prevDogRound) {
      this.stinger('snarl', 0.7, 0.7); // pitched down = a rising, ominous swell distinct from a live snarl
    }
    this.prevDogRound = this.state.dogRound;

    // B5 — reactive soundtrack mix (client-side, from the serialized Director intensity)
    this.updateDynamicMusic(dt);

    // doors opening → creak + minimap update
    const open = this.state.doors.filter((d) => d.open).length;
    if (open > this.prevOpenDoors) {
      // the door that just swung (nearest open one to you) — heard where it is
      let dp: { x: number; y: number } | undefined;
      let dd = Infinity;
      for (const d of this.state.doors) {
        if (!d.open) continue;
        const c = { x: d.x + d.w / 2, y: d.y + d.h / 2 };
        const k = (c.x - p.pos.x) ** 2 + (c.y - p.pos.y) ** 2;
        if (k < dd) (dd = k), (dp = c);
      }
      this.sfx('door', 0.6, 1, 0.04, dp);
      this.sfx('creak', 0.5, 0.9 + Math.random() * 0.3, 0.04, dp);
      this.caption('[door opens]');
      this.minimapDirty = true;
    }
    this.prevOpenDoors = open;
    // #45 a door that just opened kicks up dust along its frame (the shutter rolls up in 3D)
    this.state.doors.forEach((d, i) => {
      if (this.doorWasShut[i] === true && d.open) this.doorDust(d);
      this.doorWasShut[i] = !d.open;
    });

    // the horde's voices: each type its own, positioned (soundscape); old mono growl as fallback
    if (this.scape) {
      const cap = this.scape.vocalize(dt, this.state.time, this.state.enemies, p.pos.x, p.pos.y);
      if (cap) this.caption(cap);
    }
    this.growlCd -= dt;
    if (!this.scape && this.growlCd <= 0 && this.state.enemies.length > 0) {
      const near = this.state.enemies.reduce((a, b) =>
        (a.pos.x - p.pos.x) ** 2 + (a.pos.y - p.pos.y) ** 2 <= (b.pos.x - p.pos.x) ** 2 + (b.pos.y - p.pos.y) ** 2 ? a : b,
      );
      const dist = Math.hypot(near.pos.x - p.pos.x, near.pos.y - p.pos.y);
      const vol = Math.max(0, 0.6 * (1 - dist / 700));
      if (vol > 0.05) {
        const runner = near.type === 'runner' || near.type === 'screamer';
        this.sfx(runner ? 'snarl' : 'growl', vol, 0.85 + Math.random() * 0.3);
        if (vol > 0.28) this.caption(near.type === 'hound' ? '[hellhound snarl]' : runner ? '[snarl]' : '[growl]');
      }
      this.growlCd = 1.3 + Math.random() * 3;
    }

    // sparse creepy atmosphere: a distant baby wail, knocking or a groan
    this.ambientCd -= dt;
    if (this.ambientCd <= 0 && !this.state.gameOver) {
      const pick = Math.random();
      // somewhere else in the building: off to one side, often behind a wall
      const a = Math.random() * Math.PI * 2;
      const far = { x: p.pos.x + Math.cos(a) * (420 + Math.random() * 380), y: p.pos.y + Math.sin(a) * (420 + Math.random() * 380) };
      if (pick < 0.4) { this.sfx('creak', 0.55, 0.8 + Math.random() * 0.4, 0.04, far, 'world', 1.6); this.caption('[creak]'); }
      else if (pick < 0.72) { this.sfx('knock', 0.65, 0.9 + Math.random() * 0.2, 0.04, far, 'world', 1.6); this.caption('[door knock]'); }
      else { this.sfx('baby', 0.42, 0.92 + Math.random() * 0.16, 0.04, far, 'world', 1.8); this.caption('[baby crying]'); }
      this.ambientCd = 11 + Math.random() * 17;
    }

    // melee swing / dash start → whoosh
    if (p.meleeSwing > this.prevMeleeSwing + 0.05) this.sfx('whoosh', 0.45);
    this.prevMeleeSwing = p.meleeSwing;
    if (p.dash.timeLeft > this.prevDashLeft + 0.05) {
      this.sfx('whoosh', 0.3, 1.4);
      haptic('light');
    }
    this.prevDashLeft = p.dash.timeLeft;

    // fresh hits → armored bodies SPARK (bullets ping off), everything else bleeds.
    // Spray/impact heft ride the LOCAL weapon's damage so a big gun reads as a big hit.
    const dmgFeel = GameScene.dmgFeel(WEAPONS[p.weapon].damage);
    let squelched = false;
    let hitKick = 0; // strongest per-hit camera kick this frame (max, not sum → no pile-up)
    for (const e of this.state.enemies) {
      if (e.hitFlash > 0.065) {
        this.hitMarkT = 0.14; // confirmed hit → the reticle/crosshair flashes
        // Impact punch (hit-stop, RENDER-ONLY): a brief squash-and-stretch on the struck
        // body + a tiny camera kick. The sim tick is never paused/scaled, so co-op stays
        // deterministic — this only tweens the Phaser sprite's scale.
        const img = this.enemySprites.get(e.id);
        if (img && img.visible) {
          const base = charFrameSize(e.type, ZOMBIES[e.type].radius) / img.frame.height;
          this.tweens.killTweensOf(img); // restart cleanly on rapid re-hits (no scale drift)
          img.setScale(base);
          this.tweens.add({ targets: img, scale: base * 1.18, duration: 34, yoyo: true, ease: 'Quad.easeOut' });
        }
        hitKick = Math.max(hitKick, Math.min(0.0022, 0.0011 * dmgFeel));
        // the shot came from the nearest standing survivor: blood + stagger go AWAY from them
        let shooter: PlayerState | undefined;
        let sd = Infinity;
        for (const q of this.state.players) {
          if (!isUp(q)) continue;
          const k = (q.pos.x - e.pos.x) ** 2 + (q.pos.y - e.pos.y) ** 2;
          if (k < sd) (sd = k), (shooter = q);
        }
        const dir = shooter ? Math.atan2(e.pos.y - shooter.pos.y, e.pos.x - shooter.pos.x) : Math.atan2(e.vel.y, e.vel.x) + Math.PI;
        // #33 stagger: the body rocks back along the shot (heavier bodies, bosses budge less)
        {
          const push = Math.min(16, (5 + 6 * dmgFeel) * (13 / ZOMBIES[e.type].radius)) * (e.boss ? 0.25 : e.type === 'armored' ? 0.4 : 1);
          const st = this.stagger.get(e.id) ?? { x: 0, y: 0, r: 0 };
          st.x += Math.cos(dir) * push;
          st.y += Math.sin(dir) * push;
          const m = Math.hypot(st.x, st.y);
          if (m > 18) (st.x *= 18 / m), (st.y *= 18 / m);
          st.r = (Math.random() < 0.5 ? -1 : 1) * 0.2 * Math.min(1, push / 10);
          this.stagger.set(e.id, st);
        }
        if (this.local().weapon && WEAPONS[this.local().weapon].kind === 'melee' && shooter === this.local()) haptic('medium');
        const hy = e.pos.y - Math.min(this.shotLift, this.liftOf(e.type, ZOMBIES[e.type].radius, HIT_TOP)); // #53 where the round met the 3D body
        if (e.type === 'armored') {
          // metallic sparks — a clear "guns barely work, melee it" cue
          for (let i = 0; i < 5; i++) {
            const a = dir + (Math.random() - 0.5) * 2.2;
            const dist = 14 + Math.random() * 30;
            const spark = this.getCircle(e.pos.x, hy, 1 + Math.random() * 1.6, Math.random() < 0.5 ? 0xffe27a : 0xfff2c0, 1, hy !== e.pos.y ? DEPTH_CHARS3D + 0.01 : 3);
            this.tweens.add({ targets: spark, x: e.pos.x + Math.cos(a) * dist, y: hy + Math.sin(a) * dist, alpha: 0, duration: 120 + Math.random() * 90, onComplete: () => this.freeCircle(spark) });
          }
          continue;
        }
        if (!squelched) {
          this.sfx('squelch', 0.5, 0.9 + Math.random() * 0.3, 0.04, e.pos, 'impact');
          squelched = true;
        }
        const drops = Math.min(11, Math.round(6 * dmgFeel)); // bigger guns → bigger spray (capped for perf)
        // #33: a lasting splatter on the floor behind it, and on the wall if one is close behind
        if (Math.random() < 0.55) this.bloodSplat(e.pos.x + Math.cos(dir) * 16, e.pos.y + Math.sin(dir) * 16, dir, 34 + 22 * dmgFeel);
        if (Math.random() < 0.5) this.wallSplat(e.pos.x, e.pos.y, dir, dmgFeel);
        for (let i = 0; i < drops; i++) {
          const a = dir + (Math.random() - 0.5) * 1.1; // a cone out the far side, not a ring
          const dist = (24 + Math.random() * 52) * (0.85 + 0.35 * dmgFeel);
          const drop = this.getCircle(e.pos.x, hy, 1.6 + Math.random() * 2.4, 0x8a1414, 0.92, 1);
          this.tweens.add({
            targets: drop,
            x: e.pos.x + Math.cos(a) * dist,
            y: hy === e.pos.y ? e.pos.y + Math.sin(a) * dist : { value: e.pos.y + Math.sin(a) * dist, ease: 'Quad.easeIn' }, // (#53 off the torso, down onto the floor)
            alpha: 0,
            duration: 220 + Math.random() * 160,
            onComplete: () => this.freeCircle(drop), // recycle
          });
        }
        // a lingering droplet stains the floor
        if (Math.random() < 0.5) this.stainFloor(e.pos.x + (Math.random() - 0.5) * 30, e.pos.y + (Math.random() - 0.5) * 30, 3);
      }
    }
    if (hitKick > 0) this.kickCamera(46, hitKick); // one tiny kick per frame, hardest hit wins

    this.updateCaptions(dt); // age + fade the accessibility caption stack
  }

  /** A small permanent-ish blood stain on the floor (capped pool). */
  private stainFloor(x: number, y: number, r: number): void {
    const s = this.add.circle(x, y, r, 0x5a0e10, 0.7).setDepth(DEPTH_BLOOD);
    this.bloodDecals.push(s as unknown as Phaser.GameObjects.Image);
    if (this.bloodDecals.length > 160) this.bloodDecals.shift()!.destroy();
  }

  /** #33: a "you were hit from there" marker around the player (merges with one already pointing that way). */
  private addDmgArrow(a: number): void {
    for (const d of this.dmgArrows) {
      let diff = Math.abs(d.a - a) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < 0.45) {
        d.a = a;
        d.life = 1;
        return;
      }
    }
    if (this.dmgArrows.length >= 4) this.dmgArrows.shift();
    this.dmgArrows.push({ a, life: 1 });
  }

  private drawDmgArrows(dt: number): void {
    const g = this.dmgArrowG;
    g.clear();
    if (!this.dmgArrows.length) return;
    const cam = this.cameras.main;
    const lp = this.role === 'guest' && this.predicted ? this.predicted : this.local();
    const sx = ((lp.pos.x - cam.worldView.x) * cam.zoom) / RES;
    const sy = ((lp.pos.y - cam.worldView.y) * cam.zoom) / RES;
    const R = 62;
    for (const d of this.dmgArrows) {
      d.life -= dt / 1.1;
      if (d.life <= 0) continue;
      const al = Math.min(1, d.life * 1.6) * 0.85;
      g.lineStyle(5, 0xff3b30, al);
      g.beginPath();
      g.arc(sx, sy, R, d.a - 0.38, d.a + 0.38, false);
      g.strokePath();
      // a chevron pointing out toward the attacker
      const tx = sx + Math.cos(d.a) * (R + 14);
      const ty = sy + Math.sin(d.a) * (R + 14);
      const bx = sx + Math.cos(d.a) * (R + 4);
      const by = sy + Math.sin(d.a) * (R + 4);
      const px = -Math.sin(d.a) * 8;
      const py = Math.cos(d.a) * 8;
      g.fillStyle(0xff3b30, al);
      g.fillTriangle(tx, ty, bx + px, by + py, bx - px, by - py);
    }
    this.dmgArrows = this.dmgArrows.filter((d) => d.life > 0);
  }

  /** #33: the spent mag drops out of the gun and stays on the floor a while. */
  private dropMag(x: number, y: number, aim: number): void {
    const side = aim - Math.PI / 2 + (Math.random() - 0.5) * 0.5;
    const lift = this.liftOf('player', PLAYER_RADIUS, SHOT_H * 0.85); // #53 dropped from the 3D gun, it falls to the floor
    const gx = x + Math.cos(aim) * 8;
    const gy = y + Math.sin(aim) * 8;
    const m = this.add.rectangle(gx, gy - lift, 9, 4, 0x2b2d30).setStrokeStyle(1, 0x5a5d62, 0.9).setRotation(aim).setDepth(DEPTH_FLOOR + 0.8);
    this.tweens.add({ targets: m, x: gx + Math.cos(side) * 16, y: { value: gy + Math.sin(side) * 16, ease: lift ? 'Quad.easeIn' : 'Quad.easeOut', duration: lift ? 300 : 240 }, rotation: aim + 2 + Math.random() * 2, duration: 240, ease: 'Quad.easeOut' });
    this.tweens.add({ targets: m, alpha: 0, delay: 4000, duration: 1200, onComplete: () => m.destroy() });
  }

  /** #33: a callout for a chain of quick kills — one label that upgrades in place. */
  private showChain(n: number): void {
    const label = chainLabel(n);
    if (!label) return;
    if (!this.chainText) {
      this.chainText = this.add
        .text(480, 352, '', { fontFamily: DISPLAY, fontSize: '30px', color: '#ffcf7a', fontStyle: 'bold', stroke: '#000000', strokeThickness: 5 })
        .setLetterSpacing(6)
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH_HUD)
        .setAlpha(0);
      this.pin(this.chainText, 'mc');
      this.relayout();
    }
    const tier = chainTier(n);
    const t = this.chainText;
    t.setText(n >= 5 ? `${label}  ×${n}` : label).setAlpha(1).setColor(tier >= 5 ? '#ff6a4a' : tier >= 3 ? '#ffb347' : '#ffe6a8');
    this.chainHideAt = this.time.now + 1100;
    if (tier > this.chainTierShown) {
      this.chainTierShown = tier;
      this.tweens.killTweensOf(t);
      t.setScale(1.35);
      this.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.easeOut' });
      this.sfx('mk_sting', 0.32 + 0.04 * tier, 0.85 + 0.09 * tier, 0.01, undefined, 'ui', 0.6);
      if (tier >= 3) haptic('success');
      this.caption(`[${label.toLowerCase()}]`);
    }
  }

  /** #33: a boss arrives — the camera swings to it, a name card slides in (solo: time slows). */
  private bossIntro(id: number, name: string): void {
    this.bossFocus = { id, t: 1.6 };
    if (this.role === 'solo' && this.slowmoT <= 0) this.slowmoT = SLOWMO_LEN * 0.8;
    // a boss wave also raises the WAVE banner: the card waits until it has gone, so the two
    // never print over each other (the camera still swings over right away)
    const wait = this.bannerUntil - this.time.now;
    if (wait > 0) {
      this.bannerUntil += 2800; // tips + announcer lines hold for the card too
      this.time.delayedCall(wait, () => this.showBossCard(name));
      return;
    }
    this.bannerUntil = this.time.now + 2800;
    this.showBossCard(name);
  }

  private showBossCard(name: string): void {
    this.bossCard?.destroy();
    const title = this.add.text(0, 0, `THE ${name.toUpperCase()}`, { fontFamily: DISPLAY, fontSize: '46px', color: '#ff4a3a', fontStyle: 'bold', stroke: '#000000', strokeThickness: 6 }).setOrigin(0.5).setLetterSpacing(10);
    const sub = this.add.text(0, 38, `BOSS  ·  WAVE ${this.state.wave.index}`, { fontFamily: DISPLAY, fontSize: '15px', color: '#e6c9a8', fontStyle: 'bold' }).setOrigin(0.5).setLetterSpacing(6);
    const bar = this.add.rectangle(0, 24, Math.max(220, title.width * 0.9), 2, 0xff4a3a, 0.9).setScale(0, 1);
    const c = this.add.container(480, 120, [bar, title, sub]).setScrollFactor(0).setDepth(DEPTH_HUD).setAlpha(0);
    this.pin(c, 'tc');
    this.relayout();
    this.bossCard = c;
    title.setScale(1.25);
    this.tweens.add({ targets: c, alpha: 1, duration: 260 });
    this.tweens.add({ targets: title, scale: 1, duration: 420, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: bar, scaleX: 1, duration: 600, delay: 150, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: c, alpha: 0, delay: 2300, duration: 500, onComplete: () => c.destroy() });
  }

  /**
   * #33 living building: dust drifting in your flashlight beam, rings on the sewer
   * water, steam venting off the generators. All cheap, all only near you.
   */
  private ambientFx(dt: number, lx: number, ly: number, me: PlayerState, coneLen: number, view: { x: number; y: number; w: number; h: number }): void {
    const t = this.state.time;
    // dust motes: a fixed, world-anchored field (they hang in the air as you sweep the beam)
    const g = this.motesG;
    g.clear();
    if (isUp(me)) {
      const cell = 64;
      const reach = coneLen * 0.9;
      const near = this.audioSolids.filter((r) => r.x < lx + reach && r.x + r.w > lx - reach && r.y < ly + reach && r.y + r.h > ly - reach);
      const half = FLASHLIGHT_HALF_ANGLE * 1.05;
      const c0x = Math.floor((lx - reach) / cell);
      const c1x = Math.floor((lx + reach) / cell);
      const c0y = Math.floor((ly - reach) / cell);
      const c1y = Math.floor((ly + reach) / cell);
      for (let cy = c0y; cy <= c1y; cy++)
        for (let cx = c0x; cx <= c1x; cx++) {
          const h = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453;
          const r1 = h - Math.floor(h);
          const r2 = (r1 * 9301 + 0.49297) % 1;
          const mx = cx * cell + r1 * cell + Math.sin(t * 0.31 + r2 * 6.28) * 14;
          const my = cy * cell + r2 * cell + Math.cos(t * 0.23 + r1 * 6.28) * 14;
          const dx = mx - lx;
          const dy = my - ly;
          const d = Math.hypot(dx, dy);
          if (d < 26 || d > reach) continue;
          let da = Math.atan2(dy, dx) - me.aimAngle;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          if (Math.abs(da) > half) continue;
          if (!segmentClear({ x: lx, y: ly }, { x: mx, y: my }, near)) continue;
          const tw = 0.5 + 0.5 * Math.sin(t * 1.3 + r1 * 40);
          const a = 0.42 * (1 - d / reach) * (1 - Math.abs(da) / half) * (0.35 + 0.65 * tw);
          if (a < 0.02) continue;
          g.fillStyle(0xfff0d0, a);
          g.fillCircle(mx, my, 0.9 + r2 * 1.1);
        }
    }
    // sewer: drips ring the water near you
    const sewer = ROOMS.find((r) => WET_ROOMS.includes(r.name)); // #35 the sewer / the flooded line
    this.rippleCd -= dt;
    if (sewer && this.rippleCd <= 0 && lx > sewer.x - 400 && lx < sewer.x + sewer.w + 400 && ly > sewer.y - 500 && ly < sewer.y + sewer.h + 300) {
      this.rippleCd = 0.18 + Math.random() * 0.45;
      const x = Math.max(sewer.x + 20, Math.min(sewer.x + sewer.w - 20, view.x + Math.random() * view.w));
      const y = sewer.y + 20 + Math.random() * (sewer.h - 40);
      const free = !this.state.walls.some((w) => x > w.x - 6 && x < w.x + w.w + 6 && y > w.y - 6 && y < w.y + w.h + 6);
      if (free) {
        let ring = this.ripples.find((r) => !r.visible);
        if (!ring && this.ripples.length < 14) {
          ring = this.add.circle(0, 0, 10).setDepth(DEPTH_FLOOR + 0.6).setFillStyle();
          this.ripples.push(ring);
        }
        if (ring) {
          ring.setPosition(x, y).setRadius(2).setStrokeStyle(1.3, 0xc4dbe2, 0.55).setAlpha(1).setVisible(true);
          this.tweens.killTweensOf(ring);
          this.tweens.add({ targets: ring, radius: 15 + Math.random() * 8, alpha: 0, duration: 900 + Math.random() * 400, ease: 'Quad.easeOut', onComplete: () => ring!.setVisible(false) });
        }
      }
    }
    // generators vent steam (more often with the power on)
    for (const gsp of this.genSpots) {
      gsp.cd -= dt;
      if (gsp.cd > 0) continue;
      gsp.cd = (this.state.powerOn ? 2.2 : 4.5) + Math.random() * 2.5;
      if ((gsp.x - lx) ** 2 + (gsp.y - ly) ** 2 > 950 * 950) continue;
      for (let i = 0; i < 4; i++) {
        const puff = this.add.image(gsp.x + (Math.random() - 0.5) * 20, gsp.y, 'light_glow').setTint(0xc9cdd2).setAlpha(0).setDepth(DEPTH_DARK - 0.4);
        puff.setDisplaySize(16, 16);
        const drift = -0.9 + Math.random() * 0.5;
        this.tweens.add({ targets: puff, alpha: 0.24, duration: 180, delay: i * 90 });
        this.tweens.add({
          targets: puff,
          x: puff.x + Math.cos(drift) * 30 + (Math.random() - 0.5) * 20,
          y: puff.y - 50 - Math.random() * 40,
          displayWidth: 80 + Math.random() * 30,
          displayHeight: 80 + Math.random() * 30,
          delay: i * 90,
          duration: 1500 + Math.random() * 500,
          ease: 'Quad.easeOut',
        });
        this.tweens.add({ targets: puff, alpha: 0, delay: 600 + i * 90, duration: 1100, onComplete: () => puff.destroy() });
      }
      this.sfx(Math.random() < 0.5 ? 'steam_1' : 'steam_2', 0.36, 0.9 + Math.random() * 0.2, 0.04, gsp, 'world', 1.2);
    }
  }

  /** #33: a directional splatter that stays on the floor (dense end at x,y, spraying along `dir`). */
  /**
   * #35 fog round: a slow drifting haze over the world (under the HUD) that thickens
   * in over ~1 s and lifts again when the wave is cleared. Anchored to the world, so it
   * slides past as you move instead of sticking to the glass.
   */
  private fogFx(dt: number): void {
    if (this.fogK < 0.01) {
      this.fogImg?.setVisible(false);
      return;
    }
    const cam = this.cameras.main;
    if (!this.fogImg) {
      this.fogImg = this.add.tileSprite(0, 0, 960, 540, 'fx_fog').setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH_DARK + 0.45);
      this.fogImg.setTint(0xb8c4cc);
    }
    const w = this.scale.width / RES;
    const h = this.scale.height / RES;
    const z = this.zoomCur;
    this.fogImg.setVisible(true).setSize(w, h).setDisplaySize(w, h).setAlpha(0.42 * this.fogK);
    this.fogImg.setTilePosition(cam.scrollX * z * 0.9 + this.state.time * 14, cam.scrollY * z * 0.9 + this.state.time * 5);
    this.fogImg.setTileScale(0.9);
    void dt;
  }

  /**
   * #35 host: keep the squad in step with who is connected. A guest who drops is held
   * (away: out of the fight, faded, ignored by the horde) and gets their survivor back on
   * rejoin; a new guest joining mid-match gets a fresh survivor next to the host.
   */
  private syncRoster(): void {
    const net = this.hostNet!;
    const s = this.state;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (i === this.localIndex) continue; // #45 the host may not be slot 0 after a hand-over
      const on = net.connected[i];
      const p = s.players[i];
      if (on && !p) {
        const host = s.players[this.localIndex];
        while (s.players.length < i) {
          const gap = createPlayer(host.pos.x, host.pos.y, s.difficulty);
          gap.alive = false;
          gap.away = true;
          s.players.push(gap);
        }
        const np = createPlayer(host.pos.x + 24, host.pos.y + 18, s.difficulty);
        s.players.push(np);
        setNotice(s, `P${i + 1} JOINED`);
      } else if (p && on && p.away) {
        p.away = false;
        if (!p.alive && p.hp <= 0) {
          // a gap slot filled by a late joiner: bring them in alive next to the host
          Object.assign(p, createPlayer(s.players[this.localIndex].pos.x + 24, s.players[this.localIndex].pos.y + 18, s.difficulty));
        }
        setNotice(s, `P${i + 1} IS BACK`);
      } else if (p && !on && !p.away && p.alive) {
        p.away = true;
        setNotice(s, `P${i + 1} DROPPED — HOLDING THEIR SPOT`);
      }
    }
  }

  /**
   * #35 guest: the link to the host dropped → keep trying to rejoin (same device id, so
   * the host hands back our survivor) for 45 s; if the host is really gone, say so.
   */
  private guestLink(): void {
    const net = this.guestNet!;
    if (net.latest && net.you !== this.localIndex) this.localIndex = net.you;
    if (!net.closed) {
      if (this.reconnect && !this.reconnect.ended) {
        this.reconnect = null;
        this.reconnectText?.setVisible(false);
      }
      return;
    }
    const now = this.time.now;
    if (!this.reconnect) {
      // #45 the last snapshot says who takes over: the lowest connected slot that isn't the host's
      const snap = net.latest;
      const succ = snap ? successor(snap.players, snap.hs ?? 0, snap.cid) : -1;
      const plan = !snap || succ < 0 ? 'old' : succ === this.localIndex ? 'host' : 'join';
      this.reconnect = { since: now, next: now + 800, busy: false, fails: 0, ended: false, plan, tried: false };
      this.reconnectText ??= this.pin(
        this.add.text(480, 250, '', { fontFamily: DISPLAY, fontSize: '22px', color: '#ffd27a', fontStyle: 'bold', align: 'center', backgroundColor: '#05070ad8' }).setOrigin(0.5).setPadding(18, 12, 18, 12).setScrollFactor(0).setDepth(DEPTH_HUD + 6),
        'mc',
      );
      this.relayout();
    }
    const r = this.reconnect;
    if (r.ended) return;
    const left = Math.ceil(45 - (now - r.since) / 1000);
    if (left <= 0 || r.fails >= 8) {
      r.ended = true;
      this.reconnectText!.setText('THE HOST LEFT THE GAME').setVisible(true);
      this.makeButton(480, 320, 220, 46, '⌂ LOBBY', 0x8fc4ff, () => this.backToLobby());
      this.relayout();
      return;
    }
    this.reconnectText!
      .setText(r.plan === 'host' ? 'THE HOST DROPPED\ntaking over…' : r.plan === 'join' ? `THE HOST DROPPED\nfollowing the new host… ${left}s` : `CONNECTION LOST\nreconnecting… ${left}s`)
      .setVisible(true);
    if (r.plan === 'host' && !r.tried) {
      // #45 we're next in line: re-open the room from our last snapshot and carry on
      r.tried = true;
      r.busy = true;
      void this.becomeHost(net).then((ok) => {
        r.busy = false;
        if (!ok) r.plan = 'old';
      });
      return;
    }
    if (!r.busy && now >= r.next) {
      r.busy = true;
      // following a hand-over: the new room first, then the old one (the host may just be back)
      const ep = (net.latest?.ep ?? net.epoch) + (r.plan === 'join' && r.fails % 3 !== 2 ? 1 : 0);
      createGuest(net.code, { title: styleItem('title', this.progress.style.title).name, epoch: ep })
        .then((n) => {
          net.destroy();
          this.guestNet = n;
          r.busy = false;
        })
        .catch(() => {
          r.fails++;
          r.busy = false;
          r.next = this.time.now + (r.plan === 'join' ? 1500 : 2500);
        });
    }
  }

  /**
   * #45 host migration: the host is gone and we're next in line. Open `<CODE>-<epoch+1>`
   * with our slot as the host's, hand every other slot back to its device id, and run the
   * sim on from our last snapshot (a guest's state IS the host's state, a few ms old).
   */
  private async becomeHost(old: GuestNet): Promise<boolean> {
    const snap = old.latest;
    if (!snap) return false;
    const s = this.state;
    try {
      const host = await createHost(old.code, {
        self: this.localIndex,
        ids: snap.cid,
        epoch: (snap.ep ?? old.epoch) + 1,
        resume: { players: s.players.length, map: this.mapId },
      });
      old.destroy();
      this.guestNet = undefined;
      this.hostNet = host;
      this.role = 'host';
      this.predicted = undefined;
      (snap.nm ?? []).forEach((n, i) => (host.names[i] = n ?? ''));
      host.names[this.localIndex] = styleItem('title', this.progress.style.title).name;
      const gone = s.players[snap.hs ?? 0];
      if (gone && gone !== s.players[this.localIndex]) gone.away = true; // the old host's survivor holds its spot
      s.nextPowerUpId = Math.max(s.nextPowerUpId, ...s.powerups.map((p) => p.id + 1)); // (not in snapshots)
      this.reconnect = null;
      this.reconnectText?.setVisible(false);
      setNotice(s, 'THE HOST DROPPED — YOU ARE THE HOST NOW');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * #45 the host's app was away (locked phone, a call) long enough for the guests to move
   * on: if a guest took the room over, join it as a guest and get our survivor back.
   */
  private async rejoinAfterHandover(): Promise<void> {
    const net = this.hostNet;
    if (!net) return;
    try {
      const guest = await Promise.race([
        createGuest(net.code, { title: styleItem('title', this.progress.style.title).name, epoch: net.epoch + 1 }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000)),
      ]);
      net.destroy();
      this.hostNet = undefined;
      this.guestNet = guest;
      this.role = 'guest';
      this.predicted = undefined;
      this.reconnect = null;
    } catch {
      /* nobody took over — the guests are still ours (or will come back) */
    }
  }

  /**
   * #35 gamepad → the same PlayerInput keyboard and touch produce. Menus (shop, perk
   * draft, pause / game-over buttons) take the D-pad + A; play takes the sticks.
   */
  private applyPad(pad: PadState | null, input: PlayerInput, dt: number): void {
    this.padFocusG?.clear();
    if (!pad) return;
    const lp = this.local();
    const d = pad.down;
    if (d.has('start') && !this.state.gameOver) this.setPaused(!this.paused);
    // modal button screens (pause, game over, host left): D-pad walks the buttons, A presses
    const modalBtns = this.tapTargets.filter((t) => this.tapLive(t) && (t.modal || this.state.gameOver || this.paused || !!this.reconnect));
    if ((this.paused || this.state.gameOver || this.reconnect?.ended) && modalBtns.length) {
      this.padFocus = Math.max(0, Math.min(modalBtns.length - 1, this.padFocus + (d.has('right') || d.has('down') ? 1 : 0) - (d.has('left') || d.has('up') ? 1 : 0)));
      const t = modalBtns[this.padFocus];
      this.drawPadFocus(GameScene.boundsRect(t.obj));
      if (d.has('a')) t.onTap();
      input.fire = false;
      return;
    }
    // #45 spectating: the shoulders / D-pad switch teammate
    if (this.spectating() >= 0 && (d.has('lb') || d.has('rb') || d.has('left') || d.has('right'))) {
      this.cycleWatch(d.has('lb') || d.has('left') ? -1 : 1);
      return;
    }
    // movement + aim
    if (pad.moveX || pad.moveY) {
      input.moveX = pad.moveX;
      input.moveY = pad.moveY;
      if (pad.sprint) input.sprint = true;
    }
    this.padAimT = Math.max(0, this.padAimT - dt);
    if (pad.aimX || pad.aimY) {
      const m = Math.hypot(pad.aimX, pad.aimY);
      this.padAim = { x: pad.aimX / m, y: pad.aimY / m };
      this.padAimT = 2;
    } else if (pad.fire) {
      this.padAimT = 2;
      const t = this.touchAimTarget(this.padAim.x, this.padAim.y, 'auto', null); // R2 alone = shoot the nearest one you can see
      if (t) {
        const dx = (t.ax ?? t.x) - lp.pos.x; // #55 with the lead on a moving target
        const dy = (t.ay ?? t.y) - lp.pos.y;
        const m = Math.hypot(dx, dy) || 1;
        this.padAim = { x: dx / m, y: dy / m };
      }
    } else if ((pad.moveX || pad.moveY) && this.padAimT > 0) {
      const m = Math.hypot(pad.moveX, pad.moveY);
      this.padAim = { x: this.padAim.x + (pad.moveX / m - this.padAim.x) * 0.2, y: this.padAim.y + (pad.moveY / m - this.padAim.y) * 0.2 };
    }
    if (this.padAimT > 0) {
      input.aimWorldX = lp.pos.x + this.padAim.x * 300;
      input.aimWorldY = lp.pos.y + this.padAim.y * 300;
      input.fire = pad.fire;
    }
    // perk draft: left / right picks a card, A takes it, X rerolls
    if (this.state.perkDraft) {
      const n = this.state.perkDraft.length;
      this.padFocus = (this.padFocus + n + (d.has('right') ? 1 : 0) - (d.has('left') ? 1 : 0)) % Math.max(1, n);
      const c = this.draftHit[this.padFocus];
      if (c) this.drawPadFocus(this.fromBase(c));
      if (d.has('a')) this.inputCollector.requestPerk(this.padFocus);
      if (d.has('x') && this.state.cash >= rerollCost(this.state)) this.inputCollector.requestReroll();
      input.fire = false;
      return;
    }
    // between waves: the D-pad walks the shop (two columns), A buys
    if (this.shopRoot.visible) {
      const n = this.shopHit.length;
      const step = (d.has('right') ? 1 : 0) - (d.has('left') ? 1 : 0) + (d.has('down') ? 2 : 0) - (d.has('up') ? 2 : 0);
      this.padFocus = Math.max(0, Math.min(n - 1, this.padFocus + step));
      const c = this.shopHit[this.padFocus];
      if (c) this.drawPadFocus(this.fromBase(c));
      if (d.has('a') && c) {
        if (c.def) this.placeDefense(c.def);
        else this.inputCollector.requestBuy(c.i);
        haptic('light');
      }
    } else {
      if (d.has('a')) input.dash = true;
      if (this.role !== 'solo') for (const [b, m] of Object.entries(DPAD_CHAT)) if (d.has(b as keyof typeof DPAD_CHAT)) input.chat = m;
    }
    if (d.has('b')) input.reload = true;
    if (d.has('x')) input.use = true;
    if (d.has('y')) input.weaponCycle = 1;
    if (d.has('lb')) input.weaponCycle = -1;
    if (d.has('rb')) input.ability = true;
    if (d.has('select') && this.role !== 'solo') input.ping = { x: lp.pos.x + this.padAim.x * 260, y: lp.pos.y + this.padAim.y * 260 };
    if (d.has('lt')) {
      const t = this.touchAimTarget(this.padAim.x, this.padAim.y, 'auto', null);
      input.throwAt = t ? { x: t.x, y: t.y } : { x: lp.pos.x + this.padAim.x * 260, y: lp.pos.y + this.padAim.y * 260 };
    }
  }

  /** A shop / draft hit rect (base 960×540 coords in an 'mc'-pinned container) → screen design coords. */
  private fromBase(r: { x0: number; y0: number; x1: number; y1: number }): Rect {
    const o = anchorOffset(this.lay, 'mc');
    return { x0: r.x0 + o.dx, y0: r.y0 + o.dy, x1: r.x1 + o.dx, y1: r.y1 + o.dy };
  }

  private drawPadFocus(r: Rect): void {
    if (!this.padFocusG) this.padFocusG = this.add.graphics().setScrollFactor(0).setDepth(DEPTH_HUD + 8);
    this.padFocusG.clear().lineStyle(3, 0xffc46a, 0.95).strokeRoundedRect(r.x0 - 3, r.y0 - 3, r.x1 - r.x0 + 6, r.y1 - r.y0 + 6, 10);
  }

  /** #35 weapon mastery: the camo tint of this weapon (saved kills + this run's), 0 = none yet. */
  private masteryCamo(w: string): number {
    const kills = (this.progress.wk[w] ?? 0) + (this.local().stats?.wk?.[w] ?? 0);
    return MASTERY_TINT[masteryTier(kills)] ?? 0;
  }

  /** #35: what this run has earned so far → achievement / challenge toasts (achievements save at once). */
  private liveProgress(): void {
    const f = this.tracker.facts(this.state, this.localIndex, this.chain.best, (this.time.now - this.runStartMs) / 1000, this.questDone);
    const fresh = liveAchievements(this.progress, f).filter((id) => !this.runAch.has(id));
    if (fresh.length) {
      const at = Date.now();
      for (const id of fresh) {
        this.runAch.add(id);
        this.progress.ach[id] = at;
        this.progressUi.achievement(id);
      }
      saveProgress(this.progress);
    }
    for (const [bucket, defs, weekly] of [[this.progress.daily, this.todays.daily, false], [this.progress.weekly, this.todays.weekly, true]] as const) {
      for (const c of defs) {
        if (bucket.done.includes(c.id) || this.runChal.has(c.id)) continue;
        if (advance(c, bucket.prog[c.id] ?? 0, f) >= c.goal) {
          this.runChal.add(c.id);
          this.progressUi.challenge(c.text.replace('{n}', c.goal.toLocaleString('en-US')), weekly);
        }
      }
    }
  }

  /** #35 special-round arrivals: banner + stinger (+ the building powering down for a blackout). */
  private specialEvents(): void {
    const sp = this.state.special;
    if (sp === this.prevSpecial) return;
    this.prevSpecial = sp;
    if (!sp || sp === 'dogs') return;
    if (sp === 'blackout') {
      this.banner('BLACKOUT', '#ff6a5a');
      this.sfx('powerdown', 0.6, 1, 0, undefined, 'world');
      this.caption('[the lights die]');
    } else if (sp === 'fog') {
      this.banner('THE FOG', '#cfd8e0');
      this.caption('[fog rolls in]');
    } else if (sp === 'rush') {
      this.banner('RUSH', '#ffb04a');
      this.caption('[running footsteps]');
    }
    this.stinger('sting_boss', 0.5, sp === 'rush' ? 1.2 : 0.85);
    haptic('heavy');
  }

  private bloodSplat(x: number, y: number, dir: number, len: number): void {
    const img = this.add
      .image(x, y, 'decal_splat')
      .setOrigin(0.28, 0.5)
      .setRotation(dir + (Math.random() - 0.5) * 0.3)
      .setAlpha(0.78 + Math.random() * 0.15)
      .setDepth(DEPTH_BLOOD + 0.02);
    img.setDisplaySize(len, len * (0.6 + Math.random() * 0.25));
    if (Math.random() < 0.5) img.setFlipY(true);
    this.bloodDecals.push(img);
    if (this.bloodDecals.length > 200) this.bloodDecals.shift()!.destroy();
  }

  /** #33: blood hits the wall right behind the target (rock / a closed door within reach). */
  private wallSplat(x: number, y: number, dir: number, heft: number): void {
    const dx = Math.cos(dir);
    const dy = Math.sin(dir);
    const solids = this.audioSolids.length ? this.audioSolids : this.state.walls;
    for (let t = 18; t <= 110; t += 8) {
      const px = x + dx * t;
      const py = y + dy * t;
      if (!solids.some((r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h)) continue;
      const img = this.add
        .image(px - dx * 3, py - dy * 3, 'decal_splat')
        .setOrigin(0.5, 0.5)
        .setRotation(dir + Math.PI / 2 + (Math.random() - 0.5) * 0.6) // smeared along the wall face
        .setAlpha(0.85)
        .setDepth(0.05);
      img.setDisplaySize(30 + 16 * heft, 22 + 10 * heft);
      this.walls3d?.addDecal(px - dx * 3, py - dy * 3, 30 + 16 * heft, 22 + 10 * heft, img.rotation, 0.85); // #43 on the standing face
      this.bloodDecals.push(img);
      if (this.bloodDecals.length > 200) this.bloodDecals.shift()!.destroy();
      return;
    }
  }

  /** #33: a headshot KILL — the head goes: a red mist bloom, chunks, a wet splat. */
  private headPop(x: number, y: number): void {
    const hy = y - this.liftOf('shambler', ZOMBIES.shambler.radius, 0.9); // #53 the 3D head is up there; the chunks land on the floor
    const mist = this.add.image(x, hy, 'light_glow').setTint(0x7a0a0c).setAlpha(0.6).setDepth(hy !== y ? DEPTH_CHARS3D + 0.01 : 3);
    mist.setDisplaySize(18, 18);
    this.tweens.add({ targets: mist, displayWidth: 84, displayHeight: 84, alpha: 0, duration: 420, ease: 'Quad.easeOut', onComplete: () => mist.destroy() });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 26 + Math.random() * 50;
      const chunk = this.getCircle(x, hy, 1.8 + Math.random() * 2.4, Math.random() < 0.25 ? 0xd8cfb4 : 0x5e0c0e, 1, 3);
      this.tweens.add({ targets: chunk, x: x + Math.cos(a) * d, y: { value: y + Math.sin(a) * d, ease: hy !== y ? 'Quad.easeIn' : 'Quad.easeOut' }, scale: 0.5, duration: 300 + Math.random() * 200, ease: 'Quad.easeOut', onComplete: () => this.freeCircle(chunk) });
    }
    this.bloodSplat(x, y, Math.random() * Math.PI * 2, 70);
    this.sfx(Math.random() < 0.5 ? 'splat_1' : 'splat_2', 0.5, 0.9 + Math.random() * 0.2, 0.04, { x, y }, 'impact');
  }

  /** #33: a blast's boom (positioned), debris rattle, ear-ring when close, and a scorch mark that stays. */
  private blastFx(x: number, y: number, size: number): void {
    this.sfx('explosion', 0.5 + 0.2 * size, 1, 0.05, { x, y }, 'impact', 1.6);
    this.sfx('debris', 0.3, 0.9 + Math.random() * 0.2, 0.06, { x, y }, 'world', 1.2);
    const d = Math.hypot(x - this.earPos.x, y - this.earPos.y);
    this.eng?.blast((1 - d / 360) * size);
    const sc = this.add.image(x, y, 'decal_scorch').setDepth(DEPTH_BLOOD - 0.05).setAlpha(0.88).setRotation(Math.random() * 6.28);
    this.setSpriteHeight(sc, 90 + 110 * size);
    this.bloodDecals.push(sc);
    if (this.bloodDecals.length > 160) this.bloodDecals.shift()!.destroy();
  }

  /** #33: a puff of gun smoke at the muzzle (lit only where light falls; pooled). */
  private muzzleSmoke(x: number, y: number, aim: number, heft: number): void {
    const n = heft >= 2.5 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      let img = this.smokePool.find((k) => !k.visible);
      if (!img) {
        if (this.smokePool.length >= 28) return;
        img = this.add.image(0, 0, 'light_glow').setDepth(DEPTH_DARK - 0.4);
        this.smokePool.push(img);
      }
      const a = aim + (Math.random() - 0.5) * 0.9;
      const drift = 14 + Math.random() * 18 + heft * 4;
      const size = 26 + heft * 9 + Math.random() * 10;
      img.setTint(0xa29e95).setAlpha(Math.min(0.32, 0.12 + 0.05 * heft)).setPosition(x, y).setDisplaySize(size * 0.4, size * 0.4).setVisible(true);
      this.tweens.killTweensOf(img);
      this.tweens.add({
        targets: img,
        x: x + Math.cos(a) * drift + (Math.random() - 0.5) * 10,
        y: y + Math.sin(a) * drift + (Math.random() - 0.5) * 10,
        displayWidth: size,
        displayHeight: size,
        alpha: 0,
        duration: 650 + Math.random() * 400,
        ease: 'Quad.easeOut',
        onComplete: () => img!.setVisible(false),
      });
    }
  }

  /**
   * #33: crates + barrels follow their sim hp — a hit shakes it, a broken crate
   * leaves splinters, a blown barrel goes up (guests see the same from the snapshot).
   */
  private syncProps(dt: number): void {
    this.state.props.forEach((pr, i) => {
      const img = this.propSprites[i];
      if (!img) return;
      const prev = this.propPrevHp[i];
      this.propPrevHp[i] = pr.hp;
      if (pr.hp < prev) this.propHitT.set(i, 0.12);
      let shake = this.propHitT.get(i) ?? 0;
      if (shake > 0) {
        shake = Math.max(0, shake - dt);
        this.propHitT.set(i, shake);
      }
      const k = shake > 0 ? 3 * (shake / 0.12) : 0;
      if (pr.hp > 0) img.setPosition(pr.x + (Math.random() - 0.5) * k, pr.y + (Math.random() - 0.5) * k);
      if (pr.hp <= 0 && prev > 0) this.breakProp(i);
    });
  }

  private breakProp(i: number): void {
    const pr = this.state.props[i];
    const img = this.propSprites[i];
    const near = Math.hypot(pr.x - this.earPos.x, pr.y - this.earPos.y) < 420;
    if (pr.kind === 'crate') {
      img.setTexture('prop_wcrate_broken').setPosition(pr.x, pr.y).setDepth(DEPTH_BLOOD + 0.05).setAlpha(0.92);
      img.setDisplaySize(propSize('crate') * 1.45, propSize('crate') * 1.45);
      this.propShadows[i].setVisible(false);
      for (let j = 0; j < 10; j++) {
        const a = Math.random() * Math.PI * 2;
        const d = 20 + Math.random() * 46;
        const chip = this.add.rectangle(pr.x, pr.y, 3 + Math.random() * 7, 2 + Math.random() * 2, 0xa77d4a).setRotation(Math.random() * 6).setDepth(DEPTH_FLOOR + 0.9);
        this.tweens.add({ targets: chip, x: pr.x + Math.cos(a) * d, y: pr.y + Math.sin(a) * d, rotation: chip.rotation + 6, duration: 320 + Math.random() * 200, ease: 'Quad.easeOut' });
        this.tweens.add({ targets: chip, alpha: 0, delay: 1400, duration: 900, onComplete: () => chip.destroy() });
      }
      this.sfx(Math.random() < 0.5 ? 'crate_break_1' : 'crate_break_2', 0.6, 0.95 + Math.random() * 0.1, 0.04, pr, 'world');
      this.caption('[crate smashed]');
      if (near) haptic('medium');
      return;
    }
    // a red barrel goes up
    img.setVisible(false);
    this.propShadows[i].setVisible(false);
    const boom = this.add.image(pr.x, pr.y, 'explosion').setAlpha(1).setTint(0xffb070).setDepth(DEPTH_DARK + 0.3);
    this.setSpriteHeight(boom, 190);
    this.tweens.add({ targets: boom, alpha: 0, scale: boom.scale * 1.9, duration: 380, onComplete: () => boom.destroy() });
    for (let j = 0; j < 9; j++) {
      const a = Math.random() * Math.PI * 2;
      const d = 50 + Math.random() * 90;
      const frag = this.add.rectangle(pr.x, pr.y, 4 + Math.random() * 6, 3 + Math.random() * 3, Math.random() < 0.6 ? 0x8a1d18 : 0x3a3a3a).setRotation(Math.random() * 6).setDepth(DEPTH_FLOOR + 0.9);
      this.tweens.add({ targets: frag, x: pr.x + Math.cos(a) * d, y: pr.y + Math.sin(a) * d, rotation: frag.rotation + 9, duration: 420 + Math.random() * 200, ease: 'Quad.easeOut' });
      this.tweens.add({ targets: frag, alpha: 0, delay: 2500, duration: 1500, onComplete: () => frag.destroy() });
    }
    this.blastFx(pr.x, pr.y, 1.1);
    this.shakeCam(170, 0.009);
    this.lightPulses.push({ x: pr.x, y: pr.y, life: 0.34, max: 0.34, size: 460 });
    this.caption('[barrel explodes]');
    if (near) haptic('heavy');
  }

  /** Death gore: a pool + flying flesh/bone gibs. `intensity` (render-only, ~0.7–2) scales
   *  the pool size + gib count/spread so a kill with a heavier gun sprays harder. */
  private spawnGore(x: number, y: number, intensity = 1): void {
    const pool = this.add.image(x, y, 'blood').setDepth(DEPTH_BLOOD).setAlpha(0.85).setRotation(Math.random() * 6.28);
    this.setSpriteHeight(pool, (40 + Math.random() * 24) * (0.9 + 0.2 * intensity));
    this.bloodDecals.push(pool);
    if (this.bloodDecals.length > 160) this.bloodDecals.shift()!.destroy();
    const gibs = Math.min(14, Math.round(9 * intensity)); // capped so the RPG doesn't flood the pool
    for (let i = 0; i < gibs; i++) {
      const a = Math.random() * 6.28;
      const dist = (24 + Math.random() * 60) * (0.85 + 0.35 * intensity);
      const bone = Math.random() < 0.3;
      const gib = this.add
        .circle(x, y, 1.8 + Math.random() * 3, bone ? 0xcfc7a8 : 0x6e1012, 0.95)
        .setDepth(2);
      this.tweens.add({
        targets: gib,
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        scale: 0.4,
        duration: 260 + Math.random() * 220,
        ease: 'Quad.easeOut',
        onComplete: () => {
          if (bone) gib.destroy();
          else {
            gib.setDepth(DEPTH_BLOOD); // flesh chunks settle as stains
            this.bloodDecals.push(gib as unknown as Phaser.GameObjects.Image);
          }
        },
      });
    }
  }

  private banner(text: string, color: string): void {
    const now = this.time.now;
    this.bannerUntil = now + 1950;
    // an announcer line already on screen steps aside until the banner has gone
    const ns = this.noticeShow;
    if (ns.text && now < ns.until) {
      const left = Math.max(1200, ns.until - Math.max(now, ns.from));
      ns.from = this.bannerUntil;
      ns.until = ns.from + left;
    }
    const y = place(this.lay, 'mc', 480, 196).y;
    const t = this.add
      .text(0, 0, text, { fontFamily: DISPLAY, fontSize: '58px', color, fontStyle: 'bold' })
      .setLetterSpacing(12)
      .setOrigin(0.5);
    const hex = Phaser.Display.Color.HexStringToColor(color).color;
    const line = this.add.rectangle(0, 36, Math.max(140, t.width * 0.8), 3, hex, 0.9).setScale(0, 1);
    const glow = this.add.rectangle(0, 36, Math.max(140, t.width * 0.8), 9, hex, 0.18).setScale(0, 1);
    const c = this.add.container(this.lay.cx, y + 14, [glow, line, t]).setScrollFactor(0).setDepth(DEPTH_HUD).setAlpha(0);
    this.tweens.add({ targets: c, alpha: 1, y, duration: 280, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: [line, glow], scaleX: 1, duration: 520, delay: 120, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: c, alpha: 0, y: y - 10, delay: 1500, duration: 380, ease: 'Cubic.easeIn', onComplete: () => c.destroy() });
  }

  private static readonly FOG_CELL = 160; // px of world per fog cell

  /**
   * Corner minimap with fog of war: walls/doors appear only where the player
   * has actually been; the rest stays in shadow. Static layer redraws only
   * when exploration or doors change; the player dot updates every frame.
   */
  private drawMinimap(): void {
    const scale = 200 / this.mapW;
    const mx = 960 - 216;
    const my = 14;
    const cell = GameScene.FOG_CELL;
    const cols = Math.ceil(this.mapW / cell);
    const rows = Math.ceil(this.mapH / cell);

    // reveal fog cells around the local player (~1.5 cell radius)
    const p = this.local();
    const pcx = Math.floor(p.pos.x / cell);
    const pcy = Math.floor(p.pos.y / cell);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > 3) continue; // a rounded ~flashlight-sized reveal
        const cx = pcx + dx;
        const cy = pcy + dy;
        if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
        const i = cy * cols + cx;
        if (!this.explored.has(i)) {
          this.explored.add(i);
          this.minimapDirty = true;
        }
      }
    }

    if (this.minimapDirty) {
      this.minimapDirty = false;
      const g = this.minimapG;
      g.clear();
      drawGlass(g, mx - 8, my - 8, 208 + 16, this.mapH * scale + 16, { ...GLASS, fillAlpha: 0.66, radius: 12 });
      const cw0 = cell * scale;
      // explored floor reads as a lit plan; rock stays dark — so the map is legible at a glance
      g.fillStyle(0x4a5466, 0.55);
      for (const i of this.explored) g.fillRect(mx + (i % cols) * cw0, my + Math.floor(i / cols) * cw0, cw0 + 0.5, cw0 + 0.5);
      g.fillStyle(0x0a0c11, 1);
      for (const w of this.state.walls) {
        g.fillRect(mx + w.x * scale, my + w.y * scale, Math.max(1, w.w * scale), Math.max(1, w.h * scale));
      }
      // key buyables once discovered (box / Pack-a-Punch / power / wall guns)
      for (const it of this.state.interactables) {
        const ci = Math.floor(it.y / cell) * cols + Math.floor(it.x / cell);
        if (!this.explored.has(ci)) continue;
        g.fillStyle(KIND_COLOR[it.kind] ?? 0xffffff, 0.95);
        g.fillRect(mx + it.x * scale - 2, my + it.y * scale - 2, 4, 4);
      }
      for (const d of this.state.doors) {
        g.fillStyle(d.open ? 0x3a4a3a : 0x8a5a2a, 1);
        g.fillRect(mx + d.x * scale, my + d.y * scale, Math.max(2, d.w * scale), Math.max(2, d.h * scale));
      }
      // shadow every unexplored cell back out (near-opaque: layout stays secret)
      g.fillStyle(0x05060a, 0.975);
      const cw = cell * scale;
      for (let cy = 0; cy < rows; cy++) {
        for (let cx = 0; cx < cols; cx++) {
          if (this.explored.has(cy * cols + cx)) continue;
          g.fillRect(mx + cx * cw, my + cy * cw, cw + 0.5, cw + 0.5);
        }
      }
    }

    this.minimapDot.clear();
    // you: a dot with a short tick along your aim (which way the flashlight points)
    const ppx = mx + p.pos.x * scale;
    const ppy = my + p.pos.y * scale;
    this.minimapDot.lineStyle(1.5, 0xffd27a, 0.95).lineBetween(ppx, ppy, ppx + Math.cos(p.aimAngle) * 7, ppy + Math.sin(p.aimAngle) * 7);
    this.minimapDot.fillStyle(0xffffff, 1);
    this.minimapDot.fillCircle(ppx, ppy, 2.4);
    // co-op ping blips on the minimap, kind-coloured, fading with the ping's ttl
    for (const pg of this.state.pings) {
      this.minimapDot.fillStyle(PING_KIND_COLOR[pg.kind] ?? 0xffffff, Math.min(1, pg.ttl / 1.2));
      this.minimapDot.fillCircle(mx + pg.x * scale, my + pg.y * scale, 2);
    }
    // highlight remaining enemies (<= 3) when wave is active so players don't get stuck searching
    if (this.state.wave.phase === 'active' && this.state.enemies.length <= 3) {
      this.minimapDot.fillStyle(0xff3333, 1);
      for (const e of this.state.enemies) {
        this.minimapDot.fillCircle(mx + e.pos.x * scale, my + e.pos.y * scale, 2.2);
      }
    }
  }

  /**
   * World-space co-op ping markers: a kind-coloured chevron + dot tinted with the
   * owner's TEAM_TINT and a short label, bobbing and fading as the ping's ttl runs
   * out. Pooled by ping id; nothing lingers once the ping expires on the sim side.
   */
  private syncPings(): void {
    const seen = new Set<number>();
    const t = this.state.time;
    for (const p of this.state.pings) {
      seen.add(p.id);
      const kc = PING_KIND_COLOR[p.kind] ?? 0xffffff;
      const oc = TEAM_TINT[p.owner % 4];
      let node = this.pingNodes.get(p.id);
      if (!node) {
        // chevron points DOWN at the pinged spot; label sits above it
        const chevron = this.add.triangle(p.x, p.y, 0, 0, 16, 0, 8, 13, kc, 1).setDepth(DEPTH_HUD - 4);
        const dot = this.add.circle(p.x, p.y, 5, kc, 0.85).setStrokeStyle(2, oc, 1).setDepth(DEPTH_HUD - 4);
        const label = this.add
          .text(p.x, p.y, PING_KIND_LABEL[p.kind] ?? '', { fontFamily: DISPLAY, fontSize: '11px', fontStyle: 'bold' })
          .setOrigin(0.5, 1)
          .setDepth(DEPTH_HUD - 4);
        node = { chevron, dot, label };
        this.pingNodes.set(p.id, node);
      }
      const bob = Math.sin(t * 5 + p.id) * 3;
      const a = Math.min(1, p.ttl / 1.2); // fade out over the final ~1.2s
      const cc = '#' + kc.toString(16).padStart(6, '0');
      node.chevron.setPosition(p.x, p.y - 22 + bob).setFillStyle(kc).setAlpha(a);
      node.dot.setPosition(p.x, p.y).setStrokeStyle(2, oc, a).setAlpha(a * 0.85);
      node.label.setPosition(p.x, p.y - 30 + bob).setText(PING_KIND_LABEL[p.kind] ?? '').setColor(cc).setAlpha(a);
    }
    for (const [id, n] of this.pingNodes) {
      if (!seen.has(id)) {
        n.chevron.destroy();
        n.dot.destroy();
        n.label.destroy();
        this.pingNodes.delete(id);
      }
    }
  }

  /**
   * Teammate status floating above each co-op ally: a small health bar in the
   * slot tint, a slot tag, and a clear DOWN / REVIVING indicator. Pooled by slot;
   * only drawn in co-op (players.length > 1). World-space so it tracks the ally.
   */
  private drawTeammateStatus(i: number, pl: PlayerState, px: number, py: number): void {
    let hud = this.teammateHud.get(i);
    if (!hud) {
      const back = this.add.rectangle(0, 0, 46, 5, 0x1a0505, 0.85).setDepth(DEPTH_HUD - 5);
      const fill = this.add.rectangle(0, 0, 46, 5, 0x4bd06a, 1).setOrigin(0, 0.5).setDepth(DEPTH_HUD - 5);
      const name = this.add
        .text(0, 0, '', { fontFamily: DISPLAY, fontSize: '10px', fontStyle: 'bold' })
        .setOrigin(0.5, 1)
        .setDepth(DEPTH_HUD - 5);
      hud = { back, fill, name };
      this.teammateHud.set(i, hud);
    }
    const tint = TEAM_TINT[i % 4];
    const cc = '#' + tint.toString(16).padStart(6, '0');
    const by = py - 32;
    const frac = Math.max(0, Math.min(1, pl.hp / effectiveMaxHp(this.state)));
    hud.back.setPosition(px, by).setVisible(true);
    hud.fill.setPosition(px - 23, by).setVisible(true);
    hud.fill.width = 46 * frac;
    hud.fill.setFillStyle(pl.downed ? 0x6a1418 : frac < 0.3 ? 0xc23b3b : 0x4bd06a);
    const nm = (this.role === 'host' ? this.hostNet?.names[i] : this.guestNet?.latest?.nm?.[i]) || '';
    const label = pl.away
      ? 'RECONNECTING…'
      : pl.downed
        ? pl.reviveProgress > 0
          ? `REVIVING ${Math.floor(pl.reviveProgress * 100)}%`
          : 'DOWN'
        : nm
          ? `P${i + 1} · ${nm}`
          : `P${i + 1}`;
    hud.name.setPosition(px, by - 5).setText(label).setColor(pl.downed ? '#ff6b80' : cc).setVisible(true);
  }

  /**
   * Screen-edge arrows pointing toward OFF-SCREEN heavy threats — bosses (bloater/
   * screamer + any boss) and hellhounds — so the squad gets warned before they
   * arrive. Kept in solo too. Pooled per enemy id, capped so a dog round can't
   * ring the whole screen.
   */
  private updateThreatArrows(): void {
    const view = this.cameras.main.worldView;
    const lp = this.local();
    const threats = this.state.enemies
      .filter((e) => (e.boss || e.type === 'hound') && !view.contains(e.pos.x, e.pos.y))
      .sort(
        (a, b) =>
          (a.pos.x - lp.pos.x) ** 2 + (a.pos.y - lp.pos.y) ** 2 - ((b.pos.x - lp.pos.x) ** 2 + (b.pos.y - lp.pos.y) ** 2),
      )
      .slice(0, 8);
    const seen = new Set<number>();
    for (const e of threats) {
      seen.add(e.id);
      const ang = Math.atan2(e.pos.y - lp.pos.y, e.pos.x - lp.pos.x);
      // ring inset from the view edge (430×235 on the authored 960×540), inside the safe area
      const L = this.lay;
      const ax = L.cx + Math.cos(ang) * (L.w / 2 - 50 - Math.max(L.safe.left, L.safe.right));
      const ay = L.cy + Math.sin(ang) * (L.h / 2 - 35 - Math.max(L.safe.top, L.safe.bottom) / 2);
      const color = e.boss ? 0xff8a3a : 0xff5a5a;
      let arrow = this.threatArrows.get(e.id);
      if (!arrow) {
        arrow = this.add.triangle(0, 0, 0, 16, 22, 16, 11, 0, color, 0.92).setScrollFactor(0).setDepth(DEPTH_HUD + 1);
        this.threatArrows.set(e.id, arrow);
      }
      const pulse = e.boss ? 0.75 + 0.25 * Math.sin(this.state.time * 8) : 0.9;
      arrow.setPosition(ax, ay).setRotation(ang + Math.PI / 2).setFillStyle(color).setAlpha(pulse).setVisible(true);
    }
    for (const [id, arrow] of this.threatArrows) {
      if (!seen.has(id)) {
        arrow.destroy();
        this.threatArrows.delete(id);
      }
    }
  }

  private renderState(alpha: number, dt: number): void {
    const players = this.state.players;
    const lp = this.local();
    const killFeel = GameScene.dmgFeel(WEAPONS[lp.weapon].damage); // render-only gore intensity from the local weapon
    this.scape?.beginFrame();
    // guests render their own player from the local prediction (no round-trip lag)
    const renderLocal = this.role === 'guest' && this.predicted ? this.predicted : lp;
    this.recoil = Math.max(0, this.recoil - dt * 60);
    for (const [k, v] of this.gunKick) this.gunKick.set(k, v < 0.01 ? 0 : v * Math.exp(-dt * GUN_KICK_EASE));
    const lx = this.role === 'guest' ? renderLocal.pos.x : lerp(this.prevPlayerPos.x, lp.pos.x, alpha);
    const ly = this.role === 'guest' ? renderLocal.pos.y : lerp(this.prevPlayerPos.y, lp.pos.y, alpha);
    // #45 fully dead in co-op: the camera, the sight line and the ears ride a living teammate
    const watch = this.spectating();
    const fx = watch >= 0 ? players[watch].pos.x : lx;
    const fy = watch >= 0 ? players[watch].pos.y : ly;
    this.drawWatchHud(watch);
    // look-ahead: the camera leads the way you aim, so you see more of what's coming
    // (touch: along the aim × intent; desktop: 30% toward the cursor)
    const lookSrc = this.role === 'guest' ? renderLocal : lp;
    const inp = this.lastInput;
    let lead = { x: 0, y: 0 };
    if (isUp(lookSrc) && inp) {
      if (this.touch.active) {
        const moving = Math.hypot(inp.moveX, inp.moveY) > 0.1;
        lead = leadVector(lookSrc.aimAngle, this.touch.aiming || inp.fire ? 1 : moving ? 0.5 : 0);
      } else {
        lead = cursorLead(inp.aimWorldX - lx, inp.aimWorldY - ly);
      }
    }
    const ease = smoothK(dt, LEAD_TAU);
    this.lookX += (lead.x - this.lookX) * ease;
    this.lookY += (lead.y - this.lookY) * ease;
    let ctx = fx + this.lookX;
    let cty = fy + this.lookY;
    // #33 boss intro: the camera swings over to the new arrival, then comes home
    if (this.bossFocus) {
      this.bossFocus.t -= dt;
      const b = this.state.enemies.find((e) => e.id === this.bossFocus!.id);
      if (!b || this.bossFocus.t <= 0) this.bossFocus = null;
      else {
        const u = this.bossFocus.t / 1.6; // 1 → 0
        const w = Math.min(1, Math.sin(Math.PI * Math.min(1, (1 - u) * 1.15)) * 1.3);
        // lean toward it, never so far that you lose sight of yourself
        const ox = b.pos.x - ctx;
        const oy = b.pos.y - cty;
        const k = Math.min(1, 380 / Math.max(1, Math.hypot(ox, oy))) * w;
        ctx += ox * k;
        cty += oy * k;
      }
    }
    this.camTarget.setPosition(ctx, cty);
    const camK = smoothK(dt, FOLLOW_TAU);
    this.cameras.main.setLerp(camK, camK);
    // zoom: the base framing, pulled out a little when the fight needs room
    const bossNear = this.state.enemies.some((e) => e.boss && Math.hypot(e.pos.x - lx, e.pos.y - ly) < 900);
    const zTarget = this.zoomBase * situationZoom(bossNear, !!this.state.dogRound);
    this.zoomCur += (zTarget - this.zoomCur) * smoothK(dt, ZOOM_TAU);
    this.cameras.main.setZoom(RES * this.zoomCur * (1 + this.zoomPunch));
    this.drawReload(lx, ly);
    const posOf = (i: number, pl: PlayerState) => {
      if (i === this.localIndex) return { x: lx, y: ly };
      // guests interpolate teammates between snapshots; host/solo are already 60 fps
      if (this.role === 'guest') return this.smooth(this.smoothRemote, i, pl.pos.x, pl.pos.y, dt);
      return { x: pl.pos.x, y: pl.pos.y };
    };
    // for the local slot, aim/weapon come from the prediction so they're instant
    const srcOf = (i: number, pl: PlayerState) => (i === this.localIndex ? renderLocal : pl);

    // Draw every living player: body, held weapon, downed revive ring.
    const seenP = new Set<number>();
    players.forEach((pl, i) => {
      if (!pl.alive) return;
      seenP.add(i);
      const isLocal = i === this.localIndex;
      const src = srcOf(i, pl); // predicted for the local guest, else authoritative
      const { x: px, y: py } = posOf(i, pl);
      const kx = isLocal ? -Math.cos(src.aimAngle) * this.recoil : 0;
      const ky = isLocal ? -Math.sin(src.aimAngle) * this.recoil : 0;

      const pArt = CHAR_ART.player;
      const pSize = charFrameSize('player', PLAYER_RADIUS);
      let body = this.playerBodies.get(i);
      if (!body) {
        body = this.add.image(0, 0, 'player', 0);
        body.setDisplaySize(pSize, pSize);
        this.playerBodies.set(i, body);
      }
      // stride with the body's real on-screen speed (render positions already run at GAME_SPEED)
      const last = this.playerLastPos.get(i) ?? { x: px, y: py };
      const spd = dt > 0 ? Math.hypot(px - last.x, py - last.y) / dt : 0;
      this.playerLastPos.set(i, { x: px, y: py });
      let ph = this.playerPhase.get(i) ?? 0;
      const ph0 = ph;
      ph = src.downed ? ph : stepPhase(ph, spd / (PLAYER_SPEED * GAME_SPEED), PLAYER_LOOP_SEC, dt * GAME_SPEED);
      this.playerPhase.set(i, ph);
      // #33: a footfall on whatever floor this is (concrete, parquet, tile, grating, water, gravel)
      if (!src.downed && spd > 40 && footfall(ph0, ph)) this.scape?.playerStep(px, py, isLocal, spd > PLAYER_SPEED * GAME_SPEED * 1.15);
      // a teammate's gun is heard (and flashes) where they stand
      if (!isLocal) {
        const prevCd = this.remoteFireCd.get(i) ?? 0;
        if (pl.fireCooldown > prevCd + 0.001 && WEAPONS[pl.weapon].kind !== 'melee' && isUp(pl)) {
          this.playGun(pl.weapon, { x: px, y: py });
          const fx = px + Math.cos(pl.aimAngle) * 30;
          const fy = py + Math.sin(pl.aimAngle) * 30;
          const tip = this.muzzleOf(i); // #53
          this.lightPulses.push({ x: fx, y: fy, life: 0.08, max: 0.08, size: 120, tint: MUZZLE_TINT[pl.weapon], fx: tip?.x, fy: tip?.y });
          this.muzzleSmoke(tip?.x ?? fx, tip?.y ?? fy, pl.aimAngle, WEAPONS[pl.weapon].recoil ?? 1);
          this.gunKick.set(i, gunKickOf(WEAPONS[pl.weapon].recoil ?? 1)); // #55
        }
        this.remoteFireCd.set(i, pl.fireCooldown);
      }
      body.setFrame(frameAt(ph, pArt.frames)).setDisplaySize(pSize, pSize).setAlpha(pl.away ? 0.35 : 1); // #35 a dropped survivor fades
      body.setPosition(px + kx, py + ky).setRotation(src.aimAngle - ART_FACING);
      if (src.downed) body.setTint(0x6a1418);
      else if (src.dash.timeLeft > 0) body.setTint(COLORS.dashTint);
      else if (!isLocal) body.setTint(TEAM_TINT[i % 4]);
      else if (this.myStyle.outfit !== undefined) body.setTint(this.myStyle.outfit); // #35 outfit
      else body.clearTint();

      let wpn = this.playerWeapons.get(i);
      if (!wpn) {
        wpn = this.add.image(0, 0, 'wpn_pistol').setOrigin(0.16, 0.5);
        this.playerWeapons.set(i, wpn);
      }
      const wdef = WEAPONS[src.weapon];
      const wskin = weaponSkin(src.weapon);
      // the weapon sits in the model's hands (measured from the rig), turned with the aim
      const hf = pArt.hand ?? [0.2, 0];
      const hx = hf[0] * pSize - (wdef.kind === 'melee' ? 6 : 0);
      const hy = hf[1] * pSize;
      const ca = Math.cos(src.aimAngle);
      const sa = Math.sin(src.aimAngle);
      wpn
        .setVisible(!src.downed)
        .setTexture(wskin.key)
        .setPosition(px + kx + ca * hx - sa * hy, py + ky + sa * hx + ca * hy)
        .setRotation(src.aimAngle);
      const camo = isLocal ? this.masteryCamo(src.weapon) : 0;
      if (wskin.tint !== null) wpn.setTint(wskin.tint);
      else if (camo) wpn.setTint(camo); // #35 weapon mastery camo
      else wpn.clearTint();
      this.setSpriteLength(wpn, WEAPON_LEN[wskin.key] ?? 28);

      // downed → pulsing revive ring showing progress
      let ring = this.reviveRings.get(i);
      if (pl.downed) {
        if (!ring) {
          ring = this.add.circle(0, 0, 24).setStrokeStyle(3, 0xffd45e, 0.8);
          this.reviveRings.set(i, ring);
        }
        ring.setVisible(true).setPosition(px, py).setStrokeStyle(3, 0xffd45e, 0.4 + 0.5 * pl.reviveProgress);
        ring.setRadius(20 + 12 * pl.reviveProgress);
      } else if (ring) {
        ring.setVisible(false);
      }

      // co-op teammate status floats above each ally (health bar + slot tag + downed state)
      if (players.length > 1 && !isLocal) this.drawTeammateStatus(i, pl, px, py);

      if (isLocal && src.dash.timeLeft > 0) {
        this.dashGhostCd -= dt;
        if (this.dashGhostCd <= 0) {
          this.dashGhostCd = 0.028;
          const ghost = this.add.image(px, py, 'player', body.frame.name).setRotation(body.rotation).setAlpha(0.35).setTint(COLORS.dashTint);
          ghost.setDisplaySize(body.displayWidth, body.displayHeight);
          this.tweens.add({ targets: ghost, alpha: 0, duration: 180, onComplete: () => ghost.destroy() });
        }
      }
    });
    for (const [i, s] of this.playerBodies) if (!seenP.has(i)) (s.destroy(), this.playerBodies.delete(i), this.playerPhase.delete(i), this.playerLastPos.delete(i));
    for (const [i, s] of this.playerWeapons) if (!seenP.has(i)) (s.destroy(), this.playerWeapons.delete(i));
    for (const [i, s] of this.reviveRings) if (!seenP.has(i)) (s.destroy(), this.reviveRings.delete(i));
    // retire teammate-status huds for slots no longer shown (solo, local, or dead)
    for (const [i, hud] of this.teammateHud) {
      if (players.length > 1 && i !== this.localIndex && players[i]?.alive) continue;
      hud.back.destroy();
      hud.fill.destroy();
      hud.name.destroy();
      this.teammateHud.delete(i);
    }

    // Darkness: every standing player's flashlight cone + glow cuts it (screen-space).
    const cam = this.cameras.main;
    // darkness-texture space: the texture sits at (darkX0, darkY0) on screen (sized for the widest zoom)
    const ox = cam.scrollX + this.darkX0;
    const oy = cam.scrollY + this.darkY0;
    const flicker = 1 + Math.sin(this.state.time * 13) * 0.012 + Math.sin(this.state.time * 47) * 0.008;
    // #35 special rounds: the fog eats the beam, a blackout deepens the dark (both eased)
    const sp = this.state.special;
    this.fogK += ((sp === 'fog' ? 1 : 0) - this.fogK) * smoothK(dt, 0.9);
    this.blackK += ((sp === 'blackout' ? 1 : 0) - this.blackK) * smoothK(dt, 0.6);
    const coneLen = FLASHLIGHT_RANGE * 1.12 * flicker * (1 - 0.42 * this.fogK);
    this.cfx.lights(this.state); // #35 machine glows, fire pools, lure blink → steadyLights
    this.trainFx?.update(this.state); // #45 the train's headlight + signal lamps → steadyLights
    this.darkRT.clear();
    this.darkRT.fill(0x04060c, DARKNESS_ALPHA + (0.96 - DARKNESS_ALPHA) * this.blackK); // a hair bluer: the grade turns it into a cold night
    const warm = (pool: Phaser.GameObjects.Image[], i: number, key: string, ox0: number): Phaser.GameObjects.Image => {
      let img = pool[i];
      if (!img) {
        img = this.add.image(0, 0, key).setOrigin(ox0, 0.5).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH_DARK + 0.2);
        pool[i] = img;
      }
      return img;
    };
    this.warmFlares.forEach((f) => f.setVisible(false));
    // the building's own lamps (baked with wall shadows; re-baked when a door opens)
    const tall: LightRect[] = [];
    const lowSolids: LightRect[] = [];
    for (const w of this.state.walls) (this.clutterKeys.has(`${w.x},${w.y},${w.w},${w.h}`) ? lowSolids : tall).push(w);
    for (const d of this.state.doors) if (!d.open) tall.push(d);
    for (const pr of this.state.props) if (pr.hp > 0) lowSolids.push(propRect(pr)); // #33 crates/barrels cast low shadows
    this.lightRig.setSolids(tall, lowSolids);
    const vw = cam.width / cam.zoom;
    const vh = cam.height / cam.zoom;
    const lampView = { x: cam.scrollX + (cam.width - vw) / 2, y: cam.scrollY + (cam.height - vh) / 2, w: vw, h: vh };
    // #33: lamps struggle while the horde is around them
    const enemies = this.state.enemies;
    this.lightRig.drawLamps(this.state.time, dt, this.state.powerOn, ox, oy, lampView, (x, y) => {
      let n = 0;
      for (const e of enemies) if ((e.pos.x - x) ** 2 + (e.pos.y - y) ** 2 < 420 * 420 && ++n >= 5) break;
      return n / 5;
    }, sp === 'blackout' ? 0 : 1);
    this.fogFx(dt);
    this.burnEmbers(dt, lampView);
    // every standing survivor's flashlight + halo, occluded by walls / clutter / doors
    // (+ placed barricades, which are low objects too)
    const lowAll = lowSolids.slice();
    for (const dp of this.state.deployables)
      if (dp.kind === 'barricade' && (dp.hp ?? 0) > 0) lowAll.push({ x: dp.x - BARRICADE_SIZE / 2, y: dp.y - BARRICADE_SIZE / 2, w: BARRICADE_SIZE, h: BARRICADE_SIZE });
    const lit = new Set<number>();
    players.forEach((pl, i) => {
      if (!pl.alive) return;
      const src = srcOf(i, pl);
      const { x: px, y: py } = posOf(i, pl);
      const coneW = 2 * Math.tan(FLASHLIGHT_HALF_ANGLE) * coneLen * 1.35;
      this.lightRig.flashlight(i, px, py, src.downed ? null : src.aimAngle, coneLen, coneW, AMBIENT_RADIUS, tall, lowAll, ox, oy, 0.13 * flicker, i === this.localIndex ? this.myStyle.light : undefined);
      lit.add(i);
    });
    this.lightRig.endFrame(lit);
    this.ambientFx(dt, lx, ly, renderLocal, coneLen, lampView);
    let fi = 0;
    for (const pulse of this.lightPulses) {
      pulse.life -= dt;
      const k = Math.max(0, pulse.life / pulse.max);
      const s = pulse.size * (0.6 + 0.4 * k);
      this.glowImg.setPosition(pulse.x - ox, pulse.y - oy).setDisplaySize(s, s).setAlpha(k);
      this.darkRT.erase(this.glowImg);
      // muzzle flashes / explosions flare warm over the dark (a cheap stand-in for bloom)
      if (fi < 10) {
        warm(this.warmFlares, fi++, 'light_glow', 0.5)
          .setPosition(pulse.fx ?? pulse.x, pulse.fy ?? pulse.y)
          .setDisplaySize(s * 0.9, s * 0.9)
          .setTint(pulse.tint ?? 0xffa850)
          .setAlpha(0.32 * k)
          .setVisible(true);
      }
    }
    this.lightPulses = this.lightPulses.filter((f) => f.life > 0);
    for (const L of this.steadyLights) {
      this.glowImg.setPosition(L.x - ox, L.y - oy).setDisplaySize(L.size, L.size).setAlpha(L.alpha);
      this.darkRT.erase(this.glowImg);
      if (fi < 14 && L.tint !== undefined) {
        warm(this.warmFlares, fi++, 'light_glow', 0.5).setPosition(L.x, L.y).setDisplaySize(L.size * 0.8, L.size * 0.8).setTint(L.tint).setAlpha(0.22 * L.alpha).setVisible(true);
      }
    }
    this.feedDepth(players, srcOf, posOf, coneLen, dt);
    this.steadyLights.length = 0;
    const x = lx;
    const y = ly;

    this.state.doors.forEach((d, i) => {
      this.doorSprites[i]
        .setTexture(d.open ? 'door_open' : 'door_closed')
        .setAlpha(d.open ? 0.6 : 1)
        .setVisible(!(this.walls3d?.enabled ?? false)); // #45 in 3D the block / its rolled-up shutter is the door
      this.sizeDoor(this.doorSprites[i], d);
    });

    const solids = mapSolids(this.state);
    const eye = { x: fx, y: fy }; // #45 a spectator sees what the watched teammate sees
    // Off-screen entities can never be seen — skip their LOS raycasts entirely.
    const view = cam.worldView;
    const onScreen = (ex: number, ey: number): boolean =>
      ex > view.x - 90 && ex < view.right + 90 && ey > view.y - 90 && ey < view.bottom + 90;

    // Melee swing wedge (local player).
    const def = WEAPONS[renderLocal.weapon];
    if (def.kind === 'melee' && renderLocal.meleeSwing > 0) {
      const halfArcDeg = ((def.arc ?? 0) * 180) / Math.PI;
      const aimDeg = (renderLocal.aimAngle * 180) / Math.PI;
      this.meleeArc
        .setPosition(x, y)
        .setRadius(def.range ?? 40)
        .setStartAngle(aimDeg - halfArcDeg)
        .setEndAngle(aimDeg + halfArcDeg)
        .setVisible(true);
    } else {
      this.meleeArc.setVisible(false);
    }

    this.trackExplosions();
    this.syncProps(dt);

    // Projectiles: bullets as hot tracers, the wonder weapons as energy bolts, Dragon's
    // Breath as fire pellets, acid as glowing globs — all additive ABOVE the dark so a
    // shot reads in the black. Only RPG rounds are sprites (rockets).
    this.drawProjectiles();
    this.syncSprites(
      this.rocketSprites,
      this.state.bullets
        .filter((b) => b.splashRadius > 0 && (b.wpn === 'rpg' || b.wpn === undefined))
        .map((b) => ({
          id: b.id,
          ...this.shotAt(b), // #53 out of the launcher, at its height
          texture: 'rocket',
          height: 12,
          rotation: Math.atan2(b.vel.y, b.vel.x) - ART_FACING,
          visible: true,
        })),
    );

    // Enemies: sprite per type, facing their motion with a walk sway, hidden without line of sight.
    const guest = this.role === 'guest';
    if (guest) {
      const live = new Set(this.state.enemies.map((e) => e.id));
      for (const id of this.smoothEnemy.keys()) if (!live.has(id)) this.smoothEnemy.delete(id);
    }
    this.volatileIds.clear();
    // Rapid strobe drives the stalker's lunge tell — a menacing flicker, not a flat block.
    const windupStrobe = Math.sin(this.state.time * 42) > -0.35;
    this.syncSprites(
      this.enemySprites,
      this.state.enemies.map((e) => {
        const sp = guest ? this.smooth(this.smoothEnemy, e.id, e.pos.x, e.pos.y, dt) : e.pos;
        if (e.affix === 'volatile') this.volatileIds.add(e.id); // detonates on death (like a boomer)
        const winding = (e.windup ?? 0) > 0;
        const zdef = ZOMBIES[e.type];
        const art = CHAR_ART[e.type];
        const ph0 = this.enemyPhase.get(e.id) ?? seedPhase(e.id);
        const ph = stepPhase(ph0, Math.hypot(e.vel.x, e.vel.y) / zdef.speed, art.loopSec, dt * GAME_SPEED);
        this.enemyPhase.set(e.id, ph);
        if (this.scape && footfall(ph0, ph)) this.scape.enemyStep(e.type, sp.x, sp.y, lx, ly);
        // claws at whoever it's touching (or winding up a special): the attack loop, facing them
        let prey: PlayerState | undefined;
        if (art.attack) {
          const reach = zdef.radius + PLAYER_RADIUS + 16;
          prey = players.find((p) => isUp(p) && Math.hypot(p.pos.x - e.pos.x, p.pos.y - e.pos.y) < reach);
        }
        const attacking = !!art.attack && (!!prey || winding || (e.boss?.telegraph ?? 0) > 0);
        let aph = this.enemyAtk.get(e.id) ?? 0;
        aph = attacking ? (aph + (dt * GAME_SPEED) / attackLoopSec(art)) % 1 : 0;
        this.enemyAtk.set(e.id, aph);
        // the moment it goes for you: a short bark in its own voice (globally rate-limited)
        if (attacking && !this.attackingIds.has(e.id)) {
          this.attackingIds.add(e.id);
          if (this.barkCd <= 0) {
            this.scape?.attackBark(e.type, sp.x, sp.y);
            this.barkCd = 0.25;
          }
        } else if (!attacking) this.attackingIds.delete(e.id);
        const baseSize = charFrameSize(e.type, zdef.radius);
        const face = prey ? Math.atan2(prey.pos.y - e.pos.y, prey.pos.x - e.pos.x) - ART_FACING
          : (e.vel.x || e.vel.y) ? Math.atan2(e.vel.y, e.vel.x) - ART_FACING : 0;
        const st = this.stagger.get(e.id);
        if (st) {
          const k = Math.exp(-dt / 0.075);
          st.x *= k;
          st.y *= k;
          st.r *= k;
          if (Math.abs(st.x) + Math.abs(st.y) < 0.2) this.stagger.delete(e.id);
        }
        return {
        id: e.id,
        x: sp.x + (st?.x ?? 0),
        y: sp.y + (st?.y ?? 0),
        texture: attacking ? `${e.type}_attack` : e.type,
        height: zdef.radius * 4.7,
        size: attacking ? baseSize * art.attack!.scale : baseSize,
        frame: attacking ? Math.floor(aph * art.attack!.frames) % art.attack!.frames : frameAt(ph, art.frames),
        rotation: face + (st?.r ?? 0),
        visible: onScreen(e.pos.x, e.pos.y) && segmentClear(eye, e.pos, solids),
        // Hit-flash (white) always wins so hits stay readable; then boss telegraph;
        // then the special wind-up tells: stalker strobes red (about to pounce),
        // spitter glows acid-green (charging a glob you can still sidestep).
        tintFill: e.hitFlash > 0 ? 0xffffff
          : e.boss && e.boss.telegraph > 0 ? COLORS.telegraphTint
          : winding && e.type === 'stalker' && windupStrobe ? COLORS.stalkerWindup
          : winding && e.type === 'spitter' ? COLORS.spitterCharge
          : undefined,
        // elite colour-code (colour-blind-safe remap when a mode is on) — hit-flash still wins
        tint: e.affix ? affixTint(e.affix, AFFIXES[e.affix].tint, this.settings.colorblind) : undefined,
        wobble: e.boss ? 0.012 : 0.03, // a hint of sway on top of the real walk cycle
        };
      }),
      (lastX, lastY, id, img) => {
        this.tweens.killTweensOf(img); // stop any in-flight impact-punch before the sprite dies
        const deadType = img.texture.key.replace(/_attack$/, ''); // an attacking zombie wears its attack sheet
        const bigKill = ['brute', 'bloater', 'screamer', 'armored', 'butcher', 'broodmother', 'warden'].includes(deadType) || this.state.crits.some((c) => c.kill && Math.hypot(c.x - lastX, c.y - lastY) < 40);
        this.killPunch(bigKill);
        this.enemyPhase.delete(id);
        this.attackingIds.delete(id);
        this.stagger.delete(id);
        this.scape?.death(deadType as EnemyType, lastX, lastY, !!ZOMBIES[deadType as EnemyType]?.boss);
        if (deadType === 'boomer' || this.volatileIds.has(id)) this.boomerExplode(lastX, lastY); // detonates on death
        this.spawnGore(lastX, lastY, killFeel); // pool + flying flesh/bone gibs, sprayed by weapon heft
        this.enemyAtk.delete(id);
        // #51 the 3D cast plays its own death and leaves the body where it fell
        if (this.chars3dLive() && this.chars3d!.has(deadType)) {
          this.corpses3d.push({ key: `c${id}`, type: deadType, x: lastX, y: lastY, face: img.rotation + ART_FACING, t: this.state.time });
          if (this.corpses3d.length > CORPSES_3D) this.corpses3d.shift();
          return;
        }
        // corpse: the model's own fall plays out, then its final pose stays behind,
        // blood-darkened, and slowly soaks away
        const type = deadType;
        const art = CHAR_ART[type];
        const radius = ZOMBIES[type as EnemyType]?.radius ?? 13;
        const deathKey = `${type}_death`;
        if (art?.death && this.textures.exists(deathKey)) {
          const d = art.death;
          const corpse = this.add
            .image(lastX, lastY, deathKey, 0)
            .setRotation(img.rotation + (Math.random() - 0.5) * 0.2)
            .setAlpha(0.97)
            .setDepth(DEPTH_BLOOD + 0.1);
          const size = charFrameSize(type, radius) * d.scale;
          corpse.setDisplaySize(size, size);
          const fall = { f: 0 };
          this.tweens.add({
            targets: fall,
            f: d.frames - 1,
            duration: DEATH_PLAY_SEC * 1000,
            ease: 'Quad.easeIn',
            onUpdate: () => corpse.setFrame(Math.round(fall.f), false, false),
            onComplete: () => {
              corpse.setTint(0x8a6a68);
              this.tweens.add({ targets: corpse, alpha: 0, delay: 1500, duration: 9500, onComplete: () => corpse.destroy() });
            },
          });
        } else {
          const deadKey = `${type}_dead`;
          const corpse = this.add
            .image(lastX, lastY, this.textures.exists(deadKey) ? deadKey : type)
            .setRotation(img.rotation + (Math.random() - 0.5) * 0.6)
            .setTint(0x8a6a68)
            .setAlpha(0.95)
            .setDepth(DEPTH_BLOOD + 0.1);
          const k = art ? charFrameSize(type, radius) / art.frame : 1;
          if (art) corpse.setDisplaySize(art.deadW * k, art.deadH * k);
          else corpse.setDisplaySize(img.displayWidth, img.displayHeight);
          this.tweens.add({ targets: corpse, alpha: 0, duration: 11000, onComplete: () => corpse.destroy() });
        }
      },
    );
    this.syncAffixAuras(); // pulsing elite glow rings behind affixed enemies
    this.syncHighContrastOutlines(); // bright ring around every enemy when high-contrast is on
    this.syncDangerAuras(); // pulsing "about to blow" rings behind boomers / volatile elites
    this.syncTelegraphAudio(); // tension cue on the rising edge of a stalker / spitter wind-up
    this.cfx.update(this.state, dt, lp); // #35 thrown / fire / status / zaps / perk badges
    this.qfx.update(this.state, lp); // #35 the main quest
    if (this.state.quest?.step === 'done') this.questDone = true;

    this.updateShadows(); // #43
    this.feedChars3d(players, srcOf, posOf, dt); // #51
    // Loot: weapon drops show the actual weapon, ammo shows the ammo box.
    this.syncSprites(
      this.lootSprites,
      this.state.loot.map((l) => ({
        id: l.id,
        x: l.pos.x,
        y: l.pos.y,
        texture: l.kind === 'health' ? 'health' : 'ammo',
        height: 26,
        rotation: 0,
        visible: onScreen(l.pos.x, l.pos.y) && segmentClear(eye, l.pos, solids),
      })),
    );

    // HP bar: a white "damage chip" lingers where the HP was, then drains to the new value.
    const hpFrac = Math.max(0, Math.min(1, lp.hp / effectiveMaxHp(this.state)));
    if (hpFrac < this.hpShown - 1e-4) this.hpChipHold = 0.45;
    this.hpShown = hpFrac;
    if (this.hpChip < hpFrac) this.hpChip = hpFrac;
    else if ((this.hpChipHold -= dt) <= 0) this.hpChip = Math.max(hpFrac, this.hpChip - dt * 0.8);
    const low = hpFrac < 0.3 && lp.hp > 0;
    const beat = 0.5 + 0.5 * Math.sin(this.state.time * 9);
    this.hpG.clear();
    drawBar(this.hpG, 16, 16, 238, 16, hpFrac, this.settings.highContrast ? 0xff4d4d : low ? 0xff2f2f : 0xd83a3f, { ticks: 10,
      chip: this.hpChip,
      chipColor: 0xffe3e3,
      glow: low ? 0.18 + 0.22 * beat : 0,
    });
    this.hpText.setText(String(Math.max(0, Math.ceil(lp.hp)))).setColor(low ? '#ff8f8f' : '#ffffff');
    // A9: Zed-Time charge meter — fills with kills, glows [X] READY when full,
    // and shows the live countdown while the slow-mo window is running.
    const zc = Math.max(0, Math.min(1, this.state.zedCharge));
    this.zedG.clear();
    if (this.state.zedTime > 0) {
      drawBar(this.zedG, 16, 37, 238, 8, 1, 0x8affff, { glow: 0.3 });
      this.zedMeterLabel.setText(`ZED-TIME ${this.state.zedTime.toFixed(1)}s`).setColor('#8affff').setAlpha(1);
    } else if (zc >= 1) {
      const glow = 0.55 + 0.45 * Math.sin(this.state.time * 6);
      drawBar(this.zedG, 16, 37, 238, 8, 1, 0x6fd0ff, { glow: 0.15 + 0.25 * glow });
      this.zedMeterLabel.setText(this.touch.active ? 'ZED READY' : 'ZED READY  [X]').setColor('#bfe8ff').setAlpha(0.6 + 0.4 * glow);
    } else {
      drawBar(this.zedG, 16, 37, 238, 8, zc, 0x3d7bff);
      this.zedMeterLabel.setText(`ZED ${Math.floor(zc * 100)}%`).setColor('#6f9fd0').setAlpha(1);
    }
    const w = this.state.wave;
    const intermission = w.phase === 'intermission';
    const status = intermission ? `NEXT WAVE · ${Math.ceil(w.timer)}` : `${this.state.enemies.length} LEFT · ${w.killsThisWave} KILLS`;
    const squad = this.state.players.filter((q) => q.alive).length;
    const squadTag = (this.role === 'solo' ? '' : ` · SQUAD ${squad}`) + (this.state.difficulty !== 'normal' ? ` · ${DIFFICULTY[this.state.difficulty].label}` : '');
    this.waveNum.setText(String(w.index));
    this.hud.setText(`${status}${squadTag}`).setColor(this.settings.highContrast ? '#ffffff' : intermission ? '#8fef9f' : '#ff9e8f');

    // magazine readout: loaded (big) + reserve (small); melee shows nothing, chainsaw its fuel
    const size = magSize(this.state, def);
    const total = def.startAmmo === undefined ? Infinity : Math.max(0, Math.ceil(lp.ammo[def.id] ?? 0));
    const loaded = size ? loadedRounds(this.state, lp, def) : total;
    const ammo = def.kind === 'melee' && def.startAmmo === undefined ? '' : loaded === Infinity ? '∞' : String(loaded);
    const reserve = !size ? '' : total === Infinity ? '/ ∞' : `/ ${Math.max(0, total - loaded)}`;
    const reloading = !!size && lp.reloadW === def.id;
    // owned weapons render as chips beside the panel (tap / click / number keys)
    this.updateWeaponChips(lp);
    const hudSkin = weaponSkin(lp.weapon);
    // HUD shows a clean light silhouette of the render (a black pistol vanishes on the dark
    // glass otherwise); the skin's rarity tint, when there is one, colours the silhouette.
    this.weaponIcon.setTexture(hudSkin.key).setTintFill(hudSkin.tint ?? (this.masteryCamo(lp.weapon) || 0xdde3ea));
    this.setSpriteFit(this.weaponIcon, 36, 28);
    // B7 — show the held weapon's Pack-a-Punch tier ("SMG ✦II") so the chase is legible.
    const tier = this.state.papTier[lp.weapon] ?? 0;
    const elem = this.state.papElem[lp.weapon]; // #35 the round its first pack rolled
    const papTag = tier > 0 ? `PACK-A-PUNCH ${PAP_ROMAN[tier]}${elem ? ` · ${ELEMENT_NAME[elem]}` : ''}` : '';
    // A6 — show unspent catalysts so the player knows an evolution is fuelled.
    const cat = lp.catalysts > 0 ? `CATALYST ×${lp.catalysts}` : '';
    this.weaponHud.setText(def.name.toUpperCase());
    this.weaponTags
      .setText(reloading ? 'RELOADING' : [papTag, cat].filter(Boolean).join('  ·  ') || (def.kind === 'melee' ? 'MELEE' : 'AMMO'))
      .setColor(reloading ? '#ffc04a' : '#c9a86a');
    const lowAmmo = size ? loaded <= Math.max(1, Math.floor(size * 0.25)) : ammo !== '∞' && Number(ammo) <= 10;
    this.ammoText.setText(ammo).setColor(reloading ? '#8a8f96' : lowAmmo ? '#ff8f8f' : '#ffffff');
    this.reserveText.setText(reserve).setColor(total !== Infinity && total - loaded <= 0 ? '#ff8f8f' : '#9aa6b5');

    const boss = this.state.enemies.find((e) => e.boss);
    if (boss) {
      const bdef = ZOMBIES[boss.type];
      this.bossG.clear().setVisible(true);
      drawBar(this.bossG, 480 - 190, 82, 380, 11, Math.max(0, boss.hp / bdef.hp), 0xd92e48, { glow: 0.2 });
      this.bossLabel.setText(bdef.name.toUpperCase()).setLetterSpacing(4).setVisible(true);
    } else if (this.bossG.visible) {
      this.bossG.setVisible(false);
      this.bossLabel.setVisible(false);
    }

    // cash: thousands separators + a little pop whenever it goes up
    if (this.state.cash !== this.lastCash) {
      if (this.lastCash >= 0 && this.state.cash > this.lastCash) {
        // COD-style points popup rising from the cash readout
        const gain = this.state.cash - this.lastCash;
        const pop = this.add
          .text(this.cashHud.x + this.cashHud.width + 10, this.cashHud.y + 4, `+${money(gain)}`, { fontFamily: DISPLAY, fontSize: '17px', color: '#b8ffcc', fontStyle: 'bold' })
          .setScrollFactor(0)
          .setDepth(DEPTH_HUD + 1)
          .setShadow(0, 1, '#000000', 3, false, true);
        this.tweens.add({ targets: pop, y: pop.y - 26, alpha: 0, duration: 700, ease: 'Quad.easeOut', onComplete: () => pop.destroy() });
        this.tweens.killTweensOf(this.cashHud);
        this.cashHud.setScale(1.16);
        this.tweens.add({ targets: this.cashHud, scale: 1, duration: 220, ease: 'Quad.easeOut' });
      }
      this.lastCash = this.state.cash;
      this.cashHud.setText(`$${money(this.state.cash)}`);
    }

    // Downed feedback: dark vignette + a centered prompt showing self-revive state.
    if (lp.downed && lp.alive) {
      this.downOverlay.setAlpha(0.34);
      const pct = Math.floor(lp.reviveProgress * 100);
      const charges = lp.selfReviveCharges;
      const line =
        this.role === 'solo'
          ? charges > 0
            ? `DOWNED — QUICK REVIVE ${pct}%\nself-revives left: ${charges}`
            : `DOWNED — NO REVIVES LEFT\nbleeding out: ${Math.ceil(lp.bleedout)}s`
          : `DOWNED — WAIT FOR A TEAMMATE\nbleeding out: ${Math.ceil(lp.bleedout)}s`;
      this.downedHud.setText(line).setVisible(true);
    } else {
      this.downOverlay.setAlpha(0);
      this.downedHud.setVisible(false);
    }

    if (this.dailyHud) this.dailyHud.setText(`DAILY · ${this.seed}   SCORE ${this.runScore()}`);
    this.updateShopUI();
    this.updateDraftUI();
    this.updateExtractionHud(dt);
    this.updateObjectiveHud(); // A8: extraction "exit opens in N" hint + defend generator + HP bar
    this.updateCodRender();
    this.updateDeployRender(); // A7: barricades (+hp bars), traps, build bar + placement preview
    this.syncPings(); // world-space co-op ping markers
    this.updateThreatArrows(); // screen-edge arrows toward off-screen bosses/hounds

    if (this.state.gameOver && !this.overlay) {
      if (this.role === 'solo' && !this.bench) clearRun(); // #45 a finished run can't be continued
      // Meta-progression: award run currency exactly once (the !this.overlay guard —
      // the overlay is created just below and gates this whole block per run). Stored
      // in the localStorage profile, OUTSIDE GameState / the netcoded snapshot.
      const reward = runReward(this.state.wave.index, this.state.totalKills);
      addCurrency(reward);
      // #35 progression: fold the run into the saved profile (XP, stats, mastery, challenges)
      const facts = this.tracker.facts(this.state, this.localIndex, this.chain.best, (this.time.now - this.runStartMs) / 1000, this.questDone);
      const folded = foldRun(this.progress, facts, new Date());
      // #45 the run log: where it ended, what got you, which wave
      if (!this.bench) {
        const me = this.local();
        addRun({
          at: new Date().toISOString(),
          map: this.mapId,
          mode: this.state.mode,
          diff: this.state.difficulty ?? 'normal',
          coop: this.role !== 'solo',
          wave: this.state.wave.index,
          kills: me.stats?.kills ?? 0,
          secs: Math.round((this.time.now - this.runStartMs) / 1000),
          won: !!this.state.won,
          by: me.downedBy,
          room: roomAt(me.pos.x, me.pos.y)?.name,
        });
      }
      const summary = folded.summary;
      summary.achievements = [...new Set([...this.runAch, ...summary.achievements])];
      if (!this.bench) {
        this.progress = folded.next;
        saveProgress(this.progress);
        if (summary.currency > 0) addCurrency(summary.currency);
      }
      const won = this.state.won;
      haptic(won ? 'success' : 'error');
      // A8: mode-flavoured end-screen headline. Defend: DEFENDED! / GENERATOR LOST;
      // extraction + endless keep the existing YOU ESCAPED / YOU DIED.
      const genLost = this.state.mode === 'defend' && !!this.state.objective && this.state.objective.hp <= 0;
      const head = won
        ? this.state.mode === 'defend'
          ? 'DEFENDED!'
          : this.state.quest?.step === 'done'
            ? this.state.quest.kind === 'lasttrain' ? 'LAST TRAIN OUT' : 'SIGNAL SENT'
            : 'YOU ESCAPED'
        : genLost
          ? 'GENERATOR LOST'
          : 'YOU DIED';
      const seeded = !!this.seed;
      // Seeded run: compute the score, persist the local best for this seed, and
      // surface both on the end screen (+ a copyable seed for sharing a run).
      const scoreLines = seeded
        ? (() => {
            const score = this.runScore();
            const best = recordScore(this.seed!, score);
            return `\n\nSCORE ${score}    BEST ${best}\n${this.seed}`;
          })()
        : '';
      // #33: who did what — awards in co-op, your numbers in solo
      const stats = this.state.players.map((q) => q.stats);
      const awardText =
        this.state.players.length > 1
          ? runAwards(stats)
              .map((a) => `${a.title}   ${a.slot === this.localIndex ? 'YOU' : `P${a.slot + 1}`}  ·  ${a.value}`)
              .join('\n')
          : soloSummary(stats[0], this.chain.best);
      const dim = this.add.rectangle(480, 270, 960, 540, 0x020306, 0).setScrollFactor(0).setDepth(DEPTH_HUD - 0.5);
      this.fullRects.push(dim);
      this.tweens.add({ targets: dim, fillAlpha: 0.6, duration: 600 });
      // #35: one column, top to bottom — headline, who-did-what, the XP block, the buttons
      let y = seeded ? 54 : 78;
      this.overlay = this.add
        .text(480, y, `${head}${scoreLines}`, {
          fontFamily: DISPLAY,
          fontSize: seeded ? '34px' : '60px',
          color: won ? '#7dffa0' : '#e03c3c',
          fontStyle: 'bold',
          align: 'center',
        })
        .setLetterSpacing(seeded ? 4 : 10)
        .setOrigin(0.5, 0)
        .setScrollFactor(0)
        .setDepth(DEPTH_HUD);
      this.pin(this.overlay, 'mc');
      y += this.overlay.height + 8;
      if (awardText) {
        const lines = awardText.split('\n').length;
        const at = this.add
          .text(480, y, awardText, { fontFamily: DISPLAY, fontSize: lines > 1 ? '14px' : '16px', color: '#ffcf7a', fontStyle: 'bold', align: 'center', lineSpacing: 2 })
          .setLetterSpacing(2)
          .setOrigin(0.5, 0)
          .setScrollFactor(0)
          .setDepth(DEPTH_HUD)
          .setAlpha(0);
        this.pin(at, 'mc');
        this.tweens.add({ targets: at, alpha: 1, delay: 450, duration: 500 });
        this.awardH = lines * 19;
        y += this.awardH + 12;
      }
      y += this.progressUi.endPanel(y, summary) + 10;
      this.relayout();
      // Touch-first end-screen actions (R still restarts on desktop).
      const btnY = Math.min(512, y + (seeded ? 62 : 26));
      const kb = !this.touch.active;
      this.makeButton(480 - 220, btnY, 200, 46, `↻ ${won ? 'PLAY AGAIN' : 'RESTART'}${kb ? '  [R]' : ''}`, 0x7dffa0, () => this.restartRun());
      // #45 the share card: made now (the last frame + the numbers), shared on the tap
      const me = this.local();
      const card = this.prepareShareCard({
        head: head.split('\n')[0],
        won: !!won,
        wave: this.state.wave.index,
        kills: me.stats?.kills ?? 0,
        secs: Math.round((this.time.now - this.runStartMs) / 1000),
        map: MAP_NAME[this.mapId],
        diff: (this.state.difficulty ?? 'normal').toUpperCase(),
        coop: this.role !== 'solo',
        cause: me.downedBy ? `${causeLabel(me.downedBy)} IN ${roomLabel(roomAt(me.pos.x, me.pos.y)?.name)}` : undefined,
        level: levelFromXp(this.progress.xp).level,
        title: styleItem('title', this.progress.style.title).name,
        seed: this.seed ?? undefined,
        score: this.seed ? this.runScore() : undefined,
        font: DISPLAY,
      });
      const doShare = (): void => {
        const label = shareBtn.getAt(1) as Phaser.GameObjects.Text;
        const go = (c: { blob: Blob; b64: string } | null): void => {
          if (!c) return void label.setText('✕ NO CARD');
          void shareImage(c.blob, c.b64, 'deadlight-run.png', `Deadlight — ${head.split('\n')[0]} on wave ${this.state.wave.index}`).then((r) => {
            label.setText(r === 'saved' ? '✓ SAVED' : r === 'failed' ? '✕ TRY AGAIN' : '⇪ SHARE');
          });
        };
        if (this.shareCard) go(this.shareCard);
        else void card.then(go);
      };
      const shareBtn = this.makeButton(480, btnY, 200, 46, '⇪ SHARE', 0xffc46a, doShare);
      // ?sharetest — the simulator check presses SHARE by itself once the card is ready
      if (new URLSearchParams(window.location.search).has('sharetest')) void card.then(() => this.time.delayedCall(400, doShare));
      this.makeButton(480 + 220, btnY, 200, 46, '⌂ LOBBY', 0x8fc4ff, () => this.backToLobby());
      if (seeded) {
        // tap-to-copy the seed string so players can share/challenge a run
        const copy = this.makeButton(480, y + 18, 260, 32, '⧉ COPY SEED', 0x8affbf, () => {
          void navigator.clipboard?.writeText(this.seed!);
          (copy.getAt(1) as Phaser.GameObjects.Text).setText('✓ SEED COPIED');
        });
      }
      this.relayout();
      if (won) this.banner(this.state.mode === 'defend' ? 'GENERATOR DEFENDED' : this.state.quest?.step === 'done' ? 'YOU MADE IT OUT' : 'EXTRACTION COMPLETE', '#7dffa0');
    }

    this.drawMinimap();
  }

  /** Show/refresh the between-wave shop (intermission only, not during a draft). */
  private updateShopUI(): void {
    const open = this.state.wave.phase === 'intermission' && !this.state.perkDraft && !this.state.gameOver && !this.reconnect; // (#35 not while the link is down)
    this.shopRoot.setVisible(open);
    if (!open) return;
    const ptr = this.toBase(this.input.activePointer.x, this.input.activePointer.y);
    this.shopButtons.forEach((b, bi) => {
      const hovered = GameScene.hit(ptr.x, ptr.y, this.shopHit[bi]);
      let name: string;
      let price: number;
      let afford: boolean;
      if (b.def === 'turret') {
        const kits = this.state.quest?.turretKits ?? 0;
        name = kits > 0 ? `Sentry Turret  kit ×${kits}` : 'Sentry Turret  (workbench)';
        price = 0;
        afford = kits > 0 && deployCount(this.state, 'turret') < deployMax('turret');
      } else if (b.def) {
        const n = deployCount(this.state, b.def);
        const max = deployMax(b.def);
        name = `${b.def === 'barricade' ? 'Barricade' : 'Shock Trap'}  ${n}/${max}`;
        price = deployCost(b.def);
        afford = this.state.cash >= price && n < max;
      } else {
        const item = SHOP[b.item];
        name = item.name;
        price = item.cost;
        afford = this.state.cash >= price;
      }
      b.label.setText(name);
      b.cost.setText(b.def === 'turret' ? (afford ? 'FREE' : '—') : `$${price}`);
      b.label.setColor(afford ? '#e6eee8' : '#5f6a64');
      b.cost.setColor(afford ? (b.def ? '#ffd88a' : '#7dffa0') : '#5f6a64');
      const accent = b.def ? 0xffcf7a : 0x7dffa0;
      b.bg.paint(
        !afford
          ? { ...GLASS, fillAlpha: 0.42, strokeAlpha: 0.05, radius: 10, sheen: 0 }
          : hovered
            ? { fill: 0x15241b, fillAlpha: 0.95, stroke: accent, strokeAlpha: 0.85, strokeWidth: 2, radius: 10, sheen: 0.06 }
            : { ...GLASS, fillAlpha: 0.75, stroke: accent, strokeAlpha: 0.28, strokeWidth: 1.5, radius: 10 },
      );
    });
  }

  /** Show/refresh the perk-draft cards while a draft is pending. */
  private updateDraftUI(): void {
    const draft = this.state.perkDraft;
    const open = !!draft && !this.state.gameOver;
    this.draftRoot.setVisible(open);
    if (!open || !draft) return;
    const ptr = this.toBase(this.input.activePointer.x, this.input.activePointer.y);
    const canBanish = this.state.cash >= BANISH_COST;
    // B6 rarity tint: common grey/green, rare blue, legendary gold (border + title + label)
    const RARITY = {
      common: { hex: 0x3ea45a, css: '#8fef9f' },
      rare: { hex: 0x4a8fe0, css: '#8fc4ff' },
      legendary: { hex: 0xffd45e, css: '#ffe08a' },
    } as const;
    this.draftCards.forEach((card, i) => {
      const opt = draft[i];
      const id = opt?.id as PerkId | undefined;
      const shown = !!(id && opt);
      card.bg.setVisible(shown);
      if (id && opt) {
        const rc = RARITY[opt.rarity];
        card.bg.paint({ fill: 0x0b1016, fillAlpha: 0.95, stroke: rc.hex, strokeAlpha: 0.95, strokeWidth: 2.5, radius: 16, sheen: 0.05, band: rc.hex, bandAlpha: 0.16 });
        card.title.setColor(rc.css);
      }
      card.title.setVisible(shown).setText(id ? PERKS[id].name : '');
      const lvl = id ? this.state.perks[id] ?? 0 : 0;
      const n = opt ? LEVELS_FOR[opt.rarity] : 0;
      card.body
        .setVisible(shown)
        .setText(id && opt ? `${PERKS[id].desc}\n\n${opt.rarity.toUpperCase()}  +${n} lvl${lvl > 0 ? `  ·  owned ×${lvl}` : ''}` : '');
      // banish ✕: bright when affordable + hovered, dim otherwise
      const bHover = canBanish && !!this.banishHit[i] && GameScene.hit(ptr.x, ptr.y, this.banishHit[i]);
      card.banish.setVisible(shown).setColor(!canBanish ? '#4a3d3b' : bHover ? '#ff7a6e' : '#c0554d');
    });
    // reroll button: cost label + affordability styling
    const cost = rerollCost(this.state);
    const afford = this.state.cash >= cost;
    const rHover = !!this.rerollHit && GameScene.hit(ptr.x, ptr.y, this.rerollHit);
    this.rerollBtn.label.setText(`REROLL  $${cost}`).setColor(afford ? '#cfe8d4' : '#5a6b60');
    this.rerollBtn.bg.paint(
      !afford
        ? { ...GLASS, fillAlpha: 0.4, strokeAlpha: 0.05, radius: 21, sheen: 0 }
        : { fill: rHover ? 0x15241b : 0x0a0e14, fillAlpha: 0.9, stroke: 0x7dffa0, strokeAlpha: rHover ? 0.9 : 0.45, strokeWidth: 2, radius: 21, sheen: 0.06 },
    );
  }

  /** Final-wave escape objective: world beacon, off-screen arrow, and hold bar. */
  private updateExtractionHud(dt: number): void {
    const ex = this.state.extraction;
    const on = !!ex && !this.state.gameOver;
    this.extractBeacon.setVisible(on);
    this.extractArrow.setVisible(on);
    this.extractBarBack.setVisible(on);
    this.extractBarFill.setVisible(on);
    this.extractLabel.setVisible(on);
    if (!ex) return;
    const pulse = 0.06 + 0.06 * (0.5 + 0.5 * Math.sin(this.state.time * 4));
    this.extractBeacon.setPosition(ex.x, ex.y).setFillStyle(0x2effa0, pulse).setStrokeStyle(3, 0x38ffb0, 0.85);
    const frac = ex.progress / EXTRACT_HOLD;
    this.extractBarFill.width = 360 * Math.max(0, Math.min(1, frac));
    // arrow points from screen center toward the exit (hidden when it's on screen)
    const cam = this.cameras.main;
    const onScreen = cam.worldView.contains(ex.x, ex.y);
    this.extractArrow.setVisible(on && !onScreen);
    if (!onScreen) {
      const lp = this.local();
      const ang = Math.atan2(ex.y - lp.pos.y, ex.x - lp.pos.x);
      const at = place(this.lay, 'tc', 480 + Math.cos(ang) * 150, 176 + Math.sin(ang) * 26);
      this.extractArrow.setPosition(at.x, at.y).setRotation(ang + Math.PI / 2);
    }
    this.extractLabel.setText(
      frac >= 1 ? 'ESCAPING…' : onScreen ? `HOLD THE EXIT  ${Math.floor(frac * 100)}%` : 'REACH THE EXIT — follow the arrow',
    );
    void dt;
  }

  /**
   * A8 objective modes. Extraction: before the exit opens, show a "EXIT OPENS IN N
   * WAVES" hint (the beacon/bar are the existing extraction HUD, driven separately).
   * Defend: render the generator body + glow + a floating HP bar and a top DEFEND
   * status line; hide everything in endless.
   */
  private updateObjectiveHud(): void {
    const mode = this.state.mode;

    // — extraction: pre-open hint (once open, updateExtractionHud takes over) —
    const extPending = mode === 'extraction' && !this.state.extraction && !this.state.gameOver;
    if (extPending) {
      const left = Math.max(0, EXTRACT_OPEN_WAVE - this.state.wave.index);
      this.extractLabel
        .setVisible(true)
        .setText(left <= 0 ? 'THE EXIT IS OPENING…' : `SURVIVE — EXIT OPENS IN ${left} WAVE${left === 1 ? '' : 'S'}`);
    }

    // — defend: generator body, glow, floating HP bar, and the DEFEND status line —
    const gen = this.state.objective;
    const showGen = mode === 'defend' && !!gen;
    this.genGlow.setVisible(showGen);
    this.genBody.setVisible(showGen);
    this.genBarBack.setVisible(showGen);
    this.genBarFill.setVisible(showGen);
    this.genHud.setVisible(showGen && !this.state.gameOver);
    if (showGen && gen) {
      const frac = Math.max(0, Math.min(1, gen.hp / gen.maxHp));
      this.genBarFill.width = 78 * frac;
      // low-HP the bar reads red; a soft pulse on the glow while it still lives
      this.genBarFill.setFillStyle(frac > 0.35 ? 0xffc94a : 0xff5a4a);
      const pulse = gen.hp > 0 ? 0.1 + 0.06 * (0.5 + 0.5 * Math.sin(this.state.time * 4)) : 0;
      this.genGlow.setFillStyle(0xffb020, pulse);
      this.genHud.setText(`◎ DEFEND · GENERATOR ${Math.ceil(frac * 100)}%   ·   WAVE ${Math.min(this.state.wave.index, DEFEND_WAVES)} / ${DEFEND_WAVES}`);
    }
  }

  /** Scale an image to a display height, preserving the source aspect ratio. */
  private setSpriteHeight(img: Phaser.GameObjects.Image, height: number): void {
    const f = img.frame; // the current frame, so spritesheets size by one cell, not the whole sheet
    img.setDisplaySize((f.width / f.height) * height, height);
  }

  /** Size by the long (x) side — weapons are drawn side-on with real proportions. */
  private setSpriteLength(img: Phaser.GameObjects.Image, length: number): void {
    const f = img.frame;
    img.setDisplaySize(length, (f.height / f.width) * length);
  }

  /** Fit inside a box, aspect preserved (HUD icons, box reveal). */
  private setSpriteFit(img: Phaser.GameObjects.Image, maxW: number, maxH: number): void {
    const f = img.frame;
    const k = Math.min(maxW / f.width, maxH / f.height);
    img.setDisplaySize(f.width * k, f.height * k);
  }

  /** Door art is a long horizontal bar: lay it along the neck (rotated for vertical doors). */
  private sizeDoor(img: Phaser.GameObjects.Image, d: Door): void {
    const vertical = d.h > d.w;
    img.setRotation(vertical ? Math.PI / 2 : 0);
    img.setDisplaySize(vertical ? d.h : d.w, vertical ? d.w : d.h);
  }

  /**
   * Projectiles, redrawn every frame into one additive Graphics above the darkness:
   * gun bullets → a hot tracer streak + bright head; Ray Gun → green energy bolt,
   * Wunderwaffe → blue; Dragon's Breath → fire pellets; enemy acid → green globs.
   */
  /** Burn barrels breathe embers: a few sparks rise, drift and die (only on screen). */
  private burnEmbers(dt: number, view: { x: number; y: number; w: number; h: number }): void {
    this.emberT -= dt;
    if (this.emberT > 0) return;
    this.emberT = 0.07;
    for (const b of this.burnBarrels) {
      if (b.x < view.x - 60 || b.x > view.x + view.w + 60 || b.y < view.y - 60 || b.y > view.y + view.h + 60) continue;
      const x = b.x + (Math.random() - 0.5) * 22;
      const y = b.y + (Math.random() - 0.5) * 22;
      const e = this.getCircle(x, y, 0.9 + Math.random() * 1.4, Math.random() < 0.5 ? 0xffb347 : 0xff7a2a, 1, DEPTH_DARK + 0.35);
      this.tweens.add({
        targets: e,
        x: x + (Math.random() - 0.5) * 40,
        y: y - 30 - Math.random() * 40,
        alpha: 0,
        scale: 0.3,
        duration: 600 + Math.random() * 500,
        ease: 'Sine.easeOut',
        onComplete: () => this.freeCircle(e),
      });
    }
  }

  /**
   * Sim time multiplier for this frame: 0 during a kill hitstop, a slow ease back to
   * full speed after a wave clear, else 1. Solo only (callers' guard) — the host's
   * sim is everyone's sim.
   */
  private timeFx(dt: number): number {
    this.hitstopCd -= dt;
    if (this.hitstopT > 0) {
      this.hitstopT -= dt;
      return 0;
    }
    if (this.slowmoT > 0) {
      this.slowmoT -= dt;
      const k = Math.max(0, this.slowmoT / SLOWMO_LEN); // 1 → 0
      return SLOWMO_MIN + (1 - SLOWMO_MIN) * (1 - k) * (1 - k);
    }
    return 1;
  }

  /** A kill lands: a few frames of freeze (solo), longer for big ones / headshot kills. */
  private killPunch(big: boolean): void {
    // only the kills that deserve a beat (brutes, bosses, headshot kills): freezing on
    // every kill turned a horde fight into a stutter
    if (!big || this.role !== 'solo' || this.hitstopCd > 0 || this.slowmoT > 0) return;
    this.hitstopT = HITSTOP_BIG;
    this.hitstopCd = HITSTOP_CD;
  }

  /** Last zombie of the wave: slow motion (solo) + a slow camera push-in for everyone. */
  private onWaveCleared(): void {
    if (this.role === 'solo') {
      this.slowmoT = SLOWMO_LEN;
      this.hitstopT = 0;
    }
    this.tweens.killTweensOf(this);
    this.zoomPunch = 0;
    this.tweens.add({ targets: this, zoomPunch: 0.07, duration: 420, ease: 'Sine.easeOut', yoyo: true, hold: 260 });
  }

  /**
   * A round that vanished: if its next step was inside rock / cover / a door, it hit
   * the wall — sparks bounce off the face, a dust puff hangs in the light, a tiny flash.
   * Returns true when it drew an impact.
   */
  private wallImpact(b: { x: number; y: number; vx: number; vy: number; w?: string; splash: number }): boolean {
    if (b.splash > 0) return false; // rockets explode on their own
    const sp = Math.hypot(b.vx, b.vy);
    if (sp < 1) return false;
    const dx = b.vx / sp;
    const dy = b.vy / sp;
    // an enemy right there took it (blood is drawn elsewhere)
    if (this.state.enemies.some((e) => Math.hypot(e.pos.x - b.x, e.pos.y - b.y) < ZOMBIES[e.type].radius + 22)) return false;
    const solids = (this.frameSolids ??= mapSolids(this.state));
    const reach = sp / 60 + 26;
    let hit: { x: number; y: number; w: number; h: number } | undefined;
    let cx = b.x;
    let cy = b.y;
    for (let t = 0; t <= reach; t += 4) {
      const px = b.x + dx * t;
      const py = b.y + dy * t;
      hit = solids.find((r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h);
      if (hit) break;
      cx = px;
      cy = py;
    }
    if (!hit) return false;
    // which face: the axis we're closest to leaving through
    const pen = [Math.abs(cx - hit.x), Math.abs(hit.x + hit.w - cx), Math.abs(cy - hit.y), Math.abs(hit.y + hit.h - cy)];
    const face = pen.indexOf(Math.min(...pen));
    const nx = face === 0 ? -1 : face === 1 ? 1 : 0;
    const ny = face === 2 ? -1 : face === 3 ? 1 : 0;
    // reflect the travel direction off the face
    const dot = dx * nx + dy * ny;
    const rx = dx - 2 * dot * nx;
    const ry = dy - 2 * dot * ny;
    const energy = b.w === 'raygun' ? 0x6dff7a : b.w === 'wunderwaffe' ? 0x6ac8ff : b.w === 'dragonsbreath' ? 0xff8a3a : 0;
    // #53 the round was flying at gun height: it strikes the face there (fy = the floor below)
    const fy = cy;
    cy -= this.shotLift;
    const n = energy ? 8 : 6;
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(ry, rx) + (Math.random() - 0.5) * 1.6;
      const d = 22 + Math.random() * 42;
      const col = energy || (Math.random() < 0.55 ? 0xffd77a : 0xfff4d0);
      const spk = this.getCircle(cx, cy, 1.3 + Math.random() * 1.5, col, 1, DEPTH_DARK + 0.35);
      this.tweens.add({ targets: spk, x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, scale: 0.4, alpha: 0, duration: 150 + Math.random() * 150, ease: 'Quad.easeOut', onComplete: () => this.freeCircle(spk) });
    }
    // the hit itself: a hot pinpoint that pops and dies
    const pop = this.getCircle(cx, cy, energy ? 7 : 4.5, energy || 0xfff1c8, 0.95, DEPTH_DARK + 0.36);
    this.tweens.add({ targets: pop, scale: 1.8, alpha: 0, duration: 90, onComplete: () => this.freeCircle(pop) });
    const prop = propAt(this.state, cx + dx * 6, fy + dy * 6, 4);
    if (prop && !energy) {
      // wood chips off a crate / a dull clang off a barrel
      const wood = prop.kind === 'crate';
      for (let i = 0; i < (wood ? 5 : 2); i++) {
        const a = Math.atan2(ry, rx) + (Math.random() - 0.5) * 1.8;
        const d = 14 + Math.random() * 26;
        const chip = this.getCircle(cx, cy, 1.4 + Math.random() * 1.4, wood ? 0xa77d4a : 0x9a2a22, 1, DEPTH_FLOOR + 0.9);
        this.tweens.add({ targets: chip, x: cx + Math.cos(a) * d, y: { value: fy + Math.sin(a) * d, ease: fy !== cy ? 'Quad.easeIn' : 'Quad.easeOut' }, alpha: 0, duration: 260 + Math.random() * 200, ease: 'Quad.easeOut', onComplete: () => this.freeCircle(chip) });
      }
      this.propHitT.set(this.state.props.indexOf(prop), 0.12);
      if (this.impactSfxCd <= 0) {
        this.impactSfxCd = 0.06;
        this.sfx(wood ? (Math.random() < 0.5 ? 'crate_hit_1' : 'crate_hit_2') : Math.random() < 0.5 ? 'barrel_hit_1' : 'barrel_hit_2', 0.42, 0.95 + Math.random() * 0.1, 0.04, { x: cx, y: fy }, 'impact');
      }
      return true;
    }
    if (!energy) {
      // concrete dust: lit only where light falls (it sits under the darkness)
      const dust = this.getCircle(cx + nx * 4, cy + ny * 4, 5, 0xb9b3a4, 0.5, DEPTH_DARK - 0.5);
      this.tweens.add({ targets: dust, scale: 2.6, alpha: 0, x: dust.x + nx * 10, y: dust.y + ny * 10, duration: 340, ease: 'Quad.easeOut', onComplete: () => this.freeCircle(dust) });
    }
    this.lightPulses.push({ x: cx, y: fy, life: 0.05, max: 0.05, size: energy ? 90 : 46, tint: energy || 0xffc070, fx: cx, fy: cy });
    // a quiet ricochet / thud near you (rate-limited; minigun streams don't machine-gun the mixer)
    const cam = this.cameras.main;
    if (this.impactSfxCd <= 0 && cam.worldView.contains(cx, cy)) {
      this.impactSfxCd = 0.07;
      if (!energy) this.sfx(Math.random() < 0.3 ? 'ricochet' : 'impact', Math.random() < 0.3 ? 0.2 : 0.26, 0.9 + Math.random() * 0.25, 0.04, { x: cx, y: fy }, 'impact', 0.8);
    }
    return true;
  }

  private drawProjectiles(): void {
    const g = this.tracerG;
    g.clear();
    // rounds that vanished since last frame: the ones that stopped against rock spark
    const seen = new Set<number>();
    for (const b of this.state.bullets) if (!b.hostile) seen.add(b.id);
    let impacts = 0;
    for (const [id, b] of this.bulletLast) if (!seen.has(id) && impacts < 10 && this.wallImpact(b)) impacts++;
    this.bulletLast.clear();
    for (const b of this.state.bullets)
      if (!b.hostile) this.bulletLast.set(b.id, { x: b.pos.x, y: b.pos.y, vx: b.vel.x, vy: b.vel.y, w: b.wpn, splash: b.splashRadius });
    // #53 rounds fly at gun height on the 3D cast (see shotAt)
    this.shotLift = this.liftOf('player', PLAYER_RADIUS, SHOT_H);
    if (this.shotView.size) {
      const live = new Set<number>();
      for (const b of this.state.bullets) live.add(b.id);
      for (const id of this.shotView.keys()) if (!live.has(id)) this.shotView.delete(id);
    }
    for (const b of this.state.bullets) {
      const { x, y, back } = this.shotAt(b);
      // the streak behind a round: its last `k` s of travel, never back past the gun
      const sp = Math.hypot(b.vel.x, b.vel.y) || 1;
      const ux = b.vel.x / sp;
      const uy = b.vel.y / sp;
      const tx = (k: number): number => x - ux * Math.min(sp * k, back);
      const ty = (k: number): number => y - uy * Math.min(sp * k, back);
      if (b.hostile) {
        if (b.big) {
          // #35 Warden debris: a tumbling chunk of rubble with a hot edge
          g.fillStyle(0xff7a2a, 0.25).fillCircle(x, y, 15);
          g.fillStyle(0x6a5a50, 1).fillCircle(x, y, 10);
          g.fillStyle(0xa89888, 1).fillCircle(x - 3, y - 3, 4);
          continue;
        }
        const big = b.acid ? 1.6 : 1; // #35 Broodmother globs are fat
        g.fillStyle(COLORS.hostileBullet, 0.28).fillCircle(x, y, 7 * big);
        g.fillStyle(0xd8ffb0, 0.9).fillCircle(x, y, 3 * big);
        continue;
      }
      const w = b.wpn;
      if (w === 'raygun' || w === 'wunderwaffe') {
        const c = w === 'raygun' ? 0x5dff6a : 0x5ac8ff;
        g.lineStyle(5, c, 0.22).lineBetween(tx(0.03), ty(0.03), x, y);
        g.fillStyle(c, 0.3).fillCircle(x, y, w === 'raygun' ? 9 : 12);
        g.fillStyle(c, 0.75).fillCircle(x, y, w === 'raygun' ? 5 : 7);
        g.fillStyle(0xf2fff0, 1).fillCircle(x, y, 2.5);
        continue;
      }
      if (w === 'dragonsbreath') {
        g.lineStyle(3, 0xff6a1a, 0.4).lineBetween(tx(0.02), ty(0.02), x, y);
        g.fillStyle(0xffa040, 0.55).fillCircle(x, y, 4.5);
        g.fillStyle(0xfff0c0, 1).fillCircle(x, y, 1.8);
        continue;
      }
      if (b.splashRadius > 0) continue; // RPG: rocket sprite
      // tracer: ~22 ms of travel behind the round, fading to its hot head (#35: element rounds wear their colour)
      const ec = b.elem ? ELEM_TRACER[b.elem] : b.owner === this.localIndex ? this.myStyle.tracer : null; // #35 element / my tracer style
      g.lineStyle(ec ? 3 : 2.2, ec?.[0] ?? 0xffb347, ec ? 0.5 : 0.35).lineBetween(tx(0.024), ty(0.024), x, y);
      g.lineStyle(1.4, ec?.[1] ?? 0xffe8b0, 0.85).lineBetween(tx(0.011), ty(0.011), x, y);
      g.fillStyle(0xfff6dc, 1).fillCircle(x, y, 1.6);
    }
  }

  /** Local reload foley: mag out at the start, a shell per round (tube-fed), mag in / pump / rocket at the end; dry click on empty. */
  private reloadAudio(firing: boolean, dt: number): void {
    const lp = this.local();
    const def = WEAPONS[lp.weapon];
    const size = magSize(this.state, def);
    const loaded = size ? loadedRounds(this.state, lp, def) : -1;
    const pr = this.prevReload;
    const voice = RELOAD_VOICE[def.id];
    if (size && voice && pr.weapon === lp.weapon) {
      const started = !!lp.reloadW && !pr.w;
      const finished = !lp.reloadW && !!pr.w && loaded > pr.mag;
      if (started && voice[0]) this.sfx(voice[0], 0.5, 0.97 + Math.random() * 0.06);
      if (started && !def.reloadPerRound && def.kind === 'gun') this.dropMag(lp.pos.x, lp.pos.y, lp.aimAngle);
      if (def.reloadPerRound && lp.reloadW && loaded > pr.mag && pr.mag >= 0) this.sfx('shell', 0.45, 0.95 + Math.random() * 0.1);
      if (finished) this.sfx(voice[1], 0.5, 0.97 + Math.random() * 0.06);
    }
    // dry fire: trigger held, mag empty and nothing left to load
    this.dryFireT = Math.max(0, this.dryFireT - dt);
    const empty = def.startAmmo !== undefined && (lp.ammo[def.id] ?? 0) <= 0 && def.kind !== 'melee';
    if (firing && empty && isUp(lp) && this.dryFireT <= 0 && !this.pointerOverUI) {
      this.sfx('dryfire', 0.5);
      this.dryFireT = 0.35;
    }
    this.prevReload = { w: lp.reloadW, mag: loaded, weapon: lp.weapon };
  }

  /**
   * #55 the last rounds of a magazine tick: a light click rides each shot, rising in
   * pitch as the mag runs dry, so you hear a reload coming without looking at the HUD.
   * Box mags only (not tube-fed shotguns, not a 1-3 round launcher).
   */
  private lowMagTick(p: PlayerState): void {
    const def = WEAPONS[p.weapon];
    const size = magSize(this.state, def);
    if (size < 6 || def.reloadPerRound) return;
    const left = loadedRounds(this.state, p, def); // after this shot (the sim already took it)
    const warn = Math.max(2, Math.round(size * LOW_MAG_FRAC));
    if (left > warn || left <= 0) return;
    this.sfx('dryfire', 0.16, 1.35 + 0.45 * (1 - left / warn));
  }

  /** Reload ring around the local player + the weapon panel's reload bar / ammo readout. */
  private drawReload(px: number, py: number): void {
    const lp = this.local();
    const def = WEAPONS[lp.weapon];
    const size = magSize(this.state, def);
    const g = this.reloadG;
    g.clear();
    const bar = this.reloadBarG;
    bar.clear();
    if (!size || lp.reloadW !== def.id || !isUp(lp)) return;
    const loaded = loadedRounds(this.state, lp, def);
    const step = def.reloadTime ?? 1;
    const prog = def.reloadPerRound
      ? Math.min(1, (loaded + (1 - lp.reload / step)) / Math.max(1, Math.min(size, def.startAmmo === undefined ? size : Math.floor(lp.ammo[def.id] ?? 0))))
      : Math.min(1, 1 - lp.reload / step);
    const r = 30;
    g.lineStyle(3, 0x000000, 0.35).strokeCircle(px, py, r);
    g.lineStyle(3, 0xffc04a, 0.95);
    g.beginPath();
    g.arc(px, py, r, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2, false);
    g.strokePath();
    drawBar(bar, 12, 46, 240, 5, prog, 0xffc04a, { glow: 0.25 });
  }

  /** Ray Gun / Wunderwaffe energy pop, or a Dragon's Breath fire puff (no camera-wide boom per pellet). */
  private energyBurst(x: number, y: number, wpn: string): void {
    const fire = wpn === 'dragonsbreath';
    const c = wpn === 'raygun' ? 0x5dff6a : wpn === 'wunderwaffe' ? 0x5ac8ff : 0xff8a2a;
    const size = fire ? 46 : wpn === 'wunderwaffe' ? 170 : 90;
    const glow = this.add.image(x, y, 'light_glow').setBlendMode(Phaser.BlendModes.ADD).setTint(c).setDepth(DEPTH_DARK + 0.3).setAlpha(0.9);
    glow.setDisplaySize(size * 0.5, size * 0.5);
    this.tweens.add({ targets: glow, displayWidth: size * 1.6, displayHeight: size * 1.6, alpha: 0, duration: fire ? 220 : 320, ease: 'Quad.easeOut', onComplete: () => glow.destroy() });
    if (!fire) {
      const ring = this.add.circle(x, y, size * 0.25).setStrokeStyle(3, c, 0.9).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH_DARK + 0.3);
      this.tweens.add({ targets: ring, radius: size * 0.75, alpha: 0, duration: 260, ease: 'Quad.easeOut', onComplete: () => ring.destroy() });
      if (wpn === 'wunderwaffe') this.shakeCam(90, 0.004);
    }
    this.lightPulses.push({ x, y, life: 0.2, max: 0.2, size: fire ? 120 : size * 2.2, tint: c });
  }

  /** A headshot landed: pop a HEADSHOT tag, a crack + spray, a tick in the hand. */
  private onCrit(c: { x: number; y: number; kill: boolean }): void {
    if (this.critPopT > 0) return; // pellets can crit in a burst — one cue is enough
    this.critPopT = 0.08;
    this.sfx('headshot', c.kill ? 0.5 : 0.36, 1, 0.04, { x: c.x, y: c.y }, 'impact');
    haptic('tick');
    const t = this.add
      .text(c.x, c.y - 22 - this.liftOf('shambler', ZOMBIES.shambler.radius, 0.8), 'HEADSHOT', { // (#53 above the 3D head)
        fontFamily: DISPLAY,
        fontSize: c.kill ? '17px' : '13px',
        color: c.kill ? '#ff5a46' : '#ffd35a',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setLetterSpacing(2)
      .setDepth(DEPTH_DARK + 0.6);
    t.setScale(0.6);
    this.tweens.add({ targets: t, scale: 1, duration: 90, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, y: t.y - 26, alpha: 0, delay: 260, duration: 420, onComplete: () => t.destroy() });
    if (c.kill) this.headPop(c.x, c.y);
    for (let i = 0; i < (c.kill ? 7 : 4); i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 10 + Math.random() * 22;
      const drop = this.getCircle(c.x, c.y, 1.4 + Math.random() * 1.8, 0x9a0f12, 1, 3);
      this.tweens.add({ targets: drop, x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d, alpha: 0, duration: 260 + Math.random() * 160, onComplete: () => this.freeCircle(drop) });
    }
  }

  private trackExplosions(): void {
    const present = new Set<number>();
    for (const b of this.state.bullets) {
      if (b.splashRadius > 0) {
        present.add(b.id);
        this.explosiveBullets.set(b.id, { x: b.pos.x, y: b.pos.y, wpn: b.wpn });
      }
    }
    for (const [id, pos] of this.explosiveBullets) {
      if (!present.has(id)) {
        if (pos.wpn === 'raygun' || pos.wpn === 'wunderwaffe' || pos.wpn === 'dragonsbreath') {
          this.energyBurst(pos.x, pos.y, pos.wpn);
          this.explosiveBullets.delete(id);
          continue;
        }
        const boom = this.add.image(pos.x, pos.y, 'explosion').setAlpha(0.95);
        this.setSpriteHeight(boom, 120);
        this.tweens.add({ targets: boom, alpha: 0, scale: boom.scale * 1.7, duration: 300, onComplete: () => boom.destroy() });
        this.shakeCam(120, 0.006);
        this.caption('[explosion]');
        this.blastFx(pos.x, pos.y, 0.85);
        { // felt in the hands only when it's close enough to matter
          const lp = this.local();
          if ((pos.x - lp.pos.x) ** 2 + (pos.y - lp.pos.y) ** 2 < 420 * 420) haptic('heavy');
        }
        this.lightPulses.push({ x: pos.x, y: pos.y, life: 0.28, max: 0.28, size: 340 }); // blast floods the room with light
        this.explosiveBullets.delete(id);
      }
    }
  }

  /**
   * Faint pulsing aura behind each affixed (elite) enemy in its affix colour, so
   * threats read at a glance. Rings track their enemy sprite (matching guest
   * smoothing) and are pooled by enemy id — cleaned up when the enemy is gone.
   */
  private syncAffixAuras(): void {
    const t = this.state.time;
    const seen = new Set<number>();
    for (const e of this.state.enemies) {
      if (!e.affix) continue;
      const img = this.enemySprites.get(e.id);
      if (!img || !img.visible) continue; // no aura for enemies hidden in the dark
      seen.add(e.id);
      const tint = affixTint(e.affix, AFFIXES[e.affix].tint, this.settings.colorblind); // colour-blind-safe remap
      let ring = this.affixAuras.get(e.id);
      if (!ring) {
        ring = this.add.circle(img.x, img.y, ZOMBIES[e.type].radius * 1.9, tint, 0.16).setDepth(DEPTH_BLOOD + 0.5);
        this.affixAuras.set(e.id, ring);
      }
      const pulse = 0.9 + 0.16 * Math.sin(t * 4 + e.id); // gentle breathe
      ring.setPosition(img.x, img.y).setScale(pulse).setFillStyle(tint, 0.16);
      // Letter tag so the affix is distinguishable WITHOUT hue (never colour-only).
      // Only shown in a colour-blind mode — defaults keep the current clean look.
      if (this.settings.colorblind !== 'off') {
        let tag = this.affixTags.get(e.id);
        if (!tag) {
          tag = this.add
            .text(img.x, img.y, AFFIX_TAG[e.affix], { fontFamily: DISPLAY, fontSize: '11px', color: '#ffffff', fontStyle: 'bold', stroke: '#000000', strokeThickness: 3 })
            .setOrigin(0.5)
            .setDepth(DEPTH_BLOOD + 0.6);
          this.affixTags.set(e.id, tag);
        }
        tag.setPosition(img.x, img.y - ZOMBIES[e.type].radius * 2.1);
      }
    }
    for (const [id, ring] of this.affixAuras) {
      if (!seen.has(id)) {
        ring.destroy();
        this.affixAuras.delete(id);
        this.affixTags.get(id)?.destroy();
        this.affixTags.delete(id);
      }
    }
  }

  /**
   * High-contrast aid: a bright thin ring around every on-screen enemy so bodies
   * pop against the dark, low-glare floor. Pure render, pooled by enemy id, and a
   * no-op (pool cleared) unless the high-contrast setting is on.
   */
  private syncHighContrastOutlines(): void {
    const seen = new Set<number>();
    if (this.settings.highContrast) {
      for (const e of this.state.enemies) {
        const img = this.enemySprites.get(e.id);
        if (!img || !img.visible) continue;
        seen.add(e.id);
        const r = ZOMBIES[e.type].radius * 1.35;
        let ring = this.hcOutlines.get(e.id);
        if (!ring) {
          ring = this.add.circle(img.x, img.y, r, 0xffffff, 0).setStrokeStyle(2, 0xffffff, 0.85).setDepth(DEPTH_BLOOD + 0.7);
          this.hcOutlines.set(e.id, ring);
        }
        ring.setPosition(img.x, img.y).setRadius(r);
      }
    }
    for (const [id, ring] of this.hcOutlines) {
      if (!seen.has(id)) {
        ring.destroy();
        this.hcOutlines.delete(id);
      }
    }
  }

  /**
   * Persistent PULSING danger ring behind anything that detonates on death
   * (boomers + volatile elites), sized to the blast radius so players read
   * "don't melee this point-blank" at a glance. Pure render — keyed off type /
   * affix, pooled by enemy id, throbbing harder/faster than the elite aura.
   */
  private syncDangerAuras(): void {
    const t = this.state.time;
    const seen = new Set<number>();
    for (const e of this.state.enemies) {
      if (!(e.type === 'boomer' || affixExplodesOnDeath(e))) continue;
      const img = this.enemySprites.get(e.id);
      if (!img || !img.visible) continue; // hidden in the dark → no aura
      seen.add(e.id);
      let ring = this.dangerAuras.get(e.id);
      if (!ring) {
        ring = this.add.circle(img.x, img.y, ZOMBIES[e.type].radius * 2.3, COLORS.dangerAura, 0.14).setDepth(DEPTH_BLOOD + 0.4);
        this.dangerAuras.set(e.id, ring);
      }
      const beat = 0.5 + 0.5 * Math.sin(t * 7 + e.id); // fast, urgent throb
      ring.setPosition(img.x, img.y).setScale(0.85 + 0.3 * beat).setFillStyle(COLORS.dangerAura, 0.1 + 0.14 * beat);
    }
    for (const [id, ring] of this.dangerAuras) {
      if (!seen.has(id)) {
        ring.destroy();
        this.dangerAuras.delete(id);
      }
    }
  }

  /**
   * Sound the tension cue the instant an enemy commits to a telegraphed wind-up
   * (rising edge only, so it fires once per wind-up). Stalker → a sharp high
   * snarl ("it's about to pounce"); spitter → a low charging growl. Volume
   * falls off with distance from the local player.
   */
  private syncTelegraphAudio(): void {
    const p = this.local();
    const now = new Set<number>();
    for (const e of this.state.enemies) {
      if ((e.windup ?? 0) <= 0 || (e.type !== 'stalker' && e.type !== 'spitter')) continue;
      now.add(e.id);
      if (this.chargingIds.has(e.id)) continue; // already cued this wind-up
      const dist = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
      const vol = Math.max(0, (e.type === 'stalker' ? 0.6 : 0.42) * (1 - dist / 820));
      if (vol > 0.04) {
        if (e.type === 'stalker') this.sfx('snarl', vol, 1.55); // high, sharp — coiling to pounce
        else this.sfx('growl', vol, 0.6); // low, guttural — charging acid
      }
    }
    this.chargingIds = now;
  }

  /** Boomer death detonation — orange blast, shake, light flash. */
  private boomerExplode(x: number, y: number): void {
    const boom = this.add.image(x, y, 'explosion').setAlpha(0.95).setTint(0xff7a3a);
    this.setSpriteHeight(boom, 110);
    this.tweens.add({ targets: boom, alpha: 0, scale: boom.scale * 1.6, duration: 280, onComplete: () => boom.destroy() });
    this.shakeCam(120, 0.005);
    this.lightPulses.push({ x, y, life: 0.26, max: 0.26, size: 280 });
    this.blastFx(x, y, 0.7);
    this.caption('[explosion]');
  }

  /** Diffing renderer for circles (bullet tracers) — draws from the shared pool. */
  /** Diffing renderer for textured sprites; onRemove fires at the entity's last position (blood etc.). */
  private syncSprites(
    pool: Map<number, Phaser.GameObjects.Image>,
    items: SpriteItem[],
    onRemove?: (lastX: number, lastY: number, id: number, img: Phaser.GameObjects.Image) => void,
  ): void {
    const seen = new Set<number>();
    const t = this.state.time;
    for (const it of items) {
      seen.add(it.id);
      let img = pool.get(it.id);
      const size = (im: Phaser.GameObjects.Image) => (it.size ? im.setDisplaySize(it.size, it.size) : this.setSpriteHeight(im, it.height));
      if (!img) {
        img = this.add.image(it.x, it.y, it.texture, it.frame ?? 0);
        size(img);
        img.setAlpha(0.1); // rise out of the dark (frame-based, no tween dependency)
        pool.set(it.id, img);
      } else if (img.alpha < 1) {
        img.setAlpha(Math.min(1, img.alpha + 0.07));
      }
      if (img.texture.key !== it.texture) {
        img.setTexture(it.texture, it.frame ?? 0);
        size(img);
      } else if (it.frame !== undefined && String(img.frame.name) !== String(it.frame)) {
        img.setFrame(it.frame, false, false); // same frame size → keep the display scale (and any hit-punch tween)
      }
      const sway = it.wobble ? Math.sin(t * 6 + it.id * 2.13) * it.wobble : 0;
      img.setPosition(it.x, it.y).setRotation(it.rotation + sway).setVisible(it.visible);
      if (it.tintFill !== undefined) img.setTintFill(it.tintFill);
      else if (it.tint !== undefined) img.setTint(it.tint);
      else img.clearTint();
    }
    for (const [id, img] of pool) {
      if (!seen.has(id)) {
        onRemove?.(img.x, img.y, id, img);
        img.destroy();
        pool.delete(id);
      }
    }
  }
}
