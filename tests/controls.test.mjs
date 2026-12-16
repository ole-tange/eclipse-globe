// node tests/controls.test.mjs — pure camera math of js/controls.js
await import('./three-node-hook.mjs');
const THREE = await import('three');
const C = await import('../js/controls.js');
const { latLonToVector3, vector3ToLatLon } = await import('../js/globe.js');
const DEG = Math.PI / 180;

let fails = 0, n = 0;
function check(name, got, want, tol) {
  n++;
  const ok = Math.abs(got - want) <= tol;
  if (!ok) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want} ±${tol}`); }
}
function ok(name, cond, info = '') { n++; if (!cond) { fails++; console.log(`FAIL ${name} ${info}`); } }
const angDiff = (a, b) => Math.abs(C.wrapPi(a - b));
const lonDiff = (a, b) => Math.abs(C.wrap180(a - b));

// deterministic PRNG
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

const W = 1200, H = 800;
const template = new THREE.PerspectiveCamera(35, W / H, 0.01, 100);
const cam3 = template.clone();
function project(cam, v) {               // world point → pixel coords for a cam state
  C.applyCam(cam3, cam, W, H);
  const p = v.clone().project(cam3);
  return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H, p.z];
}
function pick(cam, px, py) {
  const r = C.rayFromCam(template, cam, px / W * 2 - 1, 1 - py / H * 2, W, H);
  return C.spherePoint(r);
}

// 1. frame quaternion round trip (incl. poles)
for (let i = 0; i < 300; i++) {
  const lat = i < 4 ? [90, -90, 89.9999, -89.9999][i] : rnd() * 180 - 90;
  const lon = rnd() * 360 - 180, az = rnd() * 2 * Math.PI - Math.PI;
  const q = C.frameQuat(lat, lon, az);
  const r = C.camFromFrame(q);
  check(`roundtrip lat ${i}`, r.lat, lat, 1e-6);
  if (Math.abs(lat) < 89.99) { check(`roundtrip lon ${i}`, lonDiff(r.lon, lon), 0, 1e-6); check(`roundtrip az ${i}`, angDiff(r.az, az), 0, 1e-6); }
  // the frame rebuilt from (r.lat, r.lon, r.az) is the same rotation (even at the pole)
  const q2 = C.frameQuat(r.lat, r.lon, r.az);
  check(`frame same ${i}`, Math.abs(q.dot(q2)), 1, 1e-9);
  const up = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  check(`up = latLonToVector3 ${i}`, up.distanceTo(latLonToVector3(lat, lon)), 0, 1e-9);
}

// 2. camera pose: straight down, north up / east up
{
  const cam = C.clampCam({ lat: 30, lon: 40, d: 2, az: 0, tilt: 0 });
  const p = C.cameraPose(cam);
  check('pose dist tilt0', p.dist, 3, 1e-9);
  check('pose position', p.position.distanceTo(latLonToVector3(30, 40, 3)), 0, 1e-9);
  const c = project(cam, latLonToVector3(30, 40));
  check('target at centre x', c[0], W / 2, 1e-6); check('target at centre y', c[1], H / 2, 1e-6);
  const north = project(cam, latLonToVector3(31, 40)), east = project(cam, latLonToVector3(30, 41));
  ok('north is up', north[1] < H / 2 - 5 && Math.abs(north[0] - W / 2) < 1e-6, north);
  ok('east is right', east[0] > W / 2 + 5 && Math.abs(east[1] - H / 2) < 1, east);
  const camE = { ...cam, az: 90 * DEG };
  const e2 = project(camE, latLonToVector3(30, 41)), n2 = project(camE, latLonToVector3(31, 40));
  ok('az=90: east is up', e2[1] < H / 2 - 5 && Math.abs(e2[0] - W / 2) < 1, e2);
  ok('az=90: north is left', n2[0] < W / 2 - 5, n2);
  // tilted: target still centred, camera displaced to the south (away from heading), horizon visible above
  const camT = { ...cam, d: 0.1, tilt: 60 * DEG };
  const pT = C.cameraPose(camT);
  const ct = Math.cos(camT.tilt), st = Math.sin(camT.tilt);
  check('tilted dist', pT.dist, Math.hypot(1 + 0.1 * ct, 0.1 * st), 1e-9);
  const cT = project(camT, latLonToVector3(30, 40));
  check('tilted target centred x', cT[0], W / 2, 1e-6); check('tilted target centred y', cT[1], H / 2, 1e-6);
  ok('tilted camera south of target', vector3ToLatLon(pT.position).lat < 30);
  ok('tilted: top row of screen misses globe (sky)', !pick(camT, W / 2, 1).hit);
  ok('tilted: bottom row hits globe', pick(camT, W / 2, H - 1).hit);
  // camera never inside the sphere
  for (let i = 0; i < 200; i++) {
    const c2 = C.clampCam({ lat: rnd() * 180 - 90, lon: 0, d: 0.02 + rnd() * 15, az: rnd() * 6, tilt: rnd() * 2 });
    const pp = C.cameraPose(c2);
    ok('camera outside globe', pp.dist > 1 + 0.02 * Math.cos(C.LIMITS.maxTilt) * 0.99);
    const { near } = C.clipPlanes(pp.dist);
    ok('near plane before surface', near < pp.dist - 1);
  }
}

// 3. pan with heading
{
  const base = { lat: 10, lon: 20, d: 1, az: 0, tilt: 0 };
  let r = C.panCam(base, 1 * DEG, 0);
  check('pan fwd az0 lat', r.lat, 11, 1e-9); check('pan fwd az0 lon', r.lon, 20, 1e-9);
  r = C.panCam({ ...base, lat: 0 }, 0, 1 * DEG);
  check('pan right az0 lon', r.lon, 21, 1e-9); check('pan right az0 lat', r.lat, 0, 1e-9);
  r = C.panCam({ ...base, lat: 0, az: 90 * DEG }, 1 * DEG, 0);
  check('pan fwd az90 lon', r.lon, 21, 1e-9); check('pan fwd az90 lat', r.lat, 0, 1e-9);
  check('pan fwd az90 keeps az', r.az, 90 * DEG, 1e-9);
  r = C.panCam({ ...base, lat: 0, az: 180 * DEG }, 1 * DEG, 0);
  check('pan fwd az180 lat', r.lat, -1, 1e-9);
  // over the north pole: heading flips to south, lon jumps 180°, motion continuous
  let c = { lat: 89, lon: 20, d: 1, az: 0, tilt: 0 };
  c = C.panCam(c, 2 * DEG, 0);
  check('pole cross lat', c.lat, 89, 1e-9); check('pole cross lon', lonDiff(c.lon, -160), 0, 1e-9);
  check('pole cross az', angDiff(c.az, Math.PI), 0, 1e-9);
  c = C.panCam(c, -2 * DEG, 0);
  check('pole back lat', c.lat, 89, 1e-9); check('pole back lon', lonDiff(c.lon, 20), 0, 1e-9); check('pole back az', angDiff(c.az, 0), 0, 1e-9);
  // many small steps across the pole stay on the great circle lon 20 / -160
  c = { lat: 80, lon: 20, d: 1, az: 0, tilt: 0 };
  for (let i = 0; i < 200; i++) c = C.panCam(c, 0.1 * DEG, 0);
  check('pole walk lat', c.lat, 80, 1e-6); check('pole walk lon', lonDiff(c.lon, -160), 0, 1e-6);
  // panScale ≈ d near the ground, bounded far out
  check('panScale small d', C.panScale(0.02), 0.02, 2e-4); ok('panScale bounded', C.panScale(15) < 2);
}

// 4. clamp
{
  const c = C.clampCam({ lat: 95, lon: 190, d: 100, az: 7, tilt: 3, ox: 2, oy: -2 });
  check('clamp lat', c.lat, 90, 0); check('clamp lon', c.lon, -170, 1e-9); check('clamp d', c.d, C.LIMITS.maxD, 0);
  check('clamp az', c.az, 7 - 2 * Math.PI, 1e-12); check('clamp tilt', c.tilt, C.LIMITS.maxTilt, 0);
  check('clamp ox', c.ox, 0.9, 0); check('clamp oy', c.oy, -0.9, 0);
  check('clamp min d', C.clampCam({ d: 0.001 }).d, C.LIMITS.minD, 0);
  check('clamp min tilt', C.clampCam({ tilt: -1 }).tilt, 0, 0);
  ok('clamp NaN safe', Object.values(C.clampCam({ lat: NaN, lon: NaN, d: NaN, az: NaN, tilt: NaN })).every(Number.isFinite));
}

// 5. grab: grabbed point stays under the cursor (with tilt, heading and view offset)
{
  let worst = 0, tried = 0;
  for (let i = 0; i < 400; i++) {
    const cam0 = C.clampCam({ lat: rnd() * 170 - 85, lon: rnd() * 360 - 180, d: Math.exp(Math.log(0.02) + rnd() * Math.log(15 / 0.02)),
      az: rnd() * 6.28, tilt: rnd() < 0.5 ? 0 : rnd() * C.LIMITS.maxTilt, ox: i % 4 === 0 ? 0.3 : 0, oy: i % 4 === 0 ? -0.2 : 0 });
    const x0 = rnd() * W, y0 = rnd() * H;
    const a = pick(cam0, x0, y0);
    if (!a.hit) continue;
    const x1 = THREE.MathUtils.clamp(x0 + (rnd() - 0.5) * 300, 0, W), y1 = THREE.MathUtils.clamp(y0 + (rnd() - 0.5) * 300, 0, H);
    const b = pick(cam0, x1, y1);
    if (!b.hit) continue;
    tried++;
    const cam1 = C.grabCam(cam0, a.point, b.point);
    const pr = project(cam1, a.point);
    const err = Math.hypot(pr[0] - x1, pr[1] - y1);
    worst = Math.max(worst, err);
    // and A is actually visible (front of the sphere) from the new pose
    const hit2 = pick(cam1, x1, y1);
    ok('grab: same point is the first hit', hit2.hit && hit2.point.distanceTo(a.point) < 1e-6, hit2.point);
    check('grab keeps d', cam1.d, cam0.d, 1e-12); check('grab keeps tilt', cam1.tilt, cam0.tilt, 1e-12);
  }
  ok(`grab tried enough (${tried})`, tried > 100);
  check('grab worst pixel error', worst, 0, 1);
  console.log(`grab: ${tried} drags, worst error ${worst.toExponential(2)} px`);
}

// 6. zoom toward the cursor keeps the cursor point fixed
{
  let worst = 0, tried = 0;
  for (let i = 0; i < 200; i++) {
    const cam0 = C.clampCam({ lat: rnd() * 160 - 80, lon: rnd() * 360 - 180, d: 0.05 + rnd() * 5, az: rnd() * 6, tilt: rnd() * 0.8 });
    const x = rnd() * W, y = rnd() * H;
    const a = pick(cam0, x, y);
    if (!a.hit) continue;
    const f = rnd() < 0.5 ? 0.8 : 1.25;
    const cam1 = C.zoomAtCam(template, cam0, f, x / W * 2 - 1, 1 - y / H * 2, W, H);
    check('zoom d', cam1.d, C.clampCam({ d: cam0.d * f }).d, 1e-12);
    const b = pick(cam1, x, y);
    if (!b.hit) continue;
    tried++;
    const pr = project(cam1, a.point);
    worst = Math.max(worst, Math.hypot(pr[0] - x, pr[1] - y));
  }
  ok('zoom tried', tried > 50);
  check('zoom-at-cursor worst px', worst, 0, 1);
}

// 7. spherePoint fallback: miss → nearest point on silhouette, continuous at the limb
{
  const al = Math.asin(0.2) + 1e-4;                       // just outside the limb seen from (0,0,5)
  const ray = new THREE.Ray(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, Math.sin(al), -Math.cos(al)));
  const s = C.spherePoint(ray);
  ok('miss detected', !s.hit); check('silhouette radius', s.point.length(), 1, 1e-12);
  // tangent point from (0,0,5) in the y-z plane: (0, sqrt(24)/5, 1/5)
  check('near tangent point', s.point.distanceTo(new THREE.Vector3(0, Math.sqrt(24) / 5, 0.2)), 0, 2e-3);
}

console.log(`${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
