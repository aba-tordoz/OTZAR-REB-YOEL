/* The search page. Loaded, with data/find.js, only when a visitor opens it. */
(function () {
  "use strict";
  const A = window.OtzarApp, T = window.OtzarText, V = window.OtzarViews, { BOOT } = A, { esc, icon, length, facts, count } = V;
  const PAGE = 30, PREFIX = "[והבלמשכד]";
  // Words that say nothing here: every recording is a shiur of Reb Yoel
  const NOISE = new Set("שיעור שיעורים שיעורי של על את עם ר רב הרב רבי יואל כהן קאהן reb rabbi yoel kahn shiur shiurim ביאור לימוד הקלטה הקלטות מה זה איך למה מי אני רוצה לשמוע about what is the of on".split(" "));
  const SHORT = { לקוש: "לקוטי שיחות", לקות: "לקוטי תורה", לקוא: "לקוטי אמרים", תוא: "תורה אור", דמצ: "דרך מצותיך", דרמצ: "דרך מצותיך", סהמ: "מאמרים", סהש: "ספר השיחות", אגהק: "אגרת הקודש", אגהת: "אגרת התשובה", אגק: "אגרת הקודש", אגת: "אגרת התשובה",
    שעהיוהא: "שער היחוד", שעהיחוה: "שער היחוד", שהיוהא: "שער היחוד", רה: "ראש השנה", יוכ: "יום כיפור", יוהכ: "יום כיפור", שמחת: "שמחת", שמעצ: "שמיני עצרת", חהש: "חג השבועות", חהפ: "חג הפסח", חהס: "סוכות", חנוכה: "חנוכה", בל: "באתי לגני", תומ: "תורה ומצוות" };
  const KEYS = Object.fromEntries([..."qwertyuiopasdfghjkl;zxcvbnm,./'"].map((k, i) => [k, "/'קראטוןםפשדגכעיחלךףזסבהנמצתץ.,"[i]]));

  let index = null, shown = PAGE, results = null, timer = 0;

  /* ---- the index: one line of words for every folder and every lesson that says more than its folder ---- */
  const FINAL = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" }, open = w => w.replace(/[ךםןףץ]/g, c => FINAL[c]);     // ניגון finds ניגונים
  const words = text => open(T.catalogSearchText(text)).split(" ").filter(Boolean);
  function build(find) {
    if (index) return;
    const shelves = BOOT.shelves.map((s, i) => ({ kind: "shelf", i, slug: s[0], name: s[1], fields: [[words(s[1]), 9], [words(s[2]), 7], [words(s[3]), 2]] }));
    const units = find.u.map(u => ({ kind: "unit", u, shelf: shelves[u[0]], langs: u[9],
      fields: [[words(u[3]), 9], [words(u[4]), 5], [words(u[5]), 5], [words(shelves[u[0]].name + " " + BOOT.shelves[u[0]][2]), 5], [words(u[10] + " " + u[11]), 4], [words(u[8]), 2]] }));
    const lessons = find.l.map(l => ({ kind: "lesson", l, unit: units[l[0]], langs: l[6], fields: [[words(l[3]), 8], [words(l[7]), 3]] }));
    index = { shelves, units, lessons };
  }

  /* ---- the question ---- */
  function read(text) {
    let s = T.normSearchText(text.replace(/[?!*"“”]+/g, m => (/["“”]/.test(m) ? m : " ")), true);
    s = s.split(" ").map(w => SHORT[w] || w).join(" ");
    const terms = T.buildQueryTerms(s).map(t => [].concat(t).flatMap(x => x.split(" ").length > 1 ? [x.split(" ")] : [x]));
    const real = terms.filter(t => !(t.length === 1 && NOISE.has(t[0])));
    return (real.length ? real : terms).map(t => {
      const w = t.length === 1 && typeof t[0] === "string" ? t[0] : "", n = w && w.length < 4 && T.chapterNumber(w);
      return n ? [open(w), `פרק#${n}#`] : t.map(a => (Array.isArray(a) ? a.map(open) : open(a)));    // "תניא לב" means chapter 32 as well as the word
    });
  }
  function hit(word, list) {                                // 0 none, 1 with a prefix letter, 2 beginning of a word, 3 the word itself
    let best = 0;
    for (const w of list) {
      if (w === word) return 3;
      if (word.length < 2 || word.includes("#")) continue;
      if (w.startsWith(word)) best = 2;
      else if (best < 1 && word.length > 2 && w.length <= word.length + 3 && new RegExp(`^${PREFIX}{1,2}${word}`).test(w)) best = 1;
    }
    return best;
  }
  const strength = [0, 0.5, 0.7, 1];
  function termScore(term, fields) {
    let best = 0;
    for (const alt of term) for (const [list, weight] of fields) {
      const all = Array.isArray(alt) ? Math.min(...alt.map(a => hit(a, list))) : hit(alt, list);
      if (all) best = Math.max(best, weight * strength[all]);
    }
    return best;
  }
  /* Without the letter ה or ב in front, when the full word is nowhere: "הגאולה" finds "גאולה" */
  const bare = term => term.flatMap(w => (typeof w === "string" && w.length > 3 && /^[הבלוכמש]/.test(w) ? [w, w.slice(1)] : [w]));

  function search(text, lang) {
    let terms = read(text), missing = [];
    if (!terms.length) return null;
    const everything = [...index.shelves, ...index.units, ...index.lessons];
    terms = terms.map(t => {
      if (everything.some(e => termScore(t, e.fields))) return t;
      const b = bare(t);
      if (b.length > t.length && everything.some(e => termScore(b, e.fields))) return b;
      missing.push(typeof t[0] === "string" ? t[0].replace(/#/g, " ") : t[0].join(" "));
      return null;
    }).filter(Boolean);
    if (!terms.length) return { terms, missing, shelves: [], list: [] };
    const fitsLang = e => !lang || e.langs.split(",").includes(lang);
    const unitScores = new Map(), list = [], shelves = [];
    const first = [].concat(terms[0][0])[0], tidy = (e, p) => (hit(first, e.fields[0][0].slice(0, 1)) > 1 ? 3 : 0) - Math.min(4, e.fields[0][0].length / 4) + p;   // short names that open with the word come first
    for (const s of index.shelves) { const p = terms.map(t => termScore(t, s.fields.slice(0, 2))); if (p.every(Boolean)) shelves.push([s, p.reduce((a, b) => a + b)]); }
    for (const e of index.units) {
      const p = terms.map(t => termScore(t, e.fields)), total = p.reduce((a, b) => a + b, 0);
      unitScores.set(e, p);
      if (!p.every(Boolean) || !fitsLang(e)) continue;
      const own = terms.filter(t => termScore(t, [e.fields[0]]) >= 6).length;
      if (!own && shelves.some(([s]) => s === e.shelf)) continue;                    // the book itself is offered above
      list.push([e, tidy(e, total) + own * 4 + (own === terms.length && e.fields[0][0].length <= terms.length + 1 ? 6 : 0)]);
    }
    for (const e of index.lessons) {
      if (!fitsLang(e)) continue;
      const base = unitScores.get(e.unit), p = terms.map((t, i) => { const mine = termScore(t, e.fields); return [mine, Math.max(mine, base[i] * 0.8)]; });
      if (!p.every(x => x[1])) continue;
      if (base.every(Boolean) && !p.some(x => x[0] >= 5)) continue;                  // its folder already stands for it
      if (!p.some(x => x[0])) continue;
      list.push([e, tidy(e, p.reduce((a, b) => a + b[1], 0))]);
    }
    let near = false;
    if (!list.length && !shelves.length && terms.length > 1) {                       // nothing has all the words: show what has most of them
      const all = index.units.filter(fitsLang).map(e => { const p = unitScores.get(e); return [e, p.filter(Boolean).length, p.reduce((a, b) => a + b, 0)]; }), most = Math.max(0, ...all.map(x => x[1]));
      if (most) { near = true; for (const [e, n, score] of all) if (n === most) list.push([e, tidy(e, score)]); }
    }
    list.sort((a, b) => b[1] - a[1]);
    return { terms, missing, near, shelves: shelves.sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 4), list: list.map(x => x[0]) };
  }

  /* ---- drawing ---- */
  function light(text, terms) {
    return text.split(/(\s+)/).map(w => {
      const list = words(w), on = /\S/.test(w) && terms.some(t => t.some(alt => [].concat(alt).some(a => hit(a, list) || (a.includes("#") && T.chapterNumber(list[0]) === +a.split("#")[1]))));
      return on ? `<mark>${esc(w)}</mark>` : esc(w);
    }).join("");
  }
  function row(e, terms) {
    if (e.kind === "unit") {
      const [, , id, title, note, vol, n, minutes] = e.u, slug = e.shelf.slug;
      return `<li class="row">${V.link(`${slug}/${id}`, "row-main", `<span class="row-text"><b>${light(title || e.shelf.name, terms)}</b><small>${facts([e.shelf.name, vol !== title ? vol : "", note].filter(Boolean).map(x => light(x, terms)))}${` · ${count(n, "שיעור אחד", "שיעורים")}`}${n === 1 && minutes ? ` · ${length(minutes * 60)}` : ""}</small></span>`)}
        <button type="button" class="disc" data-play-unit="${id}" data-slug="${slug}" aria-label="השמעה: ${esc(title)}">${icon("play")}</button></li>`;
    }
    const [, , id, topic, at, minutes] = e.l, u = e.unit.u, slug = e.unit.shelf.slug;
    const title = topic || `${u[3] || e.unit.shelf.name}${at ? `, שיעור ${at}` : ""}`, hidden = !topic && !light(title, terms).includes("<mark>");
    return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-id="${esc(id)}" data-slug="${slug}"><span class="row-text"><b>${light(title, terms)}</b>
      <small>${facts([e.unit.shelf.name, topic ? u[3] : "", minutes ? length(minutes * 60) : "", hidden ? "נמצא בשם המקורי" : ""].map(x => esc(x)))}</small></span><span class="disc">${icon("play")}</span></button></li>`;
  }
  const IDEAS = ["תניא פרק א", "באתי לגני", "אחדות השם", "פרשת השבוע", "י״ט כסלו", "גאולה", "לקו״ש חלק ו"];
  function draw(text, lang) {
    const box = document.getElementById("found"), say = document.getElementById("foundCount");
    if (!box) return;
    results = text.trim() ? search(text, lang) : null;
    if (results && !results.list.length && !results.shelves.length && /^[a-z;,./' ]+$/i.test(text)) {      // typed with the keyboard still in English
      const other = [...text.toLowerCase()].map(c => KEYS[c] || c).join(""), again = search(other, lang);
      if (again && (again.list.length || again.shelves.length)) { results = again; results.meant = other; }
    }
    if (!results) {
      say.textContent = "";
      box.innerHTML = `<section><h2>אפשר לחפש למשל</h2><div class="chips">${IDEAS.map(x => V.link("search?q=" + encodeURIComponent(x), "chip", esc(x))).join("")}</div><p class="hint">אפשר לכתוב גם באנגלית, למשל tanya או basi legani.</p></section>`;
      return;
    }
    const { terms, missing, shelves, list } = results;
    const n = list.length + shelves.length;
    say.textContent = n ? count(n, "תוצאה אחת", "תוצאות") : "";
    const note = results.meant ? `<p class="hint">חיפשנו: <b>${esc(results.meant)}</b></p>` : results.near ? '<p class="hint">לא מצאנו את כל המילים יחד. אלה התוצאות הקרובות ביותר.</p>' : missing.length && n ? `<p class="hint">לא נמצא: <b>${esc(missing.join(", "))}</b>. אלה התוצאות של שאר המילים.</p>` : "";
    box.innerHTML = !n ? `<div class="empty"><p><b>לא מצאנו את זה באוצר${lang ? ` בשיעורי ${V.LANG[lang]}` : ""}.</b></p><p>נסו מילה אחת מתוך השם, בלי מילות קישור, או עברו על ${V.link("library", "", "הספרייה")}.</p>${lang ? `<p><button type="button" class="btn ghost" data-act="find-lang" data-value="">לחפש בכל השפות</button></p>` : ""}</div>`
      : note + (shelves.length ? `<ul class="rows">${shelves.map(s => { const full = V.shelfOf(BOOT, s.slug); return `<li class="row">${V.link(s.slug, "row-main", `${V.cover(full, "sm")}<span class="row-text"><b>${light(s.name, terms)}</b><small>${esc(facts([full.part, count(full.lessons, "שיעור אחד", "שיעורים")]))}</small></span>`)}</li>`; }).join("")}</ul>` : "")
        + `<ul class="rows">${list.slice(0, shown).map(e => row(e, terms)).join("")}</ul>${list.length > shown ? `<p><button type="button" class="btn ghost" data-act="find-more">עוד תוצאות (${V.num(list.length - shown)})</button></p>` : ""}`;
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
    "find-more": () => { const at = shown; shown += PAGE; draw(input().value, lang); address(); document.querySelectorAll("#found ul:last-of-type > li")[at]?.querySelector("a, button")?.focus({ preventScroll: true }); },
    "find-clear": () => { input().value = ""; refresh(); input().focus(); },
    "find-lang": d => { lang = d.value; document.getElementById("findLang").innerHTML = A.chips("find-lang", lang, [["", "כל השפות"], ["yi", "אידיש"], ["he", "עברית"]]); refresh(); document.querySelector(`#findLang [data-value="${lang}"]`)?.focus({ preventScroll: true }); },
  });
  window.OTZAR.search({ page, start });
})();
