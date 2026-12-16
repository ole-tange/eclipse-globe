// time.js — calendar <-> Julian Day, sidereal time. Pure ES module, no DOM.
//
// Conventions
// - Julian Day (JD) is a plain Number (days). Which time scale it is in (UT or TT) is up to the
//   caller; function names say what they expect (jdUT / jdTT). ΔT = TT − UT (seconds) from deltaT().
// - Years use astronomical numbering: year 0 = 1 BC, year -1 = 2 BC, ...
// - Calendar 'auto' = Gregorian on/after 1582-10-15, Julian before (dates 1582-10-05..14 do not exist
//   in 'auto'; they are interpreted as Julian). 'gregorian' / 'julian' force the proleptic calendar.

export const J2000 = 2451545.0;          // 2000-01-01 12:00 TT
export const UNIX_EPOCH_JD = 2440587.5;  // 1970-01-01 00:00 UT
export const GREGORIAN_START_JD = 2299160.5; // 1582-10-15 00:00 (first Gregorian day)

const DEG = Math.PI / 180;

/** Normalise an angle in degrees to [0, 360). */
export function norm360(x) { x %= 360; return x < 0 ? x + 360 : x; }
/** Normalise an angle in degrees to [-180, 180). */
export function norm180(x) { x = norm360(x + 180); return x - 180; }

function isGregorianDate(year, month, day) {
  if (year !== 1582) return year > 1582;
  if (month !== 10) return month > 10;
  return day >= 15;
}

/**
 * Julian Day from a calendar date (Meeus, Astronomical Algorithms ch. 7, valid for any year
 * incl. negative ones thanks to Math.floor).
 * @param {number} year   astronomical year (0 = 1 BC)
 * @param {number} month  1..12
 * @param {number} day    1..31, may be fractional
 * @param {number} [hour=0] [minute=0] [second=0]
 * @param {'auto'|'gregorian'|'julian'} [calendar='auto']
 * @returns {number} JD (same time scale as the input clock time)
 */
export function jdFromCalendar(year, month, day, hour = 0, minute = 0, second = 0, calendar = 'auto') {
  const greg = calendar === 'gregorian' || (calendar === 'auto' && isGregorianDate(year, month, Math.floor(day)));
  let y = year, m = month;
  if (m <= 2) { y -= 1; m += 12; }
  let b = 0;
  if (greg) { const a = Math.floor(y / 100); b = 2 - a + Math.floor(a / 4); }
  const dayFrac = day + (hour + (minute + second / 60) / 60) / 24;
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + dayFrac + b - 1524.5;
}

/**
 * Calendar date from a Julian Day (Meeus ch. 7). Valid for JD >= 0 (-4712-01-01 12h).
 * @param {number} jd
 * @param {'auto'|'gregorian'|'julian'} [calendar='auto']  'auto': Gregorian from JD 2299160.5 on.
 * @returns {{year:number, month:number, day:number, hour:number, minute:number, second:number,
 *            calendar:'gregorian'|'julian', dayFraction:number}}  second may be fractional
 */
export function calendarFromJd(jd, calendar = 'auto') {
  const j = jd + 0.5;
  let z = Math.floor(j);
  let f = j - z;
  const greg = calendar === 'gregorian' || (calendar === 'auto' && jd >= GREGORIAN_START_JD);
  let a = z;
  if (greg) { const alpha = Math.floor((z - 1867216.25) / 36524.25); a = z + 1 + alpha - Math.floor(alpha / 4); }
  const b = a + 1524;
  const c = Math.floor((b - 122.1) / 365.25);
  const d = Math.floor(365.25 * c);
  const e = Math.floor((b - d) / 30.6001);
  let day = b - d - Math.floor(30.6001 * e);
  const month = e < 14 ? e - 1 : e - 13;
  const year = month > 2 ? c - 4716 : c - 4715;
  // clock time, rounded to the millisecond to avoid 59.99999 s
  let ms = Math.round(f * 86400000);
  if (ms >= 86400000) { // rounding pushed us to the next day: recompute from the rounded JD
    return calendarFromJd(Math.floor(j) + 1 - 0.5, calendar);
  }
  const hour = Math.floor(ms / 3600000); ms -= hour * 3600000;
  const minute = Math.floor(ms / 60000); ms -= minute * 60000;
  const second = ms / 1000;
  return { year, month, day, hour, minute, second, calendar: greg ? 'gregorian' : 'julian', dayFraction: f };
}

