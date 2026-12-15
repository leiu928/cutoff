# ✂️ Cutoff

A class planner for **UP Diliman's CRS**, as a Chrome / Edge / Brave / Opera extension.

Plan enlistment course by course: Cutoff reads the class lists you open on CRS, builds conflict-free schedules around what you care about, and turns your plan into a ranked preenlistment list.

**[How to use →](https://leiu928.github.io/cutoff/)** · **[Download →](https://github.com/leiu928/cutoff/releases/latest)**

![Cutoff's planner](docs/img/plan.png)

> **Note:** Cutoff is for the **regular batch runs** (preenlistment from 1st year, 2nd sem onward). It doesn't handle **1st-year, 1st-sem blocks**, which freshmen get assigned by their college.

## Features
- **Scan** classes from CRS's public Schedule of Classes; it rescans on its own and tells you what's newly posted
- **Generate** every conflict-free schedule, ranked by your preferences (times, free days, gaps, instructors, walking)
- **Slot risk:** how many people want each open slot, counting only slots open to your program
- **Campus-aware:** avoids back-and-forth across campus and leaves travel time for PE
- **Curriculum:** suggests next term's courses and checks prerequisites (BS CS built in; add your own)
- **Flexible picks:** GEs, electives, PE and NSTP, chosen and ranked your way
- **Enlist:** a ranked list of up to 20 desired classes with backups, plus a preview of likely outcomes
- **Round 2:** mark what you got and plan the rest

## Install
1. Download `Cutoff-vX.Y.Z.zip` from [Releases](https://github.com/leiu928/cutoff/releases/latest) and unzip it somewhere permanent.
2. Open `chrome://extensions` (or `edge://`, `brave://`, `opera://`) and turn on **Developer mode**.
3. **Load unpacked** → choose the `cutoff` folder. Pin it; the icon opens the planner.

To update, replace the folder's files and press ↻ on the extension card. Your data stays.

## Privacy
Cutoff only reads class tables on `crs.upd.edu.ph`. It never reads your name or student number, never enlists for you, and keeps everything in your browser.

## Programs
Built in, one per college where an official checklist could be read:

| College | Program |
|---|---|
| Engineering | BS Computer Science |
| Science | BS Mathematics |
| Statistics | BS Statistics |
| Economics | BS Economics |
| Social Sciences and Philosophy | BA Psychology |
| Public Administration and Governance | Bachelor of Public Administration |
| Asian Institute of Tourism | BS Tourism |
| Education | BEEd (Mathematics Education) |

Each records its source in the planner. Where a checklist's scan was unclear, the note says so.

**Yours isn't here?** Open **Curriculum → New / Edit**, or copy the built-in AI prompt, paste your checklist to any AI and paste the answer back. To ship it for everyone, add it to `presets/curricula.js` (with its `crs` names and `majors`) and open a pull request.

## Develop
```sh
npm install
npm test        # parser, solver, preenlistment list (Node + jsdom)
```
- `core/` shared logic (runs in the planner, the CRS content script and tests)
- `planner/` the planner page · `content/` what runs on CRS pages · `presets/` curricula, GEs, PE list and venues
- Releases: push a tag like `v0.9.0` and GitHub Actions attaches the zip.

**Never commit a saved CRS page as-is**: logged-in pages contain your name and student number. Strip it to the class table first (see `tests/fixtures/crs-pe2-preenlist.html`).

## Disclaimer
Not affiliated with UP or CRS. Schedules, slots and chances are estimates; always check CRS.

MIT License.
