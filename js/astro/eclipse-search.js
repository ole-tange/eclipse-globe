// eclipse-search.js — find solar and lunar eclipses anywhere in −2000..+3000 (no hard limit).
// Pure ES module, no DOM.
//
// Method
//  1. Lunations: lunation number k (NASA/Meeus numbering, k = 0 is the new moon of 2000-01-06; the lunar
//     eclipse of lunation k is at the full moon k + 0.5). Meeus ch. 49/54 mean-phase formulas give an
//     approximate time of greatest eclipse and γ; |γ| far outside the limits → no eclipse (cheap filter with
//     generous margins).
//  2. Refinement with the full theories (sun.js VSOP87B, moon.js ELP/MPP02): Newton iteration on the
//     instant of minimum distance between the shadow axis and Earth's centre (solar) or between the Moon's
//     centre and the axis of Earth's shadow (lunar), first with the fast truncated series, then with the
//     full series (converged to ≪ 1 s).
//  3. Classification and magnitudes, as NASA's Five Millennium Canon:
//     Solar: Besselian quantities at greatest eclipse (besselian.js, Earth's flattening included).
//       central   : the shadow axis hits the Earth (ellipsoid);
//       total / annular / hybrid: sign of the umbral radius L2 = l2 − ζ·tan f2 at greatest eclipse and at both
//                   ends of the central line (hybrid = sign changes along the path);
//       non-central total/annular: axis misses but the umbra/antumbra touches the Earth (central: false);
//       partial   : only the penumbra touches.
//       gamma     : distance of the axis from Earth's centre at greatest eclipse (Earth radii), sign of y
//                   (positive = axis passes north of the centre). magnitude: central: (L1 − L2)/(L1 + L2)
//                   on the axis (ratio of apparent diameters); otherwise (l1 − Δ)/(l1 + l2), Δ = distance of
//                   the axis from the Earth's limb (the ellipse with semi-axes 1 and ρ1 in the plane; matches
//                   the Canon's partial magnitudes to ±0.0005).
//     Lunar: shadow radii by DANJON's rule, as used by NASA's Five Millennium Canon of Lunar Eclipses
//       (Earth's radius enlarged by 1/85 → factor 1.01 on the Moon's parallax):
//         umbra  = 1.01·π☾ − s☉ + π☉,   penumbra = 1.01·π☾ + s☉ + π☉
//       (π☾ = Moon's equatorial horizontal parallax, s☉ = Sun's semi-diameter 959.63″/r, π☉ = 8.794″/r).
//       Option {shadowRule:'chauvenet'} uses the older 2% enlargement 1.02·(0.99834·π☾ ∓ s☉ + π☉) instead.
//       umbralMagnitude = (Ru + s☾ − δ)/(2 s☾), penumbralMagnitude = (Rp + s☾ − δ)/(2 s☾) at minimum δ
//       (δ = angular distance of the Moon's centre from the shadow axis); total if umbral ≥ 1, partial if > 0,
//       penumbral if penumbral > 0. gamma = Moon's distance from the axis in Earth radii (+ = Moon north).
//  Times: jdTT_max (Terrestrial Time) is what the theory gives; jdUT_max = jdTT_max − ΔT/86400 with the
//  default ΔT model of time.js (or opts.deltaTModel). deltaTsigma = 1-σ ΔT uncertainty (s).

import { sunGeocentricJ2000 } from './sun.js';
import { moonGeocentricJ2000, MOON_K } from './moon.js';
import { deltaT as deltaTFn, deltaTUncertainty, gast, norm180 } from './time.js';
import { eclJ2000ToEqDate, mulMV, dot, norm, toSpherical, EARTH_RADIUS_KM, DEG, RAD } from './frames.js';
import { AU_ER, EARTH_E2, fundamentalFromVectors, surfacePoint } from './besselian.js';

export const SYNODIC_MONTH = 29.530588861;
const ER = EARTH_RADIUS_KM;

