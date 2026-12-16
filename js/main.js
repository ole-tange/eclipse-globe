// main.js — boots the Eclipse Globe page: globe, controls, labels, eclipse layer, Sun/Moon views and the interface
// (js/ui.js). Holds the application state (current eclipse, time, filters, selected place) and the actions.
//
// URL parameters (deep links; the page keeps ?eclipse=, ?type=, ?t= and ?place= up to date with history.replaceState):
//   ?eclipse=2024-04-08|next|prev   the eclipse nearest that date (±200 d) / next / previous from now
//   ?type=solar|lunar               restrict ?eclipse= (and the initial filters) to one type
//   ?t=2024-04-08T18:30Z            fixed UT instant (astronomical years: -0584-05-28T12:00); without ?eclipse the
//                                   eclipse in progress at t, or the next one, is preselected
//   ?offset=-30                     minutes from greatest eclipse (with ?eclipse, no ?t)
//   ?place=32.78,-96.80             selected place (pin, place card, Sun/Moon views)
//   ?view=lat,lon  ?d=3.2 (distance from Earth's centre, Earth radii)  ?az= ?tilt= (degrees)   initial camera
//   ?animate=1&speed=10             play the eclipse in a loop (speed in minutes per second)
//   ?parts=band,centralLine,…  ?tint=0.15  ?labels=0  ?sky=0  ?debug=1 (reference markers)
import * as THREE from 'three';
import { createGlobe } from './globe.js';
import { createControls } from './controls.js';
import { createLabels } from './labels.js';
import { createEclipseLayer, DEFAULT_PARTS } from './eclipse-layer.js';
import { createSkyViews } from './skyviews.js';
import { createPin } from './pin.js';
import { createUI } from './ui.js';
import { jdFromDate, jdFromIsoString, jdFromCalendar, deltaT } from './astro/time.js';
import { nextEclipse, prevEclipse, findEclipses } from './astro/eclipse-search.js';
import {
  parseDateInput, eclipseTimeline, lunarViewCenter, fitDistance, angDist, isoDate, isoDateTime, MIN_JD, MAX_JD,
  eclipseTitle,
} from './ui-util.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('globe');
const DEG = Math.PI / 180;
const FOV = 35;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  const el = document.getElementById('error');
  el.style.display = 'flex';
  el.textContent = 'This page needs WebGL, which is not available in this browser (' + e.message + ').';
  document.getElementById('loading').hidden = true;
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x03050a, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / Math.max(1, window.innerHeight), 0.01, 100);

let dirty = true;
const touch = () => { dirty = true; };
const globe = createGlobe({ renderer, scene, onChange: touch });

// ------------------------------------------------------------------------------------------------ state
const nowJd = () => jdFromDate(Date.now());
const typeParam = params.get('type');
const S = {
  eclipse: null,
  timeline: null,                 // {start, end, marks, phases} (JD UT) of the current eclipse
  jd: nowJd(),
  live: true,                     // follow the clock
  playing: false, loop: false,
  speed: 5,                       // minutes per second
  filter: { solar: typeParam !== 'lunar', lunar: typeParam !== 'solar', kind: '' },
  selected: null,                 // {lat, lon, name?}
  hover: null,                    // {lat, lon, city?}
};
const pick = { hover: null, click: null };   // (tests) last hover / click lat/lon

function searchFilter(f = S.filter) {
  const o = { solar: f.solar, lunar: f.lunar };
  if (f.kind === 'central') o.kinds = ['total', 'annular', 'hybrid'];
  else if (f.kind === 'total') o.kinds = ['total', 'hybrid'];
  return o;
}
const inRange = (e) => e && e.jdUT_max >= MIN_JD && e.jdUT_max < MAX_JD;

/** The eclipse in progress at jd (within ~P4) or else the next one (respecting the filter). */
function eclipseForTime(jd, filter = searchFilter()) {
  const p = prevEclipse(jd + 0.3, filter);
  if (p && Math.abs(p.jdUT_max - jd) < 0.3) return p;
  return nextEclipse(jd, filter) ?? p;
}
function findEclipseSpec(spec, filter) {
  if (spec === 'next') return nextEclipse(nowJd(), filter);
  if (spec === 'prev') return prevEclipse(nowJd(), filter);
  const jd = jdFromIsoString(spec);
  if (jd === null) { console.warn('Could not parse ?eclipse=', spec); return null; }
  const list = findEclipses(jd - 200, jd + 200, filter);
  list.sort((a, b) => Math.abs(a.jdUT_max - jd) - Math.abs(b.jdUT_max - jd));
  return list[0] ?? null;
}

