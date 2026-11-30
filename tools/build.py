"""Build ALAzkar data from source snapshots, deterministically.

python3 -I tools/build.py <workdir>
Reads tools/spec.json and sources/, writes out/adhkar.json and out/report.json.
Every displayed character is copied from a source file; derived (morning/evening) words
are taken from attested vowelized words in the corpus, never typed.
"""
import collections
import difflib
import hashlib
import json
import os
import re
import sys

WORK = sys.argv[1]
sys.path.insert(0, os.path.join(WORK, "tools"))
from arabic import nfc, strict, loose, tokens, span_by_anchors, HARAKAT, clean_ws  # noqa: E402
from search import load_units  # noqa: E402

RAW = os.path.join(WORK, "sources", "raw")
QDIR = os.path.join(WORK, "sources", "quran")
spec = json.load(open(os.path.join(WORK, "tools", "spec.json"), encoding="utf-8"))

FAMILY = lambda fn: fn[:3]  # hj_ = sunnah.com, iw_ = Islamware, oi_ = Shamela/OpenITI

# ---------- load all units ----------
UNITS = {}          # (file, key) -> text
BYFILE = collections.defaultdict(list)
for fn in sorted(os.listdir(RAW)):
    if fn[:3] not in ("hj_", "iw_", "oi_"):
        continue
    for book, loc, text in load_units(os.path.join(RAW, fn)):
        key = loc.split()[0]
        t = nfc(text)
        UNITS.setdefault((fn, key), t)
        BYFILE[fn].append((key, t, loose(t)))
print("units loaded:", len(UNITS), file=sys.stderr)

# ---------- vowelized word corpus (hj + iw) ----------
VW = collections.defaultdict(collections.Counter)      # strict word -> Counter(vowelized form)
BIG_F = collections.defaultdict(collections.Counter)   # (fam, prev, word) -> Counter(form)
BIGN_F = collections.defaultdict(collections.Counter)  # (fam, word, next) -> Counter(form)
VW_FAM = collections.defaultdict(set)                    # vowelized form -> families
BIGRAM = collections.defaultdict(collections.Counter)   # (strict prev, strict word) -> Counter(form)
BIGRAM_N = collections.defaultdict(collections.Counter) # (strict word, strict next) -> Counter(form)
for fn, lst in BYFILE.items():
    if fn[:3] not in ("hj_", "iw_"):
        continue
    for key, text, _lt in lst:
        toks = tokens(text)
        sk = [strict(t) for t in toks]
        for i, t in enumerate(toks):
            if not HARAKAT.search(t):
                continue
            VW[sk[i]][t] += 1
            VW_FAM[t].add(fn[:3])
            if i > 0:
                BIGRAM[(sk[i - 1], sk[i])][t] += 1
                BIG_F[(fn[:3], sk[i - 1], sk[i])][t] += 1
            if i + 1 < len(toks):
                BIGRAM_N[(sk[i], sk[i + 1])][t] += 1
                BIGN_F[(fn[:3], sk[i], sk[i + 1])][t] += 1


def last_haraka(w):
    h = [c for c in w if HARAKAT.match(c)]
    return h[-1] if h else ""


def choose_form(target_sk, prev_sk=None, next_sk=None, want_last=None):
    """Pick an attested vowelized form for a bare word. Returns (form, evidence).
    Context order: both neighbours (sum of left+right bigram counts), then one side, then unigram."""
    pools = []
    for fam in ("hj_", "iw_"):
        if prev_sk is not None and next_sk is not None:
            both = collections.Counter()
            L, R = BIG_F[(fam, prev_sk, target_sk)], BIGN_F[(fam, target_sk, next_sk)]
            tl, tr = sum(L.values()), sum(R.values())
            for f in set(L) & set(R):
                # product of conditional shares: both neighbours must support the form
                both[f] = round(1_000_000 * (L[f] / tl) * (R[f] / tr))
            if both:
                pools.append((f"both-neighbours:{fam}", both))
                break
        if next_sk is not None and BIGN_F[(fam, target_sk, next_sk)]:
            pools.append((f"next:{fam}", BIGN_F[(fam, target_sk, next_sk)]))
            break
    if prev_sk is not None and BIGRAM[(prev_sk, target_sk)]:
        pools.append(("bigram-prev", BIGRAM[(prev_sk, target_sk)]))
    if next_sk is not None and BIGRAM_N[(target_sk, next_sk)]:
        pools.append(("bigram-next", BIGRAM_N[(target_sk, next_sk)]))
    pools.append(("unigram", VW[target_sk]))
    for name, pool in pools:
        if not pool:
            continue
        cands = pool.most_common()
        if want_last:
            m = [c for c in cands if last_haraka(c[0]) == want_last]
            if m:
                cands = m
        best, n = cands[0]
        if name.startswith("both"):
            n = BIGRAM[(prev_sk, target_sk)][best] + BIGRAM_N[(target_sk, next_sk)][best]
        alts = [c for c, _ in cands[1:4]]
        return best, {"method": name, "count": n, "alternatives": alts, "families": sorted(VW_FAM[best])}
    return None, {"method": "none"}


