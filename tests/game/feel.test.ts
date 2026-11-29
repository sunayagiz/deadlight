import { describe, it, expect } from 'vitest';
import { REVERB, ROOM_REVERB, ROOM_SURFACE, impulse, lowHpMuffle, muffleCutoff, nextVariant, spatialMix } from '../../src/game/audiomix';
import { ROOMS } from '../../src/game/decor';
import { CHAIN_WINDOW, KillChain, chainLabel, chainTier, runAwards, soloSummary } from '../../src/game/moments';
import { ZOMBIE_VOICE, footfall, reverbAt, roomAt, surfaceAt } from '../../src/game/soundscape';
import { newStats } from '../../src/sim/props';

describe('spatial mix (#33)', () => {
  it('is full and centred close by, silent past its range', () => {
    const m = spatialMix(0, 50, false);
    expect(m.gain).toBe(1);
    expect(Math.abs(m.pan)).toBeLessThan(0.5);
    expect(spatialMix(2000, 0, false).gain).toBe(0);
  });

  it('pans toward the side the sound is on', () => {
    expect(spatialMix(-500, 0, false).pan).toBeLessThan(-0.6);
    expect(spatialMix(500, 0, false).pan).toBeGreaterThan(0.6);
  });

  it('falls off and dulls with distance; a wall muffles hard', () => {
    const near = spatialMix(300, 0, false);
    const far = spatialMix(900, 0, false);
    expect(far.gain).toBeLessThan(near.gain);
    expect(far.cutoff).toBeLessThan(near.cutoff);
    const behind = spatialMix(300, 0, true);
    expect(behind.gain).toBeLessThan(near.gain);
    expect(behind.cutoff).toBeLessThanOrEqual(820);
  });

  it('low HP muffles, full HP does not', () => {
    expect(lowHpMuffle(100)).toBe(0);
    expect(lowHpMuffle(50)).toBe(0);
    expect(lowHpMuffle(10)).toBeGreaterThan(lowHpMuffle(30));
    expect(muffleCutoff(0)).toBe(20000);
    expect(muffleCutoff(1)).toBeLessThan(600);
  });
});

describe('room acoustics (#33)', () => {
  it('every room has a reverb and a floor surface', () => {
    for (const r of ROOMS) {
      expect(ROOM_REVERB[r.name], r.name).toBeDefined();
      expect(ROOM_SURFACE[r.name], r.name).toBeDefined();
    }
  });

  it('the cave and generator rooms win over the sewer tunnel they cut into', () => {
    const cave = ROOMS.find((r) => r.name === 'cave')!;
    expect(roomAt(cave.x + 30, cave.y + 10)?.name).toBe('cave');
    expect(reverbAt(cave.x + 30, cave.y + 10)).toBe('cave');
    const sewer = ROOMS.find((r) => r.name === 'sewer')!;
    expect(surfaceAt(sewer.x + sewer.w / 2, sewer.y + 60)).toBe('water');
    expect(reverbAt(-100, -100)).toBe('small'); // a corridor
  });

  it('impulse responses are finite, decaying, and longer for bigger rooms', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const [l, r] = impulse(REVERB.tunnel, 22050, rand);
    expect(l.length).toBe(r.length);
    expect(l.every(Number.isFinite)).toBe(true);
    const energy = (a: Float32Array, i0: number, i1: number) => a.slice(i0, i1).reduce((s, v) => s + v * v, 0);
    expect(energy(l, 0, 4000)).toBeGreaterThan(energy(l, l.length - 4000, l.length));
    expect(impulse(REVERB.tunnel, 22050, rand)[0].length).toBeGreaterThan(impulse(REVERB.small, 22050, rand)[0].length);
  });
});

describe('footsteps + voices (#33)', () => {
  it('a stride phase crossing 0 or 0.5 is a footfall', () => {
    expect(footfall(0.45, 0.55)).toBe(true);
    expect(footfall(0.95, 0.05)).toBe(true);
    expect(footfall(0.1, 0.3)).toBe(false);
    expect(footfall(0.3, 0.3)).toBe(false);
  });

  it('never picks the same footstep variant twice in a row', () => {
    let prev = -1;
    for (let i = 0; i < 200; i++) {
      const k = nextVariant(prev, 4, Math.random());
      expect(k).not.toBe(prev);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(4);
      prev = k;
    }
  });

  it('every zombie type has its own voice', () => {
    const sets = Object.values(ZOMBIE_VOICE).map((v) => v.idle.join(','));
    expect(Object.keys(ZOMBIE_VOICE)).toHaveLength(13); // #35: + butcher, broodmother, warden
    expect(new Set(sets).size).toBeGreaterThanOrEqual(11); // (boomer + bloater, brute + butcher share a family at different pitch)
  });
});

describe('moments (#33)', () => {
  it('kill chains build inside the window and reset after it', () => {
    const c = new KillChain();
    expect(c.add(1, 0)).toBe(1);
    expect(c.add(1, 0.5)).toBe(2);
    expect(c.add(2, 0.9)).toBe(4);
    expect(c.add(1, 0.9 + CHAIN_WINDOW + 0.01)).toBe(1);
    expect(c.best).toBe(4);
  });

  it('labels and tiers climb with the chain', () => {
    expect(chainLabel(1)).toBeNull();
    expect(chainLabel(2)).toBe('DOUBLE KILL');
    expect(chainLabel(3)).toBe('TRIPLE KILL');
    expect(chainLabel(9)).toBe('MASSACRE');
    for (let n = 2; n < 20; n++) expect(chainTier(n + 1)).toBeGreaterThanOrEqual(chainTier(n));
  });

  it('awards go to whoever led each category; empty categories are skipped', () => {
    const a = newStats();
    const b = newStats();
    a.kills = 40;
    b.kills = 41;
    a.crits = 9;
    b.revives = 3;
    const awards = runAwards([a, b]);
    expect(awards.find((x) => x.title === 'BUTCHER')?.slot).toBe(1);
    expect(awards.find((x) => x.title === 'SHARPSHOOTER')?.slot).toBe(0);
    expect(awards.find((x) => x.title === 'MEDIC')?.slot).toBe(1);
    expect(awards.find((x) => x.title === 'DEMOLITION')).toBeUndefined();
    expect(soloSummary(a, 5)).toContain('40 KILLS');
    expect(soloSummary(a, 5)).toContain('BEST CHAIN 5');
  });
});
