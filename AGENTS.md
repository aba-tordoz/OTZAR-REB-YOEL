# AGENTS.md — Handoff & Developer Guide for "אוצר שיעורי ר' יואל" (OTZAR-REB-YOEL)

> **Purpose:** Complete technical context so any AI coding agent or developer can pick up this repository immediately without breaking existing functionality, classification logic, or mobile UX.

---

## 1. Project Overview & Core Invariants

**"אוצר שיעורי ר' יואל"** is a fast, Hebrew RTL static web archive of the shiurim of **Harav Yoel Kahn (ר' יואל כהן ע"ה)**, in Yiddish and Hebrew: lessons, chazaros and farbrengens from external source sites, Google Drive and the project's own Cloudflare R2 bucket.

- **Live site:** `https://otzar-reb-yoel.vercel.app` (auto-deploys from `main`)
- **Yardstick (the owner's words):** it must be intuitive for "people who are not inside the Reb Yoel world" and "feel like opening a song in Spotify, not like reading gibberish". No tape sides, file names, codes or source names on screen.
- **Snapshot (31 Dec 2026):** 12,474 items, of which 168 are of other speakers and not on the site; 7,810 different recordings, 24 shelves. For current figures read `recordings` and `hours` in `data/boot.js`.

### Working With the Owner
- Give explanations in plain language; do not assume the owner is a programmer.
- Do the task the owner asks for. The open items in section 7 are **not** a to-do list: leave them alone unless the owner raises them.
- **Always finish with a commit and push, but ask first.** When a task is done and the checks pass, prepare the commit, tell the owner what is in it, and ask for approval to commit and push. Never leave finished work sitting uncommitted without asking, and never push without a yes: a push to `main` changes the live site.
- **Ask before using a lot of internet.** The owner is often on a limited mobile hotspot. Before large downloads, uploads, harvesting runs or streaming many recordings, say roughly how much data it needs and wait for approval.
- **Changes to how the site works** (navigation, sorting, search, new views) need the owner's approval first. Correcting wrong data does not.
- Run `git status` before starting, and do not overwrite work you did not make.
- When a change makes this file wrong (a rule, source, path or workflow), update it in the same change.

### Strict Rules (Do Not Violate)
1. **ZERO Local Media Hosting:** NEVER put audio, video or PDF files in the repo or the Vercel bundle. Every item streams or opens from a remote server: its original source, Google Drive, or the project's R2 bucket (section 6).
   - **No videos:** never upload videos to R2 or add new video items to the site. The catalog already contains some video links hosted by the source sites (`f` includes `video`); do not remove them without asking the owner.
   - **PDFs stay hidden:** keep `HIDE_PDF_AND_TEXT_BOOKS = True` in `build_site_data.py`. PDFs are archived in R2 but not shown on the site yet.
   - **`F:\` is strictly read-only.** Never write, move, rename or delete anything there.
2. **Preserve Comments & Classification Quality:** Do not regress canonical series ordering (`Hemshech Samech Vov`, `Ayen Beis`), canonical volume cleanup (`דרך מצותיך` 12 mitzvos, `ספר המאמרים מלוקט` 13 clean vols & 214 unified Maamarim, `תניא — אגרת הקודש` without `סימן` duplicates, etc.), or Rebbe naming (`כ"ק אדמו"ר הזקן`, `כ"ק אדמו"ר הצמח צדק`, `כ"ק אדמו"ר הרש"ב`, `כ"ק אדמו"ר מוהריי"צ`, `כ"ק אדמו"ר`).
3. **Never Guess Claims / Unchecked Sources:** Note that `kolhalashon.com` and Otzer HaChassidus `admin-ajax.php` are protected by Cloudflare (respect anti-bot gates; do not attempt CAPTCHA/anti-bot bypasses).
4. **Never Guess Metadata:** Leave an unknown language as `[]`, unknown text (parsha, place) as `""` and an unknown year as `0`; the site then simply does not show it. The one exception, requested by the owner: `heichal` items default to `["yi"]`, while verified `he` (dedup or vetted overrides) is preserved. `monsey` has no default.
5. **Year Priority:** a year in the title or filename beats one in the folder or description.
6. **Verify Before Every Commit or Push:** run the build, then the verification suite (section 5). It must exit `0` with `ALL CHECKS PASSED`. For changes only to files the site does not use (such as this one), neither is needed.
7. **No Secrets in Git:** never commit or print the R2/rclone credentials or any other key.
8. **Starting Chrome from a script can lock the owner's Windows account.** Chrome 153 and later tries a blank Windows password whenever it starts with a new profile, and Playwright makes a new profile at every launch (Playwright issue #43036). So, in every script, also a temporary one:
   - Start Chrome only through `scripts/browser.py` (`from browser import chrome`). It adds `--disable-features=AutofillAiWalletPrivatePasses,AutofillAmbientAutofill`, merged with the features Playwright switches off itself, because Chrome obeys only the last `--disable-features`.
   - One launch in a run, reused for all pages (a clean visitor is a new *context*). Never two runs at the same time, and never a loop that launches again after a failure.
   - After changing how Chrome is started, test with one launch, and run this in PowerShell before and after: `([ADSI]"WinNT://./$env:USERNAME,user").BadPasswordAttempts.Value`. If the number goes up, stop and tell the owner. Do not retry.
   - Never change the Windows lockout policy, registry, password or PIN.

---

## 2. Repository Map

**How data becomes the site:** `raw_cache/` + `scripts/curate.py` → `build_site_data.py` (Python) → `data/chunks/*.js` (the item store, never downloaded by visitors) → `scripts/build_views.js` (Node) → the small files a phone downloads. One command does all of it; Node.js must be installed.

| Path | Role |
|---|---|
| `index.html` | The page frame: header, tabs, side menu, player bar, full-screen player, sheets, icons (SVG symbols). The build writes the home page into it (between the `<!--page-->` marks) and the `?v=` versions. |
| `styles.css` | All styling. Light and dark colours at the top. Sizes in rem: must survive 200% text. |
| `js/early.js` | Runs before the first paint: theme, move from github.io to the live address. |
| `js/text.js` | Spelling rules for search, shared by the build and the browser. |
| `js/views.js` | HTML of every page as plain functions. Shared by the browser and `api/page.js`, so it must not touch `document`. A new shelf needs a sign for its small cover here (`MARK`) and a short line in `scripts/views/shelves.js` (`ABOUT`) with facts about what is on it, not what the sefer is; a day of the year gets a reason in `holidays.json` only when its name is just a date. Which shelves have "סדרות" is decided here (`SERIES`). The "more on this parsha" links come from `scripts/views/related.js`. |
| `js/player.js` | `OtzarPlayer`: one lesson = one timeline, also when it is stored as two tape sides. Resume, queue, speed, sleep timer, clear sound, lock screen. Two audio elements: one tied to the clear-sound filters, one regular that never is; `OtzarPlayer.audio` is the one in use. iPhones allow sound only inside a tap and per element, so every play button calls `unlock()` first. YouTube lessons are driven by messages to their frame (`P.video` in `js/app.js`). |
| `js/app.js` | `OtzarApp`: addresses, loading, old links, sheets, saved and heard lessons, forms. |
| `js/search.js`, `js/about.js` | Loaded only when opened. The About page (`/about`) is hidden: `noindex` and linked from nowhere until the owner approves it. |
| `config.js` | Google Form addresses and field ids, for the browser and `api/feedback.js`. |
| `sw.js` | Offline worker: opened pages and lists stay available, also when the signal hardly works; recordings are never stored. Its `FILES` list (every file and its own version) is written by the build, so an update downloads only what changed. `js/app.js` (`renew`) moves an open page to the new version on the next move between pages, never while something plays. |
| `data/boot.js` | About 14 KB: shelves, counts, home page, calendar. The only data loaded at the start. |
| `data/books/<shelf>.js` | One shelf: contents, recordings, lessons, addresses. `data/more/<shelf>.js`: details and spare copies. |
| `data/find.js`, `data/ids/<0-15>.js`, `data/old.js` | Search index; recording id → place; addresses of the old site. Loaded only when needed. |
| `data/drive.txt` | The Google Drive files that `api/stream.js` may pass on. |
| `api/page.js` | Every address that is not a file: the same page with its title, link preview and content for WhatsApp and search engines. |
| `api/feedback.js` | Passes the site's own forms on to the owner's Google Forms. Stores nothing. |
| `upload.html`, `js/upload.js`, `api/upload.js` | `/upload`: a page with a name and a password, for one person whom the owner lets send recordings (Jan 2027). Linked from nowhere, `noindex`, and closed (503) until its settings are in Vercel (list at the top of `api/upload.js`). The files go in pieces straight to a closed R2 bucket of their own, never to the one the site plays from, and up to a limit of 30 GB. What arrives is **not** on the site: check it (other speakers, duplicates) and file it like every new source. `python scripts/verify_upload.py` tests it against `rclone serve s3` on this computer. |
| `api/stream.js` | Range-capped streaming proxy (Google Drive, HTTP-only sources, clear sound). Only the hosts and folders in its list, and where they may send on to. Every new audio host or folder must be added there **and** to the host letters in `js/player.js` and `scripts/build_views.js`. |
| `scripts/build_views.js` + `scripts/views/*.js` | Item store → site files. `shelves.js` the shelves; `tree.js` printed order; `edits.js` proven corrections; `order.js` calendar, parsha and topic order; `sets.js` recordings, tape sides, copies; `naming.js`, `compose.js` names on screen; `takes.js` names of the recordings of one folder and of whole series (the build stops when two are alike). |
| `scripts/views/old.js` | Folder names in links of the old site → the folder or volume that holds those recordings now. |
| `scripts/content/*.json` | Checked by hand: `search_words.json` (search: other names of books, abbreviations, standard spellings of one word), `edits/` (recordings moved, with the proof), `unit_names.json`, `volume_names.json`, `lesson_titles.json`, `same_recordings.json`, `start_here.json` (home page, and the evenings offered first on the shelf of the farbrengens), `holidays.json`, `parsha_weeks.json`. |
| `scripts/content/addresses.json` | Written by the build and **must be committed**: every folder address the site ever had, with one recording that was there. When a folder is renamed, its old address leads (301) to where that recording is now. |
| `scripts/serve.js` | Local server with the same rules as Vercel: `node scripts/serve.js 8000`. |
| `scripts/verify_site.py` | The checks (section 5). |
| `scripts/browser.py` | The only place that starts Chrome (section 1, rule 8). |
| `build_site_data.py`, `harvest_all.py`, `scripts/curate.py`, `scripts/hebrew_names.py`, `scripts/melukat_toc.json`, `scripts/f_verified_lang_overrides.json`, `scripts/sync_r2_uploaded.py` | Collecting, normalising and filing the sources. `raw_cache/*.json` exists **on the owner's PC only** (section 5). |
| `vercel.json`, `.vercelignore`, `404.html`, `robots.txt`, `sitemap.xml` | Hosting. `vercel.json` holds the security rules (CSP): a new outside host needs a line there. `sitemap.xml` is written by the build. |

---

## 3. Data Schema (`data/chunks/*.js` items, build-time only)

Every track item uses a compact JSON schema (empty keys stripped):
- `ot`: The original source title when `t` was translated. Never displayed, but used by search and by rules that read siman numbers or tape codes. Code that reads structure from a title must use `it.ot || it.t`.
- `id`: Unique source-prefixed ID (`ha_...`, `gd_...`, `oz_...`, `yt_...`, `vc_...`, `pod_...`, `mon_...`, `ma_...`, `r2_...`)
- `t`: Track display title
- `cat`, `r`, `b`, `v`, `vo`: Browse hierarchy — Category -> Rebbe -> Book -> Volume (sorted by `vo` when numeric)
- `sec`: Sub-section / Maamar / Sicha within Volume
- `ma`, `mas`, `mo`: Canonical Maamar title (single or array for split tracks) and numeric chronological/Kehot sort order `mo`
- `ser`, `ts`, `gid`, `ord`: Series label, Tanya cycle label, Group ID (tracks sharing `gid` play sequentially sorted by `ord`)
- `sub`, `src`, `l`, `f`: Subtitle/description, source key (`sources`), languages (`["yi","he","en"]`), formats (`["audio","video","pdf"]`)
- `y`, `yn`, `decs`, `p`, `d`: Hebrew year list, numeric Hebrew year (e.g. `5722`), decade tag, detected Parsha/Holiday, duration (seconds)
- `sy`, `syn`, `sdec`, `loc`: Year the shiur was given (Hebrew, numeric, decade) and its place; separate from `y`/`yn`, the year of the material studied
- `dupOf`, `dupP`, `dupSrc`, `dupSim`, `dups`: Duplicate-recording links between items
- Media links: `au` (audio URL), `dr` (Google Drive file ID), `vi` (video MP4/URL), `pd` (PDF URL), `dl` (download URL), `pg` (source page URL)

---

## 4. Architecture & UX Design Decisions

1. **Song, album, shelf.** A *lesson* (song) is what one tap plays. A *recording set* (album) is one teaching of a chapter or maamar. A *unit* is the chapter, maamar or evening; units sit in volumes on a *shelf*. The big play button always starts something sensible, so nobody has to understand the differences first.
2. **Names on screen are composed from facts** (chapter, place, year, language), never copied from file names. When nothing is known, the lesson is simply "שיעור 3".
3. **Small downloads.** Home loads only `boot.js`; a book loads when it is opened; search loads `find.js` on first use.
4. **Addresses:** `/tanya`, `/tanya/<unit>`, `/tanya/series/<id>`, `/search?q=`, `/s/<recording id>?in=<shelf>/<unit>&t=<seconds>` (`in`: the chapter it was shared from, because one recording may stand in several under different names; without it the first one opens). Addresses of the old site (`?shiur=`, `?cat=…`, `?view=…`, `/share`, `/basi5727`) keep working. On `file://` and without a connection the same addresses follow `#/`.
5. **A computer is not a wide phone** (the owner's request, Dec 2026). From 900px wide the menus (`sheet(…, "menu")` or `"panel"` in `js/app.js`) open at the button that was pressed, or at the mouse on a right click, over a bright page; only a video takes the middle of the screen. The bar at the bottom is the whole player, and its name leads to the lesson's place on the site. The play sign of a row stands beside its name. Phones keep sheets from the bottom and the large player. The `desktop` part of the checks guards this.
6. **Playing never depends on the page.** Back changes the page, not the sound. A lesson that fails tries its other copies before showing an error.
7. **Series and cycles** (the owner's request, 31 Dec 2026). "סדרות" belong only to a book learned in order: Tanya and the hemsheichim. On the other shelves the maamarim that were taught one after another are a "מחזור": no tab and no list, only a small line in the maamar (the next maamar, the whole cycle) and in the menu of a lesson. A folder of a disk that mixes different teachings is neither (`MIXED` in `scripts/views/takes.js`); its old address leads to the shelf.
8. **What has no recording is not shown** (the owner's request, 31 Dec 2026). The printed tables of contents give the order and the numbers, but a sicha or maamar that nobody has a recording of is in no list, not even behind a button (`report.empty` in `scripts/build_views.js` counts them). Only somebody who searches for a whole part of a book without recordings is told so.
9. **What visitors saved before the redesign is kept:** the `reb_yoel_*` keys in local storage have the same names and formats.

### Correcting a recording
- **Wrong place, year, place name or language, with proof:** add a line to a file in `scripts/content/edits/` (format at the top of `scripts/views/edits.js`). The `why` must say what the proof is.
- **A recording that is in a fuller one of the same folder** is not a choice of its own: its files become spare copies and its links open the same lesson there (`joinSameFiles` in `scripts/views/sets.js`). The proof is two or more lessons in a row of equal, different lengths. `"copies": true` in an edit says that its files are known copies, `same_recordings.json` joins two files checked by hand. One equal lesson alone is no proof.
- **A recording of another speaker** (the owner's word, or a label that names him): a rule in `not_reb_yoel.json`, with the proof. `scripts/views/others.js` leaves it out of the site, its old links say why (answer 410), and it goes from the visitor's saved and heard lessons. The item store and the source are not touched. A name in a label that proves nothing goes to `open_questions.md`.
- **Unclear folder name:** `unit_names.json` (`to` renames, `note` adds a small line, `into` joins it to another folder, `undated` = the number of a tape without a date).
- **An idea of Chassidus that search should lead to a chapter of Tanya** (צמצום, בינוני): `"ideas"` in `search_words.json`. Only when the chapter itself speaks about it.
- **A wrong length:** the length measured from the sound itself (`pcm_d` in `raw_cache/audio_sigs.sqlite`) replaces a stored one that is shorter, at the end of `build_site_data.py`.
- **A word or book name that search does not understand:** `search_words.json`; English words in `QUESTION_PAIRS` in `js/text.js`. Standard spellings only, no guessing at typing mistakes. Add the question to `search()` in `scripts/verify_site.py`.
- **A rule for many recordings:** `scripts/curate.py`. Never edit `data/`.
- Then run the build and the checks.

### Naming and filing rules (from the owner's review, Dec 2026)
- Everything a visitor sees is in Hebrew: titles, folders, series. Years are written as תשמ"ג, never 5743.
- A folder is never named after where a file came from (Drive, R2, "ביידיש", a speaker's name).
- One maamar is one folder, however the source spelled it. Yiddish and Hebrew recordings of it sit together.
- Annual maamarim: תרמ"ג–עטר"ת belong to the Rebbe Rashab, תר"פ–תש"י to the Rebbe Rayatz. `עת"ר` is 5670 and `העת"ר` is 5675; neither is תרע"ב.
- The year a shiur was given (`sy`) is not the year of the maamar (`y`): תשס"ה is not תרס"ה.
- Farbrengens go under "התוועדויות חסידים וזיכרונות" by month, not under "ענינא דיומא". A shiur on a maamar goes to that maamar, not to "סוגיות בחסידות".
- Nigunim have no language and are called "ניגון", not "שיעור".
- R2 files carry an album tag (`alb`, build-time only) that is often more exact than the folder name.
- A recording under three minutes, or under ten beside one twice as long, or under a quarter of an hour beside one five times as long, is called "קטע קצר", stands last in its folder and is never recommended or started by "השמעה" while a longer one exists (`isScrap` in `js/views.js`). Nigunim are not included. A recording that is only on YouTube (often blocked by filters) comes after the ones with sound, does not make them "short", and says "יוטיוב" in its row (`tubeOnly`).
- **A few minutes are not a lesson** (the owner, 31 Dec 2026: "בכלל שיעור בכזה אורך זה טעות, או שזה סתם שירבוב או שזה חלק משיעור אחר"). A piece among whole lessons never gets a number (`withoutPieces` in `scripts/views/takes.js`): when the source shows whose it is ("2q" and "2c" are of lesson "2"; Heichal and the like number their files in order) it plays as the end of that lesson, and otherwise it stands last as "קטע קצר". A short talk with a subject of its own stays a lesson.
- **Tapes that a machine cut into equal pieces are one lesson:** in דרך מצותיך the quarter hours "05(5)-4" (`cutOf` in `scripts/views/sets.js`), elsewhere `"one": true` in an edit (`cut_by_machine.json`). The link of a quarter opens the whole lesson at its own minute (`placeQuarters`). In an evening a part under five minutes plays with the part before it (`withoutCrumbs`). The proof is files numbered in order, of exactly one length, with a shorter last one.
- Two recordings of one folder are joined by the build only when they are proven to be one file (`joinSameFiles` in `scripts/views/sets.js`): equal to the second, nothing known about them disagrees, and also the same source title, or several lessons of different lengths. Equal length alone proves nothing: many tapes were copied in pieces of a fixed length.
- The first lessons on the home page (`start_here.json`) stand alone; they are not taken from the middle of a series.
- A duplicate recording is filed with its main copy, unless its own label is more exact.
- When it is unclear which maamar a tape is, say so in its label and ask the owner. Do not guess. The wording is fixed (`mark_unknown` in `scripts/curate.py`): `מאמר שלא זוהה` when the maamar is unknown, and `(שנה לא ידועה)` after the name when only the year is. The year is filled in only from proof: a sound match, a Melukat volume with one maamar of that name, or a copy of the same length and name.
- Duplicates on `F:\` were already checked by audio fingerprint before the R2 upload (13,126 files; only new recordings were uploaded). Do not repeat that check.

---

## 5. Development & Verification Commands

> Note for Windows PowerShell users: separate commands with `;` (not `&&`).

**Python on the owner's PC:** `C:\Users\avremi-c\AppData\Local\Python\pythoncore-3.14-64\python.exe`

**The full build works only on the owner's PC:**
- `BASE_DIR` in `build_site_data.py` is a hardcoded path to this folder.
- `raw_cache/` (about 1.1 GB, mostly `audio_sigs.sqlite`) is gitignored, so a fresh clone does not have it. Never delete it: it is not on GitHub.
- Some caches are optional in the code: if one is missing, the build can finish with different results and no error. Do not publish a build made without the full `raw_cache/`.

### Rebuild (after any change to data, scripts or site files; about 15 seconds)
```bash
python build_site_data.py
```
After a change to only `js/`, `styles.css`, `index.html` or `scripts/content/`, this is enough: `node scripts/build_views.js`. Both write the new `?v=` version of each changed file, which is how returning visitors get new files.

### Local preview
```bash
node scripts/serve.js 8000
```
Open `http://localhost:8000/`. It runs the `/api/` functions too; restart it after changing them.

### Checks
Requires Python `playwright`, Node.js and Google Chrome. No internet is used. One Chrome serves the whole run and the parts follow one another, so it takes about ten minutes; never run two copies at once.
```bash
python scripts/verify_site.py
```
Must exit `0` with `ALL CHECKS PASSED` before committing or pushing. Single parts: `python scripts/verify_site.py data player`. After a change to `api/stream.js` also run `node scripts/verify_stream.js`.

---

## 6. Deployment & Cloudflare R2

- **GitHub:** `https://github.com/aba-tordoz/OTZAR-REB-YOEL.git`, branch `main`. Vercel deploys it automatically.
- **R2 bucket:** `otzar-reb-yoel-media`, public base URL `https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev`.
- **CORS origins allowed:** `https://otzar-reb-yoel.vercel.app`, `https://aba-tordoz.github.io`, `http://localhost:8000`, `http://127.0.0.1:8000`. A new site address must be added there.
- **rclone:** `C:\Users\avremi-c\AppData\Local\Programs\rclone\rclone.exe`, remote `r2` (credentials live in its own config).
- **Upload records:** `C:\Users\avremi-c\.gemini\antigravity\brain\9b6afb32-2750-493e-874c-6297cc9f5ce8\scratch\r2_prep\` (`r2_manifest.json`, `upload_state.json`, `run_r2_upload.py`). Outside the repo and not on GitHub; do not delete. `sync_r2_uploaded.py` reads the first two.
- **Upload status, as reported at handoff:** all 2,402 audio and PDF files uploaded; 11 videos skipped on purpose. The site lists 2,338 of the audio files as `r2_archive`.
- ***באתי לגני כ"ז*** parts 1 and 2 also play from R2; their URLs are written directly in `build_site_data.py`.

**After new R2 uploads:** `python scripts/sync_r2_uploaded.py`, then the build, then the verification suite.

---

## 7. Open Items (Only If the Owner Asks)

- Custom domain for the R2 bucket, replacing the rate-limited `r2.dev` address. No re-upload needed; update `R2_BASE_URL` in `scripts/sync_r2_uploaded.py` **and** the hardcoded `r2.dev` URLs in `build_site_data.py`.
- Four items flagged in `r2_exclusions.json` (in `C:\Users\avremi-c\.gemini\antigravity\brain\94e728af-c522-4f87-b6a0-07c02664eac6\scratch\`): `כנראה כפול\קבוצה תשע''א\התוועדויות`, `10 Tests`, `audio/farbrengens/3_a270e406.mp3`, and the duplicate `Ki Ishalcha Bincha (11 Nissan 5738) 01.mp3`.
- Two deliberate annotations in `build_site_data.py`: the fixed `sy=תשמ"ד` for `Hemshech Hachodesh`, and `loc="התוועדות חסידים"` on farbrengens with no venue.
- Whether `monsey` should get a default language.
- Backup for `raw_cache/` and the R2 upload records.
- Ideas: scheduled checks for new source recordings; typo-tolerant search; bookmark export/import.
