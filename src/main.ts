import Phaser from 'phaser';
import { GameScene } from './game/GameScene';
import { CinematicFX } from './game/cinematic';
import { loadFonts } from './game/fonts';
import { todayYYYYMMDD } from './game/scores';
import { showLobby } from './net/lobby';
import { setSession } from './net/session';
import { RES, SAFE_MODE } from './game/res';
import { bootMark, releaseGpu } from './game/boot';
import { createGuest, createHost, type GuestNet, type HostNet } from './net/net';
import { appLaunchJoin, onAppJoin } from './platform/deeplink';

let hostNet!: HostNet;
let guestNet!: GuestNet;
import { dailySeedString } from './sim/rng';
import type { GameMode } from './sim/types';

// iOS hardening: block pinch-zoom gestures (Safari/WKWebView ignore user-scalable=no
// for gestures) and the double-tap-to-zoom on anything outside the canvas.
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
// Audio: 'ambient' = respects the ring/silent switch and mixes with the player's own
// music (Spotify keeps playing) instead of hijacking the audio session.
{
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'ambient';
    } catch {
      /* older WebKit: no Audio Session API */
    }
  }
}

// #35: a deadlight://join link opened while the app is up → the lobby's join screen (ignored mid-run)
onAppJoin((code) => (window as unknown as { __deadlightJoin?: (c: string) => void }).__deadlightJoin?.(code));

// Start fetching the HUD font immediately (the lobby shows meanwhile); launch() is
// only ever reached after it resolves (see the awaits below), so canvas text never
// rasterises with a fallback face.
const fontsReady = loadFonts();
// boot breadcrumb: the lobby is up (a later 'create' with no frames after it = a start crash)
bootMark(SAFE_MODE ? 'lobby (safe mode)' : 'lobby');

// Text rasterises at RES by default (Phaser forces resolution 1 when a style leaves it
// unset), so HUD type stays crisp on the RES× canvas.
if (RES !== 1) {
  type StyleProto = { setStyle: (s: unknown, u?: boolean, d?: boolean) => unknown; resolution: number };
  const proto = Phaser.GameObjects.TextStyle.prototype as unknown as StyleProto;
  const setStyle = proto.setStyle;
  proto.setStyle = function (this: StyleProto, style: unknown, updateText?: boolean, setDefaults?: boolean) {
    const out = setStyle.call(this, style, updateText, setDefaults);
    if (!this.resolution) this.resolution = RES;
    return out;
  };
}

function launch(): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    // RES× the 960×540 design grid (src/game/res.ts): a sharp canvas on high-DPI panels
    width: 960 * RES,
    height: 540 * RES,
    backgroundColor: '#0a0a0f',
    scale: {
      // EXPAND: 960×540 is the MINIMUM logical view; wider phones / taller tablets grow
      // the view instead of letterboxing (no black bars). HUD re-anchors via layout.ts;
      // at exactly 16:9 it is identical to the old FIT layout.
      mode: Phaser.Scale.EXPAND,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    // Mipmaps for the power-of-two art (character sheets, floor/wall tiles): the Meshy
    // renders are drawn ~2× smaller than their source, so this keeps them crisp, not shimmery.
    // antialiasGL off on the RES× canvas: 4× MSAA buffers at 2346×1080 are ~80 MB of GPU
    // memory for edges that are already sharp at 2× — iOS WebKit killed the page on start.
    render: { mipmapFilter: 'LINEAR_MIPMAP_LINEAR', antialiasGL: RES <= 1 },
    scene: [GameScene],
    pipeline: { [CinematicFX.KEY]: CinematicFX } as unknown as Phaser.Types.Core.PipelineConfig,
  });
  // boot breadcrumbs: if iOS kills the page, the last stage reached survives in storage
  game.canvas?.addEventListener('webglcontextlost', () => bootMark('webgl-context-lost'));
  // leaving the page any way (reload, navigation): hand the GPU memory back first
  window.addEventListener('pagehide', () => releaseGpu(game), { once: true });
  // pointers report DESIGN units (canvas px ÷ RES): every hit test / stick stays as written
  if (RES !== 1) {
    const sm = game.scale;
    const tx = sm.transformX.bind(sm);
    const ty = sm.transformY.bind(sm);
    sm.transformX = (pageX: number): number => tx(pageX) / RES;
    sm.transformY = (pageY: number): number => ty(pageY) / RES;
  }
  return game;
}