/** JD (UT) from a JS Date or epoch milliseconds. */
export function jdFromDate(date) {
  const ms = typeof date === 'number' ? date : date.getTime();
  return ms / 86400000 + UNIX_EPOCH_JD;
}

/** JS Date from JD (UT). Note: JS Date is proleptic Gregorian and limited to ±273,790 years. */
export function dateFromJd(jd) { return new Date(Math.round((jd - UNIX_EPOCH_JD) * 86400000)); }

/**
 * Parse an ISO-like string into JD (UT). Accepts astronomical years with sign and 1–6 digits:
 *   "2024-04-08T18:18Z", "2024-04-08 18:18:30", "2024-04-08", "-0584-05-28T13:00", "+1200-1-1T0:00"
 * The 'Z' is optional (UT always assumed). Calendar per `calendar` (default 'auto').
 * @returns {number|null} JD or null if the string does not parse.
 */
export function jdFromIsoString(s, calendar = 'auto') {
  const m = /^\s*([+-]?\d{1,6})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2})(?::(\d{1,2})(?::(\d{1,2}(?:\.\d*)?))?)?)?\s*(?:Z|UTC?)?\s*$/i.exec(s);
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', se = '0'] = m;
  const month = +mo, day = +d;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return jdFromCalendar(+y, month, day, +h, +mi, +se, calendar);
}

/** Format JD as "YYYY-MM-DD HH:MM:SS" (astronomical year, signed if <= 0 or > 9999). */
export function formatJd(jd, { calendar = 'auto', seconds = true } = {}) {
  const c = calendarFromJd(jd, calendar);
  const p2 = (n) => String(n).padStart(2, '0');
  const ys = (c.year < 0 ? '-' : '') + String(Math.abs(c.year)).padStart(4, '0');
  const s = Math.floor(c.second);
  return `${ys}-${p2(c.month)}-${p2(c.day)} ${p2(c.hour)}:${p2(c.minute)}${seconds ? ':' + p2(s) : ''}`;
}

/** Julian centuries since J2000.0 for a JD (in whichever time scale the JD is). */
export function julianCenturies(jd) { return (jd - J2000) / 36525; }

/**
 * Greenwich Mean Sidereal Time in degrees [0,360) (Meeus eq. 12.4, IAU 1982).
 * @param {number} jdUT  JD in UT (UT1)
 */
export function gmst(jdUT) {
  const T = julianCenturies(jdUT);
  return norm360(280.46061837 + 360.98564736629 * (jdUT - J2000) + T * T * (0.000387933 - T / 38710000));
}

