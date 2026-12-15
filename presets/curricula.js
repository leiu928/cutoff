/* Built-in curricula. Anyone can add their own from the Curriculum tab
 * (paste the plain-text format or import JSON). */
(function (root) {
  const C = root.Cutoff;
  const ge = (code, units) => ({ code, units: units || 3, kind: "ge" });
  const cs = (code, units) => ({ code, units, kind: "major" });
  const sub = (code, units) => ({ code, units, kind: "major" });
  const slot = (label, units, kind, extra) => Object.assign({ label, units, kind }, extra || {});
  const PE = slot("PE", 2, "pe", { match: "^PE\\b", nonCredit: true });
  const NSTP = slot("NSTP", 3, "nstp", { match: "^(NSTP|CWTS|LTS|ROTC|MS)\\b", nonCredit: true });

  // UP Diliman GE courses ("Updated list of UP Diliman GE courses", 11 May 2023, 62 courses).
  // This says what COUNTS as a GE; what's OFFERED each term comes from scanning Regular Classes.
  C.GE_COURSES = {"ARTS 1": "Critical Perspectives in the Arts", "Demo 1": "Population Studies in the Contemporary World", "Eng 13": "Writing as Thinking", "ETHICS 1": "Ethics and Moral Reasoning in Everyday Life", "Fil 18": "Oryentasyong Filipino sa Akademikong Pagsulat", "Fil 30": "Intelektuwalisasyon ng Filipino sa mga Pananaliksik sa Akademikong Disiplina", "LIS 10": "Information and Society", "MATH 10": "Mathematics, Culture and Society", "MuC 10": "The Philippine Choral Experience", "MuL 8": "Popular Musics of the World", "PHILARTS 1": "Philippine Arts and Culture", "PS 21": "Wika, Panitikan, at Kultura sa Ilalim ng Batas Militar sa Pilipinas", "Speech 30": "Public Speaking and Persuasion", "SAS 1": "Self and Society", "DRMAPS": "Disaster Risk Mitigation, Adaptation, and Preparedness Strategies", "EL 50": "European Cultures and Civilizations", "Fil 25": "Mga Ideya at Estilo Ukol sa Sanaysay", "Math 2": "Mathematics in Everyday Life", "MuL 9": "Musics in the Philippines", "Soc Sci 1": "Foundations of Social Science", "STS 1": "Science, Technology and Society", "Anthro 10": "Bodies, Senses and Humanity", "Archaeo 2": "Archaeological Heritage: The Past is not a Foreign Land", "Arkiyoloji 1": "Ang Pilipinas: Arkiyoloji at Kasaysayan", "Art Stud 2": "Art Around Us: Exploring Everyday Life", "Bio 1": "Contemporary Topics in Biology", "Chem 1": "Chemistry: Science that Matters", "CW 10": "Creative Writing for Beginners", "Econ 11": "Markets and the State", "Eng 11": "Literature and Society", "Eng 12": "World Literatures", "Eng 30": "English for the Professions", "Env Sci 1": "Environment and Society", "FA 28": "Arts in the Philippines", "FA 30": "Art Pleasures", "Fil 40": "Wika, Kultura, at Lipunan", "Film 10": "Sining Sine", "Film 12": "Sine Pinoy", "FN 1": "Food Trip", "GE 1": "Earth Trek", "Geog 1": "Places and Landscapes in a Changing World", "Geol 1": "Our Dynamic Earth", "KAS 1": "Kasaysayan ng Pilipinas", "Kas 2": "Ang Asya at ang Daigdig", "L Arch 1": "Designing Eden: Introduction to Philippine Landscape Architecture", "Lingg 1": "Ikaw at Wika Mo", "MBB 1": "Biotechnology and You", "MPs 10": "Ang Hiwaga at Hikayat ng Panulat sa Filipino", "MS 1": "Oceans and Us", "MuD 1": "Reading Dance", "Pan Pil 17": "Panitikan at Kulturang Popular", "Pan Pil 19": "Sexwalidad, Kasarian at Panitikan", "Philo 1": "Philosophical Analysis", "Philo 10": "Approaches to Philosophy", "Philo 11": "Logic", "Physics 10": "Physics and Astronomy for Pedestrians", "SEA 30": "Asian Emporiums: Networks of Culture and Trade in Southeast Asia", "Soc Sci 2": "Social, Economic and Political Thought", "Socio 10": "Being Filipino: A Sociological Exploration", "Theatre 11": "Dula at Palabas", "Theatre 12": "Acting Workshop", "SOSC 3": "Exploring Gender and Sexuality"};
  C.PRESETS = C.PRESETS || {};
  C.PRESETS["upd-bscs-2018"] = {
    id: "upd-bscs-2018",
    name: "BS Computer Science",
    school: "UP Diliman · Dept. of Computer Science",
    effectivity: "1st Sem AY 2018–2019",
    totalUnits: 148,
    note:
      "Transcribed from the DCS checklist. Course units follow the course descriptions where the checklist disagrees. " +
      "Prerequisites are listed only for CS courses (that's all the checklist gives).",
    terms: [
      { label: "1st Year · 1st Sem", items: [ge("Kas 1"), ge("Philo 1"), cs("CS 10", 3), cs("CS 11", 3), cs("CS 30", 3), sub("Math 21", 4), PE] },
      { label: "1st Year · 2nd Sem", items: [slot("GE (Soc Sci 1 / Soc Sci 2)", 3, "ge", { any: ["Soc Sci 1", "Soc Sci 2"] }), cs("CS 12", 3), cs("CS 31", 4), sub("Math 22", 4), sub("Physics 71", 4), PE] },
      { label: "2nd Year · 1st Sem", items: [ge("Eng 13"), cs("CS 20", 3), cs("CS 32", 4), sub("Math 23", 4), sub("Physics 72", 4), PE, NSTP] },
      { label: "2nd Year · 2nd Sem", items: [ge("Speech 30"), cs("CS 21", 4), cs("CS 33", 4), cs("CS 136", 3), sub("Math 40", 4), PE, NSTP] },
      { label: "3rd Year · 1st Sem", items: [ge("Fil 40"), cs("CS 138", 3), cs("CS 140", 4), cs("CS 150", 3), cs("CS 165", 4), cs("CS 191", 3)] },
      { label: "3rd Year · 2nd Sem", items: [ge("Eng 30"), cs("CS 145", 4), cs("CS 153", 3), cs("CS 180", 3), cs("CS 192", 3), cs("CS 194", 1)] },
      { label: "Midyear", items: [cs("CS 195", 3)] },
      { label: "4th Year · 1st Sem", items: [slot("GE (STS 1 / DRMAPS)", 3, "ge", { any: ["STS 1", "DRMAPS"] }), slot("GE (Free choice)", 3, "ge", { anyGE: true }), cs("CS 133", 3), cs("CS 198", 3), slot("Elective (Free choice)", 3, "elective"), slot("Elective (Engg 150)", 3, "elective", { any: ["Engg 150"] })] },
      { label: "4th Year · 2nd Sem", items: [ge("Arts 1"), cs("CS 132", 3), cs("CS 155", 3), cs("CS 196", 1), slot("CS 199 / CS 200", 3, "major", { any: ["CS 199", "CS 200"] }), slot("Elective (CS)", 3, "elective", { any: ["CS 120", "CS 130", "CS 131", "CS 134", "CS 135", "CS 137", "CS 160", "CS 171", "CS 172", "CS 173", "CS 174", "CS 175", "CS 176", "CS 197"] }), sub("PI 100", 3)] },
    ],
    courses: {
      "CS 10": { title: "Introduction to Computing", units: 3 },
      "CS 11": { title: "Computer Programming I", units: 3, hours: "2 lec, 3 lab" },
      "CS 12": { title: "Computer Programming II", units: 3, prereq: "CS 11", hours: "2 lec, 3 lab" },
      "CS 20": { title: "Digital Electronics and Circuits", units: 3, prereq: "CS 12", hours: "2 lec, 3 lab" },
      "CS 21": { title: "Computer Organization & Architecture", units: 4, prereq: "CS 20", hours: "3 lec, 3 lab" },
      "CS 30": { title: "Discrete Mathematics for CS I", units: 3 },
      "CS 31": { title: "Discrete Mathematics for CS II", units: 4, prereq: "CS 30" },
      "CS 32": { title: "Data Structures and Algorithms I", units: 4, prereq: "CS 12, CS 31", hours: "3 lec, 3 lab" },
      "CS 33": { title: "Data Structures and Algorithms II", units: 4, prereq: "CS 32", hours: "3 lec, 3 lab" },
      "CS 120": { title: "Internet Technologies", units: 3, prereq: "CS 32/COI" },
      "CS 130": { title: "Mathematical Methods in CS", units: 3, prereq: "Math 55" },
      "CS 131": { title: "Numerical Methods", units: 3, prereq: "CS 12, CS 130" },
      "CS 132": { title: "Introduction to Data Science", units: 3, prereq: "CS 31, Math 23, Math 40" },
      "CS 133": { title: "Automata Theory & Computability", units: 3, prereq: "CS 30" },
      "CS 134": { title: "Computational Complexity", units: 3, prereq: "CS 133" },
      "CS 135": { title: "Algorithm Design & Analysis", units: 3, prereq: "CS 32, CS 30" },
      "CS 136": { title: "Elementary Numerical Computing I", units: 3, prereq: "CS 31, Math 23" },
      "CS 137": { title: "Computer Algebra", units: 3, prereq: "CS 135/COI" },
      "CS 138": { title: "Elementary Numerical Computing II", units: 3, prereq: "CS 136, Math 40" },
      "CS 140": { title: "Operating Systems", units: 4, prereq: "CS 21, CS 32", hours: "3 lec, 3 lab" },
      "CS 145": { title: "Computer Networks", units: 4, prereq: "CS 140", hours: "3 lec, 3 lab" },
      "CS 150": { title: "Programming Languages", units: 3, prereq: "CS 33", hours: "2 lec, 3 lab" },
      "CS 153": { title: "Introduction to Computer Security", units: 3, prereq: "CS 140", coreq: "CS 145, CS 192" },
      "CS 155": { title: "Compiler Construction", units: 3, prereq: "CS 21, CS 133, CS 150", hours: "2 lec, 3 lab" },
      "CS 160": { title: "File Processing", units: 3, prereq: "CS 32" },
      "CS 165": { title: "Database Systems", units: 4, prereq: "CS 33", hours: "3 lec, 3 lab" },
      "CS 171": { title: "Topics in Theoretical CS", units: 3, prereq: "COI" },
      "CS 172": { title: "Topics in Net-Centric Computing", units: 3, prereq: "COI" },
      "CS 173": { title: "Topics in Software Technology", units: 3, prereq: "COI" },
      "CS 174": { title: "Topics in Computer Systems", units: 3, prereq: "COI" },
      "CS 175": { title: "Topics in Computational Science", units: 3, prereq: "COI" },
      "CS 176": { title: "Topics in Intelligent Systems", units: 3, prereq: "COI" },
      "CS 180": { title: "Artificial Intelligence", units: 3, prereq: "CS 33, COI" },
      "CS 191": { title: "Software Engineering I", units: 3, prereq: "CS 33, Junior Standing", coreq: "CS 150, CS 165" },
      "CS 192": { title: "Software Engineering II", units: 3, prereq: "CS 191", hours: "2 lec, 3 lab" },
      "CS 194": { title: "Undergraduate Research Seminar", units: 1, prereq: "Junior Standing" },
      "CS 195": { title: "Practicum", units: 3, prereq: "CS 192" },
      "CS 196": { title: "Seminar on Ethical & Professional Issues", units: 1, prereq: "Senior Standing" },
      "CS 197": { title: "Special Topics", units: 3, prereq: "SS" },
      "CS 198": { title: "Special Problems I", units: 3, prereq: "CS 194, Speech 30, Eng 30, Senior Standing", hours: "1 lec, 6 lab" },
      "CS 199": { title: "Special Problems II", units: 3, prereq: "CS 198", hours: "1 lec, 6 lab" },
      "CS 200": { title: "Undergraduate Thesis", units: 3, prereq: "CS 198" },
      "Kas 1": { title: "Kasaysayan ng Pilipinas", units: 3 },
      "Philo 1": { title: "Philosophical Analysis", units: 3 },
      "Math 21": { title: "Elementary Analysis I", units: 4 },
      "Math 22": { title: "Elementary Analysis II", units: 4 },
      "Math 23": { title: "Elementary Analysis III", units: 4 },
      "Math 40": { title: "Linear Algebra", units: 4 },
      "Physics 71": { title: "Elementary Physics I", units: 4 },
      "Physics 72": { title: "Elementary Physics II", units: 4 },
      "Eng 13": { title: "Writing as Thinking", units: 3 },
      "Speech 30": { title: "Public Speaking and Persuasion", units: 3 },
      "Fil 40": { title: "Wika, Kultura at Lipunan", units: 3 },
      "Eng 30": { title: "English for the Professions", units: 3 },
      "Arts 1": { title: "Critical Perspectives in the Arts", units: 3 },
      "PI 100": { title: "The Life and Works of Jose Rizal", units: 3 },
    },
  };


  /* ───────── more programs, one per college where an official checklist could be read ─────────
   * crs: how CRS names the program / its units in "For:" and "Barred:" restrictions.
   * majors: course prefixes that count as the program's own (ranked first in Enlist). */
  const C3 = (code, units, prereq) => Object.assign({ code, units: units == null ? 3 : units, kind: "major" }, prereq ? { prereq } : {});
  const GEx = (label, any) => slot(label, 3, "ge", { any });
  const GEany = (label) => slot(label || "GE (Free choice)", 3, "ge", { anyGE: true });
  const FREE = (label) => slot(label || "Elective (Free choice)", 3, "elective");
  const LIST = (label, any, units) => slot(label, units || 3, "elective", { any });
  const SOCSCI = GEx("GE (Soc Sci 1 / Soc Sci 2)", ["Soc Sci 1", "Soc Sci 2"]);
  const STSDR = GEx("GE (STS 1 / DRMAPS)", ["STS 1", "DRMAPS"]);
  C.PRESETS["upd-bscs-2018"].college = "College of Engineering";
  C.PRESETS["upd-bscs-2018"].crs = { program: "BS CS", units: "DCS" };
  C.PRESETS["upd-bscs-2018"].majors = ["CS"];

  // College of Science — Institute of Mathematics checklist (149th UPD UC, 19 June 2018)
  const MATH_EL = ["Math 126", "Math 146", "Math 147", "Math 148", "Math 158", "Math 162", "Math 164", "Math 166", "Math 180.1", "Math 180.2", "Math 197"];
  C.PRESETS["upd-bsmath-2018"] = {
    id: "upd-bsmath-2018", name: "BS Mathematics", college: "College of Science",
    school: "UP Diliman · Institute of Mathematics", effectivity: "1st Sem AY 2018–2019", totalUnits: 138,
    crs: { program: "BS Math", units: "MATH" }, majors: ["Math"],
    note: "From the Institute of Mathematics' 2018 checklist (math.upd.edu.ph). Prerequisites are the checklist's own.",
    terms: [
      { label: "1st Year · 1st Sem", items: [ge("Philo 1"), ge("Fil 40"), ge("Kas 1"), C3("Math 21", 4), C3("CS 11", 3), C3("Stat 101", 3), PE] },
      { label: "1st Year · 2nd Sem", items: [ge("Eng 13"), C3("Math 22", 4, "Math 21"), C3("Math 108", 4, "Math 21/COI"), C3("Physics 71", 4, "Math 21"), C3("Physics 71.1", 1), PE] },
      { label: "2nd Year · 1st Sem", items: [ge("Arts 1"), C3("Math 23", 4, "Math 22"), C3("Math 110.1", 3, "Math 108/COI"), C3("Math 140", 3, "Math 108/COI"), C3("Physics 72", 4, "Physics 71"), PE, NSTP] },
      { label: "2nd Year · 2nd Sem", items: [ge("Speech 30"), SOCSCI, C3("Math 110.2", 3, "Math 110.1"), C3("Math 122", 3, "Math 22/Math 30"), C3("Math 123.1", 3, "Math 23, Math 108"), C3("Math 117", 3, "Math 108/COI"), PE, NSTP] },
      { label: "3rd Year · 1st Sem", items: [ge("STS 1"), C3("Math 110.3", 3, "Math 110.1"), C3("Math 123.2", 3, "Math 123.1"), C3("Math 150.1", 3, "Math 23, Stat 101"), LIST("Elective (Math) 1", MATH_EL), FREE("Elective (Free choice) 1")] },
      { label: "3rd Year · 2nd Sem", items: [GEany("GE (S&T course)"), C3("Math 128", 3, "Math 123.1"), C3("Math 150.2", 3, "Math 150.1"), C3("Math 171", 3, "Math 122, Math 110.2"), C3("Math 190", 2, "Junior Standing"), FREE("Elective (Free choice) 2")] },
      { label: "4th Year · 1st Sem", items: [C3("Math 133", 3, "Math 122, CS 11"), C3("Math 142", 3, "Math 123.1/COI"), C3("Math 200", 3, "Senior Standing"), LIST("Elective (Geometry)", ["Math 146", "Math 147", "Math 148"]), C3("PI 100", 3), FREE("Foreign Language I")] },
      { label: "4th Year · 2nd Sem", items: [GEany(), LIST("Elective (Math) 2", MATH_EL), LIST("Elective (Math) 3", MATH_EL), FREE("Foreign Language II"), FREE("Elective (Free choice) 3")] },
    ],
    courses: {},
  };

  // School of Statistics — BS Statistics checklist (School of Statistics sheet)
  C.PRESETS["upd-bsstat"] = {
    id: "upd-bsstat", name: "BS Statistics", college: "School of Statistics",
    school: "UP Diliman · School of Statistics", effectivity: "current checklist", totalUnits: 133,
    crs: { program: "BS (Stat)", units: "Stat" }, majors: ["Stat"],
    note: "From the School of Statistics' checklist. It lists no prerequisites, so none are checked. Math 20 (non-credit) is left out.",
    terms: [
      { label: "1st Year · 1st Sem", items: [ge("Kas 1"), ge("Eng 13"), ge("Philo 1"), GEany("GE (Elective)"), C3("Stat 114"), PE] },
      { label: "1st Year · 2nd Sem", items: [SOCSCI, ge("Arts 1"), C3("Stat 115"), C3("Stat 117"), C3("Math 21", 4), PE] },
      { label: "2nd Year · 1st Sem", items: [ge("Fil 40"), GEany("GE (Science)"), C3("Stat 121"), C3("Stat 124"), C3("Math 22", 4, "Math 21"), PE] },
      { label: "2nd Year · 2nd Sem", items: [ge("Speech 30"), C3("Stat 122"), C3("Stat 125"), C3("Math 23", 4, "Math 22"), FREE("Elective (Free choice) 1"), PE] },
      { label: "3rd Year · 1st Sem", items: [C3("Stat 131", 4), C3("Stat 134"), C3("Stat 135"), slot("Elective (Math/Stat) 1", 3, "elective", { match: "^(Math|Stat)\\s*1\\d\\d" }), FREE("Elective (Free choice) 2"), C3("PI 100"), NSTP] },
      { label: "3rd Year · 2nd Sem", items: [C3("Stat 132"), C3("Stat 133"), C3("Stat 136"), C3("Stat 138", 4), slot("Elective (Math/Stat) 2", 3, "elective", { match: "^(Math|Stat)\\s*1\\d\\d" }), FREE("Elective (Free choice) 3"), NSTP] },
      { label: "4th Year · 1st Sem", items: [STSDR, C3("Stat 142"), C3("Stat 145"), C3("Stat 146"), C3("Stat 147", 4)] },
      { label: "4th Year · 2nd Sem", items: [C3("Stat 143"), C3("Stat 148", 4), C3("Stat 149"), slot("Elective (Math/Stat) 3", 3, "elective", { match: "^(Math|Stat)\\s*1\\d\\d" }), slot("Elective (Math/Stat) 4", 3, "elective", { match: "^(Math|Stat)\\s*1\\d\\d" })] },
    ],
    courses: {},
  };

  // School of Economics — BS Economics (UPD UC 04 Nov 2024; BOR 25 Feb 2025)
  const ECON_CORE3 = ["Econ 121", "Econ 141", "Econ 151"];
  C.PRESETS["upd-bsecon-2025"] = {
    id: "upd-bsecon-2025", name: "BS Economics", college: "School of Economics",
    school: "UP Diliman · School of Economics", effectivity: "approved 2025 (BOR 25 Feb 2025)", totalUnits: 133,
    crs: { program: "BS Econ", units: "SE" }, majors: ["Econ"],
    note: "From UPSE's 2025 checklist (econ.upd.edu.ph). Math 20 (non-credit) is left out. Minor-program electives count as free electives.",
    terms: [
      { label: "1st Year · 1st Sem", items: [ge("Fil 40"), SOCSCI, ge("Eng 13"), ge("Econ 11"), C3("BA 99.1"), PE] },
      { label: "1st Year · 2nd Sem", items: [ge("Philo 1"), ge("Arts 1"), ge("Speech 30"), C3("BA 99.2", 3, "BA 99.1"), C3("Math 21", 4), PE] },
      { label: "2nd Year · 1st Sem", items: [ge("Kas 1"), C3("Econ 101", 4, "Econ 11, Math 21"), C3("Econ 102", 4, "Econ 11, Math 21"), C3("Math 30", 3, "Math 21"), C3("Stat 101"), PE, NSTP] },
      { label: "2nd Year · 2nd Sem", items: [C3("Econ 103"), C3("Econ 104"), C3("Econ 106"), FREE("Elective (Minor program) 1"), FREE("Elective (Free choice) 1"), FREE("Elective (Free choice) 2"), PE, NSTP] },
      { label: "3rd Year · 1st Sem", items: [C3("Econ 131", 4), LIST("Econ 121 / 141 / 151 (1)", ECON_CORE3), slot("Elective (Econ) 1", 3, "elective", { match: "^Econ\\s*1\\d\\d" }), FREE("Elective (Free choice) 3"), FREE("Elective (Minor program) 2"), FREE("Elective (Minor program) 3")] },
      { label: "3rd Year · 2nd Sem", items: [LIST("Econ 121 / 141 / 151 (2)", ECON_CORE3), LIST("Econ 121 / 141 / 151 (3)", ECON_CORE3), LIST("Elective (Econometrics)", ["Econ 132", "Econ 138"]), FREE("Elective (Minor program) 4"), FREE("Elective (Minor program) 5"), FREE("Elective (Free choice) 4")] },
      { label: "4th Year · 1st Sem", items: [STSDR, slot("Elective (Econ) 2", 3, "elective", { match: "^Econ\\s*1\\d\\d" }), C3("Econ 199"), LIST("Elective (Econ history)", ["Econ 109", "Econ 111", "Econ 118"]), FREE("Elective (Minor program) 6")] },
      { label: "4th Year · 2nd Sem", items: [FREE("Elective (Free choice) 5"), slot("Elective (Econ) 3", 3, "elective", { match: "^Econ\\s*1\\d\\d" }), slot("Elective (Econ) 4", 3, "elective", { match: "^Econ\\s*1\\d\\d" }), slot("Elective (Econ) 5", 3, "elective", { match: "^Econ\\s*1\\d\\d" }), C3("PI 100")] },
    ],
    courses: {},
  };

  // College of Social Sciences and Philosophy — BA Psychology (checklist effective 1st Sem AY 2022–23)
  C.PRESETS["upd-bapsych-2022"] = {
    id: "upd-bapsych-2022", name: "BA Psychology", college: "College of Social Sciences and Philosophy",
    school: "UP Diliman · Department of Psychology", effectivity: "1st Sem AY 2022–2023", totalUnits: 142,
    crs: { program: "BA Psych", units: "Psych" }, majors: ["Psych"],
    note: "From the OUR checklist. Its scan doesn't pair every course with its units, so some Psych course units are approximate. Courses marked ** can swap semesters within the year.",
    terms: [
      { label: "1st Year · 1st Sem", items: [ge("Philo 1"), ge("Kas 1"), ge("Eng 13"), C3("Psych 101"), C3("Psych 105"), FREE("Language Elective 1"), PE] },
      { label: "1st Year · 2nd Sem", items: [ge("Speech 30"), ge("Soc Sci 1"), C3("Psych 108", 3, "Psych 101"), C3("Psych 110", 5, "Psych 101"), C3("Chem 16"), C3("Chem 16.1", 2), PE] },
      { label: "2nd Year · 1st Sem", items: [ge("Arts 1"), ge("Soc Sci 2"), C3("Psych 115", 5, "Psych 110"), C3("Psych 140", 3, "Psych 101"), C3("Psych 150", 3, "Psych 101"), FREE("Language Elective 2"), PE, NSTP] },
      { label: "2nd Year · 2nd Sem", items: [ge("Fil 40"), GEx("GE (Math 10)", ["Math 10"]), C3("Psych 118", 5, "Psych 115"), C3("Psych 148"), FREE("Elective (Free choice) 1"), PE, NSTP] },
      { label: "3rd Year · 1st Sem", items: [GEany("GE (Elective) 1"), C3("Psych 162"), C3("Psych 153"), C3("Bio 11"), C3("Bio 11.1", 2), FREE("Elective (Free choice) 2")] },
      { label: "3rd Year · 2nd Sem", items: [GEany("GE (Elective) 2"), C3("Psych 163"), C3("Psych 155", 3, "Psych 101"), C3("PI 100"), FREE("Elective (Free choice) 3"), FREE("Elective (Free choice) 4")] },
      { label: "4th Year · 1st Sem", items: [C3("Psych 160"), C3("Psych 170", 3, "Psych 101"), C3("Philo 160"), FREE("Elective (Free choice) 5"), FREE("Social Science Elective 1")] },
      { label: "4th Year · 2nd Sem", items: [ge("STS 1"), C3("Psych 180", 3, "Psych 101"), C3("Psych 124"), FREE("Elective (Free choice) 6"), FREE("Social Science Elective 2")] },
    ],
    courses: {},
  };

  // National College of Public Administration and Governance — BPA (148th UPD UC, 28 May 2018)
  C.PRESETS["upd-bpa-2018"] = {
    id: "upd-bpa-2018", name: "Bachelor of Public Administration", college: "National College of Public Administration and Governance",
    school: "UP Diliman · NCPAG", effectivity: "1st Sem AY 2018–2019", totalUnits: 144,
    crs: { program: "BPA", units: "NCPAG, CPAGE" }, majors: ["PA"],
    note: "From the OUR checklist. It lists no prerequisites, so none are checked. Recommended non-PA electives: Econ 100.1, Econ 100.2, Socio 11, Psych 108, PolSc 14.",
    terms: [
      { label: "1st Year · 1st Sem", items: [ge("Arts 1"), ge("Eng 13"), ge("Kas 1"), SOCSCI, ge("Math 10"), PE] },
      { label: "1st Year · 2nd Sem", items: [ge("Fil 40"), ge("Philo 1"), ge("Speech 30"), ge("Econ 11"), C3("PA 101"), C3("PolSc 11"), PE] },
      { label: "2nd Year · 1st Sem", items: [ge("Eng 30"), C3("PA 102"), C3("PA 111"), C3("Acctg 1"), C3("Psych 101"), FREE("Elective (Non-PA) 1"), PE, NSTP] },
      { label: "2nd Year · 2nd Sem", items: [C3("PA 103"), C3("PA 112"), C3("PA 121"), C3("PA 141"), C3("Stat 101"), FREE("Elective (Non-PA) 2"), PE, NSTP] },
      { label: "3rd Year · 1st Sem", items: [STSDR, C3("PA 104"), C3("PA 113"), C3("PA 131"), C3("PA 142"), FREE("Elective (Non-PA) 3")] },
      { label: "3rd Year · 2nd Sem", items: [C3("PA 105"), C3("PA 124"), C3("PA 143"), C3("PA 151"), FREE("Elective (Non-PA) 4"), FREE("Elective (Non-PA) 5")] },
      { label: "Midyear", items: [C3("PA 181", 6)] },
      { label: "4th Year · 1st Sem", items: [C3("PA 106"), C3("PA 132"), C3("PA 152"), C3("PA 191", 3, "Junior Standing"), C3("PA 199.1"), FREE("Elective (Non-PA) 6")] },
      { label: "4th Year · 2nd Sem", items: [C3("PA 107"), C3("PA 108"), LIST("PA 191 (second topic)", ["PA 191"]), C3("PA 199.2", 3, "PA 199.1"), C3("PI 100")] },
    ],
    courses: {},
  };

  // Asian Institute of Tourism — BS Tourism (AIT's published checklist)
  const TOUR_EL = ["Tour 116", "Tour 117", "Tour 118", "Tour 145", "Tour 166", "Tour 167", "Tour 168", "Tour 197"];
  C.PRESETS["upd-bstour"] = {
    id: "upd-bstour", name: "BS Tourism", college: "Asian Institute of Tourism",
    school: "UP Diliman · AIT", effectivity: "current checklist", totalUnits: 145,
    crs: { program: "BS Tourism", units: "AIT" }, majors: ["Tour"],
    note: "From AIT's checklist (ait.upd.edu.ph), with its prerequisites. Electives can be Tour electives or other courses.",
    terms: [
      { label: "1st Year · 1st Sem", items: [C3("Tour 110"), C3("Tour 102", 4), C3("Tour 120", 4), ge("Math 2"), ge("Eng 13"), PE] },
      { label: "1st Year · 2nd Sem", items: [C3("Tour 112", 3, "Tour 110"), C3("Tour 113", 3, "Tour 110"), C3("Tour 161", 3, "Tour 110, Tour 120"), ge("Arts 1"), ge("Econ 11"), ge("Kas 1"), PE] },
      { label: "Midyear", items: [NSTP, NSTP] },
      { label: "2nd Year · 1st Sem", items: [C3("Tour 114", 3, "Tour 113"), C3("Tour 122", 3, "Tour 110, Tour 120"), C3("Tour 130", 3, "Tour 110, Tour 120"), C3("Tour 151", 3, "Tour 110, Tour 120"), C3("Tour 181", 3, "Tour 112, Tour 120"), ge("Philo 1"), PE] },
      { label: "2nd Year · 2nd Sem", items: [ge("Soc Sci 1"), ge("Fil 40"), C3("Tour 119", 3, "Tour 122"), C3("Tour 153", 3, "Tour 151"), C3("Tour 182", 3, "Tour 181"), ge("Speech 30"), PE] },
      { label: "3rd Year · 1st Sem", items: [C3("Tour 144", 3, "Junior Standing"), C3("Tour 131", 3, "Junior Standing"), C3("Tour 175", 5, "Tour 102, Tour 110, Tour 112, Tour 114"), ge("STS 1"), LIST("Elective", TOUR_EL.concat([])), FREE("Elective (Free choice) 1")] },
      { label: "3rd Year · 2nd Sem", items: [C3("Tour 111", 3, "Tour 122"), C3("Tour 136", 3, "Tour 131"), C3("Tour 126", 3, "Tour 131, Tour 151"), FREE("Elective (Free choice) 2"), FREE("Elective (Free choice) 3"), FREE("Elective (Free choice) 4")] },
      { label: "Midyear (after 3rd year)", items: [C3("Tour 109", 6, "Tour 122, Tour 175")] },
      { label: "4th Year · 1st Sem", items: [C3("PI 100"), C3("Tour 121", 3, "Tour 109"), C3("Tour 192", 3, "Senior Standing"), C3("Tour 199", 3, "Tour 130"), FREE("Elective (Free choice) 5")] },
      { label: "4th Year · 2nd Sem", items: [C3("Tour 115", 3, "Senior Standing, Tour 136"), C3("Tour 198"), C3("Tour 200"), FREE("Elective (Free choice) 6"), FREE("Elective (Free choice) 7")] },
    ],
    courses: {},
  };

  // College of Education — BEEd (Mathematics Education) (UP CEd's published checklist)
  C.PRESETS["upd-beed-math"] = {
    id: "upd-beed-math", name: "BEEd (Mathematics Education)", college: "College of Education",
    school: "UP Diliman · College of Education", effectivity: "current checklist", totalUnits: 140,
    crs: { program: "BEEd", units: "Educ" }, majors: ["EDFD", "EDTECH", "EDUC", "EDL", "EDSC", "EDH", "EDRE", "EDCS", "EDCO", "EDMA", "EDLit", "EDSSE", "EDAD"],
    note: "From UP CEd's BEEd checklist. Its 3rd-year unit totals don't add up, so EDSC 122 is placed in the midyear it lists. Language electives: six units in one language, or EDL 125 plus one language course.",
    terms: [
      { label: "1st Year · 1st Sem", items: [C3("EDFD 116"), C3("EDTECH 101"), C3("EDUC 100"), ge("Eng 13"), ge("Kas 1"), PE] },
      { label: "1st Year · 2nd Sem", items: [C3("EDFD 100"), C3("EDL 106"), C3("EDSC 103"), C3("EDUC 102"), C3("EDSC 123"), ge("Fil 40"), PE] },
      { label: "2nd Year · 1st Sem", items: [C3("EDFD 121"), C3("EDH 115"), C3("EDRE 146"), C3("EDSC 124"), C3("Math 21", 4), GEx("GE (Math 2 / Math 10)", ["Math 2", "Math 10"]), PE, NSTP] },
      { label: "2nd Year · 2nd Sem", items: [C3("EDCS 101"), C3("EDCO 104"), C3("EDFD 120"), C3("EDMA 101"), C3("EDSC 113"), ge("Philo 1"), PE, NSTP] },
      { label: "3rd Year · 1st Sem", items: [C3("EDLit 169"), C3("EDSC 111"), C3("EDSSE 105"), C3("EDUC 186"), C3("Stat 101"), FREE("Language Elective 1"), SOCSCI] },
      { label: "3rd Year · 2nd Sem", items: [C3("EDAD 102"), C3("EDLit 179"), C3("EDRE 101"), C3("Math 108", 4, "Math 21"), FREE("Language Elective 2"), ge("Arts 1")] },
      { label: "Midyear", items: [C3("EDSC 122")] },
      { label: "4th Year · 1st Sem", items: [C3("PI 100"), C3("EDSC 102"), C3("EDUC 111"), C3("EDSC 106"), FREE(), STSDR] },
      { label: "4th Year · 2nd Sem", items: [C3("EDUC 180", 8), C3("EDUC 181", 2)] },
    ],
    courses: {},
  };

  // prerequisites live in "courses" (where Cutoff reads them); copy them there from the items
  Object.values(C.PRESETS).forEach((p) => p.terms.forEach((t) => t.items.forEach((it) => {
    if (!it.code) return;
    const c = (p.courses[it.code] = p.courses[it.code] || { title: "", units: it.units });
    if (it.prereq && !c.prereq) c.prereq = it.prereq;
    delete it.prereq;
  })));

  C.CURRICULUM_TEXT_EXAMPLE = [
    "# BS Something | UP Diliman",
    "== 1st Year · 1st Sem",
    "Math 21 | Elementary Analysis I | 4",
    "Chem 16 | General Chemistry I | 3",
    "[GE] Kas 1 | 3",
    "[PE] PE | 2",
    "== 1st Year · 2nd Sem",
    "Math 22 | Elementary Analysis II | 4 | Math 21",
    "[GE] GE (Socsci 1/Socsci 2) | 3",
    "[NSTP] NSTP | 3",
  ].join("\n");
})(typeof globalThis !== "undefined" ? globalThis : this);