def derive(text, subs):
    toks = text.split(" ")
    out, notes = [], []
    sk = [strict(t) for t in toks]
    for i, t in enumerate(toks):
        rep = None
        for a, b in subs:
            if sk[i] == strict(a):
                rep = b
        if rep is None:
            out.append(t)
            continue
        prev_sk = strict(out[-1]) if out else None
        nxt = sk[i + 1] if i + 1 < len(sk) else None
        form, ev = choose_form(strict(rep), prev_sk, nxt, want_last=last_haraka(t))
        if form is None:
            notes.append({"word": t, "to": rep, "error": "no attested vowelized form"})
            out.append("⟦" + rep + "⟧")
        else:
            # keep punctuation-free token; preserve trailing punctuation of original
            out.append(form)
            notes.append({"from": t, "to": form, **ev})
    return " ".join(out), notes


def vowelize(text):
    toks = tokens(text)
    sk = [strict(t) for t in toks]
    out, notes = [], []
    for i, t in enumerate(toks):
        prev_sk = strict(out[-1]) if out else None
        nxt = sk[i + 1] if i + 1 < len(sk) else None
        form, ev = choose_form(sk[i], prev_sk, nxt)
        if form is None:
            out.append("⟦" + t + "⟧")
            notes.append({"word": t, "error": "no attested vowelized form"})
        else:
            out.append(form)
            notes.append({"word": t, "to": form, **ev})
    return " ".join(out), notes


def extract(ref):
    if "parts" in ref:
        outs = []
        for part in ref["parts"]:
            t, err = extract(part)
            if err:
                return None, err
            outs.append(t)
        return " ".join(outs), None
    txt = UNITS.get((ref["src"], ref["unit"]))
    if txt is None:
        return None, f"unit not found: {ref['src']} {ref['unit']}"
    s = span_by_anchors(txt, ref["start"], ref["end"])
    if s is None:
        return None, f"anchors not found in {ref['src']} {ref['unit']}"
    # strip stray quote/punctuation marks at the edges, keep inner text verbatim
    s = re.sub(r"^[\s\"'«»“”{}.،:]+|[\s\"'«»“”{}.،:]+$", "", s)
    s = re.sub(r"\(\d+\)", " ", s)  # edition footnote markers like (2)
    s = s.replace("{", " ").replace("}", " ")  # editorial Quran braces inside hadith text
    s = clean_ws(s.replace("‏", ""))
    s = re.sub(r"^[\s,،]+|[\s,،]+$", "", s)
    return s, None


def cross_check(text, own_file):
    """Find the same text (loose skeleton) in other source files; report strict word diffs."""
    key = loose(text)
    res = []
    for fn, lst in BYFILE.items():
        if fn == own_file:
            continue
        for k, t, lt in lst:
            if key in lt:
                # strict compare on the matched window
                st = strict(t).split()
                mine = strict(text).split()
                sm = difflib.SequenceMatcher(None, [loose(w) for w in st], [loose(w) for w in mine], autojunk=False)
                blk = max(sm.get_matching_blocks(), key=lambda b: b.size)
                window = st[blk.a: blk.a + len(mine)] if blk.size else []
                wdiff = [(a, b) for a, b in zip(window, mine) if a != b]
                res.append({"file": fn, "unit": k, "family": fn[:3], "strict_word_diffs": wdiff})
                break
    return res


def veq(w):
    """Typographic-equivalence key: same letters and same pronunciation marks,
    ignoring conventions that do not change reading (sukun, mark placement on lam-alif, dotless ya before hamza)."""
    w = nfc(w).replace("\u0652", "")
    w = re.sub(r"لا([\u064B-\u0652]+)", r"ل\1ا", w)
    w = w.replace("ىْء", "يْء").replace("ىء", "يء")
    return nfc(w)


VEQ_FAM = collections.defaultdict(set)
for form, fams in VW_FAM.items():
    VEQ_FAM[veq(form)] |= fams


def vowel_attest(text, own_file):
    """Words whose vowelized form is not found (exactly or typographically-equivalent)
    in a vowelized source of another family."""
    own = own_file[:3]
    miss = []
    for t in tokens(text):
        if not HARAKAT.search(t):
            continue
        if (VW_FAM.get(t, set()) - {own}) or (VEQ_FAM.get(veq(t), set()) - {own}):
            continue
        miss.append(t)
    return miss


ORTHO_LOG = []


def ortho(s, where):
    """ORTHO-1: a dotless ى that carries a haraka is a consonantal ya; write it ي (majority of sources)."""
    def rep(m):
        ORTHO_LOG.append({"where": where, "from": m.group(0), "to": "ي" + m.group(1)})
        return "ي" + m.group(1)
    return re.sub(r"ى([\u064B-\u0652]+)", rep, nfc(s))


