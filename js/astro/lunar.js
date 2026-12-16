// lunar.js — lunar eclipses: precise contacts and phase durations, local circumstances (Moon altitude at each
// contact, moonrise/moonset during the eclipse, which phases are visible), NASA-style visibility geometry
// (Moon-on-the-horizon curves at P1 … P4, sub-lunar points, visibility regions) and the Moon's position in
// Earth's shadow at any instant (for drawing the eclipsed Moon). Pure ES module, no DOM — testable in Node.
//
// Conventions (as the rest of js/astro): degrees, JD UT for everything public (jdTT = jdUT + ΔT/86400 with the
// eclipse's own ΔT, eclipse.deltaT), east longitudes in [−180, 180), geodetic WGS84 latitudes for places.
// Shadow: Danjon's rule like NASA's Five Millennium Canon (eclipse-search.js shadowRadii; opts.shadowRule
// 'chauvenet' for the older 2 % rule). Umbral magnitude = (Ru + s☾ − δ)/(2 s☾), penumbral = (Rp + s☾ − δ)/(2 s☾),
// δ = geocentric angular distance of the Moon's centre from the shadow axis (anti-solar direction).
// Contacts are geocentric instants (the same for every observer). Visibility = topocentric altitude of the Moon's
// CENTRE above `horizon` (default 0°, geometric, no refraction — NASA's maps); {refraction:true} uses the
// apparent altitude (Sæmundsson, coords.js), which makes the Moon visible ~0.5° longer.

import { moonGeocentricJ2000, MOON_K } from './moon.js';
import { sunMoonVectors } from './besselian.js';
import { eclJ2000ToEqDate, mulMV, rotZ, norm, dot, toSpherical, DEG, RAD, EARTH_RADIUS_KM } from './frames.js';
import { deltaT as deltaTFn, deltaTUncertainty, gast, norm180, norm360 } from './time.js';
import { lunarEclipseContacts, shadowRadii } from './eclipse-search.js';
import { geodeticToEcef, refraction as refractionFn, positionAngle } from './coords.js';
import { obscurationFromRadii, splitAntimeridian } from './solar.js';

export const CONTACT_NAMES = ['P1', 'U1', 'U2', 'U3', 'U4', 'P4'];
const wrapLon = (l) => { const w = norm180(l); return w >= 180 ? w - 360 : w; };

// ------------------------------------------------------------------------------------------------ circumstances

const CACHE = new WeakMap();

/**
 * Precise geocentric circumstances of a lunar eclipse (cached per eclipse object).
 * @param {object} eclipse lunar eclipse from eclipse-search.js (or the result of this function)
 * @returns {{isLunarCircumstances:true, eclipse, kind, deltaT, deltaTsigma, saros, gamma,
 *   umbralMagnitude, penumbralMagnitude, max:number (JD UT), contacts:{P1,U1,U2,U3,U4,P4} (JD UT|null),
 *   contactsTT, durations:{penumbral, partial, total} (minutes), phases:[{name, start, end}],
 *   subLunarMax:{lat, lon}, shadowMax: moonShadowAt(max)}}
 */
