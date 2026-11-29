/**
 * LightRig — the darkness's light sources, with real wall occlusion.
 *
 *  - Lamps (src/game/lights.ts): each is baked ONCE into its own small texture —
 *    a soft radial glow with the shadow quads of every nearby solid erased out — and
 *    re-baked only when the solids change (a door opens). Per frame a lamp costs two
 *    textured quads: one ERASE into the darkness, one tinted ADD colour pass.
 *  - Flashlights: each survivor's cone + halo is drawn into a half-res screen texture,
 *    the shadows of the walls / clutter / closed doors around them are erased, and
 *    the result cuts the darkness (and tints the floor warm). Light never leaks
 *    through rock any more.
 */
import Phaser from 'phaser';
import { flickerAt, hordeFlicker, lightOn, rectNear, shadowQuads, worldLights, type Rect, type WorldLight } from './lights';

/** Lamp textures are baked at 1/LAMP_Q of world resolution (soft light, cheap memory). */
const LAMP_Q = 4;
/** Flashlight textures are half the screen resolution. */
const FLASH_Q = 2;
/**
 * How far full shadows are extruded (world px). Must be huge, not "a bit past the
 * light's reach": a light grazing a long wall projects the wall's ends almost parallel
 * to it, and a short extrusion leaves the area straight behind the wall lit.
 */
const SHADOW_FAR = 20000;
/** Ceiling lamps: how far a low object's shadow reaches behind it (world px). */
const LOW_SHADOW = 46;
/** How long the power-up "tubes stutter on" sequence lasts (s). */
const POWER_ON_SEQ = 1.7;

interface Lamp {
  l: WorldLight;
  /**
   * Baked shadowed glow (erase source, never displayed) + its world-space ADD colour
   * pass. Created only while the lamp is near the view and freed when it's far: 50
   * resident render targets were too much GPU memory for iOS WebKit (the page was
   * killed and reloaded on game start).
   */
  rt: Phaser.GameObjects.RenderTexture | null;
  color: Phaser.GameObjects.Image | null;
  baked: string; // the solids signature it was baked with
  seed: number;
  stress: number; // #33 eased horde pressure 0..1
}

interface Flash {
  rt: Phaser.GameObjects.RenderTexture; // screen-space, half res (erase source)
  warm: Phaser.GameObjects.Image; // ADD warm floor tint of the same shape
}

export class LightRig {
  private lamps: Lamp[] = [];
  private flashes: Flash[] = [];
  private shadowG: Phaser.GameObjects.Graphics;
  private glow: Phaser.GameObjects.Image;
  private cone: Phaser.GameObjects.Image;
  private solidsSig = '';
  private wasPowered: boolean | null = null;
  private powerSeqT = 99; // seconds since the power came on
  private master = 1; // #35 blackout: every lamp dims together, eased (never a strobe)

  constructor(
    private scene: Phaser.Scene,
    private dark: Phaser.GameObjects.RenderTexture,
    private depth: number,
    /** screen-space objects that must draw on the (zoomed, shaking) world camera */
    private onWorldCam: (o: Phaser.GameObjects.GameObject) => void,
    lights: WorldLight[] = worldLights(), // #35 the current map's lamps
  ) {
    this.shadowG = scene.make.graphics({}, false);
    this.glow = scene.make.image({ key: 'light_glow', add: false });
    this.cone = scene.make.image({ key: 'light_cone', add: false }).setOrigin(0.028, 0.5);
    lights.forEach((l, i) => this.lamps.push({ l, rt: null, color: null, baked: '', seed: (i * 2.399) % 6.283, stress: 0 }));
  }

  /** Make (and bake) a lamp's textures on demand. */
  private ensure(lamp: Lamp): void {
    if (!lamp.rt) {
      const l = lamp.l;
      const size = Math.ceil((2 * l.r) / LAMP_Q);
      lamp.rt = this.scene.make.renderTexture({ x: 0, y: 0, width: size, height: size }, false).setOrigin(0, 0);
      lamp.color = this.scene.add
        .image(l.x - l.r, l.y - l.r, lamp.rt.texture)
        .setOrigin(0, 0)
        .setScale(LAMP_Q)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(l.color)
        .setDepth(this.depth)
        .setVisible(false);
      lamp.baked = '';
    }
    if (lamp.baked !== this.solidsSig) {
      this.bake(lamp, this.tall, this.low);
      lamp.baked = this.solidsSig;
    }
  }

  /** Free a far-away lamp's GPU textures. */
  private release(lamp: Lamp): void {
    lamp.rt?.destroy();
    lamp.color?.destroy();
    lamp.rt = null;
    lamp.color = null;
    lamp.baked = '';
  }

