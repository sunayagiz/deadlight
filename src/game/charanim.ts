/**
 * Character sprite sizing + walk-cycle timing (render-only, pure → unit-tested).
 *
 * Every character is a 4×4 spritesheet of one stride rendered top-down from a rigged
 * Meshy model (tools/art). The game sizes each sheet so the BODY matches the sim's
 * collision radius (visual = hitbox), and advances the stride with the entity's real
 * speed so feet never skate: at the type's base speed the clip plays at its natural
 * length, faster movers stride faster, a standing body holds its pose.
 */
import { CHAR_ART, type CharArt } from './charArt.gen';

export { CHAR_ART };

/** How a type's body is measured against its radius: across the shoulders (lat) or nose-to-tail (len). */
const SIZE_RULE: Record<string, { by: 'lat' | 'len'; k: number }> = {
  hound: { by: 'len', k: 5.9 }, // a dog is long and thin from above — size it by its length
  stalker: { by: 'lat', k: 3.7 }, // crouched with its claws spread wide
};
const DEFAULT_RULE = { by: 'lat' as const, k: 3.2 };

/** The player's stride clip is a slow 3.3 s walk-and-shoot; at full jog it should cycle ~1/s. */
export const PLAYER_LOOP_SEC = 0.95;

/**
 * Attack / death playback lengths (s). The Meshy clips run 0.3–7.7 s; in game a claw
 * cycle is ~1.1 s and a fall ~0.6 s, whatever the source clip's pacing.
 */
export function attackLoopSec(art: CharArt | undefined): number {
  return Math.min(1.3, Math.max(0.6, (art?.attack?.sec ?? 1.1) * 0.4));
}
export const DEATH_PLAY_SEC = 0.6;

/** Display size (world px) of ONE square frame for a character of this type and radius. */
export function charFrameSize(type: string, radius: number, art: CharArt | undefined = CHAR_ART[type]): number {
  if (!art) return radius * 4.7; // legacy single-image fallback
  const rule = SIZE_RULE[type] ?? DEFAULT_RULE;
  const frac = Math.max(0.05, rule.by === 'lat' ? art.lat : art.len);
  return (rule.k * radius) / frac;
}

/**
 * Advance a stride phase (0..1). `speedRatio` = current speed / the type's base speed;
 * `loopSec` = the clip's natural stride length; `dt` = real seconds × game speed.
 */
export function stepPhase(phase: number, speedRatio: number, loopSec: number, dt: number): number {
  const r = Math.max(0, Math.min(2.5, speedRatio));
  if (r < 0.04 || loopSec <= 0) return phase; // standing still holds the pose
  const p = phase + (r / loopSec) * dt;
  return p - Math.floor(p);
}

/** Sheet frame index for a phase. */
export function frameAt(phase: number, frames: number): number {
  return Math.min(frames - 1, Math.max(0, Math.floor(phase * frames)));
}

/** A stable per-entity starting phase so a horde never marches in lockstep. */
export function seedPhase(id: number): number {
  const x = Math.sin(id * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
