"""Shared Arabic text helpers. Deterministic; no text generation."""
import re
import unicodedata

HARAKAT = re.compile(r"[ً-ٰٟۖ-ۭ]")
TATWEEL = "ـ"
INVIS = re.compile(r"[​-‏‪-‮⁠ ﻿]")
PUNCT = re.compile(r"[،؛؟۔.,:;\"'«»()\[\]{}!?\-–—~#|@*‘’“”٫٬]")


def nfc(s: str) -> str:
    return unicodedata.normalize("NFC", INVIS.sub("", s))


def clean_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def strict(s: str) -> str:
    """Letters only: remove harakat, tatweel, punctuation. Keeps hamza forms."""
    s = nfc(s).replace(TATWEEL, "")
    s = HARAKAT.sub("", s)
    s = PUNCT.sub(" ", s)
    return clean_ws(s)


def loose(s: str) -> str:
    """For locating text only (never for verification)."""
    s = strict(s)
    for a, b in (("ٱ", "ا"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه"), ("ؤ", "و"), ("ئ", "ي"), ("ء", "")):
        s = s.replace(a, b)
    return clean_ws(s)


def tokens(s: str):
    s = PUNCT.sub(" ", nfc(s))
    return [t for t in s.split() if t]


def span_by_anchors(text: str, start: str, end: str, keyfn=loose):
    """Return the exact substring of `text` from anchor `start` through anchor `end`.
    Anchors are matched on the `keyfn` skeleton; the result is copied from `text` verbatim."""
    t = nfc(text)
    # Build skeleton with index map back to t
    sk_chars, idx = [], []
    for i, ch in enumerate(t):
        k = keyfn(ch) if ch.strip() else " "
        if not k:
            continue
        for c in k:
            sk_chars.append(c)
            idx.append(i)
    sk = "".join(sk_chars)
    # collapse spaces while keeping map
    sk2, idx2, prev_space = [], [], False
    for c, i in zip(sk, idx):
        if c == " ":
            if prev_space:
                continue
            prev_space = True
        else:
            prev_space = False
        sk2.append(c)
        idx2.append(i)
    sk = "".join(sk2)
    a, b = keyfn(start), keyfn(end)
    p = sk.find(a)
    if p < 0:
        return None
    q = sk.find(b, p + len(a) - 1 if b != a else p)
    if q < 0:
        return None
    s_i = idx2[p]
    e_i = idx2[q + len(b) - 1]
    # extend to whole-word boundaries (anchors match words, never half words)
    while s_i > 0 and not t[s_i - 1].isspace() and not PUNCT.match(t[s_i - 1]):
        s_i -= 1
    j = e_i + 1
    while j < len(t) and not t[j].isspace() and not PUNCT.match(t[j]):
        j += 1
    return clean_ws(t[s_i:j])