// IAU 2000B luni-solar nutation (77 terms, McCarthy & Luzum 2003), coefficients as in ERFA eraNut00b
// (BSD-3, (c) NumFOCUS / derived from IAU SOFA). Unlike eraNut00b the Delaunay arguments use the full
// IERS 2003 polynomials, so the series stays sensible far from J2000. Units: 0.1 microarcsecond.
// Columns: l, l', F, D, Om multipliers; psi sin, psi t*sin, psi cos; eps cos, eps t*cos, eps sin.
const NUT_TERMS = [
  0,0,0,0,1,-172064161,-174666,33386,92052331,9086,15377, 0,0,2,-2,2,-13170906,-1675,-13696,5730336,-3015,-4587,
  0,0,2,0,2,-2276413,-234,2796,978459,-485,1374, 0,0,0,0,2,2074554,207,-698,-897492,470,-291,
  0,1,0,0,0,1475877,-3633,11817,73871,-184,-1924, 0,1,2,-2,2,-516821,1226,-524,224386,-677,-174,
  1,0,0,0,0,711159,73,-872,-6750,0,358, 0,0,2,0,1,-387298,-367,380,200728,18,318,
  1,0,2,0,2,-301461,-36,816,129025,-63,367, 0,-1,2,-2,2,215829,-494,111,-95929,299,132,
  0,0,2,-2,1,128227,137,181,-68982,-9,39, -1,0,2,0,2,123457,11,19,-53311,32,-4,
  -1,0,0,2,0,156994,10,-168,-1235,0,82, 1,0,0,0,1,63110,63,27,-33228,0,-9,
  -1,0,0,0,1,-57976,-63,-189,31429,0,-75, -1,0,2,2,2,-59641,-11,149,25543,-11,66,
  1,0,2,0,1,-51613,-42,129,26366,0,78, -2,0,2,0,1,45893,50,31,-24236,-10,20,
  0,0,0,2,0,63384,11,-150,-1220,0,29, 0,0,2,2,2,-38571,-1,158,16452,-11,68,
  0,-2,2,-2,2,32481,0,0,-13870,0,0, -2,0,0,2,0,-47722,0,-18,477,0,-25,
  2,0,2,0,2,-31046,-1,131,13238,-11,59, 1,0,2,-2,2,28593,0,-1,-12338,10,-3,
  -1,0,2,0,1,20441,21,10,-10758,0,-3, 2,0,0,0,0,29243,0,-74,-609,0,13,
  0,0,2,0,0,25887,0,-66,-550,0,11, 0,1,0,0,1,-14053,-25,79,8551,-2,-45,
  -1,0,0,2,1,15164,10,11,-8001,0,-1, 0,2,2,-2,2,-15794,72,-16,6850,-42,-5,
  0,0,-2,2,0,21783,0,13,-167,0,13, 1,0,0,-2,1,-12873,-10,-37,6953,0,-14,
  0,-1,0,0,1,-12654,11,63,6415,0,26, -1,0,2,2,1,-10204,0,25,5222,0,15,
  0,2,0,0,0,16707,-85,-10,168,-1,10, 1,0,2,2,2,-7691,0,44,3268,0,19,
  -2,0,2,0,0,-11024,0,-14,104,0,2, 0,1,2,0,2,7566,-21,-11,-3250,0,-5,
  0,0,2,2,1,-6637,-11,25,3353,0,14, 0,-1,2,0,2,-7141,21,8,3070,0,4,
  0,0,0,2,1,-6302,-11,2,3272,0,4, 1,0,2,-2,1,5800,10,2,-3045,0,-1,
  2,0,2,-2,2,6443,0,-7,-2768,0,-4, -2,0,0,2,1,-5774,-11,-15,3041,0,-5,
  2,0,2,0,1,-5350,0,21,2695,0,12, 0,-1,2,-2,1,-4752,-11,-3,2719,0,-3,
  0,0,0,-2,1,-4940,-11,-21,2720,0,-9, -1,-1,0,2,0,7350,0,-8,-51,0,4,
  2,0,0,-2,1,4065,0,6,-2206,0,1, 1,0,0,2,0,6579,0,-24,-199,0,2,
  0,1,2,-2,1,3579,0,5,-1900,0,1, 1,-1,0,0,0,4725,0,-6,-41,0,3,
  -2,0,2,0,2,-3075,0,-2,1313,0,-1, 3,0,2,0,2,-2904,0,15,1233,0,7,
  0,-1,0,2,0,4348,0,-10,-81,0,2, 1,-1,2,0,2,-2878,0,8,1232,0,4,
  0,0,0,1,0,-4230,0,5,-20,0,-2, -1,-1,2,2,2,-2819,0,7,1207,0,3,
  -1,0,2,0,0,-4056,0,5,40,0,-2, 0,-1,2,2,2,-2647,0,11,1129,0,5,
  -2,0,0,0,1,-2294,0,-10,1266,0,-4, 1,1,2,0,2,2481,0,-7,-1062,0,-3,
  2,0,0,0,1,2179,0,-2,-1129,0,-2, -1,1,0,1,0,3276,0,1,-9,0,0,
  1,1,0,0,0,-3389,0,5,35,0,-2, 1,0,2,0,0,3339,0,-13,-107,0,1,
  -1,0,2,-2,1,-1987,0,-6,1073,0,-2, 1,0,0,0,2,-1981,0,0,854,0,0,
  -1,0,0,1,0,4026,0,-353,-553,0,-139, 0,0,2,1,2,1660,0,-5,-710,0,-2,
  -1,0,2,4,2,-1521,0,9,647,0,4, -1,1,0,1,1,1314,0,0,-700,0,0,
  0,-2,2,-2,1,-1283,0,0,672,0,0, 1,0,2,2,1,-1331,0,8,663,0,4,
  -2,0,2,2,2,1383,0,-2,-594,0,-2, -1,0,0,0,2,1405,0,4,-610,0,2,
  1,1,2,-2,2,1290,0,0,-556,0,0,
];
const ASEC = Math.PI / 648000;
const poly = (t, c) => c[0] + t * (c[1] + t * (c[2] + t * (c[3] + t * c[4])));

