// besselian.js — solar-eclipse shadow geometry in the fundamental plane (Besselian elements), computed
// numerically from our Sun (VSOP87B) and Moon (ELP/MPP02) apparent positions. Pure ES module, no DOM.
//
// Fundamental plane: through Earth's centre, perpendicular to the shadow axis (Moon → Sun direction).
// Axes: x toward east (in the plane of the celestial equator), y toward north, z toward the Sun along the axis.
// Unit = Earth's equatorial radius (6378.137 km). Angles d, mu, f1, f2 in DEGREES.
//   x, y   : coordinates of the shadow axis (Moon's centre) in the plane
//   z      : distance of the Moon's centre from the plane (Earth radii, toward the Sun)
//   d      : declination of the shadow axis (true equator of date)
//   mu     : Greenwich hour angle of the shadow axis = GAST(UT) − α_axis  (needs ΔT)
//   l1, l2 : radii of the penumbral / umbral shadow cones in the fundamental plane (l2 < 0: umbra reaches
//            beyond the plane → total eclipse in the plane; l2 > 0: antumbra → annular)
//   f1, f2 : half-angles of the penumbral / umbral cones; on a surface point at height ζ above the plane
//            the radii are L1 = l1 − ζ·tan f1, L2 = l2 − ζ·tan f2
// Lunar radius: k1 = 0.2725076 for the penumbra, k2 = 0.272281 for the umbra (mean of limb valleys), as in
// NASA's Five Millennium Canon. Sun radius 959.63″ at 1 AU.

import { sunGeocentricJ2000 } from './sun.js';
import { moonGeocentricJ2000 } from './moon.js';
import { gast, deltaT as deltaTFn, norm360 } from './time.js';
import { eclJ2000ToEqDate, mulMV, dot, norm, AU_KM, EARTH_RADIUS_KM, RAD, DEG } from './frames.js';

export const K1 = 0.2725076;
export const K2 = 0.272281;
export const SUN_RADIUS_ER = AU_KM * Math.tan(959.63 / 206264.80624709636) / EARTH_RADIUS_KM;  // ≈ 109.12
export const AU_ER = AU_KM / EARTH_RADIUS_KM;
export const EARTH_E2 = 0.00669437999014;   // WGS84 first eccentricity squared

/**
 * Apparent geocentric Sun and Moon vectors in Earth radii.
 * @param {number} jdTT
 * @param {{fast?: boolean, frame?: 'date'|'j2000'}} [opts] frame 'date' = true equator & equinox of date
 * @returns {{S:number[], M:number[]}}
 */
export function sunMoonVectors(jdTT, { fast = false, frame = 'date' } = {}) {
  let S = sunGeocentricJ2000(jdTT, { fast }), M = moonGeocentricJ2000(jdTT, { fast });
  S = [S[0] * AU_ER, S[1] * AU_ER, S[2] * AU_ER];
  M = [M[0] / EARTH_RADIUS_KM, M[1] / EARTH_RADIUS_KM, M[2] / EARTH_RADIUS_KM];
  if (frame === 'date') { const R = eclJ2000ToEqDate(jdTT); S = mulMV(R, S); M = mulMV(R, M); }
  return { S, M };
}

/**
 * Fundamental-plane quantities from Sun/Moon vectors (Earth radii, true equator of date).
 * @param {number[]} S @param {number[]} M @param {number} jdTT @param {number} deltaT seconds (for mu)
 */
export function fundamentalFromVectors(S, M, jdTT, deltaT) {
  const G = [S[0] - M[0], S[1] - M[1], S[2] - M[2]];
  const g = norm(G);
  const gz = [G[0] / g, G[1] / g, G[2] / g];
  const a = Math.atan2(gz[1], gz[0]);
  const d = Math.asin(gz[2]);
  const ex = [-Math.sin(a), Math.cos(a), 0];
  const ey = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const x = dot(M, ex), y = dot(M, ey), z = dot(M, gz);
  const sf1 = (SUN_RADIUS_ER + K1) / g, sf2 = (SUN_RADIUS_ER - K2) / g;
  const cf1 = Math.sqrt(1 - sf1 * sf1), cf2 = Math.sqrt(1 - sf2 * sf2);
  const tanf1 = sf1 / cf1, tanf2 = sf2 / cf2;
  const jdUT = jdTT - deltaT / 86400;
  const mu = norm360(gast(jdUT, jdTT) - a * RAD);
  return {
    jdTT, deltaT, x, y, z, d: d * RAD, mu, a: norm360(a * RAD),
    l1: z * tanf1 + K1 / cf1, l2: z * tanf2 - K2 / cf2,
    f1: Math.asin(sf1) * RAD, f2: Math.asin(sf2) * RAD, tanf1, tanf2,
    sunDist: norm(S), moonDist: norm(M),
  };
}

/**
 * Besselian quantities at one instant, computed directly from the ephemerides.
 * @param {number} jdTT
 * @param {{deltaT?: number, fast?: boolean}} [opts] deltaT seconds (default time.deltaT(jdTT))
 * @returns {{jdTT, deltaT, x, y, z, d, mu, a, l1, l2, f1, f2, tanf1, tanf2, sunDist, moonDist}}
 */
export function besselianAt(jdTT, { deltaT, fast = false } = {}) {
  const dT = deltaT ?? deltaTFn(jdTT);
  const { S, M } = sunMoonVectors(jdTT, { fast });
  return fundamentalFromVectors(S, M, jdTT, dT);
}

