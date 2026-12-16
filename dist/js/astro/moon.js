// moon.js — lunar position. Pure ES module, no DOM.
// Theory: ELP/MPP02 (Chapront & Francou 2003) with the constants fitted to lunar laser ranging (tidal
// acceleration n-dot = −25.858″/cy², the value assumed by NASA's Five Millennium Canon and by our ΔT 'canon'
// correction), truncated to ~2200 terms (js/astro/data/elpmpp02.js; ≤0.25″ truncation error).
// Accuracy vs JPL DE406 (tests/astro-core.test.mjs): ~0.3″ 1500–2500, ≲2″ at 0 AD, ≲16″ at −2000 (the
// difference at −2000 is mostly the LLR vs DE406 tidal acceleration, i.e. it is absorbed in ΔT; it is far
// below the ΔT uncertainty of ~1000 s ≈ 500″ of lunar motion).
// Apparent geocentric position = geometric position at t − τ (light time τ ≈ 1.28 s); annual aberration and
// the Moon's barycentric light time cancel to < 0.01″ (Moon and Earth move together around the Sun).
// All angles in DEGREES, distance in km. jdTT = Julian Day in Terrestrial Time (TDB ≈ TT).

import { ELP_ARGS, ELP_FAST, ELP_LON, ELP_LAT, ELP_DIST } from './data/elpmpp02.js';
import { nutation, meanObliquity } from './time.js';
import {
  eclJ2000ToEqDate, mulMV, toSpherical, eqDateToEcliptic, EARTH_RADIUS_KM, LIGHT_KM_S, ASEC, RAD, DEG, AU_KM,
} from './frames.js';
import { sunEquatorial } from './sun.js';

/** Moon radius in Earth equatorial radii (IAU; used for the penumbra / semi-diameter). */
export const MOON_K = 0.2725076;

const ARG_ORDER = ['D', 'F', 'L', 'Lp', 'Me', 'Ve', 'EM', 'Ma', 'Ju', 'Sa', 'Ur', 'Ne', 'zeta'];
const ARGS = ARG_ORDER.map((n) => ELP_ARGS[n]);
const W1 = ELP_ARGS.W1;

// decode: 16 numbers per term (k, A, phase, 13 multipliers) -> 7 per term (A, k, c0..c4)
function decode(raw, toRad) {
  const n = raw.length / 16, out = new Float64Array(n * 7);
  for (let i = 0; i < n; i++) {
    const r = 16 * i, o = 7 * i;
    out[o] = raw[r + 1] * (toRad ? ASEC : 1);
    out[o + 1] = raw[r];
    const c = [raw[r + 2], 0, 0, 0, 0];
    for (let j = 0; j < 13; j++) {
      const m = raw[r + 3 + j];
      if (m) { const a = ARGS[j]; for (let q = 0; q < 5; q++) c[q] += m * a[q]; }
    }
    for (let q = 0; q < 5; q++) out[o + 2 + q] = c[q];
  }
  return out;
}
const S_LON = decode(ELP_LON, true), S_LAT = decode(ELP_LAT, true), S_DIST = decode(ELP_DIST, false);
const N_FULL = [S_LON.length / 7, S_LAT.length / 7, S_DIST.length / 7];

function sum(S, n, T, Tp) {
  let s = 0;
  for (let i = 0, o = 0; i < n; i++, o += 7) {
    const ph = S[o + 2] + T * (S[o + 3] + T * (S[o + 4] + T * (S[o + 5] + T * S[o + 6])));
    s += S[o] * Tp[S[o + 1]] * Math.sin(ph);
  }
  return s;
}

const R_MEAN = 385000.53, TAU_MEAN = R_MEAN / LIGHT_KM_S;           // km, s
const OMEGA_MEAN = W1[1] / (36525 * 86400);                         // rad/s, mean sidereal motion

/**
 * ELP/MPP02 spherical coordinates referred to the mean ecliptic of date and the departure point γ'2000
 * (geometric, no light time).
 * @param {number} T  TDB Julian centuries from J2000
 * @param {boolean} [fast=false]  ~350 leading terms (≈3″, 5 km) instead of ~2200
 * @returns {{lon:number, lat:number, r:number}} radians, radians, km
 */
export function elpSpherical(T, fast = false) {
  const Tp = [1, T, T * T, T * T * T];
  const lon = W1[0] + T * (W1[1] + T * (W1[2] + T * (W1[3] + T * W1[4]))) + sum(S_LON, fast ? ELP_FAST[0] : N_FULL[0], T, Tp);
  const lat = sum(S_LAT, fast ? ELP_FAST[1] : N_FULL[1], T, Tp);
  const r = sum(S_DIST, fast ? ELP_FAST[2] : N_FULL[2], T, Tp);
  return { lon, lat, r };
}

