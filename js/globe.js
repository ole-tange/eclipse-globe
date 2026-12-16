// globe.js — Earth sphere with live day/night shading.
//
// COORDINATE CONVENTION (scene frame = Earth-fixed, the globe never rotates):
//   three.js is Y-up, so ECEF (X→lon 0, Y→lon 90°E, Z→north pole) maps to scene axes as
//     scene.x =  ECEF.X   (lat 0, lon 0: Gulf of Guinea)
//     scene.y =  ECEF.Z   (north pole)
//     scene.z = −ECEF.Y   (lat 0, lon 90°W)      → right-handed, a pure rotation of ECEF
//   latLonToVector3(lat, lon, r) = (r·cosφ·cosλ, r·sinφ, −r·cosφ·sinλ). Earth radius = 1 scene unit.
//   With this mapping the default THREE.SphereGeometry UVs already match the equirectangular
//   textures (u = (lon+180)/360, v = (lat+90)/180), so the mesh needs NO rotation.
//   The Sun moves (sun direction uniform); time only changes lighting.
//
// API: see createGlobe() below and NOTES.md "Task 2 — Globe".

import * as THREE from 'three';
import { jdFromDate, deltaT as deltaTModel } from './astro/time.js';
import { subsolarPoint } from './astro/sun.js';
import { sunMoonEcef } from './astro/solar.js';
import { K1, SUN_RADIUS_ER } from './astro/besselian.js';

export const EARTH_RADIUS = 1;
const DEG = Math.PI / 180;

/** Scene-space position of a geographic point. lat/lon in degrees (lon east positive). */
export function latLonToVector3(lat, lon, r = EARTH_RADIUS, target = new THREE.Vector3()) {
  const la = lat * DEG, lo = lon * DEG, c = Math.cos(la);
  return target.set(r * c * Math.cos(lo), r * Math.sin(la), -r * c * Math.sin(lo));
}

/** Inverse of latLonToVector3: {lat, lon, r}, degrees, lon in (-180, 180]. Works for any length. */
export function vector3ToLatLon(v) {
  const r = Math.hypot(v.x, v.y, v.z);
  if (r === 0) return { lat: 0, lon: 0, r: 0 };
  return { lat: Math.asin(THREE.MathUtils.clamp(v.y / r, -1, 1)) / DEG, lon: Math.atan2(-v.z, v.x) / DEG, r };
}

/** ECEF [X,Y,Z] (array or {x,y,z}) → scene Vector3. */
export function ecefToScene(e, target = new THREE.Vector3()) {
  const [x, y, z] = Array.isArray(e) ? e : [e.x, e.y, e.z];
  return target.set(x, z, -y);
}

/** Scene Vector3 → ECEF [X,Y,Z]. */
export function sceneToEcef(v) { return [v.x, -v.z, v.y]; }

const earthVertex = /* glsl */`
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const earthFragment = /* glsl */`
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform sampler2D specMap;
uniform vec3 sunDir;          // unit vector toward the Sun, scene (Earth-fixed) frame
uniform float nightDayLevel;  // brightness of the day texture on the night side (orientation aid)
uniform float lightsGain;     // city lights multiplier
uniform float twilightGain;   // strength of the twilight glow (sun altitude 0..-18 deg)
uniform float specGain;       // ocean glint strength (0 = off)
uniform float rimGain;        // atmosphere rim on the disc
// Solar eclipse shading (task 6): apparent geocentric Sun and Moon in the scene (Earth-fixed) frame, Earth radii.
uniform vec3 sunPosER;
uniform vec3 moonPosER;
uniform float sunRadiusER;    // 959.63" at 1 AU in Earth radii
uniform float moonRadiusER;   // k = 0.2725076
uniform float eclipseOn;      // 1 when the Moon is near the Sun (set by setTime), else 0 (skips the work)
uniform float eclipseGain;    // 1 = physical dimming, 0 = off
uniform float umbraLights;    // city lights shown inside the umbra (0..1)
uniform float eclipseExponent; // sunlight = (1 − obscuration)^exponent; 2.2 ≈ perceptually linear dimming after sRGB encoding (also mimics limb darkening)
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vUv;

