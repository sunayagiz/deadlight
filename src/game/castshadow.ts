import Phaser from 'phaser';
import { castShadow, type ShadowLight } from './persp';

/**
 * #43 2.5D: characters stand ON the floor. Every visible survivor / zombie gets a soft
 * contact shadow at its feet and a long shadow thrown away from the strongest light on
 * it (a teammate's flashlight sweeping past, a lamp overhead). Both sit under the
 * darkness, so they only show where there is light to cast them — like real shadows.
 */
export interface Caster {
  x: number;
  y: number;
  r: number;
}

export class CastShadows {
  private cast: Phaser.GameObjects.Image[] = [];
  private feet: Phaser.GameObjects.Image[] = [];

  constructor(
    private scene: Phaser.Scene,
    private depth: number,
  ) {}

  private img(pool: Phaser.GameObjects.Image[], i: number, origin: number): Phaser.GameObjects.Image {
    let im = pool[i];
    if (!im) {
      im = this.scene.add.image(0, 0, 'light_glow').setTint(0x000000).setOrigin(origin, 0.5).setDepth(this.depth);
      pool[i] = im;
    }
    return im.setVisible(true);
  }

  update(casters: Caster[], lights: ShadowLight[], on: boolean): void {
    let ci = 0;
    let fi = 0;
    if (on)
      for (const c of casters) {
        this.img(this.feet, fi++, 0.5).setPosition(c.x + 2, c.y + 3).setDisplaySize(c.r * 2.6, c.r * 2.3).setAlpha(0.5).setRotation(0);
        const s = castShadow(c.x, c.y, c.r, lights);
        if (s) this.img(this.cast, ci++, 0.1).setPosition(c.x, c.y).setRotation(s.ang).setDisplaySize(s.len, c.r * 2.1).setAlpha(s.alpha);
      }
    for (let i = ci; i < this.cast.length; i++) this.cast[i].setVisible(false);
    for (let i = fi; i < this.feet.length; i++) this.feet[i].setVisible(false);
  }
}
