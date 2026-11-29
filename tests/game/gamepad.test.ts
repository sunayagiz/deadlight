import { describe, expect, it } from 'vitest';
import { AIM_DEAD, MOVE_DEAD, PAD_BUTTONS, deadzone, readPad, type PadButton, type PadLike } from '../../src/game/gamepad';

const pad = (axes: number[], pressed: PadButton[] = [], triggers: Partial<Record<'lt' | 'rt', number>> = {}): PadLike => ({
  axes,
  buttons: PAD_BUTTONS.map((b) => {
    const v = b === 'lt' || b === 'rt' ? triggers[b] ?? (pressed.includes(b) ? 1 : 0) : pressed.includes(b) ? 1 : 0;
    return { pressed: pressed.includes(b), value: v };
  }),
});

describe('gamepad (#35)', () => {
  it('dead zones swallow drift and rescale the rest from zero', () => {
    expect(deadzone(MOVE_DEAD * 0.9, 0, MOVE_DEAD)).toEqual([0, 0]);
    const [x] = deadzone(MOVE_DEAD + 0.01, 0, MOVE_DEAD);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(0.05);
    expect(deadzone(1, 0, MOVE_DEAD)[0]).toBeCloseTo(1, 5);
  });

  it('sticks move, aim and sprint; the triggers fire past a threshold', () => {
    const r = readPad(pad([1, 0, 0, -0.9], [], { rt: 0.6 }), new Set()).state;
    expect(r.moveX).toBeCloseTo(1, 3);
    expect(r.sprint).toBe(true);
    expect(r.aimY).toBeLessThan(-0.5);
    expect(r.fire).toBe(true);
    expect(readPad(pad([0, 0, AIM_DEAD * 0.5, 0], [], { rt: 0.1 }), new Set()).state).toMatchObject({ aimX: 0, fire: false });
  });

  it('reports a button only on the frame it goes down', () => {
    const a = readPad(pad([0, 0, 0, 0], ['a', 'lt']), new Set());
    expect([...a.state.down].sort()).toEqual(['a', 'lt']);
    const b = readPad(pad([0, 0, 0, 0], ['a', 'lt']), a.held);
    expect(b.state.down.size).toBe(0);
    const c = readPad(pad([0, 0, 0, 0], []), b.held);
    const d = readPad(pad([0, 0, 0, 0], ['a']), c.held);
    expect([...d.state.down]).toEqual(['a']);
  });
});