// ------------------------------------------------------------------------------------------------ initial eclipse/time
const urlFilter = typeParam === 'solar' ? { lunar: false } : typeParam === 'lunar' ? { solar: false } : {};
let initialEclipse = null;
let fixedJd = params.has('t') ? jdFromIsoString(params.get('t')) : null;
if (params.has('t') && fixedJd === null) console.warn('Could not parse ?t=', params.get('t'));
if (params.has('eclipse')) initialEclipse = findEclipseSpec(params.get('eclipse'), urlFilter);
if (initialEclipse && fixedJd === null) fixedJd = initialEclipse.jdUT_max + (Number(params.get('offset')) || 0) / 1440;
if (!initialEclipse) initialEclipse = eclipseForTime(fixedJd ?? nowJd(), urlFilter);
if (fixedJd !== null) { S.jd = fixedJd; S.live = false; }

// ------------------------------------------------------------------------------------------------ camera + controls
const view = (params.get('view') || '').split(',').map(Number);
const hasView = view.length === 2 && view.every(Number.isFinite);
const num = (k) => (params.has(k) && Number.isFinite(Number(params.get(k))) ? Number(params.get(k)) : null);
let eclipseLayer = null, skyViews = null, labels = null, ui = null, pin = null;

/** Distance from the surface that fits the whole globe in the free part of the window. */
function globeFitDistance() {
  return fitDistance(FOV, window.innerWidth / Math.max(1, window.innerHeight), 0.9);
}
/** A good camera view for an eclipse: solar = greatest-eclipse point, zoomed to show the whole path (or the globe);
 *  lunar = between the sub-lunar point and the most populated part of the Moon-up hemisphere. */
function defaultView(e) {
  const dFit = globeFitDistance();
  if (!e) return { lat: globe.subsolar.lat * 0.5, lon: globe.subsolar.lon - 45, d: dFit };
  if (e.type === 'lunar') {
    const c = lunarViewCenter(e, labels?.cities);
    return { lat: c.lat, lon: c.lon, d: dFit };
  }
  let ang = 0;
  const g = eclipseLayer?.geometry;
  if (g && eclipseLayer.eclipse === e && e.central !== false && g.centralLine?.length) {
    for (const seg of g.centralLine) for (const p of seg) ang = Math.max(ang, angDist(e.lat, e.lon, p.lat, p.lon));
    ang += 6;
  } else ang = 90;
  if (ang >= 75) return { lat: e.lat, lon: e.lon, d: dFit };
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const vHalf = FOV / 2 * DEG, hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const alpha = Math.min(vHalf, hHalf) * 0.8;
  const th = ang * DEG;
  const D = Math.cos(th) + Math.sin(th) / Math.tan(alpha);
  return { lat: e.lat, lon: e.lon, d: Math.max(0.35, Math.min(dFit, D - 1)) };
}

const initial = {
  lat: hasView ? view[0] : 0, lon: hasView ? view[1] : 0,
  d: num('d') !== null ? num('d') - 1 : globeFitDistance(),
  az: (num('az') ?? 0) * DEG,
  tilt: (num('tilt') ?? 0) * DEG,
};
globe.setTime(S.jd, deltaT(S.jd));   // subsolar point for the no-eclipse default view

const controls = createControls({
  camera, domElement: canvas, globe, initial, onChange: touch,
  onHover: (lat, lon, ev) => {
    pick.hover = lat === null ? null : { lat, lon };
    S.hover = pick.hover ? { lat, lon, city: ev && labels ? labels.hitTest(ev.clientX, ev.clientY) : null } : null;
    skyViews?.setPlace(lat, lon, { source: 'hover' });     // pointer off the globe (null) → back to the selected place
    ui?.hover(S.hover, ev);
  },
  onClick: (lat, lon, ev) => {
    pick.click = { lat, lon };
    const city = ev && labels ? labels.hitTest(ev.clientX, ev.clientY) : null;
    if (city) selectPlace(city.lat, city.lon, { name: city.name, city });
    else selectPlace(lat, lon);
  },
  onPrev: () => stepEclipse(-1),
  onNext: () => stepEclipse(+1),
});

