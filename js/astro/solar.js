// solar.js — solar eclipses from Besselian elements: local circumstances for any place and the map geometry
// (central line, umbral/antumbral path limits, penumbral limits, rise/set curves, iso-magnitude curves, the
// instantaneous shadow outlines). Pure ES module, no DOM — testable in Node.
//
// Method: Explanatory Supplement to the Astronomical Ephemeris (1961) ch. 9 / Meeus "Elements of Solar
// Eclipses" / NASA (Espenak) local-circumstance iteration, on the WGS84 ellipsoid (ρ sin φ′, ρ cos φ′ from the
// geodetic latitude; ρ1, ρ2 / d1 for the ellipsoid's outline in the fundamental plane). All the geometry
// comes from polynomial Besselian elements (besselian.js) fitted around greatest eclipse.
//
// Fundamental-plane notation (Earth equatorial radii, hours of TT from el.t0):
//   x, y, d, μ, l1, l2, tan f1, tan f2  elements;  ξ, η, ζ  observer;  u = x − ξ, v = y − η  (Moon's centre
//   relative to the observer: east, north on the sky);  a = ẋ − ξ̇, b = ẏ − η̇;  L1 = l1 − ζ tan f1,
//   L2 = l2 − ζ tan f2  (L2 < 0 total, > 0 annular);  m = √(u² + v²).
//   Apparent radii at the observer in plane units: Sun s = (L1 + L2)/2, Moon r = (L1 − L2)/2.
//   Magnitude (fraction of the Sun's diameter covered) = (L1 − m)/(L1 + L2); Moon/Sun ratio = (L1 − L2)/(L1 + L2).
//   ζ ≥ 0 ⇔ the Sun's centre is above the observer's geodetic horizon (geometric, no refraction).
//
// Times: everything public is JD UT (= jdTT − ΔT/86400 with the eclipse's own ΔT, eclipse.deltaT).
// Angles in degrees, east longitude in [−180, 180).

import { besselianElements, sunMoonVectors, EARTH_E2, K1, SUN_RADIUS_ER } from './besselian.js';
import { DEG, RAD, EARTH_RADIUS_KM, mulMV, rotZ } from './frames.js';
import { deltaT as deltaTFn, deltaTUncertainty, gast } from './time.js';

const E2 = EARTH_E2;
const BA = Math.sqrt(1 - E2);           // b/a = 1 − f
const TWO_PI = 2 * Math.PI;
const wrapLon = (lonDeg) => { let l = ((lonDeg + 180) % 360 + 360) % 360 - 180; if (l === 180) l = -180; return l; };

// ------------------------------------------------------------------------------------------------ model

const MODEL_CACHE = new WeakMap();

/**
 * Prepared eclipse model (polynomial elements + Earth contact times). Cached per eclipse object.
 * Accepts an eclipse object from eclipse-search.js ({type:'solar', jdTT_max, deltaT, ...}) or any object with
 * jdTT_max (deltaT defaults to the time.js model), or an existing model.
 * @returns {object} model: {isSolarModel, eclipse, el, deltaT, t0, tg, span, at(t), jdUT(t), hours(jdUT),
 *   contacts: {P1, P2, P3, P4, U1, U2, U3, U4, C1, C2 (central line ends)} in hours (null if none),
 *   times: same in JD UT}
 */
export function solarModel(eclipse, { halfSpan = 4, degree = 4 } = {}) {
  if (!eclipse) return null;
  if (eclipse.isSolarModel) return eclipse;
  let m = MODEL_CACHE.get(eclipse);
  if (m) return m;
  const dT = eclipse.deltaT ?? deltaTFn(eclipse.jdTT_max);
  m = buildModel(eclipse, dT, halfSpan, degree);
  const c = m.contacts;
  // the fit must cover the whole eclipse (P1..P4); extend if needed (very long eclipses)
  if (c.P1 === null || c.P4 === null || c.P1 < -halfSpan + 0.25 || c.P4 > halfSpan - 0.25) {
    m = buildModel(eclipse, dT, halfSpan + 2, 5);
  }
  MODEL_CACHE.set(eclipse, m);
  return m;
}

function buildModel(eclipse, dT, halfSpan, degree) {
  const el = besselianElements(eclipse.jdTT_max, { deltaT: dT, halfSpan, step: 0.5, degree });
  const cx = el.x, cy = el.y, cl1 = el.l1, cl2 = el.l2;
  const cd = el.d.map((v) => v * DEG), cmu = el.mu.map((v) => v * DEG);
  const tanf1 = el.tanf1, tanf2 = el.tanf2;
  const cf1 = 1 / Math.sqrt(1 + tanf1 * tanf1), gSM = (SUN_RADIUS_ER + K1) / (tanf1 * cf1);   // Sun–Moon distance (ER)
  const n = cx.length;
  /** Elements at t (hours TT from t0): {t, x, y, d, mu (rad), l1, l2, dx, dy, dd, dmu (per hour, rad/h), ...} */
  function at(t, o = {}) {
    let x = 0, y = 0, d = 0, mu = 0, l1 = 0, l2 = 0, dx = 0, dy = 0, dd = 0, dmu = 0;
    for (let k = n - 1; k >= 0; k--) {
      if (k > 0) { dx = dx * t + k * cx[k]; dy = dy * t + k * cy[k]; dd = dd * t + k * cd[k]; dmu = dmu * t + k * cmu[k]; }
      x = x * t + cx[k]; y = y * t + cy[k]; d = d * t + cd[k]; mu = mu * t + cmu[k]; l1 = l1 * t + cl1[k]; l2 = l2 * t + cl2[k];
    }
    const sd = Math.sin(d), cosd = Math.cos(d);
    const rho1 = Math.sqrt(1 - E2 * cosd * cosd), rho2 = Math.sqrt(1 - E2 * sd * sd);
    o.t = t; o.x = x; o.y = y; o.d = d; o.mu = mu; o.l1 = l1; o.l2 = l2;
    o.dx = dx; o.dy = dy; o.dd = dd; o.dmu = dmu; o.sd = sd; o.cd = cosd; o.rho1 = rho1; o.rho2 = rho2;
    // ellipsoid → unit sphere helpers (d1 = geocentric declination of the axis on the "squashed" sphere)
    o.sd1 = sd / rho1; o.cd1 = BA * cosd / rho1;
    o.sdd = E2 * sd * cosd / (rho1 * rho2); o.cdd = BA / (rho1 * rho2);
    o.tanf1 = tanf1; o.tanf2 = tanf2;
    o.z = (l1 - K1 / cf1) / tanf1;   // Moon's distance from the fundamental plane
    o.gSM = gSM;
    return o;
  }
  const t0 = el.t0;
  const model = {
    isSolarModel: true, type: 'solar', eclipse, el, deltaT: dT, t0, span: halfSpan, degree, tanf1, tanf2,
    tg: (eclipse.jdTT_max - t0) * 24,
    at,
    jdUT: (t) => t0 + t / 24 - dT / 86400,
    hours: (jdUT) => (jdUT + dT / 86400 - t0) * 24,
    coefficients: { x: cx, y: cy, d: cd, mu: cmu, l1: cl1, l2: cl2 },   // d, mu in radians
  };
  model.contacts = earthContacts(model);
  model.times = {};
  for (const [k, v] of Object.entries(model.contacts)) model.times[k] = v === null ? null : model.jdUT(v);
  return model;
}

// ------------------------------------------------------------------------------------------------ plane ↔ Earth

/** Signed distance (plane units) from (px, py) to the Earth's outline ellipse (cos θ, ρ1 sin θ); < 0 inside. */
function outlineDistance(px, py, rho1) {
  let th = Math.atan2(py / rho1, px);
  let ex = 0, ey = 0;
  for (let i = 0; i < 8; i++) {
    const c = Math.cos(th), s = Math.sin(th);
    ex = px - c; ey = py - rho1 * s;
    const f = ex * s - ey * rho1 * c;
    const fp = s * s + ex * c + rho1 * rho1 * c * c + ey * rho1 * s;
    const step = f / fp;
    th -= step;
    if (Math.abs(step) < 1e-13) break;
  }
  const c = Math.cos(th), s = Math.sin(th);
  ex = px - c; ey = py - rho1 * s;
  const dist = Math.hypot(ex, ey);
  return { dist: px * px + (py / rho1) ** 2 < 1 ? -dist : dist, theta: th };
}

