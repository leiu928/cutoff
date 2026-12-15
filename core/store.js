/* Cutoff — storage. chrome.storage.local inside the extension, localStorage
 * when the planner is opened as a plain file (preview / sharing). */
(function (root) {
  "use strict";
  const C = root.Cutoff;
  const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  const PFX = "cutoff:";

  const Store = {
    kind: hasChrome ? "chrome" : "local",
    async get(key) {
      if (hasChrome) { const r = await chrome.storage.local.get(PFX + key); return r[PFX + key]; }
      try { const raw = localStorage.getItem(PFX + key); return raw ? JSON.parse(raw) : undefined; } catch (e) { return undefined; }
    },
    async set(key, value) {
      if (hasChrome) return chrome.storage.local.set({ [PFX + key]: value });
      try { localStorage.setItem(PFX + key, JSON.stringify(value)); } catch (e) { console.warn("Cutoff: storage full?", e); }
    },
    async remove(key) {
      if (hasChrome) return chrome.storage.local.remove(PFX + key);
      localStorage.removeItem(PFX + key);
    },
    async all() {
      if (hasChrome) return chrome.storage.local.get(null);
      const out = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PFX)) out[k] = JSON.parse(localStorage.getItem(k)); }
      return out;
    },
    onChange(cb) {
      if (hasChrome) chrome.storage.onChanged.addListener((ch, area) => { if (area === "local") cb(Object.keys(ch).map((k) => k.slice(PFX.length))); });
      else root.addEventListener("storage", (e) => { if (e.key && e.key.startsWith(PFX)) cb([e.key.slice(PFX.length)]); });
    },
  };

  C.defaultTermId = function () {
    // UP calendar: 1st sem Aug–Dec, 2nd sem Jan–May, midyear Jun–Jul.
    const d = new Date();
    const y = d.getFullYear(), mo = d.getMonth() + 1;
    if (mo >= 10 || mo <= 5) { const ay = mo >= 10 ? y : y - 1; return { id: "2S" + ay, label: `2nd Sem AY ${ay}–${String(ay + 1).slice(2)}` }; }
    if (mo <= 7) return { id: "MY" + (y - 1), label: `Midyear ${y}` };
    return { id: "1S" + y, label: `1st Sem AY ${y}–${String(y + 1).slice(2)}` };
  };

  /** CRS term code used in Schedule of Classes URLs: "1" + AY start year + (1 | 2 | 4 midyear). 2nd Sem AY 2026–27 → 120262, Midyear 2027 → 120264. */
  C.crsTermCode = function (termId) {
    const m = String(termId || "").match(/^(1S|2S|MY)(\d{4})$/);
    if (!m) return "";
    return "1" + m[2] + ({ "1S": "1", "2S": "2", MY: "4" })[m[1]];
  };
  C.SCHEDULE_URL = "https://crs.upd.edu.ph/schedule/{term}/{code}";

  C.newPlan = (name) => ({ id: C.uid("plan"), name: name || "Plan A", courses: [], launch: { order: [], state: {} }, created: Date.now() });

  C.defaultState = function () {
    const t = C.defaultTermId();
    const plan = C.newPlan("Plan A");
    return {
      v: 2,
      activeTerm: t.id,
      terms: { [t.id]: { id: t.id, label: t.label, crsCode: C.crsTermCode(t.id), plans: [plan], activePlan: plan.id, courseMeta: {} } },
      prefs: JSON.parse(JSON.stringify(C.DEFAULT_PREFS)),
      solver: { skipTba: true, avoidFull: true, useBusy: true },
      busy: [],
      instructors: [],
      pe: { acts: [], only: false }, // preferred PE activities (codes like "AR", "CH") // [{name, course, kind: "prefer"|"avoid"}], the student's own list
      curriculum: { id: "upd-bscs-2018", custom: null, passed: [], enrolled: [] },
      settings: { theme: "auto", h24: false, start: "07:00", end: "19:00", showSat: "auto", autoCapture: true, scanTemplate: "https://crs.upd.edu.ph/schedule/{term}/{code}", launchSort: "risk", firstDay: "", lastDay: "", peBuffer: { minutes: 30, hard: true } },
    };
  };

  C.Store = Store;
})(typeof globalThis !== "undefined" ? globalThis : this);
