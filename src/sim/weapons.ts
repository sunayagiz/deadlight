import { AUTO_RELOAD_FRAC, AUTO_RELOAD_IDLE, FIRST_SHOT_SPREAD, HEAT_COOL, HEAT_HOLD, PAP_MAG_PER_TIER, PAP_TIER_DMG, STEADY_HEAT } from '../config';
import { bulletLagFor } from './lagcomp';
import { damageMult, fireRateMult } from './perks';
import { drinkFireRate, reloadMult } from './machines';
import type { GameState, PlayerInput, PlayerState, WeaponId, WeaponKind } from './types';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  kind: WeaponKind;
  damage: number;
  fireRate: number; // shots or swings per second (minigun scales this with spin)
  // gun / rpg
  bulletSpeed?: number; // px/s
  bulletTtl?: number; // seconds
  pellets?: number; // projectiles per trigger pull (shotgun)
  spread?: number; // radians of spread (full width): a cold first shot uses FIRST_SHOT_SPREAD of it, held fire blooms to all of it; pellets fan evenly across it
  heat?: number; // #55 bloom added per shot (0..1 scale; full heat = the whole spread)
  pierce?: number; // #55 extra bodies a round goes through (armour / bosses stop it); each one costs PIERCE_FALLOFF of its damage
  recoil?: number; // RENDER-ONLY feel multiplier (1 = pistol baseline): scales the
  //                 weapon-sprite kick + camera shake. Pure data, no sim effect.
  spinUpTime?: number; // minigun: seconds of held fire to reach full rate
  splashRadius?: number; // rpg
  splashDamage?: number;
  // melee
  range?: number; // reach in px
  arc?: number; // half-angle of the swing in radians
  hold?: boolean; // chainsaw = continuous dps; others swing on cooldown
  // ammo
  startAmmo?: number; // undefined = infinite
  mag?: number; // magazine size (undefined = no magazine: melee, or never reloads)
  reloadTime?: number; // seconds for a full reload (or per round when reloadPerRound)
  reloadPerRound?: boolean; // tube-fed: loads one shell per reloadTime; firing interrupts once one is in
}