/** ζ (true height above the fundamental plane) of the sunward surface point at (ξ, η); null if off the Earth. */
function zetaAt(xi, eta, E, clamp = false) {
  const eta1 = eta / E.rho1;
  let w = 1 - xi * xi - eta1 * eta1;
  if (w < 0) { if (!clamp) return null; w = 0; }
  return E.rho2 * (Math.sqrt(w) * E.cdd - eta1 * E.sdd);
}

/**
 * Geodetic lat/lon of the sunward surface point with plane coordinates (ξ, η) at elements E.
 * @param {boolean} clamp  points slightly outside the outline (rounding) are moved onto it
 * @returns {{lat, lon, zeta}|null}
 */
function planeToLatLon(xi, eta, E, clamp = false) {
  let eta1 = eta / E.rho1;
  let w = 1 - xi * xi - eta1 * eta1;
  if (w < 0) {
    if (!clamp || w < -1e-6) return null;
    const s = 1 / Math.sqrt(xi * xi + eta1 * eta1); xi *= s; eta1 *= s; w = 0;
  }
  const zeta1 = Math.sqrt(w);
  const zeta = E.rho2 * (zeta1 * E.cdd - eta1 * E.sdd);
  const H = Math.atan2(xi, zeta1 * E.cd1 - eta1 * E.sd1);
  const phi1 = Math.asin(Math.max(-1, Math.min(1, eta1 * E.cd1 + zeta1 * E.sd1)));
  const lat = Math.atan(Math.tan(phi1) / BA) * RAD;
  return { lat, lon: wrapLon((H - E.mu) * RAD), zeta };
}

/** Observer constants for geodetic lat/lon (deg) and height (m). */
function observer(lat, lon, height = 0) {
  const phi = lat * DEG, U = Math.atan2(BA * Math.sin(phi), Math.cos(phi));
  const hh = height / (EARTH_RADIUS_KM * 1000);
  return {
    lat, lon, height, phi, lam: lon * DEG, sphi: Math.sin(phi), cphi: Math.cos(phi),
    rs: BA * Math.sin(U) + hh * Math.sin(phi),     // ρ sin φ′
    rc: Math.cos(U) + hh * Math.cos(phi),          // ρ cos φ′
  };
}

/** Observer state at elements E (u, v, a, b, L1, L2, ξ, η, ζ, m, n2, sun alt). */
function obsState(E, o, s = {}) {
  const H = E.mu + o.lam, sH = Math.sin(H), cH = Math.cos(H);
  const xi = o.rc * sH;
  const eta = o.rs * E.cd - o.rc * cH * E.sd;
  const zeta = o.rs * E.sd + o.rc * cH * E.cd;
  const xid = E.dmu * o.rc * cH;
  const etad = E.dmu * xi * E.sd - zeta * E.dd;
  s.H = H; s.xi = xi; s.eta = eta; s.zeta = zeta;
  s.u = E.x - xi; s.v = E.y - eta; s.a = E.dx - xid; s.b = E.dy - etad;
  s.n2 = s.a * s.a + s.b * s.b;
  s.L1 = E.l1 - zeta * E.tanf1; s.L2 = E.l2 - zeta * E.tanf2;
  s.m = Math.hypot(s.u, s.v);
  s.sinAlt = o.sphi * E.sd + o.cphi * E.cd * cH;
  // plane units per (angle × observer–Moon distance): the Moon's radius here is K1·scale, the Sun's L1 − K1·scale
  s.scale = 1 + (E.z - zeta) / E.gSM;
  return s;
}

function sunAltAz(E, o) {
  const H = E.mu + o.lam, cH = Math.cos(H), sH = Math.sin(H);
  const alt = Math.asin(Math.max(-1, Math.min(1, o.sphi * E.sd + o.cphi * E.cd * cH))) * RAD;
  let az = Math.atan2(-E.cd * sH, E.sd * o.cphi - E.cd * o.sphi * cH) * RAD;
  if (az < 0) az += 360;
  return { alt, az };
}

/** Fraction of the Sun's disc area covered: Sun radius s, Moon radius r, centre distance m (same units). */
export function obscurationFromRadii(s, r, m) {
  if (!(s > 0) || !(r > 0)) return 0;
  if (m >= s + r) return 0;
  if (m <= r - s) return 1;                         // Moon covers the whole Sun
  if (m <= s - r) return (r * r) / (s * s);         // annular: Moon inside the Sun
  const c1 = Math.max(-1, Math.min(1, (m * m + r * r - s * s) / (2 * m * r)));
  const c2 = Math.max(-1, Math.min(1, (m * m + s * s - r * r) / (2 * m * s)));
  const k = Math.max(0, (-m + r + s) * (m + r - s) * (m - r + s) * (m + r + s));
  const A = r * r * Math.acos(c1) + s * s * Math.acos(c2) - 0.5 * Math.sqrt(k);
  return Math.max(0, Math.min(1, A / (Math.PI * s * s)));
}

// Magnitude follows NASA: (L1 − m)/(L1 + L2) (k1 in L1, k2 in L2, so it is ≈ 0.0004 larger than the pure
// "fraction of the Sun's diameter" with one lunar radius); Moon/Sun ratio (L1 − L2)/(L1 + L2) likewise.
// Obscuration uses the actual disc radii (Moon k1): Sun s = L1 − r, Moon r = k1·scale; 1 during totality.
function phaseFromState(s) {
  const magnitude = (s.L1 - s.m) / (s.L1 + s.L2);
  const r = K1 * s.scale, sun = s.L1 - r;
  const total = s.L2 < 0 && s.m < -s.L2;
  return {
    magnitude: Math.max(0, magnitude), obscuration: total ? 1 : obscurationFromRadii(sun, r, s.m),
    ratio: (s.L1 - s.L2) / (s.L1 + s.L2), rawMagnitude: magnitude,
  };
}

// ------------------------------------------------------------------------------------------------ Earth contacts

/** Roots of f over [a, b] (scan + bisection), sorted. */
function scanRoots(f, a, b, step, tol = 1e-7) {
  const roots = [];
  let t0 = a, f0 = f(a);
  const nSteps = Math.ceil((b - a) / step);
  for (let i = 1; i <= nSteps; i++) {
    const t1 = a + (b - a) * i / nSteps, f1 = f(t1);
    if (f0 === 0) roots.push(t0);
    else if (f0 * f1 < 0) {
      let lo = t0, hi = t1, flo = f0;
      while (hi - lo > tol) {
        const mid = 0.5 * (lo + hi), fm = f(mid);
        if (fm * flo <= 0) hi = mid; else { lo = mid; flo = fm; }
      }
      roots.push(0.5 * (lo + hi));
    }
    t0 = t1; f0 = f1;
  }
  return roots;
}

function earthContacts(model) {
  const E = {};
  const sdist = (t) => { model.at(t, E); return outlineDistance(E.x, E.y, E.rho1).dist; };
  const a = -model.span, b = model.span, step = 1 / 30;
  const ext1 = scanRoots((t) => sdist(t) - E.l1, a, b, step);
  const int1 = scanRoots((t) => sdist(t) + E.l1, a, b, step);
  const ext2 = scanRoots((t) => sdist(t) - Math.abs(E.l2), a, b, step);
  const int2 = scanRoots((t) => sdist(t) + Math.abs(E.l2), a, b, step);
  const cen = scanRoots((t) => sdist(t), a, b, step);
  const first = (r) => (r.length ? r[0] : null), last = (r) => (r.length ? r[r.length - 1] : null);
  return {
    P1: first(ext1), P2: int1.length >= 2 ? int1[0] : null, P3: int1.length >= 2 ? last(int1) : null, P4: last(ext1),
    U1: first(ext2), U2: int2.length >= 2 ? int2[0] : null, U3: int2.length >= 2 ? last(int2) : null, U4: last(ext2),
    C1: cen.length >= 2 ? cen[0] : null, C2: cen.length >= 2 ? last(cen) : null,   // central line begins / ends
  };
}

// ------------------------------------------------------------------------------------------------ local circumstances

function maxTime(model, o, tStart) {
  const E = {}, s = {};
  let t = tStart;
  for (let i = 0; i < 30; i++) {
    obsState(model.at(t, E), o, s);
    const tau = -(s.u * s.a + s.v * s.b) / s.n2;
    t = Math.max(-model.span - 1, Math.min(model.span + 1, t + tau));
    if (Math.abs(tau) < 1e-9) break;
  }
  return t;
}

