import { describe, expect, it } from 'vitest';
import { roomId, successor } from '../../src/net/net';

describe('host migration (#45)', () => {
  it('a room keeps its code; each hand-over adds an epoch', () => {
    expect(roomId('ABCD')).toBe('deadlight-og-ABCD');
    expect(roomId('ABCD', 0)).toBe('deadlight-og-ABCD');
    expect(roomId('ABCD', 2)).toBe('deadlight-og-ABCD-2');
  });

  it('every guest picks the same successor: the lowest connected slot that is not the host', () => {
    const up = { away: false };
    const away = { away: true };
    expect(successor([up, up, up], 0)).toBe(1);
    expect(successor([up, away, up], 0)).toBe(2); // a dropped guest is skipped
    expect(successor([away, up, up], 1)).toBe(2); // a host that took over (slot 1) drops: the old host is still away
    expect(successor([up, up, up], 1)).toBe(0); // …or back: it is next in line
    expect(successor([up, away, away], 0)).toBe(-1); // nobody left to carry on
    expect(successor([up, up, up], 0, ['h', null, 'c'])).toBe(2); // a gap slot nobody ever held
  });
});
