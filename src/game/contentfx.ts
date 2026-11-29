import Phaser from 'phaser';
import { DISPLAY } from './fonts';
import { spatialMix } from './audiomix';
import type { LoopHandle } from './audio';
import { CHARGE_SPEED, CHARGE_TIME, CLEAVE_ARC, CLEAVE_RANGE, FRAG_FUSE, SLAM_BAND, SLAM_RANGE } from '../config';
import { MACHINES, MACHINE_ORDER } from '../sim/machines';
import { BLINK_FAST, BLINK_SLOW, TELL_PULSE } from './lights';
import { ZOMBIES } from '../sim/enemies';
import type { GameState, Hazard, MachinePerk, PlayerState, ThrowKind, ThrownState } from '../sim/types';

/**
 * #35 — the content pack's render side, kept out of GameScene: perk machines (with
 * their glow), thrown grenades / molotovs / lures (arc, shadow, blink, beep), what
 * they leave behind (blasts, fire pools, acid), burning / frozen zombies, shock arcs,
 * and the HUD bits (machine-perk badges, the THROW count). Pure view of sim state.
 */
export interface FxHost {
  /** #43 2.5D: draw this sprite as a standing prop of relative height h (the host hides the original). */
  stack?(img: Phaser.GameObjects.Image, h: number): void;
  scene: Phaser.Scene;
  depthFloor: number;
  depthDark: number;
  depthHud: number;
  sfx(key: string, vol: number, rate?: number, jitter?: number, at?: { x: number; y: number }, group?: 'gun' | 'step' | 'voice' | 'impact' | 'world' | 'ui', reverb?: number): void;
  loop(key: string): LoopHandle | null; // a positional loop from the voice engine (null without WebAudio)
  ear(): { x: number; y: number };
  pulse(x: number, y: number, life: number, size: number, tint?: number): void; // a short light flash (cuts the dark)
  steady(x: number, y: number, size: number, alpha: number, tint?: number): void; // a light for THIS frame only
  blast(x: number, y: number, size: number): void; // scorch + boom + ear ring
  shake(ms: number, intensity: number): void;
  haptic(kind: 'light' | 'medium' | 'heavy' | 'success'): void;
  caption(text: string): void;
  pin<T extends Phaser.GameObjects.Components.Transform>(obj: T, anchor: 'tl' | 'bl'): T;
  enemySprite(id: number): Phaser.GameObjects.Image | undefined;
  localIndex(): number;
}

const THROW_KEY: Record<ThrowKind, string> = { frag: 'thr_frag', molotov: 'thr_molotov', lure: 'thr_lure' };
const THROW_LEN: Record<ThrowKind, number> = { frag: 21, molotov: 31, lure: 36 };
const MAX_FIRE_LOOPS = 3;


interface ThrownView {
  img: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  kind: ThrowKind;
  x: number;
  y: number;
  beepCd: number;
}

interface HazardView {
  flames: Phaser.GameObjects.Image[];
  scorch: Phaser.GameObjects.Image;
  loop: LoopHandle | null;
}

export class ContentFx {
  private thrown = new Map<number, ThrownView>();
  private hazards = new Map<number, HazardView>();
  private burnFlames = new Map<number, Phaser.GameObjects.Image>();
  private machines: { perk: MachinePerk; x: number; y: number; glow: Phaser.GameObjects.Image; body: Phaser.GameObjects.Image }[] = [];
  private zapG: Phaser.GameObjects.Graphics;
  private zapLive: { x1: number; y1: number; x2: number; y2: number; life: number; seed: number }[] = [];
  private lastZap = 0;
  private zapSfxCd = 0;
  private freezeCd = 0;
  private chilled = new Set<number>();
  private badges: Phaser.GameObjects.Image[] = [];
  private throwIcon: Phaser.GameObjects.Image;
  private throwText: Phaser.GameObjects.Text;
  private prevDrinks = -1;
  private knownThrown = new Set<number>();
  private warnG: Phaser.GameObjects.Graphics; // #35 boss wind-up warnings (above the dark)
  private shockG: Phaser.GameObjects.Graphics;
  private lastShock = 0;
  private bossDash = new Set<number>();
  private bossPending = new Map<number, string | null>();

