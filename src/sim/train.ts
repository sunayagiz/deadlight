import { TRAIN_BOSS_DMG, TRAIN_EVERY, TRAIN_FIRST, TRAIN_FROM_WAVE, TRAIN_LEN, TRAIN_SPEED, TRAIN_WARN } from '../config';
import { hurtPlayer, isHittable } from './combat';
import { setNotice } from './cod';
import { ZOMBIES } from './enemies';
import type { GameState, TrackDef, TrainState } from './types';

/**
 * #45 BLACKWATER METRO's live line: from wave 3 a train comes through every
 * TRAIN_EVERY seconds. A TRAIN_WARN-second warning (horn, headlight in the tunnel,
 * signal lamps), then two cars at TRAIN_SPEED from one tunnel mouth to the other.
 * Whatever is on the line when it passes is gone: zombies die, bosses take a heavy
 * hit, a survivor goes down, placed defences are wrecked. Luring the horde onto the
 * tracks is the point. Host-authoritative plain data (travels in snapshots as `tr`).
 */
export function updateTrain(state: GameState, dt: number): void {
  const tk = state.track;
  if (!tk || state.gameOver) return;
  if (!state.train) {
    if (state.wave.index < TRAIN_FROM_WAVE) return;
    state.train = { phase: 'idle', t: TRAIN_FIRST, x: 0, dir: 1, n: 0, hit: [], hitP: [] };
  }
  const tr = state.train;
  if (tr.phase === 'idle') {
    tr.t -= dt;
    if (tr.t <= 0) {
      tr.phase = 'warn';
      tr.t = TRAIN_WARN;
      tr.dir = tr.n % 2 === 0 ? 1 : -1;
      setNotice(state, 'TRAIN INBOUND — CLEAR THE NORTH LINE');
    }
    return;
  }
  if (tr.phase === 'warn') {
    tr.t -= dt;
    if (tr.t <= 0) {
      tr.phase = 'pass';
      tr.x = tr.dir > 0 ? tk.x0 : tk.x1;
      tr.hit = [];
      tr.hitP = [];
    }
    return;
  }
  tr.x += tr.dir * TRAIN_SPEED * dt;
  const r = trainRect(tr, tk);
  const on = (x: number, y: number, rad: number): boolean => x + rad > r.x && x - rad < r.x + r.w && y + rad > r.y && y - rad < r.y + r.h;
  for (const e of state.enemies) {
    if (e.hp <= 0 || tr.hit.includes(e.id) || !on(e.pos.x, e.pos.y, ZOMBIES[e.type].radius * 0.6)) continue;
    tr.hit.push(e.id);
    if (ZOMBIES[e.type].boss) e.hp -= (e.maxHp ?? e.hp) * TRAIN_BOSS_DMG;
    else e.hp = 0; // cleared + paid out by combat this same tick
  }
  state.players.forEach((p, i) => {
    if (!isHittable(p) || tr.hitP.includes(i) || !on(p.pos.x, p.pos.y, 8)) return;
    tr.hitP.push(i);
    hurtPlayer(state, p, 99999, 'train');
  });
  state.deployables = state.deployables.filter((d) => !on(d.x, d.y, 10));
  const tail = tr.x - tr.dir * TRAIN_LEN;
  if ((tr.dir > 0 && tail > tk.x1) || (tr.dir < 0 && tail < tk.x0)) {
    tr.phase = 'idle';
    tr.t = TRAIN_EVERY;
    tr.n += 1;
    tr.hit = [];
    tr.hitP = [];
  }
}

/** The two cars' footprint right now (front at `x`, the rest behind it). */
export function trainRect(tr: TrainState, tk: TrackDef): { x: number; y: number; w: number; h: number } {
  return { x: tr.dir > 0 ? tr.x - TRAIN_LEN : tr.x, y: tk.y0, w: TRAIN_LEN, h: tk.y1 - tk.y0 };
}
