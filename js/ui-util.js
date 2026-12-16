// ui-util.js — pure helpers for the page interface (task 10): date-input parsing, titles, formatting,
// URL date strings, default views. No DOM, so they run in Node tests (tests/ui.test.mjs).
import {
  calendarFromJd, jdFromCalendar, yearLabel, formatDisplayDate, deltaTUncertainty, norm180,
} from './astro/time.js';

export const MIN_YEAR = -1999;   // 2000 BC (astronomical year numbering: 0 = 1 BC)
export const MAX_YEAR = 3000;
export const MIN_JD = jdFromCalendar(MIN_YEAR, 1, 1);
export const MAX_JD = jdFromCalendar(MAX_YEAR + 1, 1, 1);
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const DEG = Math.PI / 180;

/**
 * Parse a free-form "go to date" input. Accepts "585 BC", "-584", "2024-04-08", "AD 790", "790", "2024 Apr 8",
 * "8 April 2024", "585 BC May 28", "-0584-05-28", "1 BC", "2000 BCE", "AD 797-08-26"…
 * Bare numbers are astronomical years (−584 = 585 BC; 0 = 1 BC). BC/BCE and AD/CE eras are understood.
 * @returns {{year:number, month:number, day:number, label:string}|{error:string}|null} null for empty input
 */
export function parseDateInput(str) {
  const s = String(str ?? '').trim();
  if (!s) return null;
  let era = null;
  let rest = s.replace(/\b(b\.?\s?c\.?(\s?e\.?)?|bce)(?=$|[\s,.;-])/i, () => { era = 'bc'; return ' '; });
  if (!era) rest = rest.replace(/\b(a\.?\s?d\.?|c\.?\s?e\.?)(?=$|[\s,.;-]|\d)/i, () => { era = 'ad'; return ' '; });
  rest = rest.trim();
  let year = null, month = 1, day = 1, hasMonth = false;
  // ISO-like: [-]YYYY-MM[-DD][Thh:mm…]
  const iso = /^([+-]?\d{1,4})-(\d{1,2})(?:-(\d{1,2}))?(?:[T\s].*)?$/.exec(rest);
  if (iso) {
    year = +iso[1]; month = +iso[2]; day = iso[3] ? +iso[3] : 1; hasMonth = true;
  } else {
    const mName = /([a-z]{3,})\.?/i.exec(rest);
    if (mName) {
      const k = MONTHS_LONG.findIndex((m) => m.toLowerCase().startsWith(mName[1].toLowerCase().slice(0, 3)));
      if (k < 0) return { error: `Unknown word “${mName[1]}”` };
      month = k + 1; hasMonth = true;
      rest = rest.replace(mName[0], ' ');
    }
    const nums = [...rest.matchAll(/[+-]?\d+/g)].map((m) => m[0]);
    if (!nums.length) return { error: 'No year found' };
    if (nums.length > 2) return { error: 'Use a year, or a date like 2024-04-08' };
    if (nums.length === 2) {
      if (!hasMonth) return { error: 'Use a year, or a date like 2024-04-08' };
      // "8 April 2024", "April 8 2024", "585 BC May 28": the day is the one ≤ 31 (if both are, the last is the year)
      const [a, b] = nums.map(Number);
      const big = (n, t) => Math.abs(n) > 31 || t.startsWith('-');
      if (big(a, nums[0]) && !big(b, nums[1])) { year = a; day = b; } else { year = b; day = a; }   // ambiguous → last = year
    } else year = Number(nums[0]);
  }
  if (!Number.isFinite(year)) return { error: 'No year found' };
  if (era) {
    if (year < 1) return { error: 'With BC/AD, years start at 1' };
    if (era === 'bc') year = 1 - year;
  }
  if (month < 1 || month > 12) return { error: 'Month must be 1–12' };
  if (day < 1 || day > 31) return { error: 'Day must be 1–31' };
  if (year < MIN_YEAR || year > MAX_YEAR) return { error: 'Years from 2000 BC to AD 3000 only' };
  const label = `${yearLabel(year, { ad: year <= 1582 ? 'always' : 'never' })}${hasMonth ? ` ${MONTHS_LONG[month - 1]}${day > 1 || iso ? ' ' + day : ''}` : ''}`;
  return { year, month, day, label };
}

/** Long date of a JD (UT): "2024 April 8", "AD 797 August 26 (Julian)", "585 BC May 28 (Julian)". */
export function longDate(jd, { note = true } = {}) {
  const c = calendarFromJd(jd);
  const jul = c.calendar === 'julian';
  return `${yearLabel(c.year, { ad: jul ? 'always' : 'never' })} ${MONTHS_LONG[c.month - 1]} ${c.day}${note && jul ? ' (Julian)' : ''}`;
}
/** Short date "2024 Apr 8" / "585 BC May 28" (no time, no calendar note). */
export const shortDate = (jd) => formatDisplayDate(jd, { time: false, calendarNote: false });
/** Clock time "18:17:20" (UT) of a JD — works for every era (no calendar note). */
export const hms = (jd) => formatDisplayDate(jd, { seconds: true, calendarNote: false }).slice(-8);
export const hm = (jd) => formatDisplayDate(jd, { seconds: false, calendarNote: false }).slice(-5);

