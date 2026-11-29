# Art pipeline

The game's art comes from AI generators, never hand-drawn. Intermediate files (concepts,
GLBs, raw renders) go into `art-src/`, which git ignores. Only the packed game assets are
committed.

## Characters (player + every enemy)

The pipeline is: concept → Meshy 3D → rig → animation → top-down render → 4×4 walk-cycle
spritesheet.

```bash
python3 tools/art/gen_images.py tools/art/concepts.json         # 1. gpt-image concepts (A-pose, front)
python3 tools/art/meshy_char.py [name ...]                      # 2. Meshy image-to-3D → rig → anims
npm i --prefix art-src/renderdeps three@0.170.0                 #    (once) three.js for the renderer
node tools/art/render_sprites.mjs [name ...]                    # 3. top-down frames (headless Chrome)
python3 tools/art/pack_sprites.py [name ...]                    # 4. sheets + src/game/charArt.gen.ts
```

**Concepts.** `concepts.json` holds one prompt per character. Each character has one
signature accent colour on the head, shoulders and back, so it still reads from directly
above.

**Meshy.** `meshy_char.py` chooses the rig and the animations for each type:

- Bipeds use in-place walk clips plus `Dead`.
- The hound uses a quadruped rig with `dog_run` and `wolf_dead`.
- Task ids are saved, so a re-run never pays twice.

**Rendering.** `render_sprites.mjs` analyses each clip from the skeleton:

- It finds the gait period, so 16 frames cover exactly one stride.
- It measures the mean facing (hips; hands for the player; spine for the hound) and turns
  the model to face sprite east.
- It records where the hands are, so the held weapon sits in them.

**Packing.** `pack_sprites.py` crops all frames uniformly around the hips:

- It adds a soft contact shadow to every frame.
- It packs each character into a power-of-two sheet, so the game can use mipmaps.
- It saves the death pose as `<name>_dead.png` at the same scale.

**Attack and death.** Zombies also get an attack loop and the fall:

- `meshy_char.py --attack [name ...]` adds one attack clip to each existing rig
  (`attack.glb`, no re-model). Action ids come from `GET /openapi/v1/animations/library`;
  some listed ids are retired (464), so check the response.
- The renderer locks the attack frames' facing (hands) and root motion every frame, so a
  twisting or leaping clip never spins or drifts on screen.
- The death clip is rendered from where the hips drop (`fallStart`) to where they settle;
  its last frame is the corpse.
- `pack_sprites.py` writes `<name>_attack.png` and `<name>_death.png` (4×2 strips) and
  their scale relative to a walk frame into `charArt.gen.ts`.

**In the game.** `src/game/charanim.ts` handles sizing and timing:

- Each sheet is sized so that the body matches the sim collision radius.
- The walk cycle advances with the entity's real speed.

## Props, tiles, weapons, FX

```bash
python3 tools/art/gen_images.py tools/art/props.json            # gpt-image (transparent where needed)
python3 tools/art/meshy_image.py tools/art/props.json <name>    # fallback: Meshy nano-banana
python3 tools/art/pack_props.py                                 # trim/resize → public/assets/<name>.png
```

**Floor and wall.** `floor` and `wall` are made seamless with a half-offset cross-fade.

**Weapons.** Weapons are drawn side-on and pointing right.

- The game sizes each held weapon by its length (the `WEAPON_LEN` table in `GameScene.ts`).
- The HUD shows each weapon as a light silhouette.

**Rooms.** `world.json` holds the per-room floors, the cover props (one per clutter kind)
and the floor decals. Run it through `gen_images.py`, then `pack_props.py`.

**Fallback.** OpenAI's safety filter sometimes refuses weapon or explosion props. Generate
those few with `meshy_image.py` instead.

## Keys

- **OpenAI:** read from `$OPENAI_API_KEY` or the macOS Keychain (service `OPENAI_API_KEY`).
- **Meshy:** read from `~/.config/ogtd/meshy.key`.

Neither key is ever committed.

## Weapon sounds

```bash
python3 tools/art/pack_sfx.py                                   # → public/assets/audio/*.wav (mono 44.1 kHz)
```

