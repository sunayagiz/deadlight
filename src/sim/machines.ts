import {
  DEADEYE_CRIT,
  CRIT_CHANCE,
  HAIRTRIGGER_RATE,
  IRONHIDE_HP,
  LIFELINE_REVIVE,
  MAX_DRINKS,
  QUICKHANDS_RELOAD,
  STRIDE_DASH_CD,
  STRIDE_SPEED,
} from '../config';
import type { MachinePerk, PlayerState } from './types';

/**
 * #35 — machine perks (vending machines on the map). Per player, bought with the
 * squad's cash at the machine, max MAX_DRINKS, and going down loses the newest one.
 * Data-driven: the sim reads the derived multipliers below; nothing else knows a perk.
 */
export interface MachineDef {
  id: MachinePerk;
  name: string;
  desc: string;
  cost: number;
  soloCost?: number; // cheaper in a solo run (LIFELINE)
  needsPower: boolean;
  color: number; // render: machine glow + HUD badge rim
}

export const MACHINES: Record<MachinePerk, MachineDef> = {
  ironhide: { id: 'ironhide', name: 'IRONHIDE', desc: `+${IRONHIDE_HP} max HP`, cost: 2500, needsPower: true, color: 0xff4040 },
  quickhands: { id: 'quickhands', name: 'QUICKHANDS', desc: 'reload twice as fast', cost: 3000, needsPower: true, color: 0x5cff6a },
  lifeline: { id: 'lifeline', name: 'LIFELINE', desc: 'revive twice as fast · solo: +1 self-revive', cost: 1500, soloCost: 500, needsPower: false, color: 0x5ce8ff },
  hairtrigger: { id: 'hairtrigger', name: 'HAIRTRIGGER', desc: '+25% fire rate', cost: 2000, needsPower: true, color: 0xff9a30 },
  stride: { id: 'stride', name: 'STRIDE', desc: '+12% speed · faster dash', cost: 2000, needsPower: true, color: 0xffd93a },
  deadeye: { id: 'deadeye', name: 'DEADEYE', desc: 'headshot chance 12% → 30%', cost: 1500, needsPower: true, color: 0xb45cff },
};

export const MACHINE_ORDER: MachinePerk[] = ['ironhide', 'quickhands', 'lifeline', 'hairtrigger', 'stride', 'deadeye'];

export function hasDrink(p: PlayerState | undefined, id: MachinePerk): boolean {
  return !!p?.drinks?.includes(id);
}

/** Price at the machine right now (LIFELINE is a bargain when you're alone). */
export function machineCost(id: MachinePerk, solo: boolean): number {
  const d = MACHINES[id];
  return solo && d.soloCost !== undefined ? d.soloCost : d.cost;
}

/** Can this player drink from this machine? (not owned yet, a free slot). Power is checked by the caller. */
export function canDrink(p: PlayerState, id: MachinePerk): boolean {
  return !hasDrink(p, id) && (p.drinks?.length ?? 0) < MAX_DRINKS;
}

/** Add the perk and apply its one-time effects (IRONHIDE heals the new headroom; solo LIFELINE adds a self-revive). */
export function drink(p: PlayerState, id: MachinePerk, solo: boolean): void {
  (p.drinks ??= []).push(id);
  if (id === 'ironhide') p.hp += IRONHIDE_HP;
  if (id === 'lifeline' && solo) p.selfReviveCharges += 1;
}

/** Going down costs the newest machine perk (COD-lite: tension without wiping the build). */
export function loseNewestDrink(p: PlayerState): MachinePerk | undefined {
  return p.drinks?.pop();
}

// ── derived multipliers (all 1 / 0 without the perk) ─────────────────────────
export const drinkMaxHp = (p?: PlayerState): number => (hasDrink(p, 'ironhide') ? IRONHIDE_HP : 0);
export const reloadMult = (p?: PlayerState): number => (hasDrink(p, 'quickhands') ? QUICKHANDS_RELOAD : 1);
export const reviveMult = (p?: PlayerState): number => (hasDrink(p, 'lifeline') ? LIFELINE_REVIVE : 1);
export const drinkFireRate = (p?: PlayerState): number => (hasDrink(p, 'hairtrigger') ? HAIRTRIGGER_RATE : 1);
export const drinkSpeed = (p?: PlayerState): number => (hasDrink(p, 'stride') ? STRIDE_SPEED : 1);
export const dashCdMult = (p?: PlayerState): number => (hasDrink(p, 'stride') ? STRIDE_DASH_CD : 1);
export const critChance = (p?: PlayerState): number => (hasDrink(p, 'deadeye') ? DEADEYE_CRIT : CRIT_CHANCE);