const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** "Total solar eclipse", "Annular solar eclipse (non-central)", "Penumbral lunar eclipse". */
export function eclipseKindLabel(e) {
  if (!e) return '';
  const nc = e.type === 'solar' && e.central === false && e.kind !== 'partial' ? ' (non-central)' : '';
  return `${cap(e.kind)} ${e.type} eclipse${nc}`;
}
/** Full title: "Total solar eclipse — 2024 April 8" (date of greatest eclipse, UT). */
export const eclipseTitle = (e) => `${eclipseKindLabel(e)} — ${longDate(e.jdUT_max)}`;

/** Duration in seconds → "4m 28s", "1h 05m", "48s". */
export function fmtDur(s) {
  if (!(s >= 0)) return '—';
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) { const m = Math.floor(s / 60), r = Math.round(s - 60 * m); return r === 60 ? `${m + 1}m 00s` : `${m}m ${String(r).padStart(2, '0')}s`; }
  const h = Math.floor(s / 3600), m = Math.round((s - 3600 * h) / 60);
  return m === 60 ? `${h + 1}h 00m` : `${h}h ${String(m).padStart(2, '0')}m`;
}
/** Seconds → "69 s", "1 min 22 s", "5 h 06 min" (for ΔT). */
export function fmtSeconds(s) {
  const a = Math.abs(s), sign = s < 0 ? '−' : '';
  if (a < 100) return `${sign}${a.toFixed(a < 10 ? 1 : 0)} s`;
  if (a < 3600) return `${sign}${Math.floor(a / 60)} min ${String(Math.round(a % 60)).padStart(2, '0')} s`;
  return `${sign}${Math.floor(a / 3600)} h ${String(Math.round((a % 3600) / 60)).padStart(2, '0')} min`;
}
export const fmtLat = (v) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'N' : 'S'}`;
export const fmtLon = (v) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? 'E' : 'W'}`;
export const fmtLatLon = (lat, lon, digits = 2) =>
  `${Math.abs(lat).toFixed(digits)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(digits)}°${lon >= 0 ? 'E' : 'W'}`;

/** Astronomical-year ISO date of a JD (UT) for URLs: "2024-04-08", "-0584-05-28" (parsed by jdFromIsoString). */
export function isoDate(jd) {
  const c = calendarFromJd(jd);
  const ys = (c.year < 0 ? '-' : '') + String(Math.abs(c.year)).padStart(4, '0');
  return `${ys}-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
}
/** "2024-04-08T18:42:10Z" (whole seconds, rounded) for URLs. */
export function isoDateTime(jd) {
  const r = Math.round(jd * 86400) / 86400;
  const c = calendarFromJd(r + 1e-9);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${isoDate(r + 1e-9)}T${p2(c.hour)}:${p2(c.minute)}:${p2(Math.floor(c.second))}Z`;
}

/** Great-circle angle (degrees) between two lat/lon points. */
export function angDist(lat1, lon1, lat2, lon2) {
  const a = Math.sin((lat2 - lat1) * DEG / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(norm180(lon2 - lon1) * DEG / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a))) / DEG;
}
/** Nearest city within maxKm: {city, km} | null. */
export function nearestCity(lat, lon, cities, maxKm = 300) {
  if (!cities?.length) return null;
  let best = null, bd = Infinity;
  for (const c of cities) {
    const d = angDist(lat, lon, c.lat, c.lon);
    if (d < bd) { bd = d; best = c; }
  }
  const km = bd * DEG * 6371;
  return km <= maxKm ? { city: best, km } : null;
}

/** ΔT uncertainty note for an eclipse: {sigma (s), lonDeg (1σ in longitude), warn} or null when negligible (σ < 5 s). */
export function deltaTNote(e) {
  const sigma = e?.deltaTsigma ?? (e ? deltaTUncertainty(e.jdUT_max) : 0);
  if (!(sigma >= 5)) return null;
  return { sigma, deltaT: e.deltaT, lonDeg: sigma / 240, warn: sigma >= 30 };
}

/** Colour per eclipse type/kind (matches the globe layer and the legend). */
export function kindColor(type, kind) {
  if (type === 'solar') return { total: '#c9a2ff', annular: '#ffb347', hybrid: '#e7a0e0', partial: '#ffe08a' }[kind] ?? '#ffe08a';
  return { total: '#ff6a4a', partial: '#ffa25e', penumbral: '#b9c8e6' }[kind] ?? '#b9c8e6';
}

