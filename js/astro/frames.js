// frames.js — reference-frame rotations shared by sun.js, moon.js, coords.js. Pure ES module, no DOM.
//
// Frames used in js/astro (all right-handed, vectors are plain [x, y, z] arrays):
//   ECL2000  mean ecliptic & equinox of J2000 (the frame of VSOP87B and of ELP/MPP02 after Laskar's P,Q)
//   EQ2000   mean equator & equinox of J2000 (≈ ICRS/GCRS; frame bias of ~0.02″ ignored)
//   EQDATE   true equator & equinox of date (apparent RA/Dec are taken in this frame)
//   ECEF     Earth-fixed: EQDATE rotated by GAST (+X lon 0, +Y lon 90°E, +Z north pole); polar motion ignored
// Precession: long-term model of Vondrák, Capitaine & Wallace (2011, A&A 534, A22), valid ±200 000 years,
// ported from ERFA eraLtpecl/eraLtpequ/eraLtp (BSD-3, © NumFOCUS, derived from IAU SOFA).
// Nutation: IAU 2000B (time.js). Angles in DEGREES at the API unless the name says Rad.

import { nutation, meanObliquity, J2000 } from './time.js';

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const ASEC = Math.PI / 648000;
export const EPS0_J2000 = 84381.406 * ASEC;   // obliquity at J2000 (IAU 2006), radians
export const AU_KM = 149597870.7;
export const EARTH_RADIUS_KM = 6378.137;       // WGS84 / IERS equatorial radius
export const EARTH_FLATTENING = 1 / 298.257223563;
export const LIGHT_KM_S = 299792.458;
export const LIGHT_DAYS_PER_AU = AU_KM / LIGHT_KM_S / 86400;   // ≈ 0.0057755 d

// ---- small vector / matrix helpers (matrices are row-major arrays of 9 numbers)
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const unit = (a) => scale(a, 1 / norm(a));
export function mulMV(m, v) {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}
/** Transpose(m)·v (inverse rotation). */
export function mulMtV(m, v) {
  return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
}
export function mulMM(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  return r;
}
export const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** Rotation matrix about the x axis by angle a (radians), "frame rotation" convention as SOFA eraRx. */
export function rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, s, 0, -s, c]; }
export function rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, -s, c, 0, 0, 0, 1]; }

/** Spherical (degrees) from a vector: {lon ∈ [0,360), lat, r}. For equatorial vectors lon = RA, lat = Dec. */
export function toSpherical(v) {
  const r = norm(v);
  let lon = Math.atan2(v[1], v[0]) * RAD;
  if (lon < 0) lon += 360;
  return { lon, lat: Math.asin(Math.max(-1, Math.min(1, v[2] / r))) * RAD, r };
}
/** Vector from spherical (degrees). */
export function fromSpherical(lonDeg, latDeg, r = 1) {
  const l = lonDeg * DEG, b = latDeg * DEG, cb = Math.cos(b);
  return [r * cb * Math.cos(l), r * cb * Math.sin(l), r * Math.sin(b)];
}