  constructor(private h: FxHost, state: GameState, private keyboard: boolean) {
    const sc = h.scene;
    this.zapG = sc.add.graphics().setDepth(h.depthDark + 0.32).setBlendMode(Phaser.BlendModes.ADD);
    this.warnG = sc.add.graphics().setDepth(h.depthDark + 0.3).setBlendMode(Phaser.BlendModes.ADD);
    this.shockG = sc.add.graphics().setDepth(h.depthDark + 0.31).setBlendMode(Phaser.BlendModes.ADD);
    // perk machines: the machine itself (on its solid block) + its coloured glow above the dark
    for (const it of state.interactables) {
      if (it.kind !== 'perkmachine' || !it.perk) continue;
      sc.add.image(it.x + 6, it.y + 8, 'light_glow').setTint(0x000000).setAlpha(0.75).setDisplaySize(100, 100).setDepth(h.depthFloor + 0.3);
      const body = sc.add.image(it.x, it.y, `mach_${it.perk}`).setDepth(h.depthFloor + 0.42);
      const k = 70 / Math.max(body.width, body.height);
      body.setDisplaySize(body.width * k, body.height * k);
      h.stack?.(body, 0.72);
      const glow = sc.add
        .image(it.x, it.y + 22, 'light_glow')
        .setTint(MACHINES[it.perk].color)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(h.depthDark + 0.21)
        .setDisplaySize(120, 70)
        .setAlpha(0);
      this.machines.push({ perk: it.perk, x: it.x, y: it.y, glow, body });
    }
    // HUD: the machine perks you hold (under the ZED meter) + the throwable you carry
    for (let i = 0; i < 4; i++) {
      this.badges.push(h.pin(sc.add.image(28 + i * 27, 64, 'icon_ironhide').setScrollFactor(0).setDepth(h.depthHud).setDisplaySize(24, 24).setVisible(false), 'tl'));
    }
    this.throwIcon = h.pin(sc.add.image(214, 440, 'thr_frag').setScrollFactor(0).setDepth(h.depthHud).setVisible(false), 'bl');
    this.throwText = h.pin(
      sc.add.text(230, 440, '', { fontFamily: DISPLAY, fontSize: '17px', color: '#ffe3b0', fontStyle: 'bold' }).setOrigin(0, 0.5).setScrollFactor(0).setDepth(h.depthHud).setVisible(false),
      'bl',
    );
  }

  /** Lights that must be registered before the darkness is drawn this frame. */
  lights(s: GameState): void {
    const t = s.time;
    for (const m of this.machines) {
      const on = s.powerOn || !MACHINES[m.perk].needsPower;
      const a = on ? 0.55 + 0.12 * Math.sin(t * 2.2 + m.x) : 0;
      m.glow.setAlpha(a * 0.7);
      m.body.setTint(on ? 0xffffff : 0x6a6a72);
      if (on) this.h.steady(m.x, m.y + 18, 150, 0.55 * a + 0.2, MACHINES[m.perk].color);
    }
    for (const hz of s.hazards) {
      const k = Math.min(1, hz.ttl / Math.min(1.2, hz.max));
      const flick = 0.85 + 0.15 * Math.sin(t * 23 + hz.id) * Math.sin(t * 7.3 + hz.id * 2);
      this.h.steady(hz.x, hz.y, hz.r * (hz.kind === 'fire' ? 3.4 : 2.2) * flick, 0.75 * k, hz.kind === 'fire' ? 0xff9a3a : 0x7aff5a);
    }
    for (const th of s.thrown) {
      this.h.steady(th.pos.x, th.pos.y, 76, 0.5); // you always see where your grenade went
      // blinks stay ≤ 3 Hz (photosensitive rule): 1.5 Hz beeping, 2.8 Hz in the last seconds
      if (th.kind === 'lure' && th.landed && Math.sin(t * (th.lureT !== undefined && th.lureT < 2 ? BLINK_FAST : BLINK_SLOW)) > 0.2) this.h.steady(th.pos.x, th.pos.y, 70, 0.8, 0xff2a2a);
      if (th.kind === 'molotov') this.h.steady(th.pos.x, th.pos.y, 90, 0.5, 0xff9a3a);
      if (th.kind === 'frag' && th.t > FRAG_FUSE - 0.45 && Math.sin(t * BLINK_FAST) > 0) this.h.steady(th.pos.x, th.pos.y, 46, 0.6, 0xffe0a0);
    }
  }

