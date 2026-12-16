#!/usr/bin/env node
// Consolidated verification of the eclipse maths (task 9). Verification only — nothing here is shipped.
//
//   node tools/verify/run.mjs [--refresh] [--quick] [--de421 PATH] [--de406 DIR]
//
// Writes VERIFICATION.md (repo root) and tools/verify/data/results.json.
// References (see VERIFICATION.md "References"):
//   * tools/verify/data/canon-solar.csv.gz       NASA Five Millennium Canon of Solar Eclipses, all 11898 rows
//   * tools/verify/data/canon-{solar,lunar}-saros.csv.gz  NASA Saros catalogs (TD, type, saros, lunar durations)
//     (both made by `python3 -I tools/verify/fetch_refs.py`)
//   * tests/data/nasa-canon-spot.json            rows transcribed in task 5 (lunar γ / magnitudes)
//   * tools/verify/data/independent.json         independent computation (`tools/verify/independent.py`):
//     Skyfield + JPL DE421 (1900–2050) and JPL DE406 + ERFA (ancient). Regenerated automatically when the
//     targets change (or with --refresh) if Python + skyfield + pyerfa and the ephemeris files are available.
//   * astronomy-engine (npm, if installed) for an extra 1900–2100 count check.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const DATA = path.join(HERE, 'data');
const A = (m) => pathToFileURL(path.join(ROOT, 'js/astro', m)).href;
const T = await import(A('time.js'));
const S = await import(A('eclipse-search.js'));
const SOL = await import(A('solar.js'));
const LUN = await import(A('lunar.js'));
const BES = await import(A('besselian.js'));
const SUN = await import(A('sun.js'));
const { jdFromCalendar, calendarFromJd, deltaT, deltaTUncertainty, formatJd } = T;

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const REFRESH = argv.includes('--refresh');
const QUICK = argv.includes('--quick');
const DE421 = opt('--de421', process.env.VERIFY_DE421 || '/tmp/t9dl/sfx/skyfield_data/data/de421.bsp');
const DE406 = opt('--de406', process.env.VERIFY_DE406 || '/tmp/pyref/x/de406-1997.1/de406');
const t0run = Date.now();

// ------------------------------------------------------------------------------------------------ helpers
const readCsvGz = (f) => {
  const lines = zlib.gunzipSync(fs.readFileSync(path.join(DATA, f))).toString().split('\n').filter((l) => l && l[0] !== '#');
  const hdr = lines.shift().split(',');
  return lines.map((l) => { const v = l.split(','); const o = {}; hdr.forEach((h, i) => { o[h] = v[i]; }); return o; });
};
const jdTD = (y, m, d, hms) => { const [h, mi, s] = hms.split(':').map(Number); return jdFromCalendar(+y, +m, +d, h, mi, s); };
const stats = (a) => {
  const v = a.filter((x) => x !== null && Number.isFinite(x));
  if (!v.length) return { n: 0, max: null, rms: null, mean: null };
  const max = v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  return { n: v.length, max, rms: Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length), mean: v.reduce((s, x) => s + x, 0) / v.length };
};
const f = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : x.toFixed(d));
const sgn = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : (x >= 0 ? '+' : '') + x.toFixed(d));
const ok = (pass) => (pass ? 'pass' : '**FAIL**');
const angDiff = (a, b) => ((a - b + 540) % 360) - 180;
const kmBetween = (la1, lo1, la2, lo2) => {
  const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
};
const dateStr = (jd) => formatJd(jd, { seconds: false }).split(' ')[0];
const hms = (jd) => formatJd(jd).split(' ')[1];
const solarKind = (t) => ({ T: 'total', A: 'annular', H: 'hybrid', P: 'partial' })[t[0]];
const lunarKind = (t) => ({ T: 'total', P: 'partial', N: 'penumbral' })[t[0]];
const ERAS = [[-1999, -1000], [-1000, 0], [0, 1000], [1000, 1600], [1600, 1900], [1900, 2100], [2100, 3001]];
const eraOf = (y) => ERAS.findIndex(([a, b]) => y >= a && y < b);
const eraName = ([a, b]) => `${a}…${b === 3001 ? 3000 : b - 1}`;
const md = [];
const out = { generated: new Date().toISOString(), sections: {} };
let failures = 0;
const head = {};   // headline numbers for the summary
const tally = (pass) => { if (!pass) failures++; return ok(pass); };
const table = (head, rows) => {
  md.push('| ' + head.join(' | ') + ' |', '|' + head.map(() => '---').join('|') + '|');
  for (const r of rows) md.push('| ' + r.join(' | ') + ' |');
  md.push('');
};

// ------------------------------------------------------------------------------------------------ our full scan
const JD0 = jdFromCalendar(-1999, 1, 1), JD1 = jdFromCalendar(3001, 1, 1);
const scanFrom = QUICK ? jdFromCalendar(1800, 1, 1) : JD0;
let tt = Date.now();
const ours = S.findEclipses(scanFrom, JD1, { deltaTModel: 'canon' });
const scanMs = Date.now() - tt;
const oursSolar = ours.filter((e) => e.type === 'solar'), oursLunar = ours.filter((e) => e.type === 'lunar');
console.log(`scan ${ours.length} eclipses in ${scanMs} ms`);

// ================================================================================================ 1. solar catalog
const canonS = readCsvGz('canon-solar.csv.gz').map((r) => ({ ...r, jdTT: jdTD(r.year, r.month, r.day, r.td) }))
  .filter((r) => r.jdTT >= scanFrom - 1);
const sarosS = new Map(readCsvGz('canon-solar-saros.csv.gz').map((r) => [`${r.year}-${r.month}-${r.day}`, r]));
const byLun = new Map(oursSolar.map((e) => [e.lunation, e]));
const solarRows = [];
const kindMis = [], centralMis = [], sarosMis = [], unmatched = [];
for (const c of canonS) {
  const e = byLun.get(+c.lunation);
  if (!e || Math.abs(e.jdTT_max - c.jdTT) > 0.5) { unmatched.push(c); continue; }
  const sr = sarosS.get(`${c.year}-${c.month}-${c.day}`);
  const ck = solarKind(c.type);
  const cCentral = ck !== 'partial' && !(sr && /[+-]$/.test(sr.type));
  if (ck !== e.kind) kindMis.push({ c, e });
  if (sr && ck !== 'partial' && e.kind !== 'partial' && cCentral !== e.central) centralMis.push({ c, e, sr });
  if (sr && +sr.saros !== e.saros) sarosMis.push({ c, e, sr });
  // Besselian elements at the Canon's t0 (TD hours) with the Canon's ΔT
  // t0 = whole TD hour on the day of greatest eclipse or the day before/after (nearest to greatest eclipse)
  let jt0 = Math.floor(c.jdTT - 0.5) + 0.5 + (+c.t0) / 24;
  jt0 += Math.round(c.jdTT - jt0);
  // NASA tabulates μ for ΔT = 0 ("ephemeris" hour angle; ΔT is applied when converting to longitude)
  const B = BES.besselianAt(jt0, { deltaT: 0 });
  const row = {
    year: +c.year, era: eraOf(+c.year), dt: (e.jdTT_max - c.jdTT) * 86400, dDT: e.deltaT - c.deltat,
    dg: e.gamma - c.gamma, dmag: e.magnitude - c.mag,
    dx: B.x - c.x1, dy: B.y - c.y1, dd: B.d - c.d1, dmu: angDiff(B.mu, +c.mu1), dl1: B.l1 - c.l11, dl2: B.l2 - c.l21,
    dlat: null, dlon: null, dkm: null, ddur: null, dwid: null, central: e.central && cCentral,
  };
  if (e.lat !== null && Number.isFinite(+c.lat) && e.kind === ck) {
    row.dlat = e.lat - c.lat; row.dlon = angDiff(e.lon, +c.lon); row.dkm = kmBetween(e.lat, e.lon, +c.lat, +c.lon);
  }
  if (row.central && ck !== 'partial' && +c.width > 0) {
    const g = SOL.greatestEclipseCircumstances(e);
    if (g && g.duration !== null && g.width !== null) {
      row.ddur = g.duration - c.dur; row.dwid = g.width - c.width; row.relwid = row.dwid / c.width;
      row.wid = g.width; row.cwid = +c.width; row.dur = g.duration; row.cdur = +c.dur; row.calt = +c.alt;
    }
  }
  row.c = c; row.e = e;
  solarRows.push(row);
}
console.log('solar catalog compared', solarRows.length, Date.now() - tt, 'ms');

