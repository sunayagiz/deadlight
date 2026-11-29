#!/usr/bin/env python3
"""Deadlight — Meshy character chain: concept PNG -> image-to-3d -> rig -> animations.

Usage: meshy_char.py <name> [<name> ...]     (reads art-src/concepts/<name>.png)
       meshy_char.py --attack [<name> ...]   (attack clip on the existing rig → attack.glb)
Output: art-src/meshy/<name>/{model.glb, rigged.glb, anims.glb, meshy.json}
Resumable: task ids are saved in meshy.json, so a re-run never pays twice.
Key: ~/.config/ogtd/meshy.key (never committed).
"""
import base64, json, os, subprocess, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

KEY = open(os.path.expanduser("~/.config/ogtd/meshy.key")).read().strip()
API = "https://api.meshy.ai/openapi/v1"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Per character: rig type + Meshy library action ids (first = the in-game loop, last = death pose for corpses).
CHARS = {
    "player":   {"rig": "biped", "h": 1.8, "actions": [690, 654, 8]},   # walk+shoot, rifle charge, dead
    "shambler": {"rig": "biped", "h": 1.75, "actions": [650, 674, 8]},  # mummy stagger, stumble, dead
    "runner":   {"rig": "biped", "h": 1.75, "actions": [644, 658, 8]},  # lean sprint, run fast, dead
    "brute":    {"rig": "biped", "h": 2.3, "actions": [669, 645, 8]},   # slow orc walk, limping, dead
    "bloater":  {"rig": "biped", "h": 2.0, "actions": [645, 669, 8]},   # limping, slow orc, dead
    "screamer": {"rig": "biped", "h": 2.1, "actions": [678, 650, 8]},   # unsteady, mummy, dead
    "spitter":  {"rig": "biped", "h": 1.7, "actions": [637, 674, 8]},   # injured walk, stumble, dead
    "boomer":   {"rig": "biped", "h": 1.75, "actions": [674, 645, 8]},  # stumble, limping, dead
    "stalker":  {"rig": "biped", "h": 1.8, "actions": [616, 671, 8]},   # crouch walk, sneaky walk, dead
    "armored":  {"rig": "biped", "h": 1.85, "actions": [646, 650, 8]},  # limping 1, mummy, dead
    "hound":    {"rig": "quadruped", "h": 0, "actions": [1106, 1257, 1250]},  # dog run, wolf run fight, wolf dead
    # #35 bosses
    "butcher":     {"rig": "biped", "h": 2.5, "actions": [669, 112, 8]},  # slow orc walk, frankenstein, dead
    "broodmother": {"rig": "biped", "h": 2.3, "actions": [678, 650, 8]},  # unsteady, mummy, dead
    "warden":      {"rig": "biped", "h": 2.8, "actions": [669, 112, 8]},  # slow orc walk, frankenstein, dead
}


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(f"{API}/{path}", data=data, method=method,
                               headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    for _ in range(6):
        try:
            with urllib.request.urlopen(r, timeout=180) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:500]
            if e.code >= 500 or e.code == 429:
                time.sleep(10)
                continue
            raise RuntimeError(f"HTTP {e.code}: {msg}")
        except Exception:
            time.sleep(10)
    raise RuntimeError("request kept failing")


