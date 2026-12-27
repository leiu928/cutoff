/* Cutoff — planner page */
(async function () {
  "use strict";
  const C = window.Cutoff, Store = C.Store;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]);
  const VIEW = $("#view");
  const GRID_PAD = 12;

  let S, CAT, HIST;
  const ui = { open: {}, sel: null, ghost: null, win: null, gen: null, catQ: "", catCourse: "", catRisk: "", busyWrite: 0 };

  /* ───────────── state ───────────── */
  async function load() {
    S = (await Store.get("state")) || C.defaultState();
    const d = C.defaultState();
    for (const k of Object.keys(d)) if (S[k] == null) S[k] = d[k];
    S.settings = Object.assign({}, d.settings, S.settings);
    S.prefs = Object.assign({}, d.prefs, S.prefs);
    S.solver = Object.assign({}, d.solver, S.solver);
    if (!S.settings.peBuffer) S.settings.peBuffer = { minutes: 30, hard: true };
    if (S.settings.program == null) S.settings.program = "";
    if (S.settings.homeUnits == null) S.settings.homeUnits = "";
    if (!S.settings.units) S.settings.units = { min: "", max: "", midyear: 6 };
    if (S.solver.geSwap == null) S.solver.geSwap = true;
    if (!Array.isArray(S.instructors)) S.instructors = [];
    if (!S.pe) S.pe = { acts: [], only: false };
    if (!Array.isArray(S.curriculum.enrolled)) S.curriculum.enrolled = [];
    if (!S.curriculum.choices) S.curriculum.choices = {};
    if (!S.curriculum.when) S.curriculum.when = {}; // slot label → [course codes], in order of preference
    if (!S.settings.scanTemplate) S.settings.scanTemplate = C.SCHEDULE_URL;
    Object.values(S.terms).forEach((t) => { if (t.crsCode == null) t.crsCode = C.crsTermCode(t.id); });
    if (!S.terms[S.activeTerm]) S.activeTerm = Object.keys(S.terms)[0];
    await loadTerm();
  }
  async function loadTerm() {
    CAT = (await Store.get("catalog:" + S.activeTerm)) || { sections: {} };
    C.applyPairs(CAT); // lab ↔ lecture pairs learned from CRS Preenlistment
    HIST = (await Store.get("snap:" + S.activeTerm)) || {};
    if (CAT.likely && CAT.likelyV !== 2) { delete CAT.likely; Store.set("catalog:" + S.activeTerm, CAT); if (S.terms[S.activeTerm]) S.terms[S.activeTerm].lastScan = 0; }
    // drop dissolved classes captured by older versions
    Object.keys(CAT.sections || {}).forEach((id) => { const x = CAT.sections[id]; if (!x.slots && /DISSOLVED/i.test(JSON.stringify(x))) delete CAT.sections[id]; });
    optCache.clear();
  }
  let saveT = null;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => { ui.busyWrite = Date.now(); Store.set("state", S); }, 120);
  }
  function saveCat() { ui.busyWrite = Date.now(); optCache.clear(); return Store.set("catalog:" + S.activeTerm, CAT); }
  Store.onChange(async (keys) => {
    if (Date.now() - ui.busyWrite < 800) return; // our own write echoing back
    if (keys.some((k) => k === "state" || k.endsWith(":" + S.activeTerm))) {
      await load();
      render();
      toast("Updated from CRS");
    }
  });

  const term = () => S.terms[S.activeTerm];
  const plan = () => term().plans.find((p) => p.id === term().activePlan) || term().plans[0];
  const optCache = new Map();
  const GE_SLOT = "GE (any)";
  /** Flexible curriculum slots: fixed list (any), any GE (anyGE / kind ge without list), or fully free. */
  const slotType = (it) => (it.code ? null : it.kind === "pe" ? "pe" : it.kind === "nstp" ? "nstp" : it.any && it.any.length > 1 ? "list" : it.anyGE || (it.kind === "ge" && !it.any) ? "ge" : it.any && it.any.length === 1 ? null : "free");
  /** When a slot is taken: "any" (free electives & free GEs, unless you set a term) or a term index. */
  const whenFor = (it, ti) => {
    const t = slotType(it);
    if (t !== "free" && t !== "ge") return ti;
    const w = (S.curriculum.when || {})[it.label];
    return w == null || w === "any" ? "any" : +w;
  };
  const NSTP = [["CWTS", "Civic Welfare Training Service"], ["LTS", "Literacy Training Service"], ["ROTC", "Reserve Officers' Training Corps (enlisted through DMST)"]];
  /** Next NSTP course for your chosen component: CWTS 1, then CWTS 2. */
  function nstpNext() {
    const comp = (S.curriculum.choices.NSTP || [])[0];
    if (!comp || comp === "ROTC") return null;
    const done = (S.curriculum.passed || []).concat(S.curriculum.enrolled || []).filter((x) => new RegExp("^" + comp + "\\s*\\d", "i").test(x)).length;
    return done >= 2 ? null : comp + " " + (done + 1);
  }
  /** PE activities: CRS's full catalog, with how many open sections each has this term. Offered first. */
  function peActivities() {
    const acts = {};
    Object.keys(C.PE_NAMES || {}).forEach((a) => (acts[a] = { code: a, offered: 0 }));
    Object.keys(C.PE_VENUES || {}).forEach((k) => { const [course, a] = k.split("|"); if (course === "PE 2") acts[a] = acts[a] || { code: a, offered: 0 }; });
    // what's already in the plan (minus PE), to tell which PE sections fit
    const others = picked().filter((o) => !C.isPE(o.course));
    const hard = busyOn().filter((b) => b.hard);
    Object.values(CAT.sections).filter((x) => C.isPE(x.course)).forEach((x) => {
      const a = C.peActivity({ course: x.course, label: x.name });
      const e = (acts[a] = acts[a] || { code: a, offered: 0 });
      e.secs = e.secs || [];
      const open = !x.slots || x.slots.avail > 0;
      if (open) e.offered++;
      if (x.title && !/^PE\b/i.test(x.title)) e.title = x.title;
      const r = C.risk(C.slotsFor(x));
      const fits = !others.some((o) => C.meetingsOverlap(o.meetings, x.meetings)) && !C.busyConflicts(x.meetings, hard).length;
      e.secs.push({ id: x.id, course: x.course, name: x.name, meetings: x.meetings, open, ratio: r.ratio, level: r.level, fits });
    });
    Object.values(acts).forEach((e) => {
      e.title = e.title || (C.PE_NAMES || {})[e.code] || "";
      if (!e.secs) return;
      e.secs.sort((a, b) => C.dayOrder(a.meetings) - C.dayOrder(b.meetings));
      e.fit = e.secs.filter((x) => x.open && x.fits).length;
      const ok = e.secs.filter((x) => x.open && isFinite(x.ratio));
      e.best = ok.length ? Math.min(...ok.map((x) => x.ratio)) : null;
      e.courses = [...new Set(e.secs.map((x) => x.course))];
    });
    // offered first: ones that fit your plan, then easiest to get
    return Object.values(acts).sort((a, b) => (b.offered > 0) - (a.offered > 0) || (b.fit > 0) - (a.fit > 0) || (a.best ?? 99) - (b.best ?? 99) || (a.title || a.code).localeCompare(b.title || b.code));
  }
  const choicesFor = (label) => (S.curriculum.choices || {})[label] || [];
  const doneKeys = () => new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.codeKey));
  /** GE picks the student marked across free GE slots (minus ones already done or named in the plan). */
  function gePicks() {
    const curr = curriculum(), done = doneKeys(), out = [];
    curr.terms.forEach((t) => t.items.forEach((i) => { if (slotType(i) === "ge") choicesFor(i.label).forEach((c) => { if (!done.has(C.codeKey(c)) && !out.includes(c)) out.push(c); }); }));
    return out;
  }
  const isSlot = (code) => code === GE_SLOT;
  /** Posted GE courses that could fill a "GE (any)" slot: not already in the plan, not passed/taking. */
  /** GEs your curriculum names (directly or in a "Soc Sci 1 / Soc Sci 2" choice), not yet taken, that are posted. */
  function requiredGEPool() {
    const done = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.codeKey));
    const taken = new Set(plan().courses.filter((c) => !isSlot(c.code)).map((c) => C.codeKey(c.code)));
    const named = new Set();
    (curriculum().terms || []).forEach((t) => (t.items || []).forEach((it) => {
      if (it.code && C.isGE(it.code)) named.add(C.codeKey(it.code));
      (it.any || []).forEach((x) => C.isGE(x) && named.add(C.codeKey(x)));
    }));
    return C.courseCodes(CAT.sections).filter((code) => named.has(C.codeKey(code)) && !done.has(C.codeKey(code)) && !taken.has(C.codeKey(code)));
  }
  function gePool() {
    const done = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.codeKey));
    const taken = new Set(plan().courses.filter((c) => !isSlot(c.code)).map((c) => C.codeKey(c.code)));
    return C.courseCodes(CAT.sections).filter((code) => C.isGE(code) && !done.has(C.codeKey(code)) && !taken.has(C.codeKey(code)));
  }
  const opts = (code) => {
    if (isSlot(code)) return gePool().flatMap((c) => opts(c));
    const k = C.normCode(code);
    if (!optCache.has(k)) optCache.set(k, C.optionsFor(CAT.sections, code));
    return optCache.get(k);
  };
  const optByKey = (code, key) => opts(code).find((o) => o.key === key) || null;
  const picked = (p) => (p || plan()).courses.map((c) => (c.pick ? optByKey(c.code, c.pick) : null)).filter(Boolean);
  const busyOn = () => S.busy.filter((b) => b.enabled !== false);
  const meta = (code) => {
    const t = term();
    t.courseMeta = t.courseMeta || {};
    if (!t.courseMeta[code]) {
      const used = Object.values(t.courseMeta).map((m) => m.color);
      const color = C.PALETTE.find((c) => !used.includes(c)) || C.PALETTE[Object.keys(t.courseMeta).length % C.PALETTE.length];
      t.courseMeta[code] = { color };
    }
    return t.courseMeta[code];
  };
  const curriculum = () => (S.curriculum.custom && S.curriculum.id === S.curriculum.custom.id ? S.curriculum.custom : C.PRESETS[S.curriculum.id]) || C.PRESETS["upd-bscs-2018"];
  const titleOf = (code) => {
    if (code === "GE (any)") { const n = gePool().length; return n ? `Any GE that fits · ${n} offered` : "Any GE that fits · scan GE courses first"; }
    const mine = Object.values(CAT.sections).filter((x) => C.normCode(x.course) === C.normCode(code) && x.title);
    const titles = [...new Set(mine.map((x) => x.title))];
    if (titles.length === 1) return titles[0];
    if (titles.length > 1) {
      // e.g. PE 2: one title per activity, so show the picked one's
      const c = plan().courses.find((x) => C.normCode(x.code) === C.normCode(code));
      const o = c && c.pick ? optByKey(c.code, c.pick) : null;
      const t = o && o.parts.map((p) => p.title).find(Boolean);
      return t || titles.length + " different classes";
    }
    const cc = curriculum().courses || {};
    const hit = Object.keys(cc).find((k) => C.normCode(k) === C.normCode(code));
    return hit ? cc[hit].title : (term().courseMeta[code] && term().courseMeta[code].title) || "";
  };
  const fmtR = (m) => C.dayAbbrev(m.days) + " " + C.fmtRange(m.start, m.end, S.settings.h24);
  const when = (o) => (o.tba ? "TBA" : o.meetings.map(fmtR).join(" · "));

  /* ───────────── helpers ───────────── */
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove("show"), 2200);
  }
  function download(name, text, type) {
    const blob = text instanceof Blob ? text : new Blob([text], { type: type || "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg || "Copied"); }
    catch (e) { prompt("Copy:", text); }
  }
  function modal(title, body, onMount) {
    const bg = $("#modal");
    bg.innerHTML = `<div class="modal"><div class="panel-h"><span class="h2 grow">${esc(title)}</span><button class="btn ghost sm" data-close>Close</button></div><div class="panel-b">${body}</div></div>`;
    bg.hidden = false;
    const close = () => { bg.hidden = true; bg.innerHTML = ""; };
    bg.onclick = (e) => { if (e.target === bg || e.target.closest("[data-close]")) close(); };
    if (onMount) onMount(bg, close);
    return close;
  }
  function meterHTML(slots, compact) {
    const r = C.risk(slots);
    let fill = 0;
    if (slots) fill = slots.avail <= 0 ? 0.04 : slots.demand == null ? slots.avail / Math.max(slots.total, 1) : Math.min(1, slots.avail / Math.max(slots.demand, 1));
    const txt = !slots ? "—" : slots.demand == null ? `${slots.avail}/${slots.total}` : `${slots.avail}/${slots.demand}`;
    return `<span class="meter ${r.level}" title="${esc(r.label)}"><span class="bar"><i style="width:${Math.round(fill * 100)}%"></i></span>${compact ? "" : `<span class="lvl-${r.level}">${txt}</span>`}</span>`;
  }
  function riskChip(slots) {
    const r = C.risk(slots);
    const cls = { open: "ok", tight: "warn", risky: "bad", full: "bad", unknown: "" }[r.level];
    return `<span class="chip ${cls}" title="${esc(r.label)}">${r.level === "unknown" ? "no data" : r.reserved ? "reserved" : r.level}</span>`;
  }
  function ensureCourse(code, pickKey) {
    const p = plan();
    let c = p.courses.find((x) => C.normCode(x.code) === C.normCode(code));
    if (!c) { c = { code, required: true, locked: null, excluded: [], pick: null }; p.courses.push(c); meta(code); }
    if (pickKey !== undefined) c.pick = pickKey;
    return c;
  }
  /** Preferences as the engine sees them: generate prefs + the student's instructor list + PE buffer. */
  function sp() {
    const inst = S.instructors || [];
    const named = plan().courses.filter((c) => !isSlot(c.code)).map((c) => C.codeKey(c.code));
    return Object.assign({}, S.prefs, {
      pe: S.pe,
      program: S.settings.program || "",
      gePicks: { codes: gePicks().map(C.codeKey).filter((k) => !named.includes(k)), named },
      peBuffer: S.settings.peBuffer && +S.settings.peBuffer.minutes ? { minutes: +S.settings.peBuffer.minutes, hard: !!S.settings.peBuffer.hard } : null,
      instructors: { w: inst.length ? S.prefs.instructors.w : 0, prefer: inst.filter((x) => x.kind !== "avoid"), avoid: inst.filter((x) => x.kind === "avoid") },
    });
  }
  const peStar = (o) => (C.isPreferredPE(o, S.pe) ? ` <span class="star" title="One of your preferred PEs">★ PE</span>` : "");
  const partTitle = (o) => (o.parts || [o]).map((x) => x.title).find(Boolean) || "";
  const instTag = (o) => C.instructorTag(o, { prefer: (S.instructors || []).filter((x) => x.kind !== "avoid"), avoid: (S.instructors || []).filter((x) => x.kind === "avoid") });
  const whoHTML = (o) => { const t = instTag(o); return esc(o.instructor || "—") + (t === "prefer" ? ` <span class="star" title="On your preferred list">★</span>` : t === "avoid" ? ` <span class="chip bad" style="font-size:10.5px;padding:0 6px">avoid</span>` : ""); };
  function conflictsNow() { return C.planConflicts(picked(), busyOn().filter((b) => b.hard), { peBuffer: sp().peBuffer }); }

  function applyTheme() {
    const t = S.settings.theme;
    const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }

  /* ───────────── header ───────────── */
  function renderTop() {
    $("#termSelect").innerHTML =
      Object.values(S.terms).map((t) => `<option value="${esc(t.id)}" ${t.id === S.activeTerm ? "selected" : ""}>${esc(t.label)}</option>`).join("") +
      `<option value="__new">+ New term…</option>`;
    document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.view === currentView()));
    const pk = picked();
    const units = pk.reduce((a, o) => a + o.units, 0);
    const nc = pk.reduce((a, o) => a + (o.rawUnits - o.units), 0);
    const uw = unitWarning(units);
    const cf = conflictsNow().length;
    const risky = pk.filter((o) => ["risky", "full"].includes(C.risk(o.slots).level)).length;
    const n = Object.keys(CAT.sections).length;
    $("#topStats").innerHTML = `
      <div class="stat ${uw ? "bad" : ""}" title="${esc(uw || "Academic units. PE and NSTP shown after the +, not counted.")}"><b>${units % 1 ? units.toFixed(1) : units}${nc ? `<small style="font-size:11px;opacity:.6"> +${nc}</small>` : ""}</b><span>${uw ? esc(uw.split(":")[0]) : "units"}</span></div>
      <div class="stat ${cf ? "bad" : "ok"}"><b>${cf}</b><span>${cf === 1 ? "issue" : "issues"}</span></div>
      <div class="stat ${risky ? "bad" : ""}"><b>${risky}</b><span>risky</span></div>
      <div class="stat"><b>${n}</b><span>seen</span></div>`;
  }

  /** Faint blocks: where unposted plan courses met last year. */
  function likelyItems() {
    if (!CAT.likely) return [];
    const out = {};
    plan().courses.forEach((c) => {
      if (isSlot(c.code) || C.isPE(c.code) || opts(c.code).length) return;
      (CAT.likely[c.code] || []).forEach((sec) => sec.meetings.forEach((m) => m.days.forEach((d) => {
        // one entry per day+time; several courses at the same time share it
        const k = d + m.start + m.end;
        const e = (out[k] = out[k] || { day: d, start: m.start, end: m.end, codes: [], names: [] });
        if (!e.codes.includes(c.code)) e.codes.push(c.code);
        e.names.push(c.code + " " + sec.name);
      })));
    });
    return Object.values(out);
  }
  const hasLikely = () => likelyItems().length > 0;
  /** Unit-load check. Quiet whenever the plan covers everything the curriculum recommends for the next term. */
  function unitWarning(units) {
    const isMid = /^MY|midyear/i.test(term().id + " " + term().label) || /4$/.test(term().crsCode || "");
    const lim = S.settings.units || {};
    if (isMid && units > (+lim.midyear || 6)) return `over midyear cap: ${units} of ${+lim.midyear || 6} units`;
    const curr = curriculum();
    const prog = C.curriculumProgress(curr, S.curriculum.passed, S.curriculum.enrolled);
    if (prog.nextTermIndex >= 0 && (S.curriculum.passed.length || S.curriculum.enrolled.length)) {
      const need = prog.terms[prog.nextTermIndex].items.filter((i) => !i.doneBy && i.code);
      const inPlan = new Set(plan().courses.map((c) => C.codeKey(c.swappedFrom || c.code)));
      if (need.length && need.every((i) => inPlan.has(C.codeKey(i.code)))) return "";
    }
    if (lim.max && units > +lim.max) return `overload: ${units} > ${lim.max} units`;
    if (lim.min && units && units < +lim.min) return `underload: ${units} < ${lim.min} units`;
    return "";
  }

  /* ───────────── timetable ───────────── */
  function gridBounds(all) {
    if (S.settings.gridAuto !== false) {
      // fit the hours to the classes shown, in 30-min steps, with 30 min of room before the
      // first class and after the last so no block sits on the edge (at least 8 hours shown)
      if (!all.length) return [8 * 60, 17 * 60];
      let s = Math.min(...all.map((m) => Math.floor(C.toMin(m.start) / 30) * 30)) - 30;
      let e = Math.max(...all.map((m) => Math.ceil(C.toMin(m.end) / 30) * 30)) + 30;
      s = Math.max(0, s); e = Math.min(24 * 60, e);
      while (e - s < 8 * 60) { if (s > 7 * 60) s -= 30; if (e - s < 8 * 60) e += 30; }
      return [s, e];
    }
    let s = C.toMin(S.settings.start), e = C.toMin(S.settings.end);
    for (const m of all) { s = Math.min(s, Math.floor(C.toMin(m.start) / 60) * 60); e = Math.max(e, Math.ceil(C.toMin(m.end) / 60) * 60); }
    return [s, e];
  }
  function visibleDays(all) {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
    const sat = S.settings.showSat === "always" || (S.settings.showSat === "auto" && all.some((m) => m.days.includes("Sat")));
    if (sat) days.push("Sat");
    if (all.some((m) => m.days.includes("Sun"))) days.push("Sun");
    return days;
  }
  function lanes(items) {
    // items: [{s,e,...}] on one day → assign lane & lanes count per overlapping cluster
    items.sort((a, b) => a.s - b.s || b.e - a.e);
    let cluster = [], clusterEnd = -1;
    const flush = () => { const n = Math.max(...cluster.map((x) => x.lane)) + 1; cluster.forEach((x) => (x.n = n)); cluster = []; };
    for (const it of items) {
      if (it.s >= clusterEnd && cluster.length) flush();
      const used = new Set(cluster.filter((x) => x.e > it.s).map((x) => x.lane));
      let l = 0; while (used.has(l)) l++;
      it.lane = l; cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e);
    }
    if (cluster.length) flush();
    return items;
  }
  function gridHTML(pk, opt) {
    opt = opt || {};
    const busy = busyOn();
    const ghostM = ui.ghost && !opt.readonly ? ui.ghost.meetings : [];
    const all = pk.flatMap((o) => o.meetings).concat(ghostM, busy);
    const [g0, g1] = gridBounds(all);
    const days = visibleDays(all);
    const H = opt.H || parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hour")) || 46;
    const y = (min) => GRID_PAD + ((min - g0) / 60) * H; // padding keeps the first hour label clear of the day header
    const clashSet = new Set(), tightMap = {};
    C.planConflicts(pk, busy.filter((b) => b.hard), { peBuffer: sp().peBuffer }).forEach((c) => {
      if (c.kind === "tight") { [c.a, c.b].forEach((o) => (tightMap[o.key] = Math.min(tightMap[o.key] ?? 999, c.gap))); return; }
      clashSet.add(c.a.key); if (c.b) clashSet.add(c.b.key);
    });
    const ghostTight = ui.ghost && sp().peBuffer && pk.some((o) => o.course !== ui.ghost.course && C.bufferIssue(o, ui.ghost, sp().peBuffer) != null);
    const ghostBad = ui.ghost && (pk.some((o) => o.course !== ui.ghost.course && C.meetingsOverlap(o.meetings, ui.ghost.meetings)) || C.busyConflicts(ui.ghost.meetings, busy.filter((b) => b.hard)).length);
    let html = `<div class="tt" style="grid-template-columns:58px repeat(${days.length},minmax(110px,1fr))"><div class="tt-corner"></div>`;
    for (const d of days) {
      const n = pk.filter((o) => o.meetings.some((m) => m.days.includes(d))).length;
      html += `<div class="tt-day">${d}<small>${n ? n + " class" + (n > 1 ? "es" : "") : "free"}</small></div>`;
    }
    const height = y(g1) + GRID_PAD;
    html += `<div class="tt-times" style="height:${height}px">`;
    for (let t = Math.ceil(g0 / 60) * 60; t <= g1; t += 60) html += `<div class="tt-time" style="top:${y(t)}px">${C.fmtTime(C.fromMin(t), S.settings.h24)}</div>`;
    html += `</div>`;
    const now = new Date();
    const today = C.DAYS[(now.getDay() + 6) % 7], nowMin = now.getHours() * 60 + now.getMinutes();
    for (const d of days) {
      html += `<div class="tt-col ${d === "Sat" || d === "Sun" ? "weekend" : ""}" data-day="${d}" data-act="${opt.readonly ? "" : "grid-click"}" style="height:${height}px">`;
      for (let t = g0; t <= g1; t += 30) html += `<div class="tt-line ${t % 60 ? "half" : ""}" style="top:${y(t)}px"></div>`;
      if (ui.win && ui.win.day === d && !opt.readonly) html += `<div class="win" style="top:${y(ui.win.from)}px;height:${y(ui.win.to) - y(ui.win.from)}px"></div>`;
      if (d === today && nowMin > g0 && nowMin < g1 && !opt.readonly) html += `<div class="tt-now" style="top:${y(nowMin)}px"></div>`;
      const items = [];
      busy.filter((b) => b.days.includes(d)).forEach((b) => items.push({ s: C.toMin(b.start), e: C.toMin(b.end), busy: b }));
      pk.forEach((o) => o.meetings.forEach((m) => { if (m.days.includes(d)) items.push({ s: C.toMin(m.start), e: C.toMin(m.end), o, m }); }));
      // last year's times: free ones get their own (lane-split) blocks; ones that overlap a pick
      // become a small note on that pick, so real classes keep their full width
      const lkNotes = {};
      if (S.settings.showLikely !== false && !opt.readonly) {
        const mine = items.filter((it) => it.o);
        likelyItems().filter((x) => x.day === d).forEach((x) => {
          const s0 = C.toMin(x.start), e0 = C.toMin(x.end);
          const hit = mine.find((it) => it.s < e0 && s0 < it.e);
          if (hit) { (lkNotes[hit.o.key] = lkNotes[hit.o.key] || []).push(...x.codes); return; }
          items.push(Object.assign({ s: s0, e: e0, lk: true }, x));
        });
      }
      lanes(items);
      for (const it of items) {
        const top = y(it.s) + 1, h = y(it.e) - y(it.s) - 2;
        const left = `calc(${(it.lane / it.n) * 100}% + 3px)`, width = `calc(${100 / it.n}% - 6px)`;
        if (it.lk) {
          html += `<div class="blk likely" style="top:${top}px;height:${h}px;left:${left};width:${width};right:auto;--c:${meta(it.codes[0]).color}"
            title="${esc(it.names.join(", "))} met here last year. Not posted yet this term."><span class="b-code">${esc(it.codes.join(" · "))}?</span>${h > 40 ? `<span class="b-meta">last year</span>` : ""}</div>`;
          continue;
        }
        if (it.busy) {
          html += `<div class="blk busy ${it.busy.hard ? "hard" : ""}" style="top:${top}px;height:${h}px;left:${left};width:${width};right:auto"><span class="b-code">${esc(it.busy.label || "Busy")}</span><span class="b-meta">${it.busy.hard ? "blocked" : "prefer free"}</span></div>`;
          continue;
        }
        const o = it.o, m = it.m, col = meta(o.course).color;
        const isClash = clashSet.has(o.key), tight = !isClash && tightMap[o.key] != null;
        const r = C.risk(o.slots);
        const fill = o.slots ? (o.slots.demand == null ? o.slots.avail / Math.max(1, o.slots.total) : Math.min(1, o.slots.avail / Math.max(1, o.slots.demand))) : 0;
        html += `<div class="blk ${m.kind === "lab" ? "lab" : ""} ${isClash ? "clash" : ""} ${tight ? "tight" : ""} ${ui.sel === o.key ? "sel" : ""}" data-act="${opt.readonly ? "" : "select-opt"}" data-key="${esc(o.key)}" data-code="${esc(o.course)}"
          style="top:${top}px;height:${h}px;left:${left};width:${width};right:auto;--c:${col}" title="${esc(o.fullName + " · " + fmtR(m) + " · " + r.label)}">
          <span class="b-kind">${(() => { const pl = C.placeOfOpt(m, o); return esc([m.kind, pl && pl.area ? (pl.est ? "~" : "") + C.AREA_SHORT[pl.area] : ""].filter(Boolean).join(" · ")); })()}</span>
          <span class="b-code">${esc(o.course)}</span>
          <span class="b-sec">${esc(o.label)}</span>
          ${h > 60 ? `<span class="b-meta">${esc(C.fmtRange(m.start, m.end, S.settings.h24))}${m.room ? " · " + esc(m.room) : ""}</span>` : ""}
          ${h > 80 && o.instructor ? `<span class="b-meta">${esc(o.instructor)}</span>` : ""}
          ${o.slots ? `<span class="b-meter" title="${esc(r.label)}"><i style="width:${Math.round(fill * 100)}%"></i></span>` : ""}
          ${lkNotes[o.key] && !isClash && !tight ? `<span class="b-flag lk" title="Last year, ${esc([...new Set(lkNotes[o.key])].join(", "))} met at this time. It may need this slot.">${esc([...new Set(lkNotes[o.key])].join(" · "))}? last yr</span>` : ""}
          ${isClash ? `<span class="b-flag">Clash</span>` : tight ? `<span class="b-flag" title="PE needs ${sp().peBuffer.minutes} min travel time">${tightMap[o.key]}m gap</span>` : ""}
        </div>`;
      }
      if (ui.ghost && !opt.readonly) ui.ghost.meetings.filter((m) => m.days.includes(d)).forEach((m) => {
        html += `<div class="blk ghost ${ghostBad ? "bad" : ghostTight ? "warn" : ""}" style="top:${y(C.toMin(m.start)) + 1}px;height:${y(C.toMin(m.end)) - y(C.toMin(m.start)) - 2}px"><span class="b-code">${esc(ui.ghost.course)}</span><span class="b-sec">${esc(ui.ghost.label)}</span><span class="b-meta">${esc(C.fmtRange(m.start, m.end, S.settings.h24))}</span></div>`;
      });
      html += `</div>`;
    }
    html += `</div>`;
    return html;
  }

  /* mini timetable for generated results */
  function thumbSVG(options) {
    const W = 220, Hh = 120, days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const all = options.flatMap((o) => o.meetings);
    const useDays = all.some((m) => m.days.includes("Sat")) ? days : days.slice(0, 5);
    const [g0, g1] = gridBounds(all);
    const cw = W / useDays.length, sy = Hh / (g1 - g0);
    let s = `<svg class="thumb" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none">`;
    useDays.forEach((d, i) => { if (i) s += `<line x1="${i * cw}" y1="0" x2="${i * cw}" y2="${Hh}" stroke="currentColor" stroke-opacity=".15"/>`; });
    options.forEach((o) => o.meetings.forEach((m) => m.days.forEach((d) => {
      const i = useDays.indexOf(d); if (i < 0) return;
      s += `<rect x="${i * cw + 1.5}" y="${(C.toMin(m.start) - g0) * sy + 0.5}" width="${cw - 3}" height="${(C.toMin(m.end) - C.toMin(m.start)) * sy - 1}" rx="2" fill="${meta(o.course).color}" fill-opacity=".7"/>`;
    })));
    return s + `</svg>`;
  }

  /* ───────────── PLAN view ───────────── */
  function viewPlan() {
    const p = plan();
    const pk = picked(p);
    const t = term();
    const showInsp = true;
    const curr = curriculum();
    const prog = C.curriculumProgress(curr, S.curriculum.passed, S.curriculum.enrolled);
    const inPlan = new Set(p.courses.map((c) => C.normCode(c.code)));
    const nextItems = prog.nextTermIndex >= 0 ? prog.terms[prog.nextTermIndex].items.filter((i) => !i.doneBy) : [];
    const suggestCodes = [], needChoice = [], anytime = [];
    const passedSet = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.normCode));
    const add = (list, x) => { if (!inPlan.has(C.normCode(x)) && !suggestCodes.includes(x) && !anytime.includes(x)) list.push(x); };
    // what a slot suggests (its picks first)
    const fromSlot = (i, list) => {
      const picksHere = choicesFor(i.label).filter((x) => !doneKeys().has(C.codeKey(x)) && C.courseStatus(curr, x, passedSet).state !== "blocked");
      picksHere.slice(0, 3).forEach((x) => add(list, x));
      if (slotType(i) === "ge") add(list, GE_SLOT);
      else if (!picksHere.length && slotType(i) === "list") i.any.filter((x) => C.courseStatus(curr, x, passedSet).state !== "blocked").slice(0, 3).forEach((x) => add(list, x));
      else if (!picksHere.length && slotType(i) === "free" && list === suggestCodes) needChoice.push(i.label);
    };
    prog.terms.forEach((t, ti) => t.items.forEach((i) => {
      if (i.doneBy) return;
      const w = whenFor(i, ti);
      if (ti === prog.nextTermIndex && (w === ti || w === "any")) {
        if (i.code && i.status.state !== "blocked") add(suggestCodes, i.code);
        else if (!i.code && i.kind === "pe") add(suggestCodes, "PE 2");
        else if (!i.code && i.kind === "nstp") { const n = nstpNext(); if (n) add(suggestCodes, n); else if (!(S.curriculum.choices.NSTP || []).length) needChoice.push("NSTP"); }
        else if (slotType(i)) fromSlot(i, suggestCodes);
        else if (!i.code && i.any && i.any.length === 1 && i.kind !== "pe") add(suggestCodes, i.any[0]);
      } else if (w === prog.nextTermIndex && ti !== prog.nextTermIndex) fromSlot(i, suggestCodes); // moved here by you
      else if (w === "any" && ti !== prog.nextTermIndex) fromSlot(i, anytime);
    }));
    const nextLabel = prog.nextTermIndex >= 0 ? prog.terms[prog.nextTermIndex].label : "";
    const noProgress = !S.curriculum.passed.length && !S.curriculum.enrolled.length;
    const legacy = legacyCount();
    const allCodes = [...new Set([GE_SLOT].concat(C.courseCodes(CAT.sections), Object.keys(curr.courses || {})))];

    let tray = `<aside class="tray"><div class="tray-head">
      <div class="row"><span class="kicker grow">Courses · ${p.courses.length}</span>
        <button class="btn ghost sm" data-act="clear-picks" title="Unpick every section">Unpick all</button></div>
      <form class="add-row" data-form="add-course"><input class="input" name="code" list="codeList" placeholder="Add a course, e.g. CS 12" autocomplete="off" /><button class="btn">Add</button></form>
      <datalist id="codeList">${allCodes.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      ${noProgress ? `<p class="muted" style="font-size:12px;margin:10px 0 0">Suggestions need your progress. <a href="#curriculum">Tick the courses you've passed or are taking</a>.</p>`
        : (suggestCodes.length ? `<div class="kicker" style="margin-top:10px">Next in your curriculum · ${esc(nextLabel)}</div><div class="suggest" style="margin-top:6px">${suggestCodes.slice(0, 12).map((c) => `<button data-act="add-code" data-code="${esc(c)}">+ ${esc(c)}</button>`).join("")}</div>` : "")
          + (anytime.length ? `<div class="kicker" style="margin-top:10px">Anytime · free electives &amp; GEs</div><div class="suggest" style="margin-top:6px">${anytime.slice(0, 8).map((c) => `<button data-act="add-code" data-code="${esc(c)}">+ ${esc(c)}</button>`).join("")}</div>` : "")}
      ${needChoice.length ? `<p class="muted" style="font-size:12px;margin:8px 0 0">${esc(needChoice.join(", "))}: <a href="#curriculum">choose what you want to take</a>.</p>` : ""}
      ${legacy ? `<p class="note" style="margin:10px 0 0">${legacy} saved class${legacy > 1 ? "es" : ""} may be from another term. <a href="#" data-act="clean-legacy">Remove them</a></p>` : ""}
    </div>`;
    if (!p.courses.length) tray += `<div class="empty" style="margin:16px">Add the courses you plan to take. Sections fill in as you browse CRS (or import them in <a href="#catalog">Catalog</a>).</div>`;
    for (const c of p.courses) {
      const list = opts(c.code);
      const cur = c.pick ? optByKey(c.code, c.pick) : null;
      const others = pk.filter((o) => C.normCode(o.course) !== C.normCode(c.code));
      const col = meta(c.code).color;
      const open = ui.open[c.code];
      tray += `<div class="course ${c.later ? "later" : ""}">
        <div class="course-h" data-act="toggle-course" data-code="${esc(c.code)}">
          <span class="sw" style="background:${col}"></span>
          <div style="min-width:0">
            <div class="course-code">${esc(c.code)} ${c.later ? `<span class="chip info" style="font-size:9.5px" title="Left out of Generate and Enlist for this run">next run</span>` : c.required === false ? `<span class="chip" style="font-size:9.5px">optional</span>` : ""}${c.swappedFrom ? `<span class="chip warn" style="font-size:9.5px" title="Recommended this term: ${esc(c.swappedFrom)}">in place of ${esc(c.swappedFrom)}</span>` : ""}${courseNeedsHTML(c.code)}${C.needsPairing(CAT.sections, c.code) ? `<a class="chip warn" style="font-size:9.5px" href="https://crs.upd.edu.ph/preenlistment" target="_blank" rel="noopener" title="Labs pair with specific lectures. Search this course in CRS Preenlistment once so Cutoff can learn the pairs.">pair labs ↗</a>` : ""}</div>
            <div class="course-sub">${esc(titleOf(c.code)) || "&nbsp;"}</div>
            <div class="course-pick ${cur || c.later ? "" : "none"}">${c.later ? "saved for the next run" : cur ? (isSlot(c.code) ? esc(cur.course) + " " : "") + esc(cur.label) + " · " + esc(when(cur)) : list.length ? `pick 1 of ${list.length}` : "no sections seen yet"}</div>
          </div>
          <div class="course-tools">
            ${cur ? meterHTML(cur.slots, true) : ""}
            <button class="icon-btn ${c.locked ? "on" : ""}" data-act="lock" data-code="${esc(c.code)}" title="Lock this pick when generating">${c.locked ? "◆" : "◇"}</button>
            <button class="icon-btn" data-act="req" data-code="${esc(c.code)}" title="Required, optional, or saved for the next run">${c.later ? "later" : c.required === false ? "opt" : "req"}</button>
            ${C.isGE(c.code) && !isSlot(c.code) ? `<button class="icon-btn" data-act="ge-swap" data-code="${esc(c.code)}" title="Take another GE this sem">⇄</button>` : ""}
            <button class="icon-btn" data-act="remove-course" data-code="${esc(c.code)}" title="Remove course">×</button>
          </div>
        </div>`;
      if (open) {
        if (!list.length) {
          tray += `<div class="no-secs">No sections captured for ${esc(c.code)} yet. <a href="#" data-act="scan-one" data-code="${esc(c.code)}">Scan it now</a>, or open it on CRS. It may not be posted yet.</div>`;
        } else {
          tray += `<div class="opts">`;
          const groups = {};
          list.forEach((o) => (groups[C.timeSig(o)] = groups[C.timeSig(o)] || []).push(o));
          const first = (o) => (o.meetings[0] ? C.DAYS.indexOf(o.meetings[0].days[0]) * 1440 + C.toMin(o.meetings[0].start) : 1e9);
          const ordered = Object.values(groups).sort((a, b) => first(a[0]) - first(b[0]));
          const buf = sp().peBuffer;
          const slotCourse = isSlot(c.code);
          if (slotCourse) tray += `<div class="no-secs" style="padding-left:9px">Generate picks the GE that fits best. Pick one yourself below, or click empty time on the grid and choose <b>GEs only</b>.</div>`;
          for (const g of slotCourse ? ordered.filter((g) => !others.some((x) => C.meetingsOverlap(g[0].meetings, x.meetings)) || g.some((o) => o.key === c.pick)).slice(0, 25) : ordered) {
            const o0 = g[0];
            const clash = others.some((x) => C.meetingsOverlap(o0.meetings, x.meetings)) || C.busyConflicts(o0.meetings, busyOn().filter((b) => b.hard)).length;
            const tightHits = !clash && buf ? others.map((x) => [x, C.bufferIssue(o0, x, buf)]).filter((h) => h[1] != null).sort((p, q) => p[1] - q[1]) : [];
            const hasPick = g.some((o) => o.key === c.pick);
            g.sort((a, b) => (C.isPreferredPE(b, S.pe) - C.isPreferredPE(a, S.pe)) || ((instTag(b) === "prefer") - (instTag(a) === "prefer")) || (C.RISK_RANK[C.risk(a.slots).level] - C.RISK_RANK[C.risk(b.slots).level]));
            tray += `<div class="slot ${clash ? "clash" : ""} ${tightHits.length ? "tight" : ""} ${hasPick ? "has-pick" : ""}">
              <div class="slot-h"><span class="slot-when">${esc(when(o0))}${(() => { const a = [...new Set(o0.meetings.map((m) => (C.placeOfOpt(m, o0) || {}).area).filter(Boolean))]; return a.length ? ` <span class="slot-area">${esc(a.map((x) => C.AREA_SHORT[x]).join(" + "))}</span>` : ""; })()}</span><span class="slot-note">${clash ? "clash" : tightHits.length ? `only ${tightHits[0][1]} min ${C.isPE(o0.course) ? "from " + esc(tightHits[0][0].course) : "from PE"}` : g.length > 1 ? g.length + " choices" : ""}</span></div>`;
            for (const o of g) {
              const ex = (c.excluded || []).includes(o.key);
              const title = slotCourse ? o.course + (C.GE_COURSES ? " " + (Object.entries(C.GE_COURSES).find(([k]) => C.codeKey(k) === C.codeKey(o.course)) || ["", ""])[1].replace(/^/, "· ") : "") : C.isPE(o.course) ? partTitle(o) : "";
              tray += `<div class="opt ${c.pick === o.key ? "picked" : ""} ${ex ? "excluded" : ""}" data-act="pick" data-code="${esc(c.code)}" data-key="${esc(o.key)}" data-hover="${esc(o.key)}">
                <span class="opt-name">${title ? esc(title) + " · " : ""}${whoHTML(o)}${peStar(o)}</span>
                <span class="opt-who">${esc(o.label)}${o.classCodes.length ? " · " + esc(o.classCodes.join("+")) : ""}${modeShort((o.parts[o.parts.length - 1] || {}).mode) ? " · " + modeShort(o.parts[o.parts.length - 1].mode) : ""} ${reservedNote(o)}</span>
                <span class="opt-side">${meterHTML(o.slots)}<button class="icon-btn opt-x" data-act="exclude" data-code="${esc(c.code)}" data-key="${esc(o.key)}" title="${ex ? "Allow again" : "Never use this section"}">${ex ? "↺" : "ban"}</button></span>
              </div>`;
            }
            tray += `</div>`;
          }
          tray += `</div>`;
        }
      }
      tray += `</div>`;
    }
    tray += `</aside>`;

    const mainId = mainPlan().id;
    const tabs = t.plans.map((x) => `<span class="plan-tab ${x.id === p.id ? "on" : ""}" data-act="plan-tab" data-id="${x.id}" title="${x.id === mainId ? "Your plan: Enlist uses this one" : "For comparing"}">${x.id === mainId ? `<span class="rank">★</span>` : ""}${esc(x.name)}</span>`).join("");
    const board = `<section class="board">
      <div class="board-bar">
        <div class="plan-tabs">${tabs}<span class="plan-tab" data-act="plan-new" title="New plan to compare: same courses, nothing picked">+</span></div>
        <button class="btn ghost sm" data-act="plan-menu">Plan ▾</button>
        ${hasLikely() ? `<button class="btn ghost sm" data-act="toggle-likely" title="Show where not-yet-posted courses met last year">${S.settings.showLikely === false ? "Show" : "Hide"} last year</button>` : ""}
        <span class="kbd-hint grow">hover a section to preview · click empty time to find classes that fit</span>
        <button class="btn sm" data-act="export-menu">Export ▾</button>
      </div>
      <div class="grid-scroll" id="gridScroll">${gridHTML(pk)}</div>
    </section>`;

    return `<div class="plan ${showInsp ? "" : "no-insp"}">${tray}${board}<aside class="insp" id="insp">${inspHTML()}</aside></div>`;
  }

  /** Per-day path between campus areas, flagging back-and-forth and long walks. */
  function routeHTML(pk) {
    if (!pk.length) return "";
    const rs = C.routes(pk);
    if (!rs.length) return "";
    return `<div class="insp-sec"><div class="kicker" style="margin-bottom:8px">Where you'll be</div>
      ${rs.map((r) => `<div class="route ${r.backtracks ? "bad" : r.longHops.length ? "warn" : ""}">
        <span class="route-day">${C.dayAbbrev([r.day])}</span>
        <span class="route-path">${r.stops.map((x) => `<span class="area a-${x.area || "na"}${x.place && x.place.est ? " est" : ""}" title="${esc((x.place && x.place.building) || "Room not listed")}${x.place && x.place.est ? " (estimate: " + esc(x.place.est) + ")" : x.area === "pe" ? " (assumed: CHK)" : ""}">${esc(x.area ? (x.place && x.place.est ? "~" : "") + C.AREA_SHORT[x.area] : "?")}</span>`).join('<span class="arrow">→</span>')}</span>
        ${r.backtracks ? `<span class="route-note">back-and-forth</span>` : r.longHops.length ? `<span class="route-note">${r.longHops[0].walk} min walk, ${r.longHops[0].gap} min gap</span>` : r.walk ? `<span class="route-note muted" title="${esc(r.hops.map((h) => `${h.a} → ${h.b}: ~${h.walk} min`).join("\n"))}">~${r.walk} min walking</span>` : ""}
      </div>`).join("")}
      <p class="muted" style="font-size:11.5px;margin:8px 0 0"><b>~</b> = estimated room (hover for the source).</p></div>`;
  }

  /** Prerequisite chip from CRS remarks (e.g. "Prerequisite: Math 21"). Informational, never blocking. */
  function courseNeedsHTML(code) {
    const sec = Object.values(CAT.sections).find((x) => C.normCode(x.course) === C.normCode(code) && (x.prereq || x.coreq));
    if (!sec) return "";
    const done = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.normCode));
    const st = sec.prereq ? C.courseStatus({ courses: { [code]: { prereq: sec.prereq } } }, code, done) : { state: "ready", missing: [] };
    const inPlan = new Set(plan().courses.map((c) => C.normCode(c.code)));
    const coMiss = sec.coreq ? C.parsePrereq(sec.coreq).filter((g) => !g.some((x) => done.has(C.normCode(x)) || inPlan.has(C.normCode(x)))).map((g) => g.join(" or ")) : [];
    if (st.state === "blocked") return `<span class="chip bad" style="font-size:9.5px" title="From CRS: Prerequisite: ${esc(sec.prereq)}">needs ${esc(st.missing.join(", "))}</span>`;
    if (coMiss.length) return `<span class="chip warn" style="font-size:9.5px" title="From CRS: Corequisite: ${esc(sec.coreq)}">take with ${esc(coMiss.join(", "))}</span>`;
    return "";
  }
  const modeShort = (m) => (!m ? "" : /^F2F/i.test(m) ? "F2F" : /^BM|blended|with f2f/i.test(m) ? "Blended" : /online|ONL|remote/i.test(m) ? "Online" : "");
  function reservedNote(o) {
    for (const part of o.parts || []) {
      const sl = C.slotsFor(part);
      const txt = C.restrictionText(part);
      if (!sl || !txt) continue;
      const chip = (cls, t) => `<span class="chip ${cls}" style="font-size:10px;padding:0 6px" title="${esc(txt)}">${t}</span>`;
      if (sl.mine) return chip("ok", "has slots for you");
      if (!sl.reservedN) continue;
      if (sl.reserved) return chip("bad", "reserved for " + esc(sl.others.join(", ")));
      return chip("warn", `${sl.total} of ${sl.raw.total} open to you`);
    }
    return "";
  }

  function sparkSVG(id) {
    const rows = HIST[id];
    if (!rows || rows.length < 2) return `<div class="muted" style="font-size:12px">Slot history builds up each time you open this class on CRS.</div>`;
    const W = 280, H = 42;
    const t0 = rows[0][0], t1 = rows[rows.length - 1][0] || t0 + 1;
    const maxV = Math.max(...rows.map((r) => Math.max(r[1], r[3] || 0)), 1);
    const pts = (i) => rows.map((r) => `${((r[0] - t0) / (t1 - t0 || 1)) * (W - 4) + 2},${H - 3 - ((r[i] || 0) / maxV) * (H - 6)}`).join(" ");
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts(3)}" fill="none" stroke="var(--bad)" stroke-width="1.6"/><polyline points="${pts(1)}" fill="none" stroke="var(--ok)" stroke-width="2"/></svg>
      <div class="row" style="font-size:11px"><span class="lvl-open">■ open slots</span><span class="lvl-risky">■ demand</span><span class="grow"></span><span class="muted mono">${rows.length} readings</span></div>`;
  }

  function inspHTML() {
    const p = plan();
    const pk = picked(p);
    if (ui.sel) {
      const course = p.courses.find((c) => (c.pick === ui.sel)) || null;
      const o = course ? optByKey(course.code, ui.sel) : null;
      if (o) {
        const others = pk.filter((x) => x.key !== o.key);
        const sig = C.timeSig(o);
        const twins = C.sameTime(CAT.sections, o).filter((x) => x.key !== o.key);
        const alts = C.alternatives(CAT.sections, o.course, others, busyOn(), sp()).filter((a) => C.timeSig(a.option) !== sig).slice(0, 6);
        const r = C.risk(o.slots);
        const part = o.parts[o.parts.length - 1];
        return `<div class="insp-sec">
            <div class="kicker">${esc(titleOf(o.course))}</div>
            <div class="big-code">${esc(o.course)}</div>
            <div class="mono" style="margin-top:2px">${esc(o.label)}</div>
            <div class="codes">${o.classCodes.map((cc) => `<span class="code-pill" data-act="copy" data-text="${esc(cc)}" title="Copy class code">${esc(cc)}</span>`).join("") || `<span class="muted">No class code (imported)</span>`}</div>
            <dl class="dl">
              ${o.meetings.map((m) => `<dt>${esc(m.kind || "meets")}</dt><dd class="mono">${esc(fmtR(m))}${m.room ? `<br><span class="muted">${esc(m.room)}</span>` : ""}</dd>`).join("") || "<dt>meets</dt><dd>TBA</dd>"}
              <dt>Instructor</dt><dd>${whoHTML(o)}</dd>
              <dt>Units</dt><dd class="mono">${o.rawUnits}${o.rawUnits !== o.units ? " (non-credit)" : ""}</dd>
              ${part.mode ? `<dt>Mode</dt><dd>${esc(part.mode)}</dd>` : ""}
              ${o.parts.some((x) => C.restrictionText(x)) ? `<dt>Restrict.</dt><dd>${esc(o.parts.map((x) => C.restrictionText(x)).filter(Boolean).join(" · "))}<br>${reservedNote(o)}</dd>` : ""}
              ${o.parts.some((x) => x.prereq || x.coreq) ? `<dt>Requires</dt><dd>${esc(o.parts.map((x) => [x.prereq && "Prereq: " + x.prereq, x.coreq && "Coreq: " + x.coreq].filter(Boolean).join(" · ")).filter(Boolean).join(" "))}</dd>` : ""}
              ${(() => { const pls = [...new Map(o.meetings.map((m) => C.placeOfOpt(m, o)).filter(Boolean).map((p) => [p.building, p])).values()]; return pls.length ? `<dt>Where</dt><dd>${pls.map((pl) => esc(pl.building) + (pl.usual ? ` <span class="muted">(usually, per CHK's 1st-sem list)</span>` : pl.est ? ` <span class="muted">(estimate: ${esc(pl.est)})</span>` : "")).join("<br>")}</dd>` : ""; })()}
              ${part.crsConflicts ? `<dt>CRS says</dt><dd class="lvl-risky">clashes with ${esc(part.crsConflicts)}</dd>` : ""}
              <dt>Slots</dt><dd>${meterHTML(o.slots)}<br><span class="lvl-${r.level}" style="font-size:12px">${esc(r.label)}</span></dd>
              <dt>Seen</dt><dd class="mono" style="font-size:11.5px">${part.seenAt ? new Date(part.seenAt).toLocaleString() : "—"}</dd>
            </dl>
          </div>
          <div class="insp-sec"><div class="kicker" style="margin-bottom:4px">Same time · choose your instructor</div>
            ${twins.length ? twins.map((x) => `<div class="alt" data-act="pick" data-code="${esc(o.course)}" data-key="${esc(x.key)}">
              <span><span class="opt-name">${C.isPE(x.course) && partTitle(x) ? esc(partTitle(x)) + " · " : ""}${whoHTML(x)}${peStar(x)}</span><br><span class="opt-who">${esc(x.label)}${x.classCodes.length ? " · " + esc(x.classCodes.join("+")) : ""}</span></span>
              <span>${meterHTML(x.slots)}</span></div>`).join("") : `<div class="muted" style="font-size:12.5px">No other section of ${esc(o.course)} meets at this time.</div>`}
          </div>
          <div class="insp-sec"><div class="kicker" style="margin-bottom:6px">Slot history</div>${sparkSVG(part.id)}</div>
          <div class="insp-sec"><div class="row"><span class="kicker grow">Other times that fit</span></div>
            ${alts.length ? alts.map((a) => `<div class="alt" data-act="pick" data-code="${esc(o.course)}" data-key="${esc(a.option.key)}" data-hover="${esc(a.option.key)}">
              <span><span class="opt-name">${esc(a.option.label)}</span><br><span class="opt-when">${esc(when(a.option))}</span><br><span class="opt-who">${whoHTML(a.option)}</span></span>
              <span>${meterHTML(a.option.slots)}</span></div>`).join("") : `<div class="muted" style="font-size:12.5px;margin-top:6px">No other section of ${esc(o.course)} fits around your other picks.</div>`}
          </div>`;
      }
    }
    if (ui.win) {
      const exclude = p.courses.map((c) => C.normCode(c.code));
      const fitsAll = C.fitsWindow(CAT.sections, ui.win.day, ui.win.from, ui.win.to, pk, exclude, sp().peBuffer);
      const done = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.codeKey));
      const fits = fitsAll.filter((o) => !ui.geOnly || (C.isGE(o.course) && !done.has(C.codeKey(o.course)))).slice(0, 40);
      return `<div class="insp-sec"><div class="kicker">Free window</div>
        <div class="big-code" style="font-size:22px">${ui.win.day} ${C.fmtRange(C.fromMin(ui.win.from), C.fromMin(ui.win.to), S.settings.h24)}</div>
        <p class="muted" style="font-size:12.5px;margin:6px 0 0">Classes you've seen on CRS that fit here and clash with nothing in this plan.</p>
        <div class="seg" style="margin-top:8px"><button class="${ui.geOnly ? "" : "on"}" data-act="ge-only" data-v="">All classes</button><button class="${ui.geOnly ? "on" : ""}" data-act="ge-only" data-v="1">GEs only</button></div></div>
        <div class="insp-sec">${fits.length ? fits.map((o) => `<div class="alt" data-act="add-pick" data-code="${esc(o.course)}" data-key="${esc(o.key)}" data-hover="${esc(o.key)}">
          <span><b>${esc(o.course)}</b> <span class="opt-name">${esc(o.label)}</span><br><span class="opt-when">${esc(when(o))}</span><br><span class="opt-who">${esc(titleOf(o.course))}</span></span>
          <span>${meterHTML(o.slots)}</span></div>`).join("") : `<div class="empty">Nothing seen yet fits this window.</div>`}</div>`;
    }
    const cf = C.planConflicts(pk, busyOn().filter((b) => b.hard), { peBuffer: sp().peBuffer });
    const missing = p.courses.filter((c) => !c.pick && !c.later);
    const pkByRisk = pk.slice().sort((a, b) => C.RISK_RANK[C.risk(b.slots).level] - C.RISK_RANK[C.risk(a.slots).level]);
    const m = C.metrics(pk);
    return `<div class="insp-sec"><div class="kicker">${esc(p.name)} · overview</div>
        <dl class="dl">
          <dt>Units</dt><dd class="mono">${m.units}</dd>
          <dt>On campus</dt><dd class="mono">${m.campusDays} day${m.campusDays === 1 ? "" : "s"}</dd>
          <dt>Earliest</dt><dd class="mono">${m.earliest != null ? C.fmtTime(C.fromMin(m.earliest), S.settings.h24) : "—"}</dd>
          <dt>Latest</dt><dd class="mono">${m.latest ? C.fmtTime(C.fromMin(m.latest), S.settings.h24) : "—"}</dd>
          <dt>Idle time</dt><dd class="mono">${(m.gapTotal / 60).toFixed(1)} h/wk</dd>
        </dl></div>
      ${routeHTML(pk)}
      ${cf.length ? `<div class="insp-sec"><div class="kicker" style="margin-bottom:8px">Needs attention · ${cf.length}</div><ul class="conflict-list">${cf.map((c) => c.kind === "tight"
        ? `<li class="tight" data-act="select-opt" data-key="${esc(c.a.key)}">${esc(c.a.course)} and ${esc(c.b.course)}: only ${c.gap} min apart (PE needs ${sp().peBuffer.minutes})</li>`
        : `<li data-act="select-opt" data-key="${esc(c.a.key)}">${esc(c.a.course)} clashes with ${c.b ? esc(c.b.course) : esc(c.busy.label || "busy time")}</li>`).join("")}</ul></div>` : ""}
      ${missing.length ? `<div class="insp-sec"><div class="kicker" style="margin-bottom:6px">Not picked yet</div>${missing.map((c) => `<span class="chip" style="margin:0 4px 4px 0">${esc(c.code)}</span>`).join("")}
        <p style="font-size:12.5px;margin:8px 0 0"><a href="#generate">Generate</a> fills these in for you.</p></div>` : ""}
      ${pkByRisk.length ? `<div class="insp-sec"><div class="kicker" style="margin-bottom:6px">Slot pressure</div>${pkByRisk.map((o) => `<div class="row" style="padding:3px 0;font-size:12.5px"><span class="grow"><b>${esc(o.course)}</b> <span class="muted">${esc(o.label)}</span></span>${meterHTML(o.slots)}</div>`).join("")}</div>` : ""}`;
  }

  /* ───────────── GENERATE view ───────────── */
  const W_LABEL = ["Off", "A little", "Care", "A lot"];
  function wSeg(key) {
    const w = S.prefs[key].w;
    return `<span class="seg">${W_LABEL.map((l, i) => `<button class="${w === i ? "on" : ""}" data-act="pref-w" data-pref="${key}" data-w="${i}">${l}</button>`).join("")}</span>`;
  }
  function dayChips(sel, act) {
    return `<span class="daychips">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<button class="${sel.includes(d) ? "on" : ""}" data-act="${act}" data-day="${d}">${C.dayAbbrev([d])}</button>`).join("")}</span>`;
  }
  function viewGenerate() {
    const P = S.prefs, p = plan();
    const pref = (key, title, body) => `<div class="pref ${P[key].w ? "" : "off"}"><div class="pref-h"><b>${title}</b>${wSeg(key)}</div>${body ? `<div class="pref-b">${body}</div>` : ""}</div>`;
    const tIn = (key, field) => `<input class="input" type="time" value="${esc(P[key][field])}" data-change="pref-val" data-pref="${key}" data-field="${field}">`;
    const left = `<div>
      <div class="panel"><div class="panel-h"><span class="h2 grow">Preferences</span></div><div class="panel-b" style="padding-top:2px">
        <p class="muted" style="font-size:12.5px">All optional. Anything set to <b>Off</b> is ignored.</p>
        ${pref("earliest", "No classes before", tIn("earliest", "time"))}
        ${pref("latest", "No classes after", tIn("latest", "time"))}
        ${pref("freeDays", "Keep days free", dayChips(P.freeDays.days || [], "pref-day") + `<span>${(P.freeDays.days || []).length ? "" : "any one weekday"}</span>`)}
        ${pref("fewerDays", "Fewer days on campus", "")}
        ${pref("gaps", "Short gaps between classes", `longest OK gap <input class="input" type="number" min="0" step="15" style="width:70px" value="${P.gaps.maxGap}" data-change="pref-val" data-pref="gaps" data-field="maxGap" data-num="1"> min`)}
        ${pref("lunch", "Room for lunch", `${tIn("lunch", "from")} to ${tIn("lunch", "to")}, at least <input class="input" type="number" min="15" step="15" style="width:60px" value="${P.lunch.need}" data-change="pref-val" data-pref="lunch" data-field="need" data-num="1"> min`)}
        ${pref("areas", "Stay in one area at a time", `Avoids back-and-forth (Sci → Engg → Sci) and long walks.`)}
        ${pref("followGE", "Follow the recommended GE", "Prefers each term's recommended GE; a different GE is used only when it fits better. GEs needed by a major course are kept strictly.")}
        ${pref("risk", "Avoid sections likely to fill", "")}
        ${pref("instructors", "Your instructor list", (S.instructors || []).length ? `${S.instructors.filter((x) => x.kind !== "avoid").length} preferred · ${S.instructors.filter((x) => x.kind === "avoid").length} to avoid · <a href="#settings">edit</a>` : `Empty. Add names in <a href="#settings">Settings</a>.`)}
        <div class="pref"><div class="pref-h"><b>Rules</b></div><div class="pref-b" style="flex-direction:column;align-items:flex-start">
          <label><input type="checkbox" data-change="solver" data-field="avoidFull" ${S.solver.avoidFull ? "checked" : ""}> Skip full sections</label>
          <label><input type="checkbox" data-change="solver" data-field="geSwap" ${S.solver.geSwap ? "checked" : ""}> Let a required GE from another term stand in for this term's (labelled)</label>
          ${S.solver.geSwap ? `<label style="padding-left:22px"><input type="checkbox" data-change="solver" data-field="geSwapFree" ${S.solver.geSwapFree ? "checked" : ""}> Also free-choice GEs (uses one of your free GE slots this sem)</label>` : ""}
          <label><input type="checkbox" data-change="solver" data-field="skipTba" ${S.solver.skipTba ? "checked" : ""}> Skip TBA schedules</label>
          <span>Preferred PEs: ${S.pe.acts.length ? `${esc(S.pe.acts.join(", "))} (${S.pe.only ? "only these" : "favoured"})` : "any"} · <a href="#settings">edit</a></span>
          <span>PE travel time: ${sp().peBuffer ? `${sp().peBuffer.minutes} min, ${sp().peBuffer.hard ? "required" : "preferred"}` : "off"} · <a href="#settings">edit</a></span>
          <label><input type="checkbox" data-change="solver" data-field="useBusy" ${S.solver.useBusy ? "checked" : ""}> Respect my busy times (${S.busy.filter((b) => b.hard && b.enabled !== false).length} blocking · <a href="#settings">edit</a>)</label>
        </div></div>
      </div></div></div>`;
    let right = `<div><div class="row" style="margin-bottom:12px"><span class="h2 grow">For ${esc(p.name)} · ${p.courses.length} courses</span>
      <button class="btn primary" data-act="generate" ${p.courses.length ? "" : "disabled"}>Generate schedules</button></div>`;
    if (!p.courses.length) right += `<div class="empty">Add courses on the <a href="#plan">Plan</a> tab first. Mark a course <b>opt</b> if it's fine to drop, <b>later</b> to save it for the next run, or <b>◆</b> lock a section you already have.</div>`;
    const later = p.courses.filter((c) => c.later).map((c) => c.code);
    if (later.length) right += `<div class="diag">Saved for the next run: <b>${esc(later.join(", "))}</b>. Left out here.</div>`;
    const g = ui.gen;
    if (g) {
      if (g.res.pending && g.res.pending.length) right += `<div class="diag"><b>Not posted yet, left out for now:</b> ${esc(g.res.pending.join(", "))}. These schedules leave room for them; <a href="#catalog">scan again</a> once they're up, then regenerate.</div>`;
      g.res.diagnostics.forEach((d) => {

        if (d.peFallback) right += `<div class="diag"><b>${esc(d.code)}</b>: none of your preferred PEs fit or have slots, so all PE activities were considered.</div>`;
        if (!d.total) {} else if (!d.usable) right += `<div class="diag ${d.required ? "bad" : ""}"><b>${esc(d.code)}</b>: all ${d.total} sections are excluded, full, TBA${d.blockedByBusy ? ", or hit your busy times" : ""}.</div>`;
      });
      if (g.res.truncated) right += `<div class="diag">Stopped after ${g.res.explored.toLocaleString()} combinations. These are the best found so far; lock a course or two to narrow it down.</div>`;
      if (!g.res.results.length) right += `<div class="empty">No conflict-free combination. Try making a course optional, loosening busy times, or allowing full sections.</div>`;
      right += `<div class="results">` + g.res.results.slice(0, 25).map((r, i) => {
        const m = r.score.metrics;
        const twin = planWithSig(sigOf(r.options));
        return `<div class="result">
          <div class="rank">${i + 1}</div>
          <button class="thumb-btn" data-act="big-result" data-i="${i}" title="View larger">${thumbSVG(r.options)}<span class="thumb-hint">⤢ View larger</span></button>
          <div>
            <div class="facts"><span><b>${m.units}</b> units</span><span><b>${m.campusDays}</b> days</span><span>from <b>${m.earliest != null ? C.fmtTime(C.fromMin(m.earliest), S.settings.h24) : "—"}</b> to <b>${m.latest ? C.fmtTime(C.fromMin(m.latest), S.settings.h24) : "—"}</b></span><span><b>${(m.gapTotal / 60).toFixed(1)}</b> h idle/wk</span>${m.riskCount ? `<span class="lvl-risky"><b>${m.riskCount}</b> risky</span>` : ""}${(() => { const bt = C.routes(r.options).reduce((a, x) => a + x.backtracks, 0); return bt ? `<span class="lvl-tight"><b>${bt}</b> back-and-forth</span>` : `<span>stays put</span>`; })()}</div>
            <div class="row wrap" style="margin-bottom:6px">${Object.entries(r.score.parts).map(([k, v]) => `<span class="chip ${v > 0 ? "" : "ok"}">${esc(k)} ${v > 0 ? "−" : "+"}${Math.abs(v).toFixed(0)}</span>`).join("") || `<span class="chip ok">matches every preference</span>`}${r.skipped.length ? `<span class="chip warn">drops ${esc(r.skipped.join(", "))}</span>` : ""}</div>
            <div class="secs">${r.options.map((o) => `<span><b>${esc(o.course)}</b>${o.swapFor ? ` <span class="chip warn" style="font-size:10.5px;padding:0 6px" title="Recommended: ${esc(o.swapFor)}">in place of ${esc(o.swapFor)}</span>` : ""} ${esc(when(o))}${C.isPreferredPE(o, S.pe) ? ' <span class="star">★</span>' : ""}${o.twins && o.twins.length ? ` <span class="muted">· ${o.twins.length + 1} instructors</span>` : ""}</span>`).join("")}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;align-items:stretch">${twin
            ? `<span class="chip info" style="justify-content:center">Saved as ${esc(twin.name)}</span><button class="btn sm" data-act="plan-tab" data-id="${twin.id}" data-go="plan">Open it</button>`
            : `<button class="btn primary sm" data-act="apply-result" data-i="${i}" title="Replace the picks in ${esc(p.name)}">Use in ${esc(p.name)}</button><button class="btn sm" data-act="apply-result-new" data-i="${i}" title="Keep ${esc(p.name)} and save this as a backup plan">Save as ${esc(nextPlanName())}</button>`}</div>
        </div>`;
      }).join("") + `</div>`;
      right += `<p class="muted mono" style="font-size:11px">${g.res.explored.toLocaleString()} combinations checked in ${g.ms} ms</p>`;
    }
    right += `</div>`;
    return `<div class="page" style="max-width:1400px"><div class="page-head"><div class="grow"><div class="kicker">Auto-schedule</div><h1 class="h1">Generate</h1><p>Conflict-free schedules, best first. Pick one, then choose instructors on the Plan tab.</p></div></div>
      <div class="gen">${left}${right}</div></div>`;
  }
  function runGenerate() {
    const p = plan();
    const t0 = performance.now();
    const curr = curriculum();
    const pool = gePool();
    // stand-ins: required GEs from other terms; free-choice GEs too only if you want one this sem
    const swapPool = S.solver.geSwapFree ? pool : requiredGEPool();
    const res = C.solve(CAT.sections, p.courses.filter((c) => !c.later).map((c) => ({
      code: c.code, required: c.required !== false, locked: c.locked, excluded: c.excluded, half: c.half,
      pool: isSlot(c.code) ? pool : undefined,
      // any GE may stand in for another (recommended one preferred)
      swapPool: S.solver.geSwap && !isSlot(c.code) && !c.locked && C.isGE(c.code) ? swapPool : undefined,
      neededBy: C.isGE(c.code) ? C.neededBy(curr, c.code).length : 0,
    })), {
      prefs: sp(), busy: S.solver.useBusy ? busyOn() : [], skipTba: S.solver.skipTba, avoidFull: S.solver.avoidFull, limit: 30, timeMs: 2500,
    });
    ui.gen = { planId: p.id, res, ms: Math.round(performance.now() - t0) };
    render();
  }
  function applyResult(i, asNew) {
    const r = ui.gen.res.results[i];
    let p = plan();
    const twin = planWithSig(sigOf(r.options), asNew ? null : p.id);
    if (twin) {
      term().activePlan = twin.id; save(); location.hash = "#plan";
      return toast(`That schedule is already ${twin.name}, so it's open now`);
    }
    if (asNew) {
      const np = C.newPlan(nextPlanName());
      np.courses = JSON.parse(JSON.stringify(p.courses));
      term().plans.push(np); term().activePlan = np.id; p = np;
    }
    const named = new Set(p.courses.filter((c) => !isSlot(c.code)).map((c) => C.normCode(c.code)));
    const spare = r.options.filter((x) => !named.has(C.normCode(x.course)) && !x.swapFor);
    p.courses.forEach((c) => {
      const o = isSlot(c.code) ? spare.shift() : r.options.find((x) => C.normCode(x.course) === C.normCode(c.code) || (x.swapFor && C.normCode(x.swapFor) === C.normCode(c.code)));
      if (o && o.swapFor && C.normCode(o.course) !== C.normCode(c.code)) { c.swappedFrom = c.swappedFrom || c.code; c.code = o.course; meta(o.course); }
      c.pick = o ? o.key : null;
    });
    save(); location.hash = "#plan"; toast(asNew ? "Saved as " + p.name : "Applied to " + p.name);
  }
  /** Two schedules are "the same" when every course sits in the same time slot (instructor choice aside). */
  const sigOf = (options) => options.map((o) => C.normCode(o.course) + "@" + C.timeSig(o)).sort().join(";");
  const planWithSig = (sig, exceptId) => term().plans.find((x) => x.id !== exceptId && picked(x).length && sigOf(picked(x)) === sig);
  /** Classes captured before Cutoff checked terms (or from a different term's page). */
  const isForeign = (x) => (x.source === "crs" || x.source === "scan") && x.crsTerm !== term().crsCode;
  function legacyCount() { return Object.values(CAT.sections).filter(isForeign).length; }
  const nextPlanName = () => "Plan " + String.fromCharCode(65 + term().plans.length);

  /* ───────────── CATALOG view ───────────── */
  function viewCatalog() {
    const secs = Object.values(CAT.sections);
    const q = ui.catQ.toLowerCase();
    const list = secs.filter((s) =>
      (!ui.catCourse || (ui.catCourse === "@GE" ? C.isGE(s.course) : C.normCode(s.course) === C.normCode(ui.catCourse))) &&
      (!ui.catRisk || C.risk(C.slotsFor(s)).level === ui.catRisk) &&
      (!q || [s.fullName, s.title, s.instructor, s.classCode].join(" ").toLowerCase().includes(q))
    ).sort((a, b) => C.compareCodes(a.course, b.course) || a.name.localeCompare(b.name));
    const courses = C.courseCodes(CAT.sections);
    const inPlan = new Set(plan().courses.map((c) => C.normCode(c.code)));
    const last = CAT.updatedAt ? new Date(CAT.updatedAt).toLocaleString() : "never";
    return `<div class="page" style="max-width:1400px">
      <div class="page-head"><div class="grow"><div class="kicker">${esc(term().label)}</div><h1 class="h1">Catalog</h1>
        <p>Classes seen this term. Fills in as you browse CRS. Updated <span class="mono">${esc(last)}</span>.</p></div></div>
      <div class="cat-tools">
        <div class="panel"><div class="panel-h"><b class="grow">Scan CRS</b><span class="chip">${esc(term().crsCode ? "term " + term().crsCode : "no term code")}</span></div><div class="panel-b">
          <p style="margin:0 0 10px;font-size:12.5px">Reads the public Schedule of Classes. No login needed. It goes one page at a time, a second or two apart.</p>
          <div style="display:grid;gap:6px">
            <button class="btn" data-act="scan-plan">Scan my plan's courses (${plan().courses.length})</button>
            <button class="btn" data-act="scan-ge">Scan GE courses (62, about 1½ min)</button>
            <button class="btn" data-act="scan-all">Scan everything, A to Z (about a minute)</button>
          </div>
          <details style="margin-top:10px"><summary class="muted" style="font-size:12.5px;cursor:pointer">Scan specific courses…</summary>
            <textarea class="input" id="scanCodes" rows="3" style="margin-top:6px" placeholder="CS 12&#10;PE 2">${esc(plan().courses.map((c) => c.code).join("\n"))}</textarea>
            <button class="btn sm" style="margin-top:6px" data-act="scan">Scan these</button></details>
          <div class="muted" id="scanStatus" style="font-size:12px;margin-top:8px">${term().lastScan ? "Last scan " + new Date(term().lastScan).toLocaleString() : ""}</div>
        </div></div>
        <div class="panel"><div class="panel-h"><b class="grow">Paste from CRS</b></div><div class="panel-b">
          <p style="margin:0 0 8px;font-size:12.5px">Backup route: select a results table on CRS, copy, paste here.</p>
          <textarea class="input" id="pasteBox" rows="3" placeholder="54561  CS 11 THD  3.0  TTh 10-11AM lec …"></textarea>
          <div class="row" style="margin-top:8px"><button class="btn sm" data-act="paste-import">Read pasted text</button></div>
        </div></div>
        <div class="panel"><div class="panel-h"><b class="grow">Import file</b></div><div class="panel-b">
          <p style="margin:0 0 8px;font-size:12.5px">A Cutoff backup, or an old <b>Block &amp; Tackle</b> JSON (its sections become a catalog you can plan with).</p>
          <div class="row"><button class="btn sm" data-act="import-file">Choose JSON…</button><input type="file" id="importFile" accept=".json,application/json" hidden></div>
        </div></div>
      </div>
      ${legacyCount() ? `<div class="diag">${legacyCount()} classes here were saved from a page for a different term (or before Cutoff checked terms). <a href="#" data-act="clean-legacy">Remove them</a>, then scan again.</div>` : ""}
      <div class="filters">
        <input class="input" style="width:260px" placeholder="Search class, title, instructor, code" value="${esc(ui.catQ)}" data-change="cat-q">
        <select class="input" data-change="cat-course"><option value="">All courses (${courses.length})</option><option value="@GE" ${ui.catCourse === "@GE" ? "selected" : ""}>All GEs (${courses.filter(C.isGE).length})</option>${courses.map((c) => `<option ${C.normCode(c) === C.normCode(ui.catCourse) ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <select class="input" data-change="cat-risk"><option value="">Any slots</option>${["open", "tight", "risky", "full", "unknown"].map((r) => `<option value="${r}" ${ui.catRisk === r ? "selected" : ""}>${r}</option>`).join("")}</select>
        <span class="muted grow">${list.length} of ${secs.length}</span>
        ${secs.length ? `<button class="btn ghost sm" data-act="clear-catalog">Clear catalog</button>` : ""}
      </div>
      ${secs.length ? `<table class="tbl"><thead><tr><th>Code</th><th>Class</th><th>Schedule</th><th>Instructor</th><th>Slots</th><th>Risk</th><th></th></tr></thead><tbody>
        ${list.slice(0, 600).map((s) => `<tr>
          <td class="mono">${esc(s.classCode || "—")}</td>
          <td><span class="c-course">${esc(s.course)}</span> <span class="mono">${esc(s.name)}</span><br><span class="muted">${esc(s.title)}</span></td>
          <td class="mono">${s.meetings.length ? s.meetings.map((m) => esc(fmtR(m)) + (m.kind ? ` <span class="muted">${esc(m.kind)}</span>` : "")).join("<br>") : "TBA"}</td>
          <td>${whoHTML(s)}<br><span class="muted" style="font-size:11.5px">${esc(s.mode)}</span></td>
          <td>${meterHTML(C.slotsFor(s))}${C.restrictionText(s) ? `<br><span class="muted" style="font-size:11px">${esc(C.restrictionText(s))}</span>` : ""}</td>
          <td>${riskChip(C.slotsFor(s))}</td>
          <td>${inPlan.has(C.normCode(s.course)) ? `<span class="chip">in plan</span>` : `<button class="btn sm" data-act="add-code" data-code="${esc(s.course)}">+ Plan</button>`}</td></tr>`).join("")}
      </tbody></table>${list.length > 600 ? `<p class="muted">Showing first 600, so narrow the filter.</p>` : ""}`
      : `<div class="empty"><b>Nothing captured yet.</b><br>Install the extension, log in to CRS, and open any class search, so each results page you view lands here. Or import your Block &amp; Tackle JSON above.</div>`}
    </div>`;
  }
  async function importSections(list, label) {
    const r = C.mergeSections(CAT, list);
    C.recordSnapshots(HIST, list);
    await saveCat();
    await Store.set("snap:" + S.activeTerm, HIST);
    toast(`${label}: ${r.added} new, ${r.updated} updated`);
    render();
  }
  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  async function scan(list, label, scanOpts) {
    scanOpts = scanOpts || {};
    list = list || $("#scanCodes").value.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) return toast("Nothing to scan");
    const code = term().crsCode;
    if (!code) return toast("Set this term's CRS code in Settings first");
    const status = $("#scanStatus");
    const say = (t) => { if (status) status.textContent = t; };
    if (ui.scanning) return toast("Already scanning");
    ui.scanning = true;
    let got = 0, empty = 0;
    const before = {};
    (list || []).forEach((c) => (before[c] = C.optionsFor(CAT.sections, c).length));
    try {
      for (let i = 0; i < list.length; i++) {
        say(`${i + 1}/${list.length}: ${list[i]}…`);
        const url = S.settings.scanTemplate.replace("{term}", encodeURIComponent(code)).replace("{code}", encodeURIComponent(list[i]));
        let html;
        try { html = await (await fetch(url, { credentials: "include" })).text(); }
        catch (e) { say(`Couldn't reach CRS on ${list[i]}${Store.kind === "chrome" ? "" : ". Scanning only works inside the extension"}.`); return; }
        const secs = C.parseCRSDocument(new DOMParser().parseFromString(C.inertHTML(html), "text/html"), { source: "scan" });
        if (!secs.length) empty++;
        secs.forEach((x) => (x.crsTerm = code));
        C.mergeSections(CAT, secs); C.applyPairs(CAT); C.recordSnapshots(HIST, secs);
        got += secs.length;
        if (i % 5 === 4) { await saveCat(); }
        if (i < list.length - 1) await new Promise((r) => setTimeout(r, 1500));
      }
      // last year's same semester, for courses not posted yet → faint "likely" slots
      const prev = C.prevYearTerm(code);
      CAT.likely = CAT.likely || {}; CAT.likelyV = 2;
      CAT.lastRooms = CAT.lastRooms || {};
      if (prev && scanOpts.likely) for (const c of list) {
        if (c.length < 3 || /^[A-Z]$/.test(c) || C.isPE(c) || isSlot(c)) continue;
        const needLikely = !C.optionsFor(CAT.sections, c).length && !CAT.likely[c];
        // last year's rooms: to place classes whose rooms aren't listed yet
        const needRooms = !CAT.lastRooms[c] && (!C.optionsFor(CAT.sections, c).length || Object.values(CAT.sections).some((x) => C.normCode(x.course) === C.normCode(c) && x.meetings.some((m) => !C.placeOfRoom(m.room))));
        if (!needLikely && !needRooms) continue;
        try {
          const h = await (await fetch(S.settings.scanTemplate.replace("{term}", prev).replace("{code}", encodeURIComponent(c)), { credentials: "include" })).text();
          const old = C.parseCRSDocument(new DOMParser().parseFromString(C.inertHTML(h), "text/html"), { source: "lastyear" });
          const mine = old.filter((x) => C.normCode(x.course) === C.normCode(c));
          CAT.lastRooms[c] = [...new Set(mine.flatMap((x) => x.meetings.map((m) => m.room)).filter((r) => C.placeOfRoom(r)))].slice(0, 12);
          await new Promise((r) => setTimeout(r, 1000));
          if (!needLikely) continue;
          const seen = new Set();
          CAT.likely[c] = old.filter((x) => C.normCode(x.course) === C.normCode(c)).filter((x) => { const k = x.meetings.map((m) => m.days.join("") + m.start + m.end).join("|"); if (!k || seen.has(k)) return false; seen.add(k); return true; }).map((x) => ({ name: x.name, meetings: x.meetings })).slice(0, 8);
          await new Promise((r) => setTimeout(r, 1000));
        } catch (e) { /* offline: skip */ }
      }
      await saveCat(); await Store.set("snap:" + S.activeTerm, HIST);
      term().lastScan = Date.now(); save();
      const fresh = list.filter((c) => !before[c] && C.optionsFor(CAT.sections, c).length);
      alerts();
      if (!scanOpts.quiet || fresh.length) toast(fresh.length ? `Just posted: ${fresh.map((c) => `${c} (${C.optionsFor(CAT.sections, c).length})`).join(", ")}` : `${label || "Scanned"}: ${got} classes${empty ? ` · ${empty} with no classes posted yet` : ""}`);
      render();
    } finally { ui.scanning = false; }
  }

  /** Slot alerts: picked sections whose open slots dropped a lot (or to a handful) since the previous reading. */
  function alerts() {
    ui.alerts = [];
    picked().forEach((o) => o.parts.forEach((part) => {
      const h = HIST[part.id];
      if (!h || h.length < 2) return;
      const [, a1] = h[h.length - 2], [, a2] = h[h.length - 1];
      if (a2 < a1 && (a2 <= 3 || a2 <= a1 * 0.6)) ui.alerts.push({ course: o.course, label: o.label, from: a1, to: a2 });
    }));
    if (ui.alerts.length) toast("Slots dropping: " + ui.alerts.map((a) => `${a.course} ${a.label} ${a.from}→${a.to}`).join(", "));
  }
  /** Rescan the plan's courses on open, at most every 3 hours (extension only). */
  async function autoRescan() {
    if (Store.kind !== "chrome" || !term().crsCode) return;
    const codes = plan().courses.map((c) => c.code).filter((c) => !isSlot(c));
    if (!codes.length || Date.now() - (term().lastScan || 0) < 3 * 3600e3) return;
    await scan(codes, "Auto-rescan", { quiet: true, likely: true });
  }

  /* ───────────── CURRICULUM view ───────────── */
  /* ── curriculum editor ── */
  const ROW_TYPES = [["major", "Course"], ["gecourse", "GE course"], ["gelist", "GE choice (list)"], ["anyge", "Any GE"], ["elist", "Elective (list)"], ["free", "Free elective"], ["pe", "PE"], ["nstp", "NSTP"]];
  function toDraft(curr) {
    const d = { name: curr.name || "", school: curr.school || "", college: curr.college, crs: curr.crs, majors: curr.majors, terms: [] };
    curr.terms.forEach((t) => d.terms.push({ label: t.label, rows: t.items.map((i) => {
      const info = (i.code && curr.courses && curr.courses[i.code]) || {};
      const type = i.code ? (i.kind === "ge" ? "gecourse" : "major") : i.kind === "pe" ? "pe" : i.kind === "nstp" ? "nstp" : i.anyGE || (i.kind === "ge" && !i.any) ? "anyge" : i.any && i.kind === "ge" ? "gelist" : i.any ? "elist" : "free";
      return { type, code: i.code || i.label || "", title: info.title || "", units: i.units || "", extra: i.code ? info.prereq || "" : (i.any || []).join(", ") };
    }) }));
    return d;
  }
  function fromDraft(d) {
    const c = { id: "custom-" + Date.now().toString(36), name: d.name || "My curriculum", school: d.school || "", college: d.college, crs: d.crs, majors: d.majors, terms: [], courses: {} };
    d.terms.forEach((t) => c.terms.push({ label: t.label || "Term", items: t.rows.filter((r) => r.code || ["pe", "nstp", "anyge", "free"].includes(r.type)).map((r) => {
      const units = parseFloat(r.units) || 0, list = String(r.extra || "").split(/\s*[,;]\s*/).filter(Boolean);
      if (r.type === "major" || r.type === "gecourse") { c.courses[r.code.trim()] = { title: r.title || "", units, prereq: r.extra || "" }; return { code: r.code.trim(), units, kind: r.type === "gecourse" ? "ge" : "major" }; }
      if (r.type === "pe") return { label: r.code || "PE", units, kind: "pe" };
      if (r.type === "nstp") return { label: r.code || "NSTP", units, kind: "nstp" };
      if (r.type === "anyge") return { label: r.code || "GE (Free choice)", units, kind: "ge", anyGE: true };
      if (r.type === "gelist") return { label: r.code || "GE (" + list.join(" / ") + ")", units, kind: "ge", any: list };
      if (r.type === "elist") return { label: r.code || "Elective", units, kind: "elective", any: list };
      return { label: r.code || "Free elective", units, kind: "elective", anyCourse: true };
    }) }));
    return C.normalizeCurriculum(c);
  }
  function editorHTML() {
    const d = ui.currEdit;
    const v = C.validateCurriculum(fromDraft(d));
    return `<div class="page" style="max-width:1400px">
      <div class="page-head"><div class="grow"><div class="kicker">Curriculum editor</div>
        <div class="row" style="margin-top:6px"><input class="input" style="width:320px;font-size:16px;font-weight:600" value="${esc(d.name)}" placeholder="Program name" data-change="ed-meta" data-field="name"><input class="input" style="width:320px" value="${esc(d.school)}" placeholder="School / department" data-change="ed-meta" data-field="school"></div>
        <p>One card per term. Prerequisites: comma = and, slash = or (<span class="mono">CS 12, CS 31</span> · <span class="mono">CS 32/COI</span>). For lists, separate courses with commas.</p></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end"><div class="row"><button class="btn" data-act="ed-cancel">Cancel</button><button class="btn primary" data-act="ed-save">Save &amp; use</button></div>
        <span class="muted" style="font-size:12px">${esc(v.summary)}</span></div></div>
      ${v.warnings.length ? `<div class="diag"><b>Check these:</b><br>${v.warnings.slice(0, 8).map(esc).join("<br>")}${v.warnings.length > 8 ? "<br>…" : ""}</div>` : ""}
      <div class="ed-terms">${d.terms.map((t, ti) => `<div class="termcard"><h3><input class="input ed-term" value="${esc(t.label)}" data-change="ed-term" data-t="${ti}"><button class="icon-btn" data-act="ed-del-term" data-t="${ti}" title="Delete term">×</button></h3>
        <div class="ed-rows">${t.rows.map((r, ri) => {
          const isCourse = r.type === "major" || r.type === "gecourse", isList = r.type === "gelist" || r.type === "elist";
          return `<div class="ed-row">
            <select class="input" data-change="ed-cell" data-t="${ti}" data-r="${ri}" data-field="type">${ROW_TYPES.map(([k, l]) => `<option value="${k}" ${r.type === k ? "selected" : ""}>${l}</option>`).join("")}</select>
            <input class="input" value="${esc(r.code)}" placeholder="${isCourse ? "Code, e.g. CS 12" : "Label"}" data-change="ed-cell" data-t="${ti}" data-r="${ri}" data-field="code">
            <input class="input" style="width:54px" value="${esc(r.units)}" placeholder="units" data-change="ed-cell" data-t="${ti}" data-r="${ri}" data-field="units">
            <button class="icon-btn" data-act="ed-del-row" data-t="${ti}" data-r="${ri}">×</button>
            ${isCourse ? `<input class="input ed-wide" value="${esc(r.title)}" placeholder="Title" data-change="ed-cell" data-t="${ti}" data-r="${ri}" data-field="title"><input class="input ed-wide" value="${esc(r.extra)}" placeholder="Prerequisites" data-change="ed-cell" data-t="${ti}" data-r="${ri}" data-field="extra">` : ""}
            ${isList ? `<input class="input ed-wide" value="${esc(r.extra)}" placeholder="Courses that count, e.g. CS 120, CS 130" data-change="ed-cell" data-t="${ti}" data-r="${ri}" data-field="extra">` : ""}
          </div>`;
        }).join("")}</div>
        <div style="padding:8px 12px"><button class="btn sm" data-act="ed-add-row" data-t="${ti}">+ Row</button></div></div>`).join("")}
        <div class="termcard" style="display:grid;place-items:center;min-height:120px;border-style:dashed"><button class="btn" data-act="ed-add-term">+ Term</button></div></div></div>`;
  }
  /** Take a different GE this sem: required GEs from other terms (posted or not), or any GE. */
  function geSwapModal(code) {
    const p = plan();
    const c = p.courses.find((x) => x.code === code);
    if (!c) return;
    const orig = c.swappedFrom || c.code;
    const done = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.codeKey));
    const inPlan = new Set(p.courses.map((x) => C.codeKey(x.code)));
    const named = [];
    (curriculum().terms || []).forEach((t) => (t.items || []).forEach((it) => {
      [it.code].concat(it.any || []).filter((x) => x && C.isGE(x)).forEach((x) => { if (!named.some((n) => C.codeKey(n) === C.codeKey(x))) named.push(x); });
    }));
    const req = named.filter((x) => !done.has(C.codeKey(x)) && (!inPlan.has(C.codeKey(x)) || C.codeKey(x) === C.codeKey(orig)));
    const posted = (x) => C.optionsFor(CAT.sections, x).length;
    const btn = (x) => `<button class="btn sm ${C.codeKey(x) === C.codeKey(c.code) ? "primary" : ""}" data-swap="${esc(x)}">${esc(x)}${C.codeKey(x) === C.codeKey(orig) ? " (recommended)" : ""}${posted(x) ? "" : ` <span class="muted">· not posted</span>`}</button>`;
    modal(`Instead of ${orig}`, `
      <div class="kicker" style="margin-bottom:6px">Required GEs</div>
      <div class="row wrap" style="gap:6px;margin-bottom:12px">${req.map(btn).join("") || `<span class="muted">None left</span>`}</div>
      <div class="kicker" style="margin-bottom:6px">Any GE (uses a free GE slot)</div>
      <input class="input" id="gsQ" placeholder="Search GEs" style="margin-bottom:6px">
      <div class="row wrap" id="gsAll" style="gap:6px;max-height:180px;overflow:auto"></div>`,
      (root, close) => {
        const all = Object.keys(C.GE_COURSES || {}).filter((x) => !done.has(C.codeKey(x)) && !req.some((r) => C.codeKey(r) === C.codeKey(x)) && !inPlan.has(C.codeKey(x)));
        const draw = () => { const q = $("#gsQ", root).value.toLowerCase(); $("#gsAll", root).innerHTML = all.filter((x) => (x + " " + (C.GE_COURSES[x] || "")).toLowerCase().includes(q)).map(btn).join(""); };
        $("#gsQ", root).oninput = draw; draw();
        root.querySelector(".modal").addEventListener("click", (e) => {
          const b = e.target.closest("[data-swap]");
          if (!b) return;
          const to = b.dataset.swap;
          const old = c.code;
          c.code = to; c.pick = null; c.locked = null; c.excluded = [];
          if (C.codeKey(to) === C.codeKey(orig)) delete c.swappedFrom; else c.swappedFrom = orig;
          meta(to); save(); close(); render();
          toast(C.codeKey(to) === C.codeKey(orig) ? `Back to ${to}` : `${to} instead of ${orig}`);
          if (!posted(to)) toast(`${to} isn't posted yet. Scan it in Catalog.`);
          void old;
        });
      });
  }
  /** A generated schedule at full size, with its instructors, rooms and walk. */
  function bigResult(i) {
    const r = ui.gen && ui.gen.res.results[i];
    if (!r) return;
    const p = plan();
    const twin = planWithSig(sigOf(r.options));
    const close = modal(`Schedule ${i + 1}`, `
      <div class="big-grid">${(() => { const [b0, b1] = gridBounds(r.options.flatMap((o) => o.meetings).concat(busyOn())); const H = Math.max(30, Math.min(52, (window.innerHeight * 0.6 - 60) / ((b1 - b0) / 60))); return gridHTML(r.options, { readonly: true, H }); })()}</div>
      ${routeHTML(r.options)}
      <div class="row" style="margin-top:12px;justify-content:flex-end">${twin ? `<span class="chip info">Saved as ${esc(twin.name)}</span>`
        : `<button class="btn sm" data-big="new">Save as ${esc(nextPlanName())}</button><button class="btn primary sm" data-big="use">Use in ${esc(p.name)}</button>`}</div>`,
      (root) => {
        root.querySelector(".modal").classList.add("wide");
        root.querySelectorAll("[data-big]").forEach((b) => (b.onclick = () => { close(); applyResult(i, b.dataset.big === "new"); }));
      });
  }
  function aiModal() {
    modal("Make a curriculum with AI", `
      <p style="margin-top:0;font-size:13px"><b>1.</b> Copy this prompt into any AI chat and paste your checklist (text, or attach the PDF) where it says. <b>2.</b> Paste the AI's answer below.</p>
      <textarea class="input" rows="7" readonly id="aiPrompt">${esc(C.AI_PROMPT)}</textarea>
      <div class="row" style="margin:6px 0 12px"><button class="btn sm" id="aiCopy">Copy prompt</button></div>
      <textarea class="input" rows="8" id="aiPaste" placeholder="Paste the JSON the AI gave you"></textarea>
      <div id="aiCheck" style="font-size:12.5px;margin-top:8px"></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="aiTest">Check</button><button class="btn" id="aiEdit">Open in editor</button><button class="btn primary" id="aiUse">Use it</button></div>`,
      (root, close) => {
        const read = () => {
          let raw = $("#aiPaste", root).value.trim().replace(/^```(?:json)?|```$/g, "").trim();
          try { const c = C.normalizeCurriculum(JSON.parse(raw)); const v = C.validateCurriculum(c); return { c, v }; }
          catch (e) {
            const c = C.parseCurriculumText(raw);
            if (c.terms.length) return { c: C.normalizeCurriculum(c), v: C.validateCurriculum(c) };
            return { err: "That isn't valid JSON: " + e.message + ". Ask the AI to output only the JSON." };
          }
        };
        const show = (r) => { $("#aiCheck", root).innerHTML = r.err ? `<span class="lvl-risky">${esc(r.err)}</span>` : `<b>${esc(r.c.name)}</b>: ${esc(r.v.summary)}${r.v.warnings.length ? `<br><span class="lvl-tight">${r.v.warnings.slice(0, 6).map(esc).join("<br>")}</span>` : `<br><span class="lvl-open">Looks good.</span>`}`; return r; };
        $("#aiCopy", root).onclick = () => copy(C.AI_PROMPT, "Prompt copied");
        $("#aiTest", root).onclick = () => show(read());
        $("#aiUse", root).onclick = () => { const r = show(read()); if (r.err) return; S.curriculum.custom = r.c; S.curriculum.id = r.c.id; save(); close(); render(); toast("Using " + r.c.name); };
        $("#aiEdit", root).onclick = () => { const r = show(read()); if (r.err) return; ui.currEdit = toDraft(r.c); close(); render(); };
      });
  }

  function viewCurriculum() {
    if (ui.currEdit) return editorHTML();
    const curr = curriculum();
    const prog = C.curriculumProgress(curr, S.curriculum.passed, S.curriculum.enrolled);
    const presets = Object.values(C.PRESETS);
    const inPlan = new Set(plan().courses.map((c) => C.normCode(c.code)));
    return `<div class="page" style="max-width:1400px">
      <div class="page-head"><div class="grow"><div class="kicker">${esc(curr.school || "")}${curr.effectivity ? " · " + esc(curr.effectivity) : ""}</div><h1 class="h1">${esc(curr.name)}</h1>
        <p>Click a course once for <b>passed</b>, twice for <b>taking now</b>. Courses you're taking now count as done when planning next term. ${curr.note ? `<br><span class="muted" style="font-size:12.5px">${esc(curr.note)}</span>` : ""}</p></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
          <select class="input" data-change="curr-pick">${[...new Set(presets.map((p) => p.college || "Other"))].sort().map((col) => `<optgroup label="${esc(col)}">${presets.filter((p) => (p.college || "Other") === col).map((p) => `<option value="${p.id}" ${S.curriculum.id === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>`).join("")}${S.curriculum.custom ? `<option value="${S.curriculum.custom.id}" ${S.curriculum.id === S.curriculum.custom.id ? "selected" : ""}>${esc(S.curriculum.custom.name)} (custom)</option>` : ""}</select>
          <div class="row"><button class="btn sm" data-act="ed-open">Edit</button><button class="btn sm" data-act="ed-new">New</button><button class="btn sm" data-act="ai-modal">With AI…</button><button class="btn sm" data-act="curr-custom">Paste / import…</button><button class="btn sm" data-act="curr-export">Export</button></div>
        </div></div>
      <div class="row" style="margin-bottom:16px;gap:16px">
        <span class="mono"><b>${prog.units.done}</b> / ${prog.units.total} units</span>
        ${prog.nextTermIndex >= 0 ? `<span>Next up: <b>${esc(prog.terms[prog.nextTermIndex].label)}</b></span><button class="btn primary sm" data-act="curr-to-plan">Add next term's courses to ${esc(plan().name)}</button>` : `<span class="chip ok">all done</span>`}
      </div>
      <div class="terms">${prog.terms.map((t, ti) => `<div class="termcard ${ti === prog.nextTermIndex ? "next" : ""}"><h3><span>${esc(t.label)}</span><span class="mono" style="font-weight:400" title="PE and NSTP not counted">${t.items.reduce((a, i) => a + (i.nonCredit ? 0 : i.units || 0), 0)}u</span></h3>
        ${t.items.map((it, ii) => {
          const name = it.code || it.label;
          const st = it.taking ? "taking" : it.doneBy ? "passed" : it.status.state;
          const why = it.doneBy ? (it.code ? "" : "via " + it.doneBy) : st === "blocked" ? "needs " + it.status.missing.join(", ") : st === "soft" ? it.status.notes.join("; ") : st === "slot" ? (it.any ? "any of " + it.any.slice(0, 3).join(", ") + (it.any.length > 3 ? "…" : "") : slotType(it) === "ge" ? "any GE" : slotType(it) === "free" ? "any course" : slotType(it) === "pe" ? "any PE activity" : slotType(it) === "nstp" ? "CWTS, LTS or ROTC" : "pick any") : "";
          return `<div class="item ${st}" data-act="curr-toggle" data-t="${ti}" data-i="${ii}">
            <span class="box">${it.taking ? "•" : it.doneBy ? "✓" : ""}</span>
            <span><span class="i-name"><b>${esc(name)}</b> ${it.code && (curr.courses || {})[it.code] ? `<span class="muted" style="font-size:12px">${esc(curr.courses[it.code].title)}</span>` : ""}</span>${why ? `<br><span class="i-why">${esc(why)}</span>` : ""}
              ${slotType(it) && !it.doneBy ? `<br><span class="i-picks">${(slotType(it) === "free" || slotType(it) === "ge") ? `<span class="chip" style="font-size:10.5px;padding:0 6px">${whenFor(it, ti) === "any" ? "anytime" : esc(curr.terms[whenFor(it, ti)].label)}</span> ` : ""}${(() => {
                const list = slotType(it) === "pe" ? (S.pe.acts || []).map((a) => (C.PE_NAMES || {})[a] || a) : choicesFor(it.label);
                return list.length ? "Your picks: " + list.slice(0, 4).map((c, k) => `<b>${k + 1}.</b> ${esc(c)}`).join(" ") + (list.length > 4 ? " …" : "") : "";
              })()} <a href="#" class="choose" data-act="curr-choose" data-t="${ti}" data-i="${ii}">${(slotType(it) === "pe" ? (S.pe.acts || []).length : choicesFor(it.label).length) ? "edit" : "Choose…"}</a></span>` : ""}</span>
            <span class="row">${it.taking ? `<span class="chip warn">taking now</span>` : ""}${it.code && inPlan.has(C.normCode(it.code)) ? `<span class="chip info">plan</span>` : ""}<span class="mono muted">${it.units || ""}</span></span>
          </div>`;
        }).join("")}</div>`).join("")}</div></div>`;
  }
  /** Pick (and rank) what you'd take for a flexible slot. */
  function chooseModal(item) {
    const curr = curriculum(), type = slotType(item), label = item.label;
    const passedSet = new Set((S.curriculum.passed || []).concat(S.curriculum.enrolled || []).map(C.normCode));
    const offered = new Set(C.courseCodes(CAT.sections).map(C.codeKey));
    const titleFor = (code) => type === "pe" ? (() => { const a = peList.find((x) => x.code === code) || {}; const v = C.peVenue("PE 2", code); return (a.title || "") + (v ? " · " + v.building.replace(/,.*$/, "") : "") + (a.offered ? ` · ${a.offered} open` : peSeen ? " · not offered now" : ""); })()
      : type === "nstp" ? (NSTP.find((n) => n[0] === code) || [])[1] || ""
      : (curr.courses && Object.entries(curr.courses).find(([k]) => C.codeKey(k) === C.codeKey(code)) || [])[1]?.title
      || (C.GE_COURSES && Object.entries(C.GE_COURSES).find(([k]) => C.codeKey(k) === C.codeKey(code)) || [])[1]
      || (Object.values(CAT.sections).find((x) => C.codeKey(x.course) === C.codeKey(code) && x.title) || {}).title || "";
    let picks = type === "pe" ? (S.pe.acts || []).slice() : choicesFor(type === "nstp" ? "NSTP" : label).slice();
    const peList = type === "pe" ? peActivities() : [];
    const peSeen = Object.values(CAT.sections).some((x) => C.isPE(x.course));
    const pool = type === "list" ? item.any : type === "ge" ? Object.keys(C.GE_COURSES) : type === "pe" ? peList.map((a) => a.code) : type === "nstp" ? NSTP.map((n) => n[0]) : [];
    const draw = (root) => {
      const q = (($("#chQ", root) || {}).value || "").toLowerCase();
      $("#chPicked", root).innerHTML = picks.length ? picks.map((c, k) => `<div class="pick-row"><b>${k + 1}</b><span class="grow">${type === "pe" ? `${esc((peList.find((a) => a.code === c) || {}).title || c)} <span class="muted">${esc(c)}${(() => { const a = peList.find((x) => x.code === c) || {}; return a.offered ? ` · ${a.fit || 0} of ${a.secs.length} fit` : peSeen ? " · not offered now" : ""; })()}</span>` : `${esc(c)} <span class="muted">${esc(titleFor(c))}</span>`}</span>${offered.has(C.codeKey(c)) ? `<span class="chip ok">offered</span>` : ""}<button class="icon-btn" data-up="${k}" title="Higher">↑</button><button class="icon-btn" data-rm="${k}">×</button></div>`).join("")
        : `<div class="muted" style="font-size:12.5px">Nothing picked yet.</div>`;
      if (type === "pe") { $("#chPool", root).innerHTML = pePoolHTML(peList, picks, q); return; }
      if ($("#chPool", root)) $("#chPool", root).innerHTML = pool.filter((c) => !picks.includes(c) && (!q || (c + " " + titleFor(c)).toLowerCase().includes(q))).map((c) => {
        const st = type === "list" ? C.courseStatus(curr, c, passedSet) : { state: "ready", missing: [] };
        const done = passedSet.has(C.normCode(c));
        return `<button class="pick-opt ${done ? "done" : ""}" data-add="${esc(c)}" ${done ? "disabled" : ""}><b>${esc(c)}</b> <span>${esc(titleFor(c))}</span>
          <em>${done ? "done" : st.state === "blocked" ? "needs " + esc(st.missing.join(", ")) : st.state === "soft" ? esc(st.notes.join("; ")) : ""}${offered.has(C.codeKey(c)) ? " · offered" : ""}</em></button>`;
      }).join("");
    };
    const known = [...new Set(C.courseCodes(CAT.sections).concat(Object.keys(curr.courses || {}), Object.keys(C.GE_COURSES || {})))].sort(C.compareCodes);
    modal("Choose: " + label, `
      <p class="note">${type === "pe" ? "Search and rank the PEs you'd like. Generate favours them." : type === "nstp" ? "Pick your NSTP component." : type === "free" ? "Add any courses you'd like, in order of preference." : type === "ge" ? "Mark the GEs you'd like. <b>GE (any)</b> favours them." : "Pick courses for this slot, in order of preference."}</p>
      ${type === "pe" && !peSeen ? `<p class="note">No PE sections scanned yet: open PE 2 on CRS's Schedule of Classes to see what's offered.</p>` : ""}
      ${type === "pe" ? `<div class="row" style="margin:4px 0 12px"><span style="font-size:13px">Generate should</span><select class="input" id="chPeMode"><option value="">prefer these</option><option value="1" ${S.pe.only ? "selected" : ""}>use only these</option></select></div>` : ""}
      ${type === "free" || type === "ge" ? `<div class="row" style="margin:4px 0 12px"><span style="font-size:13px">When?</span><select class="input" id="chWhen"><option value="any">Whenever it fits (any term)</option>${curr.terms.map((t, k) => `<option value="${k}">${esc(t.label)}</option>`).join("")}</select></div>` : ""}
      <div class="kicker" style="margin:4px 0 6px">Your picks</div><div id="chPicked"></div>
      ${type === "free" ? `<form class="row" id="chAddForm" style="margin-top:10px"><input class="input grow" id="chCode" list="chKnown" placeholder="Course code, e.g. Econ 11, Japanese 10"><button class="btn">Add</button></form><datalist id="chKnown">${known.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>`
        : `<input class="input" id="chQ" placeholder="Search" style="width:100%;margin:12px 0 8px"><div id="chPool" class="pick-pool"></div>`}
      <div class="row" style="margin-top:14px"><button class="btn primary" id="chSave">Save</button><span class="muted" style="font-size:12px">Saved picks show on the Curriculum and Plan tabs.</span></div>`,
      (root, close) => {
        draw(root);
        // listen on this modal's own box (the backdrop is reused between modals)
        $(".modal", root).onclick = (e) => {
          const a = e.target.closest("[data-add]"), r = e.target.closest("[data-rm]"), u = e.target.closest("[data-up]");
          if (a) { if (type === "nstp") picks = [a.dataset.add]; else picks.push(a.dataset.add); }
          if (r) picks.splice(+r.dataset.rm, 1);
          if (u && +u.dataset.up > 0) { const k = +u.dataset.up; [picks[k - 1], picks[k]] = [picks[k], picks[k - 1]]; }
          if (a || r || u) draw(root);
        };
        if ($("#chQ", root)) $("#chQ", root).oninput = () => draw(root);
        if ($("#chAddForm", root)) $("#chAddForm", root).onsubmit = (e) => {
          e.preventDefault();
          const raw = $("#chCode", root).value.trim();
          if (!raw) return;
          const code = known.find((c) => C.codeKey(c) === C.codeKey(raw)) || raw;
          if (!picks.some((c) => C.codeKey(c) === C.codeKey(code))) picks.push(code);
          $("#chCode", root).value = ""; draw(root);
        };
        if ($("#chWhen", root)) $("#chWhen", root).value = String((S.curriculum.when || {})[label] ?? "any");
        $("#chSave", root).onclick = () => {
          if (type === "pe") { S.pe.acts = picks.slice(); S.pe.only = !!$("#chPeMode", root).value; save(); close(); render(); return toast("Saved your PE picks"); }
          if (type === "nstp") { S.curriculum.choices.NSTP = picks.slice(0, 1); save(); close(); render(); return toast("NSTP: " + (picks[0] || "none")); }
          if ($("#chWhen", root)) S.curriculum.when[label] = $("#chWhen", root).value; S.curriculum.choices[label] = picks.slice(); save(); close(); render(); toast("Saved picks for " + label); };
      });
  }

  function currCustomModal() {
    modal("Your own curriculum", `
      <p style="margin-top:0;font-size:13px">Paste one course per line, or import a curriculum JSON.</p>
      <textarea class="input" id="currText" rows="14">${esc(C.CURRICULUM_TEXT_EXAMPLE)}</textarea>
      <p class="muted" style="font-size:12px"><span class="mono">== Term</span> starts a term · <span class="mono">Code | Title | Units | Prereqs</span> (prereqs: comma = and, slash = or) · <span class="mono">[GE] / [PE] / [NSTP] / [Elective] Label | Units</span> for slots</p>
      <div class="row"><button class="btn primary" id="currSave">Use this</button><button class="btn" id="currJson">Import JSON…</button><input type="file" id="currFile" accept=".json" hidden></div>`,
      (root, close) => {
        $("#currSave", root).onclick = () => {
          const c = C.parseCurriculumText($("#currText", root).value);
          if (!c.terms.length) return toast("No terms found");
          S.curriculum.custom = c; S.curriculum.id = c.id; save(); close(); render();
        };
        $("#currJson", root).onclick = () => $("#currFile", root).click();
        $("#currFile", root).onchange = async (e) => {
          try {
            const c = JSON.parse(await e.target.files[0].text());
            if (!c.terms) throw new Error("not a curriculum");
            c.id = c.id || "custom-" + Date.now().toString(36);
            S.curriculum.custom = c; S.curriculum.id = c.id; save(); close(); render();
          } catch (err) { toast("Couldn't read that file: " + err.message); }
        };
      });
  }
  function currToPlan() {
    const curr = curriculum();
    const prog = C.curriculumProgress(curr, S.curriculum.passed, S.curriculum.enrolled);
    const t = prog.terms[prog.nextTermIndex];
    const added = [], skipped = [];
    t.items.filter((i) => !i.doneBy).forEach((i) => {
      if (i.code) { if (i.status.state === "blocked") skipped.push(i.code); else { ensureCourse(i.code); added.push(i.code); } }
      else if (i.kind === "pe") { ensureCourse("PE 2"); added.push("PE 2"); }
      else if (i.any && i.any.length === 1) { ensureCourse(i.any[0]); added.push(i.any[0]); }
      else skipped.push(i.label);
    });
    save();
    toast(`Added ${added.length}${skipped.length ? ` · pick yourself: ${skipped.join(", ")}` : ""}`);
    location.hash = "#plan";
  }

  /* ───────────── LAUNCH view ───────────── */
  /** The plan you'll enlist with (others are for comparing). */
  function mainPlan() { const t = term(); return t.plans.find((x) => x.id === t.mainPlan) || t.plans[0]; }

  function viewLaunch() {
    const p = mainPlan();
    p.launch = p.launch || {};
    const st = p.launch.state || {};
    const withPick = p.courses.filter((c) => !c.later && c.pick && optByKey(c.code, c.pick));
    const open = withPick.filter((c) => st[c.code] !== "done");
    const unpicked = p.courses.filter((c) => !c.later && !c.pick && st[c.code] !== "done");
    const later = p.courses.filter((c) => c.later).map((c) => c.code);

    // hold spots for courses without a pick yet (not posted, or posted but not picked),
    // so extras don't fill all 20 before they're in; PE gets one more (it's in high demand)
    const per = Math.max(0, +(S.settings.enlistReserve ?? 3));
    const hold = (c) => per + (C.isPE(c.code) && per ? 1 : 0);
    const reserved = unpicked.reduce((a, c) => a + hold(c), 0);
    // classes you already won stay on your CRS list and use up its 20 spots
    const won = withPick.filter((c) => st[c.code] === "done").map((c) => optByKey(c.code, c.pick)).filter(Boolean);
    const room = Math.max(0, C.PREENLIST.maxClasses - won.length);
    const L = C.enlistList(CAT.sections, open.map((c) => ({ code: c.code, pick: c.pick, skip: c.enlistSkip || [] })), { prefs: sp(), busy: busyOn(), fixed: won, isMajor: (code) => C.isMajorCourse(curriculum(), code), maxClasses: Math.max(Math.min(open.length, room), room - reserved) });
    const pct = (x) => Math.round(x * 100) + "%";
    const roleChip = { pick: `<span class="chip ok">your pick</span>`, "same time": `<span class="chip info">same time</span>`, backup: `<span class="chip">backup</span>` };
    const copyText = L.rows.map((r) => `${r.rank}. ${r.code} ${r.course} ${r.part.name || r.option.label}`).join("\n");
    const other = plan() !== p ? `<div class="diag">Built from <b>${esc(p.name)}</b>, your plan. <button class="btn sm" data-act="main-plan" data-id="${plan().id}">Use ${esc(plan().name)} instead</button></div>` : "";
    const list = L.rows.length ? `<div class="panel" style="margin-bottom:14px">
      <div class="panel-h"><span class="grow"><b>Preenlistment list</b> <span class="muted">${L.classes}/${room} classes${reserved ? ` · ${Math.min(reserved, room - L.classes)} held` : ""}${won.length ? ` · ${won.length} already enlisted` : ""}</span></span><button class="btn primary sm" data-act="copy" data-text="${esc(copyText)}">Copy list</button></div>
      <div class="panel-b">
        <div class="row wrap" style="margin-bottom:10px">${Object.entries(L.courses).map(([code, x]) => `<span class="chip ${x.chance >= 0.8 ? "ok" : x.chance >= 0.5 ? "warn" : "bad"}" title="Rough chance of getting at least one listed section">${esc(code)} ~${pct(x.chance)}</span>`).join("")}</div>
        ${L.warnings.map((w) => `<div class="diag bad">${esc(w)}</div>`).join("")}
        ${(() => { const solo = Object.entries(L.courses).filter(([, x]) => x.entries === 1).map(([k]) => k); return solo.length ? `<div class="diag">No fallback for <b>${esc(solo.join(", "))}</b>: other sections are reserved, full, or clash with your picks.</div>` : ""; })()}
        <table class="tbl enl"><tbody>${L.rows.map((r) => `<tr>
          <td class="mono muted">${r.rank}</td>
          <td><span class="code-pill" data-act="copy" data-text="${esc(r.code)}">${esc(r.code)}</span></td>
          <td><span class="c-course">${esc(r.course)}</span>${r.major ? ` <span class="chip" style="font-size:10px;padding:0 6px">major</span>` : ""} <span class="mono">${esc(r.part.name || r.option.label)}</span><br><span class="muted" style="font-size:11.5px">${esc(when(r.part.meetings ? r.part : r.option))}${r.part.instructor ? " · " + esc(r.part.instructor) : ""}</span></td>
          <td>${roleChip[r.role]}${C.prefBreaks(r.option, sp()).map((b) => ` <span class="chip warn" title="Breaks your preferences, so it's ranked after the ones that don't">${esc(b.why)}</span>`).join("")}${C.isPE(r.course) && C.isPreferredPE(r.option, S.pe) ? ` <span class="chip" title="Its place in your preferred PEs">#${C.peRank(r.option, S.pe) + 1} PE</span>` : ""}${r.unpaired ? ` <span class="chip warn" title="Not confirmed in CRS Preenlistment">pair?</span>` : ""}</td>
          <td class="mono" title="Rough chance for this one draw">${pct(r.chance)}</td>
          <td>${r.role !== "pick" ? `<button class="icon-btn" data-act="enl-skip" data-code="${esc(r.course)}" data-key="${esc(r.option.key)}" title="Leave out">×</button>` : ""}</td></tr>`).join("")}</tbody></table>
        <p class="muted" style="font-size:12px;margin:10px 0 0">Rank them in this order, majors first. Ranking decides what you keep when two you win clash, or you go over 21 units.</p>
      </div></div>` : "";
    const skipped = open.filter((c) => (c.enlistSkip || []).length);
    // what the batch run might hand you (classes you already got are fixed)
    const gotOpts = withPick.filter((c) => st[c.code] === "done").map((c) => optByKey(c.code, c.pick)).filter(Boolean);
    const outcomes = L.rows.length ? C.simulateEnlist(L.rows, { top: 4, maxUnits: C.PREENLIST.maxUnits - gotOpts.reduce((a, o) => a + (o.units || 0), 0) }) : [];
    ui.outcomes = outcomes.map((x) => ({ ...x, options: gotOpts.concat(x.options) }));
    const outcomeHTML = outcomes.length ? `<div class="panel" style="margin-bottom:14px">
      <div class="panel-h"><span class="grow"><b>Possible outcomes</b> <span class="muted">~${Math.round(outcomes.full * 100)}% chance you get every course</span></span></div>
      <div class="panel-b"><div class="outcomes">${ui.outcomes.map((x, i) => `<button class="outcome" data-act="big-outcome" data-i="${i}" title="View larger">
          ${thumbSVG(x.options)}
          <span class="o-p">~${Math.max(1, Math.round(x.p * 100))}%</span>
          <span class="o-what">${!x.missing.length && !x.changed.length ? "Your plan" : [...x.changed.map((c) => `${esc(c.course)} → ${esc(when(x.options.find((o) => o.course === c.course)))}`), ...x.missing.map((m) => `<span class="o-miss">no ${esc(m)}</span>`)].join("<br>")}</span>
        </button>`).join("")}</div>
      <p class="muted" style="font-size:12px;margin:10px 0 0">Same-time sections count as one schedule. Rough: draws are treated as independent.${unpicked.length ? ` ${esc(unpicked.map((c) => c.code).join(", "))} not included.` : ""}</p></div></div>` : "";
    // for "Got:", the sections each course had in your list (built as if nothing was marked yet)
    const gotChoices = {};
    C.enlistList(CAT.sections, withPick.map((c) => ({ code: c.code, pick: (c.launchPick || c.pick), skip: c.enlistSkip || [] })), { prefs: sp(), busy: busyOn() })
      .rows.forEach((r) => (gotChoices[r.course] = gotChoices[r.course] || []).push(r.option.key));
    const after = withPick.length ? `<div class="panel"><div class="panel-h"><span class="grow"><b>After the batch run</b></span>
        ${Object.values(st).some((v) => v === "done" || v === "failed") ? `<button class="btn primary sm" data-act="round2">Plan round 2</button>` : ""}</div>
      <div class="panel-b">${withPick.map((c) => {
          const o = optByKey(c.code, c.pick); const s0 = st[c.code] || "todo";
          // sections you could have won: your pick, then what's in your list, then any other
          const first = c.launchPick || c.pick;
          const listed = (gotChoices[c.code] || []).filter((k) => k !== first);
          const rest = C.optionsFor(CAT.sections, c.code).map((x) => x.key).filter((k) => k !== first && !listed.includes(k));
          const opt = (k, tag) => { const x = optByKey(c.code, k); return x ? `<option value="${esc(k)}" ${s0 === "done" && c.pick === k ? "selected" : ""}>${esc(x.label)}${tag ? " · " + tag : ""}</option>` : ""; };
          return `<div class="got-row ${s0}">
          <span class="grow"><b>${esc(c.code)}</b> <span class="mono muted">${esc(o.label)}</span>${s0 === "done" && c.pick !== first ? ` <span class="chip info" style="font-size:10px;padding:0 6px">alternative</span>` : ""}</span>
          <select class="input" style="width:auto;max-width:260px" data-change="got" data-code="${esc(c.code)}">
            <option value="" ${s0 === "todo" ? "selected" : ""}>Not yet</option>
            ${opt(first, "your pick")}
            ${listed.length ? `<optgroup label="In your list">${listed.map((k) => opt(k)).join("")}</optgroup>` : ""}
            ${rest.length ? `<optgroup label="Other sections">${rest.map((k) => opt(k)).join("")}</optgroup>` : ""}
            <option value="__none" ${s0 === "failed" ? "selected" : ""}>Didn't get any</option>
          </select></div>`; }).join("")}
        <p class="muted" style="font-size:12px;margin:10px 0 0">Choose the section you got, then plan round 2.</p></div></div>` : "";
    return `<div class="page">
      <div class="page-head"><div class="grow"><div class="kicker">${esc(p.name)} · your plan</div><h1 class="h1">Enlist</h1>
        <p>Copy this into CRS Preenlistment yourself. Cutoff never enlists for you.</p></div>
        <a class="btn" href="https://crs.upd.edu.ph/" target="_blank" rel="noopener">Open CRS ↗</a></div>
      ${other}
      ${(() => { const need = withPick.filter((c) => C.needsPairing(CAT.sections, c.code)).map((c) => c.code); return need.length ? `<div class="diag bad"><b>${esc(need.join(", "))}</b>: labs pair with specific lectures. Search ${need.length > 1 ? "them" : "it"} once in <a href="https://crs.upd.edu.ph/preenlistment" target="_blank" rel="noopener">CRS Preenlistment</a> so Cutoff learns the pairs.</div>` : ""; })()}
      ${(ui.alerts || []).length ? `<div class="diag bad">Slots dropping: ${ui.alerts.map((a) => `<b>${esc(a.course)} ${esc(a.label)}</b> ${a.from} → ${a.to}`).join(", ")}</div>` : ""}
      ${unpicked.length ? `<div class="diag">${unpicked.map((c) => `<b>${esc(c.code)}</b> ${C.optionsFor(CAT.sections, c.code).length ? "not picked" : "not posted yet"}`).join(", ")}. Keeping <input class="input" type="number" min="0" max="10" style="width:54px;padding:2px 6px" value="${per}" data-change="enl-reserve"> spots for each${unpicked.some((c) => C.isPE(c.code)) && per ? " (+1 for PE)" : ""}.</div>` : ""}
      ${later.length ? `<div class="diag">Saved for the next run: <b>${esc(later.join(", "))}</b>. No spots held for ${later.length > 1 ? "them" : "it"}.</div>` : ""}
      ${skipped.length ? `<div class="diag">Left out by you: ${skipped.map((c) => `${esc(c.code)} (${c.enlistSkip.length})`).join(", ")} <button class="btn ghost sm" data-act="enl-unskip">Put back</button></div>` : ""}
      ${withPick.length ? list + outcomeHTML + after : `<div class="empty">Pick sections on the <a href="#plan">Plan</a> tab first.</div>`}
    </div>`;
  }

  /* ───────────── SETTINGS view ───────────── */
  function viewSettings() {
    const st = S.settings;
    const busy = S.busy.map((b, i) => `<div class="busy-row">
      <input class="input" value="${esc(b.label)}" data-change="busy" data-i="${i}" data-field="label" placeholder="Label">
      ${dayChips(b.days, "busy-day").replace(/data-act="busy-day"/g, `data-act="busy-day" data-i="${i}"`)}
      <input class="input" type="time" value="${b.start}" data-change="busy" data-i="${i}" data-field="start">
      <input class="input" type="time" value="${b.end}" data-change="busy" data-i="${i}" data-field="end">
      <span class="seg"><button class="${b.hard ? "on" : ""}" data-act="busy-hard" data-i="${i}" data-v="1" title="Never schedule over this">Block</button><button class="${!b.hard ? "on" : ""}" data-act="busy-hard" data-i="${i}" data-v="0" title="Just show it on the grid">Show</button></span>
      <button class="icon-btn" data-act="busy-del" data-i="${i}">×</button></div>`).join("");
    return `<div class="page">
      <div class="page-head"><div class="grow"><div class="kicker">Cutoff ${C.VERSION}</div><h1 class="h1">Settings</h1></div></div>
      <div class="set-grid">
        <div class="panel"><div class="panel-h"><b>Display</b></div><div class="panel-b">
          <div class="field"><label>Theme</label><span class="seg">${["auto", "light", "dark"].map((t) => `<button class="${st.theme === t ? "on" : ""}" data-act="set" data-field="theme" data-v="${t}">${t}</button>`).join("")}</span></div>
          <div class="field"><label>Clock</label><span class="seg"><button class="${!st.h24 ? "on" : ""}" data-act="set" data-field="h24" data-v="">12-hour</button><button class="${st.h24 ? "on" : ""}" data-act="set" data-field="h24" data-v="1">24-hour</button></span></div>
          <div class="field"><label>Grid hours</label><span class="row"><span class="seg"><button class="${st.gridAuto !== false ? "on" : ""}" data-act="set" data-field="gridAuto" data-v="1">fit to classes</button><button class="${st.gridAuto === false ? "on" : ""}" data-act="set" data-field="gridAuto" data-v="">manual</button></span>${st.gridAuto === false ? `<input class="input" type="time" value="${st.start}" data-change="set" data-field="start"> to <input class="input" type="time" value="${st.end}" data-change="set" data-field="end">` : ""}</span></div>
          <div class="field"><label>Saturday</label><span class="seg">${[["auto", "when used"], ["always", "always"], ["never", "never"]].map(([v, l]) => `<button class="${st.showSat === v ? "on" : ""}" data-act="set" data-field="showSat" data-v="${v}">${l}</button>`).join("")}</span></div>
        </div></div>
        <div class="panel"><div class="panel-h"><b>CRS</b></div><div class="panel-b">
          <div class="field"><label>Capture classes</label><span class="seg"><button class="${st.autoCapture ? "on" : ""}" data-act="set" data-field="autoCapture" data-v="1">automatically</button><button class="${!st.autoCapture ? "on" : ""}" data-act="set" data-field="autoCapture" data-v="">off</button></span></div>
          <div class="field"><label>Your program</label><span class="row"><input class="input" style="width:140px" value="${esc(st.program || "")}" placeholder="${esc(C.crsDefaults(S.curriculum.id, curriculum()).program || "e.g. BS CS")}" data-change="set" data-field="program"><span class="muted" style="font-size:12px">As CRS writes it ("For: BS CS"). Blank = your curriculum's.</span></span></div>
          <div class="field"><label>Your college / units</label><span class="row"><input class="input" style="width:140px" value="${esc(st.homeUnits || "")}" placeholder="${esc(C.crsDefaults(S.curriculum.id, curriculum()).units || "e.g. SE")}" data-change="set" data-field="homeUnits"><span class="muted" style="font-size:12px">Unit codes CRS uses ("For: SE"). Blank = your curriculum's.</span></span></div>
          <div class="field"><label>Unit load</label><span class="row"><input class="input" style="width:60px" type="number" value="${esc(st.units.min)}" placeholder="min" data-change="units" data-field="min"> to <input class="input" style="width:60px" type="number" value="${esc(st.units.max)}" placeholder="max" data-change="units" data-field="max"> · midyear max <input class="input" style="width:50px" type="number" value="${esc(st.units.midyear)}" data-change="units" data-field="midyear"></span></div>
          <p class="muted" style="font-size:12px;margin:2px 0 6px">PE and NSTP aren't counted. No warning if you follow the curriculum.</p>
          <div class="field"><label>CRS term code</label><span class="row"><input class="input" style="width:110px" value="${esc(term().crsCode || "")}" data-change="term-code"><span class="muted" style="font-size:12px">${esc(term().label)}. For example, 120262 = 2nd Sem AY 2026–27</span></span></div>
          <div class="field"><label>Scan address</label><input class="input" value="${esc(st.scanTemplate)}" data-change="set" data-field="scanTemplate"></div>
          <div class="field"><label>Classes start</label><input class="input" type="date" value="${esc(st.firstDay)}" data-change="set" data-field="firstDay"></div>
          <div class="field"><label>Classes end</label><input class="input" type="date" value="${esc(st.lastDay)}" data-change="set" data-field="lastDay"></div>
          <p class="muted" style="font-size:12px;margin:6px 0 0">Optional. Used for the calendar (.ics) export.</p>
        </div></div>
        <div class="panel"><div class="panel-h"><span class="grow">PE travel time</span></div><div class="panel-b">
          <p class="note">Minimum time between PE and other classes. <b>30+ min recommended.</b></p>
          <div class="field"><label>Minimum gap</label><span class="row"><input class="input" type="number" min="0" step="5" style="width:80px" value="${esc(st.peBuffer.minutes)}" data-change="pe-buf" data-field="minutes"> minutes ${+st.peBuffer.minutes > 0 && +st.peBuffer.minutes < 30 ? `<span class="chip warn">under 30</span>` : ""}</span></div>
          <div class="field"><label>When it's shorter</label><span class="seg"><button class="${st.peBuffer.hard ? "on" : ""}" data-act="pe-hard" data-v="1" title="Generate never suggests it">Don't allow</button><button class="${!st.peBuffer.hard ? "on" : ""}" data-act="pe-hard" data-v="" title="Allowed, but ranked lower and flagged">Warn only</button></span></div>
        </div></div>
        <div class="panel"><div class="panel-h"><span class="grow">Preferred instructors</span><button class="btn sm" data-act="inst-add">+ Add</button></div><div class="panel-b">
          <p class="note">Your own list. Marked ★; Generate can favour or avoid them.</p>
          ${(S.instructors || []).map((x, i) => `<div class="inst-row">
            <input class="input" value="${esc(x.name)}" placeholder="SURNAME, FIRST" list="instNames" data-change="inst" data-i="${i}" data-field="name">
            <input class="input" value="${esc(x.course || "")}" placeholder="any course" list="instCourses" data-change="inst" data-i="${i}" data-field="course">
            <span class="seg"><button class="${x.kind !== "avoid" ? "on" : ""}" data-act="inst-kind" data-i="${i}" data-v="prefer">★ Prefer</button><button class="${x.kind === "avoid" ? "on" : ""}" data-act="inst-kind" data-i="${i}" data-v="avoid">Avoid</button></span>
            <button class="icon-btn" data-act="inst-del" data-i="${i}">×</button></div>`).join("") || `<div class="muted" style="font-size:13px">No one yet.</div>`}
          <datalist id="instCourses">${C.courseCodes(CAT.sections).concat(plan().courses.map((c) => c.code)).filter((v, i, a) => a.indexOf(v) === i).map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
          <datalist id="instNames">${[...new Set(Object.values(CAT.sections).map((x) => x.instructor).filter((n) => n && !/CONCEALED|TBA/i.test(n)))].sort().map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
        </div></div>
        <div class="panel" style="grid-column:1 / -1"><div class="panel-h"><span class="grow">Preferred PEs</span><span class="seg"><button class="${!S.pe.only ? "on" : ""}" data-act="pe-only" data-v="" title="Generate favours these but may use others">Prefer these</button><button class="${S.pe.only ? "on" : ""}" data-act="pe-only" data-v="1" title="Generate only uses these (falls back if none fit)">Only these</button></span></div><div class="panel-b">
          ${peActivitiesHTML()}
        </div></div>
        <div class="panel" style="grid-column:1 / -1"><div class="panel-h"><b class="grow">Busy times</b><button class="btn sm" data-act="busy-add">+ Add</button></div><div class="panel-b">
          <p class="muted" style="font-size:12.5px;margin-top:0">Commute, work, org meetings… <b>Block</b> keeps classes off them when generating; <b>Show</b> just draws them on the grid. Optional.</p>
          ${busy || `<div class="muted" style="font-size:13px">None.</div>`}
        </div></div>
        <div class="panel"><div class="panel-h"><b>Data</b></div><div class="panel-b">
          <div class="row wrap"><button class="btn sm" data-act="backup">Download backup</button><button class="btn sm" data-act="import-file">Restore / import…</button><input type="file" id="importFile" accept=".json" hidden><button class="btn ghost sm" data-act="reset-all">Reset everything</button></div>
          <p class="muted" style="font-size:12px">Stored only in this browser (${Store.kind === "chrome" ? "extension storage" : "page storage"}).</p>
        </div></div>
        <div class="panel"><div class="panel-h"><b>Privacy</b></div><div class="panel-b" style="font-size:12.5px">
          Cutoff only reads class tables on crs.upd.edu.ph. It never reads or saves your name or student number, sends nothing anywhere, and never enlists for you.
        </div></div>
      </div></div>`;
  }

  /** "M 8–10a" for a PE section chip */
  const secWhen = (ms) => (ms || []).map((m) => m.days.map((d) => C.DAY_SHORT[d] || d).join("") + " " + C.fmtRange(m.start, m.end, S.settings.h24)).join(", ") || "TBA";
  /** PE chooser list: offered activities with their sections, then the rest of the catalog folded away. */
  function pePoolHTML(list, picks, q) {
    const match = (a) => !picks.includes(a.code) && (!q || (a.code + " " + a.title).toLowerCase().includes(q));
    const on = list.filter((a) => a.offered > 0 && match(a)), off = list.filter((a) => !a.offered && match(a));
    const venue = (a) => { const v = C.peVenue("PE 2", a.code); return v ? v.building.replace(/,.*$/, "") : ""; };
    const row = (a) => `<button class="pe-opt" data-add="${esc(a.code)}">
        <span class="pe-top"><b>${esc(a.title || a.code)}</b> <span class="muted">${esc(a.code)}${a.courses && a.courses.some((c) => !/^PE 2$/i.test(c)) ? " · " + esc(a.courses.join(", ")) : ""}</span>
          <span class="grow"></span>${a.fit ? `<span class="chip ok">${a.fit} fit</span>` : `<span class="chip bad">none fit</span>`}${a.best != null ? `<span class="chip ${a.best <= 1 ? "ok" : a.best <= 2.5 ? "warn" : "bad"}" title="Fewest people per slot among its sections">${a.best.toFixed(1)}×</span>` : ""}</span>
        <span class="pe-secs">${a.secs.map((x) => `<i class="${!x.open ? "full" : x.fits ? "fit" : "clash"}" title="${esc(x.name)} · ${isFinite(x.ratio) ? x.ratio.toFixed(1) + "× demand" : "full"}${x.fits ? "" : " · clashes with your plan"}">${esc(secWhen(x.meetings))}</i>`).join("")}</span>
        ${venue(a) ? `<em>usually at ${esc(venue(a))}</em>` : ""}</button>`;
    return (on.length ? `<div class="kicker" style="margin:2px 0 4px">Offered now · ${on.length}</div>${on.map(row).join("")}` : "")
      + (off.length ? `<details class="pe-off" ${on.length ? "" : "open"}><summary>${list.some((a) => a.offered) ? "Not offered this term" : "Catalog"} · ${off.length}</summary>${off.map((a) => `<button class="pe-opt off" data-add="${esc(a.code)}"><span class="pe-top"><b>${esc(a.title || a.code)}</b> <span class="muted">${esc(a.code)}</span></span></button>`).join("")}</details>` : "")
      || `<div class="muted" style="font-size:12.5px">No match.</div>`;
  }

  /** Preferred PEs in Settings: your picks, and a Choose… that opens the full catalog. */
  function peActivitiesHTML() {
    const all = peActivities();
    const name = (c) => (all.find((a) => a.code === c) || {}).title || c;
    const open = all.filter((a) => a.offered > 0).length;
    return `<div class="row wrap" style="gap:6px">${S.pe.acts.map((c) => `<button class="pe-chip on" data-act="pe-toggle" data-code="${esc(c)}" title="Remove">★ ${esc(name(c))} <span>${esc(c)}</span></button>`).join("") || `<span class="muted" style="font-size:12.5px">None yet</span>`}
      <button class="btn sm" data-act="pe-choose">Choose…</button></div>
      <p class="muted" style="font-size:12px;margin:8px 0 0">${open ? `${open} offered now · see them in Choose…` : `Open PE 2 on CRS to see what's offered.`}</p>`;
  }

  /* ───────────── exports ───────────── */
  async function exportPNG() {
    const p = plan(), pk = picked(p);
    if (!pk.length) return toast("Nothing picked yet");
    await document.fonts.ready;
    const all = pk.flatMap((o) => o.meetings);
    const days = visibleDays(all);
    const [g0, g1] = gridBounds(all);
    const scale = 2, colW = 190, timeW = 64, headH = 92, hourH = 58;
    const W = timeW + days.length * colW + 24, H = headH + ((g1 - g0) / 60) * hourH + 46;
    const cv = document.createElement("canvas");
    cv.width = W * scale; cv.height = H * scale;
    const x = cv.getContext("2d");
    x.scale(scale, scale);
    const dark = document.documentElement.dataset.theme === "dark";
    const bg = dark ? "#1a1a19" : "#ffffff", ink = dark ? "#ecebe7" : "#1d1d1b", soft = dark ? "#75736d" : "#9b9a94", line = dark ? "#2a2a28" : "#e8e7e3";
    const mix = (hex, pct, base) => { const h = (v) => [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)); const a = h(hex), b = h(base); return "rgb(" + a.map((c, i) => Math.round(c * pct + b[i] * (1 - pct))).join(",") + ")"; };
    const rr = (bx, by, bw, bh, r) => { x.beginPath(); x.roundRect ? x.roundRect(bx, by, bw, bh, r) : x.rect(bx, by, bw, bh); x.fill(); };
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    x.fillStyle = "#f05a28"; rr(16, 18, 22, 22, 6); x.fillStyle = "#fff"; x.fillRect(20, 30, 14, 2);
    x.fillStyle = ink; x.font = "650 18px Geist"; x.fillText("Cutoff", 46, 35);
    x.fillStyle = soft; x.font = "400 13px Geist"; x.fillText(`${p.name} · ${term().label} · ${pk.reduce((a, o) => a + o.units, 0)} units`, 112, 35);
    x.fillStyle = line; x.fillRect(0, headH - 1, W, 1);
    const yy = (m) => headH + ((m - g0) / 60) * hourH;
    days.forEach((d, i) => { x.fillStyle = ink; x.font = "600 13px Geist"; x.fillText(d, timeW + i * colW + 10, headH - 12); });
    for (let t = g0; t <= g1; t += 60) {
      x.fillStyle = line; x.fillRect(timeW, yy(t), days.length * colW, 1);
      x.fillStyle = soft; x.font = "400 11px Geist"; x.fillText(C.fmtTime(C.fromMin(t), S.settings.h24), 12, yy(t) + 4);
    }
    days.forEach((d, i) => { x.fillStyle = line; x.fillRect(timeW + i * colW, headH, 1, H - headH - 46); });
    pk.forEach((o) => o.meetings.forEach((m) => m.days.forEach((d) => {
      const i = days.indexOf(d); if (i < 0) return;
      const bx = timeW + i * colW + 3, by = yy(C.toMin(m.start)) + 2, bw = colW - 6, bh = yy(C.toMin(m.end)) - yy(C.toMin(m.start)) - 4;
      const col = meta(o.course).color;
      x.fillStyle = mix(col, dark ? 0.22 : 0.15, bg); rr(bx, by, bw, bh, 7);
      x.fillStyle = col; x.fillRect(bx, by + 1, 3, bh - 2);
      x.fillStyle = mix(col, 0.58, dark ? "#f4f3ef" : "#1d1d1b");
      x.font = "650 13px Geist"; x.fillText(o.course, bx + 11, by + 18);
      x.font = "500 11.5px Geist"; x.fillText(o.label + (m.kind ? " · " + m.kind : ""), bx + 11, by + 33, bw - 16);
      x.font = "400 11px Geist";
      if (bh > 50) x.fillText(C.fmtRange(m.start, m.end, S.settings.h24) + (m.room ? " · " + m.room : ""), bx + 11, by + 47, bw - 16);
      if (bh > 64 && o.classCodes.length) x.fillText(o.classCodes.join(" + "), bx + 11, by + 61, bw - 16);
    })));
    x.fillStyle = soft; x.font = "400 10.5px Geist"; x.fillText("made with Cutoff", 16, H - 16);
    cv.toBlob((b) => download(`${p.name.replace(/\s+/g, "-")}.png`, b), "image/png");
  }
  function exportMenu() {
    modal("Export " + plan().name, `<div style="display:grid;gap:8px">
      <button class="btn" data-x="png">Image (.png): clean timetable to share</button>
      <button class="btn" data-x="print">Print / save as PDF</button>
      <button class="btn" data-x="ics">Calendar (.ics): Google Calendar, Apple, Outlook</button>
      <button class="btn" data-x="txt">Copy cheat sheet: class codes, times, instructors</button>
      <button class="btn" data-x="json">This plan as JSON</button></div>`,
      (root, close) => root.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => {
        const k = b.dataset.x, pk = picked();
        close();
        if (k === "png") exportPNG();
        if (k === "print") setTimeout(() => print(), 100);
        if (k === "ics") { if (!pk.length) return toast("Nothing picked yet"); download(plan().name.replace(/\s+/g, "-") + ".ics", C.toICS(pk, { firstDay: S.settings.firstDay, lastDay: S.settings.lastDay }), "text/calendar"); }
        if (k === "txt") copy(C.cheatSheet(pk, S.settings.h24), "Cheat sheet copied");
        if (k === "json") download(plan().name.replace(/\s+/g, "-") + ".json", JSON.stringify({ plan: plan(), sections: Object.fromEntries(pk.flatMap((o) => o.parts).map((s) => [s.id, s])) }, null, 1), "application/json");
      })));
  }
  function planMenu() {
    const t = term(), p = plan(), idx = t.plans.indexOf(p);
    modal(p.name, `<div style="display:grid;gap:8px">
      <div class="row"><input class="input grow" id="pName" value="${esc(p.name)}"><button class="btn" id="pRename">Rename</button></div>
      <button class="btn" id="pMain" ${mainPlan() === p ? "disabled" : ""}>${mainPlan() === p ? "★ This is your plan" : "Make this your plan"}</button>
      <button class="btn" id="pDup">Duplicate as ${esc(nextPlanName())}</button>
      <button class="btn" id="pDel" ${t.plans.length > 1 ? "" : "disabled"}>Delete plan</button></div>`,
      (root, close) => {
        $("#pRename", root).onclick = () => { p.name = $("#pName", root).value.trim() || p.name; save(); close(); render(); };
        $("#pDup", root).onclick = () => { const np = JSON.parse(JSON.stringify(p)); np.id = C.uid("plan"); np.name = nextPlanName(); t.plans.push(np); t.activePlan = np.id; save(); close(); render(); };
        $("#pMain", root).onclick = () => { t.mainPlan = p.id; save(); close(); render(); };
        $("#pDel", root).onclick = () => { if (!confirm("Delete " + p.name + "?")) return; t.plans = t.plans.filter((x) => x !== p); if (t.mainPlan === p.id) t.mainPlan = t.plans[0].id; t.activePlan = t.plans[0].id; save(); close(); render(); };
      });
  }
  async function importFile(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { return toast("That isn't valid JSON"); }
    if (data.cutoffBackup) {
      if (!confirm("Restore this backup? It replaces your current Cutoff data.")) return;
      for (const [k, v] of Object.entries(data.data)) await Store.set(k, v);
      await load(); render(); return toast("Backup restored");
    }
    if (data.library && data.library.sections) {
      const mig = C.migrateBlockTackle(data);
      const id = "BT" + Date.now().toString(36).slice(-4);
      const label = prompt("Name for the imported term:", "Imported from Block & Tackle") || "Imported";
      S.terms[id] = { id, label, plans: [], activePlan: null, courseMeta: {} };
      Object.entries(mig.courseMeta).forEach(([code, m]) => (S.terms[id].courseMeta[code] = { color: m.color, title: m.title }));
      (data.tabs || []).forEach((tab) => {
        const p = C.newPlan(tab.name);
        const secIds = new Set(tab.checked || []);
        const codes = [...new Set(Object.values(mig.sections).filter((s) => secIds.has(s.id)).map((s) => s.course))];
        codes.forEach((code) => {
          const o = C.optionsFor(mig.sections, code).find((x) => x.sectionIds.every((sid) => secIds.has(sid)));
          p.courses.push({ code, required: true, locked: null, excluded: [], pick: o ? o.key : null });
        });
        S.terms[id].plans.push(p);
      });
      if (!S.terms[id].plans.length) S.terms[id].plans.push(C.newPlan("Plan A"));
      S.terms[id].activePlan = S.terms[id].plans[0].id;
      await Store.set("catalog:" + id, { sections: mig.sections, updatedAt: Date.now() });
      S.activeTerm = id; save(); await loadTerm(); render();
      return toast(`Imported ${Object.keys(mig.sections).length} sections · ${S.terms[id].plans.length} plans`);
    }
    if (data.plan && data.sections) {
      C.mergeSections(CAT, Object.values(data.sections)); await saveCat();
      const np = data.plan; np.id = C.uid("plan"); term().plans.push(np); term().activePlan = np.id; save(); render();
      return toast("Plan imported");
    }
    toast("Didn't recognise that file");
  }

  let rT = null;
  const renderSoon = () => { clearTimeout(rT); rT = setTimeout(() => { const a = document.activeElement, sel = a && a.dataset && a.dataset.change ? `[data-change="${a.dataset.change}"][data-t="${a.dataset.t}"][data-r="${a.dataset.r}"][data-field="${a.dataset.field}"]` : null; render(); if (sel && $(sel)) $(sel).focus(); }, 400); };
  /* ───────────── render & routing ───────────── */
  const VIEWS = { plan: viewPlan, generate: viewGenerate, catalog: viewCatalog, curriculum: viewCurriculum, launch: viewLaunch, settings: viewSettings };
  function currentView() { const v = location.hash.slice(1); return VIEWS[v] ? v : "plan"; }
  /** Stretch hour rows so the timetable fills the board top to bottom (within sensible limits). */
  function fitHours() {
    const g = $("#gridScroll");
    if (!g) return;
    const all = picked().flatMap((o) => o.meetings).concat(busyOn(), ui.ghost ? ui.ghost.meetings : []);
    const [g0, g1] = gridBounds(all);
    const head = (g.querySelector(".tt-day") || { offsetHeight: 40 }).offsetHeight;
    const avail = g.clientHeight - head - 2 * GRID_PAD - 4;
    const H = Math.max(36, Math.min(96, avail / ((g1 - g0) / 60)));
    const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hour")) || 48;
    if (Math.abs(H - cur) > 0.5) { document.documentElement.style.setProperty("--hour", H.toFixed(1) + "px"); renderGridOnly(); }
  }

  /** Rooms each course is known to use (this term's other sections first, then last year) → C.ROOM_HINTS. */
  let hintStamp = null;
  function roomHints() {
    const stamp = (CAT.updatedAt || 0) + ":" + Object.keys(CAT.sections || {}).length + ":" + Object.keys(CAT.lastRooms || {}).length;
    if (stamp === hintStamp) return;
    hintStamp = stamp;
    const tally = {};
    const add = (course, room, src) => {
      const p = C.placeOfRoom(room);
      if (!p) return;
      const k = C.codeKey(course);
      const t = (tally[k] = tally[k] || {});
      const key = src + "|" + p.building;
      t[key] = t[key] || { room, src, n: 0, rank: src === "last year" ? 1 : 0 };
      t[key].n++;
    };
    Object.values(CAT.sections || {}).forEach((x) => x.meetings.forEach((m) => add(x.course, m.room, "where its other sections meet")));
    Object.entries(CAT.lastRooms || {}).forEach(([c, rooms]) => rooms.forEach((r) => add(c, r, "last year")));
    C.ROOM_HINTS = {};
    Object.entries(tally).forEach(([k, t]) => (C.ROOM_HINTS[k] = Object.values(t).sort((a, b) => a.rank - b.rank || b.n - a.n)));
  }
  function render() {
    C.setWho(S.settings, S.curriculum && S.curriculum.id, curriculum());
    roomHints();
    // a half-chosen lecture/lab (from the CRS page) is done once a full pick exists
    plan().courses.forEach((c) => { if (c.pick && c.half) delete c.half; });
    applyTheme();
    renderTop();
    const scroll = $("#gridScroll") ? $("#gridScroll").scrollTop : null;
    VIEW.innerHTML = VIEWS[currentView()]();
    if (scroll != null && $("#gridScroll")) $("#gridScroll").scrollTop = scroll;
    fitHours();
    document.title = "Cutoff · " + plan().name;
  }
  function renderGridOnly() {
    const g = $("#gridScroll");
    if (!g) return;
    const st = g.scrollTop;
    g.innerHTML = gridHTML(picked());
    g.scrollTop = st;
  }
  function renderInsp() { const i = $("#insp"); if (i) i.innerHTML = inspHTML(); }

  /* ───────────── events ───────────── */
  const ACT = {
    "toggle-course": (el) => { ui.open[el.dataset.code] = !ui.open[el.dataset.code]; render(); },
    pick: (el) => {
      const c = ensureCourse(el.dataset.code);
      c.pick = c.pick === el.dataset.key && el.closest(".tray") ? null : el.dataset.key;
      if (c.locked) c.locked = c.pick;
      ui.sel = c.pick; ui.ghost = null; ui.win = null; save(); render();
    },
    "add-pick": (el) => { ensureCourse(el.dataset.code, el.dataset.key); ui.sel = el.dataset.key; ui.win = null; ui.ghost = null; save(); render(); },
    exclude: (el, e) => {
      e.stopPropagation();
      const c = ensureCourse(el.dataset.code);
      c.excluded = c.excluded || [];
      c.excluded = c.excluded.includes(el.dataset.key) ? c.excluded.filter((k) => k !== el.dataset.key) : c.excluded.concat(el.dataset.key);
      if (c.pick === el.dataset.key && c.excluded.includes(el.dataset.key)) c.pick = null;
      save(); render();
    },
    lock: (el, e) => { e.stopPropagation(); const c = ensureCourse(el.dataset.code); if (!c.pick && !c.locked) return toast("Pick a section first"); c.locked = c.locked ? null : c.pick; save(); render(); },
    // req → opt → later (next run: out of Generate and Enlist) → req
    req: (el, e) => {
      e.stopPropagation(); const c = ensureCourse(el.dataset.code);
      if (c.later) { delete c.later; c.required = true; }
      else if (c.required === false) { c.later = true; c.pick = null; c.locked = null; toast(c.code + ": saved for the next run"); }
      else c.required = false;
      save(); render();
    },
    "ge-swap": (el, e) => { e.stopPropagation(); geSwapModal(el.dataset.code); },
    "remove-course": (el, e) => { e.stopPropagation(); const p = plan(); p.courses = p.courses.filter((c) => c.code !== el.dataset.code); save(); render(); },
    "add-code": (el) => { ensureCourse(el.dataset.code); ui.open[el.dataset.code] = true; save(); render(); toast(el.dataset.code + " added to " + plan().name); },
    "clear-picks": () => { if (!confirm("Unpick every section in " + plan().name + "?")) return; plan().courses.forEach((c) => { c.pick = null; c.locked = null; }); save(); render(); },
    "select-opt": (el, e) => { e.stopPropagation(); ui.sel = ui.sel === el.dataset.key ? null : el.dataset.key; ui.win = null; render(); },
    "grid-click": (el, e) => {
      if (e.target.closest(".blk")) return;
      const rect = el.getBoundingClientRect();
      const H = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hour")) || 46;
      const all = picked().flatMap((o) => o.meetings).concat(busyOn());
      const [g0, g1] = gridBounds(all);
      const min = g0 + ((e.clientY - rect.top - GRID_PAD) / H) * 60;
      const day = el.dataset.day;
      let from = g0, to = g1;
      for (const m of picked().flatMap((o) => o.meetings).filter((m) => m.days.includes(day))) {
        const s = C.toMin(m.start), en = C.toMin(m.end);
        if (en <= min) from = Math.max(from, en);
        if (s >= min) to = Math.min(to, s);
        if (s < min && en > min) return;
      }
      ui.win = ui.win && ui.win.day === day && ui.win.from === from ? null : { day, from, to };
      ui.sel = null; renderGridOnly(); renderInsp();
    },
    "plan-tab": (el) => { term().activePlan = el.dataset.id; ui.sel = null; ui.win = null; save(); if (el.dataset.go) location.hash = "#" + el.dataset.go; render(); },
    "plan-new": () => { const np = C.newPlan(nextPlanName()); np.courses = plan().courses.map((c) => Object.assign({}, c, { pick: null, locked: null })); term().plans.push(np); term().activePlan = np.id; save(); render(); toast(np.name + ": same courses, no picks"); },
    "plan-menu": planMenu,
    "export-menu": exportMenu,
    copy: (el) => copy(el.dataset.text, "Copied " + el.dataset.text.split("\n")[0] + (el.dataset.text.includes("\n") ? "…" : "")),
    generate: runGenerate,
    "apply-result": (el) => applyResult(+el.dataset.i, false),
    "apply-result-new": (el) => applyResult(+el.dataset.i, true),
    "pref-w": (el) => { S.prefs[el.dataset.pref].w = +el.dataset.w; save(); render(); },
    "pref-day": (el) => { const f = S.prefs.freeDays; f.days = f.days || []; f.days = f.days.includes(el.dataset.day) ? f.days.filter((d) => d !== el.dataset.day) : f.days.concat(el.dataset.day); if (!f.w) f.w = 2; save(); render(); },
    scan: () => scan(),
    "scan-plan": () => scan(plan().courses.map((c) => c.code).filter((c) => !isSlot(c)), "Plan courses", { likely: true }),
    "scan-all": () => { if (confirm("Scan every course for " + term().label + "? It reads 26 pages (A to Z) and takes about a minute.")) scan(LETTERS, "Whole catalog"); },
    "scan-one": (el, e) => { e.preventDefault(); scan([el.dataset.code], el.dataset.code); },
    "paste-import": () => {
      const list = C.parseCRSText($("#pasteBox").value);
      if (!list.length) return toast("Couldn't find any classes in that text");
      importSections(list, "Pasted");
    },
    "import-file": () => { const f = $("#importFile"); f.onchange = (e) => e.target.files[0] && importFile(e.target.files[0]); f.click(); },
    "clean-legacy": async (el, e) => {
      e.preventDefault();
      const n = legacyCount();
      Object.keys(CAT.sections).forEach((id) => { if (isForeign(CAT.sections[id])) delete CAT.sections[id]; });
      await saveCat(); render(); toast(`Removed ${n} classes · scan your plan's courses to refill`);
    },
    "clear-catalog": async () => { if (!confirm("Forget every captured class for " + term().label + "?")) return; CAT = { sections: {} }; HIST = {}; await saveCat(); await Store.set("snap:" + S.activeTerm, {}); render(); },
    "curr-choose": (el, e) => { e.preventDefault(); e.stopPropagation(); chooseModal(curriculum().terms[+el.dataset.t].items[+el.dataset.i]); },
    "curr-toggle": (el) => {
      const curr = curriculum();
      const it = curr.terms[+el.dataset.t].items[+el.dataset.i];
      const prog = C.curriculumProgress(curr, S.curriculum.passed, S.curriculum.enrolled);
      const cur = prog.terms[+el.dataset.t].items[+el.dataset.i];
      const done = cur.doneBy;
      const drop = (list, code) => list.filter((x) => C.normCode(x) !== C.normCode(code));
      if (done && cur.taking) S.curriculum.enrolled = drop(S.curriculum.enrolled, done);
      else if (done) { S.curriculum.passed = drop(S.curriculum.passed, done); S.curriculum.enrolled.push(done); }
      else if (it.code) S.curriculum.passed.push(it.code);
      else {
        const guess = it.any ? it.any[0] : it.kind === "pe" ? "PE 2" : "";
        const v = prompt(`Which course counted for "${it.label}"?`, guess);
        if (!v) return;
        S.curriculum.passed.push(v.trim());
      }
      save(); render();
    },
    "curr-custom": currCustomModal,
    "ai-modal": aiModal,
    "ed-open": () => { ui.currEdit = toDraft(curriculum()); render(); },
    "ed-new": () => { ui.currEdit = { name: "", school: "", terms: [{ label: "1st Year · 1st Sem", rows: [{ type: "major", code: "", title: "", units: "", extra: "" }] }] }; render(); },
    "ed-cancel": () => { if (confirm("Discard changes?")) { ui.currEdit = null; render(); } },
    "ed-save": () => {
      const c = fromDraft(ui.currEdit);
      if (!c.terms.length) return toast("Add at least one term");
      S.curriculum.custom = c; S.curriculum.id = c.id; ui.currEdit = null; save(); render(); toast("Saved " + c.name);
    },
    "ed-add-term": () => { const n = ui.currEdit.terms.length; ui.currEdit.terms.push({ label: "Term " + (n + 1), rows: [] }); render(); },
    "ed-del-term": (el) => { if (confirm("Delete this term?")) { ui.currEdit.terms.splice(+el.dataset.t, 1); render(); } },
    "ed-add-row": (el) => { ui.currEdit.terms[+el.dataset.t].rows.push({ type: "major", code: "", title: "", units: "", extra: "" }); render(); const ins = document.querySelectorAll(`[data-change="ed-cell"][data-t="${el.dataset.t}"][data-field="code"]`); ins[ins.length - 1].focus(); },
    "ed-del-row": (el) => { ui.currEdit.terms[+el.dataset.t].rows.splice(+el.dataset.r, 1); render(); },
    "curr-export": () => download((curriculum().name || "curriculum").replace(/\s+/g, "-") + ".json", JSON.stringify(curriculum(), null, 1), "application/json"),
    "curr-to-plan": currToPlan,
    "launch-state": (el) => { const p = mainPlan(); p.launch = p.launch || {}; p.launch.state = p.launch.state || {}; p.launch.state[el.dataset.code] = el.dataset.s; save(); render(); },
    "enl-skip": (el) => { const c = mainPlan().courses.find((x) => x.code === el.dataset.code); if (!c) return; c.enlistSkip = (c.enlistSkip || []).concat(el.dataset.key); save(); render(); },
    "enl-unskip": () => { mainPlan().courses.forEach((c) => delete c.enlistSkip); save(); render(); },
    "main-plan": (el) => { term().mainPlan = el.dataset.id; save(); render(); toast("That's your plan now"); },
    round2: () => {
      // keep what you got (locked), clear what you didn't, then regenerate the rest
      const p = mainPlan(), st = (p.launch && p.launch.state) || {};
      const back = p.courses.filter((c) => c.later).map((c) => c.code);
      p.courses.forEach((c) => {
        delete c.later;
        delete c.launchPick;
        if (st[c.code] === "done") c.locked = c.pick;
        else if (st[c.code] === "failed") { c.excluded = (c.excluded || []).concat(c.pick ? [c.pick] : []); c.pick = null; c.locked = null; }
      });
      term().activePlan = p.id; save(); location.hash = "#generate"; toast("Got classes are locked." + (back.length ? " " + back.join(", ") + " is back." : "") + " Generate fills the rest.");
    },
    set: (el) => { const f = el.dataset.field; let v = el.dataset.v; if (f === "h24" || f === "autoCapture" || f === "gridAuto") v = !!v; S.settings[f] = v; save(); render(); },
    "big-result": (el) => bigResult(+el.dataset.i),
    "big-outcome": (el) => {
      const x = (ui.outcomes || [])[+el.dataset.i];
      if (!x) return;
      const [b0, b1] = gridBounds(x.options.flatMap((o) => o.meetings));
      const H = Math.max(30, Math.min(52, (window.innerHeight * 0.6 - 60) / ((b1 - b0) / 60)));
      modal(`Outcome · ~${Math.max(1, Math.round(x.p * 100))}%`, `${x.missing.length ? `<div class="diag bad">No ${esc(x.missing.join(", "))}</div>` : ""}<div class="big-grid">${gridHTML(x.options, { readonly: true, H })}</div>`,
        (root) => root.querySelector(".modal").classList.add("wide"));
    },
    "toggle-likely": () => { S.settings.showLikely = S.settings.showLikely === false; save(); render(); },
    "ge-only": (el) => { ui.geOnly = !!el.dataset.v; renderInsp(); },
    "scan-ge": () => scan(Object.keys(C.GE_COURSES), "GE courses"),
    "pe-choose": () => chooseModal({ label: "PE", kind: "pe" }),
    "pe-toggle": (el) => { const a = el.dataset.code; S.pe.acts = S.pe.acts.includes(a) ? S.pe.acts.filter((x) => x !== a) : S.pe.acts.concat(a); save(); render(); },
    "pe-only": (el) => { S.pe.only = !!el.dataset.v; save(); render(); },
    "pe-hard": (el) => { S.settings.peBuffer.hard = !!el.dataset.v; save(); render(); },
    "inst-add": () => { S.instructors.push({ name: "", course: "", kind: "prefer" }); save(); render(); const ins = document.querySelectorAll('[data-change="inst"][data-field="name"]'); ins[ins.length - 1].focus(); },
    "inst-del": (el) => { S.instructors.splice(+el.dataset.i, 1); save(); render(); },
    "inst-kind": (el) => { S.instructors[+el.dataset.i].kind = el.dataset.v; save(); render(); },
    "busy-add": () => { S.busy.push({ label: "Busy", days: ["Mon"], start: "12:00", end: "13:00", hard: true, enabled: true }); save(); render(); },
    "busy-del": (el) => { S.busy.splice(+el.dataset.i, 1); save(); render(); },
    "busy-hard": (el) => { S.busy[+el.dataset.i].hard = el.dataset.v === "1"; save(); render(); },
    "busy-day": (el) => { const b = S.busy[+el.dataset.i]; b.days = b.days.includes(el.dataset.day) ? b.days.filter((d) => d !== el.dataset.day) : b.days.concat(el.dataset.day); save(); render(); },
    backup: async () => {
      const all = await Store.all();
      const data = {};
      Object.entries(all).forEach(([k, v]) => { if (k.startsWith("cutoff:")) data[k.slice(7)] = v; });
      download(`cutoff-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ cutoffBackup: 1, version: C.VERSION, data }), "application/json");
    },
    "reset-all": async () => {
      if (!confirm("Delete all Cutoff data in this browser? Download a backup first if unsure.")) return;
      const all = await Store.all();
      for (const k of Object.keys(all)) if (k.startsWith("cutoff:")) await Store.remove(k.slice(7));
      await load(); render();
    },
  };
  VIEW.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || !el.dataset.act || !ACT[el.dataset.act]) return;
    ACT[el.dataset.act](el, e);
  });
  VIEW.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-form]");
    if (!f) return;
    e.preventDefault();
    if (f.dataset.form === "add-course") {
      const raw = f.code.value.trim();
      if (!raw) return;
      const known = C.courseCodes(CAT.sections).concat(Object.keys(curriculum().courses || {})).find((c) => C.normCode(c) === C.normCode(raw));
      const code = known || raw.replace(/^([a-z]+)\s*(\d)/i, (m, a, b) => a.charAt(0).toUpperCase() + a.slice(1) + " " + b);
      ensureCourse(code); ui.open[code] = true; save(); render();
    }
  });
  VIEW.addEventListener("change", (e) => {
    const el = e.target.closest("[data-change]");
    if (!el) return;
    const k = el.dataset.change, f = el.dataset.field;
    if (k === "pref-val") { S.prefs[el.dataset.pref][f] = el.dataset.num ? +el.value : el.value; if (!S.prefs[el.dataset.pref].w) S.prefs[el.dataset.pref].w = 2; }
    if (k === "pref-list") { S.prefs.instructors[f] = el.value.split(/[;|]|,(?=\s*[A-Z]+,)/).map((x) => x.trim()).filter(Boolean); if (!S.prefs.instructors.w) S.prefs.instructors.w = 2; }
    if (k === "solver") S.solver[f] = el.checked;
    if (k === "got") {
      // you got this section (your pick or an alternative): it becomes your pick
      const p = mainPlan(); p.launch = p.launch || {}; const st = (p.launch.state = p.launch.state || {});
      const c = p.courses.find((x) => x.code === el.dataset.code);
      if (c) {
        if (!c.launchPick) c.launchPick = c.pick; // remember what you listed first
        if (!el.value) { delete st[c.code]; c.pick = c.launchPick; }
        else if (el.value === "__none") { st[c.code] = "failed"; c.pick = c.launchPick; }
        else { st[c.code] = "done"; c.pick = el.value; }
      }
    }
    if (k === "enl-reserve") S.settings.enlistReserve = Math.max(0, Math.min(10, +el.value || 0));
    if (k === "cat-q") ui.catQ = el.value;
    if (k === "cat-course") ui.catCourse = el.value;
    if (k === "cat-risk") ui.catRisk = el.value;
    if (k === "set") S.settings[f] = el.value;
    if (k === "busy") S.busy[+el.dataset.i][f] = el.value;
    if (k === "term-code") term().crsCode = el.value.trim();
    if (k === "units") S.settings.units[f] = el.value;
    if (k === "ed-meta") { ui.currEdit[f] = el.value; return render(); }
    if (k === "ed-term") { ui.currEdit.terms[+el.dataset.t].label = el.value; return; }
    if (k === "ed-cell") { ui.currEdit.terms[+el.dataset.t].rows[+el.dataset.r][f] = el.value; return f === "type" ? render() : renderSoon(); }
    if (k === "pe-buf") S.settings.peBuffer.minutes = Math.max(0, +el.value || 0);
    if (k === "inst") { S.instructors[+el.dataset.i][f] = el.value.trim(); if (f === "name" && el.value.trim() && !S.prefs.instructors.w) S.prefs.instructors.w = 2; }
    if (k === "curr-pick") S.curriculum.id = el.value;
    save(); render();
  });
  VIEW.addEventListener("input", (e) => {
    if (e.target.dataset.change === "cat-q") { clearTimeout(ui.qT); ui.qT = setTimeout(() => { ui.catQ = e.target.value; const pos = e.target.selectionStart; render(); const n = $('[data-change="cat-q"]'); n.focus(); n.setSelectionRange(pos, pos); }, 250); }
  });
  // hover preview
  VIEW.addEventListener("mouseover", (e) => {
    const el = e.target.closest("[data-hover]");
    if (!el) return;
    const code = el.dataset.code;
    const o = optByKey(code, el.dataset.hover);
    if (!o || (ui.ghost && ui.ghost.key === o.key)) return;
    ui.ghost = o; renderGridOnly();
  });
  VIEW.addEventListener("mouseout", (e) => {
    const el = e.target.closest("[data-hover]");
    if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
    if (ui.ghost) { ui.ghost = null; renderGridOnly(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { ui.sel = null; ui.win = null; ui.ghost = null; if (!$("#modal").hidden) $("#modal").click(); render(); } });
  $("#termSelect").addEventListener("change", async (e) => {
    if (e.target.value === "__new") {
      const label = prompt("Term name:", C.defaultTermId().label);
      if (!label) return render();
      const id = "T" + Date.now().toString(36);
      const p = C.newPlan("Plan A");
      const guess = (label.match(/(1st|2nd|first|second|mid)\D*(\d{4})/i) || []);
      const crsCode = guess[2] ? (/^mid/i.test(guess[1]) ? "1" + (+guess[2] - 1) + "4" : "1" + guess[2] + (/^(2nd|second)/i.test(guess[1]) ? "2" : "1")) : "";
      S.terms[id] = { id, label, crsCode: prompt("CRS term code (e.g. 120262 for 2nd Sem AY 2026–27):", crsCode) || crsCode, plans: [p], activePlan: p.id, courseMeta: {} };
      S.activeTerm = id;
    } else S.activeTerm = e.target.value;
    ui.sel = ui.win = ui.ghost = ui.gen = null;
    save(); await loadTerm(); render();
  });
  let fitT = null;
  addEventListener("resize", () => { clearTimeout(fitT); fitT = setTimeout(fitHours, 80); });
  addEventListener("hashchange", () => { ui.ghost = null; render(); window.scrollTo(0, 0); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

  await load();
  render();
  autoRescan();
  // jump the grid to the first class
  const g = $("#gridScroll");
  if (g) g.scrollTop = 0;
  window.__cutoff = { get S() { return S; }, get CAT() { return CAT; }, render, importFile, loadTerm, save, ui };
})();
