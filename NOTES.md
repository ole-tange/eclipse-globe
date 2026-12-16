# Eclipse Globe — task notes

## Task 1 — Assets

All files are static; nothing is fetched at runtime.

| File | Source | License / attribution | Resolution | Size |
|---|---|---|---|---|
| `vendor/three.module.js` | npm `three@0.187.0` (`build/three.module.js`) | MIT (`vendor/three-LICENSE`) | – | 659 KB |
| `vendor/three.core.js` | same package; **imported by three.module.js** (`./three.core.js`), keep both side by side | MIT | – | 1.47 MB |
| `assets/earth-day.jpg` | npm `three-globe@2.45.7` `example/img/earth-blue-marble.jpg` (same as github.com/vasturiano/three-globe) | NASA Blue Marble (NASA Earth Observatory), public domain | 4096×2048 | 1.46 MB |
| `assets/earth-night.jpg` | three.js repo `examples/textures/planets/earth_night_4096.jpg` (raw.githubusercontent.com/mrdoob/three.js/dev/…) — NASA Black Marble 2012 cloud-free composite | NASA Earth Observatory / NOAA NGDC, public domain | 4096×2048 | 356 KB |
| `assets/earth-specular.jpg` | three.js repo `examples/textures/planets/earth_specular_2048.jpg`, saved as grayscale | three.js examples (NASA-derived) | 2048×1024, L | 218 KB |
| `assets/cities.json` | GeoNames cities1000 via npm `all-the-cities@3.1.0` (cities.pbf, decoded with our own Python parser) merged with Natural Earth `ne_10m_populated_places_simple.geojson` (github.com/nvkelso/natural-earth-vector) | GeoNames CC BY 4.0 (credit "GeoNames"); Natural Earth public domain | 1048 entries | 94 KB |

Image conventions: all equirectangular 2:1, longitude −180 at the left edge → +180 at the right, north
up (u = (lon+180)/360, v = (90−lat)/180 from top). Verified by sampling: London, Tokyo, Cairo,
Copenhagen, NYC, Sydney bright in the night image; Sahara/Pacific/Antarctica 0. Specular: ocean = 255,
land ≈ 0. In three.js load textures with `colorSpace = SRGBColorSpace` for day/night; the default
SphereGeometry UV mapping puts u=0 at lon −180 only if you rotate the mesh appropriately — check in globe.js.

Night image cleaning (`tools/assets/clean_night.py`): the original had a faint dark-blue moonlit
base map. Subtracted a per-channel floor (15,17,31), mild gamma 0.9, and zeroed blue-dominant
pixels (B−R ≥ 22) → pure black background with only warm city lights. No clouds.