/** Laskar's P,Q precession of the ecliptic (as in ELP/MPP02): ecliptic of date → J2000 ecliptic & equinox. */
function laskarToJ2000(T, x0, y0, z0) {
  const P = T * (0.10180391e-4 + T * (0.47020439e-6 + T * (-0.5417367e-9 + T * (-0.2507948e-11 + T * 0.463486e-14))));
  const Q = T * (-0.113469002e-3 + T * (0.12372674e-6 + T * (0.12654170e-8 + T * (-0.1371808e-11 + T * -0.320334e-14))));
  const sq = Math.sqrt(1 - P * P - Q * Q);
  return [
    (1 - 2 * P * P) * x0 + 2 * P * Q * y0 + 2 * P * sq * z0,
    2 * P * Q * x0 + (1 - 2 * Q * Q) * y0 - 2 * Q * sq * z0,
    -2 * P * sq * x0 + 2 * Q * sq * y0 + (1 - 2 * P * P - 2 * Q * Q) * z0,
  ];
}

/**
 * Geocentric Moon vector in the J2000 ecliptic frame (km).
 * @param {number} jdTT
 * @param {{fast?: boolean, lightTime?: boolean}} [opts]  lightTime (default true): apparent (t − τ) position
 * @returns {number[]} [x, y, z] km
 */
export function moonGeocentricJ2000(jdTT, { fast = false, lightTime = true } = {}) {
  const t = lightTime ? jdTT - TAU_MEAN / 86400 : jdTT;
  const T = (t - 2451545) / 36525;
  const { lon: l0, lat, r } = elpSpherical(T, fast);
  let lon = l0;
  if (lightTime) {   // residual light-time correction for the actual distance (≤ 0.05″)
    const k = R_MEAN / r;
    lon -= OMEGA_MEAN * k * k * (r - R_MEAN) / LIGHT_KM_S;
  }
  const cb = Math.cos(lat);
  return laskarToJ2000(T, r * cb * Math.cos(lon), r * cb * Math.sin(lon), r * Math.sin(lat));
}

/**
 * Apparent geocentric position of the Moon (true equator & equinox / true ecliptic of date).
 * @param {number} jdTT
 * @param {{fast?: boolean}} [opts]
 * @returns {{ra:number, dec:number, dist_km:number, lon:number, lat:number, parallax:number,
 *            semidiameter:number, eps:number, vec:number[]}}
 *   degrees (ra ∈ [0,360), lon ∈ [0,360)); parallax = equatorial horizontal parallax asin(R⊕/Δ);
 *   semidiameter = geocentric asin(k·R⊕/Δ), k = 0.2725076; eps = true obliquity; vec = [x,y,z] km in EQDATE
 */
export function moonEquatorial(jdTT, opts) {
  const vec = mulMV(eclJ2000ToEqDate(jdTT), moonGeocentricJ2000(jdTT, opts));
  const s = toSpherical(vec);
  const ecl = eqDateToEcliptic(vec, jdTT);
  return {
    ra: s.lon, dec: s.lat, dist_km: s.r, lon: ecl.lon, lat: ecl.lat,
    parallax: Math.asin(EARTH_RADIUS_KM / s.r) * RAD,
    semidiameter: Math.asin(MOON_K * EARTH_RADIUS_KM / s.r) * RAD,
    eps: meanObliquity(jdTT) + nutation(jdTT).deps,
    vec,
  };
}

/** Apparent ecliptic coordinates of date: {lon, lat (degrees), dist_km}. */
export function moonEcliptic(jdTT) {
  const m = moonEquatorial(jdTT);
  return { lon: m.lon, lat: m.lat, dist_km: m.dist_km };
}

/**
 * Geocentric phase quantities (Meeus ch. 48).
 * @param {number} jdTT
 * @returns {{elongation:number, phaseAngle:number, illuminated:number, brightLimbAngle:number, waxing:boolean,
 *            moon:object, sun:object}}
 *   elongation = Sun–Earth–Moon angle, phaseAngle = Sun–Moon–Earth angle (degrees), illuminated fraction 0..1,
 *   brightLimbAngle = position angle of the bright limb's midpoint (degrees from celestial north via east),
 *   waxing = Moon east of the Sun (ecliptic longitude difference in (0,180)).
 */
export function moonPhase(jdTT) {
  const m = moonEquatorial(jdTT), s = sunEquatorial(jdTT);
  const d0 = s.dec * DEG, d = m.dec * DEG, da = (s.ra - m.ra) * DEG;
  const cpsi = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(da);
  const psi = Math.acos(Math.max(-1, Math.min(1, cpsi)));
  const R = s.r * AU_KM;
  const i = Math.atan2(R * Math.sin(psi), m.dist_km - R * Math.cos(psi));
  const chi = Math.atan2(Math.cos(d0) * Math.sin(da), Math.sin(d0) * Math.cos(d) - Math.cos(d0) * Math.sin(d) * Math.cos(da));
  let dl = (m.lon - s.lon) % 360; if (dl < 0) dl += 360;
  return {
    elongation: psi * RAD, phaseAngle: i * RAD, illuminated: (1 + Math.cos(i)) / 2,
    brightLimbAngle: ((chi * RAD) % 360 + 360) % 360, waxing: dl > 0 && dl < 180, moon: m, sun: s,
  };
}