  /**
   * Re-bake every lamp when the static blockers changed (doors opened). `tall` =
   * rock + closed doors (full shadow); `low` = clutter (a short shadow behind it —
   * the lamps hang from the ceiling, so a crate doesn't black out the room).
   */
  setSolids(tall: Rect[], low: Rect[]): void {
    const sum = (rs: Rect[]): number => rs.reduce((a, r) => a + r.x * 3 + r.y * 7 + r.w * 11 + r.h * 13, 0);
    const sig = `${tall.length}:${sum(tall)}:${low.length}:${sum(low)}`;
    if (sig === this.solidsSig) return;
    this.solidsSig = sig; // lamps re-bake lazily when next drawn
    this.tall = tall;
    this.low = low;
  }

  private tall: Rect[] = [];
  private low: Rect[] = [];

  private bake(lamp: Lamp, tall: Rect[], low: Rect[]): void {
    const { l, rt } = lamp;
    if (!rt) return;
    const size = rt.width;
    rt.clear();
    this.glow.setPosition(size / 2, size / 2).setDisplaySize(size, size).setAlpha(1);
    rt.draw(this.glow);
    const ox = l.x - l.r;
    const oy = l.y - l.r;
    this.shadowG.clear();
    this.fillShadows(tall, l.x, l.y, l.r, ox, oy, LAMP_Q, 'body', SHADOW_FAR);
    this.fillShadows(low, l.x, l.y, l.r, ox, oy, LAMP_Q, 'behind', LOW_SHADOW);
    rt.erase(this.shadowG);
  }

  /** Add the shadow quads of `solids` around (lx,ly) to shadowG, in a texture's local px. */
  private fillShadows(solids: Rect[], lx: number, ly: number, reach: number, ox: number, oy: number, q: number, mode: 'body' | 'behind', far: number): void {
    const g = this.shadowG;
    g.fillStyle(0xffffff, 1);
    for (const r of solids) {
      if (!rectNear(r, lx, ly, reach)) continue;
      for (const s of shadowQuads(r, lx, ly, far, mode)) {
        g.beginPath();
        g.moveTo((s[0] - ox) / q, (s[1] - oy) / q);
        g.lineTo((s[2] - ox) / q, (s[3] - oy) / q);
        g.lineTo((s[4] - ox) / q, (s[5] - oy) / q);
        g.lineTo((s[6] - ox) / q, (s[7] - oy) / q);
        g.closePath();
        g.fillPath();
      }
    }
  }

  /**
   * Cut the lit lamps out of the darkness (call right after the darkness fill) and
   * place their colour passes. `view` is the visible world rect.
   */
  drawLamps(t: number, dt: number, powerOn: boolean, ox: number, oy: number, view: Rect, stressAt?: (x: number, y: number) => number, masterTarget = 1): void {
    // a blackout drains the building over ~1 s and gives it back over ~2 s — one smooth fade, ≤ 3 Hz safe
    this.master += (masterTarget - this.master) * (1 - Math.exp(-dt / (masterTarget < this.master ? 0.45 : 0.9)));
    if (this.wasPowered === false && powerOn) this.powerSeqT = 0;
    this.wasPowered = powerOn;
    this.powerSeqT += dt;
    const seq = this.powerSeqT;
    if (this.levels.length !== this.lamps.length) this.levels = new Float32Array(this.lamps.length);
    this.levels.fill(0);
    let li = -1;
    for (const lamp of this.lamps) {
      li++;
      const l = lamp.l;
      // keep textures only for lamps within ~half a screen of the view
      const keep = rectNear({ x: view.x - view.w / 2, y: view.y - view.h / 2, w: view.w * 2, h: view.h * 2 }, l.x, l.y, l.r);
      if (!keep) {
        if (lamp.rt) this.release(lamp);
        continue;
      }
      let k = lightOn(l, powerOn) ? flickerAt(l.flicker, t, lamp.seed) : 0;
      // power just came on: the new banks stutter alive one after another
      if (k > 0 && l.when === 'power' && seq < POWER_ON_SEQ) {
        const start = lamp.seed * 0.12;
        // two slow blinks then on (≤ 3 flashes a second — photosensitive-safe)
        const u = seq - start;
        k = u < 0 ? 0 : u < 0.5 ? (Math.floor(u * 6) % 2 === 0 ? 0.85 : 0.25) : Math.min(1, 0.85 + (u - 0.5));
      }
      const near = rectNear(view, l.x, l.y, l.r);
      // #33: the horde closing in makes the lamp struggle (eased so it never snaps)
      if (stressAt && near) {
        const target = stressAt(l.x, l.y);
        lamp.stress += (target - lamp.stress) * (1 - Math.exp(-dt / 0.6));
        k *= hordeFlicker(lamp.stress, t, lamp.seed);
      }
      k *= this.master;
      if (k <= 0.01 || !near) {
        lamp.color?.setVisible(false);
        continue;
      }
      this.levels[li] = Math.min(1, k); // #43 the standing walls light themselves from this
      this.ensure(lamp);
      const rt = lamp.rt!;
      const color = lamp.color!;
      rt.setPosition(l.x - l.r - ox, l.y - l.r - oy).setScale(LAMP_Q).setAlpha(Math.min(1, l.power * k));
      this.dark.erase(rt);
      color.setVisible(true).setAlpha((l.color === 0xff3a2e ? 0.38 : 0.26) * k);
    }
  }