export function lunarCircumstances(eclipse, opts = {}) {
  if (eclipse?.isLunarCircumstances) return eclipse;
  if (!eclipse || eclipse.type !== 'lunar') throw new Error('lunarCircumstances: not a lunar eclipse');
  if (!opts.shadowRule && CACHE.has(eclipse)) return CACHE.get(eclipse);
  const c = lunarEclipseContacts(eclipse, opts);      // full-precision Newton on each contact (≪ 1 s)
  const contacts = {}, contactsTT = {};
  for (const k of CONTACT_NAMES) { contacts[k] = c.ut[k]; contactsTT[k] = c[k]; }
  const span = (a, b) => (contacts[a] !== null && contacts[b] !== null ? (contacts[b] - contacts[a]) * 1440 : 0);
  const phases = [];
  if (contacts.P1 !== null) phases.push({ name: 'penumbral', start: contacts.P1, end: contacts.P4 });
  if (contacts.U1 !== null) phases.push({ name: 'partial', start: contacts.U1, end: contacts.U4 });
  if (contacts.U2 !== null) phases.push({ name: 'total', start: contacts.U2, end: contacts.U3 });
  const rule = opts.shadowRule ?? eclipse.shadowRule;
  const res = {
    isLunarCircumstances: true, eclipse, kind: eclipse.kind, type: 'lunar',
    deltaT: eclipse.deltaT, deltaTsigma: eclipse.deltaTsigma ?? deltaTUncertainty(eclipse.jdUT_max),
    saros: eclipse.saros, gamma: eclipse.gamma, shadowRule: rule,
    umbralMagnitude: eclipse.umbralMagnitude, penumbralMagnitude: eclipse.penumbralMagnitude,
    max: eclipse.jdUT_max, contacts, contactsTT,
    durations: { penumbral: span('P1', 'P4'), partial: span('U1', 'U4'), total: span('U2', 'U3') },
    phases,
  };
  res.shadowMax = moonShadowAt(eclipse.jdUT_max, { deltaT: eclipse.deltaT, shadowRule: rule });
  res.subLunarMax = { lat: res.shadowMax.subLunar.lat, lon: res.shadowMax.subLunar.lon };
  if (!opts.shadowRule) CACHE.set(eclipse, res);
  return res;
}

/** Phase name at jdUT for prepared circumstances: 'none' | 'penumbral' | 'partial' | 'total'. */
export function phaseAt(L, jdUT) {
  const c = L.contacts;
  if (c.P1 === null || jdUT < c.P1 || jdUT > c.P4) return 'none';
  if (c.U2 !== null && jdUT >= c.U2 && jdUT <= c.U3) return 'total';
  if (c.U1 !== null && jdUT >= c.U1 && jdUT <= c.U4) return 'partial';
  return 'penumbral';
}

// ------------------------------------------------------------------------------------------------ Moon geometry

/** Apparent geocentric Moon in ECEF (Earth equatorial radii) at jdUT; same vectors as eclipse-search / besselian. */
export function moonEcef(jdUT, deltaT, { fast = false } = {}) {
  const dT = deltaT ?? deltaTFn(jdUT);
  const jdTT = jdUT + dT / 86400;
  const m = moonGeocentricJ2000(jdTT, { fast });
  const v = mulMV(eclJ2000ToEqDate(jdTT), [m[0] / EARTH_RADIUS_KM, m[1] / EARTH_RADIUS_KM, m[2] / EARTH_RADIUS_KM]);
  return mulMV(rotZ(gast(jdUT, jdTT) * DEG), v);
}

/** Sub-lunar point (geocentric latitude = declination, east longitude) of an ECEF Moon vector. */
export function subPoint(M) {
  const s = toSpherical(M);
  return { lat: s.lat, lon: wrapLon(s.lon) };
}

/** Observer constants: WGS84 position (Earth radii) and geodetic unit normal / east / north. */
function obsFrame(lat, lon, height = 0) {
  const P = geodeticToEcef(lat, lon, height).map((x) => x / EARTH_RADIUS_KM);
  const p = lat * DEG, l = lon * DEG, sp = Math.sin(p), cp = Math.cos(p), sl = Math.sin(l), cl = Math.cos(l);
  return { lat, lon, P, n: [cp * cl, cp * sl, sp], e: [-sl, cl, 0], N: [-sp * cl, -sp * sl, cp] };
}

/** Topocentric (geometric) altitude/azimuth of an ECEF Moon vector M (Earth radii) for an observer frame o. */
function altAzOf(M, o) {
  const d = [M[0] - o.P[0], M[1] - o.P[1], M[2] - o.P[2]];
  const r = norm(d);
  const alt = Math.asin(Math.max(-1, Math.min(1, dot(d, o.n) / r))) * RAD;
  const az = norm360(Math.atan2(dot(d, o.e), dot(d, o.N)) * RAD);
  return { alt, az, dist: r };
}

