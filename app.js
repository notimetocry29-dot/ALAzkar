/* ALAzkar — أذكار الصباح والمساء
   كل النصوص الدينية تُقرأ من data/adhkar.json كما هي، ويُتحقق من بصمتها قبل العرض. */
(() => {
  "use strict";
  const VERSION = "1.0.0-beta.1";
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

  const settings = Object.assign({ fs: 26, auto: true, vibe: true, autoPeriod: true }, LS.get("settings", {}));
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
    if (!prog || !prog.rem) {
      prog = { idx: 0, rem: {} };
      for (const it of items) prog.rem[it.id] = it.count;
    }
    for (const it of items) if (prog.rem[it.id] == null) prog.rem[it.id] = it.count;
    prog.idx = Math.min(prog.idx || 0, items.length - 1);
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
  const allDone = () => items.every((it) => prog.rem[it.id] === 0);

  /* ---------- render ---------- */
  function applyTheme() {
    document.body.classList.toggle("morning", period === "morning");
    document.body.classList.toggle("evening", period === "evening");
    $("themeColor").setAttribute("content", period === "morning" ? "#F4EEE3" : "#1E2430");
    $("tabMorning").setAttribute("aria-selected", period === "morning");
    $("tabEvening").setAttribute("aria-selected", period === "evening");
    document.documentElement.style.setProperty("--fs", settings.fs + "px");
  }
  function renderDots() {
    const box = $("dots");
    box.textContent = "";
    items.forEach((it, i) => {
      const b = document.createElement("button");
      b.setAttribute("aria-label", `الذكر ${ar(i + 1)}`);
      if (prog.rem[it.id] === 0) b.classList.add("ok");
      if (i === prog.idx) b.classList.add("cur");
      b.onclick = () => go(i);
      box.appendChild(b);
    });
  }
  function renderText(it) {
    const el = $("text");
    el.textContent = "";
    const v = it.periods[period];
    if (v.quran) {
      for (const blk of v.quran) {
        const s = document.createElement("div");
        s.className = "sura";
        const ayat = [];
        for (const part of blk.parts) {
          if (part.kind === "basmala") {
            const b = document.createElement("span");
            b.className = "basmala";
            b.textContent = part.text;
            s.appendChild(b);
          } else ayat.push(part.text);
        }
        const q = document.createElement("span");
        q.className = "quran";
        q.textContent = ayat.join(" ");
        s.appendChild(q);
        el.appendChild(s);
      }
    } else {
      el.textContent = v.text;
    }
  }
  function renderDetails(it) {
    const box = $("details");
    box.textContent = "";
    const virtue = period === "evening" && it.virtue_evening ? it.virtue_evening : it.virtue;
    if (virtue) {
      const l = document.createElement("span"); l.className = "lbl"; l.textContent = "الفضل";
      const p = document.createElement("div"); p.textContent = virtue;
      box.append(l, p);
    }
    const s = document.createElement("div"); s.className = "src"; s.textContent = it.source_display;
    box.appendChild(s);
  }
  function renderCounter(it) {
    const rem = prog.rem[it.id];
    $("count").textContent = ar(rem);
    $("countSub").textContent = it.count > 1 ? `من ${ar(it.count)}` : "";
    const C = 2 * Math.PI * 52;
    const fg = $("ringFg");
    fg.style.strokeDasharray = C;
    fg.style.strokeDashoffset = C * (rem / it.count);
  }
  function render(resetScroll) {
    applyTheme();
    $("hint").textContent = hintFor(period, new Date());
    if (allDone()) {
      $("reader").hidden = true; $("counter").hidden = true; $("dots").hidden = true;
      $("done").hidden = false;
      $("doneTitle").textContent = `تمّت أذكار ${PERIOD_AR[period]}`;
      return;
    }
    $("reader").hidden = false; $("counter").hidden = false; $("dots").hidden = false; $("done").hidden = true;
    const it = items[prog.idx];
    $("pos").textContent = `${ar(prog.idx + 1)} من ${ar(items.length)}`;
    const tag = TAGS[it.id] && TAGS[it.id][period];
    $("tag").hidden = !tag; $("tag").textContent = tag || "";
    renderText(it);
    renderDetails(it);
    renderCounter(it);
    renderDots();
    if (resetScroll) $("reader").scrollTop = 0;
  }
  function go(i) {
    if (i < 0 || i >= items.length) return;
    prog.idx = i; save();
    $("details").hidden = true; $("btnDetails").setAttribute("aria-expanded", "false");
    render(true);
  }
  function nextPending() {
    for (let k = 1; k <= items.length; k++) {
      const j = (prog.idx + k) % items.length;
      if (prog.rem[items[j].id] > 0) return j;
    }
    return -1;
  }

  /* ---------- counting ---------- */
  function vibe(p) { if (settings.vibe && navigator.vibrate) try { navigator.vibrate(p); } catch {} }
  let advTimer = null;
  function tap() {
    const it = items[prog.idx];
    if (!it) return;
    const tapEl = $("tap");
    tapEl.classList.add("pulse"); setTimeout(() => tapEl.classList.remove("pulse"), 110);
    if (prog.rem[it.id] === 0) { const j = nextPending(); if (j >= 0) go(j); return; }
    prog.rem[it.id] -= 1;
    save();
    if (prog.rem[it.id] === 0) {
      vibe([28, 45, 28]);
      renderCounter(it); renderDots();
      if (allDone()) { clearTimeout(advTimer); advTimer = setTimeout(() => render(true), 600); return; }
      if (settings.auto) { clearTimeout(advTimer); advTimer = setTimeout(() => { const j = nextPending(); if (j >= 0) go(j); }, 450); }
    } else {
      vibe(12);
      renderCounter(it);
    }
  }
  function undo() {
    const it = items[prog.idx];
    if (!it) return;
    clearTimeout(advTimer);
    if (prog.rem[it.id] < it.count) { prog.rem[it.id] += 1; save(); render(false); }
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
    render(true);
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
    setToggle($("setAuto"), settings.auto);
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
    $("tap").addEventListener("pointerdown", (e) => { e.preventDefault(); tap(); });
    $("btnUndo").onclick = undo;
    $("btnNext").onclick = () => go(prog.idx + 1);
    $("btnPrev").onclick = () => go(prog.idx - 1);
    $("tabMorning").onclick = () => setPeriod("morning", true);
    $("tabEvening").onclick = () => setPeriod("evening", true);
    $("btnDetails").onclick = () => {
      const open = $("details").hidden;
      $("details").hidden = !open;
      $("btnDetails").setAttribute("aria-expanded", open ? "true" : "false");
      if (open) setTimeout(() => $("details").scrollIntoView({ behavior: "smooth", block: "nearest" }), 30);
    };
    $("btnRestart").onclick = () => { LS.del("p." + key); loadProgress(); render(true); };
    // swipe on the reading area: right = next, left = previous (same as the gym app)
    let sx = null, sy = null;
    $("reader").addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    $("reader").addEventListener("touchend", (e) => {
      if (sx == null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) go(prog.idx + (dx > 0 ? 1 : -1));
    }, { passive: true });

    $("btnSettings").onclick = openSheet;
    $("sheetBack").onclick = closeSheet;
    $("btnClose").onclick = closeSheet;
    $("setFont").oninput = (e) => { settings.fs = +e.target.value; saveSettings(); applyTheme(); };
    $("setAuto").onclick = () => { settings.auto = !settings.auto; saveSettings(); renderSettings(); };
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
    $("btnReset").onclick = () => { LS.del("p." + key); loadProgress(); closeSheet(); render(true); toast(`اتمسح تقدم أذكار ${PERIOD_AR[period]}`); };
    $("toast").onclick = () => ($("toast").hidden = true);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { tick(); keepAwake(); } });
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
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
