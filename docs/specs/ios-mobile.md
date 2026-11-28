# iOS Mobile Spec: native iPhone build

**GitHub issue:** #22 · **Branch:** `feat/ios-mobile`
**Status:** Done (2026-11-28). Shipped on `feat/ios-mobile`; see plan → Results.
**Depends on:** A10 twin-stick touch controls (already on `main`)
**Decision:** This lifts the design-spec §5 v1 non-goal "No mobile/touch
support". A10 already started down that path, and on 2026-11-28 Patron decided
to ship an iOS build.

## Problem Statement

Deadlight runs in a phone browser, but it does not feel like a mobile game:

- `Scale.FIT` locks the view to 16:9, so a ~19.5:9 iPhone in landscape shows
  wide black pillarbox bars on both sides.
- Safari chrome (URL bar, toolbar, tips) eats the screen, and there is no
  landscape lock.
- Several flows are keyboard-only or overlap with the touch controls (measured
  on an iPhone 17 Pro Max landscape viewport):
  - the game-over screen says "[R] restart" and has no tap path;
  - the between-wave shop is taller than a landscape phone, so its bottom rows
    are cut off;
  - a tap on a shop row is also read as the aim stick, so you fire while
    buying;
  - the weapon HUD text slides under the shop;
  - the lobby (8 stacked buttons) does not fit a landscape screen.

**Goal:** ship Deadlight as a native iOS app (installable on a real iPhone, and
later TestFlight). It should play like a real mobile game end to end, using touch
only. The desktop web build must stay exactly as it is today.

## Approach

**Capacitor 8** wraps the existing Vite `dist/` in a native iOS shell
(WKWebView). The web build stays the single source of truth: one codebase serves
desktop web, mobile web and the iOS app.

Alternatives we rejected:
- **Native rewrite (Swift/SpriteKit):** throws away about 8k lines of tested
  sim and netcode.
- **PWA only:** no App Store, no TestFlight, weaker fullscreen and orientation
  control, and no haptics.

### Architecture rules (unchanged and enforced)
- `src/sim/` stays Phaser-free and is not touched by this work. Everything here
  lives in the render, input and platform layers.
- Native-only features go through a small `src/platform/` adapter (haptics,
  app lifecycle, safe area). It is a no-op on the web, so desktop and browser
  behaviour does not change.

## Scope

### 1. Native shell
- Capacitor 8 (`@capacitor/core`, `cli`, `ios`) plus the `app`, `haptics`,
  `status-bar` and `splash-screen` plugins.
- The `ios/` Xcode project is committed.
- Bundle id `com.ogg.deadlight`, display name **Deadlight**, minimum iOS 16.
- Landscape-only (left and right), full screen, status bar hidden, home
  indicator auto-hidden, `UIRequiresFullScreen`.
- WebView: no scroll or bounce, no long-press callout or text selection, no
  double-tap zoom.
- App icon and launch screen use Deadlight branding (generated art, not drawn
  by hand).

### 2. Display: fill the screen
- Switch to `Scale.EXPAND`. The logical 960×540 stays the *minimum* view; wider
  phones get extra width instead of black bars.
- HUD elements anchor to screen edges through a single layout helper:
  - it reads `scale.width/height` plus the safe-area insets (Dynamic Island /
    notch side in landscape);
  - it replaces the ~46 hard-coded 960/540/480/270 screen-space coordinates in
    `GameScene.ts` and `touch.ts`.
- Full-screen layers (darkness render texture, damage/flash overlays, dim
  layers) resize with the view.
- At exactly 16:9 the layout is pixel-identical to today, so desktop does not
  change.

### 3. Touch-complete game flow (no keyboard anywhere)
- **Game over:** tappable `PLAY AGAIN` and `LOBBY` buttons, plus a tappable
  "copy seed".
- **Shop:** a compact layout that fits a 440 pt-tall landscape screen (two
  columns or scroll). UI taps are consumed before the sticks see them, so no
  firing while buying.
- **Perk draft:** pick, reroll and banish are all thumb-sized and verified by
  tap.
- **Weapons:** tap a slot in the weapon bar to switch to it directly; `WPN`
  stays as the cycle button.
- **Build mode (A7):** on touch, the placement preview follows the aim stick
  and releasing the stick places the deployable. A tap no longer places at the
  finger position, which used to start the stick too.
- **Pause:**
  - a pause button on the HUD;
  - a solo run auto-pauses when the app goes to the background;
  - in co-op the host sees "leaving pauses the room" and guests get a
    reconnect grace period.