// Fraction of the solar disc area covered by the Moon for an observer on the WGS84 ellipsoid whose geodetic
// normal is n (the texture maps geodetic latitude, so the sphere normal IS the geodetic normal).
float solarObscuration(vec3 n) {
  const float E2 = 0.00669437999014;
  float N = inversesqrt(1.0 - E2 * n.y * n.y);
  vec3 P = vec3(N * n.x, N * (1.0 - E2) * n.y, N * n.z);
  vec3 s = sunPosER - P, m = moonPosER - P;
  float ls = length(s), lm = length(m);
  vec3 su = s / ls, mu = m / lm;
  float rs = sunRadiusER / ls;                 // angular radii (rad; small-angle)
  float r = (moonRadiusER / lm) / rs;          // scaled so that the Sun's radius is 1
  float d = atan(length(cross(su, mu)), dot(su, mu)) / rs;
  if (d >= 1.0 + r) return 0.0;
  if (d <= r - 1.0) return 1.0;
  if (d <= 1.0 - r) return r * r;
  float c1 = clamp((d * d + r * r - 1.0) / (2.0 * d * r), -1.0, 1.0);
  float c2 = clamp((d * d + 1.0 - r * r) / (2.0 * d), -1.0, 1.0);
  float k = max(0.0, (-d + r + 1.0) * (d + r - 1.0) * (d - r + 1.0) * (d + r + 1.0));
  float A = r * r * acos(c1) + acos(c2) - 0.5 * sqrt(k);
  return clamp(A / 3.14159265, 0.0, 1.0);
}

// Colour of sunlit air for a given sin(sun altitude): blue by day, orange band at the terminator,
// almost nothing on the night side.
vec3 atmColor(float mu) {
  vec3 blue = vec3(0.35, 0.6, 1.0) * smoothstep(-0.12, 0.35, mu);
  float band = exp(-pow((mu + 0.03) / 0.09, 2.0));
  vec3 orange = vec3(0.95, 0.45, 0.18) * band * 0.3;
  return blue + orange + vec3(0.25, 0.3, 0.5) * 0.02;
}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  float mu = dot(n, sunDir);                         // sin(geocentric sun altitude)
  float alt = degrees(asin(clamp(mu, -1.0, 1.0)));   // sun altitude in degrees

  vec3 day = texture2D(dayMap, vUv).rgb;             // linear (sRGB-decoded by the GPU)
  vec3 lights = texture2D(nightMap, vUv).rgb;

  // Solar eclipse: sunlight scales with the uncovered part of the solar disc, raised to eclipseExponent (2.2:
  // after sRGB encoding the brightness falls about linearly with obscuration, so the penumbra reads as a
  // gradient on the globe; it also mimics limb darkening — the last uncovered crescent is the dim solar limb).
  float obsc = 0.0;
  if (eclipseOn > 0.5 && mu > -0.02) obsc = solarObscuration(n) * eclipseGain;
  float sunVis = pow(1.0 - obsc, eclipseExponent);
  float totality = smoothstep(0.985, 1.0, obsc);

  // Direct sunlight: Lambert, slightly lifted so low sun is not too dark; starts ~0.8 deg below
  // the geometric horizon (sun radius + refraction) so the terminator is soft.
  float direct = pow(clamp((mu + 0.014) / 1.014, 0.0, 1.0), 0.75) * sunVis;

  // Twilight: civil (0..-6) warm, nautical/astronomical (-6..-18) fading blue-grey.
  float tw = smoothstep(-18.0, 0.0, alt) * (1.0 - smoothstep(0.0, 4.0, alt));
  vec3 twColor = mix(vec3(0.22, 0.26, 0.45), vec3(1.0, 0.62, 0.38), smoothstep(-9.0, 0.0, alt));
  // the night-side orientation floor is lowered near/inside the umbra so it reads as a dark spot
  float floorK = 1.0 - 0.7 * smoothstep(0.9, 1.0, obsc) * step(0.0, mu);
  vec3 light = vec3(direct) + twColor * twilightGain * tw * tw * sunVis + vec3(nightDayLevel * floorK);
  // inside the umbra: faint deep-twilight sky glow (the horizon all around is still lit)
  light += vec3(0.18, 0.22, 0.4) * 0.03 * totality * step(0.0, mu);
  vec3 col = day * light;

  // City lights: full below about -6 deg (end of civil twilight), gone by +3 deg; faintly on in totality.
  float lf = max(1.0 - smoothstep(-7.0, 3.0, alt), umbraLights * totality);
  col += lights * lightsGain * lf;

  // Ocean specular (Blinn-Phong), only where the Sun is up.
  if (specGain > 0.0) {
    float ocean = texture2D(specMap, vUv).r;
    vec3 H = normalize(sunDir + V);
    float nh = max(dot(n, H), 0.0);
    float s = pow(nh, 500.0) * 0.3 + pow(nh, 60.0) * 0.01;
    col += vec3(1.0, 0.93, 0.8) * s * ocean * specGain * smoothstep(-0.02, 0.15, mu) * sunVis;
  }

  // Atmosphere seen through the limb (fresnel), blue on the day side, reddish at the terminator.
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
  col += atmColor(mu) * fres * rimGain * (0.25 + 0.75 * sunVis);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const atmoVertex = /* glsl */`
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// Halo outside the limb: drawn on the back faces of a slightly larger shell.
const atmoFragment = /* glsl */`
uniform vec3 sunDir;
uniform float shellRatio;   // earth radius / shell radius
uniform float gain;
varying vec3 vNormalW;
varying vec3 vPosW;

