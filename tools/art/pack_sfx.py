#!/usr/bin/env python3
"""Deadlight — build the weapon sound set from real CC0 recordings (ffmpeg).

Sources (git-ignored, under art-src/sfx/):
  firearms/  "The Free Firearm Sound Library" (CC0) — opengameart.org/content/the-free-firearm-sound-library
  reload/    CC0 reload packs — opengameart.org: gun-reload-sound-effects (BMacZero), gun-reload-sounds
             (SpringySpringo), shotgun-reload-sound-effects, handgun-reload-sound-effect
Usage: pack_sfx.py            → public/assets/audio/<name>.wav (mono, 44.1 kHz, 16-bit)
       pack_sfx.py --fx       → only the feel-pack set (#33: footsteps, zombie voices, world)

Each gunshot is cut from its onset, trimmed to a weapon-appropriate length with an
exponential tail fade (so full-auto fire doesn't smear), lightly compressed and
peak-normalised. Several recordings per weapon become variants the game rotates
between with a little pitch jitter, so no two shots sound identical.
"""
import os, re, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "art-src", "sfx")
OUT = os.path.join(ROOT, "public", "assets", "audio")
FA = os.path.join(SRC, "firearms")
RL = os.path.join(SRC, "reload")
DL = os.path.join(SRC, "dl")  # feel pack (#33): CC0 packs, see FX below

# name: (source, length s, gain dB after normalising, extra filter)
SHOTS = {
    "pistol_a": ("Walther PPQ/X_39P.wav", 0.55, 0, ""),
    "pistol_b": ("Walther PPQ/X_31P.wav", 0.55, 0, ""),
    "pistol_c": ("Bersa/F_47P.wav", 0.5, 0, ""),
    "smg_a": ("Carl Gustav M45/G_31P.wav", 0.3, -1, ""),
    "smg_b": ("Carl Gustav M45/G_20P.wav", 0.3, -1, ""),
    "shotgun_a": ("Nova/O_21P.wav", 0.95, 0, ""),
    "shotgun_b": ("Nova/O_17P.wav", 0.95, 0, ""),
    "shotgun_c": ("Model 12/K_22P.wav", 0.95, 0, ""),
    "mg_a": ("AK-47/C_28P.wav", 0.42, -1, ""),
    "mg_b": ("AR-15/D_32P.wav", 0.42, -1, ""),
    "mini_a": ("PPSh/P_30P.wav", 0.16, -3, "highpass=f=140,"),
    "mini_b": ("PPSh/P_16P.wav", 0.16, -3, "highpass=f=140,"),
    "rpg_boom": ("1917/B_24P.wav", 1.1, 0, "asetrate=44100*0.78,aresample=44100,lowpass=f=2600,"),
    # explosion (RPG impact, boomers): a Mosin Nagant crack dropped an octave into a deep boom
    "explosion": ("Mosin Nagant/M_21P.wav", 0.8, 0, "asetrate=44100*0.5,aresample=44100,lowpass=f=1500,"),
}
# name: (source, start s, end s, gain dB, extra filter)
CLIPS = {
    "reload_out": ("reload.wav", 0.07, 0.32, -2, ""),
    "reload_in": ("reload.wav", 0.55, 1.42, -2, ""),
    "rifle_out": ("assaultriflereload1_0.wav", 0.12, 0.42, -2, ""),
    "rifle_in": ("assaultriflereload1_0.wav", 1.0, 1.55, -2, ""),
    "shell": ("sg/ShotgunSounds/Subsequent Shells.mp3", 0.64, 1.02, -3, ""),
    "pump": ("sg/ShotgunSounds/Rack.mp3", 0.56, 1.13, -2, ""),
    "rpg_load": ("assaultriflereload1_0.wav", 1.0, 1.55, -2, "asetrate=44100*0.72,aresample=44100,"),
    "dryfire": ("clipload2.wav", -1, 0.05, -6, "highpass=f=900,"),  # -1 = from its first transient
}

