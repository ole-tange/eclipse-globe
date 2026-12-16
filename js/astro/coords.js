// coords.js — observer geometry: Earth-fixed vectors, WGS84 geodetic positions, topocentric correction,
// altitude/azimuth, refraction, angular separation, and a convenience "observe" for the Sun and Moon.
// Pure ES module, no DOM. Angles in DEGREES, distances in km (heights in metres), times as JD.
// Frames: see frames.js (EQDATE = true equator & equinox of date; ECEF = EQDATE rotated by GAST about +Z,
// +X lon 0, +Y lon 90°E, +Z north; the globe's scene frame is ECEF, see NOTES.md task 2).

import { gast as gastFn, deltaT as deltaTFn, norm180, norm360 } from './time.js';
import {
  DEG, RAD, EARTH_RADIUS_KM, EARTH_FLATTENING, mulMV, rotZ, toSpherical, fromSpherical, sub, norm,
  eqDateToEcef, ecefToEqDate,
} from './frames.js';
import { sunEquatorial } from './sun.js';
import { moonEquatorial, MOON_K } from './moon.js';

export { eqDateToEcef as equatorialToEcef, ecefToEqDate as ecefToEquatorial, toSpherical, fromSpherical };

const E2 = EARTH_FLATTENING * (2 - EARTH_FLATTENING);

/**
 * WGS84 geodetic → ECEF (km).
 * @param {number} latDeg geodetic latitude  @param {number} lonDeg east longitude  @param {number} [hM=0] height (m)
 * @returns {number[]} [X, Y, Z] km
 */
export function geodeticToEcef(latDeg, lonDeg, hM = 0) {
  const la = latDeg * DEG, lo = lonDeg * DEG, s = Math.sin(la), c = Math.cos(la);
  const N = EARTH_RADIUS_KM / Math.sqrt(1 - E2 * s * s), h = hM / 1000;
  return [(N + h) * c * Math.cos(lo), (N + h) * c * Math.sin(lo), (N * (1 - E2) + h) * s];
}

/**
 * ECEF (km) → WGS84 geodetic {lat, lon (deg, lon ∈ [-180,180)), h (m)} (Bowring, 3 iterations, ≪1 mm).
 */
export function ecefToGeodetic([X, Y, Z]) {
  const p = Math.hypot(X, Y), lon = norm180(Math.atan2(Y, X) * RAD);
  let lat = Math.atan2(Z, p * (1 - E2)), N = EARTH_RADIUS_KM, h = 0;
  for (let i = 0; i < 4; i++) {
    const s = Math.sin(lat);
    N = EARTH_RADIUS_KM / Math.sqrt(1 - E2 * s * s);
    h = p / Math.cos(lat) - N;
    lat = Math.atan2(Z, p * (1 - E2 * N / (N + h)));
  }
  if (p < 1e-9) h = Math.abs(Z) - EARTH_RADIUS_KM * Math.sqrt(1 - E2);
  return { lat: lat * RAD, lon, h: h * 1000 };
}

/** Geocentric (not geodetic) lat/lon of an ECEF vector, degrees. */
export function ecefToLatLon(v) { const s = toSpherical(v); return { lat: s.lat, lon: norm180(s.lon), r: s.r }; }

/** Observer position in EQDATE (km) for geodetic lat/lon/height at sidereal time gastDeg. */
export function observerEquatorial(latDeg, lonDeg, hM, gastDeg) {
  return ecefToEqDate(geodeticToEcef(latDeg, lonDeg, hM), gastDeg);
}

/**
 * Topocentric equatorial position of a body given its geocentric EQDATE vector (km).
 * @returns {{ra:number, dec:number, dist_km:number, vec:number[]}}
 */
export function topocentric(vecKm, latDeg, lonDeg, hM, gastDeg) {
  const v = sub(vecKm, observerEquatorial(latDeg, lonDeg, hM, gastDeg));
  const s = toSpherical(v);
  return { ra: s.lon, dec: s.lat, dist_km: s.r, vec: v };
}

/**
 * Equatorial (of date) → horizontal for an observer (geodetic latitude, east longitude).
 * @returns {{alt:number, az:number, ha:number}} az from north through east [0,360), ha = local hour angle (-180,180]
 */
