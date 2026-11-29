/**
 * One-shot ("edge") input fields — a dash, a buy, a weapon switch, a reload — must
 * reach the sim EXACTLY once. Two things broke that:
 *  - the fixed-step loop can run 0 steps in a render frame (GAME_SPEED < 1 makes it
 *    routine): the frame's edges were simply dropped;
 *  - it can also run 2+ steps in one frame (a hitch), and a guest's last input stays
 *    in the host's slot until the next packet: the same buy/use would apply twice.
 * So edges are latched until a step consumes them, then cleared. Pure → unit-tested.
 */
import type { PlayerInput } from './types';

/** Carry any unconsumed one-shots from `older` into `into` (fresher values win). */
export function mergeEdges(into: PlayerInput, older: PlayerInput | null | undefined): PlayerInput {
  if (!older) return into;
  into.dash = into.dash || older.dash;
  into.reroll = into.reroll || older.reroll;
  into.use = into.use || older.use;
  into.ability = into.ability || older.ability;
  into.reload = into.reload || older.reload;
  if (into.weaponSlot < 0) into.weaponSlot = older.weaponSlot;
  if (into.weaponCycle === 0) into.weaponCycle = older.weaponCycle;
  if (into.buy < 0) into.buy = older.buy;
  if (into.perk < 0) into.perk = older.perk;
  if (into.banish < 0) into.banish = older.banish;
  into.ping = into.ping ?? older.ping;
  into.place = into.place ?? older.place;
  into.throwAt = into.throwAt ?? older.throwAt ?? null;
  if ((into.chat ?? -1) < 0) into.chat = older.chat ?? -1;
  return into;
}

/** Strip the one-shots after a step consumed them (continuous move/aim/fire stay). */
export function clearEdges(i: PlayerInput): void {
  i.dash = false;
  i.reroll = false;
  i.use = false;
  i.ability = false;
  i.reload = false;
  i.weaponSlot = -1;
  i.weaponCycle = 0;
  i.buy = -1;
  i.perk = -1;
  i.banish = -1;
  i.ping = null;
  i.place = null;
  i.throwAt = null;
  i.chat = -1;
}

/** True when the input still carries an unconsumed one-shot. */
export function hasEdges(i: PlayerInput): boolean {
  return (
    i.dash || i.reroll || i.use || i.ability || i.reload ||
    i.weaponSlot >= 0 || i.weaponCycle !== 0 || i.buy >= 0 || i.perk >= 0 || i.banish >= 0 ||
    i.ping !== null || i.place !== null || !!i.throwAt || (i.chat ?? -1) >= 0
  );
}