/**
 * Data-driven arsenal (design spec §4.2). Behaviour is chosen by `kind`; every
 * other knob is data. New weapon = new row, not a new class.
 */
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: { id: 'pistol', name: 'Pistol', kind: 'gun', damage: 25, fireRate: 4, bulletSpeed: 900, bulletTtl: 0.8, pellets: 1, spread: 0, heat: 0.25, mag: 15, reloadTime: 1.0, recoil: 1 },
  smg: { id: 'smg', name: 'SMG', kind: 'gun', damage: 12, fireRate: 12, bulletSpeed: 950, bulletTtl: 0.7, spread: 0.05, heat: 0.14, mag: 40, reloadTime: 1.5, recoil: 0.55 },
  shotgun: { id: 'shotgun', name: 'Shotgun', kind: 'gun', damage: 14, fireRate: 1.3, bulletSpeed: 850, bulletTtl: 0.35, pellets: 8, spread: 0.35, mag: 6, reloadTime: 0.42, reloadPerRound: true, recoil: 2.8 },
  machinegun: { id: 'machinegun', name: 'Machine Gun', kind: 'gun', damage: 20, fireRate: 9, bulletSpeed: 1000, bulletTtl: 0.9, spread: 0.06, heat: 0.12, pierce: 1, mag: 120, reloadTime: 3.0, recoil: 1.2 },
  minigun: { id: 'minigun', name: 'Minigun', kind: 'gun', damage: 18, fireRate: 20, bulletSpeed: 1050, bulletTtl: 0.9, spread: 0.1, heat: 0.05, pierce: 1, spinUpTime: 1, startAmmo: 400, mag: 200, reloadTime: 3.5, recoil: 1.7 },
  rpg: { id: 'rpg', name: 'RPG', kind: 'rpg', damage: 80, fireRate: 0.7, bulletSpeed: 620, bulletTtl: 2.5, splashRadius: 110, splashDamage: 120, startAmmo: 8, mag: 1, reloadTime: 1.5, recoil: 3.4 },
  katana: { id: 'katana', name: 'Katana', kind: 'melee', damage: 70, fireRate: 2.2, range: 64, arc: 0.9 },
  bat: { id: 'bat', name: 'Baseball Bat', kind: 'melee', damage: 50, fireRate: 2.6, range: 58, arc: 1.0 },
  chainsaw: { id: 'chainsaw', name: 'Chainsaw', kind: 'melee', damage: 60, fireRate: 1, range: 52, arc: 0.6, hold: true, startAmmo: 300 },
  // Wonder weapon — energy pistol with a nasty splash; Mystery Box only.
  raygun: { id: 'raygun', name: 'Ray Gun', kind: 'gun', damage: 110, fireRate: 4, bulletSpeed: 820, bulletTtl: 1.2, pellets: 1, spread: 0.02, heat: 0.25, splashRadius: 55, splashDamage: 70, startAmmo: 160, mag: 20, reloadTime: 1.9, recoil: 2 },
  // ── Evolved super-weapons (A6) — reachable only via EVOLUTIONS at Pack-a-Punch.
  // Each is a qualitatively different super-version of its base, not just bigger
  // numbers, and stays gated by limited ammo so it never fully replaces the arsenal.
  // Wunderwaffe: the Ray Gun taken to its logical extreme — a huge energy blast that
  // detonates in a wide chain-splash, clearing whole packs, but on a scarcer reserve.
  wunderwaffe: { id: 'wunderwaffe', name: 'Wunderwaffe', kind: 'gun', damage: 220, fireRate: 3, bulletSpeed: 900, bulletTtl: 1.3, pellets: 1, spread: 0.01, heat: 0.3, splashRadius: 150, splashDamage: 180, startAmmo: 120, mag: 3, reloadTime: 2.4, recoil: 2.8 },
  // Dragon's Breath: incendiary flak — twelve searing pellets that each leave a small
  // burning splash, so a single blast melts a crowd instead of a lone zombie.
  dragonsbreath: { id: 'dragonsbreath', name: "Dragon's Breath", kind: 'gun', damage: 30, fireRate: 1.7, bulletSpeed: 880, bulletTtl: 0.45, pellets: 12, spread: 0.42, splashRadius: 45, splashDamage: 26, startAmmo: 96, mag: 8, reloadTime: 0.4, reloadPerRound: true, recoil: 3.2 },
  // Death Machine: the Minigun with the brakes cut — near-instant spin-up, a firehose
  // rate, and a cavernous reserve. Pure suppression.
  deathmachine: { id: 'deathmachine', name: 'Death Machine', kind: 'gun', damage: 30, fireRate: 28, bulletSpeed: 1150, bulletTtl: 0.95, spread: 0.09, heat: 0.04, pierce: 2, spinUpTime: 0.35, startAmmo: 900, mag: 300, reloadTime: 3.0, recoil: 2.1 },
};

/**
 * Evolution recipe table (A6 — Vampire-Survivors-style builds). A Pack-a-Punched
 * BASE weapon plus a spent catalyst evolves into RESULT. Pure data; the evolve
 * itself is resolved host-authoritatively at the Pack-a-Punch machine (cod.ts).
 */
export interface Evolution {
  base: WeaponId;
  result: WeaponId;
  name: string; // display name of the evolved form (for prompts / callouts)
}

export const EVOLUTIONS: Evolution[] = [
  { base: 'raygun', result: 'wunderwaffe', name: WEAPONS.wunderwaffe.name },
  { base: 'shotgun', result: 'dragonsbreath', name: WEAPONS.dragonsbreath.name },
  { base: 'minigun', result: 'deathmachine', name: WEAPONS.deathmachine.name },
];

/** The evolution available for a base weapon id, or undefined if it has none. */
export function evolutionFor(base: WeaponId): Evolution | undefined {
  return EVOLUTIONS.find((e) => e.base === base);
}

export function updateAim(p: PlayerState, input: PlayerInput): void {
  p.aimAngle = Math.atan2(input.aimWorldY - p.pos.y, input.aimWorldX - p.pos.x);
}

/** Equip an owned weapon by id (no-op if not owned). */
export function equipWeapon(p: PlayerState, id: WeaponId): void {
  if (p.owned.includes(id)) p.weapon = id;
}

/** Step through the owned weapons; dir = +1 next, -1 previous. */
export function cycleWeapon(p: PlayerState, dir: number): void {
  const n = p.owned.length;
  if (n === 0) return;
  const i = p.owned.indexOf(p.weapon);
  p.weapon = p.owned[(((i + dir) % n) + n) % n];
}

