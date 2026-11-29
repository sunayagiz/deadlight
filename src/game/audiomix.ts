/**
 * Spatial-audio maths (pure, Phaser/WebAudio-free → unit-tested).
 *
 * The listener is the local player. A sound placed in the world gets:
 *  - a distance falloff (full level inside NEAR, silent at its range),
 *  - a stereo pan from its horizontal offset (a zombie on your left is in the left ear),
 *  - air absorption (far sounds lose their top end),
 *  - occlusion: behind a wall / closed door it is quieter and heavily muffled,
 * and every room has its own reverb character (tunnel echo, cave, tiled ward …).
 */

export const NEAR = 140; // px: inside this a sound plays at full level, centred
export const PAN_SPAN = 560; // px of horizontal offset that reaches full pan
export const DEFAULT_RANGE = 1150; // px: default hearing range

export interface SpatialMix {
  gain: number; // 0..1 multiplier on the voice level
  pan: number; // -1 (left) .. 1 (right)
  cutoff: number; // Hz, lowpass on the voice
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Mix for a source at (dx, dy) from the listener. `occluded` = a wall / closed door is in between. */
export function spatialMix(dx: number, dy: number, occluded: boolean, range = DEFAULT_RANGE): SpatialMix {
  const d = Math.hypot(dx, dy);
  const t = clamp((d - NEAR) / Math.max(1, range - NEAR), 0, 1);
  let gain = (1 - t) ** 1.7;
  // a source right on top of you sits in the middle; pan builds with distance
  const pan = clamp(dx / PAN_SPAN, -1, 1) * 0.85 * clamp(d / 90, 0, 1);
  // air absorption: 18 kHz close → ~2.6 kHz at the edge of hearing (log-spaced)
  let cutoff = 18000 * Math.pow(2600 / 18000, t);
  if (occluded) {
    gain *= 0.5;
    cutoff = Math.min(cutoff, 820);
  }
  return { gain, pan, cutoff };
}

/** Master lowpass for a "muffle" amount 0..1 (low HP, a blast next to you). Log-spaced so it feels even. */
export function muffleCutoff(amount: number): number {
  return 20000 * Math.pow(560 / 20000, clamp(amount, 0, 1));
}

/** Low-HP muffle target: none above 45% HP, building to ~0.62 at the brink. */
export function lowHpMuffle(hp: number, maxHp = 100): number {
  const f = clamp(hp / maxHp, 0, 1);
  return f >= 0.45 ? 0 : 0.62 * ((0.45 - f) / 0.45) ** 1.2;
}

// ── Room reverb ─────────────────────────────────────────────────────────────

export type ReverbKind = 'small' | 'stone' | 'hall' | 'tile' | 'garage' | 'metal' | 'tunnel' | 'cave';

export interface ReverbPreset {
  decay: number; // s to -60 dB
  wet: number; // send level the room gets
  damp: number; // Hz: the tail's starting brightness (it darkens as it decays)
  pre: number; // s pre-delay
  echoes?: number[]; // s: discrete slap-back taps (long tunnels)
  ring?: number[]; // Hz: metallic resonances mixed into the tail
}

export const REVERB: Record<ReverbKind, ReverbPreset> = {
  small: { decay: 0.6, wet: 0.13, damp: 7000, pre: 0.006 },
  stone: { decay: 1.3, wet: 0.2, damp: 6000, pre: 0.012 },
  hall: { decay: 2.0, wet: 0.26, damp: 5200, pre: 0.02 },
  tile: { decay: 0.95, wet: 0.2, damp: 9000, pre: 0.008 },
  garage: { decay: 1.6, wet: 0.22, damp: 4500, pre: 0.016 },
  metal: { decay: 1.5, wet: 0.24, damp: 7500, pre: 0.01, ring: [310, 523, 1180] },
  tunnel: { decay: 2.6, wet: 0.36, damp: 3600, pre: 0.03, echoes: [0.13, 0.27] },
  cave: { decay: 2.2, wet: 0.32, damp: 2600, pre: 0.024 },
};

/** Which reverb a room wears (room names from decor.ts ROOMS; anything else = a small corridor). */
export const ROOM_REVERB: Record<string, ReverbKind> = {
  lobby: 'stone',
  hall: 'hall',
  west: 'tile',
  east: 'tile',
  parking: 'garage',
  warehouse: 'metal',
  sewer: 'tunnel',
  cave: 'cave',
  generator: 'metal',
  vault: 'metal', // #35 the sealed vault rings like a tank
  // #35 BLACKWATER METRO
  ticket: 'hall',
  platform_n: 'tunnel',
  platform_s: 'tunnel',
  tracks: 'tunnel',
  offices_w: 'small',
  offices_e: 'small',
  flooded: 'cave',
  service: 'metal',
  depot: 'garage',
  siding: 'garage', // #45
};

/**
 * A synthetic stereo impulse response for a preset: a few early reflections, then
 * decorrelated noise under an exponential envelope whose top end darkens over time
 * (high frequencies die first, like a real room), plus optional slap-back echoes
 * (tunnels) and metallic ringing (steel rooms). `rand` makes it deterministic in tests.
 */
export function impulse(p: ReverbPreset, sr: number, rand: () => number = Math.random): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const len = Math.max(1, Math.floor(sr * (p.decay * 1.1 + p.pre)));
  const out: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(len), new Float32Array(len)];
  const pre = Math.floor(p.pre * sr);
  for (let ch = 0; ch < 2; ch++) {
    const buf = out[ch];
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const env = Math.exp((-6.9 * t) / p.decay); // -60 dB at `decay`
      // one-pole lowpass whose cutoff slides down as the tail decays
      const fc = Math.max(300, p.damp * Math.exp((-2.2 * t) / p.decay));
      const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
      lp += a * ((rand() * 2 - 1) - lp);
      let v = lp * env;
      if (p.ring) for (const f of p.ring) v += 0.08 * Math.sin(2 * Math.PI * f * t + ch * 1.3) * env * Math.exp(-3 * t);
      buf[i] = v;
    }
    // early reflections: sparse taps in the first ~50 ms, different per ear
    for (let k = 0; k < 6; k++) {
      const at = pre + Math.floor((0.004 + rand() * 0.045) * sr);
      if (at < len) buf[at] += (rand() < 0.5 ? -1 : 1) * (0.5 - k * 0.06);
    }
    if (p.echoes)
      for (const e of p.echoes) {
        const at = pre + Math.floor(e * sr) + ch * Math.floor(0.004 * sr);
        for (let j = 0; j < Math.floor(0.012 * sr) && at + j < len; j++) buf[at + j] += 0.32 * (rand() * 2 - 1) * Math.exp(-j / (0.003 * sr));
      }
  }
  // normalise to unit energy so every room sits at the same loudness for a given `wet`
  let e = 0;
  for (const b of out) for (let i = 0; i < len; i++) e += b[i] * b[i];
  const g = e > 0 ? 1 / Math.sqrt(e / 2) : 1;
  for (const b of out) for (let i = 0; i < len; i++) b[i] *= g * 0.6;
  return out;
}

// ── Surfaces (footsteps) ────────────────────────────────────────────────────

export type Surface = 'con' | 'wood' | 'tile' | 'metal' | 'water' | 'grav';

export const ROOM_SURFACE: Record<string, Surface> = {
  lobby: 'con',
  hall: 'wood',
  west: 'tile',
  east: 'tile',
  parking: 'con',
  warehouse: 'metal',
  sewer: 'water',
  cave: 'grav',
  generator: 'metal',
  vault: 'metal',
  ticket: 'tile',
  platform_n: 'tile',
  platform_s: 'tile',
  tracks: 'grav',
  offices_w: 'wood',
  offices_e: 'wood',
  flooded: 'water',
  service: 'metal',
  depot: 'con',
  siding: 'con', // #45
};

/** How many recorded variants each surface has (tools/art/pack_sfx.py FX). */
export const SURFACE_VARIANTS: Record<Surface, number> = { con: 4, wood: 3, tile: 3, metal: 3, water: 3, grav: 3 };

/** Pick a variant index that never repeats the previous one (no machine-gun footsteps). */
export function nextVariant(prev: number, count: number, r: number): number {
  if (count <= 1) return 0;
  const k = Math.floor(r * (count - 1));
  return k >= prev ? k + 1 : k;
}
