import { describe, it, expect } from 'vitest';
import { BASE_H, BASE_W, anchorOffset, cssInsetsToGame, makeLayout, place, type Anchor } from '../../src/game/layout';

const ALL: Anchor[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

describe('layout: identity at the authored 960×540', () => {
  it('every anchor returns the base position unchanged (desktop stays pixel-identical)', () => {
    const l = makeLayout(BASE_W, BASE_H);
    for (const a of ALL) {
      expect(place(l, a, 123, 456)).toEqual({ x: 123, y: 456 });
    }
  });
});

describe('layout: wide phone (EXPAND grows width)', () => {
  // iPhone 17/18 Pro Max landscape: 956×440 CSS → 1173×540 game units
  const l = makeLayout(1173, 540);
  it('left anchors stay put, right anchors shift by the extra width, centre by half', () => {
    expect(place(l, 'tl', 16, 16)).toEqual({ x: 16, y: 16 });
    expect(place(l, 'tr', 744, 14)).toEqual({ x: 744 + 213, y: 14 });
    expect(place(l, 'mc', 480, 270)).toEqual({ x: 480 + 106.5, y: 270 });
    expect(l.cx).toBe(586.5);
  });
  it('a right-anchored element authored flush to the base right edge lands flush to the new right edge', () => {
    // minimap panel authored at x = 960-216 .. 960-8
    expect(place(l, 'tr', 960 - 8, 0).x).toBe(1173 - 8);
  });
});

describe('layout: tall tablet (EXPAND grows height)', () => {
  const l = makeLayout(960, 720);
  it('bottom anchors move down by the extra height, middle by half, top stays', () => {
    expect(place(l, 'bl', 16, 470)).toEqual({ x: 16, y: 650 });
    expect(place(l, 'mc', 480, 270)).toEqual({ x: 480, y: 360 });
    expect(place(l, 'tc', 480, 26)).toEqual({ x: 480, y: 26 });
  });
});

describe('layout: safe-area insets', () => {
  const l = makeLayout(1173, 540, { top: 0, right: 76, bottom: 26, left: 76 });
  it('edge anchors are pushed inside the safe area; centre anchors ignore side insets', () => {
    expect(place(l, 'tl', 16, 16)).toEqual({ x: 92, y: 16 });
    expect(place(l, 'bl', 16, 470)).toEqual({ x: 92, y: 444 });
    expect(place(l, 'br', 928, 470)).toEqual({ x: 928 + 213 - 76, y: 444 });
    expect(anchorOffset(l, 'mc')).toEqual({ dx: 106.5, dy: 0 });
  });
  it('bottom-centre respects the home-indicator inset', () => {
    expect(place(l, 'bc', 480, 524).y).toBe(498);
  });
});

describe('cssInsetsToGame', () => {
  it('scales CSS px to game units by the canvas width ratio', () => {
    // 956 CSS px wide canvas showing 1173 game units → k ≈ 1.227
    expect(cssInsetsToGame({ top: 0, right: 62, bottom: 21, left: 62 }, 956, 1173)).toEqual({ top: 0, right: 76, bottom: 26, left: 76 });
  });
  it('is safe on bad input (zero width / NaN) and never negative', () => {
    expect(cssInsetsToGame({ top: 5, right: 5, bottom: 5, left: 5 }, 0, 960)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(cssInsetsToGame({ top: NaN, right: -4, bottom: 3, left: 0 }, 960, 960)).toEqual({ top: 0, right: 0, bottom: 3, left: 0 });
  });
});
