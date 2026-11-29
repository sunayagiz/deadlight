import { describe, expect, it } from 'vitest';
import { CHAR3D } from '../../src/game/chars3d.gen';
import { ZOMBIES } from '../../src/sim/enemies';
import { lowerResCap, RES_CAP_KEY } from '../../src/game/res';
import { GAIT } from '../../src/game/chars3d.data';

const GLB = Object.keys(import.meta.glob('../../public/assets/chars3d/*.glb')).map((p) => p.split('/').pop());

describe('#51 the 3D cast', () => {
  it('every character the game spawns has a model with the clips the runtime asks for', () => {
    for (const t of ['player', ...Object.keys(ZOMBIES)]) {
      const m = CHAR3D[t];
      expect(m, t).toBeTruthy();
      expect(m.clips.walk, `${t} walk`).toBeGreaterThan(0);
      expect(m.clips.death, `${t} death`).toBeGreaterThan(0);
      if (t !== 'player') expect(m.clips.attack, `${t} attack`).toBeGreaterThan(0);
      expect(m.tris, t).toBeLessThan(30000); // simplified for real time
      expect(m.bytes, t).toBeLessThan(3_000_000); // light enough to ship
      expect(GLB, `${t}.glb`).toContain(`${t}.glb`);
    }
  });

  it('each signature gait is really one of that model’s clips', () => {
    expect(Object.keys(GAIT).length).toBeGreaterThan(8);
    for (const [type, clip] of Object.entries(GAIT)) expect(CHAR3D[type]?.clips[clip], `${type} → ${clip}`).toBeGreaterThan(0);
  });

  it('a device that cannot hold 48 fps steps its resolution down, never below 1×', () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
    lowerResCap(2);
    expect(store.get(RES_CAP_KEY)).toBe('1.5');
    lowerResCap(1.5);
    expect(store.get(RES_CAP_KEY)).toBe('1');
    lowerResCap(1);
    expect(store.get(RES_CAP_KEY)).toBe('1');
  });
});
