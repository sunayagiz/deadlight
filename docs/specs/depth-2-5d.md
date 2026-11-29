# 2.5D depth — spec

**Issue:** #43 · branch `feat/depth-25d`
**Status:** Done (2026-11-29)
**Why:** Patron: "oyunun daha 3d hissettirmesini istiyorum" → "2.5d yap". The answer was
no engine change: give the top-down view real depth cues inside Phaser.

## Decisions
- **Perspective extrusion, not a 3/4 camera.** A 3/4 (Hades-like) view needs every
  character re-rendered in 8–16 facing directions and breaks the 360° twin-stick
  aim the game is built on. Darkwood-style perspective walls keep the top-down sprites
  (which are already 3D renders of the Meshy models) and give parallax as the camera
  moves, the strongest "this is 3D" cue.
- **Walls above the darkness, lighting themselves.** The darkness layer is computed at
  floor level, so a wall face drawn under it would sit in the wall's own shadow. The
  wall layer therefore sits above it and computes per-vertex light on the CPU: ambient
  (follows the darkness, blackouts included), lamps (wall occlusion baked per door
  change on the cell grid), every flashlight (grid line of sight per frame), blasts
  (muzzle flashes excluded — a wall strobing at an SMG's fire rate would break the
  ≤ 3 Hz rule) and the steady glows.
- **Props under the darkness, by sprite stacking.** A prop's own sprite is drawn
  repeatedly from floor to height, darker below. It works for any silhouette (round
  barrels too) with no new art, and per-pixel lighting stays exact. Props draw over the
  characters (a zombie behind a train is behind it).
- **One Extern per layer + the WebGL quad batcher** (`MultiPipeline.batchQuad`).
  No game objects per face. On Canvas the layers draw nothing and the flat look stays.

## Pieces
- `src/game/persp.ts` (pure, tested): `rise`, `SolidGrid` (+ DDA line of sight),
  `boundaryEdges`, `faceVisible`, `flashOn` / `pointOn`, `Rgb`, `castShadow`,
  `sliceCount`, `WALL_RISE` (0.15).
- `src/game/walls3d.ts`: faces (map look `face` texture, gpt-image front elevations
  `wallface_facility` / `wallface_metro`), tops, catch-light rims, closed doors, face
  blood.
- `src/game/stack3d.ts`: `PropStack`; heights in `decor.ts` `PROP_RISE` /
  `SIM_PROP_RISE`; perk machines + the quest bench join through the fx hosts' `stack`.
- `src/game/castshadow.ts`: contact + cast shadows.
- `LightRig.levels`: each lamp's live brightness for the walls and shadows.
- Settings `depth3d` (lobby: 3D depth ON/OFF).

## Success criteria
- typecheck + all tests green, CI green.
- Headless Chrome screenshots of both maps checked by me (walls, pillars, props,
  shadows, doors), flat mode unchanged.
- A/B perf: ≤ +1 ms/frame with 3D on.
- Installed on Patron's iPhone (install only, never launched).