  /** Everything else (after the enemy sprites are synced, so status tints win). */
  update(s: GameState, dt: number, local: PlayerState): void {
    this.syncThrown(s, dt);
    this.syncHazards(s, dt);
    this.syncStatus(s, dt);
    this.syncZaps(s, dt);
    this.syncBosses(s);
    this.syncHud(local);
  }

  /**
   * #35 boss tells. Every wind-up draws where it will land (the aim is fixed when the
   * wind-up starts, so moving out of the red is the dodge): the Butcher's rush lane
   * and cleave wedge, the Warden's slam ring, the Broodmother's acid zone, the hurl line.
   * Then the shockwave rings themselves, with a thump + shake when one is born.
   */
  private syncBosses(s: GameState): void {
    const g = this.warnG;
    g.clear();
    const t = s.time;
    for (const e of s.enemies) {
      const b = e.boss;
      if (!b) continue;
      const r = ZOMBIES[e.type].radius;
      // rising edges → sounds
      const dashing = (b.dashT ?? 0) > 0;
      if (dashing && !this.bossDash.has(e.id)) {
        this.h.sfx('whoosh', 0.7, 0.55, 0.05, e.pos, 'impact', 1.2);
        this.h.sfx('thud_1', 0.7, 0.7, 0.05, e.pos, 'impact');
        this.h.shake(220, 0.004);
      }
      if (dashing) this.bossDash.add(e.id);
      else this.bossDash.delete(e.id);
      const was = this.bossPending.get(e.id) ?? null;
      if (was === 'cleave' && !b.pending) {
        this.h.sfx('whoosh', 0.6, 0.8, 0.05, e.pos, 'impact');
        this.h.shake(120, 0.004);
      }
      if (was === 'hurl' && !b.pending) this.h.sfx('whoosh', 0.55, 0.65, 0.05, e.pos, 'impact');
      if (was === 'acid' && !b.pending) this.h.sfx('zv_spit_1', 0.6, 0.8, 0.05, e.pos, 'voice');
      this.bossPending.set(e.id, b.pending);
      if (!b.pending || b.telegraph <= 0 || b.tx === undefined || b.ty === undefined) continue;
      const total = { charge: 0.9, cleave: 0.6, slam: 1.0, acid: 0.75, hurl: 0.7, brood: 0.8 }[b.pending as string] ?? 0.7;
      const u = 1 - Math.max(0, Math.min(1, b.telegraph / total)); // 0 → 1 as it winds up
      const pulse = 0.55 + 0.45 * Math.sin(t * TELL_PULSE); // under the flash limit (lights.ts)
      const a = Math.atan2(b.ty - e.pos.y, b.tx - e.pos.x);
      if (b.pending === 'charge') {
        const len = CHARGE_SPEED * CHARGE_TIME;
        const w = r * 1.6;
        const nx = -Math.sin(a) * w;
        const ny = Math.cos(a) * w;
        const ex = e.pos.x + Math.cos(a) * len;
        const ey = e.pos.y + Math.sin(a) * len;
        g.fillStyle(0xff2a1a, (0.1 + 0.16 * u) * pulse);
        g.fillPoints([new Phaser.Math.Vector2(e.pos.x + nx, e.pos.y + ny), new Phaser.Math.Vector2(ex + nx, ey + ny), new Phaser.Math.Vector2(ex - nx, ey - ny), new Phaser.Math.Vector2(e.pos.x - nx, e.pos.y - ny)], true);
        g.lineStyle(2, 0xff5a3a, 0.55 * pulse);
        g.lineBetween(e.pos.x, e.pos.y, ex, ey);
      } else if (b.pending === 'cleave') {
        g.fillStyle(0xff2a1a, (0.14 + 0.22 * u) * pulse);
        g.slice(e.pos.x, e.pos.y, CLEAVE_RANGE + r, a - CLEAVE_ARC, a + CLEAVE_ARC, false);
        g.fillPath();
      } else if (b.pending === 'slam') {
        // the reach of the wave (bright rim) filling in as the slam winds up
        g.fillStyle(0xff3a1a, (0.08 + 0.1 * u) * pulse);
        g.fillCircle(e.pos.x, e.pos.y, SLAM_RANGE);
        g.lineStyle(5, 0xff7a3a, 0.8 * pulse);
        g.strokeCircle(e.pos.x, e.pos.y, SLAM_RANGE);
        g.fillStyle(0xff5a2a, 0.22 * pulse);
        g.fillCircle(e.pos.x, e.pos.y, r + (SLAM_RANGE - r) * u);
      } else if (b.pending === 'acid') {
        g.fillStyle(0x6aff3a, (0.1 + 0.16 * u) * pulse);
        g.fillCircle(b.tx, b.ty, 150);
        g.lineStyle(2, 0x9aff6a, 0.5 * pulse);
        g.strokeCircle(b.tx, b.ty, 150);
      } else if (b.pending === 'hurl') {
        g.lineStyle(3, 0xff5a3a, (0.25 + 0.35 * u) * pulse);
        g.lineBetween(e.pos.x, e.pos.y, b.tx, b.ty);
        g.strokeCircle(b.tx, b.ty, 22);
      }
    }
    // shockwave rings
    const sg = this.shockG;
    sg.clear();
    for (const k of s.shocks) {
      if (k.id > this.lastShock) {
        this.lastShock = k.id;
        this.h.sfx('explosion', 0.6, 0.55, 0.04, k, 'impact', 1.6);
        this.h.sfx('thud_2', 0.8, 0.6, 0.04, k, 'impact');
        this.h.shake(320, 0.009);
        this.h.pulse(k.x, k.y, 0.35, 420, 0xff8a3a);
        const ear = this.h.ear();
        if ((k.x - ear.x) ** 2 + (k.y - ear.y) ** 2 < 600 * 600) this.h.haptic('heavy');
      }
      const fade = 1 - k.r / k.max;
      sg.lineStyle(SLAM_BAND, 0xff7a2a, 0.35 * fade);
      sg.strokeCircle(k.x, k.y, k.r - SLAM_BAND / 2);
      sg.lineStyle(3, 0xffe0b0, 0.8 * fade);
      sg.strokeCircle(k.x, k.y, k.r);
      this.h.steady(k.x, k.y, k.r * 2.3, 0.35 * fade, 0xff8a3a);
    }
  }