export function hasAmmo(p: PlayerState, def: WeaponDef): boolean {
  if (def.startAmmo === undefined) return true;
  return (p.ammo[def.id] ?? 0) > 0;
}

/** Magazine size for a weapon right now (Pack-a-Punch tiers enlarge it); 0 = no magazine. */
export function magSize(state: GameState, def: WeaponDef): number {
  if (!def.mag) return 0;
  const tier = state.papTier[def.id] ?? 0;
  return Math.max(1, Math.round(def.mag * (1 + PAP_MAG_PER_TIER * tier)));
}

/** Rounds that can go into the mag: the total left for limited weapons, unlimited otherwise. */
function available(p: PlayerState, def: WeaponDef): number {
  return def.startAmmo === undefined ? Infinity : Math.max(0, Math.floor(p.ammo[def.id] ?? 0));
}

/** Rounds loaded right now (absent = a full mag, capped by what is left). */
export function loadedRounds(state: GameState, p: PlayerState, def: WeaponDef): number {
  const size = magSize(state, def);
  if (!size) return Infinity;
  return Math.min(p.mag[def.id] ?? size, size, available(p, def));
}

/** Seconds a full reload of this weapon takes right now (for the HUD ring). */
export function reloadDuration(def: WeaponDef, size: number): number {
  const t = def.reloadTime ?? 1;
  return def.reloadPerRound ? t * Math.max(1, size) : t;
}

/**
 * Magazine + reload step for the equipped weapon. Returns true when the weapon can
 * fire this tick. Auto-reloads when empty, when asked (input.reload), and when a
 * partly-spent mag has been idle a moment. Tube-fed guns load shell by shell and a
 * trigger pull interrupts once at least one shell is in.
 */
function stepMagazine(state: GameState, p: PlayerState, input: PlayerInput, def: WeaponDef, dt: number): boolean {
  const size = magSize(state, def);
  if (!size) {
    p.reload = 0;
    p.reloadW = '';
    return true;
  }
  if (p.reloadW && p.reloadW !== def.id) {
    p.reload = 0; // switched weapons mid-reload: the old one stays as it was
    p.reloadW = '';
  }
  let loaded = loadedRounds(state, p, def);
  const canLoad = Math.min(size, available(p, def));
  if (p.reloadW === def.id) {
    if (def.reloadPerRound && input.fire && loaded > 0) {
      p.reload = 0; // pump it now — the shells already in will do
      p.reloadW = '';
    } else {
      p.reload -= dt;
      if (p.reload <= 0) {
        if (def.reloadPerRound) {
          loaded = Math.min(canLoad, loaded + 1);
          p.mag[def.id] = loaded;
          if (loaded < canLoad) p.reload += (def.reloadTime ?? 0.4) * reloadMult(p);
          else (p.reload = 0), (p.reloadW = '');
        } else {
          p.mag[def.id] = canLoad;
          p.reload = 0;
          p.reloadW = '';
        }
      }
      return false; // can't fire mid-reload
    }
  }
  const wantsTopUp = input.reload || (loaded <= size * AUTO_RELOAD_FRAC && p.sinceFire >= AUTO_RELOAD_IDLE && !input.fire);
  if (loaded < canLoad && (loaded === 0 || wantsTopUp)) {
    p.reloadW = def.id;
    p.reload = (def.reloadTime ?? 1) * reloadMult(p);
    p.mag[def.id] = loaded;
    return false;
  }
  return loaded > 0;
}

/**
 * #55 where pellet `i` of a trigger pull goes, relative to the aim (radians).
 * A single round: random within the CURRENT spread — a cold first shot uses only
 * FIRST_SHOT_SPREAD of the weapon's spread, held fire blooms (heat) to all of it,
 * so it is never looser than the weapon's spread. Pellets: a fixed pattern — pellet 0
 * dead on the aim, the rest fanned evenly across the spread with a little jitter
 * inside their slot, so a blast always covers its cone the same way.
 */
export function shotOffset(def: WeaponDef, i: number, heat: number, rng: () => number): number {
  const spread = def.spread ?? 0;
  if (!spread) return 0;
  const n = def.pellets ?? 1;
  if (n <= 1) return (rng() - 0.5) * spread * (FIRST_SHOT_SPREAD + (1 - FIRST_SHOT_SPREAD) * Math.min(1, heat));
  if (i === 0) return 0;
  const slots = n - 1;
  const slot = (i - 1 + 0.5 + (rng() - 0.5) * 0.7) / slots; // 0..1 across the fan
  return (slot - 0.5) * spread;
}

