# Gunplay pack — spec

**Issue:** #55 · branch `feat/gunplay`
**Status:** Done (2026-11-29)
**Why:** Patron: "atış mekaniklerini geliştir".

## What was wrong / missing (the diagnosis)
1. **Shots through a body did not register.** A round moves 15–19 px per 60 Hz tick and
   was only tested at its end point, so it could step clean over a small body. Measured
   on the old code (rounds whose path crosses the body, every offset and phase):
   runner @1000 px/s 11 %, stalker @1150 12.5 %, hound @1050 7.7 %, shambler @900 4.2 %
   never hit. A crowd also took the round on whichever zombie was listed first, not the
   nearest one.
2. Every gun was a laser with uniform random jitter: nothing rewarded controlled fire,
   and a shotgun blast could randomly clump or leave a hole in its cone.
3. No penetration: a corridor of zombies played like a single zombie.
4. Touch / gamepad auto-aim pointed at where a zombie *is*; a runner crossing at range
   was behind the round by the time it got there.
5. On the 3D cast (#51) the held gun never moved when it fired.

## Decisions
- **Swept hits (sim, `combat.ts`).** A player round tests the whole segment it flew this
  tick (`vel · dt`: every round is spawned before `updateBullets`, so the start is exact)
  against each body's circle (`segCircle`), nearest first; bodies past the first solid on
  the segment are out (`wallEntry`, Liang–Barsky). Only computed when a body is on the
  segment. B10 lag compensation still rewinds the circle, not the round. Hostile rounds
  keep the point test (they are slow). Walls are ≥ 24 px thick and a round moves ≤ 19 px,
  so rounds themselves can't skip a wall.
- **Penetration.** `WeaponDef.pierce`: Machine Gun 1, Minigun 1, Death Machine 2 extra
  bodies; each body costs `PIERCE_FALLOFF` (0.65) of the damage; armour (`bulletResist`),
  shielded elites and bosses stop the round; `BulletState.hit` keeps the ids it went
  through so a round never hits a body twice while inside it.
- **Shotgun pattern.** Pellet 0 dead on the aim; the others fanned evenly across the
  spread, jittered within ±35 % of their slot (`shotOffset`). Heat never changes it.
- **Controlled fire.** `PlayerState.heat` 0..1; each shot adds `WeaponDef.heat`; it
  settles at `HEAT_COOL` once `HEAT_HOLD` has passed without firing. A single-round gun's
  spread is `spread × (FIRST_SHOT_SPREAD + (1 − FIRST_SHOT_SPREAD) × heat)`: a cold first
  shot uses 30 %, held fire opens to exactly the old spread — never looser than before,
  so holding the trigger (touch auto-fire) is not nerfed. A steady shot (heat ≤ 0.2,
  single round) carries `aim: 1` and its headshot chance × `STEADY_CRIT` (1.5).
- **Lead aim (input only, `aimassist.leadPoint`).** Target choice is unchanged (true
  positions, sticky); the aim point is the intercept of the round (bullet speed) with the
  zombie's velocity, ≤ 0.6 s of flight. The reticle stays on the zombie. Melee: no lead.
- **Feel (render only).** The 3D gun slides back (`GUN_KICK_BACK` 0.2 of its length) and
  flips its muzzle up (`GUN_KICK_FLIP` 0.3 rad) on the shot, scaled by the gun's
  `recoil`, settling in ≈ 0.15 s — for teammates too (their shots are detected as
  before). The desktop crosshair grows four ticks at the edge of the current spread
  (pellets: the true cone; single rounds read at 2×). The last fifth of a box magazine
  ticks a light click with each shot, rising in pitch. (Dry fire on an empty gun already
  clicked.)

## Not done (on purpose)
- Per-weapon stopping power / knockback: changes how the horde closes in; needs a
  playtest, not a guess.
- Moving-accuracy penalty: on touch the left thumb is always moving.

## Verified
- `tests/sim/gunplay.test.ts` (14): no tunnelling at any offset / phase for runner,
  stalker, hound; nearest body first; nothing behind a wall; pierce + falloff; never the
  same body twice; armour / boss stop it; pattern; heat build / settle; steady crit.
  `tests/game/aimassist.test.ts` +3: a round at the lead meets a crossing runner, at the
  runner it misses by > 10 px; no lead still / head-on; capped.
- Headless Chrome (muted): Machine Gun into a line of three: 180 / 117 / 0 damage
  (9 rounds × 20, × 13 through, stopped); pierced bodies flash and bleed; shotgun kick
  stills (muzzle 7 px back and up at peak); crosshair ticks 12 → 20 px cold → held SMG,
  back to 12 after letting go; seven low-mag ticks 1.35 → 1.69 pitch; lead 44 px on a
  runner crossing 300 px away (pistol); flat sprites mode: no errors.
