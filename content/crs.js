/* Cutoff — runs on two kinds of CRS page:
 *  • Regular Classes (/schedule/<term>/…): reads the class table, but only when <term> is the
 *    term you're planning, so 1st-sem pages never leak into a 2nd-sem plan.
 * On Regular Classes it also:
 * 3. Adds a small strip to each row: slot pressure, fit against your plan, "Add to plan".
 *  • Preenlistment class search: reads only which lab goes with which lecture.
 * It never clicks CRS's own enlist links.
 */
(async function () {
  "use strict";
  const C = window.Cutoff, Store = C.Store;
  if (window.__cutoffLoaded) return;
  window.__cutoffLoaded = true;

  let S = (await Store.get("state")) || C.defaultState();
  let busyWrite = 0;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]);
  const term = () => S.terms[S.activeTerm];
  const plan = () => term().plans.find((p) => p.id === term().activePlan) || term().plans[0];

  const PATH = location.pathname;

  const pageTerm = (PATH.match(/^\/schedule\/(\d{6})(\/|$)/) || [])[1] || null;
  const termLabelOnPage = () => {
    const sel = document.querySelector("select option[selected], select option:checked");
    return (sel && /Semester|Midyear/.test(sel.textContent) && sel.textContent.trim()) || "term " + pageTerm;
  };

  async function capture() {
    S = (await Store.get("state")) || S;
    if (!pageTerm) return;
    if (!term() || term().crsCode !== pageTerm) {
      const other = Object.values(S.terms).find((t) => t.crsCode === pageTerm);
      dockMsg(`This page is <b>${esc(termLabelOnPage())}</b>`, `Cutoff is planning ${esc(term() ? term().label : "another term")}, so nothing here was saved.`,
        other ? [["switch", "Plan " + other.label]] : []);
      return;
    }
    const rows = [];
    const secs = C.parseCRSDocument(document, { source: "crs", onRow: (sec, tr) => rows.push([sec, tr]) });
    secs.forEach((x) => (x.crsTerm = pageTerm));
    if (!secs.length) { dock(0); return; }
    const key = "catalog:" + S.activeTerm;
    const cat = (await Store.get(key)) || { sections: {} };
    let counts = { added: 0, updated: 0 };
    if (S.settings.autoCapture !== false) {
      counts = C.mergeSections(cat, secs);
      C.applyPairs(cat);
      const hist = (await Store.get("snap:" + S.activeTerm)) || {};
      C.recordSnapshots(hist, secs);
      busyWrite = Date.now();
      await Store.set(key, cat);
      await Store.set("snap:" + S.activeTerm, hist);
    }
    decorate(rows, cat);
    dock(secs.length, counts);
  }

  function pickedOptions(cat) {
    return plan().courses.map((c) => (c.pick ? C.optionsFor(cat.sections, c.code).find((o) => o.key === c.pick) : null)).filter(Boolean);
  }

  function decorate(rows, cat) {
    C.setWho(S.settings, S.curriculum && S.curriculum.id, S.curriculum && S.curriculum.custom && S.curriculum.custom.id === S.curriculum.id ? S.curriculum.custom : null);
    const picked = pickedOptions(cat);
    const busy = (S.busy || []).filter((b) => b.enabled !== false && b.hard);
    for (const [sec, tr] of rows) {
      let strip = tr.querySelector(".cutoff-strip");
      if (!strip) {
        strip = document.createElement("div");
        strip.className = "cutoff-strip";
        (tr.lastElementChild || tr).appendChild(strip);
      }
      const mySlots = C.slotsFor(sec);
      const r = C.risk(mySlots);
      const options = C.optionsFor(cat.sections, sec.course).filter((o) => o.sectionIds.includes(sec.id));
      const own = plan().courses.find((c) => C.normCode(c.code) === C.normCode(sec.course));
      const isPicked = own && options.some((o) => o.key === own.pick);
      // separately enlisted lecture + lab: each row is one part of the option
      const allOpts = C.optionsFor(cat.sections, sec.course);
      const split = !sec.parent && allOpts.length && allOpts[0].parts.length > 1 && !allOpts[0].parts.some((x) => x.parent);
      const comp = split ? C.componentOf(sec, true) : null;
      const compName = comp ? C.COMPONENT_NAME[comp] : "";
      const pickOpt = own && own.pick ? C.optionsFor(cat.sections, sec.course).find((o) => o.key === own.pick) : null;
      const otherComps = split ? allOpts[0].parts.map((x) => C.componentOf(x, true)).filter((k) => k !== comp).map((k) => C.COMPONENT_NAME[k]) : [];
      const others = picked.filter((o) => C.normCode(o.course) !== C.normCode(sec.course));
      const clashWith = others.filter((o) => C.meetingsOverlap(sec.meetings, o.meetings)).map((o) => o.course + " " + o.label);
      const pb = S.settings.peBuffer && +S.settings.peBuffer.minutes ? { minutes: +S.settings.peBuffer.minutes, hard: !!S.settings.peBuffer.hard } : null;
      const me = { course: sec.course, meetings: sec.meetings };
      const tight = pb && !clashWith.length ? others.map((o) => [o, C.bufferIssue(me, o, pb)]).filter((x) => x[1] != null) : [];
      const inst = S.instructors || [];
      const tag = C.instructorTag(sec, { prefer: inst.filter((x) => x.kind !== "avoid"), avoid: inst.filter((x) => x.kind === "avoid") });
      const busyHit = C.busyConflicts(sec.meetings, busy).map((b) => b.label);
      let fit;
      if (!sec.meetings.length) fit = `<span class="co-chip">TBA</span>`;
      else if (clashWith.length || busyHit.length) fit = `<span class="co-chip co-bad" title="${esc(clashWith.concat(busyHit).join(", "))}">clashes: ${esc(clashWith.concat(busyHit)[0])}${clashWith.length + busyHit.length > 1 ? " +" + (clashWith.length + busyHit.length - 1) : ""}</span>`;
      else if (tight.length) fit = `<span class="co-chip co-warn" title="PE needs ${pb.minutes} min travel time">${tight[0][1]} min from ${esc(tight[0][0].course)}</span>`;
      else fit = `<span class="co-chip co-ok">fits ${esc(plan().name)}</span>`;
      if (tag === "prefer") fit += `<span class="co-chip co-star">★ your pick</span>`;
      if (C.isPreferredPE({ course: sec.course, label: sec.name }, S.pe)) fit += `<span class="co-chip co-star">★ your PE</span>`;
      if (tag === "avoid") fit += `<span class="co-chip co-bad">on your avoid list</span>`;
      if (split) {
        // the lecture/lab you already chose for this course
        const chosen = (pickOpt ? pickOpt.parts.filter((x) => C.componentOf(x, true) !== comp) : own && own.half && cat.sections[own.half] && C.componentOf(cat.sections[own.half], true) !== comp ? [cat.sections[own.half]] : []);
        const hit = chosen.find((x) => C.meetingsOverlap(sec.meetings, x.meetings));
        const myPairs = (cat.sections[sec.id] || sec).pairs || [];
        const partner = myPairs.map((id) => cat.sections[id]).filter(Boolean);
        if (partner.length && chosen.length && !chosen.some((x) => myPairs.includes(x.id))) fit = `<span class="co-chip co-warn">goes with ${esc(partner.map((x) => x.name).join(" / "))}</span>`;
        else if (hit) fit = `<span class="co-chip co-bad">clashes with your ${esc(C.COMPONENT_NAME[C.componentOf(hit, true)])} ${esc(hit.name)}</span>`;
        else if (!options.length) fit = `<span class="co-chip co-bad">clashes with every ${esc(otherComps.join(" / "))}</span>`;
      }
      const sl = mySlots;
      const fill = sl ? (sl.demand == null ? sl.avail / Math.max(1, sl.total || 1) : Math.min(1, sl.avail / Math.max(1, sl.demand))) : 0;
      if (sl && sl.reservedN && !sl.mine && !sl.reserved) fit += `<span class="co-chip co-warn" title="${esc(C.restrictionText(sec))}">${sl.total} of ${sl.raw.total} open to you</span>`;
      if (sl && sl.mine && sl.reservedN == null && C.restrictionText(sec)) fit += `<span class="co-chip co-ok" title="${esc(C.restrictionText(sec))}">has slots for you</span>`;
      let btn;
      if (split) {
        const half = own && !own.pick && own.half === sec.id;
        if (isPicked) btn = `<button class="co-btn co-on" data-co="unpick">✓ ${esc(compName)} in ${esc(plan().name)}</button>`;
        else if (half) btn = `<button class="co-btn co-on" data-co="unpick">✓ ${esc(compName)} saved</button><span class="co-note">now pick a ${esc(otherComps.join(" + "))}</span>`;
        else btn = `<button class="co-btn" data-co="part">${pickOpt ? "Switch to this " : "+ Add "}${esc(compName)}</button>`;
      }
      else if (isPicked) btn = `<button class="co-btn co-on" data-co="unpick">✓ In ${esc(plan().name)}</button>`;
      else if (options.length === 1) btn = `<button class="co-btn" data-co="pick" data-key="${esc(options[0].key)}">+ Add to plan</button>`;
      else if (options.length > 1) btn = `<span class="co-note">pick one of its ${options.length} lab bundles</span>`;
      else btn = "";
      strip.innerHTML = `<span class="co-meter co-${r.level}" title="${esc(r.label)}"><i style="width:${Math.round(fill * 100)}%"></i></span><span class="co-risk co-${r.level}">${esc(r.level === "unknown" ? "no slot data" : r.label)}</span>${fit}${btn}`;
      strip.dataset.course = sec.course;
      strip.onclick = async (e) => {
        const b = e.target.closest("[data-co]");
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        S = (await Store.get("state")) || S;
        const p = plan();
        let clashNote = "";
        let c = p.courses.find((x) => C.normCode(x.code) === C.normCode(sec.course));
        if (b.dataset.co === "pick" || b.dataset.co === "part") {
          if (!c) { c = { code: sec.course, required: true, locked: null, excluded: [], pick: null }; p.courses.push(c); }
          if (b.dataset.co === "pick") c.pick = b.dataset.key;
          else {
            // keep the other part(s) you already chose, swap in this one
            const all = C.optionsFor(cat.sections, sec.course);
            const cur = c.pick ? all.find((o) => o.key === c.pick) : null;
            const keep = cur ? cur.parts.filter((x) => C.componentOf(x, true) !== comp).map((x) => x.id) : c.half && c.half !== sec.id ? [c.half] : [];
            const full = keep.length ? all.find((o) => o.sectionIds.includes(sec.id) && keep.every((id) => o.sectionIds.includes(id))) : null;
            if (full) { c.pick = full.key; delete c.half; }
            else { c.pick = null; c.half = sec.id; clashNote = keep.length ? "Clashes with your other part, so pick another" : ""; }
          }
          const tm = term(); tm.courseMeta = tm.courseMeta || {};
          if (!tm.courseMeta[sec.course]) {
            const used = Object.values(tm.courseMeta).map((m) => m.color);
            tm.courseMeta[sec.course] = { color: C.PALETTE.find((x) => !used.includes(x)) || C.PALETTE[0] };
          }
        } else if (c) { c.pick = null; delete c.half; }
        busyWrite = Date.now();
        await Store.set("state", S);
        const fresh = (await Store.get("catalog:" + S.activeTerm)) || cat;
        decorate(rows, fresh);
        flash(clashNote ? `${sec.fullName} saved. ${clashNote} ${otherComps.join(" + ")}` : b.dataset.co === "unpick" ? `Removed from ${p.name}` : c && c.half ? `${sec.fullName} saved, now pick its ${otherComps.join(" + ")}` : `${sec.fullName} added to ${p.name}`);
      };
    }
  }

  /* floating dock (shadow DOM so CRS styles can't touch it) */
  let shadow;
  function dock(n, counts) {
    if (!shadow) {
      const host = document.createElement("div");
      host.id = "cutoff-dock";
      document.documentElement.appendChild(host);
      shadow = host.attachShadow({ mode: "open" });
    }
    const p = plan();
    const units = 0;
    shadow.innerHTML = `<style>
      :host { all: initial; }
      .d { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 12px; font: 500 12.5px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; background: #fff; color: #1d1d1b; border: 1px solid #e8e7e3; border-radius: 14px; box-shadow: 0 10px 40px rgba(20,20,18,.14), 0 2px 6px rgba(20,20,18,.06); }
      .bar { width: 18px; height: 18px; border-radius: 5px; background: #f05a28; position: relative; flex: none; }
      .bar::after { content: ""; position: absolute; left: 4px; right: 4px; top: 10px; height: 2px; border-radius: 2px; background: #fff; }
      .s { display: flex; flex-direction: column; }
      .s small { color: #9b9a94; font-weight: 400; font-size: 11.5px; }
      button { all: unset; cursor: pointer; padding: 6px 12px; border-radius: 9px; background: #1d1d1b; color: #fff; font-weight: 500; font-size: 12px; }
      button:hover { opacity: .85; }
      .x { background: transparent; color: #9b9a94; padding: 6px 8px; }
      .x:hover { color: #1d1d1b; opacity: 1; }
      .msg { position: fixed; right: 16px; bottom: 78px; z-index: 2147483000; background: #1d1d1b; color: #fff; border-radius: 10px; padding: 8px 12px; font: 500 12.5px system-ui, sans-serif; display: none; max-width: 340px; box-shadow: 0 10px 30px rgba(0,0,0,.2); }
    </style>
    <div class="msg" id="msg"></div>
    <div class="d"><span class="bar"></span>
      <div class="s">${n ? `${n} class${n > 1 ? "es" : ""} read on this page` : "No class tables on this page"}<small>${counts && (counts.added || counts.updated) ? `${counts.added} new · ${counts.updated} updated · ` : ""}${esc(term().label)} · ${esc(p.name)}</small></div>
      <button id="open">Planner</button><button class="x" id="hide" title="Hide">×</button></div>`;
    shadow.getElementById("open").onclick = () => chrome.runtime.sendMessage({ type: "open-planner" });
    shadow.getElementById("hide").onclick = () => (shadow.host.style.display = "none");
    void units;
  }
  function ensureShadow() {
    if (!shadow) { dock(0); }
  }
  /** Dock with a custom message and optional buttons: [[id, label], …] */
  function dockMsg(title, sub, buttons) {
    dock(0);
    const sEl = shadow.querySelector(".s");
    sEl.innerHTML = `<span>${title}</span><small>${sub}</small>`;
    const open = shadow.getElementById("open");
    (buttons || []).forEach(([id, label]) => {
      const b = document.createElement("button");
      b.textContent = label; b.id = "b-" + id;
      open.parentNode.insertBefore(b, open);
      b.onclick = () => ACTIONS[id] && ACTIONS[id](b);
    });
  }
  const ACTIONS = {
    async switch() {
      const other = Object.values(S.terms).find((t) => t.crsCode === pageTerm);
      if (!other) return;
      S.activeTerm = other.id; busyWrite = Date.now(); await Store.set("state", S);
      capture();
    },
  };
  function flash(text) {
    const m = shadow && shadow.getElementById("msg");
    if (!m) return;
    m.textContent = text; m.style.display = "block";
    clearTimeout(flash.t); flash.t = setTimeout(() => (m.style.display = "none"), 2400);
  }

  // re-run when CRS changes its tables (sorting, ajax search)
  let t = null;
  const mo = new MutationObserver((muts) => {
    if (muts.every((m) => m.target.closest && (m.target.closest(".cutoff-strip") || m.target.id === "cutoff-dock"))) return;
    clearTimeout(t); t = setTimeout(capture, 600);
  });
  // CRS Preenlistment class search: learn which lab goes with which lecture (read-only).
  if (/^\/preenlistment\//.test(PATH)) {
    const learn = async () => {
      const found = C.parsePairs(document);
      if (!found.length) return;
      S = (await Store.get("state")) || S;
      const key = "catalog:" + S.activeTerm;
      const cat = (await Store.get(key)) || { sections: {} };
      const before = JSON.stringify(cat.pairs || {});
      C.applyPairs(cat, found);
      if (JSON.stringify(cat.pairs) === before) return;
      await Store.set(key, cat);
      const courses = [...new Set(found.filter((x) => x.lab).map((x) => x.name.replace(/\s+\S+$/, "")))];
      dockMsg("Lab pairings saved", `${esc(courses.join(", "))}: each lab now goes with its own lecture.`, []);
    };
    learn();
    // results load without a full page change
    new MutationObserver(() => { clearTimeout(window.__cutoffPairT); window.__cutoffPairT = setTimeout(learn, 600); }).observe(document.body, { childList: true, subtree: true });
    return;
  }
  Store.onChange(async (keys) => {
    if (Date.now() - busyWrite < 800) return;
    if (keys.includes("state")) { S = (await Store.get("state")) || S; capture(); }
  });
  if (!pageTerm) return;
  await capture();
  const target = document.getElementById("rightcolumn") || document.body;
  mo.observe(target, { childList: true, subtree: true });
})();