// Colour of sunlit air for a given sin(sun altitude): blue by day, orange band at the terminator,
// almost nothing on the night side.
vec3 atmColor(float mu) {
  vec3 blue = vec3(0.35, 0.6, 1.0) * smoothstep(-0.12, 0.35, mu);
  float band = exp(-pow((mu + 0.03) / 0.09, 2.0));
  vec3 orange = vec3(0.95, 0.45, 0.18) * band * 0.3;
  return blue + orange + vec3(0.25, 0.3, 0.5) * 0.02;
}
void main() {
  vec3 n = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  // -dot(n,V) is 0 at the shell silhouette and ~sqrt(1-ratio^2) at the Earth's limb.
  float edge = sqrt(max(1.0 - shellRatio * shellRatio, 1e-6));
  float t = clamp(-dot(n, V) / edge, 0.0, 1.0);
  float i = pow(t, 2.2);
  gl_FragColor = vec4(atmColor(dot(n, sunDir)) * i * gain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Create the globe and add it to the scene.
 * @param {object} o
 * @param {THREE.WebGLRenderer} o.renderer
 * @param {THREE.Scene} o.scene
 * @param {string} [o.assetBase='assets/']
 * @param {number} [o.segments=128]  sphere tessellation (width; height = segments/2)
 * @param {() => void} [o.onChange]  called whenever the globe needs a re-render (texture loaded, time changed)
 */
export function createGlobe({ renderer, scene, assetBase = 'assets/', segments = 128, onChange = () => {} }) {
  const group = new THREE.Group();
  group.name = 'globe';

  const uniforms = {
    dayMap: { value: null },
    nightMap: { value: null },
    specMap: { value: null },
    sunDir: { value: new THREE.Vector3(1, 0, 0) },
    nightDayLevel: { value: 0.05 },
    lightsGain: { value: 1.6 },
    twilightGain: { value: 0.16 },
    specGain: { value: 0.0 },        // enabled when the specular map has loaded
    rimGain: { value: 0.55 },
    sunPosER: { value: new THREE.Vector3(23500, 0, 0) },
    moonPosER: { value: new THREE.Vector3(-60, 0, 0) },
    sunRadiusER: { value: SUN_RADIUS_ER },
    moonRadiusER: { value: K1 },
    eclipseOn: { value: 0 },
    eclipseGain: { value: 1 },
    umbraLights: { value: 0.06 },
    eclipseExponent: { value: 2.2 },
  };

  // 1×1 placeholders so the shader is valid before the textures arrive
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  uniforms.dayMap.value = uniforms.nightMap.value = uniforms.specMap.value = black;

  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: earthVertex, fragmentShader: earthFragment });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS, segments, segments / 2), material);
  mesh.name = 'earth';
  group.add(mesh);

  const shellR = EARTH_RADIUS * 1.022;
  const atmoUniforms = { sunDir: uniforms.sunDir, shellRatio: { value: EARTH_RADIUS / shellR }, gain: { value: 1.1 } };
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(shellR, 96, 48),
    new THREE.ShaderMaterial({
      uniforms: atmoUniforms, vertexShader: atmoVertex, fragmentShader: atmoFragment,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
  atmosphere.name = 'atmosphere';
  group.add(atmosphere);
  scene.add(group);

  // --- textures
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const load = (file, srgb) => new Promise((resolve, reject) => {
    loader.load(assetBase + file, (t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = maxAniso;
      resolve(t);
    }, undefined, reject);
  });
  const ready = Promise.all([
    load('earth-day.jpg', true).then((t) => { uniforms.dayMap.value = t; onChange(); }),
    load('earth-night.jpg', true).then((t) => { uniforms.nightMap.value = t; onChange(); }),
    load('earth-specular.jpg', false).then((t) => { uniforms.specMap.value = t; uniforms.specGain.value = 1.0; onChange(); })
      .catch(() => { /* optional */ }),
  ]);
  // Sharper 8192×4096 day/night maps, loaded after the 4K ones are showing (only where the GPU can hold them;
  // ?hires=0 turns this off). The 4K maps stay as the fallback.
  const wantHires = renderer.capabilities.maxTextureSize >= 8192 &&
    !(typeof location !== 'undefined' && /[?&]hires=0\b/.test(location.search));
  const hiresReady = !wantHires ? Promise.resolve(false) : ready.then(() => Promise.all([
    load('earth-day-8k.jpg', true).then((t) => { const old = uniforms.dayMap.value; uniforms.dayMap.value = t; old?.dispose?.(); onChange(); }),
    load('earth-night-8k.jpg', true).then((t) => { const old = uniforms.nightMap.value; uniforms.nightMap.value = t; old?.dispose?.(); onChange(); }),
  ])).then(() => true).catch(() => false);

  // --- time / sun
  const state = { jdUT: NaN, deltaT: 0, subsolar: null };

  /** Sun direction in scene coordinates (unit Vector3). */
  function setSunDirection(v) {
    uniforms.sunDir.value.copy(v).normalize();
    onChange();
  }
  /** Sun direction from an ECEF unit vector [X,Y,Z] (or {x,y,z}). */
  function setSunDirectionECEF(e) { setSunDirection(ecefToScene(e)); }

  /**
   * Set the time shown. t: JD (UT) as a number, a JS Date, or epoch-ms via {ms}. deltaT = TT−UT seconds;
   * if omitted, the default model of astro/time.js deltaT(jd) is used (matters for old dates: hours in 2000 BC).
   * Returns the subsolar point {lat, lon, ra, dec, r, gast}.
   */
  function setTime(t, deltaT) {
    const jd = typeof t === 'number' ? t : (t instanceof Date ? jdFromDate(t) : jdFromDate(t.ms));
    if (deltaT === undefined || deltaT === null) deltaT = deltaTModel(jd);
    state.jdUT = jd; state.deltaT = deltaT;
    const ss = subsolarPoint(jd, deltaT);
    state.subsolar = ss;
    // Sun & Moon for the per-pixel solar-eclipse shading (only switched on when the Moon is near the Sun)
    const sm = sunMoonEcef(jd, deltaT);
    ecefToScene(sm.sun, uniforms.sunPosER.value);
    ecefToScene(sm.moon, uniforms.moonPosER.value);
    const S = uniforms.sunPosER.value, M = uniforms.moonPosER.value;
    const elong = S.angleTo(M);                         // geocentric Sun–Moon elongation (rad)
    uniforms.eclipseOn.value = elong < 0.03 ? 1 : 0;   // 1.7°: > Moon parallax + both radii
    state.sunMoon = sm;
    setSunDirection(latLonToVector3(ss.lat, ss.lon, 1));
    return ss;
  }

  return {
    hiresReady,
    group, mesh, atmosphere, material, uniforms, ready,
    radius: EARTH_RADIUS,
    setTime, setSunDirection, setSunDirectionECEF,
    getSunDirection: () => uniforms.sunDir.value.clone(),
    get jdUT() { return state.jdUT; },
    get subsolar() { return state.subsolar; },
    /** Apparent geocentric Sun & Moon (ECEF, Earth radii) of the current time: {sun, moon}. */
    get sunMoon() { return state.sunMoon; },
    latLonToVector3, vector3ToLatLon,
    /** Sun altitude (degrees, geocentric, no refraction) at a place for the current sun direction. */
    sunAltitudeAt(lat, lon) {
      return Math.asin(THREE.MathUtils.clamp(latLonToVector3(lat, lon, 1).dot(uniforms.sunDir.value), -1, 1)) / DEG;
    },
    /** Per-frame hook (nothing animated yet; kept for later tasks). */
    update(/* camera, dt */) {},
    dispose() {
      scene.remove(group);
      mesh.geometry.dispose(); material.dispose();
      atmosphere.geometry.dispose(); atmosphere.material.dispose();
      for (const k of ['dayMap', 'nightMap', 'specMap']) uniforms[k].value?.dispose?.();
    },
  };
}