# ── Feel pack (#33) ───────────────────────────────────────────────────────────
# All CC0, unpacked under art-src/sfx/dl/:
#   kimpact/  Kenney "Impact Sounds"          kenney.nl/assets/impact-sounds
#   krpg/     Kenney "RPG Audio"              kenney.nl/assets/rpg-audio
#   zombies/  artisticdude "Zombies Sound Pack"   opengameart.org/content/zombies-sound-pack
#   noises/   ianzazz "zombie noises and moans"   opengameart.org/content/zombie-noises-and-moans
#   *_zombey  "zomby sfx pack"                    opengameart.org/content/zomby-sfx-pack
#   darsycho__zombie-moans_0.ogg  Darsycho        opengameart.org/content/zombie-moans
#   steps/    kdd "different steps"               opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud
#   splash/   "40 CC0 water splash slime sfx";  ezwa/ "6 short water splashes"
#   steam/    "steam release sounds";  brk/ "75 CC0 breaking falling hit sfx"
#   wood/     "35 wooden cracks/hits/destructions";  glass_breaking.wav "glass break"
#   atmosbasement.mp3_.flac  "dripping water loop"
# name: (source under dl/, start s (-1 = first transient), length s, gain dB, extra filter, sample rate)
K = "kimpact/Audio/"
Z = "zombies/zombies/"
DOWN = lambda k: f"asetrate=44100*{k},aresample=44100,"
FX = {
    # footsteps by floor surface (the player; zombies reuse them pitched down)
    **{f"step_con_{i + 1}": (f"{K}footstep_concrete_00{i}.ogg", -1, 0.16, -2, "", 22050) for i in range(4)},
    **{f"step_wood_{i + 1}": (f"{K}footstep_wood_00{i}.ogg", -1, 0.24, -2, "", 22050) for i in range(3)},
    **{f"step_tile_{i + 1}": (f"{K}footstep_concrete_00{i + 1}.ogg", -1, 0.14, -3, DOWN(1.16) + "highpass=f=260,", 22050) for i in range(3)},
    **{f"step_metal_{i + 1}": (f"{K}impactPlate_light_00{i}.ogg", -1, 0.22, -6, "lowpass=f=4200,", 22050) for i in range(3)},
    "step_water_1": ("splash/splash_08.ogg", -1, 0.3, -4, "", 22050),
    "step_water_2": ("splash/splash_06.ogg", -1, 0.3, -4, "", 22050),
    "step_water_3": ("ezwa/ezwa-water_splash/water_splash-02.flac", -1, 0.3, -4, "", 22050),
    **{f"step_grav_{i + 1}": (f"{K}footstep_snow_00{i}.ogg", -1, 0.24, -3, "lowpass=f=5000,", 22050) for i in range(3)},
    "thud_1": (f"{K}impactSoft_heavy_000.ogg", -1, 0.3, -2, DOWN(0.7), 22050),
    "thud_2": (f"{K}impactSoft_heavy_001.ogg", -1, 0.3, -2, DOWN(0.7), 22050),
    # zombie voices — every type gets its own set (rates/levels tuned in-game)
    "zv_moan_1": ("darsycho__zombie-moans_0.ogg", 0.18, 2.95, 0, "", 22050),
    "zv_moan_2": ("darsycho__zombie-moans_0.ogg", 3.63, 2.66, 0, "", 22050),
    "zv_moan_3": ("darsycho__zombie-moans_0.ogg", 6.59, 2.5, 0, "", 22050),
    "zv_moan_4": ("07_zombey.mp3", -1, 1.45, 0, "", 22050),
    "zv_moan_5": (f"{Z}zombie-17.wav", -1, 1.5, 0, "", 22050),
    "zv_snarl_1": (f"{Z}zombie-10.wav", -1, 0.6, 0, "", 22050),
    "zv_snarl_2": (f"{Z}zombie-11.wav", -1, 0.45, 0, "", 22050),
    "zv_snarl_3": (f"{Z}zombie-13.wav", -1, 0.5, 0, "", 22050),
    "zv_brute_1": (f"{Z}zombie-3.wav", -1, 0.55, 0, DOWN(0.7), 22050),
    "zv_brute_2": (f"{Z}zombie-4.wav", -1, 0.7, 0, DOWN(0.68), 22050),
    "zv_brute_3": (f"{Z}zombie-7.wav", -1, 0.55, 0, DOWN(0.72), 22050),
    "zv_shriek_1": (f"{Z}zombie-9.wav", -1, 0.85, 0, "asetrate=44100*1.3,aresample=44100,", 22050),
    "zv_shriek_2": (f"{Z}zombie-12.wav", -1, 0.75, 0, "asetrate=44100*1.25,aresample=44100,", 22050),
    "zv_gurgle_1": ("02_zombey.mp3", -1, 1.05, 0, DOWN(0.8), 22050),
    "zv_gurgle_2": ("03_zombey.mp3", -1, 1.0, 0, DOWN(0.78), 22050),
    "zv_gurgle_3": (f"{Z}zombie-19.wav", -1, 0.8, 0, DOWN(0.85), 22050),
    "zv_spit_1": ("splash/slime_03.ogg", -1, 0.5, -2, "", 22050),
    "zv_hiss_1": (f"{Z}zombie-24.wav", -1, 0.3, 0, "highpass=f=500,", 22050),
    "zv_hiss_2": ("noises/fastzombie1.ogg", -1, 0.32, 0, "highpass=f=400,", 22050),
    "zv_armor_1": (f"{Z}zombie-15.wav", -1, 0.85, 0, "lowpass=f=1300,", 22050),
    "zv_armor_2": (f"{Z}zombie-18.wav", -1, 1.0, 0, "lowpass=f=1300,", 22050),
    "zv_attack_1": (f"{Z}zombie-1.wav", -1, 0.6, 0, "", 22050),
    "zv_attack_2": (f"{Z}zombie-2.wav", -1, 0.6, 0, "", 22050),
    "zv_attack_3": (f"{Z}zombie-20.wav", -1, 0.8, 0, "", 22050),
    "zv_death_1": (f"{Z}zombie-6.wav", -1, 0.5, 0, "", 22050),
    "zv_death_2": (f"{Z}zombie-14.wav", -1, 0.6, 0, "", 22050),
    "zv_death_3": (f"{Z}zombie-8.wav", -1, 0.75, 0, "", 22050),
    "zv_death_4": (f"{Z}zombie-22.wav", -1, 0.6, 0, "", 22050),
    # world: breakable crates, explosive barrels, glass, steam, splats, slams
    "crate_hit_1": (f"{K}impactWood_medium_000.ogg", -1, 0.25, -3, "", 22050),
    "crate_hit_2": (f"{K}impactWood_medium_001.ogg", -1, 0.25, -3, "", 22050),
    "crate_break_1": ("brk/bfh1_wood_breaking_03.ogg", -1, 0.48, 0, "", 44100),
    "crate_break_2": ("wood/wood_impact/crack01.mp3.flac", -1, 0.6, 0, "", 44100),
    "barrel_hit_1": (f"{K}impactMetal_medium_000.ogg", -1, 0.27, -3, "", 22050),
    "barrel_hit_2": (f"{K}impactMetal_medium_001.ogg", -1, 0.27, -3, "", 22050),
    "debris": ("brk/bfh1_metal_falling_01.ogg", -1, 0.9, -2, "", 22050),
    "glass_1": ("glass_breaking.wav", -1, 1.2, -1, "", 44100),
    "glass_2": ("brk/bfh1_glass_breaking_01.ogg", -1, 0.75, -1, "", 44100),
    "steam_1": ("steam/steam hisses - Marker #1.wav", -1, 1.3, -4, "", 22050),
    "steam_2": ("steam/steam hisses - Marker #3.wav", -1, 1.3, -4, "", 22050),
    "splat_1": ("splash/slime_05.ogg", -1, 0.35, -4, "", 22050),
    "splat_2": ("splash/slime_11.ogg", -1, 0.35, -4, "", 22050),
    "slam": ("krpg/Audio/doorClose_2.ogg", -1, 0.7, 0, DOWN(0.8), 22050),
    "mk_sting": (f"{K}impactBell_heavy_000.ogg", -1, 1.4, -2, DOWN(0.6), 44100),
}
# seamless ambience loops: (source, start s, length s, crossfade s, gain dB)
LOOPS = {
    "drips": ("atmosbasement.mp3_.flac", 1.0, 10.0, 0.6, -2),
}