// ---- Vondrák et al. (2011) long-term precession
const PQPOL = [[5851.607687, -0.1189000, -0.00028913, 0.000000101], [-1600.886300, 1.1689818, -0.00000020, -0.000000437]];
const PQPER = [
  [708.15, -5486.751211, -684.661560, 667.666730, -5523.863691], [2309.00, -17.127623, 2446.283880, -2354.886252, -549.747450],
  [1620.00, -617.517403, 399.671049, -428.152441, -310.998056], [492.20, 413.442940, -356.652376, 376.202861, 421.535876],
  [1183.00, 78.614193, -186.387003, 184.778874, -36.776172], [622.00, -180.732815, -316.800070, 335.321713, -145.278396],
  [882.00, -87.676083, 198.296701, -185.138669, -34.744450], [547.00, 46.140315, 101.135679, -120.972830, 22.885731],
];
const XYPOL = [[5453.282155, 0.4252841, -0.00037173, -0.000000152], [-73750.930350, -0.7675452, -0.00018725, 0.000000231]];
const XYPER = [
  [256.75, -819.940624, 75004.344875, 81491.287984, 1558.515853], [708.15, -8444.676815, 624.033993, 787.163481, 7774.939698],
  [274.20, 2600.009459, 1251.136893, 1251.296102, -2219.534038], [241.45, 2755.175630, -1102.212834, -1257.950837, -2523.969396],
  [2309.00, -167.659835, -2660.664980, -2966.799730, 247.850422], [492.20, 871.855056, 699.291817, 639.744522, -846.485643],
  [396.10, 44.769698, 153.167220, 131.600209, -1393.124055], [288.90, -512.313065, -950.865637, -445.040117, 368.526116],
  [231.10, -819.415595, 499.754645, 584.522874, 749.045012], [1610.00, -538.071099, -145.188210, -89.756563, 444.704518],
  [620.00, -189.793622, 558.116553, 524.429630, 235.934465], [157.87, -402.922932, -23.923029, -13.549067, 374.049623],
  [220.30, 179.516345, -165.405086, -210.157124, -171.330180], [1200.00, -9.814756, 9.344131, -44.919798, -22.899655],
];
function ltpSeries(t, pol, per) {
  let p = 0, q = 0;
  const w = 2 * Math.PI * t;
  for (const [P, a, b, c, d] of per) {
    const ang = w / P, s = Math.sin(ang), co = Math.cos(ang);
    p += co * a + s * c;
    q += co * b + s * d;
  }
  let tk = 1;
  for (let i = 0; i < 4; i++) { p += pol[0][i] * tk; q += pol[1][i] * tk; tk *= t; }
  return [p * ASEC, q * ASEC];
}
/** Ecliptic pole of date in EQ2000 (unit vector). */
export function eclipticPole(jdTT) {
  const t = (jdTT - J2000) / 36525;
  const [p, q] = ltpSeries(t, PQPOL, PQPER);
  const w = Math.sqrt(Math.max(0, 1 - p * p - q * q));
  const s = Math.sin(EPS0_J2000), c = Math.cos(EPS0_J2000);
  return [p, -q * c - w * s, -q * s + w * c];
}
/** Equator pole (mean) of date in EQ2000 (unit vector). */
export function equatorPole(jdTT) {
  const t = (jdTT - J2000) / 36525;
  const [x, y] = ltpSeries(t, XYPOL, XYPER);
  return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
}
/** Precession matrix EQ2000 → mean equator & equinox of date (Vondrák 2011; as eraLtp). */
export function precessionMatrix(jdTT) {
  const pe = equatorPole(jdTT), pc = eclipticPole(jdTT);
  const eqx = unit(cross(pe, pc));
  const mid = cross(pe, eqx);
  return [eqx[0], eqx[1], eqx[2], mid[0], mid[1], mid[2], pe[0], pe[1], pe[2]];
}
/** Nutation matrix mean equator/equinox of date → true equator/equinox of date. */
export function nutationMatrix(jdTT) {
  const { dpsi, deps } = nutation(jdTT);
  const epsA = meanObliquity(jdTT) * DEG;
  return mulMM(rotX(-(epsA + deps * DEG)), mulMM(rotZ(-dpsi * DEG), rotX(epsA)));
}

let cacheJd = NaN, cacheM = null;
/**
 * Rotation ECL2000 → EQDATE (true equator & equinox of date): N(t)·P(t)·Rx(−ε0). Cached for the last jdTT.
 * @returns {number[]} row-major 3×3
 */
export function eclJ2000ToEqDate(jdTT) {
  if (jdTT === cacheJd) return cacheM;
  cacheM = mulMM(nutationMatrix(jdTT), mulMM(precessionMatrix(jdTT), rotX(-EPS0_J2000)));
  cacheJd = jdTT;
  return cacheM;
}

/** EQDATE vector → apparent ecliptic of date {lon, lat, r} (degrees) using the true obliquity. */
export function eqDateToEcliptic(v, jdTT) {
  const eps = (meanObliquity(jdTT) + nutation(jdTT).deps) * DEG;
  return toSpherical(mulMV(rotX(eps), v));
}

/** Rotate an EQDATE vector into ECEF for Greenwich apparent sidereal time `gastDeg`. */
export function eqDateToEcef(v, gastDeg) { return mulMV(rotZ(gastDeg * DEG), v); }
/** Rotate an ECEF vector into EQDATE. */
export function ecefToEqDate(v, gastDeg) { return mulMtV(rotZ(gastDeg * DEG), v); }
