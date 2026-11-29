import { dailySeedString } from '../sim/rng';
import { todayYYYYMMDD } from '../game/scores';
import { LOADOUTS, getLoadout } from '../game/loadouts';
import { getProfile, getSelectedLoadout, isUnlocked, mergeProfile, rawProfile, selectLoadout, spend, unlock } from '../game/profile';
import { PROGRESS_CSS, levelStrip, progressFlow, transferHtml, wireTransfer } from './lobbyProgress';
import { LOADOUT_LEVEL, levelFromXp, styleItem } from '../game/progress/levels';
import { loadProgress } from '../game/progress/store';
import { GamepadPoller } from '../game/gamepad';
import { COLORBLIND_LABEL, cycleColorblind, getSettings, setSettings } from '../game/settings';
import { resetTips } from '../game/tips';
import type { Difficulty, GameMode, MapId } from '../sim/types';
import { MAP_IDS, MAP_NAME } from '../sim/map';
import { loadRun } from '../game/resume';
import { DIFFICULTY } from '../config';
import { hapticsAvailable } from '../platform/haptics';
import { createGuest, createHost, makeRoomCode, type GuestNet, type HostNet } from './net';

// `seed` present ⇒ a deterministic seeded run (daily challenge / shared seed).
// Absent ⇒ a normal solo run driven by Math.random.
// `loadout` = the meta-progression starting-loadout id the host/solo player picked
// (render/session-layer only; applied by the host at run start, never netcoded).
// `mode` = A8 objective (endless/extraction/defend); the host's mode defines the
// match, carried into the initial serialized state (guests read it from the snapshot).
export type GameConfig =
  | { role: 'solo'; seed?: string; loadout?: string; mode?: GameMode; difficulty?: Difficulty; map?: MapId; resume?: boolean } // #45 resume = continue the saved run
  | { role: 'host'; net: HostNet; players: number; loadout?: string; mode?: GameMode; difficulty?: Difficulty; map?: MapId }
  | { role: 'guest'; net: GuestNet; you: number; map?: MapId };

// A8 — the three selectable objectives, cycled from the menu.
const MODES: GameMode[] = ['endless', 'extraction', 'defend'];
const MODE_LABEL: Record<GameMode, string> = { endless: 'SURVIVE', extraction: 'EXTRACT', defend: 'DEFEND' };
// #35 — difficulty, cycled from the menu (remembered between visits)
const DIFFS: Difficulty[] = ['easy', 'normal', 'hard', 'hardcore'];
const DIFF_KEY = 'deadlight.difficulty';
const MAP_KEY = 'deadlight.map'; // #35
function savedMap(): MapId {
  try {
    const m = localStorage.getItem(MAP_KEY) as MapId | null;
    return m && MAP_IDS.includes(m) ? m : 'facility';
  } catch {
    return 'facility';
  }
}
function savedDifficulty(): Difficulty {
  try {
    const d = localStorage.getItem(DIFF_KEY) as Difficulty | null;
    return d && DIFFS.includes(d) ? d : 'normal';
  } catch {
    return 'normal';
  }
}

