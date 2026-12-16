// node tests/solar.test.mjs — task 6: solar eclipse local circumstances and map geometry (js/astro/solar.js).
// References:
//   - NASA published values (Espenak, eclipse.gsfc.nasa.gov; transcribed from memory/press material): greatest eclipse
//     point, central duration and path width of 2017, 2023, 2024, 2026, 2027 eclipses; Dallas 2024 totality.
//   - An independent direct computation in this file: contacts from topocentric Sun/Moon vectors of our own
//     ephemerides (no Besselian elements, no fundamental plane) — checks the Besselian/WGS84 machinery to < 0.3 s.
//   - astronomy-engine 2.1 SearchLocalSolarEclipse (different lunar theory, radii and refraction) if installed.
//   - Self-consistency of every curve (limits, iso-magnitude, rise/set) against localCircumstances.
// Prints tables; exits 1 on any failed check.
import * as T from '../js/astro/time.js';
import { findEclipses, nextEclipse } from '../js/astro/eclipse-search.js';
import { sunMoonVectors, SUN_RADIUS_ER, K1, K2 } from '../js/astro/besselian.js';
import { geodeticToEcef, ecefToEquatorial, observe } from '../js/astro/coords.js';
import { EARTH_RADIUS_KM } from '../js/astro/frames.js';
import {
  solarModel, localCircumstances, solarGeometry, shadowAt, sunMoonEcef, splitAntimeridian, obscurationFromRadii,
  greatestEclipseCircumstances,
} from '../js/astro/solar.js';