// ------------------------------------------------------------------ lunation numbers & Meeus ch. 49/54
/** Approximate lunation number (NASA/Meeus k, new moon 2000-01-06 = 0) of the last new moon at or before jd. */
export function lunationNumber(jd) { return Math.floor((jd - 2451550.09766) / SYNODIC_MONTH + 0.02); }

/** Meeus ch. 54 quick eclipse estimate for phase k (integer = new moon, +0.5 = full moon). */
export function meeusEclipseEstimate(k) {
  const T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
  const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.000000150 * T3 + 0.00000000073 * T4;
  const M = (2.5534 + 29.10535670 * k - 0.0000014 * T2 - 0.00000011 * T3) * DEG;
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * DEG;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * DEG;
  const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * DEG;
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const F1 = F - 0.02665 * DEG * Math.sin(Om);
  const A1 = (299.77 + 0.107408 * k - 0.009173 * T2) * DEG;
  const solar = Number.isInteger(k);
  const s = Math.sin;
  const corr = (solar ? -0.4075 * s(Mp) + 0.1721 * E * s(M) : -0.4065 * s(Mp) + 0.1727 * E * s(M))
    + 0.0161 * s(2 * Mp) - 0.0097 * s(2 * F1) + 0.0073 * E * s(Mp - M) - 0.0050 * E * s(Mp + M)
    - 0.0023 * s(Mp - 2 * F1) + 0.0021 * E * s(2 * M) + 0.0012 * s(Mp + 2 * F1) + 0.0006 * E * s(2 * Mp + M)
    - 0.0004 * s(3 * Mp) - 0.0003 * E * s(M + 2 * F1) + 0.0003 * s(A1) - 0.0002 * E * s(M - 2 * F1)
    - 0.0002 * E * s(2 * Mp - M) - 0.0002 * s(Om);
  const P = 0.2070 * E * s(M) + 0.0024 * E * s(2 * M) - 0.0392 * s(Mp) + 0.0116 * s(2 * Mp)
    - 0.0073 * E * s(Mp + M) + 0.0067 * E * s(Mp - M) + 0.0118 * s(2 * F1);
  const c = Math.cos;
  const Q = 5.2207 - 0.0048 * E * c(M) + 0.0020 * E * c(2 * M) - 0.3299 * c(Mp) - 0.0060 * E * c(Mp + M) + 0.0041 * E * c(Mp - M);
  const W = Math.abs(c(F1));
  const gamma = (P * c(F1) + Q * s(F1)) * (1 - 0.0048 * W);
  const u = 0.0059 + 0.0046 * E * c(M) - 0.0182 * c(Mp) + 0.0004 * c(2 * Mp) - 0.0005 * c(M + Mp);
  return { k, jde: jde + corr, gamma, u, sinF: s(F) };
}

// ------------------------------------------------------------------ geometry helpers (J2000 ecliptic, Earth radii)
function vectors(jdTT, fast) {
  const S = sunGeocentricJ2000(jdTT, { fast }), M = moonGeocentricJ2000(jdTT, { fast });
  return { S: [S[0] * AU_ER, S[1] * AU_ER, S[2] * AU_ER], M: [M[0] / ER, M[1] / ER, M[2] / ER] };
}
// solar: perpendicular offset of the Moon's centre (= shadow axis) from Earth's centre, Earth radii
function solarOffsetV({ S, M }) {
  const G = [S[0] - M[0], S[1] - M[1], S[2] - M[2]], g = norm(G);
  const z = (M[0] * G[0] + M[1] * G[1] + M[2] * G[2]) / g;
  return [M[0] - z * G[0] / g, M[1] - z * G[1] / g, M[2] - z * G[2] / g];
}
// lunar: Moon's unit vector minus its projection on the anti-solar direction (|q| = sin δ)
function lunarOffsetV({ S, M }) {
  const s = norm(S), m = norm(M);
  const a = [-S[0] / s, -S[1] / s, -S[2] / s], u = [M[0] / m, M[1] / m, M[2] / m];
  const c = dot(u, a);
  return [u[0] - c * a[0], u[1] - c * a[1], u[2] - c * a[2]];
}

