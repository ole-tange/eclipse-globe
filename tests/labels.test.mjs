// node tests/labels.test.mjs — placement / visibility logic of js/labels.js (pure helpers)
import { readFileSync } from 'node:fs';
await import('./three-node-hook.mjs');
const THREE = await import('three');
const L = await import('../js/labels.js');
const C = await import('../js/controls.js');

let fails = 0, n = 0;
function ok(name, cond, info = '') { n++; if (!cond) { fails++; console.log(`FAIL ${name} ${info}`); } }

// 1. Overlap rule on synthetic candidates: two labels at the same place → bigger (earlier) wins.
{
  const c = { x: [100, 104], y: [100, 102], vis: [1, 1], tw: [60, 60], th: [11, 11], dr: [2, 2] };
  const r = L.placeLabels([0, 1], c, { width: 400, height: 300, sides: 1, dots: false });
  ok('bigger wins', r.mode[0] === 1 && r.mode[1] === 0, JSON.stringify(Array.from(r.mode)));
  const r2 = L.placeLabels([1, 0], c, { width: 400, height: 300, sides: 1, dots: false });
  ok('order decides', r2.mode[1] === 1 && r2.mode[0] === 0);
  // left placement fallback: second city just right of the first's label start
  const c3 = { x: [100, 150], y: [100, 100], vis: [1, 1], tw: [60, 30], th: [11, 11], dr: [2, 2] };
  const r3 = L.placeLabels([0, 1], c3, { width: 400, height: 300 });
  ok('left fallback blocked by first label', r3.mode[1] !== 1);
  const c4 = { x: [100, 300], y: [100, 100], vis: [1, 0], tw: [60, 30], th: [11, 11], dr: [2, 2] };
  const r4 = L.placeLabels([0, 1], c4, { width: 400, height: 300 });
  ok('invisible skipped', r4.mode[1] === 0);
  const c5 = { x: [395], y: [100], vis: [1], tw: [60], th: [11], dr: [2] };
  const r5 = L.placeLabels([0], c5, { width: 400, height: 300 });
  ok('near right edge → label left', r5.mode[0] === 2);
}

// 2. Real cities, random cameras: no overlaps among placed boxes, priority respected, back side hidden.
const cities = JSON.parse(readFileSync(new URL('../assets/cities.json', import.meta.url))).sort((a, b) => b.pop - a.pop);
const N = cities.length;
const pos = L.cityPositions(cities, 1.0005);
const tw = new Float32Array(N), th = new Float32Array(N), dr = new Float32Array(N);
for (let i = 0; i < N; i++) { const t = L.TIERS[L.labelTier(cities[i].pop)]; tw[i] = cities[i].name.length * t.font * 0.55; th[i] = t.font; dr[i] = t.dot; }
const order = Int32Array.from({ length: N }, (_, i) => i);
const W = 1200, H = 800;
const camera = new THREE.PerspectiveCamera(35, W / H, 0.01, 100);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
let worstMs = 0, totalMs = 0, runs = 0;
for (let k = 0; k < 120; k++) {
  const cam = { lat: rnd() * 160 - 80, lon: rnd() * 360 - 180, d: Math.exp(Math.log(0.05) + rnd() * Math.log(14 / 0.05)),
    az: rnd() * 6.28 - 3.14, tilt: rnd() * 1.2, ox: k % 3 === 0 ? rnd() * 1.6 - 0.8 : 0, oy: k % 4 === 0 ? rnd() * 1.6 - 0.8 : 0 };
  C.clampCam(cam);
  C.applyCam(camera, cam, W, H);
  const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  const cp = camera.position.toArray();
  const proj = { x: new Float32Array(N), y: new Float32Array(N), face: new Float32Array(N), vis: new Uint8Array(N) };
  const t0 = performance.now();
  L.projectCities(pos, vp, cp, W, H, proj, { radius: 1.0005, minFace: 0.06 });
  const r = L.placeLabels(order, { x: proj.x, y: proj.y, vis: proj.vis, tw, th, dr }, { width: W, height: H });
  const ms = performance.now() - t0; if (k > 5) { worstMs = Math.max(worstMs, ms); totalMs += ms; runs++; }

  const camV = camera.position.clone();
  for (let i = 0; i < N; i++) {
    const P = new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    // geometric truth: is the point in front of the horizon? (ray from camera to P hits the sphere first?)
    const dir = P.clone().sub(camV); const len = dir.length(); dir.normalize();
    const hit = new THREE.Ray(camV, dir).intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
    const occluded = hit && camV.distanceTo(hit) < len - 1e-3;
    if (r.mode[i]) {
      ok('placed city not occluded', !occluded, `${cities[i].name} k=${k}`);
      const s = P.clone().project(camera);
      const sx = (s.x + 1) / 2 * W, sy = (1 - s.y) / 2 * H;
      ok('projection matches three.js (incl. view offset)', Math.hypot(sx - proj.x[i], sy - proj.y[i]) < 0.05, `${sx},${sy} vs ${proj.x[i]},${proj.y[i]}`);
      ok('on screen', proj.x[i] >= 0 && proj.x[i] <= W && proj.y[i] >= 0 && proj.y[i] <= H);
    }
    if (P.clone().normalize().dot(camV.clone().sub(P)) < 0) ok('back side hidden', r.mode[i] === 0, cities[i].name);
  }
  // no two placed boxes overlap
  const pl = r.placed;
  for (let a = 0; a < pl.length; a++) for (let b = a + 1; b < pl.length; b++) {
    const A = r.boxes.subarray(pl[a] * 4, pl[a] * 4 + 4), B = r.boxes.subarray(pl[b] * 4, pl[b] * 4 + 4);
    if (L.boxesOverlap(A, B)) ok('no overlap', false, `${cities[pl[a]].name} / ${cities[pl[b]].name}`);
  }
  // every visible city whose label was hidden collides with a bigger placed box in both positions
  for (let i = 0; i < N; i++) {
    if (!proj.vis[i] || r.mode[i] === 1 || r.mode[i] === 2) continue;
    const half = Math.max(th[i] / 2, dr[i]) + 2, x = proj.x[i], y = proj.y[i];
    for (const box of [[x - dr[i] - 2, y - half, x + dr[i] + 3 + tw[i] + 2, y + half], [x - dr[i] - 3 - tw[i] - 2, y - half, x + dr[i] + 2, y + half]]) {
      const inside = box[0] >= 0 && box[1] >= 0 && box[2] <= W && box[3] <= H;
      const blocker = pl.find((j) => j < i && L.boxesOverlap(box, r.boxes.subarray(j * 4, j * 4 + 4)));
      ok('hidden only because of a bigger city (or the edge)', !inside || blocker !== undefined, cities[i].name);
    }
  }
}
console.log(`placement+projection of ${N} cities: mean ${(totalMs / runs).toFixed(3)} ms, worst ${worstMs.toFixed(3)} ms`);
console.log(`${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
