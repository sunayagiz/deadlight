import Phaser from 'phaser';
import { DISPLAY } from '../fonts';
import { GLASS, drawBar, drawGlass } from '../ui';
import { achievement } from './achievements';
import { levelFromXp } from './levels';
import type { RunSummary } from './store';

/**
 * #35 progression UI inside a run: achievement / challenge toasts (top-right, under
 * the minimap, one at a time) and the end-of-run XP panel (gained XP, the level bar
 * filling from where you were, level-ups, what they opened, what you earned).
 */
export interface ProgressUiHost {
  scene: Phaser.Scene;
  depthHud: number;
  pin<T extends Phaser.GameObjects.Components.Transform>(obj: T, anchor: 'tr' | 'mc'): T;
  sfx(key: string, vol: number, rate?: number): void;
  haptic(kind: 'success' | 'light'): void;
}

interface Toast {
  kind: string;
  title: string;
  body: string;
  color: string;
}

export class ProgressUi {
  private queue: Toast[] = [];
  private busyUntil = 0;

  constructor(private h: ProgressUiHost) {}

  achievement(id: string): void {
    const a = achievement(id);
    if (a) this.queue.push({ kind: 'ACHIEVEMENT', title: a.name, body: a.desc, color: '#ffd27a' });
  }

  challenge(text: string, weekly: boolean): void {
    this.queue.push({ kind: weekly ? 'WEEKLY CHALLENGE' : 'DAILY CHALLENGE', title: 'COMPLETE', body: text, color: '#8affbf' });
  }

  /** Per frame: show the next toast when the last one has gone. */
  update(): void {
    const now = this.h.scene.time.now;
    if (now < this.busyUntil || this.queue.length === 0) return;
    const t = this.queue.shift()!;
    this.busyUntil = now + 3300;
    this.show(t);
  }

  private show(t: Toast): void {
    const sc = this.h.scene;
    const w = 236;
    const hgt = 58;
    const g = sc.add.graphics();
    drawGlass(g, -w, 0, w, hgt, { ...GLASS, fillAlpha: 0.86, stroke: Phaser.Display.Color.HexStringToColor(t.color).color, strokeAlpha: 0.75, radius: 12 });
    const k = sc.add.text(-w + 12, 8, t.kind, { fontFamily: DISPLAY, fontSize: '10px', color: '#9aa6b5', fontStyle: 'bold' }).setLetterSpacing(3);
    const ti = sc.add.text(-w + 12, 20, t.title, { fontFamily: DISPLAY, fontSize: '17px', color: t.color, fontStyle: 'bold' }).setLetterSpacing(2);
    const b = sc.add.text(-w + 12, 39, t.body, { fontFamily: DISPLAY, fontSize: '11px', color: '#cfd6de', fontStyle: 'bold', wordWrap: { width: w - 20 } });
    const c = sc.add.container(960 - 16, 158, [g, k, ti, b]).setScrollFactor(0).setDepth(this.h.depthHud + 3).setAlpha(0);
    this.h.pin(c, 'tr');
    const x0 = c.x;
    c.x = x0 + 40;
    sc.tweens.add({ targets: c, alpha: 1, x: x0, duration: 280, ease: 'Cubic.easeOut' });
    sc.tweens.add({ targets: c, alpha: 0, delay: 2800, duration: 380, onComplete: () => c.destroy() });
    this.h.sfx('jingle', 0.28, 1.35);
    this.h.haptic('light');
  }

  /**
   * The end-of-run block (base coords, centred at x=480 from `top`): +XP, the level bar
   * filling from the old XP to the new one, then up to five lines of what the run earned.
   * Returns its height so the screen can place the buttons under it.
   */
  endPanel(top: number, s: RunSummary): number {
    const sc = this.h.scene;
    const items: Phaser.GameObjects.GameObject[] = [];
    const add = <T extends Phaser.GameObjects.GameObject>(o: T): T => (items.push(o), o);
    const gain = add(sc.add.text(480, top, `+${s.xp.toLocaleString('en-US')} XP`, { fontFamily: DISPLAY, fontSize: '26px', color: '#ffe08a', fontStyle: 'bold' }).setOrigin(0.5, 0).setLetterSpacing(3));
    const lines = s.lines
      .slice(0, 6)
      .map((l) => `${l.label}  +${l.xp}`)
      .join('   ·   ');
    add(sc.add.text(480, top + 32, lines, { fontFamily: DISPLAY, fontSize: '11px', color: '#9aa6b5', fontStyle: 'bold', align: 'center', wordWrap: { width: 640 } }).setOrigin(0.5, 0));
    // level bar: fills from the old XP; a level-up wraps it and pops the new number
    const barY = top + 62;
    const g = add(sc.add.graphics());
    const lv = add(sc.add.text(480 - 196, barY + 5, '', { fontFamily: DISPLAY, fontSize: '14px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(1, 0.5));
    const anim = { xp: s.xpBefore };
    const draw = (): void => {
      const L = levelFromXp(anim.xp);
      g.clear();
      drawBar(g, 480 - 180, barY, 360, 10, L.need > 0 ? L.into / L.need : 1, 0xffc04a, { glow: 0.15 });
      lv.setText(`LV ${L.level}`);
    };
    draw();
    sc.tweens.add({ targets: anim, xp: s.xpAfter, delay: 500, duration: 1400, ease: 'Cubic.easeOut', onUpdate: draw, onComplete: draw });
    let y = barY + 22;
    const notes: { text: string; color: string }[] = [];
    if (s.levelAfter > s.levelBefore) notes.push({ text: `LEVEL UP  ·  ${s.levelAfter}`, color: '#ffd27a' });
    for (const u of s.unlocked) notes.push({ text: `UNLOCKED  ${u}`, color: '#cfe8d4' });
    for (const id of s.achievements) notes.push({ text: `★ ${achievement(id)?.name ?? id}`, color: '#ffd27a' });
    for (const c of s.challenges) notes.push({ text: `${c.weekly ? 'WEEKLY' : 'DAILY'} ✓ ${c.text}`, color: '#8affbf' });
    const shown = notes.slice(0, 5);
    if (notes.length > shown.length) shown.push({ text: `+${notes.length - shown.length} MORE IN PROGRESS`, color: '#9aa6b5' });
    for (const n of shown) {
      add(sc.add.text(480, y, n.text, { fontFamily: DISPLAY, fontSize: '13px', color: n.color, fontStyle: 'bold' }).setOrigin(0.5, 0).setLetterSpacing(1));
      y += 18;
    }
    for (const o of items) {
      const t = o as unknown as Phaser.GameObjects.Components.Transform & Phaser.GameObjects.Components.Alpha & Phaser.GameObjects.Components.Depth & Phaser.GameObjects.Components.ScrollFactor;
      t.setScrollFactor(0);
      t.setDepth(this.h.depthHud);
      t.setAlpha(0);
      this.h.pin(t, 'mc');
      sc.tweens.add({ targets: t, alpha: 1, delay: 350, duration: 450 });
    }
    if (s.levelAfter > s.levelBefore) {
      sc.time.delayedCall(1700, () => {
        this.h.sfx('jingle', 0.45, 1);
        this.h.haptic('success');
        gain.setColor('#ffd27a');
      });
    }
    return y - top;
  }
}
