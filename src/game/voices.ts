import Phaser from 'phaser';
import { DISPLAY } from './fonts';
import { CHAT_VOICE, QUICK_CHAT } from '../sim/chat';
import { REVIVE_RADIUS } from '../config';
import { isUp, type GameState } from '../sim/types';

/**
 * #35 survivor voices + quick chat. Every survivor has a voice (slots alternate the two
 * generated voices); events in the state make them speak — frag out, I'm down, I got you,
 * big one incoming, wave down … — and quick-chat lines pop a speech bubble over the
 * speaker. Teammates are heard where they stand. Cooldowns keep it from turning chatty.
 */
export interface VoiceHost {
  scene: Phaser.Scene;
  depth: number; // world depth above the darkness (bubbles must read in the dark)
  play(key: string, vol: number, at?: { x: number; y: number }): void;
  caption(text: string): void;
  enabled(): boolean;
  localIndex(): number;
}

/** Line → its takes (vo_<voice>_<take>.wav). */
const TAKES: Record<string, string[]> = {
  reload: ['reload_1', 'reload_2'],
  down: ['down_1', 'down_2'],
  boss: ['boss_1', 'boss_2'],
  clear: ['clear_1', 'clear_2'],
};

export const VOICE_KEYS: string[] = (() => {
  const lines = ['reload_1', 'reload_2', 'frag', 'molotov', 'lure', 'down_1', 'down_2', 'revived', 'reviving', 'boss_1', 'boss_2', 'multi', 'lowhp', 'clear_1', 'clear_2', 'power', 'perk', 'noammo', 'blackout', 'fog', 'rush', ...CHAT_VOICE];
  return ['a', 'b'].flatMap((v) => lines.map((l) => `vo_${v}_${l}`));
})();

/** Slot → voice: the two voices alternate around the squad. */
export const voiceOf = (slot: number): 'a' | 'b' => (slot % 2 === 0 ? 'a' : 'b');

interface Prev {
  downed: boolean;
  reloadW: string;
  drinks: number;
  hpLow: boolean;
  reserve: number;
}

export class VoiceDirector {
  private cd = new Map<number, number>();
  private globalCd = 0;
  private prev = new Map<number, Prev>();
  private lastThrown = 0;
  private lastChat = 0;
  private reviverSpoke = new Set<number>();
  private bubbles: { t: Phaser.GameObjects.Text; slot: number; life: number }[] = [];
  private prevBosses = 0;
  private prevPhase = '';
  private prevPower = false;
  private prevSpecial: string | null = null;
  private lowHpCd = 0;
  private pending: { at: number; slot: number; line: string }[] = [];
  private clock = 0;

  constructor(private h: VoiceHost) {}

  /** Speak `line` as survivor `slot` (skipped while they / the room are still talking, unless forced). */
  say(s: GameState, slot: number, line: string, force = false): void {
    if (!this.h.enabled()) return;
    const p = s.players[slot];
    if (!p) return;
    if (!force && ((this.cd.get(slot) ?? 0) > this.clock || this.globalCd > this.clock)) return;
    const takes = TAKES[line] ?? [line];
    const take = takes[Math.floor(Math.random() * takes.length)];
    const local = slot === this.h.localIndex();
    this.h.play(`vo_${voiceOf(slot)}_${take}`, local ? 0.62 : 0.7, local ? undefined : { x: p.pos.x, y: p.pos.y });
    this.cd.set(slot, this.clock + 2.6);
    this.globalCd = this.clock + 0.7;
  }

  private later(slot: number, line: string, delay: number): void {
    this.pending.push({ at: this.clock + delay, slot, line });
  }

  /** The local player's chain hit `n` kills (GameScene's multi-kill callout). */
  chain(s: GameState, n: number): void {
    if (n >= 5 && Math.random() < 0.6) this.say(s, this.h.localIndex(), 'multi');
  }

