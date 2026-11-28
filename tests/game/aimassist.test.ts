import { describe, it, expect } from 'vitest';
import { pickTarget } from '../../src/game/aimassist';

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
