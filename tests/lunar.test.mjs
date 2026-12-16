// node tests/lunar.test.mjs — task 7: lunar eclipses (js/astro/lunar.js).
// References:
//   - NASA (Espenak) published contact times for 2025-03-14 and the Five Millennium Canon rows in
//     tests/data/nasa-canon-spot.json (magnitudes, phase durations; Danjon shadow like ours).
//   - astronomy-engine 2.1 (if installed): SearchLunarEclipse (other shadow model → contacts differ by up to ~1 min;
//     used as a sanity check), Horizon / SearchAltitude for the Moon's altitude and moonrise/moonset (same ΔT).
//   - Historical record: Babylon −720-03-19 (Ptolemy, Almagest IV.6): total, began "well over an hour after moonrise".
//   - Self-consistency: horizon curves vs localCircumstances, visibility regions vs the sampled classification,
//     moonShadowAt magnitudes at the contacts.
// Exits 1 on any failed check.
import * as T from '../js/astro/time.js';
import { findEclipses } from '../js/astro/eclipse-search.js';
import { observe } from '../js/astro/coords.js';
import {
  lunarCircumstances, localCircumstances, moonShadowAt, lunarVisibility, visibilityRegions, visibilitySamples,
  horizonCurve, moonEcef, phaseAt, CONTACT_NAMES,
} from '../js/astro/lunar.js';
import { readFileSync } from 'node:fs';

