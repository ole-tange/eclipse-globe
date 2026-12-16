// labels.js — city name labels drawn on a 2D canvas overlay above the WebGL globe.
// No three.js import: projection uses the camera's matrices directly, so the pure helpers
// (projectCities, placeLabels, labelTier) run in Node tests.
//
// Overlap rule (Ole): when two labels would overlap, the SMALLER city's name is hidden.
// Greedy in population order (cities.json is sorted by pop desc) with a uniform grid.

const DEG = Math.PI / 180;

/** Size tiers by population: font px, bold, dot radius px, text alpha. */
export const TIERS = [
  { minPop: 10e6, font: 13, bold: true, dot: 2.6, alpha: 1.0 },
  { minPop: 3e6, font: 12, bold: true, dot: 2.2, alpha: 0.97 },
  { minPop: 1e6, font: 11.5, bold: false, dot: 1.9, alpha: 0.93 },
  { minPop: 0, font: 11, bold: false, dot: 1.6, alpha: 0.86 },
];
export function labelTier(pop) {
  for (let i = 0; i < TIERS.length; i++) if (pop >= TIERS[i].minPop) return i;
  return TIERS.length - 1;
}

/** Unit-sphere positions (scene frame, see NOTES "coordinate convention") as Float32Array xyz. */
export function cityPositions(cities, r = 1) {
  const out = new Float32Array(cities.length * 3);
  for (let i = 0; i < cities.length; i++) {
    const la = cities[i].lat * DEG, lo = cities[i].lon * DEG, c = Math.cos(la);
    out[i * 3] = r * c * Math.cos(lo);
    out[i * 3 + 1] = r * Math.sin(la);
    out[i * 3 + 2] = -r * c * Math.sin(lo);
  }
  return out;
}

/**
 * Project city positions to CSS pixels.
 * pos: Float32Array xyz (on the sphere of radius `radius`); vp: 16-element column-major
 * view-projection matrix (projectionMatrix · matrixWorldInverse, includes setViewOffset);
 * cam: [x,y,z] camera position. Writes out.x/out.y (px), out.face (cosine between the surface
 * normal and the direction to the camera; ≤ 0 = behind the horizon / far side), out.vis (0/1).
 * A point P on a sphere is visible from C iff dot(P, C−P) > 0, which is both the back-face test
 * and the exact horizon-occlusion test for a sphere (also when tilted).
 */
export function projectCities(pos, vp, cam, width, height, out, { radius = 1, minFace = 0.02, margin = 0 } = {}) {
  const n = pos.length / 3;
  const [cx, cy, cz] = cam;
  const e = vp;
  for (let i = 0; i < n; i++) {
    const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
    const dx = cx - px, dy = cy - py, dz = cz - pz;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const face = (px * dx + py * dy + pz * dz) / (dl * radius);
    out.face[i] = face;
    if (face <= minFace) { out.vis[i] = 0; continue; }
    const w = e[3] * px + e[7] * py + e[11] * pz + e[15];
    if (w <= 1e-9) { out.vis[i] = 0; continue; }
    const nx = (e[0] * px + e[4] * py + e[8] * pz + e[12]) / w;
    const ny = (e[1] * px + e[5] * py + e[9] * pz + e[13]) / w;
    const sx = (nx + 1) * 0.5 * width, sy = (1 - ny) * 0.5 * height;
    out.x[i] = sx; out.y[i] = sy;
    out.vis[i] = (sx >= -margin && sx <= width + margin && sy >= -margin && sy <= height + margin) ? 1 : 0;
  }
  return out;
}

/** Axis-aligned box overlap test (touching edges do not count). */
export function boxesOverlap(a, b) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * Greedy label placement. `order`: candidate indices in priority order (population desc).
 * For candidate i: x[i], y[i] (dot centre, px), tw[i] (text width), th[i] (text height), dr[i] (dot
 * radius), vis[i]. Tries the label right of the dot, then left of it; the box includes the dot
 * plus `pad`. If no label fits, the dot alone is kept when its (padded) box is free (and `dots`).
 * `reserved`: optional list of [x0,y0,x1,y1] screen rectangles (UI panels) treated as already occupied.
 * Returns {mode: Uint8Array (0 hidden, 1 label right, 2 label left, 3 dot only),
 *          boxes: Float32Array 4·n (x0,y0,x1,y1 of the placed box), placed: [indices]}.
 */
