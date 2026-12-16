// skyviews.js — two corner views (task 8): the Sun and the Moon as seen from the hovered / selected place.
// 2D canvases (crisp at devicePixelRatio), redrawn at most once per animation frame when something changed.
// Geometry from js/astro/sky.js (topocentric, zenith-up: screen-up = observer's zenith, screen-right = increasing
// azimuth). Lunar-eclipse shadow from lunar.js moonShadowAt; local solar-eclipse circumstances from solar.js.
//
// createSkyViews({container, getCities, assetBase, onChange}) → {setPlace(lat, lon, {source, name}), setTime(jdUT, deltaT),
//   setEclipse(e|null), update(), setVisible(bool), dispose(), ready, state(), lastMs, root}

import { skyState, localMeanTime } from './astro/sky.js';
import { moonShadowAt } from './astro/lunar.js';
import { localCircumstances as solarLocal } from './astro/solar.js';
import { subsolarPoint } from './astro/sun.js';
import { refraction } from './astro/coords.js';
import { deltaT as deltaTFn, formatDisplayDate, norm180 } from './astro/time.js';

const DEG = Math.PI / 180;
const SUN_SCALE = 0.25 / 0.2667;    // Sun radius ≈ 25 % of the view width (px per degree = S·SUN_SCALE)
const MOON_SCALE = 0.34 / 0.259;    // Moon radius ≈ 34 % of the view width in the Moon view

// ------------------------------------------------------------------------------------------------ helpers (pure)

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

// sky colour keys by Sun altitude: [alt, top, horizon]
const SKY_KEYS = [
  [-90, [2, 4, 10], [5, 7, 14]],
  [-18, [3, 5, 12], [7, 9, 18]],
  [-12, [7, 11, 28], [22, 24, 44]],
  [-6, [18, 30, 66], [70, 58, 84]],
  [-2, [36, 56, 104], [160, 100, 80]],
  [2, [62, 96, 158], [215, 150, 105]],
  [8, [72, 122, 196], [170, 185, 205]],
  [25, [62, 125, 210], [150, 190, 230]],
  [90, [50, 115, 205], [135, 180, 228]],
];
/** Sky colours {top, bottom} for a Sun altitude (deg) and the current solar obscuration (0..1). */
export function skyColors(sunAlt, obscuration = 0) {
  let i = 0;
  while (i < SKY_KEYS.length - 2 && sunAlt > SKY_KEYS[i + 1][0]) i++;
  const [a0, t0, b0] = SKY_KEYS[i], [a1, t1, b1] = SKY_KEYS[i + 1];
  const t = clamp((sunAlt - a0) / (a1 - a0));
  let top = mix(t0, t1, t), bottom = mix(b0, b1, t);
  // eclipse darkening (only matters while the Sun is up): deep blue sky with a 360° sunset glow at totality
  const w = clamp((sunAlt + 2) / 6) * clamp(obscuration);
  if (w > 0) {
    const f = Math.pow(1 - clamp(obscuration), 0.35);
    const k = 1 - (1 - f) * clamp((sunAlt + 2) / 6);
    top = mix([10, 16, 38], top, k);
    bottom = mix([70, 52, 66], bottom, k);
  }
  return { top, bottom };
}

/** Deterministic PRNG (mulberry32). */
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pre-rendered corona (white light) for a Sun radius R px, canvas side n px (Sun at the centre). */
function makeCorona(n, R) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d'), m = n / 2, rnd = rng(8);
  g.globalCompositeOperation = 'lighter';
  const halo = g.createRadialGradient(m, m, R * 0.95, m, m, R * 3.2);
  halo.addColorStop(0, 'rgba(255,250,240,0.95)');
  halo.addColorStop(0.06, 'rgba(250,245,240,0.55)');
  halo.addColorStop(0.2, 'rgba(225,232,250,0.22)');
  halo.addColorStop(0.5, 'rgba(200,215,245,0.07)');
  halo.addColorStop(1, 'rgba(200,215,245,0)');
  g.fillStyle = halo; g.fillRect(0, 0, n, n);
  // streamers: longer near the solar "equator" (left/right), short polar plumes
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const eq = Math.abs(Math.cos(a));                     // 1 at the equator (left/right)
    const len = R * (0.4 + 2.6 * Math.pow(eq, 3) * rnd() + 0.5 * rnd());
    const wdt = (0.05 + 0.2 * rnd() * (0.4 + eq)) * R;
    const dx = Math.cos(a), dy = Math.sin(a);
    const x0 = m + dx * R * 0.97, y0 = m + dy * R * 0.97;
    const x1 = m + dx * (R + len), y1 = m + dy * (R + len);
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    const al = 0.10 + 0.22 * rnd();
    gr.addColorStop(0, `rgba(255,250,245,${al})`);
    gr.addColorStop(1, 'rgba(220,230,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(x0 - dy * wdt, y0 + dx * wdt);
    g.quadraticCurveTo(m + dx * (R + len * 0.4) - dy * wdt * 0.5, m + dy * (R + len * 0.4) + dx * wdt * 0.5, x1, y1);
    g.quadraticCurveTo(m + dx * (R + len * 0.4) + dy * wdt * 0.5, m + dy * (R + len * 0.4) - dx * wdt * 0.5, x0 + dy * wdt, y0 - dx * wdt);
    g.closePath(); g.fill();
  }
  return c;
}