export function equatorialToHorizontal(raDeg, decDeg, latDeg, lonDeg, gastDeg) {
  const H = norm180(gastDeg + lonDeg - raDeg) * DEG, d = decDeg * DEG, p = latDeg * DEG;
  const sh = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H);
  const az = Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.sin(p) * Math.cos(H));
  return { alt: Math.asin(Math.max(-1, Math.min(1, sh))) * RAD, az: norm360(az * RAD), ha: H * RAD };
}

/**
 * Atmospheric refraction (Sæmundsson 1986): apparent − true altitude in degrees for a TRUE altitude.
 * Standard conditions 1010 hPa, 10 °C. Returns 0 below −2° (object well below the horizon).
 */
export function refraction(altDeg, { pressure = 1010, temperature = 10 } = {}) {
  if (altDeg < -2) return 0;
  const h = Math.max(altDeg, -1.5);
  const R = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * DEG) / 60;   // degrees
  return Math.max(0, R) * (pressure / 1010) * (283 / (273 + temperature));
}

/** Great-circle separation of two points given as (ra, dec) or (lon, lat) in degrees (stable for all angles). */
export function angularSeparation(ra1, dec1, ra2, dec2) {
  const a = fromSpherical(ra1, dec1), b = fromSpherical(ra2, dec2);
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return Math.atan2(norm(c), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * RAD;
}

/** Position angle of point 2 as seen from point 1 (degrees, from north through east, [0,360)). */
export function positionAngle(ra1, dec1, ra2, dec2) {
  const d1 = dec1 * DEG, d2 = dec2 * DEG, da = (ra2 - ra1) * DEG;
  return norm360(Math.atan2(Math.sin(da) * Math.cos(d2), Math.cos(d1) * Math.sin(d2) - Math.sin(d1) * Math.cos(d2) * Math.cos(da)) * RAD);
}

/**
 * Where is the Sun or Moon for an observer at a given time?
 * @param {'sun'|'moon'} body
 * @param {number} jdUT
 * @param {number} latDeg geodetic latitude  @param {number} lonDeg east longitude
 * @param {{height?:number, deltaT?:number, refraction?:boolean, fast?:boolean}} [opts]
 *   height in m (default 0); deltaT in s (default time.deltaT(jdUT)); refraction adds Sæmundsson refraction to alt
 * @returns {{alt:number, az:number, ra:number, dec:number, dist_km:number, semidiameter:number,
 *            geocentric:object, gast:number, jdTT:number, deltaT:number, refracted:boolean}}
 *   alt/az/ra/dec topocentric apparent (degrees); semidiameter topocentric (degrees); geocentric = full
 *   sunEquatorial/moonEquatorial result
 */
export function observe(body, jdUT, latDeg, lonDeg, { height = 0, deltaT, refraction: refr = false, fast = false } = {}) {
  const dT = deltaT ?? deltaTFn(jdUT);
  const jdTT = jdUT + dT / 86400;
  const g = body === 'sun' ? sunEquatorial(jdTT, { fast }) : moonEquatorial(jdTT, { fast });
  const vecKm = body === 'sun' ? g.vec.map((x) => x * 149597870.7) : g.vec;
  const th = gastFn(jdUT, jdTT);
  const t = topocentric(vecKm, latDeg, lonDeg, height, th);
  const h = equatorialToHorizontal(t.ra, t.dec, latDeg, lonDeg, th);
  const radiusKm = body === 'sun' ? 695700 : MOON_K * EARTH_RADIUS_KM;
  const sd = body === 'sun' ? g.semidiameter * g.r * 149597870.7 / t.dist_km : Math.asin(radiusKm / t.dist_km) * RAD;
  const alt = refr ? h.alt + refraction(h.alt) : h.alt;
  return { alt, az: h.az, ha: h.ha, ra: t.ra, dec: t.dec, dist_km: t.dist_km, semidiameter: sd, geocentric: g, gast: th, jdTT, deltaT: dT, refracted: refr };
}

/** Rotation matrix EQDATE → ECEF for a given GAST (degrees), row-major 3×3 (= Rz(GAST)). */
export function eqDateToEcefMatrix(gastDeg) { return rotZ(gastDeg * DEG); }

export { mulMV };