  private syncThrown(s: GameState, dt: number): void {
    const sc = this.h.scene;
    const seen = new Set<number>();
    for (const th of s.thrown) {
      seen.add(th.id);
      let v = this.thrown.get(th.id);
      if (!v) {
        const shadow = sc.add.image(th.pos.x, th.pos.y, 'light_glow').setTint(0x000000).setAlpha(0.6).setDepth(this.h.depthFloor + 0.6).setDisplaySize(22, 22);
        const img = sc.add.image(th.pos.x, th.pos.y, THROW_KEY[th.kind]).setDepth(this.h.depthFloor + 0.9);
        const k = THROW_LEN[th.kind] / Math.max(img.width, img.height);
        img.setDisplaySize(img.width * k, img.height * k);
        v = { img, shadow, kind: th.kind, x: th.pos.x, y: th.pos.y, beepCd: 0 };
        this.thrown.set(th.id, v);
        if (!this.knownThrown.has(th.id)) {
          this.knownThrown.add(th.id);
          this.onThrow(th);
        }
      }
      this.placeThrown(v, th, s.time, dt);
    }
    for (const [id, v] of this.thrown) {
      if (seen.has(id)) continue;
      this.onResolve(v);
      v.img.destroy();
      v.shadow.destroy();
      this.thrown.delete(id);
    }
    if (this.knownThrown.size > 64) this.knownThrown = new Set([...this.knownThrown].slice(-32));
  }

