// eclipse-layer.js — draws the selected eclipse on the globe (task 6: solar; task 7 adds lunar).
//
// Solar eclipse = three parts:
//  1. Path of totality/annularity as a filled translucent band: a shell mesh (r = 1.0006) whose fragment shader
//     evaluates the local circumstances of every pixel from the Besselian polynomials (Newton iteration for the
//     time of maximum, then umbral radius vs Moon–Sun distance, Sun above the horizon) — exact band edges and
//     ends at any zoom, hybrid eclipses change colour along the path. Dark violet (total) / orange (annular).
//  2. Vector curves from js/astro/solar.js as fat lines (three's Line2 addon, pixel widths): central line,
//     umbral/antumbral limits, penumbral limits + rise/set curves (outline of the partial zone), maximum-at-
//     rise/set curves, iso-magnitude curves with small labels, greatest-eclipse marker.
//  3. The shadow at the current time: soft penumbral dimming and the dark umbra are computed per pixel in the
//     Earth shader (globe.js, Sun & Moon positions set by globe.setTime — physically correct at any time); this
//     layer adds crisp outlines of the umbra and penumbra (solar.js shadowAt) for the time given to setTime().
//
// Lunar eclipse (task 7): a second shell (r = 1.0006) tints where the Moon is above the horizon NOW (colour by
// phase, reddish in totality) with a crisp edge, and faintly hatches where the eclipse is in progress at
// moonrise/moonset (per pixel from sampled Moon positions); NASA-style "Moon on the horizon at P1 … P4" curves
// (lunar.js lunarVisibility) with P1/U1/… labels; a small eclipsed-Moon icon at the sub-lunar point.
//
// API: createEclipseLayer({globe, scene, camera, onChange}) → {group, setEclipse(e|null), setTime(jdUT),
//   localInfo(lat, lon), setVisibleParts({...}), visibleParts, eclipse, geometry, model, shadow, phase, lunar, dispose()}
//   Solar: model = solar.js solarModel, geometry = solarGeometry, shadow = shadowAt. Lunar: model = lunar.js
//   lunarCircumstances, geometry = lunarVisibility, shadow = moonShadowAt(current time), localInfo = lunar.js
//   localCircumstances.
// All overlays are children of globe.group (scene frame = Earth-fixed, Earth radius 1, see globe.js).

import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { latLonToVector3, ecefToScene } from './globe.js';
import { solarModel, solarGeometry, shadowAt, localCircumstances } from './astro/solar.js';
import {
  lunarCircumstances, lunarVisibility, localCircumstances as lunarLocal, moonShadowAt, moonEcef, phaseAt,
} from './astro/lunar.js';

const R_LINE = 1.0016;     // lines float slightly above the ground (no z-fighting, far side still hidden)
const R_ZONE = 1.0006;     // band shell (same tessellation as the Earth → always outside its faces)
const R_LABEL = 1.004;

export const DEFAULT_PARTS = {
  band: true,          // filled path of totality/annularity
  centralLine: true,
  umbraLimits: true,   // north/south limits of the path
  penumbra: true,      // limits of the partial zone + rise/set curves
  maxRiseSet: true,    // maximum eclipse at sunrise/sunset
  contours: true,      // iso-magnitude curves
  labels: true,        // contour labels
  greatest: true,      // greatest-eclipse marker
  shadow: true,        // per-pixel shadow in the Earth shader
  shadowOutline: true, // umbra/penumbra outline at the current time
  // lunar eclipses (task 7)
  moonUp: true,        // tint of the region where the Moon is above the horizon now (+ its edge)
  contactCurves: true, // NASA-style "Moon on the horizon at P1 … P4" curves
  contactLabels: true, // P1, U1, … labels on those curves + "eclipse at moonrise/moonset" notes
  riseSetZone: true,   // faint hatching where the eclipse is in progress at moonrise or moonset
  moonMarker: true,    // small eclipsed-Moon icon at the sub-lunar point (current time)
};

const COLORS = {
  total: { fill: new THREE.Color(0.05, 0.004, 0.1), glow: new THREE.Color(0.72, 0.42, 1.0), line: 0xf3e8ff, limit: 0xc9a2ff },
  annular: { fill: new THREE.Color(0.55, 0.2, 0.01), glow: new THREE.Color(1.0, 0.7, 0.18), line: 0xffe08a, limit: 0xffb347 },
  penumbra: 0xffd98a,
  contour: 0xffcf7a,
  umbraNow: 0xff5a4a,
  penumbraNow: 0xbfd8ff,
};