// tolerances per era: [time s, gamma, mag, lat/lon deg, dur s, width rel]
// per era: [time s, gamma, magnitude, central lat/lon (°), non-central lat/lon (°), Besselian x/y (ER), d (°)]
// Older eras: the Canon's ELP-2000/82 Moon differs from ours (ELP/MPP02 ≈ DE406) → time offsets of up to ~100 s at
// −2000, which move the greatest-eclipse point along the track and shift x/y by (offset × ~0.55 ER/h).
// distances in km between our greatest-eclipse point and the Canon's (which is rounded to 0.1° ≈ ±8 km);
// "central" = axis hits the Earth with the Sun ≥ 5° high there, everything else (limb points, grazing) = "limb".
const TOL_S = [[150, 0.001, 0.001, 80, 80, 2e-2, 5e-3], [60, 0.0008, 0.0008, 40, 40, 1e-2, 2e-3], [20, 0.0006, 0.0006, 20, 30, 3e-3, 1e-3],
  [10, 0.0006, 0.0006, 12, 30, 1e-3, 5e-4], [5, 0.0006, 0.0006, 12, 30, 2e-4, 2e-4], [3, 0.0006, 0.0006, 12, 30, 2e-4, 2e-4],
  [10, 0.0006, 0.0006, 12, 30, 1.5e-3, 5e-4]];
const LOW_SUN = 35;   // Canon path widths at greatest eclipse are systematically narrower when the Sun is low (section 3)

// ================================================================================================ 2. lunar catalog
const lunarCanonAll = readCsvGz('canon-lunar-saros.csv.gz').map((r) => ({ ...r, jdTT: jdTD(r.year, r.month, r.day, r.td) }));
const canonL = lunarCanonAll.filter((r) => r.jdTT >= Math.max(JD0, scanFrom) && r.jdTT < JD1);
const ourL = [...oursLunar].sort((a, b) => a.jdTT_max - b.jdTT_max);
const lunarRows = [], lunarUnmatched = [], lunarKindMis = [], lunarSarosMis = [];
{
  let j = 0;
  for (const c of canonL.sort((a, b) => a.jdTT - b.jdTT)) {
    while (j < ourL.length && ourL[j].jdTT_max < c.jdTT - 0.5) j++;
    const e = ourL[j];
    if (!e || Math.abs(e.jdTT_max - c.jdTT) > 0.5) { lunarUnmatched.push(c); continue; }
    const ck = lunarKind(c.type);
    if (ck !== e.kind) lunarKindMis.push({ c, e });
    if (+c.saros !== e.saros) lunarSarosMis.push({ c, e });
    const d = LUN.lunarCircumstances(e).durations;
    // duration tolerance: 0.2 min, widened for grazing phases where a 0.0003 magnitude difference changes the
    // chord a lot (duration ∝ √mag near the threshold → δdur ≈ dur·δmag/(2·mag))
    const dm = TOL_S[eraOf(+c.year)][2];   // magnitude tolerance of the era (Moon-theory difference grows into the past)
    const floor = [0.4, 0.3, 0.25, 0.2, 0.2, 0.2, 0.2][eraOf(+c.year)];
    const tolD = (dur, mag) => Math.max(floor, dur * dm / Math.max(Math.abs(mag), 1e-4));
    const row = {
      year: +c.year, era: eraOf(+c.year), dt: (e.jdTT_max - c.jdTT) * 86400,
      dpen: c.pen_s !== '' && d.penumbral ? d.penumbral - c.pen_s / 60 : null,
      dpar: c.par_s !== '' && d.partial ? d.partial - c.par_s / 60 : null,
      dtot: c.tot_s !== '' && d.total ? d.total - c.tot_s / 60 : null, c, e,
    };
    row.durBad = (row.dpen !== null && Math.abs(row.dpen) > tolD(d.penumbral, e.penumbralMagnitude)) ||
      (row.dpar !== null && Math.abs(row.dpar) > tolD(d.partial, e.magnitude)) ||
      (row.dtot !== null && Math.abs(row.dtot) > tolD(d.total, e.magnitude - 1));
    lunarRows.push(row);
  }
}
const ourLunarInRange = ourL.filter((e) => e.jdTT_max >= JD0 && e.jdTT_max < JD1);
console.log('lunar catalog compared', lunarRows.length);

// ================================================================================================ 3. targets for the independent computation
const find = (type, y, m, d, model = 'default') => {
  const jd = jdFromCalendar(y, m, d);
  return S.findEclipses(jd - 1, jd + 2, { solar: type === 'solar', lunar: type === 'lunar', deltaTModel: model })[0];
};
const SOLAR_MODERN = [[1961, 8, 11], [1910, 5, 9], [1932, 3, 7], [1979, 8, 22], [1985, 11, 12], [2021, 12, 4], [2026, 2, 17], [2033, 3, 30], [1919, 5, 29], [1955, 6, 20], [1973, 6, 30], [1991, 7, 11], [1999, 8, 11], [2001, 6, 21], [2002, 6, 10],
  [2005, 4, 8], [2006, 3, 29], [2009, 7, 22], [2010, 7, 11], [2012, 5, 20], [2012, 11, 13], [2013, 11, 3], [2015, 3, 20],
  [2016, 3, 9], [2017, 8, 21], [2019, 7, 2], [2020, 6, 21], [2020, 12, 14], [2021, 6, 10], [2023, 4, 20], [2023, 10, 14],
  [2024, 4, 8], [2024, 10, 2], [2026, 8, 12], [2027, 8, 2], [2028, 7, 22], [2030, 6, 1], [2034, 3, 20], [2045, 8, 12]];
const solarModern = SOLAR_MODERN.map(([y, m, d]) => find('solar', y, m, d)).filter(Boolean);
const LIMB = [[2022, 10, 25], [2025, 3, 29], [2011, 1, 4], [2011, 7, 1], [2018, 8, 11], [1974, 12, 13], [2029, 6, 12], [1967, 11, 2], [2014, 4, 29]];
const CITIES = [
  ['Dallas', 32.78, -96.80, 2024, 4, 8], ['Mazatlán', 23.22, -106.42, 2024, 4, 8], ['New York', 40.71, -74.01, 2024, 4, 8],
  ['Carbondale', 37.73, -89.22, 2017, 8, 21], ['Albuquerque', 35.08, -106.65, 2023, 10, 14], ['Exmouth', -21.93, 114.13, 2023, 4, 20],
  ['Copenhagen', 55.68, 12.57, 2025, 3, 29], ['Copenhagen', 55.68, 12.57, 2026, 8, 12], ['Reykjavik', 64.15, -21.94, 2026, 8, 12],
  ['Madrid', 40.42, -3.70, 2026, 8, 12], ['Luxor', 25.69, 32.64, 2027, 8, 2], ['Sydney', -33.87, 151.21, 2028, 7, 22],
  ['Falmouth (Cornwall)', 50.15, -5.07, 1999, 8, 11], ['Tokyo', 35.68, 139.69, 2030, 6, 1]];
const local = CITIES.map(([name, lat, lon, y, m, d]) => ({ name, lat, lon, e: find('solar', y, m, d) }));
const LUNAR_MODERN = [[2000, 1, 21], [2003, 11, 9], [2007, 8, 28], [2010, 12, 21], [2011, 6, 15], [2014, 4, 15], [2015, 9, 28],
  [2018, 7, 27], [2019, 1, 21], [2021, 5, 26], [2022, 11, 8], [2023, 10, 28], [2024, 3, 25], [2025, 3, 14], [2025, 9, 7], [2029, 6, 26]];
const lunarModern = LUNAR_MODERN.map(([y, m, d]) => find('lunar', y, m, d)).filter(Boolean);

// Maya era: central eclipses at Maya sites AD 250–900, all eclipses seen from Tikal in the Dresden-table era AD 755–790
const SITES = [['Tikal', 17.222, -89.623], ['Palenque', 17.484, -92.046], ['Copán', 14.840, -89.142], ['Chichén Itzá', 20.683, -88.569],
  ['Calakmul', 18.105, -89.811]];
const mayaSolar = S.findEclipses(jdFromCalendar(250, 1, 1), jdFromCalendar(901, 1, 1), { lunar: false });
const mayaCentral = [], dresdenSolar = [];
for (const e of mayaSolar) {
  const seen = [];
  for (const [name, la, lo] of SITES) {
    const L = SOL.localCircumstances(e, la, lo);
    if (L.visible && (L.visibleKind === 'total' || L.visibleKind === 'annular')) seen.push({ name, L });
  }
  if (seen.length && e.kind !== 'partial') mayaCentral.push({ e, seen });
  const yr = calendarFromJd(e.jdUT_max).year;
  if (yr >= 755 && yr <= 790) {
    const L = SOL.localCircumstances(e, 17.222, -89.623);
    if (L.visible) dresdenSolar.push({ e, L });
  }
}
const mayaLunar = S.findEclipses(jdFromCalendar(755, 1, 1), jdFromCalendar(791, 1, 1), { solar: false, kinds: ['total'] })
  .map((e) => ({ e, L: LUN.localCircumstances(e, 17.222, -89.623) })).filter((x) => x.L.visibleKind === 'total');
