import { describe, it, expect } from 'vitest';
import { inRect, sizedRect, uiClaims, type UiFlags } from '../../src/game/uihit';

const idle: UiFlags = { gameOver: false, draftOpen: false, paused: false, shopOpen: false };
const shop = { x0: 320, y0: 262, x1: 640, y1: 530 };
const P = (x: number, y: number) => ({ x, y });

describe('uiClaims — who owns a pointer-down', () => {
  it('in normal play an empty spot belongs to the sticks', () => {
    expect(uiClaims(idle, P(700, 300), P(700, 300), shop, [])).toBe(false);
  });

  it('a tap on the open shop panel is UI (no aim stick → no firing while buying)', () => {
    expect(uiClaims({ ...idle, shopOpen: true }, P(480, 300), P(586, 300), shop, [])).toBe(true);
  });

  it('the shop rect is ignored while the shop is closed (mid-wave)', () => {
    expect(uiClaims(idle, P(480, 300), P(586, 300), shop, [])).toBe(false);
  });

  it('outside the shop panel the sticks still work during the intermission', () => {
    expect(uiClaims({ ...idle, shopOpen: true }, P(800, 300), P(906, 300), shop, [])).toBe(false);
  });

  it('modal states (perk draft, pause, game over) claim every touch', () => {
    for (const k of ['draftOpen', 'paused', 'gameOver'] as const) {
      expect(uiClaims({ ...idle, [k]: true }, P(10, 10), P(10, 10), null, [])).toBe(true);
    }
  });

  it('HUD tap buttons are tested in SCREEN coords', () => {
    const pause = { x0: 1100, y0: 10, x1: 1150, y1: 50 };
    expect(uiClaims(idle, P(0, 0), P(1120, 30), null, [pause])).toBe(true);
    expect(uiClaims(idle, P(1120, 30), P(0, 0), null, [pause])).toBe(false);
  });
});

describe('inRect', () => {
  it('is inclusive on edges and honours padding', () => {
    const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(inRect(10, 10, r)).toBe(true);
    expect(inRect(12, 5, r)).toBe(false);
    expect(inRect(12, 5, r, 3)).toBe(true);
  });
});

describe('sizedRect', () => {
  it('gives a graphics-only glass button its full hit box (it used to be 0×0)', () => {
    const r = sizedRect({ x: 921, y: 34, width: 44, height: 44, scaleX: 1, scaleY: 1 });
    expect(r).toEqual({ x0: 899, y0: 12, x1: 943, y1: 56 });
    expect(inRect(921, 34, r!)).toBe(true);
  });
  it('follows the squash tween scale', () => {
    const r = sizedRect({ x: 0, y: 0, width: 100, height: 40, scaleX: 0.9, scaleY: 0.9 });
    expect(r!.x1 - r!.x0).toBeCloseTo(90, 5);
  });
  it('returns null for an unsized container (caller falls back to getBounds)', () => {
    expect(sizedRect({ x: 0, y: 0, width: 0, height: 0, scaleX: 1, scaleY: 1 })).toBeNull();
  });
});