/**
 * Delaunay arguments (IERS Conventions 2003), radians: l, l', F, D, Ω.
 * @param {number} T  TT Julian centuries from J2000
 */
export function delaunayArgs(T) {
  return [
    poly(T, [485868.249036, 1717915923.2178, 31.8792, 0.051635, -0.00024470]) * ASEC,
    poly(T, [1287104.793048, 129596581.0481, -0.5532, 0.000136, -0.00001149]) * ASEC,
    poly(T, [335779.526232, 1739527262.8478, -12.7512, -0.001037, 0.00000417]) * ASEC,
    poly(T, [1072260.703692, 1602961601.2090, -6.3706, 0.006593, -0.00003169]) * ASEC,
    poly(T, [450160.398036, -6962890.5431, 7.4722, 0.007702, -0.00005939]) * ASEC,
  ];
}

let nutCacheT = NaN, nutCache = null;
/**
 * Nutation in longitude and obliquity: IAU 2000B luni-solar series (≈1 mas near J2000) + fixed planetary offsets.
 * @param {number} jdTT
 * @returns {{dpsi:number, deps:number}} degrees
 */
export function nutation(jdTT) {
  const T = julianCenturies(jdTT);
  if (T === nutCacheT) return nutCache;
  const [l, lp, F, D, Om] = delaunayArgs(T);
  let dp = 0, de = 0;
  for (let i = NUT_TERMS.length - 11; i >= 0; i -= 11) {
    const a = NUT_TERMS[i] * l + NUT_TERMS[i + 1] * lp + NUT_TERMS[i + 2] * F + NUT_TERMS[i + 3] * D + NUT_TERMS[i + 4] * Om;
    const s = Math.sin(a), c = Math.cos(a);
    dp += (NUT_TERMS[i + 5] + NUT_TERMS[i + 6] * T) * s + NUT_TERMS[i + 7] * c;
    de += (NUT_TERMS[i + 8] + NUT_TERMS[i + 9] * T) * c + NUT_TERMS[i + 10] * s;
  }
  // 0.1 µas -> degrees; plus the IAU 2000B fixed offsets in lieu of planetary terms (-0.135 mas, +0.388 mas)
  nutCacheT = T;
  nutCache = { dpsi: (dp * 1e-7 - 0.135e-3) / 3600, deps: (de * 1e-7 + 0.388e-3) / 3600 };
  return nutCache;
}

/** Mean obliquity of the ecliptic in degrees (IAU 2006, Hilton et al.; as ERFA eraObl06). */
export function meanObliquity(jdTT) {
  const T = julianCenturies(jdTT);
  return (84381.406 + T * (-46.836769 + T * (-0.0001831 + T * (0.00200340 + T * (-0.000000576 + T * -0.0000000434))))) / 3600;
}

/** True obliquity ε = ε_A + Δε (degrees). */
export function trueObliquity(jdTT) { return meanObliquity(jdTT) + nutation(jdTT).deps; }

/**
 * Greenwich Apparent Sidereal Time in degrees: GMST + Δψ·cos ε.
 * @param {number} jdUT
 * @param {number} [jdTT=jdUT]  for nutation (difference negligible here)
 */
export function gast(jdUT, jdTT = jdUT) {
  const { dpsi, deps } = nutation(jdTT);
  const eps = meanObliquity(jdTT) + deps;
  return norm360(gmst(jdUT) + dpsi * Math.cos(eps * DEG));
}