/**
 * Newton iteration for the minimum of |f(t)| (f ≈ linear vector function of t), f(vectors) → offset.
 * Returns {t, v (fast derivative per day), vec (full-precision Sun/Moon vectors at ≈ t), p (offset there)}.
 */
function minimize(fv, t0) {
  const h = 0.004;                // days (5.8 min) for the numerical derivative
  let t = t0, v = null, p;
  for (let it = 0; it < 10; it++) {
    const a = fv(vectors(t - h, true)), b = fv(vectors(t + h, true));
    v = [(b[0] - a[0]) / (2 * h), (b[1] - a[1]) / (2 * h), (b[2] - a[2]) / (2 * h)];
    p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const dt = -dot(p, v) / dot(v, v);
    t += Math.max(-0.3, Math.min(0.3, dt));
    if (Math.abs(dt) < 2e-5) break;
  }
  let vec;
  for (let it = 0; it < 4; it++) {    // full-precision steps (derivative from the fast series)
    vec = vectors(t, false);
    p = fv(vec);
    const dt = -dot(p, v) / dot(v, v);
    if (Math.abs(dt) < 3e-7) { // < 0.03 s: keep the vectors of t (the Moon moves < 0.02″ meanwhile)
      return { t, v, vec, p };
    }
    t += dt;
  }
  vec = vectors(t, false);
  return { t, v, vec, p: fv(vec) };
}

/** Nearest point of the ellipse (x/a)² + (y/b)² = 1 to an outside point (px, py): {x, y, dist}. */
function nearestOnEllipse(px, py, a, b) {
  let t = Math.atan2(py / b, px / a);
  for (let i = 0; i < 8; i++) {   // Newton on d/dt |P − E(t)|² = 0
    const c = Math.cos(t), s = Math.sin(t);
    const f = (px - a * c) * a * s - (py - b * s) * b * c;
    const df = (a * s) * (a * s) + (px - a * c) * a * c + (b * c) * (b * c) + (py - b * s) * b * s;
    const dt = f / df;
    t -= dt;
    if (Math.abs(dt) < 1e-12) break;
  }
  const x = a * Math.cos(t), y = b * Math.sin(t);
  return { x, y, dist: Math.hypot(px - x, py - y) };
}

const mod = (a, m) => ((a % m) + m) % m;
/** Saros series number from lunation number k (relations checked against the NASA Canon). */
export function sarosNumber(type, k) {
  const [N0, S0] = type === 'solar' ? [300, 139] : [311, 123];
  let S = S0 + mod((k - N0) * 38, 223);
  const c = S0 + (k - N0) / 380;
  while (S - c > 111.5) S -= 223;
  while (c - S > 111.5) S += 223;
  return S;
}

function timeInfo(jdTT, model) {
  const dT = deltaTFn(jdTT, { model });
  return { jdTT_max: jdTT, jdUT_max: jdTT - dT / 86400, deltaT: dT, deltaTsigma: deltaTUncertainty(jdTT) };
}

// ------------------------------------------------------------------ solar eclipses
/**
 * Solar eclipse of lunation k (or null if there is none).
 * @param {number} k  integer lunation number
 * @param {{deltaTModel?: string}} [opts]
 */