  /** Per frame: watch the state for things worth saying + age the speech bubbles. */
  update(s: GameState, dt: number): void {
    this.clock += dt;
    this.lowHpCd = Math.max(0, this.lowHpCd - dt);
    const me = this.h.localIndex();
    for (const q of this.pending.filter((x) => x.at <= this.clock)) this.say(s, q.slot, q.line, true);
    this.pending = this.pending.filter((x) => x.at > this.clock);

    s.players.forEach((p, i) => {
      if (!p.alive || p.away) return;
      const pv = this.prev.get(i);
      const def = p.owned.includes(p.weapon) ? p.weapon : '';
      const reserve = p.ammo[def] ?? Infinity;
      const max = 100;
      const now: Prev = { downed: p.downed, reloadW: p.reloadW, drinks: p.drinks?.length ?? 0, hpLow: p.hp > 0 && p.hp < max * 0.3, reserve };
      if (pv) {
        if (now.downed && !pv.downed) {
          this.say(s, i, 'down', true);
          this.reviverSpoke.delete(i);
        } else if (!now.downed && pv.downed) this.say(s, i, 'revived', true);
        else if (now.reloadW && !pv.reloadW && Math.random() < 0.3) this.say(s, i, 'reload');
        if (i === me) {
          if (now.drinks > pv.drinks && Math.random() < 0.7) this.later(i, 'perk', 1.4);
          if (now.hpLow && !pv.hpLow && this.lowHpCd <= 0) {
            this.say(s, i, 'lowhp');
            this.lowHpCd = 20;
          }
          if (reserve === 0 && pv.reserve > 0) this.say(s, i, 'noammo');
        }
      }
      this.prev.set(i, now);
      // a teammate being picked up: whoever is doing it says so, once per down
      if (p.downed && p.reviveProgress > 0.05 && !this.reviverSpoke.has(i)) {
        const r = s.players.findIndex((q, j) => j !== i && isUp(q) && Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y) <= REVIVE_RADIUS + 4);
        if (r >= 0) {
          this.reviverSpoke.add(i);
          this.say(s, r, 'reviving', true);
        }
      }
    });
    // throws
    for (const th of s.thrown) {
      if (th.id <= this.lastThrown) continue;
      this.lastThrown = th.id;
      if (Math.random() < 0.75) this.say(s, th.owner, th.kind, true);
    }
    // local moments
    const bosses = s.enemies.reduce((n, e) => (e.boss ? n + 1 : n), 0);
    if (bosses > this.prevBosses) this.later(me, 'boss', 3.4); // after the boss card
    this.prevBosses = bosses;
    const phase = s.wave.phase;
    if (this.prevPhase === 'active' && phase === 'intermission' && !s.gameOver && Math.random() < 0.45) this.later(me, 'clear', 1.2);
    this.prevPhase = phase;
    if (s.powerOn && !this.prevPower) this.later(me, 'power', 0.8);
    this.prevPower = s.powerOn;
    if (s.special && s.special !== this.prevSpecial && s.special !== 'dogs') this.later(me, s.special, 2.2);
    this.prevSpecial = s.special;
    // quick chat → bubble + the speaker's voice
    for (const c of s.chats) {
      if (c.id <= this.lastChat) continue;
      this.lastChat = c.id;
      const p = s.players[c.slot];
      if (!p) continue;
      this.say(s, c.slot, CHAT_VOICE[c.msg], true);
      this.bubble(c.slot, QUICK_CHAT[c.msg], p.pos.x, p.pos.y);
      this.h.caption(`[P${c.slot + 1}: ${QUICK_CHAT[c.msg]}]`);
    }
    // bubbles follow their speaker, then fade
    this.bubbles = this.bubbles.filter((b) => {
      b.life -= dt;
      const p = s.players[b.slot];
      if (b.life <= 0 || !p) {
        b.t.destroy();
        return false;
      }
      b.t.setPosition(p.pos.x, p.pos.y - 60).setAlpha(Math.min(1, b.life / 0.4));
      return true;
    });
  }

  private bubble(slot: number, text: string, x: number, y: number): void {
    for (const b of this.bubbles) if (b.slot === slot) b.life = 0;
    const t = this.h.scene.add
      .text(x, y - 60, text, { fontFamily: DISPLAY, fontSize: '13px', color: '#ffffff', fontStyle: 'bold', backgroundColor: '#0a0e14e0' })
      .setOrigin(0.5, 1)
      .setPadding(7, 3, 7, 3)
      .setDepth(this.h.depth);
    this.bubbles.push({ t, slot, life: 2.6 });
  }
}
