/* Cutoff — shared core.
 * Plain script (no modules) so the same file runs in the planner page,
 * the CRS content script, and Node tests. Exposes globalThis.Cutoff.
 * Pure functions only: no DOM writes, no storage, no network.
 */
(function (root) {
  "use strict";

  const C = {};
  C.VERSION = "1.0.6";

  /* ───────────── time & days ───────────── */
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  C.DAYS = DAYS;
  const DAY_TOKENS = [
    ["Th", "Thu"], ["Tu", "Tue"], ["Sa", "Sat"], ["Su", "Sun"],
    ["M", "Mon"], ["T", "Tue"], ["W", "Wed"], ["H", "Thu"], ["R", "Thu"], ["F", "Fri"], ["S", "Sat"],
  ];

  C.toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + (m || 0); };
  C.fromMin = (min) => String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
  C.fmtTime = (hhmm, h24) => {
    const [h, m] = hhmm.split(":").map(Number);
    if (h24) return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
    const hh = h % 12 === 0 ? 12 : h % 12;
    return hh + (m ? ":" + String(m).padStart(2, "0") : "") + (h < 12 ? "a" : "p");
  };
  C.fmtRange = (a, b, h24) => C.fmtTime(a, h24) + "–" + C.fmtTime(b, h24);
  C.DAY_SHORT = { Mon: "M", Tue: "T", Wed: "W", Thu: "Th", Fri: "F", Sat: "S", Sun: "Su" };
  /** Sort key for a class's meetings: first day, then start time. */
  C.dayOrder = (ms) => { const m = (ms || [])[0]; if (!m) return 1e5; return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(m.days[0]) * 1440 + C.toMin(m.start); };

  /** "TTh" → ["Tue","Thu"]; returns null if the string isn't purely day letters. */
  C.parseDays = function (s) {
    const out = [];
    let i = 0;
    while (i < s.length) {
      let hit = null;
      for (const [tok, day] of DAY_TOKENS) {
        if (s.startsWith(tok, i)) { hit = [tok, day]; break; }
      }
      if (!hit) return null;
      if (!out.includes(hit[1])) out.push(hit[1]);
      i += hit[0].length;
    }
    return out.length ? out : null;
  };

  C.dayAbbrev = (days) => days.map((d) => ({ Mon: "M", Tue: "T", Wed: "W", Thu: "Th", Fri: "F", Sat: "S", Sun: "Su" })[d]).join("");

  /** Resolve "8:30-10AM", "11:30-1PM", "10AM-12PM" style ranges into 24h minutes. */
  function resolveRange(h1, m1, ap1, h2, m2, ap2) {
    const to24 = (h, ap) => (ap === "AM" ? (h === 12 ? 0 : h) : ap === "PM" ? (h === 12 ? 12 : h + 12) : h);
    let end = to24(h2, ap2) * 60 + m2;
    let start;
    if (ap1) start = to24(h1, ap1) * 60 + m1;
    else {
      // Start shares the end's meridiem unless that would put it after the end.
      const same = to24(h1, ap2) * 60 + m1;
      start = same < end ? same : to24(h1, ap2 === "PM" ? "AM" : "PM") * 60 + m1;
      if (start >= end && h1 === 12) start = 12 * 60 + m1;
    }
    return [start, end];
  }

  const MEETING_RE = /^([MTWHFSRUuha]+)\s+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*-\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b\s*(.*)$/i;

  /** Parse one CRS schedule line, possibly with several meetings joined by ";". */
  C.parseMeetings = function (str) {
    if (!str) return [];
    const parts = String(str).split(/;|\n/).map((p) => p.trim()).filter(Boolean);
    const out = [];
    for (const p of parts) {
      const m = p.match(MEETING_RE);
      if (!m) continue;
      const days = C.parseDays(m[1]);
      if (!days) continue;
      const [s, e] = resolveRange(+m[2], +(m[3] || 0), (m[4] || "").toUpperCase(), +m[5], +(m[6] || 0), m[7].toUpperCase());
      if (!(e > s)) continue;
      const rest = (m[8] || "").trim();
      const km = rest.match(/^(lec|lab|disc|rec|sem|PE|fld|studio|tut|lec\/lab)\b\s*(.*)$/i);
      out.push({
        days,
        start: C.fromMin(s),
        end: C.fromMin(e),
        kind: km ? km[1].toLowerCase() : "",
        room: (km ? km[2] : rest).trim() || "",
      });
    }
    return out;
  };

  /* ───────────── names, slots, risk ───────────── */

  /** "CS 11 THD/MUV1" → {course:"CS 11", name:"THD/MUV1", parent:"THD"} */
  C.splitClassName = function (full) {
    const s = String(full || "").replace(/\s+/g, " ").trim();
    const m = s.match(/^(.+?\s\d+(?:\.\d+)?[A-Za-z]?)\s+(.+)$/);
    if (!m) return { course: s, name: "", parent: null };
    const name = m[2];
    const slash = name.indexOf("/");
    return { course: m[1], name, parent: slash > 0 ? name.slice(0, slash) : null };
  };

  C.normCode = (code) => String(code || "").replace(/\s+/g, " ").trim().toUpperCase();
  C.codeKey = (code) => String(code || "").replace(/\s+/g, "").toUpperCase();
  /** Is this course on the UP GE list? (list lives in presets) */
  C.isGE = (code) => !!(C.GE_COURSES && Object.keys(C.GE_COURSES).some((g) => C.codeKey(g) === C.codeKey(code)));

  /** "20 / 20 / 192" or "25/25" (+ optional separate demand) → {avail,total,demand} */
  C.parseSlots = function (str, demandStr) {
    const nums = String(str || "").match(/\d+/g);
    if (!nums || nums.length < 2) return null;
    const out = { avail: +nums[0], total: +nums[1], demand: nums.length > 2 ? +nums[2] : null };
    if (out.demand == null && demandStr != null) {
      const d = String(demandStr).match(/\d+/);
      if (d) out.demand = +d[0];
    }
    return out;
  };

  /**
   * Risk = how many people want each open slot.
   * Returns {level, ratio, label}. level: open | tight | risky | full | unknown
   */
  C.risk = function (slots) {
    if (!slots) return { level: "unknown", ratio: null, label: "No slot data" };
    const { avail, total, demand } = slots;
    if (slots.reserved) return { level: "full", ratio: Infinity, label: "Reserved for " + (slots.others || []).join(", "), reserved: true };
    if (avail <= 0) return { level: "full", ratio: Infinity, label: "Full" };
    if (slots.reservedN && !slots.mine && demand != null) {
      const ratio = demand / avail;
      const level = ratio <= 1 ? "open" : ratio <= 3 ? "tight" : "risky";
      return { level, ratio, label: `${demand} want ${avail} open slot${avail === 1 ? "" : "s"} (${ratio.toFixed(1)}×) · rest reserved` };
    }
    if (demand == null) {
      const lvl = total < 20 ? "tight" : "open";
      return { level: lvl, ratio: null, label: `${avail}/${total} open` };
    }
    const ratio = demand / avail;
    const level = ratio <= 1 ? "open" : ratio <= 3 ? "tight" : "risky";
    return { level, ratio, label: `${demand} want ${avail} slot${avail === 1 ? "" : "s"} (${ratio.toFixed(1)}×)` };
  };
  C.RISK_RANK = { open: 0, unknown: 1, tight: 2, risky: 3, full: 4 };

  /* ───────────── CRS document parsing ───────────── */

  /** innerText-ish for DOMParser documents (no layout): <br> and block ends → newline. */
  function cellLines(td) {
    if (!td) return [];
    let out = "";
    (function walk(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) out += c.nodeValue;
        else if (c.nodeType === 1) {
          const tag = c.tagName.toLowerCase();
          if (tag === "br") out += "\n";
          else if (tag === "script" || tag === "style") continue;
          else {
            const block = /^(div|p|li|tr|table)$/.test(tag);
            if (block) out += "\n";
            walk(c);
            if (block) out += "\n";
          }
        }
      }
    })(td);
    return out.replace(/ /g, " ").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  }
  C._cellLines = cellLines;

  function headerMap(table) {
    const head = table.querySelector("thead tr") || table.querySelector("tr");
    if (!head) return null;
    const cells = [...head.children];
    const map = {};
    cells.forEach((th, i) => {
      const t = cellLines(th).join(" ").toLowerCase();
      if (/class\s*code/.test(t)) map.code = i;
      else if (/^class\b|class \/|class\s*\/\s*remarks|^class$/.test(t) && map.cls == null) map.cls = i;
      else if (/credit/.test(t)) map.credits = i;
      else if (/schedule/.test(t)) map.sched = i;
      else if (/restriction/.test(t)) map.restr = i;
      else if (/conflict/.test(t)) map.conf = i;
      else if (/slots/.test(t)) map.slots = i;
      else if (/demand/.test(t) && map.slots !== i) map.demand = i;
      else if (/enlisting unit|block/.test(t)) map.unit = i;
      else if (/remarks/.test(t)) map.remarks = i;
      else if (/action/.test(t)) map.action = i;
    });
    if (map.code == null || map.sched == null) return null;
    if (map.cls == null) map.cls = map.code + 1;
    return map;
  }

  function looksLikeInstructor(line) {
    return /^(CONCEALED|TBA)$/i.test(line) || /^[A-ZÑÉ.'\- ]+,\s*[A-ZÑÉ.'\- ]+$/.test(line);
  }

  /**
   * Parse any CRS page that lists classes in a table with a "Class Code" and
   * "Schedule" header (preenlistment search, registration search, schedule of classes).
   * Reads ONLY those tables: never the header with the student's name or number.
   */
  /**
   * "Enlisting Unit : Block" cell → {unit, block, blockNote}.
   * "MATH" → open unit pool; "MATH: A1 For new first year BS Math students" → slots held for freshman block A1.
   */
  C.parseUnitCell = function (txt) {
    txt = String(txt || "").replace(/\s+/g, " ").trim();
    const m = txt.match(/^([A-Za-z][\w&.\-]*(?: [A-Za-z][\w&.\-]*)?)\s*:\s*([A-Za-z0-9][\w.\-]*)\s*(.*)$/);
    if (m) return { unit: m[1], block: m[2], blockNote: m[3] || "" };
    return { unit: txt.split(" ")[0] || "" };
  };

  C.parseCRSDocument = function (doc, opts) {
    opts = opts || {};
    const found = [];
    const tables = doc.querySelectorAll("table");
    for (const table of tables) {
      const map = headerMap(table);
      if (!map) continue;
      const bodyRows = table.querySelectorAll("tbody > tr");
      let last = null;
      for (const tr of bodyRows) {
        const tds = [...tr.children].filter((c) => c.tagName && c.tagName.toLowerCase() === "td");
        if (!tds.length) continue;
        const codeLines = cellLines(tds[map.code]);
        const code = codeLines[0] && codeLines[0].match(/^\d{4,6}$/) ? codeLines[0] : null;
        if (!code) {
          // continuation row (rowspan layouts): add block slot counts to previous class
          if (last) {
            const cells = tds.map((td) => cellLines(td).join(" "));
            const k = cells.findIndex((x) => /^\d+\s*\/\s*\d+$/.test(x));
            if (k >= 0 && last.slots) {
              const sm = cells[k].match(/(\d+)\s*\/\s*(\d+)/);
              last.slots.avail += +sm[1];
              last.slots.total += +sm[2];
              const dm = (cells[k + 1] || "").match(/^\d+$/);
              if (dm && last.slots.demand != null) last.slots.demand += +dm[0];
              // each enlisting unit (or freshman block) has its own slots, "For:" restriction and sometimes its own demand
              (last.pools = last.pools || []).push(Object.assign(C.parseUnitCell(cells[k - 1] || ""), {
                avail: +sm[1], total: +sm[2],
                demand: dm ? +dm[0] : null,
                restr: cells.slice(k + 1).filter((x) => !/^\d+$/.test(x)).join(" "),
              }));
            }
          }
          continue;
        }
        const clsTd = tds[map.cls];
        const strong = clsTd && clsTd.querySelector("strong, b");
        const clsLines = cellLines(clsTd);
        const fullName = (strong ? strong.textContent : clsLines[0] || "").replace(/\s+/g, " ").trim();
        const split = C.splitClassName(fullName);
        const title = clsLines.find((l) => l !== fullName) || "";
        const schedLines = cellLines(tds[map.sched]);
        const meetingLines = [];
        let mode = "", instructor = "";
        for (const l of schedLines) {
          if (C.parseMeetings(l).length || /^TBA\b/i.test(l) && !meetingLines.length) meetingLines.push(l);
          else if (/^(F2F|BM\d|ONL|Remote|Blended|Online)/i.test(l) || /:\s*(fully|with)/i.test(l)) mode = mode ? mode + " " + l : l;
          else if (looksLikeInstructor(l)) instructor = instructor ? instructor + "; " + l : l;
          else if (!instructor && meetingLines.length && /^[A-Za-z]/.test(l) && l.length < 40 && !mode) {
            // room continuation like "Rm" wrapped onto next line
            meetingLines[meetingLines.length - 1] += " " + l;
          }
        }
        const meetings = C.parseMeetings(meetingLines.join(";"));
        const credRaw = map.credits != null ? cellLines(tds[map.credits]).join(" ") : "";
        const credM = credRaw.match(/(\()?\s*(\d+(?:\.\d+)?)/);
        const slotsTxt = map.slots != null ? cellLines(tds[map.slots]).join(" ") : "";
        const demandTxt = map.demand != null ? cellLines(tds[map.demand]).join(" ") : null;
        // dissolved / cancelled classes: skip entirely (their block rows too)
        if (/DISSOLVED|CANCELL?ED|CLOSED BY/i.test(slotsTxt + " " + cellLines(tr).slice(-6).join(" ")) && !C.parseSlots(slotsTxt)) { last = null; continue; }
        const slots = C.parseSlots(slotsTxt, demandTxt);
        const action = map.action != null ? tds[map.action] : tr;
        const link = action && action.querySelector("a[href]");
        const conflictsAttr = link && link.getAttribute("data-conflicts");
        const confCell = map.conf != null ? cellLines(tds[map.conf]).join(", ") : "";
        const sec = {
          id: code,
          classCode: code,
          course: split.course,
          name: split.name,
          parent: split.parent,
          fullName,
          title,
          credits: credM ? +credM[2] : null,
          nonCredit: !!(credM && credM[1]),
          meetings,
          tba: !meetings.length,
          instructor,
          mode,
          restrictions: map.restr != null ? cellLines(tds[map.restr]).join(" ") : "",
          remarks: map.remarks != null ? cellLines(tds[map.remarks]).join(" ") : "",
          slots,
          crsConflicts: (conflictsAttr != null ? conflictsAttr : confCell) || "",
          pools: slots ? [Object.assign(C.parseUnitCell(map.unit != null ? cellLines(tds[map.unit]).join(" ") : ""), { avail: slots.avail, total: slots.total, demand: slots.demand, restr: map.restr != null ? cellLines(tds[map.restr]).join(" ") : "" })] : [],
          prereq: "", coreq: "",
          crsLink: link ? link.href || link.getAttribute("href") : "",
          seenAt: opts.now || Date.now(),
          source: opts.source || "crs",
        };
        C.readRemarks(sec);
        found.push(sec);
        last = sec;
        if (opts.onRow) opts.onRow(sec, tr);
      }
    }
    return found;
  };

  /**
   * Fallback: text copied from a CRS results page (row order preserved).
   * Looks for "<5-digit code> <Course Section> <credits>" and nearby schedule/slot text.
   */
  C.parseCRSText = function (text, opts) {
    opts = opts || {};
    const lines = String(text).replace(/ /g, " ").split(/\r?\n/).map((l) => l.replace(/ +/g, " ").trim()).filter(Boolean);
    const joined = lines.join("\n");
    const starts = [];
    const re = /(?:^|\n|\t| )(\d{5})[\t \n]+([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*)? \d+(?:\.\d+)?[A-Za-z]? [^\n\t]+?)(?=[\t \n]+\(?\d+\.\d\)?|\n)/g;
    let m;
    while ((m = re.exec(joined))) starts.push({ idx: m.index, code: m[1], name: m[2].trim() });
    const out = [];
    starts.forEach((s, i) => {
      const chunk = joined.slice(s.idx, i + 1 < starts.length ? starts[i + 1].idx : undefined);
      const split = C.splitClassName(s.name);
      const meetings = [];
      chunk.split(/\n|\t/).forEach((l) => C.parseMeetings(l.trim()).forEach((x) => meetings.push(x)));
      const cred = chunk.match(/\s\(?(\d+\.\d)\)?/);
      const sl = chunk.match(/(\d+)\s*\/\s*(\d+)(?:\s*\/\s*(\d+))?/);
      const instr = chunk.split("\n").map((l) => l.trim()).find(looksLikeInstructor) || "";
      out.push({
        id: s.code, classCode: s.code, course: split.course, name: split.name, parent: split.parent,
        fullName: s.name, title: "", credits: cred ? +cred[1] : null, nonCredit: !!(cred && /\(/.test(cred[0])),
        meetings, tba: !meetings.length, instructor: instr, mode: "", restrictions: "", remarks: "",
        slots: sl ? { avail: +sl[1], total: +sl[2], demand: sl[3] ? +sl[3] : null } : null,
        crsConflicts: "", crsLink: "", seenAt: opts.now || Date.now(), source: "paste",
      });
    });
    return out;
  };

  /**
   * Make fetched CRS HTML inert before DOMParser: CRS pages carry onclick/onchange
   * attributes and scripts, and Chrome reports each one as a CSP violation inside
   * the extension page (they never run, but they fill the Errors list).
   */
  C.inertHTML = (html) => String(html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<(link|iframe|object|embed)\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "$1=$2#$2");

  /** Pull "Prerequisite: Math 21" / "Corequisite: …" out of a section's remarks. */
  C.readRemarks = function (sec) {
    const txt = [sec.remarks, sec.title].join(" ");
    const pre = txt.match(/Pre-?requisites?\s*:\s*([^;|\n]+?)(?=\s*(?:Co-?requisites?|\(|$|;))/i);
    const co = txt.match(/Co-?requisites?\s*:\s*([^;|\n(]+)/i);
    if (pre) sec.prereq = pre[1].trim();
    if (co) sec.coreq = co[1].trim();
    return sec;
  };
  /** "For: BS CS(25 slots), BS CE(10 slots)" → [{program:"BS CS", slots:25}, …] */
  C.parseRestrictions = function (txt) {
    return C.parseFor(txt).filter((t) => t.slots != null).map((t) => ({ program: t.name, slots: t.slots }));
  };
  /**
   * "For: BS EM(5 slots), BS (Stat)(6 slots)" → [{name:"BS EM", slots:5}, {name:"BS (Stat)", slots:6}]
   * "For: MBBP" → [{name:"MBBP", slots:null}]  (the whole pool is theirs)
   */
  /** "Barred: B LIS" → names a class is closed to (everyone else may take it). */
  C.parseBarred = function (txt) {
    const m = String(txt || "").match(/Barred\s*:\s*(.+?)(?=\bFor\s*:|$)/i);
    return m ? m[1].split(",").map((x) => x.replace(/\(\d+\s*slots?\)/i, "").trim()).filter(Boolean) : [];
  };
  C.parseFor = function (txt) {
    const m = String(txt || "").replace(/Barred\s*:\s*.+?(?=\bFor\s*:|$)/i, "").match(/For\s*:\s*(.+)$/i);
    if (!m) return [];
    const toks = [];
    let depth = 0, cur = "";
    for (const ch of m[1]) {
      if (ch === "(") depth++;
      if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "," && !depth) { toks.push(cur); cur = ""; } else cur += ch;
    }
    toks.push(cur);
    return toks.map((t) => t.trim()).filter(Boolean).map((t) => {
      const sm = t.match(/^(.*?)\s*\((\d+)\s*slots?\)\s*$/i);
      return sm ? { name: sm[1].trim(), slots: +sm[2] } : { name: t, slots: null };
    });
  };
  C.programKey = (p) => String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

  /** Who is planning: their program ("BS CS") and any college/unit codes ("COE"). Set by the planner and content script. */
  C.who = { program: "", units: [] };
  /** CRS names a built-in curriculum implies ({program, units}), used until the student sets their own. */
  C.crsDefaults = (curriculumId, curr) => ((curr && curr.crs) || ((C.PRESETS || {})[curriculumId] || {}).crs || { program: "", units: "" });
  C.setWho = function (settings, curriculumId, curr) {
    settings = settings || {};
    const d = C.crsDefaults(curriculumId, curr);
    const program = settings.program || d.program || "";
    const units = String(settings.homeUnits || d.units || "");
    C.who = { program, units: units.split(/[,;]/).map((x) => x.trim()).filter(Boolean) };
  };
  C.isMe = function (name) {
    const k = C.programKey(name);
    if (!k) return false;
    return k === C.programKey(C.who.program) || (C.who.units || []).some((u) => C.programKey(u) === k);
  };
  C.poolsOf = (s) => (s.pools && s.pools.length ? s.pools : s.slots ? [{ unit: "", avail: s.slots.avail, total: s.slots.total, restr: s.restrictions || "" }] : []);
  /**
   * The slots this student can actually use, pool by pool:
   *  - no "For:" → open to all
   *  - "For:" naming your program/unit → all of that pool
   *  - "For: X(n slots)" → only total − n is open to others
   *  - "For: X" with no count (another unit's pool, e.g. MBBP) → none
   */
  C.slotsFor = function (s) {
    if (!s || !s.slots) return null;
    let avail = 0, total = 0, reservedN = 0, mine = false, myDemand = 0;
    const others = [];
    const pools = C.poolsOf(s);
    // some classes list demand per pool (block pools), others one demand for the whole class
    const perPool = pools.length > 1 && pools.every((p) => p.demand != null);
    for (const p of pools) {
      // freshman block pools: held for that block's students (Cutoff plans regular batch runs)
      if (p.block) { others.push("block " + p.block); reservedN += p.total; continue; }
      if (perPool) myDemand += p.demand;
      const barred = C.parseBarred(p.restr);
      if (barred.some((b) => C.isMe(b))) { others.push("not " + barred.join(", ")); reservedN += p.total; continue; }
      const toks = C.parseFor(p.restr);
      if (!toks.length) { avail += p.avail; total += p.total; continue; }
      if (toks.some((t) => C.isMe(t.name))) { mine = true; avail += p.avail; total += p.total; continue; }
      toks.forEach((t) => others.push(t.name));
      if (toks.some((t) => t.slots == null)) { reservedN += p.total; continue; }
      const res = toks.reduce((a, t) => a + t.slots, 0);
      const open = Math.max(0, p.total - res);
      reservedN += Math.min(p.total, res);
      avail += Math.min(p.avail, open);
      total += open;
    }
    const out = { avail, total, demand: perPool ? myDemand : s.slots.demand, raw: s.slots, mine };
    if (reservedN) { out.reservedN = reservedN; out.others = [...new Set(others)]; }
    if (total === 0 && reservedN) out.reserved = true;
    return out;
  };
  /** Short text of every unit's restriction, e.g. "MATH: For: BS EM(5 slots) · MBBP: For: MBBP" */
  C.restrictionText = (s) => {
    const ps = C.poolsOf(s).map((p) => (p.block ? Object.assign({}, p, { restr: ("Block " + p.block + (p.blockNote ? " (" + p.blockNote + ")" : "") + " " + (p.restr || "")).trim() }) : p)).filter((p) => p.restr);
    return ps.length > 1 || (ps[0] && ps[0].unit && C.poolsOf(s).length > 1) ? ps.map((p) => (p.unit ? p.unit + ": " : "") + p.restr).join(" · ") : (ps[0] ? ps[0].restr : "");
  };

  /* ───────────── catalog merge & snapshots ───────────── */

  /** Merge freshly parsed sections into a catalog {sections:{id:sec}}. Returns counts. */
  C.mergeSections = function (catalog, incoming) {
    catalog.sections = catalog.sections || {};
    let added = 0, updated = 0;
    for (const s of incoming) {
      const prev = catalog.sections[s.id];
      if (prev) {
        // keep fields the new source lacks (e.g. paste has no title)
        const merged = Object.assign({}, prev, s);
        for (const k of ["title", "instructor", "mode", "crsLink", "restrictions"]) if (!s[k] && prev[k]) merged[k] = prev[k];
        if (!s.slots && prev.slots) merged.slots = prev.slots;
        catalog.sections[s.id] = merged;
        updated++;
      } else {
        catalog.sections[s.id] = s;
        added++;
      }
    }
    catalog.updatedAt = Date.now();
    return { added, updated };
  };

  /** Append slot readings to history {id:[[t,avail,total,demand],...]} (dedup unchanged within 10 min). */
  C.recordSnapshots = function (hist, sections, now) {
    now = now || Date.now();
    for (const s of sections) {
      if (!s.slots) continue;
      const arr = (hist[s.id] = hist[s.id] || []);
      const lastRow = arr[arr.length - 1];
      const row = [now, s.slots.avail, s.slots.total, s.slots.demand];
      if (lastRow && lastRow[1] === row[1] && lastRow[2] === row[2] && lastRow[3] === row[3] && now - lastRow[0] < 10 * 60e3) continue;
      arr.push(row);
      if (arr.length > 400) arr.splice(0, arr.length - 400);
    }
    return hist;
  };

  /* ───────────── options (what you actually enlist) ───────────── */

  /**
   * Build enlistable options for one course from its sections.
   *  - "CS 11 THD/MUV1" bundles pull in their parent lecture "CS 11 THD".
   *  - Unlinked lec + lab sections (old Block & Tackle data) are crossed.
   *  - Otherwise each section is an option.
   * Option: {key, course, sectionIds, meetings, units, label, slots, instructor, tba}
   */
  C.optionsFor = function (sections, courseCode) {
    const code = C.normCode(courseCode);
    const mine = Object.values(sections).filter((s) => C.normCode(s.course) === code);
    const byName = {};
    mine.forEach((s) => (byName[s.name] = s));
    const bundles = mine.filter((s) => s.parent);
    const make = (parts, key) => {
      const meetings = [];
      parts.forEach((p) => p.meetings.forEach((m) => meetings.push(Object.assign({ sectionId: p.id }, m))));
      const primary = parts[parts.length - 1];
      const slotsList = parts.map((p) => C.slotsFor(p)).filter(Boolean);
      // the binding constraint is the tightest part
      let slots = null;
      slotsList.forEach((sl) => {
        if (!slots || C.RISK_RANK[C.risk(sl).level] > C.RISK_RANK[C.risk(slots).level]) slots = sl;
      });
      return {
        key: key || primary.id,
        course: primary.course,
        sectionIds: parts.map((p) => p.id),
        meetings,
        units: parts.reduce((a, p) => a + (p.nonCredit ? 0 : +p.credits || 0), 0),
        rawUnits: parts.reduce((a, p) => a + (+p.credits || 0), 0),
        label: parts.length > 1 && !primary.parent ? parts.map((p) => p.name).join(" + ") : primary.name,
        fullName: primary.fullName,
        classCodes: parts.map((p) => p.classCode).filter(Boolean),
        slots,
        instructor: [...new Set(parts.map((p) => p.instructor).filter(Boolean))].join(" / "),
        tba: parts.some((p) => p.tba),
        parts,
      };
    };
    if (bundles.length) {
      return bundles.map((b) => {
        const parent = byName[b.parent];
        return make(parent ? [parent, b] : [b], b.id);
      });
    }
    // Separately enlisted lecture and lab (e.g. CS 12 MEG + CS 12 FVW1): one of each.
    const anyCredit = mine.some((s) => +s.credits > 0);
    const groups = {};
    mine.forEach((s) => (groups[C.componentOf(s, anyCredit)] = groups[C.componentOf(s, anyCredit)] || []).push(s));
    const comps = C.COMPONENTS.filter((k) => groups[k]);
    if (comps.length > 1) {
      let combos = [[]];
      comps.forEach((k) => { combos = combos.flatMap((pre) => groups[k].map((s) => pre.concat([s]))); });
      // CRS Preenlistment ties each lab to one lecture (CS 12 FVW1 → MEG); when known, keep only those
      const known = mine.some((x) => x.pairs && x.pairs.length);
      if (known) combos = combos.filter((parts) => parts.every((x) => !x.pairs || !x.pairs.length || parts.some((y) => y !== x && x.pairs.includes(y.id))));
      // a lab that meets during its own lecture can't be taken with it
      combos = combos.filter((parts) => parts.every((x, i) => parts.slice(i + 1).every((y) => !C.meetingsOverlap(x.meetings, y.meetings))));
      return combos.map((parts) => Object.assign(make(parts, parts.map((p) => p.id).join("+")), { unpaired: !known }));
    }
    return mine.map((s) => make([s], s.id));
  };

  C.COMPONENTS = ["lec", "lab", "disc"];

  /**
   * CRS Preenlistment's class search lists a lab and its lecture as ONE row
   * ("54590 / 54589 · CS 12 FVW1 / CS 12 MEG"). Read those rows → [{id, with:[ids]}].
   * Only the class table is read (never the page header with your name).
   */
  C.parsePairs = function (doc) {
    const out = [];
    for (const table of doc.querySelectorAll("table")) {
      const map = headerMap(table);
      if (!map) continue;
      for (const tr of table.querySelectorAll("tbody > tr")) {
        const tds = [...tr.children].filter((c) => c.tagName && c.tagName.toLowerCase() === "td");
        if (!tds.length) continue;
        const codes = (cellLines(tds[map.code]).join(" ").match(/\b\d{5}\b/g) || []);
        if (codes.length < 2) continue;
        const clsTd = tds[map.cls];
        // freshman block rows ("B A1": Eng 13 + Math 108 + Math 22) bundle different courses: not lab pairs
        if (clsTd && (clsTd.querySelector("span.B") || /^B\s+\S+/.test(cellLines(clsTd)[0] || ""))) continue;
        const names = [...(clsTd || { querySelectorAll: () => [] }).querySelectorAll("strong, b")].map((x) => x.textContent.replace(/\s+/g, " ").trim());
        if (new Set(names.map((n) => C.splitClassName(n).course)).size > 1) continue;
        // schedule cell: one block per class (meetings, then instructor/mode lines)
        const groups = [];
        let prevMeeting = false;
        for (const l of cellLines(tds[map.sched])) {
          const isM = C.parseMeetings(l).length > 0 || /^TBA\b/i.test(l);
          if (isM && (!prevMeeting || !groups.length)) groups.push([]);
          if (isM && groups.length) groups[groups.length - 1].push(l);
          prevMeeting = isM;
        }
        const parts = codes.map((id, i) => {
          const meetings = C.parseMeetings((groups[i] || []).join(";"));
          return { id, name: names[i] || "", meetings };
        });
        parts.forEach((x) => out.push({ id: x.id, name: x.name, with: parts.filter((y) => y !== x).map((y) => y.id), lab: C.componentOf(x) === "lab" }));
      }
    }
    return out;
  };
  /** Store pairings in a catalog (CAT.pairs) and copy them onto its sections. Returns how many labs got pairs. */
  C.applyPairs = function (cat, found) {
    cat.pairs = cat.pairs || {};
    (found || []).filter((x) => x.lab).forEach((x) => {
      const cur = new Set(cat.pairs[x.id] || []);
      x.with.forEach((w) => cur.add(w));
      cat.pairs[x.id] = [...cur];
    });
    let n = 0;
    for (const [id, w] of Object.entries(cat.pairs)) {
      const sec = cat.sections && cat.sections[id];
      if (sec) { sec.pairs = w; n++; }
    }
    return n;
  };
  /** Courses whose labs are enlisted separately but whose lab ↔ lecture pairs aren't known yet. */
  C.needsPairing = (sections, code) => C.optionsFor(sections, code).some((o) => o.unpaired);
  /** lec / lab / disc for a separately-enlisted part. Uses meeting kinds; a 0-unit TBA class beside credited ones is a lab. */
  C.componentOf = function (s, anyCredit) {
    if (s.component) return s.component;
    const kinds = (s.meetings || []).map((m) => m.kind);
    if (kinds.length && kinds.every((k) => k === "lab")) return "lab";
    if (kinds.length && kinds.every((k) => k === "disc" || k === "rec")) return "disc";
    if (!kinds.length && anyCredit && +s.credits === 0) return "lab";
    return "lec";
  };
  C.COMPONENT_NAME = { lec: "lecture", lab: "lab", disc: "discussion" };

  C.courseCodes = function (sections) {
    return [...new Set(Object.values(sections).map((s) => s.course))].sort(C.compareCodes);
  };
  C.compareCodes = (a, b) => {
    const pa = String(a).match(/^(.*?)(\d+)(.*)$/), pb = String(b).match(/^(.*?)(\d+)(.*)$/);
    if (pa && pb && pa[1].toLowerCase() === pb[1].toLowerCase()) return +pa[2] - +pb[2] || pa[3].localeCompare(pb[3]);
    return String(a).localeCompare(String(b));
  };

  /* ───────────── conflicts ───────────── */

  C.meetingsOverlap = function (a, b) {
    for (const ma of a) for (const mb of b) {
      if (!ma.days.some((d) => mb.days.includes(d))) continue;
      if (C.toMin(ma.start) < C.toMin(mb.end) && C.toMin(mb.start) < C.toMin(ma.end)) return true;
    }
    return false;
  };

  /** Busy blocks: [{label, days, start, end, hard}] */
  C.busyConflicts = function (meetings, busy) {
    return (busy || []).filter((b) => b.enabled !== false && C.meetingsOverlap(meetings, [b]));
  };

  C.isPE = (code) => /^PE\b/i.test(String(code || "").trim());

  /** Smallest gap in minutes between two meeting lists on a shared day (Infinity if none, <0 if overlapping). */
  C.minGap = function (a, b) {
    let best = Infinity;
    for (const ma of a) for (const mb of b) {
      if (!ma.days.some((d) => mb.days.includes(d))) continue;
      const g = Math.max(C.toMin(ma.start), C.toMin(mb.start)) - Math.min(C.toMin(ma.end), C.toMin(mb.end));
      best = Math.min(best, g);
    }
    return best;
  };

  /**
   * PE travel buffer: PE venues are usually far from other classes, so a PE class and a
   * non-PE class on the same day need at least `buf.minutes` between them.
   * Returns the offending gap (minutes) or null.
   */
  C.bufferIssue = function (oa, ob, buf) {
    if (!buf || !buf.minutes) return null;
    if (C.isPE(oa.course) === C.isPE(ob.course)) return null;
    const g = C.minGap(oa.meetings, ob.meetings);
    return g >= 0 && g < buf.minutes ? g : null;
  };

  /** Clashes (and, with opts.peBuffer, too-tight PE transfers) among chosen options. */
  C.planConflicts = function (options, busy, opts) {
    const out = [];
    const buf = opts && opts.peBuffer;
    for (let i = 0; i < options.length; i++) {
      for (let j = i + 1; j < options.length; j++) {
        if (C.meetingsOverlap(options[i].meetings, options[j].meetings)) out.push({ a: options[i], b: options[j], kind: "clash" });
        else {
          const g = C.bufferIssue(options[i], options[j], buf);
          if (g != null) out.push({ a: options[i], b: options[j], kind: "tight", gap: g });
        }
      }
      C.busyConflicts(options[i].meetings, busy).forEach((b) => out.push({ a: options[i], busy: b, kind: "busy" }));
    }
    return out;
  };

  /** Does a candidate option work next to already-chosen ones? (overlap always fails; PE buffer fails only if hard) */
  C.compatible = function (o, others, buf) {
    for (const x of others) {
      if (C.meetingsOverlap(o.meetings, x.meetings)) return false;
      if (buf && buf.hard && C.bufferIssue(o, x, buf) != null) return false;
    }
    return true;
  };

  /** Signature of when an option meets; options with equal signatures are the same "time slot". */
  C.timeSig = (o) => o.meetings.map((m) => m.days.join("") + m.start + m.end).sort().join("|") || "TBA";
  /** Other sections of the same course meeting at exactly the same times (instructor choices). */
  C.sameTime = function (sections, o) {
    const sig = C.timeSig(o);
    return C.optionsFor(sections, o.course).filter((x) => C.timeSig(x) === sig);
  };

  /** PE activity code: "PE 2 AKD TIJ" → "AKD". */
  C.peActivity = (o) => (C.isPE(o.course) ? String(o.label || o.name || "").trim().split(/\s+/)[0].toUpperCase() : null);
  /** Where a PE section's activity sits in your preferred list (0 = first); past the end if it isn't on it. */
  C.peRank = (o, pe) => { const acts = (pe && pe.acts) || []; const i = acts.indexOf(C.peActivity(o)); return i < 0 ? acts.length : i; };
  C.isPreferredPE = (o, pe) => !!(pe && pe.acts && pe.acts.length && C.isPE(o.course) && pe.acts.includes(C.peActivity(o)));

  /** Instructor list match. list: [{name, course?}] or strings. */
  C.instructorTag = function (o, inst) {
    if (!inst || !o.instructor) return null;
    const who = o.instructor.toUpperCase();
    const hit = (list) => (list || []).some((e) => {
      const name = typeof e === "string" ? e : e.name;
      const course = typeof e === "string" ? "" : e.course;
      if (!name || !name.trim()) return false;
      if (course && C.normCode(course) !== C.normCode(o.course)) return false;
      return name.toUpperCase().split(/\s*,\s*|\s+/).filter(Boolean).every((part) => who.includes(part));
    });
    if (hit(inst.avoid)) return "avoid";
    if (hit(inst.prefer)) return "prefer";
    return null;
  };

  /* ───────────── campus places (UP Diliman) ───────────── */
  // Building codes as CRS writes them in room names → area + position measured off the
  // UPDIO campus map (x, y in map units; 1 unit ≈ 4.27 m, so the numbers are a real layout,
  // not just areas). `extra` = minutes to get in/out of a building whose doors face away
  // from the main walks (NIP's entrance is on the far side of the Science Complex).
  C.AREAS = {
    sci: "Science Complex", eng: "Engineering Complex", mh: "Melchor · Law · VSB", as: "Palma Hall · CAL",
    he: "Home Economics", cmc: "Music · Mass Comm", arch: "Architecture · Fine Arts", south: "SOLAIR · AIT · NCPAG",
    pe: "Human Kinetics (PE)", off: "Off campus",
  };
  C.AREA_SHORT = { sci: "Sci", eng: "Engg", mh: "Melchor", as: "AS", he: "HE", cmc: "CMC", arch: "Archi/FA", south: "South", pe: "PE", off: "Off" };
  C.METERS_PER_UNIT = 4.27;
  const PLACES = [
    // [room-code regex, building, area, x, y, extra min]
    [/^NIP\b/i, "National Institute of Physics", "sci", 762, 433, 3],
    [/^(MB|MBAN|IM ?[12]?)\b/i, "Institute of Mathematics", "sci", 726, 445],
    [/^IC\b|^IC-R\b/i, "Institute of Chemistry", "sci", 768, 398, 1],
    [/^IB\b|^ZB\b/i, "Institute of Biology", "sci", 708, 394],
    [/^NIGS\b/i, "National Institute of Geological Sciences", "sci", 675, 466],
    [/^MSI\b/i, "Marine Science Institute", "sci", 662, 397],
    [/^(CSRC|CS|CSL|SL)\b/i, "Science Complex (CSRC / Library)", "sci", 690, 420],
    [/^(NIMBB|MBB)\b/i, "NIMBB", "sci", 729, 394],
    [/^IESM\b/i, "IESM", "sci", 701, 457],
    [/^AECH\b/i, "Accenture/AECH (DCS)", "eng", 647, 450],
    [/^EEEI\b/i, "EEEI", "eng", 639, 424],
    [/^ICE\b/i, "Institute of Civil Engineering", "eng", 570, 448],
    [/^(MMM|Ostrea|Fluor|DMMME|MW)\b/i, "Mining, Metallurgical & Materials Eng'g", "eng", 630, 463],
    [/^(ChE|IChE|P&amp;|P&)\b/, "Chemical Engineering", "eng", 612, 457],
    [/^SS\b|^STAT/i, "School of Statistics", "mh", 716, 204],
    [/^(MH|Melchor)\b/i, "Melchor Hall", "mh", 680, 240],
    [/^(IE|GYH)\b/i, "IE/ME Building", "mh", 716, 223],
    [/^NEC\b/i, "National Engineering Center", "mh", 714, 237],
    [/^(LAW|Malcolm|BGC\s*Law)\b/i, "Malcolm Hall (Law)", "mh", 741, 232],
    [/^(BA|VSB)\b/i, "Virata School of Business", "mh", 780, 274],
    [/^SE\b/i, "School of Economics", "mh", 768, 247],
    [/^(PH|PAV|Pav|Palma)\b/i, "Palma Hall", "as", 678, 328],
    [/^(AVR|SOCIO|UG|PPL|Bioethics|THY|Seminar|Conference)\b/i, "Palma Hall", "as", 678, 328],
    [/^(LH|PHAN)\b/i, "Lagmay Hall (Palma Hall Annex)", "as", 722, 322],
    [/^Classroom\b/i, "Archaeological Studies (Albert Hall)", "as", 482, 328],
    [/^CAL\b/i, "CAL Building", "as", 621, 340],
    [/^BH\b/i, "Benton Hall", "as", 707, 306],
    [/^(Benitez|BTZ)\b/i, "Benitez Hall (Education)", "as", 744, 322],
    [/^(ALON|GUSALI|CHE|FNL|CIDL|IDS|PFP|FIF|Tea)\b/, "Home Economics (Alonso Hall)", "he", 777, 358],
    [/^CDC\b/i, "Child Development Center", "he", 776, 363],
    [/^(AH|ANX|Online)\b/i, "College of Music (Abelardo Hall)", "cmc", 569, 243],
    [/^(TV|MCB|M|RM|PStar|ADBOARD|JCR|BVR|FB|RadioStudio|Stud|CRes|A)\b/i, "College of Mass Communication", "cmc", 546, 238],
    [/^(B[12]?|BSP|Archi)\b|^B\d/i, "College of Architecture", "arch", 567, 386],
    [/^(Enriquez|Drawing|FA|Bartlett)\b/i, "College of Fine Arts", "arch", 470, 342],
    [/^SOLAIR\b/i, "SOLAIR", "south", 472, 220],
    [/^AIT\b/i, "Asian Institute of Tourism", "south", 462, 129],
    [/^(NCPAG|TMC)\b/i, "NCPAG / TMC", "south", 440, 240],
    [/^CSWCD\b/i, "CSWCD", "south", 530, 223],
    [/^BGC\b/i, "UP BGC", "off", null, null],
  ];
  const PE_PLACE = { building: "College of Human Kinetics (assumed)", area: "pe", x: 504, y: 165, assumed: true };
  // PE venue names (from CHK's schedule) → place
  const PE_VENUE_PLACES = [
    [/TENNIS/i, "UP Tennis Courts", "pe", 632, 243],
    [/TRACK|OVAL/i, "Track & Field Oval", "pe", 594, 165],
    [/Tourism|AIT/i, "AIT Dance Area", "south", 462, 129],
    [/SOLAIR/i, "SOLAIR", "south", 472, 220],
    [/CSWCD/i, "CSWCD", "south", 530, 223],
    [/DMST|Peralta|Quiaoit/i, "DMST", "south", 539, 195],
    [/EVER GOTESCO|DIVE REPUBLIC|POWER UP/i, "Off campus", "off", null, null],
    [/./, "Ylanan Gym / CHK", "pe", 504, 165],
  ];
  C.peVenue = function (course, label) {
    const act = String(label || "").trim().split(/\s+/)[0].replace(/-+$/, "").toUpperCase();
    const v = C.PE_VENUES && (C.PE_VENUES[course + "|" + act] || C.PE_VENUES[course.replace(/\s+/g, " ") + "|" + act]);
    if (!v) return null;
    for (const [re, building, area, x, y] of PE_VENUE_PLACES) if (re.test(v)) return { building: v.replace(/\s+/g, " "), area, x, y, usual: true };
    return null;
  };

  /** Room text → place, or null. */
  C.placeOfRoom = function (room) {
    room = String(room || "").trim();
    if (!room || /^TBA\b/i.test(room)) return null;
    for (const [re, building, area, x, y, extra] of PLACES) if (re.test(room)) return { building, area, x, y, extra: extra || 0 };
    return null;
  };

  // A department's usual building, for when a room isn't listed (course prefix → room code).
  C.DEPT_HOME = {
    CS: "AECH", PHYSICS: "NIP", APPLIED: "NIP", MATH: "MB", CHEM: "IC", BIO: "IB", GEOL: "NIGS", MBB: "NIMBB", MS: "MSI", ES: "IESM", ENVI: "IESM",
    EEE: "EEEI", ECE: "EEEI", EE: "EEEI", COE: "EEEI", CE: "ICE", CHE: "ChE", MATE: "MMM", METE: "MMM", EM: "MMM", MINE: "MMM", GE: "NIGS",
    IE: "IE", ME: "IE", STAT: "STAT", ECON: "SE", BA: "VSB", ACCTG: "VSB", FIN: "VSB", MGT: "VSB", MKTG: "VSB",
    ARCH: "Archi", FA: "FA", ART: "FA", MUS: "AH", MULIT: "AH", COMM: "MCB", JOURN: "MCB", FILM: "MCB", BC: "MCB",
    ENG: "CAL", CW: "CAL", FIL: "CAL", SPEECH: "CAL", "ARTS": "CAL", EURO: "CAL", CL: "CAL", SPAN: "CAL", FR: "CAL", GER: "CAL", JAP: "CAL",
    KAS: "PH", HIST: "PH", PHILO: "PH", "SOC SCI": "PH", SOCIO: "PH", ANTHRO: "PH", LING: "PH", GEOG: "PH", PSYCH: "LH", POLSCI: "PH", "POL SCI": "PH",
    HE: "ALON", FN: "ALON", CFDS: "ALON", HRIM: "ALON", HOME: "ALON", SOLAIR: "SOLAIR", HRM: "SOLAIR", TOUR: "AIT", PA: "NCPAG", SW: "CSWCD", CD: "CSWCD", WD: "CSWCD",
    LAW: "LAW", EDUC: "BTZ", EDS: "BTZ", EDFD: "BTZ", EDTECH: "BTZ", EDL: "BTZ", EDSC: "BTZ", EDH: "BTZ", EDRE: "BTZ", EDCS: "BTZ", EDCO: "BTZ", EDMA: "BTZ", EDLIT: "BTZ", EDSSE: "BTZ", EDAD: "BTZ",
    TOUR: "AIT", FS: "ALON", ACCTG: "VSB", POLSC: "PH", SOCIO: "PH", PI: "PH",
  };
  const deptOf = (course) => String(course || "").replace(/\s*\d.*$/, "").trim().toUpperCase();
  // Rooms a course is known to use, set by the planner: codeKey → [{room, src}] (this term's other sections, then last year).
  C.ROOM_HINTS = {};

  /**
   * Where a meeting is held: {building, area, x, y, extra, est?} or null.
   * When the room is TBA, estimate in this order: the same class's other meetings (sibling meetings),
   * other sections of the course this term, the same course last year, the department's building.
   * label = section name (for PE venues).
   */
  C.placeOf = function (m, course, label, siblings) {
    const own = C.placeOfRoom(m && m.room);
    if (own) return own;
    if (C.isPE(course)) return C.peVenue(course, label) || PE_PLACE;
    for (const sm of siblings || []) { const p = C.placeOfRoom(sm.room); if (p) return Object.assign(p, { est: "this class's other room" }); }
    for (const h of C.ROOM_HINTS[C.codeKey(course)] || []) { const p = C.placeOfRoom(h.room); if (p) return Object.assign(p, { est: h.src }); }
    const home = C.DEPT_HOME[deptOf(course)];
    const p = home && C.placeOfRoom(home);
    return p ? Object.assign(p, { est: deptOf(course) + "'s usual building" }) : null;
  };
  /** Place of one meeting of an option (uses the option's other meetings as a hint). */
  C.placeOfOpt = (m, o) => C.placeOf(m, o.course, o.label, o.meetings.filter((x) => x !== m));

  /**
   * Walking minutes between two places. Paths on campus mostly follow roads, so distance is
   * between straight-line and around-the-block (average of Euclidean and Manhattan), at
   * ~75 m/min, +2 min in/out, plus each building's access time.
   */
  C.walkMin = function (a, b) {
    if (!a || !b) return null;
    if ((a.x == null || b.x == null) && a.area !== "off" && b.area !== "off") return null;
    if (a.area === "off" || b.area === "off") return a.area === b.area ? 0 : 45;
    if (a.building === b.building) return 0;
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    const m = ((Math.hypot(dx, dy) + dx + dy) / 2) * C.METERS_PER_UNIT;
    return Math.round(m / 75 + 2 + (a.extra || 0) + (b.extra || 0));
  };
  /**
   * The day's path between areas: [{day, stops:[{area,start,end,course}], backtracks, longHops:[{from,to,gap,walk}]}]
   * A backtrack is coming back to an area you already left that day (Sci → Engg → Sci).
   * A long hop is a walk that doesn't fit the gap + 15 min early dismissal.
   */
  C.routes = function (options) {
    const out = [];
    for (const day of DAYS) {
      const items = [];
      options.forEach((o) => o.meetings.forEach((m) => {
        if (!m.days.includes(day)) return;
        const pl = C.placeOfOpt(m, o);
        items.push({ start: C.toMin(m.start), end: C.toMin(m.end), place: pl, course: o.course });
      }));
      if (!items.length) continue;
      items.sort((a, b) => a.start - b.start);
      const stops = [];
      for (const it of items) {
        const area = it.place ? it.place.area : null;
        const last = stops[stops.length - 1];
        if (last && area && last.area === area) { last.end = Math.max(last.end, it.end); last.courses.push(it.course); }
        else stops.push({ area, start: it.start, end: it.end, courses: [it.course], place: it.place });
      }
      const known = stops.filter((x) => x.area);
      let backtracks = 0;
      const seen = new Set();
      known.forEach((x, i) => { if (seen.has(x.area) && known[i - 1] && known[i - 1].area !== x.area) backtracks++; seen.add(x.area); });
      const longHops = [], hops = [];
      let walk = 0;
      for (let i = 1; i < items.length; i++) {
        const a = items[i - 1], b = items[i];
        const w = C.walkMin(a.place, b.place);
        if (w == null) continue;
        const gap = b.start - a.end;
        // distance only: a gap doesn't make a walk shorter, so the score never trades
        // back-to-back classes for idle time (classes end ~15 min early anyway)
        if (gap >= 0 && w) { walk += w; hops.push({ from: a.course, to: b.course, gap, walk: w, a: a.place.building, b: b.place.building }); }
        if (a.place.area === b.place.area) continue;
        if (gap >= 0 && w > gap + 15 && !(C.isPE(a.course) !== C.isPE(b.course))) longHops.push({ from: a.course, to: b.course, gap, walk: w });
      }
      out.push({ day, stops, backtracks, longHops, hops, walk });
    }
    return out;
  };

  /* ───────────── scoring & solver ───────────── */

  C.DEFAULT_PREFS = {
    // weights: 0 = off, 1 = care a little, 2 = care, 3 = care a lot
    earliest: { w: 0, time: "08:30" },
    latest: { w: 0, time: "17:30" },
    freeDays: { w: 0, days: [] }, // specific days to keep free; empty = any day
    gaps: { w: 1, maxGap: 120 },
    lunch: { w: 0, from: "11:30", to: "13:30", need: 30 },
    fewerDays: { w: 0 },
    risk: { w: 1 },
    areas: { w: 2 }, // stay in one part of campus at a time (no back-and-forth)
    followGE: { w: 2 }, // prefer each term's recommended GE; others may stand in
    instructors: { w: 0, prefer: [], avoid: [] },
  };

  /**
   * Which of your day/time preferences one class breaks: kept-free days, too early, too late.
   * Returns [{why, w}] (w = how much you care, 1–3).
   */
  C.prefBreaks = function (o, prefs) {
    const out = [];
    if (!prefs || !o) return out;
    const ms = o.meetings || [];
    const fd = prefs.freeDays;
    if (fd && fd.w && (fd.days || []).length) {
      const hit = [...new Set(ms.flatMap((m) => m.days))].filter((d) => fd.days.includes(d));
      if (hit.length) out.push({ why: hit.join(", "), w: fd.w });
    }
    const e = prefs.earliest, l = prefs.latest;
    if (e && e.w && ms.some((m) => C.toMin(m.start) < C.toMin(e.time))) out.push({ why: "before " + C.fmtTime(e.time), w: e.w });
    if (l && l.w && ms.some((m) => C.toMin(m.end) > C.toMin(l.time))) out.push({ why: "after " + C.fmtTime(l.time), w: l.w });
    return out;
  };

  C.metrics = function (options) {
    const perDay = {};
    for (const o of options) for (const m of o.meetings) for (const d of m.days) {
      (perDay[d] = perDay[d] || []).push([C.toMin(m.start), C.toMin(m.end)]);
    }
    let gapTotal = 0, longestGap = 0, earliest = Infinity, latest = 0;
    const days = Object.keys(perDay);
    const lunchFree = {};
    for (const d of days) {
      const iv = perDay[d].sort((a, b) => a[0] - b[0]);
      earliest = Math.min(earliest, iv[0][0]);
      latest = Math.max(latest, Math.max(...iv.map((x) => x[1])));
      let end = iv[0][1];
      for (let k = 1; k < iv.length; k++) {
        if (iv[k][0] > end) { const g = iv[k][0] - end; gapTotal += g; longestGap = Math.max(longestGap, g); }
        end = Math.max(end, iv[k][1]);
      }
      lunchFree[d] = iv;
    }
    const risks = options.map((o) => C.risk(o.slots));
    return {
      perDay, days, campusDays: days.length, gapTotal, longestGap,
      earliest: earliest === Infinity ? null : earliest, latest: latest || null,
      riskCount: risks.filter((r) => r.level === "risky" || r.level === "full").length,
      riskSum: risks.reduce((a, r) => a + (r.level === "full" ? 10 : r.ratio == null ? (r.level === "tight" ? 2 : 0.5) : Math.min(r.ratio, 10)), 0),
      units: options.reduce((a, o) => a + o.units, 0),
    };
  };

  function longestFree(iv, from, to) {
    let cur = from, best = 0;
    for (const [s, e] of iv) {
      if (e <= from || s >= to) continue;
      best = Math.max(best, Math.min(s, to) - cur);
      cur = Math.max(cur, e);
    }
    return Math.max(best, to - cur);
  }

  /** Penalty breakdown: lower total is better. Each part is in "points". */
  C.score = function (options, prefs) {
    prefs = prefs || C.DEFAULT_PREFS;
    const m = C.metrics(options);
    const parts = {};
    const P = (k, v) => { if (v > 0) parts[k] = v; };
    if (prefs.earliest && prefs.earliest.w) {
      const lim = C.toMin(prefs.earliest.time);
      let mins = 0;
      for (const d of m.days) { const s = Math.min(...m.perDay[d].map((x) => x[0])); if (s < lim) mins += lim - s; }
      P("Early classes", prefs.earliest.w * mins / 30);
    }
    if (prefs.latest && prefs.latest.w) {
      const lim = C.toMin(prefs.latest.time);
      let mins = 0;
      for (const d of m.days) { const e = Math.max(...m.perDay[d].map((x) => x[1])); if (e > lim) mins += e - lim; }
      P("Late classes", prefs.latest.w * mins / 30);
    }
    if (prefs.freeDays && prefs.freeDays.w) {
      const want = prefs.freeDays.days || [];
      if (want.length) P("Busy on a free day", prefs.freeDays.w * 6 * want.filter((d) => m.days.includes(d)).length);
      else P("No free weekday", prefs.freeDays.w * 6 * (["Mon", "Tue", "Wed", "Thu", "Fri"].every((d) => m.days.includes(d)) ? 1 : 0));
    }
    if (prefs.fewerDays && prefs.fewerDays.w) P("Days on campus", prefs.fewerDays.w * 2 * m.campusDays);
    if (prefs.gaps && prefs.gaps.w) {
      let over = 0;
      for (const d of m.days) {
        const iv = m.perDay[d].slice().sort((a, b) => a[0] - b[0]);
        let end = iv[0][1];
        for (let k = 1; k < iv.length; k++) { if (iv[k][0] > end) over += Math.max(0, iv[k][0] - end - prefs.gaps.maxGap); end = Math.max(end, iv[k][1]); }
      }
      P("Idle gaps", prefs.gaps.w * (m.gapTotal / 60 + over / 30));
    }
    if (prefs.lunch && prefs.lunch.w) {
      const f = C.toMin(prefs.lunch.from), t = C.toMin(prefs.lunch.to);
      let bad = 0;
      for (const d of m.days) if (longestFree(m.perDay[d].slice().sort((a, b) => a[0] - b[0]), f, t) < prefs.lunch.need) bad++;
      P("No lunch break", prefs.lunch.w * 3 * bad);
    }
    if (prefs.risk && prefs.risk.w) P("Slot risk", prefs.risk.w * m.riskSum);
    if (prefs.areas && prefs.areas.w) {
      const rs = C.routes(options);
      P("Back-and-forth across campus", prefs.areas.w * 6 * rs.reduce((x, r) => x + r.backtracks, 0));
      P("Long walks between classes", prefs.areas.w * 3 * rs.reduce((x, r) => x + r.longHops.length, 0));
      // leaving an area from the building nearest the next one (e.g. Math, not NIP, before Engg)
      P("Walking between classes", prefs.areas.w * 0.1 * rs.reduce((x, r) => x + r.walk, 0));
    }
    if (prefs.instructors && prefs.instructors.w) {
      let v = 0;
      for (const o of options) { const t = C.instructorTag(o, prefs.instructors); if (t === "avoid") v += 8; if (t === "prefer") v -= 4; }
      if (v) parts["Instructors"] = prefs.instructors.w * v;
    }
    if (prefs.pe && prefs.pe.acts && prefs.pe.acts.length && !prefs.pe.only) {
      const n = options.filter((o) => C.isPE(o.course) && !C.isPreferredPE(o, prefs.pe)).length;
      P("Not one of your PEs", n * 8);
    }
    if (prefs.pe && prefs.pe.acts && prefs.pe.acts.length > 1) {
      // #1 beats #2 beats #3…
      const r = options.filter((o) => C.isPreferredPE(o, prefs.pe)).reduce((a, o) => a + C.peRank(o, prefs.pe), 0);
      if (r) P("Lower on your PE list", r * 2);
    }
    if (prefs.gePicks && prefs.gePicks.codes && prefs.gePicks.codes.length) {
      const named = new Set(prefs.gePicks.named || []);
      const n = options.filter((o) => C.isGE && C.isGE(o.course) && !named.has(C.codeKey(o.course)) && !prefs.gePicks.codes.includes(C.codeKey(o.course))).length;
      P("Not one of your GE picks", n * 5);
    }
    if (prefs.followGE && prefs.followGE.w) {
      let n = 0;
      for (const o of options) if (o.swapFor) n += o.swapNeeded ? 3 : 1;
      P("GE taken in place of the recommended one", prefs.followGE.w * 3 * n);
    }
    {
      let v = 0;
      for (const o of options) for (const part of o.parts || []) {
        const sl = C.slotsFor(part);
        if (!sl || !sl.reservedN || sl.mine) continue;
        if (sl.reserved) { v += 40; continue; }
        const share = Math.min(1, sl.reservedN / Math.max(1, sl.raw.total));
        const crowded = sl.demand != null && sl.demand > sl.avail;
        v += share * (crowded ? 8 : 2);
      }
      P("Slots reserved for other programs", v);
    }
    if (prefs.peBuffer && prefs.peBuffer.minutes && !prefs.peBuffer.hard) {
      let n = 0;
      for (let i = 0; i < options.length; i++) for (let j = i + 1; j < options.length; j++) if (C.bufferIssue(options[i], options[j], prefs.peBuffer) != null) n++;
      P("PE too close to a class", n * 6);
    }
    const total = Object.values(parts).reduce((a, b) => a + b, 0);
    return { total, parts, metrics: m };
  };

  /**
   * Find the best conflict-free combinations.
   * courses: [{code, required, locked:optionKey|null, excluded:[optionKey]}]
   * Returns {results:[{options, score, skipped}], explored, truncated, diagnostics}
   */
  C.solve = function (sections, courses, opts) {
    opts = opts || {};
    const prefs = opts.prefs || C.DEFAULT_PREFS;
    const busy = (opts.busy || []).filter((b) => b.enabled !== false && b.hard);
    const limit = opts.limit || 30;
    const maxNodes = opts.maxNodes || 400000;
    const deadline = Date.now() + (opts.timeMs || 1500);
    const skipTba = opts.skipTba !== false;
    const avoidFull = opts.avoidFull !== false;

    const diagnostics = [];
    // Courses with no posted classes yet are left out (not failed) and reported as pending.
    const optsOf = (c) => {
      if (c.swapPool) {
        const own = C.optionsFor(sections, c.code);
        const others = c.swapPool.filter((x) => C.codeKey(x) !== C.codeKey(c.code)).flatMap((code) => C.optionsFor(sections, code))
          .map((o) => Object.assign({}, o, { swapFor: c.code, swapNeeded: !!c.neededBy }));
        return own.concat(others);
      }
      return c.pool ? c.pool.flatMap((code) => C.optionsFor(sections, code)) : C.optionsFor(sections, c.code);
    };
    const pending = courses.filter((c) => !optsOf(c).length).map((c) => c.code);
    courses = courses.filter((c) => !pending.includes(c.code));
    const slots = courses.map((c) => {
      let list = optsOf(c);
      const total = list.length;
      if (c.locked) list = list.filter((o) => o.key === c.locked);
      else if (c.half && list.some((o) => o.sectionIds.includes(c.half))) list = list.filter((o) => o.sectionIds.includes(c.half));
      list = list.filter((o) => !(c.excluded || []).includes(o.key));
      if (skipTba) list = list.filter((o) => !o.tba || c.locked === o.key);
      if (avoidFull) list = list.filter((o) => C.risk(o.slots).level !== "full" || c.locked === o.key);
      let peFiltered = false;
      if (prefs.pe && prefs.pe.only && prefs.pe.acts && prefs.pe.acts.length && C.isPE(c.code) && !c.locked) {
        const only = list.filter((o) => C.isPreferredPE(o, prefs.pe));
        if (only.length) list = only; else peFiltered = true;
      }
      const beforeBusy = list.length;
      list = list.filter((o) => !C.busyConflicts(o.meetings, busy).length);
      diagnostics.push({ code: c.code, total, usable: list.length, blockedByBusy: beforeBusy - list.length, required: c.required !== false, peFallback: peFiltered });
      // Group options that meet at exactly the same times: the search only needs one per
      // time pattern. Keep the best one (by risk/instructor) and remember its twins.
      const groups = {};
      for (const o of list) {
        const sig = C.codeKey(o.course) + "@" + o.meetings.map((m) => m.days.join("") + m.start + m.end).sort().join("|");
        const own = C.score([o], { risk: prefs.risk && prefs.risk.w ? prefs.risk : { w: 1 }, pe: prefs.pe, instructors: prefs.instructors ? Object.assign({}, prefs.instructors, { w: Math.max(1, prefs.instructors.w || 0) }) : null }).total;
        const g = groups[sig];
        if (!g) groups[sig] = { best: o, own, twins: [] };
        else if (own < g.own) { g.twins.push(g.best); g.best = o; g.own = own; }
        else g.twins.push(o);
      }
      list = Object.values(groups).map((g) => Object.assign({}, g.best, { twins: g.twins }));
      return { course: c, list };
    });
    // most constrained first
    slots.sort((a, b) => a.list.length - b.list.length);

    const results = [];
    let explored = 0, truncated = false;
    const chosen = [];
    const skipped = [];
    const consider = () => {
      if (!chosen.length) return;
      const sc = C.score(chosen, prefs);
      const total = sc.total + skipped.length * 1000;
      if (results.length >= limit && total >= results[results.length - 1].total) return;
      results.push({ options: chosen.slice(), score: sc, total, skipped: skipped.slice() });
      results.sort((a, b) => a.total - b.total);
      if (results.length > limit) results.pop();
    };
    (function dfs(i) {
      if (truncated) return;
      if (++explored > maxNodes || (explored % 2000 === 0 && Date.now() > deadline)) { truncated = true; return; }
      if (i === slots.length) { consider(); return; }
      const { course, list } = slots[i];
      for (const o of list) {
        let ok = true;
        if (!C.compatible(o, chosen, prefs.peBuffer)) ok = false;
        else if (chosen.some((x) => C.codeKey(x.course) === C.codeKey(o.course))) ok = false;
        if (!ok) continue;
        chosen.push(o);
        dfs(i + 1);
        chosen.pop();
        if (truncated) return;
      }
      if (course.required === false) {
        skipped.push(course.code);
        dfs(i + 1);
        skipped.pop();
      }
    })(0);
    return { results, explored, truncated, diagnostics, pending };
  };

  /**
   * Alternatives for one course that fit with every other pick (for backups / gap finder).
   */
  C.alternatives = function (sections, courseCode, otherOptions, busy, prefs) {
    return C.optionsFor(sections, courseCode)
      .filter((o) => C.compatible(o, otherOptions, prefs && prefs.peBuffer))
      .filter((o) => !C.busyConflicts(o.meetings, (busy || []).filter((b) => b.hard)).length)
      .map((o) => ({ option: o, score: C.score(otherOptions.concat([o]), prefs).total }))
      .sort((a, b) => a.score - b.score);
  };

  /* ───────────── preenlistment list ───────────── */
  // CRS preenlistment: one list of up to 20 classes; each class is its own random draw
  // (slots ÷ demand); when you win two that overlap or share a subject, the higher-ranked
  // one is kept. Ranking doesn't change the odds. Undergrads get up to 21 units, 1 PE.
  C.PREENLIST = { maxClasses: 20, maxUnits: 21, maxPE: 1 };

  /** Your major's course prefix: the most common one among the curriculum's major courses ("CS" for BS CS). */
  /** Course prefixes that are the program's own: curriculum.majors, else the most common major prefix. */
  C.majorPrefixes = function (curr) {
    if (!curr) return [];
    if (curr.majors && curr.majors.length) return curr.majors.slice();
    const one = C.majorPrefix(curr);
    return one ? [one] : [];
  };
  C.isMajorCourse = (curr, code) => {
    const k = String(code || "").replace(/\s*\d.*$/, "").trim().toUpperCase();
    return C.majorPrefixes(curr).some((p) => p.toUpperCase() === k);
  };
  C.majorPrefix = function (curr) {
    if (!curr) return "";
    if (curr.majorPrefix) return curr.majorPrefix;
    const n = {};
    (curr.terms || []).forEach((t) => (t.items || []).forEach((it) => {
      if (it.code && it.kind === "major") { const k = String(it.code).replace(/\s*\d.*$/, "").trim().toUpperCase(); n[k] = (n[k] || 0) + 1; }
    }));
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || "";
  };

  /** Rough chance of winning one draw for an option (its tightest part). */
  C.drawChance = function (o) {
    const sl = o && o.slots;
    if (!sl) return 0.5;
    if (sl.reserved || sl.avail <= 0) return 0;
    if (sl.demand == null || sl.demand <= sl.avail) return 1;
    return sl.avail / sl.demand;
  };

  /**
   * Build the ranked list from your plan.
   * courses: [{code, pick, skip?:[optionKey]}]  (courses you already got are left out by the caller)
   * Each course gets its pick, then (while classes remain) more sections at the same time,
   * then other times that don't clash with your other picks. Extra entries go where they
   * add the most chance per class used, so risky courses get them first.
   * Returns {rows:[{rank, code, course, option, role, chance}], courses:{code:{chance, entries}}, classes, units, warnings}
   */
  C.enlistList = function (sections, courses, opts) {
    opts = opts || {};
    const max = opts.maxClasses || C.PREENLIST.maxClasses;
    const prefs = opts.prefs || C.DEFAULT_PREFS;
    const busy = (opts.busy || []).filter((b) => b.enabled !== false && b.hard);
    const inst = prefs.instructors || null;
    const optsOf = (code) => C.optionsFor(sections, code);
    const picks = courses.map((c) => ({ c, o: c.pick ? optsOf(c.code).find((x) => x.key === c.pick) : null })).filter((x) => x.o);
    const used = new Set(), entries = [], per = {};
    const major = opts.isMajor || (() => false);
    const pe = prefs.pe && prefs.pe.acts && prefs.pe.acts.length ? prefs.pe : null;
    // classes you already have (won in an earlier run): nothing on the list may clash with them
    const fixed = opts.fixed || [];
    const fits = (o) => C.compatible(o, fixed, prefs.peBuffer);
    // "Only these" PEs: other activities never go on the list
    const strict = (o) => C.prefBreaks(o, prefs).some((b) => b.w >= 3);
    const usable = (o, c) => !(c.skip || []).includes(o.key) && C.drawChance(o) > 0 && fits(o) && !strict(o) && !(pe && pe.only && C.isPE(c.code) && !C.isPreferredPE(o, pe));
    const roleN = { pick: 0, "same time": 1, backup: 2 };
    // your order within a course: PE activity rank first, then your pick, same time, then how well it fits
    // ...but a class that breaks your day/time preferences (a kept-free day, too early, too late) goes after every class that doesn't
    const brk = (o) => (C.prefBreaks(o, prefs).length ? 1 : 0);
    const prefKey = (e) => [brk(e.o), C.isPE(e.c.code) && pe ? C.peRank(e.o, pe) : 0, roleN[e.role], e.qi];
    // each option is one row in CRS's "desired classes" (a lab + its lecture count as one)
    const add = (c, o, role, qi) => {
      const fresh = [o.key];
      used.add(o.key);
      const P = per[c.code] || (per[c.code] = { chance: 0, entries: 0 });
      P.chance = 1 - (1 - P.chance) * (1 - C.drawChance(o));
      P.entries++;
      entries.push({ c, o, role, fresh, qi: qi || 0 });
    };
    const queue = {};
    for (const { c, o } of picks) {
      // a pick that clashes with a class you already have would only be dropped by CRS
      // ...and so would one with no slots open to you
      if (fits(o) && C.drawChance(o) > 0) add(c, o, "pick", 0); else per[c.code] = { chance: 0, entries: 0 };
      const others = picks.filter((x) => x.c !== c).map((x) => x.o).concat(fixed);
      const tag = (x) => (inst ? C.instructorTag(x, inst) : null);
      const twins = optsOf(c.code).filter((x) => x.key !== o.key && C.timeSig(x) === C.timeSig(o) && usable(x, c))
        .sort((a, b) => ((tag(b) === "prefer") - (tag(a) === "prefer")) || ((tag(a) === "avoid") - (tag(b) === "avoid")) || C.drawChance(b) - C.drawChance(a));
      const backups = C.alternatives(sections, c.code, others, busy, prefs)
        .map((x) => x.option).filter((x) => C.timeSig(x) !== C.timeSig(o) && usable(x, c) && !x.tba);
      let q = twins.map((x) => [x, "same time"]).concat(backups.map((x) => [x, "backup"])).map((x, i) => x.concat([i + 1]));
      // PE: your preferred activities get on the list first, in your order
      // sections that keep your preferences get on first, then (PE) your activity order
      q = q.map((x) => ({ x, b: brk(x[0]), r: C.isPE(c.code) && pe ? C.peRank(x[0], pe) : 0 })).sort((a, b) => a.b - b.b || a.r - b.r || a.x[2] - b.x[2]).map((y) => y.x);
      queue[c.code] = q;
    }
    // every course gets one fallback first, so none depends on a single class:
    // a same-time section if there is one, else the best other time (majors first)
    const firstPass = picks.map(({ c }) => c).sort((a, b) => (major(b.code) ? 1 : 0) - (major(a.code) ? 1 : 0));
    for (const c of firstPass) {
      if (used.size >= max) break;
      const q = queue[c.code];
      while (q.length && used.has(q[0][0].key)) q.shift();
      if (q.length) { const [o, role, qi] = q.shift(); add(c, o, role, qi); }
    }
    // greedy: next entry = most extra chance per new class
    for (;;) {
      if (used.size >= max) break;
      let best = null;
      for (const { c } of picks) {
        const q = queue[c.code];
        while (q.length && used.has(q[0][0].key)) q.shift();
        if (!q.length) continue;
        const [o, role, qi] = q[0];
        const cost = 1;
        if (used.size + cost > max) continue;
        const gain = (1 - per[c.code].chance) * C.drawChance(o) / cost;
        if (!best || gain > best.gain) best = { c, o, role, qi, gain };
      }
      if (!best) break;
      // once odds look settled, still fill the list (extras never cost a class you'd keep,
      // and demand keeps rising until the batch run): least-likely course first
      if (best.gain < 0.01) {
        const next = picks.map(({ c }) => c).filter((c) => queue[c.code].length)
          .sort((a, b) => per[a.code].entries - per[b.code].entries || per[a.code].chance - per[b.code].chance)
          .find((c) => used.size + 1 <= max);
        if (!next) break;
        const [o, role, qi] = queue[next.code].shift();
        add(next, o, role, qi);
        continue;
      }
      queue[best.c.code].shift();
      add(best.c, best.o, best.role, best.qi);
    }
    // majors rank first (they win clashes and the 21-unit cut), the rest after, in the order added
    const ordered = entries.filter((e) => major(e.c.code)).concat(entries.filter((e) => !major(e.c.code)));
    // you win at most one class per course, and the higher-ranked one is kept: so within each course,
    // rank by what you'd rather have (not by odds). Each course keeps the same places in the list.
    const cmp = (a, b) => { const x = prefKey(a), y = prefKey(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
    const byCourse = {};
    ordered.forEach((e) => (byCourse[e.c.code] = byCourse[e.c.code] || []).push(e));
    Object.values(byCourse).forEach((l) => l.sort(cmp));
    const nextOf = {};
    for (let i = 0; i < ordered.length; i++) { const k = ordered[i].c.code; nextOf[k] = nextOf[k] || 0; ordered[i] = byCourse[k][nextOf[k]++]; }
    // one row per desired class, in rank order
    const rows = ordered.map((e, i) => ({ rank: i + 1, code: e.o.classCodes.join(" + ") || "—", codes: e.o.classCodes, course: e.c.code, major: major(e.c.code), option: e.o, part: e.o, role: e.role, chance: C.drawChance(e.o), unpaired: !!e.o.unpaired }));
    const units = picks.concat(fixed.map((o) => ({ o }))).reduce((a, x) => a + (x.o.units || 0), 0);
    const peN = picks.filter((x) => C.isPE(x.c.code)).length;
    const warnings = [];
    const bad = picks.filter((x) => !fits(x.o)).map((x) => x.c.code);
    if (bad.length) warnings.push(`Your pick for ${bad.join(", ")} clashes with a class you already have. It's left off; its other sections fill in.`);
    const shut = picks.filter((x) => fits(x.o) && !(C.drawChance(x.o) > 0)).map((x) => x.c.code);
    const cut = courses.map((c) => optsOf(c.code).filter((o) => o.key !== c.pick && fits(o) && strict(o)).length).reduce((a, b) => a + b, 0);
    if (cut) warnings.push(`${cut} section${cut > 1 ? "s" : ""} left out for breaking a day or time you care a lot about.`);
    const none = courses.filter((c) => !entries.some((e) => e.c.code === c.code) && optsOf(c.code).length).map((c) => c.code);
    if (none.length) warnings.push(`No open section of ${none.join(", ")} fits around your classes. Try again in the next run or ask the department.`);
    if (shut.length) warnings.push(`Your pick for ${shut.join(", ")} has no slots open to you. It's left off; its other sections fill in.`);
    if (units > (opts.maxUnits || C.PREENLIST.maxUnits)) warnings.push(`Your picks are ${units} units; the batch run grants up to ${C.PREENLIST.maxUnits}. Lower-ranked classes past that get dropped.`);
    if (peN > C.PREENLIST.maxPE) warnings.push("Only 1 PE is granted (2 if graduating).");
    return { rows, courses: per, classes: used.size, units, warnings };
  };

  /**
   * Simulate the batch run on a ranked list: each class is won at random with its chance,
   * then CRS keeps classes in rank order, dropping a class that shares a course with,
   * or overlaps, one already kept, or that would pass 21 units.
   * Returns the most likely outcomes: [{options, p, missing:[course], changed:[course]}].
   * (Draws are treated as independent, so the numbers are rough.)
   */
  C.simulateEnlist = function (rows, opts) {
    opts = opts || {};
    const n = opts.runs || 3000;
    const maxUnits = opts.maxUnits || C.PREENLIST.maxUnits;
    let seed = opts.seed || 12345;
    const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const courses = [...new Set(rows.map((r) => r.course))];
    const pickOf = {};
    // outcomes are grouped by timetable: a same-time section is the same schedule
    rows.forEach((r) => { if (r.role === "pick") pickOf[r.course] = C.timeSig(r.option); });
    const tally = new Map();
    let full = 0;
    for (let i = 0; i < n; i++) {
      const kept = [];
      let units = 0;
      for (const r of rows) {
        if (rand() >= r.chance) continue;
        if (kept.some((k) => k.course === r.course)) continue;
        if (kept.some((k) => C.meetingsOverlap(k.option.meetings, r.option.meetings))) continue;
        if (units + (r.option.units || 0) > maxUnits) continue;
        kept.push(r); units += r.option.units || 0;
      }
      const key = courses.map((c) => { const k = kept.find((x) => x.course === c); return k ? C.timeSig(k.option) : "-"; }).join("|");
      if (kept.length === courses.length) full++;
      const t = tally.get(key) || { n: 0, kept };
      t.n++; tally.set(key, t);
    }
    const out = [...tally.values()].sort((a, b) => b.n - a.n).slice(0, opts.top || 6).map((t) => ({
      p: t.n / n,
      options: t.kept.map((k) => k.option),
      missing: courses.filter((c) => !t.kept.some((k) => k.course === c)),
      changed: t.kept.filter((k) => pickOf[k.course] && C.timeSig(k.option) !== pickOf[k.course]).map((k) => ({ course: k.course, label: k.option.label })),
    }));
    out.full = full / n; // chance of getting every course in some section
    return out;
  };

  /** Options from ANY course that fit inside a window on a given day and clash with nothing. */
  C.fitsWindow = function (sections, day, from, to, picked, exclude, buf) {
    const out = [];
    for (const code of C.courseCodes(sections)) {
      if ((exclude || []).includes(C.normCode(code))) continue;
      for (const o of C.optionsFor(sections, code)) {
        if (o.tba || !o.meetings.length) continue;
        if (!o.meetings.some((m) => m.days.includes(day) && C.toMin(m.start) >= from && C.toMin(m.end) <= to)) continue;
        if (!C.compatible(o, picked, buf)) continue;
        out.push(o);
      }
    }
    return out.sort((a, b) => C.RISK_RANK[C.risk(a.slots).level] - C.RISK_RANK[C.risk(b.slots).level]);
  };

  /* ───────────── curriculum ───────────── */

  /** "CS 12, CS 31" → [["CS 12"],["CS 31"]]; "CS 32/COI" → [["CS 32","COI"]] (AND of ORs) */
  C.parsePrereq = function (str) {
    if (!str) return [];
    return String(str).split(/,|;|\band\b/i).map((g) => g.split("/").map((x) => x.trim()).filter(Boolean)).filter((g) => g.length);
  };
  const SOFT_TOKENS = /^(COI|SS|Junior Standing|Senior Standing|JS|SrS|consent.*)$/i;

  /**
   * Status of a course given passed courses.
   * → {state: passed|ready|blocked|soft, missing:[...], notes:[...]}
   */
  C.courseStatus = function (curr, code, passedSet) {
    const n = C.normCode(code);
    if (passedSet.has(n)) return { state: "passed", missing: [], notes: [] };
    const info = (curr.courses || {})[code] || Object.entries(curr.courses || {}).find(([k]) => C.normCode(k) === n)?.[1];
    const groups = C.parsePrereq(info && info.prereq);
    const missing = [], notes = [];
    for (const g of groups) {
      const hard = g.filter((x) => !SOFT_TOKENS.test(x));
      const soft = g.filter((x) => SOFT_TOKENS.test(x));
      if (hard.some((x) => passedSet.has(C.normCode(x)))) continue;
      if (!hard.length) { notes.push(soft.join(" or ")); continue; }
      if (soft.length) notes.push(soft.join(" or ") + " (or " + hard.join("/") + ")");
      else missing.push(hard.join(" or "));
    }
    return { state: missing.length ? "blocked" : notes.length ? "soft" : "ready", missing, notes };
  };

  /** Which curriculum courses list this code as a prerequisite (e.g. Eng 30 → CS 198). */
  C.neededBy = function (curr, code) {
    const k = C.codeKey(code), out = [];
    Object.entries(curr.courses || {}).forEach(([c, info]) => {
      if (C.parsePrereq(info && info.prereq).some((g) => g.some((x) => C.codeKey(x) === k))) out.push(c);
    });
    return out;
  };
  /** Last year's same semester: 120262 → 120252. */
  C.prevYearTerm = (code) => (/^1\d{5}$/.test(String(code)) ? String(+code - 10) : "");

  /** An item is a fixed course {code} or a slot {label, any:[codes], match:regex string, kind}. */
  C.itemMatches = function (item, code) {
    const n = C.codeKey(code);
    if (item.code) return C.codeKey(item.code) === n;
    if (item.any && item.any.some((x) => C.codeKey(x) === n)) return true;
    if (item.anyGE) return C.isGE(code);
    if (item.anyCourse || (!item.any && !item.anyGE && !item.match && item.kind === "elective")) return true;
    if (item.match) return new RegExp(item.match, "i").test(code);
    return false;
  };

  /**
   * Walk the curriculum and say what to take next.
   * passed: array of course codes. Slot items are satisfied by matching codes (each code used once).
   */
  C.curriculumProgress = function (curr, passed, enrolled) {
    const enrolledSet = new Set((enrolled || []).map(C.normCode));
    // courses you're taking now count as done when planning next term
    passed = (passed || []).concat(enrolled || []);
    const passedSet = new Set((passed || []).map(C.normCode));
    const used = new Set();
    // a course named explicitly somewhere in the curriculum (e.g. Philo 1) never fills a free slot
    const fixedCodes = new Set();
    curr.terms.forEach((t) => t.items.forEach((i) => { if (i.code) fixedCodes.add(C.codeKey(i.code)); }));
    // fill the most specific slots first (named course → short list → any GE → anything), so a
    // CS elective isn't swallowed by an earlier free-elective slot
    const rank = (it) => (it.code ? 0 : it.any || it.match ? 1 : it.anyGE ? 2 : 3);
    const fill = new Map();
    curr.terms.flatMap((t, ti) => t.items.map((it, ii) => ({ it, key: ti + ":" + ii }))).sort((a, b) => rank(a.it) - rank(b.it)).forEach(({ it, key }) => {
      let doneBy = null;
      if (it.code) { const hit = (passed || []).find((p) => C.codeKey(p) === C.codeKey(it.code)); if (hit) doneBy = hit; }
      else for (const p of passed || []) {
        if (!used.has(C.codeKey(p)) && C.itemMatches(it, p) && !fixedCodes.has(C.codeKey(p))) { doneBy = p; break; }
      }
      if (doneBy) used.add(C.codeKey(doneBy));
      fill.set(key, doneBy);
    });
    const terms = curr.terms.map((t, ti) => ({
      label: t.label,
      items: t.items.map((it, ii) => {
        const doneBy = fill.get(ti + ":" + ii);
        const status = doneBy ? { state: "passed", missing: [], notes: [] } : it.code ? C.courseStatus(curr, it.code, passedSet) : { state: "slot", missing: [], notes: [] };
        return Object.assign({}, it, { doneBy, status, taking: !!(doneBy && enrolledSet.has(C.normCode(doneBy))) });
      }),
    }));
    const firstOpen = terms.findIndex((t) => t.items.some((i) => !i.doneBy));
    const units = { done: 0, total: 0 };
    terms.forEach((t) => t.items.forEach((i) => { if (i.nonCredit) return; units.total += i.units || 0; if (i.doneBy) units.done += i.units || 0; }));
    return { terms, nextTermIndex: firstOpen, units };
  };

  /** Plain-text curriculum format → curriculum object.
   *  # Name | School
   *  == 1st Year · 1st Sem
   *  CS 11 | Computer Programming I | 3 | prereq
   *  [GE] Socsci 1/Socsci 2 | 3      ← slot with choices
   *  [PE] PE | 2                      ← slot matched by kind
   */
  C.parseCurriculumText = function (text) {
    const curr = { id: "custom-" + Date.now().toString(36), name: "Custom curriculum", school: "", terms: [], courses: {} };
    let term = null;
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("//")) continue;
      if (line.startsWith("#")) { const [n, s] = line.slice(1).split("|").map((x) => x.trim()); curr.name = n || curr.name; curr.school = s || ""; continue; }
      if (line.startsWith("==")) { term = { label: line.replace(/^=+/, "").trim(), items: [] }; curr.terms.push(term); continue; }
      if (!term) { term = { label: "Term 1", items: [] }; curr.terms.push(term); }
      const kindM = line.match(/^\[(\w+)\]\s*(.*)$/);
      const body = kindM ? kindM[2] : line;
      const cols = body.split("|").map((x) => x.trim());
      if (kindM) {
        const kind = kindM[1].toLowerCase();
        const label = cols[0];
        const units = parseFloat(cols[1]) || 0;
        const item = { label, kind, units };
        if (kind === "pe") item.match = "^PE\\b";
        else if (kind === "nstp") item.match = "^(NSTP|CWTS|LTS|ROTC|MS)\\b";
        else if (/\//.test(label) || /\d/.test(label)) item.any = label.replace(/^[^(]*\(|\)$/g, "").split("/").map((x) => x.trim());
        else if (cols[2]) item.match = cols[2];
        term.items.push(item);
      } else {
        const [code, title, units, prereq] = cols;
        term.items.push({ code, units: parseFloat(units) || 0, kind: "major" });
        curr.courses[code] = { title: title || "", units: parseFloat(units) || 0, prereq: prereq || "" };
      }
    }
    return curr;
  };

  /** Fill defaults (PE/NSTP matching, units) so hand-made or AI-made curricula behave like the presets. */
  C.normalizeCurriculum = function (c) {
    c = JSON.parse(JSON.stringify(c || {}));
    c.id = c.id && !/^upd-/.test(c.id) ? c.id : "custom-" + Date.now().toString(36);
    c.name = c.name || "My curriculum";
    c.terms = (c.terms || []).map((t, i) => ({ label: String(t.label || "Term " + (i + 1)), items: (t.items || []).map((it) => {
      const o = Object.assign({}, it);
      o.units = +o.units || 0;
      o.kind = (o.kind || (o.code ? "major" : "ge")).toLowerCase();
      if (o.code) o.code = String(o.code).replace(/\s+/g, " ").trim();
      if (o.kind === "pe") { o.match = o.match || "^PE\\b"; o.nonCredit = true; o.label = o.label || "PE"; delete o.code; }
      if (o.kind === "nstp") { o.match = o.match || "^(NSTP|CWTS|LTS|ROTC|MS)\\b"; o.nonCredit = true; o.label = o.label || "NSTP"; delete o.code; }
      if (o.anyCourse) { delete o.any; delete o.anyGE; }
      if (!o.code && !o.label) o.label = "Slot";
      return o;
    }) }));
    c.courses = c.courses || {};
    c.terms.forEach((t) => t.items.forEach((i) => { if (i.code && !c.courses[i.code]) c.courses[i.code] = { title: i.title || "", units: i.units }; if (i.code) delete i.title; }));
    return c;
  };
  /** Sanity-check a curriculum: {errors:[], warnings:[], summary} */
  C.validateCurriculum = function (c) {
    const errors = [], warnings = [];
    if (!c || !Array.isArray(c.terms) || !c.terms.length) return { errors: ["No terms found."], warnings, summary: "" };
    const seen = {}, codes = new Set();
    let n = 0, units = 0;
    c.terms.forEach((t) => (t.items || []).forEach((i) => {
      n++; units += i.nonCredit ? 0 : +i.units || 0;
      if (i.code) {
        if (!/^[A-Za-z][A-Za-z .]*\s?\d/.test(i.code)) warnings.push(`"${i.code}" doesn't look like a course code.`);
        if (seen[C.codeKey(i.code)]) warnings.push(`${i.code} appears twice (${seen[C.codeKey(i.code)]} and ${t.label}).`);
        seen[C.codeKey(i.code)] = t.label; codes.add(C.codeKey(i.code));
      }
      if (!(+i.units) && !i.nonCredit) warnings.push(`${i.code || i.label} (${t.label}) has no units.`);
    }));
    Object.entries(c.courses || {}).forEach(([code, info]) => C.parsePrereq(info.prereq).forEach((g) => g.forEach((x) => {
      if (!/^(COI|SS|JS|SrS|Junior Standing|Senior Standing|consent.*)$/i.test(x) && !codes.has(C.codeKey(x)) && /\d/.test(x)) warnings.push(`${code} needs ${x}, which isn't in this curriculum (fine if it's from another program).`);
    })));
    return { errors, warnings: warnings.slice(0, 30), summary: `${c.terms.length} terms · ${n} items · ${units} academic units` };
  };

  C.AI_PROMPT = [
    "Convert the curriculum checklist below into JSON for a class-planning app called Cutoff.",
    "Output ONLY the JSON, no explanation. Do not invent anything: if a title, unit count or prerequisite isn't in the checklist, leave it out.",
    "",
    "Format:",
    "{",
    '  "name": "BS Something",',
    '  "school": "UP Diliman · College/Department",',
    '  "crs": { "program": "BS Something", "units": "DEPT" },',
    '  "majors": ["MAJ"],',
    '  "terms": [',
    '    { "label": "1st Year · 1st Sem", "items": [',
    '      { "code": "Math 21", "units": 4, "kind": "major" },',
    '      { "code": "Kas 1", "units": 3, "kind": "ge" },',
    '      { "label": "GE (Soc Sci 1 / Soc Sci 2)", "units": 3, "kind": "ge", "any": ["Soc Sci 1", "Soc Sci 2"] },',
    '      { "label": "GE (Free choice)", "units": 3, "kind": "ge", "anyGE": true },',
    '      { "label": "Major elective", "units": 3, "kind": "elective", "any": ["CS 120", "CS 130"] },',
    '      { "label": "Free elective", "units": 3, "kind": "elective", "anyCourse": true },',
    '      { "label": "PE", "units": 2, "kind": "pe" },',
    '      { "label": "NSTP", "units": 3, "kind": "nstp" }',
    "    ] }",
    "  ],",
    '  "courses": {',
    '    "Math 22": { "title": "Elementary Analysis II", "units": 4, "prereq": "Math 21" }',
    "  }",
    "}",
    "",
    "Rules:",
    "- \"majors\": the course prefixes of the program's own department (e.g. [\"Econ\"] for BS Economics). \"crs\": the program and unit codes as CRS writes them in class restrictions (\"For: BS (Stat)\", \"For: SE\"); leave blank if unsure.",
    "- One entry in \"terms\" per semester/midyear, in order, with the label as written (e.g. \"2nd Year · 1st Sem\", \"Midyear\").",
    "- A fixed course gets \"code\" (written like \"CS 12\", \"Soc Sci 1\"). A choice gets \"label\" plus \"any\" (list), \"anyGE\": true, or \"anyCourse\": true.",
    "- kind is one of: major, ge, elective, pe, nstp.",
    "- In \"courses\", give every course its title, units and prerequisites as written. In prereq, a comma means AND and a slash means OR (\"CS 12, CS 31\", \"CS 32/COI\").",
    "- Footnote marks stuck to codes (like \"Math 21¹\" or \"CS 1982\" for CS 198 with footnote 2) must be removed.",
    "",
    "Checklist:",
    "<paste your curriculum checklist here>",
  ].join("\n");

  /* ───────────── migration from Block & Tackle ───────────── */

  C.migrateBlockTackle = function (bt) {
    const lib = bt.library || bt;
    const sections = {};
    const meta = {};
    Object.values(lib.courses || {}).forEach((c) => (meta[c.id] = c));
    const counters = {};
    Object.values(lib.sections || {}).forEach((s) => {
      const c = meta[s.courseId] || { code: "?", title: "" };
      const comp = s.type === "lab" ? "lab" : "lec";
      const base = (comp === "lab" ? "Lab " : "") + (s.days && s.start ? C.dayAbbrev(s.days) + " " + C.fmtTime(s.start) : "TBA");
      const key = c.code + "|" + base;
      counters[key] = (counters[key] || 0) + 1;
      const name = counters[key] > 1 ? base + " #" + counters[key] : base;
      const sl = C.parseSlots(s.slots);
      sections[s.id] = {
        id: s.id, classCode: "", course: c.code, name, parent: null,
        fullName: c.code + " " + name, title: c.title || "", credits: +s.units || 0, nonCredit: false,
        component: comp,
        meetings: s.days && s.start ? [{ days: s.days, start: s.start, end: s.end, kind: comp, room: s.room || "" }] : [],
        tba: !(s.days && s.start), instructor: s.professor || "", mode: "", restrictions: "", remarks: (s.blocks || []).join(", "),
        slots: sl, crsConflicts: "", crsLink: "", seenAt: Date.now(), source: "blocktackle",
      };
    });
    const courseMeta = {};
    Object.values(lib.courses || {}).forEach((c) => (courseMeta[c.code] = { title: c.title, color: c.color, kind: c.category }));
    return { sections, courseMeta };
  };

  /* ───────────── exports ───────────── */

  C.toICS = function (options, opts) {
    opts = opts || {};
    const start = opts.firstDay ? new Date(opts.firstDay + "T00:00:00") : null;
    const until = opts.lastDay ? opts.lastDay.replace(/-/g, "") + "T235959" : null;
    const BY = { Mon: "MO", Tue: "TU", Wed: "WE", Thu: "TH", Fri: "FR", Sat: "SA", Sun: "SU" };
    const pad = (n) => String(n).padStart(2, "0");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cutoff//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VTIMEZONE", "TZID:Asia/Manila", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0800", "TZOFFSETTO:+0800", "END:STANDARD", "END:VTIMEZONE"];
    const base = start || new Date();
    options.forEach((o) => o.meetings.forEach((m, i) => {
      // first date on/after base that matches one of the meeting days
      const d = new Date(base);
      for (let k = 0; k < 7; k++) { if (m.days.includes(DAYS[(d.getDay() + 6) % 7])) break; d.setDate(d.getDate() + 1); }
      const ds = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
      lines.push("BEGIN:VEVENT",
        "UID:" + o.key + "-" + i + "@cutoff",
        "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z",
        "SUMMARY:" + o.course + " " + (m.kind ? m.kind.toUpperCase() + " " : "") + "(" + o.label + ")",
        "DTSTART;TZID=Asia/Manila:" + ds + "T" + m.start.replace(":", "") + "00",
        "DTEND;TZID=Asia/Manila:" + ds + "T" + m.end.replace(":", "") + "00",
        "RRULE:FREQ=WEEKLY;BYDAY=" + m.days.map((x) => BY[x]).join(",") + (until ? ";UNTIL=" + until : ""),
        "LOCATION:" + (m.room || "").replace(/[,;]/g, " "),
        "DESCRIPTION:" + [o.fullName, o.instructor, o.classCodes.join(" ")].filter(Boolean).join(" · ").replace(/[,;]/g, " "),
        "END:VEVENT");
    }));
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  };

  C.cheatSheet = function (options, h24) {
    return options.map((o) =>
      [o.classCodes.join(" + ") || "—", o.fullName, o.meetings.map((m) => C.dayAbbrev(m.days) + " " + C.fmtRange(m.start, m.end, h24)).join("; "), o.instructor].join("\t")
    ).join("\n");
  };

  /* ───────────── colours ───────────── */
  C.PALETTE = ["#E8402C", "#1F6FEB", "#F2B705", "#14A05B", "#8E44C9", "#F07D1E", "#0FA3B1", "#D6338A", "#6B8E23", "#8A5A3C", "#3D4ED8", "#C0392B"];
  C.inkOn = function (hex) {
    const h = hex.replace("#", "");
    const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
    const L = (x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
    const lum = 0.2126 * L(r) + 0.7152 * L(g) + 0.0722 * L(b);
    return lum > 0.34 ? "#111111" : "#FFFFFF";
  };

  C.uid = (p) => (p || "id") + "_" + Math.random().toString(36).slice(2, 9);

  root.Cutoff = C;
  if (typeof module !== "undefined") module.exports = C;
})(typeof globalThis !== "undefined" ? globalThis : this);
