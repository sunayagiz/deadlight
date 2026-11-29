import Phaser from 'phaser';
import { rise, sliceCount } from './persp';

/**
 * #43 2.5D props: sprite stacking. A prop's top-down sprite is drawn again and again
 * from the floor up to its height, each copy a little further out from the view centre
 * (the same perspective as the walls) and darker the lower it is — the copies' edges
 * become the prop's sides, so a barrel reads as a drum, a train car as a box, without
 * any extra art. Lighting still comes from the darkness layer (the stack sits under
 * it), so the flashlight and lamps shade props exactly as before.
 *
 * The registered images stay the source of truth (texture, size, rotation, tint,
 * alpha, visibility — game code keeps changing them); the scene hides them from its
 * cameras and this one Extern draws them.
 */
export interface Stacked {
  img: Phaser.GameObjects.Image;
  h: number; // height as a fraction of a full wall
}

const SIDE_DARK = 0.3; // the lowest slice's brightness
const SIDE_LIGHT = 0.66; // the slice just under the top

export class PropStack {
  readonly ext: Phaser.GameObjects.Extern;
  enabled = true;
  k = 0;
  private items: Stacked[] = [];

  constructor(depth: number, scene: Phaser.Scene) {
    this.ext = scene.add.extern().setDepth(depth);
    (this.ext as unknown as { render: (r: Phaser.Renderer.WebGL.WebGLRenderer, c: Phaser.Cameras.Scene2D.Camera, m: Phaser.GameObjects.Components.TransformMatrix) => void }).render = (r, c, m) =>
      this.render(r, c, m);
  }

  add(img: Phaser.GameObjects.Image, h: number): Phaser.GameObjects.Image {
    this.items.push({ img, h });
    return img;
  }

  get size(): number {
    return this.items.length;
  }

  private render(renderer: Phaser.Renderer.WebGL.WebGLRenderer, camera: Phaser.Cameras.Scene2D.Camera, m: Phaser.GameObjects.Components.TransformMatrix): void {
    if (!(renderer as { gl?: unknown }).gl) return;
    const pipes = renderer.pipelines;
    const pipe = pipes.set(pipes.MULTI_PIPELINE) as Phaser.Renderer.WebGL.Pipelines.MultiPipeline;
    const tint = Phaser.Renderer.WebGL.Utils.getTintAppendFloatAlpha;
    const cx = camera.midPoint.x;
    const cy = camera.midPoint.y;
    const vw = camera.worldView;
    const k = this.enabled ? this.k : 0;
    let dead = false;
    for (const it of this.items) {
      const img = it.img;
      if (!img.active) {
        dead = true;
        continue;
      }
      if (!img.visible || img.alpha <= 0.01) continue;
      const w = img.displayWidth;
      const h = img.displayHeight;
      const r = Math.max(w, h);
      if (img.x + r < vw.x || img.x - r > vw.right || img.y + r < vw.y || img.y - r > vw.bottom) continue;
      const fr = img.frame;
      const unit = pipe.setTexture2D(fr.glTexture);
      const ox = img.originX;
      const oy = img.originY;
      const cos = Math.cos(img.rotation);
      const sin = Math.sin(img.rotation);
      // local corners (TL, BL, BR, TR) → rotated offsets from the anchor
      const lx = [-ox * w, -ox * w, (1 - ox) * w, (1 - ox) * w];
      const ly = [-oy * h, (1 - oy) * h, (1 - oy) * h, -oy * h];
      const dx = lx.map((x, i) => x * cos - ly[i] * sin);
      const dy = lx.map((x, i) => x * sin + ly[i] * cos);
      let u0 = fr.u0;
      let u1 = fr.u1;
      let v0 = fr.v0;
      let v1 = fr.v1;
      if (img.flipX) [u0, u1] = [u1, u0];
      if (img.flipY) [v0, v1] = [v1, v0];
      const shift = Math.hypot(img.x - cx, img.y - cy) * k * it.h * camera.zoom;
      const n = sliceCount(shift);
      const top = img.tintTopLeft;
      for (let s = 0; s <= n; s++) {
        const f = n === 0 ? 1 : s / n;
        const p = rise(img.x, img.y, cx, cy, k, it.h * f);
        const sc = 1 + k * it.h * f;
        let col = top;
        if (s < n) {
          const g = SIDE_DARK + (SIDE_LIGHT - SIDE_DARK) * f;
          const ch = (sh: number): number => Math.round(((top >> sh) & 255) * g);
          col = (ch(16) << 16) | (ch(8) << 8) | ch(0);
        }
        const tc = tint(col, img.alpha);
        const X = (i: number): number => m.getX(p.x + dx[i] * sc, p.y + dy[i] * sc);
        const Y = (i: number): number => m.getY(p.x + dx[i] * sc, p.y + dy[i] * sc);
        pipe.batchQuad(null, X(0), Y(0), X(1), Y(1), X(2), Y(2), X(3), Y(3), u0, v0, u1, v1, tc, tc, tc, tc, 0, fr.glTexture, unit);
      }
    }
    if (dead) this.items = this.items.filter((it) => it.img.active);
    pipe.flush();
  }

  destroy(): void {
    this.ext.destroy();
  }
}
