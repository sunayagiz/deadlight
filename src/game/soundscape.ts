/**
 * The building's soundscape (render/audio layer only): footsteps on each floor
 * surface, every zombie type's own voice (idle / attack / death), the sewer's
 * dripping and the generator's hum, and the odd far-off glass break or door
 * slam. Everything is positioned in the world and played through SoundEngine,
 * so you hear WHERE things are — and hear them muffled behind walls.
 */
import type { EnemyType } from '../sim/types';
import { ROOM_REVERB, ROOM_SURFACE, SURFACE_VARIANTS, nextVariant, type ReverbKind, type Surface } from './audiomix';
import type { LoopHandle, SoundEngine } from './audio';
import { HUM_ROOMS, ROOMS, WET_ROOMS, type Room } from './decor';

interface Voice {
  idle: string[];
  rate: [number, number];
  vol: number;
  attackRate: number;
  step: 'shuffle' | 'heavy' | 'claw' | 'light';
}

/** Each type sounds like itself (keys from tools/art/pack_sfx.py FX). */
export const ZOMBIE_VOICE: Record<EnemyType, Voice> = {
  shambler: { idle: ['zv_moan_1', 'zv_moan_2', 'zv_moan_3', 'zv_moan_4', 'zv_moan_5'], rate: [0.86, 1.04], vol: 0.42, attackRate: 0.95, step: 'shuffle' },
  runner: { idle: ['zv_snarl_1', 'zv_snarl_2', 'zv_snarl_3'], rate: [1.0, 1.18], vol: 0.42, attackRate: 1.15, step: 'light' },
  brute: { idle: ['zv_brute_1', 'zv_brute_2', 'zv_brute_3'], rate: [0.9, 1.0], vol: 0.58, attackRate: 0.72, step: 'heavy' },
  bloater: { idle: ['zv_gurgle_1', 'zv_gurgle_2', 'zv_gurgle_3'], rate: [0.66, 0.76], vol: 0.62, attackRate: 0.6, step: 'heavy' },
  screamer: { idle: ['zv_shriek_1', 'zv_shriek_2'], rate: [0.95, 1.08], vol: 0.55, attackRate: 1.2, step: 'heavy' },
  hound: { idle: ['growl', 'snarl'], rate: [0.92, 1.12], vol: 0.46, attackRate: 1.3, step: 'claw' },
  spitter: { idle: ['zv_gurgle_3', 'zv_spit_1'], rate: [1.1, 1.24], vol: 0.4, attackRate: 1.1, step: 'shuffle' },
  boomer: { idle: ['zv_gurgle_1', 'zv_gurgle_2'], rate: [1.12, 1.28], vol: 0.44, attackRate: 1.2, step: 'light' },
  stalker: { idle: ['zv_hiss_1', 'zv_hiss_2'], rate: [0.9, 1.04], vol: 0.36, attackRate: 1.05, step: 'light' },
  armored: { idle: ['zv_armor_1', 'zv_armor_2'], rate: [0.86, 0.96], vol: 0.46, attackRate: 0.85, step: 'heavy' },
  // #35 bosses: the brute's growl dropped into a pit, a gurgling shriek, a hollow armoured roar
  butcher: { idle: ['zv_brute_1', 'zv_brute_2', 'zv_brute_3'], rate: [0.58, 0.66], vol: 0.66, attackRate: 0.55, step: 'heavy' },
  broodmother: { idle: ['zv_shriek_1', 'zv_gurgle_2', 'zv_gurgle_3'], rate: [0.7, 0.8], vol: 0.6, attackRate: 0.75, step: 'heavy' },
  warden: { idle: ['zv_armor_1', 'zv_armor_2', 'zv_brute_2'], rate: [0.5, 0.58], vol: 0.7, attackRate: 0.5, step: 'heavy' },
};

const DEATH = ['zv_death_1', 'zv_death_2', 'zv_death_3', 'zv_death_4'];
const ATTACK = ['zv_attack_1', 'zv_attack_2', 'zv_attack_3'];
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const between = ([lo, hi]: [number, number]): number => lo + Math.random() * (hi - lo);

