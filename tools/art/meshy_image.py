#!/usr/bin/env python3
"""Deadlight — Meshy text-to-image fallback (nano-banana) for props the OpenAI filter refuses.

Usage: meshy_image.py <list.json> [name ...] [--force]
Same list format as gen_images.py: {"styles": {...}, "items": [{name, style, prompt, out, aspect?}]}
Images come back with the background removed (transparent PNG).
"""
import json, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

KEY = open(os.path.expanduser("~/.config/ogtd/meshy.key")).read().strip()
API = "https://api.meshy.ai/openapi/v1"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MODEL = os.environ.get("MESHY_IMG_MODEL", "nano-banana-2")


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(f"{API}/{path}", data=data, method=method,
                               headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    for _ in range(6):
        try:
            with urllib.request.urlopen(r, timeout=120) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:400]
            if e.code >= 500 or e.code == 429:
                time.sleep(8)
                continue
            raise RuntimeError(f"HTTP {e.code}: {msg}")
        except Exception:
            time.sleep(8)
    raise RuntimeError("request kept failing")


def gen(e, styles):
    prompt = (styles.get(e.get("style", ""), "") + "\n\n" + e["prompt"]).strip()
    tid = req("POST", "text-to-image", {"ai_model": MODEL, "prompt": prompt, "aspect_ratio": e.get("aspect", "1:1"),
                                        "remove_background": True})["result"]
    while True:
        t = req("GET", f"text-to-image/{tid}")
        if t["status"] == "SUCCEEDED":
            out = os.path.join(ROOT, e["out"])
            os.makedirs(os.path.dirname(out), exist_ok=True)
            urllib.request.urlretrieve(t["image_urls"][0], out)
            return f"OK   {e['name']:14s} -> {e['out']}"
        if t["status"] in ("FAILED", "CANCELED", "EXPIRED"):
            return f"FAIL {e['name']:14s} {t.get('task_error')}"
        time.sleep(4)


def main():
    spec = json.load(open(sys.argv[1]))
    names = [a for a in sys.argv[2:] if not a.startswith("--")]
    force = "--force" in sys.argv
    todo = [e for e in spec["items"] if (not names or e["name"] in names)
            and (force or not os.path.exists(os.path.join(ROOT, e["out"])))]
    print(f"=== {len(todo)} images (meshy {MODEL}) ===", flush=True)
    with ThreadPoolExecutor(max_workers=4) as ex:
        for i, f in enumerate(as_completed([ex.submit(gen, e, spec.get("styles", {})) for e in todo]), 1):
            print(f"[{i}/{len(todo)}] {f.result()}", flush=True)


if __name__ == "__main__":
    main()