/** Contact time (hours) where m = L (which 1: L1, 2: |L2|), sign −1 = beginning, +1 = end; null if none. */
function contactTime(model, o, tMax, which, sign) {
  const E = {}, s = {};
  let t = tMax;
  for (let i = 0; i < 40; i++) {
    obsState(model.at(t, E), o, s);
    const L = which === 1 ? s.L1 : Math.abs(s.L2);
    const n = Math.sqrt(s.n2);
    const delta = (s.a * s.v - s.u * s.b) / n;
    const q = delta / L;
    if (!(Math.abs(q) < 1)) return null;
    const tau = -(s.u * s.a + s.v * s.b) / s.n2 + sign * (L / n) * Math.sqrt(1 - q * q);
    t += tau;
    if (Math.abs(t) > model.span + 2) return null;
    if (Math.abs(tau) < 1e-9) return t;
  }
  return t;
}

/** Duration (s) of the central phase at a place (0 if not central), without the horizon analysis. */
function centralDuration(model, lat, lon) {
  const o = observer(lat, lon, 0);
  const tm = maxTime(model, o, model.tg);
  const t2 = contactTime(model, o, tm, 2, -1), t3 = t2 === null ? null : contactTime(model, o, tm, 2, +1);
  return t2 !== null && t3 !== null ? (t3 - t2) * 3600 : 0;
}

/**
 * Local circumstances of a solar eclipse at a place (WGS84 geodetic lat, east lon in degrees, height in m).
 * @param {object} eclipse  eclipse-search solar eclipse object (or a solarModel)
 * @param {number} lat @param {number} lon @param {number} [height=0]
 * @param {{horizon?: number}} [opts] horizon: Sun-centre altitude (deg, geometric) counted as "risen" (default 0)
 * @returns {object} {
 *   lat, lon, height, deltaT, deltaTsigma,
 *   kind: 'total'|'annular'|'partial'|'none'  geometric (ignores the horizon),
 *   visibleKind: same but only counting phases with the Sun above the horizon ('none' if nothing is visible),
 *   visible: boolean, magnitude, obscuration, ratio (Moon/Sun apparent diameter) — at maximum (geometric),
 *   max: {jdUT, alt, az, magnitude, obscuration, belowHorizon},
 *   contacts: {C1, C2, C3, C4} each {jdUT, alt, az, pa (position angle of the contact point on the Sun's limb,
 *     from north via east), belowHorizon} or null (C2/C3 only where central),
 *   duration: seconds of totality/annularity (0 if none), partialDuration: C4 − C1 seconds,
 *   sunrise / sunset: JD UT if the Sun rises / sets between C1 and C4 (else null),
 *   inProgressAtSunrise, inProgressAtSunset: booleans,
 *   visibleMax: {jdUT, alt, magnitude, obscuration} — greatest phase with the Sun up (null if not visible),
 *   visibleDuration: seconds of the central phase with the Sun up }
 */
export function localCircumstances(eclipse, lat, lon, height = 0, { horizon = 0 } = {}) {
  const model = solarModel(eclipse);
  const o = observer(lat, lon, height);
  const E = {}, s = {};
  const tm = maxTime(model, o, model.tg);
  obsState(model.at(tm, E), o, s);
  const ph = phaseFromState(s);
  const aaMax = sunAltAz(E, o);
  const res = {
    lat, lon, height, deltaT: model.deltaT, deltaTsigma: deltaTUncertainty(model.eclipse.jdTT_max ?? model.t0),
    kind: 'none', visibleKind: 'none', visible: false,
    magnitude: ph.magnitude, obscuration: ph.obscuration, ratio: ph.ratio,
    max: { jdUT: model.jdUT(tm), alt: aaMax.alt, az: aaMax.az, magnitude: ph.magnitude, obscuration: ph.obscuration,
      belowHorizon: aaMax.alt < horizon },
    contacts: { C1: null, C2: null, C3: null, C4: null },
    duration: 0, partialDuration: 0, sunrise: null, sunset: null,
    inProgressAtSunrise: false, inProgressAtSunset: false, visibleMax: null, visibleDuration: 0,
  };
  if (!(s.m < s.L1)) { res.magnitude = res.obscuration = res.max.magnitude = res.max.obscuration = 0; return res; }
  const central = s.m < Math.abs(s.L2);
  res.kind = central ? (s.L2 < 0 ? 'total' : 'annular') : 'partial';

  const contact = (t) => {
    if (t === null) return null;
    obsState(model.at(t, E), o, s);
    const aa = sunAltAz(E, o);
    let pa = Math.atan2(s.u, s.v) * RAD; if (pa < 0) pa += 360;
    return { jdUT: model.jdUT(t), t, alt: aa.alt, az: aa.az, pa, belowHorizon: aa.alt < horizon };
  };
  const t1 = contactTime(model, o, tm, 1, -1), t4 = contactTime(model, o, tm, 1, +1);
  const t2 = central ? contactTime(model, o, tm, 2, -1) : null, t3 = central ? contactTime(model, o, tm, 2, +1) : null;
  const C = res.contacts;
  C.C1 = contact(t1); C.C2 = contact(t2); C.C3 = contact(t3); C.C4 = contact(t4);
  if (t2 !== null && t3 !== null) res.duration = (t3 - t2) * 3600;
  if (t1 === null || t4 === null) { return res; }   // should not happen
  res.partialDuration = (t4 - t1) * 3600;

  // --- horizon: where is the Sun above `horizon` between C1 and C4?
  const altAt = (t) => sunAltAz(model.at(t, E), o).alt - horizon;
  const N = 48, cross = [];
  let pa = t1, fa = altAt(t1);
  for (let i = 1; i <= N; i++) {
    const tb = t1 + (t4 - t1) * i / N, fb = altAt(tb);
    if (fa * fb < 0) {
      let lo = pa, hi = tb, flo = fa;
      for (let k = 0; k < 40; k++) { const mid = 0.5 * (lo + hi), fm = altAt(mid); if (fm * flo <= 0) hi = mid; else { lo = mid; flo = fm; } }
      cross.push({ t: 0.5 * (lo + hi), rising: fb > fa });
    }
    pa = tb; fa = fb;
  }
  // visible intervals
  const intervals = [];
  let up = altAt(t1) > 0, start = t1;
  for (const c of cross) {
    if (c.rising) { res.sunrise = res.sunrise ?? model.jdUT(c.t); start = c.t; up = true; }
    else { res.sunset = res.sunset ?? model.jdUT(c.t); if (up) intervals.push([start, c.t]); up = false; }
  }
  if (up) intervals.push([start, t4]);
  res.visible = intervals.length > 0;
  res.inProgressAtSunrise = res.sunrise !== null;
  res.inProgressAtSunset = res.sunset !== null;
  if (!res.visible) return res;

  // greatest visible phase
  const phaseAt = (t) => { obsState(model.at(t, E), o, s); return { t, ...phaseFromState(s), alt: sunAltAz(E, o).alt }; };
  let best = null;
  for (const [a, b] of intervals) {
    const cands = tm >= a && tm <= b ? [tm] : [a, b];
    for (const t of cands) { const p = phaseAt(t); if (!best || p.magnitude > best.magnitude) best = p; }
  }
  res.visibleMax = { jdUT: model.jdUT(best.t), alt: best.alt, magnitude: best.magnitude, obscuration: best.obscuration };
  res.visibleKind = 'partial';
  if (t2 !== null && t3 !== null) {
    let vis = 0;
    for (const [a, b] of intervals) vis += Math.max(0, Math.min(b, t3) - Math.max(a, t2));
    if (vis > 0) { res.visibleKind = res.kind; res.visibleDuration = vis * 3600; }
  }
  return res;
}

// ------------------------------------------------------------------------------------------------ curves of maximum

/**
 * Point where the maximum phase at time t has Moon–Sun centre distance D = target(L1, L2), on side +1 (left of
 * the shadow's motion = north) or −1 (south). A fixed-point iteration in the fundamental plane gives a first
 * guess; Newton's method on the sphere (geodetic normal, tangent-plane steps — no singularity at the limb or
 * the poles) polishes it: F = [(u·a + v·b)/n, m − D] = 0. Returns null if that point has the Sun below the
 * horizon (ζ < 0) or on no solution.
 */