- **Lobby:** a landscape-friendly layout (two-column or scrolling, inside the
  safe area). The join-code field uses an uppercase keyboard
  (`autocapitalize="characters"`, no autocorrect).

### 4. Mobile feel
- Haptics (render layer only, through `src/platform/`):
  - light: shot (rate-limited), purchase and pickup;
  - medium: dash and damage taken;
  - heavy: boss telegraph, death and Nuke.
- Touch buttons are at least 44 pt (Apple HIG) after scaling. Stick zones
  re-anchor to the safe area.
- Audio unlocks on the first touch (already in place, verified in WKWebView).
  Audio respects the silent switch (ambient session).

### 5. Performance
- Target is ≥ 55 fps sustained at wave 10+ with a full horde on the iPhone 18
  Pro Max. The 60 Hz fixed sim is unchanged; render may run at ProMotion 120 Hz.
- A debug FPS overlay (`?fps` or a settings toggle) is used to measure on the
  device.
- If the target is missed: cap the render rate at 60, trim particles and blood
  pooling on mobile, and lower the darkness render-texture resolution.

### 6. Co-op on mobile
- PeerJS/WebRTC runs inside WKWebView (supported since iOS 14.3).
- Cross-play is a requirement: iPhone app ↔ desktop browser, in both
  directions, using the same broker prefix and protocol.

## Out of scope (later)
- App Store submission. This is a joint Sunay + Patron decision, made
  separately.
- Android build (Capacitor makes it cheap later).
- Game Center, achievements, IAP and ads.
- MFi/Bluetooth controller support (Gamepad API).
- Moving `localStorage` to native Preferences. The WKWebView origin persists
  fine for now.

## Success Criteria
- [ ] The app installs and launches on the iPhone 18 Pro Max. It runs
      landscape, full screen, with no browser chrome, no black bars, and the
      HUD inside the safe areas.
- [ ] A full solo run can be played start → death → restart with touch only:
  - move, aim and fire, dash;
  - doors, Mystery Box, wall-buy;
  - shop buy, perk pick/reroll/banish;
  - weapon switch, build placement, Zed-Time;
  - pause and resume.
- [ ] Co-op works in both directions: iPhone hosts and the Mac browser joins,
      then the Mac hosts and the iPhone joins. Waves 1–3 are played without
      desync.
- [ ] ≥ 55 fps sustained at wave 10+ on the device, measured with the FPS
      overlay.
- [ ] Desktop web is unchanged:
  - `npm run typecheck`, `npm test` (276 + new tests) and `npm run build` are
    green;
  - a 16:9 desktop screenshot matches `main`.
- [ ] Haptics fire on a real device and audio plays after the first tap.

## Test Strategy
- **Unit (vitest):**
  - the layout helper (anchoring, safe-area math, the identity case at 16:9);
  - the shop/perk hit-test consuming touches;
  - the platform adapter no-op on the web.
- **Headless mobile emulation (puppeteer-core + Chrome, touch + 956×440
  viewport):** screenshots of the lobby, in-game, shop, perk draft and game
  over, checked before anything ships.
- **Real device:**
  - `xcodebuild` (team `T32Q6RRC25`) → `devicectl install` on the iPhone 18
    Pro Max;
  - a scripted launch, then a manual full run;
  - an FPS readout at wave 10+.
- **Co-op:** the iPhone app ↔ the Mac browser on the same Wi-Fi, and
  cellular ↔ Wi-Fi for the TURN path.

## Decision log

### 2026-11-28: simplified touch controls ("fewer buttons")
Patron asked for simpler mobile play with fewer buttons. Six always-on buttons
(ZED/BLD/WPN/PING/USE/DASH) became one always-on button plus context buttons.

- **Left thumb:** move; push far to sprint. Unchanged.
- **Right thumb:**
  - Hold, without dragging: auto-target the nearest visible zombie (sticky) and
    fire.
  - Drag: manual aim with a ±15° snap onto zombies.
  - "Visible" means on screen with a clear line of sight, so auto-aim never
    reveals hidden zombies. A ring marks the current target.
  - Logic lives in `src/game/aimassist.ts` and is unit-tested.
- **DASH:** the only button that is always on screen (big, bottom-right).
- **USE:** appears only next to something actionable (door, box, wall gun,
  Pack-a-Punch, power) and is labelled with that action. Info-only prompts stay
  as text.
