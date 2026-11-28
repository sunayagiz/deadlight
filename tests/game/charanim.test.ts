import { describe, it, expect } from 'vitest';
import { CHAR_ART, charFrameSize, frameAt, seedPhase, stepPhase } from '../../src/game/charanim';

const art = { frame: 128, frames: 16, cols: 4, loopSec: 1, lat: 0.5, len: 0.8, hand: null, deadW: 100, deadH: 60, attack: null, death: null };

describe('charFrameSize', () => {
  it('sizes the frame so the body width is k × radius', () => {
    // default rule: body width (0.5 of the frame) = 3.2 × radius
    expect(charFrameSize('shambler', 10, art) * art.lat).toBeCloseTo(32, 5);
  });
  it('sizes the hound by its length instead', () => {
    expect(charFrameSize('hound', 12, art) * art.len).toBeCloseTo(5.9 * 12, 5);
  });
  it('falls back to the legacy size when a type has no sheet', () => {
    expect(charFrameSize('nope', 10, undefined)).toBe(47);
  });
  it('ships a sheet for every character the game draws', () => {
    for (const k of ['player', 'shambler', 'runner', 'brute', 'bloater', 'screamer', 'hound', 'spitter', 'boomer', 'stalker', 'armored']) {
      expect(CHAR_ART[k], k).toBeDefined();
      expect(CHAR_ART[k].frames).toBe(16);
    }
  });
});

describe('stepPhase / frameAt', () => {
  it('plays at the natural rate at base speed and wraps', () => {
    expect(stepPhase(0.9, 1, 1, 0.25)).toBeCloseTo(0.15, 5);
  });
  it('holds the pose when standing still', () => {
    expect(stepPhase(0.42, 0, 1, 0.5)).toBe(0.42);
  });
  it('strides faster when moving faster (capped)', () => {
    expect(stepPhase(0, 2, 1, 0.1)).toBeCloseTo(0.2, 5);
    expect(stepPhase(0, 99, 1, 0.1)).toBeCloseTo(0.25, 5);
  });
  it('maps a phase to a valid frame', () => {
    expect(frameAt(0, 16)).toBe(0);
    expect(frameAt(0.999, 16)).toBe(15);
    expect(frameAt(1, 16)).toBe(15);
  });
  it('seeds different entities at different phases in [0,1)', () => {
    const a = seedPhase(1);
    const b = seedPhase(2);
    expect(a).not.toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });
});