// ------------------------------------------------------------------------------------------------ layers
eclipseLayer = createEclipseLayer({ globe, scene, camera, onChange: touch });
if (params.has('parts')) {
  const want = new Set(params.get('parts').split(','));
  eclipseLayer.setVisibleParts(Object.fromEntries(Object.keys(DEFAULT_PARTS).map((k) => [k, want.has(k)])));
}
if (params.has('tint')) eclipseLayer.zone.material.uniforms.partialTint.value = Number(params.get('tint')) || 0;

labels = createLabels({ camera, globe, container: document.body, insertBefore: document.getElementById('loading'), onLoad: touch });
if (params.get('labels') === '0') labels.setVisible(false);
pin = createPin({ globe });
skyViews = createSkyViews({ container: document.body, getCities: () => labels.cities });

// ------------------------------------------------------------------------------------------------ actions
let urlTimer = 0, urlEnabled = false;
/** Write the deep link (eclipse, type, t, place) into the address bar (debounced; only after user actions). */
function updateUrl() {
  if (!urlEnabled) return;
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const p = new URLSearchParams(location.search);
    for (const k of ['view', 'd', 'az', 'tilt', 'offset', 'animate', 'speed', 'eclipse', 'type', 't', 'place']) p.delete(k);
    const e = S.eclipse;
    if (e) { p.set('eclipse', isoDate(e.jdUT_max)); p.set('type', e.type); }
    if (!S.live && (!e || Math.abs(S.jd - e.jdUT_max) * 86400 > 1)) p.set('t', isoDateTime(S.jd));
    if (S.selected) p.set('place', `${S.selected.lat.toFixed(3)},${S.selected.lon.toFixed(3)}`);
    const q = p.toString().replace(/%2C/g, ',').replace(/%3A/g, ':');
    try { history.replaceState(null, '', `${location.pathname}${q ? '?' + q : ''}${location.hash}`); } catch { /* file: etc. */ }
  }, 250);
}

/** Select an eclipse (or null). time: jump to greatest eclipse; fly: move the camera to its default view. */
function selectEclipse(e, { fly = true, time = true, url = true } = {}) {
  S.eclipse = e ?? null;
  eclipseLayer.setEclipse(S.eclipse);
  skyViews.setEclipse(S.eclipse);
  S.timeline = S.eclipse ? eclipseTimeline(S.eclipse, eclipseLayer.model) : null;
  if (S.eclipse && time) { S.live = false; S.jd = S.eclipse.jdUT_max; }
  setPlaying(false);
  updateTime(true);
  if (S.eclipse && fly) {
    const v = defaultView(S.eclipse);
    controls.flyTo(v.lat, v.lon, v.d, 1.6, { az: 0, tilt: 0 });
  }
  ui?.renderEclipse();
  ui?.renderPlace();
  if (url) updateUrl();
}

/** Previous (dir −1) / next (+1) eclipse from the current one, respecting the filters. */
function stepEclipse(dir) {
  const base = S.eclipse ? S.eclipse.jdUT_max : (S.live ? nowJd() : S.jd);
  const f = searchFilter();
  const e = dir < 0 ? prevEclipse(base, f) : nextEclipse(base, f);
  if (!inRange(e)) { ui?.message(dir < 0 ? 'No earlier eclipse in the range 2000 BC – AD 3000.' : 'No later eclipse in the range 2000 BC – AD 3000.', true); return null; }
  ui?.message('');
  selectEclipse(e);
  return e;
}

/** "Go to date": next eclipse after the parsed date (filters apply). Returns the eclipse or null (message shown). */
function gotoDate(text) {
  const p = parseDateInput(text);
  if (!p) { ui?.message('Type a year or a date, e.g. 585 BC or 2024-04-08.', true); return null; }
  if (p.error) { ui?.message(p.error, true); return null; }
  const jd = jdFromCalendar(p.year, p.month, p.day);
  const e = nextEclipse(jd - 1e-6, searchFilter());
  if (!inRange(e)) { ui?.message(`No eclipse found after ${p.label}.`, true); return null; }
  ui?.message(`First ${S.filter.solar && S.filter.lunar ? '' : S.filter.solar ? 'solar ' : 'lunar '}eclipse after ${p.label}:`);
  selectEclipse(e);
  return e;
}