def sha(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


# ---------- Quran ----------
QPC = json.load(open(os.path.join(QDIR, "hafsData_v18.json"), encoding="utf-8"))
QIDX = {(a["sora"], a["aya_no"]): a for a in QPC}
TANZ = open(os.path.join(QDIR, "quran-uthmani-nuqayah.txt"), encoding="utf-8").read().splitlines()
ORDER = [(a["sora"], a["aya_no"]) for a in QPC]


def qskel(s):
    s = nfc(s)
    s = re.sub(r"[٠-٩۰-۹]+", " ", s)  # aya numbers
    s = s.replace("ی", "ي").replace("ٱ", "ا").replace("ۥ", "").replace("ۦ", "")
    s = re.sub(r"[ۖ-ࣰۭ-ࣿؐ-ؚ]", "", s)
    return loose(s).replace(" ", "")


def quran_block(sura, ayat=None, basmala=False):
    parts, checks = [], []
    ayas = ayat or [n for (s, n) in ORDER if s == sura]
    if basmala:
        b = QIDX[(1, 1)]["aya_text"]
        b_clean = re.sub(r"\s*[٠-٩]+\s*$", "", b)
        parts.append({"kind": "basmala", "text": b_clean})
    for n in ayas:
        a = QIDX[(sura, n)]
        line = TANZ[ORDER.index((sura, n))]
        if n == 1 and sura not in (1, 9):
            bas = TANZ[0]
            if line.startswith(bas):
                line = line[len(bas):]
        ok = qskel(a["aya_text"]) == qskel(line)
        checks.append({"aya": f"{sura}:{n}", "match_tanzil_skeleton": ok})
        parts.append({"kind": "aya", "ref": f"{sura}:{n}", "text": a["aya_text"]})
    return parts, checks


# ---------- build ----------
data, report = [], []
for it in spec["items"]:
    rec = {"id": it["id"], "title": it["title"], "count": it["count"], "periods": {},
           "source_display": it["source_display"]}
    rep = {"id": it["id"], "texts": {}, "errors": [], "witnesses": it["witnesses"], "refs": it["refs"]}
    if "quran" in it:
        q = it["quran"]
        suras = q["sura"] if isinstance(q["sura"], list) else [q["sura"]]
        blocks, checks = [], []
        for s in suras:
            b, c = quran_block(s, q.get("ayat") if not isinstance(q["sura"], list) else None, q.get("basmala", False))
            blocks.append({"sura": s, "parts": b})
            checks += c
        for p in it["periods"]:
            rec["periods"][p] = {"quran": blocks}
        rep["quran_checks"] = checks
    else:
        texts = {}
        for p, ref in it.get("text", {}).items():
            s, err = extract(ref)
            if err:
                rep["errors"].append(err)
                continue
            vnotes = None
            if ref.get("vowelize"):
                s, vnotes = vowelize(s)
            texts[p] = (s, ref, vnotes)
        if "both" in texts:
            for p in it["periods"]:
                texts[p] = texts["both"]
            del texts["both"]
        for p, d in it.get("derive", {}).items():
            base = texts[d["from"]]
            s2, notes = derive(base[0], d["subs"])
            texts[p] = (s2, {**base[1], "derived_from": d["from"], "basis": d["basis"]}, notes)
        for p in it["periods"]:
            if p not in texts:
                rep["errors"].append(f"missing text for period {p}")
                continue
            s, ref, notes = texts[p]
            s = ortho(s, f"{it['id']}:{p}")
            rec["periods"][p] = {"text": s, "sha256": sha(s)}
            rep["texts"][p] = {
                "text": s, "src": ref["src"], "unit": ref["unit"],
                "derived": ref.get("derived_from"), "basis": ref.get("basis"),
                "derive_or_vowelize_notes": notes,
                "cross_check": [] if ref.get("derived_from") else (
                    [c for part in ref["parts"] for c in cross_check(extract(part)[0], part["src"])]
                    if "parts" in ref else cross_check(s, ref["src"])),
                "vowel_unattested": vowel_attest(s, ref["src"]),
            }
        if "alt" in it:
            alt = {}
            for p in ("morning", "evening"):
                s, err = extract(it["alt"][p])
                if not err:
                    alt[p] = s
            rec["alt"] = {"label": it["alt"]["label"], **alt}
    for vk in ("virtue", "virtue_evening"):
        if vk in it:
            s, err = extract(it[vk])
            if err:
                rep["errors"].append(err)
            else:
                s = ortho(s, f"{it['id']}:{vk}")
                rec[vk] = s
                rep[vk] = {"text": s, "src": it[vk]["src"], "unit": it[vk]["unit"]}
    data.append(rec)
    report.append(rep)

os.makedirs(os.path.join(WORK, "out"), exist_ok=True)
json.dump({"items": data, "excluded": spec["excluded"]}, open(os.path.join(WORK, "out", "adhkar.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
json.dump(report, open(os.path.join(WORK, "out", "report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
json.dump(ORTHO_LOG, open(os.path.join(WORK, "out", "ortho_log.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("done", len(data), file=sys.stderr)