/** Place label from a list of cities: nearest within maxKm, else formatted lat/lon. */
export function placeName(lat, lon, cities, maxKm = 50) {
  let best = null, bd = Infinity;
  if (cities && cities.length) {
    const cl = Math.cos(lat * DEG);
    const lim = maxKm / 111.2;                               // degrees
    for (const c of cities) {
      const dlat = c.lat - lat;
      if (dlat > lim || dlat < -lim) continue;
      const dlon = norm180(c.lon - lon) * cl;
      const d = dlat * dlat + dlon * dlon;
      if (d < bd) { bd = d; best = c; }
    }
  }
  if (best) {
    // exact great-circle distance for the final check
    const a = Math.sin((best.lat - lat) * DEG / 2) ** 2 + Math.cos(lat * DEG) * Math.cos(best.lat * DEG) * Math.sin(norm180(best.lon - lon) * DEG / 2) ** 2;
    const km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
    if (km <= maxKm) return { name: best.name, country: best.country, km, city: best };
  }
  return { name: fmtLatLon(lat, lon), country: null, km: null, city: null };
}
export const fmtLatLon = (lat, lon) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (az) => COMPASS[Math.round(az / 45) % 8];
const fmtDur = (s) => { const m = Math.floor(s / 60); return m ? `${m}m${String(Math.round(s - 60 * m)).padStart(2, '0')}s` : `${s.toFixed(0)}s`; };
const pct = (f) => `${(100 * f).toFixed(f > 0.995 && f < 1 ? 2 : 0)}%`;
const hms = (jd) => formatDisplayDate(jd, { seconds: true, calendarNote: false }).slice(-8);

// ------------------------------------------------------------------------------------------------ DOM

const CSS = `
.skyviews { position: fixed; inset: 0; pointer-events: none; z-index: 5; }
.skyview { position: absolute; right: var(--sv-right, 10px); width: var(--sv-size, 200px); pointer-events: auto;
  background: rgba(8,12,22,0.9); border: 1px solid rgba(160,180,220,0.16); border-radius: 9px;
  box-shadow: 0 4px 18px rgba(0,0,0,0.45); overflow: hidden; color: #d6deeb;
  font: 11.5px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
.skyview.sun { top: var(--sv-top, 10px); }
.skyview.moon { bottom: var(--sv-bottom, 78px); }
.skyview header { display: flex; align-items: baseline; gap: 6px; padding: 4px 8px 3px; cursor: pointer;
  user-select: none; white-space: nowrap; }
.skyview header b { font-weight: 650; color: #fff; }
.skyview header .place { overflow: hidden; text-overflow: ellipsis; flex: 1; color: #b8c4d8; }
.skyview header .tog { color: #8896ad; font-size: 10px; }
.skyview canvas { display: block; width: var(--sv-size, 200px); height: var(--sv-size, 200px); }
.skyview .ro { padding: 4px 8px 6px; white-space: pre-line; color: #c9d3e3; min-height: 2.6em; }
.skyview .ro .hl { color: #ffd88a; }
.skyview.collapsed canvas, .skyview.collapsed .ro { display: none; }
.skyview .src { font-size: 10px; padding: 0 4px; border-radius: 3px; background: rgba(255,255,255,0.08); color: #9fb0c8; }
.skyview .src.hover { background: rgba(110,170,255,0.2); color: #bcd6ff; }
.skyview .src.selected { background: rgba(255,120,90,0.22); color: #ffc7b5; }
`;

/**
 * @param {{container?:HTMLElement, getCities?:() => object[]|null, assetBase?:string, onChange?:Function}} opts
 */
