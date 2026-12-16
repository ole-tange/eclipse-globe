// controls.js — camera controls for the globe (Ole's Spikemap pattern, adapted to a sphere).
//
// Camera state  cam = { lat, lon, d, az, tilt, ox, oy }
//   lat, lon  degrees: the point on the globe surface the camera looks at (always screen centre
//             of the un-offset view).
//   d         Earth radii: distance from that SURFACE POINT to the camera (≈ altitude when tilt=0).
//             Distance from Earth's centre = sqrt((1 + d·cos tilt)² + (d·sin tilt)²).
//   az        radians: heading = compass direction toward the top of the screen (0 = north up,
//             +π/2 = east up). Rotation about the local vertical.
//   tilt      radians: 0 = looking straight down at (lat, lon), up to LIMITS.maxTilt (70°).
//             The camera tilts by moving backwards (away from the heading direction).
//   ox, oy    picture slide (WASD) in half-window units (NDC), |ox|,|oy| ≤ 0.9; +ox = picture right,
//             +oy = picture up. Applied with camera.setViewOffset.
// Every input only changes these numbers and calls touch(); touch() rebuilds the three.js camera
// pose and calls onChange() (main.js's render-dirty flag).
//
// Internally the look-at point + heading form a "frame" quaternion F = Ry(lon)·Rz(lat)·Rx(−az)
// that maps the reference frame (up = +X, forward/north = +Y, right/east = −Z) at lat 0, lon 0
// to the local frame. Panning and grabbing rotate F (so the poles are not special); lat/lon/az are
// then read back from F. Scene/ECEF mapping as in globe.js (scene.y = north pole).
//
// The pure math (frameQuat, camFromFrame, clampCam, cameraPose, rayFromCam, spherePoint,
// panCam, grabCam, zoomAtCam) is DOM-free and exported for Node tests.

import * as THREE from 'three';
import { latLonToVector3, vector3ToLatLon } from './globe.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export const LIMITS = {
  minD: 0.02,          // Earth radii above the look-at point (~130 km)
  maxD: 15,
  maxTilt: 70 * DEG,
  maxLat: 90,          // pole crossing is handled by the quaternion, lat only needs [-90, 90]
  maxOffset: 0.9,
};

export const SPEED = {
  rotate: 1.2,         // rad/s  (Ctrl+←/→, Q/E)
  tilt: 0.8,           // rad/s  (Ctrl+↑/↓, PgUp/PgDn)
  zoom: 1.6,           // d *= exp(±1.6·dt)
  pan: 0.9,            // surface arc (radians) per second ≈ 0.9·d/(1+0.5·d)
  slide: 0.8,          // half-windows per second (WASD)
  dragRotate: 0.005,   // rad per px (right/shift drag, horizontal)
  dragTilt: 0.004,     // rad per px (right/shift drag, vertical; also two-finger vertical move)
  wheel: 0.0012,       // d *= exp(deltaY·0.0012)
};

const CLICK_PX = 5;

const _X = new THREE.Vector3(1, 0, 0), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** Wrap an angle in radians to (−π, π]. */
export function wrapPi(a) {
  a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a === -Math.PI ? Math.PI : a;
}
/** Wrap degrees to (−180, 180]. */
export function wrap180(a) {
  a = ((a + 180) % 360 + 360) % 360 - 180;
  return a === -180 ? 180 : a;
}

/** Frame quaternion F = Ry(lon)·Rz(lat)·Rx(−az) (lat/lon degrees, az radians). */
export function frameQuat(lat, lon, az, target = new THREE.Quaternion()) {
  target.setFromAxisAngle(_Y, lon * DEG);
  _q1.setFromAxisAngle(_Z, lat * DEG);
  _q2.setFromAxisAngle(_X, -az);
  return target.multiply(_q1).multiply(_q2);
}

/** Local unit vectors of a frame quaternion: up (look-at point), fwd (heading), right. */
export function frameAxes(q, out = { up: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3() }) {
  out.up.set(1, 0, 0).applyQuaternion(q);
  out.fwd.set(0, 1, 0).applyQuaternion(q);
  out.right.set(0, 0, -1).applyQuaternion(q);
  return out;
}