export function solarEclipseForLunation(k, opts = {}) {
  const est = meeusEclipseEstimate(k);
  if (Math.abs(est.sinF) > 0.45 || Math.abs(est.gamma) > 1.75) return null;
  const { t, v, vec } = minimize(solarOffsetV, est.jde);
  const ti = timeInfo(t, opts.deltaTModel);
  const { S, M } = vec;
  const R = eclJ2000ToEqDate(t);
  const F = fundamentalFromVectors(mulMV(R, S), mulMV(R, M), t, ti.deltaT);
  // rates of x, y (Earth radii / day) from the fast derivative of the offset vector
  const vd = mulMV(R, v), a = F.a * DEG, d = F.d * DEG;
  const xd = -Math.sin(a) * vd[0] + Math.cos(a) * vd[1];
  const yd = -Math.sin(d) * Math.cos(a) * vd[0] - Math.sin(d) * Math.sin(a) * vd[1] + Math.cos(d) * vd[2];

  const e2 = EARTH_E2;
  const rho1 = Math.sqrt(1 - e2 * Math.cos(d) ** 2), rho2 = Math.sqrt(1 - e2 * Math.sin(d) ** 2);
  const eta1 = F.y / rho1, m = Math.hypot(F.x, eta1);
  const gamma = Math.sign(F.y) * Math.hypot(F.x, F.y);
  let kind, central, magnitude, point, zeta = 0, ends = null;
  if (m < 1) {
    central = true;
    point = surfacePoint(F.x, F.y, F.d, F.mu);
    zeta = point.zeta;
    const L1 = F.l1 - zeta * F.tanf1, L2 = F.l2 - zeta * F.tanf2;
    magnitude = (L1 - L2) / (L1 + L2);
    // ends of the central line (axis grazes the limb), linear motion of the axis in the plane
    const ed = yd / rho1;
    const A = xd * xd + ed * ed, B = 2 * (F.x * xd + eta1 * ed), C = m * m - 1;
    const disc = Math.sqrt(Math.max(0, B * B - 4 * A * C));
    const s1 = (-B - disc) / (2 * A), s2 = (-B + disc) / (2 * A);
    const l2At = (s) => {
      const vv = vectors(t + s, true), Rr = eclJ2000ToEqDate(t + s);
      return fundamentalFromVectors(mulMV(Rr, vv.S), mulMV(Rr, vv.M), t + s, ti.deltaT).l2;
    };
    ends = { jdTT_start: t + s1, jdTT_end: t + s2, l2Start: l2At(s1), l2End: l2At(s2), L2max: L2 };
    const signs = [L2, ends.l2Start, ends.l2End];
    kind = signs.every((q) => q < 0) ? 'total' : signs.every((q) => q > 0) ? 'annular' : 'hybrid';
  } else {
    central = false;
    // Δ = distance of the axis from the Earth's limb, an ellipse with semi-axes 1 (x) and rho1 (y) in the plane
    const lp = nearestOnEllipse(F.x, F.y, 1, rho1);
    const delta = lp.dist;
    if (delta < Math.abs(F.l2)) kind = F.l2 < 0 ? 'total' : 'annular';
    else if (delta < F.l1) kind = 'partial';
    else return null;
    magnitude = (F.l1 - delta) / (F.l1 + F.l2);
    point = surfacePoint(lp.x * (1 - 1e-9), lp.y * (1 - 1e-9), F.d, F.mu);   // greatest eclipse on the limb
  }
  return {
    type: 'solar', kind, central, ...ti, gamma, magnitude,
    lat: point ? point.lat : null, lon: point ? point.lon : null,
    sunAlt: Math.asin(Math.max(0, Math.min(1, zeta))) * RAD,   // Sun's altitude at that point (0 on the limb)
    lunation: k, saros: sarosNumber('solar', k),
    besselian: { x: F.x, y: F.y, z: F.z, d: F.d, mu: F.mu, l1: F.l1, l2: F.l2, tanf1: F.tanf1, tanf2: F.tanf2, dx: xd / 24, dy: yd / 24 },
    centralLine: ends,
  };
}

// ------------------------------------------------------------------ lunar eclipses
export function shadowRadii(Mdist, Sdist, rule) {
  const piM = Math.asin(1 / Mdist);                       // Moon's equatorial horizontal parallax (rad)
  const rAU = Sdist / AU_ER;
  const sS = (959.63 / rAU) / 206264.80624709636, piS = (8.794143 / rAU) / 206264.80624709636;
  const sM = Math.asin(MOON_K / Mdist);
  if (rule === 'chauvenet') {
    return { umbra: 1.02 * (0.998340 * piM - sS + piS), penumbra: 1.02 * (0.998340 * piM + sS + piS), moon: sM, piM };
  }
  return { umbra: 1.01 * piM - sS + piS, penumbra: 1.01 * piM + sS + piS, moon: sM, piM };
}

