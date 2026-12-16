// node tests/ui.test.mjs — pure interface helpers (js/ui-util.js): date input parsing, titles, formatting,
// URL dates, ΔT note, default views, eclipse timelines.
import {
  parseDateInput, longDate, shortDate, hms, hm, eclipseKindLabel, eclipseTitle, fmtDur, fmtSeconds, fmtLatLon,
  isoDate, isoDateTime, angDist, nearestCity, deltaTNote, kindColor, fitDistance, lunarViewCenter, eclipseTimeline,
  MIN_JD, MAX_JD,
} from '../js/ui-util.js';
import { jdFromCalendar, jdFromIsoString } from '../js/astro/time.js';
import { nextEclipse, findEclipses } from '../js/astro/eclipse-search.js';
import { solarModel } from '../js/astro/solar.js';
import { lunarCircumstances } from '../js/astro/lunar.js';
import { readFileSync } from 'node:fs';

let n = 0, fails = 0;
function check(name, cond, info = '') {
  n++;
  if (!cond) { fails++; console.log('FAIL', name, info); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ parseDateInput
const P = (s) => { const r = parseDateInput(s); return r && !r.error ? [r.year, r.month, r.day] : r; };
const cases = [
  ['585 BC', [-584, 1, 1]], ['585 bc', [-584, 1, 1]], ['585 B.C.', [-584, 1, 1]], ['585 BCE', [-584, 1, 1]],
  ['-584', [-584, 1, 1]], ['−584'.replace('−', '-'), [-584, 1, 1]], ['AD 790', [790, 1, 1]], ['790 AD', [790, 1, 1]],
  ['790 CE', [790, 1, 1]], ['790', [790, 1, 1]], ['2024-04-08', [2024, 4, 8]], ['2024-4-8', [2024, 4, 8]],
  ['-0584-05-28', [-584, 5, 28]], ['2024-04', [2024, 4, 1]], ['2024 Apr 8', [2024, 4, 8]], ['8 April 2024', [2024, 4, 8]],
  ['April 8 2024', [2024, 4, 8]], ['April 8, 2024', [2024, 4, 8]], ['585 BC May 28', [-584, 5, 28]], ['May 28 585 BC', [-584, 5, 28]],
  ['1 BC', [0, 1, 1]], ['0', [0, 1, 1]], ['2000 BC', [-1999, 1, 1]], ['AD 3000', [3000, 1, 1]], ['3000', [3000, 1, 1]],
  ['AD 797-08-26', [797, 8, 26]], ['  2024-04-08T18:00Z ', [2024, 4, 8]], ['Aug 797', [797, 8, 1]], ['sept 1999', [1999, 9, 1]],
];
for (const [s, want] of cases) check(`parseDateInput(${JSON.stringify(s)})`, eq(P(s), want), JSON.stringify(P(s)));
check('empty → null', parseDateInput('') === null && parseDateInput('   ') === null && parseDateInput(null) === null);
for (const bad of ['foo', '2001 BC', '3001', '-2000', '2024-13-01', '2024-02-40', '0 BC', '1 2 3', 'Smarch 5 2024', '12 5']) {
  const r = parseDateInput(bad);
  check(`parseDateInput(${JSON.stringify(bad)}) → error`, r && typeof r.error === 'string', JSON.stringify(r));
}
check('label 585 BC', parseDateInput('585 BC').label === '585 BC', parseDateInput('585 BC').label);
check('label AD 790', parseDateInput('790').label === 'AD 790', parseDateInput('790').label);
check('label 2024 April 8', parseDateInput('2024-04-08').label === '2024 April 8', parseDateInput('2024-04-08').label);

// ------------------------------------------------------------------ dates / titles
const tot = nextEclipse(jdFromCalendar(2024, 4, 1), { lunar: false });
check('2024-04-08 found', tot && tot.kind === 'total');
check('eclipseTitle modern', eclipseTitle(tot) === 'Total solar eclipse — 2024 April 8', eclipseTitle(tot));
const thales = nextEclipse(jdFromCalendar(-584, 1, 1), { lunar: false });
check('eclipseTitle Thales', eclipseTitle(thales) === 'Total solar eclipse — 585 BC May 28 (Julian)', eclipseTitle(thales));
const maya = nextEclipse(jdFromCalendar(797, 8, 20), { lunar: false });
check('eclipseTitle AD 797', eclipseTitle(maya) === 'Total solar eclipse — AD 797 August 26 (Julian)', eclipseTitle(maya));
const lun = nextEclipse(jdFromCalendar(2025, 3, 1), { solar: false });
check('eclipseTitle lunar', eclipseTitle(lun) === 'Total lunar eclipse — 2025 March 14', eclipseTitle(lun));
const nc = nextEclipse(jdFromCalendar(2014, 4, 20), { lunar: false });
check('non-central label', eclipseKindLabel(nc) === 'Annular solar eclipse (non-central)', eclipseKindLabel(nc));
check('longDate Gregorian switch', longDate(jdFromCalendar(1582, 10, 15)) === '1582 October 15' && longDate(jdFromCalendar(1582, 10, 4)) === 'AD 1582 October 4 (Julian)',
  longDate(jdFromCalendar(1582, 10, 4)));
check('shortDate', shortDate(tot.jdUT_max) === '2024 Apr 8', shortDate(tot.jdUT_max));
check('hms modern', hms(tot.jdUT_max) === '18:17:20', hms(tot.jdUT_max));
check('hms Julian has no calendar note', /^\d\d:\d\d:\d\d$/.test(hms(thales.jdUT_max)) && /^\d\d:\d\d$/.test(hm(maya.jdUT_max)), hms(thales.jdUT_max));

// ------------------------------------------------------------------ formatting
check('fmtDur', fmtDur(268) === '4m 28s' && fmtDur(48.4) === '48s' && fmtDur(3900) === '1h 05m' && fmtDur(119.6) === '2m 00s' && fmtDur(-1) === '—',
  [fmtDur(268), fmtDur(48.4), fmtDur(3900), fmtDur(119.6)].join('|'));
check('fmtSeconds', fmtSeconds(69.2) === '69 s' && fmtSeconds(2957) === '49 min 17 s' && fmtSeconds(18380) === '5 h 06 min' && fmtSeconds(5.4) === '5.4 s',
  [fmtSeconds(69.2), fmtSeconds(2957), fmtSeconds(18380)].join('|'));
check('fmtLatLon', fmtLatLon(25.29, -104.15, 1) === '25.3°N 104.2°W' && fmtLatLon(-33.87, 151.21) === '33.87°S 151.21°E', fmtLatLon(25.29, -104.15, 1));

// ------------------------------------------------------------------ URL dates round trip
for (const e of [tot, thales, maya, lun]) {
  const d = isoDate(e.jdUT_max), j = jdFromIsoString(d);
  check(`isoDate round trip ${d}`, j !== null && e.jdUT_max - j >= 0 && e.jdUT_max - j < 1);
  const dt = isoDateTime(e.jdUT_max), j2 = jdFromIsoString(dt);
  check(`isoDateTime round trip ${dt}`, j2 !== null && Math.abs(j2 - e.jdUT_max) * 86400 <= 0.51, (j2 - e.jdUT_max) * 86400);
}
check('isoDate BC format', isoDate(thales.jdUT_max) === '-0584-05-28', isoDate(thales.jdUT_max));
check('isoDateTime rounding at 59.6 s', isoDateTime(jdFromCalendar(2024, 4, 8, 18, 59, 59.6)) === '2024-04-08T19:00:00Z',
  isoDateTime(jdFromCalendar(2024, 4, 8, 18, 59, 59.6)));
check('range constants', MIN_JD === jdFromCalendar(-1999, 1, 1) && MAX_JD === jdFromCalendar(3001, 1, 1));

// ------------------------------------------------------------------ geometry helpers
check('angDist pole-equator', Math.abs(angDist(90, 0, 0, 123) - 90) < 1e-9);
check('angDist across 180°', Math.abs(angDist(0, 179.5, 0, -179.5) - 1) < 1e-9);
const cities = JSON.parse(readFileSync(new URL('../assets/cities.json', import.meta.url)));
const nd = nearestCity(32.8, -96.8, cities);
check('nearestCity Dallas', nd && nd.city.name === 'Dallas' && nd.km < 5, nd && nd.city.name);
check('nearestCity mid-Pacific → null', nearestCity(-30, -140, cities) === null);
check('nearestCity greatest eclipse 2024 → Torreón', nearestCity(tot.lat, tot.lon, cities, 400)?.city.name === 'Torreón');
check('fitDistance grows with narrow aspect', fitDistance(35, 390 / 844) > fitDistance(35, 1440 / 900) && fitDistance(35, 1.6) > 1.4 && fitDistance(35, 1.6) < 3);

// ------------------------------------------------------------------ ΔT note
check('ΔT note modern → null', deltaTNote(tot) === null);
const nm = deltaTNote(maya);
check('ΔT note AD 797: warn, σ ≈ 80 s, ≈ 0.33°', nm && nm.warn && Math.abs(nm.sigma - 80) < 15 && Math.abs(nm.lonDeg - nm.sigma / 240) < 1e-12, JSON.stringify(nm));
const nt = deltaTNote(thales);
check('ΔT note 585 BC: ±1.9°', nt && nt.warn && Math.abs(nt.lonDeg - 1.9) < 0.2, nt && nt.lonDeg);
const n1900 = deltaTNote(nextEclipse(jdFromCalendar(1640, 1, 1), { lunar: false }));
check('ΔT note 1640: shown, no warning', n1900 && !n1900.warn, JSON.stringify(n1900));
check('kindColor distinct', new Set(['total', 'annular', 'hybrid', 'partial'].map((k) => kindColor('solar', k))).size === 4 &&
  kindColor('lunar', 'total') !== kindColor('lunar', 'penumbral'));

// ------------------------------------------------------------------ lunar default view
const lc = lunarViewCenter(lun, cities);
check('lunar view is not the sub-lunar point', angDist(lc.lat, lc.lon, lun.lat, lun.lon) > 5, JSON.stringify(lc));
check('lunar view sees the sub-lunar point (< 75°)', angDist(lc.lat, lc.lon, lun.lat, lun.lon) < 75);
check('lunar view: selected visible place wins', eq(lunarViewCenter(lun, cities, { lat: 19.4, lon: -99.1, visible: true }), { lat: 19.4, lon: -99.1 }));
for (const e of findEclipses(jdFromCalendar(2020, 1, 1), jdFromCalendar(2030, 1, 1), { solar: false })) {
  const v = lunarViewCenter(e, cities);
  check(`lunar view ${isoDate(e.jdUT_max)} finite and within 75° of the sub-lunar point`, Number.isFinite(v.lat) && Number.isFinite(v.lon) && angDist(v.lat, v.lon, e.lat, e.lon) < 75);
}
check('lunar view without cities', Number.isFinite(lunarViewCenter(lun, null).lat));

// ------------------------------------------------------------------ timelines
const tl = eclipseTimeline(tot, solarModel(tot));
const keys = tl.marks.map((m) => m.key).join(',');
check('solar timeline marks', keys === 'P1,U1,max,U4,P4', keys);
check('solar timeline spans P1..P4 with margin', tl.start < tl.marks[0].jd && tl.end > tl.marks.at(-1).jd && tl.end - tl.start < 0.5);
check('solar timeline max = greatest eclipse', tl.marks.find((m) => m.key === 'max').jd === tot.jdUT_max);
check('solar timeline P1–P4 ≈ 5 h', Math.abs((tl.marks.at(-1).jd - tl.marks[0].jd) * 24 - 5.2) < 0.6, (tl.marks.at(-1).jd - tl.marks[0].jd) * 24);
check('solar timeline phases', tl.phases.map((p) => p.cls).join() === 'partial,total');
const par = nextEclipse(jdFromCalendar(2025, 3, 20), { lunar: false });
const tlp = eclipseTimeline(par, solarModel(par));
check('partial solar timeline: no U marks, one phase', tlp.marks.map((m) => m.key).join() === 'P1,max,P4' && tlp.phases.length === 1);
const L = lunarCircumstances(lun);
const tll = eclipseTimeline(lun, L);
check('lunar timeline marks', tll.marks.map((m) => m.key).join() === 'P1,U1,U2,max,U3,U4,P4', tll.marks.map((m) => m.key).join());
check('lunar timeline sorted', tll.marks.every((m, i, a) => i === 0 || m.jd > a[i - 1].jd));
check('lunar timeline phases', tll.phases.map((p) => p.cls).join() === 'penumbral,umbral,lunartotal');
check('lunar timeline margin ≥ 15 min', (tll.marks[0].jd - tll.start) * 1440 >= 15 - 1e-6);
const pen = nextEclipse(jdFromCalendar(2024, 3, 1), { solar: false });
const tlpen = eclipseTimeline(pen, lunarCircumstances(pen));
check('penumbral lunar timeline', pen.kind === 'penumbral' && tlpen.marks.map((m) => m.key).join() === 'P1,max,P4' && tlpen.phases.length === 1);
check('timeline null without eclipse', eclipseTimeline(null, null) === null);

console.log(`${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
