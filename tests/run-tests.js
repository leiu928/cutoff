// node tests/run-tests.js   (needs jsdom: NODE_PATH pointing at a node_modules with jsdom)
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const { JSDOM } = require("jsdom");
const C = require(path.join(__dirname, "../core/cutoff-core.js"));
require(path.join(__dirname, "../presets/curricula.js"));

let pass = 0;
const t = (name, fn) => { try { fn(); pass++; console.log("ok  ", name); } catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; } };

t("meeting: TTh 8:30-9:30AM lec", () => {
  const m = C.parseMeetings("TTh 8:30-9:30AM lec AECH-Accenture Rm");
  assert.deepStrictEqual(m[0].days, ["Tue", "Thu"]);
  assert.strictEqual(m[0].start, "08:30"); assert.strictEqual(m[0].end, "09:30");
  assert.strictEqual(m[0].kind, "lec"); assert.strictEqual(m[0].room, "AECH-Accenture Rm");
});
t("meeting: 11:30-1PM crosses noon", () => { const m = C.parseMeetings("WF 11:30-1PM lec X")[0]; assert.strictEqual(m.start, "11:30"); assert.strictEqual(m.end, "13:00"); });
t("meeting: 10AM-12PM", () => { const m = C.parseMeetings("S 10AM-12PM PE TBA")[0]; assert.deepStrictEqual([m.days, m.start, m.end, m.kind], [["Sat"], "10:00", "12:00", "pe"]); });
t("meeting: 1-3PM", () => { const m = C.parseMeetings("T 1-3PM PE TBA")[0]; assert.deepStrictEqual([m.start, m.end], ["13:00", "15:00"]); });
t("meeting: 12-1PM", () => { const m = C.parseMeetings("M 12-1PM lec X")[0]; assert.deepStrictEqual([m.start, m.end], ["12:00", "13:00"]); });
t("meeting: two meetings joined by ;", () => { const m = C.parseMeetings("TTh 10-11AM lec A; M 7-10AM lab B"); assert.strictEqual(m.length, 2); assert.strictEqual(m[1].kind, "lab"); });
t("meeting: TBA → none", () => assert.strictEqual(C.parseMeetings("TBA").length, 0));
t("split: CS 11 THD/MUV1", () => assert.deepStrictEqual(C.splitClassName("CS 11 THD/MUV1"), { course: "CS 11", name: "THD/MUV1", parent: "THD" }));
t("split: PE 2 AD-ST WFC", () => assert.strictEqual(C.splitClassName("PE 2 AD-ST WFC").course, "PE 2"));
t("split: Physics 71.1 WFX-1", () => assert.strictEqual(C.splitClassName("Physics 71.1 WFX-1").course, "Physics 71.1"));
t("split: Soc Sci 1 THX", () => assert.strictEqual(C.splitClassName("Soc Sci 1 THX").course, "Soc Sci 1"));
t("slots + risk", () => {
  const s = C.parseSlots("20 / 20 / 192");
  assert.deepStrictEqual(s, { avail: 20, total: 20, demand: 192 });
  assert.strictEqual(C.risk(s).level, "risky");
  assert.strictEqual(C.risk({ avail: 25, total: 25, demand: 20 }).level, "open");
  assert.strictEqual(C.risk({ avail: 0, total: 25, demand: 20 }).level, "full");
});

// ── real CRS capture ──
const html = fs.readFileSync(path.join(__dirname, "fixtures/crs-pe2-preenlist.html"), "utf8");
const doc = new JSDOM(html, { url: "https://crs.upd.edu.ph/fpreenlistment/class_search/1872" }).window.document;
const secs = C.parseCRSDocument(doc, { now: 1 });
t("CRS capture: 73 PE 2 rows parsed", () => { assert.strictEqual(secs.length, 73); assert.ok(secs.every((s) => s.course === "PE 2")); });
t("CRS capture: no student identity leaks into sections", () => {
  const blob = JSON.stringify(secs);
  assert.ok(!/200012345|DELA CRUZ/.test(blob)); // the page header (name, student number) is never read
});
t("CRS capture: row details", () => {
  const s = secs.find((x) => x.classCode === "25021");
  assert.strictEqual(s.fullName, "PE 2 AKD TIJ"); assert.strictEqual(s.title, "Aikido");
  assert.strictEqual(s.credits, 2); assert.strictEqual(s.nonCredit, true);
  assert.deepStrictEqual(s.meetings[0].days, ["Tue"]); assert.strictEqual(s.meetings[0].start, "13:00");
  assert.strictEqual(s.instructor, "INSTRUCTOR, P"); assert.ok(/F2F/.test(s.mode));
  assert.deepStrictEqual(s.slots, { avail: 24, total: 24, demand: 82 });
  assert.strictEqual(s.crsConflicts, "Math 21 XYZW");
  assert.ok(/enlist\/497568$/.test(s.crsLink));
});
t("CRS capture: every row has a meeting", () => assert.ok(secs.every((s) => s.meetings.length === 1)));