/** The room a point is in (later ROOMS win: the cave and generator cut into the sewer), or null in a corridor. */
export function roomAt(x: number, y: number): Room | null {
  for (let i = ROOMS.length - 1; i >= 0; i--) {
    const r = ROOMS[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
  }
  return null;
}

export function surfaceAt(x: number, y: number): Surface {
  const r = roomAt(x, y);
  return (r && ROOM_SURFACE[r.name]) || 'con';
}

export function reverbAt(x: number, y: number): ReverbKind {
  const r = roomAt(x, y);
  return (r && ROOM_REVERB[r.name]) || 'small';
}

/** Distance from a point to a rect (0 inside). */
const rectDist = (x: number, y: number, r: { x: number; y: number; w: number; h: number }): number =>
  Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));

/** Did a stride phase (0..1) cross a footfall (0 or 0.5) this frame? */
export function footfall(prev: number, now: number): boolean {
  if (now === prev) return false;
  const wrapped = now < prev; // passed 1 → 0
  return wrapped || (prev < 0.5 && now >= 0.5);
}

export class Soundscape {
  private lastVar = new Map<string, number>();
  private vocalCd = 1.5;
  private enemyNext = new Map<number, number>();
  private lastVocalId = -1;
  private farCd = 9 + Math.random() * 10;
  private drips: LoopHandle | null = null;
  private hum: LoopHandle | null = null;
  private stepsThisFrame = 0;
  private deathCd = 0;
  private sewer = ROOMS.find((r) => WET_ROOMS.includes(r.name)); // #35: whichever map is on
  private genRoom = ROOMS.find((r) => HUM_ROOMS.includes(r.name));

  constructor(private readonly eng: SoundEngine) {}

  private variant(base: string, count: number): string {
    const k = nextVariant(this.lastVar.get(base) ?? -1, count, Math.random());
    this.lastVar.set(base, k);
    return `${base}_${k + 1}`;
  }

  beginFrame(): void {
    this.stepsThisFrame = 0;
  }

  /** A survivor's footfall: the local player's are centred, teammates' are placed in the world. */
  playerStep(x: number, y: number, local: boolean, sprint: boolean): void {
    const s = surfaceAt(x, y);
    const key = this.variant(`step_${s}`, SURFACE_VARIANTS[s]);
    const vol = (s === 'water' ? 0.26 : s === 'metal' ? 0.24 : 0.3) * (sprint ? 1.15 : 1);
    this.eng.play(key, { vol: local ? vol : vol * 0.9, at: local ? undefined : { x, y }, rate: 1, jitter: 0.08, group: 'step', reverb: 0.5 });
  }

  /** A zombie's footfall (only the closest few per frame are voiced). */
  enemyStep(type: EnemyType, x: number, y: number, lx: number, ly: number): void {
    if (this.stepsThisFrame >= 3) return;
    if ((x - lx) ** 2 + (y - ly) ** 2 > 620 * 620) return;
    this.stepsThisFrame++;
    const v = ZOMBIE_VOICE[type];
    const s = surfaceAt(x, y);
    const key = this.variant(`step_${s}`, SURFACE_VARIANTS[s]);
    const at = { x, y };
    if (v.step === 'heavy') {
      this.eng.play(this.variant('thud', 2), { vol: 0.42, at, range: 900, rate: 0.85, jitter: 0.06, group: 'step', reverb: 0.7 });
      this.eng.play(key, { vol: 0.2, at, rate: 0.7, jitter: 0.05, group: 'step' });
    } else if (v.step === 'claw') {
      this.eng.play(key, { vol: 0.13, at, rate: 1.45, jitter: 0.1, group: 'step' });
    } else if (v.step === 'light') {
      this.eng.play(key, { vol: 0.15, at, rate: 0.92, jitter: 0.08, group: 'step' });
    } else {
      // shamblers drag: a duller, slower scuff
      this.eng.play(key, { vol: 0.16, at, rate: 0.78, jitter: 0.06, group: 'step' });
    }
  }