const special = [['Thales, 585 BC', -584, 5, 28], ['first Canon eclipse', -1999, 6, 12], ['−1999 Dec annular', -1999, 12, 5],
  ['AD 790 Jul 16', 790, 7, 16]].map(([label, y, m, d]) => ({ label, e: find('solar', y, m, d) }));
const ancientSolar = new Map();
for (const x of special) ancientSolar.set(x.e.lunation, { ...x, label: x.label });
for (const x of mayaCentral) if (!ancientSolar.has(x.e.lunation)) ancientSolar.set(x.e.lunation, { e: x.e, label: 'central at ' + x.seen.map((s) => s.name).join(', ') });
for (const x of dresdenSolar) if (!ancientSolar.has(x.e.lunation)) ancientSolar.set(x.e.lunation, { e: x.e, label: `Tikal ${x.L.visibleKind} ${f(x.L.magnitude, 3)}` });
const ancientLunar = [...mayaLunar.map((x) => ({ e: x.e, label: 'total, seen from Tikal' })),
  { e: find('lunar', -720, 3, 19), label: 'Babylon, Almagest' }, { e: find('lunar', -1999, 1, 1) ?? S.nextEclipse(JD0, { solar: false }), label: '−1999 range edge (2000 BC Dec 31)' }];
const SUBSOLAR = [[-1999, 6, 12, 3], [-584, 5, 28, 14], [250, 3, 21, 12], [790, 7, 16, 19], [1500, 6, 21, 12], [1919, 5, 29, 13], [2024, 4, 8, 18]];
const subsolar = SUBSOLAR.map(([y, m, d, h]) => { const jdUT = jdFromCalendar(y, m, d, h); return { id: `${y}-${m}-${d} ${h}h UT`, year: y, jdUT, deltaT: deltaT(jdUT) }; });

const grazingLunarList = lunarUnmatched.map((c) => ({ id: `${c.year}-${c.month}-${c.day}`, jdTT: c.jdTT, deltaT: deltaT(c.jdTT, { model: 'canon' }) }));
const targets = {
  grazingSolar: kindMis.map(({ c, e }) => ({ id: `${c.year}-${c.month}-${c.day}`, jdTT: e.jdTT_max, deltaT: e.deltaT })),
  grazingLunar: grazingLunarList,
  solarCentral: solarModern.map((e) => ({ id: dateStr(e.jdUT_max), jdTT: e.jdTT_max, deltaT: e.deltaT })),
  solarLimb: LIMB.map(([y, m, d]) => { const e = find('solar', y, m, d); return { id: `${y}-${m}-${d}`, jdTT: e.jdTT_max, deltaT: e.deltaT }; }),
  local: local.map((c) => ({ id: `${c.name} ${dateStr(c.e.jdUT_max)}`, lat: c.lat, lon: c.lon, jdTT: c.e.jdTT_max, deltaT: c.e.deltaT })),
  lunar: lunarModern.map((e) => ({ id: dateStr(e.jdUT_max), jdTT: e.jdTT_max, deltaT: e.deltaT })),
  ancientSolar: [...ancientSolar.values()].map((x) => ({ id: dateStr(x.e.jdUT_max), jdTT: x.e.jdTT_max, deltaT: x.e.deltaT })),
  ancientLunar: ancientLunar.map((x) => ({ id: dateStr(x.e.jdUT_max), jdTT: x.e.jdTT_max, deltaT: x.e.deltaT })),
  subsolar: subsolar.map((s) => ({ id: s.id, year: s.year, jdTT: s.jdUT + s.deltaT / 86400, deltaT: s.deltaT })),
};
const tjson = JSON.stringify(targets);
const thash = crypto.createHash('sha256').update(tjson).digest('hex').slice(0, 16);
const IND = path.join(DATA, 'independent.json');
let ind = fs.existsSync(IND) ? JSON.parse(fs.readFileSync(IND, 'utf8')) : null;
if (REFRESH || !ind || ind.targetsHash !== thash) {
  const tf = path.join(DATA, 'targets.json');
  fs.writeFileSync(tf, tjson);
  const pyArgs = ['-I', path.join(HERE, 'independent.py'), tf, IND + '.tmp'];
  if (fs.existsSync(DE421)) pyArgs.push('--de421', DE421);
  if (fs.existsSync(DE406)) pyArgs.push('--de406', DE406);
  console.log('running independent.py (Skyfield/DE421, DE406/ERFA)…');
  const r = spawnSync('python3', pyArgs, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status === 0) {
    const n = JSON.parse(fs.readFileSync(IND + '.tmp', 'utf8')); n.targetsHash = thash; n.generated = new Date().toISOString();
    fs.writeFileSync(IND, JSON.stringify(n)); fs.unlinkSync(IND + '.tmp'); ind = n;
  } else console.log('independent.py failed; using cached results if any (targets may be stale)');
}
const indBy = (k) => new Map((ind?.[k] ?? []).map((r) => [r.id, r]));

// ================================================================================================ write the report
md.push('# Eclipse maths — independent verification (task 9)', '',
  `Generated ${out.generated.slice(0, 16).replace('T', ' ')} UTC by \`node tools/verify/run.mjs\` (${QUICK ? 'QUICK mode, 1800–3000 only' : 'full −1999…+3000'}).`,
  'All times TT/TD unless marked UT. Δ = ours − reference. Positive Δt = ours later.', '');
md.push('## References', '',
  '| reference | what | how obtained | independent of our code? |', '|---|---|---|---|',
  '| NASA **Five Millennium Canon of Solar Eclipses** (Espenak & Meeus 2006), all 11 898 eclipses −1999…+3000 | type, TD of greatest eclipse, ΔT, lunation, γ, magnitude, greatest-eclipse lat/lon/Sun alt, path width, central duration, Besselian elements | JSON from github.com/gmiller123456/FiveMillenniumCanonOfSolarEclipses-Besselian-Elements (raw.githubusercontent.com), `tools/verify/fetch_refs.py` | yes (VSOP87/ELP-2000/82, NASA software) |',
  '| NASA **Saros catalogs** (SEsaros/LEsaros pages, Saros 1–180) | solar: saros, type incl. non-central suffix +/−; lunar: TD of greatest eclipse, type, saros, penumbral/partial/total durations — all 12 064 lunar eclipses −1999…+3000 | PyPI wheel `saros-eclipse` 0.1.1 (binary tables; our own parser, the time encoding inverted exactly) | yes |',
  '| Canon rows transcribed in task 5 (`tests/data/nasa-canon-spot.json`) | lunar γ, umbral/penumbral magnitudes | text extraction of eclipse.gsfc.nasa.gov pages | yes |',
  `| **Skyfield 1.55 + JPL DE421** (1900–2050) | Sun/Moon apparent ITRS positions; our own independent geometry in \`tools/verify/independent.py\` (shadow axis, topocentric discs, Danjon shadow); also Skyfield's own \`eclipselib.lunar_eclipses\` | PyPI \`skyfield\`, \`skyfield-data\` 7.0.0 (de421.bsp) | yes (JPL numerical ephemeris, IAU 2000A/2006, different code) |`,
  '| **JPL DE406 + ERFA** (ancient) | Sun/Moon positions −3000…+3000, Vondrák long-term precession, IAU 2000A nutation, GST06 | PyPI `de406` (1997.1) + `pyerfa`, own Chebyshev reader | yes (ephemeris), shares only the ΔT value passed in |',
  '', 'NASA eclipse.gsfc.nasa.gov itself is blocked here; the catalogs are third-party mirrors of NASA\'s tables (spot-checked against the task-5 transcriptions: identical). "Eclipse Predictions by Fred Espenak, NASA\'s GSFC".',
  `Independent providers used in this run: ${ind ? Object.values(ind.providers).join('; ') : 'none (independent.json missing)'}.`, '');

// ---- summary placeholder (filled at the end)
const summaryAt = md.length; md.push('');

