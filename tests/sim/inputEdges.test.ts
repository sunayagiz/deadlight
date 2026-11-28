import { describe, it, expect } from 'vitest';
import { clearEdges, hasEdges, mergeEdges } from '../../src/sim/inputEdges';
import { emptyInput } from '../../src/sim/state';

describe('input edges', () => {
  it('carries an unconsumed one-shot into the next frame input', () => {
    const older = { ...emptyInput(), dash: true, buy: 2, reload: true, ping: { x: 1, y: 2 } };
    const next = mergeEdges({ ...emptyInput(), moveX: 1 }, older);
    expect(next).toMatchObject({ dash: true, buy: 2, reload: true, moveX: 1, ping: { x: 1, y: 2 } });
  });

  it('fresher values win over carried ones', () => {
    const next = mergeEdges({ ...emptyInput(), weaponSlot: 1 }, { ...emptyInput(), weaponSlot: 0 });
    expect(next.weaponSlot).toBe(1);
  });

  it('clearing strips only the one-shots (move / aim / fire stay)', () => {
    const i = { ...emptyInput(), moveX: 1, fire: true, aimWorldX: 50, dash: true, use: true, buy: 3, place: { x: 0, y: 0, kind: 'barricade' as const } };
    expect(hasEdges(i)).toBe(true);
    clearEdges(i);
    expect(hasEdges(i)).toBe(false);
    expect(i).toMatchObject({ moveX: 1, fire: true, aimWorldX: 50 });
  });

  it('a merge with nothing to carry is a no-op', () => {
    const i = emptyInput();
    expect(mergeEdges(i, null)).toBe(i);
    expect(hasEdges(i)).toBe(false);
  });
});
