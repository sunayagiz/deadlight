#!/usr/bin/env python3
"""#45 Android launcher icons + splash screens from the iOS art (one source of truth).

  icon:   ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png (1024²)
  splash: ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png
Every existing splash.png / ic_launcher*.png in android/app/src/main/res is rewritten at
its own size (the Capacitor template decides the sizes).
"""
import glob, os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RES = os.path.join(ROOT, "android/app/src/main/res")
ICON = Image.open(os.path.join(ROOT, "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png")).convert("RGBA")
SPLASH = Image.open(os.path.join(ROOT, "ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png")).convert("RGB")
BG = (10, 10, 15)

def cover(src, w, h):
    s = max(w / src.width, h / src.height)
    im = src.resize((round(src.width * s), round(src.height * s)), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))

for p in glob.glob(os.path.join(RES, "drawable*/splash.png")):
    w, h = Image.open(p).size
    cover(SPLASH, w, h).save(p, optimize=True)
    print("splash", os.path.relpath(p, RES), w, h)

for p in glob.glob(os.path.join(RES, "mipmap-*/ic_launcher*.png")):
    n = Image.open(p).size[0]
    name = os.path.basename(p)
    if name == "ic_launcher_foreground.png":
        # adaptive icon: 108dp canvas, the art inside the 72dp safe zone, on the dark background layer
        im = Image.new("RGBA", (n, n), BG + (255,))
        inner = round(n * 72 / 108)
        im.alpha_composite(ICON.resize((inner, inner), Image.LANCZOS), ((n - inner) // 2, (n - inner) // 2))
    else:
        im = ICON.resize((n, n), Image.LANCZOS)
        if name == "ic_launcher_round.png":
            mask = Image.new("L", (n * 4, n * 4), 0)
            ImageDraw.Draw(mask).ellipse((0, 0, n * 4 - 1, n * 4 - 1), fill=255)
            im.putalpha(mask.resize((n, n), Image.LANCZOS))
    im.save(p, optimize=True)
    print("icon", os.path.relpath(p, RES), n)