// ---------------------------------------------------------------------------------------------
// ΔT = TT − UT  (seconds)
// ---------------------------------------------------------------------------------------------
// Models
//  'espenak-meeus' : the raw polynomials of Espenak & Meeus (NASA Five Millennium Canon, 2006),
//                    which fit Morrison & Stephenson (2004) with lunar n-dot = −26″/cy².
//  'canon'         : what the Five Millennium Canon actually tabulates: the polynomials plus the
//                    n-dot correction c = −0.000012932·(y − 1955)² s (outside 1955–2005), which makes
//                    ΔT consistent with a Moon theory whose tidal acceleration is −25.858″/cy².
//                    Our Moon (ELP/MPP02, LLR fit) uses exactly −25.858″/cy², so this correction is right
//                    for us too. Checked: −584-05-28 → 18384 s, −1999-06-12 → 46438 s as in the Canon.
//  'default'       : 'canon' before 1955 and from 2050 on; observed values (IERS/USNO, yearly, linear
//                    interpolation) 1955.0–2026.0; a cubic bridge 2026→2050 that starts at the last
//                    observed value with the recent (slightly negative) slope and joins the canon curve
//                    with matching value and slope at 2050 (future ΔT is a guess: see deltaTUncertainty).
//                    (The canon's 2005–2050 extrapolation is ~5 s too large for 2017–2026, which would
//                    shift modern eclipse paths by ~2 km.)
// The decimal year used is year + fraction of the (calendar) year, as in the Canon's y = year + (month−0.5)/12.

/** ΔT from the raw Espenak & Meeus polynomials (s). @param {number} y decimal year (astronomical) */
export function deltaTEspenakMeeus(y) {
  let u, t;
  if (y < -500) { u = (y - 1820) / 100; return -20 + 32 * u * u; }
  if (y < 500) {
    u = y / 100;
    return 10583.6 + u * (-1014.41 + u * (33.78311 + u * (-5.952053 + u * (-0.1798452 + u * (0.022174192 + u * 0.0090316521)))));
  }
  if (y < 1600) {
    u = (y - 1000) / 100;
    return 1574.2 + u * (-556.01 + u * (71.23472 + u * (0.319781 + u * (-0.8503463 + u * (-0.005050998 + u * 0.0083572073)))));
  }
  if (y < 1700) { t = y - 1600; return 120 - 0.9808 * t - 0.01532 * t * t + t * t * t / 7129; }
  if (y < 1800) { t = y - 1700; return 8.83 + t * (0.1603 + t * (-0.0059285 + t * (0.00013336 - t / 1174000))); }
  if (y < 1860) {
    t = y - 1800;
    return 13.72 + t * (-0.332447 + t * (0.0068612 + t * (0.0041116 + t * (-0.00037436 + t * (0.0000121272 + t * (-0.0000001699 + t * 0.000000000875))))));
  }
  if (y < 1900) { t = y - 1860; return 7.62 + t * (0.5737 + t * (-0.251754 + t * (0.01680668 + t * (-0.0004473624 + t / 233174)))); }
  if (y < 1920) { t = y - 1900; return -2.79 + t * (1.494119 + t * (-0.0598939 + t * (0.0061966 - 0.000197 * t))); }
  if (y < 1941) { t = y - 1920; return 21.20 + t * (0.84493 + t * (-0.076100 + 0.0020936 * t)); }
  if (y < 1961) { t = y - 1950; return 29.07 + t * (0.407 + t * (-1 / 233 + t / 2547)); }
  if (y < 1986) { t = y - 1975; return 45.45 + t * (1.067 + t * (-1 / 260 - t / 718)); }
  if (y < 2005) { t = y - 2000; return 63.86 + t * (0.3345 + t * (-0.060374 + t * (0.0017275 + t * (0.000651814 + t * 0.00002373599)))); }
  if (y < 2050) { t = y - 2000; return 62.92 + t * (0.32217 + t * 0.005589); }
  if (y < 2150) { u = (y - 1820) / 100; return -20 + 32 * u * u - 0.5628 * (2150 - y); }
  u = (y - 1820) / 100; return -20 + 32 * u * u;
}

/** Lunar tidal acceleration (″/cy²) of our Moon theory (ELP/MPP02 fitted to LLR) and of the NASA Canon. */
export const MOON_NDOT = -25.858;

/**
 * Correction to add to Morrison & Stephenson / Espenak–Meeus ΔT (which assume n-dot = −26″/cy²) for a Moon
 * theory with tidal acceleration `ndot`: c = −0.91072·(ndot + 26)·((y − 1955)/100)² s. For ndot = −25.858
 * this is the Canon's c = −0.000012932·(y − 1955)².
 */
export function deltaTNdotCorrection(y, ndot = MOON_NDOT) {
  const u = (y - 1955) / 100;
  return -0.91072 * (ndot + 26) * u * u;
}