let fails = 0, n = 0;
function check(name, got, want, tol) {
  n++;
  const good = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!good) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want} ±${tol}`); }
  return good;
}
function ok(name, cond, info = '') { n++; if (!cond) { fails++; console.log(`FAIL ${name} ${info}`); } return cond; }
const hms = (jd) => (jd === null || jd === undefined ? '   --   ' : T.formatJd(jd).slice(11));
const solarNear = (y, m, d) => findEclipses(T.jdFromCalendar(y, m, d) - 3, T.jdFromCalendar(y, m, d) + 3, { lunar: false })[0];
const jdUTof = (y, m, d, h, mi, s) => T.jdFromCalendar(y, m, d, h, mi, s);

let A = null;
try { const m = await import('astronomy-engine'); A = m.default ?? m; } catch { console.log('(astronomy-engine not installed: those comparisons are skipped)'); }

// ============================================================ 1. NASA reference values
console.log('--- greatest eclipse vs NASA (lat/lon from eclipse-search, duration & width from solar.js)');
const NASA = [
  // date, kind, lat, lon, duration s, width km
  [[2017, 8, 21], 'total', 36.97, -87.67, 160.2, 114.7],
  [[2023, 10, 14], 'annular', 11.37, -83.10, 317.0, 187.0],
  [[2024, 4, 8], 'total', 25.29, -104.14, 268.1, 197.5],
  [[2026, 8, 12], 'total', 65.2, -25.2, 138.2, 294.0],     // Canon lat/lon (0.1°)
  [[2027, 8, 2], 'total', 25.48, 33.18, 382.6, 257.7],
];
for (const [[y, m, d], kind, lat, lon, dur, width] of NASA) {
  const e = solarNear(y, m, d);
  const g = solarGeometry(e);
  console.log(`  ${y}-${m}-${d} ${e.kind.padEnd(7)} greatest ${e.lat.toFixed(2)} ${e.lon.toFixed(2)} (NASA ${lat} ${lon})  duration ${g.greatest.duration.toFixed(1)} s (NASA ${dur})  width ${g.greatest.width.toFixed(1)} km (NASA ${width})  geometry ${g.ms.toFixed(0)} ms`);
  ok(`${y} kind`, e.kind === kind);
  check(`${y} greatest lat`, e.lat, lat, 0.05);
  check(`${y} greatest lon`, e.lon, lon, 0.05);
  check(`${y} central duration (s)`, g.greatest.duration, dur, 1.0);
  check(`${y} path width (km)`, g.greatest.width, width, 1.0);
}
// Dallas 2024 (NASA: totality 18:40:43–18:44:35 UT approx.)
{
  const e = solarNear(2024, 4, 8);
  const lc = localCircumstances(e, 32.7767, -96.797);
  console.log(`  Dallas 2024: C2 ${hms(lc.contacts.C2.jdUT)} C3 ${hms(lc.contacts.C3.jdUT)} duration ${lc.duration.toFixed(1)} s (NASA 18:40:43–18:44:35)`);
  check('Dallas C2 (s)', (lc.contacts.C2.jdUT - jdUTof(2024, 4, 8, 18, 40, 43)) * 86400, 0, 3);
  check('Dallas C3 (s)', (lc.contacts.C3.jdUT - jdUTof(2024, 4, 8, 18, 44, 35)) * 86400, 0, 3);
}
// Luxor 2027: near the point of greatest eclipse (25.5°N 33.2°E, 6m23s); local totality ≈ 6m20s
{
  const e = solarNear(2027, 8, 2);
  const lc = localCircumstances(e, 25.6872, 32.6396);
  console.log(`  Luxor 2027: ${lc.kind}, C2 ${hms(lc.contacts.C2.jdUT)} C3 ${hms(lc.contacts.C3.jdUT)} duration ${lc.duration.toFixed(1)} s (≈ 6m23s at greatest eclipse), Sun alt ${lc.max.alt.toFixed(1)}°`);
  ok('Luxor 2027 total', lc.kind === 'total' && lc.visibleKind === 'total');
  check('Luxor 2027 totality (s)', lc.duration, 383, 5);
}
// 2025-03-29 partial: magnitude 0.9376 at greatest eclipse (NASA), no central line
{
  const e = solarNear(2025, 3, 29);
  const g = solarGeometry(e);
  console.log(`  2025-03-29 ${e.kind}: magnitude ${e.magnitude.toFixed(4)} (NASA 0.9376), local at greatest point ${g.greatest.local.magnitude.toFixed(4)} alt ${g.greatest.local.max.alt.toFixed(2)}°`);
  ok('2025-03-29 partial', e.kind === 'partial' && !e.central);
  check('2025-03-29 magnitude', e.magnitude, 0.9376, 0.001);
  check('2025-03-29 local magnitude at greatest point', g.greatest.local.magnitude, e.magnitude, 0.002);
  ok('2025-03-29 no central line / umbral limits', g.centralLine.length === 0 && g.umbra.north.length === 0 && g.umbra.south.length === 0);
  ok('2025-03-29 partial zone: one penumbral limit + rise/set loop', g.penumbra.south.length + g.penumbra.north.length === 1 && g.riseSet.length === 1);
}

// ============================================================ 2. direct topocentric computation (independent of Besselian elements)
console.log('--- local circumstances vs direct topocentric root finding (same ephemerides; s)');
function directGeo(e, lat, lon, jdUT) {   // topocentric Sun–Moon separation and angular radii (radians)
  const P = geodeticToEcef(lat, lon, 0).map((v) => v / EARTH_RADIUS_KM);
  const jdTT = jdUT + e.deltaT / 86400;
  const { S, M } = sunMoonVectors(jdTT);
  const Pq = ecefToEquatorial(P, T.gast(jdUT, jdTT));
  const s = [S[0] - Pq[0], S[1] - Pq[1], S[2] - Pq[2]], m = [M[0] - Pq[0], M[1] - Pq[1], M[2] - Pq[2]];
  const ls = Math.hypot(...s), lm = Math.hypot(...m);
  const c = [s[1] * m[2] - s[2] * m[1], s[2] * m[0] - s[0] * m[2], s[0] * m[1] - s[1] * m[0]];
  const sep = Math.atan2(Math.hypot(...c), s[0] * m[0] + s[1] * m[1] + s[2] * m[2]);
  return { sep, rs: Math.asin(SUN_RADIUS_ER / ls), r1: Math.asin(K1 / lm), r2: Math.asin(K2 / lm) };
}
function direct(e, lat, lon, lc) {
  const geo = (jdUT) => directGeo(e, lat, lon, jdUT);
  const out = {};
  const ext = (jd) => { const g = geo(jd); return g.sep - (g.rs + g.r1); };
  const int = (jd) => { const g = geo(jd); return g.sep - Math.abs(g.rs - g.r2); };
  const root = (f, jd0, w = 120) => {
    let a = jd0 - w / 86400, b = jd0 + w / 86400, fa = f(a);
    for (let i = 0; i < 60; i++) { const mid = (a + b) / 2, fm = f(mid); if (fm * fa <= 0) b = mid; else { a = mid; fa = fm; } }
    return (a + b) / 2;
  };
  out.C1 = root(ext, lc.contacts.C1.jdUT); out.C4 = root(ext, lc.contacts.C4.jdUT);
  if (lc.contacts.C2) {   // bracket narrower than half the central duration (C2 and C3 may be < 1 min apart)
    const w = Math.min(120, 0.45 * (lc.contacts.C3.jdUT - lc.contacts.C2.jdUT) * 86400);
    out.C2 = root(int, lc.contacts.C2.jdUT, w); out.C3 = root(int, lc.contacts.C3.jdUT, w);
  }
  // magnitude (NASA convention: (L1 − m)/(L1 + L2), i.e. k1 in the penumbral and k2 in the umbral radius) and
  // obscuration (true disc radii, Moon k1) at our time of maximum, from angular radii
  const g = geo(lc.max.jdUT);
  out.magnitude = (g.rs + g.r1 - g.sep) / (2 * g.rs + g.r1 - g.r2);
  out.obscuration = g.sep < g.r2 - g.rs ? 1 : obscurationFromRadii(g.rs, g.r1, g.sep);
  return out;
}
const PLACES = [
  [[2024, 4, 8], 'Dallas', 32.7767, -96.797], [[2024, 4, 8], 'Mazatlan', 23.2494, -106.4111],
  [[2024, 4, 8], 'Indianapolis', 39.7684, -86.1581], [[2024, 4, 8], 'New York', 40.7128, -74.006],
  [[2017, 8, 21], 'Carbondale', 37.7273, -89.2168], [[2017, 8, 21], 'Madras OR', 44.6335, -121.1295],
  [[2025, 3, 29], 'Copenhagen', 55.6761, 12.5683], [[2025, 3, 29], 'Nuuk', 64.1814, -51.6941],
  [[2026, 8, 12], 'Copenhagen', 55.6761, 12.5683], [[2026, 8, 12], 'Reykjavik', 64.1466, -21.9426],
  [[2026, 8, 12], 'Valencia', 39.4699, -0.3763], [[2026, 8, 12], 'Madrid', 40.4168, -3.7038],
  [[2027, 8, 2], 'Luxor', 25.6872, 32.6396], [[2027, 8, 2], 'Cadiz', 36.5271, -6.2886],
  [[2023, 10, 14], 'Albuquerque', 35.0844, -106.6504], [[2023, 10, 14], 'Eugene', 44.0521, -123.0868],
  [[2021, 6, 10], 'Thule', 76.53, -68.70], [[2021, 12, 4], 'Union Glacier', -79.77, -83.26],
];
let worstDirect = 0, worstMag = 0;
for (const [[y, m, d], name, lat, lon] of PLACES) {
  const e = solarNear(y, m, d);
  const lc = localCircumstances(e, lat, lon);
  if (!ok(`${y} ${name} eclipsed`, lc.kind !== 'none')) continue;
  const dr = direct(e, lat, lon, lc);
  const diffs = ['C1', 'C2', 'C3', 'C4'].map((k) => (lc.contacts[k] ? (lc.contacts[k].jdUT - dr[k]) * 86400 : null));
  for (const v of diffs) if (v !== null) worstDirect = Math.max(worstDirect, Math.abs(v));
  worstMag = Math.max(worstMag, Math.abs(lc.magnitude - dr.magnitude), Math.abs(lc.obscuration - dr.obscuration));
  diffs.forEach((v, i) => v !== null && check(`${y} ${name} C${i + 1} vs direct (s)`, v, 0, 0.3));
  check(`${y} ${name} magnitude vs direct`, lc.magnitude, dr.magnitude, 2e-4);
  check(`${y} ${name} obscuration vs direct`, lc.obscuration, dr.obscuration, 2e-4);
}
console.log(`  ${PLACES.length} places: contacts within ${worstDirect.toFixed(3)} s, magnitude/obscuration within ${worstMag.toExponential(1)}`);

// ============================================================ 3. vs astronomy-engine
if (A) {
  console.log('--- local circumstances vs astronomy-engine SearchLocalSolarEclipse (same ΔT; Δ = ours − AE, s)');
  A.SetDeltaTFunction((ut) => T.deltaT(ut + 2451545.0));
  const aeJd = (t) => t.ut + 2451545.0;
  let wc = 0, wo = 0;
  for (const [[y, m, d], name, lat, lon] of PLACES) {
    const e = solarNear(y, m, d);
    const lc = localCircumstances(e, lat, lon);
    const ae = A.SearchLocalSolarEclipse(new Date(Date.UTC(y, m - 1, d) - 3 * 86400000), new A.Observer(lat, lon, 0));
    const pairs = [['C1', lc.contacts.C1?.jdUT, aeJd(ae.partial_begin.time)], ['C2', lc.contacts.C2?.jdUT, ae.total_begin && aeJd(ae.total_begin.time)],
      ['max', lc.max.jdUT, aeJd(ae.peak.time)], ['C3', lc.contacts.C3?.jdUT, ae.total_end && aeJd(ae.total_end.time)], ['C4', lc.contacts.C4?.jdUT, aeJd(ae.partial_end.time)]];
    const ds = pairs.map(([, a, b]) => (a && b ? (a - b) * 86400 : null));
    ok(`${y} ${name} kind matches AE`, lc.kind === ae.kind, `${lc.kind} vs ${ae.kind}`);
    ds.forEach((v, i) => { if (v !== null && i !== 2) { wc = Math.max(wc, Math.abs(v)); check(`${y} ${name} ${pairs[i][0]} vs AE (s)`, v, 0, 12); } });
    wo = Math.max(wo, Math.abs(lc.obscuration - ae.obscuration));
    check(`${y} ${name} obscuration vs AE`, lc.obscuration, ae.obscuration, 0.002);
    console.log(`  ${y}-${String(m).padStart(2, '0')} ${name.padEnd(13)} ${lc.kind.padEnd(7)} mag ${lc.magnitude.toFixed(4)} obsc ${lc.obscuration.toFixed(4)} (AE ${ae.obscuration.toFixed(4)})  C1 ${hms(lc.contacts.C1?.jdUT)} C2 ${hms(lc.contacts.C2?.jdUT)} max ${hms(lc.max.jdUT)} C3 ${hms(lc.contacts.C3?.jdUT)} C4 ${hms(lc.contacts.C4?.jdUT)}  Δ ${ds.map((v) => (v === null ? '-' : v.toFixed(1))).join(' ')}  alt ${lc.max.alt.toFixed(1)}°`);
  }
  console.log(`  contacts within ${wc.toFixed(1)} s of AE (AE: different Moon theory ±few″, Moon radius 1737.4 km, Sun 695700 km); obscuration within ${wo.toFixed(4)}`);
  // global peak (greatest eclipse) location vs AE SearchGlobalSolarEclipse
  let wll = 0;
  for (const [y, m, d] of [[2017, 8, 21], [2023, 10, 14], [2024, 4, 8], [2026, 8, 12], [2027, 8, 2], [2021, 6, 10], [2021, 12, 4]]) {
    const e = solarNear(y, m, d);
    const ae = A.SearchGlobalSolarEclipse(new Date(Date.UTC(y, m - 1, d) - 3 * 86400000));
    const dlat = e.lat - ae.latitude, dlon = (e.lon - ae.longitude) * Math.cos(e.lat * Math.PI / 180);
    const km = Math.hypot(dlat, dlon) * 111.2;
    wll = Math.max(wll, km);
    console.log(`  ${y}-${m}-${d} greatest eclipse ${e.lat.toFixed(3)} ${e.lon.toFixed(3)} vs AE peak ${ae.latitude.toFixed(3)} ${ae.longitude.toFixed(3)}: ${km.toFixed(1)} km, time Δ ${((e.jdUT_max - (ae.peak.ut + 2451545)) * 86400).toFixed(1)} s`);
    check(`${y} greatest-eclipse point vs AE (km)`, km, 0, 15);
  }
}

// ============================================================ 4. curve self-consistency
console.log('--- curves vs localCircumstances (limits: magnitude 0 / duration 0; contours: magnitude; rise/set: Sun on the horizon at C1 or C4)');
for (const [y, m, d] of [[2024, 4, 8], [2023, 10, 14], [2025, 3, 29], [2026, 8, 12], [2021, 6, 10], [2023, 4, 20], [2014, 4, 29]]) {
  const e = solarNear(y, m, d);
  const g = solarGeometry(e);
  const pts = (segs) => segs.flat();
  let wl = 0, wu = 0, wc = 0, wr = 0, wm = 0, nr = 0, wjump = 0;
  for (const p of pts([...g.penumbra.north, ...g.penumbra.south])) wl = Math.max(wl, localCircumstances(e, p.lat, p.lon).magnitude);
  for (const p of pts([...g.umbra.north, ...g.umbra.south])) wu = Math.max(wu, localCircumstances(e, p.lat, p.lon).duration);
  for (const c of g.contours) for (const p of pts([...c.north, ...c.south])) wc = Math.max(wc, Math.abs(localCircumstances(e, p.lat, p.lon).magnitude - c.magnitude));
  for (const loop of g.riseSet) for (const p of loop) {
    const lc = localCircumstances(e, p.lat, p.lon);
    if (lc.kind === 'none' || !lc.contacts.C1 || !lc.contacts.C4) continue;        // exact tangency points
    nr++; wr = Math.max(wr, Math.min(Math.abs(lc.contacts.C1.alt), Math.abs(lc.contacts.C4.alt)));
  }
  for (const sg of g.maxRiseSet) for (const p of sg) wm = Math.max(wm, Math.abs(localCircumstances(e, p.lat, p.lon).max.alt));
  // continuity: neighbouring points of every curve are close (no streaks)
  const all = [...g.centralLine, ...g.umbra.north, ...g.umbra.south, ...g.penumbra.north, ...g.penumbra.south, ...g.riseSet, ...g.contours.flatMap((c) => [...c.north, ...c.south])];
  for (const sg of all) for (let i = 1; i < sg.length; i++) {
    const a = sg[i - 1], b = sg[i];
    const cosd = Math.sin(a.lat * Math.PI / 180) * Math.sin(b.lat * Math.PI / 180) + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.cos((a.lon - b.lon) * Math.PI / 180);
    wjump = Math.max(wjump, Math.acos(Math.min(1, cosd)) * 180 / Math.PI);
  }
  console.log(`  ${y}-${m}-${d} ${e.kind.padEnd(7)} penumbral-limit mag ≤ ${wl.toExponential(1)}, umbral-limit duration ≤ ${wu.toFixed(3)} s, contours |Δmag| ≤ ${wc.toExponential(1)}, rise/set |alt| ≤ ${wr.toExponential(1)}° (${nr} pts), max-at-rise/set |alt| ≤ ${wm.toExponential(1)}°, max step ${wjump.toFixed(2)}°, ${g.ms.toFixed(0)} ms`);
  ok(`${y} penumbral limits at magnitude 0`, wl < 1e-6);
  ok(`${y} umbral limits at zero duration`, wu < 0.05);
  ok(`${y} contours at their magnitude`, wc < 1e-6);
  ok(`${y} rise/set curve: contact at the horizon`, nr === 0 || wr < 0.01);
  ok(`${y} max-at-rise/set curve: maximum at the horizon`, wm < 0.01);
  ok(`${y} curves continuous (steps < 1.5°)`, wjump < 1.5, `max ${wjump}`);
}

// ============================================================ 5. shadowAt
console.log('--- shadowAt (outline points vs direct geometry)');
for (const [y, m, d, dtMin] of [[2024, 4, 8, -30], [2024, 4, 8, 0], [2017, 8, 21, 45], [2023, 10, 14, 0], [2025, 3, 29, 0], [2026, 8, 12, 20]]) {
  const e = solarNear(y, m, d);
  const jd = e.jdUT_max + dtMin / 1440;
  const sh = shadowAt(e, jd);
  // For every outline point P not on the terminator, the Moon's limb touches the Sun's limb at that instant.
  let wp = 0, wu = 0, np = 0;
  const lim = (p, internal) => {
    if (observe('sun', jd, p.lat, p.lon, { deltaT: e.deltaT }).alt < 0.3) return null;   // terminator part of the outline
    // contact-time error = f(jd) / f'(jd), f = Sun–Moon separation − (sum | difference) of the radii
    const f = (t) => { const g = directGeo(e, p.lat, p.lon, t); return internal ? g.sep - Math.abs(g.rs - g.r2) : g.sep - (g.rs + g.r1); };
    const h = 1 / 86400, f0 = f(jd), fd = (f(jd + h) - f(jd - h)) / 2;
    return Math.abs(f0 / fd);
  };
  for (const poly of sh.penumbra) for (let i = 0; i < poly.length; i += 7) {
    const v = lim(poly[i], false); if (v !== null) { wp = Math.max(wp, v); np++; }
  }
  for (const poly of sh.umbra) for (let i = 0; i < poly.length; i += 5) {
    const v = lim(poly[i], true); if (v !== null) wu = Math.max(wu, v);
  }
  let t0 = performance.now();
  for (let i = 0; i < 200; i++) shadowAt(e, jd + i * 1e-5);
  const ms = (performance.now() - t0) / 200;
  console.log(`  ${y}-${m}-${d} ${dtMin >= 0 ? '+' : ''}${dtMin} min: axis ${sh.axis ? sh.axis.lat.toFixed(2) + ' ' + sh.axis.lon.toFixed(2) : 'off Earth'}, penumbra ${sh.penumbra.map((p) => p.length)} pts (contact-time error ≤ ${wp.toFixed(2)} s at ${np} pts), umbra ${sh.umbra.map((p) => p.length)} (≤ ${wu.toFixed(2)} s), ${ms.toFixed(3)} ms`);
  ok(`${y} shadowAt penumbra on the contact cone`, wp < 0.5, `${wp}`);
  ok(`${y} shadowAt umbra on the contact cone`, wu < 0.5, `${wu}`);
  ok(`${y} shadowAt < 5 ms`, ms < 5);
  if (e.central && dtMin === 0) {
    const lc = localCircumstances(e, sh.axis.lat, sh.axis.lon);
    check(`${y} sub-shadow point: maximum now`, (lc.max.jdUT - jd) * 86400, 0, 60);
  }
}

// ============================================================ 6. edge cases, antimeridian, ancient eclipses, performance
console.log('--- edge cases');
{
  // all solar eclipses 1990–2040: geometry runs, every curve continuous, timing
  const es = findEclipses(T.jdFromCalendar(1990, 1, 1), T.jdFromCalendar(2040, 1, 1), { lunar: false });
  let worst = 0, errors = 0, maxStep = 0, cnt = { total: 0, annular: 0, hybrid: 0, partial: 0, noncentral: 0 };
  for (const e of es) {
    try {
      const g = solarGeometry(e);
      worst = Math.max(worst, g.ms);
      cnt[e.kind]++; if (!e.central && e.kind !== 'partial') cnt.noncentral++;
      if (e.central && g.centralLine.length === 0) { errors++; console.log('  no central line', T.formatJd(e.jdUT_max)); }
      if ((e.kind === 'total' || e.kind === 'annular' || e.kind === 'hybrid') && g.umbra.north.length + g.umbra.south.length === 0) { errors++; console.log('  no umbral limits', T.formatJd(e.jdUT_max)); }
      if (g.riseSet.length === 0) { errors++; console.log('  no rise/set curve', T.formatJd(e.jdUT_max)); }
      for (const sg of [...g.centralLine, ...g.umbra.north, ...g.umbra.south, ...g.penumbra.north, ...g.penumbra.south]) {
        for (let i = 1; i < sg.length; i++) {
          const a = sg[i - 1], b = sg[i];
          const c = Math.sin(a.lat * Math.PI / 180) * Math.sin(b.lat * Math.PI / 180) + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.cos((a.lon - b.lon) * Math.PI / 180);
          maxStep = Math.max(maxStep, Math.acos(Math.min(1, c)) * 180 / Math.PI);
        }
      }
    } catch (err) { errors++; console.log('  ERROR', T.formatJd(e.jdUT_max), err.message); }
  }
  console.log(`  1990–2040: ${es.length} eclipses (${JSON.stringify(cnt)}), errors ${errors}, max step ${maxStep.toFixed(2)}°, slowest geometry ${worst.toFixed(0)} ms`);
  ok('all 1990–2040 eclipses: geometry complete', errors === 0);
  ok('curve steps < 1.5° (no streaks)', maxStep < 1.5);
  ok('geometry < 150 ms each (Node)', worst < 150);
}
{
  // 2021-06-10 annular: path crosses the North Pole
  const e = solarNear(2021, 6, 10);
  const g = solarGeometry(e);
  const maxLat = Math.max(...g.centralLine.flat().map((p) => p.lat));
  console.log(`  2021-06-10 annular: central line reaches ${maxLat.toFixed(2)}°N, ${g.centralLine.length} segment(s)`);
  ok('2021-06-10 central line over the pole region', maxLat > 85 && g.centralLine.length === 1);
  // 2014-04-29 non-central annular (umbra grazes Antarctica): one limit only, no central line
  const e2 = solarNear(2014, 4, 29);
  const g2 = solarGeometry(e2);
  console.log(`  2014-04-29 ${e2.kind} central=${e2.central}: central ${g2.centralLine.length}, umbral limits N ${g2.umbra.north.length} S ${g2.umbra.south.length}`);
  ok('2014-04-29 non-central: no central line, one umbral limit', !e2.central && g2.centralLine.length === 0 && g2.umbra.north.length + g2.umbra.south.length === 1);
  // hybrid 2023-04-20: central line kinds change along the path
  const e3 = solarNear(2023, 4, 20);
  const g3 = solarGeometry(e3);
  const kinds = new Set(g3.centralLine.flat().map((p) => p.kind));
  console.log(`  2023-04-20 ${e3.kind}: central-line kinds ${[...kinds].join('/')}, greatest duration ${g3.greatest.duration.toFixed(1)} s (NASA 76 s), width ${g3.greatest.width.toFixed(1)} km (NASA 49 km)`);
  ok('2023-04-20 hybrid: annular ends, total middle', e3.kind === 'hybrid' && kinds.has('total') && kinds.has('annular'));
  check('2023-04-20 greatest duration', g3.greatest.duration, 76, 1.5);
  check('2023-04-20 width', g3.greatest.width, 49, 1.5);
  // splitAntimeridian
  const parts = splitAntimeridian([{ lat: 0, lon: 170 }, { lat: 1, lon: 179 }, { lat: 2, lon: -179 }, { lat: 3, lon: -170 }]);
  ok('splitAntimeridian splits at ±180', parts.length === 2 && parts[0].at(-1).lon === 180 && parts[1][0].lon === -180 && Math.abs(parts[0].at(-1).lat - 1.5) < 1e-9);
}
{
  // Thales' eclipse 585 BC May 28 (−584): path over Asia Minor (with ΔT ≈ 5 h); AD 790 Jul 16
  const e = solarNear(-584, 5, 28);
  const g = solarGeometry(e);
  const asiaMinor = g.centralLine.flat().filter((p) => p.lat > 35 && p.lat < 43 && p.lon > 25 && p.lon < 45);
  const sigma = e.deltaTsigma / 240;   // 1 s of ΔT = 1/240 ° of longitude
  console.log(`  −584-05-28 ${e.kind}: ΔT ${(e.deltaT / 3600).toFixed(2)} h ± ${(e.deltaTsigma / 60).toFixed(0)} min (≈ ±${sigma.toFixed(0)}° lon); central points in Asia Minor box: ${asiaMinor.length}` + (asiaMinor.length ? ` e.g. ${asiaMinor[0].lat.toFixed(1)}, ${asiaMinor[0].lon.toFixed(1)} at ${T.formatDisplayDate(asiaMinor[0].jdUT, { suffix: ' UT' })}` : ''));
  ok('Thales eclipse: total, path crosses Asia Minor', e.kind === 'total' && asiaMinor.length > 0);
  const e2 = solarNear(790, 7, 16);
  const g2 = solarGeometry(e2);
  const lonRange = g2.centralLine.flat().map((p) => p.lon);
  console.log(`  AD 790-07-16 ${e2.kind}: greatest ${e2.lat.toFixed(1)}, ${e2.lon.toFixed(1)}, duration ${g2.greatest.duration.toFixed(0)} s, central line ${Math.min(...lonRange).toFixed(0)}…${Math.max(...lonRange).toFixed(0)}° lon, ΔT ${(e2.deltaT / 60).toFixed(0)} ± ${(e2.deltaTsigma / 60).toFixed(1)} min`);
  ok('AD 790 eclipse geometry', g2.centralLine.length === 1 && g2.greatest.duration > 0);
  // a Maya-era eclipse and the far future: just must work
  for (const y of [-1999, 2999]) {
    const ee = nextEclipse(T.jdFromCalendar(y, 1, 1), { lunar: false, kinds: ['total'] });
    const gg = solarGeometry(ee);
    ok(`year ${y} total eclipse geometry`, gg.centralLine.length >= 1 && gg.riseSet.length >= 1);
  }
}
{
  // sunMoonEcef: the Moon is between the observer and the Sun at greatest eclipse 2024
  const e = solarNear(2024, 4, 8);
  const { sun, moon } = sunMoonEcef(e.jdUT_max, e.deltaT);
  const la = e.lat * Math.PI / 180, lo = e.lon * Math.PI / 180;
  const P = geodeticToEcef(e.lat, e.lon, 0).map((v) => v / EARTH_RADIUS_KM);
  const s = sun.map((v, i) => v - P[i]), m = moon.map((v, i) => v - P[i]);
  const c = [s[1] * m[2] - s[2] * m[1], s[2] * m[0] - s[0] * m[2], s[0] * m[1] - s[1] * m[0]];
  const sep = Math.atan2(Math.hypot(...c), s[0] * m[0] + s[1] * m[1] + s[2] * m[2]) * 180 / Math.PI * 3600;
  void la; void lo;
  console.log(`  sunMoonEcef: topocentric Sun–Moon separation at the greatest-eclipse point ${sep.toFixed(1)}″`);
  ok('sunMoonEcef: Sun and Moon aligned at greatest eclipse (< 5″)', sep < 5);
}
{
  // local circumstances: horizon flags (Copenhagen 2026: Sun low, Madrid sets during the eclipse?)
  const e = solarNear(2026, 8, 12);
  const lc = localCircumstances(e, 64.1466, -21.9426);
  ok('Reykjavik 2026 total, visible', lc.visibleKind === 'total' && lc.visible && lc.visibleDuration > 50);
  const far = localCircumstances(e, -30, 150);
  ok('Sydney-ish 2026: none', far.kind === 'none' && !far.visible);
  // a place where the eclipse is in progress at sunset (Valencia's partial phase ends after sunset)
  const vl = localCircumstances(e, 39.4699, -0.3763);
  console.log(`  Valencia 2026: ${vl.kind}, C4 alt ${vl.contacts.C4.alt.toFixed(2)}°, sunset ${vl.sunset ? hms(vl.sunset) : '-'}, inProgressAtSunset ${vl.inProgressAtSunset}`);
  ok('Valencia 2026: eclipse ends after sunset', vl.inProgressAtSunset && vl.contacts.C4.belowHorizon && vl.visibleKind === 'total');
  // timing
  let t0 = performance.now();
  for (let i = 0; i < 2000; i++) localCircumstances(e, 40 + (i % 50) * 0.3, -10 + (i % 37) * 0.5);
  const us = (performance.now() - t0) / 2000 * 1000;
  console.log(`  localCircumstances ${us.toFixed(1)} µs/call`);
  ok('localCircumstances < 200 µs', us < 200);
}

// ============================================================ greatestEclipseCircumstances (task 9)
console.log('--- greatestEclipseCircumstances = solarGeometry().greatest; independent references (tools/verify)');
for (const [y, m, d, wantW, wantD] of [[2024, 4, 8, 197.5, 267.9], [2026, 2, 17, 637.5, 139.7], [1979, 8, 22, 1020.6, 362.8], [2025, 3, 29, null, null]]) {
  const e = solarNear(y, m, d);
  const g = greatestEclipseCircumstances(e), G = solarGeometry(e, { contours: [] }).greatest;
  ok(`${y}-${m}-${d} point = solarGeometry`, g.lat === G.lat && g.lon === G.lon);
  if (wantW === null) { ok(`${y}-${m}-${d} partial: no width/duration`, g.width === null && g.duration === null); continue; }
  check(`${y}-${m}-${d} width = solarGeometry`, g.width, G.width, 1e-9);
  check(`${y}-${m}-${d} duration = solarGeometry`, g.duration, G.duration, 1e-9);
  // Skyfield + DE421 independent geometry (tools/verify/independent.py); the Canon lists 616.3 / 953.1 km for the
  // two low-Sun eclipses (narrower definition), see VERIFICATION.md section 3
  check(`${y}-${m}-${d} width vs Skyfield/DE421`, g.width, wantW, Math.max(1, wantW * 0.002));
  check(`${y}-${m}-${d} duration vs Skyfield/DE421`, g.duration, wantD, 0.5);
}

console.log(`\n${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
