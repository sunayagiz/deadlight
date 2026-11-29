import { COST_LURE, COST_MOLOTOV, COST_WEAPON_CATALYST, PLAYER_MAX_HP } from '../config';
import { giveThrowable } from './throwables';
import { effectiveMaxHp } from './perks';
import { WEAPONS } from './weapons';
import type { GameState, PlayerState, ThrowKind, WeaponId } from './types';

export interface ShopItem {
  id: string;
  name: string;
  cost: number;
  kind: 'heal' | 'ammo' | 'weapon' | 'catalyst' | 'throwable';
  weapon?: WeaponId; // for weapon buys
  throwable?: ThrowKind; // #35: molotovs / lures (fill the THROW slot)
  amount?: number; // heal amount, or ammo granted for a weapon buy
}

/**
 * Between-wave catalog (design: co-op shared economy). Purchases are host-
 * authoritative — they flow in through PlayerInput.buy so guests buy too. Buying
 * a weapon you own instead tops up its ammo.
 */
// Utility (heal/ammo) stays cheap; weapons are deliberately pricey so you can't
// vending-machine a full arsenal early — travel to wall-buys or gamble the Box.
export const SHOP: ShopItem[] = [
  { id: 'heal', name: 'Medkit  +60 HP', cost: 90, kind: 'heal', amount: 60 },
  { id: 'ammo', name: 'Ammo Resupply', cost: 70, kind: 'ammo' },
  { id: 'smg', name: 'SMG', cost: 320, kind: 'weapon', weapon: 'smg', amount: 0 },
  { id: 'shotgun', name: 'Shotgun', cost: 450, kind: 'weapon', weapon: 'shotgun', amount: 0 },
  { id: 'machinegun', name: 'Machine Gun', cost: 750, kind: 'weapon', weapon: 'machinegun', amount: 0 },
  { id: 'chainsaw', name: 'Chainsaw  +300', cost: 700, kind: 'weapon', weapon: 'chainsaw', amount: 300 },
  { id: 'minigun', name: 'Minigun  +400', cost: 1100, kind: 'weapon', weapon: 'minigun', amount: 400 },
  { id: 'rpg', name: 'RPG  +6', cost: 1300, kind: 'weapon', weapon: 'rpg', amount: 6 },
  // A6 — the evolution gate: grants one catalyst token, spent at Pack-a-Punch to
  // evolve a PaP'd weapon into its super-form. Deliberately the priciest buy.
  { id: 'catalyst', name: 'Weapon Catalyst', cost: COST_WEAPON_CATALYST, kind: 'catalyst' },
  // #35 throwables: they take the THROW slot until spent (frags come back next wave)
  { id: 'molotov', name: 'Molotov  x2', cost: COST_MOLOTOV, kind: 'throwable', throwable: 'molotov', amount: 2 },
  { id: 'lure', name: 'Lure Bomb  x1', cost: COST_LURE, kind: 'throwable', throwable: 'lure', amount: 1 },
];

function grant(p: PlayerState, weapon: WeaponId, amount: number): void {
  p.ammo[weapon] = (p.ammo[weapon] ?? 0) + amount;
}

/** Refill every limited weapon the player owns to a healthy reserve. */
function resupply(p: PlayerState): void {
  for (const id of p.owned) {
    const def = WEAPONS[id];
    if (def.startAmmo !== undefined) p.ammo[id] = Math.max(p.ammo[id] ?? 0, def.startAmmo);
  }
}

/**
 * Attempt purchase `index` for player slot `pi`. Returns true on success.
 * Silently no-ops on bad index / not enough cash / already-owned weapon (ammo
 * top-up counts as success only when the weapon carries ammo).
 */
export function buy(state: GameState, pi: number, index: number): boolean {
  const item = SHOP[index];
  const p = state.players[pi];
  if (!item || !p || !p.alive || p.downed || p.away) return false;
  if (state.cash < item.cost) return false;

  if (item.kind === 'heal') {
    const max = effectiveMaxHp(state, p);
    if (p.hp >= max) return false; // no waste
    p.hp = Math.min(max, p.hp + (item.amount ?? PLAYER_MAX_HP));
  } else if (item.kind === 'ammo') {
    resupply(p);
  } else if (item.kind === 'catalyst') {
    p.catalysts += 1; // one token per purchase; spent later at Pack-a-Punch
  } else if (item.kind === 'throwable') {
    if (!giveThrowable(p, item.throwable!, item.amount ?? 1)) return false; // already carrying the max
  } else {
    const w = item.weapon!;
    const limited = WEAPONS[w].startAmmo !== undefined;
    if (!p.owned.includes(w)) {
      p.owned.push(w);
      if (limited) grant(p, w, item.amount ?? 0);
      p.weapon = w; // auto-equip the fresh buy
    } else if (limited) {
      grant(p, w, item.amount ?? 0); // duplicate limited weapon = more ammo
    } else {
      return false; // already own an infinite-ammo weapon, nothing to give
    }
  }
  state.cash -= item.cost;
  return true;
}