All sources are CC0, so no credit is required. They are listed here anyway, for provenance:
- **Gunshots:** [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library).
  - Pistol: Walther PPQ, Bersa.
  - SMG: Carl Gustav M45.
  - Shotgun: Benelli Nova, Winchester Model 12.
  - LMG: AK-47, AR-15.
  - Minigun: PPSh.
  - RPG blast: Springfield 1917, pitched down.
- **Reloads:** these OpenGameArt CC0 packs:
  - [gun-reload-sound-effects](https://opengameart.org/content/gun-reload-sound-effects)
  - [gun-reload-sounds](https://opengameart.org/content/gun-reload-sounds)
  - [shotgun-reload-sound-effects](https://opengameart.org/content/shotgun-reload-sound-effects)
  - [handgun-reload-sound-effect](https://opengameart.org/content/handgun-reload-sound-effect)
- **Synthesised in `pack_sfx.py`:** the Ray Gun zap, the Wunderwaffe crackle and the headshot crack.

How each clip is prepared:
- Every gunshot is cut at its first transient (peak-based onset).
- It is trimmed to a length that suits the weapon, with an exponential tail fade, so full-auto fire doesn't smear.
- It is then lightly compressed and peak-normalised.

In the game, `GUN_VOICE` in `GameScene.ts` rotates two or three recordings per weapon. Each shot also gets a little pitch and level jitter, so sustained fire never sounds like a loop.

Put the source packs (about 330 MB) in `art-src/sfx/firearms` and `art-src/sfx/reload`.

### Feel pack (#33): footsteps, zombie voices, world

`python3 tools/art/pack_sfx.py --fx` builds only this set (61 clips, mono, mostly 22.05 kHz).
Every source is CC0; unpack them under `art-src/sfx/dl/` (paths in `FX` / `LOOPS`):
- Kenney [Impact Sounds](https://kenney.nl/assets/impact-sounds) (footsteps, wood / metal / glass hits) and [RPG Audio](https://kenney.nl/assets/rpg-audio) (door slam).
- OpenGameArt: [Zombies Sound Pack](https://opengameart.org/content/zombies-sound-pack), [zombie moans](https://opengameart.org/content/zombie-moans),
  [zombie noises and moans](https://opengameart.org/content/zombie-noises-and-moans), [zomby sfx pack](https://opengameart.org/content/zomby-sfx-pack),
  [different steps](https://opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud),
  [40 CC0 water splash](https://opengameart.org/content/40-cc0-water-splash-slime-sfx), [6 short water splashes](https://opengameart.org/content/6-short-water-splashes),
  [dripping water loop](https://opengameart.org/content/dripping-water-loop), [steam release](https://opengameart.org/content/steam-release-sounds),
  [75 CC0 breaking/falling/hit](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx),
  [35 wooden cracks](https://opengameart.org/content/35-wooden-crackshitsdestructions), [glass break](https://opengameart.org/content/glass-break).
- Synthesised: the generator hum (50 Hz + harmonics, loops seamlessly).

Every zombie type gets its own voice set (rate-shifted in `soundscape.ts`); footsteps are
picked by the floor under the walker (`ROOM_SURFACE` in `audiomix.ts`).

### Content pack (#35): throwables, perk machines, element rounds

- Images: `content.json` → `gen_images.py`. OpenAI refuses the grenade / molotov / pipe-bomb
  lure, so those three come from `meshy_image.py tools/art/content.json thr_frag thr_molotov thr_lure`.
  Then `pack_props.py` (sizes in `SPRITES`; `fx_fog` is a seamless tile).
- Sounds: `python3 tools/art/pack_sfx.py --cp`: the pin click (Kenney RPG `metalClick`), the
  bottle clink / freeze crack (Kenney Impact glass), and synthesised ones: the fire loop
  (brown noise + crackle pops, cross-faded), the ignition whoosh, the lure beep, the machine
  jingle (an original four-note bell arpeggio) and the tesla arc.

### Survivor voices (#35)

`python3 tools/art/gen_voice.py` turns `voice.json` (two voices × 29 lines: barks + quick chat)
into `public/assets/audio/vo_<a|b>_<line>.wav` with OpenAI text-to-speech (`gpt-4o-mini-tts`,
a gritty "shouting over gunfire" direction), then trims silence, cuts rumble, adds a little
presence + compression and peak-normalises (mono 22.05 kHz). Raw downloads stay in `art-src/voice/`.