def poll(kind, tid, tag):
    last = None
    while True:
        t = req("GET", f"{kind}/{tid}")
        s, p = t.get("status"), t.get("progress", 0)
        if (s, p // 25) != last:
            print(f"  [{tag}] {p:3d}% {s}", flush=True)
            last = (s, p // 25)
        if s == "SUCCEEDED":
            return t
        if s in ("FAILED", "CANCELED", "EXPIRED"):
            raise RuntimeError(f"{tag} {s}: {t.get('task_error')}")
        time.sleep(6)


def pick(t, key):
    if key in t:
        return t[key]
    r = t.get("result") or {}
    return r.get(key) if isinstance(r, dict) else None


def run(name):
    cfg = CHARS[name]
    out = os.path.join(ROOT, "art-src", "meshy", name)
    os.makedirs(out, exist_ok=True)
    sp = os.path.join(out, "meshy.json")
    st = json.load(open(sp)) if os.path.exists(sp) else {}
    save = lambda: json.dump(st, open(sp, "w"), indent=2)
    if "model_task" not in st:
        jpg = os.path.join(out, "concept.jpg")
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "92",
                        os.path.join(ROOT, "art-src", "concepts", f"{name}.png"), "--out", jpg], capture_output=True, check=True)
        uri = "data:image/jpeg;base64," + base64.b64encode(open(jpg, "rb").read()).decode()
        body = {"image_url": uri, "ai_model": "latest", "should_remesh": True, "topology": "triangle",
                "target_polycount": 30000, "should_texture": True, "enable_pbr": True,
                "texture_resolution": "2k", "target_formats": ["glb"]}
        if cfg["rig"] == "biped":
            body["pose_mode"] = "a-pose"
        st["model_task"] = req("POST", "image-to-3d", body)["result"]
        save()
        print(f">> {name}: model task {st['model_task']}", flush=True)
    t = poll("image-to-3d", st["model_task"], f"{name} 3D")
    st["model_credits"] = t.get("consumed_credits")
    save()
    if not os.path.exists(os.path.join(out, "model.glb")):
        urllib.request.urlretrieve(t["model_urls"]["glb"], os.path.join(out, "model.glb"))

    if "rig_task" not in st:
        body = {"input_task_id": st["model_task"], "animation_type": cfg["rig"]}
        if cfg["h"]:
            body["height_meters"] = cfg["h"]
        st["rig_task"] = req("POST", "rigging", body)["result"]
        save()
        print(f">> {name}: rig task {st['rig_task']}", flush=True)
    r = poll("rigging", st["rig_task"], f"{name} rig")
    urllib.request.urlretrieve(pick(r, "rigged_character_glb_url"), os.path.join(out, "rigged.glb"))
    ba = pick(r, "basic_animations") or {}
    for k in ("walking_glb_url", "running_glb_url"):
        if ba.get(k):
            urllib.request.urlretrieve(ba[k], os.path.join(out, k.replace("_glb_url", ".glb")))

    if "anim_task" not in st:
        st["anim_task"] = req("POST", "animations", {"rig_task_id": st["rig_task"], "action_ids": cfg["actions"]})["result"]
        save()
        print(f">> {name}: anim task {st['anim_task']}", flush=True)
    a = poll("animations", st["anim_task"], f"{name} anim")
    urllib.request.urlretrieve(pick(a, "animation_glb_url"), os.path.join(out, "anims.glb"))
    st["done"] = True
    save()
    print(f"=== DONE {name}: {sorted(os.listdir(out))}", flush=True)


# Extra clips on the SAME rig (no re-model / re-rig): the zombies' attack (played while
# they claw at a survivor). Output: art-src/meshy/<name>/attack.glb
ATTACK = {
    "shambler": 214,  # punch forward with both fists (grab)
    "runner": 457,    # jumping punch
    "brute": 128,     # heavy two-handed swing
    "bloater": 214,
    "screamer": 386,  # zombie scream
    "spitter": 398,   # crouch, charge and throw (the spit)
    "boomer": 214,
    "stalker": 457,   # jumping punch (the pounce)
    "armored": 4,     # attack
    "hound": 1256,    # wolf jump start (lunge)
    "butcher": 128,   # heavy hammer swing (the cleave)
    "broodmother": 398,  # crouch, charge and throw (the acid lob)
    "warden": 127,    # charged ground slam (the shockwave)
}


def run_attack(name):
    out = os.path.join(ROOT, "art-src", "meshy", name)
    sp = os.path.join(out, "meshy.json")
    st = json.load(open(sp))
    save = lambda: json.dump(st, open(sp, "w"), indent=2)
    if "attack_task" not in st:
        st["attack_task"] = req("POST", "animations", {"rig_task_id": st["rig_task"], "action_ids": [ATTACK[name]]})["result"]
        save()
        print(f">> {name}: attack task {st['attack_task']}", flush=True)
    a = poll("animations", st["attack_task"], f"{name} attack")
    urllib.request.urlretrieve(pick(a, "animation_glb_url"), os.path.join(out, "attack.glb"))
    st["attack_credits"] = a.get("consumed_credits")
    save()
    print(f"=== ATTACK {name} ok", flush=True)


def main():
    if sys.argv[1:2] == ["--attack"]:
        names = sys.argv[2:] or list(ATTACK)
        with ThreadPoolExecutor(max_workers=len(names)) as ex:
            for n, f in {n: ex.submit(run_attack, n) for n in names}.items():
                try:
                    f.result()
                except Exception as e:
                    print(f"!!! {n} FAILED: {e}", flush=True)
        print("balance:", req("GET", "balance").get("balance"), flush=True)
        return
    names = sys.argv[1:] or list(CHARS)
    with ThreadPoolExecutor(max_workers=len(names)) as ex:
        futs = {n: ex.submit(run, n) for n in names}
        for n, f in futs.items():
            try:
                f.result()
            except Exception as e:  # keep the others going
                print(f"!!! {n} FAILED: {e}", flush=True)
    print("balance:", req("GET", "balance").get("balance"), flush=True)


if __name__ == "__main__":
    main()
