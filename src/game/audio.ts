/**
 * Deadlight's own WebAudio voice engine (render layer only, never touches the sim).
 *
 * Phaser builds a whole node chain + a Sound object for every one-shot, which is
 * wasteful for the hundreds of footsteps / impacts / growls a horde makes. This
 * plays the already-decoded AudioBuffers from Phaser's cache through a tiny graph:
 *
 *   source → gain → panner → lowpass ─┬─→ sfxBus ──────────────→ Phaser master (mute/volume)
 *                                      └─→ send → room reverb ──↗
 *   Phaser master volume → master lowpass (low-HP / blast muffle) → speakers
 *
 * Voices are capped per group (oldest is stolen with a short fade), the room
 * reverb crossfades between two convolvers when you walk into another room, and
 * a blast next to you briefly rings in your ears. Pure maths lives in ./audiomix.
 */
import { REVERB, impulse, muffleCutoff, spatialMix, type ReverbKind } from './audiomix';

export type VoiceGroup = 'gun' | 'step' | 'voice' | 'impact' | 'world' | 'ui' | 'speech';

const GROUP_CAP: Record<VoiceGroup, number> = { gun: 10, step: 6, voice: 6, impact: 8, world: 8, ui: 6, speech: 3 };
const MAX_VOICES = 34;

export interface PlayOpts {
  vol?: number;
  rate?: number;
  jitter?: number; // ± fraction of pitch variation
  at?: { x: number; y: number }; // world position (omit = the listener's own sound, centred)
  range?: number; // hearing range px
  occlude?: boolean; // muffle when a wall is between source and listener (default true for positioned sounds)
  reverb?: number; // send multiplier (1 = the room's normal amount)
  group?: VoiceGroup;
  delay?: number; // s
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  group: VoiceGroup;
  t0: number;
  nodes: AudioNode[];
}

export interface LoopHandle {
  set(vol: number, pan?: number, cutoff?: number): void;
  stop(): void;
}

/** What the engine needs from Phaser's WebAudioSoundManager (kept structural → no Phaser import). */
export interface WebAudioHost {
  context: AudioContext;
  destination: AudioNode; // masterMuteNode (honours mute)
  masterVolumeNode: GainNode;
  mute: boolean;
  volume: number;
}

const engines = new WeakMap<AudioContext, SoundEngine>();

export class SoundEngine {
  readonly ctx: AudioContext;
  private readonly bus: GainNode;
  private readonly send: GainNode;
  private readonly revOut: GainNode;
  private readonly conv: [ConvolverNode, ConvolverNode];
  private readonly convGain: [GainNode, GainNode];
  private active = 0;
  private room: ReverbKind | null = null;
  private wet = 0.2;
  private readonly irCache = new Map<ReverbKind, AudioBuffer>();
  private readonly masterLp: BiquadFilterNode;
  private voices: Voice[] = [];
  private lx = 0;
  private ly = 0;
  private occluded: (x: number, y: number) => boolean = () => false;
  private muffleTarget = 0;
  private muffleShown = 0;
  private blastMuffle = 0;

  /** One engine per AudioContext (the sound manager outlives scene restarts). */
  static for(host: WebAudioHost, getBuffer: (key: string) => AudioBuffer | null): SoundEngine {
    let e = engines.get(host.context);
    if (!e) {
      e = new SoundEngine(host);
      engines.set(host.context, e);
    }
    e.getBuffer = getBuffer;
    e.host = host;
    return e;
  }

  private getBuffer: (key: string) => AudioBuffer | null = () => null;
  private host: WebAudioHost;

  private constructor(host: WebAudioHost) {
    this.host = host;
    const ctx = (this.ctx = host.context);
    this.bus = ctx.createGain();
    this.bus.connect(host.destination);
    this.send = ctx.createGain();
    this.revOut = ctx.createGain();
    this.revOut.connect(host.destination);
    this.conv = [ctx.createConvolver(), ctx.createConvolver()];
    this.convGain = [ctx.createGain(), ctx.createGain()];
    for (let i = 0; i < 2; i++) {
      this.convGain[i].gain.value = 0;
      this.conv[i].connect(this.convGain[i]);
      this.convGain[i].connect(this.revOut);
    }
    // master lowpass after Phaser's master volume: muffles EVERYTHING (music included)
    this.masterLp = ctx.createBiquadFilter();
    this.masterLp.type = 'lowpass';
    this.masterLp.frequency.value = 20000;
    this.masterLp.Q.value = 0.6;
    try {
      host.masterVolumeNode.disconnect();
      host.masterVolumeNode.connect(this.masterLp);
      this.masterLp.connect(ctx.destination);
    } catch {
      /* graph already rewired (another engine instance on a reused context) */
    }
  }

