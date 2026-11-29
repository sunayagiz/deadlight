import { addPing } from './ping';
import type { GameState, PlayerInput } from './types';

/**
 * #35 quick chat: eight canned lines a survivor can call out (touch: hold PING → wheel;
 * keys: hold C). Host-authoritative like pings: a rolling log the render turns into a
 * speech bubble + the speaker's voice line. "OVER HERE" also drops a GO ping on you.
 */
export const QUICK_CHAT = ['HELP!', 'OVER HERE!', 'NEED AMMO!', 'REVIVE ME!', 'WAIT UP!', 'GO GO GO!', 'THANKS!', 'NICE SHOT!'] as const;
/** Voice-line key per phrase (public/assets/audio/vo_<a|b>_<key>.wav). */
export const CHAT_VOICE = ['q_help', 'q_here', 'q_ammo', 'q_revive', 'q_wait', 'q_go', 'q_thanks', 'q_nice'] as const;
export const CHAT_CD = 1.2; // s between one survivor's lines (no spamming)
export const CHAT_LOG = 8;

export function updateChat(state: GameState, inputs: PlayerInput[], dt: number): void {
  state.players.forEach((p, i) => {
    p.chatCd = Math.max(0, (p.chatCd ?? 0) - dt);
    const m = inputs[i]?.chat ?? -1;
    if (m < 0 || m >= QUICK_CHAT.length || !p.alive || p.away || (p.chatCd ?? 0) > 0) return;
    p.chatCd = CHAT_CD;
    state.chats.push({ id: state.nextChatId++, slot: i, msg: m });
    if (state.chats.length > CHAT_LOG) state.chats.splice(0, state.chats.length - CHAT_LOG);
    if (m === 1) addPing(state, i, p.pos.x, p.pos.y, 'go');
  });
}
