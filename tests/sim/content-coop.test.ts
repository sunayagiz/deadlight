import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/config';
import { CHAT_CD, QUICK_CHAT, updateChat } from '../../src/sim/chat';
import { spawnEnemy, updateEnemies } from '../../src/sim/enemies';
import { createGameState, emptyInput } from '../../src/sim/state';
import { stepSim } from '../../src/sim/step';
import { clearEdges, hasEdges, mergeEdges } from '../../src/sim/inputEdges';
import { applySnapshot, snapshot } from '../../src/net/protocol';
import { joinCodeFrom } from '../../src/platform/deeplink';
import { wheelPick } from '../../src/game/chatwheel';
import { isUp } from '../../src/sim/types';

const room = (n = 2) => createGameState([], [{ x: 0, y: 0 }], [], { x: 500, y: 500 }, { width: 3000, height: 3000 }, n);
const say = (m: number) => ({ ...emptyInput(), chat: m });

describe('quick chat (#35)', () => {
  it('logs a line, rate-limits the speaker, and OVER HERE drops a ping on them', () => {
    const s = room();
    updateChat(s, [emptyInput(), say(1)], SIM_DT);
    expect(s.chats).toHaveLength(1);
    expect(s.chats[0]).toMatchObject({ slot: 1, msg: 1 });
    expect(s.pings.some((p) => p.owner === 1 && p.kind === 'go')).toBe(true);
    updateChat(s, [emptyInput(), say(0)], SIM_DT); // still on cooldown
    expect(s.chats).toHaveLength(1);
    for (let t = 0; t < CHAT_CD; t += SIM_DT) updateChat(s, [emptyInput(), emptyInput()], SIM_DT);
    updateChat(s, [emptyInput(), say(QUICK_CHAT.length - 1)], SIM_DT);
    expect(s.chats).toHaveLength(2);
  });

  it('is a one-shot input edge and travels in the snapshot', () => {
    const a = mergeEdges(emptyInput(), say(3));
    expect(a.chat).toBe(3);
    expect(hasEdges(a)).toBe(true);
    clearEdges(a);
    expect(a.chat).toBe(-1);
    const s = room();
    updateChat(s, [say(5), emptyInput()], SIM_DT);
    const g = room();
    applySnapshot(g, JSON.parse(JSON.stringify(snapshot(s))));
    expect(g.chats[0].msg).toBe(5);
  });
});

describe('a dropped survivor (#35)', () => {
  it('is out of the fight: not up, not chased, and alone they cannot keep the run going', () => {
    const s = room();
    const [host, guest] = s.players;
    guest.away = true;
    guest.pos = { x: 900, y: 500 };
    expect(isUp(guest)).toBe(false);
    const z = spawnEnemy(s, 'shambler', { x: 950, y: 500 }); // right next to the away guest
    for (let i = 0; i < 30; i++) updateEnemies(s.enemies, s.players, [], SIM_DT);
    expect(z.pos.x).toBeLessThan(950); // walked off toward the host instead
    host.alive = false;
    stepSim(s, [emptyInput(), emptyInput()], SIM_DT);
    expect(s.gameOver).toBe(true);
  });

  it('does not move or act while away', () => {
    const s = room();
    const g = s.players[1];
    g.away = true;
    const x0 = g.pos.x;
    stepSim(s, [emptyInput(), { ...emptyInput(), moveX: 1, fire: true }], SIM_DT);
    expect(g.pos.x).toBe(x0);
    expect(s.bullets).toHaveLength(0);
  });
});

describe('invites + the chat wheel (#35)', () => {
  it('reads the room code from an app link', () => {
    expect(joinCodeFrom('deadlight://join?code=ab3k')).toBe('AB3K');
    expect(joinCodeFrom('deadlight://join/QW2E')).toBe('QW2E');
    expect(joinCodeFrom('https://example.com/?join=ABCD')).toBeNull();
    expect(joinCodeFrom(undefined)).toBeNull();
  });

  it('a drag picks the line it points at; a tiny drag picks nothing', () => {
    expect(wheelPick(0, -80)).toBe(0); // up
    expect(wheelPick(80, 0)).toBe(2); // right
    expect(wheelPick(0, 80)).toBe(4); // down
    expect(wheelPick(-80, 0)).toBe(6); // left
    expect(wheelPick(3, 4)).toBe(-1);
  });
});
