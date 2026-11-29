import Phaser from 'phaser';
import { DISPLAY } from './fonts';
import { QUICK_CHAT } from '../sim/chat';

/**
 * #35 quick-chat wheel: eight lines around the screen centre. Touch: hold PING and drag
 * toward a line, release to say it. Keys: hold C, point the mouse, release. A drag
 * shorter than the dead zone cancels. Pure angle → slot math is exported for tests.
 */
export const WHEEL_DEAD = 18; // px of drag before a line is picked

/** Which of the eight lines a drag (dx, dy) points at (0 = up, clockwise), or -1 inside the dead zone. */
export function wheelPick(dx: number, dy: number, dead = WHEEL_DEAD): number {
  if (Math.hypot(dx, dy) < dead) return -1;
  const a = Math.atan2(dx, -dy); // 0 = up, clockwise
  const n = QUICK_CHAT.length;
  return ((Math.round(a / ((2 * Math.PI) / n)) % n) + n) % n;
}

export class ChatWheel {
  private root: Phaser.GameObjects.Container;
  private g: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.Text[] = [];
  open = false;
  pick = -1;

  constructor(private scene: Phaser.Scene, depth: number) {
    this.g = scene.add.graphics();
    this.root = scene.add.container(0, 0, [this.g]).setScrollFactor(0).setDepth(depth).setVisible(false);
    const n = QUICK_CHAT.length;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const t = scene.add
        .text(Math.sin(a) * 118, -Math.cos(a) * 118, QUICK_CHAT[i], { fontFamily: DISPLAY, fontSize: '14px', color: '#e6ebf0', fontStyle: 'bold' })
        .setOrigin(0.5)
        .setLetterSpacing(1);
      this.labels.push(t);
      this.root.add(t);
    }
  }

  show(cx: number, cy: number): void {
    this.open = true;
    this.pick = -1;
    this.root.setPosition(cx, cy).setVisible(true).setAlpha(0);
    this.scene.tweens.add({ targets: this.root, alpha: 1, duration: 120 });
    this.draw();
  }

  /** Update the highlighted line from the drag. */
  point(dx: number, dy: number): void {
    const p = wheelPick(dx, dy);
    if (p === this.pick) return;
    this.pick = p;
    this.draw();
  }

  /** Close; returns the picked line (or -1). */
  close(): number {
    const p = this.pick;
    this.open = false;
    this.pick = -1;
    this.root.setVisible(false);
    return p;
  }

  private draw(): void {
    const g = this.g;
    g.clear();
    g.fillStyle(0x05070a, 0.55).fillCircle(0, 0, 160);
    g.lineStyle(1.5, 0xffffff, 0.12).strokeCircle(0, 0, 160);
    const n = QUICK_CHAT.length;
    const step = (Math.PI * 2) / n;
    if (this.pick >= 0) {
      const mid = this.pick * step - Math.PI / 2;
      g.fillStyle(0xffb04a, 0.28);
      g.slice(0, 0, 158, mid - step / 2, mid + step / 2, false);
      g.fillPath();
    }
    g.fillStyle(0x0a0e14, 0.9).fillCircle(0, 0, 34);
    g.lineStyle(2, 0xffb04a, 0.6).strokeCircle(0, 0, 34);
    this.labels.forEach((t, i) => t.setColor(i === this.pick ? '#ffd27a' : '#cfd6de').setScale(i === this.pick ? 1.12 : 1));
  }
}