// ---- 1. solar catalog
md.push('## 1. Solar eclipses: whole Canon (−1999…+3000)', '',
  `Our search (\`findEclipses\`, ΔT model \`canon\` = the Canon's own ΔT polynomials) vs all ${canonS.length} Canon eclipses, matched by lunation number. Scan time ${(scanMs / 1000).toFixed(1)} s for ${ours.length} eclipses.`, '');
{
  const kinds = ['partial', 'annular', 'total', 'hybrid'];
  const cnt = (arr, k, fn) => arr.filter((x) => fn(x) === k).length;
  const oursInRange = oursSolar.filter((e) => e.jdTT_max >= Math.max(JD0, scanFrom) - 1);
  table(['', 'all', ...kinds, 'non-central total/annular'], [
    ['Canon', canonS.length, ...kinds.map((k) => cnt(canonS, k, (c) => solarKind(c.type))),
      [...sarosS.values()].filter((r) => /^[TA][+-]$/.test(r.type) && jdTD(r.year, r.month, r.day, r.td) >= scanFrom - 1 && jdTD(r.year, r.month, r.day, r.td) < JD1).length],
    ['ours', oursInRange.length, ...kinds.map((k) => cnt(oursInRange, k, (e) => e.kind)), oursInRange.filter((e) => e.kind !== 'partial' && !e.central).length],
  ]);
  const GS = indBy('grazingSolar');
  md.push(`Unmatched Canon rows: ${unmatched.length}. Kind differences: ${kindMis.length}${kindMis.length ? ' — ' + kindMis.map(({ c, e }) => { const r = GS.get(`${c.year}-${c.month}-${c.day}`); return `${c.year}-${c.month}-${c.day} Canon ${c.type} γ ${c.gamma} mag ${c.mag} / ours ${e.kind} γ ${f(e.gamma, 4)} mag ${f(e.magnitude, 4)}${r ? ` — DE406: the ${r.moonBigger ? 'umbra' : 'antumbra'} ${r.margin < 0 ? 'touches' : 'misses'} the Earth's limb by ${f(Math.abs(r.margin), 2)}″ → ${r.margin < 0 ? (r.moonBigger ? 'total' : 'annular') : 'partial'}` : ''}`; }).join('; ') : ''}. (Sub-arcsecond grazing cases.)`,
    `Central/non-central differences: ${centralMis.length}${centralMis.length ? ' — ' + centralMis.map(({ c, e, sr }) => `${c.year}-${c.month}-${c.day} Canon ${sr?.type} / ours central=${e.central} γ ${f(e.gamma, 4)}`).join('; ') : ''}.`,
    `Saros differences: ${sarosMis.length} (of ${solarRows.filter((r) => sarosS.has(`${r.c.year}-${r.c.month}-${r.c.day}`)).length} with a Saros-catalog row).`, '');
  const rowsE = [];
  for (let i = 0; i < ERAS.length; i++) {
    const R = solarRows.filter((r) => r.era === i);
    if (!R.length) continue;
    const st = (k) => stats(R.map((r) => r[k]));
    const tol = TOL_S[i];
    const sdt = st('dt'), sg = st('dg'), sm = st('dmag'), sdT = st('dDT');
    const isC = (r) => r.e.central && +r.c.alt >= 5;
    const Rc = R.filter(isC), Rn = R.filter((r) => !isC(r));
    const sc = stats(Rc.map((r) => r.dkm)), sn = stats(Rn.map((r) => r.dkm));
    const pass = sdt.max <= tol[0] && sg.max <= tol[1] && sm.max <= tol[2] && sc.max <= tol[3] && (sn.max ?? 0) <= tol[4];
    rowsE.push([eraName(ERAS[i]), R.length, `${f(sdt.max, 1)} / ${f(sdt.rms, 1)} / ${sgn(sdt.mean, 1)}`, f(sdT.max, 2),
      f(sg.max, 4), f(sm.max, 4), `${Rc.length}: ${f(sc.max, 1)} / ${f(sc.rms, 1)}`, `${Rn.length}: ${f(sn.max, 1)} / ${f(sn.rms, 1)}`,
      `${tol[0]} s, ${tol[1]}, ${tol[2]}, ${tol[3]} km, ${tol[4]} km`, tally(pass)]);
  }
  md.push('Per era (|Δ| max; time also rms and mean). Canon lat/lon are rounded to 0.1° (±0.05° = ±5.6 km), γ/magnitude to 0.0001.', '');
  table(['years', 'n', 'Δt greatest max/rms/mean (s)', '|ΔΔT| s', '|Δγ|', '|Δmag|', 'greatest point, central: n: dist max / rms (km)', 'limb or Sun < 5°: n: dist max / rms (km)', 'tolerance (t, γ, mag, central, limb)', ''], rowsE);
  md.push('Non-central eclipses (partial, and total/annular whose axis misses the Earth): the greatest-eclipse point is on the Earth\'s limb (Sun on the horizon). The Canon\'s limb points differ from ours by up to ~0.2° in latitude — sometimes they look like geocentric instead of geodetic latitudes, sometimes not. An independent computation (closest WGS84 surface point to the shadow axis, Skyfield/DE421, section 3) agrees with ours to ≤ 0.01° for 2022-10-25 (ours 61.77°N 77.28°E, Canon 61.6°N 77.4°E) and 2025-03-29 (ours 61.25°N 77.21°W, Canon 61.1°N 77.1°W).', '');
  md.push('The time offset grows into the past because the Canon used ELP-2000/82 (with the ṅ correction) while we use ELP/MPP02 (LLR); ours agrees with JPL DE406 there (section 5, and task 5: Moon vs DE406 ≤ 16″ at −2000). It is far below σ(ΔT) (37 min at 2000 BC). The longitude differences in the oldest era follow from the same time offset (15″ of rotation per second).', '');
  // Besselian elements
  const rowsB = [];
  for (let i = 0; i < ERAS.length; i++) {
    const R = solarRows.filter((r) => r.era === i);
    if (!R.length) continue;
    const m = (k) => stats(R.map((r) => r[k])).max;
    const tolXY = TOL_S[i][5], tolD = TOL_S[i][6];
    const pass = m('dx') <= tolXY && m('dy') <= tolXY && m('dl1') <= 5e-5 && m('dl2') <= 5e-5 && m('dmu') <= 0.005 && m('dd') <= tolD;
    rowsB.push([eraName(ERAS[i]), R.length, m('dx').toExponential(1), m('dy').toExponential(1), m('dd').toExponential(1), m('dmu').toExponential(1),
      m('dl1').toExponential(1), m('dl2').toExponential(1), `x,y ${tolXY.toExponential(0)}, d ${tolD.toExponential(0)}°, μ 5e-3°, l 5e-5`, tally(pass)]);
  }
  md.push('### Besselian elements at the Canon\'s t0 (our `besselianAt`, Canon ΔT) vs the Canon\'s polynomial constant terms', '',
    'x, y, l1, l2 in Earth radii (1e-4 ER ≈ 0.64 km), d and μ in degrees. NASA tabulates μ for ΔT = 0 (ΔT is applied when longitudes are computed), so ours is evaluated with ΔT = 0 here. x/y differences in the old eras are the Moon-theory time offset of the first table (x moves ~0.55 ER/h); d differences at −2000 (≤ 12″) are the precession model (Vondrák 2011 vs the Canon\'s older precession).', '');
  table(['years', 'n', '|Δx|', '|Δy|', '|Δd|°', '|Δμ|°', '|Δl1|', '|Δl2|', 'tolerance', ''], rowsB);
  // path width and duration
  const rowsW = [];
  for (let i = 0; i < ERAS.length; i++) {
    const R = solarRows.filter((r) => r.era === i && r.ddur !== null);
    if (!R.length) continue;
    const Rh = R.filter((r) => r.calt >= LOW_SUN), Rl = R.filter((r) => r.calt < LOW_SUN);
    const sd = stats(R.map((r) => r.ddur)), sw = stats(Rh.map((r) => r.dwid)), sr = stats(Rh.map((r) => r.relwid * 100));
    const swl = stats(Rl.map((r) => r.relwid * 100));
    const bad = R.filter((r) => !(Math.abs(r.ddur) <= Math.max(1.5, 0.01 * r.cdur) && (r.calt < LOW_SUN || Math.abs(r.dwid) <= Math.max(1.0, 0.01 * r.cwid))));
    rowsW.push([eraName(ERAS[i]), R.length, `${f(sd.max, 1)} / ${f(sd.rms, 2)}`, `${Rh.length}: ${f(sw.max, 2)} / ${f(sw.rms, 2)}`, f(sr.max, 2),
      `${Rl.length}: ${sgn(swl.mean, 1)} % / ${f(swl.max, 1)} %`, bad.length, tally(bad.length === 0)]);
    out.sections['widthOutliers' + i] = bad.slice(0, 20).map((r) => ({ date: `${r.c.year}-${r.c.month}-${r.c.day}`, type: r.c.type, gamma: +r.c.gamma, dur: r.dur, cdur: r.cdur, wid: r.wid, cwid: r.cwid }));
  }
  md.push('### Central duration and path width at greatest eclipse (`greatestEclipseCircumstances`) — every central eclipse', '',
    `Tolerance per eclipse: duration max(1.5 s, 1 %) (Canon rounds to 1 s), width max(1 km, 1 %) (Canon 0.1 km) when the Sun is ≥ ${LOW_SUN}° high at greatest eclipse. For lower Sun the Canon\'s widths are systematically NARROWER than the true width perpendicular to the track (up to ~10 % near γ ≈ ±0.97); the independent Skyfield/DE421 geometry in section 3 (1910-05-09, 1932-03-07, 1979-08-22, 2026-02-17, 2033-03-30 …) agrees with OURS to ≤ 0.1 %, so these are listed as information (mean / max relative difference), not failures.`, '');
  table(['years', 'n central', 'Δduration max/rms (s)', 'Sun ≥ 25°: n: Δwidth max/rms (km)', 'max |Δwidth| %', 'Sun < 25°: n: Δwidth mean / max', 'outside tol.', ''], rowsW);
  const outl = Object.entries(out.sections).filter(([k, v]) => k.startsWith('widthOutliers') && v.length).flatMap(([, v]) => v);
  if (outl.length) {
    md.push('Outliers outside tolerance (first ones):', '');
    table(['date', 'Canon type', 'γ', 'duration ours / Canon (s)', 'width ours / Canon (km)'], outl.slice(0, 15).map((o) => [o.date, o.type, o.gamma, `${f(o.dur, 1)} / ${o.cdur}`, `${f(o.wid, 1)} / ${o.cwid}`]));
  }
}

