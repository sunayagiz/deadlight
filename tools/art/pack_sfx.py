#!/usr/bin/env python3
"""Deadlight — build the weapon sound set from real CC0 recordings (ffmpeg).

Sources (git-ignored, under art-src/sfx/):
  firearms/  "The Free Firearm Sound Library" (CC0) — opengameart.org/content/the-free-firearm-sound-library
  reload/    CC0 reload packs — opengameart.org: gun-reload-sound-effects (BMacZero), gun-reload-sounds
             (SpringySpringo), shotgun-reload-sound-effects, handgun-reload-sound-effect
Usage: pack_sfx.py            → public/assets/audio/<name>.wav (mono, 44.1 kHz, 16-bit)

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


def synth(name: str, expr: str, dur: float, gain_db: float = 0) -> None:
    """Procedural sound (ray gun zap, headshot crack) from an ffmpeg aevalsrc expression."""
    tmp = os.path.join(OUT, f".{name}.tmp.wav")
    r = run(["ffmpeg", "-hide_banner", "-y", "-f", "lavfi", "-i", f"aevalsrc='{expr}':s=44100:d={dur}",
             "-af", f"afade=t=out:st={dur * 0.6:.3f}:d={dur * 0.4:.3f}", "-c:a", "pcm_s16le", tmp])
    assert r.returncode == 0, r.stderr[-400:]
    g = -1.0 - peak_db(tmp) + gain_db
    out = os.path.join(OUT, f"{name}.wav")
    run(["ffmpeg", "-hide_banner", "-y", "-i", tmp, "-af", f"volume={g:.2f}dB", "-c:a", "pcm_s16le", out])
    os.remove(tmp)
    print(f"{name:12s} {dur:.2f}s  {os.path.getsize(out) // 1024} KB (synth)")


def main():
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
    synth("headshot", "0.55*sin(2*PI*2350*t)*exp(-38*t)+0.5*(random(0)*2-1)*exp(-70*t)+0.6*sin(2*PI*95*t)*exp(-22*t)", 0.22, -2)


if __name__ == "__main__":
    main()