  /** #43 each world lamp's live brightness this frame (0 = off / out of range), same order as the lamp list. */
  levels = new Float32Array(0);

  private screenW = 0;
  private screenH = 0;
  private screenX0 = 0;
  private screenY0 = 0;

  /** Match the darkness texture: its size and where it sits on screen. */
  resize(w: number, h: number, x0: number, y0: number): void {
    const sized = Math.abs(w - this.screenW) <= 2 && Math.abs(h - this.screenH) <= 2;
    this.screenW = w;
    this.screenH = h;
    this.screenX0 = x0;
    this.screenY0 = y0;
    if (sized) {
      for (const f of this.flashes) if (f) f.warm.setPosition(x0, y0);
      return;
    }
    // re-create (not resize — Phaser 3.90 keeps a resized RenderTexture's old projection)
    for (const f of this.flashes) {
      if (!f) continue;
      f.rt.destroy();
      f.warm.destroy();
    }
    this.flashes = [];
  }

  /** The darkness texture was re-created (screen resize). */
  setDark(rt: Phaser.GameObjects.RenderTexture): void {
    this.dark = rt;
  }

  private flash(i: number): Flash {
    let f = this.flashes[i];
    if (!f) {
      const w = Math.ceil((this.screenW || this.scene.scale.width) / FLASH_Q);
      const h = Math.ceil((this.screenH || this.scene.scale.height) / FLASH_Q);
      const rt = this.scene.make.renderTexture({ x: 0, y: 0, width: w, height: h }, false).setOrigin(0, 0);
      const warm = this.scene.add
        .image(this.screenX0, this.screenY0, rt.texture)
        .setOrigin(0, 0)
        .setScale(FLASH_Q)
        .setScrollFactor(0)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(0xffcf8f)
        .setDepth(this.depth);
      this.onWorldCam(warm);
      f = { rt, warm };
      this.flashes[i] = f;
    }
    return f;
  }

  /**
   * One survivor's light: halo (+ cone when `aim` is given) with wall shadows,
   * erased from the darkness and laid warm over the floor.
   */
  flashlight(i: number, px: number, py: number, aim: number | null, coneLen: number, coneW: number, haloR: number, tall: Rect[], low: Rect[], ox: number, oy: number, warmAlpha: number, tint = 0xffcf8f): void {
    const f = this.flash(i);
    const q = FLASH_Q;
    const sx = (px - ox) / q;
    const sy = (py - oy) / q;
    f.rt.clear();
    this.glow.setPosition(sx, sy).setDisplaySize((haloR * 2.9) / q, (haloR * 2.9) / q).setAlpha(1);
    f.rt.draw(this.glow);
    if (aim !== null) {
      this.cone.setPosition(sx, sy).setRotation(aim).setDisplaySize(coneLen / q, coneW / q).setAlpha(1);
      f.rt.draw(this.cone);
    }
    // a hand-held light is low: rock AND clutter throw full-length shadows (this
    // matches line of sight — what you can't see, you can't light)
    const reach = aim !== null ? coneLen : haloR * 1.5;
    this.shadowG.clear();
    this.fillShadows(tall, px, py, reach, ox, oy, q, 'body', SHADOW_FAR);
    this.fillShadows(low, px, py, reach, ox, oy, q, 'behind', SHADOW_FAR);
    f.rt.erase(this.shadowG);
    f.rt.setPosition(0, 0).setScale(q).setAlpha(1);
    this.dark.erase(f.rt);
    f.warm.setVisible(true).setAlpha(warmAlpha).setTint(tint); // #35: the survivor's beam colour
  }

  /** Hide the warm passes of survivors that weren't drawn this frame. */
  endFrame(drawn: Set<number>): void {
    this.flashes.forEach((f, i) => {
      if (f && !drawn.has(i)) f.warm.setVisible(false);
    });
  }
}