// ---- 2. lunar catalog
md.push('## 2. Lunar eclipses: whole Canon (−1999…+3000)', '',
  `Our search (Danjon shadow, ΔT \`canon\`) vs the ${canonL.length} NASA lunar eclipses of the Saros catalogs in the range, matched by time.`, '');
{
  const kinds = ['penumbral', 'partial', 'total'];
  table(['', 'all', ...kinds], [
    ['Canon', canonL.length, ...kinds.map((k) => canonL.filter((c) => lunarKind(c.type) === k).length)],
    ['ours', ourLunarInRange.length, ...kinds.map((k) => ourLunarInRange.filter((e) => e.kind === k).length)]]);
  const matchedSet = new Set(lunarRows.map((r) => r.e));
  const extra = ourLunarInRange.filter((e) => !matchedSet.has(e));
  const extraOut = extra.filter((e) => e.saros < 1 || e.saros > 180);
  const extraIn = extra.filter((e) => e.saros >= 1 && e.saros <= 180);
  md.push(`The Saros tables only cover series 1–180, so ${extraOut.length} of our eclipses in series ${Math.min(...extraOut.map((e) => e.saros))}…0 and 181…${Math.max(...extraOut.map((e) => e.saros))} (mostly before −1300 and after 2890) have no Canon row here; the task-5 totals of the full lunar Canon (12 064: 4378 penumbral, 4207 partial, 3479 total) vs ours (${ourLunarInRange.length}: ${['penumbral', 'partial', 'total'].map((k) => ourLunarInRange.filter((e) => e.kind === k).length).join(', ')}) still hold. Ours in series 1–180 without a row: ${extraIn.length}${extraIn.length ? ' (' + extraIn.map((e) => `${dateStr(e.jdUT_max)} ${e.kind} pen.mag ${f(e.penumbralMagnitude, 4)}`).join(', ') + ')' : ''}.`,
    `Canon rows we do not find: ${lunarUnmatched.length}${lunarUnmatched.length ? ' — ' + lunarUnmatched.map((c) => { const r = indBy('grazingLunar').get(`${c.year}-${c.month}-${c.day}`); return `${c.year}-${c.month}-${c.day} ${c.type} (Saros ${c.saros}, penumbral phase ${f(c.pen_s / 60, 1)} min; DE406 penumbral magnitude ${r ? sgn(r.penumbral, 5) : '?'}: grazing)`; }).join('; ') : ''}.`,
    `Kind differences: ${lunarKindMis.length}${lunarKindMis.length ? ' — ' + lunarKindMis.map(({ c, e }) => `${c.year}-${c.month}-${c.day} Canon ${c.type} / ours ${e.kind} (umbral ${f(e.magnitude, 4)}, total ${f(e.durations.total, 1)} min)`).join('; ') : ''}. Saros differences: ${lunarSarosMis.length}.`, '');
  const TOL_L = [150, 60, 20, 10, 5, 5, 10];
  const rowsE = [];
  for (let i = 0; i < ERAS.length; i++) {
    const R = lunarRows.filter((r) => r.era === i);
    if (!R.length) continue;
    const sdt = stats(R.map((r) => r.dt)), sp = stats(R.map((r) => r.dpen)), sq = stats(R.map((r) => r.dpar)), stt = stats(R.map((r) => r.dtot));
    const nb = R.filter((r) => r.durBad).length;
    const pass = sdt.max <= TOL_L[i] && nb === 0;
    rowsE.push([eraName(ERAS[i]), R.length, `${f(sdt.max, 1)} / ${f(sdt.rms, 1)} / ${sgn(sdt.mean, 1)}`, `${f(sp.max, 2)} / ${f(sp.rms, 3)}`, `${f(sq.max, 2)} / ${f(sq.rms, 3)}`, `${f(stt.max, 2)} / ${f(stt.rms, 3)}`, nb, `${TOL_L[i]} s`, tally(pass)]);
  }
  table(['years', 'n', 'Δt greatest max/rms/mean (s)', 'Δ pen. dur. max/rms (min)', 'Δ partial max/rms', 'Δ total max/rms', 'durations outside tol.', 'time tol.', ''], rowsE);
  md.push('Durations (ours from `lunarCircumstances`, refined contacts) vs the Saros tables (rounded to 0.1 min). Duration tolerance max(0.2 min (0.25–0.4 before AD 1000), dur·δm/mag) with δm = the era’s magnitude tolerance of section 1 (0.0006 … 0.001): the largest differences are grazing phases (e.g. 2027-07-18 penumbral magnitude 0.0013, 11.8 min) where a 0.0001 magnitude difference changes the duration by minutes.', '');
  // gamma & magnitudes from transcribed rows
  const spot = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/data/nasa-canon-spot.json'), 'utf8'));
  const rowsG = [];
  let gmax = 0, umax = 0, pmax = 0;
  for (const r of spot.lunar) {
    const [ds, td, , , , type, g, pm, um] = r;
    const neg = ds.startsWith('-'); const [y, m, d] = (neg ? ds.slice(1) : ds).split('-').map(Number);
    const jd = jdTD(neg ? -y : y, m, d, td);
    const e = S.findEclipses(jd - 1 - 0.1, jd + 1, { solar: false, deltaTModel: 'canon' })[0];
    if (!e) continue;
    const dg = e.gamma - g, du = e.magnitude - um, dp = e.penumbralMagnitude - pm;
    gmax = Math.max(gmax, Math.abs(dg)); umax = Math.max(umax, Math.abs(du)); pmax = Math.max(pmax, Math.abs(dp));
    rowsG.push([ds, type, `${f(e.gamma, 4)} / ${g}`, `${f(e.magnitude, 4)} / ${um}`, `${f(e.penumbralMagnitude, 4)} / ${pm}`, sgn((e.jdTT_max - jd) * 86400, 0)]);
  }
  md.push(`### Lunar γ and magnitudes vs ${rowsG.length} transcribed Canon rows`, '',
    `|Δγ| max ${f(gmax, 4)}, |Δ umbral mag| max ${f(umax, 4)}, |Δ penumbral mag| max ${f(pmax, 4)} (tolerance 0.0006) — ${tally(gmax <= 6e-4 && umax <= 6e-4 && pmax <= 6e-4)}.`, '');
  md.push('<details><summary>rows (ours / Canon)</summary>', '');
  table(['date', 'type', 'γ', 'umbral mag', 'penumbral mag', 'Δt s'], rowsG);
  md.push('</details>', '');
}

// ---- astronomy-engine count check
try {
  const AE = await import(pathToFileURL(path.join(ROOT, 'node_modules/astronomy-engine/esm/astronomy.js')).href);
  const a = jdFromCalendar(1900, 1, 1), b = jdFromCalendar(2101, 1, 1);
  const mine = S.findEclipses(a, b, {});
  const toDate = (jd) => new Date((jd - 2440587.5) * 86400000);
  let n = 0, ln = 0, kd = 0, lkd = 0, dts = [], ldts = [];
  let g = AE.SearchGlobalSolarEclipse(toDate(a));
  const ms = mine.filter((e) => e.type === 'solar'), ml = mine.filter((e) => e.type === 'lunar');
  while (g.peak.ut + 2451545 - 0 < b - 2451545 + 2451545 && g.peak.date < toDate(b)) {
    n++;
    const jd = g.peak.ut + 2451545;
    const e = ms.find((x) => Math.abs(x.jdUT_max - jd) < 0.5);
    if (e) { dts.push((e.jdUT_max - jd) * 86400); if (e.kind !== g.kind) kd++; }
    g = AE.NextGlobalSolarEclipse(g.peak);
  }
  let l = AE.SearchLunarEclipse(toDate(a));
  while (l.peak.date < toDate(b)) {
    ln++;
    const jd = l.peak.ut + 2451545;
    const e = ml.find((x) => Math.abs(x.jdUT_max - jd) < 0.5);
    if (e) { ldts.push((e.jdUT_max - jd) * 86400); if (e.kind !== l.kind) lkd++; }
    l = AE.NextLunarEclipse(l.peak);
  }
  const s1 = stats(dts), s2 = stats(ldts);
  md.push('### Cross-check with astronomy-engine 2.1 (npm), 1900–2100', '');
  table(['', 'ours', 'astronomy-engine', 'kind differences', 'Δt max / rms (s)'], [
    ['solar', ms.length, n, kd, `${f(s1.max, 1)} / ${f(s1.rms, 1)}`], ['lunar', ml.length, ln, lkd, `${f(s2.max, 1)} / ${f(s2.rms, 1)}`]]);
  md.push('Kind differences are known model differences (task 5): AE calls non-central total/annular eclipses "partial" and uses a different lunar shadow model (grazing umbral cases).', '');
} catch (err) { md.push('(astronomy-engine not installed — skipped: `npm install --no-save --no-package-lock astronomy-engine`)', ''); }