const CSS = `
#lobby{position:fixed;inset:0;display:grid;place-items:center;font-family:Rajdhani,Menlo,sans-serif;font-weight:600;color:#e6ebf0;z-index:1000;overflow-y:auto;-webkit-overflow-scrolling:touch;box-sizing:border-box;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;
  background:#05070a url('./menu-keyart.jpg') right center / cover no-repeat}
#lobby::before{content:'';position:fixed;inset:0;pointer-events:none;background:linear-gradient(90deg,rgba(4,6,9,.94) 0%,rgba(4,6,9,.78) 38%,rgba(4,6,9,.25) 72%,rgba(4,6,9,.45) 100%),radial-gradient(ellipse at 70% 55%,transparent 0%,rgba(0,0,0,.35) 70%)}
#lobby>*{position:relative}
#lobby input{-webkit-user-select:text;user-select:text}
#lobby .grid{display:block}
#lobby .box{width:min(460px,90vw);background:rgba(8,11,16,.66);-webkit-backdrop-filter:blur(14px) saturate(120%);backdrop-filter:blur(14px) saturate(120%);border:1px solid rgba(255,255,255,.09);border-radius:20px;padding:30px 28px 22px;text-align:center;box-shadow:0 24px 80px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.06)}
#lobby h1{margin:0 0 2px;font-size:46px;font-weight:700;letter-spacing:14px;padding-left:14px;color:#f3eee6;text-shadow:0 0 24px rgba(255,120,80,.25),0 2px 0 rgba(0,0,0,.6)}
#lobby .sub{color:#8f99a8;margin-bottom:20px;font-size:12px;letter-spacing:4px;font-weight:600}
#lobby button{width:100%;padding:13px 14px;margin:6px 0;background:rgba(14,19,27,.78);color:#e6ebf0;border:1px solid rgba(255,255,255,.12);border-radius:12px;font-family:Rajdhani,Menlo,sans-serif;font-weight:700;font-size:17px;cursor:pointer;letter-spacing:3px;box-shadow:inset 0 1px 0 rgba(255,255,255,.06);transition:border-color .15s,background .15s,transform .08s}
#lobby button:hover{border-color:rgba(255,190,110,.55);background:rgba(24,30,40,.9)}
#lobby button:active{transform:scale(.98)}
#lobby button.primary{background:linear-gradient(180deg,#ffbd5a,#e7902c);color:#1a1006;border-color:#ffcf86;box-shadow:0 6px 24px rgba(255,150,50,.28),inset 0 1px 0 rgba(255,255,255,.45)}
#lobby button.primary:hover{background:linear-gradient(180deg,#ffc872,#ee9a36)}
#lobby button.ghost{background:rgba(10,14,20,.45);color:#aab3bf;border-color:rgba(255,255,255,.08)}
#lobby button:disabled{opacity:.45}
#lobby .padfocus{outline:2px solid #ffc46a;outline-offset:2px}
#lobby input{width:100%;box-sizing:border-box;padding:12px;margin:8px 0;background:rgba(4,6,9,.8);border:1px solid rgba(255,255,255,.14);border-radius:12px;color:#f3eee6;font-family:Rajdhani,Menlo,sans-serif;font-weight:700;font-size:30px;letter-spacing:14px;text-align:center;text-transform:uppercase}
#lobby .code{font-size:52px;font-weight:700;letter-spacing:16px;padding-left:16px;color:#ffc46a;margin:12px 0;text-shadow:0 0 22px rgba(255,170,80,.35)}
#lobby .msg{color:#9aa4b2;font-size:14px;margin:10px 0;min-height:18px;letter-spacing:1px}
#lobby .players{color:#e6ebf0;font-size:17px;margin:8px 0;letter-spacing:2px}
#lobby .curr{color:#ffc46a;font-size:14px;letter-spacing:3px;margin:0 0 14px}
#lobby .lo{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px 12px;margin:7px 0;background:rgba(12,16,23,.7);border:1px solid rgba(255,255,255,.08);border-radius:12px;text-align:left}
#lobby .lo.sel{border-color:rgba(255,190,110,.7);background:rgba(40,28,12,.55)}
#lobby .lo .lname{color:#f3eee6;font-size:16px;letter-spacing:2px;font-weight:700}
#lobby .lo .ldesc{color:#8f99a8;font-size:13px;margin-top:3px;line-height:1.35}
#lobby .lo .lact{flex:0 0 auto}
#lobby .lo button{width:auto;min-width:92px;margin:0;padding:9px 12px;font-size:14px}
#lobby .lo .tag{color:#8f99a8;font-size:12px;letter-spacing:2px;white-space:nowrap}
#lobby .lo .tag.on{color:#ffc46a}
#lobby .lo .tag.lock{color:#e2734a}
#lobby .set{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;margin:7px 0;background:rgba(12,16,23,.7);border:1px solid rgba(255,255,255,.08);border-radius:12px;text-align:left}
#lobby .set.col{flex-direction:column;align-items:stretch;gap:9px}
#lobby .set .sname{color:#e6ebf0;font-size:15px;letter-spacing:1px}
#lobby .set button{width:auto;min-width:132px;margin:0;padding:8px 12px;font-size:14px}
#lobby .set .srow{display:flex;justify-content:space-between;align-items:center;gap:10px}
#lobby .set .sval{color:#ffc46a;font-size:14px;min-width:44px;text-align:right}
#lobby .set input[type=range]{width:100%;margin:0;padding:0;accent-color:#f0a040;cursor:pointer}
#lobby .ctl{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,.06);text-align:left}
#lobby .ctl .key{color:#ffc46a;font-size:14px;letter-spacing:1px;flex:0 0 auto;font-weight:700}
#lobby .ctl .cd{color:#b4bcc7;font-size:14px;text-align:right}
#lobby .howtxt{color:#b4bcc7;font-size:15px;line-height:1.5;text-align:left;margin:14px 2px 4px;font-weight:500}
#lobby .howtxt b{color:#f3eee6;font-weight:700}
/* Landscape phone (short viewport): menu panel on the left over the key art, two-column
   buttons, tighter rhythm — the whole menu fits a ~440pt screen without scrolling. */
@media (max-height:560px) and (orientation:landscape){
#lobby{place-items:center start;padding-left:max(4vw,env(safe-area-inset-left))}
#lobby .box{width:min(560px,58vw);padding:14px 20px 12px;margin:10px 0}
#lobby h1{font-size:34px;letter-spacing:12px}
#lobby .sub{margin-bottom:10px}
#lobby .grid{display:grid;grid-template-columns:1fr 1fr;column-gap:10px}
#lobby .grid .wide{grid-column:1 / -1}
#lobby button{padding:10px;margin:4px 0;font-size:15px}
#lobby .code{font-size:40px;margin:6px 0}
#lobby .ctlwrap{display:grid;grid-template-columns:1fr 1fr;column-gap:18px}
}
@media (min-width:900px) and (min-height:561px){
#lobby{place-items:center start;padding-left:8vw}
}
`;