/** Read {lat, lon, az} back from a frame quaternion (robust at and across the poles). */
export function camFromFrame(q, out = {}) {
  const { up, fwd } = frameAxes(q);
  const ll = vector3ToLatLon(up);
  const lo = ll.lon * DEG;
  // east/north at the (possibly degenerate) longitude; consistent with frameQuat even at the pole
  const E = new THREE.Vector3(-Math.sin(lo), 0, -Math.cos(lo));
  const N = new THREE.Vector3().crossVectors(up, E).normalize();
  out.lat = ll.lat; out.lon = ll.lon;
  out.az = Math.atan2(fwd.dot(E), fwd.dot(N));
  return out;
}

/** Clamp/normalise a cam state in place: tilt, zoom, latitude, offsets; wraps lon and az. */
export function clampCam(cam) {
  const c = THREE.MathUtils.clamp;
  cam.d = c(Number.isFinite(cam.d) ? cam.d : 2.2, LIMITS.minD, LIMITS.maxD);
  cam.tilt = c(Number.isFinite(cam.tilt) ? cam.tilt : 0, 0, LIMITS.maxTilt);
  cam.lat = c(Number.isFinite(cam.lat) ? cam.lat : 0, -LIMITS.maxLat, LIMITS.maxLat);
  cam.lon = wrap180(Number.isFinite(cam.lon) ? cam.lon : 0);
  cam.az = wrapPi(Number.isFinite(cam.az) ? cam.az : 0);
  cam.ox = c(cam.ox || 0, -LIMITS.maxOffset, LIMITS.maxOffset);
  cam.oy = c(cam.oy || 0, -LIMITS.maxOffset, LIMITS.maxOffset);
  return cam;
}

/**
 * Camera pose for a cam state: {position, quaternion, up (screen-up), target (look-at point),
 * dist (from Earth centre)}. Camera basis: X = right, Y = cosT·fwd + sinT·up, Z = cosT·up − sinT·fwd.
 */
export function cameraPose(cam, radius = 1) {
  const F = frameQuat(cam.lat, cam.lon, cam.az);
  const { up, fwd, right } = frameAxes(F);
  const ct = Math.cos(cam.tilt), st = Math.sin(cam.tilt);
  const zAxis = up.clone().multiplyScalar(ct).addScaledVector(fwd, -st);
  const yAxis = fwd.clone().multiplyScalar(ct).addScaledVector(up, st);
  const target = up.clone().multiplyScalar(radius);
  const position = target.clone().addScaledVector(zAxis, cam.d * radius);
  const m = new THREE.Matrix4().makeBasis(right, yAxis, zAxis);
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(m);
  return { position, quaternion, up: yAxis, target, dist: position.length() };
}

/** Near/far planes for a camera at `dist` from Earth's centre. */
export function clipPlanes(dist, radius = 1) {
  const h = Math.max(dist - radius, 1e-6);
  return { near: Math.max(h * 0.4, 1e-4 * radius), far: dist + 3 * radius };
}

/**
 * Put the pose of `cam` on a three.js PerspectiveCamera (position, orientation, up, near/far,
 * view offset). viewW/viewH = full canvas size in CSS px (for setViewOffset).
 */
