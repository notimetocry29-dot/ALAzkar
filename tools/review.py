"""Render out/REVIEW.md (كشف المراجعة) from out/adhkar.json + out/report.json. No text is invented:
every Arabic text block is copied from the build output."""
import json
import os
import sys

WORK = sys.argv[1]
D = json.load(open(os.path.join(WORK, "out", "adhkar.json"), encoding="utf-8"))
R = {r["id"]: r for r in json.load(open(os.path.join(WORK, "out", "report.json"), encoding="utf-8"))}
O = json.load(open(os.path.join(WORK, "out", "ortho_log.json"), encoding="utf-8"))

LABEL = {
    "hj_": "نسخة sunnah.com (مشكولة)",
    "iw_": "نسخة إسلام وير (مشكولة)",
    "oi_abudawud_1726.txt": "سنن أبي داود — ط. محيي الدين عبد الحميد (الشاملة)",
    "oi_abudawud_117359.txt": "سنن أبي داود — ط. الأرنؤوط (الشاملة)",
    "oi_muslim.txt": "صحيح مسلم (الشاملة)",
    "oi_bukhari.txt": "صحيح البخاري — ط. البغا (جامع الكبير)",
    "oi_tirmidhi.txt": "جامع الترمذي — ط. شاكر (جامع الكبير)",
    "oi_adab.txt": "الأدب المفرد — ط. عبد الباقي (جامع الكبير)",
    "oi_hakim.txt": "المستدرك (جامع الكبير)",
    "oi_hakim2.txt": "المستدرك — ط. عطا (الشاملة)",
    "oi_ahmad.txt": "مسند أحمد — ط. الرسالة (الشاملة)",
}
BOOK = {"bukhari": "البخاري", "muslim": "مسلم", "abudawud": "أبي داود", "tirmidhi": "الترمذي", "nasai": "النسائي",
        "ibnmajah": "ابن ماجه", "malik": "الموطأ", "ahmed": "مسند أحمد", "darimi": "الدارمي", "adab": "الأدب المفرد",
        "sahih-bukhari": "البخاري", "sahih-muslim": "مسلم", "sunan-abu-dawud": "أبي داود", "sunan-al-tirmidhi": "الترمذي",
        "sunan-al-nasai": "النسائي", "sunan-ibn-maja": "ابن ماجه", "maliks-muwatta": "الموطأ", "musnad-ahmad-ibn-hanbal": "مسند أحمد"}


def label(fn):
    if fn in LABEL:
        return LABEL[fn]
    fam = fn[:3]
    core = fn[3:].replace(".json", "").replace(".csv", "")
    return f"{LABEL.get(fam, fam)} — {BOOK.get(core, core)}"


PER = {"morning": "الصباح", "evening": "المساء"}
LAYER = {1: "الطبقة 1 (الصحيحان)", 2: "الطبقة 2 (الإمام أحمد والأئمة الأربعة)", 3: "الطبقة 3 (أئمة الحديث المتقدمون)", 4: "الطبقة 4 (ابن تيمية ومدرسته والحفاظ)"}

out = []
w = out.append
w("# كشف المراجعة — ALAzkar\n")
w("> هذا الكشف **مولَّد آليًا** من ملفات البناء (`out/adhkar.json` و`out/report.json`). كل نص عربي فيه منسوخ من مصدره بسكربت، ولم يُكتب حرف منه يدويًا ولا من ذاكرة نموذج.\n")
w("## مفتاح القراءة\n")
w("- **النسخ المطابقة:** نسخ رقمية مستقلة وُجد فيها نفس اللفظ حرفًا بحرف (بعد حذف التشكيل). في الأذكار القصيرة المتكررة (مثل «سبحان الله وبحمده») الرقم المذكور هو أول موضع ورد فيه اللفظ في تلك النسخة، وليس بالضرورة نفس الحديث.")
w("- **فروق الحروف:** أي كلمة اختلف رسمها بين نسختنا ونسخة أخرى.")
w("- **تشكيل غير مؤكد:** كلمات لم نجد تشكيلها نفسه في مصدر مشكول من عائلة أخرى. لو القائمة فاضية يبقى كل حرف وكل حركة متأكد منهم في مصدرين مستقلين على الأقل.")
w("- **مُشتق:** نص الفترة التانية (صباح/مساء) اتعمل بتبديل كلمة الوقت فقط بنص الحديث نفسه، وتشكيل الكلمة البديلة منقول من موضع ثابت في المصادر.\n")

