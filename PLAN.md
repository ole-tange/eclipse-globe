# Eclipse Globe — shared plan (read this first)

Project owner: Ole. Goal: an interactive 3D globe in one HTML page that shows where and when
total/annular/partial solar eclipses and total/partial/penumbral lunar eclipses are visible.
ALL astronomy must be computed in JavaScript in the page (no precomputed eclipse tables shipped).
Reference data (e.g. NASA tables, astronomy-engine test data) may be used ONLY to verify.

## Hard requirements from Ole
- Globe shows a map with names of cities with population > 500,000. If labels overlap,
  hide the smaller city's name.
- Globe shows day and night, using a cleaned satellite night-lights photo on the night side.
- Any date: about 2000 BC to AD 3000 (Maya-era eclipses must work). Historical ΔT,
  Julian calendar before 1582-10-15, astronomical year numbering (year 0 = 1 BC).
  Show a note about ΔT uncertainty for old dates.
- Two corner views (Sun and Moon) showing what they look like from the selected (click)
  or hovered place at the current time: Moon phase + eclipse shadow (reddened when total),
  Sun partly covered by the Moon, "below horizon" note.
- Easy Previous/Next eclipse: keys `,` and `.` (shown as < and >) plus buttons.
  Filter solar/lunar, jump to any year, time slider that animates the shadow.
- Click selects a place, hover previews it. Ctrl+click: nothing special.

## Controls (Ole's Spikemap pattern, adapted to a globe)
- Camera state `cam = { lat, lon, d, az, tilt }` (look-at point on globe, distance, rotation
  about the local vertical, tilt). Every input only changes these numbers then calls `touch()`
  (dirty flag). Renderer builds the three.js camera from them each dirty frame.
- Held keys in a `Set`: keydown adds (ignore when target is INPUT; leave Ctrl/Meta + "+=-_0"
  alone for browser zoom; preventDefault for handled keys), keyup deletes key, lowercase and
  uppercase variants, `blur` clears the set.
- Per frame, scaled by dt: arrows pan relative to view direction (rotated by az);
  Ctrl+arrows: left/right rotate az ±1.2·dt, up/down tilt ±0.8·dt; Q/E rotate, PgUp/PgDn tilt;
  WASD slide the picture via `camera.setViewOffset`, clamped to ±0.9 of the window;
  +/− zoom `d *= exp(±1.6·dt)`; pan speed `sp = d·0.9·dt` (in globe terms: scale by distance
  above surface); then `clampCam()` limits tilt, zoom, latitude.
- Pointer Events with `setPointerCapture`. Left drag = "grab": the grabbed sphere point stays
  under the cursor (quaternion between the two sphere hits). Right or Shift drag: az -= dx·0.005,
  tilt -= dy·0.004; `contextmenu` preventDefault. Wheel `d *= exp(deltaY·0.0012)` with
  `{passive:false}`. Two fingers: pinch = zoom, twist = rotate, vertical two-finger move = tilt.
  pointerup counts as click only if the pointer barely moved.
- `,` and `.` = previous/next eclipse (not arrows; arrows pan).

## Architecture (keep to this so tasks fit together)
Working dir: `/home/user/eclipse/` (mirror to `/mnt/project-files/eclipse-globe/` after each task
with `rsync -a --delete --exclude node_modules /home/user/eclipse/ /mnt/project-files/eclipse-globe/`).
- `index.html` — entry page, loads `js/main.js` as an ES module. No CDN at runtime: everything
  is served from relative paths (the page will be published as a multi-file artifact).
- `vendor/three.module.js` (+ any addons needed), copied from the npm package.
- `assets/` — `earth-day.jpg`, `earth-night.jpg` (keep each ≲ 4 MB, 4096×2048 or 8192 if small enough),
  optional `earth-bump/specular`, `cities.json` (array of {name, country, lat, lon, pop}, pop > 500k).
- `js/astro/` — pure, DOM-free ES modules so they can be tested in Node:
  `time.js` (calendar ↔ JD, ΔT, sidereal time), `sun.js`, `moon.js`, `coords.js`,
  `eclipse-search.js`, `solar.js`, `lunar.js`.
- `js/globe.js` (scene, earth shader, day/night), `js/controls.js`, `js/labels.js`,
  `js/eclipse-layer.js` (drawing paths/zones/shadows), `js/skyviews.js` (corner views),
  `js/ui.js`, `js/main.js`.
- `tests/` — Node test scripts (`node tests/xxx.test.mjs`), reference data in `tests/data/`.
- `NOTES.md` — each task appends a short section: what was done, public API of new modules,
  known issues. READ IT before starting; later tasks depend on earlier APIs.

## Environment notes
- Network allowlist: npm registry, PyPI, GitHub (github.com, raw.githubusercontent.com,
  codeload, release assets), *.googleapis.com, *.amazonaws.com and similar. NASA, unpkg,
  jsdelivr, Natural Earth website etc. are BLOCKED. Get data via npm packages or GitHub repos.
- Node 22 and Python 3 available. For browser screenshots you may `pip install playwright`
  and `python -m playwright install chromium` (or use the npm playwright package) — try it;
  if it fails, test logic in Node instead.
- Serve locally with `python3 -m http.server` from /home/user/eclipse when testing in a browser.