  private onThrow(th: ThrownState): void {
    const at = { x: th.pos.x, y: th.pos.y };
    const mine = th.owner === this.h.localIndex();
    if (th.kind !== 'molotov') this.h.sfx('pin', mine ? 0.5 : 0.3, 1, 0.06, at, 'world');
    this.h.sfx('whoosh', mine ? 0.42 : 0.25, 1.25, 0.08, at, 'world');
    if (mine) this.h.haptic('light');
  }

  private placeThrown(v: ThrownView, th: ThrownState, t: number, dt: number): void {
    const u = Math.min(1, th.t / th.flight);
    const z = th.landed ? 0 : 4 * (22 + th.flight * 46) * u * (1 - u); // arc height (px)
    v.x = th.pos.x;
    v.y = th.pos.y;
    v.img.setPosition(th.pos.x, th.pos.y - z).setScale(v.img.scaleX, v.img.scaleY);
    const base = THROW_LEN[th.kind] / Math.max(v.img.width, v.img.height);
    v.img.setScale(base * (1 + z / 90));
    if (!th.landed) v.img.setRotation(v.img.rotation + dt * 13);
    v.shadow.setPosition(th.pos.x + 3, th.pos.y + 4).setDisplaySize(22 - z * 0.08, 14 - z * 0.05).setAlpha(0.55 - z * 0.004);
    if (th.kind === 'lure' && th.landed) {
      v.beepCd -= dt;
      const left = th.lureT ?? 0;
      if (v.beepCd <= 0) {
        this.h.sfx('beep', 0.42, left < 2 ? 1.25 : 1, 0.01, th.pos, 'world', 0.8);
        v.beepCd = left < 2 ? 0.28 : 0.6;
      }
      v.img.setTint(Math.sin(t * BLINK_SLOW) > 0.2 ? 0xffd0d0 : 0xffffff);
    }
  }

  private onResolve(v: ThrownView): void {
    const sc = this.h.scene;
    if (v.kind === 'molotov') {
      this.h.sfx('glass_1', 0.5, 1.1, 0.06, v, 'impact', 1.2);
      this.h.sfx('ignite', 0.55, 1, 0.06, v, 'impact', 1.2);
      this.h.pulse(v.x, v.y, 0.4, 300, 0xff8a2a);
      return;
    }
    const boom = sc.add.image(v.x, v.y, 'explosion').setAlpha(0.95).setDepth(this.h.depthFloor + 1);
    const k = (v.kind === 'lure' ? 150 : 130) / boom.height;
    boom.setScale(k);
    sc.tweens.add({ targets: boom, alpha: 0, scale: k * 1.8, duration: 320, onComplete: () => boom.destroy() });
    this.h.blast(v.x, v.y, v.kind === 'lure' ? 1.1 : 0.95);
    this.h.shake(160, 0.007);
    this.h.pulse(v.x, v.y, 0.3, 380);
    const e = this.h.ear();
    if ((v.x - e.x) ** 2 + (v.y - e.y) ** 2 < 460 * 460) this.h.haptic('heavy');
    this.h.caption('[explosion]');
  }

