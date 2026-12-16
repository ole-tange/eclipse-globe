# Eclipse Globe

An interactive 3D globe that shows where and when solar eclipses (total, annular, hybrid, partial) and lunar eclipses (total, partial, penumbral) can be seen, for any date from 2000 BC to AD 3000. All astronomy is computed in JavaScript in the browser.

- **Offline:** open `eclipse-globe-offline.html` straight from disk (one self-contained file).
- **Served:** `dist/` is the multi-file build; serve it with any static server (`python3 -m http.server -d dist`).

## Features
- Day and night with twilight and NASA Black Marble city lights; labels for cities over 500,000 (smaller names hidden on overlap).
- Solar eclipse paths, partial zones, moving shadow, local contact times; lunar eclipse visibility curves.
- Sun and Moon as seen from the hovered or selected place.
- Previous/next eclipse (`,` `.`), go to any date ("585 BC"), time bar with play. Press `h` for all controls.

## Accuracy
Checked against NASA's Five Millennium Canon (all 11,898 solar eclipses), NASA lunar saros catalogs, JPL DE421/DE406 via Skyfield/ERFA. See `VERIFICATION.md`.

## Development
- Source: `index.html`, `css/`, `js/` (astronomy in `js/astro/`, DOM-free), `vendor/` (three.js), `assets/`.
- Tests: `for f in tests/*.test.mjs; do node "$f"; done`; browser tests in `tools/test_*.py` (Playwright).
- Build: `bash tools/build_dist.sh` (dist/), `python3 tools/build_single.py` (offline file, needs esbuild).
- Design notes per module: `NOTES.md`.

## Credits
NASA Blue Marble, Black Marble and CGI Moon Kit (public domain); 8K Earth maps by Solar System Scope (CC BY 4.0, night map cleaned to city lights only); GeoNames (CC BY 4.0); Natural Earth (public domain); three.js (MIT); ELP/MPP02 (Chapront & Francou); VSOP87 via astronomia (MIT); ERFA (BSD-3).