export function applyCam(camera, cam, viewW, viewH, radius = 1) {
  const p = cameraPose(cam, radius);
  camera.position.copy(p.position);
  camera.quaternion.copy(p.quaternion);
  camera.up.copy(p.up);
  camera.updateMatrixWorld(true);
  const { near, far } = clipPlanes(p.dist, radius);
  camera.near = near; camera.far = far;
  if ((cam.ox || cam.oy) && viewW > 0 && viewH > 0) {
    camera.setViewOffset(viewW, viewH, -cam.ox * viewW / 2, cam.oy * viewH / 2, viewW, viewH);
  } else if (camera.view && camera.view.enabled) {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  return p;
}

const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
/**
 * World ray through normalised device coords (ndcX, ndcY) for a cam state, using `template`
 * (a PerspectiveCamera with the right fov/aspect) as projection. Returns THREE.Ray (a copy).
 */
export function rayFromCam(template, cam, ndcX, ndcY, viewW = 1000, viewH = 1000, radius = 1) {
  const c = template.clone();
  c.aspect = template.aspect;
  applyCam(c, cam, viewW, viewH, radius);
  _ray.setFromCamera(_ndc.set(ndcX, ndcY), c);
  return _ray.ray.clone();
}

/**
 * Point of a ray on the sphere: the first intersection {point, hit:true}; when the ray misses,
 * the sphere point nearest to the ray (on the silhouette/horizon) {point, hit:false}.
 */
export function spherePoint(ray, radius = 1) {
  const o = ray.origin, dir = ray.direction;
  const b = o.dot(dir), c = o.lengthSq() - radius * radius;
  const disc = b * b - c;
  if (disc >= 0) {
    const t = -b - Math.sqrt(disc);
    if (t >= 0) return { point: o.clone().addScaledVector(dir, t), hit: true };
  }
  const t = Math.max(-b, 0);
  const p = o.clone().addScaledVector(dir, t);
  if (p.lengthSq() < 1e-12) p.copy(o);
  return { point: p.setLength(radius), hit: false };
}

/** Rotate a cam rigidly about Earth's centre by quaternion R (keeps d, tilt). Returns new cam. */
export function rotateCam(cam, R) {
  const F = frameQuat(cam.lat, cam.lon, cam.az);
  F.premultiply(R);
  const r = camFromFrame(F);
  return clampCam({ ...cam, lat: r.lat, lon: r.lon, az: r.az });
}

/**
 * Pan: move the look-at point `forward` radians of arc toward the heading and `right` radians to
 * the right of it (great-circle moves, no special cases at the poles). Returns new cam.
 */
export function panCam(cam, forward, right) {
  const F = frameQuat(cam.lat, cam.lon, cam.az);
  // body-frame rotations: forward = about local +Z (up→fwd), right = about local +Y (up→right)
  if (forward) F.multiply(_q1.setFromAxisAngle(_Z, forward));
  if (right) F.multiply(_q1.setFromAxisAngle(_Y, right));
  const r = camFromFrame(F);
  return clampCam({ ...cam, lat: r.lat, lon: r.lon, az: r.az });
}

/**
 * Grab: cam0 = pose at pointer-down, A = grabbed sphere point (unit), B = sphere point under the
 * cursor computed with the cam0 pose. Returns the cam rotated so that A lies under the cursor.
 */
export function grabCam(cam0, A, B) {
  const R = new THREE.Quaternion().setFromUnitVectors(B.clone().normalize(), A.clone().normalize());
  return rotateCam(cam0, R);
}

/** Pan arc (radians) per unit of `SPEED.pan`·dt, as a function of d: ≈ d near the ground, → 2 far out. */
export function panScale(d) { return d / (1 + 0.5 * d); }

/**
 * Multiply d by `factor` keeping the sphere point under (ndcX, ndcY) fixed (when the cursor is on
 * the globe both before and after). Returns new cam.
 */
export function zoomAtCam(template, cam, factor, ndcX, ndcY, viewW, viewH, radius = 1) {
  const z = clampCam({ ...cam, d: cam.d * factor });
  if (ndcX == null) return z;
  const a = spherePoint(rayFromCam(template, cam, ndcX, ndcY, viewW, viewH, radius), radius);
  if (!a.hit) return z;
  const b = spherePoint(rayFromCam(template, z, ndcX, ndcY, viewW, viewH, radius), radius);
  if (!b.hit) return z;
  return grabCam(z, a.point, b.point);
}

// ---------------------------------------------------------------------------------------------

const HANDLED = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown',
  'q', 'e', 'w', 'a', 's', 'd', '+', '=', '-', '_', ',', '.', '<', '>']);

function isTextTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

/**
 * Create the controls.
 * @param {object} o
 * @param {THREE.PerspectiveCamera} o.camera
 * @param {HTMLElement} o.domElement   canvas (pointer/wheel events; keys are on window)
 * @param {object} [o.globe]           createGlobe() result (only .radius is used)
 * @param {() => void} [o.onChange]    called when the camera changed (request a render)
 * @param {(lat:number, lon:number, ev:PointerEvent) => void} [o.onClick]
 * @param {(lat:number|null, lon:number|null, ev:Event|null) => void} [o.onHover]
 * @param {(ev:KeyboardEvent) => void} [o.onPrev]   key ',' / '<'
 * @param {(ev:KeyboardEvent) => void} [o.onNext]   key '.' / '>'
 * @param {object} [o.initial]         initial cam (partial)
 */
