import Phaser from 'phaser';
import { TRAIN_LEN, TRAIN_WARN } from '../config';
import type { GameState } from '../sim/types';

/**
 * #45 the metro train on screen. The warning: two horn blasts, a rumble growing in
 * the tunnel, the headlight swelling at the tunnel mouth and the red signal lamps
 * along the platform edge blinking (1.5 Hz — under the 3 flashes/s limit). The pass:
 * two cars (the parked-car art, standing up in 2.5D) at full speed with a headlight
 * ahead of them, the roar and a shake when it goes by close.
 */
export interface TrainFxHost {
  scene: Phaser.Scene;
  depth: number;
  steady(x: number, y: number, size: number, alpha: number, tint?: number): void;
  sfx(key: string, vol: number, rate?: number, at?: { x: number; y: number }): void;
  shake(ms: number, intensity: number): void;
  stack(img: Phaser.GameObjects.Image, h: number): void;
  camera(): { x: number; y: number };
}

const CAR_LEN = TRAIN_LEN / 2;
const SIGNAL_HZ = 1.5;

export class TrainFx {
  private cars: Phaser.GameObjects.Image[] = [];
  private prev = 'idle';
  private secondHorn = false;

  constructor(private h: TrainFxHost) {}

  private ensureCars(height: number): void {
    if (this.cars.length) return;
    for (let i = 0; i < 2; i++) {
      const img = this.h.scene.add.image(0, 0, 'prop_train').setDepth(this.h.depth).setVisible(false);
      img.setDisplaySize(CAR_LEN, height);
      this.h.stack(img, 0.6);
      this.cars.push(img);
    }
  }

  update(s: GameState): void {
    const tr = s.train;
    const tk = s.track;
    if (!tr || !tk) {
      for (const c of this.cars) c.setVisible(false);
      return;
    }
    const midY = (tk.y0 + tk.y1) / 2;
    this.ensureCars(tk.y1 - tk.y0);
    const cam = this.h.camera();
    if (tr.phase === 'warn') {
      const mouth = { x: tr.dir > 0 ? tk.x0 + 40 : tk.x1 - 40, y: midY };
      if (this.prev !== 'warn') {
        this.h.sfx('horn', 0.75, 1);
        this.h.sfx('train_rumble', 0.6, 1);
        this.secondHorn = true;
      }
      if (this.secondHorn && tr.t < TRAIN_WARN * 0.45) {
        this.secondHorn = false;
        this.h.sfx('horn', 0.95, 0.97);
      }
      const k = 1 - Math.max(0, tr.t) / TRAIN_WARN;
      this.h.steady(mouth.x, mouth.y, 220 + 760 * k, 0.3 + 0.55 * k, 0xfff0c8); // the headlight, coming
      // the signal lamps down the platform edge: a slow red blink
      if (Math.sin(s.time * Math.PI * 2 * SIGNAL_HZ) > 0)
        for (let x = tk.x0 + 300; x < tk.x1; x += 720) this.h.steady(x, tk.y0 - 46, 110, 0.65, 0xff2a20);
    }
    if (tr.phase === 'pass') {
      if (this.prev !== 'pass') this.h.sfx('train_pass', 1, 1, { x: Math.max(tk.x0, Math.min(tk.x1, cam.x)), y: midY });
      this.cars.forEach((c, i) => {
        const cx = tr.x - tr.dir * (i + 0.5) * CAR_LEN;
        c.setPosition(cx, midY).setRotation(tr.dir > 0 ? 0 : Math.PI).setVisible(true);
      });
      this.h.steady(tr.x + tr.dir * 40, midY, 620, 0.85, 0xfff4d6); // the headlight ahead
      this.h.steady(tr.x + tr.dir * 260, midY, 420, 0.4, 0xfff4d6);
      const tail = tr.x - tr.dir * TRAIN_LEN;
      const near = Math.abs(midY - cam.y) < 520 && cam.x > Math.min(tr.x, tail) - 700 && cam.x < Math.max(tr.x, tail) + 700;
      if (near) this.h.shake(90, 0.0035); // the platform shakes as it goes by
    } else for (const c of this.cars) c.setVisible(false);
    this.prev = tr.phase;
  }
}