/** #35: the web address a friend can open to join (the page's own address on the web; VITE_PUBLIC_URL in the app). */
export function inviteUrl(code: string): string | null {
  const isApp = location.protocol === 'capacitor:' || location.hostname === 'localhost' && !location.port;
  const base = (import.meta.env.VITE_PUBLIC_URL as string | undefined) || (isApp ? '' : location.origin + location.pathname);
  return base ? `${base}${base.includes('?') ? '&' : '?'}join=${code}` : null;
}

/** #35: share a room — the share sheet where there is one, the clipboard otherwise. */
async function shareInvite(code: string): Promise<string> {
  const url = inviteUrl(code);
  const text = `Join my Deadlight squad — room code ${code}${url ? '' : ` (app: deadlight://join?code=${code})`}`;
  const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> };
  try {
    if (nav.share) {
      await nav.share({ title: 'Deadlight', text, ...(url ? { url } : {}) });
      return 'invite sent';
    }
  } catch {
    /* cancelled: fall through to copying */
  }
  try {
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    return 'invite copied — paste it to a friend';
  } catch {
    return `room code ${code}`;
  }
}

const myTitle = (): string => styleItem('title', loadProgress().style.title).name;

/**
 * #35: drive the lobby with a gamepad — D-pad / left stick jumps to the nearest button in
 * that direction, A presses it, B goes back. Returns a stop function.
 */
