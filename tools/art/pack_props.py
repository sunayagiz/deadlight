#!/usr/bin/env python3
"""Deadlight — turn the generated props (art-src/props/*.png) into game assets.

Usage: pack_props.py [name ...]   (sources: props.json + world.json)
- floor / wall: made seamlessly tileable (half-offset cross-fade) and downsized;
- everything else: trimmed to its opaque bounds and scaled to a sensible size.
Writes public/assets/<name>.png (same keys the game already loads).
"""
import os, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "art-src", "props")
DST = os.path.join(ROOT, "public", "assets")

TILES = {"floor": 512, "wall": 512}
# per-room floors (world.json) — same treatment as the base floor
TILES.update({f"floor_{r}": 512 for r in ("lobby", "hall", "west", "east", "parking", "warehouse", "sewer", "cave", "generator")})
# name -> max output dimension (px) after trimming
SPRITES = {
    "door_closed": 512, "door_open": 512, "crate": 128, "ammo": 96, "health": 96, "blood": 160,
    "explosion": 256, "muzzle": 128, "rocket": 96,
    "wpn_pistol": 160, "wpn_smg": 200, "wpn_shotgun": 220, "wpn_machinegun": 240, "wpn_minigun": 240,
    "wpn_rpg": 240, "wpn_katana": 240, "wpn_bat": 220, "wpn_chainsaw": 220, "wpn_raygun": 180,
    # room clutter props (drawn over the solid cover blocks) + floor decals (world.json)
    "prop_car": 400, "prop_crates": 280, "prop_desk": 280, "prop_bed": 320, "prop_planter": 280,
    "prop_counter": 440, "prop_barrels": 280, "prop_genunit": 400, "prop_firebarrel": 200,
    "decal_bloodtrail": 360, "decal_papers": 200, "decal_glass": 200, "decal_puddle": 260, "decal_oil": 220,
    "decal_debris": 200, "decal_bones": 220, "decal_cables": 200, "decal_grate": 160, "decal_hazard": 360,
    # feel pack (#33): breakable props + lasting blood / scorch decals
    "prop_xbarrel": 128, "prop_wcrate": 128, "prop_wcrate_broken": 160, "decal_splat": 192, "decal_scorch": 256,
    # content pack (#35, content.json): throwables, perk machines + HUD badges, fire
    "thr_frag": 96, "thr_molotov": 128, "thr_lure": 128,
    "mach_ironhide": 192, "mach_quickhands": 192, "mach_lifeline": 192, "mach_hairtrigger": 192, "mach_stride": 192, "mach_deadeye": 192,
    "icon_ironhide": 64, "icon_quickhands": 64, "icon_lifeline": 64, "icon_hairtrigger": 64, "icon_stride": 64, "icon_deadeye": 64,
    "fx_flame": 128,
    # the main quest (#35): parts, workbench, valve, transmitter, sentry turret
    "q_fuse": 80, "q_antenna": 96, "q_circuit": 96, "q_tripod": 96, "q_barrel": 112,
    "q_bench": 192, "q_valve": 128, "q_transmitter": 192, "q_turret": 160,
    "q_coupler": 96, "q_brakes": 96, "q_battery": 96, "q_lever": 128, "q_railcar": 384,  # #45 LAST TRAIN
}
TILES["fx_fog"] = 512  # the fog-round overlay (#35) — seamless like the floors
# #35 BLACKWATER METRO floors + wall
TILES.update({k: 512 for k in ("floor_ticket", "floor_platform", "floor_tracks", "floor_flooded", "floor_depot", "floor_office", "wall_metro")})
SPRITES.update({"prop_train": 480, "prop_turnstile": 220, "prop_booth": 220, "prop_seats": 220})
# already drawn to repeat (rails must line up): resize only, no half-offset cross-fade
AS_IS = {"floor_tracks"}
# #43 2.5D wall faces: front elevations, seamless left-right only (the bands must stay put)
FACES = {"wallface_facility": (512, 256), "wallface_metro": (512, 256)}


def squeeze(path: str) -> None:
    """Lossy-palette PNG (pngquant, visually identical at game scale) when it is installed."""
    import shutil, subprocess
    if shutil.which("pngquant"):
        subprocess.run(["pngquant", "--quality=80-98", "--speed", "1", "--strip", "--force", "--skip-if-larger",
                        "--output", path, path], capture_output=True)


def seamless(im: Image.Image) -> Image.Image:
    """Cross-fade the image with its half-offset copy so opposite edges wrap cleanly."""
    w, h = im.size
    rolled = ImageChops.offset(im, w // 2, h // 2)
    # mask: 255 in the middle (keep original), 0 at the edges (use the rolled copy,
    # whose edges are the original's continuous centre)
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    inset = w // 5
    d.rounded_rectangle((inset, inset, w - inset, h - inset), radius=w // 6, fill=255)
    m = m.filter(ImageFilter.GaussianBlur(w // 10))
    return Image.composite(im, rolled, m)


def seamless_x(im: Image.Image) -> Image.Image:
    """Cross-fade with the half-width-rolled copy: the left and right edges wrap cleanly."""
    w, h = im.size
    rolled = ImageChops.offset(im, w // 2, 0)
    m = Image.new("L", (w, 1), 0)
    for x in range(w):
        t = min(x, w - 1 - x) / (w * 0.22)
        m.putpixel((x, 0), int(255 * max(0.0, min(1.0, t))))
    return Image.composite(im, rolled, m.resize((w, h)))


def trim(im: Image.Image, thresh=12) -> Image.Image:
    bb = im.getchannel("A").point(lambda v: 255 if v > thresh else 0).getbbox()
    return im.crop(bb) if bb else im


def main():
    names = sys.argv[1:] or list(TILES) + list(SPRITES) + list(FACES)
    for n in names:
        p = os.path.join(SRC, f"{n}.png")
        if not os.path.exists(p):
            print(f"-- {n}: missing")
            continue
        im = Image.open(p).convert("RGBA")
        if n in FACES:
            out = seamless_x(im.convert("RGB")).resize(FACES[n], Image.LANCZOS)
        elif n in TILES:
            base = im.convert("RGB") if n in globals().get("AS_IS", set()) else seamless(im.convert("RGB"))
            out = base.resize((TILES[n], TILES[n]), Image.LANCZOS)
        else:
            out = trim(im)
            s = SPRITES[n] / max(out.size)
            if s < 1:
                out = out.resize((max(1, round(out.width * s)), max(1, round(out.height * s))), Image.LANCZOS)
        out.save(os.path.join(DST, f"{n}.png"), optimize=True)
        squeeze(os.path.join(DST, f"{n}.png"))
        print(f"{n:15s} -> {out.size}")


if __name__ == "__main__":
    main()