/** True (geometric) altitude at which the apparent centre is at `horizon` (solves h + R(h) = horizon). */
function trueHorizon(horizon, refraction) {
  if (!refraction) return horizon;
  let h = horizon - 0.5;
  for (let i = 0; i < 8; i++) h = horizon - refractionFn(h);
  return h;
}

/**
 * Moon position relative to Earth's shadow at an instant (geocentric; for drawing the eclipsed Moon).
 * @param {number} jdUT
 * @param {{deltaT?:number, shadowRule?:'danjon'|'chauvenet', observer?:{lat, lon, height?}}} [opts]
 * @returns {{jdUT, jdTT, deltaT, offset, umbraRadius, penumbraRadius, moonRadius (degrees, geocentric),
 *   offsetMoonRadii, umbraMoonRadii, penumbraMoonRadii, pa, shadowX, shadowY, umbralMagnitude, penumbralMagnitude,
 *   umbralFraction, penumbralFraction, phase, moon:{ra, dec}, shadow:{ra, dec}, subLunar:{lat, lon}, moonEcef,
 *   observer?:{alt, az, altApparent, parallacticAngle, zenithAngle}}}
 *   pa = position angle of the SHADOW CENTRE seen from the Moon's centre (N through E, degrees);
 *   shadowX/shadowY = shadow centre relative to the Moon's centre in Moon radii (x toward celestial east, y north).
 *   phase: 'none' | 'penumbral' | 'partial' | 'total' by the Moon's disc (umbral/penumbral magnitude > 0 / ≥ 1).
 *   observer.parallacticAngle q = position angle of the zenith at the Moon; draw zenith-up by rotating position
 *   angles by −q: a feature at position angle p sits at angle (p − q) from "up", counter-clockwise (toward the
 *   observer's left = east) as seen on the sky. zenithAngle = pa − q for the shadow centre.
 */