/**
 * Lunar eclipse at the full moon of lunation k (k + 0.5), or null.
 * @param {number} k integer lunation number
 * @param {{deltaTModel?: string, shadowRule?: 'danjon'|'chauvenet'}} [opts]
 */
export function lunarEclipseForLunation(k, opts = {}) {
  const est = meeusEclipseEstimate(k + 0.5);
  if (Math.abs(est.sinF) > 0.45 || Math.abs(est.gamma) > 1.8) return null;
  const { t, v, vec, p: q } = minimize(lunarOffsetV, est.jde);
  const { S, M } = vec;
  const Md = norm(M), Sd = norm(S);
  const R = shadowRadii(Md, Sd, opts.shadowRule);
  const a = [-S[0] / Sd, -S[1] / Sd, -S[2] / Sd];
  const delta = Math.atan2(norm(q), dot(M, a) / Md);
  const umbral = (R.umbra + R.moon - delta) / (2 * R.moon);
  const penumbral = (R.penumbra + R.moon - delta) / (2 * R.moon);
  if (penumbral <= 0) return null;
  const kind = umbral >= 1 ? 'total' : umbral > 0 ? 'partial' : 'penumbral';
  // sign of gamma: Moon north (+) or south of the shadow axis, true equator of date
  const Rm = eclJ2000ToEqDate(t);
  const qd = mulMV(Rm, q), ad = mulMV(Rm, a);
  const north = [-ad[2] * ad[0], -ad[2] * ad[1], 1 - ad[2] * ad[2]];   // celestial north projected ⟂ axis
  const gamma = Math.sign(dot(qd, north) || 1) * Md * norm(q);
  const ti = timeInfo(t, opts.deltaTModel);
  // contacts (linear relative motion; ~10–30 s accuracy; lunarEclipseContacts() refines)
  const q2 = dot(q, q), vv = dot(v, v);
  const contact = (rad) => { const w = Math.sin(rad) ** 2 - q2; return w > 0 ? Math.sqrt(w / vv) : null; };
  const sP = contact(R.penumbra + R.moon), sU = contact(R.umbra + R.moon), sT = contact(R.umbra - R.moon);
  const mk = (s, sign) => (s === null ? null : t + sign * s);
  const contacts = { P1: mk(sP, -1), U1: mk(sU, -1), U2: mk(sT, -1), U3: mk(sT, 1), U4: mk(sU, 1), P4: mk(sP, 1) };
  const md = toSpherical(mulMV(Rm, M));
  const th = gast(ti.jdUT_max, t);
  return {
    type: 'lunar', kind, ...ti, gamma, magnitude: umbral, umbralMagnitude: umbral, penumbralMagnitude: penumbral,
    lat: md.lat, lon: norm180(md.lon - th),           // sub-lunar point at greatest eclipse
    lunation: k, saros: sarosNumber('lunar', k),
    contacts,                                          // JD TT (null if the phase does not occur)
    durations: { penumbral: sP === null ? 0 : 2 * sP * 1440, partial: sU === null ? 0 : 2 * sU * 1440, total: sT === null ? 0 : 2 * sT * 1440 },
    shadow: { umbraRadius: R.umbra * RAD, penumbraRadius: R.penumbra * RAD, moonRadius: R.moon * RAD, moonParallax: R.piM * RAD, axisDistance: delta * RAD },
    shadowRule: opts.shadowRule === 'chauvenet' ? 'chauvenet' : 'danjon',
  };
}

/**
 * Refined contact times of a lunar eclipse (full-precision Newton on each contact).
 * @param {object} e  lunar eclipse from this module
 * @returns {{P1,U1,U2,U3,U4,P4}} JD TT or null; plus {..UT: same in UT} under .ut
 */
