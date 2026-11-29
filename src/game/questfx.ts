import Phaser from 'phaser';
import { DISPLAY } from './fonts';
import { BLINK_SLOW } from './lights';
import { TX_HOLD, TURRET_TIME } from '../config';
import { benchReady, questLine, questTarget } from '../sim/quest';
import type { GameState, PlayerState, QuestPartKind } from '../sim/types';

/**
 * #35 — the main quest on screen: glowing parts on the floor, the workbench, the two
 * sewer valves (turning as you stand on them), the transmitter in the vault (its HP and
 * hold ring), sentry turrets, the tracker line and a marker on the current objective
 * (a screen-edge arrow when it's off-screen).
 */
export interface QuestFxHost {
  /** #43 2.5D: draw this sprite as a standing prop of relative height h. */
  stack?(img: Phaser.GameObjects.Image, h: number): void;
  scene: Phaser.Scene;
  depthFloor: number;
  depthDark: number;
  depthHud: number;
  steady(x: number, y: number, size: number, alpha: number, tint?: number): void;
  pin<T extends Phaser.GameObjects.Components.Transform>(obj: T, anchor: 'tl'): T;
  view(): Phaser.Geom.Rectangle; // the world camera's view
  toScreen(x: number, y: number): { x: number; y: number }; // world → design units
  screen(): { w: number; h: number };
  sfx(key: string, vol: number, rate?: number, at?: { x: number; y: number }): void;
}

const PART_KEY: Record<QuestPartKind, string> = { fuse: 'q_fuse', antenna: 'q_antenna', circuit: 'q_circuit', tripod: 'q_tripod', barrel: 'q_barrel', coupler: 'q_coupler', brakes: 'q_brakes', battery: 'q_battery' };
const PART_LEN: Record<QuestPartKind, number> = { fuse: 30, antenna: 34, circuit: 30, tripod: 34, barrel: 38, coupler: 36, brakes: 32, battery: 34 };
/** #45 each quest's set pieces: what you turn (valves / switch levers) and what you hold (transmitter / rescue car). */
const SET_ART = { signal: { valve: 'q_valve', valveLen: 54, tx: 'q_transmitter', txLen: 70 }, lasttrain: { valve: 'q_lever', valveLen: 58, tx: 'q_railcar', txLen: 190 } } as const;

const fit = (img: Phaser.GameObjects.Image, len: number) => img.setScale(len / Math.max(img.width, img.height));

export class QuestFx {
  private parts: Phaser.GameObjects.Image[] = [];
  private bench?: Phaser.GameObjects.Image;
  private valves: Phaser.GameObjects.Image[] = [];
  private tx?: Phaser.GameObjects.Image;
  private g: Phaser.GameObjects.Graphics; // world-space rings / bars (above the dark)
  private ui: Phaser.GameObjects.Graphics; // screen-space marker arrow
  private line: Phaser.GameObjects.Text;
  private turrets = new Map<number, Phaser.GameObjects.Image>();
  private prevGot = 0;
  private prevStep = '';
  private prevValves = 0;

  constructor(private h: QuestFxHost, s: GameState) {
    const sc = h.scene;
    this.g = sc.add.graphics().setDepth(h.depthDark + 0.33);
    this.ui = sc.add.graphics().setScrollFactor(0).setDepth(h.depthHud - 0.5);
    this.line = h.pin(sc.add.text(16, 103, '', { fontFamily: DISPLAY, fontSize: '13px', color: '#9fe8ff', fontStyle: 'bold' }).setScrollFactor(0).setDepth(h.depthHud).setLetterSpacing(1), 'tl');
    if (s.quest) this.build(s.quest);
  }