// ── bundles from a synthetic regular-registration style table ──
const synth = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule / Instructor</th><th>Available Slots / Total Slots / Demand</th><th>Action</th></tr></thead><tbody>
<tr><td>54561</td><td><strong>CS 11 THD</strong><br>Computer Programming I</td><td>3.0</td><td>TTh 10-11AM lec AECH-Accenture Rm<br>CONCEALED</td><td>25 / 25 / 84</td><td></td></tr>
<tr><td>54562</td><td><strong>CS 11 THD/MUV1</strong></td><td>0.0</td><td>M 10AM-1PM lab AECH-TL3<br>CONCEALED</td><td>5 / 5 / 40</td><td></td></tr>
<tr><td>54563</td><td><strong>CS 11 THD/MUV2</strong></td><td>0.0</td><td>M 1-4PM lab AECH-TL3<br>CONCEALED</td><td>5 / 5 / 3</td><td></td></tr>
<tr><td>54564</td><td><strong>CS 12 WFX</strong></td><td>3.0</td><td>WF 2:30-4PM lec X; Th 1-4PM lab Y<br>DOE, JANE</td><td>0 / 20 / 50</td><td></td></tr>
</tbody></table>`;
const sdoc = new JSDOM(synth).window.document;
const ss = C.parseCRSDocument(sdoc);
const cat = { sections: {} }; C.mergeSections(cat, ss);
t("bundles: CS 11 → 2 options, each lec+lab", () => {
  const o = C.optionsFor(cat.sections, "CS 11");
  assert.strictEqual(o.length, 2);
  assert.strictEqual(o[0].meetings.length, 2); assert.strictEqual(o[0].units, 3);
  assert.deepStrictEqual(o[0].classCodes, ["54561", "54562"]);
});
t("multi-meeting section", () => { const o = C.optionsFor(cat.sections, "CS 12")[0]; assert.strictEqual(o.meetings.length, 2); assert.strictEqual(C.risk(o.slots).level, "full"); });

// ── migration + solver on first-sem data ──
const bt = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/blocktackle-1s2627.json"), "utf8"));
const mig = C.migrateBlockTackle(bt);
t("migrate: 76 sections", () => assert.strictEqual(Object.keys(mig.sections).length, 76));
t("migrate: CS 11 crosses lec × lab", () => { const o = C.optionsFor(mig.sections, "CS 11"); assert.ok(o.length > 5); assert.ok(o.every((x) => x.parts.length === 2)); });
const courses = ["CS 10", "CS 11", "CS 30", "Math 21", "Kas 1", "Philo 1"].map((code) => ({ code, required: true }));
const t0 = Date.now();
const res = C.solve(mig.sections, courses, { avoidFull: false });
t("solver: finds conflict-free plans fast", () => {
  assert.ok(res.results.length > 0, "no results");
  for (const r of res.results) assert.strictEqual(C.planConflicts(r.options).length, 0);
  assert.ok(Date.now() - t0 < 4000);
});
console.log("     solver explored", res.explored, "nodes,", res.results.length, "results, best", res.results[0] && res.results[0].total.toFixed(1), "in", Date.now() - t0, "ms");
t("solver: hard busy block respected", () => {
  const busy = [{ label: "Lib", days: ["Wed", "Fri"], start: "08:00", end: "12:00", hard: true }];
  const r = C.solve(mig.sections, courses, { busy, avoidFull: false });
  for (const x of r.results) assert.strictEqual(C.busyConflicts(x.options.flatMap((o) => o.meetings).length ? [].concat(...x.options.map((o) => o.meetings)) : [], busy).length, 0);
});
t("solver: optional course can be skipped", () => {
  const r = C.solve(mig.sections, [{ code: "CS 10", required: true }, { code: "Nope 1", required: false }]);
  assert.ok(r.results.length && r.pending.includes("Nope 1"));
});
t("ics export", () => { const ics = C.toICS(res.results[0].options, { firstDay: "2027-01-25", lastDay: "2027-05-20" }); assert.ok(/RRULE:FREQ=WEEKLY;BYDAY=/.test(ics)); });

// ── curriculum ──
const curr = C.PRESETS["upd-bscs-2018"];
t("curriculum: after 1st sem, CS 12 & CS 31 ready, CS 32 blocked", () => {
  const passed = ["Kas 1", "Philo 1", "CS 10", "CS 11", "CS 30", "Math 21", "PE 2"];
  const p = C.curriculumProgress(curr, passed);
  assert.strictEqual(p.nextTermIndex, 1);
  const s = new Set(passed.map(C.normCode));
  assert.strictEqual(C.courseStatus(curr, "CS 12", s).state, "ready");
  assert.strictEqual(C.courseStatus(curr, "CS 31", s).state, "ready");
  assert.deepStrictEqual(C.courseStatus(curr, "CS 32", s).missing, ["CS 12", "CS 31"]);
  assert.strictEqual(p.terms[0].items.find((i) => i.kind === "pe").doneBy, "PE 2");
});
t("curriculum: COI is a note, not a blocker", () => { const s = C.courseStatus(curr, "CS 180", new Set(["CS 33"])); assert.strictEqual(s.state, "soft"); });
t("curriculum text format", () => {
  const c = C.parseCurriculumText(C.CURRICULUM_TEXT_EXAMPLE);
  assert.strictEqual(c.terms.length, 2); assert.strictEqual(c.courses["Math 22"].prereq, "Math 21");
  assert.ok(c.terms[1].items.some((i) => i.any && i.any.includes("Socsci 2")));
});
t("text paste fallback", () => {
  const txt = "25021\tPE 2 AKD TIJ\nAikido\t(2.0)\tT 1-3PM PE TBA\nF2F: fully f2f\nINSTRUCTOR, P\t\tMath 21 XYZW\t24 / 24 / 82\tAdd to my desired classes\n25022\tPE 2 AKD TKL\nAikido\t(2.0)\tT 3-5PM PE TBA\nF2F: fully f2f\nINSTRUCTOR, P\t\t\t24 / 24 / 119";
  const r = C.parseCRSText(txt);
  assert.strictEqual(r.length, 2); assert.strictEqual(r[0].meetings[0].start, "13:00"); assert.strictEqual(r[1].slots.demand, 119);
});
t("Freshman block pools: held for the block, demand counted per pool", () => {
  const H = `<table id="tbl_schedule"><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule<br>Instructor<br>Mode of Delivery</th><th>Remarks</th><th>Enlisting Unit : Block<br><b>Block Remarks</b></th><th>Available Slots /<br>Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead>
  <tbody><tr><td rowspan="2">39213</td><td rowspan="2">Math 22 THW-WW-1</td><td rowspan="2">4.0</td><td rowspan="2">W 1-2PM lec TBA; TTh 1-2:30PM lec MB 301<br>CONCEALED</td><td rowspan="2">Prerequisite: Math 21</td><td>MATH: A1<br><em>For new first year BS Math students</em></td><td><strong>18</strong> / 18</td><td>18</td><td></td></tr>
  <tr><td>MATH<br><em></em></td><td><strong>2</strong> / 2</td><td>51</td><td></td></tr></tbody>
  <tbody><tr><td rowspan="3">39221</td><td rowspan="3">Math 22 THX-WX-1</td><td rowspan="3">4.0</td><td rowspan="3">TTh 2:30-4PM lec MB 301; W 3-4PM lec TBA<br>CONCEALED</td><td rowspan="3"></td><td>MATH: A3.1<br><em>For new first year BS Math students</em></td><td><strong>13</strong> / 13</td><td>17</td><td></td></tr>
  <tr><td>MATH: A3.2<br><em>For new first year BS Math students</em></td><td><strong>5</strong> / 5</td><td>9</td><td></td></tr>
  <tr><td>MATH<br><em></em></td><td><strong>2</strong> / 2</td><td>42</td><td></td></tr></tbody></table>`;
  const secs = C.parseCRSDocument(new JSDOM(H).window.document);
  assert.strictEqual(secs.length, 2);
  const a = secs[0], b = secs[1];
  assert.deepStrictEqual(a.pools.map((p) => p.block || ""), ["A1", ""]);
  assert.deepStrictEqual(b.pools.map((p) => p.block || ""), ["A3.1", "A3.2", ""]);
  C.setWho({ program: "BS CS" });
  const sa = C.slotsFor(a);
  assert.strictEqual(sa.avail, 2); assert.strictEqual(sa.total, 2); assert.strictEqual(sa.demand, 51);
  assert.ok(sa.others.includes("block A1"));
  const sb = C.slotsFor(b);
  assert.strictEqual(sb.total, 2); assert.strictEqual(sb.demand, 42); assert.strictEqual(sb.reservedN, 18);
  assert.ok(/Block A1/.test(C.restrictionText(a)));
  // shared demand (one number for the whole class) still works
  const shared = { slots: { avail: 20, total: 20, demand: 138 }, pools: [{ unit: "MATH", avail: 5, total: 5, demand: 138, restr: "" }, { unit: "MBBP", avail: 15, total: 15, demand: null, restr: "For: MBBP" }] };
  assert.strictEqual(C.slotsFor(shared).demand, 138);
  C.setWho({});
});
t("Preenlistment block rows are not lab pairs", () => {
  const html = `<table><thead><tr><th>Class Code</th><th>Class Prerequisites</th><th>Credits</th><th>Schedule / Room Instructors Mode of Delivery</th><th>Remarks</th><th>Restrictions</th><th>Available / Total Slots | Demand</th><th>Action</th></tr></thead><tbody>
  <tr><td><br><br>14511<br><br><br>39265<br><br><br>39213<br><br><br></td>
  <td><span class="B">B</span> <em>A1</em><br><br><strong>Eng 13 WFV-1</strong><br><br><strong>Math 108 TWHFX</strong><br><br><strong>Math 22 THW-WW-1</strong><br><br></td>
  <td>3.0<br><br><br>4.0<br><br><br>4.0</td>
  <td>WF 11:30AM-1PM lec CAL 509<br>INSTRUCTOR, X<br><br>TWThF 2:45-3:45PM lec MB 108<br>Concealed<br><br>W 1-2PM lec TBA; TTh 1-2:30PM lec MB 301<br>Concealed</td>
  <td>For new first year BS Math students</td><td></td><td>18 / 18 | 19</td><td>Add to my desired classes</td></tr></tbody></table>`;
  assert.strictEqual(C.parsePairs(new JSDOM(html).window.document).length, 0);
});
t("PE enlist list follows your preferred PEs: only these, in your order", () => {
  const head = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule</th><th>Remarks</th><th>Enlisting Unit</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>`;
  const r = (code, name, sched, av, dem) => `<tr><td>${code}</td><td>${name}</td><td>2.0</td><td>${sched}<br>INSTRUCTOR, X</td><td></td><td>DPE</td><td><strong>${av}</strong> / ${av}</td><td>${dem}</td><td></td></tr>`;
  const html = head + [
    r(71001, "PE 2 CPW MAB", "M 7-9AM PE TBA", 20, 140), r(71002, "PE 2 AR MAB", "M 7-9AM PE TBA", 20, 400),
    r(71003, "PE 2 BD WFB", "WF 8-9AM PE TBA", 24, 190), r(71004, "PE 2 CH SBC", "S 8-10AM PE TBA", 20, 70),
    r(71005, "PE 2 OBS THB", "TTh 8-9AM PE TBA", 25, 40), r(71006, "PE 2 LD TAB", "T 7-9AM PE TBA", 25, 5),
    r(71007, "PE 2 MJ FEG", "F 11AM-1PM PE TBA", 25, 3), r(71008, "PE 2 CH WCD", "W 9-11AM PE TBA", 20, 44),
  ].join("") + "</tbody></table>";
  const sections = {}; C.parseCRSDocument(new JSDOM(html).window.document).forEach((x) => (sections[x.id] = x));
  const pe = { acts: ["CPW", "BD", "CH", "BW-T", "OBS", "FB"], only: true };
  const L = C.enlistList(sections, [{ code: "PE 2", pick: "71001" }], { prefs: Object.assign({}, C.DEFAULT_PREFS, { pe }) });
  const acts = L.rows.map((x) => C.peActivity(x.option));
  assert.ok(!acts.includes("LD") && !acts.includes("MJ") && !acts.includes("AR"), "only these: " + acts.join(","));
  assert.deepStrictEqual(acts, ["CPW", "BD", "CH", "CH", "OBS"]);
  // "prefer these": the others may come, but after all of yours
  const L2 = C.enlistList(sections, [{ code: "PE 2", pick: "71001" }], { prefs: Object.assign({}, C.DEFAULT_PREFS, { pe: { acts: pe.acts, only: false } }) });
  const a2 = L2.rows.map((x) => C.peActivity(x.option));
  assert.deepStrictEqual(a2.slice(0, 5), ["CPW", "BD", "CH", "CH", "OBS"]);
  assert.ok(a2.includes("LD"));
});
t("Enlist list never clashes with classes you already won", () => {
  const head = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule</th><th>Remarks</th><th>Enlisting Unit</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>`;
  const r = (code, name, sched, av, dem) => `<tr><td>${code}</td><td>${name}</td><td>2.0</td><td>${sched}<br>INSTRUCTOR, X</td><td></td><td>DPE</td><td><strong>${av}</strong> / ${av}</td><td>${dem}</td><td></td></tr>`;
  const html = head + [
    r(81001, "PE 2 CH THE", "TTh 11AM-12PM PE TBA", 20, 60), r(81002, "PE 2 CH SBC", "S 8-10AM PE TBA", 20, 70),
    r(81003, "PE 2 CH WCD", "W 9-11AM PE TBA", 20, 44), r(82001, "Soc Sci 1 THU-7", "TTh 10-11:30AM lec PH 207", 40, 30),
  ].join("") + "</tbody></table>";
  const sections = {}; C.parseCRSDocument(new JSDOM(html).window.document).forEach((x) => (sections[x.id] = x));
  const got = C.optionsFor(sections, "Soc Sci 1")[0];
  const L = C.enlistList(sections, [{ code: "PE 2", pick: "81001" }], { fixed: [got], prefs: C.DEFAULT_PREFS });
  const codes = L.rows.map((x) => x.code);
  assert.ok(!codes.includes("81001"), codes.join(","));
  assert.ok(codes.includes("81002") && codes.includes("81003"));
  assert.ok(L.warnings.some((w) => /already have/.test(w)));
  // every section clashes: say so
  const L2 = C.enlistList(sections, [{ code: "PE 2", pick: "81001" }], { fixed: [got, C.optionsFor(sections, "PE 2").find((o) => o.key === "81002"), C.optionsFor(sections, "PE 2").find((o) => o.key === "81003")].map((o) => Object.assign({}, o, { course: "X" })), prefs: C.DEFAULT_PREFS });
  assert.strictEqual(L2.rows.length, 0);
  assert.ok(L2.warnings.some((w) => /No open section of PE 2/.test(w)), L2.warnings.join(";"));
});
t("Round 2: several missed courses, listed around the classes you won", () => {
  const head = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule</th><th>Remarks</th><th>Enlisting Unit</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>`;
  const r = (code, name, units, sched, av, dem) => `<tr><td>${code}</td><td>${name}</td><td>${units}</td><td>${sched}<br>INSTRUCTOR, X</td><td></td><td>U</td><td><strong>${av}</strong> / ${av}</td><td>${dem}</td><td></td></tr>`;
  const html = head + [
    // won in round 1
    r(90001, "CS 31 WFU2", "3.0", "WF 10-11:30AM lec AECH 1", 30, 30), r(90002, "Soc Sci 1 THU-7", "3.0", "TTh 10-11:30AM lec PH 207", 40, 40),
    // missed: Math 22, Physics 71, PE 2
    r(91001, "Math 22 THW-WW-7", "4.0", "TTh 1-2:30PM lec MB 307; W 1-2PM lec TBA", 20, 90), r(91002, "Math 22 THV-WV-3", "4.0", "TTh 11:30AM-1PM lec MB 303; W 12-1PM lec TBA", 20, 40),
    r(91003, "Math 22 WFX", "4.0", "WF 10-11:30AM lec MB 301; M 3-4PM lec TBA", 20, 10), r(91004, "Math 22 THX-WX-1", "4.0", "TTh 2:30-4PM lec MB 301; W 3-4PM lec TBA", 20, 50),
    r(92001, "Physics 71 THX-FX-2", "4.0", "TTh 2:30-4PM lec NIP F204; F 2:30-4PM disc NIP", 25, 60), r(92002, "Physics 71 MWY", "4.0", "MW 4-5:30PM lec NIP F204; F 4-5:30PM disc NIP", 25, 30),
    r(93001, "PE 2 CH THE", "2.0", "TTh 11AM-12PM PE TBA", 20, 60), r(93002, "PE 2 CH SBC", "2.0", "S 8-10AM PE TBA", 20, 70),
    r(93003, "PE 2 BD WFB", "2.0", "WF 8-9AM PE TBA", 24, 190), r(93004, "PE 2 OBS THB", "2.0", "TTh 8-9AM PE TBA", 25, 40),
    r(93005, "PE 2 CH WEG", "2.0", "W 11AM-1PM PE TBA", 20, 30),
  ].join("") + "</tbody></table>";
  const sections = {}; C.parseCRSDocument(new JSDOM(html).window.document).forEach((x) => (sections[x.id] = x));
  const opt = (course, key) => C.optionsFor(sections, course).find((o) => o.key === key);
  const fixed = [opt("CS 31", "90001"), opt("Soc Sci 1", "90002")];
  const prefs = Object.assign({}, C.DEFAULT_PREFS, { peBuffer: { minutes: 30, hard: true }, pe: { acts: ["CH", "BD", "OBS"], only: true } });
  const L = C.enlistList(sections, [{ code: "Math 22", pick: "91001" }, { code: "Physics 71", pick: "92002" }, { code: "PE 2", pick: "93002" }], { fixed, prefs, isMajor: () => false });
  // nothing clashes with what you won (overlap, or under 30 min next to PE)
  L.rows.forEach((x) => assert.ok(C.compatible(x.option, fixed, prefs.peBuffer), x.code + " clashes with a class you have"));
  const codes = L.rows.map((x) => x.code);
  assert.ok(!codes.includes("93001"), "PE CH THE overlaps Soc Sci");       // the case from your screenshot
  assert.ok(!codes.includes("91003"), "Math 22 WFX overlaps CS 31");
  assert.ok(!codes.includes("93005"), "PE right after CS 31 / near Soc Sci, under 30 min");
  // every missed course is on the list, picks first
  ["Math 22", "Physics 71", "PE 2"].forEach((c) => assert.ok(L.rows.some((x) => x.course === c), c + " missing"));
  assert.deepStrictEqual(L.rows.slice(0, 3).map((x) => x.role), ["pick", "pick", "pick"]);
  // a backup may clash with another missed course's pick (CRS keeps the higher one) but never ranks above it
  L.rows.forEach((x, i) => { if (x.role !== "pick") L.rows.slice(0, 3).forEach((pk) => { if (pk.course !== x.course && C.meetingsOverlap(pk.option.meetings, x.option.meetings)) assert.ok(i > 2); }); });
  // units: 6 won + 4 + 4 + 2 = 16, no warning; outcomes never pass 21 with what you have
  assert.strictEqual(L.units, 16); assert.ok(!L.warnings.length, L.warnings.join(";"));
  const sim = C.simulateEnlist(L.rows, { runs: 3000, maxUnits: 21 - 6 });
  sim.forEach((o) => {
    assert.ok(o.options.reduce((a, x) => a + x.units, 0) <= 15);
    o.options.forEach((x) => assert.ok(C.compatible(x, fixed, null)));
    const cs = o.options.map((x) => x.course); assert.strictEqual(new Set(cs).size, cs.length);
  });
});
t("Enlist list holds up on random term data (300 cases)", () => {
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const DAYS = ["M", "T", "W", "Th", "F", "S", "MW", "TTh", "WF"];
  const ACTS = ["CH", "BD", "OBS", "AR", "LD", "RF"];
  const fmt = (h) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); const ap = hh >= 12 ? "PM" : "AM"; const h12 = ((hh + 11) % 12) + 1; return h12 + (mm ? ":" + String(mm).padStart(2, "0") : "") + ap; };
  const head = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule</th><th>Remarks</th><th>Enlisting Unit</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>`;
  for (let k = 0; k < 300; k++) {
    let id = 10000, rows = [];
    const courses = ["Math 22", "Physics 71", "Eng 13", "PE 2"];
    for (const c of courses) {
      const n = 2 + Math.floor(rnd() * 7);
      for (let i = 0; i < n; i++) {
        const st = 7 + Math.floor(rnd() * 18) / 2, len = c === "PE 2" ? pick([1, 2]) : pick([1, 1.5, 3]);
        const name = c === "PE 2" ? `PE 2 ${pick(ACTS)} S${i}` : `${c} S${i}`;
        const av = Math.floor(rnd() * 30), dem = Math.floor(rnd() * 200);
        rows.push(`<tr><td>${id++}</td><td>${name}</td><td>${c === "PE 2" ? "2.0" : "3.0"}</td><td>${pick(DAYS)} ${fmt(st)}-${fmt(st + len)} lec TBA<br>X</td><td></td><td>U</td><td><strong>${av}</strong> / ${Math.max(av, 1)}</td><td>${dem}</td><td></td></tr>`);
      }
    }
    const sections = {}; C.parseCRSDocument(new JSDOM(head + rows.join("") + "</tbody></table>").window.document).forEach((x) => (sections[x.id] = x));
    // first course is already won; the rest are wanted with a random pick
    const won = C.optionsFor(sections, courses[0]);
    if (!won.length) continue;
    const fixed = [pick(won)];
    const want = courses.slice(1).map((c) => { const o = C.optionsFor(sections, c); return o.length ? { code: c, pick: pick(o).key } : null; }).filter(Boolean);
    const only = rnd() < 0.5, acts = ACTS.slice(0, 1 + Math.floor(rnd() * 3));
    const prefs = Object.assign({}, C.DEFAULT_PREFS, { peBuffer: { minutes: 30, hard: rnd() < 0.5 }, pe: { acts, only } });
    const max = 5 + Math.floor(rnd() * 16);
    const L = C.enlistList(sections, want, { fixed, prefs, maxClasses: max });
    const keys = L.rows.map((x) => x.option.key);
    assert.strictEqual(new Set(keys).size, keys.length, "duplicate class");
    assert.ok(L.rows.length <= max, "over the cap");
    L.rows.forEach((x, i) => {
      assert.strictEqual(x.rank, i + 1);
      assert.ok(C.compatible(x.option, fixed, prefs.peBuffer), "clashes with a won class");
      assert.ok(x.chance > 0, "zero-chance class listed");
      if (x.course === "PE 2" && only && x.role !== "pick") assert.ok(acts.includes(C.peActivity(x.option)), "PE outside only-these");
    });
    // PE rows follow your order
    const pr = L.rows.filter((x) => x.course === "PE 2").map((x) => C.peRank(x.option, prefs.pe));
    for (let i = 1; i < pr.length; i++) assert.ok(pr[i] >= pr[i - 1], "PE order " + pr.join(","));
    // within a course, the pick is first unless a preferred PE outranks it
    want.forEach((w) => { const rs = L.rows.filter((x) => x.course === w.code); const pi = rs.findIndex((x) => x.role === "pick"); if (pi > 0 && w.code !== "PE 2") assert.fail("pick not first for " + w.code); });
    C.simulateEnlist(L.rows, { runs: 200, maxUnits: 21 - 3 }).forEach((o) => o.options.forEach((x) => assert.ok(C.compatible(x, fixed, null))));
  }
});
t("Enlist keeps your day/time preferences (no Saturdays, no early classes)", () => {
  const head = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule</th><th>Remarks</th><th>Enlisting Unit</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>`;
  const r = (code, name, sched, av, dem) => `<tr><td>${code}</td><td>${name}</td><td>2.0</td><td>${sched}<br>X</td><td></td><td>DPE</td><td><strong>${av}</strong> / ${av}</td><td>${dem}</td><td></td></tr>`;
  const html = head + [
    r(95001, "PE 2 BD MBC", "M 8-10AM PE TBA", 24, 400), r(95002, "PE 2 BD SBC", "S 8-10AM PE TBA", 24, 30),
    r(95003, "PE 2 CH SDE", "S 10AM-12PM PE TBA", 20, 20), r(95004, "PE 2 CH THJ", "TTh 2-3PM PE TBA", 20, 60),
    r(95005, "PE 2 TN HAB", "Th 7-9AM PE TBA", 20, 10),
  ].join("") + "</tbody></table>";
  const sections = {}; C.parseCRSDocument(new JSDOM(html).window.document).forEach((x) => (sections[x.id] = x));
  const pe = { acts: ["BD", "CH", "TN"], only: true };
  const base = Object.assign({}, C.DEFAULT_PREFS, { pe, freeDays: { w: 2, days: ["Sat"] }, earliest: { w: 1, time: "08:00" } });
  const L = C.enlistList(sections, [{ code: "PE 2", pick: "95001" }], { prefs: base });
  const ks = L.rows.map((x) => x.code);
  // keeps-your-preferences first (BD MBC, CH THJ), then the ones that break them, each group in your PE order
  assert.deepStrictEqual(ks, ["95001", "95004", "95002", "95003", "95005"]);
  assert.deepStrictEqual(C.prefBreaks(sections["95002"] && C.optionsFor(sections, "PE 2").find((o) => o.key === "95002"), base).map((b) => b.why), ["Sat"]);
  // "care a lot" about Saturdays: Saturday sections are left out
  const L3 = C.enlistList(sections, [{ code: "PE 2", pick: "95001" }], { prefs: Object.assign({}, base, { freeDays: { w: 3, days: ["Sat"] } }) });
  assert.ok(!L3.rows.some((x) => ["95002", "95003"].includes(x.code)));
  assert.ok(L3.warnings.some((w) => /2 sections left out/.test(w)), L3.warnings.join(";"));
});
console.log(`\n${pass} passed`);