function solve(A, b) {   // small dense Gauss-Jordan with partial pivoting
  const n = b.length, m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((r, i) => r[n] / r[i]);
}
function polyFit(ts, vs, deg) {
  const n = deg + 1, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
  ts.forEach((t, i) => {
    const p = [1]; for (let k = 1; k < 2 * n; k++) p.push(p[k - 1] * t);
    for (let r = 0; r < n; r++) { b[r] += vs[i] * p[r]; for (let c = 0; c < n; c++) A[r][c] += p[r + c]; }
  });
  return solve(A, b);
}
const pval = (c, t) => { let s = 0; for (let k = c.length - 1; k >= 0; k--) s = s * t + c[k]; return s; };
const pder = (c, t) => { let s = 0; for (let k = c.length - 1; k >= 1; k--) s = s * t + k * c[k]; return s; };

/**
 * Polynomial Besselian elements around an eclipse (like NASA's published elements), fitted by least squares
 * to direct evaluations every `step` hours over ±`halfSpan` hours around t0 = the whole TT hour nearest jdTTmax.
 * @param {number} jdTTmax  e.g. eclipse.jdTT_max from eclipse-search.js
 * @param {{deltaT?: number, halfSpan?: number, step?: number, degree?: number}} [opts]
 *   defaults: deltaT = time.deltaT(jdTTmax), halfSpan 3 h, step 0.5 h, degree 3
 * @returns {{t0:number, deltaT:number, degree:number, x:number[], y:number[], d:number[], mu:number[],
 *   l1:number[], l2:number[], tanf1:number, tanf2:number, k1:number, k2:number, rms:object,
 *   at:(t:number)=>object, jdTT:(t:number)=>number, hours:(jdTT:number)=>number}}
 *   Polynomials are in t = hours of TT from t0 (coefficients c0 + c1 t + ...); d and mu in degrees
 *   (mu unwrapped, may exceed 360). at(t) → {x, y, d, mu, l1, l2, dx, dy, dd, dmu, dl1, dl2} (rates per hour).
 */
export function besselianElements(jdTTmax, { deltaT, halfSpan = 3, step = 0.5, degree = 3 } = {}) {
  const T0 = Math.round((jdTTmax - 0.5) * 24) / 24 + 0.5;   // nearest whole TT hour (JD x.5 = 0h)
  const dT = deltaT ?? deltaTFn(jdTTmax);
  const ts = [], rows = [];
  for (let t = -halfSpan; t <= halfSpan + 1e-9; t += step) {
    ts.push(t);
    rows.push(besselianAt(T0 + t / 24, { deltaT: dT }));
  }
  const unwrap = [];
  rows.forEach((r, i) => {
    let m = r.mu;
    if (i > 0) { while (m < unwrap[i - 1] - 180) m += 360; while (m > unwrap[i - 1] + 180) m -= 360; }
    unwrap.push(m);
  });
  const fit = {}, rms = {};
  for (const key of ['x', 'y', 'd', 'mu', 'l1', 'l2']) {
    const vs = key === 'mu' ? unwrap : rows.map((r) => r[key]);
    fit[key] = polyFit(ts, vs, degree);
    rms[key] = Math.sqrt(vs.reduce((s, v, i) => s + (v - pval(fit[key], ts[i])) ** 2, 0) / vs.length);
  }
  const mean = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  const el = {
    t0: T0, deltaT: dT, degree, ...fit, tanf1: mean('tanf1'), tanf2: mean('tanf2'), k1: K1, k2: K2, rms,
    jdTT: (t) => T0 + t / 24,
    hours: (jd) => (jd - T0) * 24,
    at(t) {
      const o = {};
      for (const k of ['x', 'y', 'd', 'mu', 'l1', 'l2']) { o[k] = pval(fit[k], t); o['d' + k] = pder(fit[k], t); }
      return o;
    },
  };
  return el;
}

/**
 * Geographic position (geodetic lat, east lon in degrees) of the point of the Earth's surface (WGS84 ellipsoid)
 * with fundamental-plane coordinates ξ = x, η = y (Earth radii), on the sunward side, or null if the axis
 * through (x, y) misses the Earth. Uses d (deg) and mu (deg) of the same instant.
 * @returns {{lat:number, lon:number, zeta:number}|null}  zeta = height above the fundamental plane (≈ sin of Sun altitude)
 */
export function surfacePoint(x, y, dDeg, muDeg) {
  const e2 = EARTH_E2, d = dDeg * DEG;
  const rho1 = Math.sqrt(1 - e2 * Math.cos(d) ** 2), rho2 = Math.sqrt(1 - e2 * Math.sin(d) ** 2);
  const sd1 = Math.sin(d) / rho1, cd1 = Math.sqrt(1 - e2) * Math.cos(d) / rho1;
  const sdd = e2 * Math.sin(d) * Math.cos(d) / (rho1 * rho2), cdd = Math.sqrt(1 - e2) / (rho1 * rho2);
  const eta1 = y / rho1, w = 1 - x * x - eta1 * eta1;
  if (w < 0) return null;
  const zeta1 = Math.sqrt(w);
  const zeta = rho2 * (zeta1 * cdd - eta1 * sdd);
  const H = Math.atan2(x, zeta1 * cd1 - eta1 * sd1) * RAD;
  const phi1 = Math.asin(Math.max(-1, Math.min(1, eta1 * cd1 + zeta1 * sd1)));
  const lat = Math.atan(Math.tan(phi1) / Math.sqrt(1 - e2)) * RAD;
  let lon = (H - muDeg) % 360; if (lon < -180) lon += 360; if (lon >= 180) lon -= 360;
  return { lat, lon, zeta };
}
