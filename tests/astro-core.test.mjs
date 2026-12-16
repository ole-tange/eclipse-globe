// node tests/astro-core.test.mjs — task 5 astronomy core: calendar, ΔT, nutation, Sun, Moon, coords,
// Besselian elements, eclipse search. References:
//   - Meeus, Astronomical Algorithms (2nd ed.) worked examples
//   - JPL DE406 (tests/data/de406-sunmoon.json, made by tools/astro/de406_ref.py with ERFA)
//   - NASA Five Millennium Canon rows (tests/data/nasa-canon-spot.json)
//   - astronomy-engine 2.1 (npm, MIT) if installed in node_modules (npm install --no-save astronomy-engine)
// Prints accuracy tables; exits 1 on any failed check.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as T from '../js/astro/time.js';
import { sunEquatorial, sunGeocentricJ2000 } from '../js/astro/sun.js';
import { moonEquatorial, moonGeocentricJ2000, moonPhase } from '../js/astro/moon.js';
import { mulMV, rotX, EPS0_J2000, AU_KM, precessionMatrix } from '../js/astro/frames.js';
import * as C from '../js/astro/coords.js';
import { besselianElements, besselianAt } from '../js/astro/besselian.js';
import * as ES from '../js/astro/eclipse-search.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const AS = 3600;
let fails = 0, n = 0;
function check(name, got, want, tol) {
  n++;
  const ok = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!ok) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want} ±${tol}`); }
  return ok;
}
function ok(name, cond, info = '') { n++; if (!cond) { fails++; console.log(`FAIL ${name} ${info}`); } return cond; }
const stats = (a) => ({ max: Math.max(...a), rms: Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length) });
const fmt = (s, d = 2) => `max ${s.max.toFixed(d)} rms ${s.rms.toFixed(d)}`;
const sepVec = (a, b) => {
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return Math.atan2(Math.hypot(...c), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 180 / Math.PI * AS;
};
const eraBin = (y) => (y < -1000 ? '-2000..-1000' : y < 0 ? '-1000..0' : y < 1000 ? '0..1000' : y < 1600 ? '1000..1600' : y < 2400 ? '1600..2400' : '2400..3000');
const BINS = ['-2000..-1000', '-1000..0', '0..1000', '1000..1600', '1600..2400', '2400..3000'];

let A = null;
try { const m = await import('astronomy-engine'); A = m.default ?? m; } catch { console.log('(astronomy-engine not installed: those comparisons are skipped)'); }

// ============================================================ 1. calendar
console.log('--- calendar');
check('AD 1 Jan 1 (Julian)', T.jdFromCalendar(1, 1, 1), 1721423.5, 1e-9);
check('1 BC = year 0 Dec 31', T.jdFromCalendar(0, 12, 31), 1721422.5, 1e-9);
check('year 0 is leap (Julian): Feb 29', T.jdFromCalendar(0, 3, 1) - T.jdFromCalendar(0, 2, 29), 1, 1e-9);
check('-1 (2 BC) not leap', T.jdFromCalendar(-1, 3, 1) - T.jdFromCalendar(-1, 2, 28), 1, 1e-9);
check('1500 leap in Julian', T.jdFromCalendar(1500, 3, 1) - T.jdFromCalendar(1500, 2, 28), 2, 1e-9);
check('1900 not leap (Gregorian)', T.jdFromCalendar(1900, 3, 1) - T.jdFromCalendar(1900, 2, 28), 1, 1e-9);
check('1582-10-04 → next day 10-15', T.jdFromCalendar(1582, 10, 15) - T.jdFromCalendar(1582, 10, 4), 1, 1e-9);
check('-584-05-28 (Thales)', T.jdFromCalendar(-584, 5, 28), 1507899.5, 1e-9);
check('-1999-01-01', T.jdFromCalendar(-1999, 1, 1), 990923.5, 1e-9);
check('-4712-01-01 12h = JD 0', T.jdFromCalendar(-4712, 1, 1, 12), 0, 1e-9);
for (const jd of [990923.5 + 0.123, 1507900.5, 1721422.75, 1721423.5, 2299159.99, 2299160.5, 2460409.26, 2816787.5]) {
  const c = T.calendarFromJd(jd);
  check(`roundtrip JD ${jd}`, T.jdFromCalendar(c.year, c.month, c.day, c.hour, c.minute, c.second, c.calendar), jd, 1e-8);
}
const disp = [
  [T.jdFromCalendar(-584, 5, 28, 14, 22), '585 BC May 28 14:22 (Julian)'],
  [T.jdFromCalendar(0, 6, 1, 6), '1 BC Jun 1 06:00 (Julian)'],
  [T.jdFromCalendar(1000, 1, 1, 12), 'AD 1000 Jan 1 12:00 (Julian)'],
  [T.jdFromCalendar(790, 7, 16, 19, 49.6), 'AD 790 Jul 16 19:50 (Julian)'],
  [T.jdFromCalendar(1582, 10, 15, 0), '1582 Oct 15 00:00'],
  [T.jdFromCalendar(2024, 4, 8, 18, 17, 15), '2024 Apr 8 18:17'],
];
for (const [jd, want] of disp) ok(`formatDisplayDate ${want}`, T.formatDisplayDate(jd) === want, T.formatDisplayDate(jd));
ok('yearLabel', T.yearLabel(-584) === '585 BC' && T.yearLabel(0) === '1 BC' && T.yearLabel(1000) === 'AD 1000' && T.yearLabel(2024) === '2024');
ok('formatDisplayDate seconds+suffix', T.formatDisplayDate(T.jdFromCalendar(2024, 4, 8, 18, 17, 15.4), { seconds: true, suffix: ' UT' }) === '2024 Apr 8 18:17:15 UT');

// ============================================================ 2. ΔT
console.log('--- ΔT');
check('ΔT EM 1900.0', T.deltaT(1900, { model: 'espenak-meeus' }), -2.79, 0.01);
check('ΔT EM 2000.0', T.deltaT(2000, { model: 'espenak-meeus' }), 63.86, 0.01);
check('ΔT EM 1000', T.deltaT(1000, { model: 'espenak-meeus' }), 1574.2, 0.1);
check('ΔT EM -500 (M&S 2004 table 17190 ± 430)', T.deltaT(-500, { model: 'espenak-meeus' }), 17190, 20);
check('ΔT EM 1600', T.deltaT(1600, { model: 'espenak-meeus' }), 120, 0.01);
check('ΔT canon -584 May (NASA 18384)', T.deltaT(T.jdFromCalendar(-584, 5, 28, 19.5), { model: 'canon' }), 18384, 1);
check('ΔT canon -1999 Jun (NASA 46438)', T.deltaT(T.jdFromCalendar(-1999, 6, 12, 3), { model: 'canon' }), 46438, 1);
check('ΔT canon 790 Jul (NASA 3015)', T.deltaT(T.jdFromCalendar(790, 7, 16, 20), { model: 'canon' }), 3015, 1);
check('ΔT canon 2024 Apr (NASA 74)', T.deltaT(T.jdFromCalendar(2024, 4, 8, 18), { model: 'canon' }), 74, 0.5);
check('ΔT default 1900 = canon', T.deltaT(1900), T.deltaT(1900, { model: 'canon' }), 1e-9);
check('ΔT default 2017.6 (IERS ≈ 68.8)', T.deltaT(2017.6), 68.8, 0.3);
check('ΔT default 2024.3 (IERS ≈ 69.2)', T.deltaT(2024.3), 69.2, 0.3);
check('ΔT default 2000.0 (IERS 63.83)', T.deltaT(2000), 63.83, 0.05);
check('ΔT default 2060 = canon', T.deltaT(2060), T.deltaT(2060, { model: 'canon' }), 1e-9);
for (const y of [1955, 2026, 2050, -500, 500, 1600, 1700, 1800, 1860, 1900, 1920, 1941, 1961, 1986, 2005, 2150]) {
  check(`ΔT continuous at ${y}`, T.deltaT(y + 1e-6), T.deltaT(y - 1e-6), y === 2050 || y === 2005 ? 0.05 : 0.6);
}
check('ΔT jd vs year', T.deltaT(T.jdFromCalendar(1000, 7, 2)), T.deltaT(1000.5), 0.5);
check('σ(ΔT) -1999 ≈ 0.8u²', T.deltaTUncertainty(-1999), 0.8 * ((-1999 - 1820) / 100) ** 2, 1e-6);
check('σ(ΔT) -500', T.deltaTUncertainty(-500), 430, 1e-6);
check('σ(ΔT) 1000', T.deltaTUncertainty(1000), 55, 1e-6);
check('σ(ΔT) 2000', T.deltaTUncertainty(2000), 0.1, 0.05);
ok('σ(ΔT) grows into the future', T.deltaTUncertainty(2100) > 5 && T.deltaTUncertainty(3000) > 300);
{ const ut = 1507900.81; check('jdUTfromTT(jdTTfromUT)', T.jdUTfromTT(T.jdTTfromUT(ut)), ut, 1e-9); }

// ============================================================ 3. nutation, obliquity, sidereal time
console.log('--- nutation');
{ // Meeus ex. 22.a (IAU 1980 series): 1987-04-10 0h TD: Δψ = −3.788″, Δε = +9.443″, ε0 = 23°26′27.407″ (IAU 1976)
  const nu = T.nutation(2446895.5);
  check('Δψ 1987-04-10 (IAU 2000B vs Meeus IAU 1980)', nu.dpsi * AS, -3.788, 0.01);
  check('Δε 1987-04-10', nu.deps * AS, 9.443, 0.01);
  check('ε_A IAU 2006 vs IAU 1976 (−0.042″ offset)', T.meanObliquity(2446895.5) * AS, (23 + 26 / 60 + 27.407 / 3600) * AS - 0.042, 0.005);
  check('GMST Meeus 12.a', T.gmst(2446895.5), (13 + 10 / 60 + 46.3668 / 3600) * 15, 1e-5);
  // precession: J2000 → J2000 is identity; 50 years ≈ 2512″ along the equator (general precession ~50.29″/yr)
  const P = precessionMatrix(2451545); check('LTP P(J2000) = I', Math.abs(P[0] - 1) + Math.abs(P[1]) + Math.abs(P[5]), 0, 1e-8);
}

// ============================================================ 4. Meeus examples
console.log('--- Meeus examples');
{ // Moon ex. 47.a: 1992-04-12 0h TD: λ 133.162655°, β −3.229126°, Δ 368409.7 km, α 134.688470°, δ 13.768368° (ELP-2000/82
  // truncated, ~10″); apparent λ = λ + Δψ = 133.167265°. JPL DE406 gives α 134.687914°, δ 13.768449°, Δ 368405.54 km.
  const m = moonEquatorial(2448724.5);
  check('Moon apparent λ (Meeus 47.a 133.167265°, 10″)', m.lon, 133.167265, 10 / AS);
  check('Moon β (Meeus 47.a, 4″)', m.lat, -3.229126, 4 / AS);
  check('Moon Δ (Meeus 47.a, 5 km)', m.dist_km, 368409.7, 5);
  check('Moon Δ vs DE406 (0.3 km)', m.dist_km, 368405.54, 0.3);
  check('Moon α vs DE406 (0.5″)', m.ra * Math.cos(m.dec * Math.PI / 180), 134.687914 * Math.cos(13.768449 * Math.PI / 180), 0.5 / AS);
  check('Moon δ vs DE406 (0.5″)', m.dec, 13.768449, 0.5 / AS);
  check('Moon parallax (Meeus 0.991990°)', m.parallax, 0.991990, 0.0001);
  const s = sunEquatorial(2448908.5);   // Sun ex. 25.b
  check('Sun α (Meeus 25.b 198.378178°)', s.ra, 198.378178, 0.5 / AS);
  check('Sun δ (Meeus 25.b −7.783871°)', s.dec, -7.783871, 0.5 / AS);
  check('Sun R (DE406 0.9976085)', s.r, 0.9976085, 3e-7);
  const ph = moonPhase(2448724.5);       // Meeus ex. 48.a: k = 0.6786, χ = 285.0°
  check('Moon illuminated fraction (Meeus 48.a)', ph.illuminated, 0.6786, 0.0005);
  check('bright limb PA (Meeus 48.a)', ph.brightLimbAngle, 285.0, 0.2);
}

// ============================================================ 5. vs JPL DE406
console.log('--- Sun & Moon vs JPL DE406 (apparent RA/Dec of date, TT; arcsec)');
const DE = JSON.parse(fs.readFileSync(path.join(here, 'data/de406-sunmoon.json'), 'utf8')).rows;
{
  const bins = Object.fromEntries(BINS.map((b) => [b, { m: [], s: [], dm: [], ds: [] }]));
  for (const r of DE) {
    const y = 2000 + (r.jdTT - 2451545) / 365.25;
    const m = moonEquatorial(r.jdTT), s = sunEquatorial(r.jdTT);
    const b = bins[eraBin(y)];
    b.m.push(C.angularSeparation(m.ra, m.dec, r.moonApp[0], r.moonApp[1]) * AS);
    b.s.push(C.angularSeparation(s.ra, s.dec, r.sunApp[0], r.sunApp[1]) * AS);
    b.dm.push(Math.abs(m.dist_km - r.moonApp[2]));
    b.ds.push(Math.abs(s.r - r.sunApp[2]) * AU_KM);
  }
  const lim = { '-2000..-1000': [20, 1.5], '-1000..0': [4, 1], '0..1000': [2.5, 0.6], '1000..1600': [1.5, 0.6], '1600..2400': [0.8, 0.4], '2400..3000': [0.8, 0.4] };
  console.log('years          n   | Moon (″)               | Moon dist (km)       | Sun (″)              | Sun dist (km)');
  for (const k of BINS) {
    const b = bins[k];
    console.log(`${k.padEnd(14)} ${String(b.m.length).padStart(3)} | ${fmt(stats(b.m))} | ${fmt(stats(b.dm), 2)} | ${fmt(stats(b.s))} | ${fmt(stats(b.ds), 0)}`);
    ok(`DE406 Moon ${k} ≤ ${lim[k][0]}″`, stats(b.m).max <= lim[k][0], stats(b.m).max);
    ok(`DE406 Sun ${k} ≤ ${lim[k][1]}″`, stats(b.s).max <= lim[k][1], stats(b.s).max);
    ok(`DE406 Moon dist ${k} ≤ 5 km`, stats(b.dm).max <= 5);
  }
}

// ============================================================ 6. vs astronomy-engine (positions)
if (A) {
  console.log('--- Sun & Moon vs astronomy-engine 2.1 (TT, geometric Moon / apparent Sun in J2000 equator; arcsec)');
  const toEq = (v) => mulMV(rotX(-EPS0_J2000), v);
  let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bins = Object.fromEntries(BINS.map((b) => [b, { m: [], s: [], el: [] }]));
  for (let i = 0; i < 1500; i++) {
    const y = -1999 + 4999 * rnd(), jd = 2451545 + (y - 2000) * 365.25;
    const t = A.AstroTime.FromTerrestrialTime(jd - 2451545);
    const gm = A.GeoMoon(t), gs = A.GeoVector(A.Body.Sun, t, true);
    const aM = [gm.x, gm.y, gm.z], aS = [gs.x, gs.y, gs.z];
    const mM = toEq(moonGeocentricJ2000(jd, { lightTime: false })), mS = toEq(sunGeocentricJ2000(jd));
    const b = bins[eraBin(y)];
    b.m.push(sepVec(aM, mM)); b.s.push(sepVec(aS, mS)); b.el.push(Math.abs(sepVec(aM, aS) - sepVec(mM, mS)));
  }
  console.log('years          n   | Moon (″)                 | Sun (″)              | Sun–Moon elongation (″)');
  for (const k of BINS) {
    const b = bins[k];
    console.log(`${k.padEnd(14)} ${String(b.m.length).padStart(3)} | ${fmt(stats(b.m), 1)} | ${fmt(stats(b.s), 1)} | ${fmt(stats(b.el), 1)}`);
  }
  ok('astronomy-engine Moon 1600–2400 within 40″ (its own accuracy)', stats(bins['1600..2400'].m).max < 40);
  ok('astronomy-engine Sun 1600–2400 within 8″', stats(bins['1600..2400'].s).max < 8);
  console.log('  note: astronomy-engine\'s Moon (Montenbruck–Pfleger/Brown series) itself deviates from DE406 by up to');
  console.log('  ~4000″ at −2000 and ~30″ today; DE406 (section 5) is the accuracy reference, astronomy-engine is a sanity check.');
}

// ============================================================ 7. coords
console.log('--- coords');
for (const [la, lo, h] of [[0, 0, 0], [55.68, 12.57, 30], [-33.9, 151.2, 100], [89.99, 45, 0], [-89.9, -120, 4000], [19.43, -99.13, 2240]]) {
  const g = C.ecefToGeodetic(C.geodeticToEcef(la, lo, h));
  check(`geodetic roundtrip lat ${la}`, g.lat, la, 1e-9); check(`geodetic roundtrip lon ${lo}`, g.lon, lo, 1e-9); check(`geodetic roundtrip h ${h}`, g.h, h, 1e-4);
}
check('WGS84 polar radius', C.geodeticToEcef(90, 0, 0)[2], 6356.752314, 1e-5);
check('separation 90°', C.angularSeparation(10, 0, 100, 0), 90, 1e-12);
check('separation tiny', C.angularSeparation(10, 20, 10, 20 + 1e-7), 1e-7, 1e-13);
check('position angle east', C.positionAngle(10, 0, 11, 0), 90, 1e-9);
check('refraction at horizon (Sæmundsson ≈ 29′)', C.refraction(0) * 60, 29.0, 0.5);
check('refraction at 10° (true alt; Sæmundsson 5.41′)', C.refraction(10) * 60, 5.41, 0.02);
check('refraction at 90°', C.refraction(90) * 60, 0, 0.01);
{ // topocentric: Moon on the horizon is displaced by ≈ its horizontal parallax
  const jd = 2460409.26, g = moonEquatorial(jd), th = T.gast(jd - 69 / 86400, jd);
  const lon = T.norm180(g.ra - th + 90);       // Moon 90° west of the meridian → setting at the equator
  const t = C.topocentric(g.vec, 0, lon, 0, th);
  check('topocentric shift ≈ parallax for a setting Moon', C.angularSeparation(g.ra, g.dec, t.ra, t.dec), g.parallax, 0.01);
  const z = C.topocentric(g.vec, g.dec, T.norm180(g.ra - th), 0, th);   // sub-lunar observer: ~ no shift
  ok('topocentric shift small at sub-lunar point', C.angularSeparation(g.ra, g.dec, z.ra, z.dec) < 0.01);
}
if (A) {
  A.SetDeltaTFunction((ut) => T.deltaT(ut + 2451545));
  let worstS = 0, worstM = 0;
  for (const [la, lo, iso] of [[55.68, 12.57, '2024-04-08T18:00Z'], [-33.9, 151.2, '2025-03-14T07:00Z'], [19.43, -99.13, '2017-08-21T18:00Z'], [64.1, -21.9, '2026-08-12T17:45Z'], [0, 0, '2000-01-01T12:00Z']]) {
    const jd = T.jdFromIsoString(iso), date = new Date(iso), obs = new A.Observer(la, lo, 0);
    for (const [body, B] of [['sun', A.Body.Sun], ['moon', A.Body.Moon]]) {
      const ours = C.observe(body, jd, la, lo);
      const eq = A.Equator(B, date, obs, true, true), hor = A.Horizon(date, obs, eq.ra, eq.dec);
      const d = C.angularSeparation(ours.az, ours.alt, hor.azimuth, hor.altitude);
      if (body === 'sun') worstS = Math.max(worstS, d); else worstM = Math.max(worstM, d);
    }
  }
  console.log(`  observe() alt/az vs astronomy-engine Horizon (same ΔT): Sun ${(worstS * AS).toFixed(1)}″, Moon ${(worstM * AS).toFixed(1)}″`);
  ok('observe Sun alt/az vs AE < 10″', worstS * AS < 10); ok('observe Moon alt/az vs AE < 60″', worstM * AS < 60);
  A.SetDeltaTFunction(A.DeltaT_EspenakMeeus);
}
{ // refraction flag
  const o1 = C.observe('sun', T.jdFromIsoString('2024-06-21T03:50Z'), 55.68, 12.57), o2 = C.observe('sun', T.jdFromIsoString('2024-06-21T03:50Z'), 55.68, 12.57, { refraction: true });
  check('observe refraction flag adds refraction', o2.alt - o1.alt, C.refraction(o1.alt), 1e-12);
}

// ============================================================ 8. Besselian elements vs NASA published elements
console.log('--- Besselian elements');
{ // NASA (F. Espenak) published elements, t0 = 18h TDT; x, y, l1, l2 in Earth radii, d in degrees
  const nasa = {
    2024: { jd: T.jdFromCalendar(2024, 4, 8, 18), x: [-0.3182440, 0.5117116], y: [0.2197640, 0.2709589], d: 7.5862002, l1: 0.5358140, l2: -0.0102720, tanf1: 0.0046683, tanf2: 0.0046450 },
    2017: { jd: T.jdFromCalendar(2017, 8, 21, 18), x: [-0.1295710, 0.5406426], y: [0.4854160, -0.1416400], d: 11.8669600, l1: 0.5420930, l2: -0.0040250, tanf1: 0.0046222, tanf2: 0.0045992 },
  };
  for (const [yr, r] of Object.entries(nasa)) {
    const el = besselianElements(r.jd);
    check(`${yr} t0`, el.t0, r.jd, 1e-9);
    check(`${yr} x0`, el.x[0], r.x[0], 5e-5); check(`${yr} x1`, el.x[1], r.x[1], 2e-6);
    check(`${yr} y0`, el.y[0], r.y[0], 5e-5); check(`${yr} y1`, el.y[1], r.y[1], 2e-6);
    check(`${yr} d0`, el.d[0], r.d, 1e-4);
    check(`${yr} l1`, el.l1[0], r.l1, 5e-5); check(`${yr} l2`, el.l2[0], r.l2, 5e-5);
    check(`${yr} tan f1`, el.tanf1, r.tanf1, 2e-7); check(`${yr} tan f2`, el.tanf2, r.tanf2, 2e-7);
    ok(`${yr} cubic fit rms < 1e-6`, Math.max(el.rms.x, el.rms.y, el.rms.l1, el.rms.l2) < 1e-6);
    const at = el.at(0.7), dir = besselianAt(el.jdTT(0.7), { deltaT: el.deltaT });
    check(`${yr} polynomial = direct at +0.7 h (x)`, at.x, dir.x, 1e-6);
    check(`${yr} polynomial = direct (mu)`, ((at.mu - dir.mu) % 360 + 540) % 360 - 180, 0, 1e-5);
    console.log(`  ${yr}: x0 ${(el.x[0] - r.x[0]).toExponential(1)} y0 ${(el.y[0] - r.y[0]).toExponential(1)} l1 ${(el.l1[0] - r.l1).toExponential(1)} l2 ${(el.l2[0] - r.l2).toExponential(1)} (ours − NASA, Earth radii)`);
  }
}

// ============================================================ 9. eclipses vs NASA Canon rows
console.log('--- eclipses vs NASA Five Millennium Canon (TD times; ΔT model "canon")');
const NASA = JSON.parse(fs.readFileSync(path.join(here, 'data/nasa-canon-spot.json'), 'utf8'));
{
  const kindOf = (c, type) => (type === 'solar' ? { T: 'total', A: 'annular', H: 'hybrid', P: 'partial' } : { T: 'total', P: 'partial', N: 'penumbral' })[c[0]];
  const timeTol = (y) => (y < -1500 ? 120 : y < 0 ? 45 : y < 1500 ? 10 : 3);
  for (const type of ['solar', 'lunar']) {
    const res = { n: 0, dt: {}, g: 0, m: 0, pm: 0, dT: 0, dur: 0 };
    for (const r of NASA[type]) {
      const jd = T.jdFromIsoString(`${r[0]}T${r[1] || '12:00'}`);
      const e = ES.findEclipses(jd - 2, jd + 2, { solar: type === 'solar', lunar: type === 'lunar', deltaTModel: 'canon' })
        .sort((a, b) => Math.abs(a.jdTT_max - jd) - Math.abs(b.jdTT_max - jd))[0];
      if (!ok(`${type} ${r[0]} found`, !!e)) continue;
      res.n++;
      const y = +r[0].slice(0, r[0].indexOf('-', 1));
      ok(`${type} ${r[0]} kind ${r[5]}`, e.kind === kindOf(r[5], type), e.kind);
      if (r[1]) {
        const dt = (e.jdTT_max - jd) * 86400, bin = y < -1500 ? '-2000' : y < 0 ? '-585' : y < 1500 ? '790' : 'modern';
        res.dt[bin] = Math.max(res.dt[bin] || 0, Math.abs(dt));
        check(`${type} ${r[0]} TD of greatest eclipse (s)`, dt, 0, timeTol(y));
      }
      check(`${type} ${r[0]} gamma`, e.gamma, r[6], 0.0006); res.g = Math.max(res.g, Math.abs(e.gamma - r[6]));
      const mag = type === 'solar' ? r[7] : r[8];
      check(`${type} ${r[0]} magnitude`, e.magnitude, mag, 0.001); res.m = Math.max(res.m, Math.abs(e.magnitude - mag));
      if (type === 'lunar') { check(`${r[0]} penumbral magnitude`, e.penumbralMagnitude, r[7], 0.001); res.pm = Math.max(res.pm, Math.abs(e.penumbralMagnitude - r[7])); }
      if (r[2] !== null) { check(`${type} ${r[0]} ΔT canon`, e.deltaT, r[2], 0.6); res.dT = Math.max(res.dT, Math.abs(e.deltaT - r[2])); }
      if (r[4] !== null) ok(`${type} ${r[0]} saros ${r[4]}`, e.saros === r[4], e.saros);
      if (r[3] !== null) ok(`${type} ${r[0]} lunation ${r[3]}`, e.lunation === r[3], e.lunation);
      if (type === 'solar' && r[8] !== null) {   // NASA lat/lon rounded to whole degrees
        check(`${r[0]} lat of greatest eclipse`, e.lat, r[8], 0.6);
        check(`${r[0]} lon of greatest eclipse`, T.norm180(e.lon - r[9]) * Math.cos(r[8] * Math.PI / 180), 0, 0.6);
      }
      if (type === 'lunar' && r[9] !== null) {
        for (const [i, key] of [[9, 'penumbral'], [10, 'partial'], [11, 'total']]) {
          if (r[i] === null) continue;
          check(`${r[0]} ${key} duration (min)`, e.durations[key], r[i], 0.35); res.dur = Math.max(res.dur, Math.abs(e.durations[key] - r[i]));
        }
      }
    }
    console.log(`  ${type}: ${res.n} rows; max |ΔTD| by era (s) ${JSON.stringify(Object.fromEntries(Object.entries(res.dt).map(([k, v]) => [k, +v.toFixed(1)])))};` +
      ` max |Δγ| ${res.g.toFixed(4)}, |Δmag| ${res.m.toFixed(4)}${type === 'lunar' ? `, |Δpen.mag| ${res.pm.toFixed(4)}, durations ${res.dur.toFixed(2)} min` : ''}, ΔT ${res.dT.toFixed(2)} s`);
  }
  for (const [key, type] of [['solarComplete', 'solar'], ['lunarComplete', 'lunar']]) for (const [a, b] of NASA[key]) {
    const ja = T.jdFromIsoString(a), jb = T.jdFromIsoString(b);
    const ours = ES.findEclipses(ja - 0.2, jb - 0.2, { solar: type === 'solar', lunar: type === 'lunar', deltaTModel: 'canon' })
      .filter((e) => e.jdTT_max >= ja && e.jdTT_max < jb);
    const theirs = NASA[type].filter((r) => { const j = T.jdFromIsoString(`${r[0]}T${r[1] || '12:00'}`); return j >= ja && j < jb; });
    ok(`complete ${type} list ${a}..${b}: ${theirs.length} eclipses`, ours.length === theirs.length, `ours ${ours.length}`);
  }
}

// ============================================================ 10. famous eclipses (explicit)
console.log('--- famous eclipses');
const near = (iso, type, opts = {}) => {
  const jd = T.jdFromIsoString(iso);
  return ES.findEclipses(jd - 3, jd + 3, { solar: type === 'solar', lunar: type === 'lunar', ...opts })
    .sort((a, b) => Math.abs(a.jdTT_max - jd) - Math.abs(b.jdTT_max - jd))[0];
};
{
  let e = near('2024-04-08T18:18:29', 'solar');
  ok('2024-04-08 total', e.kind === 'total' && e.central);
  check('2024-04-08 TD 18:18:29', (e.jdTT_max - T.jdFromIsoString('2024-04-08T18:18:29')) * 86400, 0, 2);
  check('2024-04-08 γ 0.3431', e.gamma, 0.3431, 0.0002); check('2024-04-08 mag 1.0566', e.magnitude, 1.0566, 0.0002);
  check('2024-04-08 greatest eclipse lat 25.29', e.lat, 25.29, 0.05); check('2024-04-08 lon −104.14', e.lon, -104.14, 0.1);
  check('2024-04-08 UT of max ≈ 18:17:20 (ΔT 69.2)', (e.jdUT_max - T.jdFromIsoString('2024-04-08T18:17:20')) * 86400, 0, 3);
  e = near('2017-08-21T18:26:40', 'solar');
  ok('2017-08-21 total', e.kind === 'total'); check('2017-08-21 γ 0.4367', e.gamma, 0.4367, 0.0002); check('2017-08-21 mag 1.0306', e.magnitude, 1.0306, 0.0002);
  check('2017-08-21 lat 36.97', e.lat, 36.97, 0.05); check('2017-08-21 lon −87.67', e.lon, -87.67, 0.1);
  e = near('2023-10-14T18:00', 'solar'); ok('2023-10-14 annular', e.kind === 'annular'); check('2023-10-14 mag 0.9520', e.magnitude, 0.9520, 0.0002);
  e = near('2023-04-20T04:18', 'solar'); ok('2023-04-20 hybrid', e.kind === 'hybrid');
  e = near('2031-11-14T21:07', 'solar'); ok('2031-11-14 hybrid', e.kind === 'hybrid');
  e = near('2014-04-29T06:04', 'solar'); ok('2014-04-29 non-central annular', e.kind === 'annular' && !e.central);
  e = near('-0584-05-28T19:28', 'solar');
  ok('Thales 585 BC total', e.kind === 'total'); check('Thales γ 0.3201', e.gamma, 0.3201, 0.0005);
  ok('Thales date shown', T.formatDisplayDate(e.jdUT_max).startsWith('585 BC May 28'), T.formatDisplayDate(e.jdUT_max));
  ok('Thales σ(ΔT) > 400 s (UI warning)', e.deltaTsigma > 400);
  e = near('0790-07-16T19:49', 'solar'); ok('AD 790 Jul 16 total (Maya era)', e.kind === 'total'); check('790 γ', e.gamma, -0.0525, 0.0005);
  e = near('2025-03-14T07:00', 'lunar');
  ok('2025-03-14 lunar total', e.kind === 'total'); check('2025-03-14 umbral 1.1784', e.umbralMagnitude, 1.1784, 0.0003);
  check('2025-03-14 total duration 65.4 min', e.durations.total, 65.4, 0.3);
  const c = ES.lunarEclipseContacts(e);
  check('2025-03-14 refined contacts consistent with duration', (c.U3 - c.U2) * 1440, e.durations.total, 0.3);
  ok('contacts ordered', c.P1 < c.U1 && c.U1 < c.U2 && c.U2 < e.jdTT_max && e.jdTT_max < c.U3 && c.U3 < c.U4 && c.U4 < c.P4);
  e = near('2022-11-08T11:00', 'lunar'); ok('2022-11-08 lunar total', e.kind === 'total'); check('2022-11-08 umbral 1.3589', e.umbralMagnitude, 1.3589, 0.0003);
  e = near('2023-05-05T17:24', 'lunar'); ok('2023-05-05 penumbral', e.kind === 'penumbral');
  const ch = near('2025-03-14T07:00', 'lunar', { shadowRule: 'chauvenet' });
  ok('Chauvenet shadow is larger than Danjon', ch.umbralMagnitude > e.umbralMagnitude);
}

// ============================================================ 11. vs astronomy-engine: all eclipses 1900–2100
if (A) {
  console.log('--- eclipses 1900–2100 vs astronomy-engine');
  const j0 = T.jdFromCalendar(1900, 1, 1), j1 = T.jdFromCalendar(2101, 1, 1);
  const ours = ES.findEclipses(j0, j1);
  const aeS = [], aeL = [];
  for (let s = A.SearchGlobalSolarEclipse(new Date(Date.UTC(1900, 0, 1))); s.peak.ut + 2451545 < j1; s = A.NextGlobalSolarEclipse(s.peak)) aeS.push(s);
  for (let l = A.SearchLunarEclipse(new Date(Date.UTC(1900, 0, 1))); l.peak.ut + 2451545 < j1; l = A.NextLunarEclipse(l.peak)) aeL.push(l);
  for (const [type, ae] of [['solar', aeS], ['lunar', aeL]]) {
    const our = ours.filter((e) => e.type === type);
    ok(`${type} count 1900–2100 equal (${ae.length})`, our.length === ae.length, our.length);
    const dts = [], dg = [], other = [];
    for (const a of ae) {
      const jt = a.peak.tt + 2451545, e = our.find((x) => Math.abs(x.jdTT_max - jt) < 0.5);
      if (!ok(`${type} ${T.formatJd(jt)} matched`, !!e)) continue;
      dts.push(Math.abs(e.jdTT_max - jt) * 86400);
      if (type === 'solar') dg.push(Math.abs(Math.abs(e.gamma) * 6378.137 - a.distance) / 6378.137);
      let k = e.kind;
      if (k === 'hybrid' && (a.kind === 'total' || a.kind === 'annular')) k = a.kind;   // AE has no 'hybrid'
      if (k !== a.kind) other.push({ e, a });
    }
    // allowed differences: non-central total/annular (AE: partial) and lunar umbral grazes (|umbral mag| < 0.01)
    const bad = other.filter(({ e, a }) => !(type === 'solar' && !e.central && a.kind === 'partial') && !(type === 'lunar' && Math.abs(e.umbralMagnitude) < 0.01));
    ok(`${type} kinds agree except non-central / grazing cases`, bad.length === 0, JSON.stringify(bad.map(({ e, a }) => [T.formatJd(e.jdTT_max), e.kind, a.kind])));
    const s = stats(dts);
    console.log(`  ${type}: ${ae.length} vs ${our.length}; peak time diff ${fmt(s, 1)} s${type === 'solar' ? `; |γ| diff max ${Math.max(...dg).toFixed(4)}` : ''};` +
      ` kind differences ${other.length} (${other.map(({ e, a }) => `${T.formatJd(e.jdTT_max).slice(0, 10)} ours ${e.central === false ? 'non-central ' : ''}${e.kind}${e.type === 'lunar' ? ` (umbral ${e.umbralMagnitude.toFixed(4)})` : ''} / AE ${a.kind}`).join('; ')})`);
    ok(`${type} peak times within 20 s of astronomy-engine`, s.max < 20);
    if (type === 'solar') ok('|γ| within 0.001 of astronomy-engine', Math.max(...dg) < 0.001);
  }
}

// ============================================================ 12. search API, range, performance
console.log('--- search API & performance');
{
  const a = T.jdFromCalendar(2000, 1, 1), b = T.jdFromCalendar(2030, 1, 1);
  const list = ES.findEclipses(a, b);
  const chain = [];
  for (let e = ES.nextEclipse(a); e && e.jdUT_max < b; e = ES.nextEclipse(e.jdUT_max)) chain.push(e);
  ok('nextEclipse chain = findEclipses list', chain.length === list.length && chain.every((e, i) => e === list[i]), `${chain.length} vs ${list.length}`);
  const back = [];
  for (let e = ES.prevEclipse(b); e && e.jdUT_max >= a; e = ES.prevEclipse(e.jdUT_max)) back.push(e);
  ok('prevEclipse chain = reversed list', back.length === list.length && back.every((e, i) => e === list[list.length - 1 - i]));
  const tot = ES.nextEclipse(T.jdFromCalendar(2024, 4, 9), { lunar: false, kinds: ['total'] });
  ok('next total solar after 2024-04-09 is 2026-08-12', T.formatJd(tot.jdUT_max).startsWith('2026-08-12'), T.formatJd(tot.jdUT_max));
  const lun = ES.prevEclipse(T.jdFromCalendar(2025, 9, 1), { solar: false });
  ok('prev lunar before 2025-09-01 is 2025-03-14', T.formatJd(lun.jdUT_max).startsWith('2025-03-14'));
  ok('sorted', list.every((e, i) => i === 0 || list[i - 1].jdUT_max <= e.jdUT_max));
  ok('object fields', list.every((e) => ['type', 'kind', 'jdTT_max', 'jdUT_max', 'gamma', 'magnitude', 'deltaT', 'deltaTsigma', 'saros', 'lat', 'lon'].every((k) => e[k] !== undefined)));
  // whole range, both ends
  const first = ES.nextEclipse(T.jdFromCalendar(-2000, 1, 1)), last = ES.prevEclipse(T.jdFromCalendar(3001, 1, 1));
  ok('eclipse found right after −2000-01-01', first && first.jdUT_max < T.jdFromCalendar(-1999, 1, 1), first && T.formatJd(first.jdUT_max));
  ok('eclipse found right before 3001-01-01', last && last.jdUT_max > T.jdFromCalendar(3000, 1, 1), last && T.formatJd(last.jdUT_max));
  ok('beyond the range works (−3000, +4000)', !!ES.nextEclipse(T.jdFromCalendar(-3000, 1, 1)) && !!ES.nextEclipse(T.jdFromCalendar(4000, 1, 1)));

  ES.clearEclipseCache();
  let t0 = performance.now();
  const yr = ES.findEclipses(T.jdFromCalendar(2025, 6, 1) - 365.25, T.jdFromCalendar(2025, 6, 1) + 365.25);
  const tYear = performance.now() - t0;
  ES.clearEclipseCache();
  t0 = performance.now();
  const anc = ES.findEclipses(T.jdFromCalendar(-1001, 6, 1) - 365.25, T.jdFromCalendar(-1001, 6, 1) + 365.25);
  const tAnc = performance.now() - t0;
  t0 = performance.now();
  let e = { jdUT_max: T.jdFromCalendar(1500, 1, 1) };
  for (let i = 0; i < 100; i++) e = ES.nextEclipse(e.jdUT_max);
  const tStep = (performance.now() - t0) / 100;
  ES.clearEclipseCache();
  t0 = performance.now();
  const big = ES.findEclipses(T.jdFromCalendar(1000, 1, 1), T.jdFromCalendar(2000, 1, 1));
  const tBig = performance.now() - t0;
  const cS = big.filter((x) => x.type === 'solar').length, cL = big.length - cS;
  console.log(`  ±1 year around 2025-06: ${yr.length} eclipses in ${tYear.toFixed(1)} ms (cold cache); around −1000: ${anc.length} in ${tAnc.toFixed(1)} ms`);
  console.log(`  nextEclipse (cold, uncached): ${tStep.toFixed(2)} ms per step; 1000-year scan 1000–2000: ${cS} solar + ${cL} lunar in ${(tBig / 1000).toFixed(2)} s`);
  ok('±1 year search < 50 ms', tYear < 50 && tAnc < 50);
  // the whole Canon range: NASA's Five Millennium Canons list 11898 solar (4200 partial, 3956 annular, 3173 total,
  // 569 hybrid) and 12064 lunar eclipses (4378 penumbral, 4207 partial, 3479 total) for −1999..+3000
  ES.clearEclipseCache();
  t0 = performance.now();
  const all = ES.findEclipses(T.jdFromCalendar(-1999, 1, 1), T.jdFromCalendar(3001, 1, 1), { deltaTModel: 'canon' });
  const tAll = performance.now() - t0;
  const cnt = {};
  for (const x of all) { cnt[x.type] = (cnt[x.type] || 0) + 1; cnt[`${x.type} ${x.kind}`] = (cnt[`${x.type} ${x.kind}`] || 0) + 1; }
  console.log(`  −1999..3000: ${JSON.stringify(cnt)} in ${(tAll / 1000).toFixed(1)} s`);
  const canon = { solar: 11898, 'solar partial': 4200, 'solar annular': 3956, 'solar total': 3173, 'solar hybrid': 569,
    lunar: 12064, 'lunar penumbral': 4378, 'lunar partial': 4207, 'lunar total': 3479 };
  for (const [k, v] of Object.entries(canon)) check(`Canon count ${k}`, cnt[k], v, 3);
  ok('no NaN in 5000 years', all.every((x) => Number.isFinite(x.gamma) && Number.isFinite(x.magnitude) && Number.isFinite(x.lat) && Number.isFinite(x.lon)));
  ok('1000-year scan counts plausible (Canon: ~2.38 solar and ~2.4 lunar per year)', cS > 2300 && cS < 2450 && cL > 2350 && cL < 2500, `${cS} ${cL}`);
}

console.log(`\n${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