export function placeLabels(order, c, { width, height, pad = 2, gap = 3, cell = 48, dots = true, dotPad = 1.5, sides = 2, reserved = null } = {}) {
  const res = reserved && reserved.length ? reserved : null;   // [[x0,y0,x1,y1], …] UI rectangles: no label or dot inside
  const n = c.x.length;
  const mode = new Uint8Array(n);
  const boxes = new Float32Array(n * 4);
  const gw = Math.max(1, Math.ceil(width / cell)), gh = Math.max(1, Math.ceil(height / cell));
  const grid = new Array(gw * gh);
  for (let k = 0; k < grid.length; k++) grid[k] = [];
  const placed = [];
  const tmp = [0, 0, 0, 0];

  const free = (b) => {
    if (res) for (let k = 0; k < res.length; k++) {
      const r = res[k];
      if (b[0] < r[2] && r[0] < b[2] && b[1] < r[3] && r[1] < b[3]) return false;
    }
    const gx0 = Math.max(0, Math.floor(b[0] / cell)), gx1 = Math.min(gw - 1, Math.floor(b[2] / cell));
    const gy0 = Math.max(0, Math.floor(b[1] / cell)), gy1 = Math.min(gh - 1, Math.floor(b[3] / cell));
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
      const list = grid[gy * gw + gx];
      for (let k = 0; k < list.length; k++) {
        const j = list[k] * 4;
        if (b[0] < boxes[j + 2] && boxes[j] < b[2] && b[1] < boxes[j + 3] && boxes[j + 1] < b[3]) return false;
      }
    }
    return true;
  };
  const insert = (i, b, m) => {
    boxes.set(b, i * 4); mode[i] = m; placed.push(i);
    const gx0 = Math.max(0, Math.floor(b[0] / cell)), gx1 = Math.min(gw - 1, Math.floor(b[2] / cell));
    const gy0 = Math.max(0, Math.floor(b[1] / cell)), gy1 = Math.min(gh - 1, Math.floor(b[3] / cell));
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) grid[gy * gw + gx].push(i);
  };
  const inside = (b) => b[0] >= 0 && b[1] >= 0 && b[2] <= width && b[3] <= height;

  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (!c.vis[i]) continue;
    const x = c.x[i], y = c.y[i], r = c.dr[i], w = c.tw[i], h = c.th[i];
    const half = Math.max(h / 2, r);
    let done = false;
    for (let s = 0; s < sides && !done; s++) {
      if (s === 0) { tmp[0] = x - r - pad; tmp[2] = x + r + gap + w + pad; }
      else { tmp[0] = x - r - gap - w - pad; tmp[2] = x + r + pad; }
      tmp[1] = y - half - pad; tmp[3] = y + half + pad;
      if (inside(tmp) && free(tmp)) { insert(i, tmp, s + 1); done = true; }
    }
    if (!done && dots) {
      tmp[0] = x - r - dotPad; tmp[2] = x + r + dotPad; tmp[1] = y - r - dotPad; tmp[3] = y + r + dotPad;
      if (free(tmp)) insert(i, tmp, 3);
    }
  }
  return { mode, boxes, placed };
}

/**
 * Create the label overlay.
 * camera: THREE.PerspectiveCamera used for rendering (its matrices incl. view offset are used as is);
 * globe: from createGlobe (only `radius` is used); container: element the overlay canvas fills
 * (default document.body; the canvas is position:fixed/absolute, pointer-events:none);
 * cities: array (else assets/cities.json is fetched); onLoad: called when cities are ready (re-render).
 */
