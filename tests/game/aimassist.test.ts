import { describe, it, expect } from 'vitest';
import { leadPoint, pickTarget } from '../../src/game/aimassist';

const P = { x: 0, y: 0 };
const opts = { range: 500, cone: 0.26 };

describe('pickTarget — auto (thumb held)', () => {
  it('locks onto the nearest zombie in range', () => {
    const t = pickTarget(P, null, 'auto', [
      { id: 1, x: 300, y: 0 },
      { id: 2, x: 0, y: 120 },
      { id: 3, x: -200, y: -200 },
    ], opts);
    expect(t?.id).toBe(2);
  });

  it('ignores zombies beyond range → null (nothing to shoot)', () => {
    expect(pickTarget(P, null, 'auto', [{ id: 1, x: 900, y: 0 }], opts)).toBeNull();
  });

  it('is sticky: keeps the current target unless another is clearly closer', () => {
    const cands = [
      { id: 1, x: 210, y: 0 }, // current target
      { id: 2, x: 0, y: 200 }, // slightly closer → no switch
    ];
    expect(pickTarget(P, null, 'auto', cands, { ...opts, stickyId: 1 })?.id).toBe(1);
    const muchCloser = [{ id: 1, x: 300, y: 0 }, { id: 2, x: 0, y: 100 }];
    expect(pickTarget(P, null, 'auto', muchCloser, { ...opts, stickyId: 1 })?.id).toBe(2);
  });
});

describe('pickTarget — assist (thumb dragged)', () => {
  it('snaps onto a zombie inside the cone of the aimed direction', () => {
    const t = pickTarget(P, { x: 1, y: 0 }, 'assist', [
      { id: 1, x: 300, y: 40 }, // ~7.6° off → inside a 15° cone
      { id: 2, x: 0, y: 100 }, // 90° off, nearer → ignored
    ], opts);
    expect(t?.id).toBe(1);
  });

  it('returns null when nothing is inside the cone (the player aim wins)', () => {
    expect(pickTarget(P, { x: 1, y: 0 }, 'assist', [{ id: 2, x: 0, y: 100 }], opts)).toBeNull();
  });

  it('prefers the zombie closest to the aim line', () => {
    const t = pickTarget(P, { x: 1, y: 0 }, 'assist', [
      { id: 1, x: 200, y: 45 }, // ~12.7°
      { id: 2, x: 400, y: 10 }, // ~1.4°, farther
    ], opts);
    expect(t?.id).toBe(2);
  });
});

describe('#55 leadPoint (aim where a moving target will be)', () => {
  /** Closest the round gets to the target when both fly straight lines (sim units). */
  const miss = (from: { x: number; y: number }, at: { x: number; y: number }, vel: { x: number; y: number }, speed: number, aim: { x: number; y: number }) => {
    const a = Math.atan2(aim.y - from.y, aim.x - from.x);
    let best = Infinity;
    for (let t = 0; t < 1.5; t += 1 / 600) {
      const bx = from.x + Math.cos(a) * speed * t;
      const by = from.y + Math.sin(a) * speed * t;
      best = Math.min(best, Math.hypot(bx - (at.x + vel.x * t), by - (at.y + vel.y * t)));
    }
    return best;
  };

  it('a round aimed at the lead meets a runner crossing at range; aimed at it, it misses', () => {
    const from = { x: 0, y: 0 };
    const at = { x: 420, y: 0 };
    const vel = { x: 0, y: 130 }; // runner speed, straight across
    expect(miss(from, at, vel, 900, at)).toBeGreaterThan(10); // aimed at it: behind a runner (r 10)
    expect(miss(from, at, vel, 900, leadPoint(from, at, vel, 900))).toBeLessThan(1);
  });

  it('no lead for a still target or a head-on one', () => {
    expect(leadPoint({ x: 0, y: 0 }, { x: 300, y: 40 }, { x: 0, y: 0 }, 900)).toEqual({ x: 300, y: 40 });
    const p = leadPoint({ x: 0, y: 0 }, { x: 300, y: 0 }, { x: -55, y: 0 }, 900);
    expect(p.y).toBe(0);
    expect(p.x).toBeLessThan(300);
  });

  it('the lead is capped (a long, fast guess is not worth it)', () => {
    const p = leadPoint({ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 0, y: 178 }, 620);
    expect(p.y).toBeLessThanOrEqual(178 * 0.6 + 1e-9);
  });
});
