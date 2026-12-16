// sky.js — what the Sun and Moon look like from a place on Earth at a given time (for the corner views, task 8).
// Pure ES module, no DOM. Degrees, JD UT, WGS84 geodetic latitude, east longitude, heights in metres.
//
// View convention ("zenith up", as the observer sees the sky): screen-up = towards the observer's zenith,
// screen-right = towards increasing azimuth (west of south, for an object due south). A sky position angle p
// (measured from celestial north through east, as everywhere in the astro modules) is drawn at the angle
// `p − q` counter-clockwise from screen-up, where q = parallactic angle of the object. Direction of an angle θ
// (counter-clockwise from up) on a y-down canvas: (dx, dy) = (−sin θ, −cos θ).

import { observe, positionAngle, angularSeparation, refraction } from './coords.js';
import { obscurationFromRadii } from './solar.js';
import { deltaT as deltaTFn, norm180, norm360 } from './time.js';
import { DEG, RAD } from './frames.js';

/** Parallactic angle q (deg): position angle of the zenith as seen from the object. ha, dec, lat in degrees. */
export function parallacticAngle(haDeg, decDeg, latDeg) {
  const H = haDeg * DEG, d = decDeg * DEG, p = latDeg * DEG;
  return Math.atan2(Math.sin(H), Math.tan(p) * Math.cos(d) - Math.sin(d) * Math.cos(H)) * RAD;
}

/** Unit vector in the local East-North-Up frame for altitude/azimuth (deg, az from N via E). */
export function enuFromAltAz(alt, az) {
  const a = alt * DEG, z = az * DEG, c = Math.cos(a);
  return [c * Math.sin(z), c * Math.cos(z), Math.sin(a)];
}

/**
 * Offset of body B from body A in a zenith-up tangent plane centred on A (gnomonic), from horizontal coordinates.
 * Independent of the position-angle route (used to cross-check p − q in the tests).
 * @returns {{x:number, y:number, angle:number, sep:number}} x right (increasing azimuth), y up (towards the zenith),
 *   in degrees of arc (tangent-plane); angle = counter-clockwise from up (deg); sep = true separation (deg)
 */
export function zenithUpOffset(altA, azA, altB, azB) {
  const a = enuFromAltAz(altA, azA), b = enuFromAltAz(altB, azB);
  const Z = [0, 0, 1];
  let k = Z[0] * a[0] + Z[1] * a[1] + Z[2] * a[2];
  let up = [Z[0] - k * a[0], Z[1] - k * a[1], Z[2] - k * a[2]];
  let n = Math.hypot(up[0], up[1], up[2]);
  if (n < 1e-9) { up = [0, 1, 0]; n = 1; }                 // object at the zenith: use north as "up"
  up = up.map((v) => v / n);
  const right = [a[1] * up[2] - a[2] * up[1], a[2] * up[0] - a[0] * up[2], a[0] * up[1] - a[1] * up[0]];   // a × up
  const ab = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const x = (b[0] * right[0] + b[1] * right[1] + b[2] * right[2]) / ab * RAD;
  const y = (b[0] * up[0] + b[1] * up[1] + b[2] * up[2]) / ab * RAD;
  const sep = Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), ab) * RAD;
  // counter-clockwise from up: right is −90°
  return { x, y, angle: norm360(Math.atan2(-x, y) * RAD), sep };
}

/** Moon phase name from the elongation in ecliptic longitude (deg, 0 = new, 180 = full) and the illuminated fraction. */
export function moonPhaseName(dLon) {
  const d = norm360(dLon);
  const near = (c, w) => Math.abs(norm180(d - c)) < w;
  if (near(0, 7)) return 'New Moon';
  if (near(90, 6)) return 'First quarter';
  if (near(180, 7)) return 'Full Moon';
  if (near(270, 6)) return 'Last quarter';
  if (d < 90) return 'Waxing crescent';
  if (d < 180) return 'Waxing gibbous';
  if (d < 270) return 'Waning gibbous';
  return 'Waning crescent';
}

/**
 * Solar-eclipse quantities from apparent radii and separation (all in the same angular unit).
 * @returns {{magnitude:number, obscuration:number, ratio:number, kind:'none'|'partial'|'annular'|'total', gap:number}}
 *   magnitude = fraction of the Sun's diameter covered (≥ 1 total); gap = sep − |rM − rS| (≤ 0 → central phase)
 */
export function solarDiscs(rS, rM, sep) {
  const magnitude = sep >= rS + rM ? 0 : (rS + rM - sep) / (2 * rS);
  const obscuration = obscurationFromRadii(rS, rM, sep);
  let kind = 'none';
  if (sep < rS + rM) kind = sep <= rM - rS ? 'total' : sep <= rS - rM ? 'annular' : 'partial';
  return { magnitude, obscuration, ratio: rM / rS, kind, gap: sep - Math.abs(rM - rS) };
}

