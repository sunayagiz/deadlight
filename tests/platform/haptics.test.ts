import { describe, it, expect } from 'vitest';
import { HapticGate, haptic, hapticsAvailable } from '../../src/platform/haptics';

describe('haptics on the web', () => {
  it('is unavailable and a silent no-op outside the native shell (desktop unaffected)', () => {
    expect(hapticsAvailable()).toBe(false);
    expect(() => haptic('heavy')).not.toThrow();
  });
});

describe('HapticGate rate limiting', () => {
  it('throttles rapid repeats of the same kind (a minigun cannot buzz every bullet)', () => {
    const g = new HapticGate();
    expect(g.allow('tick', 0)).toBe(true);
    expect(g.allow('tick', 30)).toBe(false);
    expect(g.allow('tick', 95)).toBe(true);
  });

  it('a weak buzz right after a strong one is swallowed, then allowed again', () => {
    const g = new HapticGate();
    expect(g.allow('heavy', 1000)).toBe(true);
    expect(g.allow('light', 1020)).toBe(false);
    expect(g.allow('light', 1100)).toBe(true);
  });

  it('a stronger buzz is never blocked by a weaker one', () => {
    const g = new HapticGate();
    expect(g.allow('light', 0)).toBe(true);
    expect(g.allow('heavy', 5)).toBe(true);
  });
});
