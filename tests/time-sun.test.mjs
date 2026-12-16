// node tests/time-sun.test.mjs — checks js/astro/time.js and js/astro/sun.js
import { jdFromCalendar, calendarFromJd, jdFromIsoString, jdFromDate, gmst, formatJd } from '../js/astro/time.js';
import { sunEquatorial, subsolarPoint } from '../js/astro/sun.js';

let fails = 0, n = 0;
function check(name, got, want, tol) {
  n++;
  const ok = Math.abs(got - want) <= tol;
  if (!ok) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want} ±${tol}`); }
}

// Meeus ch. 7 examples / standard epochs
check('1957-10-04.81', jdFromCalendar(1957, 10, 4.81), 2436116.31, 1e-6);
check('333-01-27.5 (Julian)', jdFromCalendar(333, 1, 27.5), 1842713.0, 1e-6);
check('2000-01-01.5', jdFromCalendar(2000, 1, 1.5), 2451545.0, 1e-9);
check('1582-10-15 (first Gregorian)', jdFromCalendar(1582, 10, 15), 2299160.5, 1e-9);
check('1582-10-04 (last Julian)', jdFromCalendar(1582, 10, 4), 2299159.5, 1e-9);
check('-1000-07-12.5', jdFromCalendar(-1000, 7, 12.5), 1356001.0, 1e-9);
check('-1001-08-17.9', jdFromCalendar(-1001, 8, 17.9), 1355671.4, 1e-6);
check('-4712-01-01.5', jdFromCalendar(-4712, 1, 1.5), 0, 1e-9);
check('1600-01-01 (Gregorian)', jdFromCalendar(1600, 1, 1), 2305447.5, 1e-9);
check('forced gregorian 1582-10-04', jdFromCalendar(1582, 10, 4, 0, 0, 0, 'gregorian'), 2299149.5, 1e-9);
check('ISO with time', jdFromIsoString('2024-04-08T18:18Z'), jdFromDate(new Date('2024-04-08T18:18Z')), 1e-8);
check('ISO negative year', jdFromIsoString('-1000-07-12T12:00'), 1356001.0, 1e-9);

// round trips across the calendar switch and BC dates
for (const [y, m, d, h] of [[2024, 4, 8, 18.3], [1582, 10, 4, 23], [1582, 10, 15, 0], [-1999, 3, 1, 6], [0, 2, 29, 12], [-584, 5, 28, 13.5]]) {
  const jd = jdFromCalendar(y, m, d, h);
  const c = calendarFromJd(jd);
  check(`roundtrip ${y}-${m}-${d} year`, c.year, y, 0);
  check(`roundtrip ${y}-${m}-${d} month`, c.month, m, 0);
  check(`roundtrip ${y}-${m}-${d} day`, c.day, d, 0);
  check(`roundtrip ${y}-${m}-${d} hour`, c.hour + c.minute / 60 + c.second / 3600, h, 1e-6);
}
if (formatJd(jdFromCalendar(-584, 5, 28, 13, 30)) !== '-0584-05-28 13:30:00') { fails++; console.log('FAIL formatJd', formatJd(jdFromCalendar(-584, 5, 28, 13, 30))); }

// GMST, Meeus ex. 12.a: 1987-04-10 0h UT -> 13h10m46.3668s
check('GMST 1987-04-10', gmst(2446895.5), (13 + 10 / 60 + 46.3668 / 3600) * 15, 1e-5);

// Sun, Meeus ex. 25.b (VSOP87): 1992-10-13 0h TD: Meeus prints α = 198.378178°, δ = −7.783871°, R = 0.99760775 AU
// (his short VSOP87 + FK5 correction + IAU 1980 nutation). Since task 5 the Sun is VSOP87B (~620 terms) + IAU 2000B
// nutation + Vondrák precession: angles agree to 0.5″; R is checked against JPL DE406 (0.99760851 AU), Meeus'
// truncated series is 0.8e-6 AU off.
const s = sunEquatorial(2448908.5);
check('Sun RA 1992-10-13', s.ra, 198.378178, 0.5 / 3600);
check('Sun Dec 1992-10-13', s.dec, -7.783871, 0.5 / 3600);
check('Sun r 1992-10-13 (DE406)', s.r, 0.99760851, 2e-7);

// Subsolar point vs astronomy-engine 2.1 (ΔT from astronomy-engine), tolerance 0.01°
const ref = [
  ['2024-03-20T12:00Z', 74.0, 0.1488, 1.8326],
  ['2024-06-21T12:00Z', 74.1, 23.4380, 0.4864],
  ['2024-12-21T12:00Z', 74.4, -23.4393, -0.4207],
  ['2024-04-08T18:18Z', 74.0, 7.5939, -94.0893],
  ['2000-01-01T12:00Z', 63.8, -23.0332, 0.8275],
  ['1900-07-01T00:00Z', -2.1, 23.1655, -179.1391],
];
for (const [t, dT, lat, lon] of ref) {
  const p = subsolarPoint(jdFromDate(new Date(t)), dT);
  check(`subsolar lat ${t}`, p.lat, lat, 0.01);
  check(`subsolar lon ${t}`, p.lon, lon, 0.01);
}

console.log(`${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
