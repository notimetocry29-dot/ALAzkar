/* ALAzkar — أذكار الصباح والمساء
   كل النصوص الدينية تُقرأ من data/adhkar.json كما هي، ويُتحقق من بصمتها قبل العرض. */
(() => {
  "use strict";
  const VERSION = "1.0.0-beta.5";
  const CAIRO = { lat: 30.0444, lng: 31.2357, name: "القاهرة" };
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("alz." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("alz." + k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem("alz." + k); } catch {} },
  };
  // UI labels only (not religious text): timing notes shown above some adhkar
  const TAGS = { tahlil10: { morning: "بعد صلاة الفجر", evening: "بعد صلاة المغرب" } };
  const PERIOD_AR = { morning: "الصباح", evening: "المساء" };

  const $ = (id) => document.getElementById(id);
  const ar = (n) => Number(n).toLocaleString("ar-EG");
  const tfmt = (d) => d.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const settings = Object.assign({ fs: 24, vibe: true, autoPeriod: true, light: false }, LS.get("settings", {}));
  let loc = LS.get("loc", CAIRO);
  let DATA = null;
  let period = "morning";
  let key = "";
  let items = [];
  let prog = null;

  /* ---------- integrity ---------- */
  async function sha256(s) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  function lockEntries(d) {
    const out = [];
    for (const it of d.items) {
      for (const [p, v] of Object.entries(it.periods)) {
        if (v.text) out.push([`${it.id}:${p}`, v.text]);
        (v.quran || []).forEach((blk, bi) => blk.parts.forEach((part, pi) => out.push([`${it.id}:${p}:q${bi}.${pi}`, part.text])));
      }
      for (const vk of ["virtue", "virtue_evening"]) if (it[vk]) out.push([`${it.id}:${vk}`, it[vk]]);
    }
    return out;
  }
  async function verify(d, locks) {
    const entries = lockEntries(d);
    if (entries.length !== Object.keys(locks).length) return false;
    for (const [k, s] of entries) if ((await sha256(s)) !== locks[k]) return false;
    return true;
  }
  async function loadData(reload) {
    const opt = reload ? { cache: "reload" } : {};
    const [d, l] = await Promise.all([fetch("data/adhkar.json", opt).then((r) => r.json()), fetch("data/locks.json", opt).then((r) => r.json())]);
    return (await verify(d, l)) ? d : null;
  }

  /* ---------- prayer times & periods ---------- */
  function times(date) {
    const p = adhan.CalculationMethod.Egyptian();
    p.madhab = adhan.Madhab.Shafi;
    return new adhan.PrayerTimes(new adhan.Coordinates(loc.lat, loc.lng), date, p);
  }
  function dayBefore(d) { const x = new Date(d); x.setDate(x.getDate() - 1); return x; }
  function autoPeriod(now) {
    const t = times(now);
    if (now < t.fajr) return "evening";
    if (now < t.dhuhr) return "morning";
    return "evening";
  }
  function keyFor(p, now) {
    const t = times(now);
    if (p === "morning") return "m-" + ymd(now < t.fajr ? dayBefore(now) : now);
    return "e-" + ymd(now < t.dhuhr ? dayBefore(now) : now);
  }
  function currentPeriod(now) {
    if (!settings.autoPeriod) return LS.get("manualPeriod", autoPeriod(now));
    const ov = LS.get("override", null);
    const aKey = keyFor(autoPeriod(now), now);
    if (ov && ov.autoKey === aKey) return ov.period;
    if (ov) LS.del("override");
    return autoPeriod(now);
  }
  function hintFor(p, now) {
    const t = times(now);
    if (p === "morning") {
      if (now >= t.fajr && now < t.sunrise) return `الوقت المختار — حتى الشروق ${tfmt(t.sunrise)}`;
      if (now >= t.sunrise && now < t.dhuhr) return "بعد الشروق — والوقت ممتد حتى الظهر";
      return "اخترت أذكار الصباح";
    }
    if (now >= t.dhuhr && now < t.asr) return `يبدأ الوقت المختار مع العصر ${tfmt(t.asr)}`;
    if (now >= t.asr && now < t.maghrib) return `الوقت المختار — حتى المغرب ${tfmt(t.maghrib)}`;
    if (now >= t.maghrib || now < t.fajr) return "بعد المغرب";
    return "اخترت أذكار المساء";
  }

  /* ---------- progress ---------- */
  function loadProgress() {
    prog = LS.get("p." + key, null);
    if (!prog || !prog.rem) prog = { rem: {} };
    for (const it of items) if (prog.rem[it.id] == null || prog.rem[it.id] > it.count) prog.rem[it.id] = it.count;
  }
  function save() { LS.set("p." + key, prog); }
  function cleanupOld() {
    try {
      const keep = new Set([keyFor("morning", new Date()), keyFor("evening", new Date())].map((k) => "alz.p." + k));
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith("alz.p.") && !keep.has(k)) localStorage.removeItem(k);
      }
    } catch {}
  }
  const isDone = (it) => prog.rem[it.id] === 0;
  const doneCount = () => items.filter(isDone).length;
  const firstPending = () => items.findIndex((it) => !isDone(it));

  /* ---------- render ---------- */
  const SVG_UNDO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';
  const SVG_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const times_ar = (n) => (n === 1 ? "مرة واحدة" : n === 2 ? "مرتين" : n <= 10 ? `${ar(n)} مرات` : `${ar(n)} مرة`);

  function applyTheme() {
    document.body.classList.toggle("morning", period === "morning");
    document.body.classList.toggle("evening", period === "evening");
    document.body.classList.toggle("light", !!settings.light);
    document.body.classList.toggle("dark", !settings.light);
    $("themeColor").setAttribute("content", settings.light ? "#F5F4ED" : "#262624");
    $("tabMorning").setAttribute("aria-selected", period === "morning");
    $("tabEvening").setAttribute("aria-selected", period === "evening");
    document.documentElement.style.setProperty("--fs", settings.fs + "px");
  }
  function measureBar() { document.documentElement.style.setProperty("--barH", $("bar").offsetHeight + 8 + "px"); }
  // visible reading area: between the sticky bar and the counter dock
  function viewArea() {
    const top = $("bar").offsetHeight;
    const dock = $("dock");
    const bottom = dock.classList.contains("off") ? window.innerHeight : dock.getBoundingClientRect().top - 8;
    return { top, bottom, mid: (top + bottom) / 2 };
  }
  // put card i in the middle of the screen (long cards: start right under the bar)
  function centerOn(i, smooth) {
    const c = cards[i];
    if (!c) return;
    const a = viewArea(), h = a.bottom - a.top, r = c.getBoundingClientRect();
    const tall = r.height > h - 16;
    let y = window.scrollY + (tall ? r.top - a.top - 8 : r.top + r.height / 2 - a.mid);
    // first dhikr: if it already covers the middle of the screen without scrolling, keep the title fully visible
    if (i === 0) { const t0 = r.top + window.scrollY, b0 = r.bottom + window.scrollY; if (tall || (t0 <= a.mid && b0 >= a.mid && b0 <= a.bottom)) y = 0; }
    if (y < 0) { const l = $("list"); l.style.paddingTop = (parseFloat(l.style.paddingTop) || 4) - y + "px"; y = 0; }
    window.scrollTo({ top: y, behavior: smooth ? "smooth" : "auto" });
  }

  function textNode(it) {
    const box = el("div", "text");
    const v = it.periods[period];
    if (v.quran) {
      for (const blk of v.quran) {
        const s = el("div", "sura");
        const ayat = [];
        for (const part of blk.parts) {
          if (part.kind === "basmala") s.appendChild(el("span", "basmala", part.text));
          else ayat.push(part.text);
        }
        s.appendChild(el("span", "quran", ayat.join(" ")));
        box.appendChild(s);
      }
    } else box.appendChild(el("span", "hadith", v.text));
    return box;
  }
  function openInfo(it) {
    const box = $("infoBody");
    box.textContent = "";
    const virtue = period === "evening" && it.virtue_evening ? it.virtue_evening : it.virtue;
    if (virtue) box.append(el("span", "lbl", "الفضل"), el("div", "", virtue));
    box.append(el("span", "lbl", "المصدر"), el("div", "src", it.source_display));
    $("info").hidden = false; $("infoBack").hidden = false;
  }
  function closeInfo() { $("info").hidden = true; $("infoBack").hidden = true; }
  const SVG_I = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.1"/></svg>';
  function buildCard(it, i) {
    const c = el("article", "card");
    c.dataset.i = i;
    const top = el("div", "card-top");
    top.appendChild(el("span", "chip", times_ar(it.count)));
    const tag = TAGS[it.id] && TAGS[it.id][period];
    if (tag) top.appendChild(el("span", "chip tag", tag));
    const info = el("button", "info");
    info.innerHTML = SVG_I;
    info.appendChild(document.createTextNode(it.virtue || it.virtue_evening ? "الفضل" : "المصدر"));
    top.appendChild(info);
    const txt = textNode(it);
    const tick = el("span", "tick"); tick.innerHTML = SVG_CHECK;
    const v = it.periods[period];
    const peek = el("span", "peek", v.text || v.quran[0].parts.find((p) => p.kind !== "basmala").text);
    txt.prepend(tick); txt.appendChild(peek);
    c.append(top, txt);
    info.addEventListener("click", (e) => { e.stopPropagation(); openInfo(it); });
    c.addEventListener("pointerdown", () => c.classList.add("press"));
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => c.addEventListener(ev, () => c.classList.remove("press")));
    c.addEventListener("click", () => { if (Date.now() < moveLock) return; tap(i, true); });   // click never fires after a scroll gesture, so scrolling can't count
    return c;
  }
  function updateCard(i) {
    const it = items[i], c = cards[i];
    const done = prog.rem[it.id] === 0;
    c.classList.toggle("done", done);
    if (!done) c.classList.remove("folded");
    c.classList.toggle("cur", i === cur && !done);
  }
  const RING = 2 * Math.PI * 21;
  function updateDock() {
    const it = items[cur];
    const all = doneCount() === items.length;
    $("dock").classList.toggle("off", all);
    $("list").classList.toggle("focus", !all);
    if (!it || all) return;
    const rem = prog.rem[it.id];
    $("dockNum").textContent = ar(rem);
    $("dockSub").textContent = !LS.get("seenTap", false) && rem === it.count ? "اضغط هنا أو على الذكر" : `باقي من ${ar(it.count)}`;
    $("dockRing").style.strokeDashoffset = String(RING * (rem / it.count));
    $("dockRing").style.opacity = rem === it.count ? "0" : "1";
    $("dockUndo").disabled = rem === it.count;
  }
  function updateHeader() {
    const n = doneCount();
    $("tally").textContent = `${ar(n)}/${ar(items.length)}`;
    $("progFill").style.width = `${(n / items.length) * 100}%`;
    $("hint").textContent = hintFor(period, new Date());
    $("heroTitle").textContent = `أذكار ${PERIOD_AR[period]}`;
  }
  function nextStepText() {
    const now = new Date();
    if (period === "morning") return `أذكار المساء — وقتها المختار من العصر ${tfmt(times(now).asr)}`;
    const t = times(now);
    const f = now < t.fajr ? t.fajr : times(new Date(now.getTime() + 864e5)).fajr;
    return `أذكار الصباح — بعد الفجر ${tfmt(f)}`;
  }
  function renderFinish() {
    let f = $("finish");
    if (doneCount() !== items.length) { if (f) f.remove(); return; }
    if (f) return;
    f = el("section", "finish"); f.id = "finish";
    const m = el("div", "mark"); m.innerHTML = SVG_CHECK;
    const b = el("button", "soft-btn ghost", "ابدأ من جديد");
    let armed = false;
    b.onclick = () => {
      if (!armed) { armed = true; b.textContent = "اضغط تاني للتأكيد"; setTimeout(() => { armed = false; b.textContent = "ابدأ من جديد"; }, 3000); return; }
      LS.del("p." + key); loadProgress(); renderAll(true);
    };
    f.append(m, el("p", "big", `تمّت أذكار ${PERIOD_AR[period]}`), el("p", "next", nextStepText()), b);
    $("list").appendChild(f);
    setTimeout(() => f.scrollIntoView({ behavior: "smooth", block: "center" }), 350);
  }
  let cards = [], cur = 0;
  function renderAll(scrollToCur) {
    applyTheme();
    const list = $("list");
    list.textContent = "";
    cards = items.map(buildCard);
    cards.forEach((c, i) => { if (isDone(items[i])) c.classList.add("folded"); list.appendChild(c); });
    cur = Math.max(0, firstPending());
    cards.forEach((_, i) => updateCard(i));
    updateHeader(); updateDock();
    renderFinish();
    measureBar();
    list.style.paddingTop = "4px";
    if (scrollToCur) {
      const fp = firstPending();
      if (fp >= 0) requestAnimationFrame(() => centerOn(fp, false));
      else window.scrollTo(0, 0);
    }
  }

  /* ---------- counting ---------- */
  function vibe(p) { if (settings.vibe && navigator.vibrate) try { navigator.vibrate(p); } catch {} }
  function setCur(i) { const old = cur; cur = i; if (old !== i && cards[old]) updateCard(old); if (cards[i]) updateCard(i); updateDock(); }
  const foldT = {};
  let moveLock = 0;   // while the next dhikr glides to the middle, taps on the cards are ignored
  function tap(i, fromCard) {
    const it = items[i], c = cards[i];
    if (!it) return;
    if (isDone(it)) { if (fromCard) c.classList.toggle("folded"); return; }
    if (i !== cur) setCur(i);
    prog.rem[it.id] -= 1;
    save();
    if (!LS.get("seenTap", false)) LS.set("seenTap", true);
    c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 30);
    const n = $("dockNum"); n.classList.add("bump"); setTimeout(() => n.classList.remove("bump"), 40);
    if (prog.rem[it.id] === 0) {
      vibe([28, 45, 28]);
      moveLock = Date.now() + 900;
      const next = items.findIndex((x, j) => j > i && !isDone(x));
      const nx = next >= 0 ? next : firstPending();
      updateHeader();
      clearTimeout(foldT[i]);
      foldT[i] = setTimeout(() => {
        c.classList.add("folded");
        if (nx >= 0) { setCur(nx); centerOn(nx, true); }
        else updateDock();
        updateCard(i);
        renderFinish();
      }, 380);
      updateCard(i); updateDock();
    } else {
      vibe(12);
      updateDock();
    }
  }
  function undo() {
    const it = items[cur];
    if (!it || prog.rem[it.id] >= it.count) return;
    clearTimeout(foldT[cur]);
    prog.rem[it.id] += 1; save();
    cards[cur].classList.remove("folded");
    updateCard(cur); updateHeader(); updateDock(); renderFinish();
  }
  // after manual scrolling, the bright card + dock follow the pending card sitting in the middle of the screen
  function followScroll() {
    const a = viewArea();
    const r = cards[cur] && !isDone(items[cur]) && cards[cur].getBoundingClientRect();
    if (r && r.top <= a.mid && r.bottom >= a.mid) return;
    let best = -1, bd = Infinity;
    for (let i = 0; i < cards.length; i++) {
      if (isDone(items[i])) continue;
      const q = cards[i].getBoundingClientRect();
      if (q.bottom < a.top || q.top > a.bottom) continue;
      const d = q.top <= a.mid && q.bottom >= a.mid ? 0 : Math.min(Math.abs(q.top - a.mid), Math.abs(q.bottom - a.mid));
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0 && best !== cur) setCur(best);
  }

  /* ---------- period switching ---------- */
  function setPeriod(p, manual) {
    const now = new Date();
    if (manual) {
      if (settings.autoPeriod) {
        const a = autoPeriod(now);
        if (p === a) LS.del("override"); else LS.set("override", { period: p, autoKey: keyFor(a, now) });
      } else LS.set("manualPeriod", p);
    }
    period = p;
    key = keyFor(p, now);
    items = DATA.items.filter((it) => it.periods[p]);
    loadProgress();
    renderAll(true);
  }
  function tick() {
    const p = currentPeriod(new Date());
    if (p !== period || keyFor(p, new Date()) !== key) setPeriod(p, false);
    else $("hint").textContent = hintFor(period, new Date());
  }

  /* ---------- settings sheet ---------- */
  function setToggle(el, v) { el.setAttribute("aria-checked", v ? "true" : "false"); }
  function renderSettings() {
    $("setFont").value = settings.fs;
    setToggle($("setLight"), !!settings.light);
    setToggle($("setVibe"), settings.vibe);
    setToggle($("setAutoPeriod"), settings.autoPeriod);
    $("locName").textContent = loc.name;
    const t = times(new Date());
    const rows = [["الفجر", t.fajr], ["الشروق", t.sunrise], ["الظهر", t.dhuhr], ["العصر", t.asr], ["المغرب", t.maghrib]];
    $("times").textContent = "";
    for (const [n, d] of rows) { const c = document.createElement("div"); c.textContent = n; const b = document.createElement("b"); b.textContent = tfmt(d); c.appendChild(b); $("times").appendChild(c); }
    $("ver").textContent = VERSION;
  }
  function openSheet() { renderSettings(); $("sheet").hidden = false; $("sheetBack").hidden = false; }
  function closeSheet() { $("sheet").hidden = true; $("sheetBack").hidden = true; }
  function saveSettings() { LS.set("settings", settings); }
  let toastT = null;
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2400);
  }

  /* ---------- wake lock (screen stays on while reading) ---------- */
  let wl = null;
  async function keepAwake() { try { if ("wakeLock" in navigator && document.visibilityState === "visible") wl = await navigator.wakeLock.request("screen"); } catch {} }

  /* ---------- wire ---------- */
  function wire() {
    $("tabMorning").onclick = () => { if (period !== "morning") setPeriod("morning", true); };
    $("tabEvening").onclick = () => { if (period !== "evening") setPeriod("evening", true); };
    $("btnSettings").onclick = openSheet;
    $("sheetBack").onclick = closeSheet;
    $("btnClose").onclick = closeSheet;
    $("setFont").oninput = (e) => { settings.fs = +e.target.value; saveSettings(); applyTheme(); };
    $("setLight").onclick = () => { settings.light = !settings.light; saveSettings(); applyTheme(); renderSettings(); };
    $("setVibe").onclick = () => { settings.vibe = !settings.vibe; saveSettings(); renderSettings(); };
    $("setAutoPeriod").onclick = () => {
      settings.autoPeriod = !settings.autoPeriod; saveSettings();
      if (!settings.autoPeriod) LS.set("manualPeriod", period); else LS.del("override");
      renderSettings(); tick();
    };
    $("btnLoc").onclick = () => {
      if (!navigator.geolocation) return toast("الموقع مش متاح على الجهاز ده");
      navigator.geolocation.getCurrentPosition(
        (pos) => { loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, name: "موقعك الحالي" }; LS.set("loc", loc); renderSettings(); tick(); toast("اتحدّثت المواقيت على موقعك"); },
        () => toast("ما قدرتش أوصل للموقع — المواقيت على القاهرة"),
        { timeout: 12000, maximumAge: 3600000 }
      );
    };
    $("btnCairo").onclick = () => { loc = CAIRO; LS.set("loc", loc); renderSettings(); tick(); };
    let rArm = false;
    $("btnReset").onclick = () => {
      const b = $("btnReset");
      if (!rArm) { rArm = true; b.textContent = "اضغط تاني للتأكيد"; b.classList.add("danger"); setTimeout(() => { rArm = false; b.textContent = "مسح تقدم اليوم"; b.classList.remove("danger"); }, 3000); return; }
      rArm = false; b.textContent = "مسح تقدم اليوم"; b.classList.remove("danger");
      LS.del("p." + key); loadProgress(); closeSheet(); renderAll(true); toast(`اتمسح تقدم أذكار ${PERIOD_AR[period]}`);
    };
    $("toast").onclick = () => ($("toast").hidden = true);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { tick(); keepAwake(); } });
    window.addEventListener("resize", measureBar);
    let st = null;
    window.addEventListener("scroll", () => { clearTimeout(st); st = setTimeout(followScroll, 140); }, { passive: true });
    $("dockTap").addEventListener("click", () => tap(cur, false));
    $("dockUndo").onclick = undo;
    $("infoBack").onclick = closeInfo;
    $("infoClose").onclick = closeInfo;
    setInterval(tick, 30000);
  }

  async function start(reload) {
    $("fatal").hidden = true;
    try {
      let d = await loadData(reload);
      if (!d && !reload) d = await loadData(true);
      if (!d) throw new Error("integrity");
      DATA = d;
    } catch (e) {
      $("fatalMsg").textContent = e && e.message === "integrity"
        ? "ملف النصوص مش مطابق لبصمته المراجَعة، فمش هعرضه. جرّب تاني وانت متصل بالنت."
        : "مش قادر أفتح ملف الأذكار. اتأكد إنك فتحت التطبيق مرة وانت متصل بالنت.";
      $("fatal").hidden = false;
      return;
    }
    cleanupOld();
    setPeriod(currentPeriod(new Date()), false);
    keepAwake();
  }

  wire();
  $("btnFatal").onclick = () => start(true);
  start(false);
  if ("serviceWorker" in navigator) {
    // when a new version is deployed, take it over immediately (one reload) instead of showing the old cached app
    const hadSW = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadSW && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
  }
})();
