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
  const ALL_DATA_CHUNKS = Object.keys(CHUNKS_META).filter((cid) => !CHUNKS_META[cid]?.aux);

  const ITEMS = [];
  const SEARCH_INDEX = [];
  const ITEMS_BY_ID = new Map();
  const DUPS_BY_ID = new Map();
  const GROUPS_MAP = new Map(); // gid -> ordered array of tracks

  const chapterNumbers = new Map();
  for (let n = 1; n < 400; n++) {
    const rest = n % 100;
    const suffix = rest === 15 ? "טו" : rest === 16 ? "טז" :
      (" יכלמנסעפצ"[Math.floor(rest / 10)] + " אבגדהוזחט"[rest % 10]).trim();
    chapterNumbers.set((" קרש"[Math.floor(n / 100)] + suffix).trim(), n);
  }

  function normSearchText(str) {
    return (str || "")
      .toLowerCase()
      .replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, "")
      .replace(/([א-ת])["'״׳“”‘’`]+(?=[א-ת])/g, "$1")
      .replace(/\btanya\b/g, "תניא")
      .replace(/־/g, " ")
      .replace(/["'״׳”’`\-–_.,:/\\()\[\]]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function chapterNumber(word) {
    return /^\d+$/.test(word) ? Number(word) : chapterNumbers.get(word);
  }

  function catalogSearchText(str) {
    return normSearchText(str).replace(/(^| )פרק ([א-ת]+|\d+)(?= |$)/g, (match, space, word) => {
      const n = chapterNumber(word);
      return n ? space + "פרק#" + n + "#" : match;
    });
  }

  // The structured volume field also identifies recordings spanning several chapters.
  function indexedChapters(volume) {
    const range = /^פרקים (\S+) (\S+)$/.exec(normSearchText(volume));
    if (!range) return catalogSearchText(volume);
    const first = chapterNumber(range[1]);
    const last = chapterNumber(range[2]);
    if (!first || !last || last < first || last - first > 100) return "";
    return Array.from({ length: last - first + 1 }, (_, i) => "פרק#" + (first + i) + "#").join(" ");
  }

  function matchesCatalog(entry, terms) {
    return terms.every(term => entry.text.includes(term));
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
      const otherFields = [it.cat, it.r, it.sec, it.ser, it.ts, it.sub, it.p, it.ma, it.pt,
        it.sy, it.loc, ...(it.mas || []), ...it.y, SOURCES[it.src]?.name];
      const text = [book, volume, title, chapters, ...otherFields.map(field => catalogSearchText(field))].join(" ");
      SEARCH_INDEX.push({ book, volume, title, chapters, text });
      const gid = it.gid || it.id;
      if (!GROUPS_MAP.has(gid)) GROUPS_MAP.set(gid, []);
      GROUPS_MAP.get(gid).push(it);
      touchedGids.add(gid);
      added++;
    }
    touchedGids.forEach((gid) => {
      GROUPS_MAP.get(gid).sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.t.localeCompare(b.t, "he"));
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
    if (!br.cat || (br.cat === "ספרים" && !br.r) || !br.b) return [];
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
    autoNext: "reb_yoel_autonext_v1",
    submittedArchives: "reb_yoel_submitted_archives_v1",
    submittedFeedback: "reb_yoel_submitted_feedback_v1",
  };
  const SITE_CFG = window.SITE_CONFIG || {};

  const LANG_META = {
    yi: { label: "אידיש", cls: "badge-yi" },
    he: { label: 'עברית / לשו"ק', cls: "badge-he" },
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
    return [...arr].sort((a, b) => {
      const ka = drillSortKey(a), kb = drillSortKey(b);
      return ka !== kb ? ka.localeCompare(kb, "en") : a.localeCompare(b, "he");
    });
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

  const HEMSHECH_SAMECH_VOV = 'המשך תרס"ו (ס"ו)';
  const HEMSHECH_AYEN_BEIS = 'המשך תער"ב (ע"ב)';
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

  function numberedBookUnits(value, labels) {
    const match = /^(פרק|פרקים|סימן|סימנים|סעיף|סעיפים)\s+(.+)$/.exec(value);
    if (!match) return [];
    const kind = labels[match[1]];
    if (!kind) return [];
    const numbers = new Set();
    for (const part of match[2].split(/\s*,\s*/)) {
      const range = BOOK_UNIT_RANGE.exec(part.trim());
      if (!range) return [];
      const first = bookUnitNumber(range[1]);
      const last = range[2] ? bookUnitNumber(range[2]) : first;
      if (!first || !last || last < first || last - first > 100) return [];
      for (let n = first; n <= last; n++) numbers.add(n);
    }
    return [...numbers].map(n => `${kind} ${bookNumberLabel(n)}`);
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

  function bookVolumes(it) {
    let units = bookVolumeCache.get(it);
    if (units) return units;
    const volume = it.v || "כללי";
    units = [];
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
    bookVolumeCache.set(it, units);
    return units;
  }

  function bookSections(it, volume = it.v) {
    if (it.b === "ספר המאמרים מלוקט" && volume !== it.v) {
      return (it.mas || [it.ma || it.sec || it.t]).map(label => melukatRecordingSection(it, volume, label));
    }
    let units = bookSectionCache.get(it);
    if (units) return units;
    const section = it.sec || it.t;
    units = it.b === "קונטרסים" ? numberedBookUnits(section, sectionLabels) : [];
    if (!units.length) units = it.mas || [it.ma || section];
    units = units.map(label => it.b === "ספר המאמרים מלוקט"
      ? melukatRecordingSection(it, it.v, label) : printedSection(it.b, label, it.v));
    bookSectionCache.set(it, units);
    return units;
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
        const sorted = [...pairArr].sort((a, b) => (a.sd === "B" ? 1 : 0) - (b.sd === "B" ? 1 : 0));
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
      map.get(a).order - map.get(b).order || bookContentsSortKey(a).localeCompare(bookContentsSortKey(b), "en") || a.localeCompare(b, "he"));
    return { map, labels };
  }

  // Persistent User Data
  function loadJSON(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k) || "null") || fallback; } catch { return fallback; }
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
      ma: null,
      v: null,
      sec: null,
      stageFilter: "",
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
    expandedDups: new Set(),
    pdfLang: "all",
    page: 1,
    pageSize: 28,
    filtered: ITEMS,
    groupedSeries: [],

    queue: [],
    queueIndex: -1,
    queueSeriesName: "",
    currentTrackId: null,
    activeModalShiurId: null,
    urlShiurId: null,
    speeds: [1, 1.25, 1.5, 1.75, 2],
    speedIdx: Math.min(4, Math.max(0, Number(loadJSON(LS_KEYS.speed, 0)) || 0)),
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
    browseOpenInCatalogBtn: $("browseOpenInCatalogBtn"),
    browseHeroDock: $("browseHeroDock"),
    breadcrumbBar: $("breadcrumbBar"),
    browseBreadcrumbs: $("browseBreadcrumbs"),
    browseBackBtn: $("browseBackBtn"),
    browseStepKicker: $("browseStepKicker"),
    browseStepTitle: $("browseStepTitle"),
    browseStepSub: $("browseStepSub"),
    browseStepTools: $("browseStepTools"),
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
  function showToast(msg) {
    if (!el.appToast) return;
    el.appToast.textContent = msg;
    el.appToast.classList.remove("hidden");
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => el.appToast?.classList.add("hidden"), 2300);
  }

  const IS_FILE_PROTOCOL = window.location.protocol === "file:";

  function buildShareUrl(paramStr) {
    const clean = (paramStr || "").replace(/^[?#]+/, "");
    const base = window.location.href.split("#")[0].split("?")[0];
    if (!clean) return base;
    return IS_FILE_PROTOCOL ? `${base}#${clean}` : `${base}?${clean}`;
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
  function getLangBadges(it) {
    return (it.l || []).map((c) => {
      const m = LANG_META[c] || { label: c, cls: "" };
      return `<span class="badge ${m.cls}">${escHtml(m.label)}</span>`;
    }).join("");
  }
  function getDirectDownloadUrl(it) {
    if (it.au) return it.au;
    if (it.dl) return it.dl;
    const drv = it.dr || it.pd || "";
    if (drv.includes("drive.google.com/file/d/")) {
      const m = drv.match(/\/file\/d\/([^/?]+)(?:\/preview\?resourcekey=([^&]+))?/);
      if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}${m[2] ? `&resourcekey=${m[2]}` : ""}`;
    }
    return (it.vi && !it.vi.startsWith("yt:") ? it.vi : "") || it.pd || it.pg || "";
  }
  function getSourceUrl(it) {
    return (it && (it.pg || SOURCES[it.src]?.url || getDirectDownloadUrl(it))) || "";
  }
  function showAudioError(it, customMsg = "") {
    if (!it || !el.playerErrorBanner) return;
    const srcName = SOURCES[it.src]?.name || it.src || "המקור";
    const srcUrl = getSourceUrl(it);
    const dlUrl = getDirectDownloadUrl(it);
    el.playerErrorMsg.textContent = customMsg || `הדפדפן לא הצליח לטעון את השמע ישירות מ-${srcName}. ניתן לנגן בדף המקור או להוריד:`;
    if (el.playerErrorSourceLink) {
      el.playerErrorSourceLink.href = srcUrl || "#";
      el.playerErrorSourceLink.classList.toggle("hidden", !srcUrl);
    }
    if (el.playerErrorDownloadLink) {
      el.playerErrorDownloadLink.href = dlUrl || "#";
      el.playerErrorDownloadLink.classList.toggle("hidden", !dlUrl);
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
      tracks.sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.t.localeCompare(b.t, "he"));
      groups.push({ gid: scope ? `${scope}:${gid}` : gid, first: tracks[0], tracks, scoped: !!scope });
    });
    return groups;
  }

  // =========================================================================
  // Theme & View Navigation
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    saveJSON(LS_KEYS.theme, theme);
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
      if (br.lang !== "all") p.set("lang", br.lang);
      if (br.fmt !== "all") p.set("fmt", br.fmt);
      if (br.cat) p.set("cat", br.cat);
      if (br.r) p.set("r", br.r);
      if (br.b) p.set("b", br.b);
      if (br.tanyaMode === "cycle") p.set("tm", "cycle");
      if (br.bookMode === "maamar" || (br.cat === "ספרים" && (br.bookMode === "vol" || br.v || br.sec))) p.set("bm", br.bookMode);
      if (br.ts) p.set("ts", br.ts);
      if (br.ma) p.set("ma", br.ma);
      if (br.v) p.set("v", br.v);
      if (br.sec) p.set("sec", br.sec);
      if (br.includeParshaBooks) p.set("cp", "1");
    }
    if (state.urlShiurId) p.set("shiur", state.urlShiurId);
    return p.toString();
  }

  function syncUrlState(push = true) {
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
      const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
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
    const shiurId = p.get("shiur");
    const hasExplicitBrowseCtx = p.has("cat") || p.has("r") || p.has("b") || p.has("v") || p.has("sec") || p.get("view") === "catalog";

    if (!shiurId && el.mediaModal && !el.mediaModal.classList.contains("hidden")) {
      closeMediaModal(true);
    }

    let resolvedItem = null;
    if (shiurId) {
      try { await ensureItemsByIds([shiurId]); } catch {}
      if (myRoute !== _routeToken) return;
      resolvedItem = ITEMS_BY_ID.get(shiurId) || null;
    }

    _suppressUrlSync = true;
    try {
      const view = p.get("view") || "browse";
      if (resolvedItem && !hasExplicitBrowseCtx) {
        Object.assign(state.browse, {
          lang: "all", fmt: "all",
          cat: resolvedItem.cat || null, r: resolvedItem.r || null, b: resolvedItem.b || null,
          tanyaMode: "perek", bookMode: "vol", ts: null, ma: null,
          v: resolvedItem.v || null, sec: resolvedItem.sec || null, stageFilter: "", includeParshaBooks: false,
        });
        syncBrowseFilterPills();
        switchView("browse");
      } else if (view === "browse") {
        Object.assign(state.browse, {
          lang: p.get("lang") || "all",
          fmt: p.get("fmt") || "all",
          cat: p.get("cat") || null,
          r: p.get("r") || null,
          b: p.get("b") || null,
          tanyaMode: p.get("tm") || "perek",
          bookMode: p.get("bm") || (p.has("v") || p.has("sec") ? "vol" : "toc"),
          ts: p.get("ts") || null,
          ma: p.get("ma") || null,
          v: p.get("v") || null,
          sec: p.get("sec") || null,
          stageFilter: "",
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
            cat: p.get("cat") || "all",
            rebbe: p.get("r") || "all",
            book: p.get("b") || "all",
            toc: p.get("cat") === "ספרים" && p.has("b") && p.get("bm") === "toc",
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
          el.filtersSidebar.querySelectorAll(".ym-btn").forEach((b) => b.classList.toggle("active", b.dataset.ym === state.filters.yearMode));
          document.querySelectorAll(".vm-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.catalogMode));
          applyCatalogFilters(false, true);
        } else if (view === "seforim") {
          state.pdfLang = p.get("pdflang") || "all";
          el.pdfLangFilterPills.querySelectorAll(".pill-filter").forEach((b) => b.classList.toggle("active", b.dataset.pdflang === state.pdfLang));
        }
        switchView(view);
      }

      if (resolvedItem) {
        if (resolvedItem.au) {
          const seconds = /^\d+$/.test(p.get("t") || "") ? Number(p.get("t")) : null;
          startSeriesPlayback(resolvedItem.gid, resolvedItem.id, { fromUrl: true, startAt: seconds });
        }
        else if (resolvedItem.dr) openMediaModal(resolvedItem, "drive", resolvedItem.gid, { fromUrl: true });
        else if (resolvedItem.vi) openMediaModal(resolvedItem, "video", resolvedItem.gid, { fromUrl: true });
        else if (resolvedItem.pd) openMediaModal(resolvedItem, "pdf", resolvedItem.gid, { fromUrl: true });
      }
    } finally {
      _suppressUrlSync = false;
    }
    if (!IS_FILE_PROTOCOL && window.location.hash && !window.location.search) {
      syncUrlState(false);
    }
  }

  function syncBrowseFilterPills() {
    el.browseLangPills.querySelectorAll(".mini-pill").forEach((b) => b.classList.toggle("active", b.dataset.blang === state.browse.lang));
    el.browseFmtPills.querySelectorAll(".mini-pill").forEach((b) => b.classList.toggle("active", b.dataset.bfmt === state.browse.fmt));
    const { lang, fmt } = state.browse;
    const isFiltered = lang !== "all" || fmt !== "all";
    const lTxt = lang === "all" ? "כל השפות" : (LANG_META[lang]?.label || lang);
    const fTxt = fmt === "all" ? "הכל" : (FMT_META[fmt]?.label || fmt);
    if (el.browseFiltersSummary) {
      el.browseFiltersSummary.textContent = isFiltered ? `סינון: ${lTxt} · ${fTxt}` : "שפה וסוג מדיה";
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
      sec.classList.toggle("hidden", k !== viewName);
      sec.classList.toggle("active", k === viewName);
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
      if (lang !== "all" && !(it.l || []).includes(lang)) return false;
      if (fmt !== "all" && !(it.f || []).includes(fmt)) return false;
      return true;
    });
  }

  function renderBrowseBreadcrumbs() {
    const br = state.browse;
    const crumbs = [{ label: "ראשי", level: "root" }];
    if (br.cat) crumbs.push({ label: br.cat, level: "cat" });
    if (br.r) crumbs.push({ label: br.r, level: "rebbe" });
    if (br.b) crumbs.push({ label: br.b, level: "book" });
    if (br.b && br.b.startsWith("תניא") && br.tanyaMode === "cycle" && br.ts) {
      crumbs.push({ label: br.ts, level: "ts" });
    } else if (br.b && !br.b.startsWith("תניא") && br.bookMode === "maamar" && br.ma) {
      crumbs.push({ label: br.ma, level: "ma" });
    } else {
      if (br.v) crumbs.push({ label: br.v, level: "vol" });
      if (br.sec) crumbs.push({ label: br.sec, level: "sec" });
    }

    el.browseBreadcrumbs.innerHTML = crumbs.map((c, idx) => {
      const isLast = idx === crumbs.length - 1;
      const sep = idx > 0 ? `<span class="crumb-sep">›</span>` : "";
      return `${sep}<button type="button" class="crumb-btn ${isLast ? "current" : ""}" data-crumb="${c.level}" ${isLast ? "disabled" : ""}>${escHtml(c.label)}</button>`;
    }).join("");

    const hasDepth = !!(br.cat || br.r || br.b || br.ts || br.ma || br.v || br.sec);
    el.breadcrumbBar?.classList.toggle("hidden", !hasDepth);
    el.browseBackBtn.classList.toggle("hidden", !hasDepth);
    el.browseOpenInCatalogBtn.classList.toggle("hidden", !br.cat);
  }

  function goBrowseBack() {
    const br = state.browse;
    br.stageFilter = "";
    if (br.sec) { br.sec = null; }
    else if (br.ma) { br.ma = null; }
    else if (br.v) { br.v = null; }
    else if (br.ts) { br.ts = null; }
    else if (br.b) { br.b = null; br.ma = null; br.bookMode = "toc"; br.includeParshaBooks = false; }
    else if (br.r) { br.r = null; }
    else if (br.cat) { br.cat = null; }
    renderBrowse();
    syncUrlState(true);
  }

  function jumpBrowseCrumb(level) {
    const br = state.browse;
    br.stageFilter = "";
    if (level === "root") {
      br.cat = br.r = br.b = br.ts = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.includeParshaBooks = false;
    } else if (level === "cat") {
      br.r = br.b = br.ts = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.includeParshaBooks = false;
    } else if (level === "rebbe") {
      br.b = br.ts = br.ma = br.v = br.sec = null;
      br.bookMode = "toc";
      br.includeParshaBooks = false;
    } else if (level === "book") {
      br.ts = br.ma = br.v = br.sec = null;
      br.includeParshaBooks = false;
    } else if (level === "ts" || level === "vol" || level === "ma") {
      br.sec = null;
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
          <h3>אין שיעורים התואמים את סינון השפה/מדיה במדור זה</h3>
          <p>לחץ על "כל השפות" / "הכל" למעלה כדי לראות את כל השיעורים.</p>
          <button type="button" class="btn-primary" id="browseResetFiltersBtn">איפוס סינון</button>
        </div>`;
      return;
    }
    const home = !state.browse.cat;
    const unavailable = opts.contents ? cards.filter(card => card.disabled).length : 0;
    const unavailableLabel = () => `${showUnavailableBookUnits ? "הסתר" : "הצג"} פריטים ללא שיעורים (${unavailable})`;
    const toggle = unavailable
      ? `<button type="button" class="mini-pill contents-availability" aria-controls="bookContentsGrid" aria-expanded="${showUnavailableBookUnits}">${unavailableLabel()}</button>`
      : "";
    el.browseStageContent.innerHTML = `${toggle}<div ${opts.contents ? 'id="bookContentsGrid"' : ""} class="step-grid ${home ? "category-index" : ""} ${opts.compact ? "compact-grid" : ""} ${opts.contents ? "contents-grid" : ""} ${unavailable && !showUnavailableBookUnits ? "hide-unavailable" : ""}">${cards.map((c, i) => `
      ${c.supplementary && !cards[i - 1]?.supplementary ? '<h3 class="contents-supplement">הקלטות נוספות בארכיון</h3>' : ""}
      <button type="button" class="step-card" data-step-action="${c.action}" data-step-val="${escHtml(c.val)}"${c.disabled ? " disabled" : ""}>
        <span class="step-card-body">
          ${c.printedNumber ? `<span class="contents-numbered-title"><span class="contents-number">${escHtml(c.printedNumber)}.</span><span class="step-card-title">${escHtml(c.title)}</span></span>` : `<span class="step-card-title">${escHtml(c.title)}</span>`}
          ${c.sub ? `<span class="step-card-sub">${escHtml(c.sub)}</span>` : ""}
          ${c.desc ? `<span class="step-card-desc">${escHtml(c.desc)}</span>` : ""}
          <span class="step-card-count">${escHtml(c.badge || "")}${!home && c.foot ? `${c.badge ? " · " : ""}<span class="step-card-foot"><span>${escHtml(c.foot)}</span></span>` : ""}</span>
        </span>
        ${c.disabled ? '<span class="contents-unavailable-label">ללא שיעורים</span>' : '<span class="step-card-arrow" aria-hidden="true">←</span>'}
      </button>`).join("")}</div>`;
    const availabilityButton = el.browseStageContent.querySelector(".contents-availability");
    availabilityButton?.addEventListener("click", () => {
      showUnavailableBookUnits = !showUnavailableBookUnits;
      availabilityButton.setAttribute("aria-expanded", String(showUnavailableBookUnits));
      availabilityButton.textContent = unavailableLabel();
      availabilityButton.nextElementSibling.classList.toggle("hide-unavailable", !showUnavailableBookUnits);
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

  let _stageFilterNeeded = false;
  let _browseLoadToken = 0;
  function renderBrowse() {
    placeSearch();
    el.browseHeroDock.classList.toggle("hidden", !!state.browse.cat);
    renderBrowseBreadcrumbs();
    const br = state.browse;
    el.browseStepTools.innerHTML = "";
    _stageFilterNeeded = false;
    if (el.stageFilterInput.value !== br.stageFilter) el.stageFilterInput.value = br.stageFilter;

    // Stages 1-3 render instantaneously from tiny boot.js STAGE_ROLLUPS; Stage 4+ loads only that book's chunk!
    const missingChunks = getMissingBrowseChunks(br);
    if (missingChunks.length) {
      const myToken = ++_browseLoadToken;
      el.stageFilterInput.classList.add("hidden");
      el.browseStepKicker.textContent = `טוען — ${br.b || br.cat || ""}`;
      el.browseStepTitle.textContent = br.b || br.cat || "טוען שיעורים...";
      el.browseStepSub.textContent = "טוען את שיעורי המדור...";
      el.browseStageContent.innerHTML = `
        <div class="chunk-loading-box">
          <div class="loading-spinner"></div>
          <div><strong>טוען את שיעורי ${escHtml(br.b || br.cat || "המדור")}...</strong></div>
        </div>`;
      Promise.all(missingChunks.map((cid) => loadChunk(cid)))
        .then(() => {
          if (myToken === _browseLoadToken && state.view === "browse") renderBrowse();
        })
        .catch(() => {
          if (myToken === _browseLoadToken) {
            el.browseStageContent.innerHTML = `<div class="empty-state"><h3>שגיאה בטעינת השיעורים</h3><p>אנא בדוק את החיבור ונסה לרענן.</p></div>`;
          }
        });
      return;
    }

    const pool = getBrowsePool();
    try {
      renderBrowseStage(pool, br);
    } finally {
      el.stageFilterInput.classList.toggle("hidden", !_stageFilterNeeded);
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
        "חזרות והתוועדויות": ["חזרות והתוועדויות", "חזרות על דברי הרבי והתוועדויות ר׳ יואל"],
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
          badge: `${count.toLocaleString("he-IL")} שיעורים`,
          title: labels[cat]?.[0] || info.title || cat,
          desc: labels[cat]?.[1] || info.desc || "",
          foot: `${seriesCnt.toLocaleString("he-IL")} סדרות ופריטים`,
        };
      }).filter((c) => !c.badge.startsWith("0 "));
      renderStepGrid(cards);
      return;
    }

    const catPool = pool.filter((x) => x.cat === br.cat);

    // STAGE 2 in ספרים: Pick Rebbe
    if (br.cat === "ספרים" && !br.r) {
      el.browseStepKicker.textContent = "";
      el.browseStepTitle.textContent = "ספרי רבותינו נשיאינו";
      el.browseStepSub.textContent = "עיון לפי מחבר";

      const cards = REBBE_ORDER.map((rb) => {
        let count = 0;
        let seriesCnt = 0;
        if (useRollup) {
          [count, seriesCnt] = sumRollupStats((row) => row.cat === "ספרים" && row.r === rb, br.lang, br.fmt);
        } else {
          const sub = catPool.filter((x) => x.r === rb);
          count = countLogicalLessons(sub);
          seriesCnt = new Set(sub.map((x) => x.gid)).size;
        }
        const info = REBBE_INFO[rb] || {};
        const bkCnt = (BOOKS_BY_REBBE[rb] || []).length;
        return {
          action: "pick-rebbe",
          val: rb,
          icon: "👑",
          badge: `${count.toLocaleString("he-IL")} שיעורים`,
          title: info.title || rb,
          sub: info.sub || "",
          desc: info.desc || "",
          foot: `${bkCnt === 1 ? "ספר 1" : bkCnt + " ספרים"} • ${seriesCnt.toLocaleString("he-IL")} סדרות`,
        };
      }).filter((c) => !c.badge.startsWith("0 "));
      renderStepGrid(cards, { rebbe: true });
      return;
    }

    // STAGE 3 (Pick Book inside Rebbe, or sub-domain inside other Cat)
    if (!br.b) {
      if (br.cat === "ספרים") {
        el.browseStepKicker.textContent = `שלב 3 — ${br.r}`;
        el.browseStepTitle.textContent = `ספרי ${br.r}`;
        el.browseStepSub.textContent = "בחר ספר לעבור לחלקים / פרקים ולסדרות השיעורים";

        const orderedBooks = BOOKS_BY_REBBE[br.r] || [];
        let cards = [];
        let chzCnt = 0;
        if (useRollup) {
          const bookStats = new Map();
          for (const row of STAGE_ROLLUPS) {
            if (row.cat !== "ספרים" || row.r !== br.r) continue;
            const st = row.stats && row.stats[`${br.lang}|${br.fmt}`];
            if (!st) continue;
            const prev = bookStats.get(row.b) || [0, 0];
            bookStats.set(row.b, [prev[0] + st[0], prev[1] + st[1]]);
          }
          const finalBooks = orderedBooks.filter((bk) => bookStats.has(bk));
          bookStats.forEach((_, bk) => { if (!finalBooks.includes(bk)) finalBooks.push(bk); });
          cards = finalBooks.map((bk) => {
            const [cnt, serCnt] = bookStats.get(bk);
            const info = BOOK_INFO[bk] || ["חלק", "מאמר", ""];
            return {
              action: "pick-book",
              val: bk,
              icon: bk.includes("שיחות") ? "📜" : (bk.includes("תניא") ? "📘" : "📕"),
              badge: `${cnt.toLocaleString("he-IL")} שיעורים`,
              title: bk,
              desc: info[2] || "",
              foot: `${serCnt.toLocaleString("he-IL")} סדרות שיעורים`,
            };
          });
          if (br.r === 'כ"ק אדמו"ר') {
            [chzCnt] = sumRollupStats((row) => row.b === 'חזרות על התוועדויות הרבי', br.lang, br.fmt);
          }
        } else {
          const rbPool = catPool.filter((x) => x.r === br.r);
          const presentBooks = new Set(rbPool.map((x) => x.b));
          const finalBooks = orderedBooks.filter((bk) => presentBooks.has(bk));
          presentBooks.forEach((bk) => { if (!finalBooks.includes(bk)) finalBooks.push(bk); });
          cards = finalBooks.map((bk) => {
            const sub = rbPool.filter((x) => x.b === bk);
            const serCnt = new Set(sub.map((x) => x.gid)).size;
            const info = BOOK_INFO[bk] || ["חלק", "מאמר", ""];
            return {
              action: "pick-book",
              val: bk,
              icon: bk.includes("שיחות") ? "📜" : (bk.includes("תניא") ? "📘" : "📕"),
              badge: `${sub.length.toLocaleString("he-IL")} שיעורים`,
              title: bk,
              desc: info[2] || "",
              foot: `${serCnt.toLocaleString("he-IL")} סדרות שיעורים`,
            };
          });
          if (br.r === 'כ"ק אדמו"ר') {
            chzCnt = pool.filter((x) => x.b === 'חזרות על התוועדויות הרבי').length;
          }
        }
        if (br.r === 'כ"ק אדמו"ר' && chzCnt) {
          cards.push({
            action: "jump-chazaros",
            val: "chazaros",
            icon: "🔄",
            badge: `${chzCnt.toLocaleString("he-IL")} הקלטות`,
            title: "חזרות על התוועדויות הרבי",
            sub: "מפי ה'חוזר' ר' יואל",
            desc: "מעבר ישיר להקלטות חזרה משבתות ומועדים לפי שנים",
            foot: "דפדוף לפי שנים",
          });
        }
        renderStepGrid(cards);
      } else {
        // Non-ספרים Category -> Step 2 (pick Chumash / Month / Chazaros vs Farbrengens / Topic Area / PDF group)
        el.browseStepKicker.textContent = `שלב 2 — ${br.cat}`;
        el.browseStepTitle.textContent = `בחר ${CAT_INFO[br.cat]?.nextLabel || "נושא"}`;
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
          foot: `${(serCounts.get(bk) || 0).toLocaleString("he-IL")} סדרות ושיעורים`,
        }));
        renderStepGrid(cards, { compact: sortedBs.length > 6 });
      }
      return;
    }

    // Active pool inside chosen book
    const bookPool = catPool.filter((x) => (!br.r || x.r === br.r) && x.b === br.b);
    const hasMaamarMode = bookHasMultiMaamar(bookPool);

    // Special handling for Tanya dual mode (By Perek OR By Complete Series)
    const isTanya = br.b && br.b.startsWith("תניא");
    if (isTanya && (br.tanyaMode === "cycle" || br.bookMode !== "toc")) {
      renderBookModeTools(!br.ts && !br.v, "סנן פרק או סדרה...", false);
      if (br.tanyaMode === "cycle") {
        if (!br.ts) {
          el.browseStepKicker.textContent = `שלב 4 — ${br.b}`;
          el.browseStepTitle.textContent = "בחר סדרת שיעורים שלמה (מתחילה ועד סוף)";
          el.browseStepSub.textContent = "כל כרטיס מאגד מחזור שיעורים שלם של התניא להאזנה ברצף";

          const tsMap = new Map();
          bookPool.forEach((x) => {
            const k = x.ts || x.ser || "כללי";
            if (!tsMap.has(k)) tsMap.set(k, []);
            tsMap.get(k).push(x);
          });
          const keys = sortValuesClean([...tsMap.keys()]).filter((k) => !br.stageFilter || k.toLowerCase().includes(br.stageFilter.toLowerCase()));
          const cards = keys.map((k) => {
            const arr = tsMap.get(k);
            const langs = [...new Set(arr.flatMap((a) => a.l || []))].map((c) => LANG_META[c]?.label || c).join(" • ");
            return {
              action: "pick-ts",
              val: k,
              icon: "🎬",
              badge: `${arr.length} שיעורים`,
              title: k,
              sub: langs,
              foot: "צפייה בסדרה והאזנה ברצף",
            };
          });
          renderStepGrid(cards, { compact: true });
          return;
        }
        // Inside selected Tanya Series Cycle (br.ts) -> show all lessons grouped in chapter/part order!
        const tsPool = bookPool.filter((x) => (x.ts || x.ser || "כללי") === br.ts);
        tsPool.sort((a, b) => {
          const ka = drillSortKey(a.v), kb = drillSortKey(b.v);
          return ka !== kb ? ka.localeCompare(kb, "en") : (a.ord || 0) - (b.ord || 0) || a.t.localeCompare(b.t, "he");
        });
        el.browseStepKicker.textContent = `סדרה שלמה — ${br.b}`;
        el.browseStepTitle.textContent = br.ts;
        const tsLessonCnt = countLogicalLessons(tsPool);
        el.browseStepSub.textContent = `${tsLessonCnt} שיעורים ברצף — לחץ "נגן סדרה מההתחלה" להאזנה רצופה`;
        renderSeriesList(el.browseStageContent, [{ gid: `ts_${br.b}_${br.ts}`, first: tsPool[0], tracks: tsPool, customTitle: br.ts }], { openAll: true, hidePath: true });
        return;
      }
      // Exact groups include recording ranges and source packages.
      if (!br.v) {
        el.browseStepKicker.textContent = `שלב 4 — ${br.b}`;
        el.browseStepTitle.textContent = "בחר קבוצת הקלטות";
        el.browseStepSub.textContent = "הקבוצות מוצגות לפי שמותיהן בארכיון";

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
      el.browseStepSub.textContent = `נמצאו ${groups.length} סדרות שיעורים שונות (${pLessonCnt} שיעורים סה"כ${pPool.length > pLessonCnt ? `, ${pPool.length} הקלטות` : ""})`;
      renderSeriesList(el.browseStageContent, groups, { openAll: true, hidePath: true });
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
          return ka !== kb ? ka.localeCompare(kb, "en") : a.localeCompare(b, "he");
        });
        renderBookModeTools(maKeys.length > 6, "סנן לפי שם מאמר (לדוג' באתי לגני, פדה בשלום, כי עמך)...", true);

        el.browseStepKicker.textContent = `שלב 4 — ${br.b} (לפי מאמר)`;
        el.browseStepTitle.textContent = "בחר מאמר לצפייה בכל הסדרות עליו";
        el.browseStepSub.textContent = `בחר מתוך ${maKeys.length} מאמרים — כל מאמר מאחד את כל הסדרות השיעורים העוסקות בו`;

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
            foot: `${lCnt.toLocaleString("he-IL")} ${lCnt === 1 ? "שיעור" : "שיעורים ברצף"}`,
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
      el.browseStepSub.textContent = `נמצאו ${numberedGroups.length} ${numberedGroups.length === 1 ? "סדרה" : "סדרות"} על מאמר זה (${maLessonCnt} שיעורים סה"כ) — לחץ להאזנה ברצף`;
      renderSeriesList(el.browseStageContent, numberedGroups, { openAll: numberedGroups.length <= 12, hidePath: true });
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
        return ka !== kb ? ka.localeCompare(kb, "en") : a.localeCompare(b, "he");
      });

      // Auto-advance if only 1 trivial volume exists (like ניגוני חב"ד or ממשנת רבינו)
      if (vols.length === 1) {
        br.v = vols[0];
      } else {
        const lbls = BOOK_INFO[br.b] || ["חלק / פרק", "שיחה / מאמר"];
        el.browseStepKicker.textContent = `שלב 4 — ${br.b}`;
        el.browseStepTitle.textContent = `איזה ${lbls[0]}?`;
        el.browseStepSub.textContent = `בחר מתוך ${vols.length} חלקים וקבצים בתוך ${br.b}`;
        if (br.cat === "ספרים" || hasMaamarMode) renderBookModeTools(vols.length > 10, "סנן ברשימה זו...", hasMaamarMode);
        else if (vols.length > 10) attachStageFilterInput("סנן ברשימה זו...");

        const filteredVols = vols.filter((v) => !br.stageFilter || normSearchText(v).includes(normSearchText(br.stageFilter)));
        const cards = filteredVols.map((v) => ({
          action: "pick-vol",
          val: v,
          icon: "📑",
          badge: `${vMap.get(v).lessons.size.toLocaleString("he-IL")} שיעורים`,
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
        return ka !== kb ? ka.localeCompare(kb, "en") : a.localeCompare(b, "he");
      });

      // Skip Step 5 ONLY when sec === v OR when inside Chazaros / Nigunim / PDF singletons
      const isSingletonCollection =
        secs.length <= 1 ||
        br.cat === "חזרות והתוועדויות" ||
        br.cat === "ניגונים" ||
        br.cat === "ספרים וכתבים (PDF)";

      if (!isSingletonCollection) {
        const lbls = BOOK_INFO[br.b] || ["חלק", "שיחה / מאמר"];
        el.browseStepKicker.textContent = `שלב 5 — ${br.b} › ${br.v}`;
        el.browseStepTitle.textContent = `איזה ${lbls[1]}?`;
        el.browseStepSub.textContent = `בחר מתוך ${secs.length} נושאים/מאמרים כדי לראות את סדרות השיעורים ברצף`;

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
            foot: `${lCnt} ${lCnt === 1 ? "שיעור" : "שיעורים ברצף"}`,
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
    el.browseStepKicker.textContent = `שלב אחרון — סדרות שיעורים ברצף`;
    el.browseStepTitle.textContent = leafTitle;
    el.browseStepSub.textContent = `${seriesGroups.length} ${seriesGroups.length === 1 ? "סדרת שיעורים" : "סדרות שיעורים"} (${leafLessons} שיעורים סה"כ${leafPool.length > leafLessons ? `, ${leafPool.length} הקלטות` : ""}) — בחר סדרה והאזן ברצף`;

    renderSeriesList(el.browseStageContent, seriesGroups, { openAll: seriesGroups.length <= 12, hidePath: true });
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

  function melukatSection(volume, label) {
    const index = melukatVolumes.indexOf(volume);
    const entries = melukatEntries[index];
    if (!entries || !label) return label;
    const normalized = normSearchText(label);
    const exact = entries.filter(([title]) => normSearchText(title) === normalized);
    if (exact.length === 1) return exact[0][0];

    const yearPattern = /(?:^|[\s(–—-])(ת[אשנ][א-ת]{0,2}["״'׳][א-ת])(?=[)\s]|$)/;
    const baseTitle = text => normSearchText(text.replace(yearPattern, ""));
    const discourseTitle = text => baseTitle(text.replace(/\([^()]*\)/g, ""));
    const normalizedYear = text => {
      const year = text.match(yearPattern)?.[1].replace(/["״'׳]/g, "");
      if (year === "תשמד") return "תשדמ";
      if (year === "תשנא") return "תנשא";
      return year;
    };
    // Both openings occur in volume III. The archive also uses the second as a label for the 5742 discourse.
    if (index === 2 && normalized === "זה היום עשה ה תשמב") return melukatContents[2][0];
    const sourceTitle = baseTitle(label);
    const title = melukatAliases[index].get(sourceTitle) || sourceTitle;
    const year = normalizedYear(label);
    const matches = entries.filter(([heading, , previous]) =>
      [baseTitle(heading), discourseTitle(heading), previous && baseTitle(previous)].includes(title)
      && (!year || normalizedYear(heading) === year));
    return matches.length === 1 ? matches[0][0] : label;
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

  function printedSection(book, label, volume) {
    if (book === "תורה אור") return torahOrAliases.get(label) || label;
    if (book === "לקוטי תורה") return likuteiTorahAliases.get(label) || label;
    if (book === "ספר המאמרים מלוקט") return melukatSection(volume, label);
    return label;
  }

  function printedBookContents(book, volume) {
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

  function renderBookContents(br, pool, hasMaamarMode) {
    const isTanya = br.b.startsWith("תניא");
    const byMaamar = br.b === HEMSHECH_SAMECH_VOV || br.b === HEMSHECH_AYEN_BEIS;
    const directToLessons = isTanya || byMaamar || br.b === "דרך מצותיך";
    const [volumeLabel, sectionLabel] = BOOK_INFO[br.b] || ["חלק", "מאמר"];
    const getVolumeOrder = item => byMaamar && !(item.b === HEMSHECH_AYEN_BEIS && item.v.startsWith("סימנים"))
      ? item.mo ?? item.vo
      : item.vo;
    const volumePool = br.v ? pool.filter(item => bookVolumes(item).includes(br.v)
      || (br.b === HEMSHECH_SAMECH_VOV && br.v === 'בסוכות תשבו - ביום השמיני (תרס"ז)'
        && bookVolumes(item).includes('בסוכות תשבו (תרס"ז)'))) : pool;
    const printed = printedBookContents(br.b, br.v);
    let level = !br.v ? groupBookUnits(pool, bookVolumes, getVolumeOrder) : null;
    if (br.v && !br.sec && !directToLessons) {
      const sections = groupBookUnits(volumePool, item => bookSections(item, br.v), bookSectionOrder);
      if (printed || sections.labels.length > 1) level = sections;
    }

    renderBookModeTools(!!level && (printed || level.labels).length > 6, "סנן בתוכן העניינים...", hasMaamarMode && !isTanya);
    el.browseStepKicker.textContent = br.b;
    if (level) {
      el.browseStepTitle.textContent = br.v || "תוכן העניינים";
      el.browseStepSub.textContent = `בחר ${br.v ? sectionLabel : volumeLabel} להצגת השיעורים`;
      const archiveOnly = label => /כללי|ללא ציון|פרקים שונים|כמה פרקים|^כל הפרקים|^שיחות שונות|^שיחות לפי/.test(label);
      const contents = printed || level.labels.filter(label => !archiveOnly(label));
      const printedLabels = new Set(printed);
      const issueFor = label => br.b === "ספר המאמרים מלוקט" ? melukatIssue(br.v, label) : "";
      const labels = contents.filter(label => matchesBookContentsFilter([label, issueFor(label)].filter(Boolean).join(" "), br.stageFilter));
      const onlyMelukatVolumes = br.b === "ספר המאמרים מלוקט" && !br.v;
      const remainder = onlyMelukatVolumes ? [] : level.labels.filter(label => (printed ? !printedLabels.has(label) : archiveOnly(label))
        && matchesBookContentsFilter(label, br.stageFilter));
      const supplementary = new Set(remainder);
      const numberedCount = br.b === HEMSHECH_SAMECH_VOV ? samechVovContents.length
        : br.b === HEMSHECH_AYEN_BEIS ? 56 : 0;
      const cards = [...labels, ...remainder].map(label => {
        const entry = level.map.get(label);
        const tracks = entry?.lessonKeys.size || 0;
        const series = entry?.gids.size || 0;
        const printedPosition = (printed?.indexOf(label) ?? -1) + 1;
        return {
          action: br.v ? "pick-sec" : "pick-vol",
          val: label,
          icon: br.v ? "📖" : "📑",
          disabled: tracks === 0 && !(!br.v && printedBookContents(br.b, label)),
          badge: `${series} ${series === 1 ? "סדרה" : "סדרות"}`,
          supplementary: supplementary.has(label),
          sub: issueFor(label),
          printedNumber: printedPosition > 0 && printedPosition <= numberedCount
            ? bookNumberLabel(printedPosition).replace(/"/g, "") : "",
          title: onlyMelukatVolumes ? label.replace(' (מהדורת קה"ת) — חלק', "").replace(/'$/, "׳") : label,
          foot: `${tracks} ${tracks === 1 ? "שיעור" : "שיעורים"}`,
        };
      });
      if (!cards.length && br.stageFilter) {
        el.browseStageContent.innerHTML = '<div class="empty-state"><h3>אין התאמה בתוכן העניינים</h3></div>';
      } else {
        renderStepGrid(cards, { compact: true, contents: true });
      }
      return;
    }

    const selectedSection = printedSection(br.b, br.sec, br.v);
    const tracks = br.sec ? volumePool.filter(item => bookSections(item, br.v).includes(selectedSection)) : volumePool;
    // Scope playback to the visible lessons while keeping each recording's original ID and order.
    const scope = JSON.stringify(["toc", br.b, br.v, br.sec]);
    const groups = buildTracksSeriesGroups(tracks, scope);
    el.browseStepTitle.textContent = selectedSection || br.v;
    const lessonTotal = countLogicalLessons(tracks);
    const seriesLabel = groups.length === 1 ? "סדרת שיעורים" : "סדרות שיעורים";
    const tracksLabel = lessonTotal === 1 ? "שיעור" : "שיעורים";
    el.browseStepSub.textContent = `${groups.length} ${seriesLabel} (${lessonTotal} ${tracksLabel}${tracks.length > lessonTotal ? `, ${tracks.length} הקלטות` : ""})`;
    const issue = br.b === "ספר המאמרים מלוקט" ? melukatIssue(br.v, selectedSection) : "";
    if (issue) el.browseStepSub.textContent += ` · ${issue}`;
    renderSeriesList(el.browseStageContent, groups, { openAll: isTanya || groups.length <= 12, hidePath: true, showRange: br.b === HEMSHECH_AYEN_BEIS });
  }

  function renderBookModeTools(showFilter, placeholder, hasMaamarMode) {
    const br = state.browse;
    const isTanya = br.b.startsWith("תניא");
    const mode = br.tanyaMode === "cycle" && isTanya ? "cycle" : br.bookMode;
    const button = (value, label, modeAttr = "data-bmode") =>
      `<button type="button" class="tm-btn ${mode === value ? "active" : ""}" aria-pressed="${mode === value}" ${modeAttr}="${value}">${label}</button>`;
    el.browseStepTools.innerHTML = `
      <div class="tanya-mode-switch">
        ${br.cat === "ספרים" ? button("toc", "תוכן העניינים") : ""}
        ${button("vol", br.cat === "ספרים" ? "לפי קבוצות ההקלטה" : "לפי חלקים / חבילות")}
        ${isTanya ? button("cycle", "לפי סדרה שלמה", "data-tmode") : ""}
        ${hasMaamarMode ? button("maamar", "לפי מאמר (מחולק לפי סדרות)") : ""}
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
      html += `<button type="button" class="mini-pill ${br.includeParshaBooks ? "active" : ""}" id="toggleCrossParshaBtn">כלול גם שיחות ומאמרים משאר הספרים</button>`;
    }
    el.browseStepTools.innerHTML = html;
    if (tools.includes("filter")) attachStageFilterInput("סנן מאמרים / שיחות...");
  }

  // =========================================================================
  // Shared Renderer for Sequential Series Cards
  // =========================================================================
  function renderSeriesList(container, groups, opts = {}) {
    if (!groups.length) {
      container.innerHTML = `<div class="empty-state"><h3>לא נמצאו שיעורים תואמים</h3></div>`;
      return;
    }

    const contextualBrowse = !!opts.hidePath;
    const canCollapse = contextualBrowse && groups.length > 1;
    const srcTotal = new Map();
    const srcSeen = new Map();
    if (contextualBrowse) {
      groups.forEach((g) => {
        const k = g.first?.src || "";
        srcTotal.set(k, (srcTotal.get(k) || 0) + 1);
      });
    }

    container.innerHTML = `<div class="series-stack">${groups.map((grp) => {
      if (grp.scoped || grp.customTitle || !GROUPS_MAP.has(grp.gid)) GROUPS_MAP.set(grp.gid, grp.tracks);
      const f = grp.first;
      const tracks = grp.tracks;
      const units = groupTracksIntoLessons(tracks);
      const hasPairs = units.length < tracks.length;
      const isMulti = units.length >= 2;
      const singlePair = units.length === 1 && units[0].type === "pair";
      const isCardOpen = !canCollapse || state.expandedSeries.has(grp.gid);
      const isTrackListExpanded = opts.openAll || state.expandedSeries.has(grp.gid) || units.length <= 5;
      const visibleUnits = isTrackListExpanded ? units : units.slice(0, 3);
      const hiddenCnt = units.length - visibleUnits.length;

      const rawSeriesTitle = grp.customTitle || (isMulti ? (f.ser || f.sec || f.t) : (units[0]?.title || f.t));
      // Some source records name a series only by its number. Lead with the text being studied.
      const numberedSeries = !contextualBrowse && /^סדרה\s*#?\d/.test(rawSeriesTitle);
      let seriesTitle = numberedSeries ? (f.ma || f.sec || f.v || rawSeriesTitle) : rawSeriesTitle;
      if (contextualBrowse) {
        const srcKey = f.src || "";
        const idxForSrc = (srcSeen.get(srcKey) || 0) + 1;
        srcSeen.set(srcKey, idxForSrc);
        const srcShort = getShortSourceName(srcKey);
        seriesTitle = (srcTotal.get(srcKey) || 1) > 1 ? `${srcShort} #${idxForSrc}` : srcShort;
      }

      const pathParts = [f.cat, f.r, f.b, f.v, (f.sec && f.sec !== f.v ? f.sec : "")].filter(Boolean);
      const totalDur = tracks.reduce((acc, t) => acc + (t.d || 0), 0);
      const partialDur = tracks.some(t => !(t.d > 0));
      const hasAu = tracks.some((t) => !!t.au);
      const hasDr = tracks.some((t) => !!t.dr);
      const hasVi = tracks.some((t) => !!t.vi);
      const hasPd = tracks.some((t) => !!t.pd);
      const srcName = SOURCES[f.src]?.name || f.src;
      const cardSrcUrl = getSourceUrl(f);
      const nonAudioBadges = [
        hasVi && !hasAu ? `<span class="badge badge-vid">וידאו</span>` : "",
        hasPd && !hasAu ? `<span class="badge badge-pdf">PDF</span>` : "",
      ].filter(Boolean).join("");
      const yrBadge = f.y?.length ? `<span class="badge badge-year" title="שנת המאמר / התוכן">תוכן: ${escHtml(f.y[0])}</span>` : "";
      const syBadge = f.sy ? `<span class="badge badge-shiur-year" title="שנת אמירת השיעור">שיעור: ${escHtml(f.sy)}</span>` : "";
      const locBadge = f.loc ? `<span class="badge badge-loc" title="ציבור / מקום אמירה">${escHtml(f.loc)}</span>` : "";
      const missingSyBadge = !f.sy ? `<span class="badge badge-unknown" title="שנת אמירת השיעור אינה מצוינת במקור">שנת שיעור: לא ידוע</span>` : "";
      const missingLocBadge = !f.loc ? `<span class="badge badge-unknown" title="ציבור או מקום אמירה אינם מצוינים במקור">ציבור/מקום: לא ידוע</span>` : "";

      // Quick primary play action visible immediately on the card
      let playAllBtn = "";
      if (isMulti) {
        if (hasAu) {
          playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series" data-gid="${escHtml(grp.gid)}">▶ נגן סדרה (${units.length})</button>`;
        } else if (hasDr || hasVi) {
          playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series-modal" data-gid="${escHtml(grp.gid)}">▶ פתח סדרה (${units.length})</button>`;
        }
      } else if (singlePair && hasAu) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-series" data-gid="${escHtml(grp.gid)}">▶ נגן ברצף (A ← B)</button>`;
      } else if (hasAu) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-audio" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">▶ האזן</button>`;
      } else if (hasDr) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-drive" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">▶ האזן (Drive)</button>`;
      } else if (hasVi) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="play-video" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">▶ וידאו</button>`;
      } else if (hasPd) {
        playAllBtn = `<button type="button" class="series-play-all-btn" data-action="open-pdf" data-id="${escHtml(f.id)}" data-gid="${escHtml(grp.gid)}">פתיחת הספר</button>`;
      }

      const countBadge = isMulti
        ? `<span class="badge badge-series badge-series-count">סדרה — ${units.length} שיעורים ברצף${hasPairs ? ` (${tracks.length} הקלטות A/B)` : ""}</span>`
        : (singlePair ? `<span class="badge badge-series badge-series-count">שיעור 1 (מחולק ל-2 הקלטות: A ו-B)</span>` : "");

      const expandBtn = canCollapse
        ? `<button type="button" class="btn-outline btn-sm series-toggle-btn" data-action="toggle-series" data-gid="${escHtml(grp.gid)}" aria-expanded="${isCardOpen}">${isCardOpen ? "סגור פרטים ▴" : "פרטים ▾"}</button>`
        : `<button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(f.id)}" title="העתק קישור ישיר לסדרה">שתף</button>`;

      // Compact summary badges: ONLY known facts cleanly displayed when browsing
      const summaryBadges = contextualBrowse ? `
        ${getLangBadges(f)}
        ${nonAudioBadges}
        ${opts.showRange && f.v.startsWith("סימנים") ? `<span class="badge">טווח: ${escHtml(f.v)}</span>` : ""}
        ${yrBadge}
        ${syBadge}
        ${locBadge}
        ${totalDur > 0 ? `<span class="badge">${partialDur ? "לפחות " : ""}${formatTime(totalDur)}</span>` : ""}
      ` : `
        ${getLangBadges(f)}
        ${opts.showRange && f.v.startsWith("סימנים") ? `<span class="badge">טווח הסדרה: ${escHtml(f.v)}</span>` : ""}
        ${yrBadge}
        ${syBadge}
        ${locBadge}
        ${numberedSeries && rawSeriesTitle !== seriesTitle ? `<span class="badge">${escHtml(rawSeriesTitle)}</span>` : ""}
        ${!isMulti && f.ser && f.ser !== (SOURCES[f.src]?.name) && f.ser !== seriesTitle ? `<span class="badge badge-series">${escHtml(f.ser)}</span>` : ""}
        ${cardSrcUrl
          ? `<a class="badge badge-link ${f.src === "gdrive" ? "badge-gdrive" : ""}" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener" title="עבור לדף המקור של השיעור">מקור: ${escHtml(srcName)} ↗</a>`
          : `<span class="badge ${f.src === "gdrive" ? "badge-gdrive" : ""}">${escHtml(srcName)}</span>`}
        ${totalDur > 0 ? `<span class="badge">${partialDur ? "לפחות " : ""}${formatTime(totalDur)}${partialDur ? " (משך חלקי)" : ""}</span>` : ""}
      `;

      // Extended details panel shown ONLY when expanded (for Browse progressive disclosure)
      const detailsPanel = (contextualBrowse && isCardOpen) ? `
        <div class="series-details-panel">
          <div class="series-details-meta">
            ${rawSeriesTitle && rawSeriesTitle !== seriesTitle ? `<span class="badge">כותרת מקורית: ${escHtml(rawSeriesTitle)}</span>` : ""}
            ${!isMulti && f.ser && f.ser !== (SOURCES[f.src]?.name) && f.ser !== rawSeriesTitle ? `<span class="badge">${escHtml(f.ser)}</span>` : ""}
            ${missingSyBadge}
            ${missingLocBadge}
            ${cardSrcUrl
              ? `<a class="badge badge-link" href="${escHtml(cardSrcUrl)}" target="_blank" rel="noopener">מקור: ${escHtml(srcName)} ↗</a>`
              : `<span class="badge">${escHtml(srcName)}</span>`}
          </div>
          <div class="series-details-tools">
            <button type="button" class="btn-ghost btn-sm" data-action="share-series" data-id="${escHtml(f.id)}">שתף</button>
          </div>
        </div>
      ` : "";

      return `
        <article class="series-card ${canCollapse ? "is-collapsible" : ""} ${isCardOpen ? "is-expanded" : "is-collapsed"}" data-gid="${escHtml(grp.gid)}" data-lesson-count="${units.length}">
          <div class="series-card-head">
            <div class="series-meta-col">
              ${opts.hidePath ? "" : `<div class="series-path-line">${escHtml(pathParts.join(" › "))}</div>`}
              <div class="series-title-row">
                <h3 class="series-title">${escHtml(seriesTitle)}</h3>
                ${countBadge}
              </div>
              <div class="series-badges">${summaryBadges}</div>
            </div>
            <div class="series-head-actions">
              ${playAllBtn}
              ${expandBtn}
            </div>
          </div>

          ${detailsPanel}

          ${isCardOpen ? `
            <div class="series-tracks-list">
              ${visibleUnits.map((u, i) => renderLessonUnitRow(u, i + 1, grp.gid)).join("")}
            </div>
            ${hiddenCnt > 0 ? `<button type="button" class="series-expand-btn" data-action="expand-series" data-gid="${escHtml(grp.gid)}">הצג את כל ${units.length} שיעורי הסדרה (+${hiddenCnt} נוספים) ⌄</button>` : ""}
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
    const prog = state.progress[it.id];
    if (!prog || prog.t <= 15 || (prog.d && prog.t >= prog.d - 20)) return "";
    return `${sidePrefix}המשך מ-${formatTime(prog.t)}`;
  }

  function buildTrackPlayButtons(it, gid, sideLabel = "") {
    const btns = [];
    const suffix = sideLabel ? ` ${sideLabel}` : "";
    if (it.au) btns.push(`<button type="button" class="play-chip-btn" data-action="play-audio" data-id="${escHtml(it.id)}" data-gid="${escHtml(gid || it.gid)}">${sideLabel ? `▶ ${sideLabel}` : "▶ האזן"}</button>`);
    if (it.dr) btns.push(`<button type="button" class="play-chip-btn" data-action="play-drive" data-id="${escHtml(it.id)}" data-gid="${escHtml(gid || it.gid)}">${sideLabel ? `Drive ${sideLabel}` : "▶ האזן (Drive)"}</button>`);
    if (it.vi) btns.push(`<button type="button" class="play-chip-btn gold" data-action="play-video" data-id="${escHtml(it.id)}" data-gid="${escHtml(gid || it.gid)}">וידאו${suffix}</button>`);
    if (it.pd) btns.push(`<button type="button" class="play-chip-btn" data-action="open-pdf" data-id="${escHtml(it.id)}">PDF${suffix ? suffix : " / מסמך"}</button>`);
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
      const srcUrl = d.pg || SOURCES[d.src]?.url || "";
      const dlUrl = getDirectDownloadUrl(d);
      const simStr = d.sim === 100 ? "קישור זהה" : (d.sim ? `התאמת שמע ${d.sim}%` : "זיהוי טביעת קול");
      const sideStr = d._side ? `צד ${d._side === "A" ? "א׳" : "ב׳"} · ` : "";
      const isSaved = state.bookmarks.has(d.id);
      const acts = [];
      if (d.au) acts.push(`<button type="button" class="play-chip-btn" data-action="play-dup" data-dup-id="${escHtml(d.id)}">▶ האזן לכפילות</button>`);
      if (d.dr) acts.push(`<button type="button" class="play-chip-btn" data-action="modal-dup" data-mode="drive" data-dup-id="${escHtml(d.id)}">Drive</button>`);
      if (d.vi) acts.push(`<button type="button" class="play-chip-btn gold" data-action="modal-dup" data-mode="video" data-dup-id="${escHtml(d.id)}">וידאו</button>`);
      if (srcUrl) acts.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">מקור ↗</a>`);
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

  function trackLinks(links) {
    return `<details class="track-links"><summary>פרטים וקישורים</summary><div>${links.join("")}</div></details>`;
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
    btns.push(trackLinks(links));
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
              ${resumeHint ? `<span style="color:var(--gold);font-weight:700">${escHtml(resumeHint)}</span>` : ""}
            </div>
          </div>
        </div>
        <div class="track-actions">${btns.join("")}</div>
        ${dupDrawer}
      </div>`;
  }

  function renderSeriesTrackRow(it, num, gid) {
    const isPlaying = state.currentTrackId === it.id;
    const isSaved = state.bookmarks.has(it.id);
    const dlUrl = getDirectDownloadUrl(it);
    const srcUrl = getSourceUrl(it);
    const resumeHint = trackResumeHint(it);
    const dups = getUnitDuplicates([it]);
    const { btn: dupBtn, drawer: dupDrawer } = renderDuplicatesToggleAndDrawer(it.id, dups);
    const dupBadge = renderDuplicateBadge(it);

    const btns = buildTrackPlayButtons(it, gid);
    if (dupBtn) btns.push(dupBtn);
    const links = [];
    if (srcUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener" title="פתח דף מקור השיעור">מקור ↗</a>`);
    if (dlUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlUrl)}" target="_blank" rel="noopener" title="פתח / הורד קובץ">הורד</a>`);
    links.push(reportLink(it));
    btns.push(trackLinks(links));
    btns.push(`<button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(it.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>`);

    return `
      <div class="series-track-row ${isPlaying ? "playing-now" : ""} ${it.dupOf ? "is-duplicate-row" : ""}">
        <div class="track-main-info">
          <span class="track-num-badge">${num}</span>
          <div class="track-title-col">
            <div class="track-title">${escHtml(it.t)}</div>
            <div class="track-sub-meta">
              ${dupBadge}
              ${it.d > 0 ? `<span>${formatTime(it.d)}</span>` : ""}
              ${it.p ? `<span>${escHtml(it.p)}</span>` : ""}
              ${it.sy ? `<span>שנת השיעור: ${escHtml(it.sy)}</span>` : ""}
              ${it.loc ? `<span>${escHtml(it.loc)}</span>` : ""}
              ${it.ts && !(it.ser || "").includes(it.ts) ? `<span>${escHtml(it.ts)}</span>` : ""}
              ${resumeHint ? `<span style="color:var(--gold);font-weight:700">${escHtml(resumeHint)}</span>` : ""}
            </div>
          </div>
        </div>
        <div class="track-actions">${btns.join("")}</div>
        ${dupDrawer}
      </div>`;
  }

  function renderFlatCards(container, items) {
    if (!items.length) {
      container.innerHTML = `<div class="empty-state"><h3>לא נמצאו פריטים להצגה</h3></div>`;
      return;
    }
    container.innerHTML = items.map((it) => {
      const isSaved = state.bookmarks.has(it.id);
      const dlUrl = getDirectDownloadUrl(it);
      const srcUrl = getSourceUrl(it);
      const srcName = SOURCES[it.src]?.name || it.src;
      const dups = getUnitDuplicates([it]);
      const { btn: dupBtn, drawer: dupDrawer } = renderDuplicatesToggleAndDrawer(it.id, dups);
      const dupBadge = renderDuplicateBadge(it);
      const btns = [];
      if (it.au) btns.push(`<button type="button" class="play-chip-btn" data-action="play-audio" data-id="${escHtml(it.id)}">▶ האזן</button>`);
      if (it.dr) btns.push(`<button type="button" class="play-chip-btn" data-action="play-drive" data-id="${escHtml(it.id)}">▶ האזן (Drive)</button>`);
      if (it.vi) btns.push(`<button type="button" class="play-chip-btn gold" data-action="play-video" data-id="${escHtml(it.id)}">וידאו</button>`);
      if (it.pd) btns.push(`<button type="button" class="play-chip-btn" data-action="open-pdf" data-id="${escHtml(it.id)}">פתיחת הספר</button>`);
      if (dupBtn) btns.push(dupBtn);
      const links = [];
      if (srcUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">מקור ↗</a>`);
      if (dlUrl) links.push(`<a class="btn-ghost btn-sm" href="${escHtml(dlUrl)}" target="_blank" rel="noopener">הורד</a>`);
      links.push(reportLink(it));
      btns.push(trackLinks(links));

      return `
        <article class="track-flat-card ${it.dupOf ? "is-duplicate-row" : ""}">
          <div>
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
              <h3 class="flat-card-title">${escHtml(it.t)}</h3>
              <button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" data-action="bookmark" data-id="${escHtml(it.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "הסרה מהשמורים" : "שמירה ללימוד שלי"}">${isSaved ? "★" : "☆"}</button>
            </div>
            <p class="flat-card-sub">${escHtml([it.r, it.b, it.v, it.sec].filter(Boolean).join(" › "))}</p>
            <div class="series-badges" style="margin-top:8px;">
              ${dupBadge} ${getFormatBadges(it)} ${getLangBadges(it)}
              ${it.y?.length ? `<span class="badge badge-year">תוכן: ${escHtml(it.y[0])}</span>` : ""}
              ${it.sy ? `<span class="badge">שנת השיעור: ${escHtml(it.sy)}</span>` : ""}
              ${it.loc ? `<span class="badge">${escHtml(it.loc)}</span>` : ""}
              ${srcUrl
                ? `<a class="badge badge-link ${it.src === "gdrive" ? "badge-gdrive" : ""}" href="${escHtml(srcUrl)}" target="_blank" rel="noopener">${escHtml(srcName)} ↗</a>`
                : `<span class="badge">${escHtml(srcName)}</span>`}
            </div>
          </div>
          <div class="track-actions">${btns.join("")}</div>
          ${dupDrawer}
        </article>`;
    }).join("");
  }

  // =========================================================================
  // VIEW 2: Search & Faceted Catalog (with Series Grouping)
  // =========================================================================
  let _catalogStreamActive = false;
  function startCatalogChunksStream() {
    if (allDataChunksLoaded()) {
      el.catalogLoadingBar?.classList.add("hidden");
      return;
    }
    if (_catalogStreamActive) return;
    _catalogStreamActive = true;
    const total = ALL_DATA_CHUNKS.length;
    const loadedNow = ALL_DATA_CHUNKS.filter((c) => _loadedChunks.has(c)).length;
    el.catalogLoadingBar?.classList.remove("hidden");
    if (el.catalogLoadingText) {
      el.catalogLoadingText.textContent = `טוען את כל מאגר החיפוש (${loadedNow} מתוך ${total})...`;
    }
    ensureAllChunks((done, tot) => {
      if (el.catalogLoadingText) {
        el.catalogLoadingText.textContent = `טוען את כל מאגר החיפוש (${done} מתוך ${tot})...`;
      }
      if (state.view === "catalog") applyCatalogFilters(false, "none");
    }).then(() => {
      _catalogStreamActive = false;
      el.catalogLoadingBar?.classList.add("hidden");
      if (state.view === "catalog") applyCatalogFilters(false, "none");
    }).catch(() => {
      _catalogStreamActive = false;
      el.catalogLoadingBar?.classList.add("hidden");
    });
  }

  function applyCatalogFilters(resetPage = true, urlMode = "push") {
    const f = state.filters;
    const qNorm = catalogSearchText(f.q);
    const terms = qNorm ? qNorm.split(" ").filter(Boolean) : [];
    const chapter = terms.find(term => term.startsWith("פרק#"));
    const relevance = new Map();

    const out = [];
    for (let i = 0; i < ITEMS.length; i++) {
      const it = ITEMS[i];
      if (!f.showDuplicates && it.dupOf) continue;
      if (f.lang !== "all" && !(it.l || []).includes(f.lang)) continue;
      if (f.format !== "all" && !(it.f || []).includes(f.format)) continue;
      if (f.cat !== "all" && it.cat !== f.cat) continue;
      if (f.rebbe !== "all" && it.r !== f.rebbe) continue;
      if (f.book !== "all" && it.b !== f.book) continue;
      if (f.vol !== "all" && !matchesCatalogBookUnit(it, f.vol, "vol", f.toc)) continue;
      if (f.sec !== "all" && !matchesCatalogBookUnit(it, f.sec, "sec", f.toc)) continue;
      if (f.yearMode === "decades" && f.decade !== "all" && !(it.decs || []).includes(f.decade)) continue;
      if (f.yearMode === "years" && f.year !== "all" && !(it.y || []).includes(f.year)) continue;
      if (f.shiurYear !== "all" && (f.shiurYear === "__unknown__" ? !!it.sy : it.sy !== f.shiurYear)) continue;
      if (f.loc !== "all" && (f.loc === "__unknown__" ? !!it.loc : it.loc !== f.loc)) continue;
      if (f.parsha !== "all" && it.p !== f.parsha) continue;
      if (f.source !== "all" && it.src !== f.source) continue;
      if (terms.length) {
        const entry = SEARCH_INDEX[i];
        if (!matchesCatalog(entry, terms)) continue;
        if (f.sort === "default") {
          let score = terms.filter(term => entry.book.includes(term)).length * 2;
          if (entry.title.includes(qNorm)) score += 3;
          if (entry.book.includes(qNorm)) score += 5;
          if (chapter && entry.chapters.includes(chapter)) score += 8;
          if (chapter && entry.volume === chapter) score += 16;
          relevance.set(it, score);
        }
      }
      out.push(it);
    }

    if (f.sort === "year_asc") out.sort((a, b) => (a.yn || 99999) - (b.yn || 99999) || (a.ord || 0) - (b.ord || 0));
    else if (f.sort === "year_desc") out.sort((a, b) => (b.yn || 0) - (a.yn || 0) || (a.ord || 0) - (b.ord || 0));
    else if (f.sort === "title_asc") out.sort((a, b) => a.t.localeCompare(b.t, "he"));
    else if (f.sort === "dur_desc") out.sort((a, b) => (b.d || 0) - (a.d || 0));
    else if (relevance.size) out.sort((a, b) => relevance.get(b) - relevance.get(a) || a.id.localeCompare(b.id));

    state.filtered = out;
    const scope = f.toc ? JSON.stringify(["catalog-toc", f.book, f.vol, f.sec]) : "";
    state.groupedSeries = buildTracksSeriesGroups(out, scope);
    if (resetPage) state.page = 1;
    if (state.view === "catalog") {
      renderCatalog();
      if (urlMode !== "none" && urlMode !== true) syncUrlState(urlMode === "push");
    }
  }

  function matchesCatalogBookUnit(item, label, key, toc) {
    if (!toc) return item[key === "vol" ? "v" : "sec"] === label;
    if (key === "vol") return bookVolumes(item).includes(label);
    const volumes = item.b === "ספר המאמרים מלוקט" ? bookVolumes(item) : [item.v];
    return volumes.some(volume => bookSections(item, volume).includes(printedSection(item.b, label, volume)));
  }

  function renderSidebarFacets() {
    const f = state.filters;
    const terms = catalogSearchText(f.q).split(" ").filter(Boolean);
    const baseFor = (excludeKey) => ITEMS.filter((it, idx) => {
      if (!f.showDuplicates && it.dupOf) return false;
      if (excludeKey !== "lang" && f.lang !== "all" && !(it.l || []).includes(f.lang)) return false;
      if (excludeKey !== "format" && f.format !== "all" && !(it.f || []).includes(f.format)) return false;
      if (excludeKey !== "cat" && f.cat !== "all" && it.cat !== f.cat) return false;
      if (excludeKey !== "rebbe" && f.rebbe !== "all" && it.r !== f.rebbe) return false;
      if (excludeKey !== "book" && f.book !== "all" && it.b !== f.book) return false;
      if (excludeKey !== "vol" && f.vol !== "all" && !matchesCatalogBookUnit(it, f.vol, "vol", f.toc)) return false;
      if (excludeKey !== "sec" && f.sec !== "all" && !matchesCatalogBookUnit(it, f.sec, "sec", f.toc)) return false;
      if (excludeKey !== "year" && f.yearMode === "decades" && f.decade !== "all" && !(it.decs || []).includes(f.decade)) return false;
      if (excludeKey !== "year" && f.yearMode === "years" && f.year !== "all" && !(it.y || []).includes(f.year)) return false;
      if (excludeKey !== "shiurYear" && f.shiurYear !== "all" && (f.shiurYear === "__unknown__" ? !!it.sy : it.sy !== f.shiurYear)) return false;
      if (excludeKey !== "loc" && f.loc !== "all" && (f.loc === "__unknown__" ? !!it.loc : it.loc !== f.loc)) return false;
      if (excludeKey !== "parsha" && f.parsha !== "all" && it.p !== f.parsha) return false;
      if (excludeKey !== "source" && f.source !== "all" && it.src !== f.source) return false;
      if (!matchesCatalog(SEARCH_INDEX[idx], terms)) return false;
      return true;
    });

    const optBtn = (filterName, val, label, count, curVal) => `
      <button type="button" class="filter-opt-btn ${curVal === val ? "active" : ""}" aria-pressed="${curVal === val}" data-filter="${filterName}" data-val="${escHtml(val)}">
        <span>${escHtml(label)}</span>
        <span class="opt-count">${count.toLocaleString("he-IL")}</span>
      </button>`;

    const lPool = baseFor("lang");
    el.filterLangList.innerHTML =
      optBtn("lang", "all", "כל השפות", lPool.length, f.lang) +
      ["yi", "he"].map((k) => optBtn("lang", k, LANG_META[k].label, lPool.filter((x) => (x.l || []).includes(k)).length, f.lang)).join("");

    const fPool = baseFor("format");
    el.filterFormatList.innerHTML =
      optBtn("format", "all", "הכל", fPool.length, f.format) +
      ["audio", "video", "pdf"].map((k) => optBtn("format", k, FMT_META[k].label, fPool.filter((x) => (x.f || []).includes(k)).length, f.format)).join("");

    const cPool = baseFor("cat");
    el.filterCatList.innerHTML =
      optBtn("cat", "all", "כל המדורים", cPool.length, f.cat) +
      CAT_ORDER.map((c) => {
        const cnt = cPool.filter((x) => x.cat === c).length;
        return cnt ? optBtn("cat", c, c, cnt, f.cat) : "";
      }).join("");

    const rPool = baseFor("rebbe");
    const showRebbe = f.cat === "all" || f.cat === "ספרים";
    el.filterRebbeGroup.classList.toggle("hidden", !showRebbe);
    el.filterRebbeList.innerHTML =
      optBtn("rebbe", "all", "כל רבותינו נשיאינו", rPool.length, f.rebbe) +
      REBBE_ORDER.map((rb) => {
        const cnt = rPool.filter((x) => x.r === rb).length;
        return cnt ? optBtn("rebbe", rb, rb, cnt, f.rebbe) : "";
      }).join("");

    const bPool = baseFor("book");
    const bCnt = new Map();
    bPool.forEach((x) => bCnt.set(x.b, (bCnt.get(x.b) || 0) + 1));
    const bKeys = sortValuesClean([...bCnt.keys()]);
    el.filterBookList.innerHTML =
      optBtn("book", "all", "כל הספרים", bPool.length, f.book) +
      bKeys.map((bk) => optBtn("book", bk, bk, bCnt.get(bk), f.book)).join("");

    if (f.book !== "all") {
      const vPool = baseFor("vol");
      const vCnt = new Map();
      for (const item of vPool) {
        for (const label of new Set(f.toc ? bookVolumes(item) : [item.v])) {
          if (label) vCnt.set(label, (vCnt.get(label) || 0) + 1);
        }
      }
      const vKeys = sortValuesClean([...vCnt.keys()]);
      el.filterVolGroup.classList.toggle("hidden", vKeys.length < 2);
      el.filterVolTitle.textContent = (BOOK_INFO[f.book]?.[0]) || "חלק / פרק";
      el.filterVolList.innerHTML =
        optBtn("vol", "all", "הכל", vPool.length, f.vol) +
        vKeys.map((vk) => optBtn("vol", vk, vk, vCnt.get(vk), f.vol)).join("");
    } else {
      el.filterVolGroup.classList.add("hidden");
      el.filterSecGroup.classList.add("hidden");
    }

    if (f.book !== "all" && f.vol !== "all") {
      const sPool = baseFor("sec");
      const sCnt = new Map();
      for (const item of sPool) {
        for (const label of new Set(f.toc ? bookSections(item, f.vol === "all" ? item.v : f.vol) : [item.sec])) {
          if (label) sCnt.set(label, (sCnt.get(label) || 0) + 1);
        }
      }
      const sKeys = sortValuesClean([...sCnt.keys()]);
      el.filterSecGroup.classList.toggle("hidden", sKeys.length < 2);
      el.filterSecTitle.textContent = (BOOK_INFO[f.book]?.[1]) || "שיחה / מאמר";
      el.filterSecList.innerHTML =
        optBtn("sec", "all", "הכל", sPool.length, f.sec) +
        sKeys.map((sk) => optBtn("sec", sk, sk, sCnt.get(sk), f.sec)).join("");
    } else {
      el.filterSecGroup.classList.add("hidden");
    }

    const yPool = baseFor("year");
    const yCnt = new Map();
    yPool.forEach((x) => (f.yearMode === "decades" ? x.decs : x.y).forEach((v) => yCnt.set(v, (yCnt.get(v) || 0) + 1)));
    const yKeys = sortValuesClean([...yCnt.keys()]);
    el.filterYearList.innerHTML =
      optBtn(f.yearMode === "decades" ? "decade" : "year", "all", "כל השנים", yPool.length, f.yearMode === "decades" ? f.decade : f.year) +
      yKeys.map((yk) => optBtn(f.yearMode === "decades" ? "decade" : "year", yk, yk, yCnt.get(yk), f.yearMode === "decades" ? f.decade : f.year)).join("");

    const syPool = baseFor("shiurYear");
    const syCnt = new Map();
    let syUnk = 0;
    syPool.forEach((x) => { if (x.sy) syCnt.set(x.sy, (syCnt.get(x.sy) || 0) + 1); else syUnk++; });
    const syKeys = sortValuesClean([...syCnt.keys()]);
    if (el.filterShiurYearList) {
      el.filterShiurYearList.innerHTML =
        optBtn("shiurYear", "all", "כל השנים", syPool.length, f.shiurYear) +
        syKeys.map((sk) => optBtn("shiurYear", sk, sk, syCnt.get(sk), f.shiurYear)).join("") +
        (syUnk ? optBtn("shiurYear", "__unknown__", "לא ידוע", syUnk, f.shiurYear) : "");
    }

    const locPool = baseFor("loc");
    const locCnt = new Map();
    let locUnk = 0;
    locPool.forEach((x) => { if (x.loc) locCnt.set(x.loc, (locCnt.get(x.loc) || 0) + 1); else locUnk++; });
    if (el.filterLocList) {
      el.filterLocList.innerHTML =
        optBtn("loc", "all", "כל המקומות והציבורים", locPool.length, f.loc) +
        [...locCnt.entries()].sort((a, b) => b[1] - a[1]).map(([lk, cnt]) => optBtn("loc", lk, lk, cnt, f.loc)).join("") +
        (locUnk ? optBtn("loc", "__unknown__", "לא ידוע", locUnk, f.loc) : "");
    }

    const pPool = baseFor("parsha");
    const pCnt = new Map();
    pPool.forEach((x) => { if (x.p) pCnt.set(x.p, (pCnt.get(x.p) || 0) + 1); });
    const pKeys = sortValuesClean([...pCnt.keys()]);
    el.filterParshaList.innerHTML =
      optBtn("parsha", "all", "כל הפרשיות והמועדים", pPool.length, f.parsha) +
      pKeys.map((pk) => optBtn("parsha", pk, pk, pCnt.get(pk), f.parsha)).join("");

    const sPool = baseFor("source");
    const sCnt = new Map();
    sPool.forEach((x) => sCnt.set(x.src, (sCnt.get(x.src) || 0) + 1));
    el.filterSourceList.innerHTML =
      optBtn("source", "all", "כל המקורות", sPool.length, f.source) +
      [...sCnt.entries()].sort((a, b) => b[1] - a[1]).map(([k, cnt]) => optBtn("source", k, SOURCES[k]?.name || k, cnt, f.source)).join("");
  }

  function renderActiveChips() {
    const f = state.filters;
    const chips = [];
    if (f.q) chips.push(["q", `חיפוש: "${f.q}"`]);
    if (f.lang !== "all") chips.push(["lang", `שפה: ${LANG_META[f.lang]?.label || f.lang}`]);
    if (f.format !== "all") chips.push(["format", `מדיה: ${FMT_META[f.format]?.label || f.format}`]);
    if (f.cat !== "all") chips.push(["cat", `מדור: ${f.cat}`]);
    if (f.rebbe !== "all") chips.push(["rebbe", `אדמו"ר: ${f.rebbe}`]);
    if (f.book !== "all") chips.push(["book", `ספר: ${f.book}`]);
    if (f.vol !== "all") chips.push(["vol", f.toc ? f.vol : `חלק: ${f.vol}`]);
    if (f.sec !== "all") chips.push(["sec", f.toc ? f.sec : `מאמר: ${f.sec}`]);
    if (f.yearMode === "decades" && f.decade !== "all") chips.push(["decade", `שנת תוכן (תקופה): ${f.decade}`]);
    if (f.yearMode === "years" && f.year !== "all") chips.push(["year", `שנת תוכן: ${f.year}`]);
    if (f.shiurYear !== "all") chips.push(["shiurYear", `שנת שיעור: ${f.shiurYear === "__unknown__" ? "לא ידוע" : f.shiurYear}`]);
    if (f.loc !== "all") chips.push(["loc", `ציבור/מקום: ${f.loc === "__unknown__" ? "לא ידוע" : f.loc}`]);
    if (f.parsha !== "all") chips.push(["parsha", `פרשה/מועד: ${f.parsha}`]);
    if (f.source !== "all") chips.push(["source", `מקור: ${SOURCES[f.source]?.name || f.source}`]);
    if (f.showDuplicates) chips.push(["showDuplicates", "🔁 כולל כפילויות זהות"]);

    if (!chips.length) {
      el.activeChipsBar.classList.add("hidden");
      el.activeChipsBar.innerHTML = "";
      return;
    }
    el.activeChipsBar.classList.remove("hidden");
    el.activeChipsBar.innerHTML = chips.map(([k, lbl]) => `
      <span class="active-chip">${escHtml(lbl)} <button type="button" data-clear-chip="${k}" title="הסר">&times;</button></span>
    `).join("") + `<button type="button" class="text-link-btn" id="chipsClearAll">נקה הכל</button>`;
  }

  function renderCatalog() {
    renderSidebarFacets();
    renderActiveChips();

    const listSource = state.catalogMode === "series" ? state.groupedSeries : state.filtered;
    const totalItems = state.filtered.length;
    const totalGroups = state.groupedSeries.length;
    const pageCount = Math.max(1, Math.ceil(listSource.length / state.pageSize));
    if (state.page > pageCount) state.page = pageCount;

    const start = (state.page - 1) * state.pageSize;
    const slice = listSource.slice(start, start + state.pageSize);

    if (totalItems === 0) {
      el.resultsSummary.textContent = "0 תוצאות";
      el.mobileResultsCount.textContent = "0 תוצאות";
      if (el.mobileDrawerDoneBtn) el.mobileDrawerDoneBtn.textContent = "אין תוצאות — חזרה ✕";
      el.resultsList.innerHTML = "";
      el.emptyState.classList.remove("hidden");
      el.paginationBar.innerHTML = "";
      return;
    }

    el.emptyState.classList.add("hidden");
    const totalLessons = countLogicalLessons(state.filtered);
    const lessonsSummaryNote = totalItems > totalLessons ? ` (${totalLessons.toLocaleString("he-IL")} שיעורים, ${totalItems.toLocaleString("he-IL")} הקלטות)` : ` (${totalLessons.toLocaleString("he-IL")} שיעורים סה"כ)`;
    const summaryText = state.catalogMode === "series"
      ? `מציג ${start + 1}–${start + slice.length} מתוך ${totalGroups.toLocaleString("he-IL")} סדרות ופריטים${lessonsSummaryNote}`
      : `מציג ${start + 1}–${start + slice.length} מתוך ${totalItems.toLocaleString("he-IL")} הקלטות`;
    el.resultsSummary.textContent = summaryText;
    el.mobileResultsCount.textContent = `${totalItems.toLocaleString("he-IL")} שיעורים`;
    if (el.mobileDrawerDoneBtn) el.mobileDrawerDoneBtn.textContent = `הצג ${totalItems.toLocaleString("he-IL")} שיעורים ✓`;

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
      html += `<button type="button" class="page-btn ${p === state.page ? "active" : ""}" data-page="${p}">${p}</button>`;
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
    const terms = catalogSearchText($("pdfSearchInput").value).split(" ").filter(Boolean);
    const pdfs = ITEMS.filter((it, idx) => !it.dupOf && (it.f || []).includes("pdf") && (state.pdfLang === "all" || (it.pl || []).includes(state.pdfLang) || (it.l || []).includes(state.pdfLang)) && matchesCatalog(SEARCH_INDEX[idx], terms));
    renderFlatCards(el.seforimPdfGrid, pdfs);
  }

  function renderSavedView() {
    el.navSavedCount.textContent = state.bookmarks.size.toLocaleString("he-IL");
    el.clearHistoryBtn.hidden = state.history.length === 0;
    const neededIds = [...new Set([...state.bookmarks, ...state.history])].filter((id) => id && !ITEMS_BY_ID.has(id));
    if (neededIds.length && ALL_DATA_CHUNKS.length) {
      el.bookmarksList.innerHTML = `<div class="chunk-loading-box"><div class="loading-spinner"></div><div><strong>טוען פריטים שמורים...</strong></div></div>`;
      ensureItemsByIds(neededIds).then(() => {
        if (state.view === "saved") renderSavedView();
      }).catch(() => {});
      return;
    }
    const bmItems = [...state.bookmarks].map((id) => ITEMS_BY_ID.get(id)).filter(Boolean);
    renderFlatCards(el.bookmarksList, bmItems);
    const histItems = state.history.map((id) => ITEMS_BY_ID.get(id)).filter(Boolean);
    renderFlatCards(el.historyList, histItems);
    if (!bmItems.length) el.bookmarksList.innerHTML = '<div class="empty-state"><h3>עדיין לא נשמרו שיעורים</h3><p>בחרו בכוכב שליד שיעור כדי לחזור אליו כאן.</p></div>';
    if (!histItems.length) el.historyList.innerHTML = '<div class="empty-state"><h3>טרם נפתחו שיעורים</h3><p>לאחר פתיחת שיעור הוא יופיע כאן להמשך הלימוד.</p></div>';
  }

  function resumePosition(id) {
    const progress = state.progress[id];
    return progress?.t > 5 && (!progress.d || progress.t < progress.d - 10) ? progress.t : 0;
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
    const time = last.au ? resumePosition(last.id) : 0;
    el.resumeBanner.classList.remove("hidden");
    el.resumeBanner.innerHTML = `
      <div>
        <strong>${time ? "להמשך ההאזנה" : "נפתח לאחרונה"}</strong>
        <span>${escHtml(last.t)}${time ? " · " + formatTime(time) : ""}</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" class="btn-primary btn-sm" id="resumePlayBtn">${time ? "המשך האזנה" : "פתח שוב"}</button>
        <button type="button" class="btn-ghost btn-sm" id="dismissResumeBtn">סגור</button>
      </div>`;
    $("resumePlayBtn")?.addEventListener("click", async () => {
      if (!last.au) {
        openMediaModal(last, last.dr ? "drive" : last.vi ? "video" : "pdf");
        return;
      }
      if (session?.id === lastId && Array.isArray(session.trackIds)) {
        try { await ensureItemsByIds(session.trackIds); } catch {}
        const tracks = session.trackIds.map(id => ITEMS_BY_ID.get(id)).filter(track => track?.au);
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
    const audioTracks = rawTracks.filter((t) => !!t.au && (!t.dupOf || t.id === startTrackId));
    if (!audioTracks.length) {
      // Fallback: Drive / Video series modal
      const target = (startTrackId && ITEMS_BY_ID.get(startTrackId)) || rawTracks[0];
      if (target) openMediaModal(target, target.dr ? "drive" : (target.vi ? "video" : "pdf"), gid, opts);
      return;
    }
    let idx = startTrackId ? audioTracks.findIndex((t) => t.id === startTrackId) : 0;
    if (idx < 0) idx = 0;
    const serLabel = audioTracks[0].ser || audioTracks[0].sec || audioTracks[0].b;
    startAudioQueue(audioTracks, idx, serLabel, opts);
  }

  let listeningContextSaved = false;
  function startAudioQueue(tracks, idx, seriesLabel = "", opts = {}) {
    if (!tracks.length || !tracks[idx]?.au) return;
    listeningContextSaved = false;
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
    el.playerTitle.textContent = (it.dupOf || it._isDup ? "[כפילות] " : "") + it.t;
    const qNote = tracks.length > 1 ? ` • שיעור ${idx + 1} מתוך ${tracks.length} בסדרה${seriesLabel ? ` (${seriesLabel})` : ""}` : "";
    el.playerSub.textContent = (it.dupOf || it._isDup ? "כפילות • " : "") + (SOURCES[it.src]?.name || it.src) + qNote;
    const srcUrl = getSourceUrl(it);
    const dlUrl = getDirectDownloadUrl(it);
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
    el.nativeAudio.src = it.au;
    el.nativeAudio.playbackRate = state.speeds[state.speedIdx];
    const startAt = opts.startAt ?? resumePosition(it.id);
    el.nativeAudio.onloadedmetadata = () => {
      try {
        if (startAt > 0 && startAt < el.nativeAudio.duration) {
          el.nativeAudio.currentTime = startAt;
        }
      } catch {}
      el.playerDuration.textContent = formatTime(el.nativeAudio.duration || it.d);
    };
    el.playerPlayPauseBtn.textContent = "⏳";
    const playPromise = el.nativeAudio.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.then(() => {
        el.playerErrorBanner?.classList.add("hidden");
        if (!el.nativeAudio.paused) el.playerPlayPauseBtn.textContent = "⏸";
      }).catch((err) => {
        if (err && err.name === "AbortError") return;
        el.playerPlayPauseBtn.textContent = "▶";
        if (el.nativeAudio.error || (err && err.name === "NotSupportedError")) {
          showAudioError(it);
        }
      });
    }
    pushHistory(it.id);

    // Register Smartphone Lock-Screen / Media Key Controls
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: it.t,
          artist: 'הגה"ח רבי יואל כהן ע"ה',
          album: [it.b, it.sec || it.v].filter(Boolean).join(" › "),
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

  function bindAudioEvents() {
    el.nativeAudio.addEventListener("timeupdate", () => {
      const cur = el.nativeAudio.currentTime || 0;
      const dur = isFinite(el.nativeAudio.duration) ? el.nativeAudio.duration : 0;
      el.playerCurrentTime.textContent = formatTime(cur);
      el.playerDuration.textContent = formatTime(dur);
      const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
      el.playerSeek.value = pct;
      if (el.playerProgressFill) el.playerProgressFill.style.width = `${pct}%`;
      if (state.currentTrackId && !el.nativeAudio.seeking && !el.nativeAudio.paused && cur >= 6 &&
          (!listeningContextSaved || Math.abs(cur - (state.progress[state.currentTrackId]?.t || 0)) >= 5)) {
        if (!listeningContextSaved) {
          saveJSON(LS_KEYS.listeningSession, {
            id: state.currentTrackId, trackIds: state.queue.map(track => track.id), seriesLabel: state.queueSeriesName,
          });
          listeningContextSaved = true;
        }
        state.progress[state.currentTrackId] = { t: Math.floor(cur), d: Math.floor(dur) };
        saveJSON(LS_KEYS.progress, state.progress);
      }
    });
    el.nativeAudio.addEventListener("playing", () => {
      el.playerErrorBanner?.classList.add("hidden");
      el.playerPlayPauseBtn.textContent = "⏸";
    });
    el.nativeAudio.addEventListener("pause", () => {
      el.playerPlayPauseBtn.textContent = "▶";
    });
    el.nativeAudio.addEventListener("waiting", () => {
      if (!el.nativeAudio.paused) el.playerPlayPauseBtn.textContent = "⏳";
    });
    el.nativeAudio.addEventListener("error", () => {
      if (!el.nativeAudio.getAttribute("src")) return;
      el.playerPlayPauseBtn.textContent = "▶";
      const curItem = state.queue[state.queueIndex];
      if (curItem) showAudioError(curItem);
    });
    el.nativeAudio.addEventListener("ended", () => {
      if (el.playerAutoNext.checked && state.queueIndex + 1 < state.queue.length) {
        startAudioQueue(state.queue, state.queueIndex + 1, state.queueSeriesName, { replaceUrl: true });
      } else {
        el.playerPlayPauseBtn.textContent = "▶";
      }
    });
    el.playerPlayPauseBtn.addEventListener("click", () => {
      if (el.nativeAudio.paused) {
        el.playerErrorBanner?.classList.add("hidden");
        if (el.nativeAudio.error) {
          el.nativeAudio.load();
        }
        el.playerPlayPauseBtn.textContent = "⏳";
        const p = el.nativeAudio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            el.playerErrorBanner?.classList.add("hidden");
            if (!el.nativeAudio.paused) el.playerPlayPauseBtn.textContent = "⏸";
          }).catch((err) => {
            if (err && err.name === "AbortError") return;
            el.playerPlayPauseBtn.textContent = "▶";
            const curItem = state.queue[state.queueIndex];
            if (curItem && (el.nativeAudio.error || err?.name === "NotSupportedError")) showAudioError(curItem);
          });
        }
      } else {
        el.nativeAudio.pause();
        el.playerPlayPauseBtn.textContent = "▶";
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
    el.playerSeek.addEventListener("input", () => {
      if (isFinite(el.nativeAudio.duration) && el.nativeAudio.duration > 0) {
        el.nativeAudio.currentTime = (el.playerSeek.value / 100) * el.nativeAudio.duration;
      }
    });
    el.playerSpeedBtn.addEventListener("click", () => {
      state.speedIdx = (state.speedIdx + 1) % state.speeds.length;
      const spd = state.speeds[state.speedIdx];
      el.nativeAudio.playbackRate = spd;
      el.playerSpeedBtn.textContent = `${spd}x`;
      saveJSON(LS_KEYS.speed, state.speedIdx);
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
  function openMediaModal(it, mode, gidOverride = null, opts = {}) {
    if (!it) return;
    if (!el.nativeAudio.paused && mode !== "pdf") {
      el.nativeAudio.pause();
      el.playerPlayPauseBtn.textContent = "▶";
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
        const isMixedHttp = window.location.protocol === "https:" && it.vi.startsWith("http://");
        if (isMixedHttp) {
          el.modalBody.innerHTML = `
            <div style="padding:32px;text-align:center;color:#E2E8F0">
              <p>סרטון זה מאוחסן בשרת HTTP חיצוני (<code>video.chasidut.net</code>). לחץ לפתיחה בחלון חדש:</p>
              <a class="btn-primary" href="${escHtml(it.vi)}" target="_blank" rel="noopener">▶ צפה בסרטון בחלון חדש ↗</a>
            </div>`;
        } else {
          el.modalBody.innerHTML = `<video id="modalVideoEl" controls autoplay preload="metadata" playsinline><source src="${escHtml(it.vi)}" type="video/mp4" /></video>`;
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
      el.modalSeriesPlaylist.classList.remove("hidden");
      el.modalSeriesPlaylist.innerHTML = `
        <div class="modal-pl-head">
          <span>חלקי הסדרה (${curPos + 1} מתוך ${seriesTracks.length})</span>
          ${nextTrack ? `<button type="button" class="btn-primary btn-sm" id="modalNextPartBtn">לשיעור הבא בסדרה ←</button>` : ""}
        </div>
        <div class="modal-pl-items">
          ${seriesTracks.map((tr, i) => {
            const sideLbl = tr.sd === "A" ? " [צד א']" : (tr.sd === "B" ? " [צד ב']" : "");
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

    el.mediaModal.classList.remove("hidden");
    if (!wasOpen) $("closeModalBtn").focus();
    document.body.classList.add("lock-scroll");
  }

  function closeMediaModal(silent = false) {
    el.mediaModal.classList.add("hidden");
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
    el.themeToggleBtn.addEventListener("click", () => applyTheme(state.theme === "light" ? "dark" : "light"));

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
      if (state.view === "catalog") applyCatalogFilters(true, "push");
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
      const targetMap = {
        tanya: { cat: "ספרים", r: 'כ"ק אדמו"ר הזקן', b: "תניא — לקוטי אמרים", tanyaMode: "perek" },
        samechvov: { cat: "ספרים", r: 'כ"ק אדמו"ר הרש"ב', b: 'המשך תרס"ו (ס"ו)', tanyaMode: "perek" },
        ayenbeis: { cat: "ספרים", r: 'כ"ק אדמו"ר הרש"ב', b: 'המשך תער"ב (ע"ב)', tanyaMode: "perek" },
        sichos: { cat: "ספרים", r: 'כ"ק אדמו"ר', b: "ליקוטי שיחות", tanyaMode: "perek" },
        chazaros: { cat: "חזרות והתוועדויות", r: null, b: "חזרות על התוועדויות הרבי", tanyaMode: "perek" },
      };
      const cfg = targetMap[btn.dataset.quickJump];
      if (!cfg) return;
      Object.assign(state.browse, {
        cat: cfg.cat,
        r: cfg.r,
        b: cfg.b,
        tanyaMode: cfg.tanyaMode,
        bookMode: "toc",
        ts: null,
        ma: null,
        v: null,
        sec: null,
        stageFilter: "",
        includeParshaBooks: false,
      });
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

    // Browse Step Tools (Tanya Mode, Book Maamar Mode, Stage Search Filter, Cross-Parsha)
    el.browseStepTools.addEventListener("click", (e) => {
      const tbtn = e.target.closest("[data-tmode]");
      if (tbtn) {
        state.browse.tanyaMode = tbtn.dataset.tmode;
        state.browse.bookMode = "toc";
        state.browse.v = null;
        state.browse.sec = null;
        state.browse.ts = null;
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
        state.browse.v = null;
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

    // Browse Stage Card Clicks
    el.browseStageContent.addEventListener("click", (e) => {
      const targetEl = e.target instanceof Element ? e.target : e.target.parentElement;
      const card = targetEl?.closest("[data-step-action]");
      if (card) {
        const act = card.dataset.stepAction;
        const val = card.dataset.stepVal;
        state.browse.stageFilter = "";
        if (act === "pick-cat") state.browse.cat = val;
        else if (act === "pick-rebbe") state.browse.r = val;
        else if (act === "pick-book") {
          state.browse.b = val;
          state.browse.bookMode = "toc";
          state.browse.tanyaMode = "perek";
        }
        else if (act === "pick-ts") state.browse.ts = val;
        else if (act === "pick-ma") state.browse.ma = val;
        else if (act === "pick-vol") state.browse.v = val;
        else if (act === "pick-sec") state.browse.sec = val;
        else if (act === "jump-chazaros") {
          state.browse.cat = "חזרות והתוועדויות";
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
        el.filtersSidebar.querySelectorAll(".ym-btn").forEach((b) => b.classList.toggle("active", b === ym));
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
    });

    document.querySelectorAll(".vm-btn").forEach((btn) => btn.addEventListener("click", () => {
      state.catalogMode = btn.dataset.mode;
      document.querySelectorAll(".vm-btn").forEach((b) => b.classList.toggle("active", b === btn));
      state.page = 1;
      renderCatalog();
      syncUrlState(true);
    }));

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
    $("pdfSearchInput").addEventListener("input", renderSeforimPdfView);
    el.pdfLangFilterPills.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pdflang]");
      if (!btn) return;
      state.pdfLang = btn.dataset.pdflang;
      el.pdfLangFilterPills.querySelectorAll(".pill-filter").forEach((b) => b.classList.toggle("active", b === btn));
      renderSeforimPdfView();
      syncUrlState(true);
    });
    el.clearHistoryBtn.addEventListener("click", () => {
      state.history = [];
      saveJSON(LS_KEYS.listeningSession, null);
      saveJSON(LS_KEYS.history, []);
      renderSavedView();
      renderResumeBanner();
    });

    // Global Delegated Card Actions (Series Play, Track Play, Drive, Video, PDF, Expand, Bookmark)
    document.addEventListener("click", (e) => {
      const actBtn = e.target.closest("[data-action]");
      if (!actBtn) {
        const cardHead = e.target.closest(".series-card.is-collapsible .series-card-head");
        if (cardHead && !e.target.closest("a, button")) {
          const gidToToggle = cardHead.closest(".series-card")?.dataset.gid;
          if (gidToToggle) {
            if (state.expandedSeries.has(gidToToggle)) state.expandedSeries.delete(gidToToggle);
            else state.expandedSeries.add(gidToToggle);
            if (state.view === "browse") renderBrowse();
            else if (state.view === "catalog") renderCatalog();
          }
        }
        return;
      }
      const act = actBtn.dataset.action;
      const id = actBtn.dataset.id;
      const gid = actBtn.dataset.gid;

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
        if (act === "play-dup" && dupItem.au) {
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
    el.navPdfCount.textContent = pdfCount.toLocaleString("he-IL");
    el.navSavedCount.textContent = state.bookmarks.size.toLocaleString("he-IL");
    el.playerSpeedBtn.textContent = `${state.speeds[state.speedIdx]}x`;
    const savedAuto = loadJSON(LS_KEYS.autoNext, true);
    if (typeof savedAuto === "boolean") el.playerAutoNext.checked = savedAuto;

    state.filtered = ITEMS;
    state.groupedSeries = buildTracksSeriesGroups(ITEMS);
    bindAudioEvents();
    bindEvents();
    syncBrowseFilterPills();
    bindCommunityEvents();
    renderResumeBanner();
    if ((window.location.search && window.location.search.length > 1) || (window.location.hash && window.location.hash.length > 1)) {
      applyStateFromLocation();
    } else {
      renderBrowse();
    }
    window.addEventListener("popstate", applyStateFromLocation);
    window.addEventListener("hashchange", applyStateFromLocation);
  }

  init();
})();