  /**
   * The horde talks: every so often one zombie in earshot groans in its own voice
   * (closer ones more often). Returns a caption for the loud ones (accessibility).
   */
  vocalize(dt: number, t: number, enemies: { id: number; type: EnemyType; pos: { x: number; y: number } }[], lx: number, ly: number): string | null {
    this.vocalCd -= dt;
    this.deathCd = Math.max(0, this.deathCd - dt);
    if (this.vocalCd > 0 || enemies.length === 0) return null;
    // a few random candidates; the closest that isn't on cooldown speaks
    let best: (typeof enemies)[number] | null = null;
    let bd = Infinity;
    for (let k = 0; k < 6; k++) {
      const e = enemies[Math.floor(Math.random() * enemies.length)];
      const d = (e.pos.x - lx) ** 2 + (e.pos.y - ly) ** 2;
      if (d > 1100 * 1100 || (this.enemyNext.get(e.id) ?? 0) > t || e.id === this.lastVocalId) continue;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    const crowd = Math.min(1, enemies.length / 18);
    this.vocalCd = (0.9 - 0.5 * crowd) * (0.6 + Math.random() * 0.8);
    if (!best) return null;
    const v = ZOMBIE_VOICE[best.type];
    this.lastVocalId = best.id;
    this.enemyNext.set(best.id, t + 2.5 + Math.random() * 3.5);
    if (this.enemyNext.size > 200) for (const [id, until] of this.enemyNext) if (until < t) this.enemyNext.delete(id);
    const played = this.eng.play(pick(v.idle), { vol: v.vol, at: best.pos, rate: between(v.rate), jitter: 0.03, group: 'voice', range: 1150, reverb: 1.1 });
    if (!played || bd > 380 * 380) return null;
    return best.type === 'hound' ? '[hellhound snarl]' : best.type === 'runner' || best.type === 'stalker' ? '[snarl]' : '[groan]';
  }

  /** A zombie lunges / starts clawing: a short attack bark. */
  attackBark(type: EnemyType, x: number, y: number): void {
    const v = ZOMBIE_VOICE[type];
    if (type === 'hound') this.eng.play('snarl', { vol: 0.5, at: { x, y }, rate: between([1.1, 1.3]), group: 'voice' });
    else this.eng.play(pick(ATTACK), { vol: v.vol * 1.05, at: { x, y }, rate: v.attackRate * between([0.95, 1.05]), group: 'voice', reverb: 0.9 });
  }

  /** The last sound it makes (rate-limited so a mass kill isn't a wall of death rattles). */
  death(type: EnemyType, x: number, y: number, boss: boolean): void {
    if (!boss && (this.deathCd > 0 || Math.random() < 0.35)) return;
    this.deathCd = 0.18;
    const v = ZOMBIE_VOICE[type];
    if (boss) this.eng.play(pick(v.idle), { vol: 0.8, at: { x, y }, rate: v.rate[0] * 0.8, range: 1600, group: 'voice', reverb: 1.6 });
    else this.eng.play(pick(DEATH), { vol: v.vol * 0.9, at: { x, y }, rate: v.attackRate * between([0.92, 1.05]), group: 'voice' });
  }

  /** Room tone + the odd distant noise. Call once per frame. */
  ambience(dt: number, lx: number, ly: number, powerOn: boolean, paused: boolean): string | null {
    this.eng.setRoom(reverbAt(lx, ly));
    this.drips ??= this.eng.loop('drips', 1.2);
    this.hum ??= this.eng.loop('gen_hum', 0.5);
    if (paused) {
      this.drips?.set(0);
      this.hum?.set(0);
      return null;
    }
    // sewer drips: loud in the tunnel, a faint trickle through the floor nearby
    const ds = this.sewer ? rectDist(lx, ly, this.sewer) : 1e9;
    const inSewer = ds === 0;
    this.drips?.set(0.38 * Math.max(0, 1 - ds / 520), 0, inSewer ? 16000 : 1400);
    // the generator room hums once the power's on
    const dg = this.genRoom ? rectDist(lx, ly, this.genRoom) : 1e9;
    const gx = this.genRoom ? this.genRoom.x + this.genRoom.w / 2 : lx;
    this.hum?.set(powerOn ? 0.2 * Math.max(0, 1 - dg / 700) : 0, Math.max(-0.6, Math.min(0.6, (gx - lx) / 900)), dg === 0 ? 9000 : 900);
    // far away, something breaks
    this.farCd -= dt;
    if (this.farCd <= 0) {
      this.farCd = 16 + Math.random() * 22;
      const a = Math.random() * Math.PI * 2;
      const d = 650 + Math.random() * 350;
      const at = { x: lx + Math.cos(a) * d, y: ly + Math.sin(a) * d };
      const glass = Math.random() < 0.5;
      this.eng.play(glass ? (Math.random() < 0.5 ? 'glass_1' : 'glass_2') : 'slam', { vol: glass ? 0.55 : 0.6, at, range: 1300, rate: between([0.85, 1.0]), group: 'world', reverb: 1.8 });
      return glass ? '[glass shatters somewhere]' : '[a door slams]';
    }
    return null;
  }

  stopLoops(): void {
    this.drips?.stop();
    this.hum?.stop();
    this.drips = null;
    this.hum = null;
  }
}