  private syncHazards(s: GameState, dt: number): void {
    const sc = this.h.scene;
    const seen = new Set<number>();
    let loops = 0;
    const ear = this.h.ear();
    for (const hz of s.hazards) {
      seen.add(hz.id);
      let v = this.hazards.get(hz.id);
      if (!v) v = this.makeHazard(hz);
      const k = Math.min(1, hz.ttl / Math.min(1.2, hz.max));
      const t = s.time;
      v.flames.forEach((f, i) => {
        const a = (i / v!.flames.length) * Math.PI * 2 + i * 0.7;
        const rr = hz.r * (0.15 + 0.62 * ((i * 0.618) % 1));
        const wob = Math.sin(t * (9 + i) + i) * 0.12;
        if (hz.kind === 'acid') {
          // bubbles: swell and pop, never in step
          const ph = (t * (0.9 + i * 0.13) + i * 0.37) % 1;
          const sz = 10 + 22 * ph;
          f.setPosition(hz.x + Math.cos(a) * rr, hz.y + Math.sin(a) * rr).setDisplaySize(sz, sz).setAlpha(0.6 * (1 - ph) * k);
          return;
        }
        const hgt = 34 * (0.75 + 0.35 * Math.sin(t * (11 + i * 1.7) + i * 3)) * (0.4 + 0.6 * k);
        f.setPosition(hz.x + Math.cos(a) * rr, hz.y + Math.sin(a) * rr - hgt * 0.35)
          .setDisplaySize(hgt * 0.55, hgt)
          .setRotation(wob)
          .setAlpha(0.85 * k);
      });
      v.scorch.setAlpha(0.75 * Math.min(1, hz.ttl / 0.6 + 0.3));
      if (v.loop) {
        if (loops >= MAX_FIRE_LOOPS) v.loop.set(0, 0, 20000);
        else {
          const m = spatialMix(hz.x - ear.x, hz.y - ear.y, false, 900);
          v.loop.set(m.gain * 0.5 * k, m.pan, m.cutoff);
          if (m.gain > 0) loops++;
        }
      }
    }
    for (const [id, v] of this.hazards) {
      if (seen.has(id)) continue;
      v.flames.forEach((f) => f.destroy());
      v.loop?.stop();
      sc.tweens.add({ targets: v.scorch, alpha: 0, delay: 4000, duration: 6000, onComplete: () => v.scorch.destroy() });
      this.hazards.delete(id);
    }
    void dt;
  }

