# Deadlight

A top-down co-op zombie survival game for the browser and iOS, emphasizing claustrophobic tension and highly responsive combat.

## Overview
Deadlight brings Hades-like combat mechanics into a dark, indoor zombie survival setting. Built for 2–4 players, it uses a host-authoritative P2P netcode model running entirely in the browser without dedicated servers.

## Features
* **Combat-First Mechanics:** Snappy movement, directional dashes with i-frames, hit-stop, and immediate weapon feedback.
* **True Line of Sight:** Raycast-based vision polygons and dynamic lighting. Threats behind closed doors remain strictly hidden.
* **Host-Authoritative Co-op:** WebRTC (PeerJS) integration supporting up to 4 players. 
* **Data-Driven Arsenal:** Weapons, stats, and wave budgets are table-driven for rapid iteration.
* **Real-Time 3D Characters:** Survivors and every zombie type are rigged, animated 3D models (three.js on Phaser's WebGL context) seen in a 3/4 view and lit by the same flashlights, lamps and fire as the world; the sprites stay as the automatic fallback. See `docs/specs/chars3d.md`.

## Architecture & Tech Stack
* **Engine:** Phaser 3 (Arcade Physics) + three.js r162 for the 3D cast
* **Language/Build:** TypeScript, Vite
* **Netcode:** PeerJS (WebRTC), deployed via Cloudflare Pages
* **Map Tooling:** Tiled Editor (JSON tilemaps)

**Core Architectural Rule:**  
To support seamless P2P multiplayer, the game state simulation is strictly decoupled from the Phaser rendering layer. All logic operates on a serializable `PlayerInput` struct with a fixed-timestep update, while Phaser sprites solely handle view interpolation.

## Repository Structure
* `docs/` – Design specifications and slice planning.
* `src/` – Core game logic, state management, netcode, and rendering.
* `public/` – Static game assets (sprites, tilemaps, audio).
* `tests/` – Vitest unit and simulation tests.
* `tools/` – Development utilities and map parsers. `node tools/art/build_chars3d.mjs` rebuilds the game-ready character GLBs (`public/assets/chars3d/`) from the Meshy sources.

## Getting Started

### Prerequisites
* Node.js (v20+)

### Development Setup
```bash
git clone https://github.com/sunayagiz/deadlight.git
cd deadlight
npm install
npm run dev
```
The local development server will start at `http://localhost:5173`.

## iOS app (Capacitor)

The same web build ships as a native iPhone/iPad app (`ios/`, Capacitor 8,
bundle `com.ogg.deadlight`, iOS 16+). It runs landscape-only and full screen,
with safe-area-aware HUD, twin-stick touch controls and haptics. Desktop web is
unchanged.

**Requirements:** macOS with Xcode 26+ and an Apple developer team (set
`DEVELOPMENT_TEAM` in `tools/ios.sh` / the Xcode project to your own).

```bash
npm run ios:sync                       # web build + copy into the iOS project
npm run ios:sim                        # build, install + launch on the booted simulator
npm run ios:device -- <coredevice-id>  # signed build, install + launch on a paired iPhone
xcrun devicectl list devices           # find the coredevice id
```

The first install on a new phone needs that phone registered to the team.
Build once with a device destination plus `-allowProvisioningUpdates
-allowProvisioningDeviceRegistration`, or use Xcode → Run.

**Playtest hooks** (URL params on the web; build-time env for the app):

| Hook | Web | App build | What it does |
|---|---|---|---|
| Benchmark | `?bench` | `VITE_BENCH=1` | Starts a wave-12 horde and logs `BENCH {avgFps,p95,…}` |
| Auto co-op | `?coop=host:CODE` / `?coop=guest:CODE` | `VITE_COOP=guest:CODE` | Hosts or joins a match without the lobby |
| Fast game-over | `?hp=N` | — | Starts the player at N HP to test the game-over flow |

Measured on an iPhone 18 Pro Max: **60 fps avg** at wave 12 with 40 zombies
(p99 frame 17 ms).

## Roadmap
Development is tracked in discrete, functional slices as outlined in [docs/design-spec.md](docs/design-spec.md):
1. Core Combat Feel
2. Zombie AI & Wave Director
3. Map Systems & Vision
4. Co-op Netcode (PeerJS)
5. Arsenal & Loot Systems
6. Mini-bosses
7. Polish & Audio

## License
MIT License - See LICENSE for details.
