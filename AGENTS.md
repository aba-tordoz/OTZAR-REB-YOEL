# AGENTS.md — Handoff & Developer Guide for "אוצר שיעורי ר' יואל" (OTZAR-REB-YOEL)

> **Purpose:** Complete technical context so any AI coding agent or developer can pick up this repository immediately without breaking existing functionality, classification logic, or mobile UX.

---

## 1. Project Overview & Core Invariants

**"אוצר שיעורי ר' יואל"** is a fast, Hebrew RTL static web archive of the shiurim of **Harav Yoel Kahn (ר' יואל כהן ע"ה)**, in Yiddish and Hebrew: lessons, chazaros and farbrengens from external source sites, Google Drive and the project's own Cloudflare R2 bucket.

- **Live site:** `https://otzar-reb-yoel.vercel.app` (auto-deploys from `main`)
- **Snapshot (24 Dec 2026, commit `30e4fe7`):** build `2fa60ecff8`, 12,474 items, 3,198 groups, 1,163 multi-lesson series, 12 sources. For current figures read `meta` in `data/boot.js`; do not rely on this line.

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
4. **Never Guess Metadata:** Leave an unknown language as `[]`, unknown text (parsha, place) as `""` and an unknown year as `0`; `app.js` offers these under the `"__unknown__"` (`"לא ידוע"`) filters. The one exception, requested by the owner: `heichal` items default to `["yi"]`, while verified `he` (dedup or vetted overrides) is preserved. `monsey` has no default.
5. **Year Priority:** a year in the title or filename beats one in the folder or description.
6. **Verify Before Every Commit or Push:** run the build, then the verification suite (section 5). It must exit `0` with 0 boot chunk requests and 0 console/page errors. For changes only to files the site does not use (such as this one), neither is needed.
7. **No Secrets in Git:** never commit or print the R2/rclone credentials or any other key.

---

## 2. Repository Map

| Path | Role | Notes |
|---|---|---|
| `index.html` | App shell, RTL layout, `<link>`/`<script>` tags | Asset URLs receive `?v=<buildVersion>` automatically from `build_site_data.py`. |
| `styles.css` | Light/Dark theme, sticky mobile header, clean mobile drawer, media modal | `.is-light` inside `#mediaModal` ensures light modal styling on dark backdrops. |
| `app.js` | Vanilla JS SPA (no bundler needed): Guided 6-step Browser, Lazy Chunk Loader, Catalog + Facets, Sticky Playlist Audio Player + `MediaSession`, URL query routing (`popstate`), Book Modes (`bm=maamar` / `tm=cycle`) | Keep `bookHasMultiMaamar()` checking distinct `ma` (`>= 2`) and `minOrd = 9999999` (because chronological `mo` values like `572210` exceed `9999`). |
| `config.js` | External Google Forms URLs & prefill entry IDs (`SITE_CONFIG`) | Feedback & Submit Archive views intentionally show clean Google Form iframes + external link only (no redundant duplicate forms). |
| `sw.js` | Service Worker for repeat loads & offline chunk cache | `BUILD_VERSION` is auto-stamped by `build_site_data.py`. HTML navigations are Network-First; `?v=...` assets & `/data/chunks/*` are Cache-First. |
| `data/boot.js` | Tiny initial payload (~32 KB): `meta`, `sources`, `catInfo`, `rebbeOrder`, `booksByRebbe`, `chunks` manifest, `stageRollups` | Stages 1–3 render from `STAGE_ROLLUPS` with **0 chunk network fetches**. |
| `data/id_map.js` | Maps item `id -> chunkId` (~261 KB) | Lazy-loaded ONLY for unknown deep-links (`?shiur=<id>`) or saved bookmarks. |
| `data/chunks/*.js` | 20 content chunks (`ayen_bet`, `az_torah_or_lt`, `chazaros`, `fabrengens`, `inyana_dyoma`, `likutei_sichos`, `melukat_1..3`, `nigunim`, `parshios`, `rashab_maamarim`, `rayatz`, `rebbi_other`, `samech_vov`, `sugyos`, `tanya_la_1..2`, `tanya_rest`, `tzemach_tzedek`). PDF chunks are not generated while PDFs are hidden. | Loaded via `window.__REBYOEL_CHUNK(cid, items)` (works identically over `https://` AND `file://`!). |
| `harvest_all.py` | Data scraper/fetcher writing raw JSON caches to `raw_cache/` (gitignored) | Respects Cloudflare/rate-limits; `raw_cache/*.json` holds the source caches **on the owner's PC only** (see section 5) (`heichalapp.json`, `melukat.json`, `merkaz_anash.json`, `monsey.json`, `otzer.json`, `podcasts.json`, `user_gdrive.json`, `video_chasidut.json`, `youtube.json`), plus `extra_gdrive.json`, duration and duplicate-detection caches. |
| `build_site_data.py` | Normalizes, deduplicates, orders, chunks, builds rollups, and stamps `index.html` + `sw.js` | Run `python build_site_data.py` after any data or taxonomy edit! |
| `vercel.json` | Vercel production Edge CDN headers, `Service-Worker-Allowed`, security headers | Leaves `cleanUrls` disabled so both `/` and `/index.html` work cleanly with SW and shared links. |
| `.vercelignore` | Excludes `raw_cache/`, `dist/`, `__pycache__/`, Python scripts, `scripts/`, `AGENTS.md`, `CLAUDE.md` | Keeps Vercel deploys fast and lightweight. |
| `api/health.js` | Minimal Vercel Serverless Node function (`GET /api/health`) | Starter pattern for backend upgrades (`/api/*`). |
| `api/share.js` | Serves `/share` link-preview pages | Reads `index.html`, `data/id_map.js` and `data/chunks/*.js`, so keep their formats in step. |
| `api/stream.js` | Range-capped streaming proxy (Google Drive, HTTP-only sources) | Only hosts in its allow-list are proxied. Every new audio host must be added there, or "שמע צלול והגברה" fails for its recordings (the verification suite checks this). |
| `404.html`, `robots.txt`, `sitemap.xml` | Error page and search-engine files | `sitemap.xml` is written by `build_site_data.py`; do not edit it by hand. |
| `scripts/sync_r2_uploaded.py` | Builds `scripts/r2_uploaded_items.json` from confirmed R2 uploads | Input for the `r2_archive` source in `build_site_data.py`. |
| `scripts/curate.py` | Filing rules: which Rebbe, book, volume and maamar each recording belongs to | Called by `build_site_data.py`. Fix a misfiled recording here with a rule, never by editing `data/`. |
| `scripts/hebrew_names.py` | Turns English source names into Hebrew | Unrecognised words are listed in the build output: add them here. |
| `scripts/melukat_toc.json` | Printed contents of Melukat 1–6 (maamar, year, volume) | Used by `curate.py` to match recordings to maamarim. |
| `scripts/f_verified_lang_overrides.json` | Vetted Hebrew-language overrides for *Melukat 1–6* | Applied by `build_site_data.py`. |
| `scripts/verify_site.py` | End-to-end Playwright browser + touch mobile + data audit suite | Tests desktop/mobile, SW/boot chunk laziness, URL query routing + F5 reload + Back button, Google Drive modal, `file://`, and classification invariants. |

---

## 3. Data Schema (`data/chunks/*.js` items)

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

1. **Performance (Chunking + Rollups):** Originally a single `6.6 MB` JS payload. Now `boot.js` is about `32 KB` (`stageRollups` power Steps 1–3 instantaneously with 0 chunk requests); Step 4 loads ONLY the target book's chunk(s); Catalog & Global Search stream remaining chunks concurrently in the background with a progress bar (`#catalogLoadingBar`).
2. **URL Routing & Shareability:** State serializes to query params (`?cat=...&r=...&b=...&v=...&bm=maamar`, `?view=catalog&q=...&page=...`, `?shiur=<id>`). On `file://` protocol only, hash `#...` fallback is used so reloading never fails. Both `popstate` and `hashchange` restore exact view + audio player state.
3. **Mobile UX:** On touch screens/narrow viewports, breadcrumbs hide on home root (`crumbHiddenHome`), navigation taps smoothly keep scroll anchored past the sticky header (`scrollToRelevantContent`), filter controls collapse cleanly into a drawer with live match count, and Series cards allow queuing full tracks with lock-screen `MediaSession` controls.
4. **Sequential Maamar & Tanya Dual Modes:**
   - **Tanya (`tm=cycle`):** Toggle between By Perek vs. Full Complete Lecture Cycles.
   - **Books with Maamarim (`bm=maamar`):** Enabled via `bookHasMultiMaamar()` whenever a book has `>= 2` distinct `ma` (`ספר המאמרים מלוקט`, `המשך תרס"ו`, `המשך תער"ב`, `ספרי המאמרים וקונטרסים`, `מאמרים (בלתי מוגה ותורת מנחם)`, `תורה אור`, `לקוטי תורה`). `ספר המאמרים מלוקט` merges 214 Maamarim across English translit/Hebrew spelling/typos (`תשד"מ`→`תשמ"ד`, `תנש"א`→`תשנ"א`) ordered chronologically via `(yn * 100) + month_offset`.

5. **A hemshech inside a larger book** (`SERIES_VIEW_VOLUMES` in `app.js`: `המשך תרנ"ט`, `המשך חג השבועות תרס"ה`) has its own "לפי סדרת שיעורים" view, showing only that hemshech's series (`bm=vol&v=<volume>`). Add a volume name there to give it the same view.

### Naming and filing rules (from the owner's review, Dec 2026)
- Everything a visitor sees is in Hebrew: titles, folders, series. Years are written as תשמ"ג, never 5743.
- A folder is never named after where a file came from (Drive, R2, "ביידיש", a speaker's name).
- One maamar is one folder, however the source spelled it. Yiddish and Hebrew recordings of it sit together.
- Annual maamarim: תרמ"ג–עטר"ת belong to the Rebbe Rashab, תר"פ–תש"י to the Rebbe Rayatz. `עת"ר` is 5670 and `העת"ר` is 5675; neither is תרע"ב.
- The year a shiur was given (`sy`) is not the year of the maamar (`y`): תשס"ה is not תרס"ה.
- Farbrengens go under "התוועדויות חסידים וזיכרונות" by month, not under "ענינא דיומא". A shiur on a maamar goes to that maamar, not to "סוגיות בחסידות".
- Nigunim have no language and are called "ניגון", not "שיעור".
- R2 files carry an album tag (`alb`, build-time only) that is often more exact than the folder name.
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

### Rebuild data chunks (after any data, build-script or site-asset edit)
```bash
python build_site_data.py
```
This also refreshes the `?v=` version in `index.html` and `sw.js`, which is how returning visitors get new files.

If maintaining a standalone `dist/` copy (gitignored, excluded from Vercel), mirror updated root static assets + `data/` into `dist/`.

### Local dev preview
```bash
python -m http.server 8000
```
Open `http://localhost:8000/`. (For testing `/api/*` serverless routes locally, run `npx vercel dev` after connecting Vercel.)

### Full Automated Playwright + Data Audit Suite
Requires Python `playwright` and Google Chrome/Chromium:
```bash
python scripts/verify_site.py
```
Must exit `0` with `Boot chunk requests: 0`, `Console/Page errors: 0` and `ALL CHECKS PASSED` before committing or pushing.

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
- Ideas: native feedback form instead of Google Forms; scheduled checks for new source recordings; typo-tolerant search; bookmark export/import.
