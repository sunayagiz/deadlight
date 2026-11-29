import { describe, expect, it } from 'vitest';
import { shotOrigin, shotPoint } from '../../src/game/shot3d';

// #53 rounds on the leaning 3D cast: out of the muzzle, then at gun height
const LIFT = 51;
const BLEND = 140;
const shooter = { x: 100, y: 100 };
const tip = { x: 148, y: 60 }; // the 3D muzzle on screen: ahead of and above the feet

describe('shot3d', () => {
  it('a survivor round starts at the muzzle, with no tracer behind the gun', () => {
    const o = shotOrigin(shooter, LIFT, false, shooter, tip);
    const p = shotPoint(shooter, o, LIFT, BLEND);
    expect(p.x).toBeCloseTo(tip.x);
    expect(p.y).toBeCloseTo(tip.y);
    expect(p.back).toBeCloseTo(0);
  });

  it('it eases onto the gun-height line and then flies on it', () => {
    const o = shotOrigin(shooter, LIFT, false, shooter, tip);
    const line = 100 - LIFT;
    const mid = shotPoint({ x: 170, y: 100 }, o, LIFT, BLEND); // halfway through the ease
    expect(mid.y).toBeGreaterThan(Math.min(line, tip.y));
    expect(mid.y).toBeLessThan(Math.max(line, tip.y));
    expect(mid.x).toBeGreaterThan(170); // still carrying part of the muzzle's lead
    const far = shotPoint({ x: 400, y: 100 }, o, LIFT, BLEND);
    expect(far.x).toBeCloseTo(400);
    expect(far.y).toBeCloseTo(line);
    // a round first seen already out of the barrel (a snapshot) is placed on the same path
    const late = shotOrigin({ x: 130, y: 100 }, LIFT, false, shooter, tip);
    expect(shotPoint({ x: 400, y: 100 }, late, LIFT, BLEND).y).toBeCloseTo(line);
  });

  it('it never runs ahead of its own sim position along the line once blended', () => {
    const o = shotOrigin(shooter, LIFT, false, shooter, tip);
    for (let x = 100 + BLEND; x < 600; x += 50) {
      const p = shotPoint({ x, y: 100 }, o, LIFT, BLEND);
      expect(p.x).toBeCloseTo(x);
      expect(p.y).toBeCloseTo(100 - LIFT);
    }
  });

  it('zombie spit starts on the line (their chests); a turret round rises off the floor', () => {
    const spit = shotOrigin({ x: 0, y: 0 }, LIFT, true, null, null);
    expect(shotPoint({ x: 0, y: 0 }, spit, LIFT, BLEND).y).toBeCloseTo(-LIFT);
    const turret = shotOrigin({ x: 0, y: 0 }, LIFT, false, null, null);
    expect(shotPoint({ x: 0, y: 0 }, turret, LIFT, BLEND).y).toBeCloseTo(0);
    expect(shotPoint({ x: 300, y: 0 }, turret, LIFT, BLEND).y).toBeCloseTo(-LIFT);
  });

  it('flat sprites: no lift, the floor path', () => {
    const o = shotOrigin(shooter, 0, false, shooter, null);
    const p = shotPoint({ x: 180, y: 90 }, o, 0, BLEND);
    expect(p.x).toBeCloseTo(180);
    expect(p.y).toBeCloseTo(90);
  });
});
