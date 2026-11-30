"""Write data/locks.json: SHA-256 of every displayed religious text (hadith, virtues, Quran parts).
The app recomputes these at startup and refuses to show any text whose hash differs.

python3 -I tools/lock.py <repo_dir>
"""
import hashlib
import json
import os
import sys

ROOT = sys.argv[1]
d = json.load(open(os.path.join(ROOT, "data", "adhkar.json"), encoding="utf-8"))
h = lambda s: hashlib.sha256(s.encode("utf-8")).hexdigest()
locks = {}
for it in d["items"]:
    for p, v in it["periods"].items():
        if "text" in v:
            locks[f"{it['id']}:{p}"] = h(v["text"])
        for bi, blk in enumerate(v.get("quran", [])):
            for pi, part in enumerate(blk["parts"]):
                locks[f"{it['id']}:{p}:q{bi}.{pi}"] = h(part["text"])
    for vk in ("virtue", "virtue_evening"):
        if vk in it:
            locks[f"{it['id']}:{vk}"] = h(it[vk])
json.dump(locks, open(os.path.join(ROOT, "data", "locks.json"), "w", encoding="utf-8"), indent=1, sort_keys=True)
print(len(locks), "locks")
