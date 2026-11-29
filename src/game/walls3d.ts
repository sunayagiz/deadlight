import Phaser from 'phaser';
import type { WorldLight } from './lights';
import { boundaryEdges, faceVisible, flashOn, pointOn, rise, Rgb, SolidGrid, type Edge, type Flash, type PointLight } from './persp';

/**
 * #43 2.5D — the building's walls stand up. Every wall cell is drawn as a block seen
 * from above the middle of the screen (see persp.ts): textured faces on the side the
 * camera can see, a dark top (the cut through the ceiling) and a thin catch-light on
 * the top edge. Closed doors are blocks too. Blood that hits a wall lands ON the face.
 *
 * The layer sits above the darkness, so it lights itself: per vertex, from the room
 * lamps (their wall occlusion baked once per door change), every survivor's
 * flashlight (occluded per frame on the cell grid), muzzle flashes / blasts and the
 * steady glows. Drawn with one Extern and the WebGL quad batcher; on the Canvas
 * renderer it draws nothing and the flat walls underneath stay as they were.
 */

type R = { x: number; y: number; w: number; h: number };
type Door = R & { open: boolean };

export interface WallsFrame {
  k: number; // how far a full-height top leans out (fraction of its distance from the view centre)
  ambient: number; // unlit level, 0..1 (follows the darkness, blackouts included)
  flashes: Flash[];
  points: (PointLight & { los?: boolean })[];
  lampLevel: Float32Array | null; // the LightRig's live level per world lamp
}

interface Decal {
  e: number;
  a: number;
  f: number;
  w: number;
  h: number;
  rot: number;
  alpha: number;
}

const FACE_PERIOD = 2; // cells per repeat of the face texture
const CAP_PERIOD = 3; // cells per repeat of the top texture
const TOP_SHADE = 0.7; // a face is a little darker toward its top
const AMBIENT_COLOR = 0xaeb8d0; // the unlit night is cool
const CAP_COLOR = 0xc9ccd4; // the cut through the ceiling: neutral concrete
const MAX_DECALS = 120;
const DOOR_ROLL_MS = 650; // #45 a door's shutter rolls up into the ceiling

