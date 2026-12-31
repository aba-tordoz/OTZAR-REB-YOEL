/* The search page. Loaded, with data/find.js, only when a visitor opens it. */
(function () {
  "use strict";
  const A = window.OtzarApp, T = window.OtzarText, V = window.OtzarViews, { BOOT } = A, { esc, icon, length, facts, count } = V;
  const PAGE = 30, LETTERS = [..."והבלמשכד"], PREFIXES = [...LETTERS, ...LETTERS.flatMap(a => LETTERS.map(b => a + b))];
  // Words that say nothing here: every recording is a shiur of Reb Yoel
  const NOISE = new Set("שיעור שיעורים שיעורי של על את עם ר רב הרב רבי יואל כהן קאהן reb rabbi yoel kahn shiur shiurim ביאור לימוד הקלטה הקלטות מה זה מהי מהו מהם איך למה מי מיהו מתי האם איזה איזו אני רוצה לשמוע איפה יש לומדים ללמוד שומעים להתחיל דה וגו גו וכו כו כק שליטא זצל זל עה נע about what whats is the of on and in for how to where who why when".split(" "));
  const KEYS = Object.fromEntries([..."qwertyuiopasdfghjkl;zxcvbnm,./'"].map((k, i) => [k, "/'קראטוןםפשדגכעיחלךףזסבהנמצתץ.,"[i]]));
  const MONTHS = new Set("תשרי חשון חשוון מרחשון מרחשוון כסלו טבת שבט אדר ניסן אייר סיון סיוון תמוז אב אלול עומר".split(" "));
  const month = w => (MONTHS.has(w) ? w : /^[בל]/.test(w || "") && MONTHS.has(w.slice(1)) ? w.slice(1) : "");       // באב, לעומר
  const TONGUES = { עברית: "he", hebrew: "he", ivrit: "he", אידיש: "yi", אידית: "yi", yiddish: "yi", yidish: "yi" };
  // With a language, these ask for everything there is in it: סדרות בעברית
  const ALL = new Set("סדרה סדרות ספר ספרים כל כול רק גם משהו יש לי להאזין האזנה בשפה בשפת שפה lessons lesson classes class series audio only all".split(" "));

  let index = null, shown = PAGE, results = null, timer = 0;

  /* ---- the index: one line of words for every folder and every lesson that says more than its folder ----
     Every different word is kept once and has a number, so a question is compared with each word once and not with each lesson. */
  const FINAL = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" }, open = w => w.replace(/[ךםןףץ]/g, c => FINAL[c]);     // ניגון finds ניגונים
  let spelled = null;                                       // abbreviations in full (speller in js/text.js), for the names here and for the question
  const words = text => [...new Set([spelled.canon(text), spelled.spell(text)].flatMap(s => open(T.catalogSearchText(s)).split(" ")).filter(Boolean))];
  const plain = text => open(T.normSearchText(spelled.canon(text), true)).split(" ").filter(Boolean);
  // Letters י and ו inside a word may be written or not (תפילה, תפלה). Compared only when the word itself is nowhere.
  const frame = w => w[0] + w.slice(1, -1).replace(/[יו]/g, "") + w.slice(-1);
  // One spelling only adds letters to the other: ושוב and וישב are two words. So are ספירות and ספירת, שלום and שלם.
  const within = (a, b) => { let i = 0; for (const c of b) if (c === a[i]) i++; return i === a.length; }, close = w => /[יו][תמ]$/.test(w);
  const alike = (a, b) => frame(a) === frame(b) && close(a) === close(b) && (within(a, b) || within(b, a));
  const FORMS = /^(?:[הותי]|ימ|ינ|ות|יו|יה|ית|כמ|נו|תי|תו|יות|ותי|ותיו)$/;                                  // endings of one word: אור finds אורות, שמע does not find שמעון

  function build(find) {
    if (index?.entries) return;
    spelled = T.speller(find);
    const list = [], at = new Map(), code = w => at.get(w) ?? (at.set(w, list.length), list.push(w) - 1);
    const field = (text, weight) => [words(text).map(code), weight];
    const shelves = BOOT.shelves.map((s, i) => ({ kind: "shelf", i, slug: s[0], name: s[1], fields: [field(s[1], 9), field(s[2], 7)], size: plain(s[1]).length, volumes: new Map(), chapters: new Set(), chapter: "" }));
    const same = new Map();
    index = { english: find.english, numbers: find.numbers, same, rebbes: new Map(find.rebbes.flatMap((names, i) => names.map(name => [whose(name), i]))) };
    for (const group of find.same) { const g = group.map(open); for (const w of g) same.set(w, [...new Set([...(same.get(w) || []), ...g])]); }
    const units = find.u.map(u => {
      const shelf = shelves[u[0]], weekly = shelf.slug === "parsha";
      const [, word, letters] = /^(פרק|סימן|סעיף) (\S+)$/.exec(T.normSearchText(u[3], true)) || [];
      if (word) { shelf.chapter = word; shelf.chapters.add(T.chapterNumber(letters)); }
      return { kind: "unit", u, shelf, names: [], langs: u[9], size: plain(u[3]).length, ready: BOOT.shelves[u[0]][9] === "topics",
        fields: [field(weekly ? `פרשת ${u[3]}` : u[3], 9), field(u[4], 5), field(u[5], 5), field(`${shelf.name} ${BOOT.shelves[u[0]][2]}`, 5), field(`${u[10]} ${u[11]}`, 4), field(u[8], 2)] };
    });
    for (const [row, names] of find.names) { units[row].names = names; units[row].fields.push(field(names.join(" ").split(" ").filter(w => at.has(open(w)) || !at.has(open(w.slice(1)))).join(" "), 3)); }     // לתניא is no new word when תניא is there
    const names = new Map();                                // a parsha, a day, or another name of a page -> the page
    for (const e of units) for (const name of [...(e.ready && /^(?:parsha|moadim)$/.test(e.shelf.slug) ? [e.u[3]] : []), ...e.names]) {
      const key = nameKey(dates(split(name)));
      names.set(key, [...new Set([...(names.get(key) || []), e])]);
    }
    const lessons = find.l.map(l => ({ kind: "lesson", l, unit: units[l[0]], shelf: units[l[0]].shelf, langs: l[6], size: plain(l[3]).length, fields: [field(`${l[3]} ${l[8] || ""}`, 8), field(l[7], 3)] }));
    const courses = find.c.map(([s, id, name, langs, range, n]) => ({ kind: "course", shelf: shelves[s], id, name, langs, range, n })).sort((a, b) => b.n - a.n);
    const by = Object.fromEntries(Object.entries(find.by).map(([l, list]) => [l, new Map(list.map(([s, n]) => [shelves[s], n]))]));
    const volumes = find.v.map(([s, vol, name, n]) => {
      const e = { kind: "volume", vol, name, n, shelf: shelves[s], own: plain(name) }, number = /^(?:חלק|מלוקט) (\S+)$/.exec(T.normSearchText(name, true));
      if (number && T.chapterNumber(number[1])) e.shelf.volumes.set(T.chapterNumber(number[1]), e);
      return e;
    });
    const ideas = new Map(find.ideas.flatMap(([names, rows]) => names.map(name => [ideaKey(name), { names: names.map(ideaKey), pages: rows.map(i => units[i]) }])));
    const books = shelves.flatMap(s => find.books[s.i].map(name => ({ shelf: s, words: name.split(" ").map(sound) }))).sort((a, b) => b.words.length - a.words.length);
    for (const v of volumes) {                             // a volume whose folders all carry its name (באתי לגני) says nothing that they do not
      const own = v.own.map(w => at.get(w));
      v.shown = v.n > 0 && !units.filter(e => e.shelf === v.shelf && e.u[5] === v.name).every(e => own.every(i => e.fields[0][0].includes(i)));
    }
    const entries = [...shelves, ...units, ...lessons], holders = list.map(() => []);      // word -> the entries that have it
    entries.forEach((e, no) => { e.no = no; for (const [ids] of e.fields) for (const i of ids) holders[i].push(no); });
    const frames = new Map(), order = list.map((w, i) => [w, i]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    list.forEach((w, i) => { const f = frame(w); if (frames.has(f)) frames.get(f).push(i); else frames.set(f, [i]); });
    index = { ...index, names, ideas, courses, by, shelves, units, lessons, volumes, books, weekly: new Set(find.weekly.map(weekKey)), whole: new Set(find.whole.map(open)), list, size: list.length, entries: entries.length, holders, at, frames, order, grades: new Map() };
  }
  const sound = w => (/[a-z]/.test(w) ? T.latin(w) : open(w));

  /* ---- the question ---- */
  const split = text => T.catalogSearchText(spelled.canon(text), true).split(" ").filter(Boolean);
  /* "הפרשה של השבוע", "parsha of the week": the parsha that the home page shows this week */
  const weekKey = text => split(text).filter(w => !NOISE.has(w)).map(sound).join(" ");
  function thisWeek() {
    const ids = [...A.weekHtml(new Date(), "parsha").matchAll(/data-play-unit="([^"]+)"/g)].map(m => m[1]);
    return ids.map(id => index.units.find(e => e.shelf.slug === "parsha" && e.u[2] === id)).filter(Boolean);
  }
  /* Names written in English become Hebrew first, the longest name first: "simchas torah" is not "simcha" and "torah" */
  function hebrew(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length;) {
      let n = /^[a-z]/.test(tokens[i]) ? 5 : 0, to = "";
      for (; n && !to; n--) if (i + n <= tokens.length && tokens.slice(i, i + n).every(w => /^[a-z]+$/.test(w))) to = index.english[T.englishKey(tokens.slice(i, i + n))] || "";
      if (to) { out.push(...to.split(" ")); i += n + 1; } else out.push(tokens[i++]);
    }
    return out;
  }
  /* A day of a month, however it is written: 19 כסלו, י״ט בכסלו, יוד טית כסלו, yud tes kislev, kislev 19 = יום#19# כסלו */
  function dates(tokens) {
    const day = w => { const n = T.chapterNumber(w.replace(/^(\d+)(?:st|nd|rd|th)$/, "$1")); return n <= 33 ? n : 0; };
    const said = w => +(index.numbers[/[a-z]/.test(w) ? T.englishKey([w]) : w] || 0), out = [];
    for (let i = 0; i < tokens.length;) {
      const days = [];
      let k = i, open = 0;                                  // open: a spoken ten that may still get its unit (yud + tes)
      for (; k < tokens.length; k++) {
        const two = said(`${tokens[k]} ${tokens[k + 1]}`), n = two || day(tokens[k]), s = n ? 0 : said(tokens[k]);
        if (n) { days.push(n); open = 0; if (two) k++; } else if (s) { if (s < open) days[days.length - 1] += s; else days.push(s); open = s < open ? 0 : s; } else break;
      }
      if (days.length && /^(?:of|ב|ל)$/.test(tokens[k])) k++;
      const name = month(tokens[k]), after = !days.length && month(tokens[i]) && /^\d{1,2}$/.test(tokens[i + 1]) && !month(tokens[i + 2]) && day(tokens[i + 1]);
      if (days.length && name) { out.push(...days.map(n => `יום#${n}#`), name); i = k + 1; }
      else if (after) { out.push(`יום#${after}#`, month(tokens[i])); i += 2; }
      else out.push(tokens[i++]);
    }
    return out;
  }
  /* An idea of Chassidus: "צמצום", "ענין הצמצום", "מה זה צמצום" are one question */
  const ideaKey = text => split(text).filter(w => !NOISE.has(w) && !/^(?:ענין|עניין|ענינו|נושא|מושג|סוד|בחינת|פירוש)$/.test(w)).map(w => [...alternatives(open(w.replace(/^ה(?=...)/, "")))].sort()[0]).sort().join(" ");
  /* Somebody who asks for Reb Yoel himself, or for where to begin: every word is his name, or says "beginner" */
  const HIM = /^(?:ה?רב|ר|רבי|יואל|כהן|קאהן|קהאן|כאהן|קהן|reb|rav|harav|rabbi|yoel|joel|kahn|kahan|kohn|cohen|kohen)$/, SURE = /^(?:יואל|קאהן|קהאן|כאהן|yoel|joel|kahn|kahan)$/;
  function newcomer(text) {
    const list = T.normSearchText(text, true).split(" ").filter(Boolean);
    if (list.length && list.every(w => HIM.test(w)) && list.some(w => SURE.test(w))) return "him";
    return list.some(w => /^(?:ל?מתחילים?|להתחיל|beginners?|beginner|start)$/.test(w)) && list.every(w => NOISE.has(w) || /^(?:ל?מתחילים?|מאיפה|מהיכן|היכן|במה|ממה|כדאי|חסידות|beginners?|start|to|begin|here|i)$/.test(w)) ? "begin" : "";
  }
  /* What the Rebbe said in one year: "שיחות תשמ״ז", "התוועדויות תשמ״ו". They stand in the shelf of the chazaros, by year. */
  const SAID = /^[הב]?(?:שיחה|שיחות|שיחת|התוועדות|התוועדויות|פארברענגען|farbrengens?|farbrengen|sicha|sichah|sichos|sichot)$/;
  function yearOf(text) {
    const list = split(text).filter(w => !NOISE.has(w) && !/^(?:הרבי|רבי|rebbe|משנת|שנת|בשנת)$/.test(w)), rest = list.filter(w => !SAID.test(w));
    if (rest.length !== 1 || list.length < 2) return null;
    const said = open(rest[0]).replace(/^[במ](?=תש)/, "");
    return index.volumes.find(v => v.shelf.slug === "chazaros" && v.own.length === 1 && v.own[0] === said) || null;
  }
  const nameKey = list => list.filter(w => !NOISE.has(w)).map(w => (w.includes("#") ? w : [...alternatives(open(w))].sort()[0])).join(" ");
  /* The pages whose name is the whole question: "סוכות", "חג הפסח", "שבת פרשת נח". Also two together: "מטות מסעי" */
  function named(tokens) {
    let list = tokens.filter(w => !NOISE.has(w)), feast = false;
    const page = words => index.names.get(nameKey(words));
    const cut = words => {
      if (!words.length) return [];
      for (let n = words.length; n; n--) {
        const some = page(words.slice(0, n)), rest = some && cut(words.slice(n).map((w, i) => (i ? w : w.replace(/^ו(?=[א-ת]{3})/, ""))));
        if (rest) return [...some, ...rest];
      }
      return null;
    };
    for (;;) {
      const found = cut(list) || (feast && list[0]?.startsWith("ה") && cut([list[0].slice(1), ...list.slice(1)]));
      if (found || !/^(?:חג|ימי|ערב|שבת|פרשת|פרשה|parsh[ao]s?|parshat)$/.test(list[0])) return found || [];
      feast = /^(?:חג|ימי|ערב)$/.test(list[0]);
      list = list.slice(1);
    }
  }
  /* "תניא בעברית": the language, and the question without it */
  function tongue(typed) {
    const list = typed.trim().split(/\s+/), found = new Set();
    const rest = list.filter(w => { const l = TONGUES[T.normSearchText(w, true).replace(/^[בהו]{1,2}(?=[עא])/, "")]; if (l) found.add(l); return !l; });
    const asks = found.size ? rest.filter(w => !/^(?:in|בשפה|בשפת|שפה|בלשון)$/i.test(w)) : rest;
    return { rest: asks.join(" "), lang: found.size === 1 ? [...found][0] : "", said: found.size > 0 };
  }
  /* "לקו״ש ח״ו", "melukat 3", "תניא פל״ב": the book, and the volume or chapter that follows its name */
  function readBook(tokens) {
    const heard = tokens.map(sound);
    for (const { shelf, words: name } of index.books) {
      const from = heard.findIndex((_, i) => name.every((w, k) => heard[i + k] === w));
      if (from < 0) continue;
      const after = from + name.length, [a = "", b = ""] = tokens.slice(after), n = T.chapterNumber;
      const known = x => (shelf.volumes.has(x) ? "volume" : shelf.chapters.has(x) ? "chapter" : "");
      let number = 0, used = 0, kind = "";
      const inWord = /^פרק#(\d+)#$/.exec(a);
      if (inWord) { number = +inWord[1]; used = 1; kind = "chapter"; }
      else if (/^(?:חלק|כרך|סימן|סעיף|אגרת)$/.test(a) && n(b)) { number = n(b); used = 2; if (known(number) === (/^(?:חלק|כרך)$/.test(a) ? "volume" : "chapter")) kind = known(number); else number = 0; }
      else if (/^[חפס]./.test(a) && n(a.slice(1)) && known(n(a.slice(1))) === (a[0] === "ח" ? "volume" : "chapter")) { number = n(a.slice(1)); used = 1; }
      else if (n(a) && !MONTHS.has(b)) { number = n(a); used = 1; }
      kind = number ? kind || known(number) : "";
      if (kind === "chapter" && known(number) !== "chapter") kind = "";
      return { shelf, kind, number, typed: tokens.slice(from, after), before: tokens.slice(0, from), after: tokens.slice(after + (kind ? used : 0)) };
    }
    return null;
  }
  /* A Rebbe's name and nothing else ("הרבי הרש״ב", "ספרי הצמח צדק", "the alter rebbe"): his place in BOOT.rebbes */
  const TITLES = new Set("כק זיע נע נבגמ זצל זצוקל זל שליטא ספר ספרי ספרים הספרים כתבי מאמרי מאמרים תורת book books sefer sefarim seforim by s".split(" "));
  function whose(text) {
    const list = split(text).filter(w => !TITLES.has(w) && (w === "רבי" || !NOISE.has(w)));
    return (list.length > 1 && list[0] === "רבי" ? list.slice(1) : list).map(sound).join(" ");
  }
  const alternatives = w => (index.same.get(w) || [w]);
  function read(text) {
    const s = T.catalogSearchText(spelled.canon(text), true).replace(/(^| )(?:chapter|perek) (\d+)(?= |$)/g, "$1פרק#$2#").replace(/(^| )(?:volume|vol|chelek|part) (\d+)(?= |$)/g, "$1חלק $2");
    const line = dates(hebrew(s.split(" ").filter(Boolean))), ask = readBook(line), terms = [], dull = [];
    const add = list => {
      const at = list.findIndex(w => w.startsWith("יום#"));
      if (at >= 0) {                                        // the day is never a chapter, and the month is written with ב or without
        const days = list.slice(at), end = days.findIndex(w => !w.startsWith("יום#")), also = { 6: ["ואו"], 9: ["תשעה"], 10: ["יוד"], 18: ["חי"], 20: ["כפ"] };
        add(list.slice(0, at));
        for (const w of days.slice(0, end)) { const n = +w.split("#")[1], letters = T.chapterLetters(n); terms.push({ typed: letters, alts: [letters, ...(also[n] || [])].map(x => [open(x)]) }); }
        terms.push({ typed: days[end], alts: alternatives(open(days[end])).flatMap(w => [[w], ["ב" + w]]) });
        return add(days.slice(end + 1));
      }
      const line = list.map((w, i) => w === "ד" && /^(?:אחדות|אהבת|יראת|עבודת|אמונת|ידיעת)$/.test(list[i - 1]) ? "ה" : w).join(" ");
      for (const t of T.buildQueryTerms(line)) {
        const typed = [].concat(t).at(-1), alts = [].concat(t).map(x => x.split(" ").map(open));
        const n = alts.length === 1 && typed.length < 4 && typed !== "ה" && T.chapterNumber(typed);      // "תניא לב" means chapter 32 as well as the word
        (alts.length === 1 && NOISE.has(typed) ? dull : terms).push({ typed: typed.replace(/#/g, " ").trim(), alts: [...alts.flatMap(a => (a.length === 1 ? alternatives(a[0]).map(w => [w]) : [a])), ...(n ? [[`פרק#${n}#`]] : [])] });
      }
    };
    if (!ask) add(line);
    else {
      add(ask.before);
      if (ask.kind !== "volume") terms.push({ typed: ask.typed.join(" "), shelf: ask.shelf, alts: [ask.typed.map(open), plain(ask.shelf.name)] });
      if (ask.kind === "chapter") terms.push({ typed: `${ask.shelf.chapter} ${ask.number}`, exact: true, alts: [ask.shelf.chapter === "פרק" ? [`פרק#${ask.number}#`] : [open(ask.shelf.chapter), open(T.chapterLetters(ask.number))]] });
      add(ask.after);
    }
    return { named: named(line), terms: terms.length || ask ? terms : dull, shelf: ask?.shelf, volume: ask?.kind === "volume" ? ask.shelf.volumes.get(ask.number) : null };
  }

  /* 0 nothing, .5 with a letter in front (בתניא), .7 the beginning of a word, 1 the word itself */
  function grade(word) {
    let g = index.grades.get(word);
    if (g) return g;
    g = new Float32Array(index.size);
    const set = (i, value) => { if (!g[i]) g.hits.push(i); if (g[i] < value) g[i] = value; if (g.best < value) g.best = value; };
    g.best = 0;
    g.hits = [];
    if (index.at.has(word)) set(index.at.get(word), 1);
    if (word.length > 2) for (const p of PREFIXES) if (index.at.has(p + word)) set(index.at.get(p + word), 0.5);
    const own = g.best > 0 || index.whole.has(word);
    if (!word.includes("#") && (word.length > 2 || (word.length === 2 && !own))) {
      let low = 0, high = index.order.length;
      while (low < high) { const mid = (low + high) >> 1; if (index.order[mid][0] < word) low = mid + 1; else high = mid; }
      for (; index.order[low]?.[0].startsWith(word); low++) if (word.length > 3 || !own || FORMS.test(index.order[low][0].slice(word.length))) set(index.order[low][1], 0.7);
    }
    if (index.grades.size > 300) index.grades.clear();
    index.grades.set(word, g);
    return g;
  }
  function loose(word) {
    const list = word.length > 3 && /^[א-ת]+$/.test(word) && index.frames.get(frame(word)), g = new Float32Array(index.size);
    g.hits = (list || []).filter(i => alike(word, index.list[i]));
    for (const i of g.hits) g[i] = 0.6;
    g.best = g.hits.length ? 0.6 : 0;
    return g;
  }
  /* The word itself, also with a letter in front: הרבי does not find הרבים */
  function exactly(word) {
    const all = grade(word), g = new Float32Array(index.size);
    g.hits = all.hits.filter(i => all[i] !== Math.fround(0.7));
    for (const i of g.hits) g[i] = all[i];
    g.best = Math.max(0, ...g.hits.map(i => g[i]));
    return g;
  }
  function wordScore(term, entry, nameOnly) {
    let best = 0;
    if (!term.on[entry.no]) return 0;
    for (const alt of term.grades) for (const [list, weight] of entry.fields) {
      if (nameOnly && list !== entry.fields[0][0]) break;
      if (weight <= best) continue;
      let all = 1;
      for (const g of alt) { let one = 0; for (const i of list) if (g[i] > one) one = g[i]; if (term.shelf && one < 1) one = 0; if (one < all) all = one; if (!all) break; }
      if (all * weight > best) best = all * weight;
    }
    return best;
  }
  const termScore = (term, entry) => Math.max(term.shelf && term.shelf === entry.shelf ? 5 : 0, wordScore(term, entry));
  const inName = (term, entry) => wordScore(term, entry, true);
  const grades = (alts, rule = grade) => alts.map(a => a.map(rule)).filter(a => a.every(g => g.best));
  /* Without the letter ה or ב in front, when the full word is nowhere: "הגאולה" finds "גאולה" */
  const bare = w => (w.length > 3 && /^[הבלוכמש]/.test(w) ? alternatives(w.slice(1)) : []);

  function search(text, lang) {
    if (index.weekly.has(weekKey(text))) {
      const shelf = index.shelves.find(s => s.slug === "parsha"), now = thisWeek(), fits = now.filter(e => !lang || e.langs.split(",").includes(lang));
      return { terms: [], missing: [], near: false, pages: fits.map(e => ({ ...e, week: true })), shelves: !lang || index.by[lang].has(shelf) ? [shelf] : [], volumes: [], list: [], maybe: [], weekless: fits.length ? [] : now };
    }
    const year = yearOf(text);
    if (year) {
      const r = find(`חזרה ${year.name}`, lang), own = find(text, lang), more = own && !own.near && !own.missing.length ? own : { shelves: [], list: [] };
      return { ...r, volumes: [year, ...r.volumes.filter(v => v !== year)], shelves: [...r.shelves, ...more.shelves.filter(s => !r.shelves.includes(s))], list: [...r.list, ...more.list.filter(e => !r.list.includes(e))], yearly: year.name };
    }
    if (/^(?:תניא )?(?:קונטרס|קונטרוס) אחרון(?: תניא)?$|^kunt(?:re|e)s acha?ron$/i.test(text.trim().replace(/\s+/g, " ")))      // a part of the book that nobody recorded
      return { terms: [], missing: [], near: false, lang, pages: [], shelves: [], volumes: [], list: [], maybe: [], empty: { shelf: index.shelves.find(s => s.slug === "igeres-hakodesh"), name: "קונטרס אחרון" } };
    const idea = index.ideas.get(ideaKey(text)), taught = idea?.pages.filter(e => !lang || e.langs.split(",").includes(lang));
    if (taught?.length) {
      const r = find(text, lang), rest = r && !r.near && !r.missing.length ? r : { terms: r?.terms || [], shelves: [], volumes: [], list: [], maybe: [] };
      // A maamar or a lesson that opens with these words comes before the chapters; a melody does not
      const others = [...(rest.pages || []), ...rest.list].filter(e => !taught.includes(e));
      const called = others.filter(e => /^(?:unit|lesson)$/.test(e.kind) && e.shelf.slug !== "nigunim" && idea.names.some(name => ideaKey(plain(e.kind === "unit" ? e.u[3] : e.l[3]).slice(0, name.split(" ").length).join(" ")) === name));
      return { ...rest, missing: [], near: false, pages: [...called, ...taught], taught: true, list: others.filter(e => !called.includes(e)) };
    }
    const i = readBook(split(text)) ? undefined : index.rebbes.get(whose(text));
    if (i === undefined) return find(text, lang);
    const [name, full] = BOOT.rebbes[i], mine = index.shelves.filter(s => BOOT.shelves[s.i][5] === i && (!lang || index.by[lang].has(s)));
    const rest = find(name.replace(/^אדמו״ר (?!הזקן)/, ""), lang, true);                       // his books, and then what has his name in it
    return { ...rest, missing: [], near: false, writer: mine.length && { name, full }, shelves: [...mine, ...rest.shelves.filter(s => !mine.includes(s))], list: rest.near ? [] : rest.list };
  }
  /* wide: a volume was asked for and does not have the rest of the question. 1 looks in the whole book, 2 everywhere */
  function find(text, lang, strict, wide = 0) {
    const asked = read(text), missing = [], fitsLang = e => !lang || e.langs.split(",").includes(lang);
    if (!asked.terms.length && !asked.volume) return null;
    const terms = asked.terms.filter(t => {
      t.grades = grades(t.alts, strict ? exactly : grade);
      if (!t.exact && !t.grades.some(a => a.every(g => g.best > 0.5))) t.grades.push(...grades([open(t.typed).split(" ")], loose));
      if (!t.grades.length && !t.exact) t.grades = grades(t.alts.flatMap(a => (a.length === 1 ? bare(a[0]).map(w => [w]) : [])), w => (w.length > 3 ? grade(w) : exactly(w)));
      if (!t.grades.length && !t.shelf && !asked.named.length) missing.push(t.typed);
      t.on = new Uint8Array(index.entries);
      for (const g of new Set(t.grades.flat())) for (const i of g.hits) for (const e of index.holders[i]) t.on[e] = 1;
      return t.grades.length || t.shelf;
    });
    const none = { terms, missing, near: false, lang, pages: [], shelves: [], volumes: [], list: [], maybe: [] };
    if (asked.volume && !asked.volume.n && !wide) return { ...none, empty: asked.volume, shelves: [asked.volume.shelf], list: terms.length ? elsewhere() : [] };
    if (!terms.length && !asked.volume && !asked.named.length) return none;
    function elsewhere() {
      for (const far of [1, 2]) { const r = find(text, lang, strict, far); if (r.list.length && !r.near) return r.list; }
      return [];
    }
    const whole = lang && !asked.volume && terms.length && terms.every(t => t.shelf);      // "תניא בעברית": all of the book that is in that language

    const inside = wide ? e => wide === 2 || e.shelf === asked.volume.shelf : asked.volume ? e => e.shelf === asked.volume.shelf && e.u[5] === asked.volume.name : null;
    const first = terms[0]?.grades[0]?.[0];
    const opens = e => (first && e.fields[0][0].length && first[e.fields[0][0][0]] >= 0.7 ? 3 : 0) - Math.min(4, e.size / 4);      // short names that open with the word come first
    const total = p => p.reduce((a, b) => a + b, 0), scores = new Map(), list = [], maybe = [];

    const shelves = asked.volume ? [] : index.shelves.map(s => [s, terms.map(t => (t.shelf === s ? 20 : termScore(t, s)))]).filter(([s, p]) => p.every(Boolean) && (!lang || index.by[lang].has(s))).map(([s, p]) => [s, total(p)]).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 4);
    // A volume, when its whole name was written: כסלו, תשמ״ג, המשך תרנ״ט
    const is = (g, w) => g[index.at.get(w)] === 1, spoken = terms.filter(t => !t.shelf);
    const volumes = asked.volume ? [asked.volume] : index.volumes.filter(v => v.shown && terms.every(t => !t.shelf || t.shelf === v.shelf)
      && v.own.every(w => spoken.some(t => t.grades.some(a => a.some(g => is(g, w))))) && spoken.every(t => t.grades.some(a => a.every(g => v.own.some(w => is(g, w)))))).slice(0, 3);

    for (const e of index.units) {
      const p = terms.map(t => termScore(t, e));
      scores.set(e, p);
      if (asked.named.includes(e)) { if (fitsLang(e)) list.push([e, 500 - asked.named.indexOf(e)]); continue; }
      if ((inside && !inside(e)) || !p.every(Boolean) || !fitsLang(e)) continue;
      const own = terms.filter(t => inName(t, e) >= 5.4).length;
      if (!own && !inside && shelves.includes(e.shelf)) { if (whole) list.push([e, 0]); continue; }     // the book itself is offered above
      const exact = own === terms.length && e.size <= terms.length;                 // the name of the folder is exactly what was asked
      list.push([e, inside && !terms.length ? 0 : opens(e) + total(p) + own * 4 + (own === terms.length && e.size <= terms.length + 1 ? 6 : 0) + (exact && e.ready ? 5 : 0) - (e.shelf.slug === "nigunim" ? 4 : 0)]);      // "בעל שם טוב": teachings before melodies
    }
    if (terms.length) for (const e of index.lessons) {
      if (!fitsLang(e) || (inside && !inside(e.unit))) continue;
      if (!terms.some(t => t.on[e.no])) continue;
      const base = scores.get(e.unit), mine = terms.map(t => wordScore(t, e));
      if (!mine.some(Boolean) || !mine.every((m, i) => m || base[i])) continue;
      const named = terms.map(t => inName(t, e));
      if (base.every(Boolean) && !named.some(n => n >= 5)) continue;                 // its folder already stands for it
      if (named.every((n, i) => n || base[i])) list.push([e, opens(e) + total(mine.map((m, i) => Math.max(m, base[i] * 0.8)))]);
      else maybe.push([e, total(mine)]);                                             // only the source's own name of the recording has the word
    }
    const best = rows => rows.sort((a, b) => b[1] - a[1]).map(x => x[0]);
    let found = best(list), near = missing.length > 0;
    found = found.filter(e => e.kind !== "lesson" || e.unit.u[6] !== 1 || !found.includes(e.unit));      // a folder of one lesson is that lesson
    const pages = found.filter(e => asked.named.includes(e)), courses = whole ? index.courses.filter(c => shelves.includes(c.shelf) && fitsLang(c)) : [];
    found = found.slice(pages.length);
    if (near) found = found.length > 40 ? [] : found.slice(0, 5);                   // a word is nowhere: long lists on the other words would only hide that
    else if (!pages.length && !found.length && !shelves.length && !volumes.length && terms.length > 1) {  // no folder has all the words: a few that have the rarest one
      const all = [...scores, ...index.lessons.map(e => [e, terms.map(t => inName(t, e))])];
      const spread = terms.map((_, i) => all.filter(x => x[1][i]).length), rare = spread.indexOf(Math.min(...spread.filter(Boolean)));
      near = true;
      if (asked.shelf && (!lang || index.by[lang].has(asked.shelf))) shelves.push(asked.shelf);
      if (spread[rare] <= 40) found = best(all.filter(([e, p]) => p[rare] && fitsLang(e)).map(([e, p]) => [e, p.filter(Boolean).length * 20 + opens(e) + total(p)])).slice(0, 5);
    }
    const absent = asked.volume && !wide && terms.length && !found.length ? asked.volume : null;      // the volume has nothing with these words: said above it
    if (absent) return { ...none, volumes, absent, list: elsewhere(), maybe: fold(best(maybe)).slice(0, 10) };
    return { terms, missing, near, lang, pages, shelves, volumes, list: [...courses, ...fold(found)], maybe: near && found.length || found.length + shelves.length >= 10 ? [] : fold(best(maybe)).slice(0, 10) };
  }

  /* Several recordings with one name in one folder are one row, which opens the folder */
  const titleOf = e => e.l[3] || `${e.unit.u[3] || e.shelf.name}${e.l[4] ? `, שיעור ${e.l[4]}` : ""}`;
  function fold(list) {
    const rows = new Map();
    for (const e of list) {
      const key = e.kind === "unit" ? e : `${e.l[0]}|${titleOf(e)}`;
      if (rows.has(key)) rows.get(key).push(e); else rows.set(key, [e]);
    }
    return [...rows.values()].map(all => (all.length > 1 ? { kind: "fold", all, unit: all[0].unit, title: titleOf(all[0]) } : all[0]));
  }

  /* ---- drawing ---- */
  const like = (word, w) => w === word || (word.length > 2 && (w.startsWith(word) || (w.endsWith(word) && PREFIXES.includes(w.slice(0, -word.length))) || (word.length > 3 && alike(w, word))));
  function light(text, terms) {
    return text.split(/(\s+)/).map(w => {
      const list = words(w), on = /\S/.test(w) && terms.some(t => t.alts.some(alt => alt.some(a => list.some(x => like(a, x)) || (a.includes("#") && T.chapterNumber(list[0]) === +a.split("#")[1]))));
      return on ? `<mark>${esc(w)}</mark>` : esc(w);
    }).join("");
  }
  /* The same words and numbers as the row of the folder in its book (unitRow in js/views.js) */
  function amount(e) {
    const [, , , , , , n, minutes] = e.u, takes = e.u[12], kind = BOOT.shelves[e.shelf.i][9];
    if (kind === "songs") return count(n, "ניגון אחד", "ניגונים");
    if (takes === 1 && n === 1) return length(minutes * 60);
    if (kind !== "topics" && takes > 1) return count(takes, "הקלטה אחת", "הקלטות");
    return n ? count(n, "שיעור אחד", kind === "parts" ? "חלקים" : "שיעורים") : "";
  }
  /* The size of a book, in the words of its own page */
  const sizeOf = (shelf, n) => (shelf.voices === "songs" ? count(n, "ניגון אחד", "ניגונים") : shelf.voices === "parts" ? count(n, "התוועדות אחת", "התוועדויות") : count(n, "שיעור אחד", "שיעורים"));
  const text = (title, small) => `<span class="row-text"><b>${title}</b><small>${V.line(small, true)}</small></span>`;
  function row(e, terms, original, lang) {
    const show = x => light(x, terms);
    if (e.kind === "shelf") {
      const full = V.shelfOf(BOOT, e.slug);
      return `<li class="row">${V.link(e.slug, "row-main", V.cover(full, "sm") + text(show(e.name), [esc(full.part), lang ? `${sizeOf(full, index.by[lang].get(e))} ב${V.LANG[lang]}` : sizeOf(full, full.voices === "parts" ? full.units : full.lessons)]))}</li>`;
    }
    if (e.kind === "course") return `<li class="row">${V.link(`${e.shelf.slug}/series/${e.id}`, "row-main", text(show(e.name || "סדרה"), [show(e.shelf.name), esc(e.range), count(e.n, "שיעור אחד", "שיעורים")]))}
        <button type="button" class="disc" data-play-course="${e.id}" data-slug="${e.shelf.slug}" aria-label="השמעת הסדרה: ${esc(e.name || "סדרה")}">${icon("play")}</button></li>`;
    if (e.kind === "volume") {
      const full = V.shelfOf(BOOT, e.shelf.slug), own = e.name.startsWith("חלק ");
      return `<li class="row">${V.link(`${e.shelf.slug}?open=${e.vol}`, "row-main", V.cover(full, "sm") + text(own ? `${show(e.shelf.name)}, ${show(e.name)}` : show(e.name), [own ? "" : show(e.shelf.name), full.voices === "parts" ? count(e.n, "הקלטה אחת", "חלקים") : sizeOf(full, e.n)]))}</li>`;
    }
    const slug = e.shelf?.slug ?? e.unit.shelf.slug;
    if (e.kind === "unit") {
      const [, , id, title, note, vol] = e.u, book = e.week || vol.startsWith(e.shelf.name) ? "" : show(e.shelf.name);
      const more = show(note), printed = slug === "melukat" && !more.includes("<mark>");      // when it was printed: a second year that only confuses here
      return `<li class="row">${V.link(`${slug}/${id}${lang ? `?lang=${lang}` : ""}`, "row-main", text((e.week ? "פרשת השבוע: " : "") + show(title || e.shelf.name), [book, vol !== title ? show(vol) : "", printed ? "" : more, amount(e)]))}
        <button type="button" class="disc" data-play-unit="${id}"${e.u[13]?.[lang] ? ` data-play-set="${e.u[13][lang]}" data-at="0" data-unit="${id}"` : ""} data-slug="${slug}" aria-label="השמעה: ${esc(title)}">${icon("play")}</button></li>`;
    }
    const u = e.unit.u, said = original ? wording(e, terms) : "";
    if (e.kind === "fold") return `<li class="row">${V.link(`${slug}/${u[2]}`, "row-main", text(show(e.title), [show(e.unit.shelf.name), show(u[3]), count(e.all.length, "", "הקלטות"), said]))}</li>`;
    const [, , id, topic, , minutes] = e.l;
    return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-id="${esc(id)}" data-slug="${slug}" data-unit="${u[2]}">${text(show(titleOf(e)), [show(e.unit.shelf.name), topic ? show(u[3]) : "", e.l[8] ? show(e.l[8]) : "", minutes ? length(minutes * 60) : "", said])}<span class="disc">${icon("play")}</span></button></li>`;
  }
  /* Why an unlikely result is here: the words that were found in the name the recording arrived with */
  function wording(e, terms) {
    const list = (e.all?.[0] || e).l[7].split(" ").filter(w => /[א-ת]/.test(w) && terms.some(t => t.alts.some(alt => alt.some(a => like(a, open(w))))));
    return list.length ? `בשם המקורי: ״${esc(list.join(" "))}״` : "";
  }

  const IDEAS = ["תניא פרק א", "באתי לגני", "אחדות השם", "פרשת השבוע", "י״ט כסלו", "גאולה", "לקו״ש חלק ו"];
  const chips = list => `<div class="chips">${list.map(([to, name]) => V.link(to, "chip", esc(name))).join("")}</div>`;
  const ask = q => ["search?q=" + encodeURIComponent(q), q];
  const topicOf = terms => terms.map(t => t.typed).join(" ");
  const amountOf = r => r.pages.length + r.shelves.length + r.volumes.length + r.list.length;
  /* Everything in one language: the books that have it, and its series */
  function allIn(lang) {
    const name = V.LANG[lang], series = index.courses.filter(c => c.langs === lang).slice(0, 8), books = [...index.by[lang]].filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]);
    return `<section><h2>ספרים שיש בהם שיעורים ב${name}</h2><ul class="rows">${books.map(([s, n]) => { const full = V.shelfOf(BOOT, s.slug);
        return `<li class="row">${V.link(`search?q=${encodeURIComponent(s.name)}&lang=${lang}`, "row-main", V.cover(full, "sm") + text(esc(s.name), [esc(full.part), `${sizeOf(full, n)} ב${name}`]))}</li>`; }).join("")}</ul></section>`
      + (series.length ? `<section><h2>סדרות ב${name}</h2><ul class="rows">${series.map(c => row(c, [])).join("")}</ul></section>` : "");
  }
  const langChips = lang => A.chips("find-lang", lang, [["", "כל השפות"], ["yi", "אידיש"], ["he", "עברית"]]);
  function draw(typed, lang) {
    const box = document.getElementById("found"), say = document.getElementById("foundCount");
    if (!box) return;
    const asked = tongue(typed), picked = document.getElementById("findLang");
    typed = asked.rest;
    lang = asked.lang || lang;
    if (picked.querySelector("[aria-pressed=true]")?.dataset.value !== lang) picked.innerHTML = langChips(lang);
    const all = lang && T.normSearchText(typed, true).split(" ").every(w => !w || NOISE.has(w) || (ALL.has(w) && asked.said));
    const who = asked.said ? "" : newcomer(typed);
    if (who) {
      results = null;
      say.className = "hint";
      say.textContent = who === "him" ? "כל השיעורים באתר הזה הם של ר׳ יואל כהן. אפשר להתחיל מכאן:" : "שיעורים בודדים, כל אחד שלם בפני עצמו:";
      box.innerHTML = V.starters(BOOT, lang) + `<p>${V.link("library", "btn ghost", "לכל הספרייה")}</p>`;
      return A.mark();
    }
    results = typed.trim() && !all ? search(typed, lang) : null;
    if (results && !amountOf(results) && /^[a-z;,./' ]+$/i.test(typed)) {                       // typed with the keyboard still in English
      const other = [...typed.toLowerCase()].map(c => KEYS[c] || c).join(""), real = w => index.books.some(b => b.words.includes(w)) || grade(w).best === 1 || (grade(w).best > 0.5 && w.length > 2);
      const again = plain(other).every(real) && search(other, lang);
      if (again && amountOf(again)) { results = again; results.meant = other; }
    }
    const status = (words, visible) => { say.className = visible ? "hint" : "sr"; say.textContent = words; };
    if (all) {
      status(`שיעורים ב${V.LANG[lang]}`);
      box.innerHTML = allIn(lang);
      return A.mark();
    }
    if (!results) {
      status("", true);
      box.innerHTML = `<section><h2>אפשר לחפש למשל</h2>${chips(IDEAS.map(ask))}<p class="hint">אפשר לכתוב גם באנגלית, למשל tanya או basi legani.</p></section>`;
      return;
    }
    const { terms, missing, near, pages, shelves, volumes, list, maybe, empty, writer, absent, weekless } = results, n = amountOf(results);
    const rows = [...pages, ...shelves, ...volumes, ...list], lost = missing.length ? `לא נמצא בשמות השיעורים: <b>${esc(missing.join(", "))}</b>.` : "";
    if (empty) {
      const words = `אין עדיין הקלטות על ${empty.shelf.name}, ${empty.name}.`;
      status(words);
      box.innerHTML = `<div class="empty"><p><b>${esc(words)}</b></p><p>${list.length ? `אבל מצאנו את ״${esc(topicOf(terms))}״ במקומות אחרים:` : "אפשר להמשיך לשאר הספר:"}</p></div><ul class="rows" id="foundList">${[...list.slice(0, PAGE), empty.shelf].map(e => row(e, terms, false, lang)).join("")}</ul>`;
      return;
    }
    status(n ? count(n, "תוצאה אחת", "תוצאות") : "לא נמצאו תוצאות", n);
    const topic = absent && topicOf(terms), week = weekless?.length ? `השבוע קוראים פרשת ${esc(weekless.map(e => e.u[3]).join(" ו"))}, ואין עליה עדיין שיעורים ב${V.LANG[lang]}.` : "";
    const note = week && n ? `<p class="hint">${week}</p>` : absent ? `<p class="hint">לא מצאנו את <b>״${esc(topic)}״</b> ב${esc(absent.name.startsWith("חלק ") ? `${absent.shelf.name}, ${absent.name}` : absent.name)}.${list.length ? " מתחת לכרך מופיע מה שמצאנו במקומות אחרים." : ""}</p>` : results.taught ? `<p class="hint">כאן לומדים על זה:</p>` : results.meant ? `<p class="hint">חיפשנו: <b>${esc(results.meant)}</b></p>` : !n ? "" : writer ? `<p class="hint">שיעורים על ספרי <b>${esc(writer.name)}</b>, ${esc(writer.full)}.</p>` : lost ? `<p class="hint">${lost} ${n === 1 ? "זו תוצאה" : "אלה תוצאות"} של שאר המילים.</p>` : near ? `<p class="hint">לא מצאנו את כל המילים יחד. ${n === 1 ? "זו התוצאה הקרובה" : "אלה התוצאות הקרובות"} ביותר.</p>` : "";
    const yearly = list.slice(0, 6).filter(e => e.kind === "unit" && e.u[3].startsWith("באתי לגני")).length > 3 ? '<p class="hint">הרבי אמר מאמר בשם זה שנה אחר שנה, לקראת יו״ד שבט. הראשון הוא תשי״א.</p>' : "";
    const others = missing.length ? terms.map(t => t.typed).filter(w => /^[א-ת ]{3,}$/.test(w)).map(ask) : [];
    box.innerHTML = (n ? note + yearly + `<ul class="rows" id="foundList">${rows.slice(0, shown).map(e => row(e, terms, false, lang)).join("")}</ul>${rows.length > shown ? `<p><button type="button" class="btn ghost" data-act="find-more">עוד תוצאות (${V.num(rows.length - shown)})</button></p>` : ""}`
      : `<div class="empty"><p><b>לא מצאנו את זה ${lang ? `ב${V.LANG[lang]}` : "באוצר"}.</b></p><p>${week || lost || "חיפשנו בשמות השיעורים, הספרים והפרשיות."} נסו מילה אחת מתוך השם, או התחילו מכאן:</p>
        ${chips([...(lang ? [[`search?lang=${lang}`, `כל מה שיש ב${V.LANG[lang]}`]] : []), ...others, ["topics", "מושגים בחסידות"], ["tanya", "תניא"], ask("גאולה"), ["nigunim", "ניגונים"], ["library", "כל הספרייה"]])}${lang ? `<p><button type="button" class="btn ghost" data-act="find-lang" data-value="">לחפש בכל השפות</button></p>` : ""}</div>`)
      + (maybe.length ? `<details class="vol"${n ? "" : " open"}><summary><h2>אולי קשור</h2><small>${count(maybe.length, "תוצאה אחת", "תוצאות")}</small>${icon("down")}</summary><ul class="rows">${maybe.map(e => row(e, terms, true)).join("")}</ul></details>` : "");
    A.mark();
  }

  const input = () => document.getElementById("q");
  let lang = "";
  function address() {
    const q = new URLSearchParams();
    if (input().value.trim()) q.set("q", input().value.trim());
    if (lang) q.set("lang", lang);
    history.replaceState({ ...history.state, shown }, "", A.addressOf("search" + (q.size ?? [...q].length ? "?" + q : "")));
  }
  function page(query) {
    lang = ["yi", "he"].includes(query.get("lang")) ? query.get("lang") : "";
    return `<header class="page-head"><h1 tabindex="-1" class="sr">חיפוש</h1><form class="search-box" role="search" id="findForm">${icon("search")}
      <input id="q" type="search" value="${esc(query.get("q") || "")}" placeholder="פרק, מאמר, פרשה או נושא" aria-label="חיפוש באוצר" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
      <button type="button" class="round" data-act="find-clear" aria-label="ניקוי החיפוש"${query.get("q") ? "" : " hidden"}>${icon("close")}</button></form><div id="findLang">${langChips(lang)}</div>
      <p class="hint" id="foundCount" role="status"></p></header><div id="found"></div>`;
  }
  function refresh() { shown = PAGE; draw(input().value, lang); address(); document.querySelector("[data-act=find-clear]").hidden = !input().value; }
  function start(query, restore) {
    build(A.data("find"));
    shown = restore?.shown || PAGE;
    draw(query.get("q") || "", lang);
    input().addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refresh, 160); });
    document.getElementById("findForm").addEventListener("submit", e => { e.preventDefault(); clearTimeout(timer); refresh(); input().blur(); });
    if (!restore && !query.get("q")) input().focus({ preventScroll: true });
  }
  Object.assign(A.acts, {
    "find-more": () => { const at = shown; shown += PAGE; draw(input().value, lang); address(); document.querySelectorAll("#foundList > li")[at]?.querySelector("a, button")?.focus({ preventScroll: true }); },
    "find-clear": () => { input().value = ""; refresh(); input().focus(); },
    "find-lang": d => { lang = d.value; const own = tongue(input().value); if (own.said) input().value = own.rest; document.getElementById("findLang").innerHTML = langChips(lang); refresh(); document.querySelector(`#findLang [data-value="${lang}"]`)?.focus({ preventScroll: true }); },
  });
  window.OTZAR.search({ page, start });
})();