t("PE buffer: 10-min gap flagged, hard buffer prunes", () => {
  const mk = (course, d, s, e) => ({ key: course + s, course, meetings: [{ days: [d], start: s, end: e }], slots: null, instructor: "" });
  const pe = mk("PE 2", "Tue", "11:00", "12:00"), cs = mk("CS 12", "Tue", "12:10", "13:00"), far = mk("CS 31", "Tue", "13:00", "14:00");
  const buf = { minutes: 30, hard: true };
  assert.strictEqual(C.bufferIssue(pe, cs, buf), 10);
  assert.strictEqual(C.bufferIssue(cs, far, buf), null);
  assert.strictEqual(C.compatible(cs, [pe], buf), false);
  assert.strictEqual(C.compatible(cs, [pe], { minutes: 30, hard: false }), true);
  assert.strictEqual(C.planConflicts([pe, cs], [], { peBuffer: buf })[0].kind, "tight");
});
t("instructor list match", () => {
  const o = { course: "CS 12", instructor: "DELA CRUZ, JUAN" };
  assert.strictEqual(C.instructorTag(o, { prefer: [{ name: "dela cruz" }] }), "prefer");
  assert.strictEqual(C.instructorTag(o, { prefer: [{ name: "Dela Cruz", course: "CS 31" }] }), null);
  assert.strictEqual(C.instructorTag(o, { prefer: ["DELA CRUZ"], avoid: ["JUAN"] }), "avoid");
});
t("solver honours hard PE buffer", () => {
  const S2 = {};
  const add = (id, name, sched) => (S2[id] = { id, classCode: id, course: C.splitClassName(name).course, name: C.splitClassName(name).name, parent: null, fullName: name, title: "", credits: 3, nonCredit: false, meetings: C.parseMeetings(sched), tba: false, instructor: "", slots: null });
  add("1", "PE 2 X", "T 11AM-12PM PE TBA"); add("2", "CS 12 A", "T 12:10-1PM lec X"); add("3", "CS 12 B", "T 2-3PM lec X");
  const r = C.solve(S2, [{ code: "PE 2" }, { code: "CS 12" }], { prefs: Object.assign({}, C.DEFAULT_PREFS, { peBuffer: { minutes: 30, hard: true } }) });
  assert.ok(r.results.length && r.results.every((x) => x.options.find((o) => o.course === "CS 12").label === "B"));
});
console.log(`\n${pass} passed (final)`);
t("public Schedule of Classes layout (rowspan blocks)", () => {
  const html = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule<br>Instructor<br>Mode of Delivery</th><th>Remarks</th><th>Enlisting Unit : Block<br><b>Block Remarks</b></th><th>Available Slots /<br>Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>
  <tr><td rowspan="2">54557</td><td rowspan="2">CS 11 THBC</td><td rowspan="2">3.0</td><td rowspan="2">TTh 8:30-9:30AM lec AECH-Accenture Rm<br>CONCEALED<br>F2F: fully f2f</td><td rowspan="2"></td><td>UPD: G-4A</td><td><b>25</b> / 25</td><td>40</td><td rowspan="2"></td></tr>
  <tr><td>DCS</td><td>3 / 5</td><td>7</td></tr>
  <tr><td>47952</td><td>Anthro 10 THQ</td><td>3.0</td><td>TTh 7-8:30AM lec TBA<br>GARCIA, MARK LAURENCE<br>F2F: fully f2f</td><td></td><td></td><td><b>25</b> / 25</td><td>0</td><td>For: Lingg(15 slots)</td></tr></tbody></table>`;
  const r = C.parseCRSDocument(new JSDOM(html).window.document);
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual(r[0].slots, { avail: 28, total: 30, demand: 47 });
  assert.strictEqual(r[0].remarks, "");
  assert.strictEqual(r[1].instructor, "GARCIA, MARK LAURENCE");
  assert.strictEqual(r[1].restrictions, "For: Lingg(15 slots)");
});
let cat2;
t("term code + PE prefs + same-time groups", () => {
  require(path.join(__dirname, "../core/store.js"));
  assert.strictEqual(C.crsTermCode("2S2026"), "120262");
  cat2 = { sections: {} }; C.mergeSections(cat2, JSON.parse(JSON.stringify(secs)));
  const opts = C.optionsFor(cat2.sections, "PE 2");
  const ar = opts.find((o) => C.peActivity(o) === "AR");
  assert.ok(ar && C.isPreferredPE(ar, { acts: ["AR"] }));
  const r = C.solve(cat2.sections, [{ code: "PE 2" }], { prefs: Object.assign({}, C.DEFAULT_PREFS, { pe: { acts: ["CH"], only: true } }) });
  assert.ok(r.results.length && r.results.every((x) => C.peActivity(x.options[0]) === "CH"));
  const tth = opts.find((o) => o.label === "RF THA");
  assert.ok(C.sameTime(cat2.sections, tth).length >= 4); // several PE 2 classes meet TTh 7-8AM
});
console.log(`\n${pass} passed (v0.3)`);
t("inertHTML strips handlers and scripts", () => {
  const h = C.inertHTML(`<a href="javascript:void(0)" onclick="x()">a</a><select onchange='y()'></select><script>z()</script><td onmouseover=go>1</td>`);
  assert.ok(!/on[a-z]+=|<script|javascript:/i.test(h), h);
});
t("midyear term code", () => { assert.strictEqual(C.crsTermCode("MY2026"), "120264"); });
console.log(`\n${pass} passed (v0.4)`);
t("campus areas: places, back-and-forth, long walks", () => {
  const mk = (course, sched) => ({ key: course, course, meetings: C.parseMeetings(sched), slots: null, instructor: "" });
  assert.strictEqual(C.placeOf({ room: "AECH-CLR1" }, "CS 12").area, "eng");
  assert.strictEqual(C.placeOf({ room: "MB 301" }, "Math 22").area, "sci");
  assert.strictEqual(C.placeOf({ room: "CHE 101" }, "HE 1").area, "he");
  assert.strictEqual(C.placeOf({ room: "ChE 101" }, "ChemE 1").area, "eng");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "PE 2").area, "pe");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "Kas 1").building, "Palma Hall"); // department estimate
  assert.ok(C.placeOf({ room: "TBA" }, "Kas 1").est);
  assert.strictEqual(C.placeOf({ room: "TBA" }, "Xyz 1"), null);
  const pingpong = [mk("Math 22", "T 7-8:30AM lec MB 301"), mk("CS 12", "T 8:30-10AM lec AECH 314"), mk("Physics 71", "T 10-11:30AM lec NIP F206")];
  assert.strictEqual(C.routes(pingpong)[0].backtracks, 1);
  const clean = [mk("Math 22", "T 7-8:30AM lec MB 301"), mk("Physics 71", "T 8:30-10AM lec NIP F206"), mk("CS 12", "T 10-11:30AM lec AECH 314"), mk("Kas 1", "T 1-2:30PM lec PH 207")];
  assert.strictEqual(C.routes(clean)[0].backtracks, 0);
  assert.strictEqual(C.routes(clean)[0].longHops.length, 0);
  assert.ok(C.score(pingpong).parts["Back-and-forth across campus"] > 0);
  assert.ok(!C.score(clean).parts["Back-and-forth across campus"]);
  // Melchor Hall → Science Complex back-to-back: ~1.2 km, too far even with 15-min early dismissal? (≈15+2 min)
  const far = [mk("ES 1", "T 7-8:30AM lec AIT 101"), mk("Math 22", "T 8:30-10AM lec NIP F206")];
  assert.strictEqual(C.routes(far)[0].longHops.length, 1);
});
console.log(`\n${pass} passed (v0.5)`);
t("unposted courses are skipped, not fatal", () => {
  const r = C.solve(mig.sections, [{ code: "CS 10", required: true }, { code: "CS 12", required: true }]);
  assert.ok(r.results.length > 0);
  assert.deepStrictEqual(r.pending, ["CS 12"]);
  assert.strictEqual(r.results[0].skipped.length, 0);
});
console.log(`\n${pass} passed (v0.5.1)`);
t("GE list, free GE slot, loose codes, CS elective list", () => {
  assert.strictEqual(Object.keys(C.GE_COURSES).length, 62);
  assert.ok(C.isGE("Socsci 1") && C.isGE("Kas 1") && C.isGE("PHILARTS 1") && !C.isGE("CS 12") && !C.isGE("Math 22"));
  const curr = C.PRESETS["upd-bscs-2018"];
  const passed = ["Kas 1", "Philo 1", "Philo 10", "Socsci 2", "CS 172"];
  const prog = C.curriculumProgress(curr, passed);
  const items = prog.terms.flatMap((t) => t.items);
  assert.strictEqual(items.find((i) => i.label === "GE (Free choice)").doneBy, "Philo 10");   // not Philo 1 (that's a named course)
  assert.strictEqual(items.find((i) => /Soc Sci 1 \/ Soc Sci 2/.test(i.label || "")).doneBy, "Socsci 2");
  assert.strictEqual(items.find((i) => i.label === "Elective (CS)").doneBy, "CS 172");
  assert.ok(!items.find((i) => i.label === "Elective (CS)").any.includes("CS 133"));
});
t("solver fills a GE pool slot", () => {
  const r = C.solve(mig.sections, [{ code: "CS 10" }, { code: "GE (any)", pool: ["Kas 1", "Philo 1"] }], { avoidFull: false });
  assert.ok(r.results.length && r.results[0].options.some((o) => o.course === "Kas 1" || o.course === "Philo 1"));
  assert.deepStrictEqual(r.pending, []);
});
console.log(`\n${pass} passed (v0.6)`);
require(path.join(__dirname, "../presets/pe-venues.js"));
t("CRS remarks → prereq/coreq; restrictions", () => {
  const s = C.readRemarks({ remarks: "Prerequisite: Math 21", title: "" });
  assert.strictEqual(s.prereq, "Math 21");
  assert.strictEqual(C.readRemarks({ remarks: "Corequisite: Math 21 (Mode: Physical F2F)", title: "" }).coreq, "Math 21");
  assert.deepStrictEqual(C.parseRestrictions("For: BS CS(25 slots), BS CE(10 slots)"), [{ program: "BS CS", slots: 25 }, { program: "BS CE", slots: 10 }]);
  assert.strictEqual(C.programKey("BS CS"), C.programKey("bs-cs"));
});
t("restricted classes are discouraged for other programs", () => {
  const mk = (id, restr, demand) => ({ key: id, course: "X 1", label: id, meetings: [], instructor: "", parts: [{ restrictions: restr, slots: { avail: 20, total: 25, demand } }], slots: { avail: 20, total: 25, demand } });
  const p = Object.assign({}, C.DEFAULT_PREFS, { program: "BS CS" });
  C.setWho({ program: "BS CS" });
  assert.ok(C.score([mk("a", "For: Lingg(20 slots)", 90)], p).parts["Slots reserved for other programs"] > 0);
  assert.ok(!C.score([mk("b", "For: BS CS(20 slots)", 90)], p).parts["Slots reserved for other programs"]);
});
t("GE stand-ins: recommended preferred, others labelled", () => {
  const S2 = {};
  const add = (id, name, sched) => { const sp = C.splitClassName(name); S2[id] = { id, classCode: id, course: sp.course, name: sp.name, parent: null, fullName: name, title: "", credits: 3, nonCredit: false, meetings: C.parseMeetings(sched), tba: false, instructor: "", slots: null }; };
  add("1", "CS 12 A", "TTh 10-11:30AM lec AECH 314");
  add("2", "Soc Sci 1 X", "TTh 10-11:30AM lec PH 207");   // clashes with CS 12
  add("3", "Arts 1 Y", "WF 10-11:30AM lec PH 208");
  const r = C.solve(S2, [{ code: "CS 12" }, { code: "Soc Sci 1", swapPool: ["Arts 1"] }], {});
  assert.ok(r.results.length);
  const ge = r.results[0].options.find((o) => o.course !== "CS 12");
  assert.strictEqual(ge.course, "Arts 1"); assert.strictEqual(ge.swapFor, "Soc Sci 1");
  add("4", "Soc Sci 1 Z", "WF 1-2:30PM lec PH 207");     // now the recommended one fits too
  const r2 = C.solve(S2, [{ code: "CS 12" }, { code: "Soc Sci 1", swapPool: ["Arts 1"] }], {});
  assert.strictEqual(r2.results[0].options.find((o) => o.course !== "CS 12").course, "Soc Sci 1");
});
t("GEs needed by majors; last year's term; PE venues", () => {
  const curr = C.PRESETS["upd-bscs-2018"];
  assert.deepStrictEqual(C.neededBy(curr, "Eng 30"), ["CS 198"]);
  assert.strictEqual(C.prevYearTerm("120262"), "120252");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "PE 2", "CH WDE").building, "GAME BOARD ROOM");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "PE 2", "TN THX").building, "TENNIS COURT");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "PE 2", "BW-T SAB").area, "off");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "PE 2", "ZZZ").assumed, true);
});
console.log(`\n${pass} passed (v0.7)`);
t("dissolved classes are skipped", () => {
  const html = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule<br>Instructor</th><th>Remarks</th><th>Enlisting Unit : Block</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>
  <tr><td>54567</td><td>CS 31 WFW</td><td>3.0</td><td>WF 1-2:30PM lec AECH-CLR4<br>HERNANDEZ, NESTINE HOPE</td><td>100% Face-to-face</td><td>DCS</td><td><strong>3</strong> / 25</td><td>0</td><td>For: BS CS(25 slots)</td></tr>
  <tr><td>54663</td><td>CS 318 MZZQ</td><td>3.0</td><td>M 6-9PM lec AECH-CLR4<br>ORDANEL, IVY</td><td>Prerequisite: CS 210 or Consent of Instructor</td><td colspan="3">DISSOLVED</td><td></td></tr></tbody></table>`;
  const r = C.parseCRSDocument(new JSDOM(html).window.document);
  assert.deepStrictEqual(r.map((x) => x.fullName), ["CS 31 WFW"]);
  assert.deepStrictEqual(r[0].slots, { avail: 3, total: 25, demand: 0 });
});
console.log(`\n${pass} passed (v0.7.1)`);
const fx = (f) => new JSDOM(fs.readFileSync(path.join(__dirname, "fixtures", f), "utf8")).window.document;
t("lecture and lab enlisted separately (CS 12) become one-of-each options", () => {
  const secs = C.parseCRSDocument(fx("crs-cs12-leclab.html"));
  assert.strictEqual(secs.length, 7);
  const sections = {}; secs.forEach((s) => (sections[s.id] = s));
  const opts = C.optionsFor(sections, "CS 12");
  assert.strictEqual(opts.length, 2 * 5 - 3); // WFG's Friday lecture clashes with the FVW labs
  assert.ok(!opts.some((o) => o.label === "WFG + FVW1"));
  opts.forEach((o) => { assert.strictEqual(o.parts.length, 2); assert.strictEqual(o.units, 3); });
  assert.ok(opts.some((o) => o.label === "MEG + FVW1" && o.classCodes.join("+") === "54589+54590"));
  const res = C.solve(sections, [{ code: "CS 12", required: true }], { limit: 50 });
  assert.ok(res.results.length);
  res.results.forEach((r) => assert.strictEqual(r.options[0].parts.length, 2));
  // half-chosen lecture is respected
  const res2 = C.solve(sections, [{ code: "CS 12", required: true, half: "54593" }], { limit: 50 });
  res2.results.forEach((r) => assert.ok(r.options[0].sectionIds.includes("54593")));
});
t("slots split across enlisting units and program restrictions (Math 22)", () => {
  const secs = C.parseCRSDocument(fx("crs-math22-pools.html"));
  const by = {}; secs.forEach((s) => (by[s.name] = s));
  assert.strictEqual(secs.length, 8);
  assert.deepStrictEqual(by["THQ-WQ-6"].pools.map((p) => p.unit + ":" + p.total + ":" + p.restr), ["MATH:5:For: BS EM(5 slots)", "MBBP:15:For: MBBP"]);
  assert.deepStrictEqual(C.parseFor("For: BS EM(5 slots), BS (Stat)(6 slots)"), [{ name: "BS EM", slots: 5 }, { name: "BS (Stat)", slots: 6 }]);
  C.setWho({ program: "BS CS" });
  const f = (n) => C.slotsFor(by[n]);
  assert.ok(f("THQ-WQ-1").reserved);                                  // all 25 for MatE
  assert.strictEqual(C.risk(f("THQ-WQ-1")).level, "full");
  assert.deepStrictEqual([f("THQ-WQ-2").avail, f("THQ-WQ-2").total], [5, 5]); // 15 of 20 for MetE
  assert.ok(f("THQ-WQ-6").reserved);                                  // EM 5 + MBBP 15
  assert.deepStrictEqual([f("THQ-WQ-7").avail, f("THQ-WQ-7").reservedN], [4, 16]); // 4 open, MBBP's 16 aren't
  assert.strictEqual(f("THU-WU-6").total, 9);                         // 20 − 5 − 6
  assert.ok(f("THV-WV-1").reserved && f("THV-WV-2").reserved);
  assert.ok(f("THW-WW-9").mine && f("THW-WW-9").avail === 30);        // BS CS: all 30
  C.setWho({ program: "BS ChE" });
  assert.strictEqual(f("THV-WV-1").avail, 10);
  C.setWho({ program: "BS CS", homeUnits: "MBBP" });
  assert.strictEqual(f("THQ-WQ-7").avail, 20);
  // Generate skips classes reserved for others
  C.setWho({ program: "BS CS" });
  const sections = {}; secs.forEach((s) => (sections[s.id] = s));
  const res = C.solve(sections, [{ code: "Math 22", required: true }], { limit: 50 });
  const used = new Set(res.results.flatMap((r) => [r.options[0]].concat(r.options[0].twins || []).map((o) => o.label)));
  ["THQ-WQ-1", "THQ-WQ-6", "THV-WV-1", "THV-WV-2"].forEach((n) => assert.ok(!used.has(n), n));
  C.setWho({});
});
t("rooms not listed are estimated; walking prefers leaving an area from its nearest building", () => {
  const mk = (course, sched, label) => ({ key: course, course, label: label || "", meetings: C.parseMeetings(sched), slots: null, instructor: "" });
  // the same class's other meeting room
  const m22 = mk("Math 22", "W 7-8AM lec TBA; TTh 7-8:30AM lec MB 303");
  assert.strictEqual(C.placeOfOpt(m22.meetings[0], m22).building, "Institute of Mathematics");
  // other sections / last year beat the department guess
  C.ROOM_HINTS = { [C.codeKey("Kas 1")]: [{ room: "CAL 401", src: "last year" }] };
  assert.strictEqual(C.placeOf({ room: "TBA" }, "Kas 1").building, "CAL Building");
  assert.strictEqual(C.placeOf({ room: "TBA" }, "Kas 1").est, "last year");
  C.ROOM_HINTS = {};
  const P = (r) => C.placeOfRoom(r);
  assert.ok(C.walkMin(P("NIP F206"), P("AECH 314")) > C.walkMin(P("MB 301"), P("AECH 314")));
  assert.ok(C.walkMin(P("NIP F206"), P("PH 207")) > C.walkMin(P("MB 301"), P("PH 207")));
  assert.strictEqual(C.walkMin(P("MB 301"), P("MB 302")), 0);
  // Sci → Engg: Physics first, then Math (next door to Engg) beats Math first, then Physics
  const good = [mk("Physics 71", "T 8:30-10AM lec NIP F206"), mk("Math 22", "T 10-11:30AM lec MB 303"), mk("CS 31", "T 11:30AM-1PM lec AECH 314")];
  const bad = [mk("Math 22", "T 8:30-10AM lec MB 303"), mk("Physics 71", "T 10-11:30AM lec NIP F206"), mk("CS 31", "T 11:30AM-1PM lec AECH 314")];
  const w = (x) => C.score(x).parts["Walking between classes"];
  assert.ok(w(good) < w(bad), w(good) + " vs " + w(bad));
});
t("walking doesn't reward idle gaps; Lagmay Hall is the Palma Hall Annex", () => {
  const mk = (course, sched) => ({ key: course, course, label: "", meetings: C.parseMeetings(sched), slots: null, instructor: "" });
  const tight = [mk("Math 22", "T 8:30-10AM lec MB 303"), mk("CS 31", "T 10-11:30AM lec AECH 314")];
  const gappy = [mk("Math 22", "T 8:30-10AM lec MB 303"), mk("CS 31", "T 1-2:30PM lec AECH 314")];
  assert.strictEqual(C.score(tight).parts["Walking between classes"], C.score(gappy).parts["Walking between classes"]);
  assert.strictEqual(C.placeOfRoom("LH 207").building, "Lagmay Hall (Palma Hall Annex)");
  assert.ok(C.walkMin(C.placeOfRoom("LH 207"), C.placeOfRoom("PH 207")) <= 5);
});
t("preenlistment list: picks, then same-time sections for risky courses, backups that fit", () => {
  const head = `<table><thead><tr><th>Class Code</th><th>Class</th><th>Credits</th><th>Schedule</th><th>Remarks</th><th>Enlisting Unit</th><th>Available Slots / Total Slots</th><th>Demand</th><th>Restrictions</th></tr></thead><tbody>`;
  const r = (code, name, sched, av, dem, restr) => `<tr><td>${code}</td><td>${name}</td><td>3.0</td><td>${sched}<br>CONCEALED</td><td></td><td>X</td><td><strong>${av}</strong> / ${av}</td><td>${dem}</td><td>${restr || ""}</td></tr>`;
  const html = head + [
    r(61001, "Math 22 A1", "TTh 7-8:30AM lec MB 301", 25, 100), r(61002, "Math 22 A2", "TTh 7-8:30AM lec MB 302", 25, 100),
    r(61003, "Math 22 A3", "TTh 7-8:30AM lec MB 303", 25, 100), r(61004, "Math 22 A4", "TTh 7-8:30AM lec MB 304", 25, 100, "For: BS ChE(25 slots)"),
    r(61005, "Math 22 B1", "MW 1-2:30PM lec MB 301", 25, 60), r(61006, "Math 22 C1", "TTh 10-11:30AM lec MB 301", 25, 60),
    r(62001, "CS 31 X", "TTh 10-11:30AM lec AECH 1", 40, 10), r(62002, "CS 31 Y", "TTh 10-11:30AM lec AECH 2", 40, 10),
  ].join("") + "</tbody></table>";
  const secs = C.parseCRSDocument(new JSDOM(html).window.document);
  const sections = {}; secs.forEach((x) => (sections[x.id] = x));
  C.setWho({ program: "BS CS" });
  const L = C.enlistList(sections, [{ code: "Math 22", pick: "61001" }, { code: "CS 31", pick: "62001" }], {});
  const codes = L.rows.map((x) => x.code);
  assert.deepStrictEqual(codes.slice(0, 2), ["61001", "62001"]);              // picks first
  assert.ok(codes.includes("61002") && codes.includes("61003"));             // risky Math 22: same-time sections
  assert.ok(!codes.includes("61004"));                                      // reserved for ChE: no chance
  assert.ok(!codes.includes("61006"));                                      // clashes with your CS 31 pick
  assert.ok(codes.indexOf("61002") < codes.indexOf("61005"));               // same time before other times
  assert.ok(codes.indexOf("62002") < codes.indexOf("61003"));              // every course gets one same-time fallback first, even safe CS 31
  assert.strictEqual(L.classes, 6);                                          // every usable section (not reserved, no clash)
  assert.ok(L.courses["Math 22"].chance > 0.5 && L.courses["CS 31"].chance === 1);
  const LM = C.enlistList(sections, [{ code: "Math 22", pick: "61001" }, { code: "CS 31", pick: "62001" }], { isMajor: (c) => /^CS\b/.test(c) });
  const firstNonMajor = LM.rows.findIndex((x) => !x.major);
  assert.ok(LM.rows.slice(0, firstNonMajor).every((x) => x.course === "CS 31") && LM.rows.slice(firstNonMajor).every((x) => x.course !== "CS 31"));
  const sim = C.simulateEnlist(L.rows, { runs: 2000 });
  assert.ok(sim.length && sim.reduce((a, x) => a + x.p, 0) <= 1.0001);
  sim.forEach((x) => { const cs = x.options.map((o) => o.course); assert.strictEqual(new Set(cs).size, cs.length); // one class per course
    x.options.forEach((o, i) => x.options.slice(i + 1).forEach((q) => assert.ok(!C.meetingsOverlap(o.meetings, q.meetings)))); });
  assert.ok(sim.some((x) => x.changed.some((c) => c.course === "Math 22")));       // sometimes you get a Math 22 backup
  const L2 = C.enlistList(sections, [{ code: "Math 22", pick: "61001", skip: ["61002"] }, { code: "CS 31", pick: "62001" }], { maxClasses: 3 });
  assert.strictEqual(L2.classes, 3);
  assert.ok(!L2.rows.some((x) => x.code === "61002"));
  C.setWho({});
});
t("lab pairs from CRS Preenlistment: each lab goes with its own lecture, and a pair is one desired class", () => {
  const row = (lab, lec, labName, lecName, labSched, lecSched, dem) => `<tr><td>${lab}<br><br><br>${lec}<br><br><br></td>
    <td><strong>CS 12 ${labName}</strong><br><div class="div_prereq"><span>Prereq: <em>CS 11</em></span></div><br><br><strong>CS 12 ${lecName}</strong><br><div><span>Prereq: <em>CS 11</em></span></div><br><br></td>
    <td>0.0 <br><br><br>3.0 <br><br><br></td>
    <td>${labSched}<br>Concealed<br><em>F2F: fully f2f</em><br><br>${lecSched}<br>Concealed<br><em>F2F: fully f2f</em><br><br></td>
    <td></td><td></td><td>15 / 15 | ${dem}</td><td>Add to my desired classes</td></tr>`;
  const html = `<table><thead><tr><th>Class Code</th><th>Class Prerequisites</th><th>Credits</th><th>Schedule / Room Instructors Mode of Delivery</th><th>Remarks</th><th>Restrictions</th><th>Available / Total Slots | Demand</th><th>Action</th></tr></thead><tbody>
    ${row(54590, 54589, "FVW1", "MEG", "F 11:30AM-2:30PM lab TBA", "M 11AM-1PM lec AECH Accenture Rm", 5)}
    ${row(54591, 54589, "FVW2", "MEG", "F 11:30AM-2:30PM lab TBA", "M 11AM-1PM lec AECH Accenture Rm", 6)}
    ${row(54592, 54589, "FVW3", "MEG", "F 11:30AM-2:30PM lab TBA", "M 11AM-1PM lec AECH Accenture Rm", 5)}
    ${row(54594, 54593, "FXY1", "WFG", "M 2:30-5:30PM lab TBA", "WF 12-1PM lec AECH Accenture Rm", 3)}
    ${row(54595, 54593, "FXY2", "WFG", "F 2:30-5:30PM lab TBA", "WF 12-1PM lec AECH Accenture Rm", 4)}</tbody></table>`;
  const found = C.parsePairs(new JSDOM(html).window.document);
  const labs = found.filter((x) => x.lab);
  assert.strictEqual(labs.length, 5);
  assert.deepStrictEqual(labs.find((x) => x.id === "54594").with, ["54593"]);
  assert.ok(!found.find((x) => x.id === "54589").lab);
  // public Schedule of Classes catalog (no pairing info) → crossed and flagged
  const secs = C.parseCRSDocument(fx("crs-cs12-leclab.html"));
  const cat = { sections: {} }; secs.forEach((x) => (cat.sections[x.id] = x));
  assert.ok(C.needsPairing(cat.sections, "CS 12"));
  assert.strictEqual(C.optionsFor(cat.sections, "CS 12").length, 7);
  C.applyPairs(cat, found);
  const opts = C.optionsFor(cat.sections, "CS 12");
  assert.strictEqual(opts.length, 5);                                   // MEG+FVW1..3, WFG+FXY1..2 only
  assert.ok(!opts.some((o) => o.label === "MEG + FXY1"));
  assert.ok(!C.needsPairing(cat.sections, "CS 12"));
  // preenlistment list: a lab + lecture pair is ONE desired class
  const L = C.enlistList(cat.sections, [{ code: "CS 12", pick: opts.find((o) => o.label === "MEG + FVW1").key }], {});
  assert.strictEqual(L.classes, L.rows.length);
  assert.strictEqual(L.rows[0].code, "54589 + 54590");
  assert.strictEqual(L.rows.length, 5);
});
// ── every built-in program, end to end ──
if (!C.PRESETS["upd-bsmath-2018"]) { globalThis.Cutoff = C; require("../presets/curricula.js"); }
for (const P of Object.values(C.PRESETS)) {
  t(`program ${P.name}: curriculum, suggestions, Generate, Enlist`, () => {
    const v = C.validateCurriculum(P);
    assert.deepStrictEqual(v.errors, [], JSON.stringify(v.errors));
    // year 1 done → next up is 2nd year, 1st sem
    const spare = ["Japanese 10", "Span 10", "Comm 10", "Art Stud 1", "Geog 1", "Japanese 11"];
    let pe = 0, sp = 0;
    const y1 = P.terms.slice(0, 2).flatMap((t) => t.items.map((i) => i.code || (i.kind === "pe" ? "PE " + (++pe === 1 ? 1 : 2) + (pe > 1 ? " X" + pe : "") : i.kind === "nstp" ? "CWTS " + (++sp % 2 + 1) : i.any ? i.any[0] : i.anyGE ? "ETHICS 1" : spare[sp++])));
    const prog = C.curriculumProgress(P, y1, []);
    assert.ok(prog.terms[prog.nextTermIndex].label.startsWith("2nd Year · 1st Sem") || /Midyear/.test(prog.terms[prog.nextTermIndex].label), prog.terms[prog.nextTermIndex].label);
    // fake sections for that term's fixed courses: two times each, across the week
    const next = P.terms.find((t) => /^2nd Year · 1st Sem/.test(t.label));
    const codes = next.items.filter((i) => i.code).map((i) => i.code);
    const slots = ["M 8:30-10AM", "M 10-11:30AM", "T 8:30-10AM", "T 10-11:30AM", "W 8:30-10AM", "W 1-2:30PM", "Th 1-2:30PM", "Th 2:30-4PM", "F 8:30-10AM", "F 10-11:30AM", "M 1-2:30PM", "T 1-2:30PM", "W 10-11:30AM", "F 1-2:30PM"];
    const sections = {};
    let k = 0;
    codes.forEach((code, ci) => [0, 1].forEach((j) => {
      const id = String(70000 + ci * 10 + j);
      sections[id] = { id, classCode: id, course: code, name: "S" + j, fullName: code + " S" + j, credits: 3, title: "", meetings: C.parseMeetings(slots[(k++) % slots.length] + " lec TBA"), instructor: "CONCEALED", slots: { avail: 20, total: 20, demand: 30 }, restrictions: "" };
    }));
    const res = C.solve(sections, codes.map((code) => ({ code, required: true })), { limit: 20 });
    assert.ok(res.results.length > 0, "Generate found nothing for " + codes.join(", "));
    res.results.forEach((r) => assert.strictEqual(C.planConflicts(r.options).length, 0));
    // Enlist: the program's own courses rank first
    const picks = res.results[0].options.map((o) => ({ code: o.course, pick: o.key }));
    const L = C.enlistList(sections, picks, { isMajor: (c) => C.isMajorCourse(P, c) });
    assert.ok(L.rows.length >= picks.length);
    const firstNon = L.rows.findIndex((r) => !r.major);
    if (firstNon > 0) assert.ok(L.rows.slice(firstNon).every((r) => !r.major), "majors not first");
    assert.ok(C.majorPrefixes(P).length, "no major prefixes");
    // CRS names and building estimates for the program's own courses
    C.setWho({}, P.id);
    assert.strictEqual(C.who.program, P.crs.program);
    const own = Object.keys(P.courses).find((c) => C.isMajorCourse(P, c));
    assert.ok(C.placeOf({ room: "TBA" }, own), "no building estimate for " + own);
    C.setWho({});
  });
}
t("Barred restrictions: closed to the named program, open to others", () => {
  const sec = { slots: { avail: 20, total: 20, demand: 10 }, pools: [{ unit: "SLIS", avail: 20, total: 20, restr: "Barred: B LIS" }] };
  C.setWho({ program: "B LIS" });
  assert.ok(C.slotsFor(sec).reserved);
  C.setWho({ program: "BS CS" });
  assert.strictEqual(C.slotsFor(sec).avail, 20);
  const both = { slots: { avail: 20, total: 20, demand: 10 }, pools: [{ unit: "SLIS", avail: 20, total: 20, restr: "Barred: B LIS For: BS CS(5 slots)" }] };
  assert.strictEqual(C.slotsFor(both).avail, 20);
  C.setWho({ program: "BS Math" });
  assert.strictEqual(C.slotsFor(both).avail, 15);
  C.setWho({});
});
console.log(`\n${pass} passed (v1.0.7)`);