export function createSkyViews({ container = document.body, getCities = () => null, assetBase = 'assets/', onChange = () => {} } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.className = 'skyviews';
  container.appendChild(root);

  function panel(kind, title) {
    const el = document.createElement('section');
    el.className = `skyview ${kind}`;
    el.innerHTML = `<header title="Click to collapse / expand"><b>${title}</b><span class="place"></span><span class="tog">▾</span></header><canvas></canvas><div class="ro"></div>`;
    root.appendChild(el);
    const key = `eclipse.skyviews.collapsed.${kind}`;
    const header = el.querySelector('header'), tog = el.querySelector('.tog');
    const setCollapsed = (c) => { el.classList.toggle('collapsed', c); tog.textContent = c ? '▸' : '▾'; };
    try { setCollapsed(localStorage.getItem(key) === '1'); } catch { /* no storage */ }
    header.addEventListener('click', () => {
      const c = !el.classList.contains('collapsed');
      setCollapsed(c);
      try { localStorage.setItem(key, c ? '1' : '0'); } catch { /* ignore */ }
      if (!c) request();
    });
    // keep wheel/pointer events from reaching the globe underneath
    for (const ev of ['pointerdown', 'wheel', 'contextmenu']) el.addEventListener(ev, (e) => e.stopPropagation());
    return { el, canvas: el.querySelector('canvas'), ctx: el.querySelector('canvas').getContext('2d'), setCollapsed, key,
      hasPref: (() => { try { return localStorage.getItem(key) !== null; } catch { return false; } })(),
      place: el.querySelector('.place'), ro: el.querySelector('.ro'), lastRo: '', lastPlace: '' };
  }
  const sunP = panel('sun', 'Sun');
  const moonP = panel('moon', 'Moon');

  // --- state
  const st = {
    jdUT: null, deltaT: null, eclipse: null,
    hover: null, selected: null,          // {lat, lon, name?}
    visible: true, dirty: true, raf: 0, size: 0, dpr: 0, corona: null, coronaKey: '',
    sky: null, place: null, solarLocal: null, solarLocalKey: '', lastMs: 0,
  };
  const moonImg = new Image();
  const ready = new Promise((res) => {
    moonImg.onload = () => { res(true); request(); };
    moonImg.onerror = () => { console.warn('skyviews: assets/moon.jpg missing, drawing a plain disc'); res(false); };
  });
  moonImg.src = assetBase + 'moon.jpg';

  function layout() {
    const h = window.innerHeight, w = window.innerWidth;
    const size = Math.round(clamp(Math.min(h * 0.27, w * 0.24), 130, 210));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    root.style.setProperty('--sv-size', size + 'px');
    if (size !== st.size || dpr !== st.dpr) {
      st.size = size; st.dpr = dpr;
      for (const p of [sunP, moonP]) { p.canvas.width = Math.round(size * dpr); p.canvas.height = Math.round(size * dpr); }
      st.dirty = true;
    }
  }
  const onResize = () => { layout(); request(); };
  window.addEventListener('resize', onResize);
  layout();

  function request() {
    st.dirty = true;
    if (!st.raf && st.visible) st.raf = requestAnimationFrame(() => { st.raf = 0; draw(); });
  }

  // --- place resolution
  function currentPlace() {
    if (st.hover) return { ...st.hover, source: 'hover' };
    if (st.selected) return { ...st.selected, source: 'selected' };
    const e = st.eclipse;
    if (e && Number.isFinite(e.lat) && Number.isFinite(e.lon)) {
      return { lat: e.lat, lon: e.lon, source: 'default', note: e.type === 'lunar' ? 'Moon overhead at greatest eclipse' : 'greatest eclipse' };
    }
    if (st.jdUT !== null) {
      const s = subsolarPoint(st.jdUT, st.deltaT ?? deltaTFn(st.jdUT));
      return { lat: s.lat, lon: s.lon, source: 'default', note: 'Sun overhead' };
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------- Sun view
  function drawSun(sky) {
    const { ctx, canvas } = sunP, S = st.size, D = st.dpr;
    ctx.setTransform(D, 0, 0, D, 0, 0);
    const sun = sky.sun, sol = sky.solar;
    const k = S * SUN_SCALE;                                   // px per degree
    const cx = S / 2, cy = S / 2, R = sun.sd * k, Rm = sky.moon.sd * k;
    const up = sun.altApparent + sun.sd > 0;                    // upper limb above the (refracted) horizon
    const daylight = clamp((sun.altApparent + 0.8) / 6);
    const obsc = up ? sol.obscuration : 0;
    const sc = skyColors(sun.alt, obsc);
    // background sky
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, rgb(sc.top)); g.addColorStop(1, rgb(mix(sc.top, sc.bottom, 0.35)));
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);

    // vertical squash by refraction near the horizon
    const altL = sun.alt - sun.sd, altU = sun.alt + sun.sd;
    const squash = clamp(1 - (refraction(altL) - refraction(altU)) / (2 * sun.sd), 0.6, 1);
    // extinction: redder and dimmer near the horizon
    const red = sun.altApparent > -1 ? clamp((8 - sun.altApparent) / 8) : 0;
    const core = mix([255, 252, 242], [255, 200, 120], red), limb = mix([255, 205, 130], [230, 100, 45], red);

    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, squash);
    // corona (fades in while the last sliver disappears; full in totality)
    const ratio = sol.ratio, gapR = sol.gap / sun.sd;          // gap in Sun radii (≤ 0: central phase)
    let corona = 0;
    if (ratio > 1 && sol.kind !== 'none') corona = sol.kind === 'total' ? 1 : clamp(1 - gapR / 0.04) ** 2;
    if (corona > 0) {
      const key = `${Math.round(R * D)}|${S * D}`;
      if (st.coronaKey !== key) { st.corona = makeCorona(Math.round(S * D * 1.6), R * D); st.coronaKey = key; }
      ctx.globalAlpha = corona * (up ? 1 : 0.6);
      const n = st.corona.width / D;
      ctx.rotate(-sky.moonAxis.angle * DEG * 0.3);            // arbitrary but stable orientation
      ctx.drawImage(st.corona, -n / 2, -n / 2, n, n);
      ctx.setTransform(D, 0, 0, D, 0, 0); ctx.translate(cx, cy); ctx.scale(1, squash);
      ctx.globalAlpha = 1;
    }
    // photosphere with limb darkening
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    for (const r of [0, 0.4, 0.6, 0.75, 0.85, 0.92, 0.97, 1]) {
      const mu = Math.sqrt(1 - r * r), I = 1 - 0.5 * (1 - mu) - 0.1 * (1 - mu) ** 2;
      sg.addColorStop(r, rgb(mix(limb, core, mu).map((v) => v * (0.55 + 0.45 * I))));
    }
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 2 * Math.PI); ctx.fill();
    // soft glare around the Sun when not eclipsed much (daytime)
    if (sol.kind === 'none' || sol.obscuration < 0.9) {
      const gl = ctx.createRadialGradient(0, 0, R, 0, 0, R * 1.7);
      const ga = 0.35 * (1 - clamp(sol.obscuration / 0.9)) * (0.4 + 0.6 * daylight);
      gl.addColorStop(0, rgb(core, ga)); gl.addColorStop(1, rgb(core, 0));
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, R * 1.7, 0, 2 * Math.PI); ctx.fill();
    }

    // the Moon (only when it is anywhere near the Sun)
    const mx = sol.x * R, my = -sol.y * R;
    const onView = Math.hypot(mx, my) < S + Rm;
    if (onView) {
      // part in front of the Sun: dark silhouette; outside: a slightly darker sky with a faint outline
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, R + 0.6, 0, 2 * Math.PI); ctx.clip();
      ctx.fillStyle = sol.kind === 'total' ? '#05060a' : '#0c0d12';
      ctx.beginPath(); ctx.arc(mx, my, Rm, 0, 2 * Math.PI); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath(); ctx.rect(-S, -S, 2 * S, 2 * S); ctx.arc(0, 0, R + 0.6, 0, 2 * Math.PI, true); ctx.clip();
      ctx.fillStyle = sol.kind === 'total' ? 'rgba(2,3,6,0.97)' : rgb(mix(sc.top, [0, 0, 0], 0.18 + 0.4 * corona), 0.9);
      ctx.beginPath(); ctx.arc(mx, my, Rm, 0, 2 * Math.PI); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.arc(mx, my, Rm, 0, 2 * Math.PI); ctx.stroke();

      // Baily's beads / diamond ring near C2 and C3 (total eclipses): light at the Sun's limb opposite the Moon
      if (ratio > 1 && Math.abs(gapR) < 0.05 && sol.kind !== 'none') {
        const th = Math.atan2(-my, -mx);                         // direction of the last sunlight (canvas angle)
        const bx = Math.cos(th) * R, by = Math.sin(th) * R;
        // pink chromosphere along the limb near the contact point
        const chrom = clamp(1 - Math.abs(gapR) / 0.05);
        ctx.strokeStyle = `rgba(255,70,110,${0.75 * chrom})`; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, 0, R + 0.4, th - 0.6, th + 0.6); ctx.stroke();
        let I;
        if (gapR > 0) I = clamp(1 - gapR / 0.05);              // before C2 / after C3: diamond ring
        else I = clamp(1 + gapR / 0.012) * 0.8;                // just inside totality: fading beads
        if (I > 0) {
          const rnd = rng(3);
          for (let b = 0; b < 6; b++) {
            const a = th + (rnd() - 0.5) * (gapR > 0 ? 0.5 : 0.35);
            const x = Math.cos(a) * R, y = Math.sin(a) * R, r = (0.8 + rnd() * 1.2) * I;
            ctx.fillStyle = `rgba(255,255,250,${0.9 * I})`;
            ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
          }
          const gr = R * (0.3 + 1.1 * I) * (gapR > 0 ? 1 : 0.5);
          const dg = ctx.createRadialGradient(bx, by, 0, bx, by, gr);
          dg.addColorStop(0, `rgba(255,255,252,${I})`); dg.addColorStop(0.1, `rgba(255,252,240,${0.8 * I})`);
          dg.addColorStop(0.35, `rgba(255,248,235,${0.3 * I})`);
          dg.addColorStop(1, 'rgba(255,245,230,0)');
          ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(bx, by, gr, 0, 2 * Math.PI); ctx.fill();
        }
      }
    }
    ctx.restore();

    // horizon / ground when the horizon is inside the view
    const hy = cy + sun.altApparent * k;                        // canvas y of the apparent horizon
    if (hy > 0 && hy < S + 2) {
      const gc = mix([6, 7, 9], [40, 44, 36], daylight * (1 - obsc * 0.8));
      const gg = ctx.createLinearGradient(0, hy, 0, S);
      gg.addColorStop(0, rgb(gc, 0.93)); gg.addColorStop(1, rgb(mix(gc, [0, 0, 0], 0.5), 0.97));
      ctx.fillStyle = gg; ctx.fillRect(0, hy, S, S - hy);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(S, hy); ctx.stroke();
    }
    if (!up && hy <= 0) {
      // entirely below the horizon: show the Sun as a ghost over a neutral night background
      ctx.fillStyle = 'rgba(4,6,12,0.55)'; ctx.fillRect(0, 0, S, S);
    }
    overlayText(ctx, S, up ? null : `Below horizon (alt ${fmtAlt(sun.alt)})`);
    ctx.fillStyle = 'rgba(220,228,240,0.55)'; ctx.font = '9.5px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('zenith ↑', 5, 12);
  }

  // ---------------------------------------------------------------------------------------------- Moon view
  function drawMoon(sky, shadow) {
    const { ctx } = moonP, S = st.size, D = st.dpr;
    ctx.setTransform(D, 0, 0, D, 0, 0);
    const moon = sky.moon, sun = sky.sun, ph = sky.phase;
    const k = S * MOON_SCALE, cx = S / 2, cy = S / 2, R = moon.sd * k;
    const up = moon.altApparent + moon.sd > 0;
    const sc = skyColors(sun.alt, (sun.altApparent + sun.sd > 0) ? sky.solar.obscuration : 0);
    const daylight = clamp((sun.altApparent + 4) / 10);
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, rgb(sc.top)); g.addColorStop(1, rgb(mix(sc.top, sc.bottom, 0.35)));
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);

    const altL = moon.alt - moon.sd, altU = moon.alt + moon.sd;
    const squash = clamp(1 - (refraction(altL) - refraction(altU)) / (2 * moon.sd), 0.6, 1);
    const ext = moon.altApparent > -1 ? clamp((10 - moon.altApparent) / 10) : 0;   // extinction near the horizon

    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, squash);
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 2 * Math.PI); ctx.clip();
    // surface (lunar north towards the Moon's axis direction, zenith-up frame)
    ctx.save();
    ctx.rotate(-sky.moonAxis.angle * DEG);
    if (moonImg.complete && moonImg.naturalWidth) ctx.drawImage(moonImg, -R, -R, 2 * R, 2 * R);
    else { ctx.fillStyle = '#9a9a96'; ctx.fillRect(-R, -R, 2 * R, 2 * R); }
    ctx.restore();
    // horizon extinction: warm and dim
    if (ext > 0) { ctx.fillStyle = `rgba(120,60,20,${0.45 * ext})`; ctx.globalCompositeOperation = 'multiply'; ctx.fillRect(-R, -R, 2 * R, 2 * R); ctx.globalCompositeOperation = 'source-over'; }

    // Earth's shadow (lunar eclipse): penumbra ring gradient + coppery umbra, darkness from depth
    if (shadow && shadow.penumbralMagnitude > 0) {
      const th = (shadow.pa - moon.q) * DEG;                     // counter-clockwise from up
      const off = shadow.offsetMoonRadii * R;
      const sx = -Math.sin(th) * off, sy = -Math.cos(th) * off;
      const Ru = shadow.umbraMoonRadii * R, Rp = shadow.penumbraMoonRadii * R;
      const pg = ctx.createRadialGradient(sx, sy, Ru, sx, sy, Rp);
      pg.addColorStop(0, 'rgba(8,6,10,0.62)'); pg.addColorStop(0.2, 'rgba(10,8,14,0.42)');
      pg.addColorStop(0.45, 'rgba(12,10,16,0.24)'); pg.addColorStop(0.75, 'rgba(14,12,18,0.08)'); pg.addColorStop(1, 'rgba(14,12,18,0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(sx, sy, Rp, 0, 2 * Math.PI); ctx.arc(sx, sy, Ru, 0, 2 * Math.PI, true); ctx.fill('evenodd');
      if (shadow.umbralMagnitude > 0) {
        const total = shadow.phase === 'total';
        const bright = total ? 1 : 0.32;                         // eyes adapt in totality; next to the bright part it looks dark
        const ug = ctx.createRadialGradient(sx, sy, 0, sx, sy, Ru * 1.02);
        // darker towards the shadow axis (depth), orange near the edge, a faint turquoise (ozone) fringe
        for (const [r, c] of [[0, [25, 6, 3]], [0.3, [70, 20, 8]], [0.55, [150, 55, 24]], [0.8, [200, 88, 40]], [0.95, [225, 135, 80]]]) {
          ug.addColorStop(r, rgb(c.map((v) => v * bright)));
        }
        ug.addColorStop(1, `rgba(150,165,180,${total ? 0.8 : 0.5})`);
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = ug; ctx.beginPath(); ctx.arc(sx, sy, Ru * 1.02, 0, 2 * Math.PI); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    // daytime: the lit Moon looks paler (sky light adds)
    if (daylight > 0) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = rgb(sc.top, 0.55 * daylight);
      ctx.fillRect(-R, -R, 2 * R, 2 * R);
      ctx.globalCompositeOperation = 'source-over';
    }
    // night side (phase): dark region between the far semicircle and the terminator (soft edge, earthshine)
    const i = ph.phaseAngle;
    if (i > 0.5) {
      const th = ph.brightLimbAngle * DEG;
      const bx = -Math.sin(th), by = -Math.cos(th), px = -by, py = bx;   // b towards the Sun, p perpendicular
      const dark = rgb(mix([3, 4, 8], sc.top, daylight), 1);
      const a0 = daylight > 0.3 ? 0.97 : 0.9;                     // ~10 % earthshine at night
      const layerAlpha = 1 - Math.pow(1 - a0, 1 / 3);           // three layers (terminator ±4°) ≈ a0 in total
      ctx.fillStyle = dark; ctx.globalAlpha = layerAlpha;
      for (const di of [-4, 0, 4]) {
        const ci = Math.cos(clamp(i + di, 0, 180) * DEG);
        ctx.beginPath();
        for (let s = 0; s <= 48; s++) {                            // far semicircle
          const t = (-90 + 180 * s / 48) * DEG, u = -R * Math.cos(t) * 1.01, v = R * Math.sin(t) * 1.01;
          const x = bx * u + px * v, y = by * u + py * v;
          s ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        for (let s = 48; s >= 0; s--) {                            // terminator back
          const t = (-90 + 180 * s / 48) * DEG, u = -R * ci * Math.cos(t), v = R * Math.sin(t) * 1.01;
          ctx.lineTo(bx * u + px * v, by * u + py * v);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();   // clip
    if (ph.illuminated < 0.25 || !up) {   // faint outline so a new / thin Moon can still be located
      ctx.strokeStyle = `rgba(255,255,255,${0.16 * (1 - ph.illuminated * 3)})`; ctx.lineWidth = 0.8;
      if (!up) ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath(); ctx.arc(0, 0, R, 0, 2 * Math.PI); ctx.stroke();
    }
    ctx.restore();

    // horizon / ground
    const hy = cy + moon.altApparent * k;
    if (hy > 0 && hy < S + 2) {
      const gc = mix([6, 7, 9], [40, 44, 36], daylight);
      const gg = ctx.createLinearGradient(0, hy, 0, S);
      gg.addColorStop(0, rgb(gc, 0.93)); gg.addColorStop(1, rgb(mix(gc, [0, 0, 0], 0.5), 0.97));
      ctx.fillStyle = gg; ctx.fillRect(0, hy, S, S - hy);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(S, hy); ctx.stroke();
    }
    if (!up && hy <= 0) { ctx.fillStyle = 'rgba(4,6,12,0.55)'; ctx.fillRect(0, 0, S, S); }
    overlayText(ctx, S, up ? null : `Below horizon (alt ${fmtAlt(moon.alt)})`);
    ctx.fillStyle = 'rgba(220,228,240,0.55)'; ctx.font = '9.5px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('zenith ↑', 5, 12);
  }

  const fmtAlt = (a) => `${a < 0 ? '−' : ''}${Math.abs(a).toFixed(1)}°`;
  function overlayText(ctx, S, text) {
    if (!text) return;
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(S / 2 - w / 2, S - 28, w, 20, 5) : ctx.rect(S / 2 - w / 2, S - 28, w, 20); ctx.fill();
    ctx.fillStyle = '#ffd9a0'; ctx.fillText(text, S / 2, S - 18);
    ctx.textBaseline = 'alphabetic';
  }

  // ---------------------------------------------------------------------------------------------- readouts
  function setText(p, place, ro) {
    if (place !== p.lastPlace) { p.place.innerHTML = place; p.lastPlace = place; }
    if (ro !== p.lastRo) { p.ro.innerHTML = ro; p.lastRo = ro; }
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function solarLocalInfo(pl) {
    const e = st.eclipse;
    if (!e || e.type !== 'solar') return null;
    const key = `${e.jdTT_max}|${pl.lat.toFixed(4)}|${pl.lon.toFixed(4)}`;
    if (key !== st.solarLocalKey) {
      st.solarLocalKey = key;
      try { st.solarLocal = solarLocal(e, pl.lat, pl.lon); } catch (err) { console.warn(err); st.solarLocal = null; }
    }
    return st.solarLocal;
  }

  function draw() {
    if (!st.visible || st.jdUT === null) return;
    const t0 = performance.now();
    st.dirty = false;
    const pl = currentPlace();
    if (!pl) return;
    const sky = skyState(st.jdUT, pl.lat, pl.lon, { deltaT: st.deltaT ?? undefined });
    st.sky = sky;
    // place line
    let nm = pl.name ? { name: pl.name } : placeName(pl.lat, pl.lon, getCities?.());
    const lmt = localMeanTime(st.jdUT, pl.lon);
    const srcTag = pl.source === 'default' ? `<span class="src">${esc(pl.note)}</span>` : `<span class="src ${pl.source}">${pl.source}</span>`;
    const placeHtml = `${esc(nm.name)} ${srcTag}`;
    st.place = { ...pl, name: nm.name, country: nm.country ?? null, lmt: lmt.text };
    const timeLine = `Local mean solar time ${lmt.text}${lmt.dayOffset ? (lmt.dayOffset > 0 ? ' (+1 day)' : ' (−1 day)') : ''}`;

    // --- Sun
    if (!sunP.el.classList.contains('collapsed')) drawSun(sky);
    const sun = sky.sun, sol = sky.solar;
    let sro = `${timeLine}\nSun alt ${fmtAlt(sun.alt)}  az ${sun.az.toFixed(0)}° ${compass(sun.az)}`;
    const sunUp = sun.altApparent + sun.sd > 0;
    if (sol.kind !== 'none') {
      const kindTxt = { total: 'Total', annular: 'Annular', partial: 'Partial' }[sol.kind];
      sro += `\n<span class="hl">${kindTxt} eclipse now${sunUp ? '' : ' (Sun down)'}</span>\nmag ${sol.magnitude.toFixed(3)} · ${pct(sol.obscuration)} covered`;
    }
    const lc = solarLocalInfo(pl);
    if (lc) {
      if (lc.kind === 'none') sro += '\nThis eclipse: not seen here';
      else {
        const vis = lc.visibleKind === 'none' ? ', Sun down' : lc.visibleKind !== lc.kind ? `, seen: ${lc.visibleKind}` : '';
        sro += `\nHere: ${lc.kind}${vis}, max ${hms(lc.max.jdUT)} UT\nmag ${lc.magnitude.toFixed(3)} · Sun alt ${fmtAlt(lc.max.alt)}` +
          (lc.duration ? `\n${lc.kind === 'total' ? 'totality' : 'annularity'} ${fmtDur(lc.duration)}: ${hms(lc.contacts.C2.jdUT)}–${hms(lc.contacts.C3.jdUT)}` : '');
      }
    }
    setText(sunP, placeHtml, sro);

    // --- Moon
    const ph = sky.phase, moon = sky.moon;
    let shadow = null;
    if (Math.abs(norm180(ph.dLon - 180)) < 20) {
      shadow = moonShadowAt(st.jdUT, { deltaT: sky.deltaT });
      if (!(shadow.penumbralMagnitude > 0)) shadow = null;
    }
    if (!moonP.el.classList.contains('collapsed')) drawMoon(sky, shadow);
    let mro = `Moon alt ${fmtAlt(moon.alt)}  az ${moon.az.toFixed(0)}° ${compass(moon.az)}\n${ph.name} · ${(100 * ph.illuminated).toFixed(ph.illuminated > 0.995 || ph.illuminated < 0.005 ? 1 : 0)}% lit`;
    if (sol.kind !== 'none') mro += ' · in front of the Sun';
    if (shadow) {
      const name = { total: 'Total', partial: 'Partial', penumbral: 'Penumbral' }[shadow.phase];
      mro += `\n<span class="hl">${name} lunar eclipse now</span>${(moon.altApparent + moon.sd > 0) ? '' : ' (Moon down)'}\n` +
        (shadow.umbralMagnitude > 0 ? `umbral mag ${shadow.umbralMagnitude.toFixed(3)} · ` : '') + `pen. ${shadow.penumbralMagnitude.toFixed(3)}`;
    }
    setText(moonP, placeHtml, `${timeLine}\n${mro}`);
    st.lastMs = performance.now() - t0;
    onChange();
  }

  // ---------------------------------------------------------------------------------------------- API
  const api = {
    root, ready,
    /** source 'hover' (lat null = pointer left the globe) or 'selected' (lat null = clear selection). */
    setPlace(lat, lon, { source = 'selected', name } = {}) {
      const p = lat === null || lat === undefined ? null : { lat, lon, name };
      if (source === 'hover') {
        if (!p && !st.hover) return;
        if (p && st.hover && st.hover.lat === lat && st.hover.lon === lon) return;
        st.hover = p;
      } else st.selected = p;
      request();
    },
    setTime(jdUT, deltaT) {
      if (jdUT === st.jdUT && deltaT === st.deltaT) return;
      st.jdUT = jdUT; st.deltaT = deltaT ?? null; request();
    },
    setEclipse(e) { st.eclipse = e ?? null; st.solarLocalKey = ''; request(); },
    update() { if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; } layout(); draw(); },
    setVisible(v) {
      st.visible = !!v; root.style.display = v ? '' : 'none';
      if (v) request();
    },
    get visible() { return st.visible; },
    get lastMs() { return st.lastMs; },
    /** Panel width in CSS px (task 10 layout). */
    get size() { return st.size; },
    /** Current place/sky (tests). */
    state() { return { place: st.place, sky: st.sky, hover: st.hover, selected: st.selected, eclipse: st.eclipse }; },
    panels: { sun: sunP.el, moon: moonP.el },
    /** Collapse / expand a panel ('sun'|'moon'); persist = remember in localStorage. */
    setCollapsed(kind, c, { persist = false } = {}) {
      const p = kind === 'sun' ? sunP : moonP;
      p.setCollapsed(!!c);
      if (persist) { try { localStorage.setItem(p.key, c ? '1' : '0'); } catch { /* ignore */ } }
      if (!c) request();
    },
    isCollapsed: (kind) => (kind === 'sun' ? sunP : moonP).el.classList.contains('collapsed'),
    /** true when the user has chosen collapsed/expanded for this panel before (localStorage). */
    hasCollapsePref: (kind) => (kind === 'sun' ? sunP : moonP).hasPref,
    dispose() {
      if (st.raf) cancelAnimationFrame(st.raf);
      window.removeEventListener('resize', onResize);
      root.remove(); style.remove();
    },
  };
  return api;
}