// ----------------------------------------------------------------------------------------- band shader
const zoneVertex = /* glsl */`
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const zoneFragment = /* glsl */`
uniform float cX[6];
uniform float cY[6];
uniform float cD[6];
uniform float cMu[6];
uniform float cL1[6];
uniform float cL2[6];
uniform float tanf1;
uniform float tanf2;
uniform float tStart;        // greatest eclipse (hours from t0): first guess of the iteration
uniform float tMin;
uniform float tMax;
uniform vec3 fillTotal;
uniform vec3 glowTotal;
uniform vec3 fillAnnular;
uniform vec3 glowAnnular;
uniform float bandAlpha;
uniform float glowAlpha;
uniform float showBand;
uniform float partialTint;   // optional faint tint of the partial zone by magnitude (0 = off)
varying vec3 vPos;

const float BA = 0.99664718933525;   // WGS84 b/a

float pv(float c[6], float t) { return ((((c[5] * t + c[4]) * t + c[3]) * t + c[2]) * t + c[1]) * t + c[0]; }
float pd(float c[6], float t) { return (((5.0 * c[5] * t + 4.0 * c[4]) * t + 3.0 * c[3]) * t + 2.0 * c[2]) * t + c[1]; }

void main() {
  vec3 n = normalize(vPos);                          // geodetic normal (scene frame: y = north)
  float lam = atan(-n.z, n.x);
  float U = atan(BA * n.y, length(n.xz));
  float rs = BA * sin(U), rc = cos(U);               // rho sin(phi'), rho cos(phi')
  float t = tStart;
  float u, v, a, b, xi, eta, zeta, dmu, sd, cd;
  for (int i = 0; i < 7; i++) {                      // time of maximum for this place
    float x = pv(cX, t), y = pv(cY, t), d = pv(cD, t), mu = pv(cMu, t);
    dmu = pd(cMu, t);
    float dd = pd(cD, t);
    float H = mu + lam;
    sd = sin(d); cd = cos(d);
    float sH = sin(H), cH = cos(H);
    xi = rc * sH; eta = rs * cd - rc * cH * sd; zeta = rs * sd + rc * cH * cd;
    u = x - xi; v = y - eta;
    a = pd(cX, t) - dmu * rc * cH;
    b = pd(cY, t) - (dmu * xi * sd - zeta * dd);
    if (i == 6) break;                               // last pass: state at the converged t
    // far from the path after a few steps: nothing to draw (saves most of the work on most pixels)
    if (i == 3 && partialTint <= 0.0 && length(vec2(u, v)) > abs(pv(cL2, t)) + 0.15) discard;
    t = clamp(t - (u * a + v * b) / (a * a + b * b), tMin, tMax);
  }
  float m = length(vec2(u, v));
  float L1 = pv(cL1, t) - zeta * tanf1, L2 = pv(cL2, t) - zeta * tanf2;
  float n2 = a * a + b * b;
  // central phase visible if the Sun is up at maximum or at one of the internal contacts
  float halfDur = sqrt(max(L2 * L2 - m * m, 0.0) / n2);
  float zetaDot = -dmu * xi * cd;
  float sunUp = zeta + abs(zetaDot) * halfDur;
  float edge = abs(L2) - m;                          // > 0 inside the path
  float fw = max(fwidth(edge), 1e-6);
  float inBand = smoothstep(-fw, fw, edge) * smoothstep(-0.002, 0.002, sunUp) * showBand;
  float glow = 1.0 - smoothstep(0.0, 0.11 * abs(L2) + 0.9 * fw, edge);
  bool total = L2 < 0.0;
  vec3 col = mix(total ? fillTotal : fillAnnular, total ? glowTotal : glowAnnular, glow);
  float alpha = inBand * mix(bandAlpha, glowAlpha, glow);
  if (partialTint > 0.0 && alpha < 0.01) {
    float mag = clamp((L1 - m) / (L1 + L2), 0.0, 1.0);
    alpha = partialTint * mag * smoothstep(-0.002, 0.002, zeta);
    col = vec3(1.0, 0.85, 0.5);
  }
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

// ----------------------------------------------------------------------------------------- lunar shell shader
// Per pixel: topocentric sine of the Moon's altitude for the WGS84 surface point (geodetic normal = sphere normal,
// as in globe.js). "Now": tint where the Moon is up at the current time + a crisp 1–2 px edge (the Moon-on-the-
// horizon circle). Regions: the Moon's altitude at sample times P1…P4 (≤ 48, every 10 min + contacts); where it is
// up at some but not all samples the eclipse is in progress at moonrise/moonset → faint screen-space hatching.
const LUNAR_SAMPLES = 48;
const lunarFragment = /* glsl */`
uniform vec3 moonNow;
uniform float s0;            // sine of the altitude threshold (0 = geometric horizon)
uniform vec3 nowColor;
uniform float nowAlpha;
uniform float edgeAlpha;
uniform float showNow;
uniform vec3 moonS[${LUNAR_SAMPLES}];
uniform int nS;
uniform float showRegions;
uniform vec3 hatchColor;
uniform float hatchAlpha;
uniform float hatchScale;    // device pixels between hatch lines
varying vec3 vPos;
const float E2 = 0.00669437999014;
float sinAlt(vec3 M, vec3 P, vec3 n) { vec3 d = M - P; return dot(d, n) * inversesqrt(dot(d, d)); }
void main() {
  vec3 n = normalize(vPos);
  float N = inversesqrt(1.0 - E2 * n.y * n.y);
  vec3 P = vec3(N * n.x, N * (1.0 - E2) * n.y, N * n.z);
  vec3 rgb = vec3(0.0);      // premultiplied
  float a = 0.0;
  if (showRegions > 0.5) {
    bool any = false, all = true;
    for (int i = 0; i < ${LUNAR_SAMPLES}; i++) {
      if (i >= nS) break;
      bool up = sinAlt(moonS[i], P, n) > s0;
      any = any || up; all = all && up;
    }
    if (any && !all) {
      float hs = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / hatchScale) - 0.5) * hatchScale;
      float h = (1.0 - smoothstep(0.35, 1.1, hs)) * hatchAlpha + 0.012;
      rgb = hatchColor * h; a = h;
    }
  }
  if (showNow > 0.5) {
    float s = sinAlt(moonNow, P, n) - s0;
    float fw = max(fwidth(s), 1e-6);
    float up = smoothstep(-fw, fw, s) * nowAlpha;
    float edge = (1.0 - smoothstep(0.8 * fw, 1.9 * fw, abs(s))) * edgeAlpha;
    float t = max(up, edge);
    vec3 c = mix(nowColor, min(nowColor * 0.6 + 0.45, vec3(1.0)), edge / max(t, 1e-6));
    rgb = c * t + rgb * (1.0 - t); a = t + a * (1.0 - t);
  }
  if (a < 0.003) discard;
  gl_FragColor = vec4(rgb / a, a);
  #include <colorspace_fragment>
}`;

// Moon-up tint by the phase at the current time (night side mostly: the Moon is opposite the Sun)
const LUNAR_TINT = {
  none: { color: new THREE.Color(0.55, 0.68, 1.0), alpha: 0.07 },
  penumbral: { color: new THREE.Color(0.6, 0.7, 1.0), alpha: 0.09 },
  partial: { color: new THREE.Color(1.0, 0.65, 0.4), alpha: 0.1 },
  total: { color: new THREE.Color(1.0, 0.3, 0.15), alpha: 0.11 },
};
// NASA-like curve styles: penumbral contacts dashed grey-blue, umbral orange, totality red
const LUNAR_CURVES = {
  P: { color: 0xb9c8e6, css: '#cfdcf5', width: 1.3, dashed: true },
  U: { color: 0xffad5c, css: '#ffc285', width: 1.5, dashed: false },
  T: { color: 0xff5f4a, css: '#ff8f7d', width: 1.6, dashed: false },
};
const curveStyle = (name) => (name[0] === 'P' ? LUNAR_CURVES.P : name === 'U2' || name === 'U3' ? LUNAR_CURVES.T : LUNAR_CURVES.U);

/** Draws a small eclipsed Moon (north up, east left, as on the sky) from moonShadowAt() into a 2D context. */
function drawMoonIcon(ctx, S, sh) {
  const r = S * 0.4, cx = S / 2, cy = S / 2;
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r + S * 0.06, 0, 2 * Math.PI); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.clip();
  const total = sh && sh.phase === 'total';
  ctx.fillStyle = '#e8e4d8'; ctx.fillRect(0, 0, S, S);
  if (sh && sh.phase !== 'none') {
    const sx = cx - sh.shadowX * r, sy = cy - sh.shadowY * r;     // east is left on the sky
    const pr = sh.penumbraMoonRadii * r, ur = sh.umbraMoonRadii * r;
    const g = ctx.createRadialGradient(sx, sy, ur, sx, sy, pr);
    g.addColorStop(0, 'rgba(20,16,30,0.55)'); g.addColorStop(1, 'rgba(20,16,30,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(sx, sy, ur, 0, 2 * Math.PI);
    ctx.fillStyle = total ? '#b3401c' : 'rgba(110,38,18,0.95)'; ctx.fill();
    if (total) {   // brighter rim on the side farther from the shadow centre
      const rg = ctx.createRadialGradient(sx, sy, Math.max(0, ur - 2 * r), sx, sy, ur);
      rg.addColorStop(0, 'rgba(90,20,8,0.9)'); rg.addColorStop(1, 'rgba(230,110,50,0.6)');
      ctx.fillStyle = rg; ctx.fill();
    }
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.lineWidth = S * 0.035; ctx.strokeStyle = total ? 'rgba(255,170,130,0.9)' : 'rgba(255,255,255,0.85)'; ctx.stroke();
}

// ----------------------------------------------------------------------------------------- helpers

/** Flat [x,y,z, x,y,z, ...] segment pairs (for LineSegmentsGeometry) from polylines of {lat, lon}. */
function pairsFromPolylines(polys, r, closed = false) {
  const out = [];
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  for (const pl of polys) {
    if (!pl || pl.length < 2) continue;
    const n = pl.length;
    for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
      const p = pl[i], q = pl[(i + 1) % n];
      latLonToVector3(p.lat, p.lon, r, v); latLonToVector3(q.lat, q.lon, r, w);
      // long chords sag below the surface: subdivide so the line stays above the ground
      const ang = v.angleTo(w), k = Math.max(1, Math.ceil(ang / (0.8 * Math.PI / 180)));
      let prev = v.clone();
      for (let j = 1; j <= k; j++) {
        const cur = j === k ? w.clone() : v.clone().lerp(w, j / k).setLength(r);
        out.push(prev.x, prev.y, prev.z, cur.x, cur.y, cur.z);
        prev = cur;
      }
    }
  }
  return out;
}

function makeLines(name, color, width, { opacity = 1, dashed = false, dashSize = 6, gapSize = 4 } = {}) {
  const geom = new LineSegmentsGeometry();
  const mat = new LineMaterial({
    color, linewidth: width, transparent: true, opacity, depthTest: true, depthWrite: false,
    dashed, dashSize, gapSize, worldUnits: false,
  });
  const obj = new LineSegments2(geom, mat);
  obj.name = name;
  obj.renderOrder = 3;
  obj.frustumCulled = false;
  obj.visible = false;
  return obj;
}

function setLinePositions(obj, flat) {
  if (!flat.length) { obj.visible = false; obj.userData.has = false; return; }
  obj.geometry.dispose();
  obj.geometry = new LineSegmentsGeometry();
  obj.geometry.setPositions(flat);
  if (obj.material.dashed) obj.computeLineDistances();
  obj.userData.has = true;
}

/** Small text sprite with constant pixel size (sizeAttenuation off, scaled per frame from the viewport). */
function makeLabel(text, { color = '#ffe2a8', px = 11, horizonCull = false } = {}) {
  const dpr = 2, font = `600 ${px * dpr}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 8 * dpr, h = Math.ceil(px * dpr * 1.5);
  c.width = w; c.height = h;
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3 * dpr; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round';
  ctx.strokeText(text, w / 2, h / 2);
  ctx.fillStyle = color; ctx.fillText(text, w / 2, h / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: true, depthWrite: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.renderOrder = 5;
  constantPixelSize(sp, h / dpr, w / h, { horizonCull });
  return sp;
}

/**
 * Keeps a sizeAttenuation:false sprite `hCss` CSS pixels tall (aspect w/h) whatever the viewport.
 * horizonCull: the sprite is drawn without depth test (a flat camera-facing quad would otherwise be cut by the
 * curved globe surface at oblique angles) and hidden instead when its anchor is behind the globe's horizon
 * (same test as the city labels: dot(P̂, (C − P)/|C − P|) > 0.02).
 */
function constantPixelSize(sp, hCss, aspect, { horizonCull = false } = {}) {
  const vp = new THREE.Vector4(), wp = new THREE.Vector3(), cp = new THREE.Vector3();
  if (horizonCull) sp.material.depthTest = false;
  sp.onBeforeRender = (renderer, scene, camera) => {
    renderer.getCurrentViewport(vp);
    const hPx = vp.w / renderer.getPixelRatio();
    let k = hCss / (camera.projectionMatrix.elements[5] * hPx / 2);
    if (horizonCull) {
      sp.getWorldPosition(wp); camera.getWorldPosition(cp);
      const face = wp.clone().normalize().dot(cp.sub(wp).normalize());
      if (face < 0.02) k = 1e-9;
    }
    sp.scale.set(k * aspect, k, 1);
    sp.updateMatrixWorld();
  };
}

/** Ring-and-dot marker sprite (greatest eclipse). */
function makeMarker(px = 16) {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 22, 0, 2 * Math.PI); ctx.stroke();
  ctx.lineWidth = 5; ctx.strokeStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 22, 0, 2 * Math.PI); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(S / 2, S / 2, 6, 0, 2 * Math.PI); ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: true, depthWrite: false, transparent: true }));
  sp.renderOrder = 6;
  constantPixelSize(sp, px, 1);
  return sp;
}

// ----------------------------------------------------------------------------------------- layer

/**
 * @param {{globe: object, scene?: THREE.Scene, camera?: THREE.Camera, onChange?: () => void}} o
 */
export function createEclipseLayer({ globe, scene, camera, onChange = () => {} }) {
  void scene; void camera;
  const group = new THREE.Group();
  group.name = 'eclipse-layer';
  globe.group.add(group);

  // band shell
  const segW = globe.mesh?.geometry?.parameters?.widthSegments ?? 128;
  const segH = globe.mesh?.geometry?.parameters?.heightSegments ?? 64;
  const zero6 = () => [0, 0, 0, 0, 0, 0];
  const zoneUniforms = {
    cX: { value: zero6() }, cY: { value: zero6() }, cD: { value: zero6() }, cMu: { value: zero6() },
    cL1: { value: zero6() }, cL2: { value: zero6() },
    tanf1: { value: 0 }, tanf2: { value: 0 }, tStart: { value: 0 }, tMin: { value: -3 }, tMax: { value: 3 },
    fillTotal: { value: COLORS.total.fill }, glowTotal: { value: COLORS.total.glow },
    fillAnnular: { value: COLORS.annular.fill }, glowAnnular: { value: COLORS.annular.glow },
    bandAlpha: { value: 0.55 }, glowAlpha: { value: 0.8 }, showBand: { value: 1 }, partialTint: { value: 0 },
  };
  const zone = new THREE.Mesh(
    new THREE.SphereGeometry(R_ZONE, segW, segH),
    new THREE.ShaderMaterial({
      uniforms: zoneUniforms, vertexShader: zoneVertex, fragmentShader: zoneFragment,
      transparent: true, depthWrite: false, depthTest: true,
    }));
  zone.name = 'eclipse-zone';
  zone.renderOrder = 2;
  zone.visible = false;
  group.add(zone);

  const lines = {
    contours: makeLines('contours', COLORS.contour, 1.1, { opacity: 0.6, dashed: true, dashSize: 6, gapSize: 4 }),
    maxRiseSet: makeLines('max-rise-set', COLORS.penumbra, 1.1, { opacity: 0.6, dashed: true, dashSize: 2, gapSize: 4 }),
    penumbra: makeLines('penumbra-limits', COLORS.penumbra, 1.6, { opacity: 0.85 }),
    umbraLimits: makeLines('umbra-limits', COLORS.total.limit, 1.6, { opacity: 0.95 }),
    centralLine: makeLines('central-line', COLORS.total.line, 2.0, { opacity: 0.95 }),
    penumbraNow: makeLines('penumbra-now', COLORS.penumbraNow, 1.3, { opacity: 0.5 }),
    umbraNow: makeLines('umbra-now', COLORS.umbraNow, 1.8, { opacity: 0.95 }),
  };
  for (const l of Object.values(lines)) group.add(l);

  const labelGroup = new THREE.Group();
  labelGroup.name = 'eclipse-labels';
  group.add(labelGroup);

  // greatest-eclipse marker: ring + dot sprite of constant pixel size
  const marker = makeMarker();
  marker.name = 'greatest-eclipse';
  marker.visible = false;
  group.add(marker);

  // ---- lunar objects (task 7)
  const lunarUniforms = {
    moonNow: { value: new THREE.Vector3(60, 0, 0) }, s0: { value: 0 },
    nowColor: { value: LUNAR_TINT.none.color.clone() }, nowAlpha: { value: LUNAR_TINT.none.alpha }, edgeAlpha: { value: 0.8 },
    showNow: { value: 1 },
    moonS: { value: Array.from({ length: LUNAR_SAMPLES }, () => new THREE.Vector3()) }, nS: { value: 0 },
    showRegions: { value: 1 }, hatchColor: { value: new THREE.Color(0.85, 0.9, 1.0) }, hatchAlpha: { value: 0.11 },
    hatchScale: { value: 8 * Math.min(window.devicePixelRatio || 1, 2) },
  };
  const lunarZone = new THREE.Mesh(
    new THREE.SphereGeometry(R_ZONE, segW, segH),
    new THREE.ShaderMaterial({
      uniforms: lunarUniforms, vertexShader: zoneVertex, fragmentShader: lunarFragment,
      transparent: true, depthWrite: false, depthTest: true,
    }));
  lunarZone.name = 'lunar-zone';
  lunarZone.renderOrder = 2;
  lunarZone.visible = false;
  group.add(lunarZone);
  const lunarLines = {};
  for (const k of ['P1', 'U1', 'U2', 'U3', 'U4', 'P4']) {
    const st = curveStyle(k);
    lunarLines[k] = makeLines(`lunar-${k}`, st.color, st.width, { opacity: 0.9, dashed: st.dashed, dashSize: 7, gapSize: 5 });
    group.add(lunarLines[k]);
  }
  const lunarLabels = new THREE.Group();
  lunarLabels.name = 'lunar-labels';
  group.add(lunarLabels);
  const moonCanvas = document.createElement('canvas');
  moonCanvas.width = moonCanvas.height = 64;
  const moonTex = new THREE.CanvasTexture(moonCanvas);
  moonTex.colorSpace = THREE.SRGBColorSpace;
  const moonMarker = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, sizeAttenuation: false, depthTest: true, depthWrite: false, transparent: true }));
  moonMarker.name = 'sub-lunar-moon';
  moonMarker.renderOrder = 6;
  moonMarker.visible = false;
  constantPixelSize(moonMarker, 20, 1, { horizonCull: true });
  group.add(moonMarker);
  const lunar = { zone: lunarZone, lines: lunarLines, labels: lunarLabels, moonMarker, uniforms: lunarUniforms };

  const parts = { ...DEFAULT_PARTS };
  const state = { eclipse: null, model: null, geometry: null, kind: null, jdUT: NaN, shadow: null, phase: null, iconKey: '' };

  function applyVisibility() {
    const isLunar = state.kind === 'lunar';
    lunarZone.visible = isLunar && (parts.moonUp || parts.riseSetZone);
    lunarUniforms.showNow.value = parts.moonUp ? 1 : 0;
    lunarUniforms.showRegions.value = parts.riseSetZone ? 1 : 0;
    for (const l of Object.values(lunarLines)) l.visible = isLunar && parts.contactCurves && !!l.userData.has;
    lunarLabels.visible = isLunar && parts.contactLabels && parts.contactCurves;
    moonMarker.visible = isLunar && parts.moonMarker && !!state.shadow;
    const solar = state.kind === 'solar';
    zone.visible = solar && parts.band && state.model?.eclipse?.kind !== 'partial';
    for (const [key, obj] of Object.entries(lines)) {
      const p = key === 'umbraNow' || key === 'penumbraNow' ? parts.shadowOutline : parts[key];
      obj.visible = solar && !!p && !!obj.userData.has;
    }
    labelGroup.visible = solar && parts.labels && parts.contours;
    marker.visible = solar && parts.greatest && !!state.geometry?.greatest;
    globe.uniforms.eclipseGain.value = parts.shadow ? 1 : 0;
    onChange();
  }

  function clearLabels() {
    for (const c of [...labelGroup.children]) { labelGroup.remove(c); c.material.map.dispose(); c.material.dispose(); }
  }

  function clear() {
    state.eclipse = state.model = state.geometry = state.shadow = null;
    state.kind = null; state.phase = null; state.iconKey = '';
    for (const l of Object.values(lines)) { setLinePositions(l, []); }
    for (const l of Object.values(lunarLines)) { setLinePositions(l, []); }
    clearLabels();
    for (const c of [...lunarLabels.children]) { lunarLabels.remove(c); c.material.map.dispose(); c.material.dispose(); }
    applyVisibility();
  }

  function setLunar(e) {
    const L = lunarCircumstances(e);
    const g = lunarVisibility(L);
    state.model = L; state.geometry = g; state.kind = 'lunar';
    // contact curves (closed "Moon on the horizon" loops) + labels on their rising (west) and setting (east) halves
    for (const c of g.contacts) {
      setLinePositions(lunarLines[c.name], pairsFromPolylines([c.loop], R_LINE, true));
      const st = curveStyle(c.name), n = c.loop.length;
      for (const brg of [90, 270]) {
        const p = c.loop[Math.round(brg / 360 * n) % n];
        const sp = makeLabel(c.name, { color: st.css, px: 11, horizonCull: true });
        sp.position.copy(latLonToVector3(p.lat, p.lon, R_LABEL));
        lunarLabels.add(sp);
      }
    }
    // zone notes (NASA: "eclipse at moonrise" west of the Moon-up region, "at moonset" east), on the horizon curve
    // of greatest eclipse = between the P1 and P4 curves
    const n = g.max.loop.length;
    for (const [brg, text] of [[270, 'eclipse at moonrise'], [90, 'eclipse at moonset']]) {
      const p = g.max.loop[Math.round(brg / 360 * n) % n];
      const sp = makeLabel(text, { color: '#dfe6f5', px: 10, horizonCull: true });
      sp.material.opacity = 0.85;
      sp.position.copy(latLonToVector3(p.lat, p.lon, R_LABEL));
      lunarLabels.add(sp);
    }
    // sampled Moon positions for the moonrise/moonset hatching (≤ LUNAR_SAMPLES; thinned if the eclipse is long)
    const S = g.samples, idx = [];
    const step = Math.max(1, Math.ceil(S.moons.length / LUNAR_SAMPLES));
    for (let i = 0; i < S.moons.length; i += step) idx.push(i);
    if (idx[idx.length - 1] !== S.moons.length - 1) idx[Math.min(idx.length, LUNAR_SAMPLES - 1)] = S.moons.length - 1;
    idx.forEach((k, i) => ecefToScene(S.moons[k], lunarUniforms.moonS.value[i]));
    lunarUniforms.nS.value = idx.length;
    lunarUniforms.s0.value = Math.sin(S.h0 * Math.PI / 180);
  }

  function setSolar(e) {
    const model = solarModel(e);
    const g = solarGeometry(e);
    state.model = model; state.geometry = g; state.kind = 'solar';
    // band shader uniforms
    const pad = (arr) => { const a = zero6(); arr.forEach((v, i) => { a[i] = v; }); return a; };
    const co = model.coefficients;
    zoneUniforms.cX.value = pad(co.x); zoneUniforms.cY.value = pad(co.y); zoneUniforms.cD.value = pad(co.d);
    zoneUniforms.cMu.value = pad(co.mu); zoneUniforms.cL1.value = pad(co.l1); zoneUniforms.cL2.value = pad(co.l2);
    zoneUniforms.tanf1.value = model.tanf1; zoneUniforms.tanf2.value = model.tanf2;
    zoneUniforms.tStart.value = model.tg;
    zoneUniforms.tMin.value = -model.span; zoneUniforms.tMax.value = model.span;
    // colours by kind (hybrid: band colour varies per pixel; lines use the total style)
    const k = e.kind === 'annular' ? COLORS.annular : COLORS.total;
    lines.centralLine.material.color.set(k.line);
    lines.umbraLimits.material.color.set(k.limit);
    // vector curves
    setLinePositions(lines.centralLine, pairsFromPolylines(g.centralLine, R_LINE));
    setLinePositions(lines.umbraLimits, pairsFromPolylines([...g.umbra.north, ...g.umbra.south], R_LINE));
    setLinePositions(lines.penumbra, [
      ...pairsFromPolylines([...g.penumbra.north, ...g.penumbra.south], R_LINE),
      ...pairsFromPolylines(g.riseSet, R_LINE, true),
    ]);
    setLinePositions(lines.maxRiseSet, pairsFromPolylines(g.maxRiseSet, R_LINE));
    setLinePositions(lines.contours, pairsFromPolylines(g.contours.flatMap((c) => [...c.north, ...c.south]), R_LINE));
    // contour labels: at the point of each contour segment nearest in time to greatest eclipse
    clearLabels();
    const tg = e.jdUT_max;
    for (const c of g.contours) {
      for (const seg of [...c.north, ...c.south]) {
        if (seg.length < 8) continue;
        let best = seg[0];
        for (const p of seg) if (Math.abs(p.jdUT - tg) < Math.abs(best.jdUT - tg)) best = p;
        const sp = makeLabel(c.magnitude.toFixed(1));
        sp.position.copy(latLonToVector3(best.lat, best.lon, R_LABEL));
        labelGroup.add(sp);
      }
    }
    // greatest eclipse marker
    if (g.greatest) marker.position.copy(latLonToVector3(g.greatest.lat, g.greatest.lon, R_LABEL));
  }

  /** Select the eclipse to draw (eclipse-search object) or null. Lunar eclipses: handled in task 7. */
  function setEclipse(e) {
    if (!e) { clear(); return; }
    if (e === state.eclipse) return;
    clear();
    state.eclipse = e;
    if (e.type === 'solar') setSolar(e);
    else if (e.type === 'lunar') setLunar(e);
    if (Number.isFinite(state.jdUT)) setTime(state.jdUT);
    applyVisibility();
  }

  /** Current time (JD UT): updates the umbra/penumbra outlines. (The Earth shader's shadow follows globe.setTime.) */
  function setTime(jdUT) {
    state.jdUT = jdUT;
    if (state.kind === 'lunar') { setLunarTime(jdUT); return; }
    if (state.kind !== 'solar') return;
    const sh = shadowAt(state.model, jdUT);
    state.shadow = sh;
    setLinePositions(lines.umbraNow, pairsFromPolylines(sh.umbra, R_LINE + 0.0004, true));
    setLinePositions(lines.penumbraNow, pairsFromPolylines(sh.penumbra, R_LINE, true));
    lines.umbraNow.material.color.set(sh.umbraKind === 'annular' ? COLORS.annular.limit : COLORS.umbraNow);
    applyVisibility();
  }

  /** Lunar: Moon-up tint/edge, phase colour and the sub-lunar Moon icon for jdUT. */
  function setLunarTime(jdUT) {
    const L = state.model;
    const M = moonEcef(jdUT, L.deltaT, { fast: true });
    ecefToScene(M, lunarUniforms.moonNow.value);
    const phase = phaseAt(L, jdUT);
    state.phase = phase;
    const tint = LUNAR_TINT[phase];
    lunarUniforms.nowColor.value.copy(tint.color); lunarUniforms.nowAlpha.value = tint.alpha;
    const sh = moonShadowAt(jdUT, { deltaT: L.deltaT, shadowRule: L.shadowRule });
    state.shadow = sh;
    moonMarker.position.copy(latLonToVector3(sh.subLunar.lat, sh.subLunar.lon, R_LABEL));
    // redraw the icon only when it visibly changes
    const key = `${sh.phase}|${sh.shadowX.toFixed(2)}|${sh.shadowY.toFixed(2)}`;
    if (key !== state.iconKey) {
      state.iconKey = key;
      drawMoonIcon(moonCanvas.getContext('2d'), moonCanvas.width, sh);
      moonTex.needsUpdate = true;
    }
    applyVisibility();
  }

  /** Local circumstances of the current eclipse at a place (solar.js / lunar.js localCircumstances), or null. */
  function localInfo(lat, lon, height = 0) {
    if (state.kind === 'solar') return localCircumstances(state.model, lat, lon, height);
    if (state.kind === 'lunar') return lunarLocal(state.model, lat, lon, height);
    return null;
  }

  /** Show/hide parts: {band, centralLine, umbraLimits, penumbra, maxRiseSet, contours, labels, greatest, shadow, shadowOutline}. */
  function setVisibleParts(p) { Object.assign(parts, p); applyVisibility(); }

  function dispose() {
    clear();
    globe.group.remove(group);
    zone.geometry.dispose(); zone.material.dispose();
    for (const l of Object.values(lines)) { l.geometry.dispose(); l.material.dispose(); }
    marker.material.map.dispose(); marker.material.dispose();
    lunarZone.geometry.dispose(); lunarZone.material.dispose();
    for (const l of Object.values(lunarLines)) { l.geometry.dispose(); l.material.dispose(); }
    moonTex.dispose(); moonMarker.material.dispose();
  }

  return {
    group, zone, lines, labels: labelGroup, marker, lunar,
    setEclipse, setTime, localInfo, setVisibleParts,
    get visibleParts() { return { ...parts }; },
    get eclipse() { return state.eclipse; },
    get model() { return state.model; },
    get geometry() { return state.geometry; },
    get shadow() { return state.shadow; },
    /** Lunar: phase at the current time ('none'|'penumbral'|'partial'|'total'), else null. */
    get phase() { return state.phase; },
    dispose,
  };
}