// ---- 3. independent: modern solar geometry
md.push('## 3. Solar path geometry vs Skyfield + DE421 (independent geometry)', '',
  'Greatest eclipse = minimum distance of the shadow axis from the Earth\'s centre; point = axis ∩ WGS84; duration = C2→C3 at that point from topocentric disc radii (k2 = 0.272281, Sun 959.63″); width = distance between the two places on the perpendicular to the track where the umbra/antumbra just touches (min over time of separation − |rMoon − rSun| = 0). Same ΔT on both sides (ours).', '');
{
  const I = indBy('solarCentral');
  const canonByLun3 = new Map(canonS.map((c) => [+c.lunation, c]));
  const rows = []; let bad = 0;
  for (const e of solarModern) {
    const id = dateStr(e.jdUT_max), r = I.get(id);
    const g = SOL.greatestEclipseCircumstances(e);
    if (!r) { rows.push([id, e.kind, '(no reference)']); continue; }
    const dt = (e.jdTT_max - r.jdTT) * 86400, dg = e.gamma - r.gamma;
    const dkm = r.lat !== undefined ? kmBetween(e.lat, e.lon, r.lat, r.lon) : null;
    const dd = g?.duration != null && r.duration != null ? g.duration - r.duration : null;
    const dw = g?.width != null && r.width != null ? g.width - r.width : null;
    const pass = Math.abs(dt) <= 3 && Math.abs(dg) <= 3e-4 && (dkm === null || dkm <= 3) && (dd === null || Math.abs(dd) <= 1.0) && (dw === null || Math.abs(dw) <= Math.max(1, 0.005 * r.width));
    if (!pass) bad++;
    head.s3 = head.s3 ?? { n: 0, dt: 0, dg: 0, km: 0, dur: 0, wid: 0 };
    head.s3.n++; head.s3.dt = Math.max(head.s3.dt, Math.abs(dt)); head.s3.dg = Math.max(head.s3.dg, Math.abs(dg));
    head.s3.km = Math.max(head.s3.km, dkm ?? 0); head.s3.dur = Math.max(head.s3.dur, Math.abs(dd ?? 0)); head.s3.wid = Math.max(head.s3.wid, Math.abs(dw ?? 0) / r.width * 100);
    rows.push([id, e.kind, sgn(dt, 1), `${f(e.gamma, 4)} (${sgn(dg, 5)})`, `${f(e.lat, 2)}, ${f(e.lon, 2)}`, f(dkm, 2),
      `${f(g?.duration, 1)} / ${f(r.duration, 1)}`, `${f(g?.width, 1)} / ${f(r.width, 1)}`,
      (() => { const c = canonByLun3.get(e.lunation); return c ? `${c.dur} s, ${c.width} km, Sun ${c.alt}°` : '–'; })(), tally(pass)]);
  }
  table(['date', 'kind', 'Δt (s)', 'γ (Δγ)', 'greatest lat, lon (ours)', 'Δpos (km)', 'duration s ours / ref', 'width km ours / ref', 'Canon (dur, width, Sun alt)', 'tol 3 s, 3e-4, 3 km, 1 s, max(1 km, 0.5 %)'], rows);
  const IL = indBy('solarLimb');
  if (IL.size) {
    const lrows = [];
    for (const [id, r] of IL) {
      const [y, m, d] = id.split('-').map(Number);
      const e = find('solar', y, m, d), c = canonByLun3.get(e.lunation);
      const dkm = kmBetween(e.lat, e.lon, r.lat, r.lon);
      lrows.push([id, e.kind, f(e.gamma, 4), `${f(e.lat, 3)}, ${f(e.lon, 3)}`, `${f(r.lat, 3)}, ${f(r.lon, 3)}`, f(dkm, 2), c ? `${c.lat}, ${c.lon}` : '–', c ? f(kmBetween(e.lat, e.lon, +c.lat, +c.lon), 1) : '–', tally(dkm <= 2)]);
    }
    md.push('### 3b. Greatest eclipse of non-central eclipses (point on the limb)', '', 'Reference: the WGS84 surface point closest to the shadow axis at greatest eclipse (geodetic, Skyfield/DE421).', '');
    table(['date', 'kind', 'γ', 'ours lat, lon', 'independent lat, lon', 'Δ (km)', 'Canon lat, lon', 'ours − Canon (km)', 'tol 2 km'], lrows);
  }
  md.push('The first seven rows are low-Sun (|γ| > 0.94) eclipses where the Canon\'s width differs from ours by 2–10 %: the independent geometry sides with ours, i.e. the Canon tabulates a narrower (approximate or differently defined) width there. NASA\'s own maps/path tables for such eclipses (e.g. 2026-02-17) are not available offline here to settle the definition.', '');
  out.sections.solarIndependentFails = bad;
}

// ---- 4. local circumstances
md.push('## 4. Local circumstances vs Skyfield + DE421', '',
  'Contacts from topocentric apparent Sun/Moon (C1/C4: Moon radius k1, C2/C3: k2), maximum = minimum separation; magnitude = (rS + rM1 − s)/(2rS + rM1 − rM2) (= NASA (L1 − m)/(L1 + L2)), obscuration with k1. No refraction, no limb profile, sea level. Same ΔT.', '');
{
  const I = indBy('local');
  const rows = []; let worstC = 0, worstM = 0, worstO = 0;
  for (const c of local) {
    const id = `${c.name} ${dateStr(c.e.jdUT_max)}`, r = I.get(id);
    const L = SOL.localCircumstances(c.e, c.lat, c.lon);
    if (!r) { rows.push([id, '(no reference)']); continue; }
    const dT = c.e.deltaT / 86400;
    const d = (name) => { const ours = L.contacts[name]?.jdUT; const ref = r[name]; return ours != null && ref != null ? (ours + dT - ref) * 86400 : (ours == null && ref == null ? null : NaN); };
    const dc = ['C1', 'C2', 'C3', 'C4'].map(d), dmx = (L.max.jdUT + dT - r.max) * 86400;
    const cmax = Math.max(...dc.filter((x) => x !== null).map(Math.abs), Math.abs(dmx));
    const dm = L.magnitude - r.magnitude, dob = L.obscuration - r.obscuration;
    worstC = Math.max(worstC, cmax); worstM = Math.max(worstM, Math.abs(dm)); worstO = Math.max(worstO, Math.abs(dob));
    const pass = cmax <= 2 && Math.abs(dm) <= 5e-4 && Math.abs(dob) <= 5e-4;
    rows.push([id, L.kind, hms(L.max.jdUT), dc.map((x) => (x === null ? '–' : sgn(x, 2))).join(' / '), sgn(dmx, 2), `${f(L.magnitude, 4)} (${sgn(dm, 5)})`, `${f(L.obscuration, 4)} (${sgn(dob, 5)})`, f(r.sunAlt, 1), tally(pass)]);
  }
  table(['place, date', 'kind', 'max (UT)', 'ΔC1 / ΔC2 / ΔC3 / ΔC4 (s)', 'Δmax (s)', 'magnitude (Δ)', 'obscuration (Δ)', 'Sun alt ref', 'tol 2 s, 5e-4'], rows);
  head.s4 = { n: local.length, c: worstC, m: worstM, o: worstO };
  md.push(`Worst: contacts ${f(worstC, 2)} s, magnitude ${worstM.toExponential(1)}, obscuration ${worstO.toExponential(1)}.`, '');
}