- **ZED:** appears only when the Zed meter is full, with a pulse.
- **PING:** shown only in co-op, small, next to pause.
- **WPN removed:** switch weapons by tapping the weapon chips.
- **BLD removed:** Barricade and Shock Trap are touch-only shop cells. They
  drop on the nearest free spot in front of the player and the sim's
  cost/cap/range rules still apply.
- Onboarding tips and the ZED label use touch wording on touch devices.
- Keyboard/mouse play is unchanged. `src/sim/` is untouched.

### 2026-11-28: new art, bigger flashlight, slower pace, right-thumb-only fire
Patron asked for redrawn characters (Meshy or ChatGPT), a larger flashlight area,
a slightly slower game and "no firing unless the right thumb is down".
- **Fire rule (bug fix):** touch input used to read Phaser's `activePointer.isDown`,
  so the LEFT thumb (or tapping DASH) also fired and aimed at that finger. Touch now
  overrides it: `fire` is true only while the right thumb is held; with the right
  thumb up the gun/flashlight turn smoothly toward the walk direction.
- **Pace:** `GAME_SPEED = 0.85` scales the wall time fed into the fixed loop (and the
  guest's prediction), so every sim step is still exactly `SIM_DT` — seeded runs stay
  deterministic and balance is unchanged (everything is uniformly 15% slower).
- **Flashlight:** range 340 → 430 px, half-angle 0.62 → 0.74 rad, ambient 70 → 100 px.
  `SPAWN_SIGHT_DIST` was lowered (1.6 → 1.27) so the no-spawn-in-view distance
  stays ≈ 546 px.
- **Art:** every character is a Meshy model (gpt-image concept → rig → walk clip)
  rendered top-down into a 16-frame walk cycle + a death-pose corpse; floor, wall,
  doors, props, weapons and FX regenerated with gpt-image (Meshy nano-banana for the
  few the OpenAI filter refused). Pipeline: `tools/art/README.md`.
- **Follow-up (same day):** Patron found the camera too close → `WORLD_ZOOM` 1.12 → 1.0.
  The "still firing" report came from the auto-playing bench build; as a safety net the
  touch layer now also releases any stick whose finger Phaser no longer reports as down
  (a swallowed touchend can never leave the right stick "held" = firing).
- **Wireless device bench:** the JS console isn't streamed over a Wi-Fi devicectl
  connection, so `?bench` also stores its result in localStorage (`deadlight.bench`),
  pulled from the app container with `devicectl device copy from --domain-type
  appDataContainer`. iPhone 18 Pro Max with all the new art: 60 fps, p99 16.9 ms,
  worst 17.2 ms, 33 zombies (wave 12).

### 2026-11-28: weapon feel + quality pass (#29)
- **Magazines/reload:** per-weapon `mag` + `reloadTime` (tube-fed shotguns load per
  shell). Auto-reload when empty or when a ≤40% mag idles 1.1 s; [R] on keys. On touch
  there is deliberately NO reload button (the weapon panel sits under the move thumb) —
  reloads are automatic. `ammo[id]` stays the total for limited weapons so every refill
  path is untouched; PaP enlarges mags.
- **Headshots:** 12% of bullet hits ×2 via the sim rng; a rolling `crits` log rides the
  snapshot so every client shows HEADSHOT.
- **Sound:** real CC0 recordings (tools/art/pack_sfx.py, sources in tools/art/README.md),
  2–3 variants per gun + pitch jitter; every one-shot sfx now has ±4% pitch jitter.
- **Input edges (bug fix):** one-shot inputs (dash/buy/use/switch/reload/…) could be
  dropped on frames that ran no sim step (routine with GAME_SPEED 0.85) or applied twice
  (2 steps in a frame, or a guest's stale packet). `sim/inputEdges.ts` latches them until a
  step consumes them, locally and per guest slot. Keyboard one-shots latch on keydown
  events (a sub-frame tap was lost by polling JustDown); key auto-repeat is ignored.
- **Quality pass:** wave banner + announcer line no longer print on top of each other
  (announcer queues behind the banner); minimap draws explored floor, dark rock, key
  buyables and an aim tick, with a wider reveal; captions default off (still in Settings);
  Dragon's Breath pellets no longer each render a rocket + full explosion.

### 2026-11-28: world + feel polish (#31)
Patron: "the game still feels cheap — do all of it", plus a research brief (what to add,
how to grow the map, optimal camera distance; report summarised in the PR).
- **Lighting (`src/game/lightrig.ts`, `lights.ts`):** 50 room lamps, each baked once into
  a small texture with the shadow quads of nearby solids erased (re-baked when a door
  opens). Before power: emergency red / burn barrels / a stuttering tube; the power switch
  stutters each room's colour-coded fluorescent banks on. Flashlights are drawn per frame
  into a half-res texture with live wall/clutter/door/barricade shadows — light no longer
  leaks through rock. Ceiling lamps give low clutter a short shadow behind it (its top
  stays lit); hand-held lights give everything a full shadow (matches line of sight).
  Darkness 0.94 → 0.86 so room shapes read outside the beam.
- **Room identity (`src/game/decor.ts`):** 9 per-room floors, every cover block drawn as
  its real object (cars, crates, lab benches, gurneys, barrels, generators, burn barrels —
  `MapDef.clutter`, footprints follow the art), seeded set dressing (blood trails, papers,
  glass, puddles, oil, bones, cables, grates, hazard paint). All gpt-image (`world.json`).
- **Feel:** solo kill hitstop (2–5 frames, cooldown 0.22 s), 1.15 s wave-clear slow-mo +
  camera push-in, rounds that stop on rock spark/dust/flash with a synth thud/ricochet.
  Hitstop/slow-mo are solo-only: the host's sim is everyone's sim.
- **Camera (`src/game/camera.ts`, from the research):** frame ≥ 1067×600 world px on every
  device (zoom 0.90 phone + desktop), lead the aim (120×90 ellipse; touch by intent, desktop
  30% toward the cursor), time-based smoothing (τ 0.10 / 0.25 s), pull out to 0.80 near a
  boss and 0.85 in hound rounds.
- **2× render (`src/game/res.ts`):** the canvas was 1173×540 stretched 2.44× on the phone.
  It is now RES× (≤ 2, from devicePixelRatio) the 960×540 design grid: cameras zoom by RES,
  pointers are divided by RES at the source (every hit test stays in design units), Text
  and baked glass rasterise at RES. Phaser 3.90's `RenderTexture.resize` keeps the old draw
  projection → the darkness/flashlight textures are re-created, never resized.
- **Pacing:** spawn zones a 550–1600 px walk away are preferred (else the nearest within
  35%); before, the round-robin over every opened zone made most zombies trek 50–100 s.
- **Zombie animation:** Meshy attack clips on the existing rigs (no re-model), rendered with
  a per-frame facing + root-motion lock; the death clip's fall window is found from the
  hips and packed as a strip whose last frame is the corpse. Touching a survivor / winding
  up → attack loop facing them; a kill plays the fall.
- **HUD:** tactical plates (cut corners, amber accent) and slanted segmented gauges replace
  the rounded glass everywhere.

### 2026-11-29: feel pack (#33)
Patron: "how do we make it higher quality and more visceral?" → "do all of it".
- **Sound (`audio.ts`, `audiomix.ts`, `soundscape.ts`):** our own WebAudio voice engine
  on Phaser's context (Phaser built a node chain + Sound object per one-shot). Every sfx is
  placed in the world: stereo pan, distance falloff + air absorption, muffled behind rock /
  closed doors, and the room you stand in sets the reverb (sewer tunnel echo, cave, tiled
  wards, steel warehouse …; synthetic impulse responses, two convolvers crossfaded, ≤3
  cached). Voices capped per group (oldest stolen with a fade). Footsteps per floor surface
  for survivors and the closest zombies; each zombie type has its own idle / attack / death
  voice; teammates' guns are heard where they stand; sewer drips + generator hum beds;
  distant glass / door slams. Low HP or being downed muffles the whole mix; a blast next to
  you dulls everything and rings in your ears; the music ducks. All sources CC0.
- **Hits:** render-only stagger along the shot, blood sprays away from the shooter, lasting
  directional floor splatters + wall splats, headshot kills pop the head. Blasts shove
  enemies outward (sim).
- **World (sim `props.ts`):** 13 red barrels (some paired → chain reactions) and 19 supply
  crates. Solid like barricades (mapSolids + flow-field key), damaged by bullets / blasts /
  melee; crates spill cash + supplies, barrels explode. Only hp crosses the wire.
  Dust in the flashlight beam, sewer ripples, generator steam, lamps that struggle as the
  horde nears (eased, photosensitive-tested).
- **Moments:** per-player run stats with last-hit kill credit → multi-kill callouts and
  end-of-run awards (co-op) / your numbers (solo); damage-direction markers; boss intro
  (camera leans ≤380 px toward it + name card; solo slow-mo).
- **Cost:** all new per-frame JS ≈ 0.2 ms (headless A/B profile at wave 12, 30 zombies).

