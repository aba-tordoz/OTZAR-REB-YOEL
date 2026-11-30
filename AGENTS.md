# AGENTS.md — Handoff & Developer Guide for "אוצר שיעורי ר' יואל" (OTZAR-REB-YOEL)

> **Purpose:** Complete technical context so any AI coding agent or developer can pick up this repository immediately without breaking existing functionality, classification logic, or mobile UX.

---

## 1. Project Overview & Core Invariants

**"אוצר שיעורי ר' יואל"** is a fast, Hebrew RTL archive web app indexing **9,786 lessons, chazaros, farbrengens, seforim, and study sheets** grouped into **4,155 groups / 1,541 multi-lesson sequential series** by **Harav Yoel Kahn (ר' יואל כהן ע"ה)** across **13 remote sources** (`buildVersion`: `19ad35eb96`).

### Strict Rules (Do Not Violate)
1. **ZERO Local Media Hosting:** NEVER download or host `.mp3`, `.mp4`, or `.pdf` files in the repo or Vercel bundle. Every item MUST stream/open from its original remote server (`au` audio URL, `dr` Google Drive file ID, `vi` MP4 URL, `pd` PDF URL, `pg` original source webpage).
2. **Preserve Comments & Classification Quality:** Do not regress canonical series ordering (`Hemshech Samech Vov`, `Ayen Beis`), canonical volume cleanup (`דרך מצותיך` 12 mitzvos, `ספר המאמרים מלוקט` 13 clean vols & 214 unified Maamarim, `תניא — אגרת הקודש` without `סימן` duplicates, etc.), or Rebbe naming (`כ"ק אדמו"ר הזקן`, `כ"ק אדמו"ר הצמח צדק`, `כ"ק אדמו"ר הרש"ב`, `כ"ק אדמו"ר מוהריי"צ`, `כ"ק אדמו"ר`).
3. **Never Guess Claims / Unchecked Sources:** Note that `kolhalashon.com` and Otzer HaChassidus `admin-ajax.php` are protected by Cloudflare (respect anti-bot gates; do not attempt CAPTCHA/anti-bot bypasses).

---

## 2. Repository Map

| Path | Role | Notes |
|---|---|---|
| `index.html` | App shell, RTL layout, `<link>`/`<script>` tags | Asset URLs receive `?v=<buildVersion>` automatically from `build_site_data.py`. |
| `styles.css` | Light/Dark theme, sticky mobile header, clean mobile drawer, media modal | `.is-light` inside `#mediaModal` ensures light modal styling on dark backdrops. |
| `app.js` | Vanilla JS SPA (no bundler needed): Guided 6-step Browser, Lazy Chunk Loader, Catalog + Facets, Sticky Playlist Audio Player + `MediaSession`, URL query routing (`popstate`), Book Modes (`bm=maamar` / `tm=cycle`) | Keep `bookHasMultiMaamar()` checking distinct `ma` (`>= 2`) and `minOrd = 9999999` (because chronological `mo` values like `572210` exceed `9999`). |
| `config.js` | External Google Forms URLs & prefill entry IDs (`SITE_CONFIG`) | Feedback & Submit Archive views intentionally show clean Google Form iframes + external link only (no redundant duplicate forms). |
| `sw.js` | Service Worker for repeat loads & offline chunk cache | `BUILD_VERSION` is auto-stamped by `build_site_data.py`. HTML navigations are Network-First; `?v=...` assets & `/data/chunks/*` are Cache-First. |
| `data/boot.js` | Tiny initial payload (~24.8 KB): `meta`, `sources`, `catInfo`, `rebbeOrder`, `booksByRebbe`, `chunks` manifest, `stageRollups` | Stages 1–3 render from `STAGE_ROLLUPS` with **0 chunk network fetches**. |
| `data/id_map.js` | Maps item `id -> chunkId` (~207 KB) | Lazy-loaded ONLY for unknown deep-links (`?shiur=<id>`) or saved bookmarks. |
| `data/chunks/*.js` | 21 content chunks (`ayen_bet`, `az_torah_or_lt`, `chazaros`, `fabrengens`, `inyana_dyoma`, `likutei_sichos`, `melukat_1..3`, `nigunim`, `parshios`, `rashab_maamarim`, `rayatz`, `rebbi_other`, `samech_vov`, `seforim_pdf`, `sugyos`, `tanya_la_1..2`, `tanya_rest`, `tzemach_tzedek`) + `_pdf_all.js` | Loaded via `window.__REBYOEL_CHUNK(cid, items)` (works identically over `https://` AND `file://`!). |
| `harvest_all.py` | Data scraper/fetcher writing raw JSON caches to `raw_cache/` (gitignored) | Respects Cloudflare/rate-limits; `raw_cache/*.json` already holds all 9 source caches locally (`heichalapp.json`, `melukat.json`, `merkaz_anash.json`, `monsey.json`, `otzer.json`, `podcasts.json`, `user_gdrive.json`, `video_chasidut.json`, `youtube.json`). |
| `build_site_data.py` | Normalizes, deduplicates, orders, chunks, builds rollups, and stamps `index.html` + `sw.js` | Run `python build_site_data.py` after any data or taxonomy edit! |
| `vercel.json` | Vercel production Edge CDN headers, `Service-Worker-Allowed`, security headers | Leaves `cleanUrls` disabled so both `/` and `/index.html` work cleanly with SW and shared links. |
| `.vercelignore` | Excludes `raw_cache/`, `dist/`, `__pycache__/`, Python scripts, `scripts/`, `AGENTS.md` | Keeps Vercel deploys fast and lightweight. |
| `api/health.js` | Minimal Vercel Serverless Node function (`GET /api/health`) | Starter pattern for backend upgrades (`/api/*`). |
| `scripts/verify_site.py` | End-to-end Playwright browser + touch mobile + data audit suite | Tests desktop/mobile, SW/boot chunk laziness, URL query routing + F5 reload + Back button, Google Drive modal, `file://`, and classification invariants. |

---

## 3. Data Schema (`data/chunks/*.js` items)

Every track item uses a compact JSON schema (empty keys stripped):
- `id`: Unique source-prefixed ID (`ha_...`, `gd_...`, `oz_...`, `yt_...`, `vc_...`, `pc_...`, `pm_...`, `hb_...`, etc.)
- `t`: Track display title
- `cat`, `r`, `b`, `v`, `vo`: Browse hierarchy — Category -> Rebbe -> Book -> Volume (sorted by `vo` when numeric)
- `sec`: Sub-section / Maamar / Sicha within Volume
- `ma`, `mas`, `mo`: Canonical Maamar title (single or array for split tracks) and numeric chronological/Kehot sort order `mo`
- `ser`, `ts`, `gid`, `ord`: Series label, Tanya cycle label, Group ID (tracks sharing `gid` play sequentially sorted by `ord`)
- `sub`, `src`, `l`, `f`: Subtitle/description, source key (`sources`), languages (`["yi","he","en"]`), formats (`["audio","video","pdf"]`)
- `y`, `yn`, `decs`, `p`, `d`: Hebrew year list, numeric Hebrew year (e.g. `5722`), decade tag, detected Parsha/Holiday, duration (seconds)
- Media links: `au` (audio URL), `dr` (Google Drive file ID), `vi` (video MP4/URL), `pd` (PDF URL), `dl` (download URL), `pg` (source page URL)

---

## 4. Architecture & UX Design Decisions

1. **Performance (Chunking + Rollups):** Originally a single `6.6 MB` JS payload. Now `boot.js` is `24.8 KB` (`stageRollups` power Steps 1–3 instantaneously with 0 chunk requests); Step 4 loads ONLY the target book's chunk(s); Catalog & Global Search stream remaining chunks concurrently in the background with a progress bar (`#catalogLoadingBar`).
2. **URL Routing & Shareability:** State serializes to query params (`?cat=...&r=...&b=...&v=...&bm=maamar`, `?view=catalog&q=...&page=...`, `?shiur=<id>`). On `file://` protocol only, hash `#...` fallback is used so reloading never fails. Both `popstate` and `hashchange` restore exact view + audio player state.
3. **Mobile UX:** On touch screens/narrow viewports, breadcrumbs hide on home root (`crumbHiddenHome`), navigation taps smoothly keep scroll anchored past the sticky header (`scrollToRelevantContent`), filter controls collapse cleanly into a drawer with live match count, and Series cards allow queuing full tracks with lock-screen `MediaSession` controls.
4. **Sequential Maamar & Tanya Dual Modes:**
   - **Tanya (`tm=cycle`):** Toggle between By Perek vs. Full Complete Lecture Cycles.
   - **Books with Maamarim (`bm=maamar`):** Enabled via `bookHasMultiMaamar()` whenever a book has `>= 2` distinct `ma` (`ספר המאמרים מלוקט`, `המשך תרס"ו`, `המשך תער"ב`, `ספרי המאמרים וקונטרסים`, `מאמרים (בלתי מוגה ותורת מנחם)`, `תורה אור`, `לקוטי תורה`). `ספר המאמרים מלוקט` merges 214 Maamarim across English translit/Hebrew spelling/typos (`תשד"מ`→`תשמ"ד`, `תנש"א`→`תשנ"א`) ordered chronologically via `(yn * 100) + month_offset`.

---

## 5. Development & Verification Commands

> Note for Windows PowerShell users: separate commands with `;` (not `&&`).

### Rebuild data chunks (if editing `build_site_data.py` or `raw_cache/*.json`)
```bash
python build_site_data.py
```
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
Must exit `0` with `Console/Page errors: 0` before pushing.

---

## 6. Deployment Status & Suggested Next Upgrades

- **GitHub Repo:** `https://github.com/aba-tordoz/OTZAR-REB-YOEL.git` (`main` branch). GitHub Pages was active previously; Vercel config (`vercel.json`, `.vercelignore`, `api/health.js`) is pushed and ready for one-click import at `https://vercel.com/new/import?s=https://github.com/aba-tordoz/OTZAR-REB-YOEL`.
- **High-Value Roadmap Ideas for Next Agent:**
  1. Replace external Google Form iframes with a sleek native UI backed by a Vercel Serverless Function (`/api/submit`) storing/forwarding feedback and new shiur submissions directly (e.g., via Resend / GitHub Issues / Vercel Postgres / KV).
  2. Add a Vercel Cron / Serverless sync job or GitHub Action to periodically check RSS podcasts, YouTube playlists, and new Otzer/Monsey additions.
  3. Build lightweight Edge/Serverless search (`/api/search`) or Web Worker fuzzy search so typo-tolerant Hebrew/Yiddish/English queries run instantaneously even before chunks finish streaming.
  4. Add Dynamic Open Graph / Link Preview route (`/api/og` or Serverless SSR meta wrapper) so sharing `?shiur=<id>` on WhatsApp/Telegram displays the exact Maamar, Rebbe, and Maggid Shiur title in the preview card.
  5. Optional user-supplied cloud sync / bookmarks export-import (JSON or shareable playlist URLs `#playlist=...`).