  private makeHazard(hz: Hazard): HazardView {
    const sc = this.h.scene;
    const n = hz.kind === 'fire' ? 11 : 7;
    const flames: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < n; i++) {
      const acid = hz.kind === 'acid';
      const f = sc.add
        .image(hz.x, hz.y, acid ? 'light_glow' : 'fx_flame')
        .setOrigin(0.5, acid ? 0.5 : 0.85)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(this.h.depthDark + 0.23);
      if (acid) f.setTint(0x6aff4a);
      flames.push(f);
    }
    const scorch = sc.add
      .image(hz.x, hz.y, hz.kind === 'fire' ? 'decal_scorch' : 'decal_puddle')
      .setDepth(this.h.depthFloor + 0.25)
      .setRotation(hz.id * 1.3)
      .setDisplaySize(hz.r * 2.1, hz.r * 2.1)
      .setAlpha(0.75);
    if (hz.kind === 'acid') scorch.setTint(0x4aff3a);
    const loop = hz.kind === 'fire' ? this.h.loop('fire_loop') : null;
    const v: HazardView = { flames, scorch, loop };
    this.hazards.set(hz.id, v);
    return v;
  }

  /** Burning zombies carry a flame and flicker orange; chilled ones go frost-blue (with a crack on the first frost). */
  private syncStatus(s: GameState, dt: number): void {
    const sc = this.h.scene;
    const seen = new Set<number>();
    const t = s.time;
    this.freezeCd = Math.max(0, this.freezeCd - dt);
    const nowChilled = new Set<number>();
    for (const e of s.enemies) {
      const img = this.h.enemySprite(e.id);
      // hit-flash / boss telegraph / wind-up tells always win over a status tint
      const plain = e.hitFlash <= 0 && !(e.boss && e.boss.telegraph > 0) && !((e.windup ?? 0) > 0);
      if ((e.chill ?? 0) > 0) {
        nowChilled.add(e.id);
        if (!this.chilled.has(e.id) && this.freezeCd <= 0) {
          this.h.sfx('freeze', 0.32, 1, 0.1, e.pos, 'impact');
          this.freezeCd = 0.12;
        }
        if (img && img.visible && plain) img.setTint(0x9fd8ff);
      }
      if ((e.burn ?? 0) <= 0 || !img || !img.visible) continue;
      seen.add(e.id);
      let f = this.burnFlames.get(e.id);
      if (!f) {
        f = sc.add.image(e.pos.x, e.pos.y, 'fx_flame').setOrigin(0.5, 0.9).setBlendMode(Phaser.BlendModes.ADD).setDepth(this.h.depthDark + 0.24);
        this.burnFlames.set(e.id, f);
      }
      const r = ZOMBIES[e.type].radius;
      const hgt = r * (2.2 + 0.4 * Math.sin(t * 17 + e.id));
      f.setPosition(img.x + Math.sin(t * 9 + e.id) * 2, img.y + r * 0.4).setDisplaySize(hgt * 0.6, hgt).setAlpha(0.8);
      if (plain && Math.sin(t * 20 + e.id) > 0) img.setTint(0xffb070);
      this.h.steady(img.x, img.y, r * 7, 0.35, 0xff8a2a);
    }
    this.chilled = nowChilled;
    for (const [id, f] of this.burnFlames) if (!seen.has(id)) (f.destroy(), this.burnFlames.delete(id));
  }

  /** Shock arcs: a jagged bolt between the two zombies for a blink, with a crackle (rate-limited). */
  private syncZaps(s: GameState, dt: number): void {
    this.zapSfxCd = Math.max(0, this.zapSfxCd - dt);
    for (const z of s.zaps) {
      if (z.id <= this.lastZap) continue;
      this.lastZap = z.id;
      this.zapLive.push({ x1: z.x1, y1: z.y1, x2: z.x2, y2: z.y2, life: 0.14, seed: z.id });
      this.h.pulse((z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2, 0.12, 160, 0x7ac8ff);
      if (this.zapSfxCd <= 0) {
        this.h.sfx('zap', 0.35, 1, 0.1, { x: z.x1, y: z.y1 }, 'impact');
        this.zapSfxCd = 0.09;
      }
    }
    const g = this.zapG;
    g.clear();
    for (const z of this.zapLive) {
      z.life -= dt;
      const a = Math.max(0, z.life / 0.14);
      const pts = bolt(z.x1, z.y1, z.x2, z.y2, z.seed + Math.floor(s.time * 30));
      g.lineStyle(5, 0x5aa8ff, 0.3 * a);
      g.strokePoints(pts, false);
      g.lineStyle(2, 0xe8f6ff, 0.95 * a);
      g.strokePoints(pts, false);
    }
    this.zapLive = this.zapLive.filter((z) => z.life > 0);
  }

  private syncHud(local: PlayerState): void {
    const drinks = local.drinks ?? [];
    this.badges.forEach((b, i) => {
      const id = drinks[i];
      b.setVisible(!!id);
      if (id) b.setTexture(`icon_${id}`).setDisplaySize(24, 24);
    });
    if (this.prevDrinks >= 0 && drinks.length > this.prevDrinks) {
      this.h.sfx('drink', 0.5, 1, 0.04, undefined, 'ui');
      this.h.sfx('jingle', 0.42, 1, 0, undefined, 'ui');
      this.h.haptic('success');
      const b = this.badges[drinks.length - 1];
      if (b) {
        b.setScale(b.scaleX * 1.6);
        this.h.scene.tweens.add({ targets: b, scale: b.scaleX / 1.6, duration: 380, ease: 'Back.easeOut' });
      }
    }
    this.prevDrinks = drinks.length;
    const n = local.throws ?? 0;
    const kind = local.throwKind ?? 'frag';
    const show = this.keyboard && local.alive;
    this.throwIcon.setVisible(show && n > 0).setTexture(THROW_KEY[kind]);
    const k = 22 / Math.max(this.throwIcon.width, this.throwIcon.height);
    this.throwIcon.setScale(k);
    this.throwText.setVisible(show && n > 0).setText(`x${n}  [G]`);
  }

  /** Stop the fire loops (scene shutdown). */
  destroy(): void {
    for (const v of this.hazards.values()) v.loop?.stop();
    this.hazards.clear();
  }

  /** The machine-perk order for menus / tests. */
  static readonly order = MACHINE_ORDER;
}

/** A jagged lightning polyline between two points (deterministic per seed). */
export function bolt(x1: number, y1: number, x2: number, y2: number, seed: number, segs = 7): Phaser.Math.Vector2[] {
  const pts: Phaser.Math.Vector2[] = [];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let r = seed * 9301 + 49297;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    r = (r * 9301 + 49297) % 233280;
    const off = i === 0 || i === segs ? 0 : (r / 233280 - 0.5) * Math.min(26, len * 0.3);
    pts.push(new Phaser.Math.Vector2(x1 + dx * u + nx * off, y1 + dy * u + ny * off));
  }
  return pts;
}