function padNav(root: HTMLElement): () => void {
  const poller = new GamepadPoller();
  let focused: HTMLElement | null = null;
  let stickCd = 0;
  let raf = 0;
  const candidates = (): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input[type=range]')).filter((b) => b.offsetParent !== null);
  const center = (e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const focus = (e: HTMLElement | null) => {
    focused?.classList.remove('padfocus');
    focused = e;
    if (e) {
      e.classList.add('padfocus');
      e.scrollIntoView({ block: 'nearest' });
    }
  };
  const move = (dx: number, dy: number) => {
    const all = candidates();
    if (!focused || !all.includes(focused)) return focus(all[0] ?? null);
    const c = center(focused);
    let best: HTMLElement | null = null;
    let bs = Infinity;
    for (const e of all) {
      if (e === focused) continue;
      const p = center(e);
      const vx = p.x - c.x;
      const vy = p.y - c.y;
      const along = vx * dx + vy * dy;
      if (along <= 4) continue;
      const score = along + Math.abs(vx * dy - vy * dx) * 2.2; // prefer straight ahead
      if (score < bs) {
        bs = score;
        best = e;
      }
    }
    if (best) focus(best);
  };
  const tick = () => {
    const s = poller.poll();
    if (s) {
      const d = s.down;
      stickCd = Math.max(0, stickCd - 1);
      let dx = (d.has('right') ? 1 : 0) - (d.has('left') ? 1 : 0);
      let dy = (d.has('down') ? 1 : 0) - (d.has('up') ? 1 : 0);
      if (!dx && !dy && stickCd === 0 && Math.hypot(s.moveX, s.moveY) > 0.6) {
        if (Math.abs(s.moveX) > Math.abs(s.moveY)) dx = Math.sign(s.moveX);
        else dy = Math.sign(s.moveY);
        stickCd = 14;
      }
      if (dx || dy) {
        if (focused instanceof HTMLInputElement && dx) {
          focused.value = String(Math.max(0, Math.min(100, Number(focused.value) + dx * 5)));
          focused.dispatchEvent(new Event('input'));
        } else move(dx, dy);
      }
      if (d.has('a') && focused) focused.click();
      if (d.has('b')) (root.querySelector('#back') as HTMLElement | null)?.click();
      if (!focused || !root.contains(focused)) focus(candidates()[0] ?? null);
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

export function showLobby(opts: { join?: string } = {}): Promise<GameConfig> {
  return new Promise((resolve) => {
    const style = document.createElement('style');
    style.textContent = CSS + PROGRESS_CSS;
    // #35: loadouts a level has opened are yours (currency stays the early shortcut)
    {
      const lv = levelFromXp(loadProgress().xp).level;
      for (const [id, need] of Object.entries(LOADOUT_LEVEL)) if (lv >= need && !isUnlocked(id)) unlock(id);
    }
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.id = 'lobby';
    document.body.appendChild(root);

    // A8 — the objective the SOLO/HOST run starts in (cycled from the menu). Daily
    // stays SURVIVE so its seeded leaderboard means one fixed thing.
    let mode: GameMode = 'endless';
    let difficulty: Difficulty = savedDifficulty();
    let mapId: MapId = savedMap();

    const stopPad = padNav(root);
    const done = (cfg: GameConfig) => {
      stopPad();
      (window as unknown as { __deadlightJoin?: unknown }).__deadlightJoin = undefined; // links no longer reach a closed lobby
      root.remove();
      style.remove();
      resolve(cfg);
    };

    const DIFF_DESC: Record<Difficulty, string> = {
      easy: 'softer zombies, 3 self-revives',
      normal: 'the intended fight',
      hard: 'tougher, bigger hordes · +XP',
      hardcore: 'no self-revives · ×1.9 XP',
    };
    const MODE_DESC: Record<GameMode, string> = {
      endless: 'endless waves — die and the run ends',
      extraction: 'survive 10 waves, then reach & hold the exit',
      defend: 'protect the generator for 15 waves',
    };

    const menu = () => {
      // #45 an interrupted solo run waits here
      const saved = loadRun();
      const cont = saved
        ? `<button class="primary wide" id="continue">▶ CONTINUE · WAVE ${saved.wave} · ${MAP_NAME[saved.map] ?? ''}</button>`
        : '';
      root.innerHTML = `<div class="box"><h1>DEADLIGHT</h1><div class="sub">CO-OP ZOMBIE SURVIVAL · UP TO 4</div>
        ${levelStrip()}
        <div class="grid">
        <button id="mode">◎ MODE · ${MODE_LABEL[mode]}</button>
        <button id="diff">☠ ${DIFFICULTY[difficulty].label}</button>
        <button class="wide" id="map">▦ MAP · ${MAP_NAME[mapId]}</button>
        <div class="sub wide" style="margin:-2px 0 8px;letter-spacing:2px">${MODE_DESC[mode]} · ${DIFF_DESC[difficulty]}</div>
        ${cont}
        <button class="${saved ? '' : 'primary'}" id="solo">▶ ${saved ? 'NEW SOLO RUN' : 'SOLO'}</button>
        <button id="daily">☠ DAILY CHALLENGE</button>
        <button id="host">⌂ HOST GAME</button>
        <button id="join">⇲ JOIN GAME</button>
        <button class="ghost" id="progress">▲ PROGRESS</button>
        <button class="ghost" id="loadouts">⚙ LOADOUTS · ${getLoadout(getSelectedLoadout()).name}</button>
        <button class="ghost" id="settings">⚙ SETTINGS</button>
        <button class="ghost" id="howto">⚑ HOW TO PLAY</button>
        </div>
        <div class="sub" style="margin:10px 0 0">SEED · ${dailySeedString(todayYYYYMMDD())}</div></div>`;
      const loadout = getSelectedLoadout();
      root.querySelector('#mode')!.addEventListener('click', () => {
        mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
        menu();
      });
      root.querySelector('#diff')!.addEventListener('click', () => {
        difficulty = DIFFS[(DIFFS.indexOf(difficulty) + 1) % DIFFS.length];
        try {
          localStorage.setItem(DIFF_KEY, difficulty);
        } catch {
          /* private mode: just this visit */
        }
        menu();
      });
      root.querySelector('#map')!.addEventListener('click', () => {
        mapId = MAP_IDS[(MAP_IDS.indexOf(mapId) + 1) % MAP_IDS.length];
        try {
          localStorage.setItem(MAP_KEY, mapId);
        } catch {
          /* private mode */
        }
        menu();
      });
      root.querySelector('#solo')!.addEventListener('click', () => done({ role: 'solo', loadout, mode, difficulty, map: mapId }));
      root.querySelector('#continue')?.addEventListener('click', () => {
        const r = loadRun();
        if (r) done({ role: 'solo', resume: true, loadout: r.loadout, mode: r.mode, difficulty: r.difficulty, map: r.map });
        else menu();
      });
      root.querySelector('#daily')!.addEventListener('click', () =>
        done({ role: 'solo', seed: dailySeedString(todayYYYYMMDD()), loadout }), // daily is always SURVIVE
      );
      root.querySelector('#host')!.addEventListener('click', hostFlow);
      root.querySelector('#join')!.addEventListener('click', () => joinFlow());
      root.querySelector('#loadouts')!.addEventListener('click', loadoutFlow);
      root.querySelector('#progress')!.addEventListener('click', () => progressFlow(root, menu));
      root.querySelector('#settings')!.addEventListener('click', settingsFlow);
      root.querySelector('#howto')!.addEventListener('click', howToFlow);
    };

    // HOW TO PLAY — a controls reference + a one-paragraph "how it works", plus a
    // button to re-arm the contextual onboarding tips. Pure render/DOM (mirrors the
    // SETTINGS / LOADOUTS sub-screen pattern); nothing here touches the sim.
    const howToFlow = () => {
      const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      const touchControls: [string, string][] = [
        ['Left thumb', 'move (push far to sprint)'],
        ['Right thumb', 'hold = auto-aim the nearest zombie + fire · drag = aim yourself'],
        ['DASH', 'dodge (i-frames)'],
        ['Grenade button', 'throw a frag / molotov / lure at what you are shooting (frags refill every wave)'],
        ['Pop-up button', 'appears next to doors / box / walls / Pack-a-Punch / power — tap it'],
        ['ZED', 'appears when the Zed-Time meter is full'],
        ['Weapon chips', 'tap to switch guns'],
        ['Reload', 'automatic — when the mag runs dry, or as soon as you stop firing on a low mag'],
        ['Shop', 'between waves: guns, ammo, barricades & traps'],
        ['PING', 'co-op only: tap = mark where you aim · hold + drag = quick chat (HELP / OVER HERE / NEED AMMO …)'],
        ['II', 'pause'],
      ];
      const keyControls: [string, string][] = [
        ['WASD', 'move'],
        ['Mouse', 'aim · click to fire'],
        ['Shift', 'sprint'],
        ['Space', 'dash (dodge)'],
        ['G', 'throw a frag / molotov / lure at the cursor'],
        ['1–9 / Q · E / wheel', 'switch weapons'],
        ['F', 'interact · buy (doors / box / Pack-a-Punch / walls / power)'],
        ['B', 'build (barricade / trap)'],
        ['Z', 'ping (mark enemy / loot / go)'],
        ['C (hold)', 'co-op quick chat: point the mouse at a line, let go'],
        ['X', 'Zed-Time (slow enemies when the meter is full)'],
        ['R', 'reload · restart after death'],
        ['Esc / P', 'pause'],
        ['Gamepad', 'sticks move + aim · R2 fire (auto-aim) · L2 throw · A dash · X use · B reload · Y/L1 weapons · R1 Zed · D-pad quick chat'],
      ];
      const controls = touch ? touchControls : keyControls;
      const rows = controls
        .map(([k, v]) => `<div class="ctl"><span class="key">${k}</span><span class="cd">${v}</span></div>`)
        .join('');
      root.innerHTML = `<div class="box"><h1 style="font-size:24px">HOW TO PLAY</h1>
        <div class="sub" style="margin:-2px 0 12px">CONTROLS</div>
        <div class="ctlwrap">${rows}</div>
        <div class="howtxt">Survive endless waves of the dead. Every hit and kill earns
        shared <b>cash</b> — spend it to open <b>doors</b>, buy guns off the <b>wall</b>
        or the <b>Mystery Box</b>, flip the <b>power</b>, and <b>Pack-a-Punch</b> your
        weapon (its first pack adds a <b>fire, frost or shock</b> round). In SURVIVE, the main quest <b>THE SIGNAL</b> starts
        when the power comes on — follow the blue marker to escape. Drink from the <b>perk machines</b> (up to 4;
        going down costs the newest). Every gun has a <b>magazine</b> — watch the count and reload in cover; a lucky
        hit is a <b>headshot</b> for double damage. Between waves, <b>draft a perk</b> (rarer = more levels). Stay together:
        reviving a downed teammate beats going down alone.</div>
        <div class="msg" id="msg" style="min-height:0"></div>
        <button class="ghost" id="rt">↺ RESET TIPS</button>
        <button class="ghost" id="back" style="margin-top:6px">← back</button></div>`;
      root.querySelector('#back')!.addEventListener('click', menu);
      root.querySelector('#rt')!.addEventListener('click', () => {
        resetTips();
        root.querySelector('#msg')!.textContent = 'onboarding tips will show again';
      });
    };

    // Accessibility settings screen. Every control persists immediately to the
    // localStorage settings module (render-layer only); GameScene reads it at run
    // start. Sliders update their % label live without a full re-render so dragging
    // stays smooth; toggles/cycles re-render to refresh their label.
    const settingsFlow = () => {
      const render = () => {
        const s = getSettings();
        const pct = (n: number) => `${Math.round(n * 100)}%`;
        root.innerHTML = `<div class="box"><h1 style="font-size:24px">SETTINGS</h1>
          <div class="sub" style="margin:-2px 0 14px">SOUND · ACCESSIBILITY</div>
          ${(['volMaster', 'volMusic', 'volSfx', 'volVoice'] as const)
            .map(
              (k) => `<div class="set col"><div class="srow"><span class="sname">${{ volMaster: 'Master volume', volMusic: 'Music', volSfx: 'Effects', volVoice: 'Voices' }[k]}</span>
            <span class="sval" id="${k}V">${pct(s[k])}</span></div>
            <input type="range" id="${k}" min="0" max="100" step="5" value="${Math.round(s[k] * 100)}"></div>`,
            )
            .join('')}
          <div class="set"><span class="sname">Colour-blind mode</span>
            <button id="cb">${COLORBLIND_LABEL[s.colorblind]}</button></div>
          <div class="set"><span class="sname">Captions</span>
            <button id="cap">${s.captions ? 'ON' : 'OFF'}</button></div>
          <div class="set"><span class="sname">High contrast</span>
            <button id="hc">${s.highContrast ? 'ON' : 'OFF'}</button></div>
          <div class="set"><span class="sname">Cinematic filter</span>
            <button id="cine">${s.cinematic ? 'ON' : 'OFF'}</button></div>
          <div class="set"><span class="sname">3D depth</span>
            <button id="d3">${s.depth3d ? 'ON' : 'OFF'}</button></div>
          <div class="set"><span class="sname">3D characters</span>
            <button id="c3">${s.chars3d ? 'ON' : 'OFF'}</button></div>
          <div class="set"><span class="sname">Voice lines</span>
            <button id="vo">${s.voice ? 'ON' : 'OFF'}</button></div>
          <div class="set"><span class="sname">FPS counter</span>
            <button id="fps">${s.showFps ? 'ON' : 'OFF'}</button></div>
          ${hapticsAvailable() ? `<div class="set"><span class="sname">Haptics</span>
            <button id="hap">${s.haptics ? 'ON' : 'OFF'}</button></div>` : ''}
          <div class="set col"><div class="srow"><span class="sname">Screen shake</span>
            <span class="sval" id="shakeV">${pct(s.shake)}</span></div>
            <input type="range" id="shake" min="0" max="100" step="5" value="${Math.round(s.shake * 100)}"></div>
          <div class="set col"><div class="srow"><span class="sname">Flash · red damage</span>
            <span class="sval" id="flashV">${pct(s.flash)}</span></div>
            <input type="range" id="flash" min="0" max="100" step="5" value="${Math.round(s.flash * 100)}"></div>
          ${transferHtml()}
          <button class="ghost" id="back" style="margin-top:14px">← back</button></div>`;
        root.querySelector('#back')!.addEventListener('click', menu);
        root.querySelector('#cb')!.addEventListener('click', () => {
          cycleColorblind();
          render();
        });
        root.querySelector('#cap')!.addEventListener('click', () => {
          setSettings({ captions: !getSettings().captions });
          render();
        });
        root.querySelector('#hc')!.addEventListener('click', () => {
          setSettings({ highContrast: !getSettings().highContrast });
          render();
        });
        root.querySelector('#cine')!.addEventListener('click', () => {
          setSettings({ cinematic: !getSettings().cinematic });
          render();
        });
        root.querySelector('#c3')!.addEventListener('click', () => {
          setSettings({ chars3d: !getSettings().chars3d });
          render();
        });
        root.querySelector('#d3')!.addEventListener('click', () => {
          setSettings({ depth3d: !getSettings().depth3d });
          render();
        });
        root.querySelector('#vo')!.addEventListener('click', () => {
          setSettings({ voice: !getSettings().voice });
          render();
        });
        root.querySelector('#fps')!.addEventListener('click', () => {
          setSettings({ showFps: !getSettings().showFps });
          render();
        });
        root.querySelector('#hap')?.addEventListener('click', () => {
          setSettings({ haptics: !getSettings().haptics });
          render();
        });
        const shake = root.querySelector('#shake') as HTMLInputElement;
        shake.addEventListener('input', () => {
          setSettings({ shake: Number(shake.value) / 100 });
          root.querySelector('#shakeV')!.textContent = `${shake.value}%`;
        });
        wireTransfer(root, rawProfile, mergeProfile); // #35 save transfer
        for (const k of ['volMaster', 'volMusic', 'volSfx', 'volVoice'] as const) {
          const el = root.querySelector(`#${k}`) as HTMLInputElement;
          el.addEventListener('input', () => {
            setSettings({ [k]: Number(el.value) / 100 });
            root.querySelector(`#${k}V`)!.textContent = `${el.value}%`;
          });
        }
        const flash = root.querySelector('#flash') as HTMLInputElement;
        flash.addEventListener('input', () => {
          setSettings({ flash: Number(flash.value) / 100 });
          root.querySelector('#flashV')!.textContent = `${flash.value}%`;
        });
      };
      render();
    };

    // Meta-progression screen: spend earned currency to unlock loadouts, then SELECT
    // the active one. All state lives in the localStorage profile (render-layer only).
    const loadoutFlow = () => {
      const profile = getProfile();
      const rows = LOADOUTS.map((l) => {
        const owned = isUnlocked(l.id);
        const active = profile.selected === l.id;
        const act = active
          ? `<span class="tag on">✓ ACTIVE</span>`
          : owned
            ? `<button data-select="${l.id}">SELECT</button>`
            : `<button data-unlock="${l.id}">☠ ${l.cost}</button>${LOADOUT_LEVEL[l.id] ? `<div class="tag lock" style="margin-top:4px;text-align:center">OR LV ${LOADOUT_LEVEL[l.id]}</div>` : ''}`;
        return `<div class="lo${active ? ' sel' : ''}">
          <div><div class="lname">${l.name}</div><div class="ldesc">${l.desc}</div></div>
          <div class="lact">${act}</div></div>`;
      }).join('');
      root.innerHTML = `<div class="box"><h1 style="font-size:24px">LOADOUTS</h1>
        <div class="curr">☠ ${profile.currency} CURRENCY</div>
        <div class="msg" id="msg" style="min-height:0"></div>
        ${rows}
        <button class="ghost" id="back" style="margin-top:14px">← back</button></div>`;
      root.querySelector('#back')!.addEventListener('click', menu);
      root.querySelectorAll<HTMLButtonElement>('button[data-select]').forEach((b) =>
        b.addEventListener('click', () => {
          selectLoadout(b.dataset.select!);
          loadoutFlow();
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('button[data-unlock]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = b.dataset.unlock!;
          const cost = getLoadout(id).cost;
          if (spend(cost)) {
            unlock(id);
            selectLoadout(id); // unlocking selects it right away
          } else {
            root.querySelector('#msg')!.textContent = 'not enough currency — survive more waves';
            return;
          }
          loadoutFlow();
        }),
      );
    };

    const hostFlow = async () => {
      const code = makeRoomCode();
      root.innerHTML = `<div class="box"><h1>HOST</h1><div class="sub">SHARE THIS CODE</div>
        <div class="code">${code}</div>
        <div class="players" id="pc">Players: 1 / 4</div>
        <div class="msg" id="msg">starting broker…</div>
        <button id="invite">⇪ INVITE A FRIEND</button>
        <button id="start" disabled>START MATCH</button>
        <button class="ghost" id="back">← back</button></div>`;
      root.querySelector('#back')!.addEventListener('click', menu);
      root.querySelector('#invite')!.addEventListener('click', async () => {
        root.querySelector('#msg')!.textContent = await shareInvite(code);
      });
      let count = 1;
      const pc = root.querySelector('#pc')!;
      const startBtn = root.querySelector('#start') as HTMLButtonElement;
      try {
        const net = await createHost(code, {
          onJoin: () => {
            count++;
            pc.textContent = `Players: ${count} / 4`;
          },
          onLeave: () => {
            count = Math.max(1, count - 1);
            pc.textContent = `Players: ${count} / 4`;
          },
        });
        root.querySelector('#msg')!.textContent = 'waiting for players…';
        startBtn.disabled = false;
        startBtn.addEventListener('click', () => {
          net.start(count, mapId);
          done({ role: 'host', net, players: count, loadout: getSelectedLoadout(), mode, difficulty, map: mapId });
        });
      } catch (e) {
        root.querySelector('#msg')!.textContent = 'host failed — try again';
      }
    };

    const joinFlow = (prefill = '') => {
      root.innerHTML = `<div class="box"><h1>JOIN</h1><div class="sub">ENTER ROOM CODE</div>
        <input id="code" maxlength="4" placeholder="----" autofocus autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
        <div class="msg" id="msg"></div>
        <button id="connect">CONNECT</button>
        <button class="ghost" id="back">← back</button></div>`;
      root.querySelector('#back')!.addEventListener('click', menu);
      const input = root.querySelector('#code') as HTMLInputElement;
      input.focus();
      if (prefill) input.value = prefill.toUpperCase().slice(0, 4);
      const connect = async () => {
        const code = input.value.trim().toUpperCase();
        if (code.length < 4) return;
        root.querySelector('#msg')!.textContent = 'connecting…';
        try {
          const net = await createGuest(code, {
            onStart: (_n, map) => done({ role: 'guest', net, you: net.you, map }),
            title: myTitle(),
          });
          root.querySelector('#msg')!.textContent = 'connected — waiting for host to start…';
        } catch {
          root.querySelector('#msg')!.textContent = 'could not connect — check the code';
        }
      };
      root.querySelector('#connect')!.addEventListener('click', connect);
      input.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter') connect();
      });
      if (prefill.length >= 4) void connect(); // #35 opened from an invite link
    };
    // #35 the app was opened from a deadlight://join link while the menu is up
    (window as unknown as { __deadlightJoin?: (c: string) => void }).__deadlightJoin = (c) => joinFlow(c);

    if (opts.join) joinFlow(opts.join);
    else menu();
  });
}