function limitPoint(E, side, target, guess = null) {
  if (guess) {
    const p = limitNewton(E, side, target, guess);
    if (p) return p;
  }
  // 1) plane guess (fixed-point iteration; ζ clamped to 0 outside the Earth's outline)
  let xi = E.x, eta = E.y;
  const r = Math.hypot(xi, eta / E.rho1);
  if (r > 0.995) { xi *= 0.995 / r; eta *= 0.995 / r; }
  for (let it = 0; it < 6; it++) {
    const zeta = zetaAt(xi, eta, E, true);
    const xid = E.dmu * (zeta * E.cd - eta * E.sd);
    const etad = E.dmu * xi * E.sd - zeta * E.dd;
    const a = E.dx - xid, b = E.dy - etad, n = Math.hypot(a, b);
    const D = target(E.l1 - zeta * E.tanf1, E.l2 - zeta * E.tanf2);
    if (!(D >= 0)) return null;
    xi = E.x - side * D * b / n; eta = E.y + side * D * a / n;
  }
  const rr = Math.hypot(xi, eta / E.rho1);
  if (rr > 1.002) return null;                         // clearly beyond the limb: Sun below the horizon there
  if (rr > 0.999) { xi *= 0.999 / rr; eta *= 0.999 / rr; }
  const g = planeToLatLon(xi, eta, E, true);
  if (!g) return null;
  // 2) Newton on the sphere
  return limitNewton(E, side, target, unitVec(g));
}

/**
 * Newton polish of limitPoint from a unit-vector guess N0 (geodetic normal): F = [(u·a + v·b)/n, m − D] = 0,
 * steps in the local tangent plane (east, north), finite-difference Jacobian (refreshed on the first two steps).
 */
function limitNewton(E, side, target, N0) {
  let N = N0;
  const s = {}, o = {};
  const resid = (Nv) => {
    const lat = Math.asin(Math.max(-1, Math.min(1, Nv[2]))) * RAD, lon = Math.atan2(Nv[1], Nv[0]) * RAD;
    const ob = observerInto(o, lat, lon);
    obsState(E, ob, s);
    const n = Math.sqrt(s.n2);
    const D = target(s.L1, s.L2);
    return [(s.u * s.a + s.v * s.b) / n, s.m - D, s.zeta, (s.a * s.v - s.u * s.b) / n, D];
  };
  let F = resid(N);
  const h = 1e-7;
  let ex, ey, j11 = 0, j12 = 0, j21 = 0, j22 = 0, det = 0;
  for (let it = 0; it < 10; it++) {
    if (!(F[4] >= 0)) return null;
    const err = Math.abs(F[0]) + Math.abs(F[1]);
    if (err < 1e-12) break;
    if (it >= 4 && err > 1e-5) return null;            // not converging (no solution near this guess)
    if (it < 2) {
      ex = [-N[1], N[0], 0];
      const en0 = Math.hypot(ex[0], ex[1]);
      ex = en0 < 1e-12 ? [0, 1, 0] : [ex[0] / en0, ex[1] / en0, 0];
      ey = [N[1] * ex[2] - N[2] * ex[1], N[2] * ex[0] - N[0] * ex[2], N[0] * ex[1] - N[1] * ex[0]];
      const Fa = resid(nrm([N[0] + h * ex[0], N[1] + h * ex[1], N[2] + h * ex[2]]));
      const Fb = resid(nrm([N[0] + h * ey[0], N[1] + h * ey[1], N[2] + h * ey[2]]));
      j11 = (Fa[0] - F[0]) / h; j12 = (Fb[0] - F[0]) / h; j21 = (Fa[1] - F[1]) / h; j22 = (Fb[1] - F[1]) / h;
      det = j11 * j22 - j12 * j21;
      if (!(Math.abs(det) > 1e-14)) return null;
    }
    let d1 = -(j22 * F[0] - j12 * F[1]) / det, d2 = -(-j21 * F[0] + j11 * F[1]) / det;
    const len = Math.hypot(d1, d2);
    if (len > 0.1) { d1 *= 0.1 / len; d2 *= 0.1 / len; }
    N = nrm([N[0] + d1 * ex[0] + d2 * ey[0], N[1] + d1 * ex[1] + d2 * ey[1], N[2] + d1 * ex[2] + d2 * ey[2]]);
    F = resid(N);
  }
  if (!(Math.abs(F[0]) < 1e-9 && Math.abs(F[1]) < 1e-9)) return null;   // not converged
  if (side * F[3] > 0) return null;                                       // converged to the other side
  if (F[2] < 0) return null;                                              // Sun below the horizon there
  const lat = Math.asin(Math.max(-1, Math.min(1, N[2]))) * RAD, lon = wrapLon(Math.atan2(N[1], N[0]) * RAD);
  return { lat, lon, zeta: F[2], N };
}
const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
function observerInto(o, lat, lon) {
  const phi = lat * DEG, U = Math.atan2(BA * Math.sin(phi), Math.cos(phi));
  o.phi = phi; o.lam = lon * DEG; o.sphi = Math.sin(phi); o.cphi = Math.cos(phi);
  o.rs = BA * Math.sin(U); o.rc = Math.cos(U);
  return o;
}

const TARGETS = {
  penumbra: (L1) => L1,
  umbra: (L1, L2) => Math.abs(L2),
  magnitude: (M) => (L1, L2) => L1 - M * (L1 + L2),
};