  get running(): boolean {
    return this.ctx.state === 'running';
  }

  setListener(x: number, y: number): void {
    this.lx = x;
    this.ly = y;
  }

  /** LOS test used for occlusion: true when a wall/closed door sits between listener and (x, y). */
  setOcclusion(fn: (x: number, y: number) => boolean): void {
    this.occluded = fn;
  }

  /** Walk into a room → its reverb fades in over ~0.6 s (two convolvers crossfade). */
  setRoom(kind: ReverbKind): void {
    if (kind === this.room) return;
    const left = this.room;
    this.room = kind;
    const preset = REVERB[kind];
    this.wet = preset.wet;
    let ir = this.irCache.get(kind);
    if (!ir) {
      const [l, r] = impulse(preset, this.ctx.sampleRate);
      ir = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate);
      ir.copyToChannel(l, 0);
      ir.copyToChannel(r, 1);
      this.irCache.set(kind, ir);
      // keep at most 3 room responses decoded (a few MB each on a phone)
      for (const k of this.irCache.keys()) {
        if (this.irCache.size <= 3) break;
        if (k !== kind && k !== left) this.irCache.delete(k);
      }
    }
    const now = this.ctx.currentTime;
    const next = 1 - this.active;
    const prev = this.active;
    this.conv[next].buffer = ir;
    try {
      this.send.connect(this.conv[next]);
    } catch {
      /* already connected */
    }
    this.convGain[next].gain.cancelScheduledValues(now);
    this.convGain[next].gain.setTargetAtTime(1, now, 0.2);
    this.convGain[prev].gain.cancelScheduledValues(now);
    this.convGain[prev].gain.setTargetAtTime(0, now, 0.2);
    this.active = next;
    // the faded-out convolver stops costing CPU once it is silent
    const dropped = this.conv[prev];
    setTimeout(() => {
      if (this.active !== prev) {
        try {
          this.send.disconnect(dropped);
        } catch {
          /* not connected */
        }
      }
    }, 1400);
  }

  /** Master muffle target 0..1 (low HP); eased per frame in update(). */
  setMuffle(amount: number): void {
    this.muffleTarget = amount;
  }

  /** A blast right next to you: everything goes dull for a moment and the ears ring. */
  blast(strength: number): void {
    const s = Math.max(0, Math.min(1, strength));
    if (s <= 0.05) return;
    this.blastMuffle = Math.max(this.blastMuffle, 0.75 * s);
    if (!this.running || this.host.mute) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 3650 + Math.random() * 400;
    const g = ctx.createGain();
    const peak = 0.045 * s * this.host.volume;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.05);
    g.gain.setTargetAtTime(0, now + 0.35, 0.55);
    osc.connect(g);
    g.connect(ctx.destination); // past the master lowpass, so the ring cuts through the muffle
    osc.start(now);
    osc.stop(now + 2.6);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  }

  /** Per-frame: ease the master muffle (low HP + recent blast). */
  update(dt: number): void {
    this.blastMuffle = Math.max(0, this.blastMuffle - dt * 0.5);
    const target = Math.max(this.muffleTarget, this.blastMuffle);
    this.muffleShown += (target - this.muffleShown) * (1 - Math.exp(-dt / 0.12));
    this.masterLp.frequency.setTargetAtTime(muffleCutoff(this.muffleShown), this.ctx.currentTime, 0.03);
  }

  /** Current muffle (0..1) — the music mix ducks with it. */
  get muffle(): number {
    return this.muffleShown;
  }

  has(key: string): boolean {
    return !!this.getBuffer(key);
  }

  /** Play a one-shot. Returns false when the buffer isn't loaded / audio is locked / it's inaudible. */
  /** #35 volume sliders: effects (every group but speech) and voice lines (speech). */
  sfxLevel = 1;
  voiceLevel = 1;

  play(key: string, o: PlayOpts = {}): boolean {
    if (!this.running) return false;
    const buf = this.getBuffer(key);
    if (!buf) return false;
    const ctx = this.ctx;
    let vol = (o.vol ?? 0.5) * ((o.group ?? 'world') === 'speech' ? this.voiceLevel : this.sfxLevel);
    let pan = 0;
    let cutoff = 20000;
    if (o.at) {
      const occ = o.occlude !== false && this.occluded(o.at.x, o.at.y);
      const m = spatialMix(o.at.x - this.lx, o.at.y - this.ly, occ, o.range);
      vol *= m.gain;
      pan = m.pan;
      cutoff = m.cutoff;
    }
    if (vol < 0.004) return false;
    const group = o.group ?? 'world';
    this.makeRoom(group);
    const jitter = o.jitter ?? 0.04;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (o.rate ?? 1) * (1 - jitter + Math.random() * 2 * jitter);
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(gain);
    const nodes: AudioNode[] = [src, gain];
    let tail: AudioNode = gain;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      tail.connect(p);
      tail = p;
      nodes.push(p);
    }
    if (cutoff < 17000) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      tail.connect(f);
      tail = f;
      nodes.push(f);
    }
    tail.connect(this.bus);
    const rv = this.wet * (o.reverb ?? 1);
    if (rv > 0.005) {
      const s = ctx.createGain();
      s.gain.value = rv;
      tail.connect(s);
      s.connect(this.send);
      nodes.push(s);
    }
    const v: Voice = { src, gain, group, t0: ctx.currentTime, nodes };
    this.voices.push(v);
    src.onended = () => {
      for (const n of nodes) n.disconnect();
      const i = this.voices.indexOf(v);
      if (i >= 0) this.voices.splice(i, 1);
    };
    src.start(ctx.currentTime + (o.delay ?? 0));
    return true;
  }

  /** Make room for one more voice in `group` (steal the oldest with a 15 ms fade). */
  private makeRoom(group: VoiceGroup): void {
    const mine = this.voices.filter((v) => v.group === group);
    if (mine.length >= GROUP_CAP[group]) this.steal(mine[0]);
    if (this.voices.length >= MAX_VOICES) this.steal(this.voices[0]);
  }

  private steal(v: Voice): void {
    const now = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setTargetAtTime(0, now, 0.005);
    try {
      v.src.stop(now + 0.03);
    } catch {
      /* already stopped */
    }
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }

  /** A looping bed (sewer drips, generator hum). Level/pan/tone are driven by the caller each frame. */
  loop(key: string, reverb = 0.6): LoopHandle | null {
    const buf = this.getBuffer(key);
    if (!buf) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 18000;
    src.connect(gain);
    let tail: AudioNode = gain;
    if (pan) {
      gain.connect(pan);
      tail = pan;
    }
    tail.connect(lp);
    lp.connect(this.bus);
    const s = ctx.createGain();
    s.gain.value = this.wet * reverb;
    lp.connect(s);
    s.connect(this.send);
    src.start();
    let stopped = false;
    return {
      set: (vol: number, p = 0, cutoff = 18000) => {
        if (stopped) return;
        const now = ctx.currentTime;
        gain.gain.setTargetAtTime(Math.max(0, vol * this.sfxLevel), now, 0.15);
        if (pan) pan.pan.setTargetAtTime(p, now, 0.15);
        lp.frequency.setTargetAtTime(cutoff, now, 0.15);
        s.gain.setTargetAtTime(this.wet * reverb, now, 0.3);
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        gain.gain.setTargetAtTime(0, now, 0.05);
        try {
          src.stop(now + 0.3);
        } catch {
          /* already stopped */
        }
        src.onended = () => {
          for (const n of [src, gain, pan, lp, s]) n?.disconnect();
        };
      },
    };
  }

  /** Silence every live one-shot (pause / run restart). Loops are owned and stopped by the caller. */
  stopAll(): void {
    for (const v of this.voices.slice()) this.steal(v);
    this.voices = [];
  }
}
