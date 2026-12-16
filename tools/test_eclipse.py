#!/usr/bin/env python3
"""Headless-Chrome checks for js/eclipse-layer.js + the per-pixel eclipse shading in js/globe.js (task 6).
python3 tools/test_eclipse.py [--out /tmp/eclipse-shots/eclipse]
Checks: ?eclipse= selection, layer parts visible, shader dimming (umbra dark, penumbra partly dimmed, outside
unchanged — read back from the WebGL canvas with the shading on/off), shadow follows setTime, outlines hidden
outside P1..P4, localInfo, partial-only and non-central eclipses, no long segments (±180° / pole streaks),
setVisibleParts, setEclipse(null), lunar stub, timings, no console errors.
"""
import argparse, json, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent

HELPERS_JS = r"""
async () => {
  const A = window.eclipseApp;
  window.__solar = await import('./js/astro/solar.js');
  window.__bess = await import('./js/astro/besselian.js');
  // mean RGB of a 5×5 block around a surface point, rendered now (same task → drawing buffer still valid)
  window.__px = (lat, lon) => {
    const v = A.globe.latLonToVector3(lat, lon, 1).project(A.camera);
    const gl = A.renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const x = Math.round((v.x + 1) / 2 * W) - 2, y = Math.round((v.y + 1) / 2 * H) - 2;
    A.renderer.render(A.scene, A.camera);
    const buf = new Uint8Array(100); gl.readPixels(x, y, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    let s = 0; for (let i = 0; i < 100; i += 4) s += buf[i] + buf[i + 1] + buf[i + 2];
    return s / 75;
  };
  // brightness with the eclipse shading on / off at each point (other layer parts hidden)
  window.__ratio = (pts) => {
    const L = A.eclipseLayer, keep = L.visibleParts, off = {};
    for (const k of Object.keys(keep)) off[k] = false;
    A.labels.setVisible(false);
    L.setVisibleParts({ ...off, shadow: true });
    const on = pts.map(([la, lo]) => window.__px(la, lo));
    L.setVisibleParts({ ...off, shadow: false });
    const no = pts.map(([la, lo]) => window.__px(la, lo));
    L.setVisibleParts(keep); A.labels.setVisible(true);
    return pts.map((p, i) => ({ p, on: on[i], off: no[i], ratio: on[i] / Math.max(no[i], 1), obsc: window.__obsc(p[0], p[1]) }));
  };
  // instantaneous obscuration at a place for the globe's current time (same formula as the shader, in double)
  window.__obsc = (lat, lon) => {
    const { obscurationFromRadii } = window.__solar, { SUN_RADIUS_ER, K1, EARTH_E2 } = window.__bess;
    const sm = A.globe.sunMoon, f = Math.PI / 180, cl = Math.cos(lat * f), sl = Math.sin(lat * f);
    const N = 1 / Math.sqrt(1 - EARTH_E2 * sl * sl);
    const P = [N * cl * Math.cos(lon * f), N * cl * Math.sin(lon * f), N * (1 - EARTH_E2) * sl];
    const s = sm.sun.map((v, i) => v - P[i]), m = sm.moon.map((v, i) => v - P[i]);
    const ls = Math.hypot(...s), lm = Math.hypot(...m);
    const c = [s[1] * m[2] - s[2] * m[1], s[2] * m[0] - s[0] * m[2], s[0] * m[1] - s[1] * m[0]];
    const sep = Math.atan2(Math.hypot(...c), s[0] * m[0] + s[1] * m[1] + s[2] * m[2]);
    const rs = SUN_RADIUS_ER / ls, rm = K1 / lm;
    return sep >= rs + rm ? 0 : sep <= rm - rs ? 1 : obscurationFromRadii(rs, rm, sep);
  };
  // longest segment (scene units = Earth radii) of every visible line object of the layer
  window.__segs = () => {
    const out = {};
    for (const [k, o] of Object.entries(A.eclipseLayer.lines)) {
      const a = o.geometry.attributes.instanceStart;
      if (!o.visible || !a) { out[k] = null; continue; }
      const d = a.data.array; let mx = 0, n = 0;
      for (let i = 0; i + 5 < d.length; i += 6, n++) mx = Math.max(mx, Math.hypot(d[i] - d[i + 3], d[i + 1] - d[i + 4], d[i + 2] - d[i + 5]));
      out[k] = { n, max: mx };
    }
    return out;
  };
  window.__vis = () => {
    const L = A.eclipseLayer, o = { zone: L.zone.visible, marker: L.marker.visible, labels: L.labels.visible };
    for (const [k, l] of Object.entries(L.lines)) o[k] = l.visible;
    return o;
  };
  return true;
}
"""

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

