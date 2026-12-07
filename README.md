# אוצר שיעורי ר' יואל (הגה"ח רבי יואל כהן ע"ה)

## Verification

Run `python scripts/verify_site.py` for the browser and catalog regression suite.
Run `node scripts/verify_stream.js` to check byte ranges and transient upstream failures.
Run `python scripts/check_recording_sources.py` separately to inspect a small live provider sample.
It reports source-page and stream availability independently, since third-party failures can vary by network.
