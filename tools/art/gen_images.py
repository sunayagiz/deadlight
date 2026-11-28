#!/usr/bin/env python3
"""Deadlight — batch image generation (OpenAI gpt-image) for concepts, tiles and props.

Usage: gen_images.py <list.json> [name ...] [--force]
Each entry: {name, prompt, out, size?, transparent?, style?: <key in list's "styles">}
The list file is {"styles": {key: text}, "items": [...]}; the style text is prepended.
Key comes from $OPENAI_API_KEY or the macOS Keychain (service OPENAI_API_KEY).
Outputs land under art-src/ (git-ignored) unless `out` says otherwise.
"""
import base64, json, os, re, subprocess, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MODEL = os.environ.get("IMG_MODEL", "gpt-image-2.6-sunburst")


def key() -> str:
    return os.environ.get("OPENAI_API_KEY") or subprocess.run(
        ["security", "find-generic-password", "-a", os.environ["USER"], "-s", "OPENAI_API_KEY", "-w"],
        capture_output=True, text=True).stdout.strip()


def gen(e, styles, K):
    out = os.path.join(ROOT, e["out"])
    os.makedirs(os.path.dirname(out), exist_ok=True)
    prompt = (styles.get(e.get("style", ""), "") + "\n\n" + e["prompt"]).strip()
    body = {"model": MODEL, "prompt": prompt, "size": e.get("size", "1024x1024"), "quality": "high", "n": 1}
    if e.get("transparent"):
        body["background"] = "transparent"
        body["output_format"] = "png"
    last = ""
    for attempt in range(8):
        try:
            req = urllib.request.Request("https://api.openai.com/v1/images/generations", data=json.dumps(body).encode(),
                                         method="POST", headers={"Authorization": f"Bearer {K}", "Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=900) as r:
                d = json.load(r)["data"][0]
            if d.get("b64_json"):
                open(out, "wb").write(base64.b64decode(d["b64_json"]))
            else:
                urllib.request.urlretrieve(d["url"], out)
            return f"OK   {e['name']:14s} -> {e['out']}"
        except urllib.error.HTTPError as ex:
            msg = ex.read().decode()
            if ex.code == 429 or ex.code >= 500:
                m = re.search(r"try again in ([0-9.]+)s", msg)
                time.sleep((float(m.group(1)) if m else 15.0) + 3 + attempt * 2)
                continue
            return f"FAIL {e['name']:14s} {ex.code} {msg[:300]}"
        except Exception as ex:  # network hiccup
            last = str(ex)
            time.sleep(10)
    return f"FAIL {e['name']:14s} retries exhausted {last[:200]}"


def main():
    spec = json.load(open(sys.argv[1]))
    names = [a for a in sys.argv[2:] if not a.startswith("--")]
    force = "--force" in sys.argv
    todo = [e for e in spec["items"] if (not names or e["name"] in names)
            and (force or not os.path.exists(os.path.join(ROOT, e["out"])))]
    print(f"=== {len(todo)} images ({MODEL}) ===", flush=True)
    K = key()
    done = 0
    with ThreadPoolExecutor(max_workers=int(os.environ.get("IMG_PAR", "4"))) as ex:
        futs = [ex.submit(gen, e, spec.get("styles", {}), K) for e in todo]
        for f in as_completed(futs):
            done += 1
            print(f"[{done}/{len(todo)}] {f.result()}", flush=True)


if __name__ == "__main__":
    main()
