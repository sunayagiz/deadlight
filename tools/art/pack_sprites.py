#!/usr/bin/env python3
"""Deadlight — pack rendered top-down frames into game spritesheets.

Usage: pack_sprites.py [name ...]
Reads art-src/frames/<name>/ (tools/art/render_sprites.mjs) and writes:
  public/assets/chars/<name>.png       4x4 grid of the walk loop (frame faces east)
  public/assets/chars/<name>_dead.png  corpse pose at the same scale
  public/assets/chars/<name>_attack.png 4x2 attack loop  ·  <name>_death.png 4x2 fall (last = corpse)
  src/game/charArt.gen.ts              frame sizes + body extents the game uses to size sprites
Each frame gets a soft contact shadow so the body reads against the floor in the dark.
"""
import json, os, sys
from PIL import Image, ImageFilter, ImageEnhance

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ALL = ["player", "shambler", "runner", "brute", "bloater", "screamer", "hound", "spitter", "boomer", "stalker", "armored", "butcher", "broodmother", "warden"]
FRAME = {"bloater": 256, "screamer": 256, "brute": 256, "butcher": 256, "broodmother": 256, "warden": 256}  # output px per frame (default 128); sheets stay power-of-two for mipmaps
COLS = 4
ALPHA_T = 24


def squeeze(path: str) -> None:
    """Lossy-palette PNG (pngquant, visually identical at game scale) when it is installed."""
    import shutil, subprocess
    if shutil.which("pngquant"):
        subprocess.run(["pngquant", "--quality=80-98", "--speed", "1", "--strip", "--force", "--skip-if-larger",
                        "--output", path, path], capture_output=True)


def shadowed(im: Image.Image, blur: float) -> Image.Image:
    """Composite a soft dark contact shadow under the sprite (same canvas)."""
    a = im.getchannel("A")
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0))
    sh.putalpha(a.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: int(v * 0.62)))
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.alpha_composite(sh, (0, 0))
    out.alpha_composite(im)
    return out


def grade(im: Image.Image) -> Image.Image:
    """A touch more contrast/saturation: the game darkens and grades everything afterwards."""
    rgb = im.convert("RGB")
    rgb = ImageEnhance.Contrast(rgb).enhance(1.12)
    rgb = ImageEnhance.Color(rgb).enhance(1.15)
    rgb = ImageEnhance.Brightness(rgb).enhance(1.08)
    out = rgb.convert("RGBA")
    out.putalpha(im.getchannel("A"))
    return out


def opaque_extent(ims, cx, cy):
    """Max |dx|, |dy| of opaque pixels from the frame centre across all frames."""
    mx = my = 0
    for im in ims:
        bb = im.getchannel("A").point(lambda v: 255 if v > ALPHA_T else 0).getbbox()
        if not bb:
            continue
        x0, y0, x1, y1 = bb
        mx = max(mx, cx - x0, x1 - cx)
        my = max(my, cy - y0, y1 - cy)
    return mx, my


