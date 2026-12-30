/* The search page. Loaded, with data/find.js, only when a visitor opens it. */
(function () {
  "use strict";
  const A = window.OtzarApp, T = window.OtzarText, V = window.OtzarViews, { BOOT } = A, { esc, icon, length, facts, count } = V;
  const PAGE = 30, LETTERS = [..."והבלמשכד"], PREFIXES = [...LETTERS, ...LETTERS.flatMap(a => LETTERS.map(b => a + b))];
  // Words that say nothing here: every recording is a shiur of Reb Yoel
  const NOISE = new Set("שיעור שיעורים שיעורי של על את עם ר רב הרב רבי יואל כהן קאהן reb rabbi yoel kahn shiur shiurim ביאור לימוד הקלטה הקלטות מה זה איך למה מי אני רוצה לשמוע איפה יש לומדים ללמוד שומעים להתחיל about what is the of on and in for how to where".split(" "));
  const KEYS = Object.fromEntries([..."qwertyuiopasdfghjkl;zxcvbnm,./'"].map((k, i) => [k, "/'קראטוןםפשדגכעיחלךףזסבהנמצתץ.,"[i]]));
  const MONTHS = new Set("תשרי חשון כסלו טבת שבט אדר ניסן אייר סיון תמוז אב אלול בשבט באב בעומר".split(" "));

  let index = null, shown = PAGE, results = null, timer = 0;

  /* ---- the index: one line of words for every folder and every lesson that says more than its folder ----
     Every different word is kept once and has a number, so a question is compared with each word once and not with each lesson. */
  const FINAL = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" }, open = w => w.replace(/[ךםןףץ]/g, c => FINAL[c]);     // ניגון finds ניגונים
  const words = text => open(T.catalogSearchText(text)).split(" ").filter(Boolean);
  const plain = text => open(T.normSearchText(text, true)).split(" ").filter(Boolean);
  // Letters י and ו inside a word may be written or not (תפילה, תפלה). Compared only when the word itself is nowhere.
  const frame = w => w[0] + w.slice(1, -1).replace(/[יו]/g, "") + w.slice(-1);

  function build(find) {
    if (index) return;
    const list = [], at = new Map(), code = w => at.get(w) ?? (at.set(w, list.length), list.push(w) - 1);
    const field = (text, weight) => [[...new Set(words(text))].map(code), weight];
    const shelves = BOOT.shelves.map((s, i) => ({ kind: "shelf", i, slug: s[0], name: s[1], fields: [field(s[1], 9), field(s[2], 7)], size: plain(s[1]).length, volumes: new Map(), chapters: new Set(), chapter: "" }));
    const same = new Map();
    for (const group of find.same) { const g = group.map(open); for (const w of g) same.set(w, [...new Set([...(same.get(w) || []), ...g])]); }
    const units = find.u.map(u => {
      const shelf = shelves[u[0]], weekly = shelf.slug === "parsha";
      const [, word, letters] = /^(פרק|סימן|סעיף) (\S+)$/.exec(T.normSearchText(u[3], true)) || [];
      if (word) { shelf.chapter = word; shelf.chapters.add(T.chapterNumber(letters)); }
      return { kind: "unit", u, shelf, langs: u[9], size: plain(u[3]).length, ready: BOOT.shelves[u[0]][9] === "topics",
        fields: [field(weekly ? `פרשת ${u[3]}` : u[3], 9), field(u[4], 5), field(u[5], 5), field(`${shelf.name} ${BOOT.shelves[u[0]][2]}`, 5), field(`${u[10]} ${u[11]}`, 4), field(u[8], 2)] };
    });
    const lessons = find.l.map(l => ({ kind: "lesson", l, unit: units[l[0]], shelf: units[l[0]].shelf, langs: l[6], size: plain(l[3]).length, fields: [field(l[3], 8), field(l[7], 3)] }));
    const volumes = find.v.map(([s, vol, name, n]) => {
      const e = { kind: "volume", vol, name, n, shelf: shelves[s], own: plain(name) }, number = /^(?:חלק|מלוקט) (\S+)$/.exec(T.normSearchText(name, true));
      if (number && T.chapterNumber(number[1])) e.shelf.volumes.set(T.chapterNumber(number[1]), e);
      return e;
    });
    const books = shelves.flatMap(s => find.books[s.i].map(name => ({ shelf: s, words: name.split(" ").map(sound) }))).sort((a, b) => b.words.length - a.words.length);
    for (const v of volumes) {                             // a volume whose folders all carry its name (באתי לגני) says nothing that they do not
      const own = v.own.map(w => at.get(w));
      v.shown = v.n > 0 && !units.filter(e => e.shelf === v.shelf && e.u[5] === v.name).every(e => own.every(i => e.fields[0][0].includes(i)));
    }
    const entries = [...shelves, ...units, ...lessons], holders = list.map(() => []);      // word -> the entries that have it
    entries.forEach((e, no) => { e.no = no; for (const [ids] of e.fields) for (const i of ids) holders[i].push(no); });
    const frames = new Map(), order = list.map((w, i) => [w, i]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    list.forEach((w, i) => { const f = frame(w); if (frames.has(f)) frames.get(f).push(i); else frames.set(f, [i]); });
    index = { shelves, units, lessons, volumes, books, same, short: find.short, size: list.length, entries: entries.length, holders, at, frames, order, grades: new Map() };
  }
  const sound = w => (/[a-z]/.test(w) ? T.latin(w) : open(w));

  /* ---- the question ---- */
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
  const alternatives = w => (index.same.get(w) || [w]);
  function read(text) {
    const s = T.catalogSearchText(text, true).replace(/(^| )(?:chapter|perek) (\d+)(?= |$)/g, "$1פרק#$2#").replace(/(^| )(?:volume|vol|chelek|part) (\d+)(?= |$)/g, "$1חלק $2");
    const ask = readBook(s.split(" ").filter(Boolean)), terms = [], dull = [];
    const add = list => {
      const line = list.map((w, i) => index.short[w] || (w === "ד" && /^(?:אחדות|אהבת|יראת|עבודת|אמונת|ידיעת)$/.test(list[i - 1]) ? "ה" : w)).join(" ");
      for (const t of T.buildQueryTerms(line)) {
        const typed = [].concat(t).at(-1), alts = [].concat(t).map(x => x.split(" ").map(open));
        const n = alts.length === 1 && typed.length < 4 && typed !== "ה" && T.chapterNumber(typed);      // "תניא לב" means chapter 32 as well as the word
        (alts.length === 1 && NOISE.has(typed) ? dull : terms).push({ typed: typed.replace(/#/g, " ").trim(), alts: [...alts.flatMap(a => (a.length === 1 ? alternatives(a[0]).map(w => [w]) : [a])), ...(n ? [[`פרק#${n}#`]] : [])] });
      }
    };
    if (!ask) add(s.split(" ").filter(Boolean));
    else {
      add(ask.before);
      if (ask.kind !== "volume") terms.push({ typed: ask.typed.join(" "), shelf: ask.shelf, alts: [ask.typed.map(open), plain(ask.shelf.name)] });
      if (ask.kind === "chapter") terms.push({ typed: `${ask.shelf.chapter} ${ask.number}`, exact: true, alts: [ask.shelf.chapter === "פרק" ? [`פרק#${ask.number}#`] : [open(ask.shelf.chapter), open(T.chapterLetters(ask.number))]] });
      add(ask.after);
    }
    return { terms: terms.length || ask ? terms : dull, shelf: ask?.shelf, volume: ask?.kind === "volume" ? ask.shelf.volumes.get(ask.number) : null };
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
    if (!word.includes("#") && (word.length > 2 || (word.length === 2 && !g.best))) {
      let low = 0, high = index.order.length;
      while (low < high) { const mid = (low + high) >> 1; if (index.order[mid][0] < word) low = mid + 1; else high = mid; }
      for (; index.order[low]?.[0].startsWith(word); low++) set(index.order[low][1], 0.7);
    }
    if (index.grades.size > 300) index.grades.clear();
    index.grades.set(word, g);
    return g;
  }
  function loose(word) {
    const list = word.length > 3 && /^[א-ת]+$/.test(word) && index.frames.get(frame(word)), g = new Float32Array(index.size);
    g.hits = list || [];
    for (const i of g.hits) g[i] = 0.6;
    g.best = list ? 0.6 : 0;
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
    const asked = read(text), missing = [], fitsLang = e => !lang || e.langs.split(",").includes(lang);
    if (!asked.terms.length && !asked.volume) return null;
    const terms = asked.terms.filter(t => {
      t.grades = grades(t.alts);
      if (!t.exact && !t.grades.some(a => a.every(g => g.best > 0.5))) t.grades.push(...grades([open(t.typed).split(" ")], loose));
      if (!t.grades.length && !t.exact) t.grades = grades(t.alts.flatMap(a => (a.length === 1 ? bare(a[0]).map(w => [w]) : [])));
      if (!t.grades.length && !t.shelf) missing.push(t.typed);
      t.on = new Uint8Array(index.entries);
      for (const g of new Set(t.grades.flat())) for (const i of g.hits) for (const e of index.holders[i]) t.on[e] = 1;
      return t.grades.length || t.shelf;
    });
    const none = { terms, missing, near: false, shelves: [], volumes: [], list: [], maybe: [] };
    if (asked.volume && !asked.volume.n) return { ...none, empty: asked.volume, shelves: [asked.volume.shelf] };
    if (!terms.length && !asked.volume) return none;

    const inside = asked.volume ? e => e.shelf === asked.volume.shelf && e.u[5] === asked.volume.name : null;
    const first = terms[0]?.grades[0]?.[0];
    const opens = e => (first && e.fields[0][0].length && first[e.fields[0][0][0]] >= 0.7 ? 3 : 0) - Math.min(4, e.size / 4);      // short names that open with the word come first
    const total = p => p.reduce((a, b) => a + b, 0), scores = new Map(), list = [], maybe = [];

    const shelves = asked.volume ? [] : index.shelves.map(s => [s, terms.map(t => (t.shelf === s ? 20 : termScore(t, s)))]).filter(([, p]) => p.every(Boolean)).map(([s, p]) => [s, total(p)]).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 4);
    // A volume, when its whole name was written: כסלו, תשמ״ג, המשך תרנ״ט
    const is = (g, w) => g[index.at.get(w)] === 1, spoken = terms.filter(t => !t.shelf);
    const volumes = asked.volume ? [asked.volume] : index.volumes.filter(v => v.shown && terms.every(t => !t.shelf || t.shelf === v.shelf)
      && v.own.every(w => spoken.some(t => t.grades.some(a => a.some(g => is(g, w))))) && spoken.every(t => t.grades.some(a => a.every(g => v.own.some(w => is(g, w)))))).slice(0, 3);

    for (const e of index.units) {
      const p = terms.map(t => termScore(t, e));
      scores.set(e, p);
      if ((inside && !inside(e)) || !p.every(Boolean) || !fitsLang(e)) continue;
      const own = terms.filter(t => inName(t, e) >= 5.4).length;
      if (!own && !inside && shelves.includes(e.shelf)) continue;                    // the book itself is offered above
      const whole = own === terms.length && e.size <= terms.length;                 // the name of the folder is exactly what was asked
      list.push([e, inside && !terms.length ? 0 : opens(e) + total(p) + own * 4 + (own === terms.length && e.size <= terms.length + 1 ? 6 : 0) + (whole && e.ready ? 5 : 0)]);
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
    if (near) found = found.length > 40 ? [] : found.slice(0, 5);                   // a word is nowhere: long lists on the other words would only hide that
    else if (!found.length && !shelves.length && !volumes.length && terms.length > 1) {  // no folder has all the words: a few that have the rarest one
      const all = [...scores, ...index.lessons.map(e => [e, terms.map(t => inName(t, e))])];
      const spread = terms.map((_, i) => all.filter(x => x[1][i]).length), rare = spread.indexOf(Math.min(...spread.filter(Boolean)));
      near = true;
      if (asked.shelf) shelves.push(asked.shelf);
      if (spread[rare] <= 40) found = best(all.filter(([e, p]) => p[rare] && fitsLang(e)).map(([e, p]) => [e, p.filter(Boolean).length * 20 + opens(e) + total(p)])).slice(0, 5);
    }
    return { terms, missing, near, shelves, volumes, list: fold(found), maybe: near && found.length || found.length + shelves.length >= 10 ? [] : fold(best(maybe)).slice(0, 10) };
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
  const like = (word, w) => w === word || (word.length > 2 && (w.startsWith(word) || (w.endsWith(word) && PREFIXES.includes(w.slice(0, -word.length))) || (word.length > 3 && frame(w) === frame(word))));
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
  const text = (title, small) => `<span class="row-text"><b>${title}</b><small>${facts(small)}</small></span>`;
  function row(e, terms, original) {
    const show = x => light(x, terms);
    if (e.kind === "shelf") {
      const full = V.shelfOf(BOOT, e.slug);
      return `<li class="row">${V.link(e.slug, "row-main", V.cover(full, "sm") + text(show(e.name), [esc(full.part), count(full.lessons, "שיעור אחד", "שיעורים")]))}</li>`;
    }
    if (e.kind === "volume") {
      const full = V.shelfOf(BOOT, e.shelf.slug), own = e.name.startsWith("חלק ");
      return `<li class="row">${V.link(`${e.shelf.slug}?open=${e.vol}`, "row-main", V.cover(full, "sm") + text(own ? `${show(e.shelf.name)}, ${show(e.name)}` : show(e.name), [own ? "" : show(e.shelf.name), count(e.n, "שיעור אחד", "שיעורים")]))}</li>`;
    }
    const slug = e.shelf?.slug ?? e.unit.shelf.slug;
    if (e.kind === "unit") {
      const [, , id, title, note, vol] = e.u, book = vol.startsWith(e.shelf.name) ? "" : show(e.shelf.name);
      const more = show(note), printed = slug === "melukat" && !more.includes("<mark>");      // when it was printed: a second year that only confuses here
      return `<li class="row">${V.link(`${slug}/${id}`, "row-main", text(show(title || e.shelf.name), [book, vol !== title ? show(vol) : "", printed ? "" : more, amount(e)]))}
        <button type="button" class="disc" data-play-unit="${id}" data-slug="${slug}" aria-label="השמעה: ${esc(title)}">${icon("play")}</button></li>`;
    }
    const u = e.unit.u, said = original ? wording(e, terms) : "";
    if (e.kind === "fold") return `<li class="row">${V.link(`${slug}/${u[2]}`, "row-main", text(show(e.title), [show(e.unit.shelf.name), show(u[3]), count(e.all.length, "", "הקלטות"), said]))}</li>`;
    const [, , id, topic, , minutes] = e.l;
    return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-id="${esc(id)}" data-slug="${slug}">${text(show(titleOf(e)), [show(e.unit.shelf.name), topic ? show(u[3]) : "", minutes ? length(minutes * 60) : "", said])}<span class="disc">${icon("play")}</span></button></li>`;
  }
  /* Why an unlikely result is here: the words that were found in the name the recording arrived with */
  function wording(e, terms) {
    const list = (e.all?.[0] || e).l[7].split(" ").filter(w => /[א-ת]/.test(w) && terms.some(t => t.alts.some(alt => alt.some(a => like(a, open(w))))));
    return list.length ? `בשם המקורי: ״${esc(list.join(" "))}״` : "";
  }

  const IDEAS = ["תניא פרק א", "באתי לגני", "אחדות השם", "פרשת השבוע", "י״ט כסלו", "גאולה", "לקו״ש חלק ו"];
  const chips = list => `<div class="chips">${list.map(([to, name]) => V.link(to, "chip", esc(name))).join("")}</div>`;
  const ask = q => ["search?q=" + encodeURIComponent(q), q];
  const amountOf = r => r.shelves.length + r.volumes.length + r.list.length;
  function draw(typed, lang) {
    const box = document.getElementById("found"), say = document.getElementById("foundCount");
    if (!box) return;
    results = typed.trim() ? search(typed, lang) : null;
    if (results && !amountOf(results) && /^[a-z;,./' ]+$/i.test(typed)) {                       // typed with the keyboard still in English
      const other = [...typed.toLowerCase()].map(c => KEYS[c] || c).join(""), real = w => index.books.some(b => b.words.includes(w)) || grade(w).best === 1 || (grade(w).best > 0.5 && w.length > 2);
      const again = plain(other).every(real) && search(other, lang);
      if (again && amountOf(again)) { results = again; results.meant = other; }
    }
    const status = (words, visible) => { say.className = visible ? "hint" : "sr"; say.textContent = words; };
    if (!results) {
      status("", true);
      box.innerHTML = `<section><h2>אפשר לחפש למשל</h2>${chips(IDEAS.map(ask))}<p class="hint">אפשר לכתוב גם באנגלית, למשל tanya או basi legani.</p></section>`;
      return;
    }
    const { terms, missing, near, shelves, volumes, list, maybe, empty } = results, n = amountOf(results);
    const rows = [...shelves, ...volumes, ...list], lost = missing.length ? `לא נמצא בשמות השיעורים: <b>${esc(missing.join(", "))}</b>.` : "";
    if (empty) {
      const words = `אין עדיין הקלטות על ${empty.shelf.name}, ${empty.name}.`;
      status(words);
      box.innerHTML = `<div class="empty"><p><b>${esc(words)}</b></p><p>אפשר להמשיך לשאר הספר:</p></div><ul class="rows">${row(empty.shelf, terms)}</ul>`;
      return;
    }
    status(n ? count(n, "תוצאה אחת", "תוצאות") : "לא נמצאו תוצאות", n);
    const note = results.meant ? `<p class="hint">חיפשנו: <b>${esc(results.meant)}</b></p>` : !n ? "" : lost ? `<p class="hint">${lost} ${n === 1 ? "זו תוצאה" : "אלה תוצאות"} של שאר המילים.</p>` : near ? `<p class="hint">לא מצאנו את כל המילים יחד. ${n === 1 ? "זו התוצאה הקרובה" : "אלה התוצאות הקרובות"} ביותר.</p>` : "";
    const yearly = list.slice(0, 6).filter(e => e.kind === "unit" && e.u[3].startsWith("באתי לגני")).length > 3 ? '<p class="hint">הרבי אמר מאמר בשם זה שנה אחר שנה, לקראת יו״ד שבט. הראשון הוא תשי״א.</p>' : "";
    const others = missing.length ? terms.map(t => t.typed).filter(w => /^[א-ת ]{3,}$/.test(w)).map(ask) : [];
    box.innerHTML = (n ? note + yearly + `<ul class="rows" id="foundList">${rows.slice(0, shown).map(e => row(e, terms)).join("")}</ul>${rows.length > shown ? `<p><button type="button" class="btn ghost" data-act="find-more">עוד תוצאות (${V.num(rows.length - shown)})</button></p>` : ""}`
      : `<div class="empty"><p><b>לא מצאנו את זה באוצר${lang ? ` בשיעורי ${V.LANG[lang]}` : ""}.</b></p><p>${lost || "חיפשנו בשמות השיעורים, הספרים והפרשיות."} נסו מילה אחת מתוך השם, או התחילו מכאן:</p>
        ${chips([...others, ["topics", "מושגים בחסידות"], ["tanya", "תניא"], ask("גאולה"), ["library", "כל הספרייה"]])}${lang ? `<p><button type="button" class="btn ghost" data-act="find-lang" data-value="">לחפש בכל השפות</button></p>` : ""}</div>`)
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
      <button type="button" class="round" data-act="find-clear" aria-label="ניקוי החיפוש"${query.get("q") ? "" : " hidden"}>${icon("close")}</button></form><div id="findLang">${A.chips("find-lang", lang, [["", "כל השפות"], ["yi", "אידיש"], ["he", "עברית"]])}</div>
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
    "find-lang": d => { lang = d.value; document.getElementById("findLang").innerHTML = A.chips("find-lang", lang, [["", "כל השפות"], ["yi", "אידיש"], ["he", "עברית"]]); refresh(); document.querySelector(`#findLang [data-value="${lang}"]`)?.focus({ preventScroll: true }); },
  });
  window.OTZAR.search({ page, start });
})();