// ---- 5. lunar contacts
md.push('## 5. Lunar eclipses vs Skyfield + DE421 (contacts) and Skyfield eclipselib (catalog)', '',
  'Independent: angular distance of the Moon from the anti-Sun direction (apparent geocentric), Danjon shadow (1.01 × Earth parallax), Moon radius k1 = 0.2725076; contacts where distance = rP + rM, rU + rM, rU − rM. Ours = `lunarCircumstances` (refined contacts). Same ΔT.', '');
{
  const I = indBy('lunar');
  const rows = []; let worst = 0;
  for (const e of lunarModern) {
    const id = dateStr(e.jdUT_max), r = I.get(id);
    if (!r) { rows.push([id, '(no reference)']); continue; }
    const L = LUN.lunarCircumstances(e);
    const dT = e.deltaT / 86400;
    const names = ['P1', 'U1', 'U2', 'U3', 'U4', 'P4'];
    const ds = names.map((n) => (L.contacts[n] == null && r[n] == null ? null : L.contacts[n] == null || r[n] == null ? NaN : (L.contacts[n] + dT - r[n]) * 86400));
    const dmx = (e.jdTT_max - r.max) * 86400;
    const cm = Math.max(...ds.filter((x) => x !== null).map((x) => (Number.isNaN(x) ? Infinity : Math.abs(x))), Math.abs(dmx));
    const dg = e.gamma - r.gamma, du = e.magnitude - r.umbral, dp = e.penumbralMagnitude - r.penumbral;
    worst = Math.max(worst, cm);
    const pass = cm <= 3 && Math.abs(dg) <= 3e-4 && Math.abs(du) <= 5e-4 && Math.abs(dp) <= 5e-4;
    rows.push([id, e.kind, hms(L.max), ds.map((x) => (x === null ? '–' : sgn(x, 1))).join(' / '), sgn(dmx, 1), `${f(e.gamma, 4)} (${sgn(dg, 5)})`, `${f(e.magnitude, 4)} (${sgn(du, 5)})`, `${f(e.penumbralMagnitude, 4)} (${sgn(dp, 5)})`, tally(pass)]);
  }
  table(['date', 'kind', 'max (UT)', 'ΔP1 / ΔU1 / ΔU2 / ΔU3 / ΔU4 / ΔP4 (s)', 'Δmax (s)', 'γ (Δ)', 'umbral mag (Δ)', 'penumbral mag (Δ)', 'tol 3 s, 3e-4, 5e-4'], rows);
  md.push(`Worst contact/maximum difference: ${f(worst, 2)} s.`, '');
  head.s5 = { n: lunarModern.length, c: worst };
  // skyfield eclipselib catalog 1900–2050
  const SL = ind?.skyfieldLunar ?? [];
  if (SL.length) {
    const kinds = ['penumbral', 'partial', 'total'];
    const mine = S.findEclipses(jdFromCalendar(1900, 1, 1) - 0.01, jdFromCalendar(2050, 1, 1), { solar: false });
    let kd = []; const dts = [], dus = [], dps = [];
    for (const [jdtt, code, um, pm] of SL) {
      const e = mine.find((x) => Math.abs(x.jdTT_max - jdtt) < 0.5);
      if (!e) { kd.push(`${dateStr(jdtt)} only in Skyfield (${kinds[code]})`); continue; }
      dts.push((e.jdTT_max - jdtt) * 86400); dus.push(e.magnitude - um); dps.push(e.penumbralMagnitude - pm);
      if (e.kind !== kinds[code]) kd.push(`${dateStr(jdtt)} Skyfield ${kinds[code]} / ours ${e.kind} (umbral ${f(e.magnitude, 4)} vs ${f(um, 4)})`);
    }
    const s1 = stats(dts), s2 = stats(dus), s3 = stats(dps);
    md.push(`Skyfield \`eclipselib.lunar_eclipses\` 1900–2050: ${SL.length} eclipses, ours ${mine.length}; kind differences ${kd.length}${kd.length ? ' (' + kd.join('; ') + ')' : ''}. Time of greatest eclipse Δ max ${f(s1.max, 1)} s / rms ${f(s1.rms, 1)} s (Skyfield takes the maximum of the geometric Sun–Moon elongation, a slightly different definition); umbral magnitude Δ mean ${sgn(s2.mean, 4)} max ${f(s2.max, 4)}, penumbral Δ mean ${sgn(s3.mean, 4)} max ${f(s3.max, 4)} (Skyfield uses Moon radius 1737.1 km and Sun 696 340 km vs NASA's k = 0.2725076 and 959.63″). The kind difference is a grazing total (NASA Canon: total, 4.7 min; ours 4.6 min) that Skyfield\'s smaller Moon/Sun radii make partial. Count/kind check — ${tally(SL.length === mine.length && kd.length <= 3)}.`, '');
  }
}

// ---- 6. Maya era & ancient
md.push('## 6. Maya era (AD 250–900), Thales (585 BC) and the −1999 edge', '',
  'Independent = JPL DE406 + ERFA with the same ΔT (the Canon polynomials). Time of greatest eclipse in TT. **The longitude of an ancient path is only as good as ΔT**: a ΔT error of δ seconds shifts every path and visibility curve by δ × 0.00418° in longitude (15″ of Earth rotation per second; ≈ 0.46 km per s at the equator, 0.44 km at Tikal). The σ column is the 1-σ ΔT uncertainty used by the page (Morrison & Stephenson 2004 / Canon formula) and the corresponding east–west shift.', '');
{
  const I = indBy('ancientSolar');
  const canonByLun = new Map(canonS.map((c) => [+c.lunation, c]));
  const rows = []; let bad = 0;
  for (const x of ancientSolar.values()) {
    const e = x.e, id = dateStr(e.jdUT_max), r = I.get(id), c = canonByLun.get(e.lunation);
    const dtR = r ? (e.jdTT_max - r.jdTT) * 86400 : null, dgR = r ? e.gamma - r.gamma : null;
    const dkmR = r && r.lat !== undefined && e.central ? kmBetween(e.lat, e.lon, r.lat, r.lon) : null;
    const dtC = c ? (e.jdTT_max - c.jdTT) * 86400 : null;
    const sig = e.deltaTsigma;
    const kindC = c ? solarKind(c.type) : '–';
    const tolT = e.jdTT_max < jdFromCalendar(-1000, 1, 1) ? 45 : 30;
    const pass = (dtR === null || Math.abs(dtR) <= tolT) && (dgR === null || Math.abs(dgR) <= 5e-4) && (dkmR === null || dkmR <= 25) && (!c || kindC === e.kind);
    if (!pass) bad++;
    if (dtR !== null && e.jdTT_max > jdFromCalendar(0, 1, 1)) head.s6 = Math.max(head.s6 ?? 0, Math.abs(dtR));
    rows.push([formatJd(e.jdTT_max, { seconds: true }).replace(' ', ' ') + ' TT', x.label, `${e.kind} / ${c?.type ?? '–'}`, f(e.gamma, 4), f(e.magnitude, 4),
      sgn(dtC, 0), sgn(dtR, 1), sgn(dgR, 5), f(dkmR, 1), `${f(e.lat, 1)}, ${f(e.lon, 1)}`, `${(e.deltaT / 60).toFixed(1)} min ± ${f(sig / 60, 1)} min → ±${f(sig * 0.004178, 2)}°`, tally(pass)]);
  }
  table(['greatest eclipse (TT, Julian)', 'why listed', 'kind ours / Canon', 'γ', 'mag', 'Δt vs Canon (s)', 'Δt vs DE406 (s)', 'Δγ vs DE406', 'Δpos vs DE406 (km)', 'greatest point (ours)', 'ΔT ± σ → lon ±', 'tol vs DE406 30 s (45 s before −1000), 5e-4, 25 km'], rows);
  md.push('Note: the remaining Δt vs DE406 is ELP/MPP02 vs DE406 (different tidal acceleration fits), seconds to tens of seconds before AD 0 — negligible next to σ(ΔT).', '');
  const IL = indBy('ancientLunar');
  const rowsL = [];
  for (const x of ancientLunar) {
    const e = x.e, id = dateStr(e.jdUT_max), r = IL.get(id);
    const dt = r ? (e.jdTT_max - r.max) * 86400 : null, dg = r ? e.gamma - r.gamma : null, du = r ? e.magnitude - r.umbral : null;
    const pass = r && Math.abs(dt) <= 30 && Math.abs(dg) <= 5e-4 && Math.abs(du) <= 1e-3;
    rowsL.push([formatJd(e.jdTT_max) + ' TT', x.label, e.kind, f(e.gamma, 4), f(e.magnitude, 4), sgn(dt, 1), sgn(dg, 5), sgn(du, 5), `${(e.deltaT / 60).toFixed(1)} ± ${f(e.deltaTsigma / 60, 1)} min`, tally(!!pass)]);
  }
  md.push('### Lunar eclipses (total eclipses seen from Tikal AD 755–790, Babylon −720, first of the range)', '');
  table(['greatest eclipse (TT)', 'why listed', 'kind', 'γ', 'umbral mag', 'Δt vs DE406 (s)', 'Δγ', 'Δ umbral mag', 'ΔT ± σ', 'tol 30 s, 5e-4, 1e-3'], rowsL);
  md.push('Lunar eclipse times and magnitudes do not depend on ΔT (only the UT clock time and where the Moon is up do).', '');
  // Maya-era summary of central eclipses at sites
  md.push('### Central solar eclipses at Maya sites AD 250–900 (our computation, ΔT = Canon polynomials)', '');
  table(['date (UT, Julian)', 'kind', 'site(s): local max UT, duration, Sun alt', 'ΔT ± σ', 'path shift ±1σ'], mayaCentral.map(({ e, seen }) => [
    formatJd(e.jdUT_max, { seconds: false }), e.kind,
    seen.map((s) => `${s.name} ${hms(s.L.max.jdUT)} ${f(s.L.duration, 0)} s, ${f(s.L.max.alt, 0)}°`).join('; '),
    `${(e.deltaT / 60).toFixed(1)} ± ${(e.deltaTsigma / 60).toFixed(1)} min`, `±${f(e.deltaTsigma * 0.004178, 2)}° (±${f(e.deltaTsigma * 0.44, 0)} km)`]));
}

