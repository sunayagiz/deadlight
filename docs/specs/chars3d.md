# Real-time 3D characters — spec

**Issue:** #51 · branch `feat/chars3d`
**Status:** Done (2026-11-29)
**Why:** Patron: "Oyunun grafiklerini gerçekten üst seviyeye çıkartmak istiyorum ama
özellikle karakterlerin ve zombilerin görünüşlerini güncellemek istiyorum. güzel ve
detaylı gözüksünler." → "hepsini yap".

## What was missing (the diagnosis)
1. Phones rendered at 1× — a Retina screen showed every sprite at half its resolution.
2. Characters were small and seen from straight above: the top of a head and shoulders.
3. Sprites were palette-reduced (256-colour PNG frames) with lighting baked into the art.
4. Every zombie of a kind looked the same, with short frame loops.

## Decisions
- **2× canvas on phones, self-tuning.** `res.ts`: mobile renders at min(DPR, 2) with a
  stored cap (`deadlight.resCap`); a device that averages < 48 fps steps it down
  2 → 1.5 → 1 for the next launch. The old safe-mode key was renamed (`.v2`) so phones
  that had tripped it under the 1× build start fresh.
- **three.js r162 on Phaser's own WebGL context.** r162 is the last three that runs on
  WebGL1 (Phaser's context). Its skinning chunk reads the bone texture with GLSL 3, so
  `useWebGL1Skinning()` swaps in the GLSL 1 `texture2D` version (every rig has 24 bones
  → a fixed 12×12 bone texture; `load()` refuses any other rig).
- **One Extern, one render target, one quad.** three renders the cast into its own
  screen-sized target (depth buffer on), hands GL back (framebuffer, viewport,
  `pipelines.rebind()`), and the target is laid over the world view by the WebGL quad
  batcher, so camera shake / zoom apply as to everything else. The target is flagged
  like an XR layer so three applies the screen's ACES tone mapping and sRGB encoding to
  it (plain render targets get raw linear light, which made everyone near-black).
  On 1× screens the target is 2× (supersampled edges).
- **3/4 view by leaning the cast, not the camera.** Each character's group leans back
  toward the camera by 0.92 rad; the camera stays orthographic and straight down, so
  feet stay exactly on their sim positions, hit boxes and aim are unchanged, and the
  360° twin-stick aim still works (yaw happens inside the lean).
- **Above the darkness, lit by the world's lights.** Like the 2.5D walls, the cast sits
  over the darkness layer and lights itself from the same sources: flashlights (spot
  lights), each survivor's own key light (above and in front, where the 3/4 view
  faces), the four nearest lit lamps, fire glow and blasts (point lights), plus a dim
  ambient / moon that follows the darkness and a cold rim for a readable silhouette.
  Physical units (decay 0, ×π), metalness forced to 0 (no environment map).
- **The sprites stay as the fallback.** Sprites keep running (hit flash, LOS, wobble)
  but are drawn by no camera while their 3D stand-in is live. Canvas renderer, the
  `?sprites` URL flag, the "3D characters" setting off, or a device that averages
  > 28 ms/frame over 4 s (after a 4 s grace) → back to the sprites.
- **Animation from the Meshy clips.** Walk / run / attack / death per model plus a
  signature gait per type (shambler stumble, brute orc walk, stalker sneak, hound run,
  runner sprint …). Survivors holding a gun use the rifle walk (rifle charge when
  sprinting), with the weapon art in the right hand bone, barrel along the aim. Downed
  = the death clip held at 55 %. Dead zombies stay as 3D corpses (14 max, 22 s, fading).
- **Variety.** Every zombie gets its own tone and build (±10 %) from a hash of its id;
  elite affixes tint, hits flash white; teammates wear their team colour, the local
  player their outfit.

- **Rounds leave the 3D gun (#53).** Patron: "mermiler adamın ayağından çıkıyormuş gibi
  görünüyor". The sim still flies rounds along the floor from the feet; the view draws
  them out of the held gun's muzzle (`Chars3D.muzzle`) and at gun height — rise(0.74 ×
  a survivor's height), the shoulder line of the rifle walk, the plane every leaning
  chest is on, so a round meets a zombie at the torso — easing from the muzzle onto
  that line over its first 140 px (`src/game/shot3d.ts`). Muzzle flash / smoke / bloom
  sit on the muzzle; casings and mags pop out at the hip and drop to the floor; wall
  sparks and blood spray start where the round struck and fall to the floor; headshot
  mist / label at head height. With the flat sprites nothing moves (lift 0).

## Pipeline
`node tools/art/build_chars3d.mjs [name …]` (deps in `art-src/renderdeps`, git-ignored:
@gltf-transform core / functions / extensions, meshoptimizer, sharp):
`art-src/meshy/<name>/rigged.glb` + `walking / running / attack / anims.glb` → clips merged
and renamed, hips locked in place, welded + simplified (≈ 16–24k tris), resampled,
deduped, pruned, textures → 1024 px WebP, quantized + meshopt-compressed →
`public/assets/chars3d/<name>.glb` (1.4–2.1 MB each, 25 MB for all 14) and
`src/game/chars3d.gen.ts` (tris, height, clip lengths, bytes).

## Pieces
- `src/game/chars3d.ts` — `Chars3D` (load / ensure, spawn, per-frame `update(actors,
  lights, ambient, dt)`, the Extern render, held weapons).
- `src/game/chars3d.data.ts` — the gait table (pure data, tested).
- `src/game/shot3d.ts` — where a round is drawn on the leaning cast (pure, tested).
- `src/game/GameScene.ts` — `feedChars3d` (actors + lights per frame, the perf guard),
  3D corpses, `hide3d` / `unhide3d`.
- `src/game/res.ts` — 2× mobile canvas + `lowerResCap`.
- Settings → "3D characters" (`chars3d`, default on).

## Verified
- Headless Chrome: every type loads and animates; death / downed / corpses; weapons in
  hand for pistol / machine gun / shotgun / katana / RPG in all aim directions; zombies
  in the dark stay as hidden as the sprites were; no console errors.
- Bench (32 characters, Mac): 3.16 ms/frame with the 3D cast vs 2.50 ms with sprites.
- iPhone 17 Pro simulator (WebKit, WebGL1, 2×): the cast renders lit and sharp.
- #53: rounds / pellets / rockets out of the muzzle in all aim directions, hits at the
  torso, blood falling to the floor (headless frames); sprites mode unchanged.
- `npm run typecheck`, `npm test` (472), `npm run build` green.