/** Lamp colours are softened for walls (the floor gets white light + a tinted glow). */
function wallColor(c: number): number {
  const mix = c === 0xff3a2e ? 0.75 : 0.45;
  const ch = (s: number): number => Math.round(255 + (((c >> s) & 255) - 255) * mix);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export interface Walls3DOptions {
  rock: R[];
  doors: Door[];
  lamps: WorldLight[];
  width: number;
  height: number;
  cell: number;
  faceKey: string;
  capKey: string;
  doorKey: string;
  decalKey: string;
  depth: number;
}

export class Walls3D {
  readonly ext: Phaser.GameObjects.Extern;
  enabled = true;
  private rock: SolidGrid;
  private grid: SolidGrid; // rock + closed doors (what light can't pass)
  private edges: Edge[];
  private cellEdges: Map<number, number[]> = new Map();
  private lampIdx: Int16Array[] = []; // per edge × 2 vertices
  private lampW: Float32Array[] = [];
  private lampColor: number[];
  private doorSig = '';
  private doorOpenAt: number[] = []; // #45 when each door started rolling up (scene ms); -1 = shut
  private now = 0;
  private frame: WallsFrame | null = null;
  private decals: Decal[] = [];
  private frameNo = 0;
  // per-vertex light cache (vertex × outward direction), valid for one frame
  private cacheStamp: Int32Array;
  private cacheR: Float32Array;
  private cacheG: Float32Array;
  private cacheB: Float32Array;
  private visStamp: Int32Array;
  private rgb = new Rgb();
  private rgb2 = new Rgb();
  private rgb3 = new Rgb();

  constructor(
    private scene: Phaser.Scene,
    private o: Walls3DOptions,
  ) {
    const cols = Math.ceil(o.width / o.cell);
    const rows = Math.ceil(o.height / o.cell);
    this.rock = SolidGrid.fromRects(o.rock, cols, rows, o.cell);
    this.grid = SolidGrid.fromRects(o.rock, cols, rows, o.cell);
    this.edges = boundaryEdges(this.rock);
    this.edges.forEach((e, i) => {
      const cx = Math.floor((Math.min(e.x0, e.x1) + Math.max(e.x0, e.x1)) / 2 / o.cell - (e.nx > 0 ? 0.5 : 0) + (e.nx < 0 ? 0.5 : 0));
      const cy = Math.floor((Math.min(e.y0, e.y1) + Math.max(e.y0, e.y1)) / 2 / o.cell - (e.ny > 0 ? 0.5 : 0) + (e.ny < 0 ? 0.5 : 0));
      const key = cy * cols + cx;
      const list = this.cellEdges.get(key);
      if (list) list.push(i);
      else this.cellEdges.set(key, [i]);
    });
    const nv = (cols + 1) * (rows + 1) * 4;
    this.cacheStamp = new Int32Array(nv).fill(-1);
    this.cacheR = new Float32Array(nv);
    this.cacheG = new Float32Array(nv);
    this.cacheB = new Float32Array(nv);
    this.visStamp = new Int32Array(this.edges.length).fill(-1);
    this.lampColor = o.lamps.map((l) => wallColor(l.color));
    this.syncDoors(o.doors, true);
    this.ext = scene.add.extern().setDepth(o.depth);
    (this.ext as unknown as { render: (r: Phaser.Renderer.WebGL.WebGLRenderer, c: Phaser.Cameras.Scene2D.Camera, m: Phaser.GameObjects.Components.TransformMatrix) => void }).render = (r, c, m) =>
      this.render(r, c, m);
  }

  /** Every edge piece, for tests and tools. */
  get edgeCount(): number {
    return this.edges.length;
  }

  update(f: WallsFrame, nowMs = 0): void {
    this.frame = f;
    this.now = nowMs;
  }

  /** #45 how far a door's shutter has rolled up: 0 = shut, 1 = gone into the ceiling. */
  doorLift(i: number): number {
    const t0 = this.doorOpenAt[i] ?? -1;
    if (t0 === -1) return 0;
    const u = Math.min(1, Math.max(0, (this.now - t0) / DOOR_ROLL_MS));
    return u * u * (3 - 2 * u);
  }

  /** Re-stamp the closed doors into the light grid and re-bake the lamps they affect. */
  syncDoors(doors: Door[], force = false): void {
    const sig = doors.map((d) => (d.open ? '1' : '0')).join('');
    if (sig === this.doorSig && !force) return;
    const prev = this.doorSig;
    this.doorSig = sig;
    // #45 a door that just opened rolls up; one that was already open at boot is simply gone
    doors.forEach((d, i) => {
      if (!d.open) this.doorOpenAt[i] = -1;
      else if (force || prev[i] !== '0') this.doorOpenAt[i] = -Infinity;
      else this.doorOpenAt[i] = this.now;
    });
    this.grid.data.set(this.rock.data);
    for (const d of doors) if (!d.open) this.grid.stamp(d, 1);
    // which edges to re-bake: all on the first pass, else those near a door that changed
    const near: R[] = [];
    if (!force) doors.forEach((d, i) => prev[i] !== sig[i] && near.push(d));
    const reach = 560;
    this.edges.forEach((e, i) => {
      if (!force && !near.some((d) => e.x0 > d.x - reach && e.x0 < d.x + d.w + reach && e.y0 > d.y - reach && e.y0 < d.y + d.h + reach)) return;
      this.bakeEdge(i);
    });
  }

  private bakeEdge(i: number): void {
    const e = this.edges[i];
    for (let v = 0; v < 2; v++) {
      const x = v ? e.x1 : e.x0;
      const y = v ? e.y1 : e.y0;
      const [sx, sy] = this.sample(e, v);
      const idx: number[] = [];
      const ws: number[] = [];
      this.o.lamps.forEach((l, li) => {
        const w = pointOn({ x: l.x, y: l.y, r: l.r * 1.05, power: l.power * 1.7, color: 0 }, x, y, e.nx, e.ny);
        if (w > 0.01 && this.grid.los(l.x, l.y, sx, sy)) {
          idx.push(li);
          ws.push(w);
        }
      });
      this.lampIdx[i * 2 + v] = Int16Array.from(idx);
      this.lampW[i * 2 + v] = Float32Array.from(ws);
    }
  }

  /** A point just in front of a face vertex (in the open cell) to test occlusion against. */
  private sample(e: Edge, v: number): [number, number] {
    const ax = (v ? e.x0 - e.x1 : e.x1 - e.x0) / this.o.cell;
    const ay = (v ? e.y0 - e.y1 : e.y1 - e.y0) / this.o.cell;
    return [(v ? e.x1 : e.x0) + e.nx * 4 + ax * 4, (v ? e.y1 : e.y0) + e.ny * 4 + ay * 4];
  }

  /** Blood that hit a wall: it sticks to the nearest face, a little above the floor. */
  addDecal(x: number, y: number, w: number, h: number, rot: number, alpha: number): void {
    const c = this.o.cell;
    const cols = this.rock.cols;
    const gx = Math.floor(x / c);
    const gy = Math.floor(y / c);
    let best = -1;
    let bd = Infinity;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        for (const i of this.cellEdges.get((gy + dy) * cols + gx + dx) ?? []) {
          const e = this.edges[i];
          const d = distToSeg(x, y, e);
          if (d < bd) (bd = d), (best = i);
        }
      }
    if (best < 0 || bd > 40) return;
    const e = this.edges[best];
    const len = Math.hypot(e.x1 - e.x0, e.y1 - e.y0);
    const a = Math.max(0, Math.min(1, ((x - e.x0) * (e.x1 - e.x0) + (y - e.y0) * (e.y1 - e.y0)) / (len * len)));
    this.decals.push({ e: best, a, f: 0.28 + Math.random() * 0.34, w, h, rot, alpha });
    if (this.decals.length > MAX_DECALS) this.decals.shift();
  }

  /** The light on one face vertex this frame (cached per vertex + direction). */
  private light(ei: number, v: number, out: Rgb): Rgb {
    const e = this.edges[ei];
    const f = this.frame!;
    const c = this.o.cell;
    const x = v ? e.x1 : e.x0;
    const y = v ? e.y1 : e.y0;
    const dir = e.ny < 0 ? 0 : e.ny > 0 ? 1 : e.nx < 0 ? 2 : 3;
    const key = ((Math.round(y / c) * (this.rock.cols + 1) + Math.round(x / c)) << 2) | dir;
    if (this.cacheStamp[key] === this.frameNo) {
      out.r = this.cacheR[key];
      out.g = this.cacheG[key];
      out.b = this.cacheB[key];
      return out;
    }
    out.set(f.ambient, AMBIENT_COLOR);
    const lv = f.lampLevel;
    if (lv) {
      const idx = this.lampIdx[ei * 2 + v];
      const ws = this.lampW[ei * 2 + v];
      for (let j = 0; j < idx.length; j++) {
        const k = lv[idx[j]];
        if (k > 0.01) out.add(ws[j] * k, this.lampColor[idx[j]]);
      }
    }
    const [sx, sy] = this.sample(e, v);
    for (const fl of f.flashes) {
      const s = flashOn(fl, x, y, e.nx, e.ny);
      if (s > 0.01 && this.grid.los(fl.x, fl.y, sx, sy)) out.add(s, fl.color);
    }
    for (const p of f.points) {
      const s = pointOn(p, x, y, e.nx, e.ny);
      if (s > 0.01 && (!p.los || this.grid.los(p.x, p.y, sx, sy))) out.add(s, p.color);
    }
    this.cacheStamp[key] = this.frameNo;
    this.cacheR[key] = out.r;
    this.cacheG[key] = out.g;
    this.cacheB[key] = out.b;
    return out;
  }

  /** Light on an arbitrary point of a door face (doors are few: no cache, no baked lamps). */
  private lightAt(x: number, y: number, nx: number, ny: number, out: Rgb): Rgb {
    const f = this.frame!;
    out.set(f.ambient, AMBIENT_COLOR);
    const lv = f.lampLevel;
    if (lv)
      this.o.lamps.forEach((l, i) => {
        if (lv[i] > 0.01) out.add(pointOn({ x: l.x, y: l.y, r: l.r, power: l.power * 1.7, color: 0 }, x, y, nx, ny) * lv[i], this.lampColor[i]);
      });
    for (const fl of f.flashes) {
      const s = flashOn(fl, x, y, nx, ny);
      if (s > 0.01 && this.grid.los(fl.x, fl.y, x + nx * 6, y + ny * 6)) out.add(s, fl.color);
    }
    for (const p of f.points) out.add(pointOn(p, x, y, nx, ny), p.color);
    return out;
  }

  private render(renderer: Phaser.Renderer.WebGL.WebGLRenderer, camera: Phaser.Cameras.Scene2D.Camera, m: Phaser.GameObjects.Components.TransformMatrix): void {
    const f = this.frame;
    if (!this.enabled || !f || !(renderer as { gl?: unknown }).gl) return;
    this.frameNo++;
    const pipes = renderer.pipelines;
    const pipe = pipes.set(pipes.MULTI_PIPELINE) as Phaser.Renderer.WebGL.Pipelines.MultiPipeline;
    const tint = Phaser.Renderer.WebGL.Utils.getTintAppendFloatAlpha;
    const tex = this.scene.textures;
    const faceFrame = tex.getFrame(this.o.faceKey);
    const capFrame = tex.getFrame(this.o.capKey);
    const doorFrame = tex.getFrame(this.o.doorKey);
    const decalFrame = tex.getFrame(this.o.decalKey);
    const white = renderer.whiteTexture;
    if (!faceFrame || !capFrame) return;
    const cx = camera.midPoint.x;
    const cy = camera.midPoint.y;
    const k = f.k;
    const c = this.o.cell;
    const cols = this.rock.cols;
    const vw = camera.worldView;
    const gx0 = Math.max(0, Math.floor(vw.x / c) - 1);
    const gy0 = Math.max(0, Math.floor(vw.y / c) - 1);
    const gx1 = Math.min(cols - 1, Math.floor(vw.right / c) + 1);
    const gy1 = Math.min(this.rock.rows - 1, Math.floor(vw.bottom / c) + 1);
    const X = (x: number, y: number): number => m.getX(x, y);
    const Y = (x: number, y: number): number => m.getY(x, y);
    const quad = (
      t: Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper,
      ax: number, ay: number, bx: number, by: number, qx: number, qy: number, dx: number, dy: number,
      u0: number, v0: number, u1: number, v1: number,
      tTL: number, tTR: number, tBL: number, tBR: number,
    ): void => {
      const unit = pipe.setTexture2D(t);
      pipe.batchQuad(null, X(ax, ay), Y(ax, ay), X(bx, by), Y(bx, by), X(qx, qy), Y(qx, qy), X(dx, dy), Y(dx, dy), u0, v0, u1, v1, tTL, tTR, tBL, tBR, 0, t, unit);
    };
    const L0 = this.rgb;
    const L1 = this.rgb2;

    // 1) faces the camera can see
    const fu = faceFrame.u1 - faceFrame.u0;
    for (let gy = gy0; gy <= gy1; gy++)
      for (let gx = gx0; gx <= gx1; gx++) {
        const list = this.cellEdges.get(gy * cols + gx);
        if (!list) continue;
        for (const i of list) {
          const e = this.edges[i];
          if (!faceVisible(e, cx, cy)) continue;
          this.visStamp[i] = this.frameNo;
          const t0 = rise(e.x0, e.y0, cx, cy, k);
          const t1 = rise(e.x1, e.y1, cx, cy, k);
          this.light(i, 0, L0);
          const b0 = L0.hex();
          const a0 = L0.hex(TOP_SHADE);
          this.light(i, 1, L1);
          const b1 = L1.hex();
          const a1 = L1.hex(TOP_SHADE);
          const p = (((e.u % FACE_PERIOD) + FACE_PERIOD) % FACE_PERIOD) / FACE_PERIOD;
          quad(faceFrame.glTexture, t0.x, t0.y, e.x0, e.y0, e.x1, e.y1, t1.x, t1.y,
            faceFrame.u0 + fu * p, faceFrame.v0, faceFrame.u0 + fu * (p + 1 / FACE_PERIOD), faceFrame.v1,
            tint(a0, 1), tint(a1, 1), tint(b0, 1), tint(b1, 1));
        }
      }

    // 2) blood on the faces
    if (decalFrame)
      for (const d of this.decals) {
        if (this.visStamp[d.e] !== this.frameNo) continue;
        const e = this.edges[d.e];
        const len = Math.hypot(e.x1 - e.x0, e.y1 - e.y0);
        const da = d.w / 2 / len;
        const df = 0.2;
        const at = (a: number, h: number): { x: number; y: number } => rise(e.x0 + (e.x1 - e.x0) * a, e.y0 + (e.y1 - e.y0) * a, cx, cy, k, h);
        const p00 = at(d.a - da, d.f + df);
        const p01 = at(d.a - da, d.f - df);
        const p11 = at(d.a + da, d.f - df);
        const p10 = at(d.a + da, d.f + df);
        this.light(d.e, 0, L0);
        this.light(d.e, 1, L1);
        const s = 1 - (1 - TOP_SHADE) * d.f;
        const r = (L0.r + (L1.r - L0.r) * d.a) * s;
        const g = (L0.g + (L1.g - L0.g) * d.a) * s;
        const b = (L0.b + (L1.b - L0.b) * d.a) * s;
        const col = (Math.min(255, Math.round(r * 255)) << 16) | (Math.min(255, Math.round(g * 255)) << 8) | Math.min(255, Math.round(b * 255));
        const tc = tint(col, d.alpha);
        quad(decalFrame.glTexture, p00.x, p00.y, p01.x, p01.y, p11.x, p11.y, p10.x, p10.y, decalFrame.u0, decalFrame.v0, decalFrame.u1, decalFrame.v1, tc, tc, tc, tc);
      }

    // 3) doors: blocks with the door plate on every side; an opening one rolls up into the
    //    ceiling (its bottom edge lifts toward the top, the floor shows underneath)
    if (doorFrame)
      this.o.doors.forEach((d, di) => {
        const lift = this.doorLift(di);
        if (lift >= 0.999 || d.x > vw.right + c || d.x + d.w < vw.x - c || d.y > vw.bottom + c || d.y + d.h < vw.y - c) return;
        const sides: [number, number, number, number, number, number][] = [
          [d.x, d.y, d.x + d.w, d.y, 0, -1],
          [d.x + d.w, d.y + d.h, d.x, d.y + d.h, 0, 1],
          [d.x, d.y + d.h, d.x, d.y, -1, 0],
          [d.x + d.w, d.y, d.x + d.w, d.y + d.h, 1, 0],
        ];
        for (const [x0, y0, x1, y1, nx, ny] of sides) {
          if (!faceVisible({ x0, y0, x1, y1, nx, ny, u: 0 }, cx, cy)) continue;
          const t0 = rise(x0, y0, cx, cy, k);
          const t1 = rise(x1, y1, cx, cy, k);
          const b0 = rise(x0, y0, cx, cy, k, lift);
          const b1 = rise(x1, y1, cx, cy, k, lift);
          this.lightAt(x0, y0, nx, ny, L0);
          this.lightAt(x1, y1, nx, ny, L1);
          const vb = doorFrame.v0 + (doorFrame.v1 - doorFrame.v0) * (1 - lift);
          quad(doorFrame.glTexture, t0.x, t0.y, b0.x, b0.y, b1.x, b1.y, t1.x, t1.y, doorFrame.u0, doorFrame.v0, doorFrame.u1, vb,
            tint(L0.hex(TOP_SHADE * 0.9), 1), tint(L1.hex(TOP_SHADE * 0.9), 1), tint(L0.hex(0.9), 1), tint(L1.hex(0.9), 1));
        }
        const a = rise(d.x, d.y, cx, cy, k);
        const b = rise(d.x + d.w, d.y + d.h, cx, cy, k);
        const capC = tint(this.capColor(f, 1.5), 1);
        if (d.h > d.w)
          // a door across a vertical neck: the plate texture runs down the door
          quad(doorFrame.glTexture, b.x, a.y, a.x, a.y, a.x, b.y, b.x, b.y, doorFrame.u0, doorFrame.v0, doorFrame.u1, doorFrame.v1, capC, capC, capC, capC);
        else quad(doorFrame.glTexture, a.x, a.y, a.x, b.y, b.x, b.y, b.x, a.y, doorFrame.u0, doorFrame.v0, doorFrame.u1, doorFrame.v1, capC, capC, capC, capC);
      });

    // 4) the tops (the cut through the ceiling): dark, a hint of the rock texture
    const cu = (capFrame.u1 - capFrame.u0) / CAP_PERIOD;
    const cv = (capFrame.v1 - capFrame.v0) / CAP_PERIOD;
    const capT = tint(this.capColor(f, 1), 1);
    for (let gy = gy0; gy <= gy1; gy++)
      for (let gx = gx0; gx <= gx1; gx++) {
        if (!this.rock.solid(gx, gy)) continue;
        const a = rise(gx * c, gy * c, cx, cy, k);
        const b = rise((gx + 1) * c, (gy + 1) * c, cx, cy, k);
        const u0 = capFrame.u0 + (gx % CAP_PERIOD) * cu;
        const v0 = capFrame.v0 + (gy % CAP_PERIOD) * cv;
        quad(capFrame.glTexture, a.x, a.y, a.x, b.y, b.x, b.y, b.x, a.y, u0, v0, u0 + cu, v0 + cv, capT, capT, capT, capT);
      }

    // 5) a thin catch-light along every top edge (brighter where the face below is lit)
    const rimDim = this.capColor(f, 1.3);
    for (let gy = gy0; gy <= gy1; gy++)
      for (let gx = gx0; gx <= gx1; gx++) {
        const list = this.cellEdges.get(gy * cols + gx);
        if (!list) continue;
        for (const i of list) {
          const e = this.edges[i];
          const t0 = rise(e.x0, e.y0, cx, cy, k);
          const t1 = rise(e.x1, e.y1, cx, cy, k);
          const w = 1.6;
          let c0 = rimDim;
          let c1 = rimDim;
          if (this.visStamp[i] === this.frameNo) {
            c0 = this.rimColor(this.light(i, 0, L0), rimDim);
            c1 = this.rimColor(this.light(i, 1, L1), rimDim);
          }
          const tc0 = tint(c0, 1);
          const tc1 = tint(c1, 1);
          quad(white, t0.x, t0.y, t0.x - e.nx * w, t0.y - e.ny * w, t1.x - e.nx * w, t1.y - e.ny * w, t1.x, t1.y, 0, 0, 1, 1, tc0, tc1, tc0, tc1);
        }
      }
    pipe.flush();
  }

  /** The tops: a dark concrete grey that follows the darkness (blackouts drag it down too). */
  private capColor(f: WallsFrame, m: number): number {
    return this.rgb3.set(Math.min(1, f.ambient * 2.3 * m), CAP_COLOR).hex();
  }

  /** The top edge catches a little of the light on the face below it — grey, never a coloured line. */
  private rimColor(l: Rgb, dim: number): number {
    const lum = Math.min(1, (l.r + l.g + l.b) / 3);
    const add = Math.round(lum * 0.16 * 255);
    const ch = (sh: number): number => Math.min(255, ((dim >> sh) & 255) + add);
    return (ch(16) << 16) | (ch(8) << 8) | ch(0);
  }

  destroy(): void {
    this.ext.destroy();
  }
}

function distToSeg(x: number, y: number, e: Edge): number {
  const dx = e.x1 - e.x0;
  const dy = e.y1 - e.y0;
  const t = Math.max(0, Math.min(1, ((x - e.x0) * dx + (y - e.y0) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (e.x0 + dx * t), y - (e.y0 + dy * t));
}