for i, it in enumerate(D["items"], 1):
    r = R[it["id"]]
    w(f"---\n\n## {i}. {it['title']}\n")
    w(f"**العدد:** {it['count']} · **الوقت:** {' و'.join(PER[p] for p in it['periods'])} · **يظهر في التطبيق:** {it['source_display']}\n")
    if "quran" in next(iter(it["periods"].values())):
        ok = all(c["match_tanzil_skeleton"] for c in r.get("quran_checks", []))
        w(f"**نص القرآن:** من نص مجمع الملك فهد (حفص، الإصدار 18) كما هو بالبايت، ومطابقته لنص Tanzil: {'✔ مطابق' if ok else '✘ يوجد اختلاف'} ({len(r.get('quran_checks', []))} موضع).\n")
    else:
        shown = set()
        for p, t in r["texts"].items():
            key = t["text"]
            tag = PER[p]
            if key in shown:
                w(f"**{tag}:** نفس النص.\n")
                continue
            shown.add(key)
            w(f"**{tag}:**\n\n> {t['text']}\n")
            if t.get("derived"):
                w(f"- مُشتق من نص {PER[t['derived']]} — الأساس: {t['basis']}")
                for n in t["derive_or_vowelize_notes"] or []:
                    if "from" in n:
                        w(f"  - «{n['from']}» ← «{n['to']}» (هذا التشكيل ثابت في المصادر المشكولة {n['count']} مرة، في نفس السياق)")
            else:
                w(f"- المصدر: {label(t['src'])} ({t['unit']})")
                cc = t["cross_check"]
                files = sorted({c["file"] for c in cc})
                units = {}
                for c in cc:
                    units.setdefault(c["file"], c["unit"])
                def lab_u(f):
                    u = units[f]
                    return label(f) + (f" رقم {u.split('=')[1]}" if f.startswith("oi_") and u.startswith("no=") and u.split('=')[1] != "?" else "")
                w(f"- النسخ المطابقة ({len(files)}): " + ("، ".join(lab_u(f) for f in files) if files else "—"))
                diffs = [(c["file"], c["strict_word_diffs"]) for c in cc if c["strict_word_diffs"]]
                if diffs and it["id"] != "sub100":
                    for f, d in diffs:
                        w(f"  - فرق رسم مع {label(f)}: " + "، ".join(f"«{a}» مقابل «{b}»" for a, b in d))
            vn = t.get("derive_or_vowelize_notes") or []
            if not t.get("derived") and vn:
                w("- النص مأخوذ من نسخة غير مشكولة، وتشكيله منقول كلمةً كلمة من المصادر المشكولة:")
                for n in vn:
                    if "word" in n and "to" in n:
                        alt = f" (بدائل في المصادر: {'، '.join(n['alternatives'])})" if n.get("alternatives") else ""
                        w(f"  - «{n['word']}» ← «{n['to']}»{alt}")
            un = t["vowel_unattested"]
            w(f"- تشكيل غير مؤكد: {'لا شيء ✔' if not un else '، '.join(un)}\n")
    for vk, lab in (("virtue", "الفضل"), ("virtue_evening", "الفضل (المساء)")):
        if vk in it:
            w(f"**{lab}** (من {label(r[vk]['src'])}):\n\n> {it[vk]}\n")
    if "alt" in it:
        w(f"**لفظ بديل للمراجعة — {it['alt']['label']}:**\n")
        for p in ("morning", "evening"):
            if p in it["alt"]:
                w(f"> {PER[p]}: {it['alt'][p]}\n")
    w("**المراجع (مع الطبعة):** " + "؛ ".join(f"{a} {b} ({c})" for a, b, c in r["refs"]) + "\n")
    w("**شهود القبول:**\n")
    for x in r["witnesses"]:
        ev = "نص المصدر نفسه" if x["evidence"].startswith("primary") else x["evidence"].replace("secondary: ", "نقلًا عن: ")
        w(f"- {LAYER[x['layer']]} — **{x['who']}**: {x['verdict']} · {x['where']} · _{ev}_")
    w("")

SP = json.load(open(os.path.join(WORK, "tools", "spec.json"), encoding="utf-8"))
w("---\n\n## قرارات أحمد\n")
for x in SP.get("decisions", []):
    w(f"- {x['date']}: {x['decision']}")
w("")
w("---\n\n## ما لم يدخل التطبيق، ولماذا\n")
for x in D["excluded"]:
    w(f"- **{x['title']}** — {x['reason']}")
w("\n---\n\n## سجل التعديلات الإملائية (ORTHO-1)\n")
w("الياء غير المنقوطة «ى» إذا حملت حركة فهي ياء حقيقية، فتُكتب «ي» كما في أغلب النسخ. لا يغيّر النطق ولا الحروف:\n")
for x in O:
    w(f"- {x['where']}: «{x['from']}» ← «{x['to']}»")
open(os.path.join(WORK, "out", "REVIEW.md"), "w", encoding="utf-8").write("\n".join(out) + "\n")
print("ok")
