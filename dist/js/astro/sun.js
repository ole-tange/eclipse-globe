// sun.js — solar position. Pure ES module, no DOM.
// Theory: VSOP87B heliocentric Earth (Bretagnon & Francou 1988), truncated to ~620 terms
// (js/astro/data/vsop87b-earth.js). Apparent geocentric position = −Earth(t − τ) (τ = light time), which
// applies light time and annual aberration together (the Sun's own barycentric motion, ~0.01″, ignored);
// then Vondrák 2011 precession + IAU 2000B nutation (frames.js).
// Accuracy vs JPL DE406 (tests/astro-core.test.mjs): ≲0.4″ 1000–3000, ≲1.3″ at −2000.
// All angles in DEGREES, distances in AU unless noted. jdTT = Julian Day in Terrestrial Time.

import { VSOP_L, VSOP_B, VSOP_R, VSOP_FAST } from './data/vsop87b-earth.js';
import { julianCenturies, norm360, norm180, nutation, meanObliquity, gast } from './time.js';
import { eclJ2000ToEqDate, mulMV, toSpherical, eqDateToEcliptic, LIGHT_DAYS_PER_AU, DEG } from './frames.js';

const flat = (series) => series.map((s) => Float64Array.from(s.flat()));
const SL = flat(VSOP_L), SB = flat(VSOP_B), SR = flat(VSOP_R);

function sumVsop(series, fastCounts, tau, fast) {
  let total = 0, tk = 1;
  for (let k = 0; k < series.length; k++) {
    const s = series[k];
    const n = fast ? fastCounts[k] * 3 : s.length;
    let acc = 0;
    for (let i = 0; i < n; i += 3) acc += s[i] * Math.cos(s[i + 1] + s[i + 2] * tau);
    total += acc * tk;
    tk *= tau;
  }
  return total;
}

/**
 * Heliocentric ecliptic coordinates of the Earth, J2000 ecliptic (VSOP87B).
 * @param {number} jdTT
 * @param {boolean} [fast=false]  ~110 terms (≈1–2″) instead of ~620
 * @returns {{L:number, B:number, R:number}} radians, radians, AU
 */
export function earthHeliocentric(jdTT, fast = false) {
  const tau = (jdTT - 2451545) / 365250;
  return { L: sumVsop(SL, VSOP_FAST.L, tau, fast), B: sumVsop(SB, VSOP_FAST.B, tau, fast), R: sumVsop(SR, VSOP_FAST.R, tau, fast) };
}

/**
 * Apparent geocentric Sun vector in the J2000 ecliptic frame (AU), light time + aberration applied
 * (direction apparent; the length is the geometric distance at jdTT).
 * @param {number} jdTT
 * @param {{fast?: boolean}} [opts]
 * @returns {number[]} [x, y, z] AU
 */
export function sunGeocentricJ2000(jdTT, { fast = false } = {}) {
  const tau = (jdTT - 2451545) / 365250;
  const R = sumVsop(SR, VSOP_FAST.R, tau, fast);
  const e = earthHeliocentric(jdTT - LIGHT_DAYS_PER_AU * R, fast);
  const L = e.L + Math.PI, B = -e.B, cb = Math.cos(B);
  return [R * cb * Math.cos(L), R * cb * Math.sin(L), R * Math.sin(B)];
}

/**
 * Apparent geocentric equatorial coordinates of the Sun (true equator & equinox of date).
 * @param {number} jdTT
 * @param {{fast?: boolean}} [opts]
 * @returns {{ra:number, dec:number, r:number, lon:number, lat:number, eps:number, vec:number[], semidiameter:number, parallax:number}}
 *   ra ∈ [0,360), dec, apparent ecliptic lon/lat of date, eps = true obliquity (all degrees), r AU,
 *   vec = [x,y,z] AU in EQDATE, semidiameter (959.63″/r) and horizontal parallax (8.794″/r) in degrees
 */
export function sunEquatorial(jdTT, opts) {
  const vec = mulMV(eclJ2000ToEqDate(jdTT), sunGeocentricJ2000(jdTT, opts));
  const s = toSpherical(vec);
  const ecl = eqDateToEcliptic(vec, jdTT);
  const eps = meanObliquity(jdTT) + nutation(jdTT).deps;
  return {
    ra: s.lon, dec: s.lat, r: s.r, lon: ecl.lon, lat: ecl.lat, eps, vec,
    semidiameter: 959.63 / 3600 / s.r, parallax: 8.794143 / 3600 / s.r,
  };
}

/**
 * Apparent ecliptic coordinates of the Sun (true ecliptic & equinox of date).
 * @param {number} jdTT
 * @returns {{lon:number, lat:number, r:number, trueLon:number}} degrees, AU. trueLon = geometric longitude
 *   referred to the mean equinox of date (no aberration, no nutation), as Meeus' "true longitude".
 */
export function sunEcliptic(jdTT) {
  const s = sunEquatorial(jdTT);
  const { dpsi } = nutation(jdTT);
  return { lon: s.lon, lat: s.lat, r: s.r, trueLon: norm360(s.lon - dpsi + 20.49552 / 3600 / s.r) };
}

/**
 * Subsolar point (where the Sun is in the zenith; geocentric latitude = declination).
 * @param {number} jdUT          JD in UT (Earth rotation)
 * @param {number} [deltaT=0]    TT − UT in seconds (use time.deltaT(jdUT)); Sun evaluated at jdTT = jdUT + ΔT
 * @returns {{lat:number, lon:number, ra:number, dec:number, r:number, gast:number}} degrees; lon in [-180,180)
 */
export function subsolarPoint(jdUT, deltaT = 0) {
  const jdTT = jdUT + deltaT / 86400;
  const s = sunEquatorial(jdTT, { fast: true });
  const theta = gast(jdUT, jdTT);
  return { lat: s.dec, lon: norm180(s.ra - theta), ra: s.ra, dec: s.dec, r: s.r, gast: theta };
}

/**
 * Unit vector toward the Sun in the Earth-fixed frame (ECEF: +Z north pole, +X lon 0, +Y lon 90°E).
 * Ignores the tiny parallax (8.8″) — fine for lighting.
 * @returns {[number, number, number]}
 */
export function sunDirectionECEF(jdUT, deltaT = 0) {
  const { lat, lon } = subsolarPoint(jdUT, deltaT);
  const la = lat * DEG, lo = lon * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
}

/** Equation of time in minutes (apparent − mean solar time); handy for checks. */
export function equationOfTime(jdTT) {
  const T = julianCenturies(jdTT);
  const L0 = norm360(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
  const { ra } = sunEquatorial(jdTT);
  const { dpsi } = nutation(jdTT);
  const eps = meanObliquity(jdTT) + nutation(jdTT).deps;
  const E = norm180(L0 - 0.0057183 - ra + dpsi * Math.cos(eps * DEG));
  return E * 4;
}

