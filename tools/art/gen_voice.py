#!/usr/bin/env python3
"""Deadlight — survivor voice lines (#35) with OpenAI text-to-speech.

Usage: gen_voice.py [--force]      (reads tools/art/voice.json)
Writes public/assets/audio/vo_<voice>_<line>.wav: mono 22.05 kHz, trimmed, gently
EQ'd (a little grit, no rumble), peak-normalised. Raw downloads stay in art-src/voice/.
The key comes from $OPENAI_API_KEY or the macOS Keychain (service OPENAI_API_KEY);
it is never written anywhere.
"""
import json, os, subprocess, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "art-src", "voice")
OUT = os.path.join(ROOT, "public", "assets", "audio")


def key() -> str:
    return os.environ.get("OPENAI_API_KEY") or subprocess.run(
        ["security", "find-generic-password", "-a", os.environ["USER"], "-s", "OPENAI_API_KEY", "-w"],
        capture_output=True, text=True).stdout.strip()


def tts(K, model, voice, style, text, path):
    body = {"model": model, "voice": voice, "input": text, "instructions": style, "response_format": "wav"}
    for attempt in range(6):
        try:
            req = urllib.request.Request("https://api.openai.com/v1/audio/speech", data=json.dumps(body).encode(), method="POST",
                                         headers={"Authorization": f"Bearer {K}", "Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                open(path, "wb").write(r.read())
            return True
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:200]
            if e.code == 429 or e.code >= 500:
                time.sleep(6 + attempt * 4)
                continue
            raise RuntimeError(f"HTTP {e.code}: {msg}")
    return False


def finish(src, dst):
    # trim leading/trailing silence, cut rumble, a touch of presence + compression, mono 22.05 kHz
    chain = ("silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,"
             "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,"
             "highpass=f=110,equalizer=f=2600:t=q:w=1.2:g=3,acompressor=threshold=-18dB:ratio=3:attack=3:release=90:makeup=2,"
             "afade=t=in:st=0:d=0.004")
    tmp = dst + ".tmp.wav"
    r = subprocess.run(["ffmpeg", "-hide_banner", "-y", "-i", src, "-af", chain, "-ar", "22050", "-ac", "1", "-c:a", "pcm_s16le", tmp], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-300:]
    v = subprocess.run(["ffmpeg", "-hide_banner", "-i", tmp, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    peak = float(v.split("max_volume:")[1].split("dB")[0]) if "max_volume:" in v else 0.0
    subprocess.run(["ffmpeg", "-hide_banner", "-y", "-i", tmp, "-af", f"volume={-1.5 - peak:.2f}dB", "-c:a", "pcm_s16le", dst], capture_output=True)
    os.remove(tmp)


def main():
    spec = json.load(open(os.path.join(ROOT, "tools", "art", "voice.json")))
    force = "--force" in sys.argv
    os.makedirs(RAW, exist_ok=True)
    K = key()
    jobs = []
    for vid, v in spec["voices"].items():
        for name, text in spec["lines"].items():
            dst = os.path.join(OUT, f"vo_{vid}_{name}.wav")
            if force or not os.path.exists(dst):
                jobs.append((vid, v, name, text, dst))
    print(f"=== {len(jobs)} lines ===", flush=True)

    def run(job):
        vid, v, name, text, dst = job
        raw = os.path.join(RAW, f"{vid}_{name}.wav")
        if force or not os.path.exists(raw):
            tts(K, spec["model"], v["voice"], v["style"], text, raw)
        finish(raw, dst)
        return f"{os.path.basename(dst)} {os.path.getsize(dst) // 1024} KB"

    with ThreadPoolExecutor(max_workers=6) as ex:
        for i, f in enumerate(as_completed([ex.submit(run, j) for j in jobs]), 1):
            try:
                print(f"[{i}/{len(jobs)}] {f.result()}", flush=True)
            except Exception as e:
                print(f"[{i}/{len(jobs)}] FAIL {e}", flush=True)


if __name__ == "__main__":
    main()