export function createControls({ camera, domElement, globe = null, onChange = () => {}, onClick = () => {},
  onHover = () => {}, onPrev = () => {}, onNext = () => {}, initial = {} }) {
  const radius = globe?.radius ?? 1;
  const cam = clampCam({ lat: 20, lon: 0, d: 2.2, az: 0, tilt: 0, ox: 0, oy: 0, ...initial });
  const keys = new Set();
  const codeKey = new Map();          // e.code → stored key, so keyup always clears what keydown added
  const pointers = new Map();         // pointerId → {x, y}
  let drag = null;                    // active drag state
  let flight = null;                  // flyTo animation
  let lastPointer = null;             // last hover position {x, y, ev}
  let hoverStale = false;

  const size = () => {
    const r = domElement.getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width || domElement.clientWidth || 1, h: r.height || domElement.clientHeight || 1 };
  };
  const ndcOf = (x, y) => {
    const s = size();
    return [((x - s.left) / s.w) * 2 - 1, -(((y - s.top) / s.h) * 2 - 1)];
  };
  const set = (c) => { Object.assign(cam, c); touch(); };

  function touch() {
    clampCam(cam);
    const s = size();
    applyCam(camera, cam, s.w, s.h, radius);
    hoverStale = true;
    onChange();
  }

  function pickAt(x, y, c = cam) {
    const s = size();
    const [nx, ny] = ndcOf(x, y);
    return spherePoint(rayFromCam(camera, c, nx, ny, s.w, s.h, radius), radius);
  }
  function latLonAt(x, y) {
    const p = pickAt(x, y);
    if (!p.hit) return null;
    const ll = vector3ToLatLon(p.point);
    return { lat: ll.lat, lon: ll.lon };
  }

  // --- keyboard
  function keyName(e) { return e.key.length === 1 ? e.key.toLowerCase() : e.key; }
  function onKeyDown(e) {
    if (isTextTarget(e.target)) return;
    if (e.metaKey) return;                                          // Cmd shortcuts: hands off
    if (e.ctrlKey && '+=-_0'.includes(e.key)) return;              // browser zoom
    if (e.key === 'Control') { keys.add('Control'); return; }
    const k = keyName(e);
    if (!HANDLED.has(k)) return;
    e.preventDefault();
    flight = null;
    if (k === ',' || k === '<') { if (!e.repeat) onPrev(e); return; }
    if (k === '.' || k === '>') { if (!e.repeat) onNext(e); return; }
    keys.add(k);
    codeKey.set(e.code, k);
  }
  function onKeyUp(e) {
    if (e.key === 'Meta') { keys.clear(); codeKey.clear(); return; }  // macOS drops keyups while Cmd is held
    keys.delete(e.key); keys.delete(e.key.toLowerCase()); keys.delete(e.key.toUpperCase());
    const k = codeKey.get(e.code);
    if (k !== undefined) { keys.delete(k); codeKey.delete(e.code); }
  }
  function clearKeys() { keys.clear(); codeKey.clear(); }
  function onVisibility() { if (document.hidden) clearKeys(); }

  // --- pointer
  function startSingle(e, p) {
    const shiftOrRight = e.button === 2 || e.button === 1 || e.shiftKey || p.forceRotate;
    const pick = shiftOrRight ? null : pickAt(p.x, p.y);
    drag = {
      mode: shiftOrRight ? 'rotate' : 'grab', id: e.pointerId, x0: p.x, y0: p.y, lx: p.x, ly: p.y,
      cam0: { ...cam }, A: pick && pick.hit ? pick.point : null, moved: 0, multi: false,
    };
  }
  function startMulti() {
    const [a, b] = [...pointers.values()];
    drag = {
      mode: 'multi', cam0: { ...cam }, multi: true, moved: 99,
      dist0: Math.hypot(b.x - a.x, b.y - a.y) || 1, ang0: Math.atan2(b.y - a.y, b.x - a.x),
      my0: (a.y + b.y) / 2, lastTilt: cam.tilt, lastAng: 0,
    };
  }
  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    domElement.setPointerCapture?.(e.pointerId);
    if (isTextTarget(document.activeElement)) document.activeElement.blur();   // so keys reach the globe
    flight = null;
    const p = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) startSingle(e, p);
    else if (pointers.size === 2) startMulti();
    lastPointer = null;
    e.preventDefault();
  }
  function onPointerMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) {                                         // hover (no button held on our element)
      if (e.pointerType === 'touch') return;
      lastPointer = { x: e.clientX, y: e.clientY, ev: e };
      hoverStale = false;
      const ll = latLonAt(e.clientX, e.clientY);
      onHover(ll ? ll.lat : null, ll ? ll.lon : null, e);
      return;
    }
    p.x = e.clientX; p.y = e.clientY;
    if (!drag) return;
    const s = size();
    if (drag.mode === 'multi') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ang = wrapPi(Math.atan2(b.y - a.y, b.x - a.x) - drag.ang0);
      const my = (a.y + b.y) / 2;
      set({
        d: drag.cam0.d * drag.dist0 / dist,
        az: drag.cam0.az - ang,
        tilt: drag.cam0.tilt - (my - drag.my0) * SPEED.dragTilt,
      });
      return;
    }
    if (e.pointerId !== drag.id) return;
    drag.moved = Math.max(drag.moved, Math.hypot(p.x - drag.x0, p.y - drag.y0));
    if (drag.mode === 'rotate') {
      const dx = p.x - drag.lx, dy = p.y - drag.ly;
      set({ az: cam.az - dx * SPEED.dragRotate, tilt: cam.tilt - dy * SPEED.dragTilt });
    } else if (drag.A) {
      const [nx, ny] = ndcOf(p.x, p.y);
      const B = spherePoint(rayFromCam(camera, drag.cam0, nx, ny, s.w, s.h, radius), radius).point;
      set(grabCam(drag.cam0, drag.A, B));
    } else {
      // pressed outside the globe: rotation proportional to pixels (drag right → globe turns right)
      const k = panScale(cam.d) * 2 * Math.tan(camera.fov * DEG / 2) / s.h;   // rad of arc per px
      set(panCam(cam, (p.y - drag.ly) * k, -(p.x - drag.lx) * k));
    }
    drag.lx = p.x; drag.ly = p.y;
  }
  function onPointerUp(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    domElement.releasePointerCapture?.(e.pointerId);
    const d = drag;
    if (d && !d.multi && e.pointerId === d.id) {
      drag = null;
      if (e.type === 'pointerup' && d.moved < CLICK_PX && d.mode === 'grab' && !e.shiftKey) {
        const ll = latLonAt(e.clientX, e.clientY);
        if (ll) onClick(ll.lat, ll.lon, e);
      }
    } else if (d && d.multi) {
      // one finger left: continue as a grab with the remaining finger, never a click
      if (pointers.size === 1) {
        const [id, p] = [...pointers.entries()][0];
        startSingle({ pointerId: id, button: 0, shiftKey: false }, p);
        drag.moved = 99;
      } else if (pointers.size === 0) drag = null;
      else startMulti();
    }
    if (pointers.size === 0) drag = null;
  }
  function onPointerLeave(e) {
    if (pointers.size === 0 && e.pointerType !== 'touch') { lastPointer = null; onHover(null, null, e); }
  }
  function onContextMenu(e) { e.preventDefault(); }
  function onWheel(e) {
    e.preventDefault();
    flight = null;
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const f = Math.exp(e.deltaY * scale * SPEED.wheel);
    const s = size();
    const [nx, ny] = ndcOf(e.clientX, e.clientY);
    set(zoomAtCam(camera, cam, f, nx, ny, s.w, s.h, radius));
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearKeys);
  document.addEventListener('visibilitychange', onVisibility);
  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerUp);
  domElement.addEventListener('pointercancel', onPointerUp);
  domElement.addEventListener('pointerleave', onPointerLeave);
  domElement.addEventListener('contextmenu', onContextMenu);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  // --- per frame
  function update(dt) {
    let changed = false;
    if (flight) {
      flight.t = Math.min(flight.t + dt, flight.dur);
      const u = flight.t / flight.dur, s = u * u * (3 - 2 * u);
      const F = flight.q0.clone().slerp(flight.q1, s);
      const r = camFromFrame(F);
      const dBase = Math.exp(Math.log(flight.d0) + (Math.log(flight.d1) - Math.log(flight.d0)) * s);
      Object.assign(cam, {
        lat: r.lat, lon: r.lon, az: r.az, d: dBase + flight.hop * Math.sin(Math.PI * s),
        tilt: flight.tilt0 + (flight.tilt1 - flight.tilt0) * s,
      });
      if (flight.t >= flight.dur) { Object.assign(cam, flight.end); flight = null; }
      changed = true;
    }
    if (keys.size) {
      const k = (n) => keys.has(n) ? 1 : 0;
      const ctrl = keys.has('Control');
      const c = { ...cam };
      let fwd = 0, right = 0;
      if (ctrl) {
        c.az += (k('ArrowRight') - k('ArrowLeft')) * SPEED.rotate * dt;
        c.tilt += (k('ArrowUp') - k('ArrowDown')) * SPEED.tilt * dt;
      } else {
        fwd = k('ArrowUp') - k('ArrowDown');
        right = k('ArrowRight') - k('ArrowLeft');
      }
      c.az += (k('e') - k('q')) * SPEED.rotate * dt;
      c.tilt += (k('PageUp') - k('PageDown')) * SPEED.tilt * dt;
      c.ox += (k('d') - k('a')) * SPEED.slide * dt;
      c.oy += (k('w') - k('s')) * SPEED.slide * dt;
      const zin = k('+') || k('='), zout = k('-') || k('_');
      c.d *= Math.exp((zout - zin) * SPEED.zoom * dt);
      let n = c;
      if (fwd || right) {
        const sp = SPEED.pan * panScale(cam.d) * dt;
        const len = Math.hypot(fwd, right);
        n = panCam(c, fwd / len * sp, right / len * sp);
      }
      clampCam(n);
      if (['lat', 'lon', 'd', 'az', 'tilt', 'ox', 'oy'].some((key) => n[key] !== cam[key])) {
        Object.assign(cam, n);
        changed = true;
      }
    }
    if (changed) touch();
    if (hoverStale && lastPointer && !drag) {
      hoverStale = false;
      const ll = latLonAt(lastPointer.x, lastPointer.y);
      onHover(ll ? ll.lat : null, ll ? ll.lon : null, lastPointer.ev);
    }
    return changed;
  }

  /** Smoothly fly to (lat, lon) [and distance d], keeping heading and tilt (or opts.az / opts.tilt). */
  function flyTo(lat, lon, d = cam.d, durationSec = 1.5, opts = {}) {
    const end = clampCam({ ...cam, lat, lon, d, az: opts.az ?? cam.az, tilt: opts.tilt ?? cam.tilt });
    if (!(durationSec > 0)) { flight = null; set(end); return; }
    const q0 = frameQuat(cam.lat, cam.lon, cam.az);
    const q1 = frameQuat(end.lat, end.lon, end.az);
    const theta = latLonToVector3(cam.lat, cam.lon).angleTo(latLonToVector3(end.lat, end.lon));
    const peak = Math.min(LIMITS.maxD, Math.max(cam.d, end.d, 1.2 * theta));
    flight = {
      t: 0, dur: durationSec, q0, q1, d0: cam.d, d1: end.d, tilt0: cam.tilt, tilt1: end.tilt, end,
      hop: Math.max(0, peak - Math.max(cam.d, end.d)),
    };
  }

  function dispose() {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clearKeys);
    document.removeEventListener('visibilitychange', onVisibility);
    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', onPointerUp);
    domElement.removeEventListener('pointercancel', onPointerUp);
    domElement.removeEventListener('pointerleave', onPointerLeave);
    domElement.removeEventListener('contextmenu', onContextMenu);
    domElement.removeEventListener('wheel', onWheel);
  }

  touch();
  return {
    cam, keys, update, touch, dispose, flyTo,
    /** Set any of lat, lon, d, az, tilt, ox, oy (cancels a running flyTo). */
    setCam(partial) { flight = null; set(partial); },
    /** {lat, lon} of the globe under client coords (x, y), or null. */
    latLonAt,
    get flying() { return !!flight; },
    get dragging() { return !!drag; },
  };
}