export function createLabels({ camera, globe = null, container = document.body, cities = null,
  url = 'assets/cities.json', onLoad = () => {}, insertBefore = null } = {}) {
  const radius = globe?.radius ?? 1;
  const canvas = document.createElement('canvas');
  canvas.className = 'labels';
  const fixed = container === document.body;
  Object.assign(canvas.style, {
    position: fixed ? 'fixed' : 'absolute', left: '0', top: '0', width: '100%', height: '100%',
    pointerEvents: 'none', display: 'block',
  });
  if (insertBefore && insertBefore.parentNode === container) container.insertBefore(canvas, insertBefore);
  else container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let visible = true;
  let reserved = [];
  let list = [], pos = null, proj = null, cand = null, order = null, layout = null;
  let cssW = 0, cssH = 0, dpr = 1;
  const fontOf = (t) => `${t.bold ? '600 ' : ''}${t.font}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;

  function setCities(arr) {
    list = arr.slice().sort((a, b) => b.pop - a.pop);
    const n = list.length;
    pos = cityPositions(list, radius * 1.0005);
    proj = { x: new Float32Array(n), y: new Float32Array(n), face: new Float32Array(n), vis: new Uint8Array(n) };
    cand = { x: proj.x, y: proj.y, vis: proj.vis, tw: new Float32Array(n), th: new Float32Array(n), dr: new Float32Array(n), tier: new Uint8Array(n) };
    order = new Int32Array(n); for (let i = 0; i < n; i++) order[i] = i;
    for (let t = 0; t < TIERS.length; t++) {
      ctx.font = fontOf(TIERS[t]);
      for (let i = 0; i < n; i++) {
        if (labelTier(list[i].pop) !== t) continue;
        cand.tier[i] = t;
        cand.tw[i] = Math.ceil(ctx.measureText(list[i].name).width);
        cand.th[i] = Math.round(TIERS[t].font * 0.95);
        cand.dr[i] = TIERS[t].dot;
      }
    }
    api.cities = list;
  }

  const ready = (cities ? Promise.resolve(cities) : fetch(url).then((r) => r.json()))
    .then((arr) => { setCities(arr); update(); onLoad(); return list; })
    .catch((e) => { console.error('labels: could not load cities', e); return []; });

  const vp = new Float32Array(16);
  const camPos = [0, 0, 0];
  let lastMs = 0;

  function resizeCanvas() {
    const r = canvas.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    const d = window.devicePixelRatio || 1;
    if (w !== cssW || h !== cssH || d !== dpr) {
      cssW = w; cssH = h; dpr = d;
      canvas.width = Math.max(1, Math.round(w * d));
      canvas.height = Math.max(1, Math.round(h * d));
    }
  }

  function update() {
    const t0 = performance.now();
    resizeCanvas();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    layout = null;
    if (!visible || !pos || !cssW || !cssH) return;

    camera.updateMatrixWorld();
    const pm = camera.projectionMatrix.elements, mi = camera.matrixWorldInverse.elements;
    // vp = P · V (column-major)
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      vp[c * 4 + r] = pm[r] * mi[c * 4] + pm[4 + r] * mi[c * 4 + 1] + pm[8 + r] * mi[c * 4 + 2] + pm[12 + r] * mi[c * 4 + 3];
    }
    const mw = camera.matrixWorld.elements;
    camPos[0] = mw[12]; camPos[1] = mw[13]; camPos[2] = mw[14];
    projectCities(pos, vp, camPos, cssW, cssH, proj, { radius: radius * 1.0005, minFace: 0.06 });
    layout = placeLabels(order, cand, { width: cssW, height: cssH, reserved });
    draw();
    lastMs = performance.now() - t0;
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const snap = (v) => Math.round(v * dpr) / dpr;
    const { mode, placed } = layout;
    // dots first (labels drawn on top)
    for (const i of placed) {
      const a = Math.min(1, (proj.face[i] - 0.06) / 0.2);
      const r = cand.dr[i] * (mode[i] === 3 ? 0.8 : 1);
      ctx.globalAlpha = a * (mode[i] === 3 ? 0.75 : 1);
      ctx.beginPath();
      ctx.arc(proj.x[i], proj.y[i], r + 1, 0, 2 * Math.PI);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(proj.x[i], proj.y[i], r, 0, 2 * Math.PI);
      ctx.fillStyle = mode[i] === 3 ? '#d8dde6' : '#ffe9a8';
      ctx.fill();
    }
    let curTier = -1;
    for (const i of placed) {
      const m = mode[i];
      if (m === 3) continue;
      const t = cand.tier[i];
      if (t !== curTier) { curTier = t; ctx.font = fontOf(TIERS[t]); }
      const a = Math.min(1, (proj.face[i] - 0.06) / 0.2) * TIERS[t].alpha;
      const r = cand.dr[i];
      const x = m === 1 ? snap(proj.x[i] + r + 3) : snap(proj.x[i] - r - 3 - cand.tw[i]);
      const y = snap(proj.y[i] + 0.5);
      const name = list[i].name;
      ctx.globalAlpha = a * 0.8;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(name, x, y);
      ctx.globalAlpha = a;
      ctx.fillStyle = t <= 1 ? '#ffffff' : '#eef2f7';
      ctx.fillText(name, x, y);
    }
    ctx.globalAlpha = 1;
  }

  /** City whose drawn label box or dot contains / is nearest (≤ 6 px) to the client point. */
  function hitTest(clientX, clientY) {
    if (!layout || !visible) return null;
    const r = canvas.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    let best = null, bestD = Infinity;
    for (const i of layout.placed) {
      const b = i * 4, B = layout.boxes;
      if (layout.mode[i] !== 3 && x >= B[b] && x <= B[b + 2] && y >= B[b + 1] && y <= B[b + 3]) {
        const d = Math.hypot(x - proj.x[i], y - proj.y[i]) * 0.5;   // inside a label: strong preference
        if (d < bestD) { bestD = d; best = i; }
      } else {
        const d = Math.hypot(x - proj.x[i], y - proj.y[i]);
        if (d <= 6 && d < bestD) { bestD = d; best = i; }
      }
    }
    return best === null ? null : list[best];
  }

  function setVisible(v) { visible = !!v; update(); }
  /** UI rectangles [[x0,y0,x1,y1] in CSS px of the overlay] that labels must keep out of (applied at the next update). */
  function setReserved(rects) { reserved = (rects || []).map((r) => [r[0], r[1], r[2], r[3]]); }

  function dispose() { canvas.remove(); layout = null; }

  const api = {
    update, setVisible, setReserved, hitTest, dispose, ready, canvas, cities: list,
    get visible() { return visible; },
    get lastMs() { return lastMs; },
    get reserved() { return reserved; },
    /** Names currently labelled (for tests). */
    shown() { return layout ? layout.placed.filter((i) => layout.mode[i] !== 3).map((i) => list[i].name) : []; },
    /** Screen info for one city (index into `cities`, or name = first match) (tests). */
    info(nameOrIndex) {
      const i = typeof nameOrIndex === 'number' ? nameOrIndex : list.findIndex((c) => c.name === nameOrIndex);
      if (i < 0 || !layout) return null;
      return { x: proj.x[i], y: proj.y[i], face: proj.face[i], vis: proj.vis[i], mode: layout.mode[i],
        box: Array.from(layout.boxes.subarray(i * 4, i * 4 + 4)) };
    },
    layout: () => layout,
  };
  return api;
}