/** Guns and the RPG spawn bullets here. Melee is resolved separately in melee.ts. */
export function updateFiring(
  state: GameState,
  p: PlayerState,
  input: PlayerInput,
  dt: number,
  rng: () => number = Math.random,
): void {
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  const def = WEAPONS[p.weapon];

  // Minigun spin-up while holding fire, decay otherwise (even after a weapon switch).
  const spinUp = def.spinUpTime ?? 0.001;
  const spinning = def.id === 'minigun' && input.fire;
  p.spin = spinning
    ? Math.min(1, p.spin + dt / spinUp)
    : Math.max(0, p.spin - dt / (spinUp * 0.5));

  p.sinceFire += dt;
  // #55 the bloom settles a beat after the trigger is let go (any weapon: it's the shooter's, not the gun's)
  if (p.heat && p.sinceFire > HEAT_HOLD) p.heat = Math.max(0, p.heat - HEAT_COOL * dt);
  if (def.kind === 'melee') return; // handled by updateMelee
  const ready = stepMagazine(state, p, input, def, dt);
  if (!input.fire || !ready || p.fireCooldown > 0 || !hasAmmo(p, def)) return;

  const rateScale = def.id === 'minigun' ? 0.2 + 0.8 * p.spin : 1;
  const pap = PAP_TIER_DMG[state.papTier[p.weapon] ?? 0] ?? 1; // Pack-a-Punch tier multiplier
  const dmg = def.damage * damageMult(state) * pap; // perk- + PaP-scaled
  const owner = state.players.indexOf(p); // life-steal credit / friendly-fire attribution
  // B10: how far to rewind enemies for THIS shot's hit test. Host/solo local
  // player views the live world (viewTick 0) → lag 0 → today's exact path. A
  // guest firing off a stale snapshot gets a bounded positive rewind.
  const lag = bulletLagFor(state, input.viewTick);
  const pellets = def.pellets ?? 1;
  const heat = p.heat ?? 0;
  const steady = pellets === 1 && heat <= STEADY_HEAT;
  for (let i = 0; i < pellets; i++) {
    const a = p.aimAngle + shotOffset(def, i, heat, rng);
    state.bullets.push({
      id: state.nextBulletId++,
      pos: { x: p.pos.x, y: p.pos.y },
      vel: { x: Math.cos(a) * def.bulletSpeed!, y: Math.sin(a) * def.bulletSpeed! },
      ttl: def.bulletTtl!,
      damage: dmg,
      splashRadius: def.splashRadius ?? 0,
      splashDamage: (def.splashDamage ?? 0) * damageMult(state) * pap,
      hostile: false,
      owner,
      wpn: def.id,
      elem: state.papElem[def.id], // #35 Pack-a-Punch element round (undefined until packed)
      ...(def.pierce ? { pierce: def.pierce } : {}),
      ...(steady ? { aim: 1 as const } : {}),
      lag,
    });
  }
  if (def.heat) p.heat = Math.min(1, heat + def.heat);
  const loadedBefore = def.mag ? loadedRounds(state, p, def) : 0;
  if (def.startAmmo !== undefined) p.ammo[def.id] = (p.ammo[def.id] ?? 0) - 1;
  if (def.mag) p.mag[def.id] = loadedBefore - 1;
  p.sinceFire = 0;
  p.fireCooldown = 1 / (def.fireRate * rateScale * fireRateMult(state) * drinkFireRate(p));
}

/**
 * Integrate bullet motion and age them. Removal + explosions happen in combat.
 *
 * `hostileScale` (A9 Zed-Time) slows ENEMY (hostile) projectiles only: their
 * position AND ttl integrate with `dt * hostileScale`, so an acid glob crawls
 * but still travels its full range (dodge-able in bullet-time). Player bullets
 * always use full `dt`, so the squad's fire is unaffected.
 */
export function updateBullets(state: GameState, dt: number, hostileScale = 1): void {
  for (const b of state.bullets) {
    const bdt = b.hostile ? dt * hostileScale : dt;
    b.pos.x += b.vel.x * bdt;
    b.pos.y += b.vel.y * bdt;
    b.ttl -= bdt;
  }
}