  /**
   * The quest's props. A guest has no quest at create time — it arrives with the first
   * snapshot — so this runs on the first update that sees one (#45: a guest crashed here).
   */
  private built = false;
  private build(q: NonNullable<GameState['quest']>): void {
    this.built = true;
    const h = this.h;
    const sc = h.scene;
    for (const p of q.parts) this.parts.push(fit(sc.add.image(p.x, p.y, PART_KEY[p.kind]).setDepth(h.depthFloor + 0.85).setVisible(false), PART_LEN[p.kind]));
    sc.add.image(q.bench.x + 6, q.bench.y + 8, 'light_glow').setTint(0x000000).setAlpha(0.75).setDisplaySize(100, 100).setDepth(h.depthFloor + 0.3);
    this.bench = fit(sc.add.image(q.bench.x, q.bench.y, 'q_bench').setDepth(h.depthFloor + 0.42), 74);
    h.stack?.(this.bench, 0.3);
    const art = SET_ART[q.kind ?? 'signal'];
    for (const v of q.valves) this.valves.push(fit(sc.add.image(v.x, v.y, art.valve).setDepth(h.depthFloor + 0.35), art.valveLen));
    this.tx = fit(sc.add.image(q.tx.x, q.tx.y, art.tx).setDepth(h.depthFloor + 0.5).setVisible(false), art.txLen);
    if (q.kind === 'lasttrain') h.stack?.(this.tx, 0.42); // #45 the rescue car stands on the siding
  }

  update(s: GameState, me: PlayerState): void {
    const q = s.quest;
    const g = this.g;
    g.clear();
    this.ui.clear();
    this.syncTurrets(s);
    if (!q) {
      this.line.setVisible(false);
      return;
    }
    if (!this.built) this.build(q);
    const t = s.time;
    const pulse = 0.6 + 0.4 * Math.sin(t * BLINK_SLOW);
    // parts: glinting on the floor once the power is on
    q.parts.forEach((p, i) => {
      const img = this.parts[i];
      const show = !p.got && q.step !== 'power';
      img.setVisible(show);
      if (!show) return;
      img.setPosition(p.x, p.y - 3 - 3 * Math.sin(t * 2.4 + i)).setRotation(0.25 * Math.sin(t * 0.9 + i));
      this.h.steady(p.x, p.y, 92, 0.45 + 0.25 * pulse, p.kind === 'tripod' || p.kind === 'barrel' ? 0xffc46a : 0x7fe8ff);
    });
    const got = q.parts.filter((p) => p.got).length;
    if (got > this.prevGot) this.h.sfx('clink', 0.6, 1.2);
    this.prevGot = got;
    // the bench glows when it has something to build
    if (this.bench) {
      const ready = benchReady(s);
      this.h.steady(q.bench.x, q.bench.y, ready ? 180 : 110, ready ? 0.55 + 0.25 * pulse : 0.35, 0xffb050);
    }
    // valves: spin with the turn, a ring shows how far
    q.valves.forEach((v, i) => {
      const img = this.valves[i];
      img.setRotation(q.kind === 'lasttrain' ? v.turn * (Math.PI / 2) : v.turn * Math.PI * 2.5); // a lever is thrown, a valve spun
      if (q.step !== 'valves') return;
      const done = v.turn >= 1;
      this.h.steady(v.x, v.y, 120, done ? 0.7 : 0.45 + 0.2 * pulse, done ? 0x7dffa0 : 0xff6a4a);
      g.lineStyle(5, 0x000000, 0.45).strokeCircle(v.x, v.y, 40);
      g.lineStyle(4, done ? 0x7dffa0 : 0xffc46a, 0.95);
      g.beginPath();
      g.arc(v.x, v.y, 40, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * v.turn, false);
      g.strokePath();
    });
    const vdone = q.valves.filter((v) => v.turn >= 1).length;
    if (vdone > this.prevValves) this.h.sfx('steam_1', 0.8, 0.8, q.valves[0]);
    this.prevValves = vdone;
    // the transmitter: in the vault from the moment you reach it
    // the transmitter appears when you reach it; the rescue car is on its siding all along
    const txOn = q.kind === 'lasttrain' || ['defend', 'boss', 'evac', 'done'].includes(q.step);
    this.tx?.setVisible(txOn);
    if (txOn) {
      const blink = Math.sin(t * BLINK_SLOW) > 0;
      this.h.steady(q.tx.x, q.tx.y, 200, 0.55, blink ? 0x7dffa0 : 0x3a8a5a);
      if (q.step === 'defend' && s.objective) {
        const f = s.objective.hp / s.objective.maxHp;
        g.fillStyle(0x1a0505, 0.85).fillRect(q.tx.x - 40, q.tx.y - 52, 80, 6);
        g.fillStyle(f < 0.3 ? 0xff4a3a : 0x7dffa0, 1).fillRect(q.tx.x - 40, q.tx.y - 52, 80 * f, 6);
        g.lineStyle(4, 0x9fe8ff, 0.9);
        g.beginPath();
        g.arc(q.tx.x, q.tx.y, 58, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (q.hold / TX_HOLD), false);
        g.strokePath();
      }
    }
    if (q.step !== this.prevStep && this.prevStep) this.h.sfx('mk_sting', 0.5, q.step === 'done' ? 1.2 : 0.9);
    this.prevStep = q.step;
    // tracker + objective marker
    this.line.setText(questLine(s)).setVisible(q.step !== 'done');
    const target = q.step === 'done' ? null : questTarget(s, me.pos);
    if (target) this.marker(target.x, target.y, t);
  }