fails = 0
def check(name, cond, info=''):
    global fails
    print(('OK   ' if cond else 'FAIL ') + name, info)
    if not cond: fails += 1

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default='/tmp/eclipse-shots/eclipse'); a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'],
                           cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    chrome = os.environ.get('CHROME') or shutil.which('google-chrome')
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(executable_path=chrome, headless=True, args=[
                '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = br.new_page(viewport={'width': 1000, 'height': 700})
            errors = []
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.on('pageerror', lambda e: errors.append(str(e)))

            def load(q):
                page.goto(f'http://127.0.0.1:{port}/index.html?{q}')
                page.wait_for_selector('html[data-ready="1"]', timeout=60000)
                page.evaluate(HELPERS_JS)

            # ---------------------------------------------------------------- 2024-04-08 total
            load('eclipse=2024-04-08')
            r = page.evaluate("""() => { const A = eclipseApp, e = A.eclipse, g = A.eclipseLayer.geometry;
              return { kind: e.kind, jd: e.jdUT_max, now: A.globe.jdUT, lat: e.lat, lon: e.lon, cam: { ...A.controls.cam },
                       dur: g.greatest.duration, width: g.greatest.width, vis: __vis(),
                       on: A.globe.uniforms.eclipseOn.value }; }""")
            check('?eclipse=2024-04-08 selects the total eclipse', r['kind'] == 'total')
            check('time = greatest eclipse', abs(r['now'] - r['jd']) * 86400 < 1)
            check('camera looks at the greatest-eclipse point', abs(r['cam']['lat'] - r['lat']) < 0.01 and abs(r['cam']['lon'] - r['lon']) < 0.01)
            check('greatest duration / width (4m28s, 197.5 km)', abs(r['dur'] - 268) < 1.5 and abs(r['width'] - 197.5) < 1.5,
                  f"{r['dur']:.1f} s {r['width']:.1f} km")
            v = r['vis']
            check('band, central line, limits, partial outline, contours, marker, shadow outlines visible',
                  all(v[k] for k in ('zone', 'marker', 'centralLine', 'umbraLimits', 'penumbra', 'contours', 'umbraNow', 'penumbraNow')), json.dumps(v))
            check('globe eclipse shading switched on', r['on'] == 1)
            page.screenshot(path=os.path.join(a.out, '2024-04-08_max.png'))

            # shader dimming: umbra (greatest point), deep penumbra, light penumbra, outside the penumbra
            # (pixel values are sRGB-encoded: with exponent 2.2 the encoded ratio is ≈ 1 − obscuration)
            pts = [[25.29, -104.15], [33.0, -97.0], [35.0, -115.0], [38.0, -80.0], [-12.0, -55.0]]
            rr = page.evaluate('(p) => __ratio(p)', pts)
            for x in rr: print('     ', x['p'], f"obscuration {x['obsc']:.3f}  on {x['on']:.1f} off {x['off']:.1f} ratio {x['ratio']:.3f}")
            check('umbra is near-dark (< 15 % of normal daylight)', rr[0]['obsc'] == 1 and rr[0]['ratio'] < 0.15 and rr[0]['on'] < 25)
            for x in rr[1:4]:
                check(f"penumbra {x['p']}: obscuration {x['obsc']:.2f} → brightness ≈ 1 − obscuration", 0.05 < x['obsc'] < 0.95 and abs(x['ratio'] - (1 - x['obsc'])) < 0.15, f"{x['ratio']:.3f}")
            check('outside the penumbra unchanged', rr[4]['obsc'] == 0 and abs(rr[4]['ratio'] - 1) < 0.03)

            # shadow follows the time
            r = page.evaluate("""() => { const A = eclipseApp, e = A.eclipse; A.setTime(e.jdUT_max - 30 / 1440);
              const s = A.eclipseLayer.shadow; return { axis: s.axis, inRange: s.inRange, umbra: s.umbra.length, vis: __vis() }; }""")
            check('setTime(max − 30 min): axis moved SW (16.6°N 112.2°W)', abs(r['axis']['lat'] - 16.62) < 0.05 and abs(r['axis']['lon'] + 112.17) < 0.05, json.dumps(r['axis']))
            check('outlines visible at max − 30 min', r['vis']['umbraNow'] and r['vis']['penumbraNow'])
            rr = page.evaluate('(p) => __ratio(p)', [[16.62, -112.17], [25.29, -104.15]])
            check('the dark spot moved with the umbra', rr[0]['ratio'] < 0.15 and rr[1]['ratio'] > rr[0]['ratio'] + 0.05,
                  f"{rr[0]['ratio']:.3f} {rr[1]['ratio']:.3f}")
            page.screenshot(path=os.path.join(a.out, '2024-04-08_minus30.png'))
            r = page.evaluate("""() => { const A = eclipseApp, e = A.eclipse, t = A.eclipseLayer.model.times;
              A.setTime(t.P1 - 0.01); const v1 = __vis(), on = A.globe.uniforms.eclipseOn.value;
              A.setTime(e.jdUT_max); return { v1, inRange: A.eclipseLayer.shadow.inRange, on }; }""")
            check('outlines hidden before P1', not r['v1']['umbraNow'] and not r['v1']['penumbraNow'])

            # local circumstances
            r = page.evaluate("""() => { const lc = eclipseApp.eclipseLayer.localInfo(32.7767, -96.797);
              const ny = eclipseApp.eclipseLayer.localInfo(40.7128, -74.006), syd = eclipseApp.eclipseLayer.localInfo(-33.87, 151.21);
              return { kind: lc.kind, dur: lc.duration, ny: ny.kind, nyMag: ny.magnitude, syd: syd.visibleKind, sydVis: syd.visible }; }""")
            check('localInfo Dallas: total, 3m51s', r['kind'] == 'total' and abs(r['dur'] - 231.3) < 1, f"{r['dur']:.1f} s")
            check('localInfo New York partial 0.91; Sydney (night) not visible', r['ny'] == 'partial' and abs(r['nyMag'] - 0.91) < 0.01 and r['syd'] == 'none' and not r['sydVis'])

            # setVisibleParts
            r = page.evaluate("""() => { const L = eclipseApp.eclipseLayer; L.setVisibleParts({ contours: false, band: false });
              const v = __vis(); L.setVisibleParts({ contours: true, band: true }); return { v, back: __vis() }; }""")
            check('setVisibleParts hides contours + band and restores them',
                  not r['v']['contours'] and not r['v']['zone'] and not r['v']['labels'] and r['back']['contours'] and r['back']['zone'])

            # segment lengths (no chords through the globe / streaks)
            s = page.evaluate('() => __segs()')
            worst = max(x['max'] for x in s.values() if x)
            check('2024: no long line segments (≤ 0.02 ER ≈ 1.1°)', worst < 0.02, f'{worst:.4f}')

            # timing
            r = page.evaluate("""async () => { const A = eclipseApp, L = A.eclipseLayer, e = A.eclipse;
              const m = await import('./js/astro/eclipse-search.js'), T = await import('./js/astro/time.js');
              const list = m.findEclipses(T.jdFromCalendar(2019, 1, 1), T.jdFromCalendar(2028, 1, 1), { lunar: false });
              let worst = 0; for (const x of list) { const t0 = performance.now(); L.setEclipse(x); worst = Math.max(worst, performance.now() - t0); }
              L.setEclipse(e); let t0 = performance.now();
              for (let i = 0; i < 200; i++) L.setTime(e.jdUT_max + (i - 100) / 1440);
              const st = (performance.now() - t0) / 200; A.setTime(e.jdUT_max); return { n: list.length, worst, st }; }""")
            check(f"setEclipse (geometry + lines) for {r['n']} eclipses 2019–2027 < 150 ms", r['worst'] < 150, f"worst {r['worst']:.1f} ms")
            check('setTime (shadowAt + outlines) < 5 ms', r['st'] < 5, f"{r['st']:.2f} ms")

            # setEclipse(null) and the lunar stub
            r = page.evaluate("""async () => { const A = eclipseApp, L = A.eclipseLayer, e = A.eclipse;
              L.setEclipse(null); const v0 = __vis(), info0 = L.localInfo(30, -100);
              const m = await import('./js/astro/eclipse-search.js');
              const lunar = m.nextEclipse(e.jdUT_max, { solar: false }); L.setEclipse(lunar); A.setTime(lunar.jdUT_max);
              const v1 = __vis(), info1 = L.localInfo(30, -100), kind = L.eclipse?.type;
              const lv = { zone: L.lunar.zone.visible, marker: L.lunar.moonMarker.visible, labels: L.lunar.labels.visible,
                curves: Object.values(L.lunar.lines).filter((l) => l.visible).length };
              L.setEclipse(e); A.setTime(e.jdUT_max);
              const lunarOff = L.lunar.zone.visible || L.lunar.moonMarker.visible || Object.values(L.lunar.lines).some((l) => l.visible);
              return { v0, info0, v1, info1: info1 && { visibility: info1.visibility }, kind, lv, lunarOff, back: __vis() }; }""")
            check('setEclipse(null) hides everything', not any(r['v0'].values()) and r['info0'] is None, json.dumps(r['v0']))
            check('lunar eclipse: no solar parts', r['kind'] == 'lunar' and not any(r['v1'].values()))
            check('lunar eclipse: lunar zone, Moon icon, labels and contact curves shown; localInfo', r['lv']['zone'] and r['lv']['marker'] and r['lv']['labels'] and r['lv']['curves'] >= 2 and r['info1'] and r['info1']['visibility'], json.dumps(r['lv']))
            check('re-selecting the solar eclipse hides the lunar parts', not r['lunarOff'])
            check('re-selecting the solar eclipse restores the parts', r['back']['zone'] and r['back']['centralLine'])

            # ---------------------------------------------------------------- 2025-03-29 partial
            load('eclipse=2025-03-29')
            r = page.evaluate("() => ({ kind: eclipseApp.eclipse.kind, vis: __vis(), segs: __segs() })")
            v = r['vis']
            check('2025-03-29 partial: no band / central line / umbral limits', r['kind'] == 'partial' and not v['zone'] and not v['centralLine'] and not v['umbraLimits'] and not v['umbraNow'])
            check('2025-03-29 partial: partial-zone outline + contours + penumbra outline', v['penumbra'] and v['contours'] and v['penumbraNow'])
            worst = max(x['max'] for x in r['segs'].values() if x)
            check('2025-03-29: no long line segments', worst < 0.02, f'{worst:.4f}')
            page.screenshot(path=os.path.join(a.out, '2025-03-29.png'))

            # ---------------------------------------------------------------- ±180° and poles
            for q, name in (('eclipse=2016-03-09&view=10,175', '2016-03-09 (crosses 180°)'),
                            ('eclipse=2021-06-10&view=75,-40', '2021-06-10 (near the N pole)'),
                            ('eclipse=2021-12-04&view=-70,-30', '2021-12-04 (Antarctica)'),
                            ('eclipse=2014-04-29&view=-60,130', '2014-04-29 (non-central annular)'),
                            ('eclipse=2023-04-20&view=-15,120', '2023-04-20 (hybrid)')):
                load(q)
                r = page.evaluate("() => ({ kind: eclipseApp.eclipse.kind, central: eclipseApp.eclipse.central, segs: __segs(), vis: __vis() })")
                worst = max(x['max'] for x in r['segs'].values() if x)
                check(f'{name}: {r["kind"]}, no long line segments', worst < 0.02, f'{worst:.4f}')
                page.screenshot(path=os.path.join(a.out, q.split('&')[0].split('=')[1] + '.png'))

            # ---------------------------------------------------------------- lunar (task 7)
            load('eclipse=2025-03-14&view=20,-25&d=3.6')
            r = page.evaluate("""async () => { const A = eclipseApp, L = A.eclipseLayer, e = A.eclipse, lu = L.lunar;
              const segs = {}; for (const [k, o] of Object.entries(lu.lines)) { const a = o.geometry.attributes.instanceStart;
                if (!o.visible || !a) continue; const d = a.data.array; let mx = 0;
                for (let i = 0; i + 5 < d.length; i += 6) mx = Math.max(mx, Math.hypot(d[i] - d[i + 3], d[i + 1] - d[i + 4], d[i + 2] - d[i + 5])); segs[k] = mx; }
              const cph = L.localInfo(55.676, 12.568);
              // Moon-up tint: brightness with the lunar overlay on/off (labels hidden)
              A.labels.setVisible(false); const keep = L.visibleParts;
              const pts = [[10, -60], [30, 80]];
              const on = pts.map(([a, b]) => __px(a, b)); L.setVisibleParts({ moonUp: false, riseSetZone: false, contactCurves: false, moonMarker: false });
              const off = pts.map(([a, b]) => __px(a, b)); L.setVisibleParts(keep); A.labels.setVisible(true);
              const phaseMax = L.phase; A.setTime(L.model.contacts.U1 + 1 / 1440); const phaseU1 = L.phase, icon1 = L.shadow.phase;
              A.setTime(L.model.contacts.P1 - 0.02); const phaseBefore = L.phase; A.setTime(e.jdUT_max);
              const m = await import('./js/astro/eclipse-search.js'), T = await import('./js/astro/time.js');
              const list = m.findEclipses(T.jdFromCalendar(2019, 1, 1), T.jdFromCalendar(2028, 1, 1), { solar: false });
              let worst = 0; for (const x of list) { const t0 = performance.now(); L.setEclipse(x); worst = Math.max(worst, performance.now() - t0); }
              L.setEclipse(e); let t0 = performance.now(); for (let i = 0; i < 200; i++) L.setTime(e.jdUT_max + (i - 100) / 1440);
              const st = (performance.now() - t0) / 200; A.setTime(e.jdUT_max);
              return { type: e.type, kind: e.kind, phaseMax, phaseU1, icon1, phaseBefore, segs, n: list.length, worst, st,
                cph: { vis: cph.visibility, ev: cph.events.map((x) => x.type + ':' + x.phase) }, on, off }; }""")
            check('?eclipse=2025-03-14 selects the total lunar eclipse', r['type'] == 'lunar' and r['kind'] == 'total')
            check('lunar phase at max / after U1 / before P1', r['phaseMax'] == 'total' and r['phaseU1'] == 'partial' and r['icon1'] == 'partial' and r['phaseBefore'] == 'none',
                  f"{r['phaseMax']} {r['phaseU1']} {r['phaseBefore']}")
            check('six contact curves, no long segments', len(r['segs']) == 6 and max(r['segs'].values()) < 0.02, json.dumps(r['segs']))
            check('localInfo Copenhagen: partial only, moonset during the partial phase', r['cph']['vis'] == 'partial only' and r['cph']['ev'] == ['set:partial'], json.dumps(r['cph']))
            check('Moon-up region tinted (brighter), Moon-down region unchanged', r['on'][0] > r['off'][0] + 2 and abs(r['on'][1] - r['off'][1]) < 1.5,
                  f"on {r['on']} off {r['off']}")
            check(f"lunar setEclipse for {r['n']} eclipses 2019–2027 < 150 ms", r['worst'] < 150, f"worst {r['worst']:.1f} ms")
            check('lunar setTime < 5 ms', r['st'] < 5, f"{r['st']:.2f} ms")
            page.screenshot(path=os.path.join(a.out, 'lunar-2025-03-14.png'))
            load('eclipse=next&type=lunar')
            r = page.evaluate("() => ({ type: eclipseApp.eclipse.type, after: eclipseApp.eclipse.jdUT_max > Date.now() / 86400000 + 2440587.5 })")
            check('?eclipse=next&type=lunar', r['type'] == 'lunar' and r['after'])
            load('eclipse=next&type=solar')
            check('?eclipse=next&type=solar', page.evaluate("() => eclipseApp.eclipse.type") == 'solar')

            check('no console errors', not errors, '\n'.join(errors[:5]))
            br.close()
    finally:
        srv.terminate()
    print(f'\n{"ALL OK" if not fails else f"{fails} FAILED"}  (screenshots in {a.out})')
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
