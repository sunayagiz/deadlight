---
title: iOS mobile — native iPhone build
date: 2026-11-28
domain: creative
type: enhancement
priority: high
breaking: false
parent-spec: docs/specs/ios-mobile.md
touched-files: [package.json, package-lock.json, capacitor.config.ts, ios/**, index.html, src/main.ts, src/platform/**, src/game/**, src/net/lobby.ts, tests/**]
---

# iOS mobile: implementation plan

**Goal:** see `docs/specs/ios-mobile.md`. Deadlight becomes a native iOS app
that plays touch-only end to end, and desktop web does not change.

**Ground rules:**
- `src/sim/` is never touched.
- Every task has to keep `typecheck` + `test` + `build` green before its commit.
- Visual tasks are checked with a headless mobile screenshot (956×440 touch
  viewport) *and* a 16:9 desktop screenshot before committing.
- Device tasks are checked on the iPhone 18 Pro Max.

**Baseline (2026-11-28):** 276 tests across 40 files, all green. Build is
1.41 MB (383 kB gzip). Toolchain:
- Xcode 27.2;
- iPhone 18 Pro Max paired over devicectl;
- signing team `T32Q6RRC25`;
- Capacitor 8.6.3 is the latest release.

## Phase 0: pipeline proof (de-risk first)
- [ ] **T1: Capacitor scaffold**
  - Add `@capacitor/core`, `cli` and `ios` 8.x.
  - Write `capacitor.config.ts`: appId `com.ogg.deadlight`, appName
    `Deadlight`, webDir `dist`, `ios.scrollEnabled=false`,
    `contentInset='never'`.
  - Run `npx cap add ios`.
  - Add the npm scripts `ios:sync` (build + `cap sync ios`) and `ios:device`
    (xcodebuild + devicectl install).
  - Commit: `chore(ios): capacitor 8 shell`
- [ ] **T2: native config**
  - Landscape-only, `UIRequiresFullScreen`, status bar hidden.
  - Home indicator auto-hide through a `CAPBridgeViewController` subclass.
  - Minimum iOS 16.
  - **Verify:** the current build installs and boots on the device.
  - Commit: `feat(ios): landscape fullscreen native config`

## Phase 1: fill the screen
- [ ] **T3: `src/game/layout.ts` (TDD)**
  - Pure helper: view size + safe insets → anchored points
    (`left/right/top/bottom/center`).
  - Tests: the identity case at 960×540, a 2.17:1 phone, and safe-area
    offsets.
  - Commit: `feat(game): edge-anchored HUD layout helper`
- [ ] **T4: `Scale.EXPAND` + HUD migration**
  - Switch `main.ts` to EXPAND.
  - Replace the hard-coded screen coordinates in `GameScene.ts` (HUD,
    minimap, overlays, darkness render texture) and `touch.ts`.
  - Re-layout on `scale.resize`.
  - Read safe areas from `env(safe-area-inset-*)` via CSS vars.
  - **Verify:** the 16:9 desktop screenshot matches `main`, and the phone
    screenshot has no bars.
  - Commit: `feat(game): expand to fill wide screens`

## Phase 2: touch-complete flow
- [ ] **T5: UI consumes touches**
  - Shop/perk/HUD hits are claimed before `TouchControls` starts a stick.
  - Test the hit routing.
  - Commit: `fix(touch): ui taps never start the aim stick`
- [ ] **T6: mobile shop + perk draft**
  - Compact shop that fits 440 pt (two columns).
  - Pick, reroll and banish sized for thumbs.
  - **Verify:** screenshots.
  - Commit: `feat(game): landscape-phone shop and perk layout`
- [ ] **T7: game over**
  - `PLAY AGAIN`, `LOBBY` and `COPY SEED` tap buttons. The R key still works
    on desktop.
  - Commit: `feat(game): tappable game-over actions`
- [ ] **T8: weapon bar + build on touch**
  - Tap a slot to switch weapons.
  - Build placement follows the aim stick and releasing places.
  - Test the input mapping.
  - Commit: `feat(touch): weapon slots and stick-aimed building`
- [ ] **T9: pause**
  - HUD pause button plus a pause overlay.
  - Solo auto-pauses on app background (`@capacitor/app`, and
    `visibilitychange` on the web).
  - Co-op host/guest background messaging.
  - Commit: `feat(game): pause and background handling`
- [ ] **T10: landscape lobby**
  - Two-column or scrolling layout inside the safe area.
  - Uppercase code keyboard.
  - **Verify:** screenshots.
  - Commit: `feat(lobby): landscape phone layout`

## Phase 3: mobile feel + performance
- [ ] **T11: `src/platform/`**
  - Adapter for haptics (no-op on the web), lifecycle and safe area.
  - Wire the haptic events from the spec §4 table (render layer only).
  - Test the no-op on the web.
  - Commit: `feat(platform): native adapter and haptics`
- [ ] **T12: iOS gesture hardening**
  - No callout, selection, double-tap zoom or bounce.
  - 44 pt minimum touch targets.
  - Audio unlock and silent-switch behaviour checked in WKWebView.
  - Commit: `fix(ios): gesture and audio hardening`
- [ ] **T13: performance**
  - `?fps` overlay.
  - Measure wave 10+ on the device.
  - If below 55 fps: render-rate cap, particle trims and darkness RT
    resolution.
  - Commit: `perf(mobile): hold 55+ fps at wave 10`
- [ ] **T14: icon + launch screen**
  - Generated Deadlight art in every iOS icon size, plus the splash.
  - Commit: `feat(ios): app icon and launch screen`

## Phase 4: prove it
- [ ] **T15: co-op cross-play**
  - iPhone app ↔ Mac browser, both directions, waves 1–3.
  - Cellular ↔ Wi-Fi for the TURN path.
  - Fix whatever breaks.
  - Commit: `test(net): mobile cross-play verified`
- [ ] **T16: full touch-only run on the device**
  - Covers every success criterion in the spec.
  - Update `README.md` (iOS build steps) and `docs/DEPLOY.md`.
  - Commit: `docs(ios): build and install guide` (`closes #22`)

## Spec ↔ plan check
| Spec item | Tasks |
|---|---|
| §1 Native shell | T1, T2, T14 |
| §2 Display | T3, T4 |
| §3 Touch-complete flow | T5–T10 |
| §4 Mobile feel | T11, T12 |
| §5 Performance | T13 |
| §6 Co-op | T15 |
| Success criteria | T16 |

## Done check
- [ ] Every task is ✓ and committed; `feat/ios-mobile` is merged to `main` and
      the branch is deleted (remote + local).
- [ ] Every success criterion in the spec is proven on the real device.
- [ ] Desktop web is unchanged (16:9 screenshot matches `main`), and CI is green.
