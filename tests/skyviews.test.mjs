// node tests/skyviews.test.mjs — task 8: geometry behind the Sun/Moon corner views (js/astro/sky.js, js/skyviews.js helpers).
// References: solar.js localCircumstances (Besselian, verified vs NASA in task 6), astronomy-engine 2.1 topocentric
// Equator() with the same ΔT (independent ephemeris, if installed), Meeus ch.48 example 48.a, known 2025 lunar phases.
// Exits 1 on any failed check.
import * as T from '../js/astro/time.js';
import { findEclipses } from '../js/astro/eclipse-search.js';
import { localCircumstances } from '../js/astro/solar.js';
import { moonPhase } from '../js/astro/moon.js';
import { positionAngle, angularSeparation } from '../js/astro/coords.js';
import { skyState, zenithUpOffset, parallacticAngle, solarDiscs, localMeanTime, moonPhaseName } from '../js/astro/sky.js';
import { placeName, skyColors } from '../js/skyviews.js';
import { readFileSync } from 'node:fs';

let fails = 0, n = 0;
function check(name, got, want, tol) {
  n++;
  const good = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!good) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want} ±${tol}`); }
  return good;
}
function ok(name, cond, info = '') { n++; if (!cond) { fails++; console.log(`FAIL ${name} ${info}`); } return cond; }
const angDiff = (a, b) => Math.abs(T.norm180(a - b));
const iso = (s) => T.jdFromIsoString(s);
let A = null;
try { const m = await import('astronomy-engine'); A = m.default ?? m; A.SetDeltaTFunction((ut) => T.deltaT(ut + 2451545.0)); }
catch { console.log('(astronomy-engine not installed: those comparisons are skipped)'); }
const solarNear = (s) => findEclipses(iso(s) - 3, iso(s) + 3, { lunar: false })[0];

const DALLAS = [32.78, -96.80], CPH = [55.676, 12.568], ABQ = [35.08, -106.65], MEX = [19.43, -99.13];

// ------------------------------------------------------------ 1. solar eclipses seen from a place
console.log('--- Sun view geometry');
{
  const s = skyState(iso('2024-04-08T18:42Z'), ...DALLAS);
  ok('Dallas 18:42 UT total', s.solar.kind === 'total', s.solar.kind);
  ok('Dallas 18:42 UT centred (sep < 1′)', s.solar.sep * 60 < 1, `${(s.solar.sep * 60).toFixed(2)}′`);
  check('Dallas obscuration', s.solar.obscuration, 1, 1e-12);
  check('Dallas Moon/Sun ratio vs localCircumstances', s.solar.ratio, localCircumstances(solarNear('2024-04-08'), ...DALLAS).ratio, 0.002);
  ok('Dallas Sun high in the south', s.sun.alt > 60 && Math.abs(s.sun.az - 187) < 3, `${s.sun.alt} ${s.sun.az}`);
}
for (const [label, date, place, kind] of [['Dallas 2024', '2024-04-08', DALLAS, 'total'], ['Copenhagen 2026', '2026-08-12', CPH, 'partial'],
  ['Albuquerque 2023', '2023-10-14', ABQ, 'annular'], ['Copenhagen 2025', '2025-03-29', CPH, 'partial']]) {
  const e = solarNear(date), lc = localCircumstances(e, ...place);
  const s = skyState(lc.max.jdUT, ...place);
  ok(`${label} kind at local max`, s.solar.kind === kind, s.solar.kind);
  // NASA magnitude uses k1 for the penumbra, our disc magnitude the Moon's radius: ≤ 0.001
  check(`${label} magnitude at max vs localCircumstances`, s.solar.magnitude, lc.magnitude, 0.0015);
  check(`${label} obscuration at max vs localCircumstances`, s.solar.obscuration, lc.obscuration, 0.0015);
  check(`${label} Sun alt at max`, s.sun.alt, lc.max.alt, 0.01);
  // separation is a minimum at local max (±30 s)
  const sm = skyState(lc.max.jdUT - 30 / 86400, ...place), sp = skyState(lc.max.jdUT + 30 / 86400, ...place);
  ok(`${label} separation minimal at max`, s.solar.sep <= sm.solar.sep + 1e-7 && s.solar.sep <= sp.solar.sep + 1e-7);
  // zenith-up angle: p − q equals the tangent-plane (alt/az) construction
  const z = zenithUpOffset(s.sun.alt, s.sun.az, s.moon.alt, s.moon.az);
  check(`${label} angle p − q = alt/az tangent-plane angle (deg)`, angDiff(s.solar.angle, z.angle), 0, 0.05);
  check(`${label} sep alt/az = RA/Dec`, z.sep, s.solar.sep, 1e-7);
  if (A) {
    const obs = new A.Observer(place[0], place[1], 0), d = A.MakeTime(lc.max.jdUT - 2451545.0);
    const es = A.Equator('Sun', d, obs, true, true), em = A.Equator('Moon', d, obs, true, true);
    const pa = positionAngle(es.ra * 15, es.dec, em.ra * 15, em.dec), sep = angularSeparation(es.ra * 15, es.dec, em.ra * 15, em.dec);
    check(`${label} Moon PA from Sun vs astronomy-engine (deg)`, angDiff(s.solar.pa, pa), 0, sep * 60 < 1 ? 20 : 0.6);
    check(`${label} separation vs astronomy-engine (″)`, s.solar.sep * 3600, sep * 3600, 4);
  }
  console.log(`  ${label}: max ${T.formatJd(lc.max.jdUT).slice(11)} UT, mag ${s.solar.magnitude.toFixed(4)} (lc ${lc.magnitude.toFixed(4)}), ` +
    `obsc ${s.solar.obscuration.toFixed(4)}, Moon at PA ${s.solar.pa.toFixed(1)}° from the Sun, q ${s.sun.q.toFixed(1)}°, ` +
    `zenith-up angle ${s.solar.angle.toFixed(1)}° (x ${s.solar.x.toFixed(3)}, y ${s.solar.y.toFixed(3)} Sun radii), Sun alt ${s.sun.alt.toFixed(2)}°`);
}
{
  // Copenhagen 2026-08-12 near sunset: Moon offset BELOW the Sun (covers the lower part; crescent on top)
  const lc = localCircumstances(solarNear('2026-08-12'), ...CPH), s = skyState(lc.max.jdUT, ...CPH);
  ok('Copenhagen 2026 Moon below the Sun (zenith-up y < 0)', s.solar.y < -0.2, `y ${s.solar.y}`);
  ok('Copenhagen 2026 Sun low in the WNW', s.sun.alt > 4 && s.sun.alt < 7 && s.sun.az > 280 && s.sun.az < 295);
  // Albuquerque annular: Moon inside the Sun
  const la = localCircumstances(solarNear('2023-10-14'), ...ABQ), sa = skyState(la.max.jdUT, ...ABQ);
  ok('Albuquerque annular ring (Moon inside)', sa.solar.sep < sa.sun.sd - sa.moon.sd);
}
{
  const d = solarDiscs(1, 1.05, 0.02), a = solarDiscs(1, 0.95, 0.02), p = solarDiscs(1, 1, 1.2), z = solarDiscs(1, 1, 2.5);
  ok('solarDiscs kinds', d.kind === 'total' && a.kind === 'annular' && p.kind === 'partial' && z.kind === 'none');
  check('solarDiscs partial magnitude', p.magnitude, 0.4, 1e-12);
  check('solarDiscs annular obscuration', a.obscuration, 0.9025, 1e-12);
}

// ------------------------------------------------------------ 2. parallactic angle / zenith-up convention
console.log('--- parallactic angle (zenith-up) vs alt/az tangent plane, 2000 random cases');
{
  let worst = 0, r = 12345;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 2000; i++) {
    const lat = -80 + 160 * rnd(), dec = -80 + 160 * rnd(), ha = -180 + 360 * rnd();
    // alt/az of the object and of the celestial north pole
    const H = ha * Math.PI / 180, d = dec * Math.PI / 180, p = lat * Math.PI / 180;
    const alt = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H)) * 180 / Math.PI;
    const az = (Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.sin(p) * Math.cos(H)) * 180 / Math.PI + 360) % 360;
    if (alt > 88) continue;
    // a point 0.5° north of the object (PA 0): its zenith-up angle must be −q
    const d2 = (dec + 0.5) * Math.PI / 180;
    const alt2 = Math.asin(Math.sin(p) * Math.sin(d2) + Math.cos(p) * Math.cos(d2) * Math.cos(H)) * 180 / Math.PI;
    const az2 = (Math.atan2(-Math.cos(d2) * Math.sin(H), Math.sin(d2) * Math.cos(p) - Math.cos(d2) * Math.sin(p) * Math.cos(H)) * 180 / Math.PI + 360) % 360;
    if (dec + 0.5 > 89.9) continue;
    const z = zenithUpOffset(alt, az, alt2, az2);
    worst = Math.max(worst, angDiff(z.angle, -parallacticAngle(ha, dec, lat)));
  }
  check('angle of celestial north = −q (worst, deg)', worst, 0, 0.01);
  console.log(`  worst ${worst.toExponential(2)}°`);
  ok('q < 0 east of the meridian (N hemisphere)', parallacticAngle(-30, 10, 50) < 0);
}

// ------------------------------------------------------------ 3. Moon phase
console.log('--- Moon phase');
{
  const p = moonPhase(2448724.5);   // Meeus example 48.a: 1992 April 12, 0h TD
  check('Meeus 48.a illuminated fraction', p.illuminated, 0.6786, 0.0002);
  check('Meeus 48.a bright limb χ (deg)', p.brightLimbAngle, 285.0, 0.1);
  // the same instant from Earth's centre-ish (observer at the sub-lunar point → topocentric ≈ geocentric direction)
  const jdUT = 2448724.5 - T.deltaT(2448724.5) / 86400;
  const s = skyState(jdUT, 0, 0);
  check('topocentric bright limb PA ≈ geocentric χ (deg)', angDiff(s.phase.brightLimbPA, p.brightLimbAngle), 0, 1.0);
  check('topocentric illuminated ≈ geocentric', s.phase.illuminated, p.illuminated, 0.01);
  check('brightLimbAngle = brightLimbPA − q', angDiff(s.phase.brightLimbAngle, s.phase.brightLimbPA - s.moon.q), 0, 1e-9);
  const cases = [['2025-03-14T06:55Z', 'Full Moon', 1], ['2025-03-06T16:32Z', 'First quarter', 0.5], ['2025-03-22T11:30Z', 'Last quarter', 0.5],
    ['2025-03-29T10:58Z', 'New Moon', 0], ['2025-03-02T18:00Z', 'Waxing crescent', 0.1], ['2025-03-10T12:00Z', 'Waxing gibbous', 0.85],
    ['2025-03-18T12:00Z', 'Waning gibbous', 0.85], ['2025-03-26T12:00Z', 'Waning crescent', 0.15]];
  for (const [t, name, k] of cases) {
    const st = skyState(iso(t), ...CPH);
    ok(`${t} → ${name}`, st.phase.name === name, st.phase.name);
    check(`${t} illuminated ≈ ${k}`, st.phase.illuminated, k, k === 0.5 || k === 1 || k === 0 ? 0.02 : 0.08);
  }
  // waxing crescent in the evening at Copenhagen: bright limb towards the set Sun → lower right in a zenith-up view
  const ev = skyState(iso('2025-03-02T18:00Z'), ...CPH);
  const th = ev.phase.brightLimbAngle * Math.PI / 180, dx = -Math.sin(th), dy = -Math.cos(th);   // canvas (y down)
  ok('evening crescent lit towards lower right', dx > 0.3 && dy > 0, `dx ${dx.toFixed(2)} dy ${dy.toFixed(2)}`);
  if (A) {
    let worst = 0, worstK = 0;
    for (let i = 0; i < 40; i++) {
      const jd = iso('2024-01-01') + i * 9.37;
      const st = skyState(jd, ...CPH), obs = new A.Observer(CPH[0], CPH[1], 0), d = A.MakeTime(jd - 2451545.0);
      const es = A.Equator('Sun', d, obs, true, true), em = A.Equator('Moon', d, obs, true, true);
      worst = Math.max(worst, angDiff(st.phase.brightLimbPA, positionAngle(em.ra * 15, em.dec, es.ra * 15, es.dec)));
      worstK = Math.max(worstK, Math.abs(st.phase.illuminated - A.Illumination('Moon', d).phase_fraction));
    }
    check('bright limb PA vs astronomy-engine topocentric (worst deg, 40 dates)', worst, 0, 0.05);
    check('illuminated vs AE geocentric Illumination (worst, topocentric differs ≤ ~0.01)', worstK, 0, 0.012);
    console.log(`  vs AE: bright limb ≤ ${worst.toFixed(4)}°, illuminated ≤ ${worstK.toFixed(4)}`);
  }
  ok('moonPhaseName', moonPhaseName(3) === 'New Moon' && moonPhaseName(185) === 'Full Moon' && moonPhaseName(300) === 'Waning crescent');
  const axis = skyState(iso('2025-03-14T06:58Z'), ...MEX).moonAxis.pa;
  ok('Moon axis PA within ±25° of north', Math.abs(T.norm180(axis)) < 25, axis);
}

// ------------------------------------------------------------ 4. helpers
console.log('--- helpers');
{
  const lm = localMeanTime(iso('2024-04-08T18:42Z'), -96.80);
  ok('local mean time Dallas', lm.text === '12:15' && lm.dayOffset === 0, lm.text);
  const ls = localMeanTime(iso('2024-04-08T18:42Z'), 151.21);
  ok('local mean time Sydney next day', ls.text === '04:47' && ls.dayOffset === 1, `${ls.text} ${ls.dayOffset}`);
  const cities = JSON.parse(readFileSync(new URL('../assets/cities.json', import.meta.url)));
  ok('placeName Dallas', placeName(32.78, -96.80, cities).name === 'Dallas');
  ok('placeName Copenhagen', placeName(55.70, 12.60, cities).name === 'Copenhagen');
  ok('placeName mid-Atlantic → lat/lon', placeName(30, -40, cities).name === '30.00°N 40.00°W');
  ok('placeName 60 km away → lat/lon', placeName(32.78 + 0.55, -96.80, cities).name !== 'Dallas');
  ok('placeName across ±180°', placeName(-36.85, 174.76 - 360, cities).name === 'Auckland', placeName(-36.85, 174.76 - 360, cities).name);
  const day = skyColors(40, 0), tot = skyColors(40, 1), night = skyColors(-30, 0), nightEcl = skyColors(-30, 1);
  ok('sky darkens with obscuration', tot.top[2] < day.top[2] * 0.4);
  ok('night sky unaffected by obscuration', Math.abs(night.top[2] - nightEcl.top[2]) < 1e-9);
  let t = performance.now();
  for (let i = 0; i < 500; i++) skyState(2460000 + i * 0.37, 40, -100);
  const ms = (performance.now() - t) / 500;
  ok('skyState < 0.5 ms', ms < 0.5, ms);
  t = performance.now();
  for (let i = 0; i < 500; i++) placeName(-60 + (i % 120), -170 + (i % 340), cities);
  const pm = (performance.now() - t) / 500;
  ok('placeName < 0.2 ms', pm < 0.2, pm);
  console.log(`  skyState ${(ms * 1000).toFixed(0)} µs, placeName ${(pm * 1000).toFixed(0)} µs`);
}

console.log(`\n${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
