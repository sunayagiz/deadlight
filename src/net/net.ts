import { Peer, type DataConnection } from 'peerjs';
import { MAX_PLAYERS } from '../config';
import { emptyInput } from '../sim/state';
import type { MapId, PlayerInput } from '../sim/types';
import type { NetMsg, Snapshot } from './protocol';
import { mergeEdges } from '../sim/inputEdges';

// Namespace room ids on the public PeerJS broker so they don't collide.
const PREFIX = 'deadlight-og-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// ICE servers. STUN alone works for most home networks, but symmetric NAT /
// CGNAT (common on mobile + some ISPs — the exact risk for a cross-country
// friend) needs a TURN relay to fall back to. We ship public relays so it works
// out of the box; drop your own creds in `window.DEADLIGHT_TURN` (array of
// RTCIceServer) to override with a private/faster relay (e.g. Cloudflare).
const DEFAULT_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  // OpenRelay — free public TURN (UDP/TCP/TLS) so tight NATs still connect.
  { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
  { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
];

function iceServers(): RTCIceServer[] {
  const custom = (globalThis as { DEADLIGHT_TURN?: RTCIceServer[] }).DEADLIGHT_TURN;
  return Array.isArray(custom) && custom.length > 0 ? custom : DEFAULT_ICE;
}

const PEER_OPTS = { config: { iceServers: iceServers() } };
/** #35: a guest that has sent nothing (not even a heartbeat) for this long is treated as gone. */
const GUEST_TIMEOUT_MS = 5000;
/** #35: a guest that has had no snapshot for this long treats the host as gone (and tries to rejoin). */
const HOST_TIMEOUT_MS = 4000;

/**
 * #45 host migration: when a host drops, a guest re-opens the room as `<CODE>-<epoch>`.
 * Epoch 0 is the room as first hosted (the bare code — old builds keep working).
 */
export function roomId(code: string, epoch = 0): string {
  return PREFIX + code + (epoch > 0 ? `-${epoch}` : '');
}

/**
 * #45 who takes over when the host is gone: the lowest connected slot other than the
 * host's (every guest computes the same answer from the last snapshot). -1 = nobody.
 */
export function successor(players: { away?: boolean; alive?: boolean }[], hostSlot: number, ids?: (string | null)[]): number {
  for (let i = 0; i < players.length; i++) {
    if (i === hostSlot || !players[i] || players[i].away) continue;
    if (ids && ids.length > i && ids[i] === null) continue; // a gap slot nobody ever held
    return i;
  }
  return -1;
}

export function makeRoomCode(): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

/** #35: a stable id for this device, so a dropped guest gets its own survivor back. */
export function clientId(): string {
  const KEY = 'deadlight.clientId';
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = Array.from({ length: 12 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'anon-' + Math.random().toString(36).slice(2, 10);
  }
}

export interface HostNet {
  role: 'host';
  code: string;
  inputs: PlayerInput[]; // inputs[0] = host (scene sets it); inputs[1..] = guests' latest
  connected: boolean[]; // slot occupancy (index 0 = host, always true)
  names: string[]; // #35: each survivor's title (slot 0 = the host's, set by the scene)
  started: boolean; // #35: the match is on — newcomers / rejoiners get the start message at once
  self: number; // #45 the host's own slot (0, or the guest slot of a host that took over)
  epoch: number; // #45 how many times this room has changed hands
  ids: (string | null)[]; // #45 each slot's device id (travels in snapshots so a new host can hand slots back)
  broadcast(snap: Snapshot): void;
  start(players: number, map?: MapId): void;
  destroy(): void;
}

export interface GuestNet {
  role: 'guest';
  code: string;
  you: number; // assigned player slot (1..MAX_PLAYERS-1)
  latest: Snapshot | null;
  closed: boolean; // #35: the link to the host dropped
  epoch: number; // #45 the room hand-over this guest joined
  sendInput(i: PlayerInput): void;
  destroy(): void;
}

/**
 * Host a room. Resolves once the broker has our id (room code is live).
 * #35: guests introduce themselves with a device id; a known id gets its old slot back
 * (rejoin), a new one takes a free slot — also mid-match (late join). Slots that were
 * used in the running match stay reserved for whoever held them.
 */
export function createHost(
  code: string,
  opts: {
    onJoin?: (slot: number) => void;
    onLeave?: (slot: number) => void;
    /** #45 a guest taking over a running match: its own slot, the room's device ids, the hand-over count, the match */
    self?: number;
    ids?: (string | null)[];
    epoch?: number;
    resume?: { players: number; map?: MapId };
  } = {},
): Promise<HostNet> {
  return new Promise((resolve, reject) => {
    const self = opts.self ?? 0;
    const epoch = opts.epoch ?? 0;
    const peer = new Peer(roomId(code, epoch), PEER_OPTS);
    const inputs = Array.from({ length: MAX_PLAYERS }, () => emptyInput());
    const connected = Array.from({ length: MAX_PLAYERS }, (_, i) => i === self);
    const slots: (DataConnection | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
    const ids: (string | null)[] = Array.from({ length: MAX_PLAYERS }, (_, i) => opts.ids?.[i] ?? null);
    ids[self] = clientId();
    const names: string[] = Array.from({ length: MAX_PLAYERS }, () => '');
    const lastSeen: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
    let startMsg: NetMsg | null = opts.resume ? { t: 'start', players: opts.resume.players, map: opts.resume.map } : null;
    // #35: WebRTC can take ~30 s to notice a vanished peer — five quiet seconds is enough
    const drop = (s: number): void => {
      const c = slots[s];
      if (!c) return;
      slots[s] = null;
      connected[s] = false;
      inputs[s] = emptyInput();
      opts.onLeave?.(s);
      try {
        c.close();
      } catch {
        /* already gone */
      }
    };
    const watchdog = setInterval(() => {
      const now = Date.now();
      for (let s = 0; s < MAX_PLAYERS; s++) if (s !== self && slots[s] && lastSeen[s] && now - lastSeen[s] > GUEST_TIMEOUT_MS) drop(s);
    }, 1000);
    const net: HostNet = {
      role: 'host',
      code,
      inputs,
      connected,
      names,
      started: !!opts.resume,
      self,
      epoch,
      ids,
      broadcast(snap) {
        const msg: NetMsg = { t: 'snap', s: snap };
        for (const c of slots) if (c && c.open) c.send(msg);
      },
      start(players, map) {
        startMsg = { t: 'start', players, map };
        net.started = true;
        for (const c of slots) if (c && c.open) c.send(startMsg);
      },
      destroy() {
        clearInterval(watchdog);
        peer.destroy();
      },
    };

    peer.on('error', reject);
    peer.on('open', () => resolve(net));

    peer.on('connection', (conn) => {
      let slot = -1;
      const admit = (id: string, title?: string): void => {
        if (slot >= 0) return;
        // a rejoin takes its own slot back — even if its old link hasn't been noticed as dead yet;
        // otherwise the first free one (held slots stay held mid-match)
        let s = ids.findIndex((x, i) => i !== self && x === id);
        if (s > 0 && slots[s] && slots[s] !== conn) {
          const old = slots[s]!;
          slots[s] = null;
          try {
            old.close();
          } catch {
            /* already gone */
          }
        }
        if (s < 0) s = slots.findIndex((c, i) => i !== self && c === null && (!net.started || ids[i] === null));
        if (s < 0) {
          conn.close(); // room full
          return;
        }
        slot = s;
        slots[s] = conn;
        ids[s] = id;
        names[s] = (title ?? '').slice(0, 24);
        connected[s] = true;
        lastSeen[s] = Date.now();
        inputs[s] = emptyInput();
        conn.send({ t: 'welcome', you: s } satisfies NetMsg);
        if (startMsg) conn.send(startMsg);
        opts.onJoin?.(s);
      };
      conn.on('data', (d) => {
        const m = d as NetMsg;
        if (slot >= 0 && slots[slot] === conn) lastSeen[slot] = Date.now();
        if (m.t === 'hello') admit(m.id, m.title);
        // keep any one-shot (buy / use / dash…) the sim hasn't consumed yet — a newer
        // packet must never overwrite it (see sim/inputEdges.ts)
        else if (m.t === 'input' && slot >= 0) inputs[slot] = mergeEdges(m.i, inputs[slot]);
      });
      // an old build that never says hello still gets in
      conn.on('open', () => setTimeout(() => conn.open && admit('legacy-' + conn.peer), 2500));
      conn.on('close', () => {
        if (slot < 0 || slots[slot] !== conn) return;
        drop(slot);
      });
    });
  });
}

/** Join a room by code. Resolves once connected + assigned a slot. */
export function createGuest(
  code: string,
  opts: { onStart?: (players: number, map?: MapId) => void; title?: string; epoch?: number } = {},
): Promise<GuestNet> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(PEER_OPTS);
    let resolved = false;
    peer.on('error', (e) => {
      if (!resolved) reject(e);
      else guest.closed = true;
    });
    const guest: GuestNet = {
      role: 'guest',
      code,
      you: 1,
      latest: null,
      closed: false,
      epoch: opts.epoch ?? 0,
      sendInput() {},
      destroy() {
        peer.destroy();
      },
    };
    peer.on('open', () => {
      // JSON serialization: the default BinaryPack silently drops the large
      // per-tick snapshots; JSON handles the plain nested state reliably.
      const conn = peer.connect(roomId(code, opts.epoch ?? 0), { reliable: true, serialization: 'json' });
      guest.sendInput = (i) => {
        if (conn.open) conn.send({ t: 'input', i } satisfies NetMsg);
      };
      // #35 heartbeat: lets the host notice within seconds when we vanish (closed tab, lost signal);
      // and the other way round — once snapshots have been flowing, 4 quiet seconds = the host is gone
      let lastSnap = 0;
      const hb = setInterval(() => {
        if (conn.open) conn.send({ t: 'hb' } satisfies NetMsg);
        if (lastSnap && Date.now() - lastSnap > HOST_TIMEOUT_MS && !guest.closed) {
          guest.closed = true;
          try {
            conn.close();
          } catch {
            /* already gone */
          }
        }
        if (guest.closed) clearInterval(hb);
      }, 1000);
      const kill = guest.destroy;
      guest.destroy = () => {
        clearInterval(hb);
        kill();
      };
      conn.on('open', () => {
        conn.send({ t: 'hello', id: clientId(), title: opts.title } satisfies NetMsg);
        if (!resolved) {
          resolved = true;
          resolve(guest);
        }
      });
      conn.on('data', (d) => {
        const m = d as NetMsg;
        if (m.t === 'welcome') guest.you = m.you;
        else if (m.t === 'start') opts.onStart?.(m.players, m.map);
        else if (m.t === 'snap') {
          guest.latest = m.s;
          lastSnap = Date.now();
        }
      });
      conn.on('close', () => (guest.closed = true));
      conn.on('error', (e) => {
        if (!resolved) reject(e);
        else guest.closed = true;
      });
    });
    peer.on('disconnected', () => {
      if (resolved) guest.closed = true;
    });
  });
}