cities.json: `[{name, country, cc, lat, lon, pop}]`, sorted by pop descending, coords rounded to
3 decimals. `country` = English country name, `cc` = ISO-3166 alpha-2 (extra field). Build
(`tools/assets/merge_cities.py`, paths hardcoded to /tmp scratch dirs): GeoNames places with
pop > 500k (excluding PPLX/PPLH/… sections), matched by name to Natural Earth places with
pop_max > 500k (metro population); `pop` = max(GeoNames city pop, NE metro pop) so label priority
follows metro size. NE places with no GeoNames match are added (57). Same-country duplicates/boroughs
within 8–15 km of a larger entry are dropped (Brooklyn, Queens, Iztapalapa, Kowloon, Giza…).
Names: English common names (Mexico City, Copenhagen, Cologne, Gothenburg); Latin-1 accents kept
(São Paulo, Bogotá), other diacritics folded to ASCII (Surat, Lodz, Xi'an). A few known-bogus
source records removed. Checks: Tokyo 35.7M, Copenhagen 1.15M, Lagos 9.47M, São Paulo 18.8M,
Mexico City 19.0M, New York City 19.0M. Smallest pop 500,577. Count 1048.
Known quirks: populations mix city-proper and metro figures; some Chinese entries are
county-level; Suzhou and Yichun legitimately appear twice (different cities).

## Task 2 — Globe

Files: `index.html`, `js/main.js`, `js/globe.js`, `js/astro/time.js`, `js/astro/sun.js`,
`tests/time-sun.test.mjs` (`node tests/time-sun.test.mjs`, 52 checks), `tools/screenshot.py`.

### Coordinate convention (IMPORTANT for every layer drawn on the globe)
The scene frame IS the Earth-fixed frame; the globe never rotates, the Sun direction moves.
Earth radius = 1 scene unit. three.js is Y-up, so ECEF (X→lon 0, Y→lon 90°E, Z→north) maps as
`scene.x = X`, `scene.y = Z` (north pole), `scene.z = −Y` (lon 90°W). Right-handed, pure rotation.
`latLonToVector3(lat, lon, r) = (r cosφ cosλ, r sinφ, −r cosφ sinλ)`; lon east-positive, degrees.
With this mapping the default `THREE.SphereGeometry` UVs match the equirectangular textures
exactly, so the mesh is NOT rotated (verified by raycasting the mesh at Greenwich, Tokyo, NYC,
Sydney, Quito, Anchorage, lon ±179.5: hit UV = ((lon+180)/360, (lat+90)/180) within 1e-4).
Camera "up" for north-up views = (0,1,0). Add overlays as children of `globe.group`.

### `js/globe.js`
Module exports: `EARTH_RADIUS` (=1), `latLonToVector3(lat, lon, r=1, target?)`,
`vector3ToLatLon(v) → {lat, lon, r}` (lon in (−180,180]), `ecefToScene([X,Y,Z]|{x,y,z}, target?)`,
`sceneToEcef(v) → [X,Y,Z]`, `createGlobe({renderer, scene, assetBase='assets/', segments=128, onChange})`.
`createGlobe` returns:
- `group` (THREE.Group added to scene; contains `mesh` "earth" and `atmosphere` halo shell r=1.022),
  `mesh`, `material` (ShaderMaterial), `uniforms`, `ready` (Promise, textures loaded), `radius`.
- `setTime(t, deltaT)` — t = JD UT (number) or JS Date or `{ms}`; deltaT = TT−UT seconds (since task 5:
  defaults to `time.deltaT(jd)` when omitted). Returns and stores the subsolar point `{lat, lon, ra, dec, r, gast}`; sets the sun.
- `setSunDirection(vec3 scene frame)`, `setSunDirectionECEF([X,Y,Z])`, `getSunDirection()` (clone).
- getters `jdUT`, `subsolar`; `sunAltitudeAt(lat, lon)` (geocentric, degrees, no refraction).
- `latLonToVector3`, `vector3ToLatLon` (same as module exports), `update(camera, dt)` (no-op hook),
  `dispose()`. `onChange` is called whenever a re-render is needed (texture load, time/sun change).
Shader uniforms worth tuning: `nightDayLevel` 0.05 (dim day texture on night side), `lightsGain` 1.6,
`twilightGain` 0.16, `specGain` (1 once specular loaded; 0 = off), `rimGain` 0.55.
Shading: Lambert^0.75 starting ~0.8° below the horizon; twilight glow for sun altitude 0…−18°
(warm in the civil band, blue-grey to −18°); city lights fade in from +3° to −7°; Blinn-Phong ocean
glint masked by earth-specular.jpg; fresnel rim + back-face halo, blue by day, thin orange band at
the terminator, ~nothing at night. Works in linear space; output via `<colorspace_fragment>`
(textures day/night are SRGBColorSpace, specular NoColorSpace).

### `js/astro/time.js` (pure)
`J2000`, `UNIX_EPOCH_JD`, `GREGORIAN_START_JD` (2299160.5), `norm360`, `norm180`,
`jdFromCalendar(year, month, day, hour=0, minute=0, second=0, calendar='auto'|'gregorian'|'julian')`
(astronomical years, day may be fractional; 'auto' = Gregorian from 1582-10-15, Julian before),
`calendarFromJd(jd, calendar='auto') → {year, month, day, hour, minute, second, calendar, dayFraction}`,
`jdFromDate(Date|ms)`, `dateFromJd(jd)`, `jdFromIsoString(s, calendar='auto') → jd|null`
("2024-04-08T18:18Z", "-0584-05-28T13:00", "2024-04-08"), `formatJd(jd, {calendar, seconds})` →
"-0584-05-28 13:30:00", `julianCenturies(jd)`, `gmst(jdUT)` (deg, Meeus 12.4), `gast(jdUT, jdTT)`,
`nutation(jdTT) → {dpsi, deps}` (deg, Meeus ch.22 short series), `meanObliquity(jdTT)` (deg).
Task 5 added ΔT, IAU 2000B nutation and display formatting here — see "Task 5" below.

### `js/astro/sun.js` (pure)
`sunEcliptic(jdTT) → {lon, lat, r, trueLon}`, `sunEquatorial(jdTT) → {ra, dec, r, lon, eps}` (apparent,
of date, degrees/AU; Meeus ch.25 + nutation + aberration), `subsolarPoint(jdUT, deltaT=0) →
{lat, lon, ra, dec, r, gast}`, `sunDirectionECEF(jdUT, deltaT=0) → [X,Y,Z]`, `equationOfTime(jdTT)` (min).
Accuracy vs astronomy-engine 2.1, 1600–2026: ≤ 0.007° in subsolar lat/lon (with the same ΔT).

### main.js (temporary, task 3/10 replace parts)
Live current time by default (updates every second). Temporary URL params: `?t=2024-04-08T18:18Z`
(UT; astronomical years OK), `?view=lat,lon` (camera look-at; default 45° west of the subsolar point,
lat = half the subsolar latitude), `?d=3.2` (camera distance in Earth radii), `?debug=1` (marker dots:
subsolar yellow, Greenwich/Null Island red, Tokyo green, NYC blue, Sydney magenta, Cape Town cyan,
North pole white). Fixed camera, no controls. Render-on-dirty loop (`touch()`); sets
`<html data-ready="1">` after textures + first frame (for screenshot scripts). Debug handle:
`window.eclipseApp = {THREE, renderer, scene, camera, globe, touch}`. Top-left text shows UT and
subsolar point (temporary).

### Testing
`node tests/time-sun.test.mjs` — JD (Meeus examples, BC, calendar switch, round trips), GMST,
Sun RA/Dec (Meeus 25.a), subsolar point vs astronomy-engine.
`python3 tools/screenshot.py [--checks] [--out /tmp/eclipse-shots] [--size 1200x800] "t=...&view=..." ...`
— needs `pip install playwright`; uses /usr/bin/google-chrome (or $CHROME, else Playwright's bundled
chromium) with `--use-angle=swiftshader --enable-unsafe-swiftshader`; WebGL works headless this way.
`--checks` raycasts the mesh at known places (UV check) and prints the subsolar point. The
"near N pole" UV check reports BAD by design (pole triangles interpolate u; harmless).
Verified: 2024-03-20 12:00Z subsolar 0.15°N 1.83°E, terminator through both poles; 2024-06-21
12:00Z 23.44°N 0.48°E, Arctic fully lit; 2024-12-21 18:00Z Antarctica fully lit; 2024-03-20 18:00Z
Europe at dusk with lights on east of the terminator.

### Known issues
- (Fixed in task 5: ΔT is now applied; main.js passes it to `globe.setTime`.)
- (Task 5: nutation is now IAU 2000B.)
- Ocean glint is a soft disc (Blinn-Phong on a smooth sphere); tune `specGain` (0 disables).
- Night side shows the day texture at 5 %, so bright deserts (Sahara, Australia) stay faintly visible
  by design.
- Camera near plane 0.01: task 3 should adjust near/far with distance.

## Task 3 — Controls

Files: `js/controls.js`, `tests/controls.test.mjs` (`node tests/controls.test.mjs`, 2849 checks),
`tests/three-node-hook.mjs` (lets Node tests `import 'three'` → vendor; use `await import('./three-node-hook.mjs')`
then dynamic-import modules that use three), `tools/test_controls.py` (headless-Chrome end-to-end test, 51 checks,
screenshots in /tmp/eclipse-shots/controls). main.js now uses the controls; index.html has a temporary `#hover` readout.

### Camera state conventions
`cam = { lat, lon, d, az, tilt, ox, oy }`
- `lat`, `lon` degrees: surface point looked at (screen centre unless slid with WASD).
- `d` Earth radii: distance from that SURFACE point to the camera (altitude when tilt = 0). Limits 0.02 … 15.
  Distance from Earth centre = hypot(1 + d·cos tilt, d·sin tilt); the camera can never be inside the globe.
- `az` RADIANS: heading = compass direction at the top of the screen (0 north up, +π/2 east up).
- `tilt` RADIANS: 0 = straight down, max 70° (`LIMITS.maxTilt`). Tilting moves the camera back (away from heading).
- `ox`, `oy`: WASD picture slide in half-window (NDC) units, ±0.9; +ox picture right, +oy picture up;
  applied with `camera.setViewOffset` (raycasts with `Raycaster.setFromCamera` stay correct; re-applied on resize).
- Internally pan/grab rotate a frame quaternion `F = Ry(lon)·Rz(lat)·Rx(−az)` (reference frame: up=+X,
  north/forward=+Y, east/right=−Z at lat 0 lon 0), then read lat/lon/az back → no pole singularity; panning over
  a pole continues on the great circle (lat comes back down, lon jumps 180°, heading flips to south-up).
- Near/far are set from the camera distance every pose update: near = 0.4·(dist−1) (≥1e-4), far = dist + 3.
  Layers placed further than ~2 radii beyond the globe's far side would be clipped — adjust `clipPlanes` if needed.

### API
`createControls({camera, domElement, globe, onChange, onClick, onHover, onPrev, onNext, initial})` →
`{ cam, keys, update(dt), touch(), setCam(partial), flyTo(lat, lon, d?, durationSec=1.5, {az?, tilt?}),
latLonAt(clientX, clientY) → {lat, lon}|null, flying, dragging, dispose() }`.
- Every input changes `cam`, then `touch()` = clamp + apply pose to the three.js camera immediately + `onChange()`
  (main.js passes its render-dirty `touch`). Call `controls.update(dt)` each frame (keys, flyTo animation,
  re-emits hover when the camera moved under a still mouse). Resize: set `camera.aspect`, then `controls.touch()`.
- `onClick(lat, lon, ev)` on pointerup if the pointer moved < 5 px, left button, no Shift, and the globe was hit.
  Ctrl+click is an ordinary click. `onHover(lat|null, lon|null, ev)` on mouse/pen move without buttons, on
  pointerleave (null), and after camera moves. No hover for touch.
- `onPrev(ev)` / `onNext(ev)`: keys `,`/`<` and `.`/`>` (key repeat ignored). Stubs in main.js (console.log) — task 10.
- `flyTo` slerps the frame quaternion with smoothstep easing, interpolates d logarithmically and adds a "hop"
  (peak altitude ≈ 1.2·angular distance) for long flights; keeps heading/tilt unless given. Any input cancels it.
- Pure exports for tests/other modules: `LIMITS`, `SPEED`, `wrapPi`, `wrap180`, `frameQuat`, `frameAxes`,
  `camFromFrame`, `clampCam`, `cameraPose(cam) → {position, quaternion, up, target, dist}`, `clipPlanes`,
  `applyCam(camera, cam, w, h)`, `rayFromCam(template, cam, ndcX, ndcY, w, h)`, `spherePoint(ray) → {point, hit}`
  (miss → nearest silhouette point), `rotateCam`, `panCam(cam, fwdRad, rightRad)`, `grabCam(cam0, A, B)`,
  `panScale(d)`, `zoomAtCam(template, cam, factor, ndcX, ndcY, w, h)`.

### Input map
| Input | Effect |
|---|---|
| ← → ↑ ↓ | pan relative to heading; arc speed `0.9·dt·d/(1+0.5d)` rad (≈ 0.9·d near the ground, bounded far out) |
| Ctrl + ←/→, Ctrl + ↑/↓ | az ±1.2·dt / tilt ±0.8·dt (↑ = more tilt, toward the horizon) |
| Q / E | az −/+ 1.2·dt |
| PgUp / PgDn | tilt +/− 0.8·dt |
| W A S D | slide picture up/left/down/right (setViewOffset), 0.8 half-windows/s, clamped ±0.9 |
| + = Numpad+ / − _ Numpad− | zoom `d *= exp(∓1.6·dt)`; Ctrl/Cmd + `+=-_0` left to browser zoom |
| , < / . > | onPrev / onNext |
| left drag (mouse/pen/1 finger) | grab: grabbed sphere point stays under the cursor (exact, ~1e-10 px in tests); computed from the pose at pointer-down (path independent). Miss mid-drag → nearest point on the silhouette/horizon; press outside the globe → rotation proportional to pixels |
| right / middle / Shift+left drag | az −= dx·0.005, tilt −= dy·0.004 |
| wheel | `d *= exp(deltaY·0.0012)` (line/page deltaMode scaled), zooms toward the cursor point, passive:false |
| two fingers | pinch = zoom (d ∝ 1/finger distance), twist = rotate az, vertical move of the midpoint = tilt (0.004/px) |
Key handling: Set of held keys (letters stored lowercase); keyup deletes key + lower/upper variants + whatever
was stored for the same `e.code` (so Shift released before `=` can't leave `+` stuck); `blur`, hidden tab and
releasing Meta clear the set; events whose target is INPUT/TEXTAREA/SELECT/contentEditable are ignored, keys with
Meta are ignored; handled keys are preventDefault-ed. Pointer-down on the globe blurs a focused text input so the
keys work again.

### URL params (main.js, temporary until task 10)
`?view=lat,lon`, `?d=` (distance from Earth's CENTRE, as in task 2: cam.d = d − 1), `?az=`, `?tilt=` (degrees).
Default view as task 2 (45° west of the subsolar point, lat = half the subsolar lat, centre distance 3.2).
`window.eclipseApp` now also has `controls` and `pick = {hover, click}`.

### Tests run
- `node tests/controls.test.mjs`: frame quaternion round trip (incl. exact poles), pose (north up / east up at
  az 90°, target centred when tilted, camera outside the globe, near < surface distance), pan with heading and
  across the pole, clamp, grab keeps the point under the cursor (268 random drags incl. tilt, view offset,
  worst 1e-10 px), zoom-to-cursor (< 1 px), silhouette fallback.
- `python3 tools/test_controls.py`: real key holds (arrows, Ctrl+arrows, Q/E, PgUp/PgDn clamps, + − = numpad, WASD +
  resize), stuck-key/blur/INPUT/Ctrl+ checks, `,` `.`, hover/click/Ctrl+click, mouse grab (point within 1 px),
  tilted grab, drag into the sky, right & shift drag exact formulas, wheel factor + zoom-to-cursor + preventDefault,
  near/far, CDP touch pinch/twist/two-finger tilt/one-finger grab, flyTo, pole crossing, zoom clamps. All pass.

### Known issues
- Frame dt is capped at 0.1 s in main.js, so on very slow (software-GL) frames held keys move slower than nominal.
- Grab can change the heading slightly (shortest-arc rotation, as specified); north does not stay locked up.
- Max tilt is 70° at every distance; at large d a strong tilt puts the globe low on the screen.
- Two fingers do not pan (only zoom/twist/tilt); lifting one finger continues as a one-finger grab.
- The `#hover` readout and prev/next console stubs are temporary (task 10).

## Task 4 — Labels

Files: `js/labels.js`, `tests/labels.test.mjs` (`node tests/labels.test.mjs`, ~140k checks), `tools/test_labels.py`
(headless Chrome, 99 checks, screenshots in /tmp/eclipse-shots/labels). main.js wired: labels created after controls,
`labels.update()` runs after every dirty `renderer.render` (so camera moves, flyTo, WASD and resize all redraw);
`data-ready` now waits for `labels.ready` too. `?labels=0` hides labels (temporary URL param). `eclipseApp.labels`.

### Design
- One 2D `<canvas class="labels">` overlay (position fixed, `pointer-events:none`), inserted before `#info` so the
  text panels stay on top. Backing store = CSS size × devicePixelRatio, text snapped to device pixels → crisp.
- No three.js import: projection uses `camera.projectionMatrix · camera.matrixWorldInverse` (so the WASD
  `setViewOffset` is respected), verified against `Vector3.project` (< 0.05 px).
- Visibility: city P (radius 1.0005) shown only if `face = dot(P̂, (C−P)/|C−P|) > 0.06`, which is the exact back-face AND
  horizon test for a sphere (also when tilted); labels fade in over face 0.06…0.26 (no squashed labels at the limb).
  Dots must be inside the viewport and the whole label box too.
- Placement (`placeLabels`): greedy in population order; box = dot + gap 3 + text, padding 2 px. Try the label right of
  the dot, then left; if neither fits, keep a smaller grey "dot only" if its padded box is free, else hide the city.
  Uniform grid (48 px cells). So a smaller city never hides a bigger one's name (Ole's rule).
- 4 tiers (`TIERS`): ≥10M 13px semi-bold, ≥3M 12px semi-bold, ≥1M 11.5px, else 11px; warm dots, white text with a
  3 px dark stroke halo — readable on day, night and deserts. Text widths measured once (`measureText`).
- Cost: projection + placement 0.1 ms mean / 0.4 ms worst in Node; full `update()` incl. drawing 0.6–1.5 ms in headless
  SwiftShader Chrome (`labels.lastMs`).

### API
`createLabels({camera, globe, container=document.body, cities?, url='assets/cities.json', onLoad, insertBefore})` →
`{ update(), setVisible(bool), visible, hitTest(clientX, clientY) → city|null, cities, ready (Promise → cities),
canvas, lastMs, dispose(), shown() → [names labelled], info(index|name) → {x,y,face,vis,mode,box}, layout() }`.
`hitTest` returns the city whose label box contains the point (or whose drawn dot is ≤ 6 px away); a city object is
the cities.json entry `{name, country, cc, lat, lon, pop}`. Not yet wired to clicks (task 10 can call it in onClick).
Pure exports: `TIERS`, `labelTier(pop)`, `cityPositions(cities, r)`, `projectCities(pos, vp, camPos, w, h, out, {radius,
minFace, margin})`, `placeLabels(order, {x,y,vis,tw,th,dr}, {width, height, pad, gap, cell, dots, dotPad, sides})` →
`{mode (0 hidden,1 right,2 left,3 dot), boxes, placed}`, `boxesOverlap(a, b)`.

### Known issues
- Names are not unique (Valencia, Barcelona, Hyderabad, Tripoli, Birmingham, Vancouver, Suzhou, Yichun, Al Hillah):
  use the city object / index, not the name, as a key (`info(name)` returns the first match).
- Labels may overlap the `#info` text in the top-left corner (no reserved UI zones yet; task 10 could add them to the
  grid as pre-placed boxes).
- Placement is recomputed from scratch every frame (no hysteresis), so small cities can flicker in/out while zooming.
- Label text is only English names; no country shown.

## Task 5 — Astronomy core

Files (all pure ES modules, no DOM, no network): `js/astro/time.js` (extended), `js/astro/frames.js` (new),
`js/astro/sun.js` (rewritten), `js/astro/moon.js`, `js/astro/coords.js`, `js/astro/besselian.js`,
`js/astro/eclipse-search.js` (new), generated data `js/astro/data/elpmpp02.js` (109 KB) and
`js/astro/data/vsop87b-earth.js` (25 KB). Tests: `tests/astro-core.test.mjs` (2271 checks, ~8 s) with reference
data `tests/data/de406-sunmoon.json` (607 JPL DE406 rows) and `tests/data/nasa-canon-spot.json` (transcribed NASA
Canon rows). Tools: `tools/astro/gen-series.mjs`, `tools/astro/elpmpp02-full.mjs`, `tools/astro/de406_ref.py`.
Also changed: `js/globe.js` (`setTime` default ΔT), `js/main.js` (ΔT + display date), `tests/time-sun.test.mjs`.

### Conventions (all modules)
- Angles in DEGREES everywhere in the public API (RA too, not hours; RA/lon ∈ [0,360), east longitudes
  ∈ [−180,180)). Radians only inside frames.js helpers (`rotX/rotZ` take radians; `DEG`, `RAD`, `ASEC` constants).
- Distances: Moon km, Sun AU, Besselian/fundamental plane in Earth equatorial radii (6378.137 km), heights in m.
- Time: every function names its argument `jdTT` (Terrestrial Time, ≈ TDB) or `jdUT` (UT1 ≈ UTC for display).
  Positions take jdTT; Earth rotation (GAST, alt/az, sub-points) needs jdUT. Convert with `jdTTfromUT` /
  `jdUTfromTT` or `jdTT = jdUT + deltaT(jdUT)/86400`. Calendar: astronomical years (0 = 1 BC, −584 = 585 BC);
  Julian calendar before 1582-10-15, Gregorian after ('auto').
- Frames (frames.js): ECL2000 (J2000 ecliptic, theory output) → EQ2000 → EQDATE (true equator & equinox of date:
  Vondrák et al. 2011 long-term precession + IAU 2000B nutation) → ECEF = Rz(GAST)·EQDATE (+X lon 0, +Y 90°E,
  +Z north; = the globe's scene frame after `ecefToScene`, see task 2). Polar motion and frame bias ignored.
- "Apparent geocentric" = light time + annual aberration + precession + nutation, as seen from Earth's centre.

### `js/astro/time.js` additions/changes
- `nutation(jdTT) → {dpsi, deps}` now IAU 2000B (77 terms, ~1 mas vs 2000A near the present) instead of Meeus' short series;
  `meanObliquity(jdTT)` now IAU 2006; new `trueObliquity(jdTT)`, `delaunayArgs(T)` (radians). `gmst`, `gast(jdUT,
  jdTT=jdUT)` unchanged (degrees; GAST = GMST + Δψ cos ε).
- ΔT (TT − UT, seconds):
  - `deltaT(x, {model='default'})` — x = JD (if |x| ≥ 100000, UT or TT, either is fine) or a decimal year.
  - `deltaTFromYear(y, model)`, `decimalYear(jd)` (calendar year + elapsed fraction of that year).
  - `deltaTEspenakMeeus(y)` raw NASA polynomials (−1999…+3000, valid beyond as the parabola −20 + 32u²).
  - `MOON_NDOT = −25.858` (″/cy², ELP/MPP02-LLR = the Canon's value), `deltaTNdotCorrection(y, ndot)`
    = −0.91072·(ndot+26)·((y−1955)/100)² s (= the Canon's c = −0.000012932·(y−1955)² for our ṅ).
  - `deltaTCanon(y)` = polynomials + c outside 1955–2005 (exactly what the Canon tables list; 0.5 s match).
  - Models: `'espenak-meeus'` (raw), `'canon'`, `'default'` = canon before 1955 and from 2050; observed yearly
    values 1955.0–2026.0 (USNO/IERS; 2024–26 approximate), linear interpolation; cubic Hermite bridge 2026→2050
    from the last observed value (slope −0.03 s/yr) to the canon curve (value + slope matched at 2050). The
    canon's own 2005–2050 extrapolation is ~5 s too large today (~2 km in a path). Values: 1900 −2.7 s,
    2000 63.8, 2024 69.2, 1000 1574, AD 790 ≈ 3015 s (50 min), −500 17190, −584 ≈ 18380 s (5 h 06 min).
  - `deltaTUncertainty(x)` 1-σ (s): before −500 0.8·u² (u=(y−1820)/100, ≈ 7.7 min at 585 BC, 37 min at 2000 BC);
    −500..1600 Morrison & Stephenson 2004 table (430 s at −500 … 20 s at 1600; AD 790 ≈ 82 s); 1600→20, 1700→5,
    1800→1, 1900→0.5, 1955–2026 0.1; future 0.1 + 15u + 4u², u=(y−2026)/100 (2050 ≈ 4 s, 2100 13 s, 3000 530 s).
    Rule of thumb: 1 s of ΔT = 15″ of Earth rotation ≈ 0.46 km east–west at the equator. UI should warn when
    σ ≳ 30 s (main.js does).
  - `jdTTfromUT(jdUT, opts)`, `jdUTfromTT(jdTT, opts)` (opts = {model}).
- Display: `MONTH_NAMES`, `yearLabel(year, {ad:'julian'|'always'|'never'})` (0 → "1 BC", −584 → "585 BC",
  1000 → "AD 1000", 2024 → "2024"), `formatDisplayDate(jd, {time=true, seconds=false, calendar='auto',
  calendarNote=true, suffix=''})` → "585 BC May 28 14:22 UT (Julian)", "AD 790 Jul 16 19:49 (Julian)",
  "2024 Apr 8 18:17" (rounds to the displayed precision; "AD" only on Julian dates). Calendar functions verified:
  Julian before 1582-10-15 (1582-10-04 → next day 10-15), year 0, negative years (JD of −584-05-28 0h =
  1507899.5, −4712-01-01 12h = 0), JD↔calendar round trips from −1999 to 3000.

### `js/astro/frames.js`
Constants `DEG, RAD, ASEC, EPS0_J2000 (rad), AU_KM, EARTH_RADIUS_KM, EARTH_FLATTENING, LIGHT_KM_S,
LIGHT_DAYS_PER_AU`; 3-vectors as arrays, 3×3 matrices as row-major 9-arrays: `dot, cross, norm, scale, sub, add,
unit, mulMV, mulMtV, mulMM, transpose, rotX(rad), rotZ(rad)` (SOFA passive convention), `toSpherical(v) → {lon,
lat, r}` (deg, lon ∈ [0,360)), `fromSpherical(lonDeg, latDeg, r=1)`. Precession/nutation: `eclipticPole(jdTT)`,
`equatorPole(jdTT)`, `precessionMatrix(jdTT)` (EQ2000→mean of date, Vondrák 2011, ±200 kyr), `nutationMatrix(jdTT)`,
`eclJ2000ToEqDate(jdTT)` (ECL2000→EQDATE, cached for the last jd), `eqDateToEcliptic(v, jdTT) → {lon, lat, r}`
(true ecliptic of date), `eqDateToEcef(v, gastDeg)`, `ecefToEqDate(v, gastDeg)`.

### `js/astro/sun.js` (VSOP87B; replaces the Meeus ch.25 version — same function names)
- `sunEquatorial(jdTT, {fast}) → {ra, dec, r, lon, lat, eps, vec, semidiameter, parallax}`: apparent RA/Dec
  (true equator of date), apparent ecliptic lon/lat of date, true obliquity eps (deg), r = true geometric distance
  (AU), vec = [x,y,z] AU in EQDATE, semidiameter = 959.63″/r and horizontal parallax 8.794″/r in degrees.
- `sunEcliptic(jdTT) → {lon, lat, r, trueLon}`, `subsolarPoint(jdUT, deltaT=0) → {lat, lon, ra, dec, r, gast}`
  (uses the fast series, ≈1″), `sunDirectionECEF(jdUT, deltaT=0)`, `equationOfTime(jdTT)` (minutes).
- Lower level: `earthHeliocentric(jdTT, fast) → {L, B, R}` (rad, AU; J2000 ecliptic), `sunGeocentricJ2000(jdTT,
  {fast}) → [x,y,z] AU` (ECL2000, apparent = −Earth(t−τ), which includes aberration).
- `fast: true` = 110 of 622 terms (≈1–2″, ~3.5× faster); used for lighting and derivatives in searches.

### `js/astro/moon.js` (ELP/MPP02, LLR constants)
- `moonEquatorial(jdTT, {fast}) → {ra, dec, dist_km, lon, lat, parallax, semidiameter, eps, vec}`: apparent
  geocentric (light-time corrected; aberration cancels with Earth's), true equator/ecliptic of date, degrees;
  dist_km = geocentric distance; parallax = equatorial horizontal parallax asin(6378.137/Δ) (deg);
  semidiameter = geocentric asin(k·R⊕/Δ), k = `MOON_K` = 0.2725076; vec = [x,y,z] km in EQDATE.
- `moonEcliptic(jdTT) → {lon, lat, dist_km}`; `moonPhase(jdTT) → {elongation, phaseAngle, illuminated (0..1),
  brightLimbAngle (deg from N via E), waxing, moon, sun}` (geocentric, Meeus ch.48 formulas).
- Lower level: `moonGeocentricJ2000(jdTT, {fast, lightTime=true}) → [x,y,z] km` (ECL2000),
  `elpSpherical(T, fast) → {lon, lat (rad, Laskar ecliptic), r (km)}`.
- Full: 1143/542/533 terms (lon/lat/dist), ~60 µs; `fast`: 164/99/88 terms (≈3″, 0.5 km), ~9 µs.
- ṅ = −25.858″/cy² — identical to the Canon, so the Canon's ΔT correction applies exactly (see time.js).

### `js/astro/coords.js` (observer geometry; degrees, km, metres)
`equatorialToEcef(v, gast)`, `ecefToEquatorial(v, gast)` (EQDATE↔ECEF), `eqDateToEcefMatrix(gast)`,
`geodeticToEcef(lat, lon, hM=0) → [X,Y,Z] km` (WGS84), `ecefToGeodetic([X,Y,Z]) → {lat, lon, h (m)}`,
`ecefToLatLon(v) → {lat (geocentric), lon, r}`, `observerEquatorial(lat, lon, hM, gast)` (observer vector in EQDATE),
`topocentric(vecKm, lat, lon, hM, gast) → {ra, dec, dist_km, vec}`, `equatorialToHorizontal(ra, dec, lat, lon,
gast) → {alt, az (from N via E), ha}`, `refraction(trueAltDeg, {pressure=1010 hPa, temperature=10 °C})` →
degrees to ADD (Sæmundsson; 0.48° at 0°, 0 below −2°), `angularSeparation(ra1, dec1, ra2, dec2)` (atan2(|a×b|, a·b),
stable at any angle), `positionAngle(ra1, dec1, ra2, dec2)` (of 2 from 1, N via E), `toSpherical`, `fromSpherical`, `mulMV`.
Convenience: `observe('sun'|'moon', jdUT, lat, lon, {height=0 m, deltaT=model, refraction=false, fast=false})`
→ {alt, az, ha, ra, dec, dist_km, semidiameter (topocentric), geocentric (full sun/moonEquatorial result), gast,
jdTT, deltaT, refracted}. Verified vs astronomy-engine `Horizon` (same ΔT): Sun 1.4″, Moon 2.5″.

### `js/astro/besselian.js` (shadow geometry for task 6)
Fundamental plane through Earth's centre ⟂ shadow axis; x east, y north, z toward the Sun; unit = Earth
equatorial radius; d, mu, f1, f2 in degrees; k1 = 0.2725076 (penumbra), k2 = 0.272281 (umbra), Sun 959.63″
(NASA conventions). μ = GAST(UT) − α_axis, so mu depends on ΔT.
- `besselianAt(jdTT, {deltaT, fast}) → {jdTT, deltaT, x, y, z, d, mu, a, l1, l2, f1, f2, tanf1, tanf2, sunDist,
  moonDist}` — direct evaluation (exact, ~0.07 ms).
- `besselianElements(jdTTmax, {deltaT, halfSpan=3, step=0.5, degree=3})` → NASA-style polynomials in
  t = TT hours from t0 (= whole TT hour nearest jdTTmax): arrays `x, y, d, mu, l1, l2` (c0 + c1 t + …; mu
  unwrapped), `tanf1, tanf2, k1, k2, rms` (fit residuals, < 1e-7 ER), `at(t) → {x, y, d, mu, l1, l2, dx, dy, dd,
  dmu, dl1, dl2}` (rates per hour), `jdTT(t)`, `hours(jdTT)`. Matches NASA's published elements for 2017-08-21 and
  2024-04-08 to ≤ 3.4e-5 ER (≈ 0.2 km).
- `surfacePoint(x, y, dDeg, muDeg) → {lat (geodetic), lon, zeta} | null` — where the line ⟂ plane through (x, y)
  meets the WGS84 surface (sunward side); zeta ≈ sin(Sun altitude). Local radii there: L1 = l1 − ζ tan f1,
  L2 = l2 − ζ tan f2 (L2 < 0 total, > 0 annular).
- `sunMoonVectors(jdTT, {fast, frame:'date'|'j2000'}) → {S, M}` (Earth radii), `fundamentalFromVectors(S, M, jdTT,
  deltaT)`, constants `K1, K2, SUN_RADIUS_ER, AU_ER, EARTH_E2` (WGS84 e²).

### `js/astro/eclipse-search.js`
- `findEclipses(jdStartUT, jdEndUT, filter={})` → array sorted by `jdUT_max`, greatest eclipse in
  [start, end). `filter`: `{solar=true, lunar=true, kinds: ['total', …], centralOnly (solar), deltaTModel
  ('default'|'canon'|'espenak-meeus'), shadowRule ('danjon' default | 'chauvenet')}`.
- `nextEclipse(jdUT, filter)` / `prevEclipse(jdUT, filter)` — strictly after/before jdUT (1e-6 d), search up to
  20000 lunations (≈1600 years), null if none. `clearEclipseCache()`.
- Per lunation: `solarEclipseForLunation(k, opts)`, `lunarEclipseForLunation(k, opts)` (null if none),
  `lunationNumber(jd)` (Meeus/NASA k: k = 0 is the new moon of 2000-01-06; the lunar eclipse of lunation k is
  at full moon k + 0.5), `meeusEclipseEstimate(k)`, `sarosNumber('solar'|'lunar', k)`, `SYNODIC_MONTH`,
  `lunarEclipseContacts(e, opts) → {P1, U1, U2, U3, U4, P4 (JD TT or null), ut: {same in UT}}` (refined, ~0.7 ms).
- IMPORTANT: returned objects are cached and shared between calls — treat them as read-only (copy before
  annotating).
- Common fields: `type 'solar'|'lunar'`, `kind`, `jdTT_max`, `jdUT_max` (= jdTT_max − ΔT/86400), `deltaT` (s),
  `deltaTsigma` (s, 1σ), `gamma` (Earth radii, + = north), `magnitude`, `lat`, `lon`, `lunation`, `saros`.
- Solar extra: `kind` 'total'|'annular'|'hybrid'|'partial'; `central` (axis hits the Earth; non-central
  total/annular exist, central:false); `magnitude` (central: (L1−L2)/(L1+L2) on the axis = Moon/Sun diameter
  ratio; partial / non-central: (l1 − Δ)/(l1 + l2), Δ = distance of the axis from the Earth's limb ellipse);
  `lat, lon` = point of greatest eclipse (on the axis, or on the limb for non-central); `sunAlt` there (deg);
  `besselian: {x, y, z, d, mu, l1, l2, tanf1, tanf2, dx, dy (per hour)}` at greatest eclipse;
  `centralLine: {jdTT_start, jdTT_end, l2Start, l2End, L2max} | null` (approximate central-line ends, linear
  axis motion, ~1 min; use besselianElements for the real path).
- Lunar extra: `kind` 'total'|'partial'|'penumbral'; `magnitude` = `umbralMagnitude` (may be negative for
  penumbral), `penumbralMagnitude`; `lat, lon` = sub-lunar point at greatest eclipse; `contacts {P1, U1, U2, U3,
  U4, P4}` JD TT (linear approximation, ≤ 10 s; null when the phase does not occur), `durations {penumbral,
  partial, total}` minutes, `shadow {umbraRadius, penumbraRadius, moonRadius, moonParallax, axisDistance}`
  degrees at greatest eclipse, `shadowRule`.
- Method: Meeus ch.49/54 mean phases give the time and an approximate γ (generous cut: |sin F| > 0.45 or
  |γ| > 1.75 solar / 1.8 lunar → no eclipse); Newton minimisation of the axis–centre distance with the fast
  series, then 1–2 full-precision steps; Besselian classification as in the Canon (hybrid = sign change of the
  umbral radius between greatest eclipse and the central-line ends).
- Shadow convention: **Danjon** (Earth's radius +1/85: umbra = 1.01·π☾ − s☉ + π☉, penumbra = 1.01·π☾ + s☉ + π☉),
  which is what NASA's Five Millennium Canon of Lunar Eclipses (Espenak & Meeus 2009) uses — confirmed: our
  umbral/penumbral magnitudes and durations match the Canon to 0.0003 / 0.07 min. `{shadowRule:'chauvenet'}`
  gives the older 2 % rule (1.02·(0.99834·π☾ ∓ s☉ + π☉), Explanatory Supplement/older NASA tables; magnitudes
  ≈ +0.005 umbral, +0.026 penumbral). Solar: k1 = 0.2725076 (penumbra), k2 = 0.272281 (umbra), as the Canon.
- Saros numbers match the Canon (formula on k, valid over the whole range).

### Accuracy (tests/astro-core.test.mjs)
Positions vs JPL DE406 (apparent RA/Dec of date in TT, 607 random dates; ″ = arcsec):

| years | Moon max/rms (″) | Moon dist max (km) | Sun max/rms (″) |
|---|---|---|---|
| −2000…−1000 | 16.5 / 7.2 | 3.9 | 1.22 / 0.60 |
| −1000…0 | 3.2 / 1.2 | 1.4 | 0.80 / 0.42 |
| 0…1000 | 1.7 / 1.3 | 0.30 | 0.43 / 0.26 |
| 1000…1600 | 1.2 / 0.8 | 0.29 | 0.42 / 0.32 |
| 1600…2400 | 0.46 / 0.13 | 0.23 | 0.25 / 0.10 |
| 2400…3000 | 0.53 / 0.35 | 0.20 | 0.20 / 0.12 |

The −2000 lunar error is mostly the different tidal acceleration of DE406 vs the LLR fit (a slowly varying,
ΔT-like shift; 16″ ≈ 30 s of lunar motion) — irrelevant next to σ(ΔT) ≈ 37 min there. Full untruncated ELP/MPP02 vs DE406 near 2000:
0.01″; our truncation error ≤ 0.23″. astronomy-engine 2.1 differs from us by up to ~4000″ (Moon) at −2000 and
~32″ today, but it differs from DE406 by the same amounts, so it is only a sanity check. Meeus examples: 47.a
(1992-04-12) apparent λ 133.167265°, Δ vs DE406 0.3 km (Meeus' own value is 4 km off); 25.b Sun RA/Dec ≤ 0.5″.

Eclipses vs NASA Five Millennium Canon (126 transcribed rows incl. complete lists 0780–0800 solar 49/49, lunar
0790–0800 26/26, solar −590…−580 29/29): kind, saros and lunation all identical; |Δγ| ≤ 0.0003; |Δmag| ≤ 0.0005;
lunar penumbral magnitude ≤ 0.0003, durations ≤ 0.07 min; ΔT(canon) within 0.5 s; time of greatest eclipse (TD):
modern ≤ 1 s, AD 790 ≤ 7 s, 585 BC ≤ 35 s, 2000 BC ≤ 101 s (ours systematically earlier — different lunar
theory, ours agrees with DE406; ≪ σ(ΔT)). Whole −1999…3000: solar 11900 (Canon 11898): partial 4202/4200,
annular 3955/3956, total 3174/3173, hybrid 569/569; lunar 12063 (Canon 12064): penumbral 4377/4378, partial
4206/4207, total 3480/3479 (the 1–2 differences are grazing cases at the classification thresholds).

vs astronomy-engine 1900–2100: solar 454 = 454 (peak time max 9 s, rms 3 s; |γ| ≤ 0.0006; 8 kind differences, all
non-central total/annular eclipses that AE calls partial, e.g. 2014-04-29 — the Canon agrees with us); lunar
459 = 459 (max 14 s, rms 4 s; 3 grazing cases with umbral magnitude −0.002…−0.004 that AE calls partial because of
its different shadow model).

Famous checks: 2024-04-08 total, greatest eclipse 18:18:30 TD (NASA 18:18:29 TD) = 18:17:20 UT with our ΔT
69.2 s (the "18:17:16" often quoted is NASA's UT with its predicted ΔT, not TD), γ 0.3431, mag 1.0566, 25.3°N 104.1°W; 2017-08-21 total γ 0.4367 mag 1.0306; 2023-10-14 annular
0.9520; 2023-04-20 hybrid; Thales −584-05-28 total γ 0.3201; AD 790-07-16 total; lunar 2025-03-14 total umbral
1.1784 (NASA 1.1784), durations 362.6/218.3/65.4 min; 2022-11-08 total 1.3588; 2023-05-05 penumbral.

### Performance (Node 22 / headless Chrome)
±1 year search cold 2.5 ms Node / 5–8 ms Chrome (incl. JIT); nextEclipse uncached 0.3 ms/step, cached ≈ µs;
1000-year scan 1.2 s (Node) / 1.3 s (Chrome); full −1999…3000 5.7 s. Moon full ~60 µs, fast ~9 µs; Sun full ~14 µs, fast ~4 µs.
Data modules add 134 KB (unminified) to the page.

### Integration changes
- `globe.setTime(t, deltaT)`: when deltaT is omitted/null it now uses `time.deltaT(jd)` (was 0). main.js passes
  ΔT explicitly and shows "ΔT = TT − UT = …" with "± σ" and an uncertainty warning when σ ≥ 30 s, and the date via
  `formatDisplayDate` (e.g. "585 BC May 28 14:22 UT (Julian)").
- Sun API is backward compatible (same names, extra fields). tests/time-sun.test.mjs updated to the VSOP values
  (Meeus 25.b) and DE406 distance.

### Tests and tools
- `node tests/astro-core.test.mjs` (astronomy-engine sections are skipped unless installed:
  `npm install --no-save --no-package-lock astronomy-engine` in /home/user/eclipse — node_modules is not mirrored).
- Regenerate the series: `node tools/astro/gen-series.mjs <ELP/MPP02 data dir> <astronomia/data/vsop87Bearth.js>`
  (truncation thresholds inside; `tools/astro/elpmpp02-full.mjs` is a full ELP/MPP02 evaluator for checks).
- Regenerate DE406 references: `python -I tools/astro/de406_ref.py <de406 dir> tests/data/de406-sunmoon.json 600`
  (needs numpy + pyerfa and the PyPI `de406` package data).

### Attribution
- ELP/MPP02: J. Chapront & G. Francou (2003), IMCCE/Observatoire de Paris; series files as redistributed by
  Yuk Tung Liu (github.com/ytliu0/ElpMpp02, reformatted data only; his GPL code was not used — our evaluator is an
  independent implementation from the paper's formulas).
- VSOP87B: P. Bretagnon & G. Francou (1988); Earth series taken from the npm package `astronomia` (MIT).
- Vondrák, Capitaine & Wallace (2011) long-term precession and IAU 2000B nutation coefficients: ported from ERFA
  (BSD-3-Clause, derived from IAU SOFA) — `eraLtpecl`, `eraLtpequ`, `eraNut00b`, `eraObl06`.
- ΔT: Espenak & Meeus, NASA Five Millennium Canon polynomials; Morrison & Stephenson (2004) σ table; observed
  values USNO/IERS (via `astronomia` data).
- Verification only (not shipped): NASA Five Millennium Canon tables ("Eclipse Predictions by Fred Espenak,
  NASA's GSFC"), JPL DE406 (PyPI `de406`), astronomy-engine (MIT, Don Cross).

### Known issues / limits
- Ancient times: our greatest-eclipse TD differs from the Canon by up to ~100 s at −2000 (theory difference);
  the real limit is ΔT (σ = 37 min at 2000 BC) — tracks then are uncertain by ~1000 km east–west. Show σ.
- ΔT 2024–2026 values are approximate and the future (bridge + parabola) is a guess; update `DT_OBS` yearly.
- Hybrid detection uses the umbral radius at greatest eclipse and at linearly estimated central-line ends; a
  hybrid whose sign change lies only between those points could be missed (none in −1999…3000 vs the Canon).
- `centralLine` ends and lunar `contacts` are approximations (≈1 min / ≤10 s); use besselianElements /
  lunarEclipseContacts for precise work. Polar motion, frame bias (≈0.02″) and the VSOP–ICRS offset are ignored.
- Eclipse objects are shared cache entries (read-only); the cache is cleared after 50000 entries.

## Task 6 — Solar eclipses

Files: `js/astro/solar.js` (new, pure), `js/eclipse-layer.js` (new, three.js), `vendor/addons/lines/` (Line2, LineGeometry,
LineMaterial, LineSegments2, LineSegmentsGeometry copied from three@0.187.0 `examples/jsm/lines`; import map in
index.html now has `"three/addons/": "./vendor/addons/"`), `js/globe.js` (per-pixel eclipse shading), `js/main.js`
(temporary `?eclipse=` wiring), `tests/solar.test.mjs` (335 checks, ~5 s), `tests/three-node-hook.mjs` (resolves
`three/addons/…` too), `tools/test_eclipse.py` (headless Chrome, 33 checks, screenshots in /tmp/eclipse-shots/eclipse).

### `js/astro/solar.js` (DOM-free; degrees, JD UT, WGS84)
Method: Besselian elements (besselian.js `besselianElements`, polynomial fit ±4 h degree 4 around greatest eclipse,
widened to ±6 h degree 5 if P1..P4 do not fit) + the Explanatory Supplement / NASA local-circumstance iteration on the
WGS84 ellipsoid (ρ sin φ′, ρ cos φ′ from geodetic latitude; ρ1/ρ2/d1 for the Earth's outline in the fundamental plane).
NASA conventions: k1 = 0.2725076 (penumbra), k2 = 0.272281 (umbra), magnitude = (L1 − m)/(L1 + L2). No refraction, no
lunar limb profile.
- `solarModel(eclipse)` → cached prepared model `{isSolarModel, eclipse, el, deltaT, t0, tg, span, at(t), jdUT(t),
  hours(jdUT), coefficients {x, y, d, mu, l1, l2} (d, mu radians; used by the band shader), tanf1, tanf2,
  contacts {P1..P4, U1..U4, C1, C2} (hours), times (same in JD UT, null if none)}`. Every function below accepts the
  eclipse-search object or this model.
- `localCircumstances(eclipse, lat, lon, height=0, {horizon=0})` → `{lat, lon, height, deltaT, deltaTsigma,
  kind ('total'|'annular'|'partial'|'none', GEOMETRIC — ignores the horizon, e.g. Sydney 2024-04-08 = 'partial' at night),
  visibleKind / visible (only phases with the Sun's centre above `horizon`), magnitude, obscuration, ratio (Moon/Sun),
  max {jdUT, alt, az, magnitude, obscuration, belowHorizon}, contacts {C1, C2, C3, C4} each {jdUT, alt, az, pa,
  belowHorizon} | null, duration (s of totality/annularity), partialDuration (s), sunrise / sunset (JD UT if the Sun
  rises/sets between C1 and C4), inProgressAtSunrise / inProgressAtSunset, visibleMax, visibleDuration}`. ~16–23 µs.
  UIs should show `visibleKind` and flag `belowHorizon` contacts.
- `solarGeometry(eclipse, {contours=[0.2,0.4,0.6,0.8], widths=true})` → `{kind, central, contacts (JD UT),
  greatest {lat, lon, jdUT, sunAlt, duration s, width km|null, magnitude, local}, centralLine [[{lat, lon, jdUT, t,
  duration, width, sunAlt, kind}]], umbra {north, south} (path limits), penumbra {north, south} (partial-zone limits),
  riseSet (closed loops: eclipse begins/ends at sunrise/sunset — together with the penumbral limits the full
  partial-visibility outline), maxRiseSet (maximum at sunrise/sunset), contours [{magnitude, north, south}]
  (iso-magnitude of maximum eclipse), ms}`. All curves are arrays of segments of `{lat, lon, jdUT, t}` with
  consecutive points ≤ ~0.7° apart; longitudes wrapped to [−180, 180) (fine for 3D; use `splitAntimeridian(points)`
  for 2D maps). Curves of maximum are traced by pseudo-arclength continuation in (surface point, time), so folds near
  sunrise/sunset have no gaps; ends located exactly on the horizon. Hybrid: central-line points carry `kind`.
- `shadowAt(eclipse, jdUT, {segments=96})` → `{jdUT, inRange (P1 ≤ t ≤ P4), axis {lat, lon}|null (sub-shadow point),
  umbra [[{lat, lon}]], penumbra [[…]] (closed polygons, clipped at the terminator), umbraKind, l1, l2, x, y}`; 0.03–0.06 ms.
- `sunMoonEcef(jdUT, deltaT)` → `{sun, moon}` apparent geocentric ECEF vectors in Earth radii (for the shader);
  `obscurationFromRadii(s, r, m)` (disc-overlap fraction); `splitAntimeridian(points)`.

### `js/eclipse-layer.js`
`createEclipseLayer({globe, scene, camera, onChange})` → `{setEclipse(e|null), setTime(jdUT), localInfo(lat, lon,
height?), setVisibleParts({...}), visibleParts, eclipse, model, geometry, shadow, group, zone, lines, labels, marker,
dispose()}`. Everything is a child of `globe.group` (Earth-fixed scene frame). `DEFAULT_PARTS` = `{band, centralLine,
umbraLimits, penumbra, maxRiseSet, contours, labels, greatest, shadow, shadowOutline}` (all true).
- Band (path of totality/annularity): a shell mesh r = 1.0006 whose fragment shader solves the local circumstances per
  pixel from the Besselian polynomials (Newton for the time of maximum, |L2| vs m, Sun up at maximum or at an internal
  contact) → exact, anti-aliased band edges and ends at any zoom, no tessellation or ±180° problems; hybrid eclipses
  change colour along the path. Total = dark violet fill + light violet edge glow; annular = orange. Uniform
  `partialTint` (URL `?tint=0.15`) optionally tints the partial zone by magnitude (off by default).
- Vector curves (LineSegments2 fat lines, pixel widths, r = 1.0016, depth-tested, chords subdivided ≤ 0.8° so they never
  cut through the globe): central line (2 px), umbral limits, penumbral limits + rise/set loops (partial-zone outline),
  max-at-rise/set (dotted), iso-magnitude contours 0.2…0.8 (dashed) with small sprite labels, greatest-eclipse ring
  marker (constant pixel size), and the umbra (red; orange when annular) / penumbra (light blue) outlines at the current
  time from `shadowAt` (rebuilt in `setTime`, ~0.2 ms).
- Shadow on the ground: per fragment in the Earth shader (globe.js). `globe.setTime` sets uniforms `sunPosER`,
  `moonPosER` (scene frame, Earth radii) and `eclipseOn` (geocentric elongation < 1.7°); the shader computes the
  topocentric solar-disc obscuration for the WGS84 surface point of each pixel and multiplies direct sunlight and
  twilight by `(1 − obscuration)^eclipseExponent` (2.2 → after sRGB encoding brightness ≈ 1 − obscuration, verified in
  test_eclipse.py); inside the umbra the night-side floor is lowered (near-black) and city lights show at
  `umbraLights` = 6 %. `eclipseGain` (0/1) = `parts.shadow`. Works for any time, also without a selected eclipse.
- Lunar (task 7): `setEclipse(lunarEclipse)` already sets kind 'lunar', hides the solar parts and `localInfo` returns
  null — add the lunar drawing in `setEclipse`/`setTime`/`localInfo` branches.

### main.js (temporary until task 10)
`?eclipse=next|prev|2024-04-08` → nearest solar eclipse (±200 d) or next/previous from now; time = greatest eclipse,
camera starts at the greatest-eclipse point (`selectEclipse(e)` flies there for later selections). `?offset=-30`
minutes from greatest eclipse; `?animate=1&speed=10` loops P1→P4 at `speed` min/s; `?parts=band,centralLine,…`;
`?tint=`. The info text shows kind, saros, magnitude, γ, greatest eclipse time/place, duration and path width; the
hover/click readout shows local circumstances. `eclipseApp.eclipseLayer`, `eclipseApp.selectEclipse(e)`,
`eclipseApp.setTime(jd)`.

### Accuracy (tests/solar.test.mjs)
| check | ours | reference |
|---|---|---|
| 2024-04-08 greatest eclipse | 25.29°N 104.15°W, 4m27.9s, 197.5 km | NASA 25.29°N 104.14°W, 4m28.1s, 197.5 km |
| 2017-08-21 | 36.97°N 87.67°W, 2m40.0s, 114.7 km | NASA 36.97°N 87.67°W, 2m40.2s, 114.7 km |
| 2023-10-14 annular | 11.37°N 83.11°W, 5m17.1s, 187.5 km | NASA 11.37°N 83.10°W, 5m17s, 187 km |
| 2026-08-12 | 65.22°N 25.24°W, 2m18.1s, 293.5 km | NASA 65.2°N 25.2°W, 2m18.2s, 294 km |
| 2027-08-02 | 25.50°N 33.17°E, 6m22.4s, 257.6 km; Luxor C2 10:02:08 C3 10:08:28 = 6m20.5s | NASA 25.48°N 33.18°E, 6m22.6s, 257.7 km |
| 2023-04-20 hybrid | 76.0 s, 48.9 km | NASA 76 s, 49 km |
| 2025-03-29 partial | magnitude 0.9376 | NASA 0.9376 |
| Dallas 2024 totality | 18:40:43–18:44:34 | NASA 18:40:43–18:44:35 |
| Copenhagen 2025-03-29 | mag 0.3224, obsc 0.2118, C1 10:31:24 max 11:22:20 C4 12:13:27 | astronomy-engine: obsc 0.2107, Δt −8.9/−5.4/−1.6 s |
| Copenhagen 2026-08-12 | mag 0.8633, obsc 0.8354, C1 17:10:10 max 18:03:38 C4 18:54:47, Sun 5.5° | AE obsc 0.8343, Δt +2.0/+3.3/+4.5 s |
| 18 places (2017–2027) vs independent topocentric root finding (same ephemerides) | contacts ≤ 0.001 s, mag/obsc ≤ 4e-5 | — |
| same 18 places vs astronomy-engine `SearchLocalSolarEclipse` | contacts ≤ 8.9 s, obscuration ≤ 0.0013 | AE: other Moon theory/radius (1737.4 km) |
| greatest-eclipse point vs AE (7 eclipses) | ≤ 4.5 km, ≤ 3.9 s | — |
| curves vs localCircumstances | penumbral limits mag ≤ 1e-11, umbral limits duration 0.000 s, contours ≤ 2e-11, rise/set Sun alt ≤ 1.6e-4° | — |
| shadowAt outlines | contact time at each vertex ≤ 0.03 s | — |
Edge cases tested: all 111 eclipses 1990–2040 (no errors, max step 0.69°), 2021-06-10 (central line to 88.3°N),
2014-04-29 non-central annular, 2023-04-20 hybrid, 2025-03-29 partial-only, 2021-12-04 Antarctica, 2016-03-09 across
180°, Thales −584-05-28 (path through Asia Minor with ΔT 5.1 h ± 8 min), AD 790, Valencia 2026 (eclipse ends after sunset).
Performance: `solarGeometry` 10–60 ms (Node and Chrome; first call ~110 ms incl. JIT), `setEclipse` ≤ 75 ms in
headless Chrome, `shadowAt` 0.05 ms, layer `setTime` 0.2 ms, band + Earth shaders ~2.6 ms/frame in SwiftShader.

### Tests / screenshots
`node tests/solar.test.mjs` (astronomy-engine part needs `npm install --no-save --no-package-lock astronomy-engine`),
`python3 tools/test_eclipse.py` (selection, all parts visible, shader brightness vs obscuration at umbra/penumbra/outside,
shadow follows setTime, outlines hidden outside P1..P4, localInfo, partial/non-central/hybrid/polar/±180° eclipses with
no segment > 0.02 ER, setVisibleParts, setEclipse(null), lunar stub, timing, no console errors).
`python3 tools/screenshot.py --out /tmp/eclipse-shots/task6c "eclipse=2024-04-08" "eclipse=2024-04-08&offset=-30" …`.

### Known issues
- `kind` from localCircumstances is geometric (night-side places can be 'partial'); use `visibleKind`/`visible`.
- No refraction and no lunar limb profile: real contact times differ by ±1–2 s (more for grazing places); the
  horizon test uses the geometric Sun centre at 0° (option `horizon`).
- Shadow brightness is a visualisation (exponent 2.2), not photometry; at whole-globe zoom the ~200 km umbra is only a
  few pixels — the red umbra outline marks it.
- Contour labels are 3D sprites drawn under the 2D city-label canvas: a city name can cover a contour label. Task 10
  could feed them into the label placement. The top-left info text overlaps labels (pre-existing).
- Contours are iso-magnitude curves (NASA style), not obscuration.
- Band colours for hybrid eclipses switch at the exact total/annular transition; the vector central line and limits
  use the total style for hybrids.
- `tools/test_controls.py` "D slides picture right" can fail when the machine is busy (slow SwiftShader frames, dt cap
  0.1 s — pre-existing timing sensitivity); passes on rerun.

## Task 7 — Lunar eclipses

Files: `js/astro/lunar.js` (new, pure), `js/eclipse-layer.js` (lunar drawing), `js/main.js` (`?eclipse=` picks either
type, `&type=`), `js/astro/eclipse-search.js` (`shadowRadii` now exported), `tests/lunar.test.mjs` (352 checks, ~5 s),
`tools/test_eclipse.py` (lunar section; 48 checks total).

### `js/astro/lunar.js` (DOM-free; degrees, JD UT, WGS84)
Shadow = Danjon rule (as the Canon / eclipse-search). Contacts are geocentric (same for everyone). Visibility = topocentric
altitude of the Moon's CENTRE above `horizon` (default 0°, geometric = NASA maps); `{refraction:true}` uses the apparent
altitude (Sæmundsson) — Moon visible ~0.5° longer (moonset 2–4 min later at 55°N).
- `lunarCircumstances(eclipse)` → cached `{isLunarCircumstances, eclipse, kind, deltaT, deltaTsigma, saros, gamma,
  umbralMagnitude, penumbralMagnitude, max (JD UT), contacts {P1,U1,U2,U3,U4,P4} (JD UT|null, refined with
  `lunarEclipseContacts`: full-precision Newton, ≪1 s), contactsTT, durations {penumbral, partial, total} (min),
  phases [{name, start, end}], shadowMax (moonShadowAt at max), subLunarMax}`. Every function below accepts the
  eclipse-search object or this result. `phaseAt(L, jdUT)` → 'none'|'penumbral'|'partial'|'total'. `CONTACT_NAMES`.
- `localCircumstances(eclipse, lat, lon, height=0, {refraction=false, horizon=0})` → `{kind, deltaT, deltaTsigma,
  contacts {P1..P4: {jdUT, alt, az, altApparent, visible, phase}|null}, max {…}, events [{type 'rise'|'set', jdUT, phase,
  az}], moonrise, moonset (first in P1..P4 or null), intervals [[start,end]] (Moon up), visibleKind
  ('total'|'partial'|'penumbral'|'none'), visibility ('total visible'|'partial only'|'penumbral only'|'not visible'),
  visible, entire (whole P1..P4 visible), totalityEntire, visibleDuration (min), best {jdUT, alt, az, phase,
  umbralMagnitude, penumbralMagnitude}|null}` — best = visible instant closest to greatest eclipse. ~2 ms.
- `moonShadowAt(jdUT, {deltaT, shadowRule, observer:{lat, lon, height}})` → `{offset, umbraRadius, penumbraRadius,
  moonRadius, moonParallax (deg, geocentric), offsetMoonRadii, umbraMoonRadii, penumbraMoonRadii, pa (position angle of
  the SHADOW CENTRE seen from the Moon's centre, N via E), shadowX/shadowY (shadow centre in Moon radii, x = celestial
  east, y = north — draw east LEFT on a sky view), umbralMagnitude, penumbralMagnitude, umbralFraction,
  penumbralFraction (disc area inside umbra/penumbra), phase, moon {ra, dec, dist_km}, shadow {ra, dec}, subLunar,
  moonEcef, observer? {alt, az, altApparent, parallacticAngle q, zenithAngle = pa − q}}`. For a zenith-up corner view
  (task 8) rotate position angles by −q (feature at p is at angle p − q from "up", counter-clockwise). ~0.1 ms.
- Geometry: `moonEcef(jdUT, deltaT, {fast})` (ER), `subPoint(M)` (geocentric lat = declination),
  `horizonCurve(M, {step=2, refraction, horizon})` → `{subLunar, loop [{lat, lon, rising}] (closed, 180 pts, exact
  WGS84 topocentric alt = horizon, ≈ 89.1° from the sub-lunar point), rise / set (halves; rising = Moon east of the
  meridian = western edge of the Moon-up cap), riseSplit / setSplit (split at ±180° for 2D maps)}`.
  `lunarVisibility(eclipse)` → `{contacts: [{name, jdUT, subLunar, loop, rise, set, riseSplit, setSplit}], max {…},
  subLunarTrack [{lat, lon, jdUT}] (5 min), samples}` (5–12 ms).
  `visibilitySamples(eclipse, {stepMin=10})` → `{times, phases, moons (ECEF), h0, classify(lat, lon) → {any, entire,
  umbralAny, umbralEntire, totalAny, totalEntire, maxAlt, minAlt}}` (sampled every 10 min + all contacts).
  `visibilityRegions(eclipse, {res=1})` → outline polylines `{any, entire, umbralAny, totalAny, totalEntire}`
  (marching squares on a 1° grid of the extreme altitude over the phase; closed loops repeat the first point;
  80–175 ms, call lazily). Band between `entire` and `any` = eclipse in progress at moonrise/moonset; outside `any` =
  not visible. Includes the near-polar places where the Moon only skims above the horizon mid-eclipse.

### Drawing (`js/eclipse-layer.js`, same `createEclipseLayer` API)
`setEclipse(lunar)` → `model` = lunarCircumstances, `geometry` = lunarVisibility, `setTime` updates `shadow`
(= moonShadowAt) and `phase`, `localInfo` = lunar localCircumstances. Lunar objects under `layer.lunar = {zone, lines
{P1..P4}, labels, moonMarker, uniforms}` (solar `lines`/`zone`/`labels` untouched and hidden). New parts in
`DEFAULT_PARTS`: `moonUp`, `contactCurves`, `contactLabels`, `riseSetZone`, `moonMarker`.
- Shell r = 1.0006 shader (per pixel, WGS84 topocentric altitude from Moon ECEF positions): Moon-up-NOW tint (blue-grey
  before/after, bluish penumbral, amber partial, red totality; alpha 0.07–0.11 — mostly on the night side) with a crisp
  1–2 px edge = the Moon-on-the-horizon circle at the current time; faint screen-space diagonal hatching where the
  eclipse is in progress at moonrise/moonset (≤ 48 sampled Moon positions).
- Contact curves as fat lines: P1/P4 dashed grey-blue, U1/U4 orange, U2/U3 red; labels "P1"… on the west (moonrise)
  and east (moonset) halves; notes "eclipse at moonrise" / "eclipse at moonset" on the max-horizon curve.
- Sub-lunar point: 20 px eclipsed-Moon icon drawn from moonShadowAt (north up, east left; coppery in totality).
- Label sprites now optionally use `horizonCull` (no depth test, hidden behind the horizon) — flat sprites were cut
  by the curved surface at oblique angles.
- Cost: lunar setEclipse ≤ 13 ms, setTime 0.15 ms (headless Chrome).

### main.js (temporary)
`?eclipse=2025-03-14` picks the nearest eclipse of either type (±200 d); `?eclipse=next|prev`; `&type=lunar|solar`
filters. Info text: kind, saros, umbral/penumbral magnitude, γ, greatest eclipse + sub-lunar point, duration, all contacts,
current phase; hover/click readout: visibility, moonrise/moonset with phase, best moment, contacts (↓ = Moon down).
`?animate=1` works for lunar too (P1→P4). The initial view for a lunar eclipse looks at the sub-lunar point at
greatest eclipse (the contact curves are then all near the limb — use `&view=lat,lon` to see them; task 10 may pick a
better default).

### Verification (`node tests/lunar.test.mjs`)
| check | ours | reference |
|---|---|---|
| 2025-03-14 contacts (UT) | P1 03:57:28 U1 05:09:37 U2 06:26:04 max 06:58:47 U3 07:31:28 U4 08:47:54 P4 10:00:08 | NASA 03:57:28 05:09:40 06:26:06 06:58:43 07:31:26 08:47:52 10:00:09 (Δ ≤ 4 s; ΔT 69.1 s) |
| 2025-03-14 | umbral 1.1784, totality 65.4 min | NASA 1.1784, 65 min |
| 35 Canon rows (2018–2029, AD 790–800) | kind & saros identical; |Δmag| ≤ 0.0003; |Δduration| ≤ 0.11 min | NASA Canon |
| 2022-11-08 / 2025-09-07 | 1.3588, 85.0 min / 1.3618, 82.1 min | Canon 1.3589, 85.0 / 1.3619, 82.1 |
| 2023-10-28 partial | 0.1220, partial 77.3 min | 0.1220, 77.4 |
| 2024-03-25 penumbral | pen. 0.9556, 279.2 min | NASA 4h39m |
| 0792-06-09 / −720-03-19 | 1.7002 / total, ΔT 5.70 h ± 9 min | Canon 1.7005 / Almagest: total |
| Copenhagen 2025-03-14 | partial only: Moon sets 05:28:29 UT during the partial phase (U1 alt 2.6°, U2 −8.0°) | AE SearchAltitude 05:28:29 (Δ 0.0 s) |
| Copenhagen 2025-09-07 | total visible: Moon rises 17:50:35 UT during totality (U2 17:30:46, U3 18:52:52) | AE 17:50:35 (Δ 0.0 s) |
| Babylon −720-03-19 | totality visible, U1 at Moon alt 21° | Ptolemy: began well over an hour after moonrise |
| contact altitudes vs AE `Horizon` / coords.observe | ≤ 0.6″ / ≤ 1e-4° | — |
| vs AE SearchLunarEclipse 2000–2040 (92) | kinds 92/92, peak ≤ 14 s, contacts ≤ 69 s | AE uses another shadow model |
| moonShadowAt at contacts | magnitude 0/1 to 5e-9 | — |
| horizon curves / regions | alt on curve ≤ 1e-8°; region outlines flip the classification; classify = localCircumstances at 1470 random places | — |
Browser (`python3 tools/test_eclipse.py`): lunar selection, phase at max/U1/before P1, six curves without long segments,
Copenhagen readout, Moon-up tint brightens the Moon-up night side and leaves Moon-down regions unchanged, timing,
`?eclipse=next&type=lunar|solar`, no console errors. Screenshots: `/tmp/eclipse-shots/task7/`, mirrored to
`/mnt/project-files/eclipse-screens/task7/`.

### Known issues
- NASA quotes greatest eclipse 06:58:43 for 2025-03-14, we get 06:58:47 (contacts agree to ≤ 2 s; the Canon row
  06:59:56 TD − 75 s = 06:58:41 uses its predicted ΔT). Not significant.
- Rise/set is for the Moon's centre (NASA maps convention), not the upper limb; `refraction` flag optional.
- Sub-lunar point and the Moon icon use the geocentric latitude (= declination), not geodetic (≤ 0.2°).
- The hatching is screen-space (does not scale with zoom) and the Moon-up tint is subtle by design; on the day side
  hatching slightly hazes the map. 3D labels (P1…, notes) can sit under 2D city labels (city canvas is on top).
- `visibilityRegions` is ~0.1–0.2 s; not used by the globe (the shader classifies per pixel), meant for 2D maps/tests.
- Moon-up region uses `horizon` 0 geometric in the shader (no refraction option wired in the layer).

## Task 8 — Sky views

Files: `js/astro/sky.js` (new, pure), `js/skyviews.js` (new, 2D canvas corner views), `js/pin.js` (new, selected-place pin),
`js/main.js` (wiring), `assets/moon.jpg` (new), `tools/assets/make_moon.py`, `tests/skyviews.test.mjs` (86 checks),
`tools/test_skyviews.py` (headless Chrome, 22 checks, screenshots in /tmp/eclipse-shots/skyviews).

### Conventions
- **Zenith up**: screen-up = the observer's zenith, screen-right = increasing azimuth (as the observer sees the sky).
  A sky position angle p (N via E) is drawn at `p − q` counter-clockwise from up, q = parallactic angle of that body
  (topocentric HA/Dec). On a y-down canvas an angle θ points to `(−sin θ, −cos θ)`. Cross-checked against an
  independent alt/az tangent-plane (gnomonic) construction (`zenithUpOffset`) to 1e-11°.
- Everything topocentric (coords.js `observe`, full series, our ΔT). Altitudes in readouts are geometric (no refraction);
  "above the horizon" = refracted upper limb > 0. Refraction also squashes the discs vertically near the horizon.
- Local time = **local mean solar time** = UT + lon/15 h (labelled "Local mean solar time", "(+1 day)" when the date differs).

### `js/astro/sky.js` (DOM-free)
- `skyState(jdUT, lat, lon, {deltaT, height}) → {sun, moon, solar, phase, moonAxis, deltaT}` (~0.1 ms):
  `sun`/`moon` = `{alt, altApparent, az, ra, dec, sd (topocentric semidiameter), q (parallactic angle), ha, dist_km}`;
  `solar` = Moon centre relative to the Sun: `{sep, pa, angle (= pa − q_sun), x, y (Sun radii, x right, y up),
  magnitude (fraction of the Sun's diameter, NOT the NASA k1 convention: ≤ 0.0005 larger than localCircumstances),
  obscuration, ratio, kind 'none'|'partial'|'annular'|'total', gap (= sep − |rM − rS|, ≤ 0 central)}`;
  `phase` = topocentric `{illuminated, phaseAngle, elongation, dLon (Moon − Sun ecliptic lon, geocentric), waxing, name,
  brightLimbPA, brightLimbAngle (= PA − q_moon)}`; `moonAxis {pa, angle}` = Moon's north pole approximated by the
  ecliptic pole (error ≲ 1.5° + optical libration; libration of the texture is not modelled).
- Helpers: `parallacticAngle(ha, dec, lat)`, `enuFromAltAz`, `zenithUpOffset(altA, azA, altB, azB)`, `solarDiscs(rS, rM, sep)`,
  `moonPhaseName(dLon)` (New/First quarter/Full/Last quarter within ±6–7° of 0/90/180/270, else crescent/gibbous),
  `localMeanTime(jdUT, lon) → {hours, text, dayOffset}`.

### `js/skyviews.js`
`createSkyViews({container, getCities, assetBase='assets/', onChange}) →
{setPlace(lat, lon, {source:'hover'|'selected', name?}), setTime(jdUT, deltaT), setEclipse(e|null), update(), setVisible(bool),
visible, dispose(), ready (Promise, moon texture), state() → {place, sky, hover, selected, eclipse}, lastMs, panels, root}`.
- `setPlace(null, null, {source:'hover'})` = pointer left the globe → falls back to the selected place; `source:'selected'`
  with null clears the selection. Place = hover ?? selected ?? default (greatest-eclipse point / sub-lunar point at
  greatest eclipse when an eclipse is set, else the sub-solar point), tagged "hover" / "selected" / note in the header.
- Name: `placeName(lat, lon, cities, maxKm=50)` (exported) = nearest cities.json entry within 50 km, else "32.78°N 96.80°W".
- Layout: Sun panel top-right, Moon panel bottom-right (bottom offset 78 px for task 10's time slider; CSS var
  `--sv-bottom`), width = clamp(min(0.27·innerHeight, 0.24·innerWidth), 130, 210) px; header click collapses/expands
  (persisted in localStorage `eclipse.skyviews.collapsed.sun|moon`). The module injects its own `<style>`; panels have
  pointer-events and stop pointerdown/wheel from reaching the globe.
- Redraw only when time/place/eclipse/size changed, once per animation frame (requestAnimationFrame); measured
  0.24 ms mean / 0.7 ms max per redraw (both views, dpr 2, headless Chrome). Live mode redraws once per second.
- Sun view (Sun radius ≈ 25 % of the view, same angular scale for the Moon): sky colour from the Sun's altitude
  (night → astronomical/nautical/civil twilight → golden → day; `skyColors(alt, obscuration)` exported), darkened towards
  a deep-blue/360°-sunset sky by obscuration; limb-darkened photosphere, redder near the horizon; Moon = black silhouette
  in front of the Sun, slightly darker sky + faint outline outside it; corona (pre-rendered, fades in as the last sliver
  disappears, full in totality), Baily's beads / diamond ring + pink chromosphere within ±0.05 Sun radii of C2/C3;
  annular ring falls out naturally; ground + horizon line when the horizon is inside the ~1° field; Sun below the horizon →
  dimmed ghost + "Below horizon (alt −12.3°)". Readout: local mean solar time, Sun alt/az, eclipse now (kind, magnitude,
  % covered), and for the selected solar eclipse the local circumstances (kind, visible kind, max UT, magnitude, Sun alt,
  totality/annularity duration and C2–C3) from solar.js `localCircumstances` (cached per place/eclipse).
- Moon view (Moon radius ≈ 34 % of the view): `assets/moon.jpg` rotated to the Moon's axis, topocentric phase
  (terminator ellipse, soft edge, ~10 % earthshine at night; the dark side blends into a daytime sky; lit side paler by
  day), horizon extinction tint. Lunar eclipse (whenever `moonShadowAt` gives penumbral magnitude > 0, independent of the
  selected eclipse): penumbra ring gradient, umbra multiplied in copper (darker towards the axis, orange edge, faint
  turquoise fringe; darker during the partial phase). Shadow direction = `moonShadowAt.pa − q_moon` (geocentric pa; the
  observer's parallax shifts it ≪ 1 %). Readout: alt/az, phase name, % lit, "in front of the Sun" during a solar eclipse,
  "Total/Partial/Penumbral lunar eclipse now" + umbral/penumbral magnitude.

### main.js / pin
- `onHover` → `skyViews.setPlace(lat, lon, {source:'hover'})` (null on leave), `onClick` → `selectPlace(lat, lon)` = pin +
  selected place + readout; `updateTime` → `skyViews.setTime(jd, ΔT)`; `selectEclipse` → `skyViews.setEclipse(e)`.
  `data-ready` also waits for `skyViews.ready`. New temporary URL params: `?place=lat,lon` (initial selection), `?sky=0`.
  `eclipseApp.skyViews`, `eclipseApp.pin`, `eclipseApp.selectPlace(lat, lon, {name})` (null clears).
- `createPin({globe, heightPx=22, color})` → `{sprite, set(lat|null, lon), get(), dispose()}`: red map-pin sprite, tip on
  the surface, constant pixel size, no depth test but hidden behind the horizon (city-label face test).

### Asset
`assets/moon.jpg` (512×512, 53 KB): orthographic near-side view (sub-Earth point 0°/0°, lunar north up, Mare Crisium
right) rendered by `tools/assets/make_moon.py` from the NASA SVS **CGI Moon Kit** LROC colour albedo map
(`lroc_color_poles_16k.tif` per its EXIF; obtained as `lunar_surface.jpg` from github.com/vasturiano/globe.gl
example/moon-landing-sites). NASA imagery — public domain; credit "NASA's Scientific Visualization Studio (LRO/LROC)".

### Verification
- `node tests/skyviews.test.mjs` (86 checks): Dallas 2024-04-08 18:42 UT total, centred (sep 0.5′); at the local maximum
  for Dallas 2024, Copenhagen 2026-08-12 (mag 0.8637 / obsc 0.8354, Sun 5.5° WNW, Moon offset below the Sun),
  Albuquerque 2023-10-14 annular (Moon inside the Sun), Copenhagen 2025-03-29 (Moon upper right): kind, magnitude and
  obscuration vs solar.js localCircumstances (≤ 0.0005 / ≤ 0.0002), separation minimal at max, PA and separation vs
  astronomy-engine topocentric `Equator` (same ΔT; ≤ 0.6° / 4″); p − q vs the alt/az tangent plane (≤ 0.05° on eclipses,
  2000 random cases for the celestial pole ≤ 1e-10°); Meeus 48.a (k 0.6786, χ 285.0°); 2025 phases (full 03-14, first
  quarter 03-06, last quarter 03-22, new 03-29, crescents/gibbous); bright-limb PA vs astronomy-engine (40 dates, ≤ 0.02°),
  illuminated vs AE geocentric (≤ 0.007); evening crescent lit towards the lower right; local mean time; placeName
  (Dallas, Copenhagen, ocean, 60 km away, ±180°); sky colours; timing (skyState ~0.1 ms, placeName ~12 µs).
- `python3 tools/test_skyviews.py` (22 checks): default place, hover preview = point under the cursor, click → selected +
  pin + "Dallas", leaving the globe → selected, readouts, setTime redraw, < 2 ms, collapse persisted, setVisible, ?place=,
  coppery Moon pixels in totality, canvases at dpr 2, no console errors.
- Screenshots (`python3 tools/screenshot.py --out /tmp/eclipse-shots/task8/final …`): Dallas totality, Copenhagen
  2026 deep partial at low Sun, Albuquerque annular, Mexico City total lunar 2025-03-14, Copenhagen evening crescent,
  Sydney with the Sun/Moon below the horizon; copies in `/mnt/project-files/eclipse-screens/task8/`.

### Known issues
- Panels cover the right edge of the globe and the city labels under them (labels don't know about UI zones; task 10
  could reserve the panel rectangles). The top-left `#info` and bottom-left `#hover` texts are still the temporary ones.
- Moon texture has no libration and the axis is the ecliptic pole approximation; the lunar limb profile is ignored
  (beads are stylised, placed around the last-light direction, not from real valleys).
- Corona/beads/colours are a visualisation, not photometry; the corona orientation is arbitrary (not the solar axis).
- Lunar shadow colours are fixed (no Danjon L estimate); penumbral shading is subtle by design.
- `tools/test_controls.py` ("D slides picture right", "Q rotates back") and `tools/test_labels.py` (dpr 2 tilt/update-time
  thresholds) are timing-sensitive on slow SwiftShader frames (≈ 340 ms/frame at dpr 2 here); measured frame time with
  and without the sky views is the same (338 vs 340 ms), so these flakes are pre-existing.

## Task 9 — Verification

Files: `tools/verify/run.mjs` (single entry point → `VERIFICATION.md` at the repo root + `tools/verify/data/results.json`),
`tools/verify/fetch_refs.py` (downloads the reference catalogs), `tools/verify/independent.py` (independent eclipse geometry
in Python), `tools/verify/browser_maya.py` (headless-Chrome Maya-era check + screenshots), `tools/verify/data/`
(`canon-solar.csv.gz`, `canon-{solar,lunar}-saros.csv.gz`, `sources.json` with sha256 of the downloads, `targets.json`,
`independent.json` = cached Python results). New API: `solar.js greatestEclipseCircumstances(eclipse)` → `{lat, lon, jdUT,
sunAlt, magnitude, duration, width}` (the greatest-eclipse subset of `solarGeometry`, ~2 ms instead of 10–60 ms).

### How to run
- `node tools/verify/run.mjs` (~35 s; `--quick` = 1800–3000 only; `--refresh` recomputes the Python references).
  It re-runs `independent.py` automatically when the target list changes, if Python has `skyfield`, `pyerfa`, `numpy`
  and the ephemerides exist (`--de421 PATH/de421.bsp`, `--de406 DIR`; defaults `/tmp/t9dl/sfx/skyfield_data/data/de421.bsp`
  and `/tmp/pyref/x/de406-1997.1/de406`, env `VERIFY_DE421` / `VERIFY_DE406`); otherwise it uses the cached `independent.json`.
  Get them with `pip download --no-deps skyfield-data de406` and unzip/untar into fresh scratch dirs (data only).
- `python3 -I tools/verify/fetch_refs.py` re-downloads the catalogs (fresh temp dir; JSON/binary parsed as data).
- `python3 tools/verify/browser_maya.py [--out DIR]` (default out `/mnt/project-files/eclipse-screens/task9/`).

### References obtained (NASA's site is blocked; all independent of our code)
- NASA Five Millennium Canon of Solar Eclipses, all 11 898 rows −1999…+3000 incl. Besselian elements, greatest-eclipse
  point, path width, central duration: JSON from github.com/gmiller123456/FiveMillenniumCanonOfSolarEclipses-Besselian-Elements
  (raw.githubusercontent.com; the GitHub API/codeload are blocked, raw works).
- NASA solar + lunar Saros catalogs (Saros 1–180): PyPI wheel `saros-eclipse` 0.1.1 (binary tables; our own parser; its
  "unix time" encodes NASA's printed Julian/Gregorian date with a proleptic-Gregorian formula, inverted exactly). Gives
  lunar TD of greatest eclipse, type, saros, phase durations for 11 634 of the 12 064 Canon lunar eclipses (series ≤ 0 and
  ≥ 181 are missing).
- Skyfield 1.55 + JPL DE421 (`skyfield-data` 7.0.0 wheel, 1900–2050) and JPL DE406 (PyPI `de406`) + pyerfa for the ancient
  range. `independent.py` re-derives everything (shadow axis, WGS84 intersection, topocentric disc contacts, path width by
  bisection perpendicular to the track, Danjon lunar shadow) without our JS. Skyfield's own `eclipselib` lunar finder too.
- astronomy-engine (if installed) for counts 1900–2100. NB `np.load(constants.npy)` now uses `allow_pickle=False`
  (structured array, no pickle).

### Headline results (VERIFICATION.md, 0 failing checks)
- Solar Canon: 11 898/11 898 matched by lunation; saros identical (11 604 with a Saros row); kinds identical except 2
  sub-arcsecond grazing cases (−1577-03-30, 332-03-13) where DE406 sides with us; |Δγ| ≤ 0.0005, |Δmag| ≤ 0.0008 over 5000 yr;
  greatest-eclipse time 1900–2100 ≤ 0.9 s (−2000: ≤ 102 s, ours earlier = ELP-2000/82 vs ELP/MPP02 ≈ DE406); central
  greatest-eclipse point ≤ 7.4 km modern (Canon rounds to 0.1°); Besselian x/y ≤ 7e-5 ER, l1/l2 ≤ 2.4e-5 modern; central
  duration ≤ 0.7 s (all ~7 500 central eclipses); width ≤ 1 %/≤ 3 km when the Sun is ≥ 35° high.
- Lunar Saros catalog: 11 633/11 634 matched, kinds and saros identical, time ≤ 3 s modern (≤ 107 s at −2000), durations
  ≤ 0.13 min modern except grazing phases. The one Canon row we lack (−780-12-13 penumbral, 5.2 min) has DE406 penumbral
  magnitude −0.0002 (we and DE406 say no eclipse).
- Skyfield/DE421: 39 central eclipses 1910–2045: greatest eclipse ≤ 0.5 s, |Δγ| ≤ 4e-5, point ≤ 0.74 km, duration ≤ 0.02 s,
  width ≤ 0.07 %; 9 non-central limb points ≤ 0.3 km; 14 city/eclipse pairs: contacts ≤ 0.62 s, magnitude/obscuration
  ≤ 5e-5; 16 lunar eclipses: all contacts ≤ 0.5 s, γ ≤ 3e-5, magnitudes ≤ 7e-5; Skyfield eclipselib 1900–2050: 343 = 343.
- Maya era (AD 250–900, 30 solar + 10 lunar incl. every central eclipse at Tikal/Palenque/Copán/Chichén Itzá/Calakmul and
  all eclipses seen from Tikal 755–790), Thales −584-05-28, −1999 edge: kinds = Canon; vs DE406 Δt ≤ 3.4 s, γ ≤ 1e-4, point
  ≤ 1.5 km (AD era); −1999: Δt −29 s, 15 km. ΔT σ shown per eclipse (AD 790: ±82 s → ±0.34° lon; 585 BC ±7.7 min → ±1.9°;
  −1999 ±19 min → ±4.9°).
- Subsolar point (what `globe.setTime` uses) vs DE406/ERFA and DE421 at −1999…2024: ≤ 3″ except −1999 (61″ in longitude:
  IAU 1982 GMST polynomial vs ERA-based sidereal time extrapolated 4000 yr ≈ 4 s of ΔT; absorbed in ΔT, σ there 20 min).

### Discrepancies found
- Reference-side (documented, no code change): (1) Canon path widths at greatest eclipse are systematically narrower than
  the true width perpendicular to the track when the Sun is low (2–10 % near |γ| 0.95, e.g. 2026-02-17: Canon 616.3 km, ours
  637.6, Skyfield/DE421 637.5); (2) Canon greatest-eclipse points of non-central eclipses differ by up to 0.2° (some look like
  geocentric latitudes); independent geometry agrees with ours to 0.3 km; (3) NASA tabulates μ for ΔT = 0 (compare with
  `besselianAt(jd, {deltaT: 0})`); (4) the Saros tables miss series outside 1–180.
- Fixed: Julian-date time readouts. `skyviews.js` and `main.js` took `formatDisplayDate(..., {seconds:true}).slice(-8)`, which
  returned "(Julian)" instead of the clock time for every date before 1582 (Sun panel "max (Julian) UT", hover/click contacts).
  Now `calendarNote: false`. No error beyond tolerance was found in js/astro/.
- Added `greatestEclipseCircumstances` (+17 checks in tests/solar.test.mjs vs solarGeometry and Skyfield/DE421 widths).

### Maya-era end-to-end (headless Chrome, `browser_maya.py`, 21/21 checks)
Total solar eclipse of AD 797 Aug 26 (Julian), saros 96, γ 0.2555, greatest 19:02:15 UT at 22.23°N 98.37°W, 4m21s, 182 km;
path over Veracruz, Chiapas (Tuxtla: total 4m13s, 19:20:08–19:24:22 UT, Sun 71°) and Guatemala. Palenque: partial 0.984
(Tikal 0.934); with ΔT +3σ Palenque would be inside (VERIFICATION.md section 6, ΔT = 49 min ± 80 s → ±0.33° / ±35 km per σ).
In the page: eclipse found, ΔT ± σ note shown, globe subsolar point = subsolarPoint(jd, ΔT(jd)), layer localInfo =
localCircumstances, no console errors. Screenshots `/mnt/project-files/eclipse-screens/task9/maya-0797-08-26-{greatest,
palenque-max,tuxtla-totality}.png`. Other Maya-site central eclipses: AD 450 Apr 27 total (Tikal 3m55s, Palenque 5m58s), 630 Aug 14
total at sunset, annulars 342, 552, 624, 642, 689, 696, 744 (Tikal/Copán), 847; AD 790 Jul 16 total passes south of
the Maya area (Tikal 0.91).

### Known issues / limits
- Reference catalogs are third-party mirrors of NASA's tables (spot-checked identical with the task-5 transcriptions).
- Tolerances for the oldest eras are widened by the Canon's ELP-2000/82 time offset (documented per era in VERIFICATION.md).
- The sidereal-time convention (IAU 1982 GMST) differs from ERA-based GST by ~1′ at −2000 — left as is (inside ΔT σ).
- `independent.json` is a cache; if Python deps are missing, `run.mjs` reports with stale independent values (it says so).

## Task 10 — Interface

Files: `index.html` (static markup of all panels + help), `css/ui.css` (new), `js/ui.js` (new, DOM), `js/ui-util.js` (new, pure
helpers), `js/main.js` (rewritten: app state + actions), `js/labels.js` (`setReserved`, `reserved` — rectangles labels must
avoid), `js/skyviews.js` (`setCollapsed(kind, c, {persist})`, `isCollapsed(kind)`, `hasCollapsePref(kind)`), `tests/ui.test.mjs`
(118 checks), `tools/test_ui.py` (67 checks + task-10 screenshots), `tools/build_dist.sh`, `dist/` (built). Test changes:
`tools/test_controls.py` (prev/next now checks the selected eclipse instead of console stubs) and `test_controls.py` /
`test_labels.py` load with `&parts=` (no eclipse drawing → faster SwiftShader frames for their timing checks).

### Page
- Loading overlay (eclipsing-Sun spinner) until `html[data-ready="1"]` (textures + cities + Moon image + first frame).
  WebGL failure → message in `#error`.
- **Navigation panel** (top left, collapsible; collapsed by default ≤ 720 px wide): title "Total solar eclipse — 2024 April 8"
  (kind dot coloured as on the map; "AD 797 August 26 (Julian)", "585 BC May 28 (Julian)"), ◀ ▶ (= keys `,` `.`), facts
  (`#info`: greatest eclipse UT, place + nearest city ≤ 400 km, totality/annularity + path width, magnitude, saros · γ, Sun
  altitude; lunar: sub-lunar point, totality/partial/penumbral durations, umbral · penumbral magnitude), ΔT line ("ΔT 69 s";
  σ ≥ 5 s → "± σ"; σ ≥ 30 s → orange warning "path position uncertain by about ±X° longitude" (σ/240), lunar: times ±σ),
  Solar / Lunar chips (never both off), kind select (All / Total & annular / Total only), "Go to" box (`parseDateInput`:
  "585 BC", "-584", "AD 790", "2024-04-08", "8 April 2024" → first eclipse strictly after that date with the filters;
  errors shown inline), Now (live clock + eclipse in progress or next), list of ±5 eclipses (clickable, scrolls inside, whole rows).
- **Time bar** (bottom; wide: left of the Moon view; ≤ 1100 px: two rows; ≤ 720 px: full width): ⏮ / ⏭ previous/next contact,
  −1m / +1m (Shift ±10), play/pause (Space), speed 1/5/20 min/s (`?speed=` adds other values), UT time + date, local mean
  time of the hovered/selected place, phase text ("Totality on Earth now", "Eclipse begins in 52 days" in live mode). Track =
  `eclipseTimeline` window (solar P1–P4 on Earth, lunar P1–P4, margin max(15 min, 6 %)), coloured phase bands, contact
  ticks with labels (alternating above/below when crowded), draggable (snaps to ticks within 6 px). Playing stops at the end
  (`?animate=1` loops).
- **Place card** (click / tap; clicking a city label selects that city via `labels.hitTest`): name, country or "N km from
  City", solar: `visibleKind` (+ "not visible — Sun below the horizon", geometric kind note), duration, magnitude, % covered,
  Sun altitude, C1/C2/Max/C3/C4 table (UT, LMT, Sun alt, ↓ below horizon), sunrise/sunset-eclipsed notes, ΔT warning;
  lunar: visibility, entire eclipse / totality, moonrise/moonset with phase, best moment, P1…P4 table with Moon altitude.
  The row of the current phase is highlighted. × or Esc clears. Hover → small tooltip (name, kind/duration or % covered,
  lunar visibility), throttled to one update per frame, cached per 0.01°.
- **Help** (`?` button, keys `h` / `?`, Esc or backdrop closes): controls, map legend (colours match eclipse-layer.js),
  "Go to" syntax, accuracy summary from VERIFICATION.md, credits/licences.
- Keys: window keydown (capture) ignores INPUT/TEXTAREA/SELECT/contentEditable and Ctrl/Meta/Alt; Space = play (preventDefault),
  h/? = help, Esc = close help / clear place. Buttons and chips `preventDefault` on mousedown so they never keep focus (Space
  can't re-click "Next"); checkbox/select blur after change (controls.js ignores keys while an INPUT is focused).
- **Layout** (`ui.layout()`, on resize + ResizeObserver of all panels): `--tb-h`, sky views (`--sv-top/bottom/right`: wide =
  right column with the Moon view at the bottom; narrow = stacked above the place card / time bar, hidden if the expanded
  nav leaves no room), nav max-height above the place card, list rows; every visible panel rectangle (+4 px) goes to
  `labels.setReserved` → no city label or dot under a panel. On narrow screens the sky views start collapsed unless the user
  chose otherwise (localStorage).
- Default load: live clock, eclipse in progress (within 0.3 d of greatest) or the next one (filters from `?type=`), camera at
  its default view. Solar default view = greatest-eclipse point, distance from the angular extent of the central line
  (≤ whole-globe fit); lunar = `lunarViewCenter` (population-weighted point of the Moon-up hemisphere, NOT the sub-lunar
  point; refined once cities.json is loaded if the camera wasn't moved). Jumps fly there north-up, untilted.
- URL: deep links as before (`?eclipse= ?type= ?t= ?offset= ?place= ?view= ?d= ?az= ?tilt= ?animate= ?speed= ?parts= ?tint=
  ?labels=0 ?sky=0 ?debug=1`). `?t=` without `?eclipse` now preselects the eclipse at/after t. After any user action the address
  bar is rewritten (history.replaceState, 250 ms debounce) to `?eclipse=YYYY-MM-DD&type=…[&t=…Z][&place=lat,lon]` (stale view
  params dropped, others kept). `?debug=1` keeps the reference markers.
- `window.eclipseApp` keeps the old API (THREE, renderer, scene, camera, globe, controls, labels, pick, touch, eclipseLayer,
  selectEclipse, skyViews, pin, selectPlace, setTime, eclipse) + `ui, state, stepEclipse, gotoDate, goNow, setFilter,
  setPlaying, togglePlay, defaultView`.

### `js/ui-util.js` (pure, Node-tested)
`MIN_YEAR/MAX_YEAR/MIN_JD/MAX_JD`, `parseDateInput(s) → {year, month, day, label} | {error} | null`, `longDate(jd)`,
`shortDate`, `hms`, `hm` (clock times, no "(Julian)"), `eclipseKindLabel`, `eclipseTitle`, `fmtDur(s)` ("4m 28s", "1h 05m"),
`fmtSeconds` (ΔT style), `fmtLat/Lon/LatLon`, `isoDate(jd)` / `isoDateTime(jd)` (astronomical years, parse back with
`jdFromIsoString`), `angDist`, `nearestCity(lat, lon, cities, maxKm)`, `deltaTNote(e) → {sigma, deltaT, lonDeg, warn}|null`,
`kindColor(type, kind)`, `fitDistance(fovDeg, aspect, fill)`, `lunarViewCenter(e, cities, selected?)`,
`eclipseTimeline(e, model) → {start, end, marks [{key, label, jd, major, title}], phases [{from, to, cls}]}`.

### dist/
`bash tools/build_dist.sh` → `dist/` with only runtime files: index.html, css/ui.css, js/** (incl. astro/data), vendor/three.module.js
+ three.core.js + three-LICENSE + addons/lines (5 files), assets (3 Earth textures, moon.jpg, cities.json) and `MANIFEST.txt`
(path + bytes, totals). 36 files + manifest, 4.64 MB. Verified served alone: `python3 tools/test_ui.py --root dist --no-shots`
→ 67/67, no 404s, no console errors.

### Tests
- `node tests/ui.test.mjs` (118): date parsing (29 accepted forms, 10 errors), titles (modern, BC, AD/Julian, lunar, non-central),
  formatting, URL date round trips, nearest city, ΔT notes (AD 797 ±0.33°, 585 BC ±1.9°), lunar view ≠ sub-lunar point for
  all lunar eclipses 2020–2029, timelines (solar total/partial, lunar total/penumbral).
- `python3 tools/test_ui.py [--root DIR] [--no-shots] [--out DIR]` (67): loading overlay, defaults, `,` `.` and ◀ ▶, Space after a
  button click, filters/kind, go-to "585 BC" (lunar off) → Thales eclipse, total at 39°N 30°E, camera at greatest eclipse, ΔT
  warning; typing in the box doesn't trigger keys; list; replaceState + deep-link round trip; play/track click/step/contacts/speed;
  Dallas tooltip + card (C2 18:40:4x), label click → Houston; Esc; help (button, h, ?, Esc, contents); labels vs reserved
  rectangles (0 overlaps); panel overlaps wide and 390×844; touch taps; lunar card Mexico City; AD 797 ΔT; no console
  errors / failed requests.
- All Node suites pass; `test_eclipse.py` 48/48, `test_skyviews.py` 22/22, `tools/verify/browser_maya.py` 21/21 (the latter
  reads `#info`, which is now the facts block of the nav panel). `test_controls.py` / `test_labels.py`: only the known
  timing-sensitive checks can fail on slow SwiftShader frames ("D slides picture right", "[dpr 2] camera rotated/tilted/slid", occasionally "[dpr 2] … update time" > 8 ms;
  frames ≈ 150–240 ms here with dt capped at 0.1 s).
- Screenshots (1440×900 and 390×844): default, 2024-04-08 Dallas totality, 2025-03-14 lunar (Mexico City), AD 797 Aug 26 (Palenque
  area), help → `/tmp/eclipse-shots/task10/`, copied to `/mnt/project-files/eclipse-screens/task10/`.

### Known issues
- 3D contour/contact labels (sprites) are not part of the 2D label placement; a city name can still sit on a "0.4" label.
- Local time is local mean solar time (no time zones / DST).
- On short wide windows (< ~720 px tall) with a place selected, the eclipse list is reached by scrolling the nav panel; on
  phones an expanded nav + place card hides the sky views until one is closed.
- The lunar default view favours populated Moon-up regions; contact curves may still sit near the limb.
- Held-key/animation speed is tied to the 0.1 s frame-dt cap, so on very slow (software-GL) frames playback runs slower than nominal.

## Update — 8K Earth textures
- `assets/earth-day-8k.jpg` (8192×4096, 2.9 MB) and `assets/earth-night-8k.jpg` (8192×4096, 1.4 MB): Solar System Scope
  8k_earth_daymap / 8k_earth_nightmap (CC BY 4.0, based on NASA Blue Marble / Black Marble), fetched from a GitHub LFS copy.
  Night map cleaned with `tools/assets/clean_night.py` (black background, city lights only).
- `globe.js` shows the 4K maps first, then swaps in the 8K ones when `renderer.capabilities.maxTextureSize >= 8192`
  (`?hires=0` disables). `globe.hiresReady` resolves true/false.