  /** A diamond over the objective; when it's off-screen, an arrow on the screen edge toward it. */
  private marker(x: number, y: number, t: number): void {
    const v = this.h.view();
    const bob = 4 * Math.sin(t * 3);
    if (v.contains(x, y)) {
      const g = this.g;
      g.fillStyle(0x9fe8ff, 0.9);
      g.fillTriangle(x, y - 34 + bob, x - 7, y - 46 + bob, x + 7, y - 46 + bob);
      return;
    }
    const sc = this.h.toScreen(x, y);
    const { w, h } = this.h.screen();
    const cx = w / 2;
    const cy = h / 2;
    const a = Math.atan2(sc.y - cy, sc.x - cx);
    const k = Math.min((w / 2 - 34) / Math.abs(Math.cos(a) || 1e-6), (h / 2 - 34) / Math.abs(Math.sin(a) || 1e-6));
    const ax = cx + Math.cos(a) * k;
    const ay = cy + Math.sin(a) * k;
    const u = this.ui;
    u.fillStyle(0x9fe8ff, 0.85);
    const p = (d: number, s: number) => ({ x: ax + Math.cos(a + s) * d, y: ay + Math.sin(a + s) * d });
    const tip = p(14, 0);
    const l = p(10, 2.4);
    const r = p(10, -2.4);
    u.fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
  }

  private syncTurrets(s: GameState): void {
    const seen = new Set<number>();
    for (const d of s.deployables) {
      if (d.kind !== 'turret') continue;
      seen.add(d.id);
      let img = this.turrets.get(d.id);
      if (!img) {
        img = fit(this.h.scene.add.image(d.x, d.y, 'q_turret').setDepth(this.h.depthFloor + 0.62), 52);
        this.turrets.set(d.id, img);
        this.h.sfx('rifle_in', 0.6, 0.8, d);
      }
      img.setPosition(d.x, d.y).setRotation(d.aim ?? 0);
      const left = Math.max(0, (d.ttl ?? 0) / TURRET_TIME);
      this.g.lineStyle(3, 0x000000, 0.4).strokeCircle(d.x, d.y, 30);
      this.g.lineStyle(2, left < 0.2 ? 0xff6a4a : 0xffc46a, 0.85);
      this.g.beginPath();
      this.g.arc(d.x, d.y, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left, false);
      this.g.strokePath();
      this.h.steady(d.x, d.y, 90, 0.4, 0xffc46a);
    }
    for (const [id, img] of this.turrets) if (!seen.has(id)) (img.destroy(), this.turrets.delete(id));
  }
}