/** Back to the live clock and the eclipse in progress / next eclipse. */
function goNow() {
  S.live = true; S.jd = nowJd();
  ui?.message('');
  const e = eclipseForTime(S.jd, searchFilter());
  selectEclipse(e, { time: false });
}

function setFilter(patch) {
  Object.assign(S.filter, patch);
  if (!S.filter.solar && !S.filter.lunar) {   // never both off: turn the other one back on
    if (patch.solar === false) S.filter.lunar = true; else S.filter.solar = true;
  }
  ui?.renderEclipse();
}

/** Eclipses around the current one (or the current time) for the list: up to n before and n after. */
function listAround(n = 5) {
  const f = searchFilter();
  const base = S.eclipse ? S.eclipse.jdUT_max : S.jd;
  const before = [], after = [];
  let jd = base;
  for (let i = 0; i < n; i++) { const e = prevEclipse(jd, f); if (!inRange(e)) break; before.unshift(e); jd = e.jdUT_max; }
  jd = base;
  for (let i = 0; i < n; i++) { const e = nextEclipse(jd, f); if (!inRange(e)) break; after.push(e); jd = e.jdUT_max; }
  return [...before, ...(S.eclipse ? [S.eclipse] : []), ...after];
}

// --- time
function updateTime(force = false) {
  const jd = S.live ? nowJd() : S.jd;
  if (!force && S.live && Math.floor(jd * 86400) === Math.floor(S.jd * 86400)) return;
  S.jd = jd;
  const dT = deltaT(jd);
  globe.setTime(jd, dT);
  eclipseLayer.setTime(jd);
  skyViews.setTime(jd, dT);
  ui?.renderTime();
}
function setTime(jd, { live = false } = {}) {
  S.live = live; S.jd = live ? nowJd() : jd;
  updateTime(true);
}
function setPlaying(on) {
  on = !!on && !!S.timeline;
  if (on) {
    const tl = S.timeline;
    if (S.live || S.jd < tl.start || S.jd >= tl.end - 1e-6) { S.jd = tl.start; }
    S.live = false;
  }
  S.playing = on;
  ui?.renderPlay();
  if (!on) updateUrl();
}
const togglePlay = () => setPlaying(!S.playing);
function setSpeed(minPerSec) { S.speed = Number(minPerSec) || 5; ui?.renderPlay(); }
/** Step the time by minutes (pauses). */
function stepTime(min) {
  setPlaying(false);
  const tl = S.timeline;
  let jd = (S.live ? nowJd() : S.jd) + min / 1440;
  if (tl && (jd < tl.start || jd > tl.end) && !(S.jd < tl.start || S.jd > tl.end)) jd = Math.max(tl.start, Math.min(tl.end, jd));
  setTime(jd); updateUrl();
}
/** Jump to the previous/next contact mark of the timeline. */
function stepContact(dir) {
  const tl = S.timeline;
  if (!tl) return;
  setPlaying(false);
  const jd = S.live ? nowJd() : S.jd;
  const marks = tl.marks.map((m) => m.jd).sort((a, b) => a - b);
  let t = null;
  if (dir > 0) t = marks.find((m) => m > jd + 1 / 86400) ?? null;
  else for (const m of marks) if (m < jd - 1 / 86400) t = m;
  if (t === null) t = dir > 0 ? tl.end : tl.start;
  setTime(t); updateUrl();
}

// --- places
/** Select a place (click): pin + Sun/Moon views + place card. null clears the selection. */
function selectPlace(lat, lon, { name, city } = {}) {
  S.selected = lat === null || lat === undefined ? null : { lat, lon, name, city };
  if (!S.selected) pick.click = null;
  pin.set(S.selected ? lat : null, lon);
  skyViews.setPlace(S.selected ? lat : null, lon, { source: 'selected', name });
  ui?.renderPlace();
  ui?.renderTime();
  touch();
  updateUrl();
}