let fails = 0, n = 0;
function check(name, got, want, tol) {
  n++;
  const good = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!good) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want} ±${tol}`); }
  return good;
}
function ok(name, cond, info = '') { n++; if (!cond) { fails++; console.log(`FAIL ${name} ${info}`); } return cond; }
const hms = (jd) => (jd === null || jd === undefined ? '   --   ' : T.formatJd(jd).slice(11));
const lunarNear = (y, m, d) => findEclipses(T.jdFromCalendar(y, m, d) - 3, T.jdFromCalendar(y, m, d) + 3, { solar: false })[0];
const CPH = [55.676, 12.568];

let A = null;
try { const m = await import('astronomy-engine'); A = m.default ?? m; } catch { console.log('(astronomy-engine not installed: those comparisons are skipped)'); }

// ============================================================ 1. NASA 2025-03-14 contacts
console.log('--- 2025-03-14 total lunar eclipse vs NASA (UT)');
{
  const e = lunarNear(2025, 3, 14), L = lunarCircumstances(e);
  const nasa = { P1: '03:57:28', U1: '05:09:40', U2: '06:26:06', max: '06:58:43', U3: '07:31:26', U4: '08:47:52', P4: '10:00:09' };
  const sec = (s) => { const [h, m, x] = s.split(':').map(Number); return h * 3600 + m * 60 + x; };
  const day0 = T.jdFromCalendar(2025, 3, 14);
  for (const [k, s] of Object.entries(nasa)) {
    const jd = k === 'max' ? L.max : L.contacts[k];
    const d = (jd - day0) * 86400 - sec(s);
    console.log(`  ${k.padEnd(3)} ours ${hms(jd)}  NASA ${s}  Δ ${d >= 0 ? '+' : ''}${d.toFixed(1)} s`);
    check(`2025-03-14 ${k}`, d, 0, 6);
  }
  check('2025-03-14 umbral magnitude', L.umbralMagnitude, 1.1784, 0.0002);
  check('2025-03-14 totality (min)', L.durations.total, 65.4, 0.3);
  check('2025-03-14 moonShadowAt(max) umbral magnitude = eclipse', L.shadowMax.umbralMagnitude, e.umbralMagnitude, 2e-5);
  ok('kind total, phases', e.kind === 'total' && L.phases.length === 3);
}

// ============================================================ 2. Canon rows (magnitudes, durations), several eclipses
console.log('--- vs NASA Five Millennium Canon (magnitudes at greatest eclipse from moonShadowAt, durations from refined contacts)');
{
  const canon = JSON.parse(readFileSync(new URL('./data/nasa-canon-spot.json', import.meta.url))).lunar;
  let worstMag = 0, worstDur = 0;
  for (const row of canon) {
    const [date, , , , saros, type, , pen, umb, dP, dU, dT] = row;
    const [y, m, d] = date.startsWith('-') ? [-Number(date.slice(1, 5)), +date.slice(6, 8), +date.slice(9, 11)] : date.split('-').map(Number);
    const e = lunarNear(y, m, d);
    if (!ok(`canon ${date} found`, !!e)) continue;
    const L = lunarCircumstances(e), sh = L.shadowMax;
    const kind = { T: 'total', P: 'partial', N: 'penumbral' }[type[0]];
    ok(`canon ${date} kind`, L.kind === kind, `${L.kind} vs ${kind}`);
    ok(`canon ${date} saros`, e.saros === saros);
    worstMag = Math.max(worstMag, Math.abs(sh.umbralMagnitude - umb), Math.abs(sh.penumbralMagnitude - pen));
    check(`canon ${date} umbral mag`, sh.umbralMagnitude, umb, 0.0006);
    check(`canon ${date} penumbral mag`, sh.penumbralMagnitude, pen, 0.0006);
    for (const [got, want, nm] of [[L.durations.penumbral, dP, 'penumbral'], [L.durations.partial, dU, 'partial'], [L.durations.total, dT, 'total']]) {
      if (want === null) continue;
      worstDur = Math.max(worstDur, Math.abs(got - want));
      check(`canon ${date} ${nm} duration`, got, want, 0.15);
    }
  }
  console.log(`  ${canon.length} rows: |Δmag| ≤ ${worstMag.toFixed(4)}, |Δduration| ≤ ${worstDur.toFixed(3)} min`);
}

console.log('--- selected eclipses');
const table = [];
function row(label, e) {
  const L = lunarCircumstances(e);
  table.push([label, e.kind, L.umbralMagnitude.toFixed(4), L.penumbralMagnitude.toFixed(4), ...CONTACT_NAMES.map((k) => hms(L.contacts[k])),
    L.durations.total.toFixed(1), L.durations.partial.toFixed(1), L.durations.penumbral.toFixed(1)]);
  return L;
}
{
  let L = row('2022-11-08', lunarNear(2022, 11, 8));
  check('2022-11-08 umbral', L.umbralMagnitude, 1.3589, 0.0003); check('2022-11-08 totality', L.durations.total, 85.0, 0.2);
  L = row('2025-09-07', lunarNear(2025, 9, 7));
  check('2025-09-07 totality 82 min', L.durations.total, 82.1, 0.2); check('2025-09-07 umbral', L.umbralMagnitude, 1.3619, 0.0003);
  L = row('2023-10-28', lunarNear(2023, 10, 28));
  ok('2023-10-28 partial', L.kind === 'partial' && L.contacts.U2 === null && L.contacts.U1 !== null);
  check('2023-10-28 umbral mag 0.122', L.umbralMagnitude, 0.1220, 0.0003); check('2023-10-28 partial duration', L.durations.partial, 77.4, 0.2);
  L = row('2024-03-25', lunarNear(2024, 3, 25));
  ok('2024-03-25 penumbral (no umbral contacts)', L.kind === 'penumbral' && L.contacts.U1 === null && L.contacts.P1 !== null);
  check('2024-03-25 penumbral duration (NASA 4h39m)', L.durations.penumbral, 279.2, 1.0);
  L = row('0792-06-09', lunarNear(792, 6, 9));
  check('0792-06-09 umbral (Canon 1.7005)', L.umbralMagnitude, 1.7005, 0.0006);
  L = row('-720-03-19', lunarNear(-720, 3, 19));
  ok('-720-03-19 total', L.kind === 'total');
  console.log('  date        kind      umbral pen.    P1       U1       U2       U3       U4       P4       total partial penumbral (min)');
  for (const r of table) console.log('  ' + r[0].padEnd(11) + ' ' + r[1].padEnd(9) + ' ' + r.slice(2).join(' '));
}

// ============================================================ 3. moonShadowAt consistency
console.log('--- moonShadowAt at the contacts');
{
  let worst = 0;
  for (const d of [[2025, 3, 14], [2022, 11, 8], [2023, 10, 28], [2024, 3, 25], [-720, 3, 19]]) {
    const L = lunarCircumstances(lunarNear(...d));
    const want = { P1: ['penumbralMagnitude', 0], P4: ['penumbralMagnitude', 0], U1: ['umbralMagnitude', 0], U4: ['umbralMagnitude', 0], U2: ['umbralMagnitude', 1], U3: ['umbralMagnitude', 1] };
    for (const k of CONTACT_NAMES) {
      if (L.contacts[k] === null) continue;
      const sh = moonShadowAt(L.contacts[k], { deltaT: L.deltaT });
      const [f, v] = want[k];
      worst = Math.max(worst, Math.abs(sh[f] - v));
      check(`${d.join('-')} ${k} ${f}`, sh[f], v, 2e-5);
    }
    const sh = L.shadowMax;
    check(`${d.join('-')} shadowX²+shadowY² = offset²`, Math.hypot(sh.shadowX, sh.shadowY), sh.offsetMoonRadii, 1e-9);
    check(`${d.join('-')} umbral mag from radii`, (sh.umbraMoonRadii + 1 - sh.offsetMoonRadii) / 2, sh.umbralMagnitude, 1e-9);
    ok(`${d.join('-')} total → umbralFraction 1`, L.kind !== 'total' || sh.umbralFraction === 1);
    ok(`${d.join('-')} shadow on the correct side (sign of gamma)`, Math.sign(sh.shadowY) === -Math.sign(L.gamma), `${sh.shadowY} ${L.gamma}`);
  }
  console.log(`  magnitude at contacts: |Δ| ≤ ${worst.toExponential(1)}`);
  const L = lunarCircumstances(lunarNear(2025, 3, 14));
  const before = moonShadowAt(L.contacts.P1 - 0.01, { deltaT: L.deltaT });
  ok('before P1: phase none', before.phase === 'none' && before.umbralFraction === 0);
  ok('phaseAt', phaseAt(L, L.max) === 'total' && phaseAt(L, (L.contacts.U1 + L.contacts.U2) / 2) === 'partial' &&
    phaseAt(L, (L.contacts.P1 + L.contacts.U1) / 2) === 'penumbral' && phaseAt(L, L.contacts.P4 + 0.01) === 'none');
  const so = moonShadowAt(L.max, { observer: { lat: 40.7, lon: -74 } });
  const ob = observe('moon', L.max, 40.7, -74, { deltaT: L.deltaT });
  check('moonShadowAt observer alt = coords.observe', so.observer.alt, ob.alt, 1e-4);
  check('moonShadowAt observer az = coords.observe', so.observer.az, ob.az, 1e-4);
}

// ============================================================ 4. local circumstances
console.log('--- local circumstances (Copenhagen; contacts with Moon altitude)');
{
  // 2025-03-14: the Moon sets in Copenhagen during the partial phase (before totality)
  let e = lunarNear(2025, 3, 14), lc = localCircumstances(e, ...CPH);
  const pr = (lc) => {
    for (const k of CONTACT_NAMES) if (lc.contacts[k]) console.log(`    ${k} ${hms(lc.contacts[k].jdUT)} alt ${lc.contacts[k].alt.toFixed(2).padStart(6)}° az ${lc.contacts[k].az.toFixed(1)}° ${lc.contacts[k].visible ? 'visible' : 'below horizon'}`);
    console.log(`    → ${lc.visibility}; events ${lc.events.map((x) => `${x.type} ${hms(x.jdUT)} (${x.phase})`).join(', ') || 'none'}; best ${lc.best ? hms(lc.best.jdUT) + ' umbral mag ' + lc.best.umbralMagnitude.toFixed(3) : '—'}`);
  };
  console.log('  2025-03-14'); pr(lc);
  ok('CPH 2025-03-14: partial only', lc.visibility === 'partial only' && lc.visibleKind === 'partial');
  ok('CPH 2025-03-14: one moonset, during the partial phase, before U2', lc.events.length === 1 && lc.events[0].type === 'set' &&
    lc.events[0].phase === 'partial' && lc.moonset < e.contacts.U2 && lc.moonrise === null);
  ok('CPH 2025-03-14: Moon up at P1/U1, down at U2', lc.contacts.P1.visible && lc.contacts.U1.visible && !lc.contacts.U2.visible);
  check('CPH 2025-03-14: best = moonset', lc.best.jdUT, lc.moonset, 1e-9);
  const lcR = localCircumstances(e, ...CPH, 0, { refraction: true });
  ok('refraction delays the moonset (2–6 min at 55°N)', lcR.moonset > lc.moonset + 2 / 1440 && lcR.moonset < lc.moonset + 6 / 1440, `${((lcR.moonset - lc.moonset) * 1440).toFixed(2)} min`);
  for (const k of CONTACT_NAMES) {
    const ob = observe('moon', lc.contacts[k].jdUT, ...CPH, { deltaT: e.deltaT });
    check(`CPH ${k} alt = coords.observe`, lc.contacts[k].alt, ob.alt, 2e-4);
  }
  // 2025-09-07: the Moon rises in Copenhagen during totality
  e = lunarNear(2025, 9, 7); lc = localCircumstances(e, ...CPH);
  console.log('  2025-09-07'); pr(lc);
  ok('CPH 2025-09-07: total visible', lc.visibility === 'total visible' && !lc.totalityEntire && !lc.entire);
  ok('CPH 2025-09-07: moonrise during totality', lc.events.length === 1 && lc.events[0].type === 'rise' && lc.events[0].phase === 'total' &&
    lc.moonrise > e.contacts.U2 - 1 && lc.moonrise > lunarCircumstances(e).contacts.U2 && lc.moonrise < lunarCircumstances(e).contacts.U3);
  check('CPH 2025-09-07: best = greatest eclipse (Moon already up)', lc.best.jdUT, lunarCircumstances(e).max, 1e-9);
  // whole eclipse / not visible
  const lcT = localCircumstances(lunarNear(2025, 3, 14), 19.4, -99.1);           // Mexico City: night, whole eclipse
  ok('Mexico City 2025-03-14: entire eclipse visible', lcT.entire && lcT.totalityEntire && lcT.visibility === 'total visible' && lcT.events.length === 0);
  const lcN = localCircumstances(lunarNear(2025, 3, 14), 28.6, 77.2);            // Delhi: daytime, P4 before moonrise
  ok('Delhi 2025-03-14: not visible', !lcN.visible && lcN.visibility === 'not visible' && lcN.best === null);
  const lcP = localCircumstances(lunarNear(2024, 3, 25), 40.7, -74.0);           // New York: penumbral, visible
  ok('New York 2024-03-25: penumbral only', lcP.visibility === 'penumbral only');
  // Babylon −720: total, umbral phase began "well over an hour after moonrise"
  const lcB = localCircumstances(lunarNear(-720, 3, 19), 32.54, 44.42);
  console.log(`  Babylon -720-03-19: ${lcB.visibility}, U1 Moon alt ${lcB.contacts.U1.alt.toFixed(1)}°, totality alt ${lcB.contacts.U2.alt.toFixed(1)}…${lcB.contacts.U3.alt.toFixed(1)}° (ΔT ${(lcB.deltaT / 3600).toFixed(2)} h ± ${(lcB.deltaTsigma / 60).toFixed(0)} min)`);
  ok('Babylon -720: totality visible, U1 > 1 h after moonrise (alt > 8°)', lcB.totalityEntire && lcB.contacts.U1.alt > 8);
}

// ============================================================ 5. astronomy-engine
if (A) {
  console.log('--- vs astronomy-engine (same ΔT)');
  A.SetDeltaTFunction((ut) => T.deltaT(ut + 2451545.0));
  let t = A.MakeTime(new Date(Date.UTC(2000, 0, 1))), worstPeak = 0, worstC = 0, count = 0, kinds = 0;
  for (;;) {
    const r = A.SearchLunarEclipse(t); t = r.peak.AddDays(10);
    const jd = r.peak.ut + 2451545;
    if (jd > T.jdFromCalendar(2040, 1, 1)) break;
    const e = findEclipses(jd - 1, jd + 1, { solar: false })[0];
    if (!e) { ok(`AE eclipse ${T.formatJd(jd)} found`, false); continue; }
    count++;
    const L = lunarCircumstances(e);
    if (L.kind === r.kind) kinds++;
    worstPeak = Math.max(worstPeak, Math.abs(L.max - jd) * 86400);
    const sd = { P1: -r.sd_penum, P4: r.sd_penum, U1: -r.sd_partial, U4: r.sd_partial, U2: -r.sd_total, U3: r.sd_total };
    for (const k of CONTACT_NAMES) {
      if (L.contacts[k] === null || !sd[k]) continue;
      if (Math.abs(e.penumbralMagnitude) < 0.05 || (k[0] === 'U' && Math.abs(e.umbralMagnitude - (k === 'U1' || k === 'U4' ? 0 : 1)) < 0.05)) continue;   // grazing: tangent contacts
      worstC = Math.max(worstC, Math.abs(L.contacts[k] - (jd + sd[k] / 1440)) * 86400);
    }
  }
  console.log(`  2000–2040: ${count} eclipses, kind identical ${kinds}/${count}; greatest eclipse |Δ| ≤ ${worstPeak.toFixed(1)} s; contacts |Δ| ≤ ${worstC.toFixed(0)} s (AE shadow model differs)`);
  ok('AE: kinds', kinds >= count - 3); check('AE: greatest eclipse (s)', worstPeak, 0, 20); check('AE: contacts (s)', worstC, 0, 90);
  // Moon altitude and moonrise/moonset
  const obs = new A.Observer(CPH[0], CPH[1], 0);
  for (const [d, dir] of [[[2025, 3, 14], -1], [[2025, 9, 7], +1]]) {
    const e = lunarNear(...d), lc = localCircumstances(e, ...CPH);
    let worstAlt = 0;
    for (const k of CONTACT_NAMES) {
      const c = lc.contacts[k], time = A.MakeTime(c.jdUT - 2451545);
      const eq = A.Equator(A.Body.Moon, time, obs, true, true), hz = A.Horizon(time, obs, eq.ra, eq.dec);
      worstAlt = Math.max(worstAlt, Math.abs(hz.altitude - c.alt));
    }
    const ev = A.SearchAltitude(A.Body.Moon, obs, dir, A.MakeTime(lunarCircumstances(e).contacts.P1 - 2451545), 0.3, 0);
    const ours = dir < 0 ? lc.moonset : lc.moonrise, dt = (ours - (ev.ut + 2451545)) * 86400;
    console.log(`  CPH ${d.join('-')}: contact altitudes |Δ| ≤ ${(worstAlt * 3600).toFixed(1)}″; moon${dir < 0 ? 'set' : 'rise'} (centre, geometric) ours ${hms(ours)} AE ${hms(ev.ut + 2451545)} Δ ${dt.toFixed(1)} s`);
    check(`AE CPH ${d.join('-')} altitudes (deg)`, worstAlt, 0, 0.01); check(`AE CPH ${d.join('-')} rise/set (s)`, dt, 0, 5);
  }
}

// ============================================================ 6. visibility geometry
console.log('--- visibility geometry');
{
  for (const d of [[2025, 3, 14], [2025, 9, 7], [2023, 10, 28], [2024, 3, 25], [-720, 3, 19]]) {
    const e = lunarNear(...d), L = lunarCircumstances(e);
    let t0 = performance.now();
    const V = lunarVisibility(e);
    const tv = performance.now() - t0;
    // every curve point: Moon's centre on the horizon at that contact; rising on the `rise` half
    let worstAlt = 0, wrongSide = 0, maxStep = 0, pts = 0;
    for (const c of V.contacts) {
      const M = moonEcef(c.jdUT, L.deltaT);
      ok(`${d.join('-')} ${c.name} sub-lunar point`, Math.abs(c.subLunar.lat - (Math.asin(M[2] / Math.hypot(...M)) * 180 / Math.PI)) < 1e-9);
      for (const [half, rising] of [[c.rise, true], [c.set, false]]) {
        for (const seg of half) {
          for (let i = 0; i < seg.length; i++) {
            const p = seg[i];
            if (i % 7 === 0) {
              const lc = localCircumstances(L, p.lat, p.lon);
              worstAlt = Math.max(worstAlt, Math.abs(lc.contacts[c.name].alt)); pts++;
              const az = lc.contacts[c.name].az;
              if (i > 0 && i < seg.length - 1 && (az < 180) !== rising && Math.abs(az - 180) > 0.5 && az > 0.5 && az < 359.5) wrongSide++;
            }
            if (i) maxStep = Math.max(maxStep, Math.acos(Math.min(1, Math.sin(p.lat * Math.PI / 180) * Math.sin(seg[i - 1].lat * Math.PI / 180) +
              Math.cos(p.lat * Math.PI / 180) * Math.cos(seg[i - 1].lat * Math.PI / 180) * Math.cos((p.lon - seg[i - 1].lon) * Math.PI / 180))) * 180 / Math.PI);
          }
        }
      }
      for (const s of [...c.riseSplit, ...c.setSplit]) for (let i = 1; i < s.length; i++) if (Math.abs(s[i].lon - s[i - 1].lon) > 180) wrongSide += 100;
    }
    t0 = performance.now();
    const R = visibilityRegions(e);
    const tr = performance.now() - t0;
    // region outlines: the classification flips across them (probe ±0.6° along the meridian)
    const S = visibilitySamples(e);
    let bad = 0, probes = 0;
    for (const [key, fld] of [['any', 'any'], ['entire', 'entire'], ['totalAny', 'totalAny'], ['umbralAny', 'umbralAny'], ['totalEntire', 'totalEntire']]) {
      for (const line of R[key]) for (let i = 0; i < line.length; i += 25) {
        const p = line[i];
        if (Math.abs(p.lat) > 88) continue;
        const a = S.classify(p.lat + 0.6, p.lon)[fld], b = S.classify(p.lat - 0.6, p.lon)[fld];
        const a2 = S.classify(p.lat, p.lon + 0.6 / Math.cos(p.lat * Math.PI / 180))[fld], b2 = S.classify(p.lat, p.lon - 0.6 / Math.cos(p.lat * Math.PI / 180))[fld];
        probes++; if (a === b && a2 === b2) bad++;
      }
    }
    // random places: sampled classification = localCircumstances (away from the boundaries)
    let disagree = 0, tested = 0;
    for (let i = 0; i < 300; i++) {
      const lat = Math.asin(2 * ((i * 0.6180339887) % 1) - 1) * 180 / Math.PI, lon = ((i * 137.508) % 360) - 180;
      const c = S.classify(lat, lon);
      if (Math.min(Math.abs(c.maxAlt - S.h0), Math.abs(c.minAlt - S.h0)) < 0.5) continue;
      const lc = localCircumstances(L, lat, lon);
      tested++;
      if (c.any !== lc.visible || c.entire !== lc.entire || c.totalAny !== (lc.visibleKind === 'total') ||
        c.umbralAny !== (lc.visibleKind === 'total' || lc.visibleKind === 'partial')) disagree++;
    }
    console.log(`  ${d.join('-').padEnd(11)} ${V.contacts.length} curves, ${pts} pts checked: |alt| ≤ ${worstAlt.toExponential(1)}°, max step ${maxStep.toFixed(2)}°, wrong side ${wrongSide}; ` +
      `regions any ${R.any.length} / entire ${R.entire.length} / totalAny ${R.totalAny.length} lines, ${bad}/${probes} non-flipping probes; ` +
      `classify vs local ${disagree}/${tested}; ${tv.toFixed(0)} + ${tr.toFixed(0)} ms`);
    check(`${d.join('-')} horizon curves on the horizon`, worstAlt, 0, 1e-4);
    ok(`${d.join('-')} curve point spacing`, maxStep < 2.5, maxStep);
    ok(`${d.join('-')} rise/set halves and ±180° split`, wrongSide === 0, wrongSide);
    ok(`${d.join('-')} region outlines separate the classes`, bad <= Math.ceil(0.02 * probes), `${bad}/${probes}`);
    ok(`${d.join('-')} classification agrees with localCircumstances`, disagree === 0, `${disagree}/${tested}`);
    ok(`${d.join('-')} region outlines present`, R.any.length >= 1 && R.entire.length >= 1 && (L.kind !== 'total' || R.totalAny.length >= 1));
  }
  // horizonCurve with refraction lies slightly further from the sub-lunar point
  const L = lunarCircumstances(lunarNear(2025, 3, 14)), M = moonEcef(L.max, L.deltaT);
  const h0 = horizonCurve(M), h1 = horizonCurve(M, { refraction: true });
  const dist = (p, q) => Math.acos(Math.sin(p.lat * Math.PI / 180) * Math.sin(q.lat * Math.PI / 180) + Math.cos(p.lat * Math.PI / 180) * Math.cos(q.lat * Math.PI / 180) * Math.cos((p.lon - q.lon) * Math.PI / 180)) * 180 / Math.PI;
  const r0 = dist(h0.subLunar, h0.loop[45]), r1 = dist(h1.subLunar, h1.loop[45]);
  console.log(`  horizon radius ${r0.toFixed(3)}° (90° − parallax), with refraction ${r1.toFixed(3)}°`);
  ok('refraction widens the Moon-up cap by ~0.5°', r1 - r0 > 0.4 && r1 - r0 < 0.7);
  ok('geometric cap radius ≈ 90° − parallax', Math.abs(r0 - (90 - L.shadowMax.moonParallax)) < 0.3);
}

// ============================================================ 7. timing
{
  const e = lunarNear(2025, 3, 14);
  let t0 = performance.now();
  for (let i = 0; i < 50; i++) moonShadowAt(e.jdUT_max + i / 1440);
  const tShadow = (performance.now() - t0) / 50;
  t0 = performance.now();
  for (let i = 0; i < 50; i++) localCircumstances(e, -40 + i, -100 + 3 * i);
  const tLocal = (performance.now() - t0) / 50;
  console.log(`--- timing: moonShadowAt ${tShadow.toFixed(3)} ms, localCircumstances ${tLocal.toFixed(2)} ms`);
  ok('moonShadowAt < 1 ms', tShadow < 1); ok('localCircumstances < 10 ms', tLocal < 10);
}

console.log(`\n${n - fails}/${n} checks passed${fails ? ` — ${fails} FAILED` : ''}`);
process.exit(fails ? 1 : 0);