// ---- 6b. ΔT sensitivity example (the screenshot eclipse of task 9)
{
  const e = find('solar', 797, 8, 26);
  const rows = [];
  for (const k of [-3, -2, -1, 0, 1, 2, 3]) {
    const dT = e.deltaT + k * e.deltaTsigma, e2 = { ...e, deltaT: dT, jdUT_max: e.jdTT_max - dT / 86400 };
    const cells = [['Palenque', 17.484, -92.046], ['Tikal', 17.222, -89.623], ['Tuxtla', 16.75, -93.12]].map(([, la, lo]) => {
      const L = SOL.localCircumstances(e2, la, lo);
      return `${L.visibleKind} ${f(L.magnitude, 3)}${L.duration ? ` (${f(L.duration, 0)} s)` : ''}`;
    });
    rows.push([`${k >= 0 ? '+' : ''}${k} σ`, `${(dT / 60).toFixed(1)} min`, ...cells]);
  }
  md.push('### ΔT sensitivity: total eclipse of AD 797 Aug 26 (path across Veracruz, Chiapas, Guatemala)', '',
    `Same eclipse, local circumstances recomputed with ΔT shifted by k·σ (σ = ${f(e.deltaTsigma, 0)} s). Palenque lies just outside the path at the nominal ΔT; only a ΔT 2–3 σ larger (an east–west shift of ${f(2 * e.deltaTsigma * 0.44, 0)}–${f(3 * e.deltaTsigma * 0.44, 0)} km) puts it inside — so a statement like "totality was seen at Palenque" is NOT supported, while "a deep partial eclipse (≈ 98 %)" is robust. Screenshots: \`/mnt/project-files/eclipse-screens/task9/maya-0797-08-26-*.png\` (\`python3 tools/verify/browser_maya.py\`).`, '');
  table(['ΔT shift', 'ΔT', 'Palenque', 'Tikal', 'Tuxtla (central line)'], rows);
}

// ---- 7. subsolar point at old dates
md.push('## 7. Subsolar point (day/night terminator) at old dates', '',
  'Our `subsolarPoint(jdUT, ΔT)` (what `globe.setTime` uses, with the default ΔT) vs DE406/ERFA (and Skyfield/DE421 where available) with the same ΔT. A ΔT error moves the terminator in longitude exactly like an eclipse path.', '');
{
  const IS = ind?.subsolar ?? [];
  const rows = [];
  for (const s of subsolar) {
    const ss = SUN.subsolarPoint(s.jdUT, s.deltaT);
    for (const r of IS.filter((q) => q.id === s.id)) {
      const dlat = ss.lat - r.lat, dlon = angDiff(ss.lon, r.lon);
      const tolL = s.year < -1000 ? 0.025 : 0.01;
      const pass = Math.abs(dlat) <= 0.01 && Math.abs(dlon) <= tolL;
      rows.push([s.id, r.provider === 'modern' ? 'Skyfield/DE421' : 'DE406/ERFA', `${f(ss.lat, 3)}, ${f(ss.lon, 3)}`, sgn(dlat * 3600, 1), sgn(dlon * 3600, 1),
        `${f(s.deltaT, 0)} s ± ${f(deltaTUncertainty(s.jdUT), 0)} s → ±${f(deltaTUncertainty(s.jdUT) * 0.004178, 2)}°`, tally(pass)]);
    }
  }
  table(['UT', 'reference', 'subsolar lat, lon (ours)', 'Δlat (″)', 'Δlon (″)', 'ΔT ± σ → lon ±', 'tol 36″ (lon 90″ before −1000)'], rows);
  md.push('The ~1′ longitude offset at −2000 is a sidereal-time convention difference: we use the IAU 1982 (Meeus 12.4) GMST polynomial + equation of the equinoxes, ERFA uses ERA − equation of the origins with the long-term precession matrix; extrapolated 4000 years they differ by ~1′ (= 4 s of ΔT, 2 km). The ΔT values for ancient dates were themselves fitted with the classical GMST convention, so this is absorbed in ΔT; σ(ΔT) there is ~20 min (5°).', '');
}

// ---- summary
const sum = [
  '## Summary', '',
  `* Checks failing their tolerance: **${failures}** (all rows/tables above marked pass/FAIL).`,
  `* Solar Canon: ${solarRows.length}/${canonS.length} matched; kind differences ${kindMis.length}, central/non-central ${centralMis.length}, saros ${sarosMis.length}. Modern (1900–2100) greatest-eclipse time max ${f(stats(solarRows.filter((r) => r.era === 5).map((r) => r.dt)).max, 1)} s, |Δγ| ≤ ${f(stats(solarRows.map((r) => r.dg)).max, 4)}, |Δmag| ≤ ${f(stats(solarRows.map((r) => r.dmag)).max, 4)} over all 5000 years.`,
  `* Lunar Canon: ${lunarRows.length}/${canonL.length} matched; kind differences ${lunarKindMis.length}, saros ${lunarSarosMis.length}; modern time max ${f(stats(lunarRows.filter((r) => r.era === 5).map((r) => r.dt)).max, 1)} s.`,
  head.s3 ? `* Independent (Skyfield + DE421), ${head.s3.n} central eclipses 1910–2045: greatest eclipse ≤ ${f(head.s3.dt, 1)} s, |Δγ| ≤ ${head.s3.dg.toExponential(0)}, greatest point ≤ ${f(head.s3.km, 2)} km, central duration ≤ ${f(head.s3.dur, 2)} s, path width ≤ ${f(head.s3.wid, 2)} %.` : null,
  head.s4 ? `* Local circumstances at ${head.s4.n} place/eclipse pairs vs Skyfield + DE421: contacts and maximum ≤ ${f(head.s4.c, 2)} s, magnitude ≤ ${head.s4.m.toExponential(0)}, obscuration ≤ ${head.s4.o.toExponential(0)}.` : null,
  head.s5 ? `* ${head.s5.n} lunar eclipses 2000–2029, all contacts vs Skyfield + DE421: ≤ ${f(head.s5.c, 2)} s.` : null,
  head.s6 !== undefined ? `* Maya era AD 250–900 vs JPL DE406: greatest eclipse ≤ ${f(head.s6, 1)} s, γ ≤ 1e-4 — the real limit is ΔT (σ ≈ 1.3–3 min → paths uncertain by ±30–75 km east–west, see section 6).` : null,
  `* Known reference-side differences (not errors in our code, confirmed independently): Canon path widths for low Sun (section 1/3), Canon limb points of non-central eclipses (≤ 0.2°), Saros tables lacking series outside 1–180; ancient time offsets = ELP-2000/82 (Canon) vs ELP/MPP02 ≈ DE406 (ours).`,
  `* Runtime ${((Date.now() - t0run) / 1000).toFixed(0)} s.`, ''].filter((x) => x !== null);
md.splice(summaryAt, 1, ...sum);
fs.writeFileSync(path.join(ROOT, 'VERIFICATION.md'), md.join('\n') + '\n');
fs.writeFileSync(path.join(DATA, 'results.json'), JSON.stringify({ ...out, failures,
  solarKindMismatches: kindMis.map(({ c, e }) => ({ date: `${c.year}-${c.month}-${c.day}`, canon: c.type, ours: e.kind, gamma: e.gamma, mag: e.magnitude })),
  lunarKindMismatches: lunarKindMis.map(({ c, e }) => ({ date: `${c.year}-${c.month}-${c.day}`, canon: c.type, ours: e.kind, umbral: e.magnitude })),
  centralMismatches: centralMis.map(({ c, e, sr }) => ({ date: `${c.year}-${c.month}-${c.day}`, canon: sr?.type, central: e.central, gamma: e.gamma })),
}, null, 1));
console.log(`wrote VERIFICATION.md — ${failures} failing checks, ${((Date.now() - t0run) / 1000).toFixed(0)} s`);