/** Camera distance (from the SURFACE, Earth radii) that fits the globe in the view: vertical fov in degrees. */
export function fitDistance(fovDeg, aspect, fill = 1.0) {
  const v = Math.tan(fovDeg * DEG / 2), h = v * Math.max(0.2, aspect);
  const half = Math.atan(Math.min(v, h));
  return Math.max(1.4, Math.min(12, fill / Math.sin(half) - 1));
}

/**
 * Default look-at point for a lunar eclipse. The sub-lunar point puts every contact curve on the limb, so we pick,
 * among centres 0…±60° in longitude from it, the one facing the most city population that has the Moon up at
 * greatest eclipse (the people who can watch). If a selected place sees the eclipse, look at it instead.
 * @returns {{lat:number, lon:number}}
 */
export function lunarViewCenter(e, cities, selected = null) {
  if (selected && selected.visible) return { lat: selected.lat, lon: selected.lon };
  const lat0 = e.lat, lon0 = e.lon;
  const up = (cities || []).filter((c) => angDist(c.lat, c.lon, lat0, lon0) < 88);
  let best = { lat: lat0 * 0.6, lon: lon0 }, bs = -1;
  for (const off of [0, -20, 20, -40, 40, -60, 60]) {
    const lat = Math.max(-45, Math.min(55, lat0 * 0.6 + 12)), lon = norm180(lon0 + off);
    let s = 0;
    for (const c of up) {
      const d = angDist(c.lat, c.lon, lat, lon);
      if (d < 70) s += Math.sqrt(c.pop) * Math.cos(d * DEG) ** 2;
    }
    s *= 1 - Math.abs(off) / 400;            // mild preference for the sub-lunar meridian
    if (s > bs) { bs = s; best = { lat, lon }; }
  }
  return best;
}

/**
 * Time window and contact markers of an eclipse model (solar: solarModel(e).times; lunar: lunarCircumstances(e)).
 * @returns {{start, end, marks:[{key, label, jd, major}], phases:[{from, to, cls}]}} JD UT
 */
export function eclipseTimeline(e, model) {
  if (!e || !model) return null;
  const marks = [], phases = [];
  let P1, P4;
  if (e.type === 'solar') {
    const t = model.times || {};
    P1 = t.P1; P4 = t.P4;
    if (P1 == null || P4 == null) { P1 = e.jdUT_max - 2 / 24; P4 = e.jdUT_max + 2 / 24; }
    marks.push({ key: 'P1', label: 'P1', jd: P1, title: 'Partial eclipse begins somewhere on Earth' });
    if (t.U1 != null) marks.push({ key: 'U1', label: 'U1', jd: t.U1, title: `${e.kind === 'annular' ? 'Annular' : 'Central'} phase begins on Earth` });
    marks.push({ key: 'max', label: 'Max', jd: e.jdUT_max, major: true, title: 'Greatest eclipse' });
    if (t.U4 != null) marks.push({ key: 'U4', label: 'U4', jd: t.U4, title: 'Central phase ends on Earth' });
    marks.push({ key: 'P4', label: 'P4', jd: P4, title: 'Partial eclipse ends everywhere' });
    phases.push({ from: P1, to: P4, cls: 'partial' });
    if (t.U1 != null && t.U4 != null) phases.push({ from: t.U1, to: t.U4, cls: e.kind === 'annular' ? 'annular' : 'total' });
  } else {
    const c = model.contacts;
    P1 = c.P1; P4 = c.P4;
    const names = { P1: 'Penumbral eclipse begins', U1: 'Partial eclipse begins', U2: 'Totality begins',
      U3: 'Totality ends', U4: 'Partial eclipse ends', P4: 'Penumbral eclipse ends' };
    for (const k of ['P1', 'U1', 'U2']) if (c[k] != null) marks.push({ key: k, label: k, jd: c[k], title: names[k] });
    marks.push({ key: 'max', label: 'Max', jd: model.max ?? e.jdUT_max, major: true, title: 'Greatest eclipse' });
    for (const k of ['U3', 'U4', 'P4']) if (c[k] != null) marks.push({ key: k, label: k, jd: c[k], title: names[k] });
    phases.push({ from: c.P1, to: c.P4, cls: 'penumbral' });
    if (c.U1 != null) phases.push({ from: c.U1, to: c.U4, cls: 'umbral' });
    if (c.U2 != null) phases.push({ from: c.U2, to: c.U3, cls: 'lunartotal' });
  }
  const span = P4 - P1, margin = Math.max(15 / 1440, span * 0.06);
  return { start: P1 - margin, end: P4 + margin, marks, phases };
}