// ------------------------------------------------------------------------------------------------ UI
const app = {
  S, pick, globe, controls, eclipseLayer, skyViews, labels, pin, touch,
  stepEclipse, gotoDate, goNow, selectEclipse, setFilter, listAround, setTime, setPlaying, togglePlay, setSpeed,
  stepTime, stepContact, selectPlace, updateUrl, nowJd,
  getCities: () => labels.cities,
};
ui = createUI(app);

// initial selection (no URL rewrite until the user acts)
selectEclipse(initialEclipse, { fly: false, time: false, url: false });
{
  const v = defaultView(S.eclipse);
  if (!hasView) controls.setCam({ lat: v.lat, lon: v.lon });
  if (num('d') === null) controls.setCam({ d: v.d });
}
{
  const pl = (params.get('place') || '').split(',').map(Number);
  if (pl.length === 2 && pl.every(Number.isFinite)) selectPlace(pl[0], pl[1]);
}
if (params.get('sky') === '0') skyViews.setVisible(false);
if (params.get('animate') === '1' && S.eclipse) {
  S.speed = Number(params.get('speed')) || 10; S.loop = true;
  setPlaying(true);
}
// narrow screens: start with the panels collapsed unless the user chose otherwise before
if (window.innerWidth <= 720) {
  for (const k of ['sun', 'moon']) if (!skyViews.hasCollapsePref(k)) skyViews.setCollapsed(k, true);
  ui.setNavCollapsed(true);
}
urlEnabled = true;

const initialCam = { lat: controls.cam.lat, lon: controls.cam.lon };
labels.ready.then(() => {
  ui.renderEclipse(); ui.renderPlace(); skyViews.update();
  // lunar default view depends on where people live (cities): refine it if the camera has not been moved yet
  if (S.eclipse?.type === 'lunar' && !hasView) {
    const c = controls.cam, v = defaultView(S.eclipse);
    if (!controls.flying && !controls.dragging && Math.abs(c.lat - initialCam.lat) < 1e-9 && Math.abs(c.lon - initialCam.lon) < 1e-9) {
      controls.setCam({ lat: v.lat, lon: v.lon });
    }
  }
});

// --- debug markers (?debug=1)
if (params.has('debug')) {
  const marks = [
    ['subsolar', () => [globe.subsolar.lat, globe.subsolar.lon], 0xffdd00],
    ['Greenwich', [51.4769, 0], 0xff3030], ['Null Island', [0, 0], 0xff3030],
    ['Tokyo', [35.68, 139.69], 0x30ff30], ['New York', [40.71, -74.01], 0x30a0ff],
    ['Sydney', [-33.87, 151.21], 0xff30ff], ['Cape Town', [-33.92, 18.42], 0x30ffff],
    ['North pole', [90, 0], 0xffffff],
  ];
  for (const [name, ll, color] of marks) {
    const [la, lo] = typeof ll === 'function' ? ll() : ll;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color }));
    m.name = name;
    m.position.copy(globe.latLonToVector3(la, lo, 1.003));
    globe.group.add(m);
  }
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  controls.touch();   // re-applies pose, near/far and the WASD view offset for the new size
  ui.layout();
}
window.addEventListener('resize', resize);
resize();

let readyFlag = false;
Promise.all([globe.ready, labels.ready, skyViews.ready]).then(() => { skyViews.update(); ui.layout(); readyFlag = true; touch(); });

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (S.playing && S.timeline) {
    const tl = S.timeline;
    S.jd += S.speed / 1440 * dt;
    if (S.jd >= tl.end) {
      if (S.loop) S.jd = tl.start;
      else { S.jd = tl.end; setPlaying(false); }
    }
    updateTime(true);
  } else if (S.live) updateTime();
  controls.update(dt);
  globe.update(camera, dt);
  if (dirty) {
    dirty = false;
    renderer.render(scene, camera);
    labels.update();
    if (readyFlag) document.documentElement.dataset.ready = '1';  // for screenshot scripts
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for debugging / test scripts
window.eclipseApp = {
  THREE, renderer, scene, camera, globe, controls, labels, pick, touch, eclipseLayer, selectEclipse, skyViews, pin, selectPlace,
  ui, state: S, stepEclipse, gotoDate, goNow, setFilter, setPlaying, togglePlay, defaultView, eclipseTitle,
  setTime(jd) { setPlaying(false); setTime(jd); },
  get eclipse() { return eclipseLayer.eclipse; },
};
