/* ==========================================================================
   אוצר שיעורי ר' יואל — Client Engine (Guided Library + Series Grouping)
   100% client-side, zero local media downloads — origin server streaming only
   ========================================================================== */
(function () {
  "use strict";

  const BOOT = window.SHIURIM_BOOT || null;
  const LEGACY_DATA = window.SHIURIM_DATA || null;
  const BUILD_VERSION = (BOOT && BOOT.buildVersion) || "dev";
  const META = (BOOT && BOOT.meta) || (LEGACY_DATA && LEGACY_DATA.meta) || {};
  const SOURCES = META.sources || {};
  const CAT_ORDER = META.catOrder || [];
  const CAT_INFO = META.catInfo || {};
  const REBBE_ORDER = META.rebbeOrder || [];
  const REBBE_INFO = META.rebbeInfo || {};
  const BOOKS_BY_REBBE = META.booksByRebbe || {};
  const BOOK_INFO = META.bookInfo || {};
  const CHUNKS_META = META.chunks || {};
  const STAGE_ROLLUPS = META.stageRollups || [];
  const SERIES_DIR_META = META.seriesDirMeta || {};
  const ALL_DATA_CHUNKS = Object.keys(CHUNKS_META).filter((cid) => !CHUNKS_META[cid]?.aux);

  const ITEMS = [];
  const SEARCH_INDEX = [];
  const ITEMS_BY_ID = new Map();
  const DUPS_BY_ID = new Map();
  const GROUPS_MAP = new Map(); // gid -> ordered array of tracks
  const HE_COLLATOR = new Intl.Collator("he");
  const EN_COLLATOR = new Intl.Collator("en");
  const _catalogSearchCache = new Map();
  const _normSearchCache = new Map();
  const _normSearchRawCache = new Map();
  const _indexedChaptersCache = new Map();
  const _seriesDirCache = new Map();
  const _tanyaUnitsCache = new WeakMap();
  const ASCII_LOWER_RE = /[a-z]/;

  const chapterNumbers = new Map();
  for (let n = 1; n < 400; n++) {
    const rest = n % 100;
    const suffix = rest === 15 ? "טו" : rest === 16 ? "טז" :
      (" יכלמנסעפצ"[Math.floor(rest / 10)] + " אבגדהוזחט"[rest % 10]).trim();
    chapterNumbers.set((" קרש"[Math.floor(n / 100)] + suffix).trim(), n);
  }

  const HEB_YEAR_TO_NUM = new Map([["תרעו",676],["תערב",672],["תרעב",672],["תרסו",666],["עטרת",679],["תנשא",751],["תשנא",751]]);
  const HEB_NUM_TO_STR = new Map();
  for (const [heb, num] of chapterNumbers) HEB_NUM_TO_STR.set(num, heb);

  const SEARCH_TRANSLIT_PAIRS = [
    [/\btanya\b/g, "תניא"],
    [/\bchazar(?:a|ah|os)\b|\bchzoroh\b/g, "חזרה|חזרות"],
    [/\bchass?id(?:us|ut)\b/g, "חסידות"],
    [/\bmaamar(?:im)?\b/g, "מאמר|מאמרים"],
    [/\bsich(?:a|os|ot|ois)\b/g, "שיחה|שיחות"],
    [/\bfarbrengen\b|\bfabrengen\b/g, "התוועדות|התוועדויות"],
    [/\blikk?utei\b/g, "לקוטי"],
    [/\bsamech\s*vov\b|\bsamach\s*vav\b/g, "תרסו|סו"],
    [/\bay[ei]n\s*b(?:ei[st]|et)\b/g, "תערב"],
    [/\bmeluk(?:at|ot)\b/g, "מלוקט"],
    [/\btorah\s*o[iy]r\b/g, "תורה אור"],
    [/\bderech\s*mitzv(?:os|ot|osecha)\b/g, "דרך מצותיך"],
    [/\bba?asi\s*legani\b/g, "באתי לגני"],
    [/\bhachodesh\b/g, "החודש"],
    [/\bnig(?:un|unim)\b/g, "ניגון|ניגונים"],
    [/\bparsh(?:as|at|a)\b/g, "פרשת|פרשה"],
    [/\bvei?yadata\b/g, "וידעת"],
    [/\bveata\b/g, "ועתה"],
    [/\bshema\b/g, "שמע"],
    [/\byom\s*tov\b|\byomtov\b/g, "יום טוב"],
    [/\brosh\s*hashan(?:a|ah)\b/g, "ראש השנה"],
    [/\byom\s*kippur\b|\bkippur\b/g, "יום כיפור|כיפורים"],
    [/\bsukk?(?:os|ot)\b/g, "סוכות"],
    [/\bsimchas\s*torah\b/g, "שמחת תורה"],
    [/\bchanuk(?:ah|a)\b/g, "חנוכה"],
    [/\bpurim\b/g, "פורים"],
    [/\bpesach\b/g, "פסח"],
    [/\bshavu(?:os|ot)\b/g, "שבועות"],
    [/\bbere?ishi[st]\b/g, "בראשית"], [/\bnoach\b/g, "נח"], [/\blech\b/g, "לך"],
    [/\bvaye?ira\b/g, "וירא"], [/\bchayei\b/g, "חיי שרה"], [/\btoldo[st]\b/g, "תולדות"],
    [/\bvayetzei\b/g, "ויצא"], [/\bvayishlach\b/g, "וישלח"], [/\bvayeshev\b/g, "וישב"],
    [/\bmiketz\b/g, "מקץ"], [/\bvayigash\b/g, "ויגש"], [/\bvayechi\b/g, "ויחי"],
    [/\bshemo[st]\b/g, "שמות"], [/\bvaera\b/g, "וארא"], [/\bbesh?alach\b/g, "בשלח"],
    [/\byi[st]ro\b/g, "יתרו"], [/\bmishpatim\b/g, "משפטים"], [/\bterum(?:ah|a)\b/g, "תרומה"],
    [/\btetzaveh\b/g, "תצוה"], [/\bki\s*[st]isa\b|\btisa\b/g, "תשא"], [/\bvayakhel\b/g, "ויקהל"],
    [/\bpekudei\b/g, "פקודי"], [/\bvayikra\b/g, "ויקרא"], [/\btzav\b/g, "צו"],
    [/\bsh(?:e)?mini\b/g, "שמיני"], [/\btazria\b/g, "תזריע"], [/\bmetzora\b/g, "מצורע"],
    [/\bacharei\b/g, "אחרי"], [/\bkedoshim\b/g, "קדושים"], [/\bemor\b/g, "אמור"],
    [/\bbehar\b/g, "בהר"], [/\bbechuko[st]ai\b/g, "בחוקותי"], [/\bbamidbar\b/g, "במדבר"],
    [/\bnaso\b/g, "נשא"], [/\bbehaalo[st]echa\b|\bbehaloscha\b/g, "בהעלותך"], [/\bshelach\b|\bshlach\b/g, "שלח"],
    [/\bkorach\b/g, "קרח"], [/\bchuka[st]\b/g, "חוקת"], [/\bbalak\b/g, "בלק"],
    [/\bpinchas\b/g, "פנחס"], [/\bmato[st]\b/g, "מטות"], [/\bmasei\b/g, "מסעי"],
    [/\bdevarim\b/g, "דברים"], [/\bvae[st]chanan\b/g, "ואתחנן"], [/\be?ikev\b/g, "עקב"],
    [/\breeh\b/g, "ראה"], [/\bshoftim\b/g, "שופטים"], [/\bte[ti]zei\b/g, "תצא"],
    [/\btavo\b/g, "תבוא"], [/\bnitzavim\b/g, "נצבים"], [/\bvayeilech\b/g, "וילך"],
    [/\bhaazinu\b/g, "האזינו"], [/\bvezo[st]\b/g, "וזאת"],
  ];

  const SPECIAL_YEAR_ALIASES = new Map([
    [672, "5672 תרעב תערב עב"],
    [666, "5666 תרסו סו"],
    [679, "5679 תרעט עטרת"],
    [751, "5751 תשנא תנשא"],
  ]);

  function expandYearSearchTokens(text) {
    return text.replace(/(^| )(?:(5[67]\d\d)|((?:ה)?ת(?:ר|ש)[א-ת]{1,3}|תערב|עטרת|תנשא))(?= |$)/g, (m, sp, engYr, hebYr) => {
      if (engYr) {
        const n = Number(engYr) - 5000;
        if (SPECIAL_YEAR_ALIASES.has(n)) return `${sp}${SPECIAL_YEAR_ALIASES.get(n)}`;
        const hund = Math.floor(n / 100);
        const low = HEB_NUM_TO_STR.get(n % 100) || "";
        const prefix = hund === 6 ? "תר" : (hund === 7 ? "תש" : "");
        if (prefix && (n % 100 === 0 || low)) {
          return `${sp}${engYr} ${prefix}${n % 100 === 0 ? "" : low}`;
        }
      } else if (hebYr) {
        const clean = hebYr.replace(/^ה/, "");
        const mapped = HEB_YEAR_TO_NUM.get(clean);
        if (mapped) return SPECIAL_YEAR_ALIASES.has(mapped) ? `${sp}${SPECIAL_YEAR_ALIASES.get(mapped)} ${hebYr}` : `${sp}${hebYr} ${5000 + mapped}`;
        const cent = clean.startsWith("תר") ? 600 : (clean.startsWith("תש") ? 700 : 0);
        const tail = clean.slice(2);
        const low = tail === "" ? 0 : chapterNumbers.get(tail);
        if (cent && (tail === "" || low)) {
          const full = cent + low;
          return SPECIAL_YEAR_ALIASES.has(full) ? `${sp}${SPECIAL_YEAR_ALIASES.get(full)} ${hebYr}` : `${sp}${hebYr} ${5000 + full}`;
        }
      }
      return m;
    });
  }

  function normSearchText(str, skipTranslit = false) {
    if (!str) return "";
    const key = typeof str === "string" ? str : String(str);
    const cache = skipTranslit ? _normSearchRawCache : _normSearchCache;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    let s = key
      .toLowerCase()
      .replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, "")
      .replace(/([א-ת])["'״׳“”‘’`]+(?=[א-ת])/g, "$1")
      .replace(/ליקוטי/g, "לקוטי")
      .replace(/יידיש/g, "אידיש")
      .replace(/מצוותיך/g, "מצותיך")
      .replace(/־/g, " ")
      .replace(/["'״׳”’`\-–_.,:/\\()\[\]]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (s && !skipTranslit && ASCII_LOWER_RE.test(s)) {
      for (let i = 0; i < SEARCH_TRANSLIT_PAIRS.length; i++) {
        const [pat, heb] = SEARCH_TRANSLIT_PAIRS[i];
        if (pat.test(s)) s += " " + heb.replace(/\|/g, " ");
      }
    }
    if (cache.size > 20000) cache.clear();
    cache.set(key, s);
    return s;
  }

  function chapterNumber(word) {
    return /^\d+$/.test(word) ? Number(word) : chapterNumbers.get(word);
  }

  function catalogSearchText(str, skipExpand = false) {
    if (!str) return "";
    if (!skipExpand) {
      const cached = _catalogSearchCache.get(str);
      if (cached !== undefined) return cached;
    }
    const base = normSearchText(str, skipExpand).replace(/(^| )פרק ([א-ת]+|\d+)(?= |$)/g, (match, space, word) => {
      const n = chapterNumber(word);
      return n ? space + "פרק#" + n + "#" : match;
    });
    const result = skipExpand ? base : expandYearSearchTokens(base);
    if (!skipExpand) {
      if (_catalogSearchCache.size > 20000) _catalogSearchCache.clear();
      _catalogSearchCache.set(str, result);
    }
    return result;
  }

  function buildQueryTerms(rawQuery) {
    let s = catalogSearchText(rawQuery, true);
    if (!s) return [];
    const terms = [];
    for (let i = 0; i < SEARCH_TRANSLIT_PAIRS.length; i++) {
      const [pat, heb] = SEARCH_TRANSLIT_PAIRS[i];
      s = s.replace(pat, (matched) => {
        const alts = [...new Set([...heb.split("|"), matched.trim()].filter(Boolean))];
        terms.push(alts.length > 1 ? alts : alts[0]);
        return " ";
      });
    }
    for (const tok of s.split(" ")) {
      if (tok) terms.push(tok);
    }
    return terms;
  }

  // The structured volume field also identifies recordings spanning several chapters.
  function indexedChapters(volume) {
    if (!volume) return "";
    const cached = _indexedChaptersCache.get(volume);
    if (cached !== undefined) return cached;
    const range = /^פרקים (\S+) (\S+)$/.exec(normSearchText(volume));
    let result;
    if (!range) {
      result = catalogSearchText(volume);
    } else {
      const first = chapterNumber(range[1]);
      const last = chapterNumber(range[2]);
      if (!first || !last || last < first || last - first > 100) result = "";
      else result = Array.from({ length: last - first + 1 }, (_, i) => "פרק#" + (first + i) + "#").join(" ");
    }
    if (_indexedChaptersCache.size > 10000) _indexedChaptersCache.clear();
    _indexedChaptersCache.set(volume, result);
    return result;
  }

  function termMatchesText(haystack, term) {
    return Array.isArray(term) ? term.some(t => haystack.includes(t)) : haystack.includes(term);
  }

  function matchesCatalog(entry, terms) {
    return terms.every(term => termMatchesText(entry.text, term));
  }

  function hydrateAndIndexItems(rawItems) {
    if (!Array.isArray(rawItems) || !rawItems.length) return 0;
    const touchedGids = new Set();
    let added = 0;
    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i];
      if (!it || !it.id || ITEMS_BY_ID.has(it.id)) continue;
      if (!it.r) it.r = "";
      if (!it.v) it.v = "";
      if (!it.sec) it.sec = "";
      if (!it.ser) it.ser = "";
      if (!it.ts) it.ts = "";
      if (!it.sub) it.sub = "";
      if (!it.p) it.p = "";
      if (!it.d) it.d = 0;
      if (!it.l) it.l = [];
      if (!it.f) it.f = [];
      if (!it.y) it.y = [];
      if (!it.decs) it.decs = [];
      ITEMS_BY_ID.set(it.id, it);
      for (let j = 0; j < (it.dups || []).length; j++) {
        const d = it.dups[j];
        if (d && d.id && !DUPS_BY_ID.has(d.id)) DUPS_BY_ID.set(d.id, d);
      }
      ITEMS.push(it);
      const book = catalogSearchText(it.b);
      const volume = catalogSearchText(it.v);
      const title = catalogSearchText(it.t);
      const chapters = indexedChapters(it.v);
      const parts = [book, volume, title, chapters];
      const pushNorm = (val) => {
        if (val) {
          const norm = catalogSearchText(val);
          if (norm) parts.push(norm);
        }
      };
      pushNorm(it.cat);
      pushNorm(it.r);
      pushNorm(it.sec);
      pushNorm(it.ser);
      pushNorm(it.ot);
      pushNorm(it.ts);
      pushNorm(it.sub);
      pushNorm(it.p);
      pushNorm(it.ma);
      pushNorm(it.pt);
      pushNorm(it.sy);
      pushNorm(it.loc);
      const mas = it.mas;
      if (mas) for (let j = 0; j < mas.length; j++) pushNorm(mas[j]);
      const yrs = it.y;
      if (yrs) for (let j = 0; j < yrs.length; j++) pushNorm(yrs[j]);
      pushNorm(SOURCES[it.src]?.name);
      SEARCH_INDEX.push({ book, volume, title, chapters, text: parts.join(" ") });
      const gid = it.gid || it.id;
      if (!GROUPS_MAP.has(gid)) GROUPS_MAP.set(gid, []);
      GROUPS_MAP.get(gid).push(it);
      touchedGids.add(gid);
      added++;
    }
    touchedGids.forEach((gid) => {
      GROUPS_MAP.get(gid).sort((a, b) => (a.ord || 0) - (b.ord || 0) || HE_COLLATOR.compare(a.t, b.t));
    });
    return added;
  }

  if (LEGACY_DATA && Array.isArray(LEGACY_DATA.items)) {
    hydrateAndIndexItems(LEGACY_DATA.items);
  }

  // Lazy Chunk Loader (works over both https:// CDN/ServiceWorker & file://)
  const _loadedChunks = new Set();
  const _chunkPromises = new Map();
  let _idToChunk = null;
  let _idMapPromise = null;
  let _allChunksPromise = null;

  window.__REBYOEL_CHUNK = function (chunkId, chunkItems) {
    hydrateAndIndexItems(chunkItems);
    _loadedChunks.add(chunkId);
  };

  function loadScriptTag(relUrl) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = relUrl;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${relUrl}`));
      document.head.appendChild(s);
    });
  }

  function loadChunk(chunkId) {
    if (!chunkId || !CHUNKS_META[chunkId] || _loadedChunks.has(chunkId)) return Promise.resolve();
    if (_chunkPromises.has(chunkId)) return _chunkPromises.get(chunkId);
    const url = `${CHUNKS_META[chunkId].f}?v=${encodeURIComponent(BUILD_VERSION)}`;
    const p = loadScriptTag(url)
      .then(() => { _loadedChunks.add(chunkId); })
      .catch((err) => {
        _chunkPromises.delete(chunkId);
        throw err;
      });
    _chunkPromises.set(chunkId, p);
    return p;
  }

  function loadIdMap() {
    if (_idToChunk) return Promise.resolve(_idToChunk);
    if (_idMapPromise) return _idMapPromise;
    if (!ALL_DATA_CHUNKS.length) {
      _idToChunk = new Map();
      return Promise.resolve(_idToChunk);
    }
    _idMapPromise = loadScriptTag(`data/id_map.js?v=${encodeURIComponent(BUILD_VERSION)}`).then(() => {
      _idToChunk = new Map();
      const rawMap = window.__REBYOEL_ID_MAP || {};
      Object.entries(rawMap).forEach(([cid, ids]) => {
        for (let i = 0; i < ids.length; i++) _idToChunk.set(ids[i], cid);
      });
      return _idToChunk;
    }).catch((err) => {
      _idMapPromise = null;
      throw err;
    });
    return _idMapPromise;
  }

  async function ensureItemsByIds(ids) {
    if (!ALL_DATA_CHUNKS.length) return;
    const missing = (ids || []).filter((id) => id && !ITEMS_BY_ID.has(id));
    if (!missing.length) return;
    const map = await loadIdMap();
    const needed = [...new Set(missing.map((id) => map.get(id)).filter((cid) => cid && !_loadedChunks.has(cid)))];
    if (needed.length) await Promise.all(needed.map(loadChunk));
  }

  function getMissingBrowseChunks(br) {
    if (!ALL_DATA_CHUNKS.length) return [];
    if ((br.cat === "פרשיות השבוע" || br.cat === "ענינא דיומא") && br.includeParshaBooks) {
      return ALL_DATA_CHUNKS.filter((cid) => !_loadedChunks.has(cid));
    }
    if (!br.cat || (!br.b && !br.sgid)) return [];
    const set = new Set();
    for (const row of STAGE_ROLLUPS) {
      if (row.cat !== br.cat) continue;
      if (br.r && row.r !== br.r) continue;
      if (row.b !== br.b) continue;
      for (const cid of (row.chunks || [])) {
        if (!_loadedChunks.has(cid)) set.add(cid);
      }
    }
    return [...set];
  }

  function allDataChunksLoaded() {
    if (!ALL_DATA_CHUNKS.length) return true;
    return ALL_DATA_CHUNKS.every((cid) => _loadedChunks.has(cid));
  }

  function ensureAllChunks(onBatchDone) {
    if (allDataChunksLoaded()) return Promise.resolve();
    if (_allChunksPromise) return _allChunksPromise;
    const pending = ALL_DATA_CHUNKS.filter((cid) => !_loadedChunks.has(cid));
    let done = ALL_DATA_CHUNKS.length - pending.length;
    const total = ALL_DATA_CHUNKS.length;
    _allChunksPromise = (async () => {
      const BATCH = 6;
      for (let i = 0; i < pending.length; i += BATCH) {
        const slice = pending.slice(i, i + BATCH);
        await Promise.all(slice.map((cid) => loadChunk(cid).catch(() => {})));
        done = ALL_DATA_CHUNKS.filter((cid) => _loadedChunks.has(cid)).length;
        if (typeof onBatchDone === "function") onBatchDone(done, total);
      }
    })().finally(() => {
      _allChunksPromise = null;
    });
    return _allChunksPromise;
  }

  function ensureSeforimPdfChunk() {
    if (CHUNKS_META["_pdf_all"]) return loadChunk("_pdf_all");
    return ensureAllChunks();
  }

  const LS_KEYS = {
    theme: "reb_yoel_theme_v2",
    bookmarks: "reb_yoel_bookmarks_v1",
    history: "reb_yoel_history_v1",
    progress: "reb_yoel_progress_v1",
    listeningSession: "reb_yoel_listening_session_v1",
    speed: "reb_yoel_speed_v1",
    speedVal: "reb_yoel_speed_val_v1",
    audioBoost: "reb_yoel_audio_boost_v1",
    autoNext: "reb_yoel_autonext_v1",
    submittedArchives: "reb_yoel_submitted_archives_v1",
    submittedFeedback: "reb_yoel_submitted_feedback_v1",
  };
  const SITE_CFG = window.SITE_CONFIG || {};

  const LANG_META = {
    yi: { label: "אידיש", cls: "badge-yi" },
    he: { label: "עברית", cls: "badge-he" },
    __unknown__: { label: "לא ידוע", cls: "badge-unknown" },
  };
  const SHORT_SOURCES = {
    heichal: "היכל מנחם",
    gdrive: "Google Drive",
    podcast_chazara: "פודקאסט חזרות הרבי",
    podcast_tanya: "פודקאסט תניא",
    podcast_study: "Study Chassidus",
    podcast_fabrenguen: "פודקאסט התוועדויות",
    video_chasidut: "חסידות.נט",
    merkaz_anash: 'מרכז אנ"ש',
    monsey: "היכל מנחם מאנסי",
    melukat: "Project Melukat",
    youtube: "יוטיוב / סינון 770",
    otzer: "אוצר החסידות",
    hebrewbooks: "HebrewBooks",
  };
  function getShortSourceName(src) {
    return SHORT_SOURCES[src] || SOURCES[src]?.name || src || "מקור";
  }
  const FMT_META = {
    audio: { label: "שמע", icon: "🎧" },
    video: { label: "וידאו", icon: "🎬" },
    pdf: { label: "PDF / כתב", icon: "📄" },
  };

  // Canonical Hebrew Sort Helpers
  const GEM_MAP = { א:1, ב:2, ג:3, ד:4, ה:5, ו:6, ז:7, ח:8, ט:9, י:10, כ:20, ך:20, ל:30, מ:40, ם:40, נ:50, ן:50, ס:60, ע:70, פ:80, ף:80, צ:90, ץ:90, ק:100, ר:200, ש:300, ת:400 };
  function parseHebNum(str) {
    const clean = (str || "").replace(/["'״׳\s]/g, "");
    if (!clean) return null;
    let sum = 0;
    for (const ch of clean) {
      if (!GEM_MAP[ch]) return null;
      sum += GEM_MAP[ch];
    }
    return sum || null;
  }

  const CHUMASH_ORD = { "ספר בראשית": 1, "ספר שמות": 2, "ספר ויקרא": 3, "ספר במדבר": 4, "ספר דברים": 5, "ספר דברים / שיר השירים": 5.5, "ימים טובים — מועדים": 6, "חנוכה ופורים": 6, "שיר השירים": 7, "שיר השירים / אלול": 7.5 };
  const MONTH_ORD = { תשרי:1, חשון:2, כסלו:3, טבת:4, שבט:5, אדר:6, ניסן:7, אייר:8, סיון:9, תמוז:10, אב:11, אלול:12 };
  const PARSHA_ORDER = ["בראשית","נח","לך לך","וירא","חיי שרה","תולדות","ויצא","וישלח","וישב","מקץ","ויגש","ויחי","שמות","וארא","בא","בשלח","יתרו","משפטים","תרומה","תצוה","כי תשא","ויקהל","פקודי","ויקרא","צו","שמיני","תזריע","מצורע","אחרי מות","קדושים","אמור","בהר","בחוקותי","במדבר","נשא","בהעלותך","שלח","קרח","חוקת","בלק","פנחס","מטות","מסעי","דברים","ואתחנן","עקב","ראה","שופטים","כי תצא","כי תבוא","נצבים","וילך","האזינו","וזאת הברכה"];
  const YEAR_ALIAS = { עטרת: 679, עתר: 670, תנשא: 751, תש: 700, תערב: 672, תרסו: 666 };

  function drillSortKey(val) {
    if (!val) return "9_";
    if (val.includes("דף השער")) return "0_0000";
    if (val.includes("חינוך קטן")) return "0_0001";
    let m = val.match(/^(?:פרק(?:ים)?|סימן(?:ים)?|סעיף(?:ים)?)\s+([א-ת"'״׳]+)/);
    if (m) {
      const n = parseHebNum(m[1]);
      if (n !== null) return "0_" + String(n + 10).padStart(4, "0");
    }
    const mChov = val.match(/חוברת\s+([א-ת"'״׳]+|\d+)/);
    if (mChov) {
      const n = /^\d+$/.test(mChov[1]) ? Number(mChov[1]) : parseHebNum(mChov[1]);
      if (n !== null) return "0_" + String(n + 10).padStart(4, "0");
    }
    m = val.match(/^(?:חלק|מלוקט[^ח]*חלק)\s+([א-ת"'״׳]+)/);
    if (m) {
      const n = parseHebNum(m[1]);
      if (n !== null) {
        const prefix = val.includes("מלוקט (מהדורת") ? "2_" : "1_";
        return prefix + String(n).padStart(4, "0");
      }
    }
    if (CHUMASH_ORD[val]) return "2_" + String(Math.round(CHUMASH_ORD[val] * 10)).padStart(4, "0");
    if (MONTH_ORD[val]) return "2_" + String(MONTH_ORD[val] * 10).padStart(4, "0");
    const parCand = val.split(/\s*›\s*/)[0].replace(/^פרשת\s+|^פר['׳"]?\s+/, "").replace(/\s*\([^)]*\)\s*$/, "").replace("כי תבא", "כי תבוא").trim();
    const pi = PARSHA_ORDER.indexOf(parCand);
    if (pi !== -1) return "3_" + String(pi).padStart(3, "0") + "_" + val;
    const mNum = val.match(/^(?:\[|Drive\s*\[|סדרה\s*#?|\s*)(\d{1,4})(?:[-_\s\]]|$)/i);
    if (mNum) return "4_" + String(Number(mNum[1])).padStart(4, "0") + "_" + val;
    const yrM = val.match(/(?:^|\s|מאמרים\s+)(עטר["'״׳]?ת|עת["'״׳]?ר|תנש["'״׳]?א|ת["'״׳]ש|תער["'״׳]?[א-ת]|ת[רש][א-ת"'״׳]{1,3}|ה'ת[א-ת"'״׳]{2,4})(?:\s|$|\))/);
    if (yrM) {
      const cleanYr = yrM[1].replace(/^ה'/, "").replace(/["'״׳]/g, "");
      const yrVal = YEAR_ALIAS[cleanYr] || parseHebNum(cleanYr);
      if (yrVal) return "5_" + String(yrVal).padStart(5, "0") + "_" + val;
    }
    if (val.includes("כללי") || val.includes("שונות")) return "8_" + val;
    return "6_" + val;
  }

  function sortValuesClean(arr) {
    if (arr.length < 2) return [...arr];
    const keyed = arr.map((val) => [val, drillSortKey(val)]);
    keyed.sort((a, b) => (a[1] !== b[1] ? EN_COLLATOR.compare(a[1], b[1]) : HE_COLLATOR.compare(a[0], b[0])));
    return keyed.map((pair) => pair[0]);
  }

  function numToHebOrder(n) {
    const ones = ["", "א'", "ב'", "ג'", "ד'", "ה'", "ו'", "ז'", "ח'", "ט'"];
    const tens = ["", "י'", "כ'", "ל'", "מ'", "נ'", "ס'", "ע'", "פ'", "צ'"];
    if (n <= 0 || n >= 100) return String(n);
    if (n === 15) return 'ט"ו';
    if (n === 16) return 'ט"ז';
    const t = Math.floor(n / 10), o = n % 10;
    if (!t) return ones[o];
    if (!o) return tens[t];
    return tens[t].replace("'", "") + '"' + ones[o].replace("'", "");
  }

  function bookHasMultiMaamar(bookPool) {
    const distinctMas = new Set();
    for (const x of bookPool) {
      if (!x.ma) continue;
      for (const m of (x.mas || [x.ma])) distinctMas.add(m);
      if (distinctMas.size >= 2) return true;
    }
    return false;
  }

  const HEMSHECH_SAMECH_VOV = 'המשך תרס"ו';
  const HEMSHECH_AYEN_BEIS = 'המשך תער"ב';
  const IGERET_HAKODESH = "תניא — אגרת הקודש וקונטרס אחרון";
  const BOOK_UNIT_NUMBER = `(?:[א-ת"'״׳“”‘’]{1,8}|[0-9]{1,3})`;
  const BOOK_UNIT_RANGE = new RegExp(`^(${BOOK_UNIT_NUMBER})(?:\\s*[-–—־]\\s*(${BOOK_UNIT_NUMBER}))?$`);
  const IGERET_SIGNS = { פרק: "סימן", פרקים: "סימן", סימן: "סימן", סימנים: "סימן" };
  const IGERET_TITLE_UNIT = new RegExp(`(?:^|\\s)אגרת הקודש סימן\\s+(${BOOK_UNIT_NUMBER})(?=$|[\\s:–—-])`);
  const SHAAR_YICHUD_TITLE_UNIT = new RegExp(`(?:^|\\s)שער היחוד והאמונה פרק\\s+(${BOOK_UNIT_NUMBER})(?=$|[\\s:–—-])`);
  const bookVolumeCache = new WeakMap();
  const bookSectionCache = new WeakMap();

  function bookUnitNumber(value) {
    return chapterNumber(value.replace(/["'״׳“”‘’]/g, ""));
  }

  function parseUnitRangeSpec(value, labels) {
    const match = /^(פרק|פרקים|סימן|סימנים|סעיף|סעיפים)\s+(.+)$/.exec(value || "");
    if (!match) return null;
    const kind = labels[match[1]];
    if (!kind) return null;
    const numbers = [];
    const seen = new Set();
    let minNum = Infinity;
    let maxNum = -Infinity;
    for (const part of match[2].split(/\s*,\s*/)) {
      const range = BOOK_UNIT_RANGE.exec(part.trim());
      if (!range) return null;
      const first = bookUnitNumber(range[1]);
      const last = range[2] ? bookUnitNumber(range[2]) : first;
      if (!first || !last || last < first || last - first > 100) return null;
      if (first < minNum) minNum = first;
      if (last > maxNum) maxNum = last;
      for (let n = first; n <= last; n++) {
        if (!seen.has(n)) { seen.add(n); numbers.push(n); }
      }
    }
    return { kind, first: minNum, last: maxNum, numbers, labels: numbers.map(n => `${kind} ${bookNumberLabel(n)}`) };
  }

  function numberedBookUnits(value, labels) {
    return parseUnitRangeSpec(value, labels)?.labels || [];
  }

  function extractExplicitTrackUnitNumbers(item, first, last) {
    const raw = String(item?.ot || item?.t || "");   // siman numbers are written in the source title
    if (!raw) return [];
    // Inspect the track portion after any series-folder prefix ("49-88 [1] — 002 [50-51]")
    const sepIdx = raw.lastIndexOf("—");
    const target = sepIdx >= 0 ? raw.slice(sepIdx + 1) : raw;
    const found = new Set();
    const bracketRe = /\[(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\]?/g;
    let m;
    while ((m = bracketRe.exec(target)) !== null) {
      const a = Number(m[1]);
      const b = m[2] ? Number(m[2]) : a;
      if (a >= first && b <= last && b >= a && b - a <= 20) {
        for (let n = a; n <= b; n++) found.add(n);
      }
    }
    if (!found.size) {
      // Catch compact dash-tagged files such as "009-57A" where 57 is the siman inside [49..88]
      const dashM = /(?:^|\s)\d{3}-(\d{2,3})[A-Za-z]?(?=$|\s)/.exec(target);
      if (dashM) {
        const n = Number(dashM[1]);
        if (n >= first && n <= last) found.add(n);
      }
    }
    return [...found].sort((a, b) => a - b);
  }

  function rangeLabelsForBook(book) {
    if (book === HEMSHECH_AYEN_BEIS) return simanLabels;
    if (book === IGERET_HAKODESH) return IGERET_SIGNS;
    if (book?.startsWith("תניא")) return chapterLabels;
    return null;
  }

  function buildRangeSeriesAnalysis(items, skipDups = false) {
    const byGid = new Map();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (skipDups && item.dupOf) continue;
      const gid = item.gid || item.id;
      if (!byGid.has(gid)) byGid.set(gid, []);
      byGid.get(gid).push(item);
    }
    const analysis = new Map();
    byGid.forEach((tracks, gid) => {
      const lessonCnt = countLogicalLessons(tracks);
      const firstItem = tracks[0];
      const vol = printedBookVolume(firstItem.b, firstItem.v) || "";
      const labelsMap = rangeLabelsForBook(firstItem.b);
      const spec = labelsMap ? parseUnitRangeSpec(vol, labelsMap) : null;
      if (!spec || spec.last <= spec.first || lessonCnt < 2) return;
      // Propagate explicit numbers across A/B pairs sharing pk
      const explicitByPk = new Map();
      const explicitById = new Map();
      for (const tr of tracks) {
        const nums = extractExplicitTrackUnitNumbers(tr, spec.first, spec.last);
        if (nums.length) {
          explicitById.set(tr.id, nums);
          if (tr.pk && !explicitByPk.has(tr.pk)) explicitByPk.set(tr.pk, nums);
        }
      }
      for (const tr of tracks) {
        if (!explicitById.has(tr.id) && tr.pk && explicitByPk.has(tr.pk)) {
          explicitById.set(tr.id, explicitByPk.get(tr.pk));
        }
      }
      analysis.set(gid, {
        spec,
        explicitById,
      });
    });
    return analysis;
  }

  function classifyBookVolumeUnits(item, rangeAnalysis, forBook = item.b) {
    const gid = item.gid || item.id;
    const info = rangeAnalysis?.get(gid);
    if (info && forBook === item.b) {
      const nums = info.explicitById.get(item.id);
      if (nums && nums.length) {
        return { exact: nums.map(n => `${info.spec.kind} ${bookNumberLabel(n)}`), rangeOnly: [] };
      }
      // A folder range is the only evidence for this recording, even if its
      // siblings have precise track titles.
      return { exact: [], rangeOnly: info.spec.labels };
    }
    return { exact: bookVolumes(item, forBook), rangeOnly: [] };
  }

  function groupBookUnitsWithRanges(items, getClassified, getOrder) {
    const map = new Map();
    const ensureEntry = (label) => {
      if (!map.has(label)) {
        map.set(label, {
          tracks: [], lessonKeys: new Set(), gids: new Set(),
          rangeTracks: [], rangeGids: new Set(), order: Infinity,
        });
      }
      return map.get(label);
    };
    for (const item of items) {
      const { exact, rangeOnly } = getClassified(item);
      for (const label of new Set(exact)) {
        const entry = ensureEntry(label);
        entry.tracks.push(item);
        entry.lessonKeys.add(item.pk || item.id);
        entry.gids.add(item.gid || item.id);
        entry.order = Math.min(entry.order, getOrder(item) ?? Infinity);
      }
      for (const label of new Set(rangeOnly)) {
        const entry = ensureEntry(label);
        entry.rangeTracks.push(item);
        entry.rangeGids.add(item.gid || item.id);
        entry.order = Math.min(entry.order, getOrder(item) ?? Infinity);
      }
    }
    const labels = [...map.keys()].sort((a, b) =>
      map.get(a).order - map.get(b).order || EN_COLLATOR.compare(bookContentsSortKey(a), bookContentsSortKey(b)) || HE_COLLATOR.compare(a, b));
    return { map, labels };
  }

  function bookNumberLabel(n) {
    if (n < 100) return numToHebOrder(n).replace(/'$/, "");
    if (n >= 400) return String(n);
    const suffix = n % 100 ? bookNumberLabel(n % 100).replace(/"/g, "") : "";
    const letters = " קרש"[Math.floor(n / 100)] + suffix;
    return letters.length < 2 ? letters : letters.slice(0, -1) + '"' + letters.slice(-1);
  }

  const chapterLabels = { פרק: "פרק", פרקים: "פרק" };
  const simanLabels = { סימן: "סימן", סימנים: "סימן" };
  const sectionLabels = { סעיף: "סעיף", סעיפים: "סעיף" };

  function tanyaBookVolumes(it, volume) {
    const isIgeret = it.b === IGERET_HAKODESH;
    if (isIgeret) {
      // The edition joins two parts of the book. Keep an explicit Kuntres Acharon heading separate.
      const kuntres = /^(?:תניא\s*[-–—:]?\s*)?קונטרס אחרון(?=$|[\s:–—-])/.test(it.t) || volume.startsWith("קונטרס אחרון");
      if (kuntres) {
        const label = volume.replace(/^קונטרס אחרון\s*[-–—:]?\s*/, "");
        const units = numberedBookUnits(label, { ...chapterLabels, ...simanLabels });
        return units.length ? units.map(unit => `קונטרס אחרון — ${unit}`) : ["קונטרס אחרון"];
      }
      const named = IGERET_TITLE_UNIT.exec(volume);
      const number = named && bookUnitNumber(named[1]);
      if (number) return [`סימן ${bookNumberLabel(number)}`];
      return numberedBookUnits(volume, IGERET_SIGNS);
    }
    const units = numberedBookUnits(volume, chapterLabels);
    if (units.length) return units;
    // These titles explicitly name the chapter even where the source classified it with its introduction.
    if (it.b === "תניא — שער היחוד והאמונה") {
      const named = SHAAR_YICHUD_TITLE_UNIT.exec(it.t);
      const number = named && bookUnitNumber(named[1]);
      if (number) return [`פרק ${bookNumberLabel(number)}`];
    }
    if (volume === "הקדמת המלקט תניא הקדמת המלקט") return ["הקדמת המלקט"];
    return [];
  }

  function bookVolumesSingle(it) {
    const volume = printedBookVolume(it.b, it.v) || "כללי";
    let units = [];
    if (it.b.startsWith("תניא")) units = tanyaBookVolumes(it, volume);
    else if (it.b === HEMSHECH_AYEN_BEIS) units = numberedBookUnits(volume, simanLabels);
    else if (it.b === "ספר המאמרים מלוקט") {
      const sourceIndex = melukatVolumes.indexOf(volume);
      const labels = it.mas || [it.ma || it.sec || it.t];
      units = [...new Set(labels.flatMap(label => {
        const matchesVolume = (candidate, index) =>
          melukatContents[index].includes(melukatRecordingSection(it, candidate, label));
        if (sourceIndex >= 0 && matchesVolume(volume, sourceIndex)) return [volume];
        if (sourceIndex >= 0 && !it.y?.length) return [volume];
        const matches = melukatVolumes.filter(matchesVolume);
        return matches.length === 1 ? matches : sourceIndex >= 0 ? [volume] : [];
      }))];
    }
    if (!units.length && (it.b === HEMSHECH_SAMECH_VOV || it.b === HEMSHECH_AYEN_BEIS) && it.ma) {
      units = it.mas || [it.ma];
      if (it.b === HEMSHECH_SAMECH_VOV) {
        units = units.map(unit => unit.replace(/ - (תרס"[זח])$/, " ($1)"));
        units = units.flatMap(unit => {
          if (unit === 'כל השונה הלכות (תרס"ז)') return ["כל השונה הלכות"];
          if (unit === 'בסוכות תשבו - ביום השמיני (תרס"ז)') {
            return ['בסוכות תשבו (תרס"ז)', 'ביום השמיני עצרת (תרס"ז)'];
          }
          return [unit];
        });
      }
    }
    if (it.b === HEMSHECH_AYEN_BEIS && volume === 'ואלה שמות העת"ר - וידבר אלקים העת"ר') {
      if (it.t.includes("ואלה שמות")) units = ['ואלה שמות העת"ר'];
      else if (it.t.includes("וידבר אלקים")) units = ['וידבר אלקים העת"ר'];
    }
    if (!units.length) units = [volume];
    return units;
  }

  function itemMatchesBook(it, book) {
    return book === "all" || it.b === book || !!it.dups?.some(d => d.b === book);
  }

  function dupBookItemView(it, d) {
    const sameB = !d.b || d.b === it.b;
    return {
      ...it,
      ...d,
      b: d.b || it.b,
      v: d.v || (sameB ? it.v : ""),
      sec: d.sec || (sameB ? it.sec : ""),
      ma: d.ma || (sameB ? it.ma : undefined),
      mas: (sameB && !d.ma) ? it.mas : d.mas,
    };
  }

  function bookVolumes(it, forBook = it.b) {
    const isDefaultBook = !forBook || forBook === it.b;
    let units = isDefaultBook ? bookVolumeCache.get(it) : null;
    if (units) return units;
    const merged = isDefaultBook ? [...bookVolumesSingle(it)] : [];
    if (it.dups?.length) {
      for (const d of it.dups) {
        const dBook = d.b || it.b;
        if (dBook === (forBook || it.b) && (d.b || d.v || d.sec || d.ma)) {
          const dView = dupBookItemView(it, d);
          const lMap = rangeLabelsForBook(dBook);
          const rSpec = lMap && d.v ? parseUnitRangeSpec(printedBookVolume(dBook, d.v) || "", lMap) : null;
          const dUnits = rSpec && rSpec.last > rSpec.first
            ? extractExplicitTrackUnitNumbers(d, rSpec.first, rSpec.last).map(n => `${rSpec.kind} ${bookNumberLabel(n)}`)
            : bookVolumesSingle(dView);
          for (const u of dUnits) {
            if (u && u !== "כללי" && !merged.includes(u)) merged.push(u);
          }
        }
      }
    }
    if (isDefaultBook) bookVolumeCache.set(it, merged);
    return merged;
  }

  function bookSectionsSingle(it, volume) {
    if (volume === 'ספר השיחות תשנ"ב') {
      const section = seferHasichos5752Section(it);
      if (section) return [section];
    }
    if (it.b === "ספר המאמרים מלוקט" && volume !== it.v) {
      return (it.mas || [it.ma || it.sec || it.t]).map(label => melukatRecordingSection(it, volume, label));
    }
    const section = it.sec || it.t;
    let units = it.b === "קונטרסים" ? numberedBookUnits(section, sectionLabels) : [];
    if (!units.length) units = it.mas || [it.ma || section];
    if (it.b === "ליקוטי שיחות" && it.v === 'חלק י"ז' && /^Parshas Tazriah-Hachodesh\b/i.test(it.ot || it.t)) {
      units = ["תזריע — פרשת החודש"];
    }
    if (it.b === "ליקוטי שיחות" && it.v === "חלק ו" && /^YISRO 6 2\b/i.test(it.ot || it.t)) {
      units = ["יתרו — שיחה ב"];
    }
    if (it.b === "ספרי המאמרים וקונטרסים" && it.v === 'ספר המאמרים תש"ח' && it.sec === 'תשרי תש"ח') {
      if (/\[OLOH ELOKIM\]/i.test(it.ot || it.t)) units = ["עלה אלקים בתרועה"];
      if (/\[ZEH HAYOM\]/i.test(it.ot || it.t)) units = ["זה היום תחילת מעשיך"];
      if (/\[SHIR H-END KI CHELK\]/i.test(it.ot || it.t)) units = ["שיר המעלות ממעמקים", "כי חלק הוי׳ עמו"];
    }
    return units.map(label => it.b === "ספר המאמרים מלוקט"
      ? melukatRecordingSection(it, it.v, label) : printedSection(it.b, label, it.v));
  }

  function bookSections(it, volume = it.v, forBook = it.b) {
    const isDefaultBook = !forBook || forBook === it.b;
    let units = (isDefaultBook && volume === it.v) ? bookSectionCache.get(it) : null;
    if (units) return units;
    const out = isDefaultBook ? [...bookSectionsSingle(it, volume)] : [];
    if (it.dups?.length) {
      for (const d of it.dups) {
        const dBook = d.b || it.b;
        if (dBook === (forBook || it.b) && (d.b || d.v || d.sec || d.ma)) {
          const dView = dupBookItemView(it, d);
          const dv = dView.v;
          if (dv === volume || printedBookVolume(dBook, dv) === volume || (!isDefaultBook && bookVolumesSingle(dView).includes(volume))) {
            const extra = bookSectionsSingle(dView, volume);
            for (const s of extra) {
              if (s && !out.includes(s)) out.push(s);
            }
          }
        }
      }
    }
    if (isDefaultBook && volume === it.v) bookSectionCache.set(it, out);
    return out;
  }

  function bookContentsSortKey(label) {
    if (label === "הקדמת המלקט") return "0_0001";
    const numbered = /^(פרק|סימן|סעיף) (\S+)$/.exec(label);
    const number = numbered && bookUnitNumber(numbered[2]);
    if (number) return "0_" + String(number + 10).padStart(5, "0");
    if (/^קונטרס אחרון/.test(label)) return "6_" + label;
    if (/^פרקים שונים$|^כמה פרקים$|^כל הפרקים/.test(label)) return "8_" + label;
    return drillSortKey(label).replace(/^0_(\d{4})$/, "0_0$1");
  }

  function bookSectionOrder(item) {
    if (item.mo != null) return item.mo;
    if (item.b !== "תורה אור" && item.b !== "לקוטי תורה") return undefined;
    const sectionParsha = item.sec.includes("›") ? item.sec.split("›", 1)[0].trim() : "";
    const titleParsha = /פרשת\s+(.+?)\s+ד["״]ה/.exec(item.t)?.[1] || "";
    const parsha = (sectionParsha || titleParsha).replace(/^אחרי$/, "אחרי מות").replace("כי תבא", "כי תבוא");
    const order = PARSHA_ORDER.indexOf(parsha);
    return order < 0 ? undefined : order;
  }

  function matchesBookContentsFilter(label, query) {
    if (!query.trim()) return true;
    const unit = /^(פרק|סימן|סעיף) (\S+)$/.exec(normSearchText(label));
    const requested = /^(?:(פרק|סימן|סעיף) )?(\S+)$/.exec(normSearchText(query));
    if (unit && requested && (!requested[1] || requested[1] === unit[1])) {
      const n = bookUnitNumber(requested[2]);
      if (n) return n === bookUnitNumber(unit[2]);
    }
    return normSearchText(label).includes(normSearchText(query));
  }

  function countLogicalLessons(items) {
    const keys = new Set();
    for (const x of items) keys.add(x.pk || x.id);
    return keys.size;
  }

  function groupTracksIntoLessons(tracks) {
    const byPk = new Map();
    for (const t of tracks) {
      if (!t.pk) continue;
      let arr = byPk.get(t.pk);
      if (!arr) { arr = []; byPk.set(t.pk, arr); }
      arr.push(t);
    }
    const units = [];
    const consumedPk = new Set();
    for (const t of tracks) {
      const pairArr = t.pk ? byPk.get(t.pk) : null;
      if (pairArr && pairArr.length === 2) {
        if (consumedPk.has(t.pk)) continue;
        consumedPk.add(t.pk);
        const p0 = pairArr[0], p1 = pairArr[1];
        const swap = p0.sd === "B" && p1.sd !== "B";
        const sorted = swap ? [p1, p0] : pairArr;
        units.push({
          type: "pair",
          pk: t.pk,
          sideA: sorted[0],
          sideB: sorted[1],
          tracks: sorted,
          title: sorted[0].pt || sorted[1].pt || sorted[0].t,
        });
      } else {
        units.push({ type: "single", item: t, tracks: [t], title: t.t });
      }
    }
    return units;
  }

  function groupBookUnits(items, getLabels, getOrder) {
    const map = new Map();
    for (const item of items) {
      for (const label of new Set(getLabels(item))) {
        if (!map.has(label)) map.set(label, { tracks: [], lessonKeys: new Set(), gids: new Set(), order: Infinity });
        const entry = map.get(label);
        entry.tracks.push(item);
        entry.lessonKeys.add(item.pk || item.id);
        entry.gids.add(item.gid || item.id);
        entry.order = Math.min(entry.order, getOrder(item) ?? Infinity);
      }
    }
    const labels = [...map.keys()].sort((a, b) =>
      map.get(a).order - map.get(b).order || EN_COLLATOR.compare(bookContentsSortKey(a), bookContentsSortKey(b)) || HE_COLLATOR.compare(a, b));
    return { map, labels };
  }

  // Persistent User Data
  function loadJSON(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k) || "null") ?? fallback; } catch { return fallback; }
  }
  function saveJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  }

  // App State
  const state = {
    view: "browse",
    theme: loadJSON(LS_KEYS.theme, window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    bookmarks: new Set(loadJSON(LS_KEYS.bookmarks, [])),
    history: loadJSON(LS_KEYS.history, []),
    progress: loadJSON(LS_KEYS.progress, {}),
    submittedArchives: loadJSON(LS_KEYS.submittedArchives, []),
    submittedFeedback: loadJSON(LS_KEYS.submittedFeedback, []),

    browse: {
      lang: "all",
      fmt: "all",
      cat: null,
      r: null,
      b: null,
      tanyaMode: "perek", // "perek" | "cycle"
      bookMode: "toc",    // "toc" | "vol" | "maamar"
      ts: null,
      sgid: null,
      ma: null,
      v: null,
      sec: null,
      stageFilter: "",
      seriesSort: "default",
      includeParshaBooks: false,
    },

    filters: {
      q: "",
      lang: "all",
      format: "all",
      cat: "all",
      rebbe: "all",
      book: "all",
      toc: false,
      vol: "all",
      sec: "all",
      yearMode: "decades",
      decade: "all",
      year: "all",
      shiurYear: "all",
      loc: "all",
      parsha: "all",
      source: "all",
      sort: "default",
      showDuplicates: false,
    },

    catalogMode: "series", // "series" | "flat"
    expandedSeries: new Set(),
    expandedDetails: new Set(),
    expandedDups: new Set(),
    pdfLang: "all",
    page: 1,
    pageSize: 28,
    filtered: ITEMS,
    groupedSeries: [],
    directPrintedMatches: [],

    queue: [],
    queueIndex: -1,
    queueSeriesName: "",
    currentTrackId: null,
    activeModalShiurId: null,
    urlShiurId: null,
    speeds: [0.85, 1, 1.15, 1.25, 1.5, 1.75, 2],
    speedIdx: (() => {
      const savedVal = Number(loadJSON(LS_KEYS.speedVal, 0));
      const allSpeeds = [0.85, 1, 1.15, 1.25, 1.5, 1.75, 2];
      if (savedVal > 0 && allSpeeds.includes(savedVal)) return allSpeeds.indexOf(savedVal);
      const oldLegacySpeeds = [1, 1.25, 1.5, 1.75, 2];
      const legacyIdx = Number(loadJSON(LS_KEYS.speed, 0)) || 0;
      const targetVal = oldLegacySpeeds[Math.min(4, Math.max(0, legacyIdx))] || 1;
      return allSpeeds.indexOf(targetVal);
    })(),
    audioBoost: !!loadJSON(LS_KEYS.audioBoost, false),
    sleepMode: 0, // 0=off | -1=end-of-track | >0 timestamp ms when to pause
  };

  // DOM Cache
  const $ = (id) => document.getElementById(id);
  const el = {
    headerSubStats: $("headerSubStats"),
    brandHomeBtn: $("brandHomeBtn"),
    searchInput: $("globalSearchInput"),
    clearSearchBtn: $("clearSearchBtn"),
    themeToggleBtn: $("themeToggleBtn"),
    mainNav: $("mainNav"),
    mobileMoreNavBtn: $("mobileMoreNavBtn"),
    navTabs: document.querySelectorAll(".nav-tab[data-view]"),
    navTotalCount: $("navTotalCount"),
    navPdfCount: $("navPdfCount"),
    navSavedCount: $("navSavedCount"),
    resumeBanner: $("resumeBanner"),

    views: {
      browse: $("viewBrowse"),
      catalog: $("viewCatalog"),
      seforim: $("viewSeforim"),
      saved: $("viewSaved"),
      portals: $("viewPortals"),
      submitArchive: $("viewSubmitArchive"),
      feedback: $("viewFeedback"),
    },

    // Browse Wizard
    browseTopbar: $("browseTopbar"),
    browseFiltersToggleBtn: $("browseFiltersToggleBtn"),
    browseFiltersSummary: $("browseFiltersSummary"),
    browseLangPills: $("browseLangPills"),
    browseFmtPills: $("browseFmtPills"),
    browseAdvancedRow: $("browseAdvancedRow"),
    browseOpenInCatalogBtn: $("browseOpenInCatalogBtn"),
    browseHeroDock: $("browseHeroDock"),
    browseStepHeader: $("browseStepHeader"),
    breadcrumbBar: $("breadcrumbBar"),
    browseBreadcrumbs: $("browseBreadcrumbs"),
    browseBackBtn: $("browseBackBtn"),
    browseStepKicker: $("browseStepKicker"),
    browseStepTitle: $("browseStepTitle"),
    browseStepSub: $("browseStepSub"),
    browseStepTools: $("browseStepTools"),
    seriesDirSortWrap: $("seriesDirSortWrap"),
    seriesDirSortSelect: $("seriesDirSortSelect"),
    stageFilterInput: $("stageFilterInput"),
    browseStageContent: $("browseStageContent"),

    // Catalog
    filtersSidebar: $("filtersSidebar"),
    mobileFilterToggleBtn: $("mobileFilterToggleBtn"),
    closeMobileFilterBtn: $("closeMobileFilterBtn"),
    mobileDrawerDoneBtn: $("mobileDrawerDoneBtn"),
    clearAllFiltersBtn: $("clearAllFiltersBtn"),
    mobileResultsCount: $("mobileResultsCount"),
    filterLangList: $("filterLangList"),
    filterFormatList: $("filterFormatList"),
    filterCatList: $("filterCatList"),
    filterRebbeGroup: $("filterRebbeGroup"),
    filterRebbeList: $("filterRebbeList"),
    filterBookList: $("filterBookList"),
    filterVolGroup: $("filterVolGroup"),
    filterVolTitle: $("filterVolTitle"),
    filterVolList: $("filterVolList"),
    filterSecGroup: $("filterSecGroup"),
    filterSecTitle: $("filterSecTitle"),
    filterSecList: $("filterSecList"),
    filterYearList: $("filterYearList"),
    filterShiurYearList: $("filterShiurYearList"),
    filterLocList: $("filterLocList"),
    filterParshaList: $("filterParshaList"),
    filterSourceList: $("filterSourceList"),
    showDuplicatesCheck: $("showDuplicatesCheck"),
    activeChipsBar: $("activeChipsBar"),
    catalogLoadingBar: $("catalogLoadingBar"),
    catalogLoadingText: $("catalogLoadingText"),
    catalogDirectMatches: $("catalogDirectMatches"),
    resultsSummary: $("resultsSummary"),
    sortSelect: $("sortSelect"),
    resultsList: $("resultsList"),
    emptyState: $("emptyState"),
    emptyResetBtn: $("emptyResetBtn"),
    paginationBar: $("paginationBar"),

    // PDF / Saved
    seforimPdfGrid: $("seforimPdfGrid"),
    pdfLangFilterPills: $("pdfLangFilterPills"),
    bookmarksList: $("bookmarksList"),
    historyList: $("historyList"),
    clearHistoryBtn: $("clearHistoryBtn"),

    // Player
    audioPlayerBar: $("audioPlayerBar"),
    nativeAudio: $("nativeAudio"),
    playerSeferBadge: $("playerSeferBadge"),
    playerTitle: $("playerTitle"),
    playerSub: $("playerSub"),
    playerPlayPauseBtn: $("playerPlayPauseBtn"),
    playerPrevBtn: $("playerPrevBtn"),
    playerNextBtn: $("playerNextBtn"),
    playerBack30Btn: $("playerBack30Btn"),
    playerFwd30Btn: $("playerFwd30Btn"),
    playerSeek: $("playerSeek"),
    playerProgressFill: $("playerProgressFill"),
    playerCurrentTime: $("playerCurrentTime"),
    playerDuration: $("playerDuration"),
    playerSpeedBtn: $("playerSpeedBtn"),
    playerBoostBtn: $("playerBoostBtn"),
    playerSleepBtn: $("playerSleepBtn"),
    playerOptionsMenu: $("playerOptionsMenu"),
    playerAutoNext: $("playerAutoNext"),
    playerDownloadLink: $("playerDownloadLink"),
    playerCloseBtn: $("playerCloseBtn"),

    // Modal
    mediaModal: $("mediaModal"),
    playerSourceLink: $("playerSourceLink"),
    playerErrorBanner: $("playerErrorBanner"),
    playerErrorMsg: $("playerErrorMsg"),
    playerErrorSourceLink: $("playerErrorSourceLink"),
    playerErrorDownloadLink: $("playerErrorDownloadLink"),
    modalPills: $("modalPills"),
    modalTitle: $("modalTitle"),
    modalShareBtn: $("modalShareBtn"),
    modalExternalBtn: $("modalExternalBtn"),
    closeModalBtn: $("closeModalBtn"),
    modalBody: $("modalBody"),
    modalSeriesPlaylist: $("modalSeriesPlaylist"),
    modalFooter: $("modalFooter"),
    appToast: $("appToast"),
  };

  let _toastTimer = null;
  function showToast(msg, ms = 2300) {
    if (!el.appToast) return;
    el.appToast.textContent = msg;
    el.appToast.classList.remove("hidden");
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => el.appToast?.classList.add("hidden"), ms);
  }

  const IS_FILE_PROTOCOL = window.location.protocol === "file:";

  function buildShareUrl(paramStr) {
    const clean = (paramStr || "").replace(/^[?#]+/, "");
    const base = window.location.href.split("#")[0].split("?")[0];
    if (!clean) return base;
    if (IS_FILE_PROTOCOL) return `${base}#${clean}`;
    if (window.location.protocol === "https:" && new URLSearchParams(clean).has("shiur")) {
      return `${window.location.origin}/share?${clean}`;
    }
    return `${base}?${clean}`;
  }

  async function shareLink({ title, text, hash }) {
    const url = buildShareUrl(hash);
    if (navigator.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
      try {
        await navigator.share({ title: title || "אוצר שיעורי ר' יואל", text: text || "", url });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("✓ הקישור הועתק לשיתוף");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); showToast("✓ הקישור הועתק לשיתוף"); } catch {}
      document.body.removeChild(ta);
    }
  }

  function escHtml(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function formatTime(secs) {
    if (!secs || !isFinite(secs) || secs <= 0) return "00:00";
    const s = Math.floor(secs);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(sec).padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }
  function getFormatBadges(it) {
    const out = [];
    for (const fmt of it.f || []) {
      if (fmt === "video") out.push(`<span class="badge badge-vid">וידאו</span>`);
      else if (fmt === "pdf") out.push(`<span class="badge badge-pdf">PDF / כתב</span>`);
      else if (fmt === "audio") out.push(`<span class="badge">שמע</span>`);
    }
    return out.join("");
  }
  function matchesLang(it, lang) {
    if (lang === "all") return true;
    const ls = it?.l || [];
    if (lang === "__unknown__") return ls.length === 0 && it?.cat !== "ניגונים";
    return ls.includes(lang);
  }
  // A melody is a "nigun", never a "shiur"
  function lessonWords(cat, txt) {
    return cat === "ניגונים"
      ? txt.replace(/סדרות ושיעורים/g, "קבוצות").replace(/סדרות שיעורים/g, "קבוצות ניגונים").replace(/סדרת שיעורים/g, "קבוצת ניגונים").replace(/שיעורים/g, "ניגונים").replace(/שיעור/g, "ניגון")
      : txt;
  }

  function getLangText(it) {
    const ls = it?.l || [];
    if (it?.cat === "ניגונים") return "";
    if (!ls.length) return "לא ידוע";
    return ls.map((c) => LANG_META[c]?.label || c).filter(Boolean).join(" / ");
  }

  function getLangBadges(it) {
    const ls = it?.l || [];
    if (it?.cat === "ניגונים") return "";
    if (!ls.length) return `<span class="badge badge-unknown">שפה לא ידועה</span>`;
    return ls.map((c) => {
      const m = LANG_META[c] || { label: c, cls: "" };
      return `<span class="badge ${m.cls}">${escHtml(m.label)}</span>`;
    }).join("");
  }
  const _failedAudioIds = new Set();

  const CAN_PROXY_HTTP = window.location.protocol === "https:" || window.location.protocol === "http:";
  const PROXY_STREAM_BASE = (window.location.origin === "https://otzar-reb-yoel.vercel.app" ||
    window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
    ? "/api/stream"
    : "https://otzar-reb-yoel.vercel.app/api/stream";

  function getDriveIdAndRk(it) {
    const srcStr = `${it?.dr || ""}&${it?.dl || ""}`;
    const fidM = /\/file\/d\/([^/?]+)/.exec(srcStr) || /[?&]id=([^&]+)/.exec(srcStr);
    if (!fidM) return null;
    const rkM = /resourcekey=([^&]+)/.exec(srcStr);
    return { id: fidM[1], rk: rkM ? rkM[1] : "" };
  }

  function isLegacyWma(it) {
    return /WMA/i.test(it?.sub || "") || /\.wma(?:$|\?)/i.test(it?.dl || it?.au || "");
  }

  let _audioCtx = null;
  let _audioSourceAttached = false;
  let _boostHighPass = null;
  let _boostPresence = null;
  let _boostGain = null;

  function validateMediaUrl(raw, kind = "audio") {
    if (!raw || typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "#") return "";
    if (trimmed.startsWith("/api/stream?") || trimmed.startsWith(PROXY_STREAM_BASE + "?")) return trimmed;
    if (!/^https?:\/\//i.test(trimmed)) return "";
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return "";
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    // Browsers block mixed-content http:// audio inside https:// pages
    if (kind === "audio" && window.location.protocol === "https:" && parsed.protocol === "http:") return "";
    // Zero local media hosting: never resolve a media/download URL to the archive's own origin
    if (window.location.origin && window.location.origin !== "null" && parsed.origin === window.location.origin) {
      return "";
    }
    if (kind === "audio" && /\.(html?|php|aspx?)(\?|$)/i.test(parsed.pathname)) return "";
    return parsed.href;
  }

  function getValidatedAudioUrl(it, opts = {}) {
    if (!it || isLegacyWma(it)) return "";
    if (!opts.ignoreFailed && _failedAudioIds.has(it.id)) return "";
    if (it.au) {
      const validAu = validateMediaUrl(it.au, "audio");
      if (!validAu) return "";
      if ((state.audioBoost || _audioSourceAttached) && CAN_PROXY_HTTP) {
        return `${PROXY_STREAM_BASE}?url=${encodeURIComponent(validAu)}`;
      }
      return validAu;
    }
    if (it.dr && CAN_PROXY_HTTP) {
      const drv = getDriveIdAndRk(it);
      if (drv) {
        return `${PROXY_STREAM_BASE}?dr=${encodeURIComponent(drv.id)}${drv.rk ? `&rk=${encodeURIComponent(drv.rk)}` : ""}`;
      }
    }
    return "";
  }

  function getDirectDownloadUrl(it) {
    if (!it) return "";
    const validAu = it.au ? validateMediaUrl(it.au, "audio") : "";
    if (validAu) return validAu;
    const validDl = validateMediaUrl(it.dl, "download");
    if (validDl) return validDl;
    const drv = it.dr || it.pd || "";
    if (drv.includes("drive.google.com/file/d/")) {
      const m = drv.match(/\/file\/d\/([^/?]+)(?:\/preview\?resourcekey=([^&]+))?/);
      if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}${m[2] ? `&resourcekey=${m[2]}` : ""}`;
    }
    if (it.vi && !it.vi.startsWith("yt:")) {
      const validVi = validateMediaUrl(it.vi, "video");
      if (validVi) return validVi;
    }
    return validateMediaUrl(it.pd, "pdf");
  }

  function getSourceUrl(it) {
    if (!it) return "";
    const page = validateMediaUrl(it.pg, "page");
    const teacherIndex = it.src === "otzer" && page.includes("/%D7%9E%D7%92%D7%99%D7%93%D7%A9%D7%99%D7%A2%D7%95%D7%A8/");
    const audio = teacherIndex ? validateMediaUrl(it.au, "audio") : "";
    return audio || page || getDirectDownloadUrl(it) || validateMediaUrl(SOURCES[it.src]?.url, "page");
  }

  function getSourceLinkLabel(item, url) {
    return validateMediaUrl(item.au, "audio") === url ? "פתח שמע במקור" : "פתח בדף המקור";
  }

  function getPlayableAudioUrl(it) {
    return getValidatedAudioUrl(it);
  }

  function getPlayableVideoUrl(it) {
    if (!it?.vi || it.vi.startsWith("yt:")) return it?.vi || "";
    if (it.vi.startsWith("http://") && CAN_PROXY_HTTP) {
      return `${PROXY_STREAM_BASE}?url=${encodeURIComponent(it.vi)}`;
    }
    return it.vi;
  }

  function formatCatalogHeadline(it) {
    const raw = (it?.t || "").trim();
    if (!raw || /[\u0590-\u05FF]/.test(raw)) return raw;
    const parts = [];
    if (it.ma && /[\u0590-\u05FF]/.test(it.ma)) parts.push(it.ma);
    else if (it.sec && /[\u0590-\u05FF]/.test(it.sec) && it.sec !== it.v) parts.push(it.sec);
    if (it.p && /[\u0590-\u05FF]/.test(it.p) && !parts.some((p) => p.includes(it.p))) parts.push(it.p);
    if (it.v && /[\u0590-\u05FF]/.test(it.v) && !parts.some((p) => p.includes(it.v))) parts.push(it.v);
    if (it.b && /[\u0590-\u05FF]/.test(it.b) && !parts.some((p) => p.includes(it.b))) parts.unshift(it.b);
    const side = it.sd === "A" ? " (צד א')" : (it.sd === "B" ? " (צד ב')" : "");
    return parts.length ? `${parts.slice(0, 3).join(" · ")}${side}` : raw;
  }

  function ensureAudioBoostGraph(url) {
    if (!CAN_PROXY_HTTP || !el.nativeAudio) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const isProxiedOrLocal = url && (url.startsWith("/") || url.startsWith(PROXY_STREAM_BASE));
    if (state.audioBoost && isProxiedOrLocal && !_audioSourceAttached) {
      try {
        _audioCtx = new AC();
        const srcNode = _audioCtx.createMediaElementSource(el.nativeAudio);
        _boostHighPass = _audioCtx.createBiquadFilter();
        _boostHighPass.type = "highpass";
        _boostHighPass.frequency.value = 130;
        _boostPresence = _audioCtx.createBiquadFilter();
        _boostPresence.type = "peaking";
        _boostPresence.frequency.value = 2200;
        _boostPresence.Q.value = 1.0;
        _boostPresence.gain.value = 4.5;
        const comp = _audioCtx.createDynamicsCompressor();
        comp.threshold.value = -24;
        comp.ratio.value = 3.5;
        _boostGain = _audioCtx.createGain();
        _boostGain.gain.value = 1.7;
        srcNode.connect(_boostHighPass);
        _boostHighPass.connect(_boostPresence);
        _boostPresence.connect(comp);
        comp.connect(_boostGain);
        _boostGain.connect(_audioCtx.destination);
        _audioSourceAttached = true;
      } catch {}
    }
    if (_audioCtx && _audioCtx.state === "suspended" && state.audioBoost) {
      _audioCtx.resume().catch(() => {});
    }
    if (_audioSourceAttached && _boostHighPass && _boostPresence && _boostGain) {
      _boostHighPass.frequency.value = state.audioBoost ? 130 : 10;
      _boostPresence.gain.value = state.audioBoost ? 4.5 : 0;
      _boostGain.gain.value = state.audioBoost ? 1.7 : 1.0;
    }
  }

  function syncPlayerEnhancementUI() {
    if (el.playerBoostBtn) {
      el.playerBoostBtn.classList.toggle("active", !!state.audioBoost);
      el.playerBoostBtn.setAttribute("aria-pressed", String(!!state.audioBoost));
      el.playerBoostBtn.textContent = state.audioBoost ? "שמע צלול והגברה ✓" : "שמע צלול והגברה";
    }
    if (el.playerSleepBtn) {
      let lbl = "טיימר: כבוי";
      if (state.sleepMode === -1) lbl = "טיימר: סוף השיעור";
      else if (state.sleepMode > Date.now()) {
        const remSecs = Math.max(1, Math.ceil((state.sleepMode - Date.now()) / 1000));
        lbl = `טיימר: ${formatTime(remSecs)}`;
      } else if (state.sleepMode > 0) {
        state.sleepMode = 0;
      }
      el.playerSleepBtn.textContent = lbl;
      el.playerSleepBtn.classList.toggle("active", state.sleepMode !== 0);
      el.playerSleepBtn.setAttribute("aria-pressed", String(state.sleepMode !== 0));
    }
    if (el.playerOptionsMenu) {
      el.playerOptionsMenu.classList.toggle("has-active", !!state.audioBoost || state.sleepMode !== 0);
    }
  }
  function showAudioError(it, customMsg = "") {
    if (!it || !el.playerErrorBanner) return;
    _failedAudioIds.add(it.id);
    const srcName = SOURCES[it.src]?.name || it.src || "המקור";
    const srcUrl = getSourceUrl(it);
    const rawDlUrl = getDirectDownloadUrl(it);
    const failedAuUrl = validateMediaUrl(it.au, "audio");
    // Only offer Download when there is a distinct validated media link (not the failed audio URL or page URL)
    const safeDlUrl = rawDlUrl && rawDlUrl !== srcUrl && rawDlUrl !== failedAuUrl ? rawDlUrl : "";
    el.playerErrorMsg.textContent = customMsg || `הדפדפן לא הצליח לטעון את השמע ישירות מ-${srcName}. אפשר לפתוח את ההקלטה במקור.`;
    if (el.playerErrorSourceLink) {
      el.playerErrorSourceLink.href = srcUrl || "#";
      el.playerErrorSourceLink.textContent = `${getSourceLinkLabel(it, srcUrl)} ↗`;
      el.playerErrorSourceLink.classList.toggle("hidden", !srcUrl);
    }
    if (el.playerErrorDownloadLink) {
      el.playerErrorDownloadLink.href = safeDlUrl || "#";
      el.playerErrorDownloadLink.classList.toggle("hidden", !safeDlUrl);
    }
    if (el.playerDownloadLink) {
      el.playerDownloadLink.href = safeDlUrl || "#";
      el.playerDownloadLink.classList.toggle("hidden", !safeDlUrl);
    }
    el.playerErrorBanner.classList.remove("hidden");
  }
  function buildTracksSeriesGroups(items, scope = "") {
    const map = new Map();
    for (const it of items) {
      const gid = it.gid || it.id;
      if (!map.has(gid)) map.set(gid, []);
      map.get(gid).push(it);
    }
    const groups = [];
    map.forEach((tracks, gid) => {
      tracks.sort((a, b) => (a.ord || 0) - (b.ord || 0) || HE_COLLATOR.compare(a.t, b.t));
      groups.push({ gid: scope ? `${scope}:${gid}` : gid, origGid: gid, first: tracks[0], tracks, scoped: !!scope });
    });
    return groups;
  }

  // =========================================================================
  // Theme & View Navigation
  // =========================================================================
  function applyTheme(theme, remember = false) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    if (remember) saveJSON(LS_KEYS.theme, theme);
    const sun = el.themeToggleBtn.querySelector(".theme-icon-sun");
    const moon = el.themeToggleBtn.querySelector(".theme-icon-moon");
    const lbl = el.themeToggleBtn.querySelector(".theme-label");
    if (theme === "dark") {
      sun.classList.add("hidden");
      moon.classList.remove("hidden");
      lbl.textContent = "מצב יום";
    } else {
      sun.classList.remove("hidden");
      moon.classList.add("hidden");
      lbl.textContent = "מצב לילה";
    }
    el.themeToggleBtn.setAttribute("aria-label", lbl.textContent);
    el.themeToggleBtn.title = lbl.textContent;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute("content", theme === "dark" ? "#152520" : "#f9faf6");
  }

  function scrollToRelevantContent(targetEl) {
    if (window.scrollY <= 12) return;
    const node = targetEl || document.querySelector(".main-content");
    if (!node) return;
    const stickyHeader = document.getElementById("siteHeader");
    const isSticky = stickyHeader && getComputedStyle(stickyHeader).position === "sticky";
    const headerOffset = isSticky ? stickyHeader.getBoundingClientRect().height + 10 : 8;
    const targetY = Math.max(0, window.scrollY + node.getBoundingClientRect().top - headerOffset);
    if (window.scrollY > targetY + 12) {
      window.scrollTo({ top: targetY, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }

  let _suppressUrlSync = false;
  function buildStateParams() {
    const p = new URLSearchParams();
    if (state.view && state.view !== "browse") {
      p.set("view", state.view);
      if (state.view === "catalog") {
        const f = state.filters;
        if (f.q) p.set("q", f.q);
        if (f.lang !== "all") p.set("lang", f.lang);
        if (f.format !== "all") p.set("fmt", f.format);
        if (f.cat !== "all") p.set("cat", f.cat);
        if (f.rebbe !== "all") p.set("r", f.rebbe);
        if (f.book !== "all") p.set("b", f.book);
        if (f.toc) p.set("bm", "toc");
        if (f.vol !== "all") p.set("v", f.vol);
        if (f.sec !== "all") p.set("sec", f.sec);
        if (f.yearMode !== "decades") p.set("ym", f.yearMode);
        if (f.decade !== "all") p.set("dec", f.decade);
        if (f.year !== "all") p.set("yr", f.year);
        if (f.shiurYear !== "all") p.set("sy", f.shiurYear);
        if (f.loc !== "all") p.set("loc", f.loc);
        if (f.parsha !== "all") p.set("p", f.parsha);
        if (f.source !== "all") p.set("src", f.source);
        if (f.sort !== "default") p.set("sort", f.sort);
        if (f.showDuplicates) p.set("dups", "1");
        if (state.catalogMode !== "series") p.set("mode", state.catalogMode);
        if (state.page > 1) p.set("page", String(state.page));
      } else if (state.view === "seforim" && state.pdfLang !== "all") {
        p.set("pdflang", state.pdfLang);
      }
    } else {
      const br = state.browse;
      if (!state.urlShiurId && br.cat === "ספרים" && br.b === "ספר המאמרים מלוקט" && br.sgid === "gd_basi_legani_5727_he" && br.lang === "all" && br.fmt === "all") {
        return "go=basi5727";
      }
      if (br.lang !== "all") p.set("lang", br.lang);
      if (br.fmt !== "all") p.set("fmt", br.fmt);
      if (br.cat) p.set("cat", br.cat);
      if (br.r) p.set("r", br.r);
      if (br.b) p.set("b", br.b);
      if (br.tanyaMode === "cycle") p.set("tm", "cycle");
      if (br.bookMode === "maamar" || (br.cat === "ספרים" && (br.bookMode === "vol" || br.v || br.sec))) p.set("bm", br.bookMode);
      if (br.ts) p.set("ts", br.ts);
      if (br.sgid) p.set("sgid", br.sgid);
      if (br.ma) p.set("ma", br.ma);
      if (br.v) p.set("v", br.v);
      if (br.sec) p.set("sec", br.sec);
      if ((br.bookMode === "vol" || br.tanyaMode === "cycle") && br.seriesSort && br.seriesSort !== "default") p.set("ss", br.seriesSort);
      if (br.includeParshaBooks) p.set("cp", "1");
    }
    if (state.urlShiurId) p.set("shiur", state.urlShiurId);
    return p.toString();
  }

  const SHORT_PATH_GO_KEYS = { "/basi5727": "basi5727" };
  const CANONICAL_ORIGIN = "https://otzar-reb-yoel.vercel.app";
  const SUPPORTS_SHORT_PATHS = window.location.origin === CANONICAL_ORIGIN;
  const QUICK_JUMP_TARGETS = {
    tanya: { cat: "ספרים", r: 'כ"ק אדמו"ר הזקן', b: "תניא — לקוטי אמרים", tanyaMode: "perek" },
    samechvov: { cat: "ספרים", r: 'כ"ק אדמו"ר הרש"ב', b: HEMSHECH_SAMECH_VOV, tanyaMode: "perek" },
    ayenbeis: { cat: "ספרים", r: 'כ"ק אדמו"ר הרש"ב', b: HEMSHECH_AYEN_BEIS, tanyaMode: "perek" },
    sichos: { cat: "ספרים", r: 'כ"ק אדמו"ר', b: "ליקוטי שיחות", tanyaMode: "perek" },
    chazaros: { cat: "חזרות על התוועדויות הרבי", r: null, b: "חזרות על התוועדויות הרבי", tanyaMode: "perek" },
    basi5727: {
      cat: "ספרים",
      r: 'כ"ק אדמו"ר',
      b: "ספר המאמרים מלוקט",
      tanyaMode: "perek",
      bookMode: "vol",
      v: "לפי מועדי השנה",
      sec: 'באתי לגני - תשכ"ז',
      sgid: "gd_basi_legani_5727_he",
      lang: "all",
      fmt: "all",
    },
  };

  const SITE_TITLE = "אוצר שיעורי ר׳ יואל";
  const HOME_TITLE = `${SITE_TITLE} | שיעורי חסידות של הגה"ח רבי יואל כהן ע"ה`;
  const VIEW_TITLES = { catalog: "חיפוש באוצר", saved: "הלימוד שלי", portals: "מאגרים נוספים", submitArchive: "הצעת מאגר שיעורים", feedback: "משוב ותיקונים" };
  // Runs after the history entry is written, so each entry keeps its own title
  function updateDocumentMeta() {
    clearTimeout(updateDocumentMeta.timer);
    updateDocumentMeta.timer = setTimeout(() => {
      let name = VIEW_TITLES[state.view] || "";
      if (state.view === "catalog" && state.filters.q) name = `חיפוש: ${state.filters.q}`;
      if (state.view === "browse") {
        name = [...el.browseBreadcrumbs.querySelectorAll(".crumb-btn")].slice(1).map((b) => b.textContent).reverse().slice(0, 2).join(" — ");
      }
      document.title = name ? `${name} | ${SITE_TITLE}` : HOME_TITLE;
      const params = new URLSearchParams(state.view === "catalog" ? "view=catalog" : buildStateParams());
      ["shiur", "lang", "fmt", "ss"].forEach((k) => params.delete(k));
      const link = document.querySelector('link[rel="canonical"]');
      if (link) link.href = params.has("go") ? `${CANONICAL_ORIGIN}/${params.get("go")}` : `${CANONICAL_ORIGIN}/${params.size ? `?${params}` : ""}`;
    }, 0);
  }

  function syncUrlState(push = true) {
    updateDocumentMeta();
    if (_suppressUrlSync) return;
    const qs = buildStateParams();
    if (IS_FILE_PROTOCOL) {
      const nextUrl = qs ? `#${qs}` : window.location.pathname;
      const curHash = window.location.hash.replace(/^#/, "");
      if (curHash === qs) return;
      try {
        if (push) history.pushState(null, "", nextUrl);
        else history.replaceState(null, "", nextUrl);
      } catch {
        if (qs) window.location.hash = qs;
      }
    } else {
      const basePath = SHORT_PATH_GO_KEYS[window.location.pathname] ? "/" : window.location.pathname;
      const nextUrl = (SUPPORTS_SHORT_PATHS && qs === "go=basi5727")
        ? "/basi5727"
        : (qs ? `${basePath}?${qs}` : basePath);
      const curUrl = `${window.location.pathname}${window.location.search}`;
      if (curUrl === nextUrl && !window.location.hash) return;
      try {
        if (push) history.pushState(null, "", nextUrl);
        else history.replaceState(null, "", nextUrl);
      } catch {}
    }
  }

  function parseLocationParams() {
    const p = new URLSearchParams();
    const rawH = window.location.hash.replace(/^#/, "");
    if (rawH) {
      new URLSearchParams(rawH).forEach((v, k) => p.set(k, v));
    }
    if (window.location.search && window.location.search.length > 1) {
      new URLSearchParams(window.location.search).forEach((v, k) => p.set(k, v));
    }
    return p;
  }

  let _routeToken = 0;
  async function applyStateFromLocation() {
    const myRoute = ++_routeToken;
    const p = parseLocationParams();
    const goKey = p.get("go") || SHORT_PATH_GO_KEYS[window.location.pathname] || null;
    const goCfg = goKey && QUICK_JUMP_TARGETS[goKey] ? QUICK_JUMP_TARGETS[goKey] : null;
    const shiurId = p.get("shiur");
    const hasExplicitBrowseCtx = Boolean(goCfg) || p.has("cat") || p.has("r") || p.has("b") || p.has("v") || p.has("sec") || p.get("view") === "catalog";

    if (!shiurId && el.mediaModal && !el.mediaModal.classList.contains("hidden")) {
      closeMediaModal(true);
    }

    let resolvedItem = null;
    if (shiurId) {
      let loadFailed = false;
      try { await ensureItemsByIds([shiurId]); } catch { loadFailed = true; }
      if (myRoute !== _routeToken) return;
      resolvedItem = ITEMS_BY_ID.get(shiurId) || null;
      if (!resolvedItem) {
        showToast(loadFailed
          ? "השיעור לא נטען. בדקו את החיבור לאינטרנט ורעננו את הדף."
          : "השיעור שבקישור אינו נמצא באוצר. אפשר לחפש אותו לפי שם.", 8000);
      }
    }

    _suppressUrlSync = true;
    try {
      const bookParam = p.get("b");
      const oldVolume = p.get("v");
      let rawBookParam = bookParam;
      if (bookParam === "ספר השיחות ורשימות") {
        rawBookParam = resolvedItem?.b || (oldVolume === "רשימות"
          ? "רשימות"
          : (oldVolume ? "ספר השיחות" : null));
      }
      if (bookParam === "קונטרסים" && (oldVolume === 'ספר השיחות תשנ"ב' || /^קונטרס (?:בית רבינו|הלכות)/.test(oldVolume || ""))) {
        rawBookParam = "ספר השיחות";
      }
      const reqBook = rawBookParam === 'המשך תרס"ו (ס"ו)'
        ? HEMSHECH_SAMECH_VOV
        : (rawBookParam === 'המשך תער"ב (ע"ב)' ? HEMSHECH_AYEN_BEIS : rawBookParam);
      const rawCatParam = p.get("cat");
      const reqCat = rawCatParam === "חזרות והתוועדויות"
        ? (reqBook === "התוועדויות חסידים וזיכרונות" ? "התוועדויות חסידים וזיכרונות" : "חזרות על התוועדויות הרבי")
        : rawCatParam;
      const view = p.get("view") || "browse";
      if (resolvedItem && !hasExplicitBrowseCtx) {
        Object.assign(state.browse, {
          lang: "all", fmt: "all",
          cat: resolvedItem.cat || null, r: resolvedItem.r || null, b: resolvedItem.b || null,
          tanyaMode: "perek", bookMode: "vol", ts: null, sgid: null, ma: null,
          v: resolvedItem.v || null, sec: resolvedItem.sec || null, stageFilter: "", includeParshaBooks: false,
        });
        syncBrowseFilterPills();
        switchView("browse");
      } else if (view === "browse" && goCfg) {
        Object.assign(state.browse, {
          lang: goCfg.lang || "all",
          fmt: goCfg.fmt || "all",
          cat: goCfg.cat,
          r: goCfg.r,
          b: goCfg.b,
          tanyaMode: goCfg.tanyaMode || "perek",
          bookMode: goCfg.bookMode || "toc",
          ts: null,
          sgid: goCfg.sgid || null,
          ma: null,
          v: goCfg.v || null,
          sec: goCfg.sec || null,
          stageFilter: "",
          seriesSort: "default",
          includeParshaBooks: false,
        });
        syncBrowseFilterPills();
        switchView("browse");
      } else if (view === "browse") {
        Object.assign(state.browse, {
          lang: p.get("lang") || "all",
          fmt: p.get("fmt") || "all",
          cat: reqCat || null,
          r: p.get("r") || null,
          b: reqBook || null,
          tanyaMode: p.get("tm") || "perek",
          bookMode: p.get("bm") || (p.has("v") || p.has("sec") || p.has("sgid") ? "vol" : "toc"),
          ts: p.get("ts") || null,
          sgid: p.get("sgid") || null,
          ma: p.get("ma") || null,
          v: printedBookVolume(reqBook, p.get("v")) || null,
          sec: p.get("sec") || null,
          stageFilter: "",
          seriesSort: ["default", "dur_desc", "dur_asc", "lessons_desc", "lessons_asc", "year_desc", "year_asc", "title_asc"].includes(p.get("ss")) ? p.get("ss") : "default",
          includeParshaBooks: p.get("cp") === "1",
        });
        syncBrowseFilterPills();
        switchView("browse");
      } else if (el.views[view]) {
        if (view === "catalog") {
          Object.assign(state.filters, {
            q: p.get("q") || "",
            lang: p.get("lang") || "all",
            format: p.get("fmt") || "all",
            cat: reqCat || "all",
            rebbe: p.get("r") || "all",
            book: reqBook || "all",
            toc: reqCat === "ספרים" && p.has("b") && p.get("bm") === "toc",
            vol: p.get("v") || "all",
            sec: p.get("sec") || "all",
            yearMode: p.get("ym") || "decades",
            decade: p.get("dec") || "all",
            year: p.get("yr") || "all",
            shiurYear: p.get("sy") || "all",
            loc: p.get("loc") || "all",
            parsha: p.get("p") || "all",
            source: p.get("src") || "all",
            sort: p.get("sort") || "default",
            showDuplicates: p.get("dups") === "1",
          });
          if (el.showDuplicatesCheck) el.showDuplicatesCheck.checked = state.filters.showDuplicates;
          state.catalogMode = p.get("mode") === "flat" ? "flat" : "series";
          state.page = Math.max(1, Number(p.get("page") || 1) || 1);
          el.searchInput.value = state.filters.q;
          el.clearSearchBtn.classList.toggle("hidden", !state.filters.q);
          el.sortSelect.value = state.filters.sort;
          el.filtersSidebar.querySelectorAll(".ym-btn").forEach((b) => {
            const active = b.dataset.ym === state.filters.yearMode;
            b.classList.toggle("active", active);
            b.setAttribute("aria-pressed", String(active));
          });
          document.querySelectorAll(".vm-btn").forEach((b) => {
            const active = b.dataset.mode === state.catalogMode;
            b.classList.toggle("active", active);
            b.setAttribute("aria-pressed", String(active));
          });
          applyCatalogFilters(false, true);
        } else if (view === "seforim") {
          view = "browse";
        }
        switchView(view);
      }

      if (resolvedItem) {
        if (getValidatedAudioUrl(resolvedItem)) {
          const seconds = /^\d+$/.test(p.get("t") || "") ? Number(p.get("t")) : null;
          startSeriesPlayback(resolvedItem.gid, resolvedItem.id, { fromUrl: true, startAt: seconds });
        }
        else if (resolvedItem.dr) openMediaModal(resolvedItem, "drive", resolvedItem.gid, { fromUrl: true });
        else if (resolvedItem.vi) openMediaModal(resolvedItem, "video", resolvedItem.gid, { fromUrl: true });
        else if (resolvedItem.pd) openMediaModal(resolvedItem, "pdf", resolvedItem.gid, { fromUrl: true });
        else if (resolvedItem.au) startSeriesPlayback(resolvedItem.gid, resolvedItem.id, { fromUrl: true });
      }
    } finally {
      _suppressUrlSync = false;
      document.documentElement.classList.remove("boot-deep");
    }
    if (!IS_FILE_PROTOCOL && window.location.hash && !window.location.search) {
      syncUrlState(false);
    }
  }

  function syncBrowseFilterPills() {
    el.browseLangPills.querySelectorAll(".mini-pill").forEach((b) => {
      const active = b.dataset.blang === state.browse.lang;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    el.browseFmtPills.querySelectorAll(".mini-pill").forEach((b) => {
      const active = b.dataset.bfmt === state.browse.fmt;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    const { lang, fmt } = state.browse;
    const isFiltered = lang !== "all" || fmt !== "all";
    const parts = [];
    if (lang !== "all") parts.push(LANG_META[lang]?.label || lang);
    if (fmt !== "all") parts.push(FMT_META[fmt]?.label || fmt);
    if (el.browseFiltersSummary) {
      el.browseFiltersSummary.textContent = isFiltered ? `מסננים: ${parts.join(" · ")}` : "מסננים";
    }
    el.browseTopbar?.classList.toggle("has-active", isFiltered);
  }

  function placeSearch() {
    const atHome = state.view === "browse" && !state.browse.cat;
    const form = $("archiveSearch");
    const slot = $(atHome ? "homeSearchSlot" : "headerSearchSlot");
    if (form.parentElement !== slot) {
      const focused = document.activeElement === el.searchInput;
      slot.append(form);
      if (focused) el.searchInput.focus({ preventScroll: true });
    }
    document.body.classList.toggle("at-home", atHome);
  }

  function switchView(viewName) {
    if (!el.views[viewName]) viewName = "browse";
    state.view = viewName;
    placeSearch();
    el.mobileFilterToggleBtn.setAttribute("aria-expanded", "false");
    el.filtersSidebar.classList.remove("open");
    el.filtersSidebar.removeAttribute("role");
    el.filtersSidebar.removeAttribute("aria-modal");
    el.browseTopbar.classList.remove("open");
    el.browseFiltersToggleBtn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("lock-scroll");
    Object.entries(el.views).forEach(([k, sec]) => {
      sec?.classList.toggle("hidden", k !== viewName);
      sec?.classList.toggle("active", k === viewName);
    });
    el.navTabs.forEach((tab) => {
      const active = tab.dataset.view === viewName;
      tab.classList.toggle("active", active);
      if (active) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
    el.mainNav?.classList.remove("more-open");
    el.mobileMoreNavBtn?.setAttribute("aria-expanded", "false");
    el.mobileMoreNavBtn?.classList.toggle("active", ["portals", "submitArchive", "feedback"].includes(viewName));
    if (viewName === "browse") {
      renderBrowse();
      if (!state.browse.cat) renderResumeBanner();
    }
    if (viewName === "catalog") {
      applyCatalogFilters(false, true);
      startCatalogChunksStream();
    }
    if (viewName === "seforim") renderSeforimPdfView();
    if (viewName === "saved") renderSavedView();
    if (viewName === "submitArchive") renderSubmitArchiveView();
    if (viewName === "feedback") renderFeedbackView();
    syncUrlState(true);
    scrollToRelevantContent(el.views[viewName]);
  }

  // =========================================================================
  // VIEW 1: Clean 6-Step Chassidus-App Guided Browser
  // =========================================================================
  function getBrowsePool() {
    const { lang, fmt } = state.browse;
    return ITEMS.filter((it) => {
      if (it.dupOf) return false;
      if (!matchesLang(it, lang)) return false;
      if (fmt !== "all" && !(it.f || []).includes(fmt)) return false;
      return true;
    });
  }

  function renderBrowseBreadcrumbs() {
    const br = state.browse;
    const crumbs = [{ label: "ראשי", level: "root" }];
    if (br.cat) crumbs.push({ label: br.cat, level: "cat" });
    const singleBook = getAutoSingleBookForBrowse(br);
    if (br.r && br.cat !== "ספרים" && (!singleBook || br.b !== singleBook)) crumbs.push({ label: br.r, level: "rebbe" });
    if (br.b) {
      if (br.cat === "ספרים" || !singleBook || br.b !== singleBook) {
        const bookCrumbLabel = br.cat !== "ספרים" && singleBook && br.b === singleBook && br.r ? br.r : br.b;
        crumbs.push({ label: bookCrumbLabel, level: "book" });
      }
    }
    if (br.b && br.b.startsWith("תניא") && br.tanyaMode === "cycle" && br.ts) {
      const tsTracks = ITEMS.filter((x) => !x.dupOf && x.cat === br.cat && (!br.r || x.r === br.r) && itemMatchesBook(x, br.b) && (x.ts || x.ser || "כללי") === br.ts);
      const tsInfo = tsTracks.length ? computeSeriesDirectoryInfo(tsTracks, br.b, br.ts) : null;
      crumbs.push({ label: tsInfo?.title || br.ts, level: "ts" });
    } else if (br.sgid) {
      if (hasOwnSeriesView(br)) crumbs.push({ label: br.v, level: "vol" });
      const sgTracks = (GROUPS_MAP.get(br.sgid) || ITEMS.filter((x) => !x.dupOf && (x.gid || x.id) === br.sgid)).filter((x) => !x.dupOf);
      const sgInfo = sgTracks.length ? computeSeriesDirectoryInfo(sgTracks, br.b || sgTracks[0]?.b || "", br.sgid) : null;
      crumbs.push({ label: (sgInfo?.title !== "סדרת שיעורים" && sgInfo?.title) || br.sec || "סדרת שיעורים", level: "sgid" });
    } else if (br.b && !br.b.startsWith("תניא") && br.bookMode === "maamar" && br.ma) {
      crumbs.push({ label: br.ma, level: "ma" });
    } else {
      if (br.v) crumbs.push({ label: br.v, level: "vol" });
      if (br.sec) crumbs.push({ label: br.sec, level: "sec" });
    }

    el.browseBreadcrumbs.innerHTML = crumbs.map((c, idx) => {
      const isLast = idx === crumbs.length - 1;
      const sep = idx > 0 ? `<span class="crumb-sep" aria-hidden="true">›</span>` : "";
      return `${sep}<button type="button" class="crumb-btn ${isLast ? "current" : ""}" data-crumb="${c.level}" ${isLast ? "disabled aria-current=\"page\"" : ""}>${escHtml(c.label)}</button>`;
    }).join("");
    updateDocumentMeta();

    const hasDepth = !!(br.cat || br.r || br.b || br.ts || br.sgid || br.ma || br.v || br.sec);
    el.breadcrumbBar?.classList.toggle("hidden", !hasDepth);
    el.browseBackBtn.classList.toggle("hidden", !hasDepth);
    if (el.browseAdvancedRow) {
      el.browseAdvancedRow.classList.toggle("hidden", !br.cat);
    } else {
      el.browseOpenInCatalogBtn.classList.toggle("hidden", !br.cat);
    }
  }

  // A hemshech that is one folder of a larger book, yet has its own "by series" view
  const SERIES_VIEW_VOLUMES = new Set(['המשך תרנ"ט', 'המשך חג השבועות תרס"ה']);
  function hasOwnSeriesView(br) {
    return br.cat === "ספרים" && SERIES_VIEW_VOLUMES.has(br.v);
  }

  function goBrowseBack() {
    const br = state.browse;
    br.stageFilter = "";
    if (br.sec) { br.sec = null; }
    else if (br.sgid) { br.sgid = null; }
    else if (br.ma) { br.ma = null; }
    else if (br.v) {
      if (hasOwnSeriesView(br)) br.bookMode = "toc";
      br.v = null;
    }
    else if (br.ts) { br.ts = null; }
    else if (br.b) {
      const autoBook = getAutoSingleBookForBrowse(br) || getAutoSingleBookForBrowse({ ...br, lang: "all", fmt: "all" });
      const wasSingleBook = autoBook === br.b;
      br.b = null; br.ma = null; br.sgid = null; br.bookMode = "toc"; br.seriesSort = "default"; br.includeParshaBooks = false;
      if (br.cat === "ספרים") {
        br.r = null;
      } else if (wasSingleBook) {
        br.cat = null;
      }
    }
    else if (br.r) { br.r = null; }
    else if (br.cat) { br.cat = null; }
    renderBrowse();
    syncUrlState(true);
  }

  function jumpBrowseCrumb(level) {
    const br = state.browse;
    br.stageFilter = "";
    if (level === "root") {
      br.cat = br.r = br.b = br.ts = br.sgid = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.seriesSort = "default";
      br.includeParshaBooks = false;
    } else if (level === "cat") {
      br.r = br.b = br.ts = br.sgid = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.seriesSort = "default";
      br.includeParshaBooks = false;
    } else if (level === "rebbe") {
      br.b = br.ts = br.sgid = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.seriesSort = "default";
      br.includeParshaBooks = false;
    } else if (level === "book") {
      br.ts = br.sgid = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.tanyaMode = "perek";
      br.seriesSort = "default";
      br.includeParshaBooks = false;
    } else if (level === "ts" || level === "sgid" || level === "vol" || level === "ma") {
      br.sec = null;
      if (level === "vol") br.sgid = null;
    }
    renderBrowse();
    syncUrlState(true);
  }

  let showUnavailableBookUnits = false;

  function renderStepGrid(cards, opts = {}) {
    if (!cards.length) {
      el.browseStageContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📭</div>
          <h2>אין שיעורים התואמים את סינון השפה/מדיה במדור זה</h2>
          <p>לחץ על "הצג בכל השפות" או "איפוס סינון" כדי לראות את כל השיעורים.</p>
          <button type="button" class="btn-primary" id="browseResetFiltersBtn">הצג בכל השפות</button>
        </div>`;
      return;
    }
    const home = !state.browse.cat;
    const unavailable = opts.contents ? cards.filter(card => card.disabled).length : 0;
    const mismatchCount = opts.contents
      ? cards.filter(card => card.disabled && card.unavailableReason === "mismatch").length
      : 0;
    const unavailableLabel = () => `${showUnavailableBookUnits ? "הסתר" : "הצג"} פריטים ללא שיעורים (${unavailable})`;
    const languageOnly = state.browse.lang !== "all" && state.browse.fmt === "all";
    const resetMismatchAction = languageOnly ? "reset-browse-lang" : "reset-browse-filters";
    const resetMismatchLabel = languageOnly
      ? `הצג בכל השפות (+${mismatchCount})`
      : `איפוס מסננים (+${mismatchCount})`;
    const availabilityBar = (unavailable || mismatchCount)
      ? `<div class="contents-availability-bar">
          ${unavailable ? `<button type="button" class="mini-pill contents-availability" aria-controls="bookContentsGrid" aria-expanded="${showUnavailableBookUnits}">${unavailableLabel()}</button>` : ""}
          ${mismatchCount ? `<button type="button" class="mini-pill contents-reset-filter-btn" id="tocShowAllLangsBtn" data-action="${resetMismatchAction}">${escHtml(resetMismatchLabel)}</button>` : ""}
        </div>`
      : "";
    const renderBookBtnHtml = (bl) => `
      <button type="button"
              class="rebbe-book-btn ${bl.action === "jump-chazaros" ? "is-chazaros" : ""}"
              data-step-action="${bl.action}"
              ${bl.rebbe ? `data-step-rebbe="${escHtml(bl.rebbe)}"` : ""}
              data-step-val="${escHtml(bl.val)}"
              title="${escHtml(`${bl.cnt.toLocaleString("he-IL")} ${bl.action === "jump-chazaros" ? "הקלטות" : "שיעורים"}`)}">
        <span class="rebbe-book-name">${escHtml(bl.label)}</span>
        <span class="rebbe-book-meta">
          <span class="rebbe-book-cnt">${bl.cnt.toLocaleString("he-IL")}</span>
          <span class="rebbe-book-arrow" aria-hidden="true">←</span>
        </span>
      </button>`;
    const renderBookLinksHtml = (entries, ariaLabel) => `
      <div class="rebbe-book-links" role="group" aria-label="${escHtml(ariaLabel)}">
        ${entries.map((entry) => entry.isGroup ? `
          <div class="rebbe-book-group" role="group" aria-label="${escHtml(entry.title)}">
            <div class="rebbe-book-group-head">
              <span class="rebbe-book-group-title">${escHtml(entry.title)}</span>
              <span class="rebbe-book-group-meta">${escHtml(`${entry.items.length} חלקים · ${entry.cnt.toLocaleString("he-IL")} שיעורים`)}</span>
            </div>
            <div class="rebbe-book-group-items">
              ${entry.items.map(renderBookBtnHtml).join("")}
            </div>
          </div>
        ` : renderBookBtnHtml(entry)).join("")}
      </div>`;
    if (opts.bookList) {
      el.browseStageContent.innerHTML = `<div class="rebbe-stage3-list">${renderBookLinksHtml(cards, opts.ariaLabel || "ספרים")}</div>`;
      return;
    }
    const renderRebbeCard = (c) => `
      <div class="step-card rebbe-card">
        <div class="rebbe-card-head">
          <span class="step-card-body">
            <span class="step-card-title">${escHtml(c.title)}</span>
            <span class="step-card-count">${escHtml(c.badge || "")}${c.foot ? `${c.badge ? " · " : ""}<span class="step-card-foot"><span>${escHtml(c.foot)}</span></span>` : ""}</span>
          </span>
        </div>
        ${c.bookLinks?.length ? renderBookLinksHtml(c.bookLinks, `ספרי ${c.title}`) : ""}
      </div>`;
    const renderCardBtn = (c) => {
      if (opts.rebbe) return renderRebbeCard(c);
      return `
      <button type="button" class="step-card ${c.rangeOnly ? "is-range-only" : ""} ${c.unavailableReason === "mismatch" ? "is-mismatch-card" : ""}" data-step-action="${c.action}" data-step-val="${escHtml(c.val)}"${c.disabled ? " disabled" : ""}>
        <span class="step-card-body">
          ${c.printedNumber ? `<span class="contents-numbered-title"><span class="contents-number">${escHtml(c.printedNumber)}.</span><span class="step-card-title">${escHtml(c.title)}</span></span>` : `<span class="step-card-title">${escHtml(c.title)}</span>`}
          ${c.sub ? `<span class="step-card-sub">${escHtml(c.sub)}</span>` : ""}
          ${c.desc ? `<span class="step-card-desc">${escHtml(c.desc)}</span>` : ""}
          <span class="step-card-count">${escHtml(c.badge || "")}${!home && c.foot ? `${c.badge ? " · " : ""}<span class="step-card-foot"><span>${escHtml(c.foot)}</span></span>` : ""}</span>
        </span>
        ${c.disabled
          ? `<span class="contents-unavailable-label ${c.unavailableReason === "mismatch" ? "is-mismatch" : ""}">${escHtml(c.unavailableLabel || "אין שיעור מקושר")}</span>`
          : '<span class="step-card-arrow" aria-hidden="true">←</span>'}
      </button>`;
    };
    el.browseStageContent.innerHTML = `${availabilityBar}<div ${opts.contents ? 'id="bookContentsGrid"' : ""} class="step-grid ${home ? "category-index" : ""} ${opts.rebbe ? "rebbe-grid" : ""} ${opts.compact ? "compact-grid" : ""} ${opts.contents ? "contents-grid" : ""} ${unavailable && !showUnavailableBookUnits ? "hide-unavailable" : ""}">${cards.map((c, i) => `
      ${c.supplementary && !cards[i - 1]?.supplementary ? '<h2 class="contents-supplement">הקלטות נוספות בארכיון</h2>' : ""}
      ${c.disabled && c.unavailableReason === "mismatch"
        ? `<div class="contents-card-wrap is-mismatch">${renderCardBtn(c)}<button type="button" class="contents-mismatch-reset" data-action="${resetMismatchAction}">${languageOnly ? "הצג בכל השפות" : "איפוס מסננים"}</button></div>`
        : renderCardBtn(c)}`).join("")}</div>`;
    const availabilityButton = el.browseStageContent.querySelector(".contents-availability");
    availabilityButton?.addEventListener("click", () => {
      showUnavailableBookUnits = !showUnavailableBookUnits;
      availabilityButton.setAttribute("aria-expanded", String(showUnavailableBookUnits));
      availabilityButton.textContent = unavailableLabel();
      el.browseStageContent.querySelector("#bookContentsGrid")?.classList.toggle("hide-unavailable", !showUnavailableBookUnits);
    });
  }

  function sumRollupStats(predFn, lang, fmt) {
    const key = `${lang}|${fmt}`;
    let cnt = 0;
    let ser = 0;
    for (let i = 0; i < STAGE_ROLLUPS.length; i++) {
      const row = STAGE_ROLLUPS[i];
      if (!predFn(row)) continue;
      const st = row.stats && row.stats[key];
      if (st) {
        cnt += st[0];
        ser += st[1];
      }
    }
    return [cnt, ser];
  }

  function getRebbeBooksSummary(rb, lang = "all", fmt = "all", catPool = null) {
    const orderedBooks = BOOKS_BY_REBBE[rb] || [];
    const bookStats = new Map();
    let chzCnt = 0;
    if (STAGE_ROLLUPS.length > 0 && !catPool) {
      const key = `${lang}|${fmt}`;
      for (let i = 0; i < STAGE_ROLLUPS.length; i++) {
        const row = STAGE_ROLLUPS[i];
        if (row.cat !== "ספרים" || row.r !== rb) continue;
        const st = row.stats && row.stats[key];
        if (!st) continue;
        const prev = bookStats.get(row.b) || [0, 0];
        bookStats.set(row.b, [prev[0] + st[0], prev[1] + st[1]]);
      }
      if (rb === 'כ"ק אדמו"ר') {
        [chzCnt] = sumRollupStats((row) => row.b === 'חזרות על התוועדויות הרבי', lang, fmt);
      }
    } else {
      const pool = catPool || getBrowsePool().filter((x) => x.cat === "ספרים");
      const rbPool = pool.filter((x) => x.r === rb);
      const byBook = new Map();
      rbPool.forEach((x) => {
        if (!byBook.has(x.b)) byBook.set(x.b, []);
        byBook.get(x.b).push(x);
      });
      byBook.forEach((sub, bk) => {
        bookStats.set(bk, [countLogicalLessons(sub), new Set(sub.map((x) => x.gid)).size]);
      });
      if (rb === 'כ"ק אדמו"ר') {
        chzCnt = countLogicalLessons(getBrowsePool().filter((x) => x.b === 'חזרות על התוועדויות הרבי'));
      }
    }
    const finalBooks = orderedBooks.filter((bk) => bookStats.has(bk));
    bookStats.forEach((_, bk) => { if (!finalBooks.includes(bk)) finalBooks.push(bk); });
    return { finalBooks, bookStats, chzCnt };
  }

  function getAutoSingleBookForBrowse(br) {
    if (!br || !br.cat || br.cat === "ספרים") return null;
    if (STAGE_ROLLUPS.length > 0) {
      const books = new Set();
      const key = `${br.lang || "all"}|${br.fmt || "all"}`;
      for (let i = 0; i < STAGE_ROLLUPS.length; i++) {
        const row = STAGE_ROLLUPS[i];
        if (row.cat !== br.cat) continue;
        if (row.stats && row.stats[key]) books.add(row.b || "כללי");
      }
      return books.size === 1 ? [...books][0] : null;
    }
    const books = new Set(getBrowsePool().filter((x) => x.cat === br.cat).map((x) => x.b || "כללי"));
    return books.size === 1 ? [...books][0] : null;
  }

  let _stageFilterNeeded = false;
  let _seriesSortNeeded = false;
  let _browseLoadToken = 0;
  function renderBrowse() {
    placeSearch();
    const br = state.browse;
    // Skip redundant single-book step (e.g. חזרות / התוועדויות) directly to volumes/years
    if (!br.b && br.cat && br.cat !== "ספרים") {
      const singleBook = getAutoSingleBookForBrowse(br);
      if (singleBook) {
        br.b = singleBook;
        br.bookMode = "toc";
        br.tanyaMode = "perek";
      }
    }
    const atHome = !br.cat;
    el.browseHeroDock.classList.toggle("hidden", !atHome);
    el.browseStepHeader?.classList.toggle("hidden", atHome);
    el.browseTopbar?.classList.toggle("hidden", atHome);
    renderBrowseBreadcrumbs();
    el.browseStepTools.innerHTML = "";
    _stageFilterNeeded = false;
    _seriesSortNeeded = false;
    if (el.stageFilterInput.value !== br.stageFilter) el.stageFilterInput.value = br.stageFilter;
    if (el.seriesDirSortSelect && el.seriesDirSortSelect.value !== br.seriesSort) el.seriesDirSortSelect.value = br.seriesSort;

    // Stages 1-3 render instantaneously from tiny boot.js STAGE_ROLLUPS; Stage 4+ loads only that book's chunk!
    const missingChunks = getMissingBrowseChunks(br);
    if (missingChunks.length) {
      const myToken = ++_browseLoadToken;
      el.stageFilterInput.classList.add("hidden");
      el.seriesDirSortWrap?.classList.add("hidden");
      el.browseStepKicker.textContent = `טוען — ${br.b || br.cat || ""}`;
      el.browseStepTitle.textContent = br.b || br.cat || "טוען שיעורים...";
      el.browseStepSub.textContent = "טוען את שיעורי המדור...";
      // Keep the place of the view buttons that most books show once loaded
      if (br.cat === "ספרים") el.browseStepTools.innerHTML = '<span class="step-tools-hold" aria-hidden="true"></span>';
      el.browseStageContent.innerHTML = `
        <div class="chunk-loading-box" role="status">
          <div class="loading-spinner"></div>
          <div><strong>טוען את שיעורי ${escHtml(br.b || br.cat || "המדור")}...</strong></div>
        </div>`;
      Promise.all(missingChunks.map((cid) => loadChunk(cid)))
        .then(() => {
          if (myToken === _browseLoadToken && state.view === "browse") renderBrowse();
        })
        .catch(() => {
          if (myToken === _browseLoadToken) {
            el.browseStageContent.innerHTML = `<div class="empty-state"><h2>לא הצלחנו לטעון את השיעורים</h2><p>בדקו את החיבור לאינטרנט ונסו שוב.</p><button type="button" class="btn-primary" id="browseRetryBtn">נסה שוב</button></div>`;
            $("browseRetryBtn").addEventListener("click", renderBrowse);
          }
        });
      return;
    }

    const pool = getBrowsePool();
    try {
      renderBrowseStage(pool, br);
    } finally {
      el.stageFilterInput.classList.toggle("hidden", !_stageFilterNeeded);
      el.seriesDirSortWrap?.classList.toggle("hidden", !_seriesSortNeeded);
    }
  }

  function renderBrowseStage(pool, br) {
    const useRollup = STAGE_ROLLUPS.length > 0;


    // STAGE 1: Category Selection
    if (!br.cat) {
      el.browseStepKicker.textContent = "";
      el.browseStepTitle.textContent = "מדורי הלימוד";
      el.browseStepSub.textContent = "";

      const labels = {
        "ספרים": ["ספרי רבותינו נשיאינו", "תניא, מאמרים ושיחות לפי סדר הספר"],
        "פרשיות השבוע": ["פרשיות השבוע", "שיעורים ושיחות לפי חומש ופרשה"],
        "ענינא דיומא": ["מועדי השנה", "ענינא דיומא לפי חודשי השנה"],
        "חזרות על התוועדויות הרבי": ["חזרות על התוועדויות הרבי", "הקלטות חזרה אותנטיות מהתוועדויות הרבי לפי שנים"],
        "התוועדויות חסידים וזיכרונות": ["התוועדויות חסידים וזיכרונות", "התוועדויות ר׳ יואל, זיכרונות וכינוסי חסידים"],
        "סוגיות בחסידות": ["סוגיות בחסידות", "יסודות ומושגים בתורת החסידות"],
        "ניגונים": ["ניגוני חב״ד", "ניגונים שר׳ יואל ניגן ולימד"],
        "ספרים וכתבים (PDF)": ["ספרים וכתבים", "ספרי ר׳ יואל, חוברות ודפי מקורות"],
      };
      const cards = CAT_ORDER.map((cat) => {
        let count = 0;
        let seriesCnt = 0;
        if (useRollup) {
          [count, seriesCnt] = sumRollupStats((row) => row.cat === cat, br.lang, br.fmt);
        } else {
          const subset = pool.filter((x) => x.cat === cat);
          count = countLogicalLessons(subset);
          seriesCnt = new Set(subset.map((x) => x.gid)).size;
        }
        const info = CAT_INFO[cat] || {};
        return {
          action: "pick-cat",
          val: cat,
          icon: info.icon || "📚",
          badge: lessonWords(cat, `${count.toLocaleString("he-IL")} שיעורים`),
          title: labels[cat]?.[0] || info.title || cat,
          desc: labels[cat]?.[1] || info.desc || "",
          foot: `${seriesCnt.toLocaleString("he-IL")} סדרות ופריטים`,
        };
      }).filter((c) => !c.badge.startsWith("0 "));
      renderStepGrid(cards);
      return;
    }

    const catPool = pool.filter((x) => x.cat === br.cat || !!x.dups?.some((d) => d.cat === br.cat));

    const buildRebbeBookEntries = (rb, finalBooks, bookStats, chzCnt) => {
      const tanyaItems = [];
      const otherItems = [];
      finalBooks.forEach((bk) => {
        const [bkLessons] = bookStats.get(bk) || [0, 0];
        if (bk.startsWith("תניא")) {
          const partName = bk.startsWith("תניא — ") ? bk.slice("תניא — ".length) : bk;
          tanyaItems.push({ action: "pick-book", rebbe: rb, val: bk, label: partName, cnt: bkLessons });
        } else {
          otherItems.push({ action: "pick-book", rebbe: rb, val: bk, label: bk, cnt: bkLessons });
        }
      });
      const entries = [];
      if (tanyaItems.length > 0) {
        const tanyaCnt = tanyaItems.reduce((acc, it) => acc + it.cnt, 0);
        entries.push({ isGroup: true, title: "תניא", cnt: tanyaCnt, items: tanyaItems });
      }
      entries.push(...otherItems);
      if (rb === 'כ"ק אדמו"ר' && chzCnt > 0) {
        entries.push({ action: "jump-chazaros", rebbe: "", val: "chazaros", label: "חזרות על התוועדויות הרבי", cnt: chzCnt });
      }
      const logicalBookCount = (tanyaItems.length > 0 ? 1 : 0) + otherItems.length;
      return { entries, logicalBookCount };
    };

    // STAGE 2 in ספרים: Pick Book directly under each Rebbe card (no intermediate Rebbe page)
    if (br.cat === "ספרים" && !br.b) {
      br.r = null;
      el.browseStepKicker.textContent = "";
      el.browseStepTitle.textContent = "ספרי רבותינו נשיאינו";
      el.browseStepSub.textContent = "בחר ספר לעבור לחלקים / פרקים ולסדרות השיעורים";

      const cards = REBBE_ORDER.map((rb) => {
        let count = 0;
        if (useRollup) {
          [count] = sumRollupStats((row) => row.cat === "ספרים" && row.r === rb, br.lang, br.fmt);
        } else {
          count = countLogicalLessons(catPool.filter((x) => x.r === rb));
        }
        const info = REBBE_INFO[rb] || {};
        const { finalBooks, bookStats, chzCnt } = getRebbeBooksSummary(rb, br.lang, br.fmt, useRollup ? null : catPool);
        const { entries, logicalBookCount } = buildRebbeBookEntries(rb, finalBooks, bookStats, chzCnt);
        return {
          val: rb,
          icon: "👑",
          badge: `${count.toLocaleString("he-IL")} שיעורים`,
          title: info.title || rb,
          sub: "",
          desc: "",
          foot: logicalBookCount === 1 ? "ספר 1" : `${logicalBookCount} ספרים`,
          bookLinks: entries,
        };
      }).filter((c) => !c.badge.startsWith("0 "));
      renderStepGrid(cards, { rebbe: true });
      return;
    }

    // STAGE 3 (Sub-domain inside non-ספרים categories)
    if (!br.b) {
      // Non-ספרים Category -> Step 2 (pick Chumash / Month / Chazaros vs Farbrengens / Topic Area / PDF group)
      el.browseStepKicker.textContent = "";
      el.browseStepTitle.textContent = br.cat;
      el.browseStepSub.textContent = CAT_INFO[br.cat]?.desc || "";

      const counts = new Map();
      const serCounts = new Map();
      if (useRollup) {
        for (const row of STAGE_ROLLUPS) {
          if (row.cat !== br.cat) continue;
          const st = row.stats && row.stats[`${br.lang}|${br.fmt}`];
          if (!st) continue;
          const bk = row.b || "כללי";
          counts.set(bk, (counts.get(bk) || 0) + st[0]);
          serCounts.set(bk, (serCounts.get(bk) || 0) + st[1]);
        }
      } else {
        const lessonSets = new Map();
        const serSets = new Map();
        catPool.forEach((x) => {
          const bk = x.b || "כללי";
          if (!lessonSets.has(bk)) lessonSets.set(bk, new Set());
          lessonSets.get(bk).add(x.pk || x.id);
          if (!serSets.has(bk)) serSets.set(bk, new Set());
          serSets.get(bk).add(x.gid);
        });
        lessonSets.forEach((s, bk) => counts.set(bk, s.size));
        serSets.forEach((s, bk) => serCounts.set(bk, s.size));
      }
      const sortedBs = sortValuesClean([...counts.keys()]);
      const cards = sortedBs.map((bk) => ({
        action: "pick-book",
        val: bk,
        icon: br.cat === "ניגונים" ? "🎵" : (br.cat === "פרשיות השבוע" ? "📖" : "📂"),
        badge: `${counts.get(bk).toLocaleString("he-IL")} פריטים`,
        title: bk,
        foot: lessonWords(br.cat, `${(serCounts.get(bk) || 0).toLocaleString("he-IL")} סדרות ושיעורים`),
      }));
      renderStepGrid(cards, { compact: sortedBs.length > 6 });
      return;
    }

    // Dedicated full-series page reached via "מתוך <סדרה>" origin link or Series Directory
    if (br.sgid) {
      const sgPool = pool.filter((x) => (x.gid || x.id) === br.sgid && (!hasOwnSeriesView(br) || x.v === br.v));
      const sgTracks = (sgPool.length ? sgPool : (GROUPS_MAP.get(br.sgid) || [])).filter((x) => !x.dupOf);
      if (sgTracks.length) {
        const info = computeSeriesDirectoryInfo(sgTracks, sgTracks[0].b || br.b || "", br.sgid);
        const f0 = info.orderedTracks[0];
        if (br.cat === "ספרים") renderBookModeTools(false, "", false);
        el.browseStepKicker.textContent = info.originLabel
          ? `${br.b || br.cat} · ${info.originLabel}`
          : `סדרת שיעורים — ${br.b || br.cat}`;
        el.browseStepTitle.textContent = info.title;
        el.browseStepSub.textContent = `${[info.langs, info.countTxt, info.durTxt].filter(Boolean).join(" · ")} — לחץ להאזנה רצופה`;
        renderSeriesList(el.browseStageContent, [{ gid: `sg_${br.sgid}`, origGid: br.sgid, first: f0, tracks: info.orderedTracks, customTitle: info.title }], { openAll: true, hidePath: true });
        return;
      }
      br.sgid = null;
    }

    // Active pool inside chosen book
    const bookPool = catPool.filter((x) => (!br.r || x.r === br.r || !!x.dups?.some((d) => d.b === br.b && (d.r || x.r) === br.r)) && itemMatchesBook(x, br.b));
    const hasMaamarMode = bookHasMultiMaamar(bookPool);

    // Special handling for Tanya dual mode (By Perek OR By Complete Series)
    const isTanya = br.b && br.b.startsWith("תניא");
    if (isTanya && (br.tanyaMode === "cycle" || br.bookMode !== "toc")) {
      renderBookModeTools(!br.ts && !br.v, "סנן לפי פרק או שם סדרה...", false);
      if (br.tanyaMode === "cycle") {
        if (!br.ts) {
          renderSeriesDirectoryBrowse(bookPool, br, true);
          return;
        }
        // Inside selected Tanya Series Cycle (br.ts) -> show all lessons grouped in chapter/part order!
        const tsPool = bookPool.filter((x) => (x.ts || x.ser || "כללי") === br.ts);
        const info = computeSeriesDirectoryInfo(tsPool, br.b, br.ts);
        el.browseStepKicker.textContent = info.originLabel
          ? `${br.b} · ${info.originLabel}`
          : `סדרה שלמה — ${br.b}`;
        el.browseStepTitle.textContent = info.title;
        el.browseStepSub.textContent = `${[info.langs, info.countTxt, info.durTxt].filter(Boolean).join(" · ")} — לחץ "נגן סדרה מההתחלה" להאזנה רצופה`;
        renderSeriesList(el.browseStageContent, [{ gid: `ts_${br.b}_${br.ts}`, first: info.orderedTracks[0] || tsPool[0], tracks: info.orderedTracks, customTitle: info.title }], { openAll: true, hidePath: true });
        return;
      }
      // Exact groups include recording ranges and source packages.
      if (!br.v) {
        el.browseStepKicker.textContent = br.r || "";
        el.browseStepTitle.textContent = br.b;
        el.browseStepSub.textContent = "בחר קבוצת הקלטות — הקבוצות מוצגות לפי שמותיהן בארכיון";

        const vMap = new Map();
        bookPool.forEach((x) => {
          const v = x.v || "כללי";
          if (!vMap.has(v)) vMap.set(v, { lessons: new Set(), gids: new Set() });
          vMap.get(v).lessons.add(x.pk || x.id);
          vMap.get(v).gids.add(x.gid);
        });
        const vols = sortValuesClean([...vMap.keys()]).filter((k) => !br.stageFilter || k.includes(br.stageFilter));
        const cards = vols.map((v) => ({
          action: "pick-vol",
          val: v,
          icon: "📑",
          badge: `${vMap.get(v).gids.size} סדרות`,
          title: v,
          foot: `${vMap.get(v).lessons.size} שיעורים`,
        }));
        renderStepGrid(cards, { compact: true });
        return;
      }
      // Show the exact recording group selected.
      const pPool = bookPool.filter((x) => (x.v || "כללי") === br.v);
      const groups = buildTracksSeriesGroups(pPool);
      const pLessonCnt = countLogicalLessons(pPool);
      el.browseStepKicker.textContent = `שיעורים לסדרה — ${br.b}`;
      el.browseStepTitle.textContent = br.v;
      el.browseStepSub.textContent = countText(groups.length, pLessonCnt, pPool.length);
      renderSeriesList(el.browseStageContent, groups, { openAll: true, hidePath: true, cleanCards: true });
      return;
    }

    // Maamar-based Browse Mode for Hemshachim & Books with Multi-Maamar Series (e.g. המשך ס"ו)
    if (br.cat === "ספרים" && br.bookMode === "toc") {
      renderBookContents(br, bookPool, hasMaamarMode);
      return;
    }
    if (hasMaamarMode && br.bookMode === "maamar") {
      if (!br.ma) {
        const maMap = new Map();
        bookPool.forEach((x) => {
          const ms = x.mas || [x.ma || x.v || "כללי"];
          ms.forEach((m) => {
            if (!maMap.has(m)) maMap.set(m, { lessons: new Set(), gids: new Set(), minOrd: 9999999 });
            const info = maMap.get(m);
            info.lessons.add(x.pk || x.id);
            info.gids.add(x.gid);
            if (typeof x.mo === "number" && x.mo < info.minOrd) info.minOrd = x.mo;
          });
        });
        const maKeys = [...maMap.keys()].sort((a, b) => {
          const oa = maMap.get(a).minOrd, ob = maMap.get(b).minOrd;
          if (oa !== ob) return oa - ob;
          const ka = drillSortKey(a), kb = drillSortKey(b);
          return ka !== kb ? EN_COLLATOR.compare(ka, kb) : HE_COLLATOR.compare(a, b);
        });
        renderBookModeTools(maKeys.length > 6, "סנן לפי שם מאמר (לדוג' באתי לגני, פדה בשלום, כי עמך)...", true);

        el.browseStepKicker.textContent = br.r || "";
        el.browseStepTitle.textContent = br.b;
        el.browseStepSub.textContent = `בחר מתוך ${maKeys.length} מאמרים — כל השיעורים על אותו מאמר מרוכזים יחד`;

        const filteredMas = maKeys.filter((m) => !br.stageFilter || normSearchText(m).includes(normSearchText(br.stageFilter)));
        const cards = filteredMas.map((m) => {
          const info = maMap.get(m);
          const lCnt = info.lessons.size;
          return {
            action: "pick-ma",
            val: m,
            icon: "📑",
            badge: `${info.gids.size} ${info.gids.size === 1 ? "סדרה" : "סדרות"}`,
            title: m,
            foot: `${lCnt.toLocaleString("he-IL")} ${lCnt === 1 ? "שיעור" : "שיעורים"}`,
          };
        });
        renderStepGrid(cards, { compact: filteredMas.length > 8 });
        return;
      }

      // Selected Maamar (`br.ma`): display every Series containing tracks for this Maamar cleanly numbered
      renderBookModeTools(false, "", true);
      const maPool = bookPool.filter((x) => (x.mas ? x.mas.includes(br.ma) : (x.ma || x.v || "כללי") === br.ma));
      const rawGroups = buildTracksSeriesGroups(maPool);
      const numberedGroups = rawGroups.map((g, i) => {
        const f = g.first;
        const baseSer = (f.ser && f.ser !== "היכל מנחם") ? f.ser : (SOURCES[f.src]?.name || "סדרה");
        const fromVol = f.v && f.v !== br.ma && !baseSer.includes(f.v) ? ` (מתוך: ${f.v})` : "";
        return {
          gid: `${g.gid}__ma__${br.ma}`,
          first: f,
          tracks: g.tracks,
          customTitle: rawGroups.length > 1
            ? `סדרה ${numToHebOrder(i + 1)}: ${baseSer}${fromVol}`
            : `${br.ma} — ${baseSer}${fromVol}`,
        };
      });

      const maLessonCnt = countLogicalLessons(maPool);
      el.browseStepKicker.textContent = `שיעורים לפי מאמר — ${br.b}`;
      el.browseStepTitle.textContent = br.ma;
      el.browseStepSub.textContent = countText(numberedGroups.length, maLessonCnt);
      renderSeriesList(el.browseStageContent, numberedGroups, { openAll: numberedGroups.length <= 12, hidePath: true, cleanCards: true });
      return;
    }

    if (br.cat === "ספרים" && !isTanya && br.bookMode === "vol" && !br.v && !br.sec && !br.sgid) {
      renderSeriesDirectoryBrowse(bookPool, br, false);
      return;
    }

    if (br.bookMode === "vol" && hasOwnSeriesView(br) && !br.sec) {
      renderSeriesDirectoryBrowse(bookPool.filter((x) => x.v === br.v), br, false);
      return;
    }

    // STAGE 4 (Non-Tanya): Pick חלק / ספר המאמרים / פרשה / מועד / שנה / נושא
    if (!br.v) {
      const vMap = new Map();
      bookPool.forEach((x) => {
        const v = x.v || "כללי";
        if (!vMap.has(v)) vMap.set(v, { lessons: new Set(), gids: new Set(), minVo: 9999999 });
        const vi = vMap.get(v);
        vi.lessons.add(x.pk || x.id);
        vi.gids.add(x.gid);
        if (typeof x.vo === "number" && x.vo < vi.minVo) vi.minVo = x.vo;
      });
      const vols = [...vMap.keys()].sort((a, b) => {
        const oa = vMap.get(a).minVo, ob = vMap.get(b).minVo;
        if (oa !== ob) return oa - ob;
        const ka = drillSortKey(a), kb = drillSortKey(b);
        return ka !== kb ? EN_COLLATOR.compare(ka, kb) : HE_COLLATOR.compare(a, b);
      });

      // Auto-advance if only 1 trivial volume exists (like ניגוני חב"ד or ממשנת רבינו)
      if (vols.length === 1) {
        br.v = vols[0];
      } else {
        const lbls = BOOK_INFO[br.b] || ["חלק / פרק", "שיחה / מאמר"];
        const isChazarosCat = br.cat === "חזרות על התוועדויות הרבי";
        const isFabrengenCat = br.cat === "התוועדויות חסידים וזיכרונות";
        el.browseStepKicker.textContent = (isChazarosCat || isFabrengenCat) ? "" : (br.r || br.cat);
        el.browseStepTitle.textContent = br.b;
        el.browseStepSub.textContent = isChazarosCat
          ? `בחר מתוך ${vols.length} שנים של חזרות על התוועדויות הרבי`
          : (isFabrengenCat ? `בחר מתוך ${vols.length} אוספים ונושאים` : `בחר מתוך ${vols.length} חלקים`);
        if (br.cat === "ספרים" || hasMaamarMode) renderBookModeTools(vols.length > 10, "סנן ברשימה זו...", hasMaamarMode);
        else if (vols.length > 10) attachStageFilterInput("סנן ברשימה זו...");

        const filteredVols = vols.filter((v) => !br.stageFilter || normSearchText(v).includes(normSearchText(br.stageFilter)));
        const cards = filteredVols.map((v) => ({
          action: "pick-vol",
          val: v,
          icon: "📑",
          badge: lessonWords(br.cat, `${vMap.get(v).lessons.size.toLocaleString("he-IL")} שיעורים`),
          title: v,
          foot: `${vMap.get(v).gids.size} סדרות`,
        }));
        renderStepGrid(cards, { compact: filteredVols.length > 8 });
        return;
      }
    }

    // Pool for selected Volume (`br.v`)
    let volPool = bookPool.filter((x) => (x.v || "כללי") === br.v);
    // Optional cross-book enrichment inside פרשיות השבוע / ענינא דיומא
    if ((br.cat === "פרשיות השבוע" || br.cat === "ענינא דיומא") && br.includeParshaBooks) {
      const extra = pool.filter((x) => x.cat !== br.cat && x.p === br.v);
      volPool = [...volPool, ...extra];
    }

    // An old link may name a section that has since been renamed: open its folder instead of an empty page
    if (br.sec && volPool.length && !volPool.some((x) => (x.sec || x.t) === br.sec)) br.sec = null;

    // STAGE 5: Check if there are multiple meaningful Maamarim / Sichos (`sec`) inside this `v`
    if (!br.sec) {
      const secMap = new Map();
      volPool.forEach((x) => {
        const s = x.sec || x.t;
        if (!secMap.has(s)) secMap.set(s, { lessons: new Set(), gids: new Set(), minMo: 9999999 });
        const si = secMap.get(s);
        si.lessons.add(x.pk || x.id);
        si.gids.add(x.gid);
        if (typeof x.mo === "number" && x.mo < si.minMo) si.minMo = x.mo;
      });
      const secs = [...secMap.keys()].sort((a, b) => {
        const oa = secMap.get(a).minMo, ob = secMap.get(b).minMo;
        if (oa !== ob) return oa - ob;
        const ka = drillSortKey(a), kb = drillSortKey(b);
        return ka !== kb ? EN_COLLATOR.compare(ka, kb) : HE_COLLATOR.compare(a, b);
      });

      // Skip Step 5 ONLY when sec === v OR when inside Chazaros / Nigunim / PDF singletons
      const isSingletonCollection =
        secs.length <= 1 ||
        br.cat === "חזרות על התוועדויות הרבי" ||
        br.cat === "התוועדויות חסידים וזיכרונות" ||
        br.cat === "ניגונים" ||
        br.cat === "ספרים וכתבים (PDF)";

      if (!isSingletonCollection) {
        const lbls = BOOK_INFO[br.b] || ["חלק", "שיחה / מאמר"];
        el.browseStepKicker.textContent = br.b;
        el.browseStepTitle.textContent = br.v;
        el.browseStepSub.textContent = `בחר מתוך ${secs.length} נושאים ומאמרים`;

        const tools = [];
        if (secs.length > 10) tools.push("filter");
        if ((br.cat === "פרשיות השבוע" || br.cat === "ענינא דיומא")) tools.push("cross");
        if (br.cat === "ספרים" || hasMaamarMode) renderBookModeTools(secs.length > 10, "סנן מאמרים / שיחות...", hasMaamarMode);
        else renderVolTools(tools);

        const filteredSecs = secs.filter((s) => !br.stageFilter || normSearchText(s).includes(normSearchText(br.stageFilter)));
        const cards = filteredSecs.map((s) => {
          const info = secMap.get(s);
          const lCnt = info.lessons.size;
          return {
            action: "pick-sec",
            val: s,
            icon: "📖",
            badge: `${info.gids.size} ${info.gids.size === 1 ? "סדרה" : "סדרות"}`,
            title: s,
            foot: lessonWords(br.cat, `${lCnt} ${lCnt === 1 ? "שיעור" : "שיעורים"}`),
          };
        });
        renderStepGrid(cards, { compact: filteredSecs.length > 8 });
        return;
      }
    }

    // STAGE 6: Final Leaf View — Grouped Sequential Series!
    const leafPool = br.sec ? volPool.filter((x) => (x.sec || x.t) === br.sec) : volPool;
    const seriesGroups = buildTracksSeriesGroups(leafPool);
    const leafTitle = br.sec || br.v;
    const leafLessons = countLogicalLessons(leafPool);

    if (br.cat === "ספרים" || hasMaamarMode) renderBookModeTools(false, "", hasMaamarMode);
    else if (br.cat === "פרשיות השבוע" || br.cat === "ענינא דיומא") renderVolTools(["cross"]);
    el.browseStepKicker.textContent = br.sec ? br.v : br.b;
    el.browseStepTitle.textContent = leafTitle;
    el.browseStepSub.textContent = lessonWords(br.cat, countText(seriesGroups.length, leafLessons, leafPool.length));

    const useCleanLeaf = br.cat !== "חזרות על התוועדויות הרבי"
      && br.cat !== "התוועדויות חסידים וזיכרונות"
      && br.cat !== "ניגונים"
      && br.cat !== "ספרים וכתבים (PDF)";
    renderSeriesList(el.browseStageContent, seriesGroups, { openAll: seriesGroups.length <= 12, hidePath: true, cleanCards: useCleanLeaf });
  }

  // Kehot, Hemshech Yom Tov Shel Rosh Hashanah 5666, 5777 printing, index pp. VII–IX.
  // Use the archive's established headings where they identify the same maamar.
  const samechVovContents = [
    'יו"ט של ר"ה', "זה היום", "שובה ישראל", "לולב וערבה", "ביום השמיני עצרת",
    "ויכולו השמים", "אלה תולדות נח", "ויאמר ה' לך לך", "כי ידעתיו", "ואברהם זקן",
    "ויתן לך", "ויצא", "וישלח יעקב", "נר חנוכה", "ויגש אליו", "יהודה אתה",
    "וילך איש מבית לוי", "כי כאשר השמים", "החודש הזה", "ויולך ה'", "זאת חוקת",
    "כי עמך מקור חיים", "אדם כי יקריב", "אדם כי יהיה בעור", "קדושים תהיו",
    "וספרתם", "כי תבואו וגו' ושבתה", "במדבר סיני", "ועשית חג שבועות",
    "השמים מספרים", "נשא את ראש", "וראיתם אותו", "ויקח קרח", "אז ישיר ישראל",
    "כי מראש אמנה", "תתן אמת ליעקב", "ומקנה רב", "אלה הדברים", "אחרי וגו' תלכו",
    "והיה כי תבוא", "כי המצוה", 'תקעו בחודש (תרס"ז)', "קדוש אתה",
    'בסוכות תשבו (תרס"ז)', 'ביום השמיני עצרת (תרס"ז)', "אשריכם ישראל",
    'ויאמר ה׳ לך לך (תרס"ז)', "והיה אמונת עתיך", "והיה אור הלבנה", "כה אמר ה׳ בריתי יומם ולילה",
    "כל השונה הלכות", "אם בחוקותי תלכו", 'בשעה שהקדימו (תרס"ז)',
    'אנכי ה\' אלקיך (תרס"ז)', 'פנים בפנים (תרס"ז)', 'אין עומדין (תרס"ז)',
    "ויגש אליו יהודה", "הקבצו ושמעו בני יעקב", 'קדש ישראל לה\' (תרס"ח)',
    "השמים כסאי", "השלמת הדרוש",
  ];

  // Kehot edition, volumes I–II indices (pp. 7–8 and 5–6).
  // For the remaining discourses, use the headings of the digitized three-volume text:
  // https://rebbehub.org/hemshech-ayin-beis
  const ayenBeisContents = [
    "בשעה שהקדימו ישראל נעשה · חה\"ש, תער\"ב, לפ\"ק",
    "עוטה אור כשלמה נוטה · ליל ב' דחה\"ש, תער\"ב",
    "ויחן שם ישראל נגד · יום ב' דחה\"ש, תער\"ב",
    "נשא את ראש בני · ש\"פ נשא, וש\"פ בהעלותך, תער\"ב",
    "שלח לך אנשים ויתורו · ש\"פ שלח, תער\"ב",
    "כל מחלוקת שהיא לש\"ש · ש\"פ קרח, תער\"ב",
    "וידבר ה' אל משה · ש\"פ חקת, תער\"ב",
    "מי מנה עפר יעקב · ש\"פ בלק, תער\"ב",
    "ובראשי חדשיכם תקריבו עולה · ש\"פ פנחס, תער\"ב",
    "וידבר משה אל ראשי · ש\"פ מטו\"מ, תער\"ב",
    "ציון במשפט תפדה ושביה · ש\"פ דברים, תער\"ב",
    "נחמו נחמו עמי יאמר · ש\"פ ואתחנן, תער\"ב",
    "ועתה ישראל",
    "שופטים",
    "כי תצא",
    "כי תבא",
    "אתם נצבים",
    "זה היום תחלת מעשיך · ליל ב' דר\"ה, תער\"ג",
    "אני לדודי ודודי לי · יום ב' דר\"ה. תער\"ג",
    "שובה ישראל עד ה' · שבת תשובה, תער\"ג",
    "בסכות תשבו כו' כל · ליל ב' דחה\"ס, תער\"ג",
    "ביום השמיני עצרת",
    "צהר תעשה לתיבה ואל · ש\"פ נח, תער\"ג",
    "והוא עומד עליהם תחת · ש\"פ וירא, תער\"ג",
    "ואברהם זקן בא בימים · ש\"פ חיי, תער\"ג",
    "ואלה תולדות יצחק בן · ש\"פ תולדות, תער\"ג",
    "והאבן הזאת אשר שמתי · ש\"פ ויצא, תער\"ג",
    "וישלח יעקב מלאכים לפניו · ש\"פ וישלח, תער\"ג",
    "פדה בשלום נפשי מקרב · ש\"פ וישב, כ' כסלו, תער\"ג",
    "מאי חנוכה דת\"ר בכ\"ה · ש\"פ מקץ, שבת חנוכה, תער\"ג",
    "ולא יכול יוסף להתאפק · ש\"פ ויגש, תער\"ג",
    "ועשית חג שבועות לה' · ליל א' דחה\"ש, תער\"ג",
    "אנכי ה' אלקיך אשר · ליל ב' דחה\"ש, תער\"ג",
    "ואשים דברי בפיך ובצל · יום ב' דחה\"ש בסעודה, תער\"ג",
    "בהעלותך את הנרות אל · ש\"פ בהעלותך, תער\"ג",
    "ויקח קרח בן יצהר · ש\"פ קרח, תער\"ג",
    "וידבר ה' אל משה · ש\"פ חקת, תער\"ג",
    "כי מראש צורים אראנו · ש\"פ בלק, תער\"ג",
    "וידבר ה' אל משה · ש\"פ פנחס, תער\"ג",
    "וידבר משה אל ראשי · ש\"פ מטות, תער\"ג",
    "אלה מסעי בני ישראל · ש\"פ מסעי, תער\"ג",
    "אלה הדברים אשר דבר · ש\"פ דברים, תער\"ג",
    "ואתחנן אל הוי' כו' · ש\"פ ואתחנן, תער\"ג",
    "והי' עקב תשמעון את · ש\"פ עקב, תער\"ג",
    "שופטים ושוטרים תתן לך · ש\"פ שופטים, תער\"ג",
    "כי תצא למלחמה על · ש\"פ תצא, תער\"ג",
    "את ה' האמרת היום · ש\"פ תבוא, תער\"ג",
    "תקעו בחדש שופר בכסה · ליל ב' דר\"ה, תרד\"ע",
    "שיר המעלות ממעמקים קראתיך · יום ב' דר\"ה, תרד\"ע",
    "דרשו הוי' בהמצאו קראוהו · ש\"ת, תרד\"ע",
    "העושה סוכתו תחת האילן · ליל ב' דחה\"ס, תרד\"ע",
    "הללו את ה' כל · שחהמ\"ס, תרד\"ע",
    "ביום השמיני עצרת תהי' · שמע\"צ, תרד\"ע",
    "וירח ה' את ריח · ש\"פ נח, תרד\"ע",
    "ויאמר ה' אל אברם · ש\"פ לך לך, תרד\"ע",
    "וה' אמר המכסה אני · ש\"פ וירא, תרד\"ע",
    "ואהי' אצלו אמון ואהי' · ש\"פ במדבר, עח\"ש, תרד\"ע",
    "וידבר אלקים את כל · ליל א' דחה\"ש, תרד\"ע",
    "אנכי ה' אלקיך אשר · ליל ב' דחה\"ש, תרד\"ע",
    "וראיתי אני שיש יתרון · יום ב' דחה\"ש, תרד\"ע",
    "נשא את ראש בני · ש\"פ נשא, תרד\"ע",
    "בהעלותך את הנרות אל · ש\"פ בהעלותך, תרד\"ע",
    "ויהס כלב את העם · ש\"פ שלח, תרד\"ע",
    "בקר ויודע ה' את · ש\"פ קרח, תרד\"ע",
    "וידבר ה' אל משה · ש\"פ חוקת, תרד\"ע",
    "וירא בלק כו' את · ש\"פ בלק, תרד\"ע",
    "וידבר ה' אל משה · ש\"פ פנחס, תרד\"ע",
    "וידבר משה אל ראשי · ש\"פ מטו\"מ, תרד\"ע",
    "ציון במשפט תפדה ושבי' · ש\"פ דברים, תרד\"ע",
    "והי' עקב תשמעון את · ש\"פ עקב, תרד\"ע",
    "ראה אנכי נותן לפניכם · ש\"פ ראה, תרד\"ע",
    "אני לדודי ודודי לי · ש\"פ תבוא, תרד\"ע",
    "אתם נצבים היום כולכם · ש\"פ נצו\"י, תרד\"ע",
    "תקעו בחדש שופר בכסא · ליל ב' דר\"ה, העת\"ר",
    "א\"ר אבוהו למה תוקעין · יום ב' דר\"ה, העת\"ר",
    "אנכי אנכי הוא מוחה · ש\"ת, העת\"ר",
    "כנשר יעיר קנו על · ש\"פ האזינו, העת\"ר",
    "ולקחתם לכם ביום הראשון · ליל ב' דחה\"ס, העת\"ר",
    "למען דעת כל עמי · שחהמ\"ס, העת\"ר",
    "ביום השמיני עצרת תהי' · שמע\"צ, העת\"ר",
    "בראשית ברא אלקים את · ש\"פ בראשית, העת\"ר",
    "אלה תולדות נח נח · ש\"פ נח, העת\"ר",
    "ויאמר ה' אל אברם · ש\"פ לך לך, העת\"ר",
    "וירא אליו ה' באלוני · ש\"פ וירא, העת\"ר",
    "ויהיו חיי שרה מאה · ש\"פ חיי שרה, העת\"ר",
    "ויגדלו הנערים ויהי עשו · ש\"פ תולדות, העת\"ר",
    "ויצא יעקב מבאר שבע · ש\"פ ויצא, העת\"ר",
    "קטנתי מכל החסדים ומכל · ש\"פ וישלח, העת\"ר",
    "פדה בשלום נפשי מקרב · י\"ט כסלו, העת\"ר",
    "וישב יעקב בארץ מגורי · ש\"פ וישב, העת\"ר",
    "נר חנוכה מצוה להניחה · ש\"פ מקץ, ש\"ח, העת\"ר",
    "ויגש - העת\"ר",
    "יהודה אתה - העת\"ר",
    "ואלה שמות העת\"ר",
    "וידבר אלקים העת\"ר",
    "ויאמר ה' אל משה · ש\"פ בא, העת\"ר",
    "אז ישיר משה ובני · ש\"פ בשלח, העת\"ר",
    "וישמע יתרו כהן מדין · ש\"פ יתרו, העת\"ר",
    "זה יתנו כל העובר · ש\"פ משפטים, פ\"ש, העת\"ר",
    "וידבר ה' אל משה · ש\"פ תרומה, העת\"ר",
    "ואתה תצוה את בני · ש\"פ תצוה, העת\"ר",
    "כי תשא את ראש · ש\"פ תשא, העת\"ר",
    "ויקהל משה את כל · ש\"פ ויקו\"פ, העת\"ר",
    "ויקרא אל משה וידבר · ש\"פ ויקרא, העת\"ר",
    "צו את אהרן כו' · ש\"פ צו, שה\"ג, העת\"ר",
    "מצה זו",
    "ויהי הענן והחשך ויאר · שש\"פ, העת\"ר",
    "ויהי ביום השמיני קרא · ש\"פ שמיני, העת\"ר",
    "אדם כי יהי' בעור · ש\"פ תו\"מ, העת\"ר",
    "וידבר ה' אל משה · ש\"פ אחו\"ק, העת\"ר",
    "וספרתם לכם ממחרת השבת · ש\"פ אמור, העת\"ר",
    "כי תבאו אל הארץ · ש\"פ בהוב\"ח, העת\"ר",
    "וידבר ה' אל משה · ש\"פ במדבר, העת\"ר",
    "וידבר אלקים את כה\"ד · ליל א' דחה\"ש, העת\"ר",
    "וכל העם רואים את · ליל ב' דחה\"ש, העת\"ר",
    "על שלשה דברים העולם · יום ב' דחה\"ש, בסעודה, העת\"ר",
    "נשא את ראש בני · ש\"פ נשא, העת\"ר",
    "בהעלותך את הנרות אל · ש\"פ בהעלותך, העת\"ר",
    "שלח לך אנשים ויתורו · ש\"פ שלח, העת\"ר",
    "ויקח קרח בן יצהר · ש\"פ קרח, העת\"ר",
    "וידבר הוי' אל משה · ש\"פ חקת, העת\"ר",
    "מי מנה עפר יעקב · ש\"פ בלק, העת\"ר",
    "וידבר משה אל ראשי · ש\"פ מטו\"מ, העת\"ר",
    "אלה הדברים אשר דבר · ש\"פ דברים, העת\"ר",
    "שמור את יום השבת · ש\"פ ואתחנן, העת\"ר",
    "ויענך וירעיבך ויאכילך את · ש\"פ עקב, העת\"ר",
    "ראה אנכי נותן לפניכם · ש\"פ ראה, העת\"ר",
    "שופטים ושוטרים תתן לך · ש\"פ שופטים, העת\"ר",
    "בס\"ד. ש\"פ תצא, העת\"ר",
    "והי' כי תבא אל · ש\"פ תבא, העת\"ר",
    "אתם נצבים היום כולכם · ש\"פ נצבים, העת\"ר",
    "זה היום תחלת מעשיך · ליל ב' דר\"ה, עתר\"ו",
    "בחדש השביעי באחד לחדש · יום ב' דר\"ה, עתר\"ו",
    "אנכי אנכי הוא מוחה · ש\"ת, עתר\"ו",
    "ולקחתם לכם ביום הראשון · ליל ב' דסוכות, עתר\"ו",
    "ביום השמיני עצרת תהי' · שמע\"צ, עתר\"ו",
    "בראשית ברא אלקים את · ש\"פ בראשית, עתר\"ו",
    "כה אמר ה' השמים · ש\"פ נח ושבת ר\"ח, עתר\"ו",
    "ויאמר ה' אל אברם · ש\"פ לך, עתר\"ו",
    "וה' אמר המכסה אני · ש\"פ וירא, עתר\"ו",
    "המשך בכתב, שלא נאמר",
  ];

  const tanyaContents = {
    "תניא — לקוטי אמרים": ["פרק", 53, ["דף השער והקדמה", "הקדמת המלקט"]],
    "תניא — שער היחוד והאמונה": ["פרק", 12, ["דף השער והקדמה"]],
    "תניא — אגרת התשובה": ["פרק", 12, []],
    [IGERET_HAKODESH]: ["סימן", 32, []],
  };

  // Kehot's online Derech Mitzvotecha edition: https://he.chabad.org/library/article_cdo/aid/5580713
  // Combine installments of the same printed discourse under one heading.
  const derechMitzvotechaContents = [
    "מצות פריה ורביה", "מילה", "איסור אכילת גיד הנשה", "ציצית", "מצות תפילין",
    "השבתת חמץ ואכילת מצה", "איסור אכילת חמץ", "איסור תערובת חמץ", "מצות הקרבת וספירת העומר",
    "אהבת ישראל", "איסור ערות אחות אשתו", "איסור ערות אמו ובתו", "איסור ערות אחותו",
    "איסור עבודת כהן בעל מום וכניסתו להיכל", "איסור מומי בהמה בקרבן", "מצוה להקריב קרבן בן שמונת ימים",
    "מצות קידוש השם", "איסור חילול השם", "מצות אמירת קדושה בכל יום", "איסור עבודת האדמה והאילנות בשביעית",
    "מצוה לדון במקח וממכר", "איסור אונאה", "מצות וידוי ותשובה", "מצות משא הארון בכתף",
    "מצות נדרים", "האמנת אלקות", "אחדות ה'", "מצות קידוש ידים ורגלים לעבודה", "מצות נטילת ידים לסעודה",
    'מצות ק"ש ותפלה', "מצות תלמוד תורה", "מצוה לאהבה וליראה את ה'", "מצות מחצית השקל",
    "מצות קידוש החודש", "מצות נר חנוכה", "מצות קרבן פסח", "דין עבד עברי",
    "יעוד ופדיון אמה העבריה", "מצות בנין מקדש", "איסור לא תבערו אש", "מצות אכילת קדשי קדשים ושיירי מנחות",
    "מצות הקרבת עולה ומנחה", "איסור הקטרת שאור ודבש ואפיית שיירי מנחות חמץ", "זכירת ומחיית עמלק",
    "מצות שריפת פרה אדומה", "מצות הזאת מי חטאת", "מצות טומאת המצורע", "מצות טהרת המצורע",
    "מצות טבילת טמאים", "תגלחת המצורע", "מינוי מלך", "מצות עגלה ערופה", "מצות ברכת כהנים",
    "מצות נזירות", "מצות הקרבת התמיד בכל יום", "פרט עוללות", "מצות ד' שומרים", "שרש מצות התפלה",
  ];

  // Kehot, Torah Or, "Mafteach HaMaamarim", scan pp. 6–8.
  // https://media.col.org.il/files/uploads/original/2019/03/5c9cab77468d2_1553771383.pdf#page=6
  const torahOrContents = {
    "ספר בראשית": [
      "השמים כסאי · א, א", "כי כאשר השמים החדשים · א, ג", "ביאור על הנ״ל · ב, ד",
      "להבין הטעם שנשתנה צורת גוף האדם · ג, ד", "להבין בתוספות ביאור ענין וייצר · ד, א",
      "לא טוב היות האדם לבדו · ד, ד", "ויאמר ה׳ אלקים הן האדם · ה, ג", "להבין ענין הברכות · ו, א",
      "הבל הוא היה אבי יושב אוהל · ז, ג", "צאינה וראינה · ז, ד", "בעטרה שעטרה לו אמו · ח, ב",
      "מים רבים לא יוכלו לכבות · ח, ג", "אם יתן איש את כל הון ביתו · ט, ב", "ביאור על הנ״ל · ט, ג",
      "ויאמר ה׳ הן עם אחד · י, ב", "ענין לך לך וילך למסעיו · יא, א", "אנכי מגן לך · יב, א",
      "ולא יקרא עוד שמך אברם · יב, א", "והבדילה הפרוכת · יב, ג",
      "שרי אשתך לא תקרא שמה · יג, ב", "בעצם היום הזה נמול אברהם · יג, ב",
      "פתח אליהו · יג, ג", "ארדה נא · יד, ד", "ענין שדה המכפלה · טו, ג",
      "להבין משארז״ל יפה שעה אחת · טז, א", "לשון אדמו״ר נ״ע בעצמו · טז, ג",
      "ויצא יצחק לשוח בשדה · יז, א", "אלה תולדות יצחק · יז, א",
      "מים רבים לא יוכלו לכבות · יז, ד", "ביאור על הנ״ל · יט, א",
      "ויחפרו עבדי יצחק · כ, א", "ראה ריח בני · כ, ב",
      "ושבתי בשלום אל בית אבי · כא, א", "ביאור על הנ״ל · כא, ד",
      "וללבן שתי בנות · כב, ד", "אם לא תדעי לך · כג, ב", "וישכם לבן בבקר · כג, ד",
      "וישלח יעקב מלאכים · כד, א", "וישובו המלאכים · כד, ג",
      "ויאמר יעקב אלקי אבי אברהם · כד, ד", "ויקם בלילה הוא · כה, א",
      "ויקח מן הבא בידו · כה, ג", "ויאבק איש עמו · כו, א",
      "וישב יעקב בארץ · כו, ג", "והנה אנחנו מאלמים אלומים · כו, ג",
      "שיר המעלות בשוב · כח, ג", "בכ״ה בכסלו יומי דחנוכה · כט, א",
      "כה אמר ה׳ צבאות · ל, א", "ויהי מקץ · ל, ג", "ויהי מקץ · לא, ג",
      "ענין חנוכה · לב, ב", "ת״ר מצות נר חנוכה · לב, ד", "כי עמך מקור חיים · לד, ג",
      "ביאור על הנ״ל · לה, ב", "רני ושמחי · לו, א", "קצת ביאור על זה · לו, ד",
      "רני ושמחי · לו, ד", "ביאור על הנ״ל · לז, ד", "מי כה׳ אלקינו · לח, ב",
      "ביאור על הנ״ל · לט, א", "כי אתה נרי ה׳ · מ, ב", "ביאור על פי כי אתה נרי · מא, א",
      "נר חנוכה מצוה להניחה · מא, ד", "ביאור על הנ״ל · מב, ד",
      "ויגש אליו יהודה · מג, ג", "וילקט יוסף את כל הכסף · מד, ב", "ביאור על הנ״ל · מד, ד",
      "יהודה אתה יודוך אחיך · מה, א", "ביאור על הנ״ל · מה, ד", "אוסרי לגפן עירה · מו, א",
      "חכלילי עינים מיין · מז, א", "ביאור על הנ״ל · מז, ד",
    ],
    "ספר שמות": [
      "ואלה שמות בני ישראל · מט, א", "קול דודי · נ, ד", "ויאמר מי שם פה לאדם · נא, ד",
      "זה שמי לעולם · נב, ג", "להבין מארז״ל ערבים עלי · נב, ד", "לבך יהגה אימה · נג, ב",
      "הבאים ישרש יעקב · נג, ג", "ביאור על הנ״ל · נד, ב", "תוספות ביאור · נד, ד",
      "וארא אל אברהם · נה, א", "וידבר גו׳ וארא · נו, א", "ויאמר גו׳ את מטך גו׳ יהי לתנין · נו, ד",
      "לכן אמור לבני ישראל אני ה׳ · נז, ב", "ביאור על הנ״ל · נח, ב",
      "בעצם היום הזה · ס, א", "למען תהיה תורת ה׳ בפיך · ס, ג",
      "ויהי בשלח פרעה · סא, א", "וירא ישראל את היד הגדולה · סא, ד", "אז ישיר · סב, ב",
      "אשירה לה׳ · סב, ד", "לסוסתי · סג, ד", "ביאור על הנ״ל · סד, ג",
      "ויאמר משה אכלוהו היום · סה, א", "להבין ענין לחם משנה · סה, ד",
      "בחודש השלישי · סו, ג", "משה ידבר · סז, ד", "ביאור על הנ״ל · סח, ג",
      "משה ידבר · סח, ד", "מראיהם ומעשיהם · סט, א", "זכור את יום השבת · סט, ג",
      "זכור את יום השבת · ע, ד", "ביאור על הנ״ל · עב, א",
      "להבין ביאור ענין האבות הן הן המרכבה · עב, ד", "וכל העם רואים את הקולות · עג, ג",
      "ואלה המשפטים · עד, ג", "כי תקנה עבד עברי · עה, ד", "שש שנים יעבד · עה, ד",
      "ביאור על הנ״ל · עו, ב", "ויראו את אלקי ישראל · עו, ד",
      "ביאור על פי ותחת רגליו כמעשה לבנת הספיר · עח, ב", "לא תהיה משכלה ועקרה · עח, ד",
      "מי יתנך כאח לי · עט, ג", "ביאור על הנ״ל · פ, ד", "ביאור לענין הכרובים · פא, א",
      "ואתה תצוה · פא, א", "ועשית בגדי קודש · פב, א", "ועשית ציץ זהב · פג, א",
      "ביאור על הנ״ל · פג, ד", "זכור את אשר עשה לך עמלק · פד, ב",
      "ביאור אין השם שלם · פה, ב", "שמאלו תחת לראשי · פה, ג",
      "זה יתנו כל העובר על הפקודים · פו, ג", "ויקהל משה · פז, ג", "קחו מאתכם תרומה · פח, ד",
    ],
    "חנוכה ופורים": [
      "יביאו לבוש מלכות · צ, א", "ביאור על הנ״ל · צא, ב", "תוספת ביאור על פי יביאו · צב, ב",
      "ומרדכי יצא מלפני המלך · צב, ד", "כי אברהם לא ידענו · צג, א", "ויושט המלך לאסתר את שרביט · צג, ד",
      "ותוסף אסתר · צד, ג", "חייב אינש לבסומי בפוריא · צה, א", "ובבואה לפני המלך · צו, א",
      "וקיבל היהודים · צו, ג", "ביאור על הנ״ל · צז, א", "חייב אינש לבסומי · צח, א", "ובזה הנערה באה · ק, ב",
    ],
    "הוספות": [
      "ואני נתתי לך שכם אחד · קב, א", "להבין שורש כל הדברים הנ״ל · קג, א", "בן פורת יוסף · קה, א",
      "להבין ענין שמחת חתן וכלה · קו, א", "להבין שורש כל הדברים הנ״ל · קז, ב",
      "להבין שורש הדברים על פי בחודש השלישי · קח, ג", "להבין שורשי הדברים על פי ואתה תצוה · קי, א",
      "כי תשא את ראש · קיא, א", "להבין ביאור הדברים על פי כי תשא · קיב, ב",
      "להבין שרשי הדברים על פי קחו מאתכם תרומה · קיג, א", "להבין למה לעתיד יתבטלו כל הנביאים · קטז, א",
      "ויקח המן את הלבוש ואת הסוס · קיט, ג", "אם ישים אליו לבו · קכא, ג",
      "על כן קראו לימים האלה פורים · קכב, א", "רפאות תהי לשרך · קכד, ב",
    ],
  };

  const torahOrAliases = new Map([
    ...["להבין הטעם", "להבין הטעם שנשתנה יצירת גוף האדם"].map(title => [title, "להבין הטעם שנשתנה צורת גוף האדם · ג, ד"]),
    ["מים רבים", "מים רבים לא יוכלו לכבות · ח, ג"],
    ...["ויאמר השם הן עם אחד", "ויאמר ה' הן עם אחד"].map(title => [title, "ויאמר ה׳ הן עם אחד · י, ב"]),
    ["פתח אליהו", "פתח אליהו · יג, ג"], ["ראה ריח בני", "ראה ריח בני · כ, ב"],
    ['ת"ר מצות נר חנוכה', "ת״ר מצות נר חנוכה · לב, ד"],
    ...["ויגש אליו", "ויגש אליו יהודה"].map(title => [title, "ויגש אליו יהודה · מג, ג"]),
    ["בעצם היום הזה", "בעצם היום הזה · ס, א"],
    ["מגילת אסתר דה חייב איניש", "חייב אינש לבסומי בפוריא · צה, א"],
    ["חייב אינש (ב)", "חייב אינש לבסומי · צח, א"],
  ]);

  // Kehot, Likkutei Torah, "Luach Maftechot", scan pp. 7–10.
  // https://drive.google.com/file/d/1fq7CFJ7_MtggGNp76Iau88_FhnXprt2H/view
  const likuteiTorahContents = {
    "ספר שמות": [
      "בשלח · ראו כי ה' נתן לכם את השבת",
      "בשלח · קיצור מד\"ה ראו כי ה'",
      "פקודי · אלה פקודי המשכן",
      "פקודי · ביאור הנ\"ל",
    ],
    "ספר ויקרא": [
      "ויקרא · ויקרא אל משה",
      "ויקרא · אדם כי יקריב",
      "ויקרא · ביאור הנ\"ל",
      "ויקרא · ולא תשבית מלח",
      "ויקרא · קיצור ע\"פ ולא תשבית",
      "ויקרא · ביאור ולא תשבית",
      "ויקרא · קיצור מהביאור",
      "צו (ופסח) · ואכלתם אכול",
      "צו (ופסח) · ביאור הנ\"ל",
      "צו (ופסח) · להבין ענין משמח חתן וכלה",
      "צו (ופסח) · והיה אור הלבנה",
      "צו (ופסח) · ענין ז' ימי המילואים",
      "צו (ופסח) · להבין מ\"ש בהגדה מצה זו",
      "צו (ופסח) · ששת ימים תאכל מצות (1)",
      "צו (ופסח) · ששת ימים תאכל מצות (2)",
      "צו (ופסח) · ששת ימים תאכל מצות (3)",
      "צו (ופסח) · להבין מפ\"מ יו\"ט דפסח ביום הנס",
      "צו (ופסח) · הים ראה וינוס",
      "צו (ופסח) · והנף ידו על הנהר בעים רוחו",
      "שמיני · לויתן זה יצרת לשחק בו",
      "שמיני · ביאור הנ\"ל",
      "תזריע · אשה כי תזריע",
      "תזריע · עולם לאכסדרה הוא דומה",
      "תזריע · שוש תשיש ותגל העקרה",
      "תזריע · למנצח על השמינית",
      "תזריע · אדם כי יהי' בעור בשרו",
      "תזריע · בגמ' דב\"מ פרק הפועלי' קא מפלגי",
      "מצורע · זאת תהי' תורת המצורע",
      "אחרי · כי ביום הזה יכפר (1)",
      "אחרי · כי ביום הזה יכפר (2)",
      "אחרי · ביאור הדברים בענין לטהר תטהרו",
      "אחרי · ביאור ע\"פ כי ביום הזה",
      "קדושים · וכי תבואו אל הארץ ונטעתם",
      "קדושים · והדרת פני זקן",
      "אמור · ונקדשתי בתוך בנ\"י",
      "אמור · ביאור הנ\"ל",
      "אמור · וספרתם לכם ממחרת השבת",
      "אמור · והניף את העומר",
      "אמור · והניף הכהן אותם",
      "אמור · ביאור",
      "בהר · כי תבואו אל הארץ וגו'",
      "בהר · את שבתותי",
      "בהר · ביאור הנ\"ל",
      "בחקותי · אם בחקותי תלכו (1)",
      "בחקותי · ביאור",
      "בחקותי · אם בחקותי תלכו (2)",
      "בחקותי · בשברי לכם מטה לחם",
      "בחקותי · אלה החוקים",
      "בחקותי · אסור לאדם שיטעום עד שיתן מאכל",
      "בחקותי · וילך ראובן",
      "הוספות · להבין מ\"ש באוצ\"ח",
    ],
    "ספר במדבר": [
      "במדבר (ושבועות) · וידבר ה' אל משה במדבר סיני (1)",
      "במדבר (ושבועות) · ביאור (1)",
      "במדבר (ושבועות) · מבן עשרים",
      "במדבר (ושבועות) · וידבר ה' אל משה במדבר סיני (2)",
      "במדבר (ושבועות) · ביאור הנ\"ל (1)",
      "במדבר (ושבועות) · והיה מספר בנ\"י",
      "במדבר (ושבועות) · ביאור הנ\"ל (2)",
      "במדבר (ושבועות) · ביאור מעט ע\"פ כי גדול יום",
      "במדבר (ושבועות) · וארשתיך לי לעולם",
      "במדבר (ושבועות) · ביאור (2)",
      "במדבר (ושבועות) · וספרתם לכם",
      "במדבר (ושבועות) · וארי' כבקר",
      "במדבר (ושבועות) · ביאור ע\"פ וספרתם",
      "במדבר (ושבועות) · תוס' ביאור ע\"פ וספרתם",
      "במדבר (ושבועות) · בשעה שהקדימו",
      "במדבר (ושבועות) · ביאור הנ\"ל (3)",
      "במדבר (ושבועות) · ענין שניתנה התורה על הר סיני",
      "במדבר (ושבועות) · וידבר אלקים את כל הדברים",
      "במדבר (ושבועות) · ביאור (3)",
      "במדבר (ושבועות) · ואהי' אצלו אמון",
      "במדבר (ושבועות) · ביאור (4)",
      "במדבר (ושבועות) · ענין ממושבותיכם",
      "נשא · נשא את ראש בני גרשון",
      "נשא · ביאור (1)",
      "נשא · וידבר ה' כו' נשא את ראש",
      "נשא · ה' יחתו מריביו",
      "נשא · כה תברכו",
      "נשא · ביאור (2)",
      "נשא · זאת חנוכת המזבח",
      "נשא · מעט ביאור",
      "בהעלותך · בהעלותך את הנרות (1)",
      "בהעלותך · לד\"ה בהעלותך דף ל' ע\"ב שיטה ז'",
      "בהעלותך · ביאור על הנ\"ל",
      "בהעלותך · בהעלותך את הנרות (2)",
      "בהעלותך · וזה מעשה המנורה",
      "בהעלותך · אם את כל דגי",
      "בהעלותך · ראיתי והנה מנורת זהב",
      "בהעלותך · ביאור",
      "שלח · שלח לך",
      "שלח · ויאמרו אל כל עדת גו' טובה וגו'",
      "שלח · ועתה יגדל נא",
      "שלח · ביאור על הנ\"ל",
      "שלח · בפ' נסכים",
      "שלח · ענין הנסכים",
      "שלח · ויהיו בנ\"י במדבר",
      "שלח · ביאור (1)",
      "שלח · והיה לכם לציצית (1)",
      "שלח · ביאור (2)",
      "שלח · והיה לכם לציצית (2)",
      "שלח · ביאור (3)",
      "שלח · אני ה' אלקיכם (1)",
      "שלח · אני ה' אלקיכם (2)",
      "שלח · מעט ביאור על הנ\"ל",
      "שלח · אני ה' אלקיכם (3)",
      "שלח · ביאור (4)",
      "שלח · וישלח יהושע מן השיטי'",
      "קרח · ויקח קרח",
      "קרח · ועבד הלוי הוא",
      "קרח · והנה פרח מטה אהרן",
      "חוקת · זאת חוקת התורה",
      "חוקת · ביאור (1)",
      "חוקת · ויקחו אליך פרה אדומה (1)",
      "חוקת · ביאור (2)",
      "חוקת · ויקחו אליך פרה אדומה (2)",
      "חוקת · והזה הטהור על",
      "חוקת · ויעש משה נחש נחושת",
      "חוקת · אז ישיר ישראל עלי באר",
      "חוקת · ביאור (3)",
      "חוקת · ע\"כ יאמרו המושלים",
      "חוקת · ביאור (4)",
      "בלק · מי מנה",
      "בלק · ביאור (1)",
      "בלק · לא הביט און ביעקב",
      "בלק · ביאור (2)",
      "בלק · מה טובו",
      "פנחס · צו את בני ישראל (1)",
      "פנחס · ביאור",
      "פנחס · צו את בני ישראל (2)",
      "פנחס · קדש ישראל לה'",
      "מטות · וידבר משה אל ראשי המטות",
      "מטות · ביאור (1)",
      "מטות · ואשה כי תדור נדר",
      "מטות · ושמע אביה את נדרה",
      "מטות · עיני כל אליך ישברו",
      "מטות · החלצו",
      "מטות · ביאור (2)",
      "מסעי · אלה מסעי (1)",
      "מסעי · אלה מסעי (2)",
      "מסעי · לבאר ענין המסעות",
      "מסעי · אלה מסעי (3)",
      "מסעי · ביאור (1)",
      "מסעי · וירד הגבול",
      "מסעי · ביאור (2)",
      "מסעי · ביאור ענין מוצאיהם למסעיהם",
      "מסעי · ענין נחלת יעקב",
      "מסעי · אחת שאלתי",
    ],
    "ספר דברים": [
      "דברים · ציון במשפט תפדה",
      "דברים · ברבות עקב ד\"א ושמר לך",
      "ואתחנן · ואתחנן אל ה'",
      "ואתחנן · ביאור (1)",
      "ואתחנן · וידעת היום (1)",
      "ואתחנן · ביאור (2)",
      "ואתחנן · תוס' ביאור",
      "ואתחנן · וידעת היום (2)",
      "ואתחנן · וזאת המצוה",
      "ואתחנן · למען תירא את ה'",
      "ואתחנן · שמע ישראל",
      "ואתחנן · ענין ק\"ש אחד ואהבת",
      "ואתחנן · ואהבת",
      "עקב · ויאכילך את המן",
      "עקב · ואכלת ושבעת",
      "עקב · ביאור ע\"פ ואכלת ושבעת",
      "עקב · ארץ הרים ובקעות",
      "ראה (ואלול) · ראה אנכי נותן",
      "ראה (ואלול) · אחרי ה' אלקיכם תלכו",
      "ראה (ואלול) · ביאור (1)",
      "ראה (ואלול) · כי תשמע בקול",
      "ראה (ואלול) · ביאור (2)",
      "ראה (ואלול) · ושמתי כדכד (1)",
      "ראה (ואלול) · ושמתי כדכד (2)",
      "ראה (ואלול) · וכל בניך",
      "ראה (ואלול) · ביאור (3)",
      "ראה (ואלול) · אני לדודי (1)",
      "ראה (ואלול) · אני לדודי (2)",
      "ראה (ואלול) · ביאור (4)",
      "תצא · כי תצא למלחמה",
      "תצא · כי תצא",
      "תצא · ביאור",
      "תצא · כי תהיין",
      "תצא · ולא אבה",
      "תצא · ביאור ולא אבה",
      "תצא · כי ההרים",
      "תצא · ביאור הדברים",
      "תבוא · היום הזה ה' מצוך",
      "תבוא · ענין ר\"ה ויוה\"כ",
      "תבוא · תחת אשר לא עבדת",
      "תבוא · ויקרא משה אל כל ישראל",
      "נצבים · אתם נצבים",
      "נצבים · כי המצוה",
      "נצבים · כי קרוב אליך",
      "נצבים · שוש אשיש",
      "נצבים · ביאור (1)",
      "נצבים · כי כארץ",
      "נצבים · קיצור מד\"ה כי כארץ תוציא צמחה",
      "נצבים · ביאור (2)",
      "האזינו · האזינו (1)",
      "האזינו · האזינו (2)",
      "האזינו · האזינו (3)",
      "האזינו · כנשר יעיר קינו",
      "ברכה · ואתה מרבבות קודש",
      "ברכה · תורה צוה לנו משה וגו'",
      "ברכה · ביאור ע\"פ הנ\"ל",
      "ברכה · והיה מדי חודש בחדשו וגו'",
      "ברכה · מזמור שיר חנוכת (1)",
      "ברכה · מזמור שיר חנוכת (2)",
    ],
    "ימים טובים — מועדים": [
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · תקעו בחודש שופר",
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · תקעו",
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · יו\"ט של ר\"ה שחל להיות בשבת",
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · והיה ביום ההוא יתקע בשופר גדול",
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · ל כמוך-מי א",
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · שיר המעלות ממעמקים",
      "דרושים לר\"ה ועשי\"ת ויוה\"כ · יחיינו מיומים",
      "לשבת שובה · שובה ישראל",
      "לשבת שובה · ביאור",
      "לשבת שובה · שובה",
      "דרושים ליו\"כ · לבאר ענין יו\"כ",
      "דרושים ליו\"כ · שבת שבתון",
      "דרושים ליו\"כ · ביאור",
      "דרושים לסוכות ושמ\"ע · ושאבתם מים בששון (1)",
      "דרושים לסוכות ושמ\"ע · ושאבתם מים בששון (2)",
      "דרושים לסוכות ושמ\"ע · להבין מ\"ש ביום השמ\"ע תהיה לכם",
      "דרושים לסוכות ושמ\"ע · ביום השמיני עצרת תהיה לכם",
      "דרושים לשמ\"ע · ביום השמיני עצרת תהיה לכם (1)",
      "דרושים לשמ\"ע · ביום השמיני עצרת תהיה לכם (2)",
      "דרושים לשמ\"ע · ולתוס' ביאור",
      "דרושים לשמ\"ע · ביום השמיני שלח את העם",
      "דרושים לשמ\"ע · ה' לי בעוזרי ואני אראה בשנאי",
      "דרושים לשמ\"ע · טוב לחסות בה' מבטוח באדם (1)",
      "דרושים לשמ\"ע · טוב לחסות בה' מבטוח באדם (2)",
      "דרושים לשמ\"ע · להבין ענין יו\"ט שני",
      "דרושים לשמ\"ע · להבין ההפרש דבפסח כתיב",
    ],
    "שיר השירים": [
      "שיר השירים אשר לשלמה וגו'",
      "שיר השירים אשר לשלמה",
      "לריח שמניך טובים וגו'",
      "לריח שמניך",
      "שחורה אני ונאוה וגו' (1)",
      "שחורה אני ונאוה וגו' (2)",
      "ביאור ע\"פ הנ\"ל (1)",
      "עוד ביאור",
      "לסוסתי ברכבי פרעה וגו' (1)",
      "לסוסתי ברכבי פרעה וגו' (2)",
      "נאוו לחייך בתורים וגו'",
      "הנך יפה רעייתי",
      "קיצור ע\"פ הנך יפה",
      "קול דודי הנה זה בא",
      "ולהבין ענין מדלג על ההרים וגו'",
      "יונתי בחגוי הסלע בסתר המדריגה",
      "ביאור ע\"פ הנ\"ל (2)",
      "עוד ביאור ע\"פ הנ\"ל",
      "צאינה וראינה בנות ציון",
      "להבין הטעם למה שהאתדל\"ע הבאה אחר האתדל\"ת וכו'",
      "צאינה וראינה וגו'",
      "ביאור הדברים",
      "לבבתני אחותי כלה וגו'",
      "ביאור ע\"פ הנ\"ל (3)",
      "באתי לגני אחותי כלה וגו'",
      "ביאור ע\"פ הנ\"ל (4)",
      "אני ישנה ולבי ער וגו'",
      "ביאור (1)",
      "הסבי עיניך מנגדי וגו'",
      "שיניך כעדר הרחלים וגו'",
      "ששים המה מלכות ושמונים גו'",
      "ביאור (2)",
      "ששים המה מלכות וגו'",
      "הנה ענין מדלג על ההרים",
      "מה יפו פעמיך בנעלים",
      "מי יתנך כאח לי יונק שדי אמי",
      "שימני כחותם על לבך וגו'",
      "ביאור ע\"פ הנ\"ל (5)",
      "כי על כל כבוד חופה",
      "ביאור הדברים ע\"פ הנ\"ל",
      "תנו רבנן כיצד מרקדין לפני הכלה",
      "כי כאשר השמים החדשים וגו'",
    ],
  };

  const likuteiTorahAliases = new Map([
    ["אדם כי יקריב", "ויקרא · אדם כי יקריב"],
    ["שוש תשיש", "תזריע · שוש תשיש ותגל העקרה"],
    ["מות ד\"ה כי ביום הזה יכפר", "אחרי · כי ביום הזה יכפר (1)"],
    ["כי ביום הזה יכפר (א)", "אחרי · כי ביום הזה יכפר (1)"],
    ["ונקדשתי בתוך בנ\"י", "אמור · ונקדשתי בתוך בנ\"י"],
    ["ונקדשתי", "אמור · ונקדשתי בתוך בנ\"י"],
    ["בשעה שהקדימו ישראל", "במדבר (ושבועות) · בשעה שהקדימו"],
    ["בשעה שהקדימו", "במדבר (ושבועות) · בשעה שהקדימו"],
    ["והנה פרח מטה אהרן", "קרח · והנה פרח מטה אהרן"],
    ["מה טובו אוהליך יעקב", "בלק · מה טובו"],
    ["מה טובו", "בלק · מה טובו"],
    ["אני לדודי (א)", "ראה (ואלול) · אני לדודי (1)"],
    ["אתם נצבים", "נצבים · אתם נצבים"],
    ["אתם נצבים היום", "נצבים · אתם נצבים"],
    ["שוש אשיש", "נצבים · שוש אשיש"],
    ["ושאבתם מים בששון (ב)", "דרושים לסוכות ושמ\"ע · ושאבתם מים בששון (2)"],
    ["להבין הטעם", "להבין הטעם למה שהאתדל\"ע הבאה אחר האתדל\"ת וכו'"],
  ]);

  // Kehot, Sefer HaMaamarim Melukat, volumes I–VI, printed indices:
  // https://drive.google.com/drive/folders/13MibmVmhHbZ4dBwrbLfXYfBulh8UrDvI
  const melukatVolumes = Array.from({ length: 6 }, (_, i) => `מלוקט (מהדורת קה"ת) — חלק ${bookNumberLabel(i + 1)}'`);
  const melukatEntries = [
    [
      ["באתי לגני (תשי\"א)", null, "באתי לגני (תשי\"א)"],
      ["היושבת בגנים (תשי\"א)", null, "היושבת בגנים (תשי\"א)"],
      ["באתי לגני (תשי\"ב)", null, "באתי לגני (תשי\"ב)"],
      ["באתי לגני (תשי\"ג)", "קונטרס יו״ד שבט שנת תשי״ד", "באתי לגני (תשי\"ג)"],
      ["הערות לבאתי לגני (תשי\"ג)", null, "הערות לבאתי לגני (תשי\"ג)"],
      ["לכה דודי (תשי\"ד)", null, "לכה דודי"],
      ["מים רבים (תשי\"ז)", null, "מים רבים (תשי\"ז)"],
      ["באתי לגני (תשי\"ט)", null, "באתי לגני (תשי\"ט)"],
      ["כי תשא (תשכ\"ח)", null, "כי תשא"],
      ["כנשר יעיר קנו (תשכ\"ט)", null, "כנשר יעיר קנו (תשכ\"ט)"],
      ["להבין ענין כתיבת ספר תורה (תש\"ל)", null, "להבין ענין כתיבת ספר תורה"],
      ["הללו את ה׳ (תשל\"א)", null, "הללו את ה׳"],
      ["מחר חודש (תשל\"א)", null, "מחר חודש"],
      ["איכה (תשל\"א)", null, "איכה"],
      ["וידבר אלקים אל משה (תשל\"ב)", null, "וידבר אלקים אל משה"],
      ["אך בגורל (תשל\"ה)", null, "אך בגורל"],
      ["ציון במשפט תפדה (א) (תשל\"ה)", null, "ציון במשפט תפדה (א)"],
      ["ציון במשפט תפדה (ב) (תשל\"ה)", null, "ציון במשפט תפדה (ב)"],
      ["שובה ישראל (תשל\"ו)", null, "שובה ישראל (תשל\"ו)"],
      ["בסוכות תשבו (תשל\"ו)", null, "בסוכות תשבו (תשל\"ו)"],
      ["נתת ליראיך (תשל\"ו)", null, "נתת ליראיך"],
      ["וה׳ אמר המכסה (תשל\"ז)", null, "וה׳ אמר המכסה"],
      ["באתי לגני (תשל\"ז)", null, "באתי לגני (תשל\"ז)"],
      ["הנני ממטיר לכם (תשל\"ז)", null, "הנני ממטיר לכם"],
      ["בסוכות תשבו (תשל\"ח)", null, "בסוכות תשבו (תשל\"ח)"],
      ["להבין ענין שמחת תורה (תשל\"ח)", null, "להבין ענין שמחת תורה"],
      ["בראשית ברא אלקים (תשל\"ח)", null, "בראשית ברא אלקים"],
      ["מים רבים (תשל\"ח)", null],
      ["ויאמר ה׳ אל אברם (תשל\"ח)", null, "ויאמר ה׳ אל אברם"],
      ["ואברהם זקן (תשל\"ח)", null, "ואברהם זקן (תשל\"ח)"],
      ["יהודה אתה (תשל\"ח)", null, "יהודה אתה"],
      ["ואלה המשפטים (תשל\"ח)", null, "ואלה המשפטים"],
      ["וקבל היהודים (תשל\"ח)", null, "וקבל היהודים"],
      ["אתם נצבים (תשל\"ט)", null, "אתם נצבים (תשל\"ט)"],
      ["וביום שמחתכם (תש\"מ)", null, "וביום שמחתכם"],
      ["שובה ישראל (תש\"מ)", null, "שובה ישראל (תש\"מ)"],
      ["בסוכות תשבו (תש\"מ)", null, "בסוכות תשבו (תש\"מ)"],
      ["ביום השמיני עצרת (תש\"מ)", null, "ביום השמיני עצרת"],
      ["באתי לגני (תש\"מ)", null, "באתי לגני (תש\"מ)"],
      ["זה יתנו (תש\"מ)", null],
      ["פדה בשלום (תשמ\"א)", null, "פדה בשלום (תשמ\"א)"],
      ["כנשר יעיר קנו (תשמ\"ב)", null, "כנשר יעיר קנו (תשמ\"ב)"],
      ["אתה אחד (תשמ\"ב)", null, "אתה אחד (תשמ\"ב)"],
      ["יום טוב של ראש השנה (תשמ\"ג)", null, "יום טוב של ראש השנה"],
      ["אדון עולם (תשמ\"ג)", null, "אדון עולם"],
      ["וחג האסיף (תשמ\"ג)", null, "וחג האסיף"],
      ["ואברהם זקן (תשמ\"ו)", null, "ואברהם זקן (תשמ\"ו)"],
      ["אתה הראת (תשמ\"ו)", null, "אתה הראת"],
      ["אני לדודי (תשמ\"ו)", null, "אני לדודי"],
      ["תקעו (תשמ\"ז)", null],
      ["אלה מסעי (תשי\"ג)", null, "אלה מסעי"],
      ["הללוי׳ (תשט\"ז)", null, "הללוי׳"],
      ["ושמתי כדכד (תשט\"ז)", null, "ושמתי כדכד"],
      ["אתם נצבים (תשט\"ז)", null, "אתם נצבים (תשט\"ז)"],
      ["כנשר יעיר קנו (תשכ\"ב)", null, "כנשר יעיר קנו (תשכ\"ב)"],
      ["פדה בשלום (תשכ\"ו)", null, "פדה בשלום (תשכ\"ו)"],
      ["שיחה בביאור פדה בשלום (תשכ\"ו)", null, "שיחה בביאור פדה בשלום (תשכ\"ו)"],
      ["וישב יעקב (תשכ\"ז)", null, "וישב יעקב"],
      ["הפך ים ליבשה (תשכ\"ז)", null, "הפך ים ליבשה"],
      ["פדה בשלום (תשל\"א)", null, "פדה בשלום (תשל\"א)"],
      ["וידבר אלקים (תשל\"א)", null, "וידבר אלקים (תשל\"א)"],
      ["אתה אחד (תשל\"ב)", null, "אתה אחד (תשל\"ב)"],
    ],
    [
      ["פדה בשלום (תשל\"ח)", "קונטרס י״ט כסלו שנת תשמ״ז", "פדה בשלום (תשל\"ח)"],
      ["ת״ר מצות נר חנוכה (תשל\"ח)", "קונטרס חנוכה שנת תשמ״ז", "ת״ר מצות נר חנוכה"],
      ["מצותה משתשקע החמה (תשל\"ח)", "קונטרס חנוכה שנת תשמ״ז", "מצותה משתשקע החמה"],
      ["כימי צאתך מארץ מצרים (תשמ\"ב)", "קונטרס י״א ניסן שנת תשמ״ז", "כימי צאתך מארץ מצרים"],
      ["ונחה עליו (תשכ\"ה)", "קונטרס אחרון של פסח שנת תשמ״ז", "ונחה עליו (תשכ\"ה)"],
      ["ה׳ לי בעוזרי (תשי\"ד)", "קונטרס חג הגאולה י״ב–י״ג תמוז שנת תשמ״ז", "ה׳ לי בעוזרי"],
      ["והיה עקב (תשכ\"ז)", "קונטרס כ״ף מנחם-אב שנת תשמ״ז", "והיה עקב"],
      ["שמח תשמח (תשמ\"א)", "קונטרס י״ג אלול שנת תשמ״ז", "שמח תשמח"],
      ["את ה׳ האמרת (תש\"ל)", "קונטרס ח״י אלול שנת תשמ״ז", "את ה׳ האמרת"],
      ["זה היום (תשמ\"א)", "קונטרס ראש השנה שנת תשמ״ח", "זה היום"],
      ["שיר המעלות (תשמ\"ח)", null, "שיר המעלות"],
      ["בסוכות תשבו (תשמ\"א)", "קונטרס חג הסוכות שנת תשמ״ח", "בסוכות תשבו"],
      ["ביום השמיני שלח (תשמ\"א)", "קונטרס שמע״צ–שמח״ת שנת תשמ״ח", "ביום השמיני שלח"],
      ["ויהיו חיי שרה (תשמ\"א)", "קונטרס כ׳ מרחשון שנת תשמ״ח", "ויהיו חיי שרה"],
      ["ושבתי בשלום (תשל\"ח)", "קונטרס ר״ח כסלו שנת תשמ״ח", "ושבתי בשלום"],
      ["פדה בשלום (תשמ\"א)", "קונטרס ט׳–י׳ כסלו שנת תשמ״ח", "פדה בשלום (תשמ\"א)"],
      ["וכל בניך (תשמ\"א)", "קונטרס י״ד כסלו שנת תשמ״ח", "וכל בניך"],
      ["שלום רב (תשל\"ח)", "קונטרס י״ט כסלו שנת תשמ״ח", "שלום רב"],
      ["ברוך שעשה נסים (תשמ\"ג)", "קונטרס חנוכה שנת תשמ״ח", "ברוך שעשה נסים"],
      ["ועבדי דוד (תשמ\"ו)", null, "ועבדי דוד"],
      ["היושבת בגנים (תשי\"ג)", "קונטרס כ״ד טבת שנת תשמ״ח", "היושבת בגנים"],
      ["באתי לגני (תשכ\"ח)", "קונטרס י׳ שבט שנת תשמ״ח", "באתי לגני (תשכ\"ח)"],
      ["באתי לגני (תשמ\"ח)", null, "באתי לגני (תשמ\"ח)"],
      ["בלילה ההוא (תשד\"מ)", "קונטרס פורים שנת תשמ״ח", "בלילה ההוא"],
      ["בלע המות (תשכ\"ה)", "קונטרס כ״א אדר שנת תשמ״ח", "בלע המות"],
      ["החודש הזה (תשמ\"ז)", "קונטרס ב׳ ניסן שנת תשמ״ח", "החודש הזה"],
      ["ונחה עליו (תשי\"ד)", "קונטרס אחרון של פסח שנת תשמ״ח", "ונחה עליו (תשי\"ד)"],
      ["להבין ענין רשב״י (תשמ\"ה)", "קונטרס ל״ג בעומר שנת תשמ״ח", "להבין ענין רשב״י"],
      ["וישלח יהושע (תשל\"ו)", "קונטרס כ״ח סיון שנת תשמ״ח", "וישלח יהושע"],
      ["ציון במשפט (תשמ\"א)", "קונטרס שבת חזון שנת תשמ״ח", "ציון במשפט"],
      ["ועתה ישראל (תשל\"ד)", "קונטרס כ״ף מנחם-אב שנת תשמ״ח", "ועתה ישראל"],
    ],
    [
      ["זה היום תחלת מעשיך (תשמ\"ב)", "קונטרס ראש השנה שנת תשמ״ט", "זה היום תחלת מעשיך"],
      ["שובה ישראל (תשמ\"א)", "קונטרס שבת תשובה–ו׳ תשרי שנת תשמ״ט", "שובה ישראל"],
      ["פדה בשלום (תשל\"ט)", "קונטרס ט׳–יו״ד כסלו שנת תשמ״ט", "פדה בשלום"],
      ["להבין ענין תחיית המתים (תשמ\"ו)", "קונטרס כ״א טבת שנת תשמ״ט", "להבין ענין תחיית המתים"],
      ["באתי לגני (תשכ\"ט)", "קונטרס יו״ד שבט שנת תשמ״ט", "באתי לגני (תשכ\"ט)"],
      ["באתי לגני (תשל\"ח)", "קונטרס כ״ב שבט שנת תשמ״ט", "באתי לגני (תשל\"ח)"],
      ["וקבל היהודים (תשי\"א)", "קונטרס פורים שנת תשמ״ט", "וקבל היהודים"],
      ["החודש הזה (תשל\"ט)", "קונטרס פרשת החודש–כ״ה אדר שנת תשמ״ט", "החודש הזה"],
      ["אשה כי תזריע (תשכ\"ה)", "קונטרס ב׳ ניסן שנת תשמ״ט", "אשה כי תזריע"],
      ["ביום עשתי עשר יום (תשל\"א)", "קונטרס י״א ניסן שנת תשמ״ט", "ביום עשתי עשר יום"],
      ["מצה זו (תשמ\"ט)", null, "מצה זו"],
      ["כימי צאתך מארץ מצרים (תשל\"ט)", "קונטרס אחרון של פסח שנת תשמ״ט", "כימי צאתך מארץ מצרים"],
      ["והחרים (תשמ\"ט)", null, "והחרים"],
      ["השמים כסאי (תשל\"ו)", "קונטרס ב׳ אייר שנת תשמ״ט", "השמים כסאי"],
      ["להבין ענין פסח שני (תשל\"ח)", "קונטרס פסח שני שנת תשמ״ט", "להבין ענין פסח שני"],
      ["פתח רבי שמעון (תשל\"ד)", "קונטרס ל״ג בעומר שנת תשמ״ט", "פתח רבי שמעון"],
      ["וידבר אלקים את כל הדברים האלה (תשכ\"ח)", "קונטרס חג השבועות שנת תשמ״ט", "וידבר אלקים את כל הדברים האלה"],
      ["אנכי ה׳ אלקיך (תשמ\"ט)", null, "אנכי ה׳ אלקיך"],
      ["בהעלותך את הנרות (תשל\"ד)", "קונטרס ט״ו סיון שנת תשמ״ט", "בהעלותך את הנרות"],
      ["ועתה יגדל נא (תשי\"ט)", "קונטרס כ״ח סיון שנת תשמ״ט", "ועתה יגדל נא"],
      ["השם נפשנו בחיים (תשי\"ח)", "קונטרס ג׳ תמוז שנת תשמ״ט", "השם נפשנו בחיים"],
      ["זה היום עשה ה׳ (תשל\"ח)", "קונטרס חג הגאולה י״ב–י״ג תמוז שנת תשמ״ט", "זה היום עשה ה׳"],
      ["וחזקת והיית לאיש (תשכ\"ח)", "קונטרס י״ט תמוז שנת תשמ״ט", "וחזקת והיית לאיש"],
      ["ציון במשפט תפדה (תשל\"ו)", "קונטרס שבת חזון שנת תשמ״ט", "ציון במשפט תפדה"],
      ["לא היו ימים טובים לישראל כחמשה עשר באב (תשל\"ה)", "קונטרס ט״ו באב שנת תשמ״ט", "לא היו ימים טובים לישראל כחמשה עשר באב"],
      ["ועתה ישראל (תשכ\"ז)", "קונטרס כ״ף מנחם-אב שנת תשמ״ט", "ועתה ישראל"],
      ["אני לדודי ודודי לי (תשל\"ב)", "קונטרס ראש חודש אלול שנת תשמ״ט", "אני לדודי ודודי לי"],
      ["קומי אורי (תשל\"ג)", "קונטרס ח״י אלול שנת תשמ״ט", "קומי אורי"],
      ["לך אמר לבי (תש\"כ)", "קונטרס ג׳ דסליחות שנת תשמ״ט", "לך אמר לבי"],
      ["יום טוב של ראש השנה (תשל\"ג)", "קונטרס כ״ט אלול תשמ״ט – ראש השנה תש״נ", "יום טוב של ראש השנה"],
    ],
    [
      ["שובה ישראל (ו׳ תשרי תשל\"ד)", "קונטרס וא״ו תשרי שנת תש״נ", "שובה ישראל (ו׳ תשרי תשל\"ז)"],
      ["שובה ישראל (שבת תשובה תשל\"ז)", "קונטרס שבת תשובה–מוצאי יום הכיפורים שנת תש״נ"],
      ["ולקחתם לכם (תשל\"ט)", "קונטרס חג הסוכות שנת תש״נ", "ולקחתם לכם"],
      ["אתה הראת לדעת (תשל\"ז)", "קונטרס שמע״צ ושמח״ת שנת תש״נ", "אתה הראת לדעת"],
      ["ואשה אחת (תשמ\"ו)", "קונטרס כ״ף מרחשון שנת תש״נ", "ואשה אחת"],
      ["ואברהם זקן (תשל\"ז)", "קונטרס כ״ה מרחשון שנת תש״נ", "ואברהם זקן"],
      ["ויתן לך האלקים (תשכ\"ח)", "קונטרס ר״ח כסלו שנת תש״נ", "ויתן לך האלקים"],
      ["אתה אחד (תשכ\"ט)", "קונטרס ט׳–יו״ד כסלו שנת תש״נ", "אתה אחד"],
      ["אשר ברא ששון ושמחה (תשל\"ט)", "קונטרס י״ד כסלו שנת תש״נ", "אשר ברא ששון ושמחה"],
      ["אמר ר׳ אושעיא כו׳ צדקת פרזונו (תשל\"ט)", "קונטרס י״ט כסלו שנת תש״נ", "אמר ר׳ אושעיא כו׳ צדקת פרזונו"],
      ["ואתה ברחמיך הרבים (תשמ\"ח)", "קונטרס חנוכה שנת תש״נ", "ואתה ברחמיך הרבים"],
      ["ביום השמיני (תשמ\"ו)", "קונטרס זאת חנוכה שנת תש״נ", "ביום השמיני"],
      ["ויגש אליו יהודה (תשל\"ו)", "קונטרס ה׳ טבת שנת תש״נ", "ויגש אליו יהודה"],
      ["הבאים ישרש יעקב (תשמ\"ח)", "קונטרס כ״ד טבת שנת תש״נ", "הבאים ישרש יעקב"],
      ["באתי לגני (תש\"ל)", "קונטרס יו״ד שבט שנת תש״נ", "באתי לגני"],
      ["בחודש השלישי (ט״ו בשבט) (תשל\"ד)", "קונטרס כ״ב שבט שנת תש״נ", "בחודש השלישי (ט״ו בשבט)"],
      ["הדרן על סדר הלימוד ליארצייט", "קונטרס כ״ב שבט שנת תש״נ"],
      ["כל ישראל יש להם חלק לעולם הבא (תשל\"ג)", null, "כל ישראל יש להם חלק לעולם הבא"],
      ["בלילה ההוא (תשכ\"ה)", "קונטרס פורים שנת תש״נ", "בלילה ההוא"],
      ["החודש הזה לכם (תשל\"ה)", "קונטרס כ״ה אדר שנת תש״נ", "החודש הזה לכם"],
      ["ויקרא אל משה (תשל\"ב)", "קונטרס ב׳ ניסן שנת תש״נ", "ויקרא אל משה"],
      ["כי ישאלך בנך (תשל\"ח)", "קונטרס י״א ניסן שנת תש״נ", "כי ישאלך בנך"],
      ["כימי צאתך (תשי\"ב)", "קונטרס אחרון של פסח שנת תש״נ", "כימי צאתך"],
      ["גן נעול אחותי כלה (תשמ\"ז)", "קונטרס ב׳ אייר שנת תש״נ", "גן נעול אחותי כלה"],
      ["ונקדשתי בתוך בני ישראל (תשכ\"ה)", "קונטרס י״ג אייר שנת תש״נ", "ונקדשתי בתוך בני ישראל"],
      ["שיר המעלות לדוד הנה מה טוב (תשכ\"ב)", "קונטרס ל״ג בעומר שנת תש״נ", "שיר המעלות לדוד הנה מה טוב"],
      ["בחודש השלישי (ר״ח סיון) (תשכ\"ט)", "קונטרס ר״ח סיון שנת תש״נ", "בחודש השלישי (ר״ח סיון)"],
      ["וידבר אלקים את כל הדברים האלה (תשכ\"ט)", "קונטרס חג השבועות שנת תש״נ", "וידבר אלקים את כל הדברים האלה"],
      ["רני ושמחי בת ציון (תשכ\"ז)", "קונטרס ט״ו סיון שנת תש״נ", "רני ושמחי בת ציון"],
      ["הנה פרח מטה אהרן (תשל\"ג)", "קונטרס כ״ח סיון שנת תש״נ", "הנה פרח מטה אהרן"],
      ["יהי ה׳ אלקינו עמנו (תשכ\"ד)", "קונטרס ג׳ תמוז שנת תש״נ", "יהי ה׳ אלקינו עמנו"],
      ["עשרה שיושבין ועוסקים בתורה (י״ג תמוז) (תשמ\"ב)", "קונטרס חג הגאולה י״ב–י״ג תמוז שנת תש״נ", "עשרה שיושבין ועוסקים בתורה (י״ג תמוז)"],
      ["עשרה שיושבין ועוסקים בתורה (ט״ו תמוז תשמ\"ב)", "קונטרס י״ט תמוז שנת תש״נ", "עשרה שיושבין ועוסקים בתורה (תשמ\"ב)"],
      ["גדול יהי׳ כבוד הבית הזה (תשכ\"ב)", "קונטרס שבת נחמו שנת תש״נ", "גדול יהי׳ כבוד הבית הזה"],
      ["לא היו ימים טובים לישראל כחמשה עשר באב (תשמ\"ז)", "קונטרס ט״ו באב שנת תש״נ", "לא היו ימים טובים לישראל כחמשה עשר באב"],
      ["ויענך וירעיבך ויאכילך (תשכ\"ג)", "קונטרס כ״ף מנחם-אב שנת תש״נ", "ויענך וירעיבך ויאכילך"],
      ["אני לדודי ודודי לי (תשכ\"ו)", "קונטרס ר״ח אלול שנת תש״נ", "אני לדודי ודודי לי"],
      ["השקיפה ממעון קדשך (תשכ\"ז)", "קונטרס ח״י אלול שנת תש״נ", "השקיפה ממעון קדשך"],
      ["על שלשה דברים העולם עומד (תשי\"ד)", "קונטרס כ״א אלול שנת תש״נ", "על שלשה דברים העולם עומד"],
    ],
    [
      ["יבחר לנו את נחלתינו (תשכ\"ג)", "קונטרס ראש השנה שנת תנש״א", "יבחר לנו את נחלתינו"],
      ["וכל אדם לא יהי׳ באוהל מועד (תשכ\"ג)", "קונטרס וא״ו תשרי שנת תנש״א", "וכל אדם לא יהי׳ באוהל מועד"],
      ["בסוכות תשבו (תשכ\"ג)", "קונטרס חג הסוכות שנת תנש״א", "בסוכות תשבו"],
      ["תורה צוה לנו משה (תשכ\"ג)", "קונטרס שמע״צ ושמח״ת שנת תנש״א", "תורה צוה לנו משה"],
      ["אלה תולדות נח (תנש\"א)", null, "אלה תולדות נח"],
      ["ויהיו חיי שרה (כ׳ מרחשון) (תשמ\"ה)", "קונטרס כ״ף מרחשון שנת תנש״א", "ויהיו חיי שרה (כ׳ מרחשון)"],
      ["ויהיו חיי שרה (תנש\"א)", null, "ויהיו חיי שרה (תנש\"א)"],
      ["ויזרע יצחק (תשכ\"ו)", "קונטרס ר״ח כסלו שנת תנש״א"],
      ["פדה בשלום (תשמ\"ו)", "קונטרס ט׳–יו״ד כסלו שנת תנש״א"],
      ["מרגלא בפומי׳ דרבא (תש\"מ)", "קונטרס י״ד כסלו שנת תנש״א", "מרגלא בפומי׳ דרבא"],
      ["פתח אליהו (תשט\"ו)", "קונטרס י״ט כסלו שנת תנש״א", "פתח אליהו"],
      ["ברוך שעשה נסים (תשט\"ו)", "קונטרס חנוכה שנת תנש״א", "ברוך שעשה נסים"],
      ["ויגש אליו יהודה (תשכ\"ה)", "קונטרס ה׳ טבת שנת תנש״א", "ויגש אליו יהודה"],
      ["וארא אל אברהם (תשל\"ה)", "קונטרס כ״ד טבת שנת תנש״א", "וארא אל אברהם"],
      ["באתי לגני (תשל\"א)", "קונטרס יו״ד שבט שנת תנש״א", "באתי לגני"],
      ["ארבעה ראשי שנים הם (תשל\"א)", "קונטרס ט״ו בשבט שנת תנש״א", "ארבעה ראשי שנים הם"],
      ["כי תשא (תשל\"א)", "קונטרס כ״ב שבט שנת תנש״א", "כי תשא"],
      ["על כן קראו לימים האלה פורים (תשי\"ג)", "קונטרס פורים שנת תנש״א", "על כן קראו לימים האלה פורים"],
      ["אלה פקודי (תש\"ל)", "קונטרס כ״ה אדר שנת תנש״א", "אלה פקודי"],
      ["ביום השני הקריב (תשל\"ב)", "קונטרס ב׳ ניסן שנת תנש״א", "ביום השני הקריב"],
      ["תפלה למשה (תשכ\"ט)", "קונטרס י״א ניסן שנת תנש״א", "תפלה למשה"],
      ["אשרי תבחר ותקרב (תשט\"ז)", "קונטרס ח״י ניסן שנת תנש״א", "אשרי תבחר ותקרב"],
      ["ויאמר גו׳ מחר חודש (תשכ\"ח)", "קונטרס ב׳ אייר שנת תנש״א", "ויאמר גו׳ מחר חודש"],
      ["דבר אל כל עדת בני ישראל קדושים תהיו (תשכ\"א)", "קונטרס י״ג אייר שנת תנש״א", "דבר אל כל עדת בני ישראל קדושים תהיו"],
      ["גל עיני ואביטה נפלאות מתורתך (תשל\"ז)", "קונטרס ל״ג בעומר שנת תנש״א"],
      ["בשעה שעלה משה למרום (תשכ\"ה)", "קונטרס חג השבועות שנת תנש״א", "בשעה שעלה משה למרום"],
      ["בהעלותך את הנרות (תשכ\"ט)", "קונטרס ט״ז סיון שנת תנש״א", "בהעלותך את הנרות"],
      ["כימי צאתך מארץ מצרים אראנו נפלאות (תשל\"ח)", "קונטרס כ״ח סיון שנת תנש״א", "כימי צאתך מארץ מצרים אראנו נפלאות"],
      ["וידבר גו׳ זאת חוקת התורה (תשכ\"ט)", "קונטרס חג הגאולה י״ב–י״ג תמוז שנת תנש״א", "וידבר גו׳ זאת חוקת התורה"],
      ["קץ שם לחושך (תשכ\"ד)", "קונטרס חמשה עשר באב שנת תנש״א", "קץ שם לחושך"],
      ["ועתה ישראל (תשכ\"ח)", "קונטרס כ״ף מנחם-אב שנת תנש״א", "ועתה ישראל"],
    ],
    [
      ["והיה ביום ההוא יתקע בשופר גדול (תשכ\"ח)", "קונטרס ראש השנה שנת תשנ״ב", "והיה ביום ההוא יתקע בשופר גדול"],
      ["ויהיו חיי שרה (תש\"ל)", "קונטרס כ״ף מרחשון שנת תשנ״ב", "ויהיו חיי שרה"],
      ["ויאמר לו יהונתן מחר חודש (תשמ\"ה)", "קונטרס ר״ח כסלו שנת תשנ״ב", "ויאמר לו יהונתן מחר חודש"],
      ["פדה בשלום (תשכ\"ב)", "קונטרס יו״ד–י״ד כסלו שנת תשנ״ב", "פדה בשלום (תשכ\"ב)"],
      ["פדה בשלום (תשכ\"ו)", "קונטרס י״ט כסלו שנת תשנ״ב", "פדה בשלום (תשכ\"ו)"],
      ["משיחות ש״פ וישב ומקץ תשכ״ו", "קונטרס י״ט כסלו שנת תשנ״ב"],
      ["להבין ענין נרות חנוכה (תשכ\"ו)", "קונטרס חנוכה שנת תשנ״ב", "להבין ענין נרות חנוכה"],
      ["ודוד עבדי נשיא להם לעולם (תשל\"ב)", "קונטרס ה׳ טבת שנת תשנ״ב", "ודוד עבדי נשיא להם לעולם"],
      ["באתי לגני (תשל\"ב)", "קונטרס יו״ד שבט שנת תשנ״ב", "באתי לגני"],
      ["ואלה המשפטים (תשמ\"א)", "קונטרס כ״ב שבט שנת תשנ״ב", "ואלה המשפטים"],
      ["הדרן על מסכתות ברכות ומועד קטן", "קונטרס כ״ב שבט שנת תשנ״ב"],
      ["ואתה תצוה (תשמ\"א)", "קונטרס פורים קטן שנת תשנ״ב", "ואתה תצוה"],
    ],
  ];
  const melukatContents = melukatEntries.map(entries => entries.map(([title]) => title));

  // Short and alternate archive titles for entries in the printed index, by volume.
  const melukatAliases = [
    { "בראשית ברא": "בראשית ברא אלקים", "להבין ענין התורה": "להבין ענין שמחת תורה" },
    { "והי׳ עקב": "והיה עקב", "ציון במשפט תפדה": "ציון במשפט", "החודש הזה לכם": "החודש הזה",
      "החודש": "החודש הזה", "ונחה": "ונחה עליו" },
    { "החודש הזה לכם": "החודש הזה", "אני לדודי": "אני לדודי ודודי לי",
      "וידבר אלקים": "וידבר אלקים את כל הדברים האלה", "לא היו ימים טובים": "לא היו ימים טובים לישראל כחמשה עשר באב",
      "השם נפשנו": "השם נפשנו בחיים", "וחזקת": "וחזקת והיית לאיש", "לך אמר ליבי": "לך אמר לבי",
      "ציון במשפט": "ציון במשפט תפדה" },
    { "גדול יהי׳ כבוד הבית": "גדול יהי׳ כבוד הבית הזה", "אני לדודי": "אני לדודי ודודי לי",
      "וידבר אלקים": "וידבר אלקים את כל הדברים האלה", "כל ישראל": "כל ישראל יש להם חלק לעולם הבא",
      "והנה פרח מטה אהרן": "הנה פרח מטה אהרן", "אתה הראית לדעת": "אתה הראת לדעת",
      "על שלשה דברים": "על שלשה דברים העולם עומד", "על שלושה דברים": "על שלשה דברים העולם עומד",
      "ועתה ברחמיך הרבים": "ואתה ברחמיך הרבים", "ויענך וירעיבך": "ויענך וירעיבך ויאכילך",
      "שיר המעלות הנה מה טוב": "שיר המעלות לדוד הנה מה טוב", "הדרן (יארצייט)": "הדרן על סדר הלימוד ליארצייט",
      "השקיפה": "השקיפה ממעון קדשך", "ויקרא משה": "ויקרא אל משה", "ויתן לך": "ויתן לך האלקים",
      "יהי ה׳ אלקינו": "יהי ה׳ אלקינו עמנו", "אמר ר׳ אושעיא": "אמר ר׳ אושעיא כו׳ צדקת פרזונו", "אמר רב אושעיא": "אמר ר׳ אושעיא כו׳ צדקת פרזונו",
      "ונקדשתי": "ונקדשתי בתוך בני ישראל", "אשר ברא": "אשר ברא ששון ושמחה", "גן נעול": "גן נעול אחותי כלה" },
    { "יבחר לנו": "יבחר לנו את נחלתינו", "זאת חוקת התורה": "וידבר גו׳ זאת חוקת התורה",
      "קדושים תהיו": "דבר אל כל עדת בני ישראל קדושים תהיו", "גל עיני": "גל עיני ואביטה נפלאות מתורתך",
      "על כן קראו לימים וכו׳": "על כן קראו לימים האלה פורים", "על כן קראו": "על כן קראו לימים האלה פורים",
      "בשעה שעלה משה": "בשעה שעלה משה למרום", "ויאמר לו יהונתן": "ויאמר גו׳ מחר חודש",
      "כימי צאתך": "כימי צאתך מארץ מצרים אראנו נפלאות", "ביום השני": "ביום השני הקריב",
      "וכל אדם": "וכל אדם לא יהי׳ באוהל מועד", "תורה צוה": "תורה צוה לנו משה" },
    { "ודוד עבדי": "ודוד עבדי נשיא להם לעולם", "ויאמר לו יהונתן": "ויאמר לו יהונתן מחר חודש",
      "והיה ביום ההוא יתקע": "והיה ביום ההוא יתקע בשופר גדול", "והיה ביום ההוא": "והיה ביום ההוא יתקע בשופר גדול" },
  ].map(entries => new Map(Object.entries(entries).map(([alias, title]) => [normSearchText(alias), normSearchText(title)])));

  const MELUKAT_YEAR_PATTERN = /(?:^|[\s(–—-])(ת[אשנ][א-ת]{0,2}["״'׳][א-ת])(?=[)\s]|$)/;
  const _melukatSectionIndexes = [];
  function melukatYearKey(text) {
    const year = text.match(MELUKAT_YEAR_PATTERN)?.[1].replace(/["״'׳]/g, "");
    if (year === "תשמד") return "תשדמ";
    if (year === "תשנא") return "תנשא";
    return year || "";
  }
  function getMelukatSectionIndex(index) {
    if (_melukatSectionIndexes[index]) return _melukatSectionIndexes[index];
    const entries = melukatEntries[index];
    if (!entries) return null;
    const exactMap = new Map();
    const byKeyYear = new Map();
    const byKeyNoYear = new Map();
    const addUnique = (map, key, heading) => {
      if (!map.has(key)) map.set(key, heading);
      else if (map.get(key) !== heading) map.set(key, null);
    };
    for (let i = 0; i < entries.length; i++) {
      const [heading, , previous] = entries[i];
      addUnique(exactMap, normSearchText(heading), heading);
      const base = normSearchText(heading.replace(MELUKAT_YEAR_PATTERN, ""));
      const disc = normSearchText(heading.replace(/\([^()]*\)/g, "").replace(MELUKAT_YEAR_PATTERN, ""));
      const prevBase = previous ? normSearchText(previous.replace(MELUKAT_YEAR_PATTERN, "")) : "";
      const yr = melukatYearKey(heading);
      const keys = new Set([base, disc]);
      if (prevBase) keys.add(prevBase);
      keys.forEach((k) => {
        addUnique(byKeyNoYear, k, heading);
        if (yr) addUnique(byKeyYear, `${k}\0${yr}`, heading);
      });
    }
    const idxObj = { exactMap, byKeyYear, byKeyNoYear, cache: new Map() };
    _melukatSectionIndexes[index] = idxObj;
    return idxObj;
  }

  function melukatSection(volume, label) {
    const index = melukatVolumes.indexOf(volume);
    const idxObj = index >= 0 ? getMelukatSectionIndex(index) : null;
    if (!idxObj || !label) return label;
    const cached = idxObj.cache.get(label);
    if (cached !== undefined) return cached;
    const normalized = normSearchText(label);
    const exactHit = idxObj.exactMap.get(normalized);
    let result;
    if (exactHit) {
      result = exactHit;
    } else if (index === 2 && normalized === "זה היום עשה ה תשמב") {
      // Both openings occur in volume III. The archive also uses the second as a label for the 5742 discourse.
      result = melukatContents[2][0];
    } else {
      const sourceTitle = normSearchText(label.replace(MELUKAT_YEAR_PATTERN, ""));
      const title = melukatAliases[index].get(sourceTitle) || sourceTitle;
      const year = melukatYearKey(label);
      const hit = year
        ? idxObj.byKeyYear.get(`${title}\0${year}`)
        : idxObj.byKeyNoYear.get(title);
      result = hit || label;
    }
    if (idxObj.cache.size < 5000) idxObj.cache.set(label, result);
    return result;
  }

  function melukatRecordingSection(item, volume, label) {
    // These source series identify a particular printing by repertory number or by part.
    const index = melukatVolumes.indexOf(volume);
    const positions = {
      "gd_lig_(Milukat 4-Ligirsa)_בחודש השלישי": [3, 16],
      "gd_lig_(Milukat 4-Ligirsa)_עשרה שיושבין": [3, 33],
      "gd_lig_(Milukat 5-Ligirsa)_ויהיו חיי שרה": [4, 7],
    };
    const position = Object.hasOwn(positions, item.gid) ? positions[item.gid] : null;
    if (position?.[0] === index) return melukatContents[index][position[1] - 1];
    if (index === 3 && /^עשרה שיושבין \(הב['׳]\)/.test(label)) return melukatContents[3][32];

    const matched = melukatSection(volume, label);
    if (matched !== label || melukatContents[index]?.includes(label)) return matched;
    // The archive's discourse year is stored separately from the recording date.
    if (item.y?.length !== 1) return label;
    const dated = `${label} - ${item.y[0]}`;
    const datedMatch = melukatSection(volume, dated);
    return datedMatch === dated ? label : datedMatch;
  }

  function melukatIssue(volume, label) {
    return melukatEntries[melukatVolumes.indexOf(volume)]?.find(([title]) => title === label)?.[1] || "";
  }

  // Printed titles and opening pages, transcribed in volume order.
  // Text cross-reference: https://github.com/zmabraham/likkutei-sichos-wiki/tree/main/content/volumes
  // Catalogue cross-reference: https://chassidushub.org/likkutei-sichos?lang=he
  // Scans: https://drive.google.com/drive/folders/18ZT9YZtpBslNz_Ooo1AW1jK7bNEcigzu
  const sichosContents = [
    [
      ["בראשית", 1], ["נח", 4], ["לך לך", 15], ["וירא", 23],
      ["חיי שרה", 31], ["תולדות", 45], ["ויצא", 60], ["וישלח — י״ט כסלו", 68],
      ["וישב — חנוכה", 76], ["מקץ — שבת חנוכה", 85], ["חנוכה", 89], ["ויגש", 94],
      ["ויחי", 102], ["שמות", 111], ["וארא", 119], ["בא — יו״ד שבט", 127],
      ["יו״ד שבט", 132], ["בשלח — ט״ו בשבט", 139], ["ט״ו בשבט", 146], ["יתרו", 148],
      ["משפטים", 155], ["תרומה", 162], ["תצוה — פורים קטן", 170], ["פורים קטן", 175],
      ["כי תשא", 178], ["ויקהל", 187], ["אדר", 194], ["פקודי", 195],
      ["ויקרא", 205], ["פרשת זכור", 208], ["פורים", 213], ["צו", 217],
      ["שמיני", 222], ["תזריע", 231], ["מצורע", 239], ["שבת הגדול", 242],
      ["חג הפסח", 244], ["אחרי מות", 253], ["קדושים", 260], ["אמור", 263],
      ["בהר", 273], ["בחוקותי-ל״ג בעומר", 281],
    ],
    [
      ["במדבר", 293], ["חג השבועות", 301], ["נשא", 311], ["בהעלותך", 314],
      ["שלח", 320], ["קרח", 326], ["חוקת", 331], ["בלק", 337],
      ["פנחס", 342], ["מטות ומסעי", 348], ["דברים", 357], ["ואתחנן", 363],
      ["עקב", 371], ["ראה", 375], ["שופטים", 380], ["כי תצא", 384],
      ["כי תבוא", 390], ["נצבים", 398], ["ראש השנה", 405], ["וילך", 407],
      ["שבת תשובה", 409], ["האזינו", 415], ["חג הסוכות", 417], ["שמיני עצרת-שמחת תורה", 433],
      ["הוספות - שיחות — א", 443], ["הוספות - שיחות — ב", 452], ["הוספות - שיחות — ג", 453], ["הוספות - שיחות — ד", 462],
      ["הוספות - שיחות — ה", 463], ["הוספות - שיחות — ו", 478], ["הוספות - שיחות — ז", 481], ["הוספות - שיחות — ח", 487],
      ["הוספות - שיחות — ט", 489], ["הוספות - שיחות — י", 494], ["הוספות - שיחות — יא", 514], ["הוספות - שיחות — יב", 518],
      ["הוספות - שיחות — יג", 519], ["הוספות - שיחות — יד", 529], ["הוספות - שיחות — טו", 532], ["הוספות - שיחות — טז", 533],
      ["הוספות - שיחות — יז", 539], ["הוספות - שיחות — יח", 547], ["הוספות - שיחות — יט", 553], ["הוספות - שיחות — כ", 557],
      ["הוספות - שיחות — כא", 560], ["הוספות - שיחות — כב", 581], ["הוספות - שיחות — כג", 588], ["הוספות - שיחות — כד", 589],
      ["הוספות - שיחות — כה", 609], ["הוספות - שיחות — כו", 612], ["הוספות - שיחות — כז", 615], ["הוספות - שיחות — כח", 616],
      ["הוספות - שיחות — כט", 617], ["הוספות - שיחות — ל", 622], ["הוספות - שיחות — לא", 632], ["הוספות - שיחות — לב", 636],
      ["הוספות - שיחות — לג", 641], ["הוספות - שיחות — לד", 644], ["הוספות - שיחות — לה", 646], ["הוספות - שיחות ומכתבים — א", 657],
      ["הוספות - שיחות ומכתבים — ב", 659], ["הוספות - שיחות ומכתבים — ג", 660], ["הוספות - שיחות ומכתבים — ד", 661], ["הוספות - שיחות ומכתבים — ה", 662],
      ["הוספות - שיחות ומכתבים — ו", 663], ["הוספות - שיחות ומכתבים — ז", 665], ["הוספות - שיחות ומכתבים — ח", 666], ["הוספות - שיחות ומכתבים — ט", 667],
      ["הוספות - שיחות ומכתבים — י", 668], ["הוספות - שיחות ומכתבים — יא", 671], ["הוספות - שיחות ומכתבים — יב", 673], ["הוספות - שיחות ומכתבים — יג", 674],
      ["הוספות - שיחות ומכתבים — יד", 676], ["הוספות - שיחות ומכתבים — טו", 677], ["הוספות - שיחות ומכתבים — טז", 678], ["הוספות - שיחות ומכתבים — יז", 679],
      ["הוספות - שיחות ומכתבים — יח", 682], ["הוספות - שיחות ומכתבים — יט", 684], ["הוספות - שיחות ומכתבים — כ", 685], ["הוספות - שיחות ומכתבים — כא", 687],
      ["הוספות - שיחות ומכתבים — כב", 689], ["הוספות - שיחות ומכתבים — כג", 691], ["הוספות - שיחות ומכתבים — כד", 692], ["הוספות - שיחות ומכתבים — כה", 694],
      ["הוספות - שיחות ומכתבים — כו", 695], ["הוספות - שיחות ומכתבים — כז", 696], ["הוספות - שיחות ומכתבים — כח", 697], ["הוספות - שיחות ומכתבים — כט", 698],
    ],
    [
      ["בראשית", 747], ["נח", 750], ["לך לך", 757], ["וירא", 765],
      ["חיי שרה", 772], ["תולדות", 780], ["ויצא", 787], ["וישלח", 795],
      ["י״ט כסלו", 799], ["וישב", 805], ["חנוכה", 810], ["מקץ", 819],
      ["ויגש", 823], ["ויחי", 831], ["שמות", 843], ["כ״ד טבת", 852],
      ["וארא", 854], ["בא", 864], ["יו״ד שבט", 872], ["בשלח", 876],
      ["יתרו", 887], ["משפטים", 895], ["תרומה", 902], ["תצוה", 910],
      ["פ' זכור", 913], ["פורים", 916], ["כי תשא", 923], ["ויקהל", 930],
      ["פקודי", 933], ["ויקרא", 939], ["צו", 948], ["שבת הגדול", 953],
      ["חג הפסח", 957], ["שביעי של פסח", 966], ["שמיני", 973], ["תזריע", 979],
      ["מצורע", 983], ["אחרי מות", 987], ["קדושים", 993], ["אמור", 995],
      ["ל״ג בעומר", 1002], ["בהר", 1007], ["בחוקותי", 1012], ["הוספה", 1016],
    ],
    [
      ["במדבר", 1019], ["חג השבועות", 1024], ["נשא", 1032], ["בהעלותך", 1035],
      ["שלח", 1041], ["קרח", 1048], ["חוקת", 1056], ["י״ב–י״ג תמוז", 1061],
      ["בלק", 1067], ["פנחס", 1070], ["מטות", 1076], ["מסעי", 1083],
      ["דברים", 1087], ["ואתחנן", 1092], ["עקב", 1098], ["כ״ף מנחם אב", 1103],
      ["ראה", 1108], ["שופטים", 1114], ["כי תצא", 1121], ["כי תבוא", 1130],
      ["ח״י אלול", 1136], ["נצבים", 1139], ["ראש השנה", 1144], ["וילך", 1148],
      ["יום הכיפורים", 1149], ["האזינו", 1154], ["חג הסוכות", 1159], ["שמחת תורה", 1165],
      ["פרקי אבות — פרק א׳", 1175], ["פרקי אבות — פרק ב׳", 1191], ["פרקי אבות — פרק ג׳", 1202], ["פרקי אבות — פרק ד׳", 1212],
      ["פרקי אבות — פרק ה׳", 1220], ["פרקי אבות — פרק ו׳", 1228], ["הוספות - שיחות ומכתבים — א", 1247], ["הוספות - שיחות ומכתבים — ב", 1248],
      ["הוספות - שיחות ומכתבים — ג", 1250], ["הוספות - שיחות ומכתבים — ד", 1251], ["הוספות - שיחות ומכתבים — ה", 1252], ["הוספות - שיחות ומכתבים — ו", 1257],
      ["הוספות - שיחות ומכתבים — ז", 1258], ["הוספות - שיחות ומכתבים — ח", 1259], ["הוספות - שיחות ומכתבים — ט", 1260], ["הוספות - שיחות ומכתבים — י", 1261],
      ["הוספות - שיחות ומכתבים — יא", 1263], ["הוספות - שיחות ומכתבים — יב", 1267], ["הוספות - שיחות ומכתבים — יג", 1270], ["הוספות - שיחות ומכתבים — יד", 1271],
      ["הוספות - שיחות ומכתבים — טו", 1273], ["הוספות - שיחות ומכתבים — טז", 1275], ["הוספות - שיחות ומכתבים — יז", 1276], ["הוספות - שיחות ומכתבים — יח", 1277],
      ["הוספות - שיחות ומכתבים — יט", 1278], ["הוספות - שיחות ומכתבים — כ", 1291], ["הוספות - שיחות ומכתבים — כא", 1292], ["הוספות - שיחות ומכתבים — כב", 1293],
      ["הוספות - שיחות ומכתבים — כג", 1294], ["הוספות - שיחות ומכתבים — כד", 1297], ["הוספות - שיחות ומכתבים — כה", 1298], ["הוספות - שיחות ומכתבים — כו", 1300],
      ["הוספות - שיחות ומכתבים — כז", 1301], ["הוספות - שיחות ומכתבים — כח", 1302], ["הוספות - שיחות ומכתבים — כט", 1304], ["הוספות - שיחות ומכתבים — ל", 1305],
      ["הוספות - שיחות ומכתבים — לא", 1306], ["הוספות - שיחות ומכתבים — לב", 1307], ["הוספות - שיחות ומכתבים — לג", 1311], ["הוספות - שיחות ומכתבים — לד", 1312],
      ["הוספות - שיחות ומכתבים — לה", 1313], ["הוספות - שיחות ומכתבים — לו", 1314], ["הוספות - שיחות ומכתבים — לז", 1316], ["הוספות - שיחות ומכתבים — לח", 1321],
      ["הוספות - שיחות ומכתבים — לט", 1327], ["הוספות - שיחות ומכתבים — מ", 1330], ["הוספות - שיחות ומכתבים — מא", 1333], ["הוספות - שיחות ומכתבים — מב", 1334],
      ["הוספות - שיחות ומכתבים — מג", 1335], ["הוספות - שיחות ומכתבים — מד", 1336], ["הוספות - שיחות ומכתבים — מה", 1339], ["הוספות - שיחות ומכתבים — מו", 1342],
      ["הוספות - שיחות ומכתבים — מז", 1350], ["הוספות - שיחות ומכתבים — מח", 1353], ["הוספות - שיחות ומכתבים — מט", 1354], ["הוספות - שיחות ומכתבים — נ", 1358],
      ["הוספות - שיחות ומכתבים — נא", 1359], ["הוספות - שיחות ומכתבים — נב", 1360], ["הוספות - שיחות ומכתבים — נג", 1361], ["הוספות - שיחות ומכתבים — נד", 1363],
      ["הוספות - שיחות ומכתבים — נה", 1365], ["הוספות - שיחות ומכתבים — נו", 1367], ["הוספות - שיחות ומכתבים — נז", 1369],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 16], ["בראשית — שיחה ג", 24], ["נח — שיחה א", 36],
      ["נח — שיחה ב", 47], ["לך לך — שיחה א", 57], ["לך לך — שיחה ב", 68], ["וירא", 77],
      ["כ' מרחשון", 86], ["חיי שרה — שיחה א", 92], ["חיי שרה — שיחה ב", 105], ["תולדות — שיחה א", 112],
      ["תולדות — שיחה ב", 121], ["ט' כסלו", 129], ["ויצא — שיחה א", 132], ["ויצא — שיחה ב", 141],
      ["וישלח — שיחה א", 150], ["וישלח — שיחה ב", 163], ["י״ט כסלו", 172], ["וישב — שיחה א", 180],
      ["וישב — שיחה ב", 185], ["מקץ — שיחה א", 196], ["מקץ — שיחה ב", 202], ["מקץ — שיחה ג", 213],
      ["חנוכה", 223], ["ויגש — שיחה א", 228], ["ויגש — שיחה ב", 239], ["ויחי — שיחה א", 251],
      ["ויחי — שיחה ב", 261], ["הוספות - שיחות — א", 277], ["הוספות - שיחות — ב", 279], ["הוספות - שיחות — ג", 297],
      ["הוספות - שיחות — ד", 312], ["הוספות - שיחות — ה", 336], ["הוספות - שיחות — ו", 354], ["הוספות - שיחות — ז", 371],
      ["הוספות - שיחות — ח", 389], ["הוספות - שיחות ומכתבים — א", 415], ["הוספות - שיחות ומכתבים — ב", 418], ["הוספות - שיחות ומכתבים — ג", 421],
      ["הוספות - שיחות ומכתבים — ד", 422], ["הוספות - שיחות ומכתבים — ה", 431], ["הוספות - שיחות ומכתבים — ו", 442], ["הוספות - שיחות ומכתבים — ז", 458],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 13], ["שמות — שיחה ג", 26], ["כ״ד טבת", 35],
      ["וארא — שיחה א", 42], ["וארא — שיחה ב", 46], ["בא — שיחה א", 57], ["בא — שיחה ב", 69],
      ["יו״ד שבט", 81], ["בשלח — שיחה א", 86], ["בשלח — שיחה ב", 95], ["יתרו — שיחה א", 107],
      ["יתרו — שיחה ב", 119], ["משפטים — שיחה א", 130], ["משפטים — שיחה ב", 143], ["תרומה — שיחה א", 152],
      ["תרומה — שיחה ב", 162], ["תצוה — שיחה א", 170], ["תצוה — שיחה ב", 179], ["פורים", 189],
      ["כי תשא — שיחה א", 196], ["כי תשא — שיחה ב", 201], ["ויקהל — שיחה א", 210], ["ויקהל — שיחה ב", 221],
      ["פקודי — שיחה א", 225], ["פקודי — שיחה ב", 235], ["הוספות - שיחות ומכתבים — א", 243], ["הוספות - שיחות ומכתבים — ב", 257],
      ["הוספות - שיחות ומכתבים — ג", 266], ["הוספות - שיחות ומכתבים — ד", 268], ["הוספות - שיחות ומכתבים — ה", 283], ["הוספות - שיחות ומכתבים — ו", 304],
      ["הוספות - שיחות ומכתבים — ז", 308], ["הוספות - שיחות ומכתבים — ח", 313], ["הוספות - שיחות ומכתבים — ט", 322], ["הוספות - שיחות ומכתבים — י", 358],
      ["הוספות - שיחות ומכתבים — יא", 361], ["הוספות - שיחות ומכתבים — יב", 364], ["הוספות - שיחות ומכתבים — יג", 365], ["הוספות - שיחות ומכתבים — יד", 368],
      ["הוספות - שיחות ומכתבים — טו", 369], ["הוספות - שיחות ומכתבים — טז", 390], ["הוספות - שיחות ומכתבים — יז", 397], ["הוספות - שיחות ומכתבים — יח", 408],
      ["הוספות - שיחות ומכתבים — יט", 409], ["הוספות - שיחות ומכתבים — כ", 413],
    ],
    [
      ["ויקרא — שיחה א", 1], ["ויקרא — שיחה ב", 9], ["ויקרא — שיחה ג", 20], ["צו — שיחה א", 30],
      ["צו — שיחה ב", 39], ["חג הפסח", 48], ["שמיני — שיחה א", 54], ["שמיני — שיחה ב", 65],
      ["תזריע — שיחה א", 74], ["תזריע — שיחה ב", 80], ["תזריע — שיחה ג", 92], ["מצורע — שיחה א", 100],
      ["מצורע — שיחה ב", 105], ["אחרי מות — שיחה א", 117], ["אחרי מות — שיחה ב", 128], ["קדושים — שיחה א", 134],
      ["קדושים — שיחה ב", 139], ["אמור — שיחה א", 147], ["אמור — שיחה ב", 153], ["אמור — שיחה ג", 158],
      ["בהר — שיחה א", 170], ["בהר — שיחה ב", 175], ["בחוקותי — שיחה א", 188], ["בחוקותי — שיחה ב", 198],
    ],
    [
      ["במדבר — שיחה א", 1], ["במדבר — שיחה ב", 8], ["חג השבועות", 21], ["נשא — שיחה א", 29],
      ["נשא — שיחה ב", 41], ["נשא — שיחה ג", 49], ["בהעלותך — שיחה א", 61], ["בהעלותך — שיחה ב", 75],
      ["שלח — שיחה א", 82], ["שלח — שיחה ב", 94], ["קרח — שיחה א", 102], ["קרח — שיחה ב", 114],
      ["חוקת — שיחה א", 123], ["חוקת — שיחה ב", 134], ["בלק — שיחה א", 141], ["בלק — שיחה ב", 150],
      ["פנחס — שיחה א", 160], ["פנחס — שיחה ב", 171], ["מטות — שיחה א", 182], ["מטות — שיחה ב", 186],
      ["מסעי — שיחה א", 192], ["מסעי — שיחה ב", 200], ["הוספות - שיחות ומכתבים — א", 209], ["הוספות - שיחות ומכתבים — ב", 232],
      ["הוספות - שיחות ומכתבים — ג", 285], ["הוספות - שיחות ומכתבים — ד", 286], ["הוספות - שיחות ומכתבים — ה", 289], ["הוספות - שיחות ומכתבים — ו", 311],
      ["הוספות - שיחות ומכתבים — ז", 323], ["הוספות - שיחות ומכתבים — ח", 326], ["הוספות - שיחות ומכתבים — ט", 328], ["הוספות - שיחות ומכתבים — י", 329],
      ["הוספות - שיחות ומכתבים — יא", 352], ["הוספות - שיחות ומכתבים — יב", 363],
    ],
    [
      ["דברים — שיחה א", 1], ["דברים — שיחה ב", 14], ["דברים — שיחה ג (שבת חזון)", 24], ["ואתחנן — שיחה א", 33],
      ["ואתחנן — שיחה ב", 49], ["ואתחנן — שיחה ג", 61], ["עקב — שיחה א", 71], ["עקב — שיחה ב", 79],
      ["כ״ף מנחם אב — שיחה א", 86], ["כ״ף מנחם אב — שיחה ב", 91], ["ראה — שיחה א", 94], ["ראה — שיחה ב", 106],
      ["שופטים — שיחה א", 115], ["שופטים — שיחה ב", 121], ["כי תצא — שיחה א", 133], ["כי תצא — שיחה ב", 143],
      ["כי תבוא — שיחה א", 152], ["כי תבוא — שיחה ב", 162], ["נצבים — שיחה א", 175], ["נצבים — שיחה ב", 184],
      ["וילך — שיחה א", 193], ["וילך — שיחה ב", 196], ["האזינו — שיחה א", 204], ["האזינו — שיחה ב", 215],
      ["וזאת הברכה — שיחה א", 225], ["וזאת הברכה — שיחה ב", 237], ["הוספות - שיחות ומכתבים — א", 246], ["הוספות - שיחות ומכתבים — ב", 247],
      ["הוספות - שיחות ומכתבים — ג", 248], ["הוספות - שיחות ומכתבים — ד", 251], ["הוספות - שיחות ומכתבים — ה", 253], ["הוספות - שיחות ומכתבים — ו", 255],
      ["הוספות - שיחות ומכתבים — ז", 261], ["הוספות - שיחות ומכתבים — ח", 265], ["הוספות - שיחות ומכתבים — ט", 286], ["הוספות - שיחות ומכתבים — י", 296],
      ["הוספות - שיחות ומכתבים — יא", 319], ["הוספות - שיחות ומכתבים — יב", 325], ["הוספות - שיחות ומכתבים — יג", 337], ["הוספות - שיחות ומכתבים — יד", 356],
      ["הוספות - שיחות ומכתבים — טו", 361], ["הוספות - שיחות ומכתבים — טז", 362], ["הוספות - שיחות ומכתבים — יז", 378], ["הוספות - שיחות ומכתבים — יח", 379],
      ["הוספות - שיחות ומכתבים — יט", 388], ["הוספות - שיחות ומכתבים — כ", 393], ["הוספות - שיחות ומכתבים — כא", 398], ["הוספות - מכתבים כלליים לראש השנה — א", 403],
      ["הוספות - מכתבים כלליים לראש השנה — ב", 404], ["הוספות - מכתבים כלליים לראש השנה — ג", 406], ["הוספות - מכתבים כלליים לראש השנה — ד", 407], ["הוספות - מכתבים כלליים לראש השנה — ה", 408],
      ["הוספות - מכתבים כלליים לראש השנה — ו", 409], ["הוספות - מכתבים כלליים לראש השנה — ז", 410], ["הוספות - מכתבים כלליים לראש השנה — ח", 412], ["הוספות - מכתבים כלליים לראש השנה — ט", 414],
      ["הוספות - מכתבים כלליים לראש השנה — י", 415], ["הוספות - מכתבים כלליים לראש השנה — יא", 417], ["הוספות - מכתבים כלליים לראש השנה — יב", 419], ["הוספות - מכתבים כלליים לראש השנה — יג", 423],
      ["הוספות - מכתבים כלליים לראש השנה — יד", 425], ["הוספות - מכתבים כלליים לראש השנה — טו", 427], ["הוספות - מכתבים כלליים לראש השנה — טז", 429], ["הוספות - מכתבים כלליים לראש השנה — יז", 431],
      ["הוספות - מכתבים כלליים לראש השנה — יח", 434], ["הוספות - מכתבים כלליים לראש השנה — יט", 438], ["הוספות - מכתבים כלליים לראש השנה — כ", 441], ["הוספות - מכתבים כלליים לראש השנה — כא", 444],
      ["הוספות - מכתבים כלליים לראש השנה — כב", 447], ["הוספות - מכתבים כלליים לראש השנה — כג", 450], ["הוספות - מכתבים כלליים לראש השנה — כד", 453], ["הוספות - מכתבים כלליים לראש השנה — כה", 457],
      ["הוספות - מכתבים כלליים לראש השנה — כו", 462], ["הוספות - מכתבים כלליים לראש השנה — כז", 467], ["הוספות - מכתבים כלליים לראש השנה — כח", 471], ["הוספות - מכתבים כלליים לראש השנה — כט", 475],
      ["הוספות - מכתבים כלליים לראש השנה — ל", 479], ["הוספות - מכתבים כלליים לראש השנה — לא", 484], ["הוספות - מכתבים כלליים לראש השנה — לב", 489],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 7], ["בראשית — שיחה ג", 13], ["נח — שיחה א", 19],
      ["נח — שיחה ב", 24], ["נח — שיחה ג", 30], ["לך לך — שיחה א", 37], ["לך לך — שיחה ב", 44],
      ["וירא — שיחה א", 49], ["וירא — שיחה ב", 55], ["חיי שרה — שיחה א", 60], ["חיי שרה — שיחה ב", 65],
      ["תולדות — שיחה א", 72], ["תולדות — שיחה ב", 80], ["ויצא — שיחה א", 88], ["ויצא — שיחה ב", 92],
      ["וישלח-י״ט כסלו", 100], ["וישלח", 109], ["וישב — שיחה א", 115], ["וישב — שיחה ב", 122],
      ["מקץ — שיחה א", 129], ["מקץ — שיחה ב", 136], ["חנוכה", 142], ["ויגש — שיחה א", 146],
      ["ויגש — שיחה ב", 151], ["ויחי — שיחה א", 160], ["ויחי — שיחה ב", 167], ["הוספות - שיחות ומכתבים — א", 175],
      ["הוספות - שיחות ומכתבים — ב", 199], ["הוספות - שיחות ומכתבים — ג", 201], ["הוספות - שיחות ומכתבים — ד", 204], ["הוספות - שיחות ומכתבים — ה", 206],
      ["הוספות - שיחות ומכתבים — ו", 208], ["הוספות - שיחות ומכתבים — ז", 213], ["הוספות - שיחות ומכתבים — ח", 215], ["הוספות - שיחות ומכתבים — ט", 217],
      ["הוספות - שיחות ומכתבים — י", 218], ["הוספות - שיחות ומכתבים — יא", 220], ["הוספות - שיחות ומכתבים — יב", 223], ["הוספות - שיחות ומכתבים — יג", 269],
      ["הוספות - שיחות ומכתבים — יד", 278], ["הוספות - שיחות ומכתבים — טו", 317], ["הוספות - שיחות ומכתבים — טז", 319], ["הוספות - שיחות ומכתבים — יז", 320],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 8], ["וארא — שיחה א", 14], ["וארא — שיחה ב", 24],
      ["בא — שיחה א", 34], ["בא — שיחה ב", 42], ["בשלח — שיחה א", 52], ["בשלח — שיחה ב", 55],
      ["בשלח — שיחה ג", 63], ["יתרו — שיחה א", 74], ["יתרו — שיחה ב", 80], ["משפטים — שיחה א", 89],
      ["משפטים — שיחה ב", 99], ["תרומה — שיחה א", 109], ["תרומה — שיחה ב", 116], ["תצוה — שיחה א", 127],
      ["תצוה — שיחה ב", 133], ["כי תשא — שיחה א", 139], ["כי תשא — שיחה ב", 153], ["ויקהל — שיחה א", 158],
      ["ויקהל — שיחה ב", 163], ["פקודי — שיחה א", 169], ["פקודי — שיחה ב", 175], ["פקודי — שיחה ג", 181],
    ],
    [
      ["ויקרא — שיחה א", 1], ["ויקרא — שיחה ב", 10], ["צו", 20], ["שבת הגדול", 33],
      ["חג הפסח", 39], ["שמיני — שיחה א", 49], ["שמיני — שיחה ב", 57], ["תזריע — שיחה א", 64],
      ["תזריע — שיחה ב", 70], ["מצורע", 78], ["אחרי מות", 83], ["קדושים", 91],
      ["אמור — שיחה א", 96], ["אמור — שיחה ב", 103], ["בהר — שיחה א", 108], ["בהר — שיחה ב", 115],
      ["בחוקותי — שיחה א", 120], ["בחוקותי — שיחה ב", 129], ["הוספות - שיחות ומכתבים — א", 141], ["הוספות - שיחות ומכתבים — ב", 143],
      ["הוספות - שיחות ומכתבים — ג", 146], ["הוספות - שיחות ומכתבים — ד", 152], ["הוספות - שיחות ומכתבים — ה", 153], ["הוספות - שיחות ומכתבים — ו", 154],
      ["הוספות - שיחות ומכתבים — ז", 155], ["הוספות - שיחות ומכתבים — ח", 167], ["הוספות - שיחות ומכתבים — ט", 175], ["הוספות - שיחות ומכתבים — י", 178],
      ["הוספות - שיחות ומכתבים — יא", 183], ["הוספות - שיחות ומכתבים — יב", 186], ["הוספות - שיחות ומכתבים — יג", 188], ["הוספות - שיחות ומכתבים — יד", 196],
      ["הוספות - שיחות ומכתבים — טו", 209], ["הוספות - שיחות ומכתבים — טז", 216], ["הוספות - שיחות ומכתבים — יז", 224], ["הוספות - שיחות ומכתבים — יח", 227],
      ["הוספות - שיחות ומכתבים — יט", 261],
    ],
    [
      ["במדבר — שיחה א", 1], ["במדבר — שיחה ב", 9], ["נשא — שיחה א", 16], ["נשא — שיחה ב", 20],
      ["בהעלותך — שיחה א", 24], ["בהעלותך — שיחה ב", 30], ["שלח — שיחה א", 39], ["שלח — שיחה ב", 44],
      ["קרח — שיחה א", 51], ["קרח — שיחה ב", 56], ["חוקת — שיחה א", 66], ["חוקת — שיחה ב", 71],
      ["בלק — שיחה א", 78], ["בלק — שיחה ב", 85], ["פנחס — שיחה א", 93], ["פנחס — שיחה ב", 99],
      ["מטות — שיחה א", 105], ["מטות — שיחה ב", 110], ["מסעי — שיחה א", 114], ["מסעי — שיחה ב", 122],
      ["הוספות - שיחות ומכתבים — א", 133], ["הוספות - שיחות ומכתבים — ב", 135], ["הוספות - שיחות ומכתבים — ג", 185], ["הוספות - שיחות ומכתבים — ד", 191],
      ["הוספות - שיחות ומכתבים — ה", 195], ["הוספות - שיחות ומכתבים — ו", 202], ["הוספות - שיחות ומכתבים — ז", 203], ["הוספות - שיחות ומכתבים — ח", 207],
      ["הוספות - שיחות ומכתבים — ט", 254], ["הוספות - שיחות ומכתבים — י", 255], ["הוספות - שיחות ומכתבים — יא", 266], ["הוספות - שיחות ומכתבים — יב", 294],
      ["הוספות - שיחות ומכתבים — יג", 295], ["הוספות - שיחות ומכתבים — יד", 300],
    ],
    [
      ["דברים — שיחה א", 1], ["דברים — שיחה ב", 8], ["ואתחנן — שיחה א", 12], ["ואתחנן — שיחה ב", 21],
      ["עקב — שיחה א (כ״ף מנחם אב)", 30], ["עקב — שיחה ב", 37], ["ראה — שיחה א", 45], ["ראה — שיחה ב", 53],
      ["שופטים — שיחה א", 64], ["שופטים — שיחה ב", 70], ["כי תצא — שיחה א", 78], ["כי תצא — שיחה ב", 86],
      ["כי תבוא — שיחה א", 93], ["כי תבוא — שיחה ב", 99], ["נצבים — שיחה א", 108], ["נצבים — שיחה ב", 114],
      ["נצבים — שיחה ג", 118], ["ראש השנה", 122], ["וילך — שיחה א", 127], ["וילך — שיחה ב", 135],
      ["האזינו — שיחה א (שבת תשובה)", 143], ["האזינו — שיחה ב", 148], ["וזאת הברכה א — שמחת תורה א", 156], ["וזאת הברכה — שיחה ב", 164],
      ["הוספות - שיחות ומכתבים — א", 173], ["הוספות - שיחות ומכתבים — ב", 185], ["הוספות - שיחות ומכתבים — ג", 186], ["הוספות - שיחות ומכתבים — ד", 206],
      ["הוספות - שיחות ומכתבים — ה", 208], ["הוספות - שיחות ומכתבים — ו", 211], ["הוספות - שיחות ומכתבים — ז", 248], ["הוספות - שיחות ומכתבים — ח", 261],
      ["הוספות - שיחות ומכתבים — ט", 276], ["הוספות - שיחות ומכתבים — י", 301], ["הוספות - שיחות ומכתבים — יא", 310], ["הוספות - שיחות ומכתבים — יב", 347],
      ["הוספות - שיחות ומכתבים — יג", 355], ["הוספות - שיחות ומכתבים — יד", 361], ["הוספות - שיחות ומכתבים — טו", 364], ["הוספות - שיחות ומכתבים — טז", 380],
      ["הוספות - שיחות ומכתבים — יז", 384], ["הוספות - שיחות ומכתבים — יח", 400], ["הוספות - שיחות ומכתבים — יט", 401], ["הוספות - שיחות ומכתבים — כ", 415],
      ["הוספות - שיחות ומכתבים — כא", 442], ["הוספות - מכתבים כלליים לראש השנה — א", 449], ["הוספות - מכתבים כלליים לראש השנה — ב", 454], ["הוספות - מכתבים כלליים לראש השנה — ג", 458],
      ["הוספות - מכתבים כלליים לראש השנה — ד", 461], ["הוספות - מכתבים כלליים לראש השנה — ה", 465], ["הוספות - מכתבים כלליים לראש השנה — ו", 469], ["הוספות - מכתבים כלליים לראש השנה — ז", 473],
      ["הוספות - מכתבים כלליים לראש השנה — ח", 477],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 7], ["בראשית — שיחה ג", 13], ["בראשית — שיחה ד", 20],
      ["בראשית — שיחה ה", 27], ["נח — שיחה א", 34], ["נח — שיחה ב", 42], ["נח — שיחה ג", 49],
      ["נח — שיחה ד", 58], ["נח — שיחה ה", 63], ["לך לך — שיחה א", 70], ["לך לך — שיחה ב", 75],
      ["לך לך — שיחה ג", 83], ["לך לך — שיחה ד", 93], ["לך לך — שיחה ה (עמ׳ 100)", 100], ["לך לך — שיחה ה (עמ׳ 109)", 109],
      ["וירא — שיחה א", 110], ["וירא — שיחה ב", 118], ["וירא — שיחה ג", 122], ["וירא-כ' מרחשון", 129],
      ["כ' מרחשון", 137], ["חיי שרה — שיחה א", 145], ["חיי שרה — שיחה ב", 155], ["חיי שרה — שיחה ג", 163],
      ["חיי שרה — שיחה ד", 174], ["חיי שרה — שיחה ה (שבת מברכים כסלו)", 183], ["תולדות — שיחה א", 191], ["תולדות — שיחה ב", 200],
      ["תולדות — שיחה ג", 211], ["תולדות — שיחה ד", 217], ["תולדות — שיחה ה", 221], ["ויצא — שיחה א", 226],
      ["ויצא — שיחה ב", 231], ["ויצא — שיחה ג", 243], ["ויצא — שיחה ד", 252], ["ויצא — שיחה ה", 259],
      ["וישלח — שיחה א", 265], ["וישלח-י״ט כסלו — שיחה ב", 274], ["וישלח-י״ט כסלו — שיחה ג", 281], ["וישלח — שיחה ד", 289],
      ["וישלח — שיחה ה", 294], ["וישב — שיחה א", 302], ["וישב — שיחה ב", 310], ["וישב — שיחה ג", 318],
      ["וישב-חנוכה — שיחה ד", 324], ["וישב — שיחה ה", 331], ["מקץ — שיחה א", 339], ["מקץ — שיחה ב", 348],
      ["מקץ — שיחה ג", 359], ["חנוכה — שיחה א", 366], ["חנוכה — שיחה ב", 372], ["טבת", 382],
      ["ויגש — שיחה א", 387], ["ויגש — שיחה ב", 391], ["ויגש — שיחה ג", 399], ["ויגש — שיחה ד", 405],
      ["עשרה בטבת", 412], ["ויחי — שיחה א", 422], ["ויחי — שיחה ב", 432], ["ויחי — שיחה ג", 439],
      ["ויחי — שיחה ד", 447], ["ויחי — שיחה ה", 459], ["הוספות - שיחות ומכתבים — א", 469], ["הוספות - שיחות ומכתבים — ב", 481],
      ["הוספות - שיחות ומכתבים — ג", 486], ["הוספות - שיחות ומכתבים — ד", 500], ["הוספות - שיחות ומכתבים — ה", 502], ["הוספות - שיחות ומכתבים — ו", 505],
      ["הוספות - שיחות ומכתבים — ז", 506], ["הוספות - שיחות ומכתבים — ח", 507], ["הוספות - שיחות ומכתבים — ט", 512], ["הוספות - שיחות ומכתבים — י", 513],
      ["הוספות - שיחות ומכתבים — יא", 524], ["הוספות - שיחות ומכתבים — יב", 525], ["הוספות - שיחות ומכתבים — יג", 527], ["הוספות - שיחות ומכתבים — יד", 553],
      ["הוספות - שיחות ומכתבים — טו", 554], ["הוספות - שיחות ומכתבים — טז", 555], ["הוספות - שיחות ומכתבים — יז", 561],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 13], ["שמות — שיחה ג", 20], ["שמות — שיחה ד", 29],
      ["שמות-כ״ד טבת", 33], ["כ״ד טבת", 41], ["וארא — שיחה א", 47], ["וארא — שיחה ב", 58],
      ["וארא — שיחה ג", 69], ["וארא — שיחה ד", 79], ["וארא — שיחה ה", 87], ["בא — שיחה א", 94],
      ["בא — שיחה ב", 102], ["בא — שיחה ג", 114], ["בא — שיחה ד", 122], ["בא-יו ד שבט", 129],
      ["יו״ד שבט", 139], ["בשלח — שיחה א", 148], ["בשלח — שיחה ב", 161], ["בשלח — שיחה ג", 173],
      ["בשלח — שיחה ד", 183], ["יתרו — שיחה א", 192], ["יתרו — שיחה ב", 203], ["יתרו — שיחה ג", 211],
      ["יתרו — שיחה ד", 223], ["יתרו — שיחה ה", 231], ["משפטים — שיחה א", 242], ["משפטים — שיחה ב", 251],
      ["משפטים — שיחה ג", 258], ["משפטים — שיחה ד", 269], ["משפטים — שיחה ה", 275], ["תרומה — שיחה א", 284],
      ["תרומה — שיחה ב", 292], ["תרומה — שיחה ג", 298], ["תרומה — שיחה ד", 309], ["תרומה — שיחה ה", 322],
      ["תצוה — שיחה א", 328], ["תצוה — שיחה ב", 336], ["תצוה-ז' אדר", 342], ["פורים — שיחה א", 352],
      ["פורים — שיחה ב", 365], ["פורים — שיחה ג", 373], ["כי תשא — שיחה א", 381], ["כי תשא — שיחה ב", 394],
      ["כי תשא — שיחה ג", 402], ["כי תשא — שיחה ד", 408], ["פ' פרה", 417], ["ויקהל — שיחה א", 424],
      ["ויקהל — שיחה ב", 434], ["ויקהל — שיחה ג", 443], ["ויקהל–פקודי", 449], ["פקודי — שיחה א", 458],
      ["פקודי — שיחה ב", 465], ["פקודי — שיחה ג", 475], ["פ' החודש", 481],
    ],
    [
      ["ויקרא — שיחה א", 1], ["ויקרא — שיחה ב", 9], ["ויקרא — שיחה ג", 16], ["ויקרא — שיחה ד", 22],
      ["ויקרא — שיחה ה", 34], ["צו — שיחה א", 42], ["צו — שיחה ב", 50], ["שבת הגדול", 57],
      ["ערב חג הפסח", 66], ["חג הפסח — שיחה א", 71], ["חג הפסח — שיחה ב", 78], ["שמיני — שיחה א", 92],
      ["שמיני — שיחה ב", 100], ["שמיני — שיחה ג", 109], ["שמיני — שיחה ד", 117], ["תזריע — שיחה א", 125],
      ["תזריע — שיחה ב", 131], ["תזריע — שיחה ג", 141], ["תזריע — פרשת החודש", 148], ["מצורע — שיחה א", 157],
      ["מצורע — שיחה ב", 166], ["אחרי מות — שיחה א", 172], ["אחרי מות — שיחה ב", 182], ["אחרי מות — שיחה ג", 193],
      ["קדושים — שיחה א", 205], ["קדושים — שיחה ב", 215], ["קדושים — שיחה ג", 225], ["קדושים — שיחה ד", 232],
      ["אמור — שיחה א", 242], ["אמור — שיחה ב", 248], ["אמור — שיחה ג", 255], ["אמור — שיחה ד", 267],
      ["בהר — שיחה א", 276], ["בהר — שיחה ב", 286], ["בהר — שיחה ג", 297], ["בהר-ל״ג בעומר", 303],
      ["בחוקותי — שיחה א", 313], ["בחוקותי — שיחה ב", 321], ["בחוקותי — שיחה ג", 332], ["כל ישראל יש להם חלק לעולם הבא", 343],
      ["פרקי אבות — פרק א׳", 347], ["פרקי אבות — פרק ב׳", 356], ["פרקי אבות — פרק ג׳", 365], ["פרקי אבות — פרק ד׳", 371],
      ["פרקי אבות — פרק ה׳, משנה ו׳", 380], ["פרקי אבות — פרק ה׳, משנה כ״א", 387], ["פרקי אבות — פרק ו׳", 401], ["רבי חנניא בן עקשיא אומר", 409],
    ],
    [
      ["במדבר — שיחה א", 1], ["במדבר — שיחה ב", 6], ["במדבר-ב' סיון", 18], ["חג השבועות — שיחה א", 28],
      ["חג השבועות — שיחה ב", 35], ["נשא — שיחה א", 44], ["נשא — שיחה ב", 55], ["נשא — שיחה ג", 63],
      ["נשא — שיחה ד", 76], ["נשא — שיחה ה", 83], ["בהעלותך — שיחה א", 92], ["בהעלותך — שיחה ב", 104],
      ["בהעלותך — שיחה ג", 117], ["בהעלותך — שיחה ד", 126], ["בהעלותך — שיחה ה", 132], ["שלח — שיחה א", 141],
      ["שלח — שיחה ב", 150], ["שלח — שיחה ג", 161], ["שלח — שיחה ד", 171], ["שלח — שיחה ה", 178],
      ["קרח — שיחה א", 187], ["קרח — שיחה ב", 196], ["קרח — שיחה ג", 202], ["קרח — שיחה ד", 212],
      ["קרח — שיחה ה", 218], ["חוקת — שיחה א", 229], ["חוקת — שיחה ב", 239], ["חוקת — שיחה ג", 253],
      ["בלק — שיחה א", 262], ["בלק — שיחה ב", 271], ["בלק — שיחה ג", 285], ["בלק — שיחה ד", 293],
      ["חוקת-בלק — י״ב–י״ג תמוז", 300], ["י״ב–י״ג תמוז", 308], ["פנחס — י״ב–י״ג תמוז", 318], ["פנחס — שיחה א", 326],
      ["פנחס — שיחה ב", 334], ["פנחס — שיחה ג", 342], ["פנחס — שיחה ד", 351], ["מטות — שיחה א", 357],
      ["מטות — שיחה ב", 363], ["מטות — שיחה ג", 371], ["מטות ומסעי", 378], ["מסעי — שיחה א", 390],
      ["מסעי — שיחה ב", 399], ["מסעי — בין המצרים", 411],
    ],
    [
      ["דברים — שיחה א", 1], ["דברים — שיחה ב", 9], ["דברים — שיחה ג", 15], ["דברים — שיחה ד", 24],
      ["דברים — שיחה ה", 30], ["ואתחנן — שיחה א", 38], ["ואתחנן — שיחה ב", 47], ["ואתחנן — שיחה ג", 55],
      ["שבת נחמו", 67], ["ט״ו באב", 80], ["עקב — שיחה א", 89], ["עקב — שיחה ב", 94],
      ["עקב — שיחה ג", 106], ["עקב — שיחה ד", 115], ["עקב — שיחה ה", 121], ["כ' אב", 129],
      ["ראה — שיחה א", 133], ["ראה — שיחה ב", 140], ["ראה — שיחה ג", 148], ["ראה — שיחה ד", 153],
      ["אלול — שיחה א", 158], ["אלול — שיחה ב", 162], ["שופטים — שיחה א", 165], ["שופטים — שיחה ב", 171],
      ["שופטים — שיחה ג", 177], ["שופטים — שיחה ד", 188], ["כי תצא — שיחה א", 197], ["כי תצא — שיחה ב", 208],
      ["כי תצא — שיחה ג", 215], ["כי תצא — שיחה ד", 221], ["כי תבוא — שיחה א", 227], ["כי תבוא — שיחה ב", 235],
      ["כי תבוא-ח״י אלול", 244], ["ח״י אלול", 250], ["נצבים — שיחה א", 258], ["נצבים — שיחה ב", 266],
      ["נצבים — שיחה ג", 274], ["ראש השנה", 283], ["ראש השנה-ו' תשרי", 291], ["וילך — שיחה א", 298],
      ["וילך — שיחה ב", 307], ["וילך — שיחה ג", 315], ["וילך — שיחה ד", 321], ["האזינו — שיחה א", 329],
      ["האזינו — שיחה ב", 339], ["חג הסוכות — שיחה א", 348], ["חג הסוכות — שיחה ב", 356], ["חג הסוכות — שיחה ג", 363],
      ["ברכה-שמחת תורה", 371], ["שמחת תורה", 380], ["אגרת התשובה — שיחה א", 391], ["אגרת התשובה — שיחה ב", 399],
      ["אגרת התשובה — שיחה ג", 408], ["אגרת התשובה — שיחה ד", 416], ["אגרת התשובה — שיחה ה", 426], ["הוספות — שיחות ומכתבים", 435],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 7], ["נח — שיחה א", 13], ["נח — שיחה ב", 25],
      ["נח — שיחה ג", 30], ["לך לך — שיחה א", 38], ["לך לך — שיחה ב", 45], ["לך לך-ז' חשון", 54],
      ["וירא — שיחה א", 61], ["וירא — שיחה ב", 68], ["וירא — שיחה ג", 73], ["חיי שרה — שיחה א", 79],
      ["חיי שרה — שיחה ב", 86], ["חיי שרה — שיחה ג", 91], ["תולדות — שיחה א", 100], ["תולדות — שיחה ב", 108],
      ["תולדות — שיחה ג", 116], ["ויצא — שיחה א", 124], ["ויצא — שיחה ב", 129], ["ויצא — שיחה ג", 136],
      ["וישלח — שיחה א", 144], ["וישלח — שיחה ב", 154], ["וישלח — י״ט כסלו", 166], ["י״ט כסלו — שיחה א", 171],
      ["י״ט כסלו — שיחה ב", 180], ["וישב", 185], ["מקץ — שיחה א", 192], ["מקץ — שיחה ב", 200],
      ["חנוכה", 207], ["ויגש — שיחה א", 212], ["ויגש — שיחה ב", 218], ["ויחי — שיחה א", 228],
      ["ויחי — שיחה ב", 235], ["ויחי — שיחה ג", 243], ["הוספות - מאמרים ושיחות חורף תשל\"ח — א", 255], ["הוספות - מאמרים ושיחות חורף תשל\"ח — ב", 262],
      ["הוספות - מאמרים ושיחות חורף תשל\"ח — ג", 276], ["הוספות - מאמרים ושיחות חורף תשל\"ח — ד", 295], ["הוספות - מאמרים ושיחות חורף תשל\"ח — ה", 315], ["הוספות - מאמרים ושיחות חורף תשל\"ח — ו", 347],
      ["הוספות - מאמרים ושיחות חורף תשל\"ח — ז", 360], ["הוספות - שיחות — א", 367], ["הוספות - שיחות — ב", 377], ["הוספות - שיחות — ג", 381],
      ["הוספות - שיחות — ד", 386], ["הוספות - שיחות — ה", 417], ["הוספות - שיחות — ו", 432], ["הוספות - שיחות — ז", 437],
      ["הוספות - שיחות — ח", 446], ["הוספות - שיחות — ט", 456], ["הוספות - שיחות — י", 468], ["הוספות - שיחות — יא", 472],
      ["הוספות - שיחות — יב", 480], ["הוספות - שיחות — יג", 486], ["הוספות - שיחות — יד", 496], ["הוספות - שיחות — טו", 509],
      ["הוספות - שיחות — טז", 515], ["הוספות - שיחות — יז", 518], ["הוספות - שיחות — יח", 526], ["הוספות - שיחות ומכתבים — א", 541],
      ["הוספות - שיחות ומכתבים — ב", 551], ["הוספות - שיחות ומכתבים — ג", 559], ["הוספות - שיחות ומכתבים — ד", 563], ["הוספות - שיחות ומכתבים — ה", 564],
      ["הוספות - שיחות ומכתבים — ו", 565], ["הוספות - שיחות ומכתבים — ז", 569], ["הוספות - שיחות ומכתבים — ח", 570], ["הוספות - שיחות ומכתבים — ט", 572],
      ["הוספות - שיחות ומכתבים — י", 573], ["הוספות - שיחות ומכתבים — יא", 577], ["הוספות - שיחות ומכתבים — יב", 581], ["הוספות - שיחות ומכתבים — יג", 627],
      ["הוספות - שיחות ומכתבים — יד", 630], ["הוספות - שיחות ומכתבים — טו", 644], ["הוספות - שיחות ומכתבים — טז", 645], ["הוספות - שיחות ומכתבים — יז", 647],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 10], ["שמות — שיחה ג", 20], ["וארא — שיחה א", 27],
      ["וארא — שיחה ב", 38], ["וארא — שיחה ג", 45], ["כ״ד טבת", 52], ["בא — שיחה א", 55],
      ["בא — שיחה ב", 62], ["בא — שיחה ג", 68], ["בשלח — שיחה א", 77], ["בשלח — שיחה ב", 84],
      ["בשלח — שיחה ג", 89], ["יתרו — שיחה א", 100], ["יתרו — שיחה ב", 108], ["יתרו — שיחה ג", 119],
      ["משפטים — שיחה א", 125], ["משפטים — שיחה ב", 133], ["משפטים — שיחה ג", 138], ["תרומה — שיחה א", 146],
      ["תרומה — שיחה ב", 156], ["תרומה — שיחה ג", 164], ["תצוה — שיחה א", 173], ["תצוה — שיחה ב", 181],
      ["פ' זכור", 190], ["פורים-תצוה", 197], ["פורים", 206], ["כי תשא — שיחה א", 214],
      ["כי תשא — שיחה ב", 223], ["כי תשא — שיחה ג", 232], ["ויקהל — שיחה א", 238], ["ויקהל — שיחה ב", 244],
      ["ויקהל–פקודי", 250], ["פקודי", 260],
    ],
    [
      ["ויקרא — שיחה א", 1], ["ויקרא — שיחה ב", 7], ["צו — שיחה א", 16], ["צו — שיחה ב", 21],
      ["ימים אחרונים דחג הפסח", 30], ["שמיני — שיחה א", 39], ["שמיני — שיחה ב", 47], ["תזריע — שיחה א", 56],
      ["תזריע — שיחה ב", 65], ["תזריע–מצורע", 70], ["מצורע", 81], ["אחרי מות — שיחה א", 89],
      ["אחרי מות — שיחה ב", 96], ["קדושים — שיחה א", 103], ["קדושים — שיחה ב", 108], ["אמור — שיחה א", 114],
      ["אמור — שיחה ב", 122], ["אמור — שיחה ג", 132], ["ל״ג בעומר", 138], ["בהר — שיחה א", 143],
      ["בהר — שיחה ב", 150], ["בהר-בחוקותי", 159], ["בחוקותי", 166],
    ],
    [
      ["במדבר — שיחה א", 1], ["במדבר — שיחה ב", 8], ["חג השבועות — שיחה א", 17], ["חג השבועות — שיחה ב", 27],
      ["חג השבועות — שיחה ג", 33], ["נשא — שיחה א", 42], ["נשא — שיחה ב", 53], ["בהעלותך — שיחה א", 62],
      ["בהעלותך — שיחה ב", 73], ["בהעלותך — שיחה ג", 82], ["שלח — שיחה א", 92], ["שלח — שיחה ב", 96],
      ["שלח — שיחה ג", 104], ["קרח — שיחה א", 113], ["קרח — שיחה ב", 123], ["קרח — שיחה ג", 134],
      ["חוקת — שיחה א", 141], ["חוקת — שיחה ב", 148], ["י״ב–י״ג תמוז", 157], ["בלק — שיחה א", 166],
      ["בלק — שיחה ב", 172], ["פנחס — שיחה א", 182], ["פנחס — שיחה ב", 190], ["פנחס — שיחה ג", 198],
      ["מטות", 206], ["מטות ומסעי-מנ", 214], ["מסעי — שיחה א", 224], ["מסעי — שיחה ב", 229],
    ],
    [
      ["דברים — שיחה א", 1], ["דברים — שיחה ב", 12], ["דברים — שיחה ג", 20], ["ואתחנן — שיחה א", 28],
      ["ואתחנן — שיחה ב", 36], ["ט״ו באב — שיחה א", 47], ["ט״ו באב — שיחה ב", 57], ["עקב — שיחה א", 67],
      ["עקב — שיחה ב", 73], ["ראה — שיחה א", 79], ["ראה — שיחה ב", 87], ["אלול", 95],
      ["שופטים — שיחה א", 104], ["שופטים — שיחה ב", 107], ["שופטים — שיחה ג", 115], ["שופטים — שיחה ד", 121],
      ["כי תצא — שיחה א", 132], ["כי תצא — שיחה ב", 137], ["כי תצא — שיחה ג", 146], ["כי תצא — שיחה ד", 152],
      ["כי תבוא — שיחה א", 157], ["כי תבוא — שיחה ב", 167], ["ח״י אלול", 178], ["נצבים", 188],
      ["וילך — שיחה א", 197], ["וילך — שיחה ב", 207], ["וילך — שיחה ג", 216], ["ראש השנה", 222],
      ["האזינו-שבת תשובה", 229], ["יום הכיפורים", 239], ["חג הסוכות", 246], ["ברכה", 253],
      ["הוספות - שיחות — א", 263], ["הוספות - שיחות — ב", 271], ["הוספות - שיחות — ג", 280], ["הוספות - שיחות — ד", 290],
      ["הוספות - שיחות — ה", 301], ["הוספות - שיחות — ו", 313], ["הוספות - שיחות — ז", 318], ["הוספות - שיחות ומכתבים — א", 333],
      ["הוספות - שיחות ומכתבים — ב", 334], ["הוספות - שיחות ומכתבים — ג", 341], ["הוספות - שיחות ומכתבים — ד", 377], ["הוספות - שיחות ומכתבים — ה", 379],
      ["הוספות - שיחות ומכתבים — ו", 422], ["הוספות - שיחות ומכתבים — ז", 423], ["הוספות - שיחות ומכתבים — ח", 439], ["הוספות - שיחות ומכתבים — ט", 447],
      ["הוספות - שיחות ומכתבים — י", 453], ["הוספות - שיחות ומכתבים — יא", 470], ["הוספות - שיחות ומכתבים — יב", 518], ["הוספות - שיחות ומכתבים — יג", 521],
      ["הוספות - שיחות ומכתבים — יד", 528], ["הוספות - שיחות ומכתבים — טו", 533], ["הוספות - שיחות ומכתבים — טז", 536], ["הוספות - שיחות ומכתבים — יז", 541],
      ["הוספות - שיחות ומכתבים — יח", 545], ["הוספות - שיחות ומכתבים — יט", 550], ["הוספות - שיחות ומכתבים — כ", 554], ["הוספות - שיחות ומכתבים — כא", 555],
      ["הוספות - שיחות ומכתבים — כב", 562], ["הוספות - שיחות ומכתבים — כג", 582], ["הוספות - שיחות ומכתבים — כד", 583], ["הוספות - שיחות ומכתבים — כה", 586],
      ["הוספות - שיחות ומכתבים — כו", 589], ["הוספות - שיחות ומכתבים — כז", 593], ["הוספות - שיחות ומכתבים — כח", 598], ["הוספות - מכתבים כלליים לראש השנה — א", 601],
      ["הוספות - מכתבים כלליים לראש השנה — ב", 605], ["הוספות - מכתבים כלליים לראש השנה — ג", 610], ["הוספות - מכתבים כלליים לראש השנה — ד", 616], ["הוספות - מכתבים כלליים לראש השנה — ה", 621],
      ["הוספות - מכתבים כלליים לראש השנה — ו", 626], ["הוספות - מכתבים כלליים לראש השנה — ז", 632], ["הוספות - מכתבים כלליים לראש השנה — ח", 638], ["הוספות - מכתבים כלליים לראש השנה — ט", 641],
      ["הוספות - מכתבים כלליים לראש השנה — י", 647],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 10], ["בראשית — שיחה ג", 14], ["נח — שיחה א", 19],
      ["נח — שיחה ב", 23], ["נח — שיחה ג", 28], ["נח-ז' מרחשון", 38], ["לך לך — שיחה א", 47],
      ["לך לך — שיחה ב", 54], ["לך לך — שיחה ג", 62], ["וירא — שיחה א", 70], ["וירא — שיחה ב", 79],
      ["וירא — שיחה ג", 86], ["חיי שרה — שיחה א", 91], ["חיי שרה — שיחה ב", 99], ["חיי שרה — שיחה ג", 106],
      ["תולדות — שיחה א", 116], ["תולדות — שיחה ב", 123], ["תולדות — שיחה ג", 131], ["ויצא — שיחה א", 139],
      ["ויצא — שיחה ב", 150], ["יו״ד כסלו", 159], ["וישלח — שיחה א", 168], ["וישלח — שיחה ב", 177],
      ["י״ט כסלו", 186], ["וישב-י״ט כסלו", 193], ["וישב — שיחה א", 204], ["וישב — שיחה ב", 213],
      ["מקץ — שיחה א", 220], ["מקץ — שיחה ב", 227], ["חנוכה", 235], ["זאת חנוכה", 243],
      ["ויגש — שיחה א", 252], ["ויגש — שיחה ב", 258], ["עשרה בטבת", 267], ["ויחי — שיחה א", 270],
      ["ויחי — שיחה ב", 275], ["ויחי — שיחה ג", 285],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 10], ["שמות — שיחה ג", 19], ["כ'-כ״ד טבת", 26],
      ["כ״ד טבת — שיחה ב", 40], ["וארא — שיחה א", 43], ["וארא — שיחה ב", 49], ["בא — שיחה א", 59],
      ["בא — שיחה ב", 69], ["בא — שיחה ג", 77], ["בשלח — שיחה א", 85], ["בשלח — שיחה ב", 95],
      ["בשלח — שיחה ג", 103], ["יתרו — שיחה א", 114], ["יתרו — שיחה ב", 124], ["יתרו — שיחה ג", 132],
      ["משפטים — שיחה א", 145], ["משפטים — שיחה ב", 153], ["משפטים — שיחה ג", 160], ["תרומה — שיחה א", 167],
      ["תרומה — שיחה ב", 175], ["תרומה — שיחה ג", 183], ["תצוה — שיחה א", 191], ["תצוה — שיחה ב", 200],
      ["תצוה-ז' אדר", 204], ["פורים קטן", 209], ["פ' זכור-פורים", 219], ["כי תשא — שיחה א", 229],
      ["כי תשא — שיחה ב", 238], ["כי תשא — שיחה ג", 248], ["ויקהל — שיחה א", 254], ["ויקהל — שיחה ב", 262],
      ["פקודי — שיחה א", 272], ["פקודי — שיחה ב", 280], ["פקודי — שיחה ג", 288], ["הוספות - שיחות — א", 299],
      ["הוספות - שיחות — ב", 308], ["הוספות - שיחות — ג", 311], ["הוספות - שיחות — ד", 320], ["הוספות - שיחות — ה", 328],
      ["הוספות - שיחות — ו", 334], ["הוספות - שיחות — ז", 349], ["הוספות - שיחות — ח", 355], ["הוספות - שיחות — ט", 359],
      ["הוספות - שיחות — י", 367], ["הוספות - שיחות — יא", 378], ["הוספות - שיחות — יב", 384], ["הוספות - שיחות — יג", 392],
      ["הוספות - שיחות ומכתבים — א", 399], ["הוספות - שיחות ומכתבים — ב", 400], ["הוספות - שיחות ומכתבים — ג", 408], ["הוספות - שיחות ומכתבים — ד", 412],
      ["הוספות - שיחות ומכתבים — ה", 421], ["הוספות - שיחות ומכתבים — ו", 424], ["הוספות - שיחות ומכתבים — ז", 428], ["הוספות - שיחות ומכתבים — ח", 436],
      ["הוספות - שיחות ומכתבים — ט", 437], ["הוספות - שיחות ומכתבים — י", 448], ["הוספות - שיחות ומכתבים — יא", 449],
    ],
    [
      ["ויקרא — שיחה א", 1], ["ויקרא — שיחה ב", 8], ["ויקרא — שיחה ג", 16], ["ב' ניסן", 24],
      ["צו — שיחה א", 29], ["צו — שיחה ב", 37], ["שה — שיחה ג", 44], ["חג הפסח", 48],
      ["שמיני — שיחה א", 56], ["שמיני — שיחה ב", 66], ["שמיני — שיחה ג", 74], ["תזריע — שיחה א", 80],
      ["תזריע — שיחה ב", 88], ["תזריע — שיחה ג", 92], ["מצורע — שיחה א", 101], ["מצורע — שיחה ב", 107],
      ["אחרי מות — שיחה א", 116], ["אחרי מות — שיחה ב", 124], ["אחרי מות — שיחה ג", 133], ["קדושים — שיחה א", 141],
      ["קדושים — שיחה ב", 149], ["אמור — שיחה א", 158], ["אמור — שיחה ב", 167], ["בהר — שיחה א", 176],
      ["בהר — שיחה ב", 183], ["בחוקותי — שיחה א", 191], ["בחוקותי — שיחה ב", 207], ["בחוקותי — שיחה ג", 217],
    ],
    [
      ["במדבר", 1], ["ראש חודש סיון", 7], ["ערב חג השבועות", 15], ["חג השבועות", 24],
      ["נשא — שיחה א", 33], ["נשא — שיחה ב", 40], ["נשא — שיחה ג", 49], ["בהעלותך — שיחה א", 60],
      ["בהעלותך — שיחה ב", 68], ["י״ב סיון", 76], ["שלח — שיחה א", 85], ["שלח — שיחה ב", 93],
      ["קרח — שיחה א", 98], ["קרח — שיחה ב", 104], ["קרח — שיחה ג", 115], ["ג' תמוז", 124],
      ["חוקת — שיחה א", 131], ["חוקת — שיחה ב", 138], ["י״ב–י״ג תמוז", 149], ["בלק — שיחה א", 157],
      ["בלק — שיחה ב", 165], ["פנחס — שיחה א", 174], ["פנחס — שיחה ב", 182], ["מטות — שיחה א", 191],
      ["מטות — שיחה ב", 200], ["מטות ומסעי", 210], ["מסעי", 219],
    ],
    [
      ["דברים", 1], ["דברים-שבת חזון", 9], ["שבת חזון", 18], ["ואתחנן — שיחה א", 26],
      ["ואתחנן — שיחה ב", 33], ["ואתחנן — שיחה ג", 41], ["עקב — שיחה א", 49], ["עקב — שיחה ב", 61],
      ["ראה — שיחה א", 71], ["ראה — שיחה ב", 79], ["ראה — שיחה ג", 88], ["שופטים — שיחה א", 95],
      ["שופטים — שיחה ב", 104], ["שופטים — שיחה ג", 113], ["כי תצא — שיחה א", 122], ["כי תצא — שיחה ב", 130],
      ["כי תצא — שיחה ג", 138], ["כי תבוא — שיחה א", 145], ["כי תבוא — שיחה ב", 153], ["ח״י אלול", 161],
      ["נצבים", 167], ["נצו י", 173], ["ראש השנה-ו' תשרי", 182], ["וילך", 189],
      ["האזינו", 195], ["יום הכיפורים", 203], ["חג הסוכות", 211], ["הושענא רבה", 220],
      ["ברכה-שמחת תורה", 229],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 8], ["נח — שיחה א", 16], ["נח — שיחה ב", 24],
      ["נח — שיחה ג", 31], ["לך לך — שיחה א", 36], ["לך לך — שיחה ב", 44], ["לך לך — שיחה ג", 53],
      ["וירא — שיחה א", 61], ["וירא — שיחה ב", 68], ["וירא — שיחה ג", 76], ["חיי שרה — שיחה א", 82],
      ["חיי שרה — שיחה ב", 90], ["חיי שרה — שיחה ג", 97], ["תולדות — שיחה א", 103], ["תולדות — שיחה ב", 110],
      ["תולדות — שיחה ג", 116], ["ויצא — שיחה א", 125], ["ויצא — שיחה ב", 134], ["ויצא — שיחה ג", 141],
      ["וישלח — שיחה א", 148], ["וישלח — שיחה ב", 155], ["וישלח — שיחה ג", 161], ["י״ט כסלו", 170],
      ["וישב — שיחה א", 176], ["וישב — שיחה ב", 184], ["מקץ — שיחה א", 190], ["מקץ — שיחה ב", 198],
      ["חנוכה — שיחה א", 204], ["חנוכה — שיחה ב", 209], ["ויגש — שיחה א", 215], ["ויגש — שיחה ב", 222],
      ["ויגש — שיחה ג", 229], ["ויחי — שיחה א", 236], ["ויחי — שיחה ב", 241], ["ויחי — שיחה ג", 249],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 8], ["שמות — שיחה ג", 15], ["וארא — שיחה א", 23],
      ["וארא — שיחה ב", 28], ["וארא — שיחה ג", 34], ["וארא — שיחה ד", 41], ["בא — שיחה א", 46],
      ["בא — שיחה ב", 53], ["בא — שיחה ג", 61], ["בשלח — שיחה א", 69], ["בשלח — שיחה ב", 77],
      ["בשלח — שיחה ג", 85], ["יתרו — שיחה א", 93], ["יתרו — שיחה ב", 99], ["יתרו — שיחה ג", 106],
      ["משפטים — שיחה א", 112], ["משפטים — שיחה ב", 119], ["משפטים — שיחה ג", 128], ["פ' שקלים", 132],
      ["תרומה — שיחה א", 135], ["תרומה — שיחה ב", 142], ["תרומה — שיחה ג", 149], ["תצוה — שיחה א", 156],
      ["תצוה — שיחה ב", 165], ["פורים — שיחה א", 170], ["פורים — שיחה ב", 177], ["כי תשא — שיחה א", 184],
      ["כי תשא — שיחה ב", 191], ["ויקהל — שיחה א", 200], ["ויקהל — שיחה ב", 203], ["ויקהל — שיחה ג", 211],
      ["פקודי", 218],
    ],
    [
      ["ויקרא — שיחה א", 1], ["ויקרא — שיחה ב", 7], ["ויקרא — שיחה ג", 13], ["ניסן", 19],
      ["צו", 28], ["ערב פסח", 36], ["חג הפסח", 44], ["שמיני — שיחה א", 54],
      ["שמיני — שיחה ב", 58], ["שמיני — שיחה ג", 66], ["אייר", 72], ["תזריע — שיחה א", 77],
      ["תזריע — שיחה ב", 84], ["מצורע", 91], ["אחרי מות — שיחה א", 98], ["אחרי מות — שיחה ב", 106],
      ["קדושים — שיחה א", 112], ["קדושים — שיחה ב", 120], ["אמור — שיחה א", 127], ["אמור — שיחה ב", 134],
      ["אמור — שיחה ג", 140], ["ל״ג בעומר", 149], ["בהר — שיחה א", 154], ["בהר — שיחה ב", 161],
      ["בחוקותי — שיחה א", 168], ["בחוקותי — שיחה ב", 174],
    ],
    [
      ["במדבר — שיחה א", 1], ["במדבר — שיחה ב", 10], ["חג השבועות — שיחה א", 18], ["חג השבועות — שיחה ב", 26],
      ["חג השבועות — שיחה ג", 34], ["נשא — שיחה א", 42], ["נשא — שיחה ב", 50], ["בהעלותך — שיחה א", 56],
      ["בהעלותך — שיחה ב", 62], ["בהעלותך — שיחה ג", 71], ["שלח — שיחה א", 78], ["שלח — שיחה ב", 85],
      ["שלח — שיחה ג", 95], ["קרח — שיחה א", 105], ["קרח — שיחה ב", 113], ["קרח — שיחה ג", 120],
      ["חוקת — שיחה א", 127], ["חוקת — שיחה ב", 131], ["י״ב–י״ג תמוז — שיחה א", 138], ["י״ב–י״ג תמוז — שיחה ב", 145],
      ["בלק", 149], ["י״ז תמוז (נדחה)", 156], ["פנחס — שיחה א", 164], ["פנחס — שיחה ב", 170],
      ["פנחס — שיחה ג", 176], ["מטות", 186], ["בין המצרים-מטות", 194], ["מסעי — שיחה א", 199],
      ["מסעי — שיחה ב", 206],
    ],
    [
      ["דברים — שיחה א", 1], ["דברים — שיחה ב", 9], ["דברים — שיחה ג", 17], ["ואתחנן — שיחה א", 24],
      ["ואתחנן — שיחה ב", 32], ["ט״ו באב", 41], ["עקב — שיחה א", 51], ["עקב — שיחה ב", 59],
      ["עקב — שיחה ג", 67], ["ראה — שיחה א", 75], ["ראה — שיחה ב", 82], ["ראה-אלול", 89],
      ["אלול", 95], ["שופטים — שיחה א", 98], ["שופטים — שיחה ב", 106], ["שופטים — שיחה ג", 114],
      ["כי תצא — שיחה א", 123], ["כי תצא — שיחה ב", 129], ["כי תצא — שיחה ג", 138], ["כי תבוא — שיחה א", 145],
      ["כי תבוא — שיחה ב", 153], ["כי תבוא — שיחה ג", 160], ["נצבים — שיחה א", 167], ["נצבים — שיחה ב", 173],
      ["ראש השנה", 180], ["וילך — שיחה א", 187], ["וילך — שיחה ב", 194], ["עשרת ימי תשובה", 200],
      ["האזינו", 206], ["חג הסוכות", 211], ["ברכה", 217],
    ],
    [
      ["בראשית — שיחה א", 1], ["בראשית — שיחה ב", 7], ["נח — שיחה א", 15], ["נח — שיחה ב", 24],
      ["נח — שיחה ג", 31], ["לך לך — שיחה א", 39], ["לך לך — שיחה ב", 45], ["לך לך — שיחה ג", 53],
      ["וירא — שיחה א", 61], ["וירא — שיחה ב", 70], ["וירא — שיחה ג", 76], ["חיי שרה — שיחה א", 82],
      ["חיי שרה — שיחה ב", 89], ["חיי שרה — שיחה ג", 94], ["תולדות — שיחה א", 101], ["תולדות — שיחה ב", 107],
      ["תולדות — שיחה ג", 113], ["ויצא — שיחה א", 119], ["ויצא — שיחה ב", 125], ["ויצא — שיחה ג", 131],
      ["וישלח — שיחה א", 137], ["וישלח — שיחה ב", 143], ["וישלח — שיחה ג", 150], ["וישב — שיחה א", 156],
      ["וישב — שיחה ב", 163], ["וישב-חנוכה", 169], ["מקץ — שיחה א", 176], ["מקץ — שיחה ב", 181],
      ["חנוכה", 187], ["ויגש — שיחה א", 192], ["ויגש — שיחה ב", 198], ["ויגש — שיחה ג", 206],
      ["ויחי — שיחה א", 211], ["ויחי — שיחה ב", 216], ["ויחי — שיחה ג", 223],
    ],
    [
      ["שמות — שיחה א", 1], ["שמות — שיחה ב", 7], ["כ'-כ״ד טבת", 16], ["וארא — שיחה א", 26],
      ["וארא — שיחה ב", 33], ["ראש חודש שבט", 38], ["בא — שיחה א", 45], ["בא — שיחה ב", 53],
      ["בא — שיחה ג", 59], ["בשלח — שיחה א", 65], ["בשלח — שיחה ב", 70], ["בשלח — שיחה ג", 77],
      ["ט״ו בשבט", 82], ["יתרו — שיחה א", 86], ["יתרו — שיחה ב", 90], ["יתרו — שיחה ג", 96],
      ["משפטים — שיחה א", 102], ["משפטים — שיחה ב", 109], ["משפטים — שיחה ג", 115], ["תרומה — שיחה א", 123],
      ["תרומה — שיחה ב", 131], ["תרומה — שיחה ג", 136], ["תצוה — שיחה א", 146], ["תצוה — שיחה ב", 153],
      ["פורים — שיחה א", 161], ["פורים — שיחה ב", 167], ["כי תשא — שיחה א", 172], ["כי תשא — שיחה ב", 180],
      ["ויקהל", 187], ["ויקהל–פקודי", 192], ["ויקהל–פקודי-החודש", 199], ["פרשת החודש", 206],
    ],
    [
      ["צו", 1], ["שה — שיחה ג", 7], ["ימים אחרונים דחג הפסח", 14], ["שמיני — שיחה א", 20],
      ["שמיני — שיחה ב", 27], ["תזריע", 33], ["תזריע–מצורע", 37], ["מצורע", 42],
      ["אחרי מות", 48], ["קדושים", 55], ["אמור — שיחה א", 61], ["אמור — שיחה ב", 67],
      ["בהר", 72], ["בחוקותי", 79],
    ],
    [
      ["ב' סיון", 1], ["חג השבועות", 7], ["נשא — שיחה א", 18], ["נשא — שיחה ב", 26],
      ["בהעלותך — שיחה א", 33], ["בהעלותך — שיחה ב", 40], ["שלח — שיחה א", 48], ["שלח — שיחה ב", 53],
      ["קרח — שיחה א", 60], ["קרח — שיחה ב", 65], ["חוקת — שיחה א", 72], ["חוקת — שיחה ב", 78],
      ["בלק — שיחה א", 85], ["בלק — שיחה ב", 90], ["בלק — שיחה ג", 100], ["פנחס — שיחה א", 103],
      ["פנחס — שיחה ב", 111], ["מטות", 117], ["מסעי — שיחה א", 122], ["מסעי — שיחה ב", 127],
    ],
    [
      ["דברים", 1], ["שבת חזון", 8], ["ואתחנן — שיחה א", 14], ["ואתחנן — שיחה ב", 22],
      ["כי תצא", 30], ["כי תבוא", 37], ["ראש השנה", 43], ["אגרת התשובה — סימן א", 51],
      ["אגרת התשובה — סימן ב", 58], ["אגרת התשובה — סימן ג", 67], ["אגרת התשובה — סימן ד", 73], ["אגרת התשובה — סימן ה", 79],
      ["אגרת התשובה — סימן ו", 84], ["אגרת התשובה — סימן ז", 90], ["אגרת התשובה — סימן ח", 96], ["אגרת התשובה — סימן ט", 104],
      ["אגרת התשובה — סימן י", 111], ["הוספות — ביאורים לאגרת התשובה (א)", 121], ["הוספות — ביאורים לאגרת התשובה (ב)", 128], ["הוספות — ביאורים לאגרת התשובה (ג)", 136],
      ["הוספות — ביאורים לאגרת התשובה (ד)", 143], ["הוספות — ביאורים לאגרת התשובה (ה)", 152],
    ],
  ];

  const sichosTopicAliases = new Map([
    ["יום כיפור", "יום הכיפורים"], ["חקת", "חוקת"],
    ["כי תבא", "כי תבוא"], ["שבועות", "חג השבועות"],
    ["סוכות", "חג הסוכות"], ["סוכות ושמיני עצרת", "שמיני עצרת ושמחת תורה"],
    ["יוהכ", "יום הכיפורים"],
  ]);

  function sichosVolumeContents(volume) {
    const number = bookUnitNumber(volume.replace(/^חלק\s+/, ""));
    return sichosContents[number - 1] || [];
  }

  const _sichosSectionIndexes = new Map();
  function getSichosSectionIndex(volume, contents) {
    let idx = _sichosSectionIndexes.get(volume);
    if (idx) return idx;
    const exactTitles = new Set();
    const byTopic = new Map();
    const byTopicOrd = new Map();
    const addTo = (map, key, title) => {
      let arr = map.get(key);
      if (!arr) { arr = []; map.set(key, arr); }
      arr.push(title);
    };
    for (let i = 0; i < contents.length; i++) {
      const title = contents[i][0];
      exactTitles.add(title);
      const [name, designation] = title.split(" — ");
      const topic = normSearchText(name);
      const ord = designation?.match(/^שיחה ([א-ט])(?:$|\s)/)?.[1];
      addTo(byTopic, topic, title);
      if (ord) addTo(byTopicOrd, `${topic}\0${ord}`, title);
    }
    idx = { exactTitles, byTopic, byTopicOrd };
    _sichosSectionIndexes.set(volume, idx);
    return idx;
  }

  function sichosSection(volume, label) {
    if (!volume || !label) return label;
    const contents = sichosVolumeContents(volume);
    const raw = normSearchText(label);
    if (volume === "חלק ד" && /פרקי אבות פרק שני שיחה א/.test(raw)) return "פרקי אבות — פרק ב׳";
    if (volume === 'חלק ל"ט' && /(?:הוספות אגרת התשובה שיחה ב|אגהת .* חלק ב)/.test(raw)) {
      return "הוספות — ביאורים לאגרת התשובה (ב)";
    }
    if (volume === 'חלק ל"ט' && /אגהת .* חלק א/.test(raw)) return "הוספות — ביאורים לאגרת התשובה (א)";
    const idx = getSichosSectionIndex(volume, contents);
    if (idx.exactTitles.has(label)) return label;
    const text = label.replace(/\s*\((?![א-ט]\)).+$/, "");
    const ordinal = text.match(/(?:שיחה\s+|\()([א-ט])(?:['׳]|\)|(?=\s|$))/)?.[1];
    const topicText = text
      .replace(/^לי?קוטי שיחות\s*/, "")
      .replace(/חלק\s+[א-ת"״׳']+\s*/g, "")
      .replace(/^(?:פרשת|על)\s+/, "")
      .replace(/\s+הרב יואל כהן$/, "")
      .replace(/\s*(?:שיחה\s+[א-ט]['׳]?|\([א-ט]\))\s*$/, "");
    const originalTopic = normSearchText(topicText);
    const topic = sichosTopicAliases.get(originalTopic) || originalTopic;
    const topicCandidates = new Set([topic, originalTopic]);
    if (ordinal && /^.+ (שבת חזון|נחמו)$/.test(topic)) {
      topicCandidates.add(topic.replace(/ (שבת חזון|נחמו)$/, ""));
    }
    const matches = new Set();
    topicCandidates.forEach((cand) => {
      const hits = ordinal ? idx.byTopicOrd.get(`${cand}\0${ordinal}`) : idx.byTopic.get(cand);
      if (hits) for (let i = 0; i < hits.length; i++) matches.add(hits[i]);
    });
    return matches.size === 1 ? matches.values().next().value : label;
  }

  const annualMaamarContents = new Map([
    // https://media.col.org.il/files/uploads/original/2019/03/5ca08da2cf1bd_1554025890.pdf#page=4
    ["ספר המאמרים תש\"ח", [
      ["עלה אלקים בתרועה", 3], ["זה היום תחילת מעשיך", 12], ["שיר המעלות ממעמקים", 19],
      ["דרשו הוי׳ בהמצאו", 23], ["כי חלק הוי׳ עמו", 27], ["ולקחתם לכם", 33],
      ["תודיעני אורח חיים", 37], ["ביום השמיני עצרת (שמיני עצרת)", 43], ["ביום השמיני עצרת (שמחת תורה)", 51],
      ["וייצר ה׳ אלקים", 57], ["וירח ה׳ את ריח", 67], ["ויחלום והנה סלם", 80],
      ["כי מנסה", 94], ["אמר רבא חייב איניש לבסומי בפוריא", 107], ["היושבת בגנים", 131],
      ["כי בחפזון", 151], ["כימי צאתך", 159], ["אני לדודי", 181],
      ["א. צאינה וראינה", 201], ["ב. והר סיני עשן כולו", 208], ["ג. אנכי הוי׳ אלקיך", 217],
      ["ועבדי דוד מלך", 225], ["זה היום עשה הוי׳", 239], ["עשרה שיושבים", 265],
      ["אי׳ במדרש תהלים", 271], ["לדוד הוי׳ אורי וישעי", 279], ["אשרי העם יודעי תרועה", 284],
    ]],
    // https://chabadpedia.net/images/3/3c/%D7%A1%D7%A4%D7%A8_%D7%94%D7%9E%D7%90%D7%9E%D7%A8%D7%99%D7%9D_%D7%AA%D7%A8%D7%A0%22%D7%96.pdf#page=5
    ["ספר המאמרים תרנ\"ז", [
      ["זה היום", 1], ["ובכן יתקדש", 14], ["אמנם עדיין צריך להבין", 27],
      ["בעשרה מאמרות", 31], ["תנו רבנן נר חנוכה", 34], ["כה אמר גו׳ מהלכים בין העומדים", 39],
      ["וידעת היום — מוסקבא", 45], ["ויאמר יהושע בעבר הנהר", 60], ["ששת ימים תאכל מצות", 73],
      ["ה׳ מלך", 89], ["אני ה׳ לא שניתי", 96], ["בזאת יבוא אהרן", 101],
      ["קדושים תהיו", 107], ["וספרתם לכם", 113], ["אם בחוקותי", 118],
      ["והר סיני עשן", 125], ["אתה קדוש", 133], ["ולהבין בתוספת ביאור", 142],
      ["והוא כחתן", 148], ["הנחמדים מזהב"], ["צאינה וראינה"],
      ["בן פורת יוסף"], ["להבין ההפרש שבין מזבח וקטורת"], ["כי בועליך עושיך"],
      ["כל הנהנה (קטן)"], ["שמח תשמח (הגדול)", 173], ["בן פורת יוסף (הנחה א׳)", 287],
      ["בן פורת יוסף (הנחה ב׳)", 292], ["שוש תשיש (הנחה)", 295], ["אני לדודי (הנחה)", 298],
    ]],
    // https://chabadpedia.co.il/images/d/d8/5685_-_%D7%AA%D7%A8%D7%A4_%D7%94.pdf#page=5
    ["ספר המאמרים תרפ\"ה", [
      ["ובחודש השביעי", 1], ["שיר המעלות ממעמקים", 18], ["ולקחתם לכם", 31],
      ["ביום השמיני עצרת", 42], ["וייצר הוי׳ אלקים את האדם", 55], ["וירח הוי׳ את ריח", 66],
      ["פדה בשלום", 75], ["וישב יעקב", 89], ["נר חנוכה מצוה להניחה", 96],
      ["ויאמר יוסף וגו׳ העוד אבי", 106], ["אמר רבי יהושע בן לוי בא וראה", 115], ["הבאים ישרש", 125],
      ["וידבר וגו׳ אני הוי׳", 139], ["גדולים מעשה צדיקים", 141], ["ויאמר וגו׳ מה תצעק", 154],
      ["זה יתנו", 166], ["ועשו לי מקדש", 178], ["זכור", 189],
      ["ויאמר משה וגו׳ בחר לנו", 192], ["ביום השני הקריב נתנאל", 210], ["כי עמך מקור חיים", 222],
      ["כי כאשר השמים", 232], ["כשמן הטוב", 246], ["אין הקב״ה בא בטרוניא", 257],
      ["הבונה בשמים מעלותיו", 264], ["ויחד לבבנו", 279], ["וידבר אלקים", 295],
      ["יהי הוי׳ אלקינו עמנו", 308], ["מרגלא בפומיה דרב לא כעולם הזה", 323], ["לדוד הוי׳ אורי", 333],
    ]],
    // https://media.col.org.il/files/uploads/original/2019/03/5ca073154a403_1554019093.pdf#page=5
    ["ספר המאמרים עת\"ר", [
      ["תקעו בחדש", 1], ["לך אמר לבי", 8], ["אחת שאלתי", 16],
      ["בסוכות תשבו", 23], ["חסידים ואנשי מעשה", 30], ["ביום השמיני עצרת", 35],
      ["ותנח התיבה", 45], ["והנה בזוהר חלק א׳", 49], ["וביאור הענין", 53],
      ["ואברהם זקן", 57], ["ויאמר לו יהונתן", 62], ["ושבתי בשלום", 69],
      ["ויקרא וגו׳ פניאל (וישלח)", 78], ["ויקרא וגו׳ פניאל (י״ט כסלו)", 85], ["וישב יעקב", 91],
      ["נר חנוכה מצוה", 98], ["ויגש אליו", 105], ["ואני נתתי", 112],
      ["ומשה היה רועה", 120], ["אז ישיר", 126], ["וישמע יתרו", 132],
      ["ואלה המשפטים", 144], ["וזאת התרומה", 151], ["ועשית ציץ", 159],
      ["כי תשא", 166], ["אמנם", 172], ["וקדשתם את שנת", 178],
      ["בקר ויודע", 180], ["לא הביט און (רושם)", 189], ["לא הביט און", 189],
      ["וביום השבת שני כבשים", 197], ["וידבר וגו׳ המטות", 202], ["אלה מסעי", 209],
      ["איכה ישבה", 213], ["נחמו נחמו", 218], ["נחמו נחמו (הנחה)", 221],
      ["והסיר הוי׳ ממך (רושם)", 232], ["אני לדודי", 232], ["כי תהיינה לאיש", 239],
      ["אמנם עדיין — סיום ההמשך", 243], ["ועתה יגדל נא (הנחה קצרה)", 253], ["הללו את ה׳ (הנחה)", 259],
      ["ותנח התיבה (הנחה)", 264], ["אחר הדברים האלה (הנחה)", 270], ["ואברהם זקן (הנחה)", 280],
      ["וידבר וגו׳ וארא (הנחה)", 288], ["החודש הזה לכם (הנחה)", 295], ["מצה זו (הנחה)", 304],
      ["אז ישיר (הנחה)", 313], ["ועתה יגדל נא (הנחה)", 326], ["והסיר ה׳ ממך (הנחה)", 334],
      ["אני לדודי (הנחה)", 343], ["אתם נצבים (הנחה)", 355],
    ]],
    // https://media.col.org.il/files/uploads/original/2019/05/5ce271d0a37d2_1558344144.pdf#page=5
    ["המשך תרנ\"ט", [
      ["א. יו״ט של ר״ה", 1], ["ב. יחיינו מיומים", 13], ["ג. שובה ישראל", 25],
      ["מהרה וגו׳ קול חתן", 223], ["ד. לולב וערבה", 39], ["ה. וביום השמיני עצרת", 58],
      ["החלצו", 225], ["ו. אלה תולדות השמים והארץ", 71], ["ז. פקדת הארץ", 80],
      ["ח. לכל תכלה", 91], ["א. ויהי הוא טרם", 111], ["ב. כשמן הטוב", 122],
      ["ג. ויצג את המקלות", 133], ["א. פדה בשלום", 148], ["ב. תנו רבנן נר חנוכה", 161],
      ["ג. כי נר מצוה", 179], ["איתא במדרש רבה שמות דו פרצופים", 256], ["יש לומר ענין ולא יסף", 259],
      ["ובאבוד רשעים רינה", 260], ["א. צאינה וראינה", 193], ["ב. פנים בפנים", 204],
      ["ג. צאינה וראינה", 211], ["וספרתם (הנחה)", 265], ["איתא בזוהר חלק ג׳ — כ״ק אדמו״ר מהוריי״צ", 269],
    ]],
    // https://media.col.org.il/files/uploads/original/2019/03/5ca08bdd3aa4e_1554025437.pdf#page=8
    ["ספר המאמרים תרפ\"ז", [
      ["וביום שמחתכם", 1], ["אנכי אנכי הוא מוחה", 13], ["ולקחתם לכם", 26],
      ["ביום השמיני עצרת", 36], ["צהר תעשה", 51], ["ויצא יעקב", 62],
      ["קטנתי", 70], ["פדה בשלום", 81], ["קרוב הוי׳ לכל קוראיו (וישב)", 91],
      ["ואתה ברחמיך", 97], ["וכי ימכור איש את בתו", 104], ["ועשו ארון", 109],
      ["וקיבל היהודים", 110], ["זכור", 125], ["פזר נתן", 138],
      ["טוב שם", 150], ["ונחה עליו", 163], ["כי לי בני ישראל עבדים", 174],
      ["קרוב הוי׳ לכל קוראיו (נשא)", 183], ["מן המיצר", 189], ["יהי הוי׳ אלקינו עמנו", 195],
      ["גפן ממצרים תסיע"], ["באתי למקלטי ביום ב׳ ד׳ תמוז", 197], ["הוי׳ לי בעוזרי", 201],
      ["ברוך הגומל (י״ג תמוז)", 208], ["ברוך הגומל (סעודת הודאה)", 211], ["שאו ידיכם קודש", 217],
      ["קודש ישראל", 222], ["היו צריה לראש", 230],
    ]],
    // https://chabadpedia.co.il/images/b/b4/%D7%94_%D7%A9%D7%AA.pdf#page=10
    ["ספר המאמרים ת\"ש", [
      ["בראשית ברא אלקים", "א"], ["וירח הוי׳ את ריח הניחוח", "ה"], ["ויאמר וגו׳ לך לך", "יב"],
      ["ויהי אחר הדברים האלה", "כא"], ["אתה וגו׳ אשר בחרת באברם", "ל"], ["ויתן לך האלקים", "לו"],
      ["ויחלום והנה סולם", "מח"], ["ויקח מן הבא בידו", "נד"], ["כי הוא יברך את הזבח", "סב"],
      ["מאי מברך", "ע"], ["ותקרא את שמו שת (יידיש)", "עז"], ["צהר תעשה לתבה (יידיש)", "עט"],
      ["ויאמר וגו׳ לך (יידיש)", "פה"], ["ויהי אחר הדברים (יידיש)", "צד"], ["בלילה ההוא נדדה שנת המלך", 5],
      ["כי עמך מקור חיים", 11], ["החודש הזה לכם", 19], ["אשרינו מה טוב חלקנו", 30],
      ["אור לארבעה עשר", 37], ["כי ישאלך בנך מחר", 43], ["ויקם עדות ביעקב", 51],
      ["אז ישיר משה", 58], ["עוטה אור כשלמה", 67], ["רבי אומר איזוהי דרך", 72],
      ["את שבתותי תשמרו", 79], ["אם בחוקותי תלכו", 88], ["חביב אדם שנברא בצלם", 95],
      ["איש על דגלו", 99], ["ביום השני הקריב", 107], ["וכל העם רואים", 111],
      ["ואהי׳ אצלו אמון", 119], ["בהעלותך את הנרות", 125], ["ועתה יגדל נא כח אדנ־י", 133],
      ["כל המאריך באחד", 140], ["אהללה הוי׳ בחיי", 143], ["אתה הראת לדעת", 146],
      ["אני לדודי ודודי לי", 150], ["השקיפה ממעון קדשך", 155], ["על שלשה דברים העולם עומד", 160],
      ["לך אמר לבי", 163],
    ]],
    // https://media.col.org.il/files/uploads/original/2019/03/5ca07984bdd45_1554020740.pdf#page=6
    ["ספר המאמרים תרנ\"ד", [
      ["א. ובחדש השביעי", 1], ["ב. והענין כו׳ זה היום", 13], ["ושאבתם", 19],
      ["תורה צוה", 26], ["אין ערוך", 37], ["את קשתי נתתי", 43],
      ["ויאמר וגו׳ לך לך", 47], ["ואברהם זקן", 55],
      ["ויתן לך", 65], ["והאבן הזאת", 72], ["ויקח מן הבא", 77],
      ["לעולם יהא אדם זהיר בתפלת המנחה", 87], ["מצותה משתשקע", 97], ["מי יתנך כאח לי", 104],
      ["חכלילי עינים", 110], ["קודש ישראל", 117], ["והיה אור הלבנה", 124],
      ["החדש הזה לכם", 131], ["ויט משה את ידו", 139], ["ויבוא משה בתוך הענן", 147],
      ["והבריח התיכון", 156], ["ואתה תצוה", 166], ["הנה אנכי כורת ברית", 173],
      ["כי תשא", 181], ["וישם את הכיור", 188], ["זכור וגו׳ עמלק", 196],
      ["ובבואה לפני המלך", 203], ["א. כי ישאלך בנך", 216], ["ב. הים ראה וינוס", 228],
      ["ואני תפלתי", 236], ["דבר וגו׳ קדושים תהיו", 245], ["כל שמעשיו מרובין", 252],
      ["להבין ענין הילולא דרשב״י", 261], ["פתח ר׳ יצחק וכו׳ דומה דודי", 272], ["וזכרתי את בריתי יעקב", 275],
      ["א. וביום הבכורים", 284], ["ב. צאינה וראינה", 297], ["כה תברכו", 311],
      ["בהעלותך", 318], ["דודי לי ואני לו", 326], ["אתם נצבים או כי תצא", 333],
      ["אז תשמח בתולה במחול (הנחה, תרל״ט)", 337], ["אנכי אנכי (הנחה)", 339], ["זכור (הנחה)", 341],
      ["אז ישיר (הנחה)", 346],
    ]],
    // https://chabadpedia.co.il/images/b/b6/%D7%AA%D7%A9_%D7%99.pdf#page=7
    ["ספר המאמרים תש\"י", [
      ["יו״ט של ר״ה שחל להיות בשבת", 3], ["כי חק לישראל הוא", 13], ["אמר רבא כל המעביר על מדותיו", 31],
      ["אתה הבדלת אנוש מראש", 41], ["יהי הוי׳ אלקינו עמנו", 51], ["בסכות תשבו שבעת ימים", 53],
      ["ביום השמיני עצרת תהיה לכם", 71], ["זה היום תחלת מעשיך", 95], ["א. באתי לגני אחותי כלה", 111],
      ["ב. היושבת בגנים", 119], ["ג. ולבאר בעומק יותר", 131], ["ד. והנה ב׳ ענינים אלו", 151],
      ["בעצם היום הזה", 171], ["עשר תעשר את כל תבואת זרעך", 177], ["מה יפית ומה נעמת", 207],
      ["א. וכל העם רואים את הקולות", 223], ["ב. וירא העם וינועו", 231], ["ג. ויספו ענוים בהוי׳ שמחה", 237],
      ["השם נפשנו בחיים", 255], ["השקיפה ממעון קדשך", 272], ["לך אמר לבי", 281],
    ]],
    // https://chabadpedia.co.il/images/f/f2/%D7%A1%D7%A4%D7%A8_%D7%94%D7%9E%D7%90%D7%9E%D7%A8%D7%99%D7%9D_%D7%A2%D7%98%D7%A8%22%D7%AA.pdf#page=8
    ['ספר המאמרים עטר"ת', [
      ["זה היום", 1], ["ולהבין בתוספת ביאור", 8], ["והנה בכדי", 14],
      ["ולקחתם לכם", 24], ["ביום השמיני", 663], ["להבין ענין שמחת תורה", 31],
      ["ויקח הוי׳ אלקים את האדם", 38], ["וירח הוי׳ את ריח", 46], ["ויאמר וגו׳ לך", 56],
      ["ויאמר אדנ־י וגו׳ במה אדע", 63], ["וירא אליו", 70], ["והוי׳ אמר המכסה", 79],
      ["ויהיו חיי שרה", 87], ["ויעתק משם", 98], ["ויחלום והנה סולם", 107],
      ["קטנתי", 116], ["רשימת דברים באותיות המחשבה", 673], ["פדה בשלום (מוצאי י״ט כסלו)", 126],
      ["פדה בשלום (כ׳ כסלו)", 130], ["כל המאריך באחד", 137], ["נר חנוכה מצוה", 143],
      ["ויהי מקץ", 149], ["ויגש אליו", 160], ["נפתלי אילה", 169],
      ["וילך איש מבית לוי", 178], ["וארא אל אברהם", 187], ["החדש הזה (בא)", 196],
      ["אז ישיר", 206], ["וידבר וגו׳ אנכי (יתרו)", 215], ["ועבדתם את הוי׳ אלקיכם", 225],
      ["ויקחו לי תרומה", 235], ["ואתה תצוה", 245], ["ויתן אל משה ככלותו", 256],
      ["כי תשא", 267], ["וישם את הכיור", 279], ["זכור וגו׳ עמלק", 289],
      ["חייב אינש", 299], ["ויהי אומן", 308], ["וידבר וגו׳ פרה", 313],
      ["החדש הזה (שמיני)", 323], ["ואיש כי ימרט", 333], ["אור לארבעה עשר", 343],
      ["כי ישאלך בנך", 351], ["אנכי הוי׳ אלקיך (חול המועד פסח)", 360], ["ויולך הוי׳ את הים", 370],
      ["וכל אדם לא יהיה", 379], ["דבר וגו׳ קדושים", 387], ["כל שמעשיו מרובין", 396],
      ["את שבתותי", 404], ["להבין ענין הילולא דרשב״י", 413], ["אם בחוקותי", 420],
      ["איש על דגלו", 430], ["אנכי הוי׳ אלקיך (ליל א׳ דשבועות)", 438], ["וידבר וגו׳ אנכי (ליל ב׳ דשבועות)", 448],
      ["ויאמר משה וגו׳ אל תיראו", 455], ["ביום השני הקריב", 465], ["בהעלותך", 473],
      ["והיה לכם לציצית", 481], ["ויקח קרח", 493], ["אז ישיר ישראל", 505],
      ["זאת התורה", 515], ["מי מנה", 519], ["צו וגו׳ את קרבני", 528],
      ["וידבר וגו׳ המטות", 537], ["אלה מסעי", 548], ["זכור ה׳", 554],
      ["אלה הדברים", 563], ["ואתחנן", 571], ["פנים בפנים", 579],
      ["והיה עקב", 591], ["והיה אם שמוע", 602], ["ראה אנכי", 609],
      ["עשר תעשר", 621], ["ודברו השופטים", 630],
      ["ולא אבה", 631], ["ענין נשך ומרבית", 641], ["והיה כי תבוא", 642],
      ["אני לדודי", 650],
    ]],
    // https://drive.google.com/file/d/1tr74pulWfRxJh6K0l0K-0AVD-cKaprEG/view
    // Pages 235–272 of Sefer HaMaamarim 5665
    ["המשך חג השבועות תרס\"ה", [
      ["וכל העם רואים", 235], ["ואל מי תדמיוני", 248], ["נשא את ראש", 255], ["ועתה יגדל נא", 266],
    ]],
    ["ספר המאמרים תרס\"ה", [
      ["א. יו״ט של ר״ה", 1], ["ב. טוב טעם ודעת", 9], ["ג. אנכי וגו׳ מוחה", 20],
      ["ד. ולקחתם לכם", 30], ["ה. ביום השמיני עצרת", 38], ["ו. ויאמר אלקים יהי רקיע", 47],
      ["ז. והנה ידוע דגם בכללות ז״א", 59], ["ח. והנה באמת ב׳ הענינים", 69], ["ט. והנה ענין גילוי התענוג", 77],
      ["י. והנה בליל ר״ה", 87], ["ויגדלו הנערים", 95], ["החדש הזה", 109],
      ["אז ישיר", 119], ["וידבר וגו׳ אנכי", 128], ["אם כסף תלוה", 138],
      ["לעומת המסגרת", 148], ["ועשית בגדי קודש", 164], ["ראה קראתי בשם", 176],
      ["כי תשא וגו׳ זה יתנו", 189], ["ויחד לבבנו לאהבה", 201], ["זכור את אשר", 210],
      ["זאת חקת", 224], ["היושבת בגנים", 232], 
      ["ומעתה צ״ל ענין ההמשכה מחו״ב לז״א", 273], ["ציון במשפט", 284], ["הטוב כי לא כלו רחמיך (הנחה)", 297],
      ["ולא ידע איש את קבורתו (הנחה)", 301], ["פדה בשלום (הנחה)", 311], ["וידבר וגו׳ ערי מקלט תהיינה (הנחה)", 317],
      ["כי תצא (הנחה)", 329], ["אתם נצבים (הנחה)", 341],
    ]],
    // https://media.col.org.il/files/uploads/original/2019/05/5ce272cd14706_1558344397.pdf#page=9
    ["ספר המאמרים תרמ\"ג", [
      ["ויאמר ה׳ הן עם אחד", 3], ["ויאמר גו׳ לך לך", 9], ["וה׳ פקד את שרה", 283],
      ["ויהיו חיי שרה", 15], ["אלה תולדות", 26], ["תנו רבנן נר חנוכה", 35],
      ["ויחי יעקב", 51], ["וילך איש מבית לוי", 59], ["וביאור כו׳ באתי לגני", 68],
      ["להבין ההפרש בין תורה לתפלה", 74], ["וירד הוי׳ על הר סיני", 75], ["ר׳ ברכיה פתח לך הוי׳ הגדולה", 85],
      ["האומנם ישב אלקים", 94], ["והנה כתיב ואשים דברי בפיך", 101], ["להבין ענין מצות אכילת מצה", 108],
      ["קול דודי הנה זה בא", 116], ["את שבתותי תשמרו", 125], ["אם בחוקותי", 132],
      ["אני לדודי ודודי לי", 139],
    ]],
    // https://drive.google.com/file/d/105JLHkhAZDfoMF9vyxmh99irwoFBIJKn/view
    ["ספר המאמרים תרנ\"ה", [
      ["אך בעשור", 1], ["ביום השמיני עצרת", 7], ["בראשית ברא", 11],
      ["לך לך", 18], ["ויטע אשל", 27], ["ויחלום", 40],
      ["ויצב שם מזבח", 49], ["ברוך שעשה נסים", 59], ["כי עבדך ערב", 60],
      ["הוא אהרן ומשה", 62], ["ויהי בעצם היום", 71], ["אז ישיר", 80],
      ["בחדש השלישי", 88], ["דרש ריש לקיש בר סיסי בנהרדעא", 94], ["וזאת התרומה", 107],
      ["זכור וגו׳ עמלק", 122], ["זאת חקת", 131], ["ויקהל משה", 137],
      ["א. מצה זו", 144], ["ב. ומעתה צ״ל ענין מצרים", 154], ["משכני אחריך", 165],
      ["רפאני", 180], ["וכל העם רואים", 187], ["ולהבין ביאור ענין ג׳ דברים", 199],
      ["ודמות החיות", 214], ["להבין ההפרש בין ברכות ק״ש וק״ש", 222], ["אני לדודי", 233],
      ["תקעו בחדש (הנחה)", 416], ["היום הרת עולם (הנחה)", 423], ["שיר המעלות ממעמקים (הנחה)", 427],
      ["יונתי בחגוי הסלע (הנחה)", 428], ["אמר רבי עקיבא אשריכם ישראל (הנחה)", 436], ["וטהר לבנו (הנחה)", 440],
    ]],
    // https://drive.google.com/file/d/1dhm1Zqkh9OQ4miSCQneOFgBVvLCrRyZ0/view
    ["ספר המאמרים תרס\"ט", [
      ["זה היום תחלת מעשיך", 1], ["אני לדודי", 9], ["אנכי וגו׳ פשעיך", 19],
      ["ושאבתם מים", 29], ["למען דעת", 38], ["אלה תולדות השמים", 48],
      ["אמנם שם הוי׳ הב׳", 53], ["אמנם בפרטיות ענין הוא ושמו", 61], ["והנה האדם יש בו ג״כ", 70],
      ["וזהו נעשה אדם לשון רבים", 76], ["ואמנם אעפ״כ גם הביטול", 84], ["כי נר מצוה", 90],
      ["והנה ענין התפלה", 99], ["והענין כו׳ מי כהוי׳ אלקינו", 106], ["והנה בזהר פקודי", 114],
      ["ואלה שמות בני ישראל הבאים", 229], ["וימת יוסף ואחיו", 230], ["ובני ישראל פרו וישרצו", 231],
      ["ויקם מלך חדש", 232], ["ויהי בימים הרבים", 234], ["וידבר כו׳ אני ה׳ (אופן א׳)", 133],
      ["וידבר כו׳ אני ה׳ (אופן ב׳)", 134], ["וארא אל אברהם", 136], ["ויבוא משה ואהרן", 142],
      ["ויהי בשלח פרעה", 235], ["ויהי בימי אחשורוש", 142], ["משלוח מנות איש לרעהו", 156],
      ["אדם כי יקריב", 157], ["וידבר וגו׳ אנכי", 160], ["אורח חיים פן תפלס", 168],
      ["פנים בפנים", 175], ["ויהי בנסוע", 184], ["ויאמר וגו׳ אתה ובניך", 192],
      ["וידבר וגו׳ קח את המטה (רושם)", 203], ["לא הביט און", 205], ["עולת תמיד", 213],
      ["ציון במשפט", 222], ["נחמו נחמו (רושם)", 225], ["וירא והנה איל (הנחה)", 242],
      ["להבין ענין האבילות דשבת (הנחה)", 254], ["וישא אהרן את ידו (הנחה)", 292], ["זה היום (הנחה)", 303],
    ]],
    // https://chabadpedia.co.il/images/6/61/%D7%AA%D7%A9_%D7%90.pdf#page=2
    ["ספר המאמרים תש\"א", [
      ["תקעו בחדש שופר", 1], ["אמר רבי יוסי יהא חלקי", 10], ["ויטע אשל", 13],
      ["ויחד לבבנו", 20], ["אלקי עולם", 27], ["ולא נבוש ולא נכלם", 32],
      ["אבינו מלכנו בעבור שמך", 41], ["יחיינו מיומים", 47], ["אמר רבי אלעזר כל העוסק בתורה", 53],
      ["מאי חנוכה", 58], ["ואתה ברחמיך הרבים", 63], ["איש יהודי", 67],
      ["קול קורא במדבר", 74], ["בעצם היום הזה", 81], ["עשר תעשר", 87],
      ["משכבי (שמיני)", 93], ["אמר רבי אלעזר תלמידי חכמים מרבים שלום", 100], ["טעמו וראו", 105],
      ["וידעת היום", 111], ["ואהבת את הוי׳ אלקיך", 115], ["משכבי (במדבר)", 119],
      ["והר סיני עשן כולו", 125], ["והוי׳ בהיכל קדשו", 130], ["אתה הוא הוי׳ לבדך", 134],
      ["כי עמך מקור חיים", 141], ["דעו כי הוי׳", 146], ["זכרנו לחיים", 151],
    ]],
    // https://chabadpedia.co.il/images/9/9e/5686_-_תרפ_%D7%95.pdf#page=4
    ["ספר המאמרים תרפ\"ו", [
      ["זה היום", 1], ["אתה זוכר", 14], ["שובה ישראל", 27],
      ["ולקחתם לכם", 38], ["ביום השמיני עצרת", 55], ["ורוח אלקים מרחפת", 66],
      ["כל ישראל יש להם", 79], ["ויאמר הוי׳ אל אברם לך לך", 89], ["כי ידעתיו", 101],
      ["ואברהם זקן", 114], ["הקל קול", 124], ["שפתי חכמים יזרו דעת", 133],
      ["ועלו מושיעים", 143], ["כל המאריך", 151], ["ואתה ברחמיך", 163],
      ["יפה שעה אחת בתשובה ומעשים טובים", 178], ["כי נר מצוה (ויגש)", 186], ["כי תשא", 192],
      ["כענבים במדבר מצאתי", 200], ["כי נר מצוה (ויקהל–פקודי)", 213], ["ואתם הדבקים", 222],
      ["באתי לגני", 231], ["כימי צאתך", 244], ["וידבר וגו׳ אחרי מות", 257],
      ["ושמרתם מצותי", 270], ["וביום הביכורים", 282], ["אתם ראיתם", 294],
      ["כה תברכו", 306], ["דבר וגו׳ בהעלותך", 321], ["ועתה יגדל נא", 331],
      ["פנחס בן אלעזר", 338],
    ]],
    // https://chabadpedia.co.il/images/d/d1/%D7%AA%D7%A9_%D7%92.pdf#page=2
    ["ספר המאמרים תש\"ג", [
      ["יום טוב של ראש השנה", 7], ["אדון עולם", 10], ["שיר המעלות", 18],
      ["יבחר לנו את נחלתנו", 26], ["טוב טעם ודעת", 36], ["בסכות תשבו", 43],
      ["ביום השמיני עצרת", 53], ["אתה הראת לדעת", 59], ["בראשית ברא", 66],
      ["לעולם יהא אדם", 72], ["וידעת היום", 79], ["ארדה נא ואראה", 88],
      ["כה אמר ה׳", 97], ["ואני תפלתי", 107], ["אני ישנה", 113],
      ["אנכי הוי׳ אלקיך", 120], ["ויסעו מרפידים", 127], ["מי העיר ממזרח", 137],
      ["ישא הוי׳ פניו", 145], ["בהעלותך את הנרות", 153], ["חביב אדם", 161],
      ["ויקח קרח", 169], ["אלקים א־לי אתה", 178], ["פדה בשלום נפשי", 184],
      ["אשרי העם יודעי תרועה", 190],
    ]],
    // https://chabadpedia.co.il/images/9/9f/ספר_המאמרים_קונטרסים_-_חלק_ב'.pdf#page=6
    ["ספר המאמרים קונטרסים ב", [
      ["ועתה שמע אלקינו", 550], ["הטה אלקי אזנך", "רעח"], ["אר\"י לא ברא", 560],
      ["זכור את אשר עשה", 570], ["והי׳ כאשר ירים משה", "רפח"], ["טעמו וראו", 580],
      ["כה אמר ה׳", "רצג"], ["חכמות בחוץ", "רצה"], ["וישא אהרן את ידיו", 596],
      ["שאו ידיכם קדש", "שא"], ["אז יבקע", "שה"], ["ועתה יגדל", "שח"],
      ["ואני תפלתי", "שיא"], ["כי לא יטוש", "שיד"], ["זה היום", 636],
      ["מן המיצר", "שכב"], ["ממעמקים", 650], ["שובה ישראל", "שכח"],
      ["שוקיו עמודי שש", 660], ["בריש הורמנתא דמלכא", "שלב"], ["בורא ניב שפתים", 670],
      ["ביום השמיני עצרת (עמ׳ שלח)", "שלח"], ["ויקח ה׳ אלקים", "שמא"], ["צהר תעשה לתיבה", 686],
      ["אגורה באהלך", "שנ"], ["אמרת ה׳ צרופה", "שנב"], ["אם רוח המושל", 716],
      ["אשרנו", 728], ["על כן יאמרו המשלים", 738], ["איזהו גבור", "שעג"],
      ["טוב לי תורת פיך", 754], ["יפה שעה אחת", 764], ["רשפי׳ רשפי אש", 772],
      ["תניא שבעה דברים", "שצא"], ["אריב\"ל עתיד הקב\"ה", "שצח"], ["רפאני", "תח"],
      ["ונגלה כבוד הוי׳", "תיא"], ["באתי לגני", 828], ["וידבר אלקים", 836],
      ["דרשו הוי׳", "תכב"], ["מי א־ל כמוך (עמ׳ 852)", 852], ["אר\"י כו׳ לא אבוא", 858],
      ["למרבה המשרה", "תלד"], ["אין עומדין להתפלל (עמ׳ תלז)", "תלז"], ["אין עומדין להתפלל (עמ׳ 880)", 880],
      ["מי א־ל כמוך (עמ׳ תמד)", "תמד"], ["כי ביום הזה", "תמז"], ["ושאבתם מים בששון", 898],
      ["ביום השמיני עצרת (עמ׳ 902)", 902], ["גדולים מעשה צדיקים — תרפ\"ה", 914], ["ביום השני הקריב — תרפ\"ה", "תסה"],
      ["לך אמר לבי — תרצ\"ו", "תעב"], ["אחרי הוי׳ אלקיכם — תרצ\"ז", 950],
    ]],
  ]);

  const annualMaamarAliases = new Map([
    ['ספר המאמרים תרנ"ז', new Map([["וידעת", "וידעת היום — מוסקבא"], ["וידעת מוסקבא", "וידעת היום — מוסקבא"]])],
    ['ספר המאמרים תרפ"ה', new Map([["ביום השני", "ביום השני הקריב נתנאל"], ["ביום השני הקריב", "ביום השני הקריב נתנאל"]])],
    ['ספר המאמרים תש"ח', new Map([
      ["ויחלום", "ויחלום והנה סלם"], ["והר סיני", "ב. והר סיני עשן כולו"],
      ["אנכי ה", "ג. אנכי הוי׳ אלקיך"],
    ])],
    ['ספר המאמרים ת"ש', new Map([["אהללה ה בחיי", "אהללה הוי׳ בחיי"]])],
    ['ספר המאמרים תרנ"ד', new Map([
      ["זכור אשר עשה לך עמלק", "זכור וגו׳ עמלק"],
      ["החודש הזה לכם", "החדש הזה לכם"],
      ["זכור את אשר עשה לך עמלק", "זכור וגו׳ עמלק"],
    ])],
    ['ספר המאמרים תש"י', new Map([
      ["באתי לגני", "א. באתי לגני אחותי כלה"],
      ["באתי לגני תשי", "א. באתי לגני אחותי כלה"],
      ["באתי לגני תשי אות יא המשך פורים", "ג. ולבאר בעומק יותר"],
    ])],
    ['ספר המאמרים עטר"ת', new Map([["וירח", "וירח הוי׳ את ריח"]])],
    ['ספר המאמרים תרס"ה', new Map([["ויחד לבבנו", "ויחד לבבנו לאהבה"]])],
    ['המשך חג השבועות תרס"ה', new Map([
      ["וכל העם", "וכל העם רואים"], ["וכל העם רואים את הקולות", "וכל העם רואים"], ["ועתה יגדל", "ועתה יגדל נא"],
    ])],
    ['ספר המאמרים תרמ"ג', new Map([["האומנם", "האומנם ישב אלקים"], ["האומנם ישב", "האומנם ישב אלקים"]])],
    ['ספר המאמרים תרנ"ה', new Map([["משכני אחריך נרוצה", "משכני אחריך"]])],
    ['ספר המאמרים תש"א', new Map([["אבינו מלכינו", "אבינו מלכנו בעבור שמך"]])],
    ['ספר המאמרים תש"ג', new Map([["יוט של רה", "יום טוב של ראש השנה"]])],
    ["ספר המאמרים קונטרסים ב", new Map([["למרבה המשרה כו תש", "למרבה המשרה"]])],
  ]);

  const _annualMaamarIndexes = new Map();
  function getAnnualMaamarIndex(volume, entries) {
    let idx = _annualMaamarIndexes.get(volume);
    if (idx) return idx;
    const exactTitles = new Set();
    const byBase = new Map();
    const base = text => normSearchText(text.replace(/^ד["״]ה\s+/, "").replace(/^[א-ת]\.\s+/, ""));
    for (let i = 0; i < entries.length; i++) {
      const title = entries[i][0];
      exactTitles.add(title);
      const b = base(title);
      if (!byBase.has(b)) byBase.set(b, title);
      else if (byBase.get(b) !== title) byBase.set(b, null);
    }
    idx = { exactTitles, byBase, edition: normSearchText(volume.replace(/^(?:ספר המאמרים|המשך חג השבועות|המשך)\s+/, "")) };
    _annualMaamarIndexes.set(volume, idx);
    return idx;
  }

  function annualMaamarSection(volume, label) {
    const entries = annualMaamarContents.get(volume);
    if (!entries || !label) return label;
    const idx = getAnnualMaamarIndex(volume, entries);
    if (idx.exactTitles.has(label)) return label;
    const sourceTitle = label.startsWith(volume) ? label.slice(volume.length).trim() : label;
    const withoutVolumeYear = sourceTitle.replace(/\s*\(([^()]*)\)$/, (suffix, value) =>
      normSearchText(value) === idx.edition ? "" : suffix);
    const normalized = normSearchText(withoutVolumeYear.replace(/^ד["״]ה\s+/, "").replace(/^[א-ת]\.\s+/, ""));
    const alias = annualMaamarAliases.get(volume)?.get(normalized);
    if (alias) return alias;
    return idx.byBase.get(normalized) || label;
  }

  // Toras Menachem, Hadranim on Rambam and Shas, general index and chapter headings.
  // https://media.col.org.il/files/uploads/original/2019/05/5cdbf618249bb_1557919256.pdf#page=2
  // https://pnimi.org/hadranim-al-harambam-veshas
  const hadranimContents = new Map([
    ['פתיחה — הדרן על הרמב"ם ומסכת תענית', []],
    ['הדרנים על הרמב"ם', [
      'הדרן על הרמב"ם תשל"ה',
      'הדרן על הרמב"ם תשמ"ו',
      'הדרן על הרמב"ם תנש"א',
    ]],
    ['הדרנים על הש"ס', [
      'הדרן על מסכתות ברכות ומועד קטן',
      'הדרן על מסכתות בני"ך',
      'הדרן על סדר הלימוד ליארצייט',
      'הדרן על ששה סדרי משנה',
      'הדרן על הש"ס',
    ]],
    ['חתימה — הדרן על הרמב"ם ומסכת כתובות', []],
  ]);

  const hadranimAliases = new Map([
    ['הדרן על הרמב"ם — תשל"ה', 'הדרן על הרמב"ם תשל"ה'],
    ['הדרן על הרמב"ם (תשמ"ו)', 'הדרן על הרמב"ם תשמ"ו'],
    ['הדרן על סדר לימוד משניות (יארצייט)', 'הדרן על סדר הלימוד ליארצייט'],
  ]);

  // Kehot, Sefer HaSichos 5749, printed indices in vols. I and II, scan pages 5–8.
  const seferHasichos5749 = [
    ["ברכה, ערב ראש השנה, אחרי הפ״נ כללי", 1],
    ["ש״פ וילך, ו׳ תשרי", 4],
    ["ח׳, ט׳ וי״א תשרי", 14],
    ["ברכה, ערב חג הסוכות, לאנשי כפר חב״ד", 19],
    ["ש״פ בראשית, מבה״ח מרחשון", 21],
    ["ש״פ נח, ד׳ מרחשון", 30],
    ["ש״פ לך לך, י״א מרחשון", 38],
    ["ש״פ וירא, ח״י מרחשון", 48],
    ["ש״פ חיי שרה, מבה״ח כסלו", 58],
    ["יום ב׳ פ׳ תולדות, כ״ז מרחשון", 68],
    ["ר״ח כסלו וש״פ תולדות, ב׳ כסלו", 78],
    ["ש״פ ויצא, יו״ד כסלו", 88],
    ["ש״פ וישלח, טו״ב כסלו", 100],
    ["ש״פ וישב, כ״ד כסלו, ערב חנוכה", 113],
    ["ש״פ מקץ, שבת חנוכה", 124],
    ["ש״פ ויגש, ט׳ טבת ויום א׳, עשרה בטבת", 135],
    ["ש״פ ויחי, ט״ז טבת", 164],
    ["ש״פ שמות, כ״ג טבת, מבה״ח שבט", 175],
    ["ש״פ וארא, ר״ח שבט", 188],
    ["ש״פ בא, ח׳ שבט", 199],
    ["ש״פ בשלח, שבת שירה, חמשה עשר בשבט", 211],
    ["ש״פ יתרו, כ״ב שבט", 225],
    ["ש״פ משפטים, מבה״ח וער״ח אדר ראשון", 243],
    ["ש״פ תרומה, ו׳ אדר ראשון", 255],
    ["ש״פ תצוה, ערב פורים קטן", 268],
    ["ש״פ תשא, כ׳ אדר ראשון", 280],
    ["ש״פ ויקהל, פ׳ שקלים, מבה״ח אדר שני", 292],
    ["יום ג׳ פ׳ פקודי, אדר״ח אדר שני", 306],
    ["ש״פ פקודי, ד׳ אדר שני", 312],
    ["ש״פ ויקרא, פ׳ זכור, י״א אדר שני", 327],
    ["ש״פ צו, פ׳ פרה, י״ח אדר שני", 341],
    ["ש״פ שמיני, פ׳ החודש, מבה״ח ניסן, כ״ה אדר שני", 355],
    ["ש״פ תזריע, ג׳ ניסן", 370],
    ["שבת הגדול, ערב י״א ניסן", 384],
    ["ברכה לי״א ניסן", 398],
    ["ערב שביעי של פסח", 400],
    ["תוכן קצר דשיחת אדר״ח אדר שני", 401],
    ["ש״פ אחרי, מבה״ח אייר", 405],
    ["ש״פ קדושים, ב׳ דר״ח אייר וב׳ אייר", 417],
    ["ב׳ אייר (תוכן קצר)", 432],
    ["ש״פ אמור, ח׳ אייר", 433],
    ["ש״פ בהר, ט״ו אייר", 448],
    ["ש״פ בחקותי, כ״ב אייר", 463],
    ["ש״פ במדבר, מבה״ח וער״ח סיון", 479],
    ["חג השבועות", 493],
    ["קטע משיחת י״ב סיון", 506],
    ["ש״פ נשא, י״ד סיון, ויום א׳ ט״ו סיון", 508],
    ["ש״פ בהעלותך, כ״א סיון", 522],
    ["ש״פ שלח, כ״ח סיון, מבה״ח תמוז", 535],
    ["ש״פ קרח, ה׳ תמוז", 548],
    ["ש״פ חו״ב, י״ב תמוז", 563],
    ["יום ה׳ פ׳ פינחס, י״ז בתמוז", 574],
    ["ש״פ פינחס, י״ט תמוז", 581],
    ["ש״פ מטו״מ, מבה״ח מנ״א", 596],
    ["ש״פ דברים, שבת חזון, ד׳ מנ״א", 608],
    ["ש״פ ואתחנן, שבת נחמו, י״א מנ״א", 621],
    ["אור ליום ד׳ ט״ו מנ״א (תוכן קצר)", 635],
    ["מוצאי ט״ו מנ״א (תוכן קצר)", 638],
    ["ש״פ עקב, ח״י מנ״א", 641],
    ["ש״פ ראה, מבה״ח אלול", 652],
    ["ש״פ שופטים, ב׳ אלול", 666],
    ["ש״פ תצא, ט׳ אלול", 676],
    ["ש״פ תבא, ט״ז אלול", 688],
    ["ש״פ נצו״י, כ״ג אלול", 703],
    ["״הדרן״ על הש״ס", 719],
    ["י״א אייר — להרבנים הראשיים", 738],
    ["י״ד סיון (תוכן קצר)", 759],
    ["מכתב ח״י אלול תשמ״ח", 762],
    ["מכתב ו׳ תשרי תשמ״ט", 767],
    ["מכתב ר״ח ניסן תשמ״ט", 771],
    ["מכתב י״א ניסן תשמ״ט", 776],
    ["מכתב יום א׳ בחוקותי תשמ״ט", 780],
    ["מכתב ר״ח סיון תשמ״ט", 783],
    ["מברקים", 785],
  ];

  // Kehot, Sefer HaSichos 5752, third edition, indices in vols. I and II.
  // https://media.col.org.il/files/uploads/original/2018/11/15403841985bd065c61bc3148848.pdf#page=4
  // https://drive.google.com/file/d/1-tfMWqxboGOAN3bVnF--nbveQNRYWji2/view
  const seferHasichos5752 = [
    ["ברכת ערב ראש השנה לאחרי התרת נדרים", 1],
    ["ברכת ערב ראש השנה אחרי קבלת הפ״נ הכללי", 3],
    ["ש״פ נצבים, יום ב׳ דר״ה וש״פ וילך, ו׳ תשרי", 12],
    ["קונטרס הלכות של תורה שבעל פה שאינן בטלין לעולם", 27],
    ["ליל שמחת תורה", 37],
    ["ש״פ בראשית, מבה״ח מרחשון", 43],
    ["ש״פ נח, ד׳ מרחשון", 58],
    ["ש״פ לך לך, י״א מרחשון", 70],
    ["ש״פ וירא, י״ח מרחשון", 85],
    ["ש״פ חיי שרה, כ״ה מרחשון, מבה״ח כסלו", 97],
    ["ליל ג׳ כ״ח מרחשון, ליל ה׳ אדר״ח כסלו וש״פ תולדות", 114],
    ["ש״פ ויצא, ט׳ כסלו", 134],
    ["ש״פ וישלח, ט״ז כסלו", 155],
    ["מוצאי י״ט–כ׳ כסלו, ביחידות כללית", 168],
    ["ש״פ וישב, כ״ג כסלו, מבה״ח טבת", 174],
    ["יום א׳ כ״ד כסלו, במעמד פרסומי ניסא העולמי", 187],
    ["ש״פ מקץ, שבת חנוכה, אדר״ח טבת", 194],
    ["אור לה׳ טבת", 209],
    ["ש״פ ויגש, ז׳ טבת", 214],
    ["ליל ויום ג׳ פ׳ ויחי, עשרה בטבת, וש״פ ויחי", 228],
    ["ש״פ שמות, כ״א טבת", 244],
    ["ש״פ וארא, כ״ח טבת, מבה״ח שבט", 258],
    ["יום ד׳ פ׳ בא, ג׳ שבט, וש״פ בא, ו׳ שבט", 280],
    ["ש״פ בא, ו׳ שבט, וש״פ בשלח, י״ג שבט", 299],
    ["יום ה׳ פ׳ בשלח, י״א שבט, וש״פ בשלח, י״ג שבט", 308],
    ["חמשה עשר בשבט", 322],
    ["ש״פ יתרו, כ׳ שבט", 331],
    ["קונטרס בך יברך ישראל", 344],
    ["ש״פ משפטים, ז״ך שבט, מבה״ח אדר א׳", 362],
    ["לילות ד׳, ה׳, ו׳ וש״פ תרומה", 380],
    ["ג׳, ועש״ק וש״ק פ׳ תצוה, ז׳, יו״ד וי״א אדר ראשון", 394],
    ["ש״פ תצוה, י״א אדר ראשון", 410],
    ["ג׳, ד׳, ה׳, ועש״ק וש״ק פ׳ כי תשא, י״ד–י״ח אדר ראשון", 423],
    ["ר״ד ש״פ ויקהל, כ״ה אדר ראשון, ש״פ שקלים, מבה״ח אדר שני", 440],
    ["ר״ד ושקו״ט בעת ביקור הרה״ג הר״מ אליהו", 445],
    ["קונטרס בענין מקדש מעט זה בית רבינו שבבבל", 465],
    ["קונטרס ע״ד חלוקת הש״ס בי״ט כסלו", 476],
    ["הוספות והודעה אודות חלוקת הש״ס", 492],
    ["הדרן על מס׳ ברכות ומועד קטן", 502],
    ["מכתב כללי, ח״י אלול תנש״א", 515],
    ["מכתב כללי, כ״א אלול תנש״א", 521],
    ["מברקים", 527],
  ];

  function printedBookVolume(book, volume) {
    if (book === "הדרנים" && volume === 'הדרנים על משניות ויארצייט') return 'הדרנים על הש"ס';
    // Old links to folders that were merged
    if (book === "מאמרים (בלתי מוגה ותורת מנחם)" && volume) {
      if (volume.startsWith("ספר המאמרים באתי לגני")) return "באתי לגני";
      if (volume === "תורת מנחם — מאמרים" || /^ספר המאמרים תש(?:י"ג|ל"ט)$/.test(volume)) return "מאמרים בלתי מוגה";
    }
    if (book === "ספרי המאמרים וקונטרסים" && volume === 'ספר המאמרים תרנ"ט') return 'המשך תרנ"ט';
    return volume;
  }

  function seferHasichos5752Section(item) {
    if (item.b !== "ספר השיחות" || item.v !== 'ספר השיחות תשנ"ב') return "";
    if (item.sec.includes("בית רבינו")) {
      return "קונטרס בענין מקדש מעט זה בית רבינו שבבבל";
    }
    if (item.sec.includes("הלכות")) {
      return "קונטרס הלכות של תורה שבעל פה שאינן בטלין לעולם";
    }
    return "";
  }

  function printedSection(book, label, volume) {
    if (book === "רשימות" && volume === "רשימות" && label) {
      const booklet = /^(?:קונטרס רשימות — )?חוברת\s+([^\s]+)$/.exec(label);
      const number = booklet && bookUnitNumber(booklet[1]);
      if (number >= 1 && number <= 189) return `חוברת ${bookNumberLabel(number)}`;
    }
    if (book === "ספר השיחות" && volume === 'ספר השיחות תשמ"ט' && label === "נצבים") {
      return "ש״פ נצו״י, כ״ג אלול";
    }
    if (book === "הדרנים") return hadranimAliases.get(label) || label;
    if (book === "תורה אור") return torahOrAliases.get(label) || label;
    if (book === "לקוטי תורה") return likuteiTorahAliases.get(label) || label;
    if (book === "ליקוטי שיחות") return sichosSection(volume, label);
    if (book === "ספרי המאמרים וקונטרסים") return annualMaamarSection(volume, label);
    if (book === "ספר המאמרים מלוקט") return melukatSection(volume, label);
    return label;
  }

  function printedBookContents(book, volume) {
    if (book === "ספר השיחות" && volume === 'ספר השיחות תשנ"ב') {
      return seferHasichos5752.map(([title]) => title);
    }
    if (book === "רשימות" && volume === "רשימות") {
      // Original booklet sequence, with the unnumbered insert after booklet 7.
      // https://he.chabad.org/library/article_cdo/aid/2988653
      // https://he.chabad.org/library/article_cdo/aid/6339756
      const booklets = Array.from({ length: 189 }, (_, i) => `חוברת ${bookNumberLabel(i + 1)}`);
      booklets.splice(7, 0, 'רשימת שמחת בית השואבה תרצ"ב');
      return booklets;
    }
    if (book === "ספר השיחות" && volume === 'ספר השיחות תשמ"ט') {
      return seferHasichos5749.map(([title]) => title);
    }
    if (book === "הדרנים") return volume ? hadranimContents.get(volume) || null : [...hadranimContents.keys()];
    if (book === "קונטרסים" && volume) {
      // Numbered sections in the published text, independent of recording coverage.
      // Inyana: https://chabadlibrary.org/books/4500000000
      // Beis Rabbeinu: Sefer HaSichos 5752, vol. I, pp. 400–409.
      const sectionCount = volume === "קונטרס ענינה של תורת החסידות" ? 21
        : volume === "קונטרס בית רבינו שבבבל" ? 8 : 0;
      return sectionCount ? Array.from({ length: sectionCount }, (_, i) => `סעיף ${bookNumberLabel(i + 1)}`) : null;
    }
    if (book === "ספר המאמרים מלוקט") return volume ? melukatContents[melukatVolumes.indexOf(volume)] || null : melukatVolumes;
    const chapters = book === "תורה אור" ? torahOrContents : book === "לקוטי תורה" ? likuteiTorahContents : null;
    if (chapters) return volume ? chapters[volume] || null : Object.keys(chapters);
    if (book === "ליקוטי שיחות" && volume) {
      const entries = sichosVolumeContents(volume);
      return entries.length ? entries.map(([title]) => title) : null;
    }
    if (volume && book === "ספרי המאמרים וקונטרסים") {
      return annualMaamarContents.get(volume)?.map(([title]) => title) || null;
    }
    if (volume) return null;
    if (book === HEMSHECH_SAMECH_VOV) return samechVovContents;
    if (book === HEMSHECH_AYEN_BEIS) return ayenBeisContents;
    if (book === "דרך מצותיך") return derechMitzvotechaContents;
    if (book === "ליקוטי שיחות") {
      return Array.from({ length: 39 }, (_, i) => `חלק ${bookNumberLabel(i + 1)}`);
    }
    const tanya = tanyaContents[book];
    if (!tanya) return null;
    const [unit, count, opening] = tanya;
    const labels = [...opening, ...Array.from({ length: count }, (_, i) => `${unit} ${bookNumberLabel(i + 1)}`)];
    if (book === IGERET_HAKODESH) {
      for (let i = 1; i <= 9; i++) labels.push(`קונטרס אחרון — סימן ${bookNumberLabel(i)}`);
    }
    return labels;
  }

  function getBrowseMismatchLabel(br) {
    if (br.lang !== "all" && br.fmt !== "all") return "אין שיעור בסינון הנוכחי";
    if (br.lang === "he") return "אין שיעור בעברית";
    if (br.lang === "yi") return "אין שיעור באידיש";
    if (br.fmt === "audio") return "אין שיעור בשמע";
    if (br.fmt === "video") return "אין שיעור בווידאו";
    if (br.fmt === "pdf") return "אין קובץ PDF";
    return "אין שיעור בסינון הנוכחי";
  }

  function renderBookContents(br, pool, hasMaamarMode) {
    const isTanya = br.b.startsWith("תניא");
    const byMaamar = br.b === HEMSHECH_SAMECH_VOV || br.b === HEMSHECH_AYEN_BEIS;
    const directToLessons = isTanya || byMaamar || br.b === "דרך מצותיך";
    const [volumeLabel, sectionLabel] = BOOK_INFO[br.b] || ["חלק", "מאמר"];
    const getVolumeOrder = item => byMaamar && !(item.b === HEMSHECH_AYEN_BEIS && item.v.startsWith("סימנים"))
      ? item.mo ?? item.vo
      : item.vo;
    const hasActiveFilter = br.lang !== "all" || br.fmt !== "all";
    const unfilteredBookPool = hasActiveFilter
      ? ITEMS.filter(item => !item.dupOf && item.cat === br.cat && (!br.r || item.r === br.r) && itemMatchesBook(item, br.b))
      : pool;
    const rangeAnalysis = buildRangeSeriesAnalysis(unfilteredBookPool);
    const matchesSamechVovSuccos = item =>
      br.b === HEMSHECH_SAMECH_VOV && br.v === 'בסוכות תשבו - ביום השמיני (תרס"ז)'
      && bookVolumes(item, br.b).includes('בסוכות תשבו (תרס"ז)');
    const volumePool = br.v
      ? pool.filter(item => {
        const cls = classifyBookVolumeUnits(item, rangeAnalysis, br.b);
        return cls.exact.includes(br.v) || cls.rangeOnly.includes(br.v) || matchesSamechVovSuccos(item);
      })
      : pool;
    const printed = printedBookContents(br.b, br.v);
    let level = !br.v
      ? groupBookUnitsWithRanges(pool, item => classifyBookVolumeUnits(item, rangeAnalysis, br.b), getVolumeOrder)
      : null;
    if (br.v && !br.sec && !directToLessons) {
      const sections = groupBookUnits(volumePool, item => bookSections(item, br.v, br.b), bookSectionOrder);
      if (printed || sections.labels.length > 1) level = sections;
    }

    renderBookModeTools(!!level && (printed || level.labels).length > 6, "סנן ברשימה זו...", hasMaamarMode && !isTanya);
    el.browseStepKicker.textContent = br.v ? br.b : (br.r || "");
    if (level) {
      let unfilteredLevel = null;
      if (hasActiveFilter) {
        if (!br.v) {
          unfilteredLevel = groupBookUnitsWithRanges(
            unfilteredBookPool,
            item => classifyBookVolumeUnits(item, rangeAnalysis, br.b),
            getVolumeOrder
          );
        } else {
          const unfilteredVolPool = unfilteredBookPool.filter(item => {
            const cls = classifyBookVolumeUnits(item, rangeAnalysis, br.b);
            return cls.exact.includes(br.v) || cls.rangeOnly.includes(br.v) || matchesSamechVovSuccos(item);
          });
          unfilteredLevel = groupBookUnits(unfilteredVolPool, item => bookSections(item, br.v, br.b), bookSectionOrder);
        }
      }

      el.browseStepTitle.textContent = br.v || br.b;
      el.browseStepSub.textContent = `בחר ${br.v ? sectionLabel : volumeLabel}`;
      const archiveOnly = label => /כללי|ללא ציון|פרקים שונים|כמה פרקים|^כל הפרקים|^שיחות שונות|^שיחות לפי/.test(label);
      const contents = printed || level.labels.filter(label => !archiveOnly(label));
      const printedLabels = new Set(printed);
      const detailFor = label => {
        if (br.b === "ספר המאמרים מלוקט") return melukatIssue(br.v, label);
        if (!br.v) return "";
        const rows = br.b === "ליקוטי שיחות" ? sichosVolumeContents(br.v)
          : br.b === "ספרי המאמרים וקונטרסים" ? annualMaamarContents.get(br.v)
          : br.b === "ספר השיחות" && br.v === 'ספר השיחות תשמ"ט' ? seferHasichos5749
          : br.b === "ספר השיחות" && br.v === 'ספר השיחות תשנ"ב' ? seferHasichos5752 : null;
        const page = rows?.find(([title]) => title === label)?.[1];
        return page ? `עמ׳ ${page}` : "";
      };
      const labels = contents.filter(label => matchesBookContentsFilter([label, detailFor(label)].filter(Boolean).join(" "), br.stageFilter));
      const onlyMelukatVolumes = br.b === "ספר המאמרים מלוקט" && !br.v;
      const remainder = onlyMelukatVolumes ? [] : level.labels.filter(label => (printed ? !printedLabels.has(label) : archiveOnly(label))
        && matchesBookContentsFilter(label, br.stageFilter));
      const supplementary = new Set(remainder);
      const numberedCount = br.b === HEMSHECH_SAMECH_VOV ? samechVovContents.length
        : br.b === HEMSHECH_AYEN_BEIS ? 56 : 0;
      const mismatchLabel = getBrowseMismatchLabel(br);
      const cards = [...labels, ...remainder].map(label => {
        const entry = level.map.get(label);
        const exactLessons = entry?.lessonKeys.size || 0;
        const exactSeries = entry?.gids.size || 0;
        const rangeSeries = [...(entry?.rangeGids || [])].filter(gid => !entry.gids.has(gid)).length;
        const hasExact = exactLessons > 0;
        const hasRangeOnly = !hasExact && rangeSeries > 0;
        const isDisabled = !hasExact && !hasRangeOnly;
        const unfilteredEntry = unfilteredLevel?.map.get(label);
        const hasUnfiltered = !!((unfilteredEntry?.lessonKeys.size || 0) > 0 || (unfilteredEntry?.rangeGids?.size || 0) > 0);
        const unavailableReason = isDisabled ? (hasUnfiltered ? "mismatch" : "unmapped") : "";
        const printedPosition = (printed?.indexOf(label) ?? -1) + 1;
        let badge = "0 סדרות";
        let foot = "0 שיעורים";
        if (hasExact) {
          badge = `${exactSeries} ${exactSeries === 1 ? "סדרה" : "סדרות"}${rangeSeries > 0 ? ` + ${rangeSeries} ${rangeSeries === 1 ? "כללית" : "כלליות"}` : ""}`;
          foot = `${exactLessons} ${exactLessons === 1 ? "שיעור" : "שיעורים"}`;
        } else if (hasRangeOnly) {
          badge = `${rangeSeries} ${rangeSeries === 1 ? "סדרה כללית" : "סדרות כלליות"}`;
          foot = "על כמה סימנים יחד";
        }
        return {
          action: br.v ? "pick-sec" : "pick-vol",
          val: label,
          icon: br.v ? "📖" : "📑",
          disabled: isDisabled,
          rangeOnly: hasRangeOnly,
          unavailableReason,
          unavailableLabel: unavailableReason === "mismatch" ? mismatchLabel : "אין שיעור מקושר",
          badge,
          supplementary: supplementary.has(label),
          sub: detailFor(label),
          printedNumber: printedPosition > 0 && printedPosition <= numberedCount
            ? bookNumberLabel(printedPosition).replace(/"/g, "") : "",
          title: onlyMelukatVolumes ? label.replace(' (מהדורת קה"ת) — חלק', "").replace(/'$/, "׳") : label,
          foot,
        };
      });
      if (!cards.length && br.stageFilter) {
        el.browseStageContent.innerHTML = '<div class="empty-state"><h2>אין התאמה בתוכן העניינים</h2></div>';
      } else {
        renderStepGrid(cards, { compact: true, contents: true });
      }
      return;
    }

    const selectedSection = printedSection(br.b, br.sec, br.v);
    let exactTracks = [];
    let rangeOnlyTracks = [];
    if (br.sec) {
      exactTracks = volumePool.filter(item => bookSections(item, br.v, br.b).includes(selectedSection));
    } else {
      for (const item of volumePool) {
        const cls = classifyBookVolumeUnits(item, rangeAnalysis, br.b);
        if (cls.exact.includes(br.v) || matchesSamechVovSuccos(item)) exactTracks.push(item);
        else if (cls.rangeOnly.includes(br.v)) rangeOnlyTracks.push(item);
      }
    }
    // Scope playback to the visible lessons while keeping each recording's original ID and order.
    const scope = JSON.stringify(["toc", br.b, br.v, br.sec]);
    const exactGroups = buildTracksSeriesGroups(exactTracks, scope);
    const extraBySource = new Map();
    const rangeGroups = buildTracksSeriesGroups(rangeOnlyTracks, scope + ":range").map(g => ({
      ...g,
      rangeOnly: true,
      rangeLabel: g.first?.v || "",
    }));
    const exactBySource = new Map(exactGroups.map(group => [group.origGid, group]));
    const rangeOnlyGroups = rangeGroups.filter(group => {
      const exactGroup = exactBySource.get(group.origGid);
      if (!exactGroup) return true;
      extraBySource.set(exactGroup.gid, group);
      return false;
    });
    const groups = [...exactGroups, ...rangeOnlyGroups];
    el.browseStepTitle.textContent = selectedSection || br.v;
    const lessonTotal = countLogicalLessons(exactTracks);
    if (exactGroups.length && rangeOnlyGroups.length) {
      el.browseStepSub.textContent = `${countText(exactGroups.length, lessonTotal, exactTracks.length)} · + ${rangeOnlyGroups.length} ${rangeOnlyGroups.length === 1 ? "סדרה הכוללת סימן זה" : "סדרות הכוללות סימן זה"}`;
    } else if (!exactGroups.length && rangeOnlyGroups.length) {
      el.browseStepSub.textContent = `${rangeOnlyGroups.length} ${rangeOnlyGroups.length === 1 ? "סדרה הכוללת סימן זה" : "סדרות הכוללות סימן זה"}`;
    } else {
      el.browseStepSub.textContent = countText(exactGroups.length, lessonTotal, exactTracks.length);
    }
    const issue = br.b === "ספר המאמרים מלוקט" ? melukatIssue(br.v, selectedSection) : "";
    if (issue) el.browseStepSub.textContent += ` · ${issue}`;
    if (!groups.length && hasActiveFilter) {
      el.browseStageContent.innerHTML = `
        <div class="empty-state">
          <h2>${escHtml(getBrowseMismatchLabel(br))}</h2>
          <p>יש שיעורים לערך זה בשפות או בפורמטים אחרים.</p>
          <button type="button" class="btn-primary" data-action="${br.lang !== "all" && br.fmt === "all" ? "reset-browse-lang" : "reset-browse-filters"}">${br.lang !== "all" && br.fmt === "all" ? "הצג בכל השפות" : "איפוס מסננים"}</button>
        </div>`;
      return;
    }
    renderSeriesList(el.browseStageContent, groups, { openAll: isTanya || exactGroups.length <= 12, hidePath: true, cleanCards: true, showRange: br.b === HEMSHECH_AYEN_BEIS, extraBySource });
  }

  function renderBookModeTools(showFilter, placeholder) {
    const br = state.browse;
    const isTanya = Boolean(br.b && br.b.startsWith("תניא"));
    const tocLabel = isTanya ? "לפי פרקים" : "לפי מאמרים";
    const mode = isTanya
      ? (br.tanyaMode === "cycle" || br.bookMode === "vol" ? "cycle" : "toc")
      : (br.bookMode === "toc" ? "toc" : "vol");
    const options = [];
    if (br.cat === "ספרים") options.push({ value: "toc", label: tocLabel, attr: "data-bmode" });
    options.push(
      isTanya
        ? { value: "cycle", label: "לפי סדרת שיעורים", attr: "data-tmode" }
        : { value: "vol", label: "לפי סדרת שיעורים", attr: "data-bmode" }
    );
    const activeOpt = options.find((o) => o.value === mode) || options[0];
    el.browseStepTools.innerHTML = `
      <div class="tanya-mode-switch" id="browseViewMenuPanel" role="group" aria-label="אופן התצוגה">
        ${options.map((o) => `<button type="button" class="tm-btn ${mode === o.value ? "active" : ""}" aria-pressed="${mode === o.value}" ${o.attr}="${o.value}">${escHtml(o.label)}</button>`).join("")}
      </div>`;
    if (showFilter) attachStageFilterInput(placeholder);
  }

  function attachStageFilterInput(placeholder) {
    _stageFilterNeeded = true;
    el.stageFilterInput.placeholder = placeholder || "סנן ברשימה זו...";
  }

  function renderVolTools(tools) {
    const br = state.browse;
    let html = "";
    if (tools.includes("cross")) {
      html += `<button type="button" class="mini-pill ${br.includeParshaBooks ? "active" : ""}" aria-pressed="${!!br.includeParshaBooks}" id="toggleCrossParshaBtn">כלול גם שיחות ומאמרים משאר הספרים</button>`;
    }
    el.browseStepTools.innerHTML = html;
    if (tools.includes("filter")) attachStageFilterInput("סנן מאמרים / שיחות...");
  }

  // =========================================================================
  // Shared Renderer for Sequential Series Cards
  // =========================================================================
  function extractTopicFromItem(it) {
    if (!it) return "";
    const title = String(it.t || "").trim();
    const sub = String(it.sub || "").trim();
    const parens = [...title.matchAll(/\(([^()]{4,80})\)/g)];
    for (const m of parens) {
      const inner = m[1].trim();
      if (!inner || !/[\u0590-\u05FF]/.test(inner)) continue;
      if (/^(?:ת[אשנ][א-ת"'״׳]{1,4}|חלק\s|צד\s|פרק\s|סימן\s|הנחה|יידיש|אידיש|עברית|היכל מנחם|אוצר החסידות|המשך\s|מהדורת\s)/.test(inner)) continue;
      if (/^[\u0590-\u05FF]{1,2}$/.test(inner)) continue;
      return inner.replace(/'/g, "׳");
    }
    const summaryMatch = title.match(/(סיכום על [^–—\-|()]{3,45})/);
    if (summaryMatch) return summaryMatch[1].trim().replace(/'/g, "׳");
    const combinedSummary = sub.match(/^(לק[וו]?טי שיחות .+? וסיכום על יום\s*כיפור)(?:\s+שנת\s|$)/s);
    if (combinedSummary) return combinedSummary[1].replace(/\s+/g, " ").trim();
    const subSummaryMatch = sub.match(/ו?(סיכום על [^–—\-|()]{3,45}?)(?:\s+שנת\s+ת|\s*$)/);
    if (subSummaryMatch) {
      return subSummaryMatch[1].trim().replace(/יוםכיפור/g, "יום כיפור").replace(/'/g, "׳");
    }
    return "";
  }

  function extractCollectionIdentity(f) {
    if (!f) return null;
    const ser = String(f.ser || "").trim();
    const sub = String(f.sub || "").trim();
    const bracketDrive = ser.match(/\[(\d{2,4})\]\s*(\d{1,3}\s*[-–—]\s*\d{1,3})?/)
      || sub.match(/\[(\d{2,4})\]\s*(\d{1,3}\s*[-–—]\s*\d{1,3})?/);
    if (bracketDrive) {
      const colNum = bracketDrive[1];
      const cov = bracketDrive[2] ? bracketDrive[2].replace(/\s*[-–—]\s*/g, "–") : "";
      return { label: `אוסף ${colNum}`, coverage: cov };
    }
    const heichalSer = ser.match(/^סדרה\s+(\d{1,3})\b/);
    if (heichalSer) {
      return { label: `סדרה ${heichalSer[1]}`, coverage: "" };
    }
    const recNum = ser.match(/הקלטה\s+([א-ת]{1,2}['׳]?)/);
    if (recNum) {
      return { label: `הקלטה ${recNum[1].replace(/'/g, "׳")}`, coverage: "", isGenericRec: true };
    }
    if (f.src === "gdrive") {
      const cleaned = ser.replace(/^(?:Google\s+)?Drive:\s*/i, "").trim();
      if (cleaned && !/^פרק\s/.test(cleaned) && !/^שיעור/.test(cleaned)) {
        return { label: cleaned, coverage: "" };
      }
    }
    return null;
  }

  function shortBookLabel(bookName) {
    if (!bookName) return "";
    if (bookName === "תניא — לקוטי אמרים") return "תניא";
    if (bookName.startsWith("תניא — ")) return bookName.slice("תניא — ".length);
    return bookName;
  }

  const FOLDER_SVG_ICON = '<svg class="origin-folder-ico" aria-hidden="true" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.6l1.7 2H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z"/></svg>';
  const HEICHAL_STRUCTURAL_RE = /^(?:ספרים|נושאים|פרשיות|רעיונות|חלקים|ענינא דיומא|התוועדויות|התוועדות חסידים|ניגונים|ר' יואל|ר׳ יואל|אדמו"ר הזקן|אדמו"ר צמח צדק|אדמו"ר הרש"ב|אדמו"ר הריי"צ|אדמו"ר זי"ע|תניא(?:\s*[-–—].*)?|תורה אור(?:\s*[-–—].*)?|לקוטי תורה(?:\s*[-–—].*)?|ליקוטי שיחות|לקוטי שיחות|ספר המאמרים\s*(?:ת[א-ת"'״׳]+|עטר"ת|קונטרסים.*|מלוקט)?|דרך מצותיך|הדרנים|הדרנים על הרמב"ם|חזרות מהתוועדות רבינו|מאמרים(?:\s*\(.*\))?)$/;
  const HEICHAL_CHUMASH_RE = /^(?:ספר בראשית|ספר שמות|ספר ויקרא|ספר במדבר|ספר דברים|ימים טובים(?:\s*[-–—].*)?|חנוכה ופורים|שיר השירים(?:\s*[-–—].*)?)$/;

  function cleanExplicitSeriesName(f) {
    if (!f) return "";
    if (f.ts && f.ts !== f.b) return f.ts.trim();
    const ser = String(f.ser || "").trim()
      .replace(/\s*\((?:היכל מנחם|Google Drive|חסידות\.נט|יוטיוב|אוצר החסידות)\)\s*$/g, "")
      .replace(/\s*—\s*היכל מנחם\)\s*$/g, ")")
      .replace(/^(?:Google\s+)?Drive:\s*/i, "")
      .trim();
    const srcShort = getShortSourceName(f.src || "");
    const srcFull = SOURCES[f.src]?.name || "";
    if (!ser || ser === srcShort || ser === srcFull || ser === "Google Drive" || /^אוצר החסידות(?:\s*—\s*הקלטה [א-ת]['׳]?)?$/.test(ser) || /^סדרה\s*\([^)]+\)$/.test(ser)) {
      return "";
    }
    return ser.replace(/\s+/g, " ");
  }

  function trimRedundantDriveParent(segs, bookName) {
    if (segs.length <= 1) return segs;
    const recent = segs.slice(-2);
    if (recent.length < 2) return recent;
    const [parent, leaf] = recent;
    const lowP = parent.toLowerCase();
    if (bookName?.startsWith("תניא") && /^ry-/i.test(lowP)) return [leaf];
    if (/^(?:sichois|melukot|kuntrasim|bilty muga)$/i.test(lowP)) return [leaf];
    // Drop generic multi-siman umbrella folder when the leaf already repeats its code/name cleanly
    if (leaf.length >= 12 && !/^\(\d+\)$/.test(leaf)) {
      const pPrefix = lowP.match(/^\d{3}-\d{3}/)?.[0];
      if (pPrefix && leaf.toLowerCase().includes(pPrefix) && /hachodesh/i.test(lowP) && /hachodesh/i.test(leaf)) {
        return [leaf];
      }
    }
    return recent;
  }

  function extractSourceFolderTrail(f) {
    if (!f) return [];
    const src = f.src || "";
    const sub = String(f.sub || "").trim();
    const b = String(f.b || "").trim();
    const v = String(f.v || "").trim();
    const cser = cleanExplicitSeriesName(f);

    if (src === "gdrive") {
      const raw = sub.replace(/^Drive:\s*/i, "").replace(/\s*\(קובץ WMA להורדה\)\s*$/g, "");
      const dedup = [];
      for (const part of raw.split("›")) {
        const s = part.replace(/\s+/g, " ").trim();
        if (!s) continue;
        if (!dedup.length || dedup[dedup.length - 1].toLowerCase() !== s.toLowerCase()) dedup.push(s);
      }
      if (!dedup.length && cser) dedup.push(cser);
      return trimRedundantDriveParent(dedup, b);
    }

    if (src === "heichal") {
      const segs = sub.split("›").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
      while (segs.length > 1) {
        const s0 = segs[0];
        if (
          HEICHAL_STRUCTURAL_RE.test(s0)
          || HEICHAL_CHUMASH_RE.test(s0)
          || (s0.startsWith("פרשת ") && segs[1] !== "רעיונות")
          || s0 === b
          || (v && s0 === v && segs[1] !== "רעיונות")
        ) {
          segs.shift();
        } else {
          break;
        }
      }
      if (segs.length === 1 && HEICHAL_STRUCTURAL_RE.test(segs[0])) segs.length = 0;
      if (b.startsWith("תניא") && segs.length >= 2 && /^(?:פרק(?:ים)?|שער|הקדמה|שער בלאט)/.test(segs[segs.length - 1])) {
        segs.pop();
      }
      const norm = [];
      for (let s of segs) {
        s = s.replace(/^ר'\s*יואל כהן\s*[-–—]\s*/g, "");
        const m = s.match(/^Series\s*#\s*(\d+)(?:\s+נלמד במיוחד להשיעורים בטלפון)?(.*)$/i);
        if (m) {
          s = (cser && cser.includes(m[1])) ? cser : `סדרה #${m[1]}${m[2]}`.trim();
        }
        if (!norm.length || norm[norm.length - 1] !== s) norm.push(s);
      }
      if (!norm.length && cser) norm.push(cser);
      return norm.length > 2 ? norm.slice(-2) : norm;
    }

    return cser ? [cser] : [];
  }

  function cleanOriginSeriesName(f) {
    if (!f) return "";
    const trail = extractSourceFolderTrail(f);
    return trail.length ? trail.join(" / ") : cleanExplicitSeriesName(f);
  }

  const EVENT_PARSHA_HEB = new Map([
    ["bereishis", "בראשית"], ["bereshit", "בראשית"], ["noach", "נח"], ["lech lecha", "לך לך"],
    ["vayeira", "וירא"], ["vayera", "וירא"], ["chayei sarah", "חיי שרה"], ["toldos", "תולדות"],
    ["vayeitzei", "ויצא"], ["vayishlach", "וישלח"], ["vayeishev", "וישב"], ["mikeitz", "מקץ"],
    ["vayigash", "ויגש"], ["vayechi", "ויחי"],
    ["shemos", "שמות"], ["vaeira", "וארא"], ["vaera", "וארא"], ["bo", "בא"], ["beshalach", "בשלח"],
    ["yisro", "יתרו"], ["mishpatim", "משפטים"], ["teruma", "תרומה"], ["terumah", "תרומה"],
    ["tetzaveh", "תצוה"], ["tisa", "כי תשא"], ["ki tisa", "כי תשא"], ["ki sisa", "כי תשא"],
    ["vayakhel", "ויקהל"], ["pekudei", "פקודי"],
    ["vayikra", "ויקרא"], ["tzav", "צו"], ["shmini", "שמיני"], ["shemini", "שמיני"],
    ["tazria", "תזריע"], ["metzora", "מצורע"], ["acharei", "אחרי מות"], ["kedoshim", "קדושים"],
    ["emor", "אמור"], ["behar", "בהר"], ["bechukosai", "בחוקותי"], ["bechukotai", "בחוקותי"],
    ["bamidbar", "במדבר"], ["nasso", "נשא"], ["naso", "נשא"], ["behaalosecha", "בהעלותך"],
    ["shlach", "שלח"], ["shelach", "שלח"], ["korach", "קרח"], ["chukas", "חוקת"], ["chukat", "חוקת"],
    ["balak", "בלק"], ["pinchas", "פנחס"], ["matos", "מטות"], ["masei", "מסעי"],
    ["devarim", "דברים"], ["vaeschanan", "ואתחנן"], ["eikev", "עקב"], ["re'eh", "ראה"], ["reeh", "ראה"],
    ["shoftim", "שופטים"], ["teitzei", "כי תצא"], ["ki teitzei", "כי תצא"],
    ["tavo", "כי תבוא"], ["ki tavo", "כי תבוא"], ["nitzavim", "נצבים"],
    ["vayeilech", "וילך"], ["haazinu", "האזינו"], ["vezos habracha", "וזאת הברכה"],
  ]);

  const EVENT_PHRASE_HEB = [
    [/first\s+three\s+nights\s+of\s+sukkos/gi, "ג׳ לילות ראשונים דסוכות"],
    [/first\s+two\s+nights\s+of\s+sukkos/gi, "ב׳ לילות ראשונים דסוכות"],
    [/fifth\s+night\s+of\s+sukkos\s*\(shabbos\)/gi, "ליל ה׳ דסוכות (שבת)"],
    [/first\s+night\s+of\s+sukkos\s*[-–—]\s*sicha\s+to\s+guests/gi, "ליל א׳ דסוכות — שיחה לאורחים"],
    [/first\s+night\s+of\s+sukkos/gi, "ליל א׳ דסוכות"],
    [/second\s+night\s+of\s+sukkos/gi, "ליל ב׳ דסוכות"],
    [/acharon\s+shel\s+pesach/gi, "אחרון של פסח"],
    [/simchas\s+torah/gi, "שמחת תורה"],
    [/rosh\s+hashana/gi, "ראש השנה"],
    [/yom\s+kippur/gi, "יום כיפור"],
    [/shavuos|shavuot/gi, "שבועות"],
    [/bosi\s+legani|basi\s+legani/gi, "באתי לגני"],
    [/chazara\s*[-–—]\s*/gi, ""],
    [/fabrenguen\s+rab\s+yoel\s+kahn\s*[-–—]\s*/gi, ""],
    [/farbr\.?\s*r['׳]?\s*yoel\s*/gi, ""],
    [/guimel\s+tamuz/gi, "ג׳ תמוז"],
    [/jof\s+ov/gi, "כ׳ אב"],
    [/12\s+de\s+tamuz/gi, 'י"ב תמוז'],
    [/18\s+elul/gi, 'ח"י אלול'],
    [/11\s+nissan/gi, 'י"א ניסן'],
    [/r"c\s+kislev/gi, 'ר"ח כסלו'],
    [/\btamuz\b/gi, "תמוז"],
    [/\belul\b/gi, "אלול"],
    [/\bkislev\b/gi, "כסלו"],
    [/\bsivan\b/gi, "סיון"],
    [/\bnissan\b/gi, "ניסן"],
    [/\badar\b/gi, "אדר"],
    [/\btishrei\b/gi, "תשרי"],
    [/\bchanukah\b/gi, "חנוכה"],
    [/\bpurim\b/gi, "פורים"],
    [/\bpesach\b/gi, "פסח"],
    [/\bsukkos\b/gi, "סוכות"],
  ];

  function translateEventTitleToHebrew(raw, browseVal) {
    let s = String(raw || "").trim();
    if (!s) return "";
    const notes = [];
    const noteRules = [
      [/\[missing\s+beginning\]/gi, "חסר התחלה"],
      [/\[missing\s+end\]/gi, "חסר סוף"],
      [/\[missing\]/gi, "חסר"],
      [/\[incomplete\]/gi, "לא שלם"],
      [/\[mostly\s+inaudible\]/gi, "קשה לשמיעה"],
      [/\[partial\]/gi, "חלקי"],
      [/\(old\)/gi, "גרסה ישנה"],
      [/\bbeginning\b/gi, "תחילה"],
    ];
    for (const [rx, lbl] of noteRules) {
      if (rx.test(s)) {
        notes.push(lbl);
        s = s.replace(rx, " ");
      }
    }
    let yrHeb = "";
    s = s.replace(/\b(57\d\d)\b/g, (m, yStr) => {
      const n = Number(yStr) - 5000;
      const h = Math.floor(n / 100);
      const low = HEB_NUM_TO_STR.get(n % 100) || "";
      if (h === 7 && low) {
        yrHeb = low.length >= 2 ? `תש${low.slice(0, -1)}"${low.slice(-1)}` : `תש"${low}`;
      }
      return " ";
    });
    s = s.replace(/\s*[-–—]?\s*(?:Rab|Reb)\s+Yoel\s+Kahn(?:\s+Farbreigen)?/gi, "")
      .replace(/#\s*(?:Final|\d+)/gi, "")
      .replace(/\s+/g, " ")
      .replace(/^[\s\-–—·]+|[\s\-–—·]+$/g, "");

    const segs = s.split(/\s*;\s*/).map((seg) => {
      let out = seg.trim();
      if (!out) return "";
      if (/[\u0590-\u05FF]/.test(out)) return out;
      const partMatch = out.match(/\s*\(([\d,\s]+|[abAB])\)\s*$/);
      let partSuffix = "";
      if (partMatch) {
        const pv = partMatch[1].trim().toLowerCase();
        partSuffix = pv === "a" ? " (א׳)" : (pv === "b" ? " (ב׳)" : ` (${pv})`);
        out = out.slice(0, partMatch.index).trim();
      }
      const lowOut = out.toLowerCase();
      if (lowOut.includes("-") && lowOut.split("-").every((p) => EVENT_PARSHA_HEB.has(p.trim()))) {
        return `פרשת ${lowOut.split("-").map((p) => EVENT_PARSHA_HEB.get(p.trim())).join("–")}${partSuffix}`;
      }
      if (EVENT_PARSHA_HEB.has(lowOut)) {
        return `פרשת ${EVENT_PARSHA_HEB.get(lowOut)}${partSuffix}`;
      }
      let replaced = out;
      for (const [rx, heb] of EVENT_PHRASE_HEB) {
        replaced = replaced.replace(rx, heb);
      }
      if (/[\u0590-\u05FF]/.test(replaced)) {
        return replaced.replace(/\s+/g, " ").trim() + partSuffix;
      }
      return out + partSuffix;
    }).filter(Boolean);

    let res = segs.join("; ");
    if (notes.length) res = `${res} (${notes.join(", ")})`.trim();
    if (yrHeb && yrHeb !== browseVal && !res.includes(yrHeb)) res = res ? `${res} · ${yrHeb}` : yrHeb;
    return res.trim();
  }

  function buildEventRecordingTitle(f, units, rawSeriesTitle, browseVal, isChazaros, mediaLabel) {
    const stripPart = !units || units.length >= 2;
    const normYr = (t) => String(t || "").replace(/["״”'׳’]/g, "");
    const cleanYearSuffix = (txt) => {
      let s = String(txt || "").trim()
        .replace(/\s*[-–—]\s*#\d+\s*$/, "")
        .replace(/\s+הרב\s+יואל\s+כהן(?:\s+(?:ע"ה|ז"ל|שליט"א))?(?:\s+שנת\s+תש[א-ת"'״׳”’]{1,4})?/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (stripPart) {
        s = s.replace(/\s*\(?\s*(?:חלק|part)\s+[א-ת\d'׳”’]+\s*\)?\s*$/i, "").trim();
      }
      if (browseVal && /^תש[א-ת"'״׳]{1,4}$/.test(browseVal)) {
        const escV = browseVal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/["״]/g, '["״”\'׳’]{0,2}');
        s = s.replace(new RegExp(`\\s*(?:ה['׳’]?)?${escV}\\s*$`), "").trim();
      }
      return s.replace(/^[\s\-–—·,]+|[\s\-–—·,]+$/g, "").trim();
    };

    let base = "";
    const rawT = String(units?.length === 1 ? (units[0].title || f.t || "") : (f.t || rawSeriesTitle || "")).trim();
    const secStr = String(f.sec || "").trim();

    if (isChazaros) {
      const srcT = f.ot && (!units || units.length < 2) ? f.ot : rawT;   // the source title names the occasion in full
      if (f.src === "gdrive") {
        const numMatch = srcT.match(/^(?:57\d\d|OTHER)\s*[-–—]\s*(.+)$/i);
        const tail = (numMatch ? numMatch[1] : srcT).replace(/\s+[ab]$/i, "").trim();
        if (/^\d+$/.test(tail)) base = `הקלטה ${tail}`;
        else base = translateEventTitleToHebrew(tail, browseVal) || secStr || rawT;
      } else if (f.src === "heichal") {
        base = cleanYearSuffix(f.t || secStr);
      } else if (srcT && !/[\u0590-\u05FF]/.test(srcT)) {
        base = translateEventTitleToHebrew(srcT, browseVal);
      } else if (secStr && secStr !== browseVal && /[\u0590-\u05FF]/.test(secStr)) {
        base = cleanYearSuffix(secStr);
      } else {
        base = cleanYearSuffix(rawT || secStr);
      }
    } else {
      const hasRichHebSec = secStr && /[\u0590-\u05FF]/.test(secStr)
        && secStr !== browseVal
        && !/^(?:התוועדות|התוועדויות|כללי|זכרונות חוזרים|שיחות וזכרונות|סיפורי חסידים וזכרונות)$/.test(secStr);
      if (f.src === "podcast_fabrenguen" && hasRichHebSec) {
        base = secStr;
      } else if (hasRichHebSec && units?.length >= 2) {
        base = cleanYearSuffix(secStr);
      } else if (rawT && /[\u0590-\u05FF]/.test(rawT)) {
        base = cleanYearSuffix(rawT);
      } else if (hasRichHebSec) {
        base = cleanYearSuffix(secStr);
      } else if (rawT || secStr) {
        const cand = (!/[\u0590-\u05FF]/.test(secStr) && secStr && secStr.length >= 4 && !/^\d+$/.test(secStr)) ? secStr : rawT;
        base = translateEventTitleToHebrew(cand.replace(/^(?:Shonos|HaChozrim|Farbr_?\s*R_?\s*Yoel)\s*[-–—]?\s*/i, "").replace(/\.(?:wmv|mp3|mp4|wav|wma)$/i, ""), browseVal);
      }
    }
    if (!base) return "";
    const parts = [base];
    const pushUniq = (txt) => {
      if (!txt) return;
      const cl = String(txt).replace(/\s+/g, " ").trim();
      if (!cl || parts.some((p) => p.includes(cl) || cl.includes(p))) return;
      parts.push(cl);
    };
    if (f.sy && f.sy !== browseVal && !normYr(base).includes(normYr(f.sy))) pushUniq(f.sy);
    if (f.loc && f.loc !== "שיעורי טלפון" && f.loc !== "התוועדות חסידים" && !normYr(base).includes(normYr(f.loc))) pushUniq(f.loc);
    if (mediaLabel && !parts.some((p) => p.includes(mediaLabel))) pushUniq(mediaLabel);
    return parts.join(" · ");
  }

  function buildStableRecordingTitle(grp, contextualBrowse, units, rawSeriesTitle) {
    const f = grp.first;
    const tracks = grp.tracks || [];
    const srcShort = getShortSourceName(f.src || "");
    const topic = extractTopicFromItem(f);

    if (!contextualBrowse) {
      const numberedSeries = /^סדרה\s*(?:#?\d|\()/.test(rawSeriesTitle);
      const title = numberedSeries ? (f.ma || f.sec || f.v || rawSeriesTitle) : rawSeriesTitle;
      return { title, topic, provider: srcShort, hasOriginText: false, originLink: null };
    }

    if (grp.customTitle) {
      let cleanCustom = grp.customTitle.replace(/^פרק\s+/, "");
      return { title: cleanCustom || grp.customTitle, topic, provider: srcShort, hasOriginText: false, suppressSeriesBadge: true, originLink: null };
    }

    const col = extractCollectionIdentity(f);
    const hasAu = tracks.some((t) => !!(t.au || (t.dr && !isLegacyWma(t) && CAN_PROXY_HTTP)));
    const hasVi = tracks.some((t) => !!t.vi);
    const hasPd = tracks.some((t) => !!t.pd);
    const mediaLabel = (!hasAu && hasVi) ? "וידאו" : ((!hasAu && !hasVi && hasPd) ? "PDF" : "");

    const isChazarosBrowse = state.browse?.cat === "חזרות על התוועדויות הרבי";
    const isFabrengenBrowse = state.browse?.cat === "התוועדויות חסידים וזיכרונות";
    if (f.cat === "ניגונים" && tracks.length === 1) {      // a nigun is known by its name
      return { title: String(f.t).replace(/\s*[-–—]\s*\d+\s*$/, ""), topic: "", provider: srcShort, hasOriginText: false, originLink: null };
    }
    if (isChazarosBrowse || isFabrengenBrowse) {
      const evTitle = buildEventRecordingTitle(f, units, rawSeriesTitle, state.browse?.v || "", isChazarosBrowse, mediaLabel);
      if (evTitle) {
        return { title: evTitle, topic: "", provider: srcShort, hasOriginText: false, originLink: null };
      }
    }

    const parts = [];
    const pushUnique = (txt) => {
      if (!txt) return;
      const clean = String(txt).replace(/\s+/g, " ").trim();
      if (!clean) return;
      if (parts.some((p) => p.includes(clean) || clean.includes(p))) return;
      parts.push(clean);
    };

    if (topic) pushUnique(topic);
    if (f.sy) pushUnique(f.sy);
    if (f.loc && f.loc !== "שיעורי טלפון") pushUnique(f.loc);

    if (parts.length > 0) {
      if (mediaLabel && !parts.some((p) => p.includes(mediaLabel))) pushUnique(mediaLabel);
      let title = parts.join(" · ");
      if (/^פרק\s/.test(title)) title = title.replace(/^פרק\s+/, "שיעור · ");
      return { title, topic, provider: srcShort, hasOriginText: false, originLink: null };
    }

    // Without explicit topic/year metadata: render a clickable folder path pointing to the full series page
    const explicitSer = cleanExplicitSeriesName(f);
    const hasOriginSignal = Boolean(explicitSer || (col && !col.isGenericRec));
    const origGid = grp.origGid || f.gid || f.id;
    const fullTracks = (GROUPS_MAP.get(origGid) || []).filter((t) => !t.dupOf);
    const fullUnits = groupTracksIntoLessons(fullTracks);
    const shortBook = shortBookLabel(f.b);

    if (hasOriginSignal || fullUnits.length > units.length) {
      const srcFull = SOURCES[f.src]?.name || "";
      const usableRaw = rawSeriesTitle && rawSeriesTitle !== srcShort && rawSeriesTitle !== srcFull ? rawSeriesTitle : "";
      const trailSegs = extractSourceFolderTrail(f);
      const fallbackSingle = explicitSer
        || (f.v && f.v.startsWith("סימנים") ? f.v : "")
        || (col ? col.label : "")
        || usableRaw
        || (fullUnits.length > 1 ? `סדרה (${fullUnits.length} שיעורים)` : srcShort || "סדרה");
      const folderSegs = trailSegs.length ? trailSegs : [fallbackSingle];
      const seriesName = folderSegs.join(" / ");
      const sameBrowseBook = state.view === "browse" && state.browse.b === f.b;
      const bookTag = (!sameBrowseBook && shortBook && (!seriesName || !seriesName.includes(shortBook))) ? shortBook : "";
      let posText = "";
      if (units.length === 1 && fullUnits.length > 1) {
        const idx = fullTracks.findIndex((t) => t.id === f.id);
        const pos = idx >= 0 ? describeQueuePosition(fullTracks, idx) : null;
        if (pos) posText = `שיעור ${pos.lessonNum} מתוך ${fullUnits.length}`;
      } else if (fullUnits.length > units.length && !seriesName.includes(`${fullUnits.length} שיעורים`)) {
        posText = `${fullUnits.length} שיעורים בסדרה`;
      }
      const providerBadge = srcShort && (!seriesName || (!seriesName.includes(srcShort) && !srcShort.includes(seriesName))) ? srcShort : "";
      return {
        title: "",
        originLink: { folderSegs, seriesName, bookTag, posText, provider: providerBadge, gid: origGid, itemId: f.id },
        topic,
        provider: "",
        hasOriginText: true,
      };
    }

    // Clean fallback for standalone recordings: never show just the provider name ("אוצר החסידות" / "היכל מנחם") as the lesson title
    let cleanRaw = String(rawSeriesTitle || f.t || "").trim()
      .replace(/(?:\s*[-–—]\s*(?:חלק\s*[א-ת]['׳]?|#\d+|צד\s*[אב]['׳]?))+$/g, "")
      .replace(/^[\s\-–—·]+|[\s\-–—·]+$/g, "");
    const activeCtx = [state.browse?.b, state.browse?.v, state.browse?.sec, state.browse?.ma, f.ma, f.sec, f.v]
      .filter(Boolean)
      .map((s) => String(s).trim());
    let stripped = cleanRaw;
    if (f.b) {
      const escBook = String(f.b).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      stripped = stripped
        .replace(new RegExp(`^${escBook}\\s*(?:פרשת\\s+[^\\s]+\\s*)?(?:ד"ה|ד״ה)?\\s*`), "")
        .replace(/^[\s\-–—·]+|[\s\-–—·]+$/g, "");
    }
    const isRedundantTitle = !stripped || activeCtx.some((ctx) => stripped === ctx || ctx.includes(stripped));
    const standaloneTitle = (!isRedundantTitle ? stripped : "")
      || [f.loc === "שיעורי טלפון" ? "שיעורי טלפון" : "", mediaLabel || "שיעור בודד"].filter(Boolean).join(" · ");
    return { title: standaloneTitle, topic, provider: srcShort, hasOriginText: false, originLink: null };
  }

  function describeQueuePosition(tracks, idx) {
    const safeIdx = Math.max(0, Math.min(idx, tracks.length - 1));
    const cur = tracks[safeIdx];
    const units = groupTracksIntoLessons(tracks);
    let lessonNum = safeIdx + 1;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.type === "pair" && (u.sideA.id === cur?.id || u.sideB.id === cur?.id)) {
        lessonNum = i + 1;
        break;
      }
      if (u.type === "single" && u.item.id === cur?.id) {
        lessonNum = i + 1;
        break;
      }
    }
    const sideHeb = cur?.sd === "A" ? "צד א׳" : (cur?.sd === "B" ? "צד ב׳" : "");
    const next = safeIdx + 1 < tracks.length ? tracks[safeIdx + 1] : null;
    const prev = safeIdx > 0 ? tracks[safeIdx - 1] : null;
    const nextIsSideB = !!(cur?.pk && next?.pk && cur.pk === next.pk && cur.sd === "A" && next.sd === "B");
    const prevIsSideA = !!(cur?.pk && prev?.pk && cur.pk === prev.pk && cur.sd === "B" && prev.sd === "A");
    return { lessonNum, totalLessons: units.length || tracks.length, sideHeb, nextIsSideB, prevIsSideA };
  }

  function getSeriesOriginNote(it, shownLessonCount = 1, origGid = "", shownSeriesGid = "", displayedHeading = "", providerShownAbove = false) {
    if (!it) return null;
    const gid = origGid || it.gid || it.id;
    const fullTracks = (GROUPS_MAP.get(gid) || []).filter((t) => !t.dupOf);
    const fullUnits = groupTracksIntoLessons(fullTracks);
    const srcShort = getShortSourceName(it.src || "");
    const rawSegs = extractSourceFolderTrail(it).filter((seg) => {
      let clean = seg;
      if (it.sy) clean = clean.replace(it.sy, "").replace(/^[\s()\-–—·]+|[\s()\-–—·]+$/g, "");
      if (srcShort) clean = clean.replace(srcShort, "").replace(/^[\s()\-–—·]+|[\s()\-–—·]+$/g, "");
      if (!clean) return false;
      if (displayedHeading && (displayedHeading.includes(clean) || clean.includes(displayedHeading))) return false;
      return true;
    });
    const prefixSrc = (!providerShownAbove && srcShort && !rawSegs.some((s) => s.includes(srcShort))) ? srcShort : "";

    if (fullUnits.length > shownLessonCount && fullUnits.length >= 2) {
      let posLabel = `${fullUnits.length} שיעורים`;
      if (shownLessonCount === 1) {
        const idx = fullTracks.findIndex((t) => t.id === it.id);
        const pos = idx >= 0 ? describeQueuePosition(fullTracks, idx) : null;
        if (pos) posLabel = `שיעור ${pos.lessonNum} מתוך ${fullUnits.length}`;
      }
      return {
        provider: prefixSrc,
        folderSegs: rawSegs.length ? rawSegs : ["הסדרה המלאה"],
        posLabel,
      };
    }
    if (it.ts && it.ts !== it.b && !String(shownSeriesGid || "").startsWith("ts_") && rawSegs.length) {
      return { provider: prefixSrc, folderSegs: rawSegs, posLabel: "" };
    }
    return null;
  }

  function formatSeriesOriginNoteText(note) {
    if (!note) return "";
    if (typeof note === "string") return note;
    const segs = (note.folderSegs || []).join(" / ");
    const head = [note.provider, segs].filter(Boolean).join(" / ");
    return note.posLabel ? `${head} (${note.posLabel})` : head;
  }

  function renderFolderSegmentsHtml(segs) {
    return (segs || []).map((seg, idx) =>
      `${idx > 0 ? '<span class="origin-seg-sep" aria-hidden="true">/</span>' : ""}<bdi class="origin-seg ${idx === segs.length - 1 ? "is-leaf" : "is-parent"}" dir="auto">${escHtml(seg)}</bdi>`
    ).join("");
  }

  function renderCardTitleRow(siteNumBadge, seriesTitle, rawStable, srcShort, extraBadges = "", titleNote = "") {
    if (rawStable.originLink) {
      const ol = rawStable.originLink;
      const segs = ol.folderSegs?.length ? ol.folderSegs : [ol.seriesName];
      const totalTitle = ol.posText ? ` (${ol.posText})` : "";
      return `
        <div class="series-title-row">
          ${siteNumBadge}
          <h2 class="series-origin-row">
            <span class="origin-path-chip">
              ${ol.provider ? `<span class="origin-root" title="המקור ממנו הובאה התיקייה (טקסט זה אינו לחיץ)"><bdi dir="auto">${escHtml(ol.provider)}</bdi><span class="origin-slash" aria-hidden="true">/</span></span>` : ""}
              <button type="button" class="series-origin-link origin-folder-btn" data-action="open-origin-series" data-gid="${escHtml(ol.gid)}" data-id="${escHtml(ol.itemId)}" title="${escHtml(`לפתיחת כל השיעורים שבתיקייה זו באתר${totalTitle}`)}">
                ${FOLDER_SVG_ICON}<span class="origin-segs">${renderFolderSegmentsHtml(segs)}</span>${ol.bookTag ? `<span class="origin-sep" aria-hidden="true"> · </span><span class="origin-book-tag">${escHtml(ol.bookTag)}</span>` : ""}<span class="origin-arrow" aria-hidden="true">&nbsp;←</span>
              </button>
            </span>
            ${ol.posText ? `<span class="series-origin-pos">(${escHtml(ol.posText)})</span>` : ""}
          </h2>
          ${extraBadges}
        </div>`;
    }
    return `
      <div class="series-title-row">
        ${siteNumBadge}
        <h2 class="series-title">${escHtml(seriesTitle)}</h2>
        ${titleNote ? `<span class="series-title-note">${escHtml(titleNote)}</span>` : ""}
        ${srcShort ? `<span class="recording-provider">${escHtml(srcShort)}</span>` : ""}
        ${extraBadges}
      </div>`;
  }

  function parentSeriesUnitNoun(f, grp) {
    if (f?.b === IGERET_HAKODESH || grp?.rangeLabel?.startsWith("סימנים") || f?.v?.startsWith("סימנים")) return "סימנים";
    if (f?.b?.startsWith("תניא")) return "פרקים";
    if (f?.b === "רשימות") return "חוברות";
    if (f?.b === "ליקוטי שיחות" || f?.b === "ספר השיחות") return "שיחות";
    if (f?.b === "דרך מצותיך") return "מצוות";
    if (f?.cat === "פרשיות השבוע" || f?.b === "תורה אור" || f?.b === "לקוטי תורה") return "פרשיות";
    if (f?.cat === "ענינא דיומא") return "מועדים";
    if (f?.cat === "ספרים") return "מאמרים";
    return "נושאים";
  }

  function stripUnitNounPrefix(label, noun) {
    let s = String(label || "").trim();
    if (noun === "פרקים") s = s.replace(/^פרק(?:ים)?\s+/, "");
    else if (noun === "סימנים") s = s.replace(/^סימ(?:ן|נים)\s+/, "");
    else if (noun === "חוברות") s = s.replace(/^חובר(?:ת|ות)\s+/, "");
    else if (noun === "שיחות") s = s.replace(/^שיח(?:ה|ות)\s+/, "");
    else if (noun === "מצוות") s = s.replace(/^מצוו?ת\s+/, "");
    return s.trim();
  }

  function describeParentSeriesContext(f, shownUnits, grp) {
    if (!f) return null;
    const origGid = grp.origGid || f.gid || f.id;
    const noun = parentSeriesUnitNoun(f, grp);

    if (f.b?.startsWith("תניא") && f.ts) {
      const cycleTracks = ITEMS.filter((x) => !x.dupOf && x.b === f.b && (x.ts || "") === f.ts);
      const cycleCount = countLogicalLessons(cycleTracks);
      if (cycleCount > shownUnits.length && cycleCount >= 2) {
        const allLabels = [...new Set(
          cycleTracks.flatMap((x) => bookVolumes(x, f.b))
            .filter((lbl) => lbl && !/^(?:כללי|פרקים שונים|כמה פרקים)/.test(lbl))
        )];
        const unitRe = f.b === IGERET_HAKODESH ? /^(?:סימן|קונטרס)\s/ : /^פרק\s/;
        const numbered = allLabels.filter((lbl) => unitRe.test(lbl));
        const chosen = (numbered.length >= 2 ? numbered : allLabels).sort(
          (a, b) => EN_COLLATOR.compare(bookContentsSortKey(a), bookContentsSortKey(b)) || HE_COLLATOR.compare(a, b)
        );
        let rangeStr = "";
        if (chosen.length >= 2) {
          rangeStr = `${stripUnitNounPrefix(chosen[0], noun)} - ${stripUnitNounPrefix(chosen[chosen.length - 1], noun)}`;
        } else if (chosen.length === 1) {
          rangeStr = stripUnitNounPrefix(chosen[0], noun).replace(/\s*[–—]\s*/g, " - ");
        }
        const sentence = rangeStr
          ? `מתוך סדרת השיעורים על ${noun} ${rangeStr} (${cycleCount} שיעורים)`
          : `מתוך סדרת השיעורים ${f.ts} (${cycleCount} שיעורים)`;
        return { sentence, openGid: origGid, itemId: f.id };
      }
    }

    const fullTracks = (GROUPS_MAP.get(origGid) || []).filter((t) => !t.dupOf);
    const fullUnits = groupTracksIntoLessons(fullTracks);
    const explicitRange = grp.rangeLabel || (f.v && /^(?:סימנים|פרקים)\s+[^–—]+[–—]/.test(f.v) ? f.v : "");
    const hasBroaderSeries = grp.rangeOnly || Boolean(explicitRange) || (fullUnits.length > shownUnits.length && fullUnits.length >= 2);
    if (!hasBroaderSeries) return null;

    const totalLessons = Math.max(fullUnits.length, shownUnits.length);
    let rangeStr = "";
    if (explicitRange) {
      rangeStr = stripUnitNounPrefix(explicitRange, noun).replace(/\s*[–—]\s*/g, " - ").trim();
    } else if (fullTracks.length >= 2) {
      const ordered = [...fullTracks].sort((a, b) => (a.mo ?? 9999999) - (b.mo ?? 9999999) || (a.vo ?? 9999999) - (b.vo ?? 9999999) || (a.ord || 0) - (b.ord || 0));
      const seenUnits = [];
      for (const tr of ordered) {
        const u = tr.ma || (tr.sec && !/^(?:Drive|0\d|Google Drive)/.test(tr.sec) ? tr.sec : "") || tr.p || "";
        if (u && !/^(?:כללי|ללא ציון)/.test(u) && !seenUnits.includes(u)) seenUnits.push(u);
      }
      if (seenUnits.length >= 2) {
        rangeStr = `${stripUnitNounPrefix(seenUnits[0], noun)} - ${stripUnitNounPrefix(seenUnits[seenUnits.length - 1], noun)}`;
      }
    }
    if (!rangeStr && f.v && /\s[-–—]\s/.test(f.v) && !/^\d{4}\b/.test(f.v)) {
      rangeStr = stripUnitNounPrefix(f.v, noun).replace(/\s*[–—]\s*/g, " - ").trim();
    }

    if (rangeStr) {
      return {
        sentence: `מתוך סדרת השיעורים על ${noun} ${rangeStr} (${totalLessons} שיעורים)`,
        openGid: origGid,
        itemId: f.id,
      };
    }
    const serName = cleanOriginSeriesName(f) || f.v || "";
    if (serName && totalLessons > shownUnits.length) {
      return {
        sentence: `מתוך סדרת השיעורים ${serName} (${totalLessons} שיעורים)`,
        openGid: origGid,
        itemId: f.id,
      };
    }
    return null;
  }

  function extractTanyaUnitsFromTrack(tr, bookName) {
    const isDefault = !bookName || bookName === tr.b;
    if (isDefault) {
      const cached = _tanyaUnitsCache.get(tr);
      if (cached) return cached;
    }
    const isIgeret = bookName === IGERET_HAKODESH;
    const maxN = isIgeret ? 32 : (bookName && bookName.includes("שער היחוד") ? 12 : 53);
    const nounWord = isIgeret ? "סימן" : "פרק";
    const vols = bookVolumes(tr, bookName).filter((v) => v && !/^(?:כללי|פרקים שונים|כמה פרקים|שיעורים לפי פרשיות|כל הפרקים)/.test(v));
    let result;
    if (vols.length) {
      result = vols;
    } else if (tr.v === "שיעורים לפי פרשיות" || /PHONE/i.test(tr.ts || tr.ser || "")) {
      result = [];
    } else {
      const rawT = String(tr.t || "").replace(/^\[[^\]]+\][^—–-]*[—–-]\s*/, "").trim();
      if (/hakdama|הקדמה/i.test(rawT) && /\b0?01\b/.test(rawT)) {
        result = ["הקדמה"];
      } else {
        const nums = [];
        const pushNum = (n) => { if (n >= 1 && n <= maxN && !nums.includes(n)) nums.push(n); };
        for (const m of rawT.matchAll(/(?:Likutei Amarim|Shaar Haichud|TANIA|Igeres Hakodesh)\s*0?(\d{1,2})(?:\s*[-–,]+\s*0?(\d{1,2}))?/gi)) {
          pushNum(Number(m[1]));
          if (m[2]) pushNum(Number(m[2]));
        }
        if (!nums.length) {
          const mLead = rawT.match(/^0?(\d{1,2})(?=\s|[a-d]?\b|\[|[-–,])/i);
          if (mLead) pushNum(Number(mLead[1]));
        }
        if (!nums.length) result = [];
        else {
          nums.sort((a, b) => a - b);
          result = nums.map((n) => `${nounWord} ${numToHebOrder(n)}`);
        }
      }
    }
    if (isDefault) _tanyaUnitsCache.set(tr, result);
    return result;
  }

  function formatTanyaUnitEndpoint(label) {
    const m = /^(פרק|סימן|סעיף)\s+(.+)$/.exec(String(label || "").trim());
    if (!m) return { text: String(label || "").trim(), isNum: false, num: 9999 };
    const n = bookUnitNumber(m[2]);
    if (n && n > 0 && n < 100) return { text: numToHebOrder(n), full: `${m[1]} ${numToHebOrder(n)}`, isNum: true, num: n };
    return { text: String(label || "").trim(), full: String(label || "").trim(), isNum: false, num: 9999 };
  }

  function parseShiurYearNum(t) {
    if (t && typeof t.syn === "number" && t.syn > 0) return t.syn;
    const raw = String(t?.sy || "").replace(/["'״׳\s]/g, "").replace(/^ה/, "");
    if (!raw) return 0;
    const mapped = HEB_YEAR_TO_NUM.get(raw);
    if (mapped) return 5000 + mapped;
    const cent = raw.startsWith("תר") ? 600 : (raw.startsWith("תש") ? 700 : 0);
    if (!cent) return 0;
    const tail = raw.slice(2);
    const low = tail === "" ? 0 : chapterNumbers.get(tail);
    return (tail === "" || low != null) ? (5000 + cent + low) : 0;
  }

  function makeSeriesDirComparator(sortMode, sectionKind, isTanya) {
    const defaultCmp = (a, b) => {
      if (sectionKind === "subsumed") {
        return a.startOrder - b.startOrder || b.lessons - a.lessons || HE_COLLATOR.compare(a.title, b.title);
      }
      if (sectionKind === "single") {
        return a.startOrder - b.startOrder || HE_COLLATOR.compare(a.title, b.title);
      }
      return isTanya
        ? (b.lessons - a.lessons || a.startOrder - b.startOrder || HE_COLLATOR.compare(a.title, b.title))
        : (a.startOrder - b.startOrder || b.unitSpan - a.unitSpan || b.lessons - a.lessons || HE_COLLATOR.compare(a.title, b.title));
    };
    if (!sortMode || sortMode === "default") return defaultCmp;
    return (a, b) => {
      let diff = 0;
      if (sortMode === "dur_desc") {
        diff = (b.totalDur || 0) - (a.totalDur || 0) || (b.lessons - a.lessons);
      } else if (sortMode === "dur_asc") {
        diff = ((a.totalDur > 0 ? 0 : 1) - (b.totalDur > 0 ? 0 : 1))
          || ((a.totalDur || 0) - (b.totalDur || 0))
          || (a.lessons - b.lessons);
      } else if (sortMode === "lessons_desc") {
        diff = (b.lessons - a.lessons) || ((b.totalDur || 0) - (a.totalDur || 0));
      } else if (sortMode === "lessons_asc") {
        diff = (a.lessons - b.lessons) || ((a.totalDur || 0) - (a.totalDur || 0));
      } else if (sortMode === "year_desc") {
        diff = ((a.maxSyn > 0 ? 0 : 1) - (b.maxSyn > 0 ? 0 : 1))
          || ((b.maxSyn || 0) - (a.maxSyn || 0))
          || ((b.minSyn || 0) - (a.minSyn || 0));
      } else if (sortMode === "year_asc") {
        diff = ((a.minSyn > 0 ? 0 : 1) - (b.minSyn > 0 ? 0 : 1))
          || ((a.minSyn || 0) - (b.minSyn || 0))
          || ((a.maxSyn || 0) - (b.maxSyn || 0));
      } else if (sortMode === "title_asc") {
        diff = HE_COLLATOR.compare(a.title || "", b.title || "");
      }
      return diff || defaultCmp(a, b);
    };
  }

  function computeSeriesDirectoryInfo(tracks, bookName, rawKey) {
    const isTanya = Boolean(bookName && bookName.startsWith("תניא"));
    const orderedTracks = [...(tracks || [])];
    if (isTanya) {
      const sortKeys = new Map();
      for (let i = 0; i < orderedTracks.length; i++) {
        const x = orderedTracks[i];
        const u = extractTanyaUnitsFromTrack(x, bookName);
        if (u.length) {
          let best = bookContentsSortKey(u[0]);
          for (let j = 1; j < u.length; j++) {
            const k = bookContentsSortKey(u[j]);
            if (k < best) best = k;
          }
          sortKeys.set(x, best);
        } else {
          sortKeys.set(x, drillSortKey(x.v || "כללי"));
        }
      }
      orderedTracks.sort((a, b) => {
        const ka = sortKeys.get(a), kb = sortKeys.get(b);
        return ka !== kb ? EN_COLLATOR.compare(ka, kb) : (a.ord || 0) - (b.ord || 0) || HE_COLLATOR.compare(a.t || "", b.t || "");
      });
    } else {
      orderedTracks.sort((a, b) => (
        (a.mo ?? 9999999) - (b.mo ?? 9999999)
        || (a.vo ?? 9999999) - (b.vo ?? 9999999)
        || (bookSectionOrder(a) ?? 9999999) - (bookSectionOrder(b) ?? 9999999)
        || (a.ord || 0) - (b.ord || 0)
        || HE_COLLATOR.compare(a.t || "", b.t || "")
      ));
    }

    const f0 = orderedTracks[0] || {};
    const units = groupTracksIntoLessons(orderedTracks);
    const lessons = units.length || 1;
    const hasPairs = units.length < orderedTracks.length;
    const totalDur = orderedTracks.reduce((s, t) => s + (t.d || 0), 0);
    const partialDur = orderedTracks.some((t) => !(t.d > 0));
    const durTxt = totalDur > 0 ? `${partialDur ? "לפחות " : ""}${formatTime(totalDur)}` : "";
    const langCodes = [...new Set(orderedTracks.flatMap((t) => t.l || []))];
    const langs = langCodes.length ? langCodes.map((c) => LANG_META[c]?.label || c).filter(Boolean).join(" / ") : "לא ידוע";
    const countTxt = lessons === 1 ? "שיעור 1" : `${lessons.toLocaleString("he-IL")} שיעורים`;

    const hasRawAu = orderedTracks.some((t) => !!getValidatedAudioUrl(t, { ignoreFailed: true }) || !!t.au);
    const hasVi = orderedTracks.some((t) => !!t.vi);
    const hasPd = orderedTracks.some((t) => !!t.pd);
    const dirNoun = isTanya
      ? (bookName === IGERET_HAKODESH ? "סימנים" : "פרקים")
      : (f0.v?.startsWith("סימנים") ? "סימנים"
        : (bookName === "דרך מצותיך" ? "מצוות"
          : (bookName === "ליקוטי שיחות" || bookName === "ספר השיחות" ? "שיחות"
            : (bookName === "רשימות" ? "חוברות" : "מאמרים"))));

    let title = "";
    let unitLabels = [];
    let startOrder = 9999999;
    let unitSpan = 1;

    if (isTanya) {
      const seen = new Set();
      for (const tr of orderedTracks) {
        for (const u of extractTanyaUnitsFromTrack(tr, bookName)) {
          if (u && !seen.has(u)) {
            seen.add(u);
            unitLabels.push(u);
          }
        }
      }
      unitLabels.sort((a, b) => EN_COLLATOR.compare(bookContentsSortKey(a), bookContentsSortKey(b)) || HE_COLLATOR.compare(a, b));
      unitSpan = Math.max(1, unitLabels.length);
      if (unitLabels.length >= 2) {
        const u0 = formatTanyaUnitEndpoint(unitLabels[0]);
        const u1 = formatTanyaUnitEndpoint(unitLabels[unitLabels.length - 1]);
        title = (u0.isNum && u1.isNum)
          ? `${dirNoun}: ${u0.text} — ${u1.text}`
          : `${u0.full || u0.text} — ${u1.full || u1.text}`;
        startOrder = u0.isNum ? u0.num : (orderedTracks[0]?.vo ?? 0);
      } else if (unitLabels.length === 1) {
        const u0 = formatTanyaUnitEndpoint(unitLabels[0]);
        title = u0.full || u0.text;
        startOrder = u0.isNum ? u0.num : 500;
      } else if (orderedTracks.some((t) => t.v === "שיעורים לפי פרשיות")) {
        title = "שיעורים לפי פרשיות (שיעורי טלפון)";
        startOrder = 8000;
      } else if (orderedTracks.some((t) => t.v === "כמה פרקים")) {
        title = `כמה ${dirNoun} (${orderedTracks[0]?.b === IGERET_HAKODESH ? "אגרת הקודש" : "אגרת התשובה"})`;
        startOrder = 8100;
      } else {
        const cleanRaw = orderedTracks.length === 1 && /[\u0590-\u05FF]/.test(f0.t || "")
          ? String(f0.t || "").trim()
          : "";
        title = cleanRaw || cleanOriginSeriesName(f0) || String(rawKey || f0.v || f0.t || "סדרה");
        startOrder = 8500;
      }
    } else {
      const explicitRangeMatch = /^(?:סימנים|פרקים)\s+([^–—-]+)\s*[–—-]\s*(.+)$/.exec(f0.v || "");
      const seen = [];
      const seenSet = new Set();
      for (const tr of orderedTracks) {
        const list = (tr.mas && tr.mas.length)
          ? tr.mas
          : [(tr.ma || (tr.sec && !/^(?:Drive|0\d|Google Drive)/.test(tr.sec) ? tr.sec : "") || "")];
        for (const rawU of list) {
          let u = String(rawU || "").replace(/\s*[-–—]\s*כללי\s*$/, "").trim();
          if (!u || /^(?:כללי|ללא ציון|תחילת ההמשך|המשך\s+(?:החודש|תרס|תער)|סימנים\s|פרקים\s)/.test(u)) continue;
          if (!seenSet.has(u)) {
            seenSet.add(u);
            seen.push(u);
          }
        }
      }
      unitLabels = seen;
      startOrder = 9999999;
      for (let i = 0; i < orderedTracks.length; i++) {
        const t = orderedTracks[i];
        const ordVal = typeof t.mo === "number" ? t.mo : (typeof t.vo === "number" ? t.vo : 9999999);
        if (ordVal < startOrder) startOrder = ordVal;
      }
      if (startOrder >= 9999999) {
        const secOrd = bookSectionOrder(f0);
        startOrder = typeof secOrd === "number" ? secOrd : 9999999;
      }
      if (explicitRangeMatch) {
        title = `${dirNoun}: ${explicitRangeMatch[1].trim()} — ${explicitRangeMatch[2].trim()}`;
        unitSpan = Math.max(2, orderedTracks.length);
      } else if (seen.length >= 2) {
        const firstU = stripUnitNounPrefix(seen[0], dirNoun);
        const lastU = stripUnitNounPrefix(seen[seen.length - 1], dirNoun);
        title = `${dirNoun}: ${firstU} — ${lastU}`;
        unitSpan = seen.length;
      } else if (seen.length === 1) {
        title = seen[0];
        unitSpan = 1;
      } else {
        const fallback = (f0.v && !/^(?:כללי|שיעורים|פרקים שונים)/.test(f0.v) ? f0.v : "")
          || extractTopicFromItem(f0)
          || (/[\u0590-\u05FF]/.test(f0.t || "") ? f0.t : "")
          || cleanOriginSeriesName(f0)
          || f0.t
          || "שיעור בודד";
        title = String(fallback).trim();
        unitSpan = 1;
      }
    }

    const srcShort = getShortSourceName(f0.src || "");
    const srcName = SOURCES[f0.src]?.name || f0.src || "";
    const folderSegs = extractSourceFolderTrail(f0);
    const originLabel = folderSegs.length
      ? [srcShort, folderSegs.join(" / ")].filter(Boolean).join(" / ")
      : (cleanExplicitSeriesName(f0) || srcName);
    const sys = [...new Set(orderedTracks.map((t) => t.sy).filter(Boolean))];
    const synNums = orderedTracks.map((t) => parseShiurYearNum(t)).filter((n) => n > 0);
    const minSyn = synNums.length ? Math.min(...synNums) : 0;
    const maxSyn = synNums.length ? Math.max(...synNums) : 0;
    const locs = [...new Set(orderedTracks.map((t) => t.loc).filter(Boolean))];
    const vols = [...new Set(orderedTracks.map((t) => t.v).filter((v) => v && v !== title && !/^(?:כללי|פרקים שונים|כמה פרקים)/.test(v)))];
    const searchParts = [
      title, rawKey, originLabel, f0.v, f0.ser, f0.sub, srcName,
      ...sys, ...locs, ...vols, ...unitLabels,
      ...orderedTracks.slice(0, 6).map((t) => t.t),
    ];

    const baseSearchHaystack = normSearchText(searchParts.filter(Boolean).join(" "));
    return {
      key: rawKey,
      orderedTracks,
      f0,
      title,
      unitLabels,
      unitSpan,
      lessons,
      tracksCount: orderedTracks.length,
      startOrder,
      totalDur,
      minSyn,
      maxSyn,
      langs,
      countTxt,
      durTxt,
      hasPairs,
      hasRawAu,
      hasVi,
      hasPd,
      dirNoun,
      srcShort,
      srcName,
      folderSegs,
      originLabel,
      cardSrcUrl: getSourceUrl(f0),
      sys,
      locs,
      vols,
      baseSearchHaystack,
      searchHaystack: baseSearchHaystack,
    };
  }

  function extractSeriesDirectoryTag(entry) {
    const f0 = entry.f0 || {};
    const src = f0.src || "";
    const ser = String(f0.ser || "").trim();
    const sy = entry.sys?.length
      ? (entry.sys.length === 1 ? entry.sys[0] : `${entry.sys[0]}–${entry.sys[entry.sys.length - 1]}`)
      : "";
    let tag = "";
    const mYearSer = /^סדרה\s*\(([^)—]+?)(?:\s*[—-]\s*[^)]+)?\)$/.exec(ser);
    const mNumSer = /^(סדרה\s*(?:#?\d+|[א-ת]['׳]?))(?:\s*\([^)]+\))?$/.exec(ser);
    const mOtzRec = /^אוצר החסידות\s*—\s*(.+)$/.exec(ser);
    if (mYearSer) {
      const inner = mYearSer[1].trim();
      if (!/^(?:היכל מנחם|Google Drive|חסידות\.נט|יוטיוב|אוצר החסידות)$/.test(inner)) {
        tag = inner;
      }
    } else if (mNumSer) {
      tag = mNumSer[1].trim();
    } else if (mOtzRec) {
      tag = mOtzRec[1].trim();
    } else if (src === "video_chasidut" || /^סדרת וידאו\b/.test(ser)) {
      tag = "וידאו";
    } else if (src === "podcast_study") {
      tag = "פודקאסט (באנגלית)";
    } else if (src === "gdrive" && ser) {
      const serTail = ser.replace(/^(?:Google\s+)?Drive:\s*/i, "").trim();
      const mIdx = /(\[[0-9]+\]|\([1-9][0-9]?\))\s*$/.exec(serTail);
      if (mIdx) tag = `סדרה ${mIdx[1]}`;
      else if (/\bPHONE\b/i.test(serTail)) tag = "שיעורי טלפון";
    }
    if (!tag && entry.hasVi && !entry.hasRawAu) tag = "וידאו";
    if (!tag && entry.ts && entry.ts !== entry.b && !/^(?:היכל מנחם|Google Drive|חסידות\.נט|יוטיוב|אוצר החסידות)$/.test(entry.ts)) {
      tag = String(entry.ts).replace(/\s*\(היכל מנחם\)$/, "").trim();
    }
    if (sy && (!tag || !tag.includes(sy))) {
      tag = tag ? `${tag} · ${sy}` : sy;
    }
    if (!tag) {
      const mSubYear = /\b(תש[א-ת]["״']?[א-ת])\b/.exec(String(f0.sub || f0.t || ""));
      if (mSubYear) tag = mSubYear[1];
    }
    return tag;
  }

  function applySeriesDirectoryDisambiguation(list) {
    if (!list || list.length < 2) return;
    const byTitle = new Map();
    for (const e of list) {
      if (!byTitle.has(e.title)) byTitle.set(e.title, []);
      byTitle.get(e.title).push(e);
    }
    for (const group of byTitle.values()) {
      if (group.length < 2) continue;
      const rawTags = group.map((e) => extractSeriesDirectoryTag(e));
      const tagFreq = new Map();
      for (const t of rawTags) {
        if (t) tagFreq.set(t, (tagFreq.get(t) || 0) + 1);
      }
      let nextHebIdx = 1;
      const collisionIdx = new Map();
      group.forEach((e, idx) => {
        let tag = rawTags[idx];
        if (!tag) {
          let candidate = `סדרה ${numToHebOrder(nextHebIdx++)}`;
          while (tagFreq.has(candidate)) {
            candidate = `סדרה ${numToHebOrder(nextHebIdx++)}`;
          }
          tag = candidate;
        } else if ((tagFreq.get(tag) || 0) > 1) {
          const n = (collisionIdx.get(tag) || 0) + 1;
          collisionIdx.set(tag, n);
          tag = `${tag} · ${numToHebOrder(n)}`;
        }
        e.disambigTag = tag;
        e.searchHaystack += ` ${normSearchText(tag)}`;
      });
    }
  }

  function renderSeriesDirectoryBrowse(bookPool, br, isTanya) {
    const cacheKey = `${br.cat || ""}\0${br.r || ""}\0${br.b}\0${br.v || ""}\0${isTanya ? 1 : 0}\0${br.lang}\0${br.fmt}\0${ITEMS.length}\0${_loadedChunks.size}\0${bookPool.length}\0${bookPool[0]?.id || ""}\0${bookPool[bookPool.length - 1]?.id || ""}`;
    let entries = _seriesDirCache.get(cacheKey);
    if (!entries) {
      const map = new Map();
      for (let i = 0; i < bookPool.length; i++) {
        const x = bookPool[i];
        const matchedDup = (x.b !== br.b && x.dups) ? x.dups.find((d) => d.b === br.b) : null;
        const viewX = matchedDup ? dupBookItemView(x, matchedDup) : x;
        const k = isTanya ? (viewX.ts || viewX.ser || "כללי") : (x.gid || x.id);
        let arr = map.get(k);
        if (!arr) { arr = []; map.set(k, arr); }
        arr.push(viewX);
      }

      entries = [];
      map.forEach((arr, k) => {
        const info = computeSeriesDirectoryInfo(arr, br.b, k);
        const dm = SERIES_DIR_META[`${br.b}\t${k}`] || null;
        const srcId = info.f0?.src || "";
        const isCanonSrc = srcId === "heichal" || srcId.startsWith("podcast_");
        const isSubsumed = Boolean(
          dm
          && dm.d >= 2
          && ((dm.d / Math.max(1, dm.o)) >= 0.60
            || (!isCanonSrc && dm.d > dm.a && dm.o >= 4))
        );
        if (isSubsumed && dm.c?.length) {
          info.baseSearchHaystack += ` ${normSearchText(dm.c.join(" "))}`;
          info.searchHaystack = info.baseSearchHaystack;
        }
        info.overlapMeta = dm;
        info.isSubsumed = isSubsumed;
        entries.push(info);
      });
      if (_seriesDirCache.size >= 12) _seriesDirCache.clear();
      _seriesDirCache.set(cacheKey, entries);
    } else {
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        e.disambigTag = "";
        e.searchHaystack = e.baseSearchHaystack;
      }
    }
    renderBookModeTools(entries.length > 6, "סנן לפי מאמר, פרק או שם סדרה...", false);
    _seriesSortNeeded = entries.length > 1;

    const qNorm = normSearchText(br.stageFilter || "");
    const filtered = qNorm
      ? entries.filter((e) => e.searchHaystack.includes(qNorm))
      : entries;

    const sortMode = br.seriesSort || "default";
    const primaryFiltered = filtered.filter((e) => !e.isSubsumed);
    const subsumedSeries = filtered
      .filter((e) => e.isSubsumed)
      .sort(makeSeriesDirComparator(sortMode, "subsumed", isTanya));

    const multiSeries = primaryFiltered
      .filter((e) => e.lessons >= 2 || e.tracksCount >= 2)
      .sort(makeSeriesDirComparator(sortMode, "multi", isTanya));
    const singleLessons = primaryFiltered
      .filter((e) => e.lessons < 2 && e.tracksCount < 2)
      .sort(makeSeriesDirComparator(sortMode, "single", isTanya));

    applySeriesDirectoryDisambiguation([...multiSeries, ...singleLessons]);
    applySeriesDirectoryDisambiguation(subsumedSeries);

    const archiveSuffix = subsumedSeries.length
      ? ` (בתחתית הדף: עוד ${subsumedSeries.length} סדרות שרובן כבר כלולות כאן)`
      : "";
    const inSeriesVolume = hasOwnSeriesView(br);
    el.browseStepKicker.textContent = inSeriesVolume ? br.b : (br.r || "");
    el.browseStepTitle.textContent = inSeriesVolume ? br.v : br.b;
    el.browseStepSub.textContent = multiSeries.length
      ? `${multiSeries.length} סדרות שיעורים${singleLessons.length ? ` ו־${singleLessons.length} שיעורים בודדים` : ""} — בחר סדרה להאזנה רצופה${archiveSuffix}`
      : (singleLessons.length
        ? `נמצאו ${singleLessons.length} שיעורים בודדים — לחץ להאזנה${archiveSuffix}`
        : `${subsumedSeries.length} סדרות נוספות`);

    if (!filtered.length) {
      el.browseStageContent.innerHTML = `<div class="empty-state"><h2>לא נמצאו סדרות תואמות לחיפוש</h2></div>`;
      return;
    }

    const action = isTanya ? "pick-ts" : "pick-sgid";
    let seqNum = 0;

    const renderDirCard = (e) => {
      seqNum += 1;
      const detailsId = `dir_${isTanya ? `${br.b}_${e.key}` : e.key}`;
      const isDetailsOpen = state.expandedDetails.has(detailsId);
      const ov = e.overlapMeta;
      const ovPct = ov ? Math.round((ov.d / Math.max(1, ov.o)) * 100) : 0;
      const summaryParts = [
        e.langs ? { cls: "summary-lang", txt: e.langs } : null,
        { cls: "summary-count", txt: e.countTxt },
        e.durTxt ? { cls: "summary-dur", txt: e.durTxt } : null,
        e.isSubsumed && ov ? { cls: "summary-overlap", txt: `${ovPct}% כלול בסדרות הראשיות` } : null,
      ].filter(Boolean);

      let detailsHtml = "";
      if (isDetailsOpen) {
        const extraVols = !isTanya ? e.vols.filter((v) => v !== e.title && !e.originLabel?.includes(v)) : [];
        const ovBadge = ov
          ? `<span class="badge badge-overlap">${ovPct}% כבר מאוחד (${ov.d} מתוך ${ov.o})${ov.c?.length ? ` · בעיקר ב: ${escHtml(ov.c.join(", "))}` : ""}</span>`
          : "";
        const metaBadges = [
          ovBadge,
          e.originLabel ? `<span class="badge badge-series">${FOLDER_SVG_ICON}<bdi dir="auto">${escHtml(e.originLabel)}</bdi></span>` : "",
          extraVols.length && extraVols.length <= 2
            ? `<span class="badge">${escHtml(extraVols.join(" · "))}</span>`
            : "",
          e.hasPairs ? `<span class="badge">צדדי קלטת (A/B)</span>` : "",
          e.hasVi && !e.hasRawAu ? `<span class="badge badge-vid">וידאו</span>` : "",
          e.hasPd && !e.hasRawAu ? `<span class="badge badge-pdf">PDF</span>` : "",
          ...e.sys.map((sy) => `<span class="badge badge-shiur-year">שיעור: ${escHtml(sy)}</span>`),
          ...e.locs.map((loc) => `<span class="badge badge-loc">${escHtml(loc)}</span>`),
        ].filter(Boolean).join("");
        const unitsListHtml = e.unitLabels.length >= 2 && !isTanya
          ? `<div class="series-dir-units"><strong>${escHtml(e.dirNoun)} בסדרה (${e.unitLabels.length}):</strong> ${escHtml(e.unitLabels.slice(0, 10).join(" · "))}${e.unitLabels.length > 10 ? ` · ועוד ${e.unitLabels.length - 10}` : ""}</div>`
          : "";
        detailsHtml = `
            <div class="series-details-panel is-clean-details is-dir-details">
              ${unitsListHtml}
              ${metaBadges ? `<div class="series-details-meta">${metaBadges}</div>` : ""}
              <div class="series-details-tools">
                ${e.cardSrcUrl ? `<a class="btn-outline btn-sm details-source-btn" href="${escHtml(e.cardSrcUrl)}" target="_blank" rel="noopener" title="${escHtml(`פתח דף מקור (${e.srcName})`)}">מקור: ${escHtml(e.srcShort || e.srcName)} ↗</a>` : `<span class="badge">${escHtml(e.srcShort || e.srcName)}</span>`}
                <button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(e.f0.id)}">שתף קישור</button>
                ${reportLink(e.f0)}
              </div>
            </div>`;
      }

      return `
        <article class="series-card is-clean-card is-series-dir-card ${e.isSubsumed ? "is-subsumed-dir" : ""} ${isDetailsOpen ? "is-expanded" : "is-collapsed"}">
          <div class="series-card-head series-dir-head">
            <button type="button" class="series-dir-open" data-step-action="${action}" data-step-val="${escHtml(e.key)}">
              <span class="series-site-num" dir="ltr" aria-label="סדרה ${seqNum}">#${seqNum}</span>
              <span class="series-dir-text">
                <span class="series-dir-title">${escHtml(e.title)}${e.disambigTag ? ` <span class="series-dir-qualifier">(${escHtml(e.disambigTag)})</span>` : ""}</span>
                <span class="series-clean-summary series-dir-summary">${renderCleanSummaryHtml(summaryParts)}</span>
              </span>
              <span class="series-dir-arrow" aria-hidden="true">←</span>
            </button>
            <div class="series-head-actions series-dir-actions">
              <button type="button" class="btn-outline btn-sm series-toggle-btn" data-action="toggle-details" data-gid="${escHtml(detailsId)}" aria-expanded="${isDetailsOpen}">${isDetailsOpen ? "פרטים ▴" : "פרטים ▾"}</button>
            </div>
          </div>
          ${detailsHtml}
        </article>`;
    };

    const blocks = [];
    if (multiSeries.length) {
      blocks.push(`<div class="series-stack series-dir-stack">${multiSeries.map(renderDirCard).join("")}</div>`);
    }
    if (singleLessons.length) {
      if (multiSeries.length) blocks.push(`<h2 class="contents-supplement">שיעורים בודדים (${singleLessons.length})</h2>`);
      blocks.push(`<div class="series-stack series-dir-stack">${singleLessons.map(renderDirCard).join("")}</div>`);
    }
    if (subsumedSeries.length) {
      const remLessons = subsumedSeries.reduce((acc, e) => acc + e.lessons, 0);
      const ovKey = `overlap_dir_${br.b}`;
      const autoOpen = Boolean((qNorm && !primaryFiltered.length) || state.expandedSeries.has(ovKey));
      blocks.push(`
        <details class="series-overlap-archive" data-overlap-key="${escHtml(ovKey)}" ${autoOpen ? "open" : ""}>
          <summary class="series-overlap-summary">סדרות נוספות, שרובן כבר כלולות בסדרות שלמעלה (${subsumedSeries.length} סדרות · ${remLessons} שיעורים נותרים)</summary>
          <div class="series-stack series-dir-stack">
            ${subsumedSeries.map(renderDirCard).join("")}
          </div>
        </details>
      `);
    }
    el.browseStageContent.innerHTML = blocks.join("");
  }

  function renderCleanSummaryHtml(parts) {
    return parts.map((p, idx) =>
      `${idx > 0 ? '<span class="summary-sep" aria-hidden="true"> · </span>' : ""}<span class="${escHtml(p.cls || "")}">${escHtml(p.txt)}</span>`
    ).join("");
  }

  function shiurYearText(it) {
    return it?.sy ? `שיעור משנת ${it.sy}` : "";
  }

  // What tells this recording apart from its neighbours: series, place and year the shiur was given.
  function describeCardIdentity(f, topic = "") {
    const parts = [];
    const push = (txt) => {
      const clean = String(txt || "").replace(/\s+/g, " ").trim();
      if (clean && !parts.some((p) => p.includes(clean) || clean.includes(p))) parts.push(clean);
    };
    const context = [state.browse.b, state.browse.v, state.browse.sec, state.browse.ma, f.b].filter(Boolean);
    const col = extractCollectionIdentity(f);
    let series = cleanExplicitSeriesName(f).replace(/\s*\(\d+ שיעורים\)\s*$/, "");
    if (/Drive|\[\d+\]/i.test(series)) series = col?.label || "";
    if (/[\u0590-\u05FF]/.test(series) && !/[A-Za-z]{2}/.test(series) && !context.includes(series)) push(series);
    push(topic);
    if (f.loc && !(f.loc.includes("טלפון") && parts.some((p) => p.includes("טלפון")))) push(f.loc);
    if (f.sy) push(shiurYearText(f));
    if (!parts.length) parts.push(getShortSourceName(f.src || ""));
    return parts;
  }

  function countText(groups, lessons, recordings = lessons) {
    const lessonTxt = lessons === 1 ? "שיעור אחד" : `${lessons} שיעורים`;
    const head = groups === lessons ? lessonTxt : `${groups === 1 ? "סדרת שיעורים אחת" : `${groups} סדרות שיעורים`} · ${lessonTxt}`;
    return recordings > lessons ? `${head} · ${recordings} הקלטות` : head;
  }

  function renderSeriesList(container, groups, opts = {}) {
    if (!groups.length) {
      container.innerHTML = `<div class="empty-state"><h2>לא נמצאו שיעורים תואמים</h2></div>`;
      return;
    }

    const contextualBrowse = !!opts.hidePath;
    const useCleanCards = !!(opts.cleanCards && contextualBrowse);
    const canCollapse = contextualBrowse && groups.length > 1;
    const showSiteOrder = contextualBrowse && (useCleanCards || groups.length > 1);

    const titleCounts = new Map();
    if (!contextualBrowse) groups.forEach(({ first }) => titleCounts.set(first.t, (titleCounts.get(first.t) || 0) + 1));

    container.innerHTML = `<div class="series-stack">${groups.map((grp, grpIdx) => {
      if (grp.scoped || grp.customTitle || grp.rangeOnly || !GROUPS_MAP.has(grp.gid)) GROUPS_MAP.set(grp.gid, grp.tracks);
      const f = grp.first;
      const tracks = grp.tracks;
      const units = groupTracksIntoLessons(tracks);
      const hasPairs = units.length < tracks.length;
      const isMulti = units.length >= 2;
      const singlePair = units.length === 1 && units[0].type === "pair";
      const extra = opts.extraBySource?.get(grp.gid);
      const isSingleFlat = !extra && !grp.rangeOnly && units.length === 1 && units[0].type === "single";
      const isRangeOnly = !!grp.rangeOnly;

      const rawSeriesTitle = grp.customTitle || (isMulti ? (f.ser || f.sec || f.t) : (units[0]?.title || f.t));
      const rawStable = buildStableRecordingTitle(grp, contextualBrowse, units, rawSeriesTitle);
      const seriesTitle = rawStable.originLink
        ? ""
        : ((!contextualBrowse && !/[\u0590-\u05FF]/.test(rawStable.title))
          ? formatCatalogHeadline(f)
          : rawStable.title);
      const displayedHeading = rawStable.originLink ? rawStable.originLink.seriesName : seriesTitle;
      const topic = rawStable.topic;
      const srcShort = rawStable.provider || getShortSourceName(f.src || "");
      const siteNumBadge = showSiteOrder ? `<span class="series-site-num" dir="ltr" aria-label="פריט ${grpIdx + 1}">#${grpIdx + 1}</span>` : "";
      const srcName = SOURCES[f.src]?.name || f.src;
      const cardSrcUrl = getSourceUrl(f);
      const pathParts = [f.cat, f.r, f.b, f.v, (f.sec && f.sec !== f.v ? f.sec : "")].filter(Boolean);
      const totalDur = tracks.reduce((acc, t) => acc + (t.d || 0), 0);
      const partialDur = tracks.some(t => !(t.d > 0));
      const hasValidAu = tracks.some((t) => !!getValidatedAudioUrl(t));
      const hasRawAu = tracks.some((t) => !!getValidatedAudioUrl(t, { ignoreFailed: true }) || !!t.au);
      const hasDr = tracks.some((t) => !!t.dr);
      const hasVi = tracks.some((t) => !!t.vi);
      const hasPd = tracks.some((t) => !!t.pd);
      const nonAudioBadges = [
        hasVi && !hasRawAu ? `<span class="badge badge-vid">וידאו</span>` : "",
        hasPd && !hasRawAu ? `<span class="badge badge-pdf">PDF</span>` : "",
      ].filter(Boolean).join("");
      const y0 = f.y?.[0];
      const yrRedundant = !y0
        || f.b === HEMSHECH_SAMECH_VOV
        || f.b === HEMSHECH_AYEN_BEIS
        || [f.b, f.v, f.sec, useCleanCards ? "" : displayedHeading, contextualBrowse ? state.browse.b : "", contextualBrowse ? state.browse.v : ""]
          .some((txt) => txt && String(txt).includes(y0));
      const yrBadge = !yrRedundant ? `<span class="badge badge-year" title="שנת המאמר / התוכן">תוכן: ${escHtml(y0)}</span>` : "";
      const titleNote = contextualBrowse || displayedHeading.includes(f.sy || "\0") ? ""
        : (shiurYearText(f) || (titleCounts.get(f.t) > 1 && !f.loc && f.cat !== "ניגונים" ? "שנת השיעור לא ידועה" : ""));
      const syBadge = (f.sy && !titleNote && (useCleanCards || (!displayedHeading.includes(f.sy) && !(contextualBrowse && state.browse.v === f.sy)))) ? `<span class="badge badge-shiur-year" title="שנת אמירת השיעור">שיעור: ${escHtml(f.sy)}</span>` : "";
      const isGenericEventLoc = f.loc === "התוועדות חסידים" && contextualBrowse && (state.browse.cat === "חזרות על התוועדויות הרבי" || state.browse.cat === "התוועדויות חסידים וזיכרונות");
      const locAlreadyShown = !f.loc
        || isGenericEventLoc
        || (!useCleanCards && (displayedHeading.includes(f.loc) || (f.loc === "שיעורי טלפון" && displayedHeading.includes("טלפון"))));
      const locBadge = !locAlreadyShown ? `<span class="badge badge-loc" title="ציבור / מקום אמירה">${escHtml(f.loc)}</span>` : "";

      const langTxt = getLangText(f);
      const cleanDurTxt = totalDur > 0 ? `${partialDur ? "לפחות " : ""}${formatTime(totalDur)}` : "";
      const cleanCountTxt = isRangeOnly
        ? `סדרה הכוללת סימן זה · ${tracks.length} הקלטות`
        : lessonWords(f.cat, units.length === 1 ? "1 שיעור" : `${units.length} שיעורים`);
      const cleanSummaryParts = [
        { cls: "summary-count", txt: cleanCountTxt },
        cleanDurTxt ? { cls: "summary-dur", txt: cleanDurTxt } : null,
        langTxt ? { cls: "summary-lang", txt: langTxt } : null,
      ].filter(Boolean);
      const [idMain, ...idRest] = useCleanCards ? describeCardIdentity(f, topic) : [];
      const identityHtml = idMain ? `<h2 class="series-identity">${escHtml(lessonWords(f.cat, idMain))}${idRest.length ? `<span class="series-identity-rest">${escHtml(lessonWords(f.cat, idRest.join(" · ")))}</span>` : ""}</h2>` : "";
      const cleanSummaryHtml = `${identityHtml}<div class="series-clean-summary">${renderCleanSummaryHtml(cleanSummaryParts)}</div>`;
      const parentCtx = useCleanCards ? describeParentSeriesContext(f, units, grp) : null;

      const buildCleanDetailsHtml = (itSingle = null, dlUrlSingle = "", hideSourceBtn = false, dupSection = null) => {
        const folderSegs = extractSourceFolderTrail(f);
        const origFolderBtn = (!parentCtx && folderSegs.length)
          ? `<button type="button" class="badge badge-series badge-from-series is-clickable" data-action="open-origin-series" data-gid="${escHtml(grp.origGid || f.gid || f.id)}" data-id="${escHtml(f.id)}" title="לפתיחת כל השיעורים שבתיקייה זו באתר">${FOLDER_SVG_ICON}${srcShort ? `<bdi class="origin-badge-root" dir="auto">${escHtml(srcShort)}</bdi><span class="origin-seg-sep" aria-hidden="true">/</span>` : ""}<span class="origin-segs">${renderFolderSegmentsHtml(folderSegs)}</span> <span aria-hidden="true">←</span></button>`
          : "";
        const parentSeriesBtn = parentCtx
          ? `<button type="button" class="badge badge-series badge-from-series is-clickable details-parent-link" data-action="open-origin-series" data-gid="${escHtml(parentCtx.openGid)}" data-id="${escHtml(parentCtx.itemId)}" title="לפתיחת כל הסדרה באתר">${FOLDER_SVG_ICON}<span>${escHtml(parentCtx.sentence)}</span><span class="origin-arrow" aria-hidden="true">←</span></button>`
          : "";
        const rawNorm = String(rawSeriesTitle || "").replace(/^(?:Google\s+)?Drive:\s*/i, "").trim();
        const isGenericOrShownRaw = !rawSeriesTitle
          || rawSeriesTitle === srcShort
          || rawSeriesTitle === srcName
          || (!itSingle && (rawSeriesTitle === f.sec || rawSeriesTitle === f.v))
          || folderSegs.some((seg) => seg === rawNorm || rawNorm === seg);
        const cleanTitleMeta = !isGenericOrShownRaw ? `<span class="badge">כותרת מקורית: <bdi dir="auto">${escHtml(rawSeriesTitle)}</bdi></span>` : "";
        const serNorm = String(f.ser || "").replace(/^(?:Google\s+)?Drive:\s*/i, "").trim();
        const showExtraSerBadge = !isMulti && f.ser && f.ser !== srcName && f.ser !== srcShort && f.ser !== rawSeriesTitle
          && !/^אוצר החסידות/.test(f.ser) && !folderSegs.some((seg) => serNorm.includes(seg));
        const cleanSrcLbl = srcShort || srcName;
        const sourceBtnHtml = hideSourceBtn
          ? ""
          : (cardSrcUrl
            ? `<a class="btn-outline btn-sm details-source-btn" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener" title="${escHtml(`פתח בדף המקור (${srcName})`)}">מקור: ${escHtml(cleanSrcLbl)} ↗</a>`
            : `<span class="badge">${escHtml(cleanSrcLbl)}</span>`);
        const extraMetaItems = [
          parentSeriesBtn || origFolderBtn,
          hasPairs ? `<span class="badge">צדדי קלטת (A/B)</span>` : "",
          nonAudioBadges,
          (isRangeOnly || (opts.showRange && f.v?.startsWith("סימנים"))) ? `<span class="badge">טווח: ${escHtml(grp.rangeLabel || f.v)}</span>` : "",
          topic ? `<span class="badge">נושא: ${escHtml(topic)}</span>` : "",
          yrBadge,
          syBadge,
          locBadge,
          showExtraSerBadge ? `<span class="badge">${escHtml(f.ser)}</span>` : "",
          cleanTitleMeta,
        ].filter(Boolean).join("");
        return `
          <div class="series-details-panel is-clean-details">
            ${extraMetaItems ? `<div class="series-details-meta">${extraMetaItems}</div>` : ""}
            <div class="series-details-tools">
              ${sourceBtnHtml}
              ${dlUrlSingle ? `<a class="btn-ghost btn-sm" href="${escHtml(dlUrlSingle)}" target="_blank" rel="noopener">הורד</a>` : ""}
              <button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(itSingle ? itSingle.id : f.id)}">שתף קישור</button>
              ${reportLink(itSingle || f)}
              ${dupSection?.btn || ""}
            </div>
            ${dupSection?.drawer || ""}
          </div>`;
      };

      const seriesOriginNote = (!useCleanCards && (rawStable.suppressSeriesBadge || rawStable.hasOriginText))
        ? null
        : (!useCleanCards ? getSeriesOriginNote(f, units.length, grp.origGid || f.gid, grp.gid, displayedHeading, Boolean(srcShort)) : null);
      const fromSeriesBadge = seriesOriginNote
        ? `<button type="button" class="badge badge-series badge-from-series is-clickable" data-action="open-origin-series" data-gid="${escHtml(grp.origGid || f.gid || f.id)}" data-id="${escHtml(f.id)}" title="לפתיחת כל השיעורים שבתיקייה זו באתר">${FOLDER_SVG_ICON}${seriesOriginNote.provider ? `<bdi class="origin-badge-root" dir="auto">${escHtml(seriesOriginNote.provider)}</bdi><span class="origin-seg-sep" aria-hidden="true">/</span>` : ""}<span class="origin-segs">${renderFolderSegmentsHtml(seriesOriginNote.folderSegs)}</span>${seriesOriginNote.posLabel ? ` <span class="origin-badge-pos">(${escHtml(seriesOriginNote.posLabel)})</span>` : ""} <span aria-hidden="true">←</span></button>`
        : "";

      // Flattened single non-paired lesson: ONE row, ONE Play action
      if (isSingleFlat) {
        const it = units[0].item;
        const isPlaying = state.currentTrackId === it.id;
        const isSaved = state.bookmarks.has(it.id);
        const dlUrl = getDirectDownloadUrl(it);
        const srcUrl = getSourceUrl(it);
        const resumeHint = trackResumeHint(it);
        const dups = getUnitDuplicates([it]);
        const { btn: dupBtn, drawer: dupDrawer } = renderDuplicatesToggleAndDrawer(it.id, dups);
        const dupBadge = renderDuplicateBadge(it);
        const btns = buildTrackPlayButtons(it, grp.gid, "", { primaryCard: true });
        const btnsHasSource = Boolean(srcUrl && btns.some((b) => b.includes(`href="${escHtml(srcUrl)}"`)));

        if (useCleanCards) {
          const isDetailsOpen = state.expandedDetails.has(grp.gid);
          btns.push(`<button type="button" class="btn-outline btn-sm series-toggle-btn" data-action="toggle-details" data-gid="${escHtml(grp.gid)}" aria-expanded="${isDetailsOpen}">${isDetailsOpen ? "פרטים ▴" : "פרטים ▾"}</button>`);
          btns.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(it.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);
          return `
            <article class="series-card is-single-lesson is-clean-card has-details-toggle ${isDetailsOpen ? "is-expanded" : "is-collapsed"}" data-gid="${escHtml(grp.gid)}" data-lesson-count="1">
              <div class="series-card-head series-track-row single-lesson-row ${isPlaying ? "playing-now" : ""} ${it.dupOf ? "is-duplicate-row" : ""}">
                <div class="series-clean-main">
                  ${siteNumBadge}
                  <div class="series-clean-body">
                    ${cleanSummaryHtml}
                    ${(dupBadge || resumeHint) ? `<div class="series-clean-notes">${dupBadge}${resumeHint ? `<span class="badge badge-resume">${escHtml(resumeHint)}</span>` : ""}</div>` : ""}
                  </div>
                </div>
                <div class="track-actions">${btns.join("")}</div>
              </div>
              ${isDetailsOpen ? buildCleanDetailsHtml(it, dlUrl, btnsHasSource, { btn: dupBtn, drawer: dupDrawer }) : ""}
            </article>`;
        }

        if (dupBtn) btns.push(dupBtn);
        const links = [];
        links.push(`<button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(it.id)}">שתף קישור</button>`);
        if (srcUrl && !btnsHasSource) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener" title="פתח דף מקור השיעור">מקור (${escHtml(srcShort || srcName)}) ↗</a>`);
        if (dlUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlUrl)}" target="_blank" rel="noopener" title="פתח / הורד קובץ">הורד</a>`);
        links.push(reportLink(it));
        if (rawSeriesTitle && rawSeriesTitle !== displayedHeading) {
          links.push(`<span class="badge">כותרת מקורית: <bdi dir="auto">${escHtml(rawSeriesTitle)}</bdi></span>`);
        }
        const { btn: trkBtn, drawer: trkDrawer } = buildTrackLinksDrawer(`trk_${it.id}`, links);
        if (trkBtn) btns.push(trkBtn);
        btns.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(it.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);

        return `
          <article class="series-card is-single-lesson" data-gid="${escHtml(grp.gid)}" data-lesson-count="1">
            <div class="series-track-row single-lesson-row ${isPlaying ? "playing-now" : ""} ${it.dupOf ? "is-duplicate-row" : ""}">
              <div class="track-main-info">
                <div class="track-title-col">
                  ${opts.hidePath ? "" : `<div class="series-path-line">${escHtml(pathParts.join(" › "))}</div>`}
                  ${renderCardTitleRow(siteNumBadge, seriesTitle, rawStable, rawStable.provider, "", titleNote)}
                  ${topic && !displayedHeading.includes(topic) ? `<div class="track-topic-note">${escHtml(topic)}</div>` : ""}
                  <div class="series-badges">
                    ${dupBadge}
                    ${getLangBadges(it)}
                    ${nonAudioBadges}
                    ${opts.showRange && it.v?.startsWith("סימנים") ? `<span class="badge">טווח: ${escHtml(it.v)}</span>` : ""}
                    ${yrBadge}
                    ${syBadge}
                    ${locBadge}
                    ${fromSeriesBadge}
                    ${it.d > 0 ? `<span class="badge">${formatTime(it.d)}</span>` : ""}
                    ${resumeHint ? `<span class="badge badge-resume">${escHtml(resumeHint)}</span>` : ""}
                  </div>
                </div>
              </div>
              <div class="track-actions">${btns.join("")}</div>
              ${trkDrawer}
              ${dupDrawer}
            </div>
          </article>`;
      }

      const isCardOpen = isRangeOnly
        ? state.expandedSeries.has(grp.gid)
        : (!canCollapse || state.expandedSeries.has(grp.gid));
      const phoneSearch = !contextualBrowse && matchMedia("(max-width: 760px)").matches;
      const isTrackListExpanded = opts.openAll || state.expandedSeries.has(grp.gid) || (!phoneSearch && units.length <= 5);
      const visibleUnits = isTrackListExpanded ? units : units.slice(0, phoneSearch ? 0 : 3);
      const hiddenCnt = units.length - visibleUnits.length;

      // Quick primary play action visible immediately on the card
      let playAllBtn = "";
      let playAllLinksToSource = false;
      if (isRangeOnly) {
        if (hasValidAu) {
          playAllBtn = `<button type="button" class="btn-outline btn-sm" data-action="play-series" data-gid="${escHtml(grp.gid)}">▶ פתח הקלטות (${tracks.length})</button>`;
        } else if (hasDr || hasVi) {
          playAllBtn = `<button type="button" class="btn-outline btn-sm" data-action="play-series-modal" data-gid="${escHtml(grp.gid)}">▶ פתח הקלטות (${tracks.length})</button>`;
        }
      } else if (isMulti) {
        if (hasValidAu) {
          playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series" data-gid="${escHtml(grp.gid)}">▶ נגן סדרה (${units.length})</button>`;
        } else if (hasDr || hasVi) {
          playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series-modal" data-gid="${escHtml(grp.gid)}">▶ פתח סדרה (${units.length})</button>`;
        } else if (hasRawAu && cardSrcUrl) {
          playAllLinksToSource = true;
          playAllBtn = `<a class="series-play-all-btn" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener">${getSourceLinkLabel(f, cardSrcUrl)} ↗</a>`;
        }
      } else if (singlePair && hasValidAu) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series" data-gid="${escHtml(grp.gid)}">▶ נגן ברצף (A ← B)</button>`;
      } else if (singlePair && hasDr) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series-modal" data-gid="${escHtml(grp.gid)}">▶ פתח שיעור (A ← B)</button>`;
      } else if (hasValidAu) {
        const resSec = resumePosition(f.id);
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-audio" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">${resSec > 0 ? `▶ המשך מ־${formatTime(resSec)}` : "▶ האזן"}</button>`;
      } else if (hasDr) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-drive" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">▶ האזן (Drive)</button>`;
      } else if (hasVi) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-video" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">▶ וידאו</button>`;
      } else if (hasPd) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="open-pdf" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">פתיחת הספר</button>`;
      } else if (hasRawAu && cardSrcUrl) {
        playAllLinksToSource = true;
        playAllBtn = `<a class="series-play-all-btn" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener">${getSourceLinkLabel(f, cardSrcUrl)} ↗</a>`;
      }

      const countBadge = isRangeOnly
        ? `<span class="badge badge-range-only">סדרה הכוללת סימן זה</span>`
        : (isMulti
          ? `<span class="badge badge-series badge-series-count">סדרה · ${lessonWords(f.cat, `${units.length} שיעורים`)}${hasPairs ? " · A/B" : ""}</span>`
          : (singlePair ? `<span class="badge badge-series badge-series-count">2 הקלטות (A/B)</span>` : ""));

      const collapsibleCard = isRangeOnly || canCollapse;
      const isDetailsOpen = useCleanCards
        ? (collapsibleCard ? isCardOpen : state.expandedDetails.has(grp.gid))
        : (contextualBrowse && isCardOpen);
      const expandBtn = isRangeOnly
        ? `<button type="button" class="btn-outline btn-sm series-toggle-btn" data-action="toggle-series" data-gid="${escHtml(grp.gid)}" aria-expanded="${isCardOpen}">${isCardOpen ? "פרטים ▴" : "פרטים ▾"}</button>`
        : (canCollapse
          ? `<button type="button" class="btn-outline btn-sm series-toggle-btn" data-action="toggle-series" data-gid="${escHtml(grp.gid)}" aria-expanded="${isCardOpen}">${isCardOpen ? "פרטים ▴" : "פרטים ▾"}</button>`
          : (useCleanCards
            ? `<button type="button" class="btn-outline btn-sm series-toggle-btn" data-action="toggle-details" data-gid="${escHtml(grp.gid)}" aria-expanded="${isDetailsOpen}">${isDetailsOpen ? "פרטים ▴" : "פרטים ▾"}</button>`
            : `<button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(f.id)}" title="העתק קישור ישיר לסדרה">שתף</button>`));

      const summaryBadges = contextualBrowse ? `
        ${getLangBadges(f)}
        ${nonAudioBadges}
        ${(isRangeOnly || (opts.showRange && f.v?.startsWith("סימנים"))) ? `<span class="badge">טווח: ${escHtml(grp.rangeLabel || f.v)}</span>` : ""}
        ${yrBadge}
        ${syBadge}
        ${locBadge}
        ${fromSeriesBadge}
        ${totalDur > 0 ? `<span class="badge">${partialDur ? "לפחות " : ""}${formatTime(totalDur)}</span>` : ""}
      ` : `
        ${getLangBadges(f)}
        ${opts.showRange && f.v?.startsWith("סימנים") ? `<span class="badge">טווח הסדרה: ${escHtml(f.v)}</span>` : ""}
        ${yrBadge}
        ${syBadge}
        ${locBadge}
        ${fromSeriesBadge}
        ${!fromSeriesBadge && !isMulti && f.ser && f.ser !== (SOURCES[f.src]?.name) && f.ser !== srcShort && f.ser !== displayedHeading ? `<span class="badge badge-series">${escHtml(f.ser)}</span>` : ""}
        ${cardSrcUrl
          ? `<a class="badge badge-link ${f.src === "gdrive" ? "badge-gdrive" : ""}" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener" title="עבור לדף המקור של השיעור">${srcShort ? "מקור ↗" : `מקור: ${escHtml(srcName)} ↗`}</a>`
          : (!srcShort ? `<span class="badge ${f.src === "gdrive" ? "badge-gdrive" : ""}">${escHtml(srcName)}</span>` : "")}
        ${totalDur > 0 ? `<span class="badge">${partialDur ? "לפחות " : ""}${formatTime(totalDur)}${partialDur ? " (משך חלקי)" : ""}</span>` : ""}
      `;

      const detailsPanel = useCleanCards
        ? (isDetailsOpen ? buildCleanDetailsHtml(null, "", playAllLinksToSource) : "")
        : ((contextualBrowse && isCardOpen) ? `
        <div class="series-details-panel">
          <div class="series-details-meta">
            ${rawStable.originLink?.folderSegs?.length > 1 ? `<span class="badge"><bdi dir="auto">${escHtml(rawStable.originLink.folderSegs.join(" / "))}</bdi></span>` : ""}
            ${rawSeriesTitle && rawSeriesTitle !== displayedHeading ? `<span class="badge">כותרת מקורית: ${escHtml(rawSeriesTitle)}</span>` : ""}
            ${!isMulti && f.ser && f.ser !== (SOURCES[f.src]?.name) && f.ser !== rawSeriesTitle ? `<span class="badge">${escHtml(f.ser)}</span>` : ""}
            ${!playAllLinksToSource && cardSrcUrl
              ? `<a class="badge badge-link" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener">מקור: ${escHtml(srcShort || srcName)} ↗</a>`
              : (!playAllLinksToSource ? `<span class="badge">${escHtml(srcShort || srcName)}</span>` : "")}
          </div>
          ${collapsibleCard ? `<div class="series-details-tools"><button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(f.id)}">שתף</button></div>` : ""}
        </div>
      ` : "");

      let extraPanel = "";
      if (extra) {
        GROUPS_MAP.set(extra.gid, extra.tracks);
        const extraUnits = groupTracksIntoLessons(extra.tracks);
        extraPanel = `<details class="series-details-panel">
          <summary>${extra.tracks.length} הקלטות נוספות בסדרה ללא שיוך לסימן</summary>
          <div class="series-tracks-list">
            ${extraUnits.map((unit, index) => renderLessonUnitRow(unit, index + 1, extra.gid)).join("")}
          </div>
        </details>`;
      }

      const headContent = useCleanCards ? `
        <div class="series-clean-main">
          ${siteNumBadge}
          <div class="series-clean-body">${cleanSummaryHtml}</div>
        </div>
      ` : `
        <div class="series-meta-col">
          ${opts.hidePath ? "" : `<div class="series-path-line">${escHtml(pathParts.join(" › "))}</div>`}
          ${renderCardTitleRow(siteNumBadge, seriesTitle, rawStable, rawStable.provider, countBadge, titleNote)}
          ${topic && !displayedHeading.includes(topic) ? `<div class="track-topic-note">${escHtml(topic)}</div>` : ""}
          <div class="series-badges">${summaryBadges}</div>
        </div>
      `;

      return `
        <article class="series-card ${useCleanCards ? "is-clean-card" : ""} ${collapsibleCard ? "is-collapsible" : ""} ${!collapsibleCard && useCleanCards ? "has-details-toggle" : ""} ${isRangeOnly ? "is-range-series" : ""} ${isCardOpen ? "is-expanded" : "is-collapsed"}" data-gid="${escHtml(grp.gid)}" data-lesson-count="${isRangeOnly ? 0 : units.length}"${isRangeOnly ? ' data-range-only="true"' : ""}>
          <div class="series-card-head">
            ${headContent}
            <div class="series-head-actions">
              ${playAllBtn}
              ${expandBtn}
            </div>
          </div>

          ${detailsPanel}
          ${extraPanel}

          ${isCardOpen ? `
            <div class="series-tracks-list">
              ${visibleUnits.map((u, i) => renderLessonUnitRow(u, i + 1, grp.gid)).join("")}
            </div>
            ${hiddenCnt > 0 ? `<button type="button" class="series-expand-btn" data-action="expand-series" data-gid="${escHtml(grp.gid)}">${lessonWords(f.cat, visibleUnits.length ? `הצג את כל ${units.length} שיעורי הסדרה (+${hiddenCnt} נוספים)` : (units.length === 1 ? "הצג את שני הצדדים" : `הצג את ${units.length} השיעורים`))} ⌄</button>` : ""}
          ` : ""}
        </article>`;
    }).join("")}</div>`;
  }

  function reportLink(it) {
    const base = SITE_CFG.googleFormFeedbackUrl;
    const field = SITE_CFG.googleFormFeedbackEntries?.fullMessage;
    if (!base || !field) return "";
    const missingSy = !it.sy;
    const missingLoc = !it.loc;
    const url = new URL(base);
    url.searchParams.set("usp", "pp_url");
    if (missingSy || missingLoc) {
      url.searchParams.set(
        field,
        `השלמת מידע חסר לפריט: ${it.t}\nמזהה: ${it.id}\nשנת אמירת השיעור: ${it.sy || "(חסר — השלם כאן)"}\nציבור / מקום אמירה: ${it.loc || "(חסר — השלם כאן)"}\nהערה נוספת: `
      );
      return `<a class="btn-ghost btn-sm fill-meta-btn" href="${escHtml(url.href)}" target="_blank" rel="noopener" title="שלח פרטים חסרים על שנת השיעור או המקום">השלם מידע חסר</a>`;
    }
    url.searchParams.set(field, `דיווח על פריט: ${it.t}\nמזהה: ${it.id}\nתיאור הבעיה: `);
    return `<a class="btn-ghost btn-sm" href="${escHtml(url.href)}" target="_blank" rel="noopener">דווח על בעיה</a>`;
  }

  function trackResumeHint(it, sidePrefix = "") {
    const pos = resumePosition(it?.id);
    if (!pos) return "";
    return `${sidePrefix}המשך מ־${formatTime(pos)}`;
  }

  function buildTrackPlayButtons(it, gid, sideLabel = "", opts = {}) {
    const btns = [];
    const suffix = sideLabel ? ` ${sideLabel}` : "";
    const validAu = getValidatedAudioUrl(it);
    const resSec = validAu ? resumePosition(it.id) : 0;
    const nextCls = (extra = "") => `${opts.primaryCard && !btns.length ? "series-play-all-btn" : "play-chip-btn"}${extra ? ` ${extra}` : ""}`;
    if (validAu) {
      const lbl = sideLabel
        ? (resSec > 0 ? `▶ ${sideLabel} · המשך מ־${formatTime(resSec)}` : `▶ ${sideLabel}`)
        : (resSec > 0 ? `▶ המשך מ־${formatTime(resSec)}` : "▶ האזן");
      btns.push(`<button type="button" class="${nextCls()}" data-action="play-audio" data-id="${escHtml(it.id)}" data-gid="${escHtml(gid || it.gid)}">${escHtml(lbl)}</button>`);
    } else if (it.dr) {
      btns.push(`<button type="button" class="${nextCls()}" data-action="play-drive" data-id="${escHtml(it.id)}" data-gid="${escHtml(gid || it.gid)}">${sideLabel ? `Drive ${sideLabel}` : "▶ האזן (Drive)"}</button>`);
    }
    if (it.vi) btns.push(`<button type="button" class="${nextCls("gold")}" data-action="play-video" data-id="${escHtml(it.id)}" data-gid="${escHtml(gid || it.gid)}">וידאו${suffix}</button>`);
    if (it.pd) btns.push(`<button type="button" class="${nextCls()}" data-action="open-pdf" data-id="${escHtml(it.id)}">PDF${suffix ? suffix : " / מסמך"}</button>`);
    if (!btns.length && it.au) {
      const srcUrl = getSourceUrl(it);
      if (srcUrl) {
        btns.push(`<a class="${nextCls()}" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">${getSourceLinkLabel(it, srcUrl)} ↗</a>`);
      }
    }
    return btns;
  }

  function renderDuplicateBadge(it) {
    if (!it || (!it.dupOf && !it._isDup)) return "";
    const pTitle = it.dupP ? ` של "${escHtml(it.dupP)}"` : "";
    const simTxt = it.dupSim ? ` · ${it.dupSim}%` : "";
    return `<span class="badge badge-dup" title="הקלטה כפולה מאוחדת${pTitle}${simTxt}">כפילות${simTxt}</span>`;
  }

  function getUnitDuplicates(tracks) {
    const seen = new Set();
    const out = [];
    for (const tr of (tracks || [])) {
      for (const d of (tr?.dups || [])) {
        if (!d || seen.has(d.id)) continue;
        seen.add(d.id);
        out.push({ ...d, _side: tr.sd || "" });
      }
    }
    return out;
  }

  function renderDuplicatesToggleAndDrawer(unitKey, dups) {
    if (!dups || !dups.length) return { btn: "", drawer: "" };
    const isOpen = state.expandedDups.has(unitKey);
    const lbl = dups.length === 1 ? "כפילות זהה (1)" : `כפילויות זהות (${dups.length})`;
    const btn = `<button type="button" class="dup-drawer-btn" data-action="toggle-dups" data-dup-key="${escHtml(unitKey)}" aria-expanded="${isOpen}" title="הצג והאזן לעותקים כפולים של אותו שיעור">${lbl} ${isOpen ? "▴" : "▾"}</button>`;
    if (!isOpen) return { btn, drawer: "" };
    const rows = dups.map((d) => {
      const srcName = SOURCES[d.src]?.name || d.src || "";
      const srcUrl = getSourceUrl(d);
      const dlUrl = getDirectDownloadUrl(d);
      const validAu = getValidatedAudioUrl(d);
      const simStr = d.sim === 100 ? "קישור זהה" : (d.sim ? `התאמת שמע ${d.sim}%` : "זיהוי טביעת קול");
      const sideStr = d._side ? `צד ${d._side === "A" ? "א׳" : "ב׳"} · ` : "";
      const isSaved = state.bookmarks.has(d.id);
      const acts = [];
      if (validAu) acts.push(`<button type="button" class="play-chip-btn" data-action="play-dup" data-dup-id="${escHtml(d.id)}">▶ האזן לכפילות</button>`);
      else if (d.dr) acts.push(`<button type="button" class="play-chip-btn" data-action="modal-dup" data-mode="drive" data-dup-id="${escHtml(d.id)}">Drive</button>`);
      if (d.vi) acts.push(`<button type="button" class="play-chip-btn gold" data-action="modal-dup" data-mode="video" data-dup-id="${escHtml(d.id)}">וידאו</button>`);
      if (!acts.length && srcUrl) acts.push(`<a class="play-chip-btn" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">${getSourceLinkLabel(d, srcUrl)} ↗</a>`);
      else if (srcUrl) acts.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">מקור ↗</a>`);
      if (dlUrl) acts.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlUrl)}" target="_blank" rel="noopener">הורד</a>`);
      acts.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(d.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);
      return `
        <div class="dup-sub-row">
          <div class="dup-sub-info">
            <div class="dup-sub-meta">
              <span class="badge badge-dup">כפילות</span>
              <span class="badge">${escHtml(srcName)}</span>
              <span>${escHtml(sideStr + simStr)}</span>
              ${d.d > 0 ? `<span>${formatTime(d.d)}</span>` : ""}
            </div>
            <div class="dup-sub-title">${escHtml(d.t)}</div>
          </div>
          <div class="track-actions">${acts.join("")}</div>
        </div>`;
    }).join("");
    return { btn, drawer: `<div class="track-dups-box">${rows}</div>` };
  }

  function buildTrackLinksDrawer(key, links) {
    const cleanLinks = (links || []).filter(Boolean);
    if (!cleanLinks.length) return { btn: "", drawer: "" };
    const isOpen = state.expandedDetails.has(key);
    return {
      btn: `<button type="button" class="btn-ghost btn-sm series-toggle-btn track-links-btn" data-action="toggle-track-links" data-gid="${escHtml(key)}" aria-expanded="${isOpen}">${isOpen ? "פרטים ▴" : "פרטים ▾"}</button>`,
      drawer: isOpen ? `<div class="track-links-drawer">${cleanLinks.join("")}</div>` : "",
    };
  }

  function renderLessonUnitRow(unit, num, gid) {
    if (unit.type !== "pair") return renderSeriesTrackRow(unit.item, num, gid);
    const { sideA, sideB, title } = unit;
    const isPlaying = state.currentTrackId === sideA.id || state.currentTrackId === sideB.id;
    const isSaved = state.bookmarks.has(sideA.id) || state.bookmarks.has(sideB.id);
    const srcUrl = getSourceUrl(sideA) || getSourceUrl(sideB);
    const dlA = getDirectDownloadUrl(sideA);
    const dlB = getDirectDownloadUrl(sideB);
    const durA = sideA.d || 0;
    const durB = sideB.d || 0;
    const durText = (durA > 0 || durB > 0)
      ? `<span>${formatTime(durA + durB)}${durA > 0 && durB > 0 ? ` (A: ${formatTime(durA)} + B: ${formatTime(durB)})` : ""}</span>`
      : `<span>צד א׳ + צד ב׳</span>`;
    const resumeHint = trackResumeHint(sideB, "צד ב׳: ") || trackResumeHint(sideA, "צד א׳: ");
    const dups = getUnitDuplicates([sideA, sideB]);
    const { btn: dupBtn, drawer: dupDrawer } = renderDuplicatesToggleAndDrawer(unit.pk || sideA.id, dups);
    const dupBadge = renderDuplicateBadge(sideA.dupOf ? sideA : (sideB.dupOf ? sideB : null));

    const btns = [
      ...buildTrackPlayButtons(sideA, gid, "צד א' (A)"),
      ...buildTrackPlayButtons(sideB, gid, "צד ב' (B)"),
    ];
    if (dupBtn) btns.push(dupBtn);
    const links = [];
    if (srcUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener" title="פתח דף מקור">מקור ↗</a>`);
    if (dlA) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlA)}" target="_blank" rel="noopener" title="הורד צד A">הורד A</a>`);
    if (dlB) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlB)}" target="_blank" rel="noopener" title="הורד צד B">הורד B</a>`);
    links.push(reportLink(sideA));
    const { btn: trkBtn, drawer: trkDrawer } = buildTrackLinksDrawer(`trk_${unit.pk || sideA.id}`, links);
    if (trkBtn) btns.push(trkBtn);
    btns.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(sideA.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);

    return `
      <div class="series-track-row ${isPlaying ? "playing-now" : ""} ${dupBadge ? "is-duplicate-row" : ""}">
        <div class="track-main-info">
          <span class="track-num-badge">${num}</span>
          <div class="track-title-col">
            <div class="track-title">${escHtml(title)}</div>
            <div class="track-sub-meta">
              ${dupBadge}
              ${durText}
              ${sideA.p ? `<span>${escHtml(sideA.p)}</span>` : ""}
              ${sideA.sy ? `<span>שנת השיעור: ${escHtml(sideA.sy)}</span>` : ""}
              ${sideA.loc ? `<span>${escHtml(sideA.loc)}</span>` : ""}
              ${sideA.ts && !(sideA.ser || "").includes(sideA.ts) ? `<span>${escHtml(sideA.ts)}</span>` : ""}
              ${resumeHint ? `<span class="track-resume-note">${escHtml(resumeHint)}</span>` : ""}
            </div>
          </div>
        </div>
        <div class="track-actions">${btns.join("")}</div>
        ${trkDrawer}
        ${dupDrawer}
      </div>`;
  }

  function renderSeriesTrackRow(it, num, gid) {
    const isPlaying = state.currentTrackId === it.id;
    const isSaved = state.bookmarks.has(it.id);
    const dlUrl = getDirectDownloadUrl(it);
    const srcUrl = getSourceUrl(it);
    const resumeHint = trackResumeHint(it);
    const topic = extractTopicFromItem(it);
    const dups = getUnitDuplicates([it]);
    const { btn: dupBtn, drawer: dupDrawer } = renderDuplicatesToggleAndDrawer(it.id, dups);
    const dupBadge = renderDuplicateBadge(it);

    const btns = buildTrackPlayButtons(it, gid);
    const btnsHasSource = Boolean(srcUrl && btns.some((b) => b.includes(`href="${escHtml(srcUrl)}"`)));
    if (dupBtn) btns.push(dupBtn);
    const links = [];
    if (srcUrl && !btnsHasSource) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener" title="פתח דף מקור השיעור">מקור ↗</a>`);
    if (dlUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlUrl)}" target="_blank" rel="noopener" title="פתח / הורד קובץ">הורד</a>`);
    links.push(reportLink(it));
    const { btn: trkBtn, drawer: trkDrawer } = buildTrackLinksDrawer(`trk_${it.id}`, links);
    if (trkBtn) btns.push(trkBtn);
    btns.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(it.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);

      const displayTitle = formatCatalogHeadline(it);
      const rawNote = displayTitle !== it.t ? `<div class="raw-filename-note">${escHtml(it.t)}</div>` : "";
      return `
      <div class="series-track-row ${isPlaying ? "playing-now" : ""} ${it.dupOf ? "is-duplicate-row" : ""}">
        <div class="track-main-info">
          <span class="track-num-badge">${num}</span>
          <div class="track-title-col">
            <div class="track-title">${escHtml(displayTitle)}</div>
            ${rawNote}
            ${topic && !displayTitle.includes(topic) ? `<div class="track-topic-note">${escHtml(topic)}</div>` : ""}
            <div class="track-sub-meta">
              ${dupBadge}
              ${it.d > 0 ? `<span>${formatTime(it.d)}</span>` : ""}
              ${it.p ? `<span>${escHtml(it.p)}</span>` : ""}
              ${it.sy ? `<span>שנת השיעור: ${escHtml(it.sy)}</span>` : ""}
              ${it.loc ? `<span>${escHtml(it.loc)}</span>` : ""}
              ${it.ts && !(it.ser || "").includes(it.ts) ? `<span>${escHtml(it.ts)}</span>` : ""}
              ${resumeHint ? `<span class="track-resume-note">${escHtml(resumeHint)}</span>` : ""}
            </div>
          </div>
        </div>
        <div class="track-actions">${btns.join("")}</div>
        ${trkDrawer}
        ${dupDrawer}
      </div>`;
  }

  function renderFlatCards(container, items) {
    if (!items.length) {
      container.innerHTML = `<div class="empty-state"><h2>לא נמצאו פריטים להצגה</h2></div>`;
      return;
    }
    container.innerHTML = items.map((it) => {
      const isSaved = state.bookmarks.has(it.id);
      const dlUrl = getDirectDownloadUrl(it);
      const srcUrl = getSourceUrl(it);
      const srcName = SOURCES[it.src]?.name || it.src;
      const validAu = getValidatedAudioUrl(it);
      const resSec = validAu ? resumePosition(it.id) : 0;
      const dups = getUnitDuplicates([it]);
      const { btn: dupBtn, drawer: dupDrawer } = renderDuplicatesToggleAndDrawer(it.id, dups);
      const dupBadge = renderDuplicateBadge(it);
      const btns = [];
      if (validAu) btns.push(`<button type="button" class="series-play-all-btn" data-action="play-audio" data-id="${escHtml(it.id)}">${resSec > 0 ? `▶ המשך מ־${formatTime(resSec)}` : "▶ האזן"}</button>`);
      else if (it.dr) btns.push(`<button type="button" class="series-play-all-btn" data-action="play-drive" data-id="${escHtml(it.id)}">▶ האזן (Drive)</button>`);
      if (it.vi) btns.push(`<button type="button" class="${btns.length ? "play-chip-btn gold" : "series-play-all-btn"}" data-action="play-video" data-id="${escHtml(it.id)}">וידאו</button>`);
      if (it.pd) btns.push(`<button type="button" class="${btns.length ? "play-chip-btn" : "series-play-all-btn"}" data-action="open-pdf" data-id="${escHtml(it.id)}">פתיחת הספר</button>`);
      if (!btns.length && it.au && srcUrl) {
        btns.push(`<a class="series-play-all-btn" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">${getSourceLinkLabel(it, srcUrl)} ↗</a>`);
      }
      if (dupBtn) btns.push(dupBtn);
      const btnsHasSource = Boolean(srcUrl && btns.some((b) => b.includes(`href="${escHtml(srcUrl)}"`)));
      const links = [];
      if (dlUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlUrl)}" target="_blank" rel="noopener">הורד</a>`);
      links.push(reportLink(it));
      const { btn: trkBtn, drawer: trkDrawer } = buildTrackLinksDrawer(`flat_${it.id}`, links);
      if (trkBtn) btns.push(trkBtn);
      btns.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(it.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);

      const flatHeadline = formatCatalogHeadline(it);
      const flatRawNote = flatHeadline !== it.t ? `<div class="raw-filename-note">${escHtml(it.t)}</div>` : "";
      const flatSeriesNote = formatSeriesOriginNoteText(getSeriesOriginNote(it, 1));
      return `
        <article class="track-flat-card ${it.dupOf ? "is-duplicate-row" : ""}">
          <div>
            <${container === el.resultsList ? "h2" : "h3"} class="flat-card-title">${escHtml(flatHeadline)}${it.sy && !flatHeadline.includes(it.sy) ? `<span class="series-title-note">${escHtml(shiurYearText(it))}</span>` : ""}</${container === el.resultsList ? "h2" : "h3"}>
            ${flatRawNote}
            <p class="flat-card-sub">${escHtml([it.r, it.b, it.v, it.sec].filter((x, i, a) => x && x !== a[i - 1]).join(" › "))}</p>
            <div class="series-badges" style="margin-top:8px;">
              ${dupBadge} ${getFormatBadges(it)} ${getLangBadges(it)}
              ${flatSeriesNote ? `<span class="badge badge-series badge-from-series">${escHtml(flatSeriesNote)}</span>` : ""}
              ${resSec > 0 ? `<span class="badge badge-resume">המשך מ־${formatTime(resSec)}</span>` : ""}
              ${it.y?.length ? `<span class="badge badge-year">תוכן: ${escHtml(it.y[0])}</span>` : ""}
              ${it.loc ? `<span class="badge">${escHtml(it.loc)}</span>` : ""}
              ${!btnsHasSource && srcUrl
                ? `<a class="badge badge-link ${it.src === "gdrive" ? "badge-gdrive" : ""}" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">${escHtml(getShortSourceName(it.src))} ↗</a>`
                : `<span class="badge">${escHtml(getShortSourceName(it.src))}</span>`}
            </div>
          </div>
          <div class="track-actions">${btns.join("")}</div>
          ${trkDrawer}
          ${dupDrawer}
        </article>`;
    }).join("");
  }

  // =========================================================================
  // VIEW 2: Search & Faceted Catalog (with Series Grouping)
  // =========================================================================
  let _catalogStreamActive = false;
  let catalogLoadFailed = false;
  let focusedSearchQuery = "";

  function numberedSearchReference(query) {
    return /^(.+?) (פרק#(\d+)#|(סימן|סעיף) ([א-ת]+|\d+))$/.exec(query);
  }

  function searchBookMatches(book, bookQuery) {
    const normalized = catalogSearchText(book, true);
    return bookQuery === normalized || bookQuery === normalized.replace(/^המשך /, "")
      || (bookQuery === "תניא" && normalized.startsWith("תניא "));
  }

  let _printedSearchByNorm = null;
  function printedTitleMatches(query) {
    if (query.length < 3) return [];
    if (!_printedSearchByNorm) getPrintedSearchEntries();
    const hits = _printedSearchByNorm.get(query);
    return hits ? hits.slice() : [];
  }

  function focusedSearchChunks(query) {
    const normalized = catalogSearchText(query, true);
    const reference = numberedSearchReference(normalized);
    const titles = reference ? [] : printedTitleMatches(normalized);
    if (!reference && !titles.length) return null;
    const chunks = new Set();
    for (const row of STAGE_ROLLUPS) {
      if (row.cat !== "ספרים") continue;
      const matchingBook = reference ? searchBookMatches(row.b, reference[1])
        : titles.some(entry => entry.book === row.b && (!entry.r || entry.r === row.r));
      if (matchingBook) for (const cid of row.chunks || []) chunks.add(cid);
    }
    if (!chunks.size) return null;
    return [...chunks].filter(cid => !_loadedChunks.has(cid));
  }

  function isFocusedSearch() {
    return !!focusedSearchQuery && focusedSearchQuery === state.filters.q;
  }

  function renderCatalogLoadStatus() {
    const complete = allDataChunksLoaded();
    const focused = isFocusedSearch();
    const total = ALL_DATA_CHUNKS.length;
    const loaded = ALL_DATA_CHUNKS.filter(cid => _loadedChunks.has(cid)).length;
    el.catalogLoadingBar.classList.toggle("hidden", complete || focused);
    el.catalogLoadingBar.querySelector(".loading-spinner").classList.toggle("hidden", catalogLoadFailed);
    $("catalogRetryBtn").classList.toggle("hidden", !catalogLoadFailed || complete || focused);
    $("catalogExpandSearchBtn").classList.toggle("hidden", !focused || complete);
    el.catalogLoadingText.textContent = catalogLoadFailed
      ? `תוצאות חלקיות · נטענו ${loaded} מתוך ${total} חלקי המאגר`
      : `טוען את מאגר החיפוש (${loaded} מתוך ${total})...`;
  }

  async function startCatalogChunksStream(full = false) {
    if (_catalogStreamActive || allDataChunksLoaded() || (!full && isFocusedSearch())) return;
    _catalogStreamActive = true;
    catalogLoadFailed = false;
    focusedSearchQuery = "";
    $("catalogAnnouncement").textContent = "טוען תוצאות חיפוש";
    renderCatalogLoadStatus();
    const refresh = () => {
      if (state.view === "catalog") applyCatalogFilters(false, "none");
    };
    try {
      const query = state.filters.q;
      const chunks = full ? null : focusedSearchChunks(query);
      if (chunks) {
        const loaded = await Promise.allSettled(chunks.map(loadChunk));
        refresh();
        if (query === state.filters.q && loaded.every(result => result.status === "fulfilled")
            && state.directPrintedMatches?.length) {
          focusedSearchQuery = query;
          return;
        }
      }
      await ensureAllChunks(refresh);
    } catch (error) {
      console.warn("Catalog loading failed", error);
    } finally {
      _catalogStreamActive = false;
      catalogLoadFailed = !allDataChunksLoaded() && !isFocusedSearch();
      refresh();
      if (state.view === "catalog") {
        $("catalogAnnouncement").textContent = catalogLoadFailed
          ? "תוצאות חלקיות. אפשר לנסות שוב."
          : isFocusedSearch() ? "נמצאה התאמה בספר. אפשר להרחיב את החיפוש לכל המאגר."
          : el.resultsSummary.textContent;
      }
    }
  }

  let _printedSearchEntries = null;
  function cleanPrintedTitleForSearch(raw) {
    return (raw || "")
      .replace(/^[א-ת]{1,2}\.\s+/, "")
      .replace(/(?:\s*\((?:\d+|[תע][א-ת]{0,2}["״׳][א-ת]|הנחה[^)]*|רושם|יידיש|אופן [אב][׳']?|עמ[׳'] [^)]+)\))+\s*$/, "")
      .trim();
  }

  function getPrintedSearchEntries() {
    if (_printedSearchEntries) return _printedSearchEntries;
    const out = [];
    const byNorm = new Map();
    const indexKey = (key, entry) => {
      if (!key) return;
      let arr = byNorm.get(key);
      if (!arr) { arr = []; byNorm.set(key, arr); }
      arr.push(entry);
    };
    const add = (book, rebbe, v, sec, displayTitle, page = "", year = "") => {
      const clean = cleanPrintedTitleForSearch(displayTitle);
      const normClean = catalogSearchText(clean);
      const normTitle = clean === displayTitle ? normClean : catalogSearchText(displayTitle);
      if (!normClean && !normTitle) return;
      const entry = { book, r: rebbe || "", v: v || null, sec: sec || null, displayTitle, page, year, normClean, normTitle };
      out.push(entry);
      indexKey(normClean, entry);
      if (normTitle !== normClean) indexKey(normTitle, entry);
    };
    const addPrintedRows = (book, rebbe, volume, entries, year = "") => {
      for (const [title, page] of entries) {
        add(book, rebbe, volume, title, title, page ? `עמ׳ ${page}` : "", year);
      }
    };

    for (const entry of samechVovContents) {
      const yrMatch = entry.match(/\((תרס"[זח])\)/);
      add(HEMSHECH_SAMECH_VOV, 'כ"ק אדמו"ר הרש"ב', entry, null, entry, "", yrMatch ? yrMatch[1] : 'תרס"ו');
    }
    for (const entry of ayenBeisContents) {
      const [head, tail] = entry.split(" · ");
      const yrMatch = (tail || entry).match(/(תער"[בג]|תרד"ע|העת"ר|עתר"ו)/);
      add(HEMSHECH_AYEN_BEIS, 'כ"ק אדמו"ר הרש"ב', entry, null, head || entry, "", yrMatch ? yrMatch[1] : 'תער"ב');
    }
    for (const entry of derechMitzvotechaContents) {
      add("דרך מצותיך", 'כ"ק אדמו"ר הצמח צדק', entry, null, entry, "", "");
    }
    for (const [vol, list] of Object.entries(torahOrContents)) {
      for (const entry of list) {
        const [head, page] = entry.split(" · ");
        add("תורה אור", 'כ"ק אדמו"ר הזקן', vol, entry, head || entry, page ? `דף ${page}` : "", "");
      }
    }
    for (const [vol, list] of Object.entries(likuteiTorahContents)) {
      for (const entry of list) {
        const parts = entry.split(" · ");
        const title = parts.length > 1 ? parts.slice(1).join(" · ") : entry;
        add("לקוטי תורה", 'כ"ק אדמו"ר הזקן', vol, entry, title);
      }
    }
    melukatEntries.forEach((entries, idx) => {
      const vol = melukatVolumes[idx];
      for (const [title] of entries) {
        add("ספר המאמרים מלוקט", 'כ"ק אדמו"ר', vol, title, title);
      }
    });
    for (const [vol, entries] of annualMaamarContents.entries()) {
      addPrintedRows("ספרי המאמרים וקונטרסים", "", vol, entries, vol.replace(/^(?:ספר המאמרים|המשך חג השבועות|המשך)\s+/, ""));
    }
    sichosContents.forEach((entries, idx) => {
      addPrintedRows("ליקוטי שיחות", 'כ"ק אדמו"ר', `חלק ${bookNumberLabel(idx + 1)}`, entries);
    });
    for (const [vol, secs] of hadranimContents.entries()) {
      if (secs.length) {
        for (const sec of secs) add("הדרנים", 'כ"ק אדמו"ר', vol, sec, sec, "", "");
      } else {
        add("הדרנים", 'כ"ק אדמו"ר', vol, null, vol, "", "");
      }
    }
    addPrintedRows("ספר השיחות", 'כ"ק אדמו"ר', 'ספר השיחות תשמ"ט', seferHasichos5749);
    for (const title of printedBookContents("רשימות", "רשימות")) {
      add("רשימות", 'כ"ק אדמו"ר', "רשימות", title, title);
    }
    addPrintedRows("ספר השיחות", 'כ"ק אדמו"ר', 'ספר השיחות תשנ"ב', seferHasichos5752);
    _printedSearchEntries = out;
    _printedSearchByNorm = byNorm;
    return out;
  }

  function numberedPrintedSearchEntries(query, items) {
    const match = numberedSearchReference(query);
    if (!match) return [];
    const [, bookQuery, , chapter, unit, number] = match;
    const unitNumber = chapter ? Number(chapter) : bookUnitNumber(number);
    if (!unitNumber || unitNumber > 999) return [];
    const label = `${unit || "פרק"} ${bookNumberLabel(unitNumber)}`;
    const output = new Map();
    for (const item of items) {
      if (item.cat !== "ספרים") continue;
      if (!searchBookMatches(item.b, bookQuery)) continue;
      for (const volume of catalogExactVolumes(item)) {
        const section = unit === "סעיף" && bookSections(item, volume).includes(label) ? label : null;
        if (volume !== label && !section) continue;
        const key = `${item.b}\0${item.r}\0${volume}\0${section || ""}`;
        if (!output.has(key)) output.set(key, {
          book: item.b, r: item.r, v: volume, sec: section, displayTitle: label, normTitle: query,
        });
      }
    }
    return [...output.values()];
  }

  function findExactPrintedMatches(qNorm, f, facetItems) {
    if (!qNorm || qNorm.length < 3) return [];
    const candidates = printedTitleMatches(qNorm);
    candidates.push(...numberedPrintedSearchEntries(qNorm, facetItems));
    if (!candidates.length) return [];
    const itemsByBook = new Map();
    for (let i = 0; i < facetItems.length; i++) {
      const it = facetItems[i];
      if (it.cat !== "ספרים") continue;
      let arr = itemsByBook.get(it.b);
      if (!arr) { arr = []; itemsByBook.set(it.b, arr); }
      arr.push(it);
      if (it.dups?.length) {
        for (let j = 0; j < it.dups.length; j++) {
          const db = it.dups[j].b;
          if (db && db !== it.b) {
            let dArr = itemsByBook.get(db);
            if (!dArr) { dArr = []; itemsByBook.set(db, dArr); }
            if (dArr[dArr.length - 1] !== it) dArr.push(it);
          }
        }
      }
    }
    const results = [];
    const seenKeys = new Set();
    for (const e of candidates) {
      if (f.toc && f.vol !== "all" && f.vol !== e.v) continue;
      if (f.toc && f.sec !== "all" && f.sec !== e.sec) continue;
      const bookPool = itemsByBook.get(e.book);
      if (!bookPool) continue;
      const byRebbe = new Map();
      for (let i = 0; i < bookPool.length; i++) {
        const it = bookPool[i];
        if ((e.r && it.r !== e.r) || !itemMatchesBook(it, e.book)) continue;
        if (e.v && !matchesCatalogBookUnit(it, e.v, "vol", true, e.book)) continue;
        if (e.sec && !bookSections(it, e.v, e.book).includes(e.sec)) continue;
        let rArr = byRebbe.get(it.r);
        if (!rArr) { rArr = []; byRebbe.set(it.r, rArr); }
        rArr.push(it);
      }
      for (const [rebbe, matched] of byRebbe) {
        const key = `${e.book}\0${rebbe}\0${e.v}\0${e.sec || ""}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        results.push({
          ...e,
          r: rebbe,
          lessonCount: countLogicalLessons(matched),
          recordingCount: matched.length,
        });
      }
    }
    const tanyaReference = qNorm.startsWith("תניא פרק#");
    const isLikuteiAmarim = match => match.book === "תניא — לקוטי אמרים";
    return results.sort((a, b) => Number(b.normTitle === qNorm) - Number(a.normTitle === qNorm)
      || (tanyaReference ? Number(isLikuteiAmarim(b)) - Number(isLikuteiAmarim(a)) : 0)
      || b.lessonCount - a.lessonCount || HE_COLLATOR.compare(a.book, b.book));
  }

  function renderDirectPrintedMatches() {
    if (!el.catalogDirectMatches) return;
    const matches = state.directPrintedMatches || [];
    if (!state.filters.q || !matches.length) {
      el.catalogDirectMatches.classList.add("hidden");
      el.catalogDirectMatches.innerHTML = "";
      return;
    }
    el.catalogDirectMatches.classList.remove("hidden");
    el.catalogDirectMatches.innerHTML = `
      <div class="direct-matches-head">
        <strong>ערכים מדויקים בספרים</strong>
        <span>מעבר ישיר למאמר או לשיחה בתוכן העניינים</span>
      </div>
      <div class="direct-matches-list${state.showAllDirect === state.filters.q ? " show-all" : ""}">
        ${matches.map((m, idx) => {
          const metaParts = [m.r, m.book, m.sec ? m.v : "", m.year && !(m.v || "").includes(m.year) ? m.year : "", m.page].filter(Boolean);
          const lessonLabel = m.lessonCount === 1 ? "1 שיעור" : `${m.lessonCount.toLocaleString("he-IL")} שיעורים`;
          const countLbl = m.recordingCount > m.lessonCount
            ? `${lessonLabel} (${m.recordingCount.toLocaleString("he-IL")} הקלטות)`
            : lessonLabel;
          return `
            <button type="button" class="direct-match-btn" data-direct-route="${idx}">
              <span class="direct-match-main">
                <span class="direct-match-title">${escHtml(m.displayTitle)}</span>
                <span class="direct-match-meta">${escHtml(metaParts.join(" · "))}</span>
              </span>
              <span class="direct-match-count">${escHtml(countLbl)} ←</span>
            </button>`;
        }).join("")}
      </div>
      ${matches.length > 3 && state.showAllDirect !== state.filters.q ? `<button type="button" class="btn-ghost btn-sm" data-direct-more>הצג את כל ${matches.length} הערכים ▾</button>` : ""}`;
  }

  function computeSearchItemMatch(it, entry, qNorm, terms, chapter) {
    const ownMaTitles = [it.ma, ...(it.mas || [])].filter(Boolean);
    const ownMaList = ownMaTitles.map(catalogSearchText);
    const titleNorm = entry.title;
    const secNorm = it.sec ? catalogSearchText(it.sec) : "";
    const volNorm = entry.volume;

    const cleanOwnMa = ownMaTitles.map((m) => catalogSearchText(cleanPrintedTitleForSearch(m)));
    const exactOwn = ownMaList.includes(qNorm) || cleanOwnMa.includes(qNorm) || titleNorm === qNorm
      || (!ownMaList.length && (secNorm === qNorm || volNorm === qNorm));
    const directOwn = exactOwn
      || titleNorm.includes(qNorm)
      || terms.every((term) => termMatchesText(titleNorm, term))
      || ownMaList.some((m) => m.includes(qNorm) || terms.every((term) => termMatchesText(m, term)))
      || (!ownMaList.length && ((secNorm && (secNorm.includes(qNorm) || terms.every((term) => termMatchesText(secNorm, term))))
        || (volNorm && (volNorm.includes(qNorm) || terms.every((term) => termMatchesText(volNorm, term))))))
      || !!(chapter && (entry.volume === chapter || entry.chapters.includes(chapter)));

    const tier = exactOwn ? 3 : (directOwn ? 2 : 1);
    let score = tier * 100;
    score += terms.filter((term) => termMatchesText(entry.book, term)).length * 2;
    if (titleNorm.includes(qNorm)) score += 12;
    if (ownMaList.some((m) => m === qNorm)) score += 20;
    else if (ownMaList.some((m) => m.includes(qNorm))) score += 10;
    if (entry.book.includes(qNorm)) score += 5;
    if (chapter && entry.chapters.includes(chapter)) score += 8;
    if (chapter && entry.volume === chapter) score += 16;
    if (ownMaList.length && !it.v?.includes(" - ")) score += 4;
    return { tier, score };
  }

  function applyCatalogFilters(resetPage = true, urlMode = "push") {
    const f = state.filters;
    const qNorm = catalogSearchText(f.q, true);
    const terms = buildQueryTerms(f.q);
    const chapter = terms.find(term => typeof term === "string" && term.startsWith("פרק#"));
    const relevance = new Map();
    const matchTiers = new Map();
    const facetItems = [];

    const out = [];
    for (let i = 0; i < ITEMS.length; i++) {
      const it = ITEMS[i];
      if (!f.showDuplicates && it.dupOf) continue;
      if (!matchesLang(it, f.lang)) continue;
      if (f.format !== "all" && !(it.f || []).includes(f.format)) continue;
      if (f.cat !== "all" && it.cat !== f.cat) continue;
      if (f.rebbe !== "all" && it.r !== f.rebbe) continue;
      if (f.book !== "all" && !itemMatchesBook(it, f.book)) continue;
      if (f.vol !== "all" && !matchesCatalogBookUnit(it, f.vol, "vol", f.toc, f.book)) continue;
      if (f.sec !== "all" && !matchesCatalogBookUnit(it, f.sec, "sec", f.toc, f.book)) continue;
      if (f.yearMode === "decades" && f.decade !== "all" && (f.decade === "__unknown__" ? (it.decs || []).length > 0 : !(it.decs || []).includes(f.decade))) continue;
      if (f.yearMode === "years" && f.year !== "all" && (f.year === "__unknown__" ? (it.y || []).length > 0 : !(it.y || []).includes(f.year))) continue;
      if (f.shiurYear !== "all" && (f.shiurYear === "__unknown__" ? !!it.sy : it.sy !== f.shiurYear)) continue;
      if (f.loc !== "all" && (f.loc === "__unknown__" ? !!it.loc : it.loc !== f.loc)) continue;
      if (f.parsha !== "all" && (f.parsha === "__unknown__" ? !!it.p : it.p !== f.parsha)) continue;
      if (f.source !== "all" && it.src !== f.source) continue;
      if (terms.length) {
        facetItems.push(it);
        const entry = SEARCH_INDEX[i];
        if (!matchesCatalog(entry, terms)) continue;
        const info = computeSearchItemMatch(it, entry, qNorm, terms, chapter);
        matchTiers.set(it, info.tier);
        if (f.sort === "default") relevance.set(it, info.score);
      }
      out.push(it);
    }

    // Inside multi-maamar series matching by broad metadata, drop non-matching siblings
    // (e.g., "החודש הזה - 1, 2, 3" when the group has direct "כי עמך מקור חיים" tracks).
    let filteredOut = out;
    if (terms.length) {
      const gidsWithDirect = new Set();
      for (const it of out) {
        if ((matchTiers.get(it) || 1) >= 2) gidsWithDirect.add(it.gid || it.id);
      }
      if (gidsWithDirect.size) {
        filteredOut = out.filter((it) => {
          const gid = it.gid || it.id;
          return !gidsWithDirect.has(gid) || (matchTiers.get(it) || 1) >= 2;
        });
      }
    }

    if (f.sort === "year_asc") filteredOut.sort((a, b) => ((a.yn || a.syn || 99999) - (b.yn || b.syn || 99999)) || ((a.ord || 0) - (b.ord || 0)));
    else if (f.sort === "year_desc") filteredOut.sort((a, b) => ((b.yn || b.syn || 0) - (a.yn || a.syn || 0)) || ((a.ord || 0) - (b.ord || 0)));
    else if (f.sort === "title_asc") filteredOut.sort((a, b) => HE_COLLATOR.compare(a.t, b.t));
    else if (f.sort === "dur_desc") filteredOut.sort((a, b) => (b.d || 0) - (a.d || 0));
    else if (relevance.size) {
      filteredOut.sort((a, b) =>
        (matchTiers.get(b) || 0) - (matchTiers.get(a) || 0)
        || (relevance.get(b) || 0) - (relevance.get(a) || 0)
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      );
    }

    state.filtered = filteredOut;
    state.directPrintedMatches = qNorm ? findExactPrintedMatches(qNorm, f, facetItems) : [];
    const scope = f.toc ? `catalog-toc\0${f.book}\0${f.vol}\0${f.sec}` : "";
    const groups = buildTracksSeriesGroups(filteredOut, scope);
    if (terms.length && f.sort === "default") {
      const rankMap = new Map();
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        let bestTier = 0;
        let bestScore = 0;
        for (let j = 0; j < g.tracks.length; j++) {
          const it = g.tracks[j];
          const t = matchTiers.get(it) || 0;
          const sc = relevance.get(it) || 0;
          if (t > bestTier) bestTier = t;
          if (sc > bestScore) bestScore = sc;
        }
        rankMap.set(g, [bestTier, bestScore]);
      }
      groups.sort((a, b) => {
        const ra = rankMap.get(a);
        const rb = rankMap.get(b);
        return rb[0] - ra[0] || rb[1] - ra[1] || b.tracks.length - a.tracks.length;
      });
    }
    state.groupedSeries = groups;
    if (resetPage) state.page = 1;
    if (state.view === "catalog") {
      renderCatalog(terms);
      if (urlMode !== "none" && urlMode !== true) syncUrlState(urlMode === "push");
    }
  }

  let catalogRangeAnalysis;
  let analyzedItemCount = -1;
  let catalogExactVolCache = new WeakMap();
  function catalogExactVolumes(item, forBook = item.b) {
    if (analyzedItemCount !== ITEMS.length) {
      catalogRangeAnalysis = buildRangeSeriesAnalysis(ITEMS, true);
      catalogExactVolCache = new WeakMap();
      analyzedItemCount = ITEMS.length;
    }
    const isDefaultBook = !forBook || forBook === item.b;
    if (isDefaultBook) {
      const cached = catalogExactVolCache.get(item);
      if (cached) return cached;
      const result = classifyBookVolumeUnits(item, catalogRangeAnalysis, item.b).exact;
      catalogExactVolCache.set(item, result);
      return result;
    }
    return classifyBookVolumeUnits(item, catalogRangeAnalysis, forBook).exact;
  }

  function matchesCatalogBookUnit(item, label, key, toc, forBook = "all") {
    const activeBook = forBook && forBook !== "all" ? forBook : item.b;
    if (!toc) {
      if (forBook && forBook !== "all" && forBook !== item.b) {
        return !!item.dups?.some(d => d.b === forBook && (key === "vol" ? d.v === label : d.sec === label));
      }
      return item[key === "vol" ? "v" : "sec"] === label;
    }
    if (key === "vol") return catalogExactVolumes(item, activeBook).includes(label);
    const volumes = activeBook === "ספר המאמרים מלוקט" || activeBook !== item.b
      ? bookVolumes(item, activeBook) : [item.v];
    return volumes.some(volume => bookSections(item, volume, activeBook).includes(printedSection(activeBook, label, volume)));
  }

  function renderSidebarFacets(precomputedTerms = null) {
    const f = state.filters;
    const terms = precomputedTerms || buildQueryTerms(f.q);
    const hasTerms = terms.length > 0;
    const checkLang = f.lang !== "all";
    const checkFmt = f.format !== "all";
    const checkCat = f.cat !== "all";
    const checkRebbe = f.rebbe !== "all";
    const checkBook = f.book !== "all";
    const checkVol = f.vol !== "all";
    const checkSec = f.sec !== "all";
    const isDecades = f.yearMode === "decades";
    const yearVal = isDecades ? f.decade : f.year;
    const checkYear = yearVal !== "all";
    const checkSy = f.shiurYear !== "all";
    const checkLoc = f.loc !== "all";
    const checkParsha = f.parsha !== "all";
    const checkSrc = f.source !== "all";
    const showVol = f.book !== "all";
    const showSec = f.book !== "all" && f.vol !== "all";
    const showDups = f.showDuplicates;

    const B_LANG = 1 << 0;
    const B_FMT = 1 << 1;
    const B_CAT = 1 << 2;
    const B_REBBE = 1 << 3;
    const B_BOOK = 1 << 4;
    const B_VOL = 1 << 5;
    const B_SEC = 1 << 6;
    const B_YEAR = 1 << 7;
    const B_SY = 1 << 8;
    const B_LOC = 1 << 9;
    const B_PARSHA = 1 << 10;
    const B_SRC = 1 << 11;

    let lPoolLen = 0, lYi = 0, lHe = 0, lUnk = 0;
    let fPoolLen = 0, fAudio = 0, fVideo = 0;
    let cPoolLen = 0;
    const cCnt = new Map();
    let rPoolLen = 0;
    const rCnt = new Map();
    let bPoolLen = 0;
    const bCnt = new Map();
    let vPoolLen = 0;
    const vCnt = new Map();
    let sPoolLen = 0;
    const sCnt = new Map();
    let yPoolLen = 0, yUnk = 0;
    const yCnt = new Map();
    let syPoolLen = 0, syUnk = 0;
    const syCnt = new Map();
    let locPoolLen = 0, locUnk = 0;
    const locCnt = new Map();
    let pPoolLen = 0, pUnk = 0;
    const pCnt = new Map();
    let srcPoolLen = 0;
    const srcCnt = new Map();

    const addUniqueLabels = (counts, labels) => {
      const len = labels.length;
      if (len === 0) return;
      if (len === 1) {
        const lbl = labels[0];
        if (lbl) counts.set(lbl, (counts.get(lbl) || 0) + 1);
        return;
      }
      const seen = new Set(labels);
      seen.forEach((lbl) => {
        if (lbl) counts.set(lbl, (counts.get(lbl) || 0) + 1);
      });
    };

    for (let i = 0; i < ITEMS.length; i++) {
      const it = ITEMS[i];
      if (!showDups && it.dupOf) continue;
      let failMask = 0;
      if (checkLang && !matchesLang(it, f.lang)) failMask |= B_LANG;
      if (checkFmt && !(it.f || []).includes(f.format)) failMask |= B_FMT;
      if (failMask & (failMask - 1)) continue;
      if (checkCat && it.cat !== f.cat) { failMask |= B_CAT; if (failMask & (failMask - 1)) continue; }
      if (checkRebbe && it.r !== f.rebbe) { failMask |= B_REBBE; if (failMask & (failMask - 1)) continue; }
      if (checkYear && (yearVal === "__unknown__" ? ((isDecades ? it.decs : it.y) || []).length > 0 : !((isDecades ? it.decs : it.y) || []).includes(yearVal))) { failMask |= B_YEAR; if (failMask & (failMask - 1)) continue; }
      if (checkSy && (f.shiurYear === "__unknown__" ? !!it.sy : it.sy !== f.shiurYear)) { failMask |= B_SY; if (failMask & (failMask - 1)) continue; }
      if (checkLoc && (f.loc === "__unknown__" ? !!it.loc : it.loc !== f.loc)) { failMask |= B_LOC; if (failMask & (failMask - 1)) continue; }
      if (checkParsha && (f.parsha === "__unknown__" ? !!it.p : it.p !== f.parsha)) { failMask |= B_PARSHA; if (failMask & (failMask - 1)) continue; }
      if (checkSrc && it.src !== f.source) { failMask |= B_SRC; if (failMask & (failMask - 1)) continue; }
      if (checkBook && !itemMatchesBook(it, f.book)) { failMask |= B_BOOK; if (failMask & (failMask - 1)) continue; }
      if (checkVol && !matchesCatalogBookUnit(it, f.vol, "vol", f.toc, f.book)) { failMask |= B_VOL; if (failMask & (failMask - 1)) continue; }
      if (checkSec && !matchesCatalogBookUnit(it, f.sec, "sec", f.toc, f.book)) { failMask |= B_SEC; if (failMask & (failMask - 1)) continue; }
      if (hasTerms && !matchesCatalog(SEARCH_INDEX[i], terms)) continue;

      const allPass = failMask === 0;
      if (allPass || failMask === B_LANG) {
        lPoolLen++;
        const ls = it.l;
        if (ls && ls.length) {
          if (ls.includes("yi")) lYi++;
          if (ls.includes("he")) lHe++;
        } else {
          lUnk++;
        }
      }
      if (allPass || failMask === B_FMT) {
        fPoolLen++;
        const fs = it.f;
        if (fs) {
          if (fs.includes("audio")) fAudio++;
          if (fs.includes("video")) fVideo++;
        }
      }
      if (allPass || failMask === B_CAT) {
        cPoolLen++;
        cCnt.set(it.cat, (cCnt.get(it.cat) || 0) + 1);
      }
      if (allPass || failMask === B_REBBE) {
        rPoolLen++;
        rCnt.set(it.r, (rCnt.get(it.r) || 0) + 1);
      }
      if (allPass || failMask === B_BOOK) {
        bPoolLen++;
        bCnt.set(it.b, (bCnt.get(it.b) || 0) + 1);
      }
      if (showVol && (allPass || failMask === B_VOL)) {
        vPoolLen++;
        addUniqueLabels(vCnt, f.toc ? catalogExactVolumes(it) : [it.v]);
      }
      if (showSec && (allPass || failMask === B_SEC)) {
        sPoolLen++;
        addUniqueLabels(sCnt, f.toc ? bookSections(it, f.vol) : [it.sec]);
      }
      if (allPass || failMask === B_YEAR) {
        yPoolLen++;
        const ys = isDecades ? it.decs : it.y;
        if (ys && ys.length) {
          for (let j = 0; j < ys.length; j++) yCnt.set(ys[j], (yCnt.get(ys[j]) || 0) + 1);
        } else {
          yUnk++;
        }
      }
      if (allPass || failMask === B_SY) {
        syPoolLen++;
        if (it.sy) syCnt.set(it.sy, (syCnt.get(it.sy) || 0) + 1);
        else syUnk++;
      }
      if (allPass || failMask === B_LOC) {
        locPoolLen++;
        if (it.loc) locCnt.set(it.loc, (locCnt.get(it.loc) || 0) + 1);
        else locUnk++;
      }
      if (allPass || failMask === B_PARSHA) {
        pPoolLen++;
        if (it.p) pCnt.set(it.p, (pCnt.get(it.p) || 0) + 1);
        else pUnk++;
      }
      if (allPass || failMask === B_SRC) {
        srcPoolLen++;
        srcCnt.set(it.src, (srcCnt.get(it.src) || 0) + 1);
      }
    }

    const optBtn = (filterName, val, label, count, curVal) => `
      <button type="button" class="filter-opt-btn ${curVal === val ? "active" : ""}" aria-pressed="${curVal === val}" data-filter="${filterName}" data-val="${escHtml(val)}">
        <span>${escHtml(label)}</span>
        <span class="opt-count">${count.toLocaleString("he-IL")}</span>
      </button>`;

    el.filterLangList.innerHTML =
      optBtn("lang", "all", "כל השפות", lPoolLen, f.lang) +
      optBtn("lang", "yi", LANG_META.yi.label, lYi, f.lang) +
      optBtn("lang", "he", LANG_META.he.label, lHe, f.lang) +
      (lUnk ? optBtn("lang", "__unknown__", "לא ידוע", lUnk, f.lang) : "");

    el.filterFormatList.innerHTML =
      optBtn("format", "all", "הכל", fPoolLen, f.format) +
      optBtn("format", "audio", FMT_META.audio.label, fAudio, f.format) +
      optBtn("format", "video", FMT_META.video.label, fVideo, f.format);

    el.filterCatList.innerHTML =
      optBtn("cat", "all", "כל המדורים", cPoolLen, f.cat) +
      CAT_ORDER.map((c) => {
        const cnt = cCnt.get(c) || 0;
        return cnt ? optBtn("cat", c, c, cnt, f.cat) : "";
      }).join("");

    const showRebbe = f.cat === "all" || f.cat === "ספרים";
    el.filterRebbeGroup.classList.toggle("hidden", !showRebbe);
    el.filterRebbeList.innerHTML =
      optBtn("rebbe", "all", "כל רבותינו נשיאינו", rPoolLen, f.rebbe) +
      REBBE_ORDER.map((rb) => {
        const cnt = rCnt.get(rb) || 0;
        return cnt ? optBtn("rebbe", rb, rb, cnt, f.rebbe) : "";
      }).join("");

    const bKeys = sortValuesClean([...bCnt.keys()]);
    el.filterBookList.innerHTML =
      optBtn("book", "all", "כל הספרים", bPoolLen, f.book) +
      bKeys.map((bk) => optBtn("book", bk, bk, bCnt.get(bk), f.book)).join("");

    if (showVol) {
      const vKeys = sortValuesClean([...vCnt.keys()]);
      el.filterVolGroup.classList.toggle("hidden", vKeys.length < 2);
      el.filterVolTitle.textContent = (BOOK_INFO[f.book]?.[0]) || "חלק / פרק";
      el.filterVolList.innerHTML =
        optBtn("vol", "all", "הכל", vPoolLen, f.vol) +
        vKeys.map((vk) => optBtn("vol", vk, vk, vCnt.get(vk), f.vol)).join("");
    } else {
      el.filterVolGroup.classList.add("hidden");
      el.filterSecGroup.classList.add("hidden");
    }

    if (showSec) {
      const sKeys = sortValuesClean([...sCnt.keys()]);
      el.filterSecGroup.classList.toggle("hidden", sKeys.length < 2);
      el.filterSecTitle.textContent = (BOOK_INFO[f.book]?.[1]) || "שיחה / מאמר";
      el.filterSecList.innerHTML =
        optBtn("sec", "all", "הכל", sPoolLen, f.sec) +
        sKeys.map((sk) => optBtn("sec", sk, sk, sCnt.get(sk), f.sec)).join("");
    } else {
      el.filterSecGroup.classList.add("hidden");
    }

    const yKeys = sortValuesClean([...yCnt.keys()]);
    const yFilterName = isDecades ? "decade" : "year";
    el.filterYearList.innerHTML =
      optBtn(yFilterName, "all", "כל השנים", yPoolLen, yearVal) +
      yKeys.map((yk) => optBtn(yFilterName, yk, yk, yCnt.get(yk), yearVal)).join("") +
      (yUnk ? optBtn(yFilterName, "__unknown__", "לא ידוע", yUnk, yearVal) : "");

    const syKeys = sortValuesClean([...syCnt.keys()]);
    if (el.filterShiurYearList) {
      el.filterShiurYearList.innerHTML =
        optBtn("shiurYear", "all", "כל השנים", syPoolLen, f.shiurYear) +
        syKeys.map((sk) => optBtn("shiurYear", sk, sk, syCnt.get(sk), f.shiurYear)).join("") +
        (syUnk ? optBtn("shiurYear", "__unknown__", "לא ידוע", syUnk, f.shiurYear) : "");
    }

    if (el.filterLocList) {
      el.filterLocList.innerHTML =
        optBtn("loc", "all", "כל המקומות והציבורים", locPoolLen, f.loc) +
        [...locCnt.entries()].sort((a, b) => b[1] - a[1]).map(([lk, cnt]) => optBtn("loc", lk, lk, cnt, f.loc)).join("") +
        (locUnk ? optBtn("loc", "__unknown__", "לא ידוע", locUnk, f.loc) : "");
    }

    const pKeys = sortValuesClean([...pCnt.keys()]);
    el.filterParshaList.innerHTML =
      optBtn("parsha", "all", "כל הפרשיות והמועדים", pPoolLen, f.parsha) +
      pKeys.map((pk) => optBtn("parsha", pk, pk, pCnt.get(pk), f.parsha)).join("") +
      (pUnk ? optBtn("parsha", "__unknown__", "לא ידוע", pUnk, f.parsha) : "");

    el.filterSourceList.innerHTML =
      optBtn("source", "all", "כל המקורות", srcPoolLen, f.source) +
      [...srcCnt.entries()].sort((a, b) => b[1] - a[1]).map(([k, cnt]) => optBtn("source", k, SOURCES[k]?.name || k, cnt, f.source)).join("");
  }

  function renderActiveChips() {
    const f = state.filters;
    const chips = [];
    if (f.q) chips.push(["q", `חיפוש: "${f.q}"`]);
    if (f.lang !== "all") chips.push(["lang", `שפה: ${f.lang === "__unknown__" ? "לא ידוע" : (LANG_META[f.lang]?.label || f.lang)}`]);
    if (f.format !== "all") chips.push(["format", `מדיה: ${FMT_META[f.format]?.label || f.format}`]);
    if (f.cat !== "all") chips.push(["cat", `מדור: ${f.cat}`]);
    if (f.rebbe !== "all") chips.push(["rebbe", `אדמו"ר: ${f.rebbe}`]);
    if (f.book !== "all") chips.push(["book", `ספר: ${f.book}`]);
    if (f.vol !== "all") chips.push(["vol", f.toc ? f.vol : `חלק: ${f.vol}`]);
    if (f.sec !== "all") chips.push(["sec", f.toc ? f.sec : `מאמר: ${f.sec}`]);
    if (f.yearMode === "decades" && f.decade !== "all") chips.push(["decade", `שנת תוכן (תקופה): ${f.decade === "__unknown__" ? "לא ידוע" : f.decade}`]);
    if (f.yearMode === "years" && f.year !== "all") chips.push(["year", `שנת תוכן: ${f.year === "__unknown__" ? "לא ידוע" : f.year}`]);
    if (f.shiurYear !== "all") chips.push(["shiurYear", `שנת שיעור: ${f.shiurYear === "__unknown__" ? "לא ידוע" : f.shiurYear}`]);
    if (f.loc !== "all") chips.push(["loc", `ציבור/מקום: ${f.loc === "__unknown__" ? "לא ידוע" : f.loc}`]);
    if (f.parsha !== "all") chips.push(["parsha", `פרשה/מועד: ${f.parsha === "__unknown__" ? "לא ידוע" : f.parsha}`]);
    if (f.source !== "all") chips.push(["source", `מקור: ${SOURCES[f.source]?.name || f.source}`]);
    if (f.showDuplicates) chips.push(["showDuplicates", "🔁 כולל כפילויות זהות"]);

    if (!chips.length) {
      el.activeChipsBar.classList.add("hidden");
      el.activeChipsBar.innerHTML = "";
      return;
    }
    el.activeChipsBar.classList.remove("hidden");
    el.activeChipsBar.classList.toggle("only-query", chips.length === 1 && !!f.q);
    el.activeChipsBar.innerHTML = chips.map(([k, lbl]) => `
      <span class="active-chip${k === "q" ? " is-query" : ""}">${escHtml(lbl)} <button type="button" data-clear-chip="${k}" title="הסר">&times;</button></span>
    `).join("") + `<button type="button" class="text-link-btn" id="chipsClearAll">נקה הכל</button>`;
  }

  function renderCatalog(precomputedTerms = null) {
    renderSidebarFacets(precomputedTerms);
    renderActiveChips();

    renderCatalogLoadStatus();

    const listSource = state.catalogMode === "series" ? state.groupedSeries : state.filtered;
    const totalItems = state.filtered.length;
    const totalGroups = state.groupedSeries.length;
    const pageCount = Math.max(1, Math.ceil(listSource.length / state.pageSize));
    if (state.page > pageCount) state.page = pageCount;

    const start = (state.page - 1) * state.pageSize;
    const slice = listSource.slice(start, start + state.pageSize);

    renderDirectPrintedMatches();

    if (totalItems === 0) {
      const directCount = state.directPrintedMatches?.length || 0;
      const directSummary = directCount ? `${directCount.toLocaleString("he-IL")} ערכים בספרים`
        : allDataChunksLoaded() ? "0 תוצאות" : (catalogLoadFailed || isFocusedSearch()) ? "אין תוצאות בחלק שנטען" : "טוען תוצאות חיפוש...";
      el.resultsSummary.textContent = directSummary;
      el.mobileResultsCount.textContent = directSummary;
      if (el.mobileDrawerDoneBtn) el.mobileDrawerDoneBtn.textContent = directCount ? `הצג ${directSummary}` : "אין תוצאות — חזרה ✕";
      el.resultsList.innerHTML = "";
      el.emptyState.classList.toggle("hidden", directCount > 0 || !allDataChunksLoaded());
      el.paginationBar.innerHTML = "";
      return;
    }

    el.emptyState.classList.add("hidden");
    const totalLessons = countLogicalLessons(state.filtered);
    const lessonsSummaryNote = totalItems > totalLessons
      ? ` (${totalLessons.toLocaleString("he-IL")} שיעורים, ${totalItems.toLocaleString("he-IL")} הקלטות)`
      : ` (${totalLessons.toLocaleString("he-IL")} שיעורים סה"כ)`;
    const summaryText = state.catalogMode === "series"
      ? `מציג ${start + 1}–${start + slice.length} מתוך ${totalGroups.toLocaleString("he-IL")} סדרות ופריטים${lessonsSummaryNote}`
      : `מציג ${start + 1}–${start + slice.length} מתוך ${totalItems.toLocaleString("he-IL")} הקלטות (${totalLessons.toLocaleString("he-IL")} שיעורים)`;
    el.resultsSummary.textContent = summaryText;
    el.mobileResultsCount.textContent = totalItems > totalLessons
      ? `${totalLessons.toLocaleString("he-IL")} שיעורים (${totalItems.toLocaleString("he-IL")} הקלטות)`
      : `${totalLessons.toLocaleString("he-IL")} שיעורים`;
    if (el.mobileDrawerDoneBtn) {
      el.mobileDrawerDoneBtn.textContent = `הצג ${totalLessons.toLocaleString("he-IL")} שיעורים ✓`;
    }

    if (state.catalogMode === "series") {
      el.resultsList.className = "results-flow";
      renderSeriesList(el.resultsList, slice);
    } else {
      el.resultsList.className = "results-flat-grid";
      renderFlatCards(el.resultsList, slice);
    }

    // Pagination
    if (pageCount <= 1) { el.paginationBar.innerHTML = ""; return; }
    let html = `<button type="button" class="page-btn" data-page="${state.page - 1}" ${state.page === 1 ? "disabled" : ""}>הקודם</button>`;
    const pages = new Set([1, pageCount]);
    for (let p = Math.max(1, state.page - 2); p <= Math.min(pageCount, state.page + 2); p++) pages.add(p);
    let prev = 0;
    [...pages].sort((a, b) => a - b).forEach((p) => {
      if (prev && p - prev > 1) html += `<span style="padding:0 4px;color:var(--text-light)">...</span>`;
      const isCur = p === state.page;
      html += `<button type="button" class="page-btn ${isCur ? "active" : ""}" ${isCur ? 'aria-current="page"' : ""} data-page="${p}">${p}</button>`;
      prev = p;
    });
    html += `<button type="button" class="page-btn" data-page="${state.page + 1}" ${state.page === pageCount ? "disabled" : ""}>הבא</button>`;
    el.paginationBar.innerHTML = html;
  }

  // =========================================================================
  // VIEW 3 & 4: PDF Seforim & Saved
  // =========================================================================
  let _pdfLoadStarted = false;
  function renderSeforimPdfView() {
    if (!el.seforimPdfGrid) return;
    if (CHUNKS_META["_pdf_all"] && !_loadedChunks.has("_pdf_all")) {
      el.seforimPdfGrid.innerHTML = `<div class="chunk-loading-box"><div class="loading-spinner"></div><div><strong>טוען ספרים וכתבי יד...</strong></div></div>`;
      if (!_pdfLoadStarted) {
        _pdfLoadStarted = true;
        ensureSeforimPdfChunk().then(() => {
          _pdfLoadStarted = false;
          if (state.view === "seforim") renderSeforimPdfView();
        }).catch(() => { _pdfLoadStarted = false; });
      }
      return;
    }
    const terms = buildQueryTerms($("pdfSearchInput").value);
    const pdfs = ITEMS.filter((it, idx) => !it.dupOf && (it.f || []).includes("pdf") && (state.pdfLang === "all" || (it.pl || []).includes(state.pdfLang) || (it.l || []).includes(state.pdfLang)) && matchesCatalog(SEARCH_INDEX[idx], terms));
    renderFlatCards(el.seforimPdfGrid, pdfs);
  }

  const _retiredIds = new Set();
  function renderSavedView() {
    el.navSavedCount.textContent = state.bookmarks.size.toLocaleString("he-IL");
    el.clearHistoryBtn.hidden = state.history.length === 0;
    const neededIds = [...new Set([...state.bookmarks, ...state.history])].filter((id) => id && !ITEMS_BY_ID.has(id) && !_retiredIds.has(id));
    if (neededIds.length && ALL_DATA_CHUNKS.length) {
      el.bookmarksList.innerHTML = `<div class="chunk-loading-box"><div class="loading-spinner"></div><div><strong>טוען פריטים שמורים...</strong></div></div>`;
      ensureItemsByIds(neededIds).then(() => {
        // Recordings that left the catalog can never load: remember them so this view does not retry forever
        neededIds.forEach((id) => { if (!ITEMS_BY_ID.has(id)) _retiredIds.add(id); });
        if (state.view === "saved") renderSavedView();
      }).catch(() => {
        if (state.view !== "saved") return;
        el.bookmarksList.innerHTML = '<div class="empty-state"><h3>לא הצלחנו לטעון את השיעורים השמורים</h3><p>השמורים שלכם לא נמחקו. בדקו את החיבור לאינטרנט ונסו שוב.</p><button type="button" class="btn-primary" id="savedRetryBtn">נסה שוב</button></div>';
        $("savedRetryBtn").addEventListener("click", renderSavedView);
      });
      return;
    }
    const bmItems = [...state.bookmarks].map((id) => ITEMS_BY_ID.get(id)).filter(Boolean);
    renderFlatCards(el.bookmarksList, bmItems);
    const histItems = state.history.map((id) => ITEMS_BY_ID.get(id)).filter(Boolean);
    renderFlatCards(el.historyList, histItems);
    const retiredCount = [...state.bookmarks].filter((id) => _retiredIds.has(id)).length;
    if (bmItems.length && retiredCount) el.bookmarksList.insertAdjacentHTML("beforeend", `<p class="saved-retired-note">${retiredCount === 1 ? "שיעור שמור אחד אינו זמין עוד באוצר" : `${retiredCount} שיעורים שמורים אינם זמינים עוד באוצר`}</p>`);
    if (!bmItems.length) el.bookmarksList.innerHTML = '<div class="empty-state"><h3>עדיין לא נשמרו שיעורים</h3><p>בחרו בכוכב שליד שיעור כדי לחזור אליו כאן.</p></div>';
    if (!histItems.length) el.historyList.innerHTML = '<div class="empty-state"><h3>טרם נפתחו שיעורים</h3><p>לאחר פתיחת שיעור הוא יופיע כאן להמשך הלימוד.</p></div>';
  }

  function resumePosition(id) {
    const progress = state.progress[id];
    return progress?.t >= 5 && (!progress.d || progress.t < progress.d - 10) ? progress.t : 0;
  }

  function renderResumeBanner() {
    if (!state.history.length) { el.resumeBanner.classList.add("hidden"); return; }
    const session = loadJSON(LS_KEYS.listeningSession, null);
    const lastId = (resumePosition(session?.id) && session.id)
      || state.history.find(id => resumePosition(id)) || state.history[0];
    if (!ITEMS_BY_ID.has(lastId)) {
      if (ALL_DATA_CHUNKS.length) {
        ensureItemsByIds([lastId]).then(() => {
          if (ITEMS_BY_ID.has(lastId)) renderResumeBanner();
        }).catch(() => {});
      }
      return;
    }
    const last = ITEMS_BY_ID.get(lastId);
    const canAudioLast = !!getPlayableAudioUrl(last);
    const time = canAudioLast ? resumePosition(last.id) : 0;
    el.resumeBanner.classList.remove("hidden");
    el.resumeBanner.innerHTML = `
      <div>
        <span>${escHtml(formatCatalogHeadline(last))}</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" class="btn-primary btn-sm" id="resumePlayBtn">${time ? `המשך מ־${formatTime(time)}` : "פתח שוב"}</button>
        <button type="button" class="btn-ghost btn-sm" id="dismissResumeBtn">סגור</button>
      </div>`;
    $("resumePlayBtn")?.addEventListener("click", async () => {
      if (!canAudioLast) {
        openMediaModal(last, last.dr ? "drive" : last.vi ? "video" : "pdf");
        return;
      }
      if (session?.id === lastId && Array.isArray(session.trackIds)) {
        try { await ensureItemsByIds(session.trackIds); } catch {}
        const tracks = session.trackIds.map(id => ITEMS_BY_ID.get(id)).filter(track => !!getPlayableAudioUrl(track));
        const index = tracks.findIndex(track => track.id === lastId);
        if (index >= 0) {
          startAudioQueue(tracks, index, session.seriesLabel || last.ser);
          return;
        }
      }
      startSeriesPlayback(last.gid, last.id);
    });
    $("dismissResumeBtn")?.addEventListener("click", () => el.resumeBanner.classList.add("hidden"));
  }

  // =========================================================================
  // Audio Player & Series Queue
  // =========================================================================
  function pushHistory(id) {
    state.history = [id, ...state.history.filter((x) => x !== id)].slice(0, 40);
    saveJSON(LS_KEYS.history, state.history);
    renderResumeBanner();
    if (state.view === "saved") renderSavedView();
  }

  function startSeriesPlayback(gid, startTrackId = null, opts = {}) {
    const rawTracks = GROUPS_MAP.get(gid) || [];
    const target = (startTrackId && ITEMS_BY_ID.get(startTrackId)) || rawTracks[0];
    const audioTracks = rawTracks.filter((t) => !!getValidatedAudioUrl(t, { ignoreFailed: true }) && (!t.dupOf || t.id === startTrackId));
    if (!audioTracks.length || (startTrackId && !audioTracks.some(track => track.id === startTrackId))) {
      if (target && target.au && !target.dr && !target.vi && !target.pd) {
        startAudioQueue([target], 0, target.ser || target.sec || target.b || "", opts);
        return;
      }
      // Fallback: WMA / Video / PDF modal
      if (target) openMediaModal(target, target.dr ? "drive" : (target.vi ? "video" : "pdf"), gid, opts);
      return;
    }
    let idx = startTrackId ? audioTracks.findIndex((t) => t.id === startTrackId) : 0;
    if (idx < 0) idx = 0;
    const serLabel = audioTracks[0].ser || audioTracks[0].sec || audioTracks[0].b;
    startAudioQueue(audioTracks, idx, serLabel, opts);
  }

  let listeningContextSaved = false;
  let historyRecordedForTrack = false;
  let _audioStallTimer = null;
  let _seekDragging = false;
  let playbackRequest = 0;

  const PLAYER_ICONS = {
    "▶": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.9-6.8a.8.8 0 0 0 0-1.4L9.2 4.5a.8.8 0 0 0-1.2.7Z"/></svg>',
    "⏸": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>',
    "⏳": '<span class="player-spinner" aria-hidden="true"></span>',
  };

  function setPlayButton(symbol) {
    el.playerPlayPauseBtn.innerHTML = PLAYER_ICONS[symbol];
    const label = symbol === "⏸" ? "השהיה" : symbol === "⏳" ? "טוען" : "ניגון";
    el.playerPlayPauseBtn.setAttribute("aria-label", label);
    el.playerPlayPauseBtn.title = label;
  }

  function clearAudioStallTimer() {
    if (_audioStallTimer) {
      clearTimeout(_audioStallTimer);
      _audioStallTimer = null;
    }
  }

  function startAudioQueue(tracks, idx, seriesLabel = "", opts = {}) {
    if (!tracks.length || !tracks[idx]) return;
    persistCurrentAudioProgress(true);
    const request = ++playbackRequest;
    clearAudioStallTimer();
    listeningContextSaved = false;
    historyRecordedForTrack = false;
    state.queue = tracks;
    state.queueIndex = idx;
    state.queueSeriesName = seriesLabel;
    const it = tracks[idx];
    state.currentTrackId = it.id;
    state.urlShiurId = it.id;
    if (!opts.fromUrl) syncUrlState(!opts.replaceUrl);

    el.audioPlayerBar.classList.remove("hidden");
    document.body.classList.add("has-player");
    el.playerErrorBanner?.classList.add("hidden");
    el.playerSeferBadge.textContent = it.b || it.cat;
    const playerHeadTitle = formatCatalogHeadline(it);
    el.playerTitle.textContent = (it.dupOf || it._isDup ? "[כפילות] " : "") + playerHeadTitle;
    const qPos = describeQueuePosition(tracks, idx);
    const shownSeries = String(seriesLabel || "").replace(/^Google Drive\s*:?\s*/i, "").replace(/\s*\(R2\)/g, "");
    const singleSeriesNote = tracks.length <= 1 ? formatSeriesOriginNoteText(getSeriesOriginNote(it, 1)) : "";
    const qNote = tracks.length > 1
      ? ` • שיעור ${qPos.lessonNum} מתוך ${qPos.totalLessons}${qPos.sideHeb ? ` · ${qPos.sideHeb}` : ""}${shownSeries ? ` (${shownSeries})` : ""}`
      : [qPos.sideHeb, singleSeriesNote].filter(Boolean).map((s) => ` • ${s}`).join("");
    el.playerSub.textContent = (it.dupOf || it._isDup ? "כפילות • " : "") + (SOURCES[it.src]?.name || it.src) + qNote;
    if (el.playerNextBtn) {
      el.playerNextBtn.classList.toggle("to-side-b", qPos.nextIsSideB);
      el.playerNextBtn.title = qPos.nextIsSideB ? "המשך לצד ב׳ של שיעור זה" : "השיעור הבא בסדרה";
      el.playerNextBtn.setAttribute("aria-label", qPos.nextIsSideB ? "המשך לצד ב׳" : "השיעור הבא בסדרה");
      el.playerNextBtn.disabled = idx + 1 >= tracks.length;
    }
    if (el.playerPrevBtn) {
      el.playerPrevBtn.disabled = idx <= 0;
    }

    const srcUrl = getSourceUrl(it);
    const validAudioUrl = getValidatedAudioUrl(it, { ignoreFailed: true });
    const dlUrl = validAudioUrl ? getDirectDownloadUrl(it) : "";
    if (el.playerSourceLink) {
      el.playerSourceLink.href = srcUrl || "#";
      el.playerSourceLink.classList.toggle("hidden", !srcUrl);
    }
    el.playerDownloadLink.href = dlUrl || "#";
    el.playerDownloadLink.classList.toggle("hidden", !dlUrl);

    el.playerSeek.value = 0;
    if (el.playerProgressFill) el.playerProgressFill.style.width = "0%";
    el.playerCurrentTime.textContent = "00:00";
    el.playerDuration.textContent = formatTime(it.d);
    if (!validAudioUrl) {
      try {
        el.nativeAudio.pause();
        el.nativeAudio.removeAttribute("src");
        el.nativeAudio.load();
      } catch {}
      setPlayButton("▶");
      showAudioError(it, `כתובת השמע של פריט זה אינה זמינה להפעלה ישירה בדפדפן. אפשר לפתוח את ההקלטה במקור.`);
      return;
    }

    const playableUrl = validAudioUrl;
    const isProxied = playableUrl.startsWith("/") || playableUrl.startsWith(PROXY_STREAM_BASE);
    if (isProxied || _audioSourceAttached) {
      el.nativeAudio.crossOrigin = "anonymous";
    } else {
      el.nativeAudio.removeAttribute("crossorigin");
    }
    el.nativeAudio.src = playableUrl;
    const resolvedSrc = el.nativeAudio.currentSrc || el.nativeAudio.src || "";
    if (!isProxied && !validateMediaUrl(resolvedSrc, "audio")) {
      try {
        el.nativeAudio.pause();
        el.nativeAudio.removeAttribute("src");
      } catch {}
      setPlayButton("▶");
      showAudioError(it, `כתובת השמע אינה תקינה להפעלה ישירה. אפשר לפתוח את ההקלטה במקור.`);
      return;
    }
    el.nativeAudio.playbackRate = state.speeds[state.speedIdx];
    ensureAudioBoostGraph(playableUrl);
    const startAt = opts.startAt ?? resumePosition(it.id);
    el.nativeAudio.onloadedmetadata = () => {
      try {
        if (startAt > 0 && startAt < el.nativeAudio.duration) {
          el.nativeAudio.currentTime = startAt;
        }
      } catch {}
      el.playerDuration.textContent = formatTime(el.nativeAudio.duration || it.d);
    };
    setPlayButton("⏳");
    _audioStallTimer = setTimeout(() => {
      if (request === playbackRequest && !el.nativeAudio.paused && (el.nativeAudio.currentTime || 0) < 0.5 && el.nativeAudio.readyState < 2) {
        setPlayButton("▶");
        showAudioError(it);
      }
    }, 9000);
    const playPromise = el.nativeAudio.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.then(() => {
        if (request !== playbackRequest) return;
        el.playerErrorBanner?.classList.add("hidden");
        if (!el.nativeAudio.paused) setPlayButton("⏸");
      }).catch((err) => {
        if (request !== playbackRequest || err?.name === "AbortError") return;
        clearAudioStallTimer();
        setPlayButton("▶");
        if (el.nativeAudio.error || (err && (err.name === "NotSupportedError" || err.name === "NotAllowedError"))) {
          if (err?.name !== "NotAllowedError") showAudioError(it);
        }
      });
    }

    // Register Smartphone Lock-Screen / Media Key Controls
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: it.t,
          artist: 'הגה"ח רבי יואל כהן ע"ה',
          album: [it.b, it.sec || it.v].filter(Boolean).join(" › "),
          artwork: IS_FILE_PROTOCOL ? [] : [192, 512].map((n) => ({ src: new URL(`assets/ashrei-icon-${n}.png`, document.baseURI).href, sizes: `${n}x${n}`, type: "image/png" })),
        });
        navigator.mediaSession.setActionHandler("play", () => { el.nativeAudio.play().catch(() => {}); });
        navigator.mediaSession.setActionHandler("pause", () => { el.nativeAudio.pause(); });
        navigator.mediaSession.setActionHandler("previoustrack", state.queueIndex > 0 ? () => startAudioQueue(state.queue, state.queueIndex - 1, state.queueSeriesName) : null);
        navigator.mediaSession.setActionHandler("nexttrack", state.queueIndex + 1 < state.queue.length ? () => startAudioQueue(state.queue, state.queueIndex + 1, state.queueSeriesName) : null);
        navigator.mediaSession.setActionHandler("seekbackward", (d) => { el.nativeAudio.currentTime = Math.max(0, (el.nativeAudio.currentTime || 0) - (d.seekOffset || 15)); });
        navigator.mediaSession.setActionHandler("seekforward", (d) => { el.nativeAudio.currentTime = (el.nativeAudio.currentTime || 0) + (d.seekOffset || 30); });
      } catch {}
    }

    // Highlight active track in DOM without full re-render flicker
    document.querySelectorAll(".series-track-row.playing-now").forEach((r) => r.classList.remove("playing-now"));
    document.querySelectorAll(`.series-track-row [data-id="${CSS.escape(it.id)}"]`).forEach((btn) => btn.closest(".series-track-row")?.classList.add("playing-now"));
  }

  function persistCurrentAudioProgress(force = false) {
    if (!state.currentTrackId || el.nativeAudio.error) return;
    const cur = el.nativeAudio.currentTime || 0;
    const dur = isFinite(el.nativeAudio.duration) ? el.nativeAudio.duration : 0;
    if (cur < 5) return;
    if (!force && listeningContextSaved && Math.abs(cur - (state.progress[state.currentTrackId]?.t || 0)) < 5) return;
    if (!listeningContextSaved) {
      saveJSON(LS_KEYS.listeningSession, {
        id: state.currentTrackId, trackIds: state.queue.map(track => track.id), seriesLabel: state.queueSeriesName,
      });
      listeningContextSaved = true;
    }
    state.progress[state.currentTrackId] = { t: Math.floor(cur), d: Math.floor(dur) };
    saveJSON(LS_KEYS.progress, state.progress);
  }

  function bindAudioEvents() {
    el.nativeAudio.addEventListener("timeupdate", () => {
      const cur = el.nativeAudio.currentTime || 0;
      const dur = isFinite(el.nativeAudio.duration) ? el.nativeAudio.duration : 0;
      if (cur > 0) clearAudioStallTimer();
      if (!_seekDragging) el.playerCurrentTime.textContent = formatTime(cur);
      el.playerDuration.textContent = formatTime(dur);
      const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
      if (!_seekDragging) {
        el.playerSeek.value = pct;
        el.playerSeek.setAttribute("aria-valuetext", `${formatTime(cur)} מתוך ${formatTime(dur)}`);
      }
      if (el.playerProgressFill) el.playerProgressFill.style.width = `${pct}%`;
      if (state.sleepMode > 0) {
        if (Date.now() >= state.sleepMode) {
          state.sleepMode = 0;
          el.nativeAudio.pause();
          showToast("טיימר השינה עצר את ההאזנה");
        }
        syncPlayerEnhancementUI();
      }
      if (state.currentTrackId && !el.nativeAudio.paused && !el.nativeAudio.error && cur >= 1 && !historyRecordedForTrack) {
        historyRecordedForTrack = true;
        _failedAudioIds.delete(state.currentTrackId);
        pushHistory(state.currentTrackId);
      }
      if (state.currentTrackId && !el.nativeAudio.seeking && !el.nativeAudio.paused) {
        persistCurrentAudioProgress(false);
      }
    });
    el.nativeAudio.addEventListener("playing", () => {
      if ((el.nativeAudio.currentTime || 0) > 0) clearAudioStallTimer();
      el.playerErrorBanner?.classList.add("hidden");
      setPlayButton("⏸");
    });
    el.nativeAudio.addEventListener("pause", () => {
      clearAudioStallTimer();
      persistCurrentAudioProgress(true);
      setPlayButton("▶");
    });
    el.nativeAudio.addEventListener("waiting", () => {
      if (!el.nativeAudio.paused) setPlayButton("⏳");
    });
    el.nativeAudio.addEventListener("error", () => {
      clearAudioStallTimer();
      if (!el.nativeAudio.getAttribute("src")) return;
      setPlayButton("▶");
      const curItem = state.queue[state.queueIndex];
      if (curItem) showAudioError(curItem);
    });
    el.nativeAudio.addEventListener("ended", () => {
      clearAudioStallTimer();
      if (state.sleepMode === -1) {
        state.sleepMode = 0;
        syncPlayerEnhancementUI();
        setPlayButton("▶");
        showToast("נעצר בסיום השיעור לפי טיימר השינה");
        return;
      }
      if (el.playerAutoNext.checked && state.queueIndex + 1 < state.queue.length) {
        startAudioQueue(state.queue, state.queueIndex + 1, state.queueSeriesName, { replaceUrl: true });
      } else {
        setPlayButton("▶");
      }
    });
    el.playerPlayPauseBtn.addEventListener("click", () => {
      const curItem = state.queue[state.queueIndex];
      if (el.nativeAudio.paused) {
        const request = playbackRequest;
        if (curItem && !getValidatedAudioUrl(curItem, { ignoreFailed: true })) {
          showAudioError(curItem);
          return;
        }
        el.playerErrorBanner?.classList.add("hidden");
        if (el.nativeAudio.error) {
          el.nativeAudio.load();
        }
        setPlayButton("⏳");
        const p = el.nativeAudio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            if (request !== playbackRequest) return;
            el.playerErrorBanner?.classList.add("hidden");
            if (!el.nativeAudio.paused) setPlayButton("⏸");
          }).catch((err) => {
            if (request !== playbackRequest || err?.name === "AbortError") return;
            setPlayButton("▶");
            if (curItem && (el.nativeAudio.error || err?.name === "NotSupportedError")) showAudioError(curItem);
          });
        }
      } else {
        el.nativeAudio.pause();
        setPlayButton("▶");
      }
    });
    el.playerNextBtn.addEventListener("click", () => {
      if (state.queueIndex + 1 < state.queue.length) startAudioQueue(state.queue, state.queueIndex + 1, state.queueSeriesName, { replaceUrl: true });
    });
    el.playerPrevBtn.addEventListener("click", () => {
      if (state.queueIndex > 0) startAudioQueue(state.queue, state.queueIndex - 1, state.queueSeriesName, { replaceUrl: true });
    });
    el.playerBack30Btn.addEventListener("click", () => {
      try { el.nativeAudio.currentTime = Math.max(0, (el.nativeAudio.currentTime || 0) - 15); } catch {}
    });
    el.playerFwd30Btn.addEventListener("click", () => {
      try { el.nativeAudio.currentTime = (el.nativeAudio.currentTime || 0) + 30; } catch {}
    });
    // Preview the time while dragging; jump once on release, so a drag does not request dozens of ranges
    const seekTarget = () => (isFinite(el.nativeAudio.duration) ? (el.playerSeek.value / 100) * el.nativeAudio.duration : 0);
    el.playerSeek.addEventListener("input", () => {
      _seekDragging = true;
      el.playerCurrentTime.textContent = formatTime(seekTarget());
      el.playerSeek.setAttribute("aria-valuetext", formatTime(seekTarget()));
    });
    el.playerSeek.addEventListener("change", () => {
      _seekDragging = false;
      if (el.nativeAudio.duration > 0 && isFinite(el.nativeAudio.duration)) el.nativeAudio.currentTime = seekTarget();
    });
    el.playerSpeedBtn.addEventListener("click", () => {
      state.speedIdx = (state.speedIdx + 1) % state.speeds.length;
      const spd = state.speeds[state.speedIdx];
      el.nativeAudio.playbackRate = spd;
      el.playerSpeedBtn.textContent = `${spd}x`;
      saveJSON(LS_KEYS.speedVal, spd);
    });
    el.playerBoostBtn?.addEventListener("click", () => {
      state.audioBoost = !state.audioBoost;
      saveJSON(LS_KEYS.audioBoost, state.audioBoost);
      syncPlayerEnhancementUI();
      const curTrack = state.queue[state.queueIndex];
      const curSrc = el.nativeAudio.getAttribute("src") || "";
      if (curTrack) {
        const curSec = Math.floor(el.nativeAudio.currentTime || 0);
        const wasPlaying = !el.nativeAudio.paused;
        const desiredUrl = getPlayableAudioUrl(curTrack);
        const isCurrentProxied = curSrc.startsWith("/") || curSrc.startsWith(PROXY_STREAM_BASE);
        if (state.audioBoost && !isCurrentProxied && desiredUrl && desiredUrl !== curSrc) {
          startAudioQueue(state.queue, state.queueIndex, state.queueSeriesName, { replaceUrl: true, startAt: curSec });
          if (!wasPlaying) el.nativeAudio.pause();
        } else {
          ensureAudioBoostGraph(curSrc);
        }
      }
      showToast(state.audioBoost ? "הופעלה הגברת שמע וסינון רעשים" : "שמע צלול והגברה כבוי");
    });
    el.playerSleepBtn?.addEventListener("click", () => {
      let next = 15;
      if (state.sleepMode === 0) next = 15;
      else if (state.sleepMode === -1) next = 0;
      else {
        const remMins = (state.sleepMode - Date.now()) / 60000;
        if (remMins <= 16) next = 30;
        else if (remMins <= 31) next = 45;
        else next = -1;
      }
      state.sleepMode = next > 0 ? Date.now() + next * 60000 : next;
      syncPlayerEnhancementUI();
      const msg = next === 0 ? "טיימר השינה כובה" : (next === -1 ? "יעצור בסיום השיעור" : `טיימר שינה הוגדר ל-${next} דקות`);
      showToast(msg);
    });
    $("playerShareTimeBtn").addEventListener("click", () => {
      const track = state.queue[state.queueIndex];
      if (!track) return;
      const seconds = Math.floor(el.nativeAudio.currentTime || 0);
      shareLink({ title: track.t, text: `${track.t} · ${formatTime(seconds)}`,
        hash: `shiur=${encodeURIComponent(track.id)}&t=${seconds}` });
    });
    el.playerAutoNext.addEventListener("change", () => {
      saveJSON(LS_KEYS.autoNext, !!el.playerAutoNext.checked);
    });
    el.playerCloseBtn.addEventListener("click", () => {
      playbackRequest++;
      clearAudioStallTimer();
      persistCurrentAudioProgress(true);
      el.nativeAudio.pause();
      el.playerErrorBanner?.classList.add("hidden");
      el.audioPlayerBar.classList.add("hidden");
      if (el.playerProgressFill) el.playerProgressFill.style.width = "0%";
      document.body.classList.remove("has-player");
      state.currentTrackId = null;
      state.urlShiurId = null;
      syncUrlState(false);
    });
  }

  // =========================================================================
  // Media / Drive / Video Modal WITH Built-in Series Playlist!
  // =========================================================================
  let mediaOpener = null;
  function setPageInert(on) {
    document.querySelectorAll("#siteHeader, .app-shell, #audioPlayerBar").forEach((node) => { node.inert = on; });
  }
  function openMediaModal(it, mode, gidOverride = null, opts = {}) {
    if (!it) return;
    if (!el.nativeAudio.paused && mode !== "pdf") {
      el.nativeAudio.pause();
      setPlayButton("▶");
    }
    pushHistory(it.id);
    const wasOpen = !el.mediaModal.classList.contains("hidden");
    if (!wasOpen) mediaOpener = document.activeElement;
    state.activeModalShiurId = it.id;
    state.urlShiurId = it.id;
    if (!opts.fromUrl) syncUrlState(!wasOpen);

    el.modalTitle.textContent = (it.dupOf || it._isDup ? "[כפילות] " : "") + it.t;
    el.modalPills.innerHTML = `${renderDuplicateBadge(it)} ${getLangBadges(it)} <span class="badge">${escHtml(it.b || it.cat)}</span>` + (it.y?.[0] ? `<span class="badge badge-year">${escHtml(it.y[0])}</span>` : "");
    el.modalBody.classList.toggle("is-light", mode === "drive" || mode === "pdf");

    const srcUrl = getSourceUrl(it);
    const dlUrl = getDirectDownloadUrl(it);
    let extUrl = srcUrl || "";
    if (mode === "video") {
      if (it.vi && it.vi.startsWith("yt:")) {
        const yid = it.vi.slice(3);
        extUrl = `https://www.youtube.com/watch?v=${yid}`;
        el.modalBody.innerHTML = `<iframe src="https://www.youtube.com/embed/${escHtml(yid)}?autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>`;
      } else if (it.vi) {
        extUrl = it.vi;
        const playableVi = getPlayableVideoUrl(it);
        const isMixedHttp = window.location.protocol === "https:" && playableVi.startsWith("http://");
        if (isMixedHttp) {
          el.modalBody.innerHTML = `
            <div style="padding:32px;text-align:center;color:#E2E8F0">
              <p>סרטון זה מאוחסן בשרת HTTP חיצוני (<code>video.chasidut.net</code>). לחץ לפתיחה בחלון חדש:</p>
              <a class="btn-primary" href="${escHtml(it.vi)}" target="_blank" rel="noopener">▶ צפה בסרטון בחלון חדש ↗</a>
            </div>`;
        } else {
          el.modalBody.innerHTML = `<video id="modalVideoEl" controls autoplay preload="metadata" playsinline><source src="${escHtml(playableVi)}" type="video/mp4" /></video>`;
        }
      }
    } else if (mode === "drive") {
      const driveViewUrl = it.dr ? it.dr.replace(/\/preview(\?|$)/, "/view$1") : srcUrl;
      const sameDriveFile = !!(srcUrl && driveViewUrl && srcUrl.split("?")[0] === driveViewUrl.split("?")[0]);
      const isWma = (it.sub || "").includes("WMA");
      extUrl = driveViewUrl || srcUrl || it.dr || "";
      el.modalBody.innerHTML = `
        <div class="drive-audio-sheet">
          <div class="drive-sheet-top">
            <div>
              <h4 class="drive-sheet-title">שמע מתוך Google Drive</h4>
              <p class="drive-sheet-desc">
                ${isWma
                  ? "קובץ זה הוא בפורמט WMA ישן שאינו מופעל ישירות בדפדפן. ניתן לפתוח אותו ב-Google Drive או להוריד למכשיר."
                  : "Google חוסמת הטמעה ישירה של קבצי Drive בתוך נגן האודיו של האתר (מדיניות אבטחה של הדפדפן). בלחיצה על הכפתור תיפתח תצוגת הנגן הרשמית של Google Drive או שתוכלו להוריד את הקובץ ישירות:"}
              </p>
            </div>
          </div>
          <div class="drive-sheet-actions">
            ${driveViewUrl ? `<a class="btn-primary" href="${escHtml(driveViewUrl)}" target="_blank" rel="noopener">▶ נגן ב-Google Drive (חלון חדש) ↗</a>` : ""}
            ${dlUrl ? `<a class="btn-outline" href="${escHtml(dlUrl)}" target="_blank" rel="noopener">הורד קובץ שמע</a>` : ""}
            ${srcUrl && !sameDriveFile ? `<a class="btn-outline" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">עמוד המקור ↗</a>` : ""}
          </div>
          ${!isWma && it.dr ? `
            <div class="drive-embed-toggle-row">
              <button type="button" class="btn-ghost btn-sm" id="loadDriveEmbedBtn">▶ נסה תצוגה מקדימה של Drive בדף זה (בכפוף להגדרות הדפדפן)</button>
            </div>
            <div id="driveEmbedSlot" class="drive-embed-slot hidden"></div>
          ` : ""}
        </div>`;
      $("loadDriveEmbedBtn")?.addEventListener("click", () => {
        const slot = $("driveEmbedSlot");
        const btn = $("loadDriveEmbedBtn");
        if (!slot) return;
        slot.classList.remove("hidden");
        slot.innerHTML = `<iframe class="drive-embed-frame" title="${escHtml(it.t)}" src="${escHtml(it.dr)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
        if (btn) btn.classList.add("hidden");
      });
    } else if (mode === "pdf") {
      extUrl = it.pd || srcUrl || "";
      if (it.pd && it.pd.includes("hebrewbooks.org")) {
        el.modalBody.innerHTML = `
          <div style="padding:28px;text-align:center;">
            <h4 style="margin:0 0 10px;color:var(--primary);font-family:var(--font-serif);font-size:1.2rem;">${escHtml(it.t)}</h4>
            <p style="color:var(--text-muted);">${escHtml(it.sub)}</p>
            <a class="btn-primary" href="${escHtml(it.pd)}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-block;">פתח וצפה בספר באתר HebrewBooks ↗</a>
          </div>`;
      } else {
        el.modalBody.innerHTML = `<iframe src="${escHtml(it.pd)}" allowfullscreen></iframe>`;
      }
    }

    el.modalBody.querySelector("iframe")?.setAttribute("title", it.t);
    el.modalExternalBtn.textContent = "פתח במקור ↗";
    el.modalExternalBtn.href = srcUrl || extUrl || "#";
    if (el.modalShareBtn) {
      el.modalShareBtn.onclick = () => shareLink({ title: it.t, text: `${it.t} — אוצר שיעורי ר' יואל`, hash: `shiur=${encodeURIComponent(it.id)}` });
    }
    const footerParts = [`<span>מקור: ${escHtml(SOURCES[it.src]?.name || it.src)}</span>`];
    if (srcUrl) footerParts.push(`<a href="${escHtml(srcUrl)}" target="_blank" rel="noopener" class="btn-outline btn-sm">עמוד המקור ↗</a>`);
    if (dlUrl) footerParts.push(`<a href="${escHtml(dlUrl)}" target="_blank" rel="noopener" class="btn-outline btn-sm">הורד קובץ ↗</a>`);
    el.modalFooter.innerHTML = footerParts.join(" ");

    // Series Playlist Drawer inside Modal if multi-part series!
    const gid = gidOverride || it.gid;
    const seriesTracks = (GROUPS_MAP.get(gid) || []).filter((x) => (mode === "drive" ? x.dr : (mode === "video" ? x.vi : (mode === "pdf" ? x.pd : true))));
    if (seriesTracks.length >= 2) {
      const curPos = seriesTracks.findIndex((x) => x.id === it.id);
      const nextTrack = curPos >= 0 && curPos + 1 < seriesTracks.length ? seriesTracks[curPos + 1] : null;
      const qPos = describeQueuePosition(seriesTracks, curPos >= 0 ? curPos : 0);
      const headLabel = `שיעור ${qPos.lessonNum} מתוך ${qPos.totalLessons}${qPos.sideHeb ? ` · ${qPos.sideHeb}` : ""}`;
      const nextLabel = qPos.nextIsSideB ? "המשך לצד ב׳ ←" : "לשיעור הבא בסדרה ←";
      el.modalSeriesPlaylist.classList.remove("hidden");
      el.modalSeriesPlaylist.innerHTML = `
        <div class="modal-pl-head">
          <span>${escHtml(headLabel)}</span>
          ${nextTrack ? `<button type="button" class="btn-primary btn-sm" id="modalNextPartBtn">${escHtml(nextLabel)}</button>` : ""}
        </div>
        <div class="modal-pl-items">
          ${seriesTracks.map((tr, i) => {
            const sideLbl = tr.sd === "A" ? " [צד א׳]" : (tr.sd === "B" ? " [צד ב׳]" : "");
            const baseLbl = (tr.pt || tr.t);
            const fullLbl = `${baseLbl}${sideLbl}`;
            return `<button type="button" class="modal-pl-btn ${tr.id === it.id ? "active" : ""}" data-mpl-id="${escHtml(tr.id)}" data-mpl-mode="${mode}" data-mpl-gid="${escHtml(gid)}">${i + 1}. ${escHtml(fullLbl.length > 42 ? fullLbl.slice(0, 40) + "..." : fullLbl)}</button>`;
          }).join("")}
        </div>`;
      $("modalNextPartBtn")?.addEventListener("click", () => openMediaModal(nextTrack, mode, gid));
    } else {
      el.modalSeriesPlaylist.classList.add("hidden");
      el.modalSeriesPlaylist.innerHTML = "";
    }

    setPageInert(true);
    el.mediaModal.classList.remove("hidden");
    if (!wasOpen) $("closeModalBtn").focus();
    document.body.classList.add("lock-scroll");
  }

  function closeMediaModal(silent = false) {
    el.mediaModal.classList.add("hidden");
    setPageInert(false);
    if (mediaOpener?.isConnected) mediaOpener.focus({ preventScroll: true });
    document.body.classList.remove("lock-scroll");
    const vid = $("modalVideoEl");
    if (vid) {
      vid.pause();
      vid.querySelectorAll("source").forEach((s) => s.removeAttribute("src"));
      vid.load();
    }
    el.modalBody.querySelectorAll("iframe").forEach((fr) => { fr.src = "about:blank"; });
    el.modalBody.innerHTML = "";
    el.modalSeriesPlaylist.innerHTML = "";
    if (state.activeModalShiurId || state.urlShiurId) {
      state.activeModalShiurId = null;
      if (state.urlShiurId && !state.currentTrackId) state.urlShiurId = null;
      else if (el.audioPlayerBar.classList.contains("hidden") || el.nativeAudio.paused) state.urlShiurId = null;
      if (!silent) syncUrlState(false);
    }
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  function bindEvents() {
    document.querySelector(".skip-link").addEventListener("click", event => {
      event.preventDefault();
      $("mainContent").focus();
      $("mainContent").scrollIntoView({ block: "start" });
    });
    if ("ResizeObserver" in window) {
      const playerSize = new ResizeObserver(() => {
        const height = el.audioPlayerBar.offsetHeight;
        document.documentElement.style.setProperty("--player-height", height + "px");
      });
      playerSize.observe(el.audioPlayerBar);
    }
    el.themeToggleBtn.addEventListener("click", () => applyTheme(state.theme === "light" ? "dark" : "light", true));
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", (e) => {
      if (!loadJSON(LS_KEYS.theme, null)) applyTheme(e.matches ? "dark" : "light");
    });

    el.brandHomeBtn.addEventListener("click", () => {
      jumpBrowseCrumb("root");
      switchView("browse");
    });


    el.navTabs.forEach((t) => t.addEventListener("click", () => {
      switchView(t.dataset.view);
      if (t.dataset.view === "catalog") el.searchInput.focus({ preventScroll: true });
    }));
    el.mobileMoreNavBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = el.mainNav.classList.toggle("more-open");
      el.mobileMoreNavBtn.setAttribute("aria-expanded", String(isOpen));
      if (isOpen) $("moreNav").querySelector("button").focus();
    });
    document.addEventListener("click", (e) => {
      if (!el.browseTopbar.contains(e.target) && el.browseTopbar.classList.contains("open")) {
        el.browseTopbar.classList.remove("open");
        el.browseFiltersToggleBtn.setAttribute("aria-expanded", "false");
      }
      if (el.mainNav?.classList.contains("more-open") && !el.mainNav.contains(e.target)) {
        el.mainNav.classList.remove("more-open");
        el.mobileMoreNavBtn?.setAttribute("aria-expanded", "false");
      }
    });

    // Global Search -> switches cleanly to Catalog (Grouped Series view!) and streams chunks
    let searchTimer = null;
    for (const id of ["catalogRetryBtn", "catalogExpandSearchBtn"]) {
      $(id).addEventListener("click", () => {
        el.resultsSummary.focus({ preventScroll: true });
        startCatalogChunksStream(true);
      });
    }
    el.searchInput.addEventListener("input", () => {
      const val = el.searchInput.value.trim();
      el.clearSearchBtn.classList.toggle("hidden", !val);
      clearTimeout(searchTimer);
      if (state.view === "browse" && !state.browse.cat) return;
      searchTimer = setTimeout(() => {
        state.filters.q = val;
        state.page = 1;
        if (val && state.view !== "catalog") switchView("catalog");
        else {
          applyCatalogFilters(true, "replace");
          if (state.view === "catalog") startCatalogChunksStream();
        }
      }, 220);
    });
    $("archiveSearch").addEventListener("submit", (event) => {
      event.preventDefault();
      clearTimeout(searchTimer);
      state.filters.q = el.searchInput.value.trim();
      state.page = 1;
      if (state.view !== "catalog") switchView("catalog");
      else {
        applyCatalogFilters(true, "push");
        startCatalogChunksStream();
      }
      el.searchInput.focus({ preventScroll: true });
    });
    el.clearSearchBtn.addEventListener("click", () => {
      clearTimeout(searchTimer);
      el.searchInput.value = "";
      el.clearSearchBtn.classList.add("hidden");
      state.filters.q = "";
      if (state.view === "catalog") {
        applyCatalogFilters(true, "push");
        startCatalogChunksStream();
      }
      el.searchInput.focus();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        e.preventDefault();
        el.searchInput.focus();
      } else if (e.key === "Escape" && el.browseTopbar.classList.contains("open")) {
        el.browseTopbar.classList.remove("open");
        el.browseFiltersToggleBtn.setAttribute("aria-expanded", "false");
        el.browseFiltersToggleBtn.focus();
      } else if (e.key === "Escape" && el.mainNav.classList.contains("more-open")) {
        el.mainNav.classList.remove("more-open");
        el.mobileMoreNavBtn.setAttribute("aria-expanded", "false");
        el.mobileMoreNavBtn.focus();
      } else if (e.key === "Escape" && el.filtersSidebar.classList.contains("open")) {
        closeMobileFilters();
      } else if (e.key === "Escape" && !el.mediaModal.classList.contains("hidden")) {
        closeMediaModal();
      }
    });

    el.browseHeroDock?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-quick-jump]");
      if (!btn) return;
      const cfg = QUICK_JUMP_TARGETS[btn.dataset.quickJump];
      if (!cfg) return;
      Object.assign(state.browse, {
        cat: cfg.cat,
        r: cfg.r,
        b: cfg.b,
        tanyaMode: cfg.tanyaMode,
        bookMode: cfg.bookMode || "toc",
        ts: null,
        sgid: cfg.sgid || null,
        ma: null,
        v: cfg.v || null,
        sec: cfg.sec || null,
        stageFilter: "",
        seriesSort: "default",
        includeParshaBooks: false,
      });
      if (cfg.lang) state.browse.lang = cfg.lang;
      if (cfg.fmt) state.browse.fmt = cfg.fmt;
      if (cfg.lang || cfg.fmt) syncBrowseFilterPills();
      renderBrowse();
      syncUrlState(true);
      scrollToRelevantContent(el.breadcrumbBar || el.browseStepTitle);
    });

    // Browse Top Filter Strip & Breadcrumbs
    const updateBrowseFiltersSummary = () => syncBrowseFilterPills();
    el.browseFiltersToggleBtn?.addEventListener("click", () => {
      const open = el.browseTopbar.classList.toggle("open");
      el.browseFiltersToggleBtn.setAttribute("aria-expanded", String(open));
    });
    el.browseLangPills.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-blang]");
      if (!btn) return;
      state.browse.lang = btn.dataset.blang;
      updateBrowseFiltersSummary();
      renderBrowse();
      syncUrlState(true);
    });
    el.browseFmtPills.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-bfmt]");
      if (!btn) return;
      state.browse.fmt = btn.dataset.bfmt;
      updateBrowseFiltersSummary();
      renderBrowse();
      syncUrlState(true);
    });
    el.browseBreadcrumbs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-crumb]");
      if (btn && !btn.disabled) jumpBrowseCrumb(btn.dataset.crumb);
    });
    el.browseBackBtn.addEventListener("click", goBrowseBack);
    el.browseOpenInCatalogBtn.addEventListener("click", () => {
      el.browseTopbar.classList.remove("open");
      el.browseFiltersToggleBtn?.setAttribute("aria-expanded", "false");
      const br = state.browse;
      state.filters.lang = br.lang;
      state.filters.format = br.fmt;
      state.filters.cat = br.cat || "all";
      state.filters.rebbe = br.r || "all";
      state.filters.book = br.b || "all";
      state.filters.toc = br.cat === "ספרים" && !!br.b && br.bookMode === "toc" && br.tanyaMode !== "cycle";
      state.filters.vol = br.v || "all";
      state.filters.sec = br.sec || "all";
      state.page = 1;
      switchView("catalog");
    });

    // Browse Step Tools (View Menu, Tanya Mode, Book Maamar Mode, Stage Search Filter, Cross-Parsha)
    el.browseStepTools.addEventListener("click", (e) => {
      const tbtn = e.target.closest("[data-tmode]");
      if (tbtn) {
        state.browse.tanyaMode = tbtn.dataset.tmode;
        state.browse.bookMode = "toc";
        state.browse.v = null;
        state.browse.sec = null;
        state.browse.ts = null;
        state.browse.sgid = null;
        state.browse.stageFilter = "";
        renderBrowse();
        syncUrlState(true);
        return;
      }
      const bbtn = e.target.closest("[data-bmode]");
      if (bbtn) {
        state.browse.bookMode = bbtn.dataset.bmode;
        state.browse.tanyaMode = "perek";
        state.browse.ts = null;
        state.browse.sgid = null;
        if (!hasOwnSeriesView(state.browse)) state.browse.v = null;
        state.browse.sec = null;
        state.browse.ma = null;
        state.browse.stageFilter = "";
        renderBrowse();
        syncUrlState(true);
        return;
      }
      if (e.target.id === "toggleCrossParshaBtn") {
        state.browse.includeParshaBooks = !state.browse.includeParshaBooks;
        renderBrowse();
        syncUrlState(true);
      }
    });
    el.stageFilterInput.addEventListener("input", () => {
      state.browse.stageFilter = el.stageFilterInput.value;
      renderBrowse();
    });
    el.seriesDirSortSelect?.addEventListener("change", () => {
      state.browse.seriesSort = el.seriesDirSortSelect.value || "default";
      renderBrowse();
      syncUrlState(true);
    });

    // Browse Stage Card Clicks
    el.browseStageContent.addEventListener("click", (e) => {
      const targetEl = e.target instanceof Element ? e.target : e.target.parentElement;
      const card = targetEl?.closest("[data-step-action]");
      if (card) {
        const act = card.dataset.stepAction;
        const val = card.dataset.stepVal;
        state.browse.stageFilter = "";
        state.browse.sgid = null;
        if (act === "pick-cat") state.browse.cat = val;
        else if (act === "pick-rebbe") state.browse.r = val;
        else if (act === "pick-book") {
          if (card.dataset.stepRebbe) state.browse.r = card.dataset.stepRebbe;
          state.browse.b = val;
          state.browse.seriesSort = "default";
          state.browse.ts = null;
          state.browse.ma = null;
          state.browse.v = null;
          state.browse.sec = null;
          state.browse.bookMode = "toc";
          state.browse.tanyaMode = "perek";
        }
        else if (act === "pick-ts") state.browse.ts = val;
        else if (act === "pick-sgid") {
          state.browse.sgid = val;
          state.browse.bookMode = "vol";
        }
        else if (act === "pick-ma") state.browse.ma = val;
        else if (act === "pick-vol") state.browse.v = val;
        else if (act === "pick-sec") state.browse.sec = val;
        else if (act === "jump-chazaros") {
          state.browse.cat = "חזרות על התוועדויות הרבי";
          state.browse.r = null;
          state.browse.b = 'חזרות על התוועדויות הרבי';
          state.browse.v = null;
          state.browse.sec = null;
        }
        renderBrowse();
        syncUrlState(true);
        const browseFocusNode = el.breadcrumbBar && !el.breadcrumbBar.classList.contains("hidden")
          ? el.breadcrumbBar
          : el.browseStepTitle;
        el.browseStepTitle.focus({ preventScroll: true });
        scrollToRelevantContent(browseFocusNode);
        return;
      }
      if (e.target.id === "browseResetFiltersBtn") {
        state.browse.lang = "all";
        state.browse.fmt = "all";
        updateBrowseFiltersSummary();
        renderBrowse();
        syncUrlState(true);
      }
    });

    // Catalog Sidebar & Controls
    el.filtersSidebar.addEventListener("click", (e) => {
      const ym = e.target.closest(".ym-btn");
      if (ym) {
        state.filters.yearMode = ym.dataset.ym;
        el.filtersSidebar.querySelectorAll(".ym-btn").forEach((b) => {
          const active = b === ym;
          b.classList.toggle("active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        renderSidebarFacets();
        syncUrlState(false);
        return;
      }
      const opt = e.target.closest(".filter-opt-btn");
      if (!opt) return;
      const k = opt.dataset.filter;
      const v = opt.dataset.val;
      if (k === "cat" || k === "rebbe" || k === "book") state.filters.toc = false;
      if (k === "cat") { state.filters.cat = v; state.filters.rebbe = "all"; state.filters.book = "all"; state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "rebbe") { state.filters.rebbe = v; state.filters.book = "all"; state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "book") { state.filters.book = v; state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "vol") { state.filters.vol = v; state.filters.sec = "all"; }
      else state.filters[k] = v;
      applyCatalogFilters(true, "push");
    });

    const resetCatalogAll = () => {
      state.filters = { q: "", lang: "all", format: "all", cat: "all", rebbe: "all", book: "all", toc: false, vol: "all", sec: "all", yearMode: "decades", decade: "all", year: "all", shiurYear: "all", loc: "all", parsha: "all", source: "all", sort: "default", showDuplicates: false };
      if (el.showDuplicatesCheck) el.showDuplicatesCheck.checked = false;
      el.searchInput.value = "";
      el.clearSearchBtn.classList.add("hidden");
      el.sortSelect.value = "default";
      applyCatalogFilters(true, "push");
      startCatalogChunksStream();
    };
    el.clearAllFiltersBtn.addEventListener("click", resetCatalogAll);
    el.emptyResetBtn.addEventListener("click", resetCatalogAll);
    el.showDuplicatesCheck?.addEventListener("change", () => {
      state.filters.showDuplicates = !!el.showDuplicatesCheck.checked;
      applyCatalogFilters(true, "push");
    });

    el.activeChipsBar.addEventListener("click", (e) => {
      if (e.target.id === "chipsClearAll") { resetCatalogAll(); return; }
      const btn = e.target.closest("[data-clear-chip]");
      if (!btn) return;
      const k = btn.dataset.clearChip;
      if (k === "cat" || k === "rebbe" || k === "book") state.filters.toc = false;
      if (k === "q") { state.filters.q = ""; el.searchInput.value = ""; el.clearSearchBtn.classList.add("hidden"); }
      else if (k === "cat") { state.filters.cat = "all"; state.filters.rebbe = "all"; state.filters.book = "all"; state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "rebbe") { state.filters.rebbe = "all"; state.filters.book = "all"; state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "book") { state.filters.book = "all"; state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "vol") { state.filters.vol = "all"; state.filters.sec = "all"; }
      else if (k === "showDuplicates") { state.filters.showDuplicates = false; if (el.showDuplicatesCheck) el.showDuplicatesCheck.checked = false; }
      else state.filters[k] = "all";
      applyCatalogFilters(true, "push");
      if (k === "q") startCatalogChunksStream();
    });

    document.querySelectorAll(".vm-btn").forEach((btn) => btn.addEventListener("click", () => {
      state.catalogMode = btn.dataset.mode;
      document.querySelectorAll(".vm-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      state.page = 1;
      renderCatalog();
      syncUrlState(true);
    }));

    el.catalogDirectMatches?.addEventListener("click", (e) => {
      if (e.target.closest("[data-direct-more]")) {
        state.showAllDirect = state.filters.q;
        renderDirectPrintedMatches();
        el.catalogDirectMatches.querySelectorAll("[data-direct-route]")[3]?.focus();
        return;
      }
      const btn = e.target.closest("[data-direct-route]");
      if (!btn) return;
      const entry = state.directPrintedMatches[Number(btn.dataset.directRoute)];
      if (!entry) return;
      Object.assign(state.browse, {
        lang: state.filters.lang,
        fmt: state.filters.format,
        cat: "ספרים",
        r: entry.r || null,
        b: entry.book,
        tanyaMode: "perek",
        bookMode: "toc",
        ts: null,
        sgid: null,
        ma: null,
        v: entry.v || null,
        sec: entry.sec || null,
        stageFilter: "",
        seriesSort: "default",
        includeParshaBooks: false,
      });
      syncBrowseFilterPills();
      switchView("browse");
      el.browseStepTitle.focus({ preventScroll: true });
      scrollToRelevantContent(el.breadcrumbBar || el.browseStepTitle);
    });

    el.sortSelect.addEventListener("change", () => {
      state.filters.sort = el.sortSelect.value;
      applyCatalogFilters(true, "push");
    });

    el.paginationBar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-page]");
      if (!btn || btn.disabled) return;
      state.page = Number(btn.dataset.page);
      renderCatalog();
      syncUrlState(true);
      scrollToRelevantContent(el.resultsList);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const dialog = !el.mediaModal.classList.contains("hidden") ? el.mediaModal :
        (el.filtersSidebar.classList.contains("open") ? el.filtersSidebar : null);
      if (!dialog) return;
      const controls = [...dialog.querySelectorAll("button:not(:disabled), a[href], input, iframe, summary, select, video[controls]")]
        .filter(node => node.getClientRects().length);
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    });
    const closeMobileFilters = () => {
      el.filtersSidebar.classList.remove("open");
      el.filtersSidebar.removeAttribute("role");
      el.filtersSidebar.removeAttribute("aria-modal");
      el.mobileFilterToggleBtn.setAttribute("aria-expanded", "false");
      el.mobileFilterToggleBtn.focus();
      document.body.classList.remove("lock-scroll");
    };
    el.mobileFilterToggleBtn.addEventListener("click", () => {
      el.filtersSidebar.classList.add("open");
      el.filtersSidebar.setAttribute("role", "dialog");
      el.filtersSidebar.setAttribute("aria-modal", "true");
      el.mobileFilterToggleBtn.setAttribute("aria-expanded", "true");
      el.closeMobileFilterBtn.focus();
      document.body.classList.add("lock-scroll");
    });
    el.closeMobileFilterBtn.addEventListener("click", closeMobileFilters);
    el.mobileDrawerDoneBtn?.addEventListener("click", closeMobileFilters);

    // PDF Filter & History Clear
    $("pdfSearchInput")?.addEventListener("input", renderSeforimPdfView);
    el.pdfLangFilterPills?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pdflang]");
      if (!btn) return;
      state.pdfLang = btn.dataset.pdflang;
      el.pdfLangFilterPills.querySelectorAll(".pill-filter").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      renderSeforimPdfView();
      syncUrlState(true);
    });
    el.clearHistoryBtn.addEventListener("click", () => {
      if (!window.confirm("לנקות את היסטוריית ההאזנה? הסימניות יישמרו.")) return;
      state.history = [];
      saveJSON(LS_KEYS.listeningSession, null);
      saveJSON(LS_KEYS.history, []);
      renderSavedView();
      renderResumeBanner();
    });

    // Lists are redrawn after most clicks. Return keyboard focus to the same control instead of losing it.
    document.addEventListener("click", (e) => {
      const btn = e.target instanceof Element ? e.target.closest("button") : null;
      if (!btn || document.activeElement !== btn) return;
      const home = btn.parentElement?.closest("[id]");
      const attrs = [...btn.attributes].filter((at) => at.name.startsWith("data-")).map((at) => `[${at.name}="${CSS.escape(at.value)}"]`).join("");
      const selector = btn.dataset.page ? "" : btn.id ? `#${CSS.escape(btn.id)}` : attrs && home ? `#${CSS.escape(home.id)} button${attrs}` : "";
      setTimeout(() => {
        if (btn.isConnected || document.activeElement !== document.body) return;
        const next = selector && document.querySelector(selector);
        if (next?.getClientRects().length) next.focus({ preventScroll: true });
        else (state.view === "catalog" ? el.resultsSummary : state.view === "browse" ? el.browseStepTitle : $("mainContent")).focus({ preventScroll: true });
      }, 0);
    }, true);

    // Global Delegated Card Actions (Series Play, Track Play, Drive, Video, PDF, Expand, Bookmark)
    document.addEventListener("click", (e) => {
      const actBtn = e.target.closest("[data-action]");
      if (!actBtn) {
        const cardHead = e.target.closest(".series-card.is-collapsible .series-card-head, .series-card.has-details-toggle .series-card-head");
        if (cardHead && !e.target.closest("a, button")) {
          const cardEl = cardHead.closest(".series-card");
          const gidToToggle = cardEl?.dataset.gid;
          if (gidToToggle) {
            const targetSet = cardEl.classList.contains("is-collapsible") ? state.expandedSeries : state.expandedDetails;
            if (targetSet.has(gidToToggle)) targetSet.delete(gidToToggle);
            else targetSet.add(gidToToggle);
            if (state.view === "browse") renderBrowse();
            else if (state.view === "catalog") renderCatalog();
          }
        }
        return;
      }
      const act = actBtn.dataset.action;
      const id = actBtn.dataset.id;
      const gid = actBtn.dataset.gid;

      if (act === "reset-browse-lang") {
        state.browse.lang = "all";
        updateBrowseFiltersSummary();
        renderBrowse();
        syncUrlState(true);
        return;
      }
      if (act === "reset-browse-filters") {
        state.browse.lang = "all";
        state.browse.fmt = "all";
        updateBrowseFiltersSummary();
        renderBrowse();
        syncUrlState(true);
        return;
      }
      if (act === "open-origin-series") {
        const refItem = (id && ITEMS_BY_ID.get(id)) || (gid && (GROUPS_MAP.get(gid) || [])[0]) || null;
        if (!refItem) return;
        const targetGid = gid || refItem.gid || refItem.id;
        const isTanyaBook = Boolean(refItem.b && refItem.b.startsWith("תניא"));
        const tsVal = isTanyaBook
          ? (refItem.ts || (refItem.ser && !/^אוצר החסידות/.test(refItem.ser) ? refItem.ser : ""))
          : "";
        Object.assign(state.browse, {
          lang: "all",
          fmt: "all",
          cat: refItem.cat || "ספרים",
          r: refItem.r || null,
          b: refItem.b || null,
          tanyaMode: tsVal ? "cycle" : "perek",
          bookMode: tsVal ? "toc" : "vol",
          ts: tsVal || null,
          sgid: tsVal ? null : targetGid,
          ma: null,
          v: null,
          sec: null,
          stageFilter: "",
          includeParshaBooks: false,
        });
        syncBrowseFilterPills();
        if (state.view !== "browse") {
          switchView("browse");
        } else {
          renderBrowse();
          syncUrlState(true);
          const focusNode = el.breadcrumbBar && !el.breadcrumbBar.classList.contains("hidden")
            ? el.breadcrumbBar
            : el.browseStepTitle;
          scrollToRelevantContent(focusNode);
        }
        return;
      }
      if (act === "play-series") { startSeriesPlayback(gid); return; }
      if (act === "play-series-modal") { startSeriesPlayback(gid); return; }
      if (act === "toggle-series") {
        if (gid) {
          if (state.expandedSeries.has(gid)) state.expandedSeries.delete(gid);
          else state.expandedSeries.add(gid);
          if (state.view === "browse") renderBrowse();
          else if (state.view === "catalog") renderCatalog();
        }
        return;
      }
      if (act === "toggle-details" || act === "toggle-track-links") {
        if (gid) {
          if (state.expandedDetails.has(gid)) state.expandedDetails.delete(gid);
          else state.expandedDetails.add(gid);
          if (state.view === "browse") renderBrowse();
          else if (state.view === "catalog") renderCatalog();
          else if (state.view === "saved") renderSavedView();
          else if (state.view === "seforim") renderSeforimPdfView();
        }
        return;
      }
      if (act === "expand-series") {
        state.expandedSeries.add(gid);
        if (state.view === "browse") renderBrowse();
        else if (state.view === "catalog") renderCatalog();
        return;
      }
      if (act === "toggle-dups") {
        const dupKey = actBtn.dataset.dupKey;
        if (dupKey) {
          if (state.expandedDups.has(dupKey)) state.expandedDups.delete(dupKey);
          else state.expandedDups.add(dupKey);
          if (state.view === "browse") renderBrowse();
          else if (state.view === "catalog") renderCatalog();
          else if (state.view === "saved") renderSavedView();
          else if (state.view === "seforim") renderSeforimPdfView();
        }
        return;
      }
      if (act === "play-dup" || act === "modal-dup") {
        const dupId = actBtn.dataset.dupId;
        const dupRaw = dupId ? (ITEMS_BY_ID.get(dupId) || DUPS_BY_ID.get(dupId)) : null;
        if (!dupRaw) return;
        const dupItem = { ...dupRaw, _isDup: true };
        if (act === "play-dup" && getPlayableAudioUrl(dupItem)) {
          startAudioQueue([dupItem], 0, `כפילות · ${SOURCES[dupItem.src]?.name || dupItem.src || ""}`);
        } else {
          openMediaModal(dupItem, actBtn.dataset.mode || (dupItem.dr ? "drive" : (dupItem.vi ? "video" : "pdf")), dupItem.gid || null);
        }
        return;
      }
      if (act === "bookmark" && id) {
        if (state.bookmarks.has(id)) state.bookmarks.delete(id);
        else state.bookmarks.add(id);
        saveJSON(LS_KEYS.bookmarks, [...state.bookmarks]);
        el.navSavedCount.textContent = state.bookmarks.size.toLocaleString("he-IL");
        actBtn.classList.toggle("saved", state.bookmarks.has(id));
        actBtn.textContent = state.bookmarks.has(id) ? "★" : "☆";
        actBtn.setAttribute("aria-pressed", String(state.bookmarks.has(id)));
        actBtn.setAttribute("aria-label", state.bookmarks.has(id) ? "הסרה מהשמורים" : "שמירה ללימוד שלי");
        showToast(state.bookmarks.has(id) ? "נשמר בסימניות" : "הוסר מהסימניות");
        if (state.view === "saved") renderSavedView();
        return;
      }
      const it = id ? ITEMS_BY_ID.get(id) : null;
      if (!it) return;
      if (act === "play-audio") startSeriesPlayback(gid || it.gid, it.id);
      else if (act === "play-drive") openMediaModal(it, "drive", gid || it.gid);
      else if (act === "play-video") openMediaModal(it, "video", gid || it.gid);
      else if (act === "open-pdf") openMediaModal(it, "pdf", gid || it.gid);
      else if (act === "share-series") {
        shareLink({ title: it.t, text: `${it.t} — אוצר שיעורי ר' יואל`, hash: `shiur=${encodeURIComponent(it.id)}` });
      }
    });

    el.browseStageContent.addEventListener("toggle", (e) => {
      const det = e.target;
      if (!det || !det.matches || !det.matches("details.series-overlap-archive")) return;
      const ovKey = det.dataset.overlapKey;
      if (!ovKey) return;
      if (det.open) state.expandedSeries.add(ovKey);
      else state.expandedSeries.delete(ovKey);
    }, true);

    // Modal Playlist Clicks & Close
    el.modalSeriesPlaylist.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mpl-id]");
      if (!btn) return;
      const tr = ITEMS_BY_ID.get(btn.dataset.mplId);
      if (tr) openMediaModal(tr, btn.dataset.mplMode, btn.dataset.mplGid);
    });
    el.closeModalBtn.addEventListener("click", () => closeMediaModal(false));
    el.mediaModal.addEventListener("click", (e) => { if (e.target === el.mediaModal) closeMediaModal(false); });
  }

  // =========================================================================
  // VIEW 6 & 7: Submit Archive & Feedback (Google Forms Only)
  // =========================================================================
  function renderGoogleFormMount(mountEl, gfUrl, label) {
    if (!mountEl) return;
    if (!gfUrl) {
      mountEl.innerHTML = `<div class="empty-state"><p>טופס ${escHtml(label)} אינו מוגדר כעת.</p></div>`;
      return;
    }
    const base = gfUrl.split("?")[0];
    const embedSrc = base.includes("viewform") ? `${base}?embedded=true` : gfUrl;
    mountEl.innerHTML = `
      <div class="google-form-head">
        <strong>${escHtml(label)}</strong>
        <a href="${escHtml(base)}" target="_blank" rel="noopener" class="btn-outline btn-sm">פתח טופס בחלון חדש ↗</a>
      </div>
      <iframe class="google-form-iframe" src="${escHtml(embedSrc)}" title="${escHtml(label)}">טוען טופס...</iframe>`;
  }

  function renderSubmitArchiveView() {
    renderGoogleFormMount($("archGoogleFormMount"), SITE_CFG.googleFormArchiveUrl, "טופס הוספת מאגר שיעורים");
  }

  function renderFeedbackView() {
    renderGoogleFormMount($("fbGoogleFormMount"), SITE_CFG.googleFormFeedbackUrl, "טופס יצירת קשר ומשוב");
  }

  function bindCommunityEvents() {
    // Google Forms handles submission natively inside the embedded forms
  }

  // =========================================================================
  // Boot
  // =========================================================================
  function init() {
    applyTheme(state.theme);
    const totalCount = META.uniqueCount || META.totalCount || ITEMS.length;
    const dupCount = META.dupCount || 0;
    const pdfCount = META.pdfCount || ITEMS.filter((it) => !it.dupOf && (it.f || []).includes("pdf")).length;
    el.headerSubStats.textContent = `${totalCount.toLocaleString("he-IL")} שיעורים · ${(META.multiSeriesCount || 0).toLocaleString("he-IL")} סדרות`;
    if (dupCount && el.showDuplicatesCheck?.nextElementSibling) {
      el.showDuplicatesCheck.nextElementSibling.textContent = `הצג גם ${dupCount.toLocaleString("he-IL")} כפילויות זהות ברשימה`;
    }
    el.navTotalCount.textContent = totalCount.toLocaleString("he-IL");
    if (el.navPdfCount) el.navPdfCount.textContent = pdfCount.toLocaleString("he-IL");
    el.navSavedCount.textContent = state.bookmarks.size.toLocaleString("he-IL");
    el.playerSpeedBtn.textContent = `${state.speeds[state.speedIdx]}x`;
    syncPlayerEnhancementUI();
    const savedAuto = loadJSON(LS_KEYS.autoNext, true);
    if (typeof savedAuto === "boolean") el.playerAutoNext.checked = savedAuto;

    state.filtered = ITEMS;
    state.groupedSeries = buildTracksSeriesGroups(ITEMS);
    bindAudioEvents();
    bindEvents();
    syncBrowseFilterPills();
    bindCommunityEvents();
    renderResumeBanner();
    if ((window.location.search && window.location.search.length > 1) || (window.location.hash && window.location.hash.length > 1) || SHORT_PATH_GO_KEYS[window.location.pathname]) {
      applyStateFromLocation();
    } else {
      document.documentElement.classList.remove("boot-deep");
      renderBrowse();
    }
    window.addEventListener("popstate", applyStateFromLocation);
    window.addEventListener("hashchange", applyStateFromLocation);
  }

  init();
})();
