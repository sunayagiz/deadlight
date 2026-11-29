import { ARMOR_MELEE_BONUS, PAP_TIER_DMG } from '../config';
import { ZOMBIES } from './enemies';
import { applyLifesteal, damageMult } from './perks';
import { WEAPONS, type WeaponDef } from './weapons';
import { hitProp, propSize, statsOf } from './props';
import { drinkFireRate } from './machines';
import { applyElement } from './combat';
import type { GameState, PlayerInput, PlayerState } from './types';

const HIT_FLASH = 0.08;
const SWING_TIME = 0.12; // seconds the swing arc is shown / active

/** Shortest signed angular distance from a to b, in [-PI, PI]. */
function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Damage every enemy inside the weapon's reach and swing arc, centered on aim. */
function hitArc(state: GameState, p: PlayerState, def: WeaponDef, damage: number): void {
  const slot = state.players.indexOf(p);
  // crates and barrels in the swing take the hit too (smash a crate with the bat)
  for (const pr of state.props) {
    if (pr.hp <= 0) continue;
    const dx = pr.x - p.pos.x;
    const dy = pr.y - p.pos.y;
    const reach = (def.range ?? 0) + propSize(pr.kind) / 2;
    if (dx * dx + dy * dy > reach * reach) continue;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), p.aimAngle)) > (def.arc ?? 0)) continue;
    hitProp(state, pr, damage, slot);
  }
  for (const e of state.enemies) {
    const dx = e.pos.x - p.pos.x;
    const dy = e.pos.y - p.pos.y;
    const reach = (def.range ?? 0) + ZOMBIES[e.type].radius;
    if (dx * dx + dy * dy > reach * reach) continue;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), p.aimAngle)) > (def.arc ?? 0)) continue;
    // melee bypasses armor entirely and gets a bonus against it — the intended answer
    const dmg = damage * (ZOMBIES[e.type].bulletResist ? ARMOR_MELEE_BONUS : 1);
    e.hp -= dmg;
    e.hitFlash = HIT_FLASH;
    if (slot >= 0) {
      e.lh = slot;
      e.lw = def.id;
      statsOf(p).dealt += dmg;
    }
    // #35 a packed blade burns / freezes / shocks too (a held chainsaw never arcs: it would every tick)
    const elem = state.papElem[def.id];
    if (!(def.hold && elem === 'shock')) applyElement(state, e, elem, dmg, slot, def.id);
    applyLifesteal(state, p, dmg); // leech perk credit
  }
}

/**
 * Melee combat. Swing weapons (katana/bat) land one arc hit per cooldown;
 * held weapons (chainsaw) apply continuous dps and burn fuel. fireCooldown is
 * decremented in updateFiring, so this only reads/sets it.
 */
export function updateMelee(state: GameState, p: PlayerState, input: PlayerInput, dt: number): void {
  p.meleeSwing = Math.max(0, p.meleeSwing - dt);

  const def = WEAPONS[p.weapon];
  if (def.kind !== 'melee' || !input.fire) return;

  const limited = def.startAmmo !== undefined;
  if (limited && (p.ammo[def.id] ?? 0) <= 0) return;

  const dmgMult = damageMult(state) * (PAP_TIER_DMG[state.papTier[p.weapon] ?? 0] ?? 1);
  if (def.hold) {
    hitArc(state, p, def, def.damage * dmgMult * dt); // dps
    p.meleeSwing = 0.05;
    if (limited) p.ammo[def.id] = (p.ammo[def.id] ?? 0) - dt;
  } else {
    if (p.fireCooldown > 0) return;
    hitArc(state, p, def, def.damage * dmgMult);
    p.fireCooldown = 1 / (def.fireRate * drinkFireRate(p));
    p.meleeSwing = SWING_TIME;
  }
}