def cut(src: str, start: float, dur: float, gain_db: float, pre: str, name: str, sr: int) -> None:
    """A one-shot from a longer recording: onset-trimmed, short fades, peak-normalised, mono at `sr`."""
    if start < 0:
        start = onset(src)
    m = re.search(r"asetrate=44100\*([0-9.]+)", pre)
    if m:
        pre = "aresample=44100," + pre
    out_dur = dur / float(m.group(1)) if m else dur
    fade_st = out_dur * 0.6
    tmp = os.path.join(OUT, f".{name}.tmp.wav")
    chain = f"{pre}highpass=f=40,afade=t=in:st=0:d=0.003,afade=t=out:st={fade_st:.3f}:d={out_dur - fade_st:.3f}:curve=exp"
    r = run(["ffmpeg", "-hide_banner", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", src,
             "-af", chain, "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", tmp])
    assert r.returncode == 0, r.stderr[-400:]
    g = -1.0 - peak_db(tmp) + gain_db
    out = os.path.join(OUT, f"{name}.wav")
    r = run(["ffmpeg", "-hide_banner", "-y", "-i", tmp, "-af", f"volume={g:.2f}dB", "-c:a", "pcm_s16le", out])
    assert r.returncode == 0, r.stderr[-400:]
    os.remove(tmp)
    print(f"{name:14s} {out_dur:.2f}s  {os.path.getsize(out) // 1024} KB")