/**
 * Everything the corner views need for one place and time.
 * @param {number} jdUT @param {number} lat @param {number} lon
 * @param {{deltaT?:number, height?:number}} [opts]
 * @returns {{
 *   sun: {alt, altApparent, az, ra, dec, sd, q, ha, dist_km},
 *   moon: {alt, altApparent, az, ra, dec, sd, q, ha, dist_km},
 *   solar: {sep, pa, angle, x, y, magnitude, obscuration, ratio, kind, gap},
 *   phase: {illuminated, phaseAngle, elongation, dLon, waxing, name, brightLimbPA, brightLimbAngle},
 *   moonAxis: {pa, angle}, deltaT
 * }}
 *   sun/moon topocentric apparent (no refraction in alt; altApparent adds Sæmundsson refraction), sd = topocentric
 *   semidiameter (deg), q = parallactic angle. solar: Moon centre relative to the Sun's centre — sep (deg), pa (N via E),
 *   angle = pa − q_sun (zenith-up, counter-clockwise from up), x/y in SUN RADII (x right, y up). phase: topocentric
 *   illuminated fraction, phase angle i, elongation; brightLimbPA = position angle of the bright limb's midpoint
 *   (= direction to the Sun), brightLimbAngle = brightLimbPA − q_moon. moonAxis: position angle of the Moon's
 *   north pole (approximated by the ecliptic north pole, ≤ ~1.5° + optical libration) and its zenith-up angle.
 */
export function skyState(jdUT, lat, lon, { deltaT, height = 0 } = {}) {
  const dT = deltaT ?? deltaTFn(jdUT);
  const S = observe('sun', jdUT, lat, lon, { deltaT: dT, height });
  const M = observe('moon', jdUT, lat, lon, { deltaT: dT, height });
  const body = (o) => {
    const q = parallacticAngle(o.ha, o.dec, lat);
    return { alt: o.alt, altApparent: o.alt + refraction(o.alt), az: o.az, ra: o.ra, dec: o.dec, sd: o.semidiameter,
      q, ha: o.ha, dist_km: o.dist_km };
  };
  const sun = body(S), moon = body(M);

  // Moon relative to the Sun (topocentric)
  const sep = angularSeparation(sun.ra, sun.dec, moon.ra, moon.dec);
  const pa = positionAngle(sun.ra, sun.dec, moon.ra, moon.dec);
  const angle = norm360(pa - sun.q);
  const d = solarDiscs(sun.sd, moon.sd, sep);
  const solar = { sep, pa, angle, x: -Math.sin(angle * DEG) * sep / sun.sd, y: Math.cos(angle * DEG) * sep / sun.sd, ...d };

  // topocentric phase: angle at the Moon between the Sun and the observer
  const sv = S.geocentric.vec.map((v) => v * 149597870.7);    // geocentric Sun, km (EQDATE)
  const mv = M.geocentric.vec;                                  // geocentric Moon, km
  // observer = Moon_geo − Moon_topo (both EQDATE): recover from the topocentric RA/Dec/distance
  const mt = [Math.cos(M.dec * DEG) * Math.cos(M.ra * DEG), Math.cos(M.dec * DEG) * Math.sin(M.ra * DEG), Math.sin(M.dec * DEG)].map((v) => v * M.dist_km);
  const obs = [mv[0] - mt[0], mv[1] - mt[1], mv[2] - mt[2]];
  const toSun = [sv[0] - mv[0], sv[1] - mv[1], sv[2] - mv[2]], toObs = [obs[0] - mv[0], obs[1] - mv[1], obs[2] - mv[2]];
  const dotp = toSun[0] * toObs[0] + toSun[1] * toObs[1] + toSun[2] * toObs[2];
  const cr = [toSun[1] * toObs[2] - toSun[2] * toObs[1], toSun[2] * toObs[0] - toSun[0] * toObs[2], toSun[0] * toObs[1] - toSun[1] * toObs[0]];
  const phaseAngle = Math.atan2(Math.hypot(cr[0], cr[1], cr[2]), dotp) * RAD;
  const dLon = norm360(M.geocentric.lon - S.geocentric.lon);
  const brightLimbPA = positionAngle(moon.ra, moon.dec, sun.ra, sun.dec);
  const phase = {
    illuminated: (1 + Math.cos(phaseAngle * DEG)) / 2, phaseAngle, elongation: sep, dLon,
    waxing: dLon > 0 && dLon < 180, name: moonPhaseName(dLon),
    brightLimbPA, brightLimbAngle: norm360(brightLimbPA - moon.q),
  };
  // Moon's north pole ≈ ecliptic north pole (RA 270°, Dec 90° − ε)
  const eps = M.geocentric.eps;
  const axisPA = positionAngle(moon.ra, moon.dec, 270, 90 - eps);
  return { sun, moon, solar, phase, moonAxis: { pa: axisPA, angle: norm360(axisPA - moon.q) }, deltaT: dT, jdUT, lat, lon };
}

/** Local mean solar time for a longitude: {hours (0..24), text 'HH:MM', dayOffset (−1|0|1 vs the UT date)}. */
export function localMeanTime(jdUT, lon) {
  const utH = ((jdUT + 0.5) % 1 + 1) % 1 * 24;
  let h = utH + lon / 15, dayOffset = 0;
  if (h < 0) { h += 24; dayOffset = -1; } else if (h >= 24) { h -= 24; dayOffset = 1; }
  let mins = Math.round(h * 60) % 1440;
  return { hours: h, dayOffset, text: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` };
}
