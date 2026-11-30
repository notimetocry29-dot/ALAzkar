"""Deterministic search of hadith sources by Arabic skeleton (no diacritics).

Usage: python3 -I search.py <sources_dir> "<phrase>" [max_hits]
Prints every source passage whose diacritic-free form contains the phrase.
No text is generated here: output is copied verbatim from the source files.
"""
import json
import os
import re
import sys
import unicodedata

DIAC = re.compile(r"[ً-ٰٟۖ-ۭـ]")
PUNCT = re.compile(r"[‏‎،؛؟.,:;\"'«»()\[\]{}!?\-–—~#|@*‘’“”]")


def skel(s: str) -> str:
    s = unicodedata.normalize("NFC", s)
    s = DIAC.sub("", s)
    s = s.replace("ٱ", "ا").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    s = s.replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي")
    s = PUNCT.sub(" ", s)
    return re.sub(r"\s+", " ", s).strip()


def load_units(path):
    name = os.path.basename(path)
    if name.startswith("hj_"):
        d = json.load(open(path, encoding="utf-8"))
        for h in d["hadiths"]:
            yield (name, f"idInBook={h['idInBook']}", h["arabic"])
        return
    if name.startswith("iw_"):
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                parts = line.rstrip("\n").split("|", 3)
                if len(parts) >= 3:
                    yield (name, f"iwno={parts[1]}", parts[2].replace("‏", ""))
        return
    # OpenITI: a unit runs from one hadith-number marker (or heading) to the next.
    num_head = re.compile(r"^### (?:\|+|\$) ?(\d+)\s*-?\s*$|^### \|\|\| (\d+)")
    num_inline = re.compile(r"^# \(?(\d+)\)? ")
    buf, start, num = [], 0, "?"

    def clean(t):
        t = re.sub(r"PageV\d+P\d+|ms\d+|<[^>]+>", " ", t)
        return t

    with open(path, encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            line = line.rstrip("\n")
            if line.startswith("#META") or line.startswith("######"):
                continue
            m = num_head.match(line)
            mi = num_inline.match(line)
            if line.startswith("### ") or mi:
                if buf:
                    yield (name, f"no={num} line={start}", clean(" ".join(buf)))
                buf, start = [], i
                if m:
                    num = m.group(1) or m.group(2)
                    continue
                if mi:
                    num = mi.group(1)
                if line.startswith("### "):
                    continue
            if line.startswith("# "):
                buf.append(line[2:])
            elif line.startswith("~~"):
                buf.append(line[2:])
            elif line.strip():
                buf.append(line)
    if buf:
        yield (name, f"no={num} line={start}", clean(" ".join(buf)))


def main():
    src, phrase = sys.argv[1], sys.argv[2]
    mx = int(sys.argv[3]) if len(sys.argv) > 3 else 20
    key = skel(phrase)
    hits = 0
    for fn in sorted(os.listdir(src)):
        p = os.path.join(src, fn)
        if not os.path.isfile(p) or not (fn[:3] in ("hj_", "oi_", "iw_")):
            continue
        for book, loc, text in load_units(p):
            if key in skel(text):
                hits += 1
                print(f"=== {book} {loc}\n{text}\n")
                if hits >= mx:
                    return


if __name__ == "__main__":
    main()
