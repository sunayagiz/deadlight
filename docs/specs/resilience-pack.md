# Resilience & polish pack — spec

**Issue:** #45 (umbrella) · one branch + PR per part (`feat/rp-<part>`)
**Status:** Done (2026-11-29) — parts 1–4 merged (#46 #47 #48 #49), part 5 in this PR
**Why:** after the content pack (#35) and 2.5D (#43), a review of the game found that what breaks a phone co-op night is not missing content. It is the moments where the game falls apart:
- a dead player stares at their own corpse;
- a phone call kills a solo run;
- the host locking their phone ends everyone's run.

The metro also had no quest of its own. Patron: "hepsini yap".

## Part 1 — Polish
- **Spectate:** fully dead in co-op → the camera, the vision (line of sight) and the ears follow a living teammate. Tap / click / gamepad L1·R1 / ←→ switches teammate. HUD: "WATCHING <name>".
- **Wall glow while firing:** each survivor's fire drives a smoothed envelope (rise ~0.18 s, fall ~0.35 s, so it stays far under 3 Hz). The 2.5D walls get a steady warm glow during sustained fire instead of strobing.
- **3D doors:** an opening door rolls up into the ceiling (its block's bottom lifts over ~0.6 s) with dust. The flat door sprite is hidden in 3D mode.
- **Run log:** every run records:
  - map, mode, difficulty, wave, kills, time;
  - the room it ended in;
  - what downed you last (`PlayerState.lastHitBy`, a sim field).

  The last 20 runs are kept in localStorage `deadlight.runs.v1`. PROGRESS → RUNS shows the last 10, plus your deadliest enemy and room.
- **Share card:** a SHARE button on the end screen. It draws a 1080×1350 PNG: the last frame, ☠ DEADLIGHT, wave / kills / time / map, and the seed when it is a seeded run. It goes out through the Web Share API with the file attached; the fallback is a download.

## Part 2 — Resume (solo)
At the start of every wave a solo run saves the whole sim state: a snapshot plus the seed / rng state, the map, mode and difficulty. It is stored in localStorage `deadlight.resume.v1`. The lobby then shows CONTINUE (wave N · map). The save is cleared on game over, win or quit-to-lobby. A version check drops saves from an older build.

## Part 3 — Host migration (co-op)
Guests already hold the host's full snapshot. When the host times out (HOST_TIMEOUT_MS), the lowest connected slot becomes the new host:
- it rebuilds the sim from its last snapshot;
- it opens room `<CODE>-<epoch>`;
- the other guests reconnect to it;
- the old host's slot turns `away`.

The epoch travels in snapshots, so everyone agrees on it. If no guest is left, the old "HOST LEFT" screen stays.

## Part 4 — Metro: LAST TRAIN + the train
- **The train:** a train runs the track bed every ~90 s from wave 3 on. First a horn and a growing headlight glow (6 s warning, red signal lamps), then a fast pass that kills every zombie on that line. Players on the line are downed. It is all sim data, so co-op agrees on it.
- **LAST TRAIN** (endless mode on the metro):
  1. turn on the power;
  2. throw the two switch levers (one per line);
  3. find the 3 coupling parts;
  4. couple the rescue car at the depot;
  5. hold the depot while it charges;
  6. board → WIN.

## Part 5 — Android
Capacitor Android: same web build, landscape full-screen, the icon / splash from the iOS art. Debug APK built and tested on an emulator.

## Success criteria
- Each part: typecheck + all tests green, CI green.
- Muted headless Chrome screenshots I checked myself.
- Co-op parts proven with a real multi-browser run.
- perf ≤ +1 ms/frame.
- Installed on Patron's iPhone (install only, never launched).

## Outcome (2026-11-29)
| Part | PR | What landed |
|---|---|---|
| 1 Polish | #46 | spectate a teammate; a steady wall glow during sustained fire; 3D roll-up doors; run log + PROGRESS → RUNS; end-of-run share card (iOS share sheet) |
| 2 Resume | #47 | an interrupted solo run continues (wave-start / app-hidden / quit saves; bit-identical restore) |
| 3 Host migration | #48 | a dropped host hands the room to the next guest; the old host rejoins as a guest. Also fixed: guests crashed on the Facility since the main quest landed |
| 4 Metro | #49 | the live line's train (from wave 3, every 90 s); LAST TRAIN main quest |
| 5 Android | this PR | Capacitor Android app (landscape, deep links, icons / splash from the iOS art); debug APK; tested on an emulator |

Game Center still waits on the App Store Connect record (Patron + Sunay).
