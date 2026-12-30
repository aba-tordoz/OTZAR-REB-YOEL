# אוצר שיעורי ר' יואל (הגה"ח רבי יואל כהן ע"ה)

The site: https://otzar-reb-yoel.vercel.app. How it is built, and the rules for changing it: [AGENTS.md](AGENTS.md).

| Command | What it does |
|---|---|
| `python build_site_data.py` | Rebuilds the site's data (needs `raw_cache/` and Node.js) |
| `node scripts/serve.js 8000` | Opens the site on this computer |
| `python scripts/verify_site.py` | Runs every check |
| `node scripts/verify_stream.js` | Checks the streaming function |
| `python scripts/check_recording_sources.py` | Tries a small sample of the real recordings (uses internet) |