export function lunarEclipseContacts(e, opts = {}) {
  const rule = opts.shadowRule ?? e.shadowRule;
  const out = {}, ut = {};
  // f(t) = angular distance of the Moon's centre from the shadow axis − contact radius (radians)
  const f = (tt, inner, fast) => {
    const vv = vectors(tt, fast);
    const R = shadowRadii(norm(vv.M), norm(vv.S), rule);
    const ang = Math.asin(Math.min(1, norm(lunarOffsetV(vv))));
    return ang - (inner === 'p' ? R.penumbra + R.moon : inner === 'u' ? R.umbra + R.moon : R.umbra - R.moon);
  };
  for (const [name, inner] of [['P1', 'p'], ['U1', 'u'], ['U2', 't'], ['U3', 't'], ['U4', 'u'], ['P4', 'p']]) {
    let t = e.contacts[name];
    if (t === null) { out[name] = null; ut[name] = null; continue; }
    const h = 2e-4;
    const df = (f(t + h, inner, true) - f(t - h, inner, true)) / (2 * h);   // rate from the fast series
    for (let it = 0; it < 4; it++) {
      const dt = -f(t, inner, false) / df;
      t += dt;
      if (Math.abs(dt) < 1e-6) break;
    }
    out[name] = t; ut[name] = t - e.deltaT / 86400;
  }
  out.ut = ut;
  return out;
}

// ------------------------------------------------------------------ search API
const cache = new Map();
function cached(type, k, opts) {
  const key = `${type}${k}|${opts.deltaTModel || ''}|${opts.shadowRule || ''}`;
  if (cache.has(key)) return cache.get(key);
  if (cache.size > 50000) cache.clear();
  const e = type === 'solar' ? solarEclipseForLunation(k, opts) : lunarEclipseForLunation(k, opts);
  cache.set(key, e);
  return e;
}

function accepts(e, f) {
  if (!e) return false;
  if (e.type === 'solar' && f.solar === false) return false;
  if (e.type === 'lunar' && f.lunar === false) return false;
  if (f.kinds && !f.kinds.includes(e.kind)) return false;
  if (f.centralOnly && e.type === 'solar' && !e.central) return false;
  return true;
}

/**
 * All eclipses with greatest eclipse (UT) in [jdStartUT, jdEndUT), sorted by time.
 * @param {number} jdStartUT
 * @param {number} jdEndUT
 * @param {{solar?:boolean, lunar?:boolean, kinds?:string[], centralOnly?:boolean,
 *          deltaTModel?:string, shadowRule?:'danjon'|'chauvenet'}} [filter]
 * @returns {object[]} eclipse objects (see NOTES.md task 5)
 */
export function findEclipses(jdStartUT, jdEndUT, filter = {}) {
  const k0 = lunationNumber(jdStartUT) - 1, k1 = lunationNumber(jdEndUT) + 1;
  const out = [];
  for (let k = k0; k <= k1; k++) {
    for (const type of ['solar', 'lunar']) {
      if (filter[type] === false) continue;
      const e = cached(type, k, filter);
      if (accepts(e, filter) && e.jdUT_max >= jdStartUT && e.jdUT_max < jdEndUT) out.push(e);
    }
  }
  return out.sort((a, b) => a.jdUT_max - b.jdUT_max);
}

function step(jdUT, filter, dir) {
  const eps = 1e-6;
  let k = lunationNumber(jdUT) + (dir > 0 ? -1 : 1);
  for (let n = 0; n < 20000; n++, k += dir) {           // 20000 lunations ≈ 1600 years
    const cands = [];
    for (const type of ['solar', 'lunar']) {
      if (filter[type] === false) continue;
      const e = cached(type, k, filter);
      if (accepts(e, filter)) cands.push(e);
    }
    cands.sort((a, b) => dir * (a.jdUT_max - b.jdUT_max));
    for (const e of cands) if (dir > 0 ? e.jdUT_max > jdUT + eps : e.jdUT_max < jdUT - eps) return e;
  }
  return null;
}
/** First eclipse with greatest eclipse (UT) strictly after jdUT matching the filter (see findEclipses). */
export function nextEclipse(jdUT, filter = {}) { return step(jdUT, filter, 1); }
/** Last eclipse with greatest eclipse (UT) strictly before jdUT matching the filter. */
export function prevEclipse(jdUT, filter = {}) { return step(jdUT, filter, -1); }

/** Clear the per-lunation cache (e.g. after changing ΔT model globally). */
export function clearEclipseCache() { cache.clear(); }

