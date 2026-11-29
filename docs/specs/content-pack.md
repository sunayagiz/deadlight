# Content & Progression Pack — spec

**Issue:** #35 (umbrella) · one branch + PR per part (`feat/cp-<part>`)
**Status:** Done (2026-11-29) — all seven parts merged (PRs #36–#41 + the metro PR)
**Why:** the feel pack (#33) made the game feel good, but research (genre reviews,
retention write-ups, COD Zombies / Helldivers / Vampire Survivors analyses) says
players leave wave shooters when (a) there is no reason to come back, (b) late waves
bring nothing new, (c) co-op has no tools to play *together*. Patron: "hepsini yap".

## Architecture rules (unchanged)
- `src/sim/` stays Phaser-free, deterministic (threaded rng, dt-driven), serializable.
  Every new gameplay system is sim data + a pure update function + a snapshot field.
- Progression / cosmetics / settings live in the render + profile layer (localStorage),
  never in GameState. The sim only exposes the run facts they need (stats, events).
- Data-driven: new machine perk / boss / special round / achievement / challenge =
  a row in a table, not a class.
- One-shot inputs go through `sim/inputEdges.ts` (exactly-once delivery).

## Part 1 — Arsenal & machines
- **Throwables** (`sim/throwables.ts`): `frag` (2 per wave, max 4, fuse 1.3 s, blast
  scales with the wave), `molotov` (fire pool 5.5 s), `lure` (beeping decoy: pulls
  every non-boss within 760 px for 6 s, then blows). One THROW slot per player (kind +
  charges); molotov / lure come from the shop and replace frags until spent. Thrown
  objects arc to the aim point, bounce off walls, are serialized. Input: `throwAt`.
- **Machine perks** (`sim/machines.ts`): six vending machines on the map (own names,
  not COD's): IRONHIDE (+100 max HP), QUICKHANDS (reload ×0.5), LIFELINE (revive ×2
  speed; solo +1 self-revive), HAIRTRIGGER (+25% fire rate), STRIDE (+12% speed, dash
  cooldown ×0.6), DEADEYE (headshot chance 12→30%). Per player, max 4, need power
  (LIFELINE doesn't). Going down loses the most recent one.
- **Element rounds**: the first Pack-a-Punch of a weapon rolls FIRE (burn DoT),
  FROST (slow) or SHOCK (chain to 2 more). `state.papElem`, bullets carry `elem`,
  enemies carry `burn/chill` timers, shock chains logged for the render.

## Part 2 — Rounds, bosses, difficulty
- **Special rounds** (`state.special`): dogs (existing), BLACKOUT (lights die,
  stalker-heavy, faster), FOG (vision shrinks, runner-heavy, spawn sight shorter),
  RUSH (runners + stalkers ×1.4, faster). Fixed schedule over a 30-wave cycle;
  each clear drops a Max Ammo.
- **Bosses** 2 → 5: BUTCHER (telegraphed charge + cleave), BROODMOTHER (summons +
  acid pools), WARDEN (armoured; expanding shockwave ring you must dash through +
  hurled debris). Rotation bloater → butcher → screamer → broodmother → warden.
  Art via the Meshy pipeline (tools/art).
- **Difficulty** EASY / NORMAL / HARD / HARDCORE (`state.difficulty`): enemy HP,
  damage, wave size, self-revives, XP multiplier. Chosen in the lobby; host decides.

## Part 3 — Progression (`src/game/progress/`)
- Profile v2 (migrates v1): XP + level (1–60, curve 400 + 150·(n−1)), lifetime stats,
  per-weapon kills (mastery I–V → weapon camo tints), 36 achievements, daily (3) and
  weekly (3) challenges seeded by date, cosmetics (tracer / flashlight / outfit tints,
  titles), level-gated loadouts (two new: DEMOLITION, MARKSMAN).
- Run summary: XP breakdown + level-ups + unlocks on the end screen; in-run toasts for
  achievements / challenge completion.
- PROGRESS screen in the lobby (Profile · Challenges · Achievements · Armory · Style).
- Save transfer code (copy / paste) so progress moves between devices and the web.
- Game Center bridge: not built yet — it needs an App Store Connect record first
  (needs Patron + Sunay: App Store decision). Progress is local until then.

## Part 4 — Co-op
- **Quick chat**: 8 phrases (`input.chat`, `state.chats` rolling log) — speech bubble,
  voice line, feed. Touch: hold PING → wheel. Keys: hold C → wheel.
- **Voice lines**: survivor barks (reload, frag out, I'm down, thanks, boss, multi-kill,
  low HP, wave clear …), two voices, generated with TTS, positional for teammates.
- **Invite link**: host screen shares `…/?join=CODE`; opening it lands in JOIN with
  the code; the iOS app registers `deadlight://join?code=CODE`.
- **Reconnect + late join**: guests carry a persistent client id; a dropped guest's
  slot is held (player marked `away`, ignored by enemies) and handed back on rejoin;
  a new guest can join a running match into a free slot. Guests auto-retry for 60 s;
  a host loss shows a clear end screen.

## Part 5 — Device
- Volume sliders: master / music / effects / voice.
- Gamepad (Gamepad API, own poller): twin-stick + buttons, menu navigation in the
  lobby, shop / draft / game-over navigation in game.

## Part 6 — Main quest "THE SIGNAL" (endless mode, map 1)
Power → find 3 transmitter parts (seeded spots) → build at the warehouse bench →
turn both sewer valves within 8 s (two players, or one fast one) → the vault door
opens → defend the transmitter 75 s → final boss → evac hold 10 s = WIN.
Also at the bench: a SENTRY TURRET buildable (2 parts) → placeable from the shop.

## Part 7 — Second map "BLACKWATER METRO"
`MapId` + `buildMap(id)`; every map-specific table (rooms, floors, lamps, reverb,
surfaces, decals, props, buyables, quest) moves onto `MapDef`. Subway station:
ticket hall, platforms, train cars as cover, tunnels, flooded line, depot. Host picks
the map; the id travels in the start message.

## Success criteria
- All parts merged to `main`, typecheck + all tests green, CI green.
- Each part verified in headless Chrome (`--mute-audio`, `?mute&diag`) with
  screenshots I checked myself; iOS WebKit check via the simulator for the iOS-only
  bits; perf ≤ +1 ms/frame per part (A/B profile).
- Installed on Patron's iPhone after each part (install only, never launched).

## Outcome (2026-11-29)
| Part | PR | What landed |
|---|---|---|
| 1 Arsenal & machines | #36 | frag / molotov / lure, six perk machines, element rounds (Pack-a-Punch) |
| 2 Late-game variety | #37 | fog / blackout / rush rounds, three new bosses with telegraphed attacks, difficulty tiers |
| 3 Progression | #38 | levels 1–60, cosmetic unlocks, loadout unlocks, weapon mastery, 38 achievements, daily + weekly challenges, save transfer code |
| 4 Co-op | #39 | quick-chat wheel + voice lines, invites / app links, rejoin into the same slot, late join, host / guest watchdogs |
| 5 Device | #40 | master / music / sfx / voice volume, full gamepad play + menu navigation |
| 6 THE SIGNAL | #41 | the Facility main quest (parts → bench → valves → vault → defend → boss → evac) + sentry turret |
| 7 BLACKWATER METRO | this PR | second map: ticket hall, platforms, track bed with train cars, flooded line, service room, depot; map picker in the lobby, the host's map reaches every guest |

Still waiting on Patron: Game Center leaderboard / achievements and iCloud save need an
App Store Connect record for `com.ogg.deadlight` (a joint App Store decision with Sunay).
Until then achievements and the leaderboard stay local, and the save transfer code
moves progress between devices.