/** ΔT as tabulated in NASA's Five Millennium Canon (polynomials + n-dot correction outside 1955–2005). */
export function deltaTCanon(y) {
  const v = deltaTEspenakMeeus(y);
  return (y >= 1955 && y <= 2005) ? v : v + deltaTNdotCorrection(y);
}

// Observed ΔT at Jan 1 of 1955..2026 (s): USNO/IERS (via npm astronomia data, MIT); 2024–2026 approximate.
const DT_OBS_START = 1955;
const DT_OBS = [
  31.07, 31.35, 31.68, 32.17, 32.67, 33.15, 33.58, 33.99, 34.47, 35.03, 35.74, 36.55, 37.43, 38.29, 39.20,
  40.18, 41.17, 42.23, 43.37, 44.48, 45.48, 46.46, 47.52, 48.53, 49.59, 50.54, 51.38, 52.17, 52.96, 53.79,
  54.34, 54.87, 55.32, 55.82, 56.30, 56.86, 57.57, 58.31, 59.12, 59.98, 60.79, 61.63, 62.30, 62.97, 63.47,
  63.83, 64.09, 64.30, 64.47, 64.57, 64.69, 64.85, 65.15, 65.46, 65.78, 66.07, 66.32, 66.60, 66.91, 67.28,
  67.64, 68.10, 68.59, 68.97, 69.22, 69.36, 69.36, 69.29, 69.17, 69.18, 69.14, 69.10,
];
const DT_OBS_END = DT_OBS_START + DT_OBS.length - 1;   // 2026
// cubic Hermite bridge DT_OBS_END..2050: starts at the last observed value with the recent slope
// (≈ −0.03 s/yr) and joins the canon curve (its 2050–2150 branch) with matching value and slope at 2050.
const BRIDGE = (() => {
  const h = 2050 - DT_OBS_END, v0 = DT_OBS[DT_OBS.length - 1], s0 = -0.03;
  const v1 = deltaTCanon(2050), s1 = (deltaTCanon(2050.01) - v1) / 0.01;
  return { h, v0, s0, v1, s1 };
})();
function bridge(y) {
  const { h, v0, s0, v1, s1 } = BRIDGE, t = (y - DT_OBS_END) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * h * s0 + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * h * s1;
}

/** ΔT (s) for a decimal year with the chosen model ('default' | 'canon' | 'espenak-meeus'). */
export function deltaTFromYear(y, model = 'default') {
  if (model === 'espenak-meeus') return deltaTEspenakMeeus(y);
  if (model === 'canon' || y < DT_OBS_START || y >= 2050) return deltaTCanon(y);
  if (y < DT_OBS_END) {
    const i = Math.floor(y - DT_OBS_START), f = y - DT_OBS_START - i;
    return DT_OBS[i] + f * (DT_OBS[i + 1] - DT_OBS[i]);
  }
  return bridge(y);
}

/**
 * Decimal year of a JD: calendar year (auto Julian/Gregorian) + fraction of that calendar year elapsed.
 * Continuous; matches the Canon's year + (month − 0.5)/12 to within half a month.
 */
export function decimalYear(jd) {
  const y = calendarFromJd(jd).year;
  const j0 = jdFromCalendar(y, 1, 1), j1 = jdFromCalendar(y + 1, 1, 1);
  return y + (jd - j0) / (j1 - j0);
}

const isJd = (x) => Math.abs(x) >= 100000;

/**
 * ΔT = TT − UT in seconds.
 * @param {number} x  JD (UT or TT — ΔT varies slowly, either is fine) if |x| ≥ 100000, else a decimal year
 * @param {{model?: 'default'|'canon'|'espenak-meeus'}} [opts]
 */
export function deltaT(x, { model = 'default' } = {}) {
  return deltaTFromYear(isJd(x) ? decimalYear(x) : x, model);
}

// Morrison & Stephenson (2004) standard errors of ΔT (s) at century marks −500..1600.
const DT_SIGMA = [430, 390, 360, 330, 290, 260, 240, 210, 180, 160, 140, 120, 100, 80, 70, 55, 40, 30, 20, 20, 20, 20];