def pack(name, meta_out):
    src = os.path.join(ROOT, "art-src", "frames", name)
    meta = json.load(open(os.path.join(src, "meta.json")))
    n, px = meta["frames"], meta["px"]
    loop = [Image.open(os.path.join(src, f"loop_{i}.png")).convert("RGBA") for i in range(n)]
    c = px / 2
    mx, my = opaque_extent(loop, c, c)
    half = int(max(mx, my) * 1.1) + 4
    fs = FRAME.get(name, 128)
    m_per_src_px = meta["loopExtent"] / px
    crop_m = 2 * half * m_per_src_px  # metres across one output frame
    rows = (n + COLS - 1) // COLS
    sheet = Image.new("RGBA", (fs * COLS, fs * rows), (0, 0, 0, 0))
    lat = []
    lng = []
    for i, im in enumerate(loop):
        f = im.crop((int(c - half), int(c - half), int(c + half), int(c + half))).resize((fs, fs), Image.LANCZOS)
        bb = f.getchannel("A").point(lambda v: 255 if v > ALPHA_T else 0).getbbox()
        if bb:
            lng.append((bb[2] - bb[0]) / fs)
            lat.append((bb[3] - bb[1]) / fs)
        f = shadowed(grade(f), blur=fs / 40)
        sheet.paste(f, ((i % COLS) * fs, (i // COLS) * fs))
    os.makedirs(os.path.join(ROOT, "public", "assets", "chars"), exist_ok=True)
    sheet.save(os.path.join(ROOT, "public", "assets", "chars", f"{name}.png"), optimize=True)
    squeeze(os.path.join(ROOT, "public", "assets", "chars", f"{name}.png"))

    # corpse: crop the final death pose to its own bbox, at the SAME metres-per-pixel as the loop
    dead = Image.open(os.path.join(src, "dead.png")).convert("RGBA")
    bb = dead.getchannel("A").point(lambda v: 255 if v > ALPHA_T else 0).getbbox()
    pad = 6
    d = dead.crop((bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad))
    m_out = crop_m / fs  # metres per output px
    scale = (meta["deadExtent"] / px) / m_out
    d = d.resize((max(8, round(d.width * scale)), max(8, round(d.height * scale))), Image.LANCZOS)
    d = shadowed(grade(d), blur=fs / 40)
    d.save(os.path.join(ROOT, "public", "assets", "chars", f"{name}_dead.png"), optimize=True)
    squeeze(os.path.join(ROOT, "public", "assets", "chars", f"{name}_dead.png"))

    # ── the attack loop + the fall, packed at the walk's metres-per-pixel (scale > 1 =
    # the frame covers more ground than a walk frame; the game sizes it accordingly)
    def strip(prefix, count, extent, out_px):
        frames = [Image.open(os.path.join(src, f"{prefix}_{i}.png")).convert("RGBA") for i in range(count)]
        ex, ey = opaque_extent(frames, c, c)
        h2 = int(max(ex, ey) * 1.05) + 4
        metres = 2 * h2 * extent / px  # metres across one frame of this strip
        sheet2 = Image.new("RGBA", (out_px * COLS, out_px * ((count + COLS - 1) // COLS)), (0, 0, 0, 0))
        for i, im in enumerate(frames):
            f = im.crop((int(c - h2), int(c - h2), int(c + h2), int(c + h2))).resize((out_px, out_px), Image.LANCZOS)
            sheet2.paste(shadowed(grade(f), blur=out_px / 40), ((i % COLS) * out_px, (i // COLS) * out_px))
        path = os.path.join(ROOT, "public", "assets", "chars", f"{name}_{prefix}.png")
        sheet2.save(path, optimize=True)
        squeeze(path)
        return round(metres / crop_m, 3)
    atk = None
    if meta.get("attackFrames"):
        atk = {"frames": meta["attackFrames"], "sec": round(meta["attackSec"], 3),
               "scale": strip("attack", meta["attackFrames"], meta["attackExtent"], fs)}
    death = None
    if meta.get("deathFrames") and os.path.exists(os.path.join(src, "death_0.png")):
        # the fall covers more ground than a walk frame: give it more pixels (power of two, ≤256)
        frames = [Image.open(os.path.join(src, f"death_{i}.png")).convert("RGBA") for i in range(meta["deathFrames"])]
        ex, ey = opaque_extent(frames, c, c)
        need = 2 * (int(max(ex, ey) * 1.05) + 4) * (meta["deadExtent"] / px) / (crop_m / fs)
        dpx = 128  # GPU memory on iOS: 4x2 strips of 128 px (the fall is brief; the corpse soaks away)
        death = {"frames": meta["deathFrames"], "frame": dpx, "sec": round(meta["deathSec"], 3),
                 "scale": strip("death", meta["deathFrames"], meta["deadExtent"], dpx)}
    lat.sort()
    lng.sort()
    meta_out[name] = {
        "frame": fs,
        "frames": n,
        "cols": COLS,
        "loopSec": round(meta["loopSec"], 3),
        "lat": round(lat[len(lat) // 2], 3),  # median body width across the facing (fraction of a frame)
        "len": round(lng[len(lng) // 2], 3),  # median body length along the facing
        # hands midpoint (weapon grip) as a fraction of one frame from its centre, x along the facing
        "hand": [round(meta["hand"][0] * px / (2 * half), 3), round(meta["hand"][1] * px / (2 * half), 3)] if meta.get("hand") else None,
        "deadW": d.width,
        "deadH": d.height,
        "attack": atk,  # {frames, sec, scale} — the claw / lunge loop (zombies)
        "death": death,  # {frames, frame px, sec, scale} — the fall; its last frame is the corpse
    }
    print(f"{name:9s} frame {fs}px  crop {crop_m:.2f}m  lat {meta_out[name]['lat']}  len {meta_out[name]['len']}  dead {d.size}")


def main():
    names = sys.argv[1:] or ALL
    gen = os.path.join(ROOT, "src", "game", "charArt.gen.ts")
    data = {}
    if os.path.exists(gen):  # keep entries for characters not re-packed this run
        txt = open(gen).read()
        start = txt.index("CHAR_ART")
        data = json.loads(txt[txt.index("{", start): txt.rindex("}") + 1])
    for nm in names:
        if os.path.exists(os.path.join(ROOT, "art-src", "frames", nm, "meta.json")):
            pack(nm, data)
    with open(gen, "w") as f:
        f.write("// GENERATED by tools/art/pack_sprites.py — do not edit by hand.\n")
        f.write("// Per character: spritesheet frame size (px), frame count/grid, walk-loop length (s),\n")
        f.write("// and the body's median width (lat) / length (len) as a fraction of one frame.\n")
        f.write("export interface CharStrip { frames: number; sec: number; scale: number; frame?: number }\n")
        f.write("export interface CharArt { frame: number; frames: number; cols: number; loopSec: number; lat: number; len: number; hand: [number, number] | null; deadW: number; deadH: number; attack: CharStrip | null; death: CharStrip | null }\n")
        f.write("export const CHAR_ART: Record<string, CharArt> = ")
        f.write(json.dumps(dict(sorted(data.items())), indent=2))
        f.write(";\n")


if __name__ == "__main__":
    main()