def loop(src: str, start: float, dur: float, xf: float, gain_db: float, name: str, sr: int = 22050) -> None:
    """A seamless loop: the tail is cross-faded into the head so the wrap never clicks."""
    import array, wave
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{dur + xf:.3f}", "-i", src,
                        "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"], capture_output=True)
    a = array.array("h")
    a.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    n, x = int(dur * sr), int(xf * sr)
    body = [float(v) for v in a[:n]]
    tail = a[n:n + x]
    for i in range(min(x, len(tail))):  # equal-power blend of the overrun into the start
        k = i / x
        body[i] = body[i] * (k ** 0.5) + tail[i] * ((1 - k) ** 0.5)
    peak = max(abs(v) for v in body) or 1.0
    g = (10 ** ((-1.0 + gain_db) / 20)) * 32767 / peak
    out = os.path.join(OUT, f"{name}.wav")
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(array.array("h", [max(-32768, min(32767, int(v * g))) for v in body]).tobytes())
    print(f"{name:14s} {dur:.2f}s  {os.path.getsize(out) // 1024} KB (loop)")



def run(args):
    return subprocess.run(args, capture_output=True, text=True)


def onset(path: str, start: float = 0.0, span: float = 3.0) -> float:
    """Time of the first real transient: first sample above 30% of the loudest peak in the window."""
    import array
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{span:.3f}", "-i", path,
                        "-ac", "1", "-ar", "44100", "-f", "s16le", "-"], capture_output=True)
    a = array.array("h")
    a.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    if not a:
        return start
    peak = max(abs(v) for v in a)
    thr = peak * 0.3
    for i, v in enumerate(a):
        if abs(v) >= thr:
            return max(0.0, start + i / 44100 - 0.006)
    return start


def peak_db(path: str) -> float:
    r = run(["ffmpeg", "-hide_banner", "-i", path, "-af", "volumedetect", "-f", "null", "-"])
    m = re.search(r"max_volume: (-?[0-9.]+) dB", r.stderr)
    return float(m.group(1)) if m else 0.0