/**
 * Rough 1-σ uncertainty of ΔT (s) for a decimal year (or a JD, |x| ≥ 100000).
 * Before −500: 0.8·u² with u = (y − 1820)/100 (Espenak & Meeus); −500..1600: Morrison & Stephenson table;
 * 1600 → 20 s, 1700 → 5 s, 1800 → 1 s, 1900 → 0.5 s, 1955–2026 0.1 s; future: 0.1 + 15·u + 4·u²,
 * u = (y − 2026)/100 (≈ 4 s in 2050, 13 s in 2100, 530 s in 3000; the long-term parabola itself is uncertain). Multiply by ~15″/s (or ~0.46 km/s at
 * the equator) for the east–west uncertainty of an eclipse track.
 */
export function deltaTUncertainty(x) {
  const y = isJd(x) ? decimalYear(x) : x;
  if (y < -500) { const u = (y - 1820) / 100; return 0.8 * u * u; }
  if (y < 1600) {
    const p = (y + 500) / 100, i = Math.min(Math.floor(p), DT_SIGMA.length - 2), f = p - i;
    return DT_SIGMA[i] + f * (DT_SIGMA[i + 1] - DT_SIGMA[i]);
  }
  const pts = [[1600, 20], [1700, 5], [1800, 1], [1900, 0.5], [1955, 0.1], [DT_OBS_END, 0.1]];
  for (let i = 0; i < pts.length - 1; i++) {
    if (y < pts[i + 1][0]) return pts[i][1] + (y - pts[i][0]) / (pts[i + 1][0] - pts[i][0]) * (pts[i + 1][1] - pts[i][1]);
  }
  const u = (y - DT_OBS_END) / 100;
  return 0.1 + 15 * u + 4 * u * u;
}

/** JD (TT) from JD (UT) with the default ΔT model. */
export function jdTTfromUT(jdUT, opts) { return jdUT + deltaT(jdUT, opts) / 86400; }

/** JD (UT) from JD (TT) (one fixed-point iteration; ΔT changes < 1 ms per day). */
export function jdUTfromTT(jdTT, opts) {
  let ut = jdTT - deltaT(jdTT, opts) / 86400;
  ut = jdTT - deltaT(ut, opts) / 86400;
  return ut;
}

// ---------------------------------------------------------------------------------------------
// Display formatting with eras
// ---------------------------------------------------------------------------------------------
export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Human year label from an astronomical year: 0 → "1 BC", −584 → "585 BC", 1..1582 → "AD 1000",
 * later years plain ("2024"). `{ad:'always'|'never'|'julian'}` controls the "AD" prefix (default 'julian':
 * only for years 1..1582, i.e. the Julian-calendar era where it helps).
 */
export function yearLabel(year, { ad = 'julian' } = {}) {
  if (year <= 0) return `${1 - year} BC`;
  if (ad === 'always' || (ad === 'julian' && year <= 1582)) return `AD ${year}`;
  return String(year);
}

/**
 * Format a JD for display: "585 BC May 28 14:22 (Julian)", "AD 790 Jul 16 19:49 (Julian)", "2024 Apr 8 18:17".
 * "AD" is shown for Julian-calendar dates (before 1582-10-15), never for Gregorian ones.
 * Calendar 'auto' (Julian before 1582-10-15). Options: {time=true, seconds=false, calendar='auto',
 * calendarNote=true (append " (Julian)" when the Julian calendar is used), suffix=''} (e.g. suffix ' UT').
 * @returns {string}
 */
export function formatDisplayDate(jd, { time = true, seconds = false, calendar = 'auto', calendarNote = true, suffix = '' } = {}) {
  // round to the displayed precision first so 23:59:59.9 does not show as 23:59 of the wrong minute
  const unit = seconds ? 1 / 86400 : 1 / 1440;
  const jr = time ? Math.round((jd + 0.5) / unit) * unit - 0.5 : jd;
  const c = calendarFromJd(jr + 1e-9, calendar);
  const p2 = (n) => String(n).padStart(2, '0');
  let s = `${yearLabel(c.year, { ad: c.calendar === 'julian' ? 'always' : 'never' })} ${MONTH_NAMES[c.month - 1]} ${c.day}`;
  if (time) s += ` ${p2(c.hour)}:${p2(c.minute)}${seconds ? ':' + p2(Math.floor(c.second)) : ''}${suffix}`;
  if (calendarNote && c.calendar === 'julian') s += ' (Julian)';
  return s;
}