export function moonShadowAt(jdUT, { deltaT, shadowRule, observer } = {}) {
  const dT = deltaT ?? deltaTFn(jdUT);
  const jdTT = jdUT + dT / 86400;
  const { S, M } = sunMoonVectors(jdTT);                // apparent geocentric, EQDATE, Earth radii
  const Sd = norm(S), Md = norm(M);
  const R = shadowRadii(Md, Sd, shadowRule);            // radians
  const a = [-S[0] / Sd, -S[1] / Sd, -S[2] / Sd], u = [M[0] / Md, M[1] / Md, M[2] / Md];
  const cr = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]];
  const delta = Math.atan2(norm(cr), dot(u, a));        // radians
  const ms = toSpherical(M), ss = toSpherical(a);
  const pa = positionAngle(ms.lon, ms.lat, ss.lon, ss.lat);
  const sM = R.moon;
  const umbral = (R.umbra + sM - delta) / (2 * sM), penumbral = (R.penumbra + sM - delta) / (2 * sM);
  const th = gast(jdUT, jdTT);
  const Mecef = mulMV(rotZ(th * DEG), M);
  const out = {
    jdUT, jdTT, deltaT: dT,
    offset: delta * RAD, umbraRadius: R.umbra * RAD, penumbraRadius: R.penumbra * RAD, moonRadius: sM * RAD,
    moonParallax: R.piM * RAD,
    offsetMoonRadii: delta / sM, umbraMoonRadii: R.umbra / sM, penumbraMoonRadii: R.penumbra / sM,
    pa, shadowX: Math.sin(pa * DEG) * delta / sM, shadowY: Math.cos(pa * DEG) * delta / sM,
    umbralMagnitude: umbral, penumbralMagnitude: penumbral,
    umbralFraction: obscurationFromRadii(sM, R.umbra, delta),
    penumbralFraction: obscurationFromRadii(sM, R.penumbra, delta),
    phase: umbral >= 1 ? 'total' : umbral > 0 ? 'partial' : penumbral > 0 ? 'penumbral' : 'none',
    moon: { ra: ms.lon, dec: ms.lat, dist_km: Md * EARTH_RADIUS_KM }, shadow: { ra: ss.lon, dec: ss.lat },
    subLunar: subPoint(Mecef), moonEcef: Mecef,
  };
  if (observer) {
    const o = obsFrame(observer.lat, observer.lon, observer.height ?? 0);
    const h = altAzOf(Mecef, o);
    // parallactic angle from the topocentric hour angle/declination (≈ geocentric; < 0.1° difference)
    const H = norm180(th + observer.lon - ms.lon) * DEG, d = ms.lat * DEG, p = observer.lat * DEG;
    const q = Math.atan2(Math.sin(H), Math.tan(p) * Math.cos(d) - Math.sin(d) * Math.cos(H)) * RAD;
    out.observer = {
      alt: h.alt, az: h.az, altApparent: h.alt + refractionFn(h.alt),
      parallacticAngle: q, zenithAngle: norm360(pa - q),
    };
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ local

/** Roots of f on [a, b] by scanning with `step` and bisection to `tol` (days). */
function roots(f, a, b, step, tol = 1e-6) {
  const out = [];
  const n = Math.max(1, Math.ceil((b - a) / step));
  let t0 = a, f0 = f(a);
  for (let i = 1; i <= n; i++) {
    const t1 = i === n ? b : a + (b - a) * i / n, f1 = f(t1);
    if ((f0 < 0) !== (f1 < 0)) {
      let lo = t0, hi = t1, flo = f0;
      while (hi - lo > tol) {
        const m = (lo + hi) / 2, fm = f(m);
        if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m;
      }
      out.push({ t: (lo + hi) / 2, rising: f1 > f0 });
    }
    t0 = t1; f0 = f1;
  }
  return out;
}

/**
 * Local circumstances of a lunar eclipse for a place.
 * @param {object} eclipse lunar eclipse (eclipse-search) or lunarCircumstances result
 * @param {number} lat geodetic latitude  @param {number} lon east longitude  @param {number} [height=0] metres
 * @param {{refraction?:boolean, horizon?:number}} [opts] horizon = altitude of the Moon's centre counted as
 *   "visible" (deg, default 0); refraction: compare the apparent (refracted) altitude
 * @returns {{lat, lon, height, kind, deltaT, deltaTsigma, contacts:{P1..P4: {jdUT, alt, az, altApparent, visible}|null},
 *   max:{jdUT, alt, az, altApparent, visible}, events:[{type:'rise'|'set', jdUT, phase, az}], moonrise, moonset (first
 *   rise/set JD UT during P1..P4 or null), intervals:[[start, end]] (Moon up, JD UT, within P1..P4),
 *   visibleKind ('total'|'partial'|'penumbral'|'none'), visibility ('total visible'|'partial only'|'penumbral only'|
 *   'not visible'), visible, entire (whole P1..P4 visible), totalityEntire, visibleDuration (min), best:{jdUT, alt, az,
 *   phase, umbralMagnitude, penumbralMagnitude}|null}}
 */
export function localCircumstances(eclipse, lat, lon, height = 0, { refraction = false, horizon = 0 } = {}) {
  const L = lunarCircumstances(eclipse);
  const o = obsFrame(lat, lon, height);
  const dT = L.deltaT;
  const h0 = trueHorizon(horizon, refraction);
  const at = (jd, fast = false) => {
    const r = altAzOf(moonEcef(jd, dT, { fast }), o);
    r.altApparent = r.alt + refractionFn(r.alt);
    r.visible = r.alt > h0;
    return r;
  };
  const pt = (jd) => (jd === null ? null : { jdUT: jd, ...at(jd), phase: phaseAt(L, jd) });
  const contacts = {};
  for (const k of CONTACT_NAMES) contacts[k] = pt(L.contacts[k]);
  const max = pt(L.max);
  const { P1, P4 } = L.contacts;
  const f = (jd) => altAzOf(moonEcef(jd, dT, { fast: true }), o).alt - h0;
  const evs = roots(f, P1, P4, 5 / 1440, 1e-6).map((r) => {
    // polish with the full series (fast ≈ 3″: < 0.5 s)
    let t = r.t;
    for (let i = 0; i < 2; i++) {
      const h = 1e-4, g0 = altAzOf(moonEcef(t, dT), o).alt - h0;
      const g1 = altAzOf(moonEcef(t + h, dT), o).alt - h0;
      if (g1 !== g0) t -= g0 * h / (g1 - g0);
    }
    return { type: r.rising ? 'rise' : 'set', jdUT: t, phase: phaseAt(L, t), az: at(t).az };
  });
  // Moon-up intervals within P1..P4
  const intervals = [];
  let start = contacts.P1.alt > h0 ? P1 : null;
  for (const e of evs) {
    if (e.type === 'rise') start = e.jdUT;
    else if (start !== null) { intervals.push([start, e.jdUT]); start = null; }
  }
  if (start !== null) intervals.push([start, P4]);
  const overlaps = (a, b) => a !== null && intervals.some(([s, e]) => e > a && s < b);
  const totalAny = L.contacts.U2 !== null && overlaps(L.contacts.U2, L.contacts.U3);
  const umbralAny = L.contacts.U1 !== null && overlaps(L.contacts.U1, L.contacts.U4);
  const anyVis = intervals.length > 0;
  const visibleKind = totalAny ? 'total' : umbralAny ? 'partial' : anyVis ? 'penumbral' : 'none';
  const visibility = { total: 'total visible', partial: 'partial only', penumbral: 'penumbral only', none: 'not visible' }[visibleKind];
  const covers = (a, b) => a !== null && intervals.some(([s, e]) => s <= a + 1e-9 && e >= b - 1e-9);
  // best visible moment: the visible instant closest to greatest eclipse (the eclipse is deepest there)
  let best = null;
  if (anyVis) {
    let bt = null, bd = Infinity;
    for (const [s, e] of intervals) {
      const t = Math.min(e, Math.max(s, L.max)), d = Math.abs(t - L.max);
      if (d < bd) { bd = d; bt = t; }
    }
    const sh = moonShadowAt(bt, { deltaT: dT, shadowRule: L.shadowRule });
    const p = at(bt);
    best = { jdUT: bt, alt: p.alt, az: p.az, altApparent: p.altApparent, phase: phaseAt(L, bt),
      umbralMagnitude: sh.umbralMagnitude, penumbralMagnitude: sh.penumbralMagnitude };
  }
  const first = (type) => evs.find((e) => e.type === type)?.jdUT ?? null;
  return {
    lat, lon, height, kind: L.kind, deltaT: dT, deltaTsigma: L.deltaTsigma, refraction, horizon,
    contacts, max, events: evs, moonrise: first('rise'), moonset: first('set'), intervals,
    visibleKind, visibility, visible: anyVis,
    entire: covers(P1, P4), totalityEntire: L.contacts.U2 !== null && covers(L.contacts.U2, L.contacts.U3),
    visibleDuration: intervals.reduce((s, [a, b]) => s + (b - a) * 1440, 0),
    best,
  };
}

// ------------------------------------------------------------------------------------------------ map geometry

/** Destination point from (lat, lon) along bearing brg (deg) over angular distance rho (deg), on the sphere. */
function destination(lat, lon, brg, rho) {
  const p = lat * DEG, b = brg * DEG, r = rho * DEG;
  const sp = Math.sin(p) * Math.cos(r) + Math.cos(p) * Math.sin(r) * Math.cos(b);
  const la = Math.asin(Math.max(-1, Math.min(1, sp)));
  const lo = lon * DEG + Math.atan2(Math.sin(b) * Math.sin(r) * Math.cos(p), Math.cos(r) - Math.sin(p) * sp);
  return { lat: la * RAD, lon: wrapLon(lo * RAD) };
}

/**
 * The "Moon on the horizon" curve for a Moon position: all places (WGS84) where the Moon's centre is at
 * altitude `horizon` (topocentric; apparent if refraction). ~89° from the sub-lunar point (parallax).
 * @param {number[]} M Moon ECEF vector in Earth radii (moonEcef)
 * @returns {{subLunar:{lat,lon}, loop:[{lat, lon, rising}], rise:[[{lat,lon}]], set:[[{lat,lon}]],
 *   riseSplit, setSplit (the same split at ±180° for 2D maps)}}
 *   rising: the Moon is rising there (east of the meridian, az < 180°) — the western edge of the Moon-up region.
 */
export function horizonCurve(M, { step = 2, refraction = false, horizon = 0 } = {}) {
  const sub = subPoint(M);
  const h0 = trueHorizon(horizon, refraction);
  const loop = [];
  for (let brg = 0; brg < 360 - 1e-9; brg += step) {
    const alt = (rho) => { const q = destination(sub.lat, sub.lon, brg, rho); return { q, a: altAzOf(M, obsFrame(q.lat, q.lon)) }; };
    let r0 = 88.5, r1 = 90, f0 = alt(r0).a.alt - h0, f1 = alt(r1).a.alt - h0, best = null;
    for (let i = 0; i < 8; i++) {
      const r2 = r1 - f1 * (r1 - r0) / (f1 - f0);
      const s = alt(r2);
      r0 = r1; f0 = f1; r1 = r2; f1 = s.a.alt - h0; best = s;
      if (Math.abs(f1) < 1e-7) break;
    }
    loop.push({ lat: best.q.lat, lon: best.q.lon, rising: best.a.az < 180 });
  }
  // split the loop into its rising and setting halves (each contiguous)
  const n = loop.length;
  let k0 = loop.findIndex((p, i) => p.rising !== loop[(i + n - 1) % n].rising);
  if (k0 < 0) k0 = 0;
  const rise = [], set = [];
  let cur = [];
  for (let i = 0; i <= n; i++) {
    const p = loop[(k0 + i) % n];
    if (cur.length && p.rising !== cur[0].rising) {
      cur.push({ lat: p.lat, lon: p.lon, rising: cur[0].rising });   // join the halves at the transition point
      (cur[0].rising ? rise : set).push(cur);
      cur = [];
    }
    if (i < n) cur.push(p);
    else if (cur.length) { cur.push({ lat: loop[k0].lat, lon: loop[k0].lon, rising: cur[0].rising }); (cur[0].rising ? rise : set).push(cur); }
  }
  const strip = (segs) => segs.map((s) => s.map(({ lat, lon }) => ({ lat, lon })));
  const riseS = strip(rise), setS = strip(set);
  return {
    subLunar: sub, loop, rise: riseS, set: setS,
    riseSplit: riseS.flatMap(splitAntimeridian), setSplit: setS.flatMap(splitAntimeridian),
  };
}

/**
 * Samples of the Moon's ECEF position through the eclipse (for visibility classification and the globe shader).
 * @returns {{times:number[], phases:string[], moons:number[][] (ECEF, Earth radii), h0 (true altitude threshold, deg),
 *   classify(lat, lon) → {any, entire, umbralAny, umbralEntire, totalAny, totalEntire, maxAlt, minAlt}}}
 */
export function visibilitySamples(eclipse, { stepMin = 10, refraction = false, horizon = 0 } = {}) {
  const L = lunarCircumstances(eclipse);
  const c = L.contacts, times = new Set();
  for (let t = c.P1; t < c.P4; t += stepMin / 1440) times.add(t);
  for (const k of CONTACT_NAMES) if (c[k] !== null) times.add(c[k]);
  times.add(L.max);
  const ts = [...times].sort((a, b) => a - b);
  const moons = ts.map((t) => moonEcef(t, L.deltaT, { fast: true }));
  const phases = ts.map((t) => phaseAt(L, t + 1e-9 * Math.sign(L.max - t)));   // contacts count as inside the phase
  const h0 = trueHorizon(horizon, refraction);
  const s0 = Math.sin(h0 * DEG);
  const unit = moons.map((M) => M);
  function classify(lat, lon) {
    const o = obsFrame(lat, lon);
    let any = false, entire = true, uAny = false, uAll = true, tAny = false, tAll = true, mx = -2, mn = 2;
    for (let i = 0; i < unit.length; i++) {
      const M = unit[i], d0 = M[0] - o.P[0], d1 = M[1] - o.P[1], d2 = M[2] - o.P[2];
      const s = (d0 * o.n[0] + d1 * o.n[1] + d2 * o.n[2]) / Math.hypot(d0, d1, d2);
      const up = s > s0, ph = phases[i];
      if (s > mx) mx = s; if (s < mn) mn = s;
      any ||= up; entire &&= up;
      if (ph === 'partial' || ph === 'total') { uAny ||= up; uAll &&= up; }
      if (ph === 'total') { tAny ||= up; tAll &&= up; }
    }
    const hasU = c.U1 !== null, hasT = c.U2 !== null;
    return { any, entire, umbralAny: hasU && uAny, umbralEntire: hasU && uAll, totalAny: hasT && tAny,
      totalEntire: hasT && tAll, maxAlt: Math.asin(mx) * RAD, minAlt: Math.asin(mn) * RAD };
  }
  return { times: ts, phases, moons, h0, classify };
}

/**
 * NASA-style visibility map of a lunar eclipse.
 * @returns {{contacts:[{name, jdUT, subLunar, loop, rise, set, riseSplit, setSplit}], max:{jdUT, subLunar, loop, rise,
 *   set}, subLunarTrack:[{lat, lon, jdUT}] (P1..P4, 5-min steps), samples (visibilitySamples)}}
 *   On each contact's curve the Moon is on the horizon at that contact: west of the sub-lunar point it is rising
 *   (`rise` halves: the eclipse phase is in progress at moonrise beyond), east of it setting (`set` halves).
 */
export function lunarVisibility(eclipse, { step = 2, refraction = false, horizon = 0 } = {}) {
  const L = lunarCircumstances(eclipse);
  const curve = (name, jd) => ({ name, jdUT: jd, ...horizonCurve(moonEcef(jd, L.deltaT), { step, refraction, horizon }) });
  const contacts = CONTACT_NAMES.filter((k) => L.contacts[k] !== null).map((k) => curve(k, L.contacts[k]));
  const track = [];
  for (let t = L.contacts.P1; t <= L.contacts.P4 + 1e-9; t += 5 / 1440) track.push({ ...subPoint(moonEcef(t, L.deltaT, { fast: true })), jdUT: t });
  return { contacts, max: curve('max', L.max), subLunarTrack: track,
    samples: visibilitySamples(L, { refraction, horizon }) };
}

/**
 * Visibility regions as outline polylines (marching squares on a lat/lon grid, linear interpolation of the sine of
 * the extreme altitude, then joined). Region boundaries:
 *   any           — the eclipse (some part, P1..P4) is visible inside; outside = "not visible anywhere"
 *   entire        — the entire eclipse P1..P4 is visible inside
 *   umbralAny     — some of the umbral (partial/total) phase is visible inside
 *   totalAny      — some of totality is visible inside
 *   totalEntire   — all of totality is visible inside
 * The band between `entire` and `any` is where the eclipse is in progress at moonrise or moonset.
 * @returns {{res, any, entire, umbralAny, totalAny, totalEntire}} each an array of polylines [{lat, lon}] (lon wrapped
 *   to [−180, 180); closed loops repeat their first point; use solar.js splitAntimeridian for 2D maps)
 */
export function visibilityRegions(eclipse, { res = 1, stepMin = 10, refraction = false, horizon = 0 } = {}) {
  const L = lunarCircumstances(eclipse);
  const S = visibilitySamples(L, { stepMin, refraction, horizon });
  const nLat = Math.round(180 / res) + 1, nLon = Math.round(360 / res);
  const s0 = Math.sin(S.h0 * DEG);
  const fields = { any: new Float64Array(nLat * nLon), entire: new Float64Array(nLat * nLon),
    umbralAny: new Float64Array(nLat * nLon), totalAny: new Float64Array(nLat * nLon), totalEntire: new Float64Array(nLat * nLon) };
  const isU = S.phases.map((p) => p === 'partial' || p === 'total'), isT = S.phases.map((p) => p === 'total');
  for (let i = 0; i < nLat; i++) {
    const lat = -90 + i * res;
    for (let j = 0; j < nLon; j++) {
      const o = obsFrame(lat, -180 + j * res);
      let mx = -2, mn = 2, ux = -2, tx = -2, tn = 2;
      for (let k = 0; k < S.moons.length; k++) {
        const M = S.moons[k], d0 = M[0] - o.P[0], d1 = M[1] - o.P[1], d2 = M[2] - o.P[2];
        const s = (d0 * o.n[0] + d1 * o.n[1] + d2 * o.n[2]) / Math.hypot(d0, d1, d2) - s0;
        if (s > mx) mx = s; if (s < mn) mn = s;
        if (isU[k] && s > ux) ux = s;
        if (isT[k]) { if (s > tx) tx = s; if (s < tn) tn = s; }
      }
      const idx = i * nLon + j;
      fields.any[idx] = mx; fields.entire[idx] = mn; fields.umbralAny[idx] = ux;
      fields.totalAny[idx] = tx; fields.totalEntire[idx] = tx === -2 ? -2 : tn;
    }
  }
  const out = { res };
  for (const [k, F] of Object.entries(fields)) out[k] = contour(F, nLat, nLon, res);
  if (L.contacts.U1 === null) out.umbralAny = [];
  if (L.contacts.U2 === null) { out.totalAny = []; out.totalEntire = []; }
  return out;
}

/** Zero contour of a periodic-in-longitude grid field → polylines of {lat, lon}. */
function contour(F, nLat, nLon, res) {
  const val = (i, j) => F[i * nLon + ((j % nLon) + nLon) % nLon];
  const pts = new Map();   // edge key → point
  const edgePoint = (i1, j1, i2, j2) => {
    const key = i1 === i2 ? `h${i1}_${((j1 % nLon) + nLon) % nLon}` : `v${Math.min(i1, i2)}_${((j1 % nLon) + nLon) % nLon}`;
    if (!pts.has(key)) {
      const a = val(i1, j1), b = val(i2, j2), f = a / (a - b);
      pts.set(key, { lat: -90 + (i1 + (i2 - i1) * f) * res, lon: wrapLon(-180 + (j1 + (j2 - j1) * f) * res) });
    }
    return key;
  };
  const segs = [];
  for (let i = 0; i < nLat - 1; i++) {
    for (let j = 0; j < nLon; j++) {
      const a = val(i, j), b = val(i, j + 1), c = val(i + 1, j + 1), d = val(i + 1, j);
      const code = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const E = {   // edges: 0 bottom (a-b), 1 right (b-c), 2 top (d-c), 3 left (a-d)
        0: () => edgePoint(i, j, i, j + 1), 1: () => edgePoint(i, j + 1, i + 1, j + 1),
        2: () => edgePoint(i + 1, j, i + 1, j + 1), 3: () => edgePoint(i, j, i + 1, j),
      };
      const add = (e1, e2) => segs.push([E[e1](), E[e2]()]);
      switch (code) {
        case 1: case 14: add(3, 0); break;
        case 2: case 13: add(0, 1); break;
        case 3: case 12: add(3, 1); break;
        case 4: case 11: add(1, 2); break;
        case 6: case 9: add(0, 2); break;
        case 7: case 8: add(3, 2); break;
        case 5: case 10: {
          const centre = (a + b + c + d) / 4 > 0;
          if ((code === 5) === centre) { add(3, 2); add(0, 1); } else { add(3, 0); add(1, 2); }
          break;
        }
        default: break;
      }
    }
  }
  // join segments sharing edge points
  const byKey = new Map();
  segs.forEach((s, idx) => { for (const k of s) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(idx); } });
  const used = new Uint8Array(segs.length), lines = [];
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const chain = [segs[s0][0], segs[s0][1]];
    for (const dir of [1, -1]) {
      for (;;) {
        const end = dir === 1 ? chain[chain.length - 1] : chain[0];
        const next = (byKey.get(end) || []).find((x) => !used[x]);
        if (next === undefined) break;
        used[next] = 1;
        const other = segs[next][0] === end ? segs[next][1] : segs[next][0];
        if (dir === 1) chain.push(other); else chain.unshift(other);
      }
    }
    lines.push(chain.map((k) => pts.get(k)));
  }
  return lines;
}
