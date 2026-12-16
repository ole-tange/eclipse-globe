// ui.js — the page interface (task 10): eclipse navigation panel, time slider, place card, hover tooltip, help
// overlay, keyboard shortcuts (Space, H, ?, Esc) and the layout (panel rectangles reserved for the city labels).
// All state lives in main.js (`app.S`); this module renders it and calls the app's actions.
import {
  eclipseKindLabel, longDate, shortDate, hms, hm, fmtDur, fmtSeconds, fmtLatLon, nearestCity, deltaTNote, kindColor,
} from './ui-util.js';
import { localMeanTime } from './astro/sky.js';
import { placeName } from './skyviews.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isTyping = (t) => !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const NARROW = 720;

export function createUI(app) {
  const { S } = app;
  const el = {
    nav: $('nav'), navToggle: $('nav-toggle'), helpBtn: $('help-btn'), prev: $('prev'), next: $('next'),
    kind: $('ec-kind'), date: $('ec-date'), info: $('info'), fSolar: $('f-solar'), fLunar: $('f-lunar'), fKind: $('f-kind'),
    goto: $('goto'), gotoInput: $('goto-input'), now: $('now-btn'), msg: $('goto-msg'), list: $('ec-list'), listWrap: $('list-wrap'),
    tb: $('timebar'), play: $('tb-play'), back: $('tb-back'), fwd: $('tb-fwd'), prevc: $('tb-prevc'), nextc: $('tb-nextc'),
    speed: $('tb-speed'), ut: $('tb-ut'), tdate: $('tb-date'), local: $('tb-local'), phase: $('tb-phase'),
    track: $('tb-track'), phases: $('tb-phases'), marks: $('tb-marks'), thumb: $('tb-thumb'),
    place: $('place'), pcName: $('pc-name'), pcSub: $('pc-sub'), pcBody: $('pc-body'), pcClose: $('pc-close'),
    tip: $('tip'), help: $('help'), helpClose: $('help-close'),
  };

  // buttons should not keep the keyboard focus after a mouse click (Space must toggle play, not re-click them)
  for (const b of document.querySelectorAll('.panel button, .panel .chip, #help button')) {
    b.addEventListener('mousedown', (e) => e.preventDefault());
  }
  // keep pointer/wheel events on the panels from reaching the globe; hide the tooltip there
  for (const p of [el.nav, el.tb, el.place]) {
    for (const ev of ['wheel', 'contextmenu']) p.addEventListener(ev, (e) => e.stopPropagation());
    p.addEventListener('pointerenter', () => hideTip());
  }

  // ------------------------------------------------------------------------------------------ cities / names
  const nameCache = new Map();
  function placeLabel(p) {
    if (!p) return null;
    if (p.name) return { name: p.name, country: p.city?.country ?? null };
    if (p.city) return { name: p.city.name, country: p.city.country };
    const key = `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
    let v = nameCache.get(key);
    if (!v) {
      const cities = app.getCities();
      v = placeName(p.lat, p.lon, cities);
      if (cities?.length) { if (nameCache.size > 500) nameCache.clear(); nameCache.set(key, v); }
    }
    return v;
  }

  // ------------------------------------------------------------------------------------------ navigation panel
  function infoRow(label, value) { return `<div class="row"><span>${label}</span><span>${value}</span></div>`; }
  function renderInfo() {
    const e = S.eclipse;
    if (!e) { el.info.innerHTML = '<div class="row"><span>No eclipse matches the filters.</span></div>'; return; }
    let h = '';
    const near = nearestCity(e.lat, e.lon, app.getCities(), 400);
    const where = `${fmtLatLon(e.lat, e.lon, 1)}${near ? ` · near ${esc(near.city.name)}` : ''}`;
    if (e.type === 'solar') {
      const g = app.eclipseLayer.geometry?.greatest;
      h += infoRow('Greatest eclipse', `${hms(e.jdUT_max)} UT`);
      h += infoRow(e.central === false ? 'Closest to the axis' : 'Where', where);
      if (g?.duration > 0) {
        const nm = e.kind === 'annular' || (e.kind === 'hybrid' && e.magnitude < 1) ? 'Annularity' : 'Totality';
        h += infoRow(nm, `${fmtDur(g.duration)}${g.width ? ` · path ${Math.round(g.width)} km` : ''}`);
      }
      h += infoRow('Magnitude', e.magnitude.toFixed(4));
      h += infoRow('Saros · γ', `${e.saros} · ${e.gamma.toFixed(4)}`);
      if (g && g.sunAlt !== undefined) h += infoRow('Sun altitude', `${Math.round(g.sunAlt)}°`);
    } else {
      const L = app.eclipseLayer.model;
      const d = L?.durations || e.durations || {};
      h += infoRow('Greatest eclipse', `${hms(e.jdUT_max)} UT`);
      h += infoRow('Moon overhead', where);
      if (d.total) h += infoRow('Totality', fmtDur(d.total * 60));
      if (d.partial) h += infoRow('Partial (umbral) phase', fmtDur(d.partial * 60));
      if (d.penumbral) h += infoRow('Penumbral phase', fmtDur(d.penumbral * 60));
      h += infoRow('Magnitude', `${(L?.umbralMagnitude ?? e.magnitude).toFixed(4)} umbral · ${(L?.penumbralMagnitude ?? e.penumbralMagnitude).toFixed(3)} pen.`);
      h += infoRow('Saros · γ', `${e.saros} · ${e.gamma.toFixed(4)}`);
    }
    const n = deltaTNote(e);
    if (!n) h += `<div class="dt">ΔT ${fmtSeconds(e.deltaT)}</div>`;
    else {
      h += `<div class="dt${n.warn ? ' warn' : ''}">ΔT ${fmtSeconds(n.deltaT)} ± ${fmtSeconds(n.sigma)}`;
      if (n.warn) {
        const lon = n.lonDeg >= 1 ? n.lonDeg.toFixed(0) : n.lonDeg.toFixed(1);
        h += e.type === 'solar'
          ? ` — Earth's rotation then is uncertain: path position uncertain by about ±${lon}° longitude.`
          : ` — times uncertain by about ±${fmtSeconds(n.sigma)}; visibility edges by ±${lon}° longitude.`;
      }
      h += '</div>';
    }
    el.info.innerHTML = h;
  }

  function renderList() {
    const items = app.listAround(5);
    el.list.textContent = '';
    for (const e of items) {
      const li = document.createElement('li');
      if (e === S.eclipse) li.className = 'cur';
      li.innerHTML = `<span class="ic" style="color:${kindColor(e.type, e.kind)}">${e.type === 'solar' ? '☀' : '☾'}</span>` +
        `<span class="d">${esc(shortDate(e.jdUT_max))}</span><span class="k">${esc(cap(e.kind))} ${e.type}</span>`;
      li.title = `${eclipseKindLabel(e)} — ${longDate(e.jdUT_max)}`;
      li.addEventListener('click', () => app.selectEclipse(e));
      el.list.appendChild(li);
    }
    scrollListToCurrent();
  }
  function scrollListToCurrent() {
    const cur = el.list.querySelector('.cur');
    if (cur && el.listWrap.open && el.list.scrollHeight > el.list.clientHeight + 1) {
      const rowH = cur.offsetHeight || 22, rows = Math.round(el.list.clientHeight / rowH);
      el.list.scrollTop = Math.max(0, cur.offsetTop - Math.floor(rows / 2) * rowH);
    }
  }

  function renderEclipse() {
    const e = S.eclipse;
    if (e) {
      el.kind.innerHTML = `<i style="background:${kindColor(e.type, e.kind)}"></i>${esc(eclipseKindLabel(e))}`;
      setText(el.date, longDate(e.jdUT_max));
    } else { el.kind.textContent = 'No eclipse'; el.date.textContent = ''; }
    el.fSolar.checked = S.filter.solar; el.fLunar.checked = S.filter.lunar; el.fKind.value = S.filter.kind;
    renderInfo();
    renderList();
    renderTrack();
    renderTime();
    layout();
  }

  el.prev.addEventListener('click', () => app.stepEclipse(-1));
  el.next.addEventListener('click', () => app.stepEclipse(+1));
  // (blur after a change: a focused checkbox/select would swallow the globe's keys , . arrows Space)
  el.fSolar.addEventListener('change', () => { app.setFilter({ solar: el.fSolar.checked }); el.fSolar.blur(); });
  el.fLunar.addEventListener('change', () => { app.setFilter({ lunar: el.fLunar.checked }); el.fLunar.blur(); });
  el.fKind.addEventListener('change', () => { app.setFilter({ kind: el.fKind.value }); el.fKind.blur(); });
  el.goto.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (app.gotoDate(el.gotoInput.value)) el.gotoInput.blur();
  });
  el.gotoInput.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') el.gotoInput.blur(); });
  el.now.addEventListener('click', () => app.goNow());
  el.listWrap.addEventListener('toggle', () => layout());
  function setNavCollapsed(c) {
    el.nav.classList.toggle('collapsed', c);
    el.navToggle.textContent = c ? '▸' : '▾';
    el.navToggle.setAttribute('aria-expanded', String(!c));
    layout();
  }
  el.navToggle.addEventListener('click', () => setNavCollapsed(!el.nav.classList.contains('collapsed')));
  let msgTimer = 0;
  function message(text, isErr = false) {
    clearTimeout(msgTimer);
    el.msg.textContent = text || '';
    el.msg.classList.toggle('err', !!isErr);
    if (text && isErr) msgTimer = setTimeout(() => { el.msg.textContent = ''; layout(); }, 6000);
    layout();
  }

  // ------------------------------------------------------------------------------------------ time bar
  let trackW = 0;
  const frac = (jd) => { const tl = S.timeline; return tl ? (jd - tl.start) / (tl.end - tl.start) : NaN; };
  function renderTrack() {
    el.phases.textContent = ''; el.marks.textContent = '';
    const tl = S.timeline;
    if (!tl) return;
    trackW = el.track.clientWidth || 1;
    for (const p of tl.phases) {
      if (p.from == null || p.to == null) continue;
      const d = document.createElement('div');
      d.className = p.cls;
      d.style.left = `${(100 * frac(p.from)).toFixed(3)}%`;
      d.style.width = `${(100 * (frac(p.to) - frac(p.from))).toFixed(3)}%`;
      el.phases.appendChild(d);
    }
    // labels alternate above/below when they would collide
    let lastHi = -1e9, lastLo = -1e9;
    const marks = tl.marks.slice().sort((a, b) => a.jd - b.jd);
    for (const m of marks) {
      const x = frac(m.jd) * trackW;
      const d = document.createElement('div');
      let lo = false;
      if (x - lastHi < 30) { lo = true; if (x - lastLo < 26) lo = false; }
      if (lo) lastLo = x; else lastHi = x;
      d.className = `m${m.major ? ' major' : ''}${lo ? ' lo' : ''}`;
      d.style.left = `${(100 * frac(m.jd)).toFixed(3)}%`;
      d.title = `${m.title} — ${hms(m.jd)} UT`;
      d.innerHTML = `<span>${esc(m.label)}</span>`;
      el.marks.appendChild(d);
    }
  }

  function phaseText(jd) {
    const e = S.eclipse, tl = S.timeline;
    if (!e || !tl) return '';
    const first = tl.phases[0];
    const days = (x) => { const a = Math.abs(x); return a >= 2 ? `${Math.round(a)} days` : a >= 1 / 24 ? `${Math.round(a * 24)} h` : `${Math.max(1, Math.round(a * 1440))} min`; };
    if (jd < first.from) return S.live || jd < tl.start ? `Eclipse begins in ${days(first.from - jd)}` : 'Before the eclipse';
    if (jd > first.to) return S.live || jd > tl.end ? `Eclipse ended ${days(jd - first.to)} ago` : 'Eclipse over';
    if (e.type === 'solar') {
      const sh = app.eclipseLayer.shadow;
      if (sh?.umbra?.length) return sh.umbraKind === 'annular' ? 'Annular phase on Earth now' : 'Totality on Earth now';
      return 'Partial eclipse on Earth now';
    }
    const ph = app.eclipseLayer.phase;
    return { total: 'Total lunar eclipse now', partial: 'Partial (umbral) phase now', penumbral: 'Penumbral phase now' }[ph] ?? '';
  }

  function renderTime() {
    const jd = S.jd;
    setText(el.ut, `${hms(jd)} UT`);
    setText(el.tdate, `${shortDate(jd)}${S.live ? ' · now' : ''}`);
    const p = S.hover ?? S.selected;
    if (p) {
      const nm = placeLabel(p);
      const lmt = localMeanTime(jd, p.lon);
      setText(el.local, `${nm?.name ?? ''} ${lmt.text} LMT${lmt.dayOffset ? (lmt.dayOffset > 0 ? ' (+1 d)' : ' (−1 d)') : ''}`);
    } else setText(el.local, '');
    setText(el.phase, phaseText(jd));
    const f = frac(jd);
    const out = !(f >= 0 && f <= 1);
    el.thumb.classList.toggle('out', out);
    if (!out) el.thumb.style.left = `${(f * 100).toFixed(3)}%`;
    if (!el.place.hidden && placeKey) markCardNow();
  }

  function renderPlay() {
    el.play.textContent = S.playing ? '❚❚' : '▶';
    el.play.setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
    const v = String(S.speed);
    if (![...el.speed.options].some((o) => o.value === v)) {
      const o = document.createElement('option'); o.value = v; o.textContent = `${v} min/s`; el.speed.appendChild(o);
    }
    el.speed.value = v;
  }
  el.play.addEventListener('click', () => app.togglePlay());
  el.speed.addEventListener('change', () => { app.setSpeed(el.speed.value); el.speed.blur(); });
  el.back.addEventListener('click', (ev) => app.stepTime(ev.shiftKey ? -10 : -1));
  el.fwd.addEventListener('click', (ev) => app.stepTime(ev.shiftKey ? 10 : 1));
  el.prevc.addEventListener('click', () => app.stepContact(-1));
  el.nextc.addEventListener('click', () => app.stepContact(+1));

  // dragging on the track; snaps to contact marks within 6 px
  function jdAtX(clientX) {
    const tl = S.timeline, r = el.track.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    let jd = tl.start + (tl.end - tl.start) * x / Math.max(1, r.width);
    for (const m of tl.marks) if (Math.abs(((m.jd - tl.start) / (tl.end - tl.start)) * r.width - x) < 6) jd = m.jd;
    return jd;
  }
  let dragId = null;
  el.track.addEventListener('pointerdown', (ev) => {
    if (!S.timeline || ev.button > 0) return;
    ev.preventDefault();
    dragId = ev.pointerId;
    el.track.setPointerCapture(ev.pointerId);
    el.track.classList.add('dragging');
    app.setPlaying(false);
    app.setTime(jdAtX(ev.clientX));
  });
  el.track.addEventListener('pointermove', (ev) => { if (ev.pointerId === dragId) app.setTime(jdAtX(ev.clientX)); });
  const endDrag = (ev) => {
    if (ev.pointerId !== dragId) return;
    dragId = null; el.track.classList.remove('dragging'); app.updateUrl();
  };
  el.track.addEventListener('pointerup', endDrag);
  el.track.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------------------------------------ place card
  let placeKey = '', cardRows = [];
  const lmt = (jd, lon) => { const t = localMeanTime(jd, lon); return `${t.text}${t.dayOffset ? (t.dayOffset > 0 ? '⁺¹' : '⁻¹') : ''}`; };
  function contactTable(rows, lon, altLabel) {
    cardRows = rows.map((r) => r.jd);
    return `<table class="ct"><tr><th></th><th>UT</th><th title="Local mean solar time">LMT</th><th>${altLabel}</th></tr>` +
      rows.map((r) => `<tr class="${r.max ? 'max' : ''}${r.down ? ' down' : ''}" title="${esc(r.title || '')}"><td>${r.name}</td><td>${hms(r.jd)}</td>` +
        `<td>${lmt(r.jd, lon)}</td><td>${r.alt.toFixed(0)}°${r.down ? ' ↓' : ''}</td></tr>`).join('') + '</table>';
  }
  function solarCard(lc, p) {
    const e = S.eclipse;
    if (!lc || lc.kind === 'none') return `<div class="pc-kind">No eclipse here</div><div class="pc-line">The Moon's penumbra misses this place.</div>`;
    let h = '';
    const vk = lc.visibleKind;
    const col = kindColor('solar', vk === 'none' ? 'partial' : vk);
    if (!lc.visible) {
      h += `<div class="pc-kind"><i style="background:#6d7a90"></i>Not visible — the Sun is below the horizon</div>`;
      h += `<div class="pc-line">Geometrically ${lc.kind}, magnitude ${lc.magnitude.toFixed(3)} at ${hm(lc.max.jdUT)} UT (Sun ${lc.max.alt.toFixed(0)}°).</div>`;
    } else {
      const central = vk === 'total' || vk === 'annular';
      const dur = central ? ` · ${fmtDur(lc.visibleDuration || lc.duration)}` : '';
      h += `<div class="pc-kind"><i style="background:${col}"></i>${cap(vk)} eclipse${dur}</div>`;
      if (lc.kind !== vk) h += `<div class="pc-line">The ${lc.kind} phase happens with the Sun below the horizon.</div>`;
      const vm = lc.visibleMax && lc.max.belowHorizon ? lc.visibleMax : lc.max;
      h += `<div class="pc-line">Magnitude ${vm.magnitude.toFixed(3)} · ${(100 * vm.obscuration).toFixed(vm.obscuration > 0.995 && vm.obscuration < 1 ? 1 : 0)}% of the Sun covered</div>`;
      h += `<div class="pc-line">Sun altitude ${vm.alt.toFixed(0)}° at ${lc.max.belowHorizon ? 'best visible moment' : 'maximum'}</div>`;
    }
    const c = lc.contacts, rows = [];
    const add = (name, x, max = false, title = '') => { if (x) rows.push({ name, jd: x.jdUT, alt: x.alt, down: x.belowHorizon ?? x.alt < 0, max, title }); };
    add('C1', c.C1, false, 'Partial eclipse begins'); add('C2', c.C2, false, `${cap(lc.kind)} phase begins`);
    add('Max', lc.max, true, 'Maximum eclipse'); add('C3', c.C3, false, `${cap(lc.kind)} phase ends`); add('C4', c.C4, false, 'Partial eclipse ends');
    h += contactTable(rows, p.lon, 'Sun');
    const notes = [];
    if (lc.inProgressAtSunrise && lc.sunrise) notes.push(`Sun rises eclipsed at ${hm(lc.sunrise)} UT.`);
    if (lc.inProgressAtSunset && lc.sunset) notes.push(`Sun sets eclipsed at ${hm(lc.sunset)} UT.`);
    if (lc.partialDuration) notes.push(`Partial phases last ${fmtDur(lc.partialDuration)}.`);
    if (notes.length) h += `<div class="pc-note">${notes.join(' ')}</div>`;
    const n = deltaTNote(e);
    if (n?.warn) h += `<div class="pc-note warn">Old date: times uncertain by about ±${fmtSeconds(n.sigma)} (ΔT); near the path edges even the kind of eclipse is uncertain.</div>`;
    return h;
  }
  function lunarCard(lc, p) {
    if (!lc) return '';
    let h = '';
    const map = { 'total visible': 'Totality visible', 'partial only': 'Partial phase visible', 'penumbral only': 'Only the penumbral phase visible', 'not visible': 'Not visible — the Moon is below the horizon' };
    const col = lc.visibleKind === 'none' ? '#6d7a90' : kindColor('lunar', lc.visibleKind);
    h += `<div class="pc-kind"><i style="background:${col}"></i>${esc(map[lc.visibility] ?? cap(lc.visibility))}</div>`;
    if (lc.entire) h += `<div class="pc-line">The whole eclipse is visible (Moon up from P1 to P4).</div>`;
    else if (lc.totalityEntire) h += `<div class="pc-line">All of totality is visible.</div>`;
    for (const ev of lc.events) {
      h += `<div class="pc-line">Moon${ev.type} ${hm(ev.jdUT)} UT (${lmt(ev.jdUT, p.lon)} LMT) during the ${ev.phase === 'none' ? 'eclipse' : ev.phase + ' phase'}</div>`;
    }
    if (lc.best && lc.visible) h += `<div class="pc-line">Best view ${hm(lc.best.jdUT)} UT, Moon ${lc.best.alt.toFixed(0)}° high</div>`;
    const c = lc.contacts, rows = [];
    const names = { P1: 'Penumbral eclipse begins', U1: 'Partial eclipse begins', U2: 'Totality begins', U3: 'Totality ends', U4: 'Partial eclipse ends', P4: 'Penumbral eclipse ends' };
    for (const k of ['P1', 'U1', 'U2']) if (c[k]) rows.push({ name: k, jd: c[k].jdUT, alt: c[k].alt, down: !c[k].visible, title: names[k] });
    rows.push({ name: 'Max', jd: lc.max.jdUT, alt: lc.max.alt, down: !lc.max.visible, max: true, title: 'Greatest eclipse' });
    for (const k of ['U3', 'U4', 'P4']) if (c[k]) rows.push({ name: k, jd: c[k].jdUT, alt: c[k].alt, down: !c[k].visible, title: names[k] });
    h += contactTable(rows, p.lon, 'Moon');
    const n = deltaTNote(S.eclipse);
    if (n?.warn) h += `<div class="pc-note warn">Old date: UT times and moonrise/moonset uncertain by about ±${fmtSeconds(n.sigma)} (ΔT).</div>`;
    return h;
  }
  function renderPlace() {
    const p = S.selected;
    if (!p) { el.place.hidden = true; placeKey = ''; layout(); return; }
    const nm = placeLabel(p);
    const e = S.eclipse;
    el.place.hidden = false;
    setText(el.pcName, nm?.name ?? fmtLatLon(p.lat, p.lon));
    const ll = fmtLatLon(p.lat, p.lon);
    let sub = `${nm?.country ? nm.country + ' · ' : ''}${ll}`;
    if (!nm?.name || nm.name === ll) {
      const nc = nearestCity(p.lat, p.lon, app.getCities(), 400);
      sub = nc ? `${Math.round(nc.km / 5) * 5} km from ${nc.city.name}` : 'Local circumstances';
    }
    setText(el.pcSub, sub);
    let lc = null;
    try { lc = e ? app.eclipseLayer.localInfo(p.lat, p.lon) : null; } catch (err) { console.warn(err); }
    lastNowRow = -2;
    el.pcBody.innerHTML = !e ? '<div class="pc-line">No eclipse selected.</div>'
      : e.type === 'solar' ? solarCard(lc, p) : lunarCard(lc, p);
    placeKey = `${e?.jdTT_max}|${p.lat}|${p.lon}`;
    markCardNow();
    layout();
  }
  let lastNowRow = -2;
  function markCardNow() {   // highlight the row of the most recent contact (the phase we are in)
    let k = -1;
    for (let i = 0; i < cardRows.length; i++) if (S.jd >= cardRows[i] - 0.5 / 86400) k = i;
    if (k === lastNowRow) return;
    lastNowRow = k;
    const trs = el.pcBody.querySelectorAll('table.ct tr');
    trs.forEach((tr, i) => tr.classList.toggle('now', i - 1 === k && !S.live));
  }
  el.pcClose.addEventListener('click', () => app.selectPlace(null));

  // ------------------------------------------------------------------------------------------ hover tooltip
  let tipRaf = 0, tipEv = null, tipPlace = null, tipKey = '';
  function hover(p, ev) {
    tipPlace = p; tipEv = ev;
    renderTime();
    if (!p || !ev || ev.pointerType === 'touch' || app.controls.dragging) { hideTip(); return; }
    if (!tipRaf) tipRaf = requestAnimationFrame(drawTip);
  }
  function hideTip() { el.tip.hidden = true; tipKey = ''; }
  function drawTip() {
    tipRaf = 0;
    const p = tipPlace, ev = tipEv;
    if (!p || !ev) { hideTip(); return; }
    const key = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}|${S.eclipse?.jdTT_max}|${p.city?.name ?? ''}`;
    if (key !== tipKey) {
      tipKey = key;
      const nm = placeLabel(p.city ? { ...p, name: p.city.name } : p);
      let line = '';
      const e = S.eclipse;
      if (e) {
        let lc = null;
        try { lc = app.eclipseLayer.localInfo(p.lat, p.lon); } catch { lc = null; }
        if (e.type === 'solar') {
          if (!lc || lc.kind === 'none') line = 'No eclipse here';
          else if (!lc.visible) line = 'Sun below the horizon';
          else if (lc.visibleKind === 'total' || lc.visibleKind === 'annular') line = `<span class="k">${cap(lc.visibleKind)}</span> · ${fmtDur(lc.visibleDuration || lc.duration)} · max ${hm(lc.max.jdUT)} UT`;
          else { const vm = lc.visibleMax ?? lc.max; line = `<span class="k">Partial</span> · ${(100 * vm.obscuration).toFixed(0)}% covered · max ${hm(vm.jdUT)} UT`; }
        } else if (lc) {
          line = lc.visible ? `<span class="k">${cap(lc.visibility)}</span>${lc.entire ? ' · entire eclipse' : lc.events.length ? ` · Moon${lc.events[0].type} ${hm(lc.events[0].jdUT)} UT` : ''}` : 'Moon below the horizon';
        }
      }
      el.tip.innerHTML = `<b>${esc(nm?.name ?? '')}</b>${line ? '<br>' + line : ''}`;
    }
    el.tip.hidden = false;
    const w = el.tip.offsetWidth, h = el.tip.offsetHeight;
    let x = ev.clientX + 16, y = ev.clientY + 16;
    if (x + w > window.innerWidth - 6) x = ev.clientX - w - 12;
    if (y + h > window.innerHeight - 6) y = ev.clientY - h - 12;
    el.tip.style.left = `${Math.max(4, x)}px`; el.tip.style.top = `${Math.max(4, y)}px`;
  }

  // ------------------------------------------------------------------------------------------ help + keys
  let helpReturn = null;
  function setHelp(open) {
    if (open === !el.help.hidden) return;
    el.help.hidden = !open;
    if (open) { helpReturn = document.activeElement; el.helpClose.focus({ preventScroll: true }); hideTip(); }
    else if (helpReturn && helpReturn.focus && helpReturn !== document.body) { helpReturn.blur?.(); helpReturn = null; }
  }
  el.helpBtn.addEventListener('click', () => setHelp(true));
  el.helpClose.addEventListener('click', () => setHelp(false));
  el.help.addEventListener('click', (ev) => { if (ev.target === el.help) setHelp(false); });
  for (const ev of ['wheel', 'pointerdown']) el.help.addEventListener(ev, (e) => e.stopPropagation());

  window.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isTyping(ev.target)) return;
    const k = ev.key;
    if (k === ' ' || k === 'Spacebar') {
      if (!el.help.hidden) return;
      ev.preventDefault();
      if (!ev.repeat) app.togglePlay();
    } else if (k === 'h' || k === 'H' || k === '?') {
      ev.preventDefault();
      setHelp(el.help.hidden);
    } else if (k === 'Escape') {
      if (!el.help.hidden) setHelp(false);
      else if (S.selected) app.selectPlace(null);
    }
  }, true);

  // ------------------------------------------------------------------------------------------ layout
  let lastLayoutKey = '', svCramped = false;
  function rectOf(node, pad = 4) {
    if (!node || node.hidden || node.offsetParent === null && getComputedStyle(node).position !== 'fixed') return null;
    const r = node.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    return [r.left - pad, r.top - pad, r.right + pad, r.bottom + pad].map(Math.round);
  }
  /** Size dependent placement: time bar height, sky panels around the nav/time bar on narrow screens, max heights,
   *  and the panel rectangles that the city labels must avoid. Cheap; safe to call often. */
  function layout() {
    const W = window.innerWidth, H = window.innerHeight, narrow = W <= NARROW;
    const root = document.documentElement;
    const svRoot = app.skyViews?.root;
    const tbH = el.tb.offsetHeight;
    root.style.setProperty('--tb-h', `${tbH}px`);
    const gap = narrow ? 6 : 10;
    const navTop = el.nav.getBoundingClientRect().top, navB = el.nav.getBoundingClientRect().bottom;
    const stackTop = el.place.hidden ? H - tbH - gap : el.place.getBoundingClientRect().top;   // top of place card / time bar
    if (svRoot) {
      // sky panels: wide → right column (Moon at the bottom right, beside the time bar);
      // narrow → stacked at the right just above the place card / time bar, below the navigation panel
      if (narrow) {
        const { sun, moon } = app.skyViews.panels;
        const moonBottom = H - stackTop + gap;
        const moonTop = H - moonBottom - moon.offsetHeight;
        const sunTop = Math.max(Math.round(navB + gap), Math.round(moonTop - gap - sun.offsetHeight));
        svRoot.style.setProperty('--sv-top', `${sunTop}px`);
        // no room between the expanded navigation panel and the place card: hide the sky views for now
        svCramped = sunTop + sun.offsetHeight > moonTop - gap + 1;
        svRoot.style.visibility = svCramped ? 'hidden' : '';
        svRoot.style.setProperty('--sv-bottom', `${Math.round(moonBottom)}px`);
        svRoot.style.setProperty('--sv-right', '6px');
      } else {
        svCramped = false; svRoot.style.visibility = '';
        svRoot.style.setProperty('--sv-top', '10px');
        svRoot.style.setProperty('--sv-bottom', '10px');
        svRoot.style.setProperty('--sv-right', '10px');
      }
      root.style.setProperty('--sv-size', `${app.skyViews.size || 200}px`);
    }
    // nav max height: above the place card / time bar
    const maxNav = Math.max(120, Math.round((narrow ? Math.min(H * 0.62, stackTop - gap) : stackTop - gap) - navTop));
    el.nav.style.maxHeight = `${maxNav}px`;
    // the eclipse list takes what is left (scrolls inside, whole rows), the rest of the panel keeps its natural height
    if (el.listWrap.open && !el.nav.classList.contains('collapsed')) {
      const body = el.nav.querySelector('.nav-body');
      const rest = el.nav.offsetHeight - body.clientHeight + body.scrollHeight - el.list.offsetHeight;
      const rowH = el.list.firstElementChild?.offsetHeight || 22;
      const rows = Math.max(3, Math.min(11, Math.floor((maxNav - rest - 2) / rowH)));
      const want = rows * rowH;
      if (Math.abs(parseFloat(el.list.style.maxHeight || '0') - want) > 0.5) { el.list.style.maxHeight = `${want}px`; scrollListToCurrent(); }
    }
    const rects = [rectOf(el.nav), rectOf(el.tb), rectOf(el.place)];
    if (svRoot && app.skyViews.visible && !svCramped) for (const pnl of Object.values(app.skyViews.panels)) rects.push(rectOf(pnl));
    const list = rects.filter(Boolean);
    const key = `${W}x${H}|${list.map((r) => r.join(',')).join(';')}`;
    if (key !== lastLayoutKey) {
      const resized = !lastLayoutKey || lastLayoutKey.split('|')[0] !== `${W}x${H}`;
      lastLayoutKey = key;
      app.labels.setReserved(list);
      if (resized || el.track.clientWidth !== trackW) renderTrack();
      app.touch();
    }
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => layout()) : null;
  if (ro) {
    for (const n of [el.nav, el.tb, el.place]) ro.observe(n);
    if (app.skyViews) for (const pnl of Object.values(app.skyViews.panels)) ro.observe(pnl);
  }

  renderPlay();
  return {
    renderEclipse, renderTime, renderPlace, renderPlay, layout, message, hover, hideTip, setNavCollapsed,
    setHelp, get helpOpen() { return !el.help.hidden; },
    get reserved() { return app.labels.reserved; },
  };
}