def render(src: str, start: float, dur: float, gain_db: float, pre: str, name: str, shot: bool) -> None:
    tmp = os.path.join(OUT, f".{name}.tmp.wav")
    # a pitch-down (asetrate=44100*k) must act on 44.1 kHz audio, and it stretches the clip by 1/k
    m = re.search(r"asetrate=44100\*([0-9.]+)", pre)
    if m:
        pre = "aresample=44100," + pre
    out_dur = dur / float(m.group(1)) if m else dur
    fade_st = out_dur * (0.3 if shot else 0.7)
    dur_fade = out_dur - fade_st
    chain = (
        f"{pre}pan=mono|c0=0.5*c0+0.5*c1,highpass=f=45,"
        + ("acompressor=threshold=-20dB:ratio=3:attack=2:release=80:makeup=2," if shot else "")
        + f"afade=t=in:st=0:d=0.002,afade=t=out:st={fade_st:.3f}:d={dur_fade:.3f}:curve=exp"
    )
    r = run(["ffmpeg", "-hide_banner", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", src,
             "-af", chain, "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", tmp])
    if r.returncode != 0:  # mono sources have no c1
        chain = chain.replace("pan=mono|c0=0.5*c0+0.5*c1,", "")
        r = run(["ffmpeg", "-hide_banner", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", src,
                 "-af", chain, "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", tmp])
    assert r.returncode == 0, r.stderr[-400:]
    g = -1.0 - peak_db(tmp) + gain_db  # peak-normalise to -1 dBFS, then the per-sound trim
    out = os.path.join(OUT, f"{name}.wav")
    r = run(["ffmpeg", "-hide_banner", "-y", "-i", tmp, "-af", f"volume={g:.2f}dB", "-c:a", "pcm_s16le", out])
    assert r.returncode == 0, r.stderr[-400:]
    os.remove(tmp)
    print(f"{name:12s} {dur:.2f}s  {os.path.getsize(out) // 1024} KB")


def synth(name: str, expr: str, dur: float, gain_db: float = 0, fade: bool = True) -> None:
    """Procedural sound (ray gun zap, headshot crack) from an ffmpeg aevalsrc expression."""
    tmp = os.path.join(OUT, f".{name}.tmp.wav")
    r = run(["ffmpeg", "-hide_banner", "-y", "-f", "lavfi", "-i", f"aevalsrc='{expr}':s=44100:d={dur}",
             "-af", f"afade=t=out:st={dur * 0.6:.3f}:d={dur * 0.4:.3f}" if fade else "anull", "-c:a", "pcm_s16le", tmp])
    assert r.returncode == 0, r.stderr[-400:]
    g = -1.0 - peak_db(tmp) + gain_db
    out = os.path.join(OUT, f"{name}.wav")
    run(["ffmpeg", "-hide_banner", "-y", "-i", tmp, "-af", f"volume={g:.2f}dB", "-c:a", "pcm_s16le", out])
    os.remove(tmp)
    print(f"{name:12s} {dur:.2f}s  {os.path.getsize(out) // 1024} KB (synth)")


def feel_pack():
    for name, (rel, a, dur, gain, pre, sr) in FX.items():
        cut(os.path.join(DL, rel), a, dur, gain, pre, name, sr)
    for name, (rel, a, dur, xf, gain) in LOOPS.items():
        loop(os.path.join(DL, rel), a, dur, xf, gain, name)
    # generator hum: 50 Hz mains + harmonics, an exact number of cycles → loops seamlessly
    synth("gen_hum", "0.5*sin(2*PI*50*t)+0.3*sin(2*PI*100*t)+0.16*sin(2*PI*150*t)+0.08*sin(2*PI*250*t)*(0.7+0.3*sin(2*PI*1*t))", 2.0, -6, fade=False)