function unitVec(p) {
  const la = p.lat * DEG, lo = p.lon * DEG, c = Math.cos(la);
  return [c * Math.cos(lo), c * Math.sin(lo), Math.sin(la)];
}
function angDist(p, q) {   // degrees
  const a = p._v || (p._v = unitVec(p)), b = q._v || (q._v = unitVec(q));
  const cx = a[1] * b[2] - a[2] * b[1], cy = a[2] * b[0] - a[0] * b[2], cz = a[0] * b[1] - a[1] * b[0];
  return Math.atan2(Math.hypot(cx, cy, cz), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * RAD;
}

/**
 * Trace fn(t) → point|null over [tA, tB] with adaptive refinement; returns an array of segments (point arrays).
 * Each point gets `t` (hours) and `jdUT`.
 */
function traceCurve(model, tA, tB, fn, { step = 1 / 60, maxGap = 0.5, minDt = 0.5 / 3600, minDtEdge = 0.005 / 3600, breakGap = 8 } = {}) {
  if (!(tB > tA)) return [];
  const evalAt = (t) => { const p = fn(t); if (p) { p.t = t; p.jdUT = model.jdUT(t); } return p; };
  const n = Math.max(2, Math.ceil((tB - tA) / step));
  const out = [];
  let prevT = tA, prev = evalAt(tA);
  const push = (p) => out.push(p);
  if (prev) push(prev); else push(null);
  const refine = (ta, pa, tb, pb, depth) => {
    // inserts points strictly between ta and tb, then pb is pushed by the caller
    if (depth > 30) return;
    if (pa && pb) {
      if (angDist(pa, pb) <= maxGap || tb - ta < minDt) return;
    } else if (!pa && !pb) {
      return;
    } else if (tb - ta < minDtEdge) return;     // visible/invisible transition: resolve the end point finely
    const tm = 0.5 * (ta + tb), pm = evalAt(tm);
    refine(ta, pa, tm, pm, depth + 1);
    push(pm);
    refine(tm, pm, tb, pb, depth + 1);
  };
  for (let i = 1; i <= n; i++) {
    const t = tA + (tB - tA) * i / n, p = evalAt(t);
    refine(prevT, prev, t, p, 0);
    push(p);
    prevT = t; prev = p;
  }
  // split into segments at nulls and big jumps
  const segs = [];
  let cur = [];
  for (const p of out) {
    if (!p) { if (cur.length > 1) segs.push(cur); cur = []; continue; }
    if (cur.length && angDist(cur[cur.length - 1], p) > breakGap) { if (cur.length > 1) segs.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length > 1) segs.push(cur);
  for (const sg of segs) for (const p of sg) delete p._v;
  return segs;
}

/**
 * Curve of maximum eclipse with a given Moon–Sun distance rule (path limits, penumbral limits, iso-magnitude),
 * both sides. The curve {(Q, t): u·a + v·b = 0, m = D} is traced by pseudo-arclength continuation in
 * (point on the sphere, time), so folds in time (near sunrise/sunset the same limit can be reached twice) are
 * followed without gaps; seeds come from a scan in time. Each piece ends where the Sun reaches the horizon
 * (ζ = 0, located exactly) or the time leaves [tA, tB].
 * @returns {{north: object[][], south: object[][]}} segments of {lat, lon, jdUT, t}
 */
function maxCurve(model, target, tA, tB, { seedStep = 1 / 20, hMax = 0.6 * DEG } = {}) {
  return { north: traceLimit(model, target, +1, tA, tB, seedStep, hMax), south: traceLimit(model, target, -1, tA, tB, seedStep, hMax) };
}

const KT = 0.5;   // time scaling for continuation: 1 hour ≙ 0.5 rad of arc
function basisAt(N) {
  let ex = [-N[1], N[0], 0];
  const l = Math.hypot(ex[0], ex[1]);
  ex = l < 1e-12 ? [0, 1, 0] : [ex[0] / l, ex[1] / l, 0];
  const ey = [N[1] * ex[2] - N[2] * ex[1], N[2] * ex[0] - N[0] * ex[2], N[0] * ex[1] - N[1] * ex[0]];
  return { ex, ey };
}
function solve3(A, b) {   // Cramer for 3×3 (row-major arrays of rows)
  const [a, c, e] = A;
  const det = a[0] * (c[1] * e[2] - c[2] * e[1]) - a[1] * (c[0] * e[2] - c[2] * e[0]) + a[2] * (c[0] * e[1] - c[1] * e[0]);
  if (!(Math.abs(det) > 1e-18)) return null;
  const col = (k) => A.map((r, i) => r.map((v, j) => (j === k ? b[i] : v)));
  const d3 = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  return [d3(col(0)) / det, d3(col(1)) / det, d3(col(2)) / det];
}

function traceLimit(model, target, side, tA, tB, seedStep, hMax) {
  if (!(tB > tA)) return [];
  const E = {}, s = {}, o = {};
  const G = (N, t) => {
    const lat = Math.asin(Math.max(-1, Math.min(1, N[2]))) * RAD, lon = Math.atan2(N[1], N[0]) * RAD;
    obsState(model.at(t, E), observerInto(o, lat, lon), s);
    const n = Math.sqrt(s.n2), D = target(s.L1, s.L2);
    return [(s.u * s.a + s.v * s.b) / n, s.m - D, s.zeta, (s.a * s.v - s.u * s.b) / n, D];
  };
  const h0 = 1e-7;
  const jac = (N, t, G0) => {
    const { ex, ey } = basisAt(N);
    const Ga = G(nrm([N[0] + h0 * ex[0], N[1] + h0 * ex[1], N[2] + h0 * ex[2]]), t);
    const Gb = G(nrm([N[0] + h0 * ey[0], N[1] + h0 * ey[1], N[2] + h0 * ey[2]]), t);
    const Gc = G(N, t + h0 / KT);
    return { ex, ey, J: [0, 1].map((r) => [(Ga[r] - G0[r]) / h0, (Gb[r] - G0[r]) / h0, (Gc[r] - G0[r]) / h0]) };
  };
  const tangent = (J, ex, ey) => {   // null vector of the 2×3 Jacobian, as (3D surface direction, dτ)
    const [r1, r2] = J;
    const c = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
    const l = Math.hypot(c[0], c[1], c[2]);
    if (!(l > 0)) return null;
    const T = c.map((v) => v / l);
    return { surf: [T[0] * ex[0] + T[1] * ey[0], T[0] * ex[1] + T[1] * ey[1], T[0] * ex[2] + T[1] * ey[2]], dt: T[2] };
  };
  // one predictor–corrector step from (N, t) along tangent T with arc step h; returns {N, t, G, jj} or null
  // (chord method: the Jacobian of the predicted point is reused for all corrector iterations and, being within
  // ~1e-6 rad of the result, also gives the next tangent)
  const stepFrom = (N, t, T, h) => {
    let Np = nrm([N[0] + h * T.surf[0], N[1] + h * T.surf[1], N[2] + h * T.surf[2]]);
    let tp = t + h * T.dt / KT;
    let jj = null, Tl = null;
    for (let it = 0; it < 10; it++) {
      const Gp = G(Np, tp);
      if (!(Gp[4] >= 0)) return null;
      if (Math.abs(Gp[0]) + Math.abs(Gp[1]) < 1e-11) return { N: Np, t: tp, G: Gp, jj };
      if (!jj) {
        jj = jac(Np, tp, Gp);
        const { ex, ey } = jj;
        Tl = [T.surf[0] * ex[0] + T.surf[1] * ex[1] + T.surf[2] * ex[2], T.surf[0] * ey[0] + T.surf[1] * ey[1] + T.surf[2] * ey[2], T.dt];
      }
      const { ex, ey, J } = jj;
      const d = solve3([J[0], J[1], Tl], [-Gp[0], -Gp[1], 0]);
      if (!d) return null;
      if (Math.hypot(d[0], d[1], d[2]) > 4 * Math.max(h, 1e-4)) return null;
      Np = nrm([Np[0] + d[0] * ex[0] + d[1] * ey[0], Np[1] + d[0] * ex[1] + d[1] * ey[1], Np[2] + d[0] * ex[2] + d[1] * ey[2]]);
      tp += d[2] / KT;
    }
    return null;
  };
  const toPoint = (N, t) => ({
    lat: Math.asin(Math.max(-1, Math.min(1, N[2]))) * RAD, lon: wrapLon(Math.atan2(N[1], N[0]) * RAD), t, jdUT: model.jdUT(t), _v: N,
  });
  // follow the curve from a seed in direction dir (+1/−1 relative to the time-increasing tangent)
  const follow = (N0, t0, dir) => {
    const pts = [];
    let N = N0, t = t0, Gc = G(N, t);
    let { ex, ey, J } = jac(N, t, Gc);
    let T = tangent(J, ex, ey);
    if (!T) return pts;
    if ((T.dt < 0 ? -1 : 1) !== dir) T = { surf: T.surf.map((v) => -v), dt: -T.dt };
    let h = hMax * 0.5;
    for (let n = 0; n < 6000; n++) {
      let nx = stepFrom(N, t, T, h);
      while (!nx && h > 1e-6) { h *= 0.5; nx = stepFrom(N, t, T, h); }
      if (!nx) break;
      const leaving = nx.t < tA || nx.t > tB;
      const wrongSide = side * nx.G[3] > 0;
      if (wrongSide) break;
      if (nx.G[2] < 0 || leaving) {
        // locate the end (ζ = 0 or the time limit) by bisection on the step length
        let lo = 0, hi = h, best = null;
        for (let k = 0; k < 40; k++) {
          const mid = 0.5 * (lo + hi), q = stepFrom(N, t, T, mid);
          if (!q) { hi = mid; continue; }
          if (q.G[2] < 0 || q.t < tA || q.t > tB) hi = mid; else { lo = mid; best = q; }
          if (hi - lo < 1e-9) break;
        }
        if (best) pts.push(toPoint(best.N, best.t));
        break;
      }
      pts.push(toPoint(nx.N, nx.t));
      // closed loop?
      if (pts.length > 20) {
        const a = N0, b = nx.N;
        if (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) < h * 0.75 && Math.abs(nx.t - t0) < 0.01) break;
      }
      const jj = nx.jj || jac(nx.N, nx.t, nx.G);
      const Tn = tangent(jj.J, jj.ex, jj.ey);
      if (!Tn) break;
      const dot = Tn.surf[0] * T.surf[0] + Tn.surf[1] * T.surf[1] + Tn.surf[2] * T.surf[2] + Tn.dt * T.dt;
      T = dot < 0 ? { surf: Tn.surf.map((v) => -v), dt: -Tn.dt } : Tn;
      N = nx.N; t = nx.t;
      h = Math.min(hMax, h * 1.5);
    }
    return pts;
  };
  // seeds from a scan in time; each new seed not already on a traced piece starts a new piece
  const pieces = [];
  const covered = (N) => pieces.some((pc) => pc.some((p) => {
    const v = p._v; return v[0] * N[0] + v[1] * N[1] + v[2] * N[2] > Math.cos(1.5 * DEG);
  }));
  let last = null;
  const nSeeds = Math.max(2, Math.ceil((tB - tA) / seedStep));
  for (let i = 0; i <= nSeeds; i++) {
    const t = tA + (tB - tA) * i / nSeeds;
    const p = limitPoint(model.at(t, E), side, target, last);
    last = p ? p.N : null;
    if (!p || covered(p.N)) continue;
    const back = follow(p.N, t, -1), fwd = follow(p.N, t, +1);
    const piece = [...back.reverse(), toPoint(p.N, t), ...fwd];
    if (piece.length > 1) pieces.push(piece);
  }
  for (const pc of pieces) for (const p of pc) delete p._v;
  pieces.sort((a, b) => a[0].t - b[0].t);
  return pieces;
}

// ------------------------------------------------------------------------------------------------ rise/set curves

/** Points of the Earth's outline (Sun on the horizon) at time t where g(θ) = 0, θ sampled then bisected. */
function outlineRoots(E, g, n = 360) {
  const roots = [];
  let th0 = 0, g0 = g(0);
  for (let i = 1; i <= n; i++) {
    const th1 = TWO_PI * i / n, g1 = g(th1);
    if (g0 * g1 < 0) {
      let lo = th0, hi = th1, glo = g0;
      for (let k = 0; k < 40; k++) { const mid = 0.5 * (lo + hi), gm = g(mid); if (gm * glo <= 0) hi = mid; else { lo = mid; glo = gm; } }
      roots.push(0.5 * (lo + hi));
    }
    th0 = th1; g0 = g1;
  }
  return roots;
}

function outlinePoint(E, th) {
  const xi = Math.cos(th), eta = E.rho1 * Math.sin(th);
  const p = planeToLatLon(xi, eta, E, true);
  return p ? { lat: p.lat, lon: p.lon, xi, eta } : null;
}

/**
 * Sample fn(t) → [p0|null, p1|null, ...] (K branches) over [tA, tB] with cosine spacing (dense at both ends) and
 * recursive refinement where a branch jumps by more than maxGap degrees or appears/disappears. Returns K arrays of
 * points/nulls in time order.
 */
function traceBranches(tA, tB, K, fn, { n = 80, maxGap = 0.45, minDt = 0.05 / 3600, minDtEdge = 0.02 / 3600 } = {}) {
  const out = Array.from({ length: K }, () => []);
  const push = (ps) => ps.forEach((p, k) => out[k].push(p));
  const needs = (pa, pb) => pa.some((a, k) => { const b = pb[k]; return (a && b) ? angDist(a, b) > maxGap : (!a !== !b); });
  const refine = (ta, pa, tb, pb, depth) => {
    if (depth > 24) return;
    if (!needs(pa, pb)) return;
    const edgeOnly = pa.every((a, k) => !(a && pb[k]) || angDist(a, pb[k]) <= maxGap);
    if (tb - ta < (edgeOnly ? minDtEdge : minDt)) return;
    const tm = 0.5 * (ta + tb), pm = fn(tm);
    refine(ta, pa, tm, pm, depth + 1);
    push(pm);
    refine(tm, pm, tb, pb, depth + 1);
  };
  let tPrev = tA, pPrev = fn(tA);
  push(pPrev);
  for (let i = 1; i <= n; i++) {
    const t = tA + (tB - tA) * (1 - Math.cos(Math.PI * i / n)) / 2, p = fn(t);
    refine(tPrev, pPrev, t, p, 0);
    push(p);
    tPrev = t; pPrev = p;
  }
  return out;
}
const segmentsOf = (arr, breakGap = 3) => {
  const segs = []; let cur = [];
  for (const p of arr) {
    if (p && cur.length && angDist(cur[cur.length - 1], p) > breakGap) { if (cur.length > 1) segs.push(cur); cur = []; }
    if (p) cur.push(p); else { if (cur.length > 1) segs.push(cur); cur = []; }
  }
  if (cur.length > 1) segs.push(cur);
  return segs;
};
const stamp = (p, model, t) => { if (p) { p.t = t; p.jdUT = model.jdUT(t); } return p; };
const relAngle = (th, phiC) => { let r = th - phiC; r = ((r + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI; return r; };

/**
 * Curves where the eclipse begins or ends at sunrise/sunset: intersection of the penumbral cone's edge with the
 * Earth's outline (terminator), traced from P1 to P4. Returns closed loops (arrays of points).
 */
function riseSetCurves(model) {
  const c = model.contacts;
  if (c.P1 === null || c.P4 === null) return [];
  const intervals = (c.P2 !== null && c.P3 !== null) ? [[c.P1, c.P2], [c.P3, c.P4]] : [[c.P1, c.P4]];
  const E = {};
  const at = (t) => {
    model.at(t, E);
    const g = (th) => {
      const xi = Math.cos(th), s = Math.sin(th), eta = E.rho1 * s;
      const L1 = E.l1 + E.rho2 * s * E.sdd * E.tanf1;   // ζ on the outline = −ρ2 sinθ sdd
      return (E.x - xi) ** 2 + (E.y - eta) ** 2 - L1 * L1;
    };
    // the shadow edge crosses the outline around the outline point nearest the axis (θn): bracket the two roots
    // on either side of θn and bisect (robust right up to the tangencies at P1..P4)
    const phiC = Math.atan2(E.y / E.rho1, E.x);
    const thn = outlineDistance(E.x, E.y, E.rho1).theta;
    let roots = [thn, thn];
    if (g(thn) < 0) {
      roots = [-1, 1].map((sg) => {
        let d = 0.01;
        while (g(thn + sg * d) < 0 && d < Math.PI) d *= 2;
        let lo = thn, hi = thn + sg * d;
        for (let k = 0; k < 52; k++) { const mid = 0.5 * (lo + hi); if (g(mid) < 0) lo = mid; else hi = mid; }
        return 0.5 * (lo + hi);
      });
    }
    const rel = roots.slice(0, 2).map((th) => ({ th, r: relAngle(th, phiC) })).sort((p, q) => p.r - q.r);
    return [stamp(outlinePoint(E, rel[0].th), model, t), stamp(outlinePoint(E, rel[1].th), model, t)];
  };
  const loops = [];
  for (const [ta, tb] of intervals) {
    const [minus, plus] = traceBranches(ta, tb, 2, at, { n: 60 });
    const loop = [...minus.filter(Boolean).reverse(), ...plus.filter(Boolean)];
    if (loop.length > 2) loops.push(loop);
  }
  for (const lp of loops) for (const p of lp) delete p._v;
  return loops;
}

/**
 * Curves where maximum eclipse occurs at sunrise/sunset: outline points with u·a + v·b = 0 inside the penumbra.
 */
function maxRiseSetCurves(model) {
  const c = model.contacts;
  if (c.P1 === null || c.P4 === null) return [];
  const E = {};
  const at = (t) => {
    model.at(t, E);
    const state = (th) => {
      const xi = Math.cos(th), s = Math.sin(th), eta = E.rho1 * s, zeta = -E.rho2 * s * E.sdd;
      const a = E.dx - E.dmu * (zeta * E.cd - eta * E.sd), b = E.dy - (E.dmu * xi * E.sd - zeta * E.dd);
      const u = E.x - xi, v = E.y - eta;
      return { h: u * a + v * b, m2: u * u + v * v, L1: E.l1 - zeta * E.tanf1 };
    };
    const roots = outlineRoots(E, (th) => state(th).h, 72);
    const phiC = Math.atan2(E.y / E.rho1, E.x);
    const found = [null, null];
    for (const th of roots) {
      const st = state(th);
      if (st.m2 > st.L1 * st.L1) continue;
      found[relAngle(th, phiC) >= 0 ? 0 : 1] = stamp(outlinePoint(E, th), model, t);
    }
    return found;
  };
  const br = traceBranches(c.P1, c.P4, 2, at, { n: 150 });
  const segs = [...segmentsOf(br[0]), ...segmentsOf(br[1])];
  for (const sg of segs) for (const p of sg) delete p._v;
  return segs;
}

// ------------------------------------------------------------------------------------------------ central line

function centralPoint(model, t, E = {}) {
  model.at(t, E);
  const p = planeToLatLon(E.x, E.y, E);
  if (!p) return null;
  return { lat: p.lat, lon: p.lon };
}

/** Path width (km) at central-line time t: distances to both limits measured perpendicular to the track. */
function pathWidthAt(model, t, guesses = null) {
  const E = {};
  const c = centralPoint(model, t, E);
  if (!c) return null;
  const dt = 10 / 3600;
  const ca = centralPoint(model, t - dt), cb = centralPoint(model, t + dt);
  if (!ca || !cb) return null;
  const cv = geoEcef(c.lat, c.lon);
  const av = geoEcef(ca.lat, ca.lon), bv = geoEcef(cb.lat, cb.lon);
  let g = [bv[0] - av[0], bv[1] - av[1], bv[2] - av[2]];
  const gn = Math.hypot(...g); g = g.map((q) => q / gn);
  let total = 0;
  for (const side of [+1, -1]) {
    let guess = guesses ? guesses[side > 0 ? 0 : 1] : null;
    const f = (tt) => {
      const p = limitPoint(model.at(tt, E), side, TARGETS.umbra, guess);
      if (!p) return null;
      guess = p.N;
      if (guesses) guesses[side > 0 ? 0 : 1] = p.N;
      const v = geoEcef(p.lat, p.lon);
      return { s: (v[0] - cv[0]) * g[0] + (v[1] - cv[1]) * g[1] + (v[2] - cv[2]) * g[2], v };
    };
    let t0 = t, f0 = f(t0);
    if (!f0) return null;
    let t1 = t + 20 / 3600, f1 = f(t1);
    if (!f1) { t1 = t - 20 / 3600; f1 = f(t1); }
    if (!f1) return null;
    for (let i = 0; i < 12 && Math.abs(f1.s) > 1e-4; i++) {
      const tn = t1 - f1.s * (t1 - t0) / (f1.s - f0.s);
      const fn = f(tn);
      if (!fn) break;
      t0 = t1; f0 = f1; t1 = tn; f1 = fn;
    }
    const v = f1.v;
    total += Math.hypot(v[0] - cv[0], v[1] - cv[1], v[2] - cv[2]);
  }
  return total;
}

/**
 * Path width (km) at every central-line point from the traced limit polylines: distance from the central point to
 * where each limit crosses the plane through it perpendicular to the track (linear interpolation between limit
 * vertices; ≲ 0.3 km from the exact pathWidthAt). Sets p.width (null where a limit is missing).
 */
function widthsFromLimits(centralSegs, umbra) {
  // flatten each limit into vertices {P (ECEF km), t, seg}
  const lim = [umbra.north, umbra.south].map((segs) => {
    const arr = [];
    segs.forEach((sg, si) => sg.forEach((q) => arr.push({ P: geoEcef(q.lat, q.lon), t: q.t, seg: si })));
    return arr;
  });
  for (const seg of centralSegs) {
    const V = seg.map((p) => geoEcef(p.lat, p.lon));
    for (let i = 0; i < seg.length; i++) {
      const a = V[Math.max(0, i - 1)], b = V[Math.min(seg.length - 1, i + 1)], c = V[i];
      let g = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const gl = Math.hypot(g[0], g[1], g[2]);
      if (!(gl > 0)) { seg[i].width = null; continue; }
      g = [g[0] / gl, g[1] / gl, g[2] / gl];
      let total = 0;
      for (let sd = 0; sd < 2; sd++) {
        const L = lim[sd];
        if (!L.length) { total = null; break; }
        // vertex nearest in time, then look for the crossing in a window around it
        let k0 = 0, dmin = Infinity;
        for (let k = 0; k < L.length; k++) { const dd = Math.abs(L[k].t - seg[i].t); if (dd < dmin) { dmin = dd; k0 = k; } }
        let best = Infinity;
        for (let k = Math.max(1, k0 - 80); k < Math.min(L.length, k0 + 80); k++) {
          if (L[k].seg !== L[k - 1].seg) continue;
          const P0 = L[k - 1].P, P1 = L[k].P;
          const s0 = (P0[0] - c[0]) * g[0] + (P0[1] - c[1]) * g[1] + (P0[2] - c[2]) * g[2];
          const s1 = (P1[0] - c[0]) * g[0] + (P1[1] - c[1]) * g[1] + (P1[2] - c[2]) * g[2];
          if (s0 * s1 > 0 || s0 === s1) continue;
          const f = s0 / (s0 - s1);
          const dist = Math.hypot(P0[0] + (P1[0] - P0[0]) * f - c[0], P0[1] + (P1[1] - P0[1]) * f - c[1], P0[2] + (P1[2] - P0[2]) * f - c[2]);
          if (dist < best) best = dist;
        }
        if (best > 3000) { total = null; break; }
        total += best;
      }
      seg[i].width = total;
    }
  }
}

function geoEcef(lat, lon) {   // km, WGS84, h = 0
  const la = lat * DEG, lo = lon * DEG, s = Math.sin(la), c = Math.cos(la);
  const N = EARTH_RADIUS_KM / Math.sqrt(1 - E2 * s * s);
  return [N * c * Math.cos(lo), N * c * Math.sin(lo), N * (1 - E2) * s];
}

// ------------------------------------------------------------------------------------------------ public geometry

/**
 * Map geometry of a solar eclipse. All curves are arrays of segments; a segment is an array of points
 * {lat, lon, jdUT, t} (consecutive points ≤ ~0.5° apart, so they can be drawn as 3D polylines; longitudes are
 * wrapped to [−180, 180) — use splitAntimeridian() for 2D maps).
 * @param {object} eclipse  eclipse-search solar eclipse object (or a solarModel)
 * @param {{contours?: number[], widths?: boolean}} [opts] contours: magnitudes of iso-magnitude curves
 *   (default [0.2, 0.4, 0.6, 0.8]); widths: compute path width for every central-line point (default true)
 * @returns {{
 *   kind, central, contacts: {P1..P4, U1..U4, C1, C2} JD UT (null if none),
 *   greatest: {lat, lon, jdUT, sunAlt, duration (s), width (km)|null, magnitude, local},
 *   centralLine: [[{lat, lon, jdUT, t, duration, width, sunAlt, kind}]],
 *   umbra: {north, south} (path limits, segments), penumbra: {north, south} (limits of the partial zone),
 *   riseSet: closed loops where the eclipse begins/ends at sunrise/sunset,
 *   maxRiseSet: segments where maximum eclipse is at sunrise/sunset,
 *   contours: [{magnitude, north, south}], ms }
 */
export function solarGeometry(eclipse, { contours = [0.2, 0.4, 0.6, 0.8], widths = true } = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const model = solarModel(eclipse);
  const c = model.contacts;
  const e = model.eclipse;
  const out = {
    kind: e.kind, central: e.central, contacts: model.times,
    greatest: null, centralLine: [], umbra: { north: [], south: [] }, penumbra: { north: [], south: [] },
    riseSet: [], maxRiseSet: [], contours: [],
  };
  if (c.P1 === null || c.P4 === null) return out;

  // central line
  if (c.C1 !== null && c.C2 !== null) {
    const E = {};
    const eps = 1e-7;
    out.centralLine = traceCurve(model, c.C1 + eps, c.C2 - eps, (t) => centralPoint(model, t, E), { step: 1 / 60, maxGap: 0.4 });
    for (const seg of out.centralLine) {
      for (const p of seg) {
        model.at(p.t, E);
        const z = zetaAt(E.x, E.y, E) ?? 0;
        const L2 = E.l2 - z * E.tanf2;
        p.kind = L2 < 0 ? 'total' : 'annular';
        p.sunAlt = Math.asin(Math.max(-1, Math.min(1, z))) * RAD;
        p.duration = centralDuration(model, p.lat, p.lon);
      }
    }
  }
  // limits
  if (c.U1 !== null && c.U4 !== null) out.umbra = maxCurve(model, TARGETS.umbra, c.U1, c.U4, { hMax: 0.4 * DEG });
  if (widths && out.centralLine.length) widthsFromLimits(out.centralLine, out.umbra);
  out.penumbra = maxCurve(model, TARGETS.penumbra, c.P1, c.P4);
  out.riseSet = riseSetCurves(model);
  out.maxRiseSet = maxRiseSetCurves(model);
  for (const M of contours) {
    const cv = maxCurve(model, TARGETS.magnitude(M), c.P1, c.P4);
    out.contours.push({ magnitude: M, ...cv });
  }
  // greatest eclipse
  if (e.lat !== null && e.lat !== undefined) {
    const local = localCircumstances(model, e.lat, e.lon);
    out.greatest = {
      lat: e.lat, lon: e.lon, jdUT: e.jdUT_max ?? model.jdUT(model.tg), sunAlt: e.sunAlt,
      magnitude: e.magnitude, duration: local.duration,
      width: e.central && c.U1 !== null ? pathWidthAt(model, model.tg) : null, local,
    };
  }
  out.ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return out;
}

/**
 * Circumstances at the point of greatest eclipse only (cheap subset of solarGeometry().greatest, ~0.3 ms):
 * {lat, lon, jdUT, sunAlt, magnitude, duration (s of totality/annularity there, null if not central),
 * width (km, perpendicular to the track at greatest eclipse, null if not central)} or null when there is no point.
 */
export function greatestEclipseCircumstances(eclipse) {
  const model = solarModel(eclipse);
  const e = model.eclipse;
  if (e.lat === null || e.lat === undefined) return null;
  const local = localCircumstances(model, e.lat, e.lon);
  return {
    lat: e.lat, lon: e.lon, jdUT: e.jdUT_max ?? model.jdUT(model.tg), sunAlt: e.sunAlt, magnitude: e.magnitude,
    duration: e.central ? local.duration : null,
    width: e.central && model.contacts.U1 !== null ? pathWidthAt(model, model.tg) : null,
  };
}

// ------------------------------------------------------------------------------------------------ instantaneous shadow

/** Boundary of (shadow disc ∩ Earth's outline) in the plane at elements E; which 1 = penumbra, 2 = umbra. */
function clippedShadow(E, which, N) {
  const tanf = which === 1 ? E.tanf1 : E.tanf2, l = which === 1 ? E.l1 : E.l2;
  const inside = (xi, eta) => xi * xi + (eta / E.rho1) ** 2 < 1;
  const circ = (th) => {        // point of the shadow edge at angle th (radius depends on ζ there)
    let L = Math.abs(l), xi = 0, eta = 0;
    for (let k = 0; k < 3; k++) {
      xi = E.x + L * Math.cos(th); eta = E.y + L * Math.sin(th);
      const z = zetaAt(xi, eta, E) ?? 0;
      L = Math.abs(l - z * tanf);
    }
    return [xi, eta];
  };
  const pts = [];
  for (let i = 0; i < N; i++) { const th = TWO_PI * i / N; const p = circ(th); pts.push({ th, p, in: inside(p[0], p[1]) }); }
  const nIn = pts.filter((q) => q.in).length;
  if (nIn === 0) {
    // the shadow edge never crosses into the disc: either no overlap, or (impossible here) disc inside shadow
    return [];
  }
  if (nIn === N) return [pts.map((q) => q.p)];
  const crossAngle = (a, b) => {   // bisect between angles a (state sa) and b
    const sa = inside(...circ(a));
    let lo = a, hi = b;
    for (let k = 0; k < 30; k++) { const mid = 0.5 * (lo + hi); if (inside(...circ(mid)) === sa) lo = mid; else hi = mid; }
    return 0.5 * (lo + hi);
  };
  // start right after an outside→inside transition
  let s0 = 0;
  for (let i = 0; i < N; i++) if (!pts[i].in && pts[(i + 1) % N].in) { s0 = i; break; }
  const poly = [];
  const inShadow = (xi, eta) => {
    const z = zetaAt(xi, eta, E, true);
    return Math.hypot(xi - E.x, eta - E.y) < Math.abs(l - z * tanf);
  };
  let i = s0;
  // entry crossing
  let thA = pts[i].th, thB = pts[(i + 1) % N].th; if (thB < thA) thB += TWO_PI;
  poly.push(circ(crossAngle(thA, thB)));
  for (let k = 1; k <= N; k++) {
    const j = (s0 + k) % N, jn = (s0 + k + 1) % N;
    if (pts[j].in) poly.push(pts[j].p);
    if (pts[j].in && !pts[jn].in) {
      let a = pts[j].th, b = pts[jn].th; if (b < a) b += TWO_PI;
      const exitP = circ(crossAngle(a, b));
      poly.push(exitP);
      // find next entry
      let m = k + 1;
      while (m <= N + 1 && !( !pts[(s0 + m) % N].in && pts[(s0 + m + 1) % N].in)) m++;
      const e0 = (s0 + m) % N, e1 = (s0 + m + 1) % N;
      let ea = pts[e0].th, eb = pts[e1].th; if (eb < ea) eb += TWO_PI;
      const entryP = circ(crossAngle(ea, eb));
      // walk the outline from exitP to entryP along the arc inside the shadow
      const phA = Math.atan2(exitP[1] / E.rho1, exitP[0]);
      let phB = Math.atan2(entryP[1] / E.rho1, entryP[0]);
      let d = phB - phA; d = ((d % TWO_PI) + TWO_PI) % TWO_PI;          // ccw sweep
      const midCcw = phA + d / 2;
      if (!inShadow(Math.cos(midCcw), E.rho1 * Math.sin(midCcw))) d -= TWO_PI;   // go clockwise instead
      const steps = Math.max(2, Math.ceil(Math.abs(d) / (2 * DEG)));
      for (let q = 1; q < steps; q++) { const ph = phA + d * q / steps; poly.push([Math.cos(ph), E.rho1 * Math.sin(ph)]); }
      poly.push(entryP);
      if (m > N) break;
      k = m;   // continue after the entry
    }
  }
  return [poly];
}

/**
 * Instantaneous shadow on the Earth at a given time.
 * @param {object} eclipse  eclipse-search solar eclipse object (or a solarModel)
 * @param {number} jdUT
 * @param {{segments?: number}} [opts] points on the shadow circles (default 96)
 * @returns {{jdUT, inRange: boolean (P1 ≤ t ≤ P4), axis: {lat, lon}|null (sub-shadow point),
 *   umbra: [[{lat, lon}]], penumbra: [[{lat, lon}]] (closed polygons, clipped by the terminator),
 *   umbraKind: 'total'|'annular', l1, l2, x, y}}
 */
export function shadowAt(eclipse, jdUT, { segments = 96 } = {}) {
  const model = solarModel(eclipse);
  const t = model.hours(jdUT);
  const out = { jdUT, t, inRange: false, axis: null, umbra: [], penumbra: [], umbraKind: 'total' };
  if (Math.abs(t) > model.span) return out;
  const E = model.at(t);
  const c = model.contacts;
  out.inRange = c.P1 !== null && t >= c.P1 && t <= c.P4;
  out.x = E.x; out.y = E.y; out.l1 = E.l1; out.l2 = E.l2;
  const ax = planeToLatLon(E.x, E.y, E);
  out.axis = ax ? { lat: ax.lat, lon: ax.lon } : null;
  const toLL = (poly) => poly.map(([xi, eta]) => { const p = planeToLatLon(xi, eta, E, true); return p ? { lat: p.lat, lon: p.lon } : null; }).filter(Boolean);
  if (out.inRange) {
    out.penumbra = clippedShadow(E, 1, segments).map(toLL).filter((p) => p.length > 2);
    const zc = ax ? ax.zeta : 0;
    out.umbraKind = E.l2 - zc * E.tanf2 < 0 ? 'total' : 'annular';
    out.umbra = clippedShadow(E, 2, Math.max(48, segments >> 1)).map(toLL).filter((p) => p.length > 2);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ helpers

/**
 * Apparent geocentric Sun and Moon positions in the Earth-fixed frame (ECEF: +X lon 0, +Y lon 90°E, +Z north),
 * in Earth equatorial radii — for the globe shader's per-pixel eclipse shading.
 * @param {number} jdUT @param {number} [deltaT] seconds (default time.deltaT)
 * @returns {{sun: number[], moon: number[]}}
 */
export function sunMoonEcef(jdUT, deltaT) {
  const dT = deltaT ?? deltaTFn(jdUT);
  const jdTT = jdUT + dT / 86400;
  const { S, M } = sunMoonVectors(jdTT);
  const R = rotZ(gast(jdUT, jdTT) * DEG);
  return { sun: mulMV(R, S), moon: mulMV(R, M) };
}

/**
 * Split a polyline of {lat, lon} at the ±180° meridian for 2D (equirectangular) drawing.
 * Inserts interpolated points on the meridian. @returns {object[][]}
 */
export function splitAntimeridian(points) {
  const out = [];
  let cur = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (cur.length) {
      const q = cur[cur.length - 1];
      const dl = p.lon - q.lon;
      if (Math.abs(dl) > 180) {
        const s = dl > 0 ? -1 : 1;              // crossing direction: q.lon → ±180
        const lonQ = s * 180, lonP = -s * 180;
        const span = (lonQ - q.lon) + (p.lon - lonP);
        const f = span === 0 ? 0.5 : (lonQ - q.lon) / span;
        const lat = q.lat + (p.lat - q.lat) * f;
        cur.push({ lat, lon: lonQ });
        out.push(cur);
        cur = [{ lat, lon: lonP }];
      }
    }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}