// Debug params skip the lobby and go straight to solo.
//   ?daily            → today's seeded daily challenge
//   ?seed=<str>       → replay a specific seed (e.g. share/verify a run)
//   ?mode=extraction|defend → A8 objective mode (default endless)
//   ?ext              → jump straight to the open extraction exit (any mode)
//   ?zoo/?wave/?at/?wpn/?solo/?hp → normal (unseeded) solo playtest
const qs = new URLSearchParams(window.location.search);
// ?bench (or a VITE_BENCH=1 build, for the native app where there is no URL bar) runs the
// automated performance benchmark (GameScene: wave-12 horde, auto-fire, FPS log).
if (import.meta.env.VITE_BENCH === '1' && !qs.has('bench')) qs.set('bench', '1');
const debug = ['zoo', 'wave', 'at', 'wpn', 'solo', 'daily', 'seed', 'mode', 'ext', 'hp', 'bench', 'cod'].some((k) => qs.has(k));

// Automated co-op playtest (no lobby clicks): ?coop=host:CODE waits for one guest then
// starts a 2-player match; ?coop=guest:CODE joins and starts when the host does. The
// native app has no URL bar, so a VITE_COOP=guest:CODE build does the same there.
const coop = qs.get('coop') ?? (import.meta.env.VITE_COOP as string | undefined);
if (coop) {
  const [role, code] = coop.split(':');
  const expose = (g: Phaser.Game): void => void ((window as unknown as { __deadlight?: Phaser.Game }).__deadlight = g);
  if (role === 'host') {
    let launched = false; // #35: later joins (rejoin / late join) must not restart the match
    void createHost(code, {
      onJoin: (slot) => {
        console.log('COOP host: guest joined ' + code + ' slot ' + slot);
        if (launched) return;
        launched = true;
        // give the guest's data channel a beat to open (a human clicks START later in the lobby)
        setTimeout(() => {
          const dmap = qs.get('map') === 'metro' ? 'metro' : 'facility';
          hostNet.start(2, dmap);
          setSession({ role: 'host', net: hostNet, players: 2, map: dmap });
          void fontsReady.then(() => expose(launch()));
        }, 1500);
      },
    }).then((n) => {
      hostNet = n;
      console.log('COOP host ready ' + code);
    });
  } else {
    void createGuest(code, {
      onStart: (_n, map) => {
        console.log('COOP guest: match started ' + code + ' on ' + (map ?? 'facility'));
        setSession({ role: 'guest', net: guestNet, you: guestNet.you, map });
        void fontsReady.then(() => expose(launch()));
      },
    }).then((n) => {
      guestNet = n;
      console.log('COOP guest connected, slot ' + n.you);
    }).catch((e) => console.log('COOP guest FAILED ' + String(e)));
  }
} else if (debug) {
  const seedParam = qs.get('seed');
  const seed = seedParam ?? (qs.has('daily') ? dailySeedString(todayYYYYMMDD()) : undefined);
  const modeParam = qs.get('mode');
  const mode: GameMode | undefined =
    modeParam === 'extraction' || modeParam === 'defend' ? modeParam : undefined;
  setSession({ role: 'solo', seed, mode });
  // Debug/playtest runs only: expose the game so automated playtests can read state.
  void fontsReady.then(() => ((window as unknown as { __deadlight?: Phaser.Game }).__deadlight = launch()));
} else {
  // #35 invite links: ?join=CODE on the web, deadlight://join?code=CODE in the app
  const joinParam = (qs.get('join') ?? '').toUpperCase().slice(0, 4);
  const start = (join?: string): void => {
    showLobby({ join }).then(async (cfg) => {
      setSession(cfg);
      await fontsReady;
      launch();
    });
  };
  void appLaunchJoin().then((fromApp) => start(joinParam || fromApp || undefined));
}