def fire_loop(name: str, dur: float = 3.0, sr: int = 22050, gain_db: float = -4) -> None:
    """Crackling fire bed: band-limited brown noise + sparse crackle pops, cross-faded so it loops."""
    import array, math, random, wave
    rnd = random.Random(7)
    n, x = int(dur * sr), int(0.4 * sr)
    tot = n + x
    b = 0.0
    lp = 0.0
    out = [0.0] * tot
    pops = []
    for i in range(tot):
        b = 0.985 * b + rnd.uniform(-1, 1) * 0.15  # brown-ish rumble
        lp += 0.18 * (b - lp)  # soften the top end
        flick = 0.75 + 0.25 * math.sin(2 * math.pi * 2.3 * i / sr) * math.sin(2 * math.pi * 0.7 * i / sr)
        v = lp * flick
        if rnd.random() < 0.0016:
            pops.append([i, rnd.uniform(0.3, 1.0), rnd.uniform(1800, 4200)])
        for pp in pops:
            k = i - pp[0]
            if 0 <= k < 300:
                v += pp[1] * math.exp(-k / 38) * math.sin(2 * math.pi * pp[2] * k / sr) * 0.6
        pops = [pp for pp in pops if i - pp[0] < 300]
        out[i] = v
    body = out[:n]
    for i in range(x):  # equal-power wrap
        k = i / x
        body[i] = body[i] * (k ** 0.5) + out[n + i] * ((1 - k) ** 0.5)
    peak = max(abs(v) for v in body) or 1.0
    g = (10 ** ((-1.0 + gain_db) / 20)) * 32767 / peak
    path = os.path.join(OUT, f"{name}.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(array.array("h", [max(-32768, min(32767, int(v * g))) for v in body]).tobytes())
    print(f"{name:14s} {dur:.2f}s  {os.path.getsize(path) // 1024} KB (fire loop)")


def content_pack():
    """#35: throwables, machines, element rounds (Kenney CC0 + synthesised)."""
    cut(os.path.join(DL, "krpg/Audio/metalClick.ogg"), -1, 0.25, -4, "", "pin", 22050)
    cut(os.path.join(DL, f"{K}impactGlass_light_000.ogg"), -1, 0.4, -3, "", "drink", 22050)
    cut(os.path.join(DL, f"{K}impactGlass_light_002.ogg"), -1, 0.45, -3, "asetrate=44100*1.45,", "freeze", 22050)
    cut(os.path.join(DL, f"{K}impactMetal_light_001.ogg"), -1, 0.3, -6, "", "clink", 22050)
    fire_loop("fire_loop")
    # ignition: a rising breathy whoosh that blooms into flame
    synth("ignite", "0.9*(random(0)*2-1)*(1-exp(-18*t))*exp(-3.2*t)*(0.55+0.45*sin(2*PI*7*t))+0.35*sin(2*PI*(90+60*t)*t)*exp(-4*t)", 0.9, -3)
    # lure beep: two short square-ish blips
    synth("beep", "0.7*(sin(2*PI*1760*t)+0.3*sin(2*PI*3520*t))*between(t,0,0.07)+0.7*(sin(2*PI*1760*t)+0.3*sin(2*PI*3520*t))*between(t,0.12,0.19)", 0.22, -6, fade=False)
    # machine jingle (original): a bright four-note bell arpeggio, then a sparkle
    synth("jingle", "0.5*sin(2*PI*523*t)*exp(-5*t)*between(t,0,1.4)+0.5*sin(2*PI*659*(t-0.12))*exp(-5*(t-0.12))*between(t,0.12,1.4)+0.5*sin(2*PI*784*(t-0.24))*exp(-5*(t-0.24))*between(t,0.24,1.4)+0.55*sin(2*PI*1047*(t-0.36))*exp(-3.5*(t-0.36))*between(t,0.36,1.4)+0.18*sin(2*PI*2093*(t-0.36))*exp(-6*(t-0.36))*between(t,0.36,1.4)", 1.4, -4)
    # blackout: the building's hum sags and dies (mains + harmonics sweeping down, a last relay clack)
    synth("powerdown", "(0.55*sin(2*PI*(110*t-30*t*t))+0.3*sin(2*PI*(220*t-60*t*t))+0.15*sin(2*PI*(330*t-90*t*t)))*exp(-1.6*t)+0.5*(random(0)*2-1)*exp(-60*(t-1.45)*(t-1.45)*40)*between(t,1.4,1.55)", 1.7, -3)
    # tesla arc: a buzzing crackle with a falling whine
    synth("zap", "0.6*(random(0)*2-1)*(0.5+0.5*sin(2*PI*120*t))*exp(-9*t)+0.4*sin(2*PI*(2600*t-2200*t*t))*exp(-10*t)", 0.28, -4)


def train_pack():
    """#45 the metro's live line: a two-tone diesel horn, the rumble growing in the tunnel, the pass."""
    # horn: two notes a minor third apart (311 / 392 Hz) with their overtones and a hint of vibrato
    synth("horn", "min(1,t*14)*(0.34*(sin(2*PI*311*t+0.6*sin(2*PI*5*t))+0.5*sin(2*PI*622*t)+0.25*sin(2*PI*933*t))"
          "+0.3*(sin(2*PI*392*t+0.6*sin(2*PI*5*t))+0.5*sin(2*PI*784*t)+0.25*sin(2*PI*1176*t)))", 1.7, -2)
    # the warning rumble: low tones + rail hiss, swelling over the 6 s warning
    synth("train_rumble", "(t/6)*(0.55*sin(2*PI*41*t)+0.3*sin(2*PI*62*t)+0.22*(random(0)*2-1))", 6.0, -6)
    # the pass: a roar that swells and dies, wheels clacking over the joints
    synth("train_pass", "sin(PI*t/3.2)*(0.5*sin(2*PI*48*t)+0.32*sin(2*PI*73*t)+0.4*(random(0)*2-1)"
          "+0.7*exp(-34*mod(t,0.23))*sin(2*PI*120*t))", 3.2, -1)


def main():
    import sys
    if "--train" in sys.argv:  # only the metro train set (#45)
        return train_pack()
    if "--fx" in sys.argv:  # only the feel-pack set (leaves the gun recordings untouched)
        return feel_pack()
    if "--cp" in sys.argv:  # only the content-pack set (#35)
        return content_pack()
    for name, (rel, dur, gain, pre) in SHOTS.items():
        src = os.path.join(FA, rel)
        render(src, onset(src), dur, gain, pre, name, True)
    for name, (rel, a, b, gain, pre) in CLIPS.items():
        src = os.path.join(RL, rel)
        if a < 0:  # (onset, length)
            render(src, onset(src), b, gain, pre, name, False)
        else:
            render(src, a, b - a, gain, pre, name, False)
    # Ray Gun: a bright descending zap with a wobble; Wunderwaffe: deeper, crackling
    synth("ray", "0.8*sin(2*PI*(1900*t-2600*t*t))*exp(-7*t)*(1+0.35*sin(2*PI*38*t))+0.25*sin(2*PI*(950*t-1300*t*t))*exp(-9*t)", 0.32)
    synth("wunder", "0.7*sin(2*PI*(700*t-600*t*t))*exp(-4*t)+0.35*(random(0)*2-1)*exp(-14*t)+0.3*sin(2*PI*(1400*t-900*t*t))*exp(-6*t)*(0.5+0.5*sin(2*PI*55*t))", 0.55)
    # bullet on concrete: a gritty filtered crack + a short low thud
    synth("impact", "0.7*(random(0)*2-1)*exp(-55*t)*(0.6+0.4*sin(2*PI*1800*t))+0.5*sin(2*PI*140*t)*exp(-30*t)", 0.16, -3)
    # ricochet: the click of the hit + a falling whine
    synth("ricochet", "0.5*(random(0)*2-1)*exp(-90*t)+0.55*sin(2*PI*(3400*t-2600*t*t))*exp(-6*t)", 0.42, -4)
    # headshot: a hard tick + a short bony crack + low thump
    feel_pack()
    synth("headshot", "0.55*sin(2*PI*2350*t)*exp(-38*t)+0.5*(random(0)*2-1)*exp(-70*t)+0.6*sin(2*PI*95*t)*exp(-22*t)", 0.22, -2)


if __name__ == "__main__":
    main()
