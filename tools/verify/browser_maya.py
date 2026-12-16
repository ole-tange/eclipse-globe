#!/usr/bin/env python3
"""Task 9 end-to-end sanity pass in headless Chrome for a Maya-era solar eclipse (verification only).

  python3 tools/verify/browser_maya.py [--out DIR]

Loads index.html with the total solar eclipse of AD 797 Aug 26 (Julian) — path across Veracruz, Chiapas and
Guatemala, Palenque just outside the path (magnitude 0.984) — and checks in the page:
  * the page found that eclipse (kind, γ, ΔT ≈ 49 min with σ ≈ 80 s) and shows the ΔT-uncertainty note;
  * globe.subsolar (what the day/night shader uses) equals sun.js subsolarPoint(jdUT, deltaT(jdUT));
  * the eclipse layer's local circumstances at Palenque equal solar.js localCircumstances;
  * no console errors.
Screenshots: <out>/maya-0797-08-26-*.png.
"""
import argparse, os, re, socket, subprocess, sys, time, shutil, json
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

CHECK_JS = r"""
async () => {
  const app = window.eclipseApp;
  const T = await import('./js/astro/time.js');
  const SUN = await import('./js/astro/sun.js');
  const SOL = await import('./js/astro/solar.js');
  const g = app.globe;
  const jd = g.jdUT;
  const dT = T.deltaT(jd);
  const ss = SUN.subsolarPoint(jd, dT);
  const e = app.eclipseLayer.eclipse;
  const L = SOL.localCircumstances(e, 17.484, -92.046);
  const li = app.eclipseLayer.localInfo(17.484, -92.046);
  return {
    jd, date: T.formatDisplayDate(jd), dT, sigma: T.deltaTUncertainty(jd),
    globeSubsolar: {lat: g.subsolar.lat, lon: g.subsolar.lon}, subsolar: {lat: ss.lat, lon: ss.lon},
    eclipse: {kind: e.kind, gamma: e.gamma, mag: e.magnitude, lat: e.lat, lon: e.lon, deltaT: e.deltaT, sigma: e.deltaTsigma,
              date: T.formatDisplayDate(e.jdUT_max)},
    palenque: {kind: L.visibleKind, mag: L.magnitude, max: T.formatDisplayDate(L.max.jdUT, {seconds: true}), alt: L.max.alt},
    layerPalenque: li ? {kind: li.visibleKind, mag: li.magnitude} : null,
    info: (document.getElementById('info') || {}).innerText || '',
  };
}
"""

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='/mnt/project-files/eclipse-screens/task9')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'],
                           cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    chrome = os.environ.get('CHROME') or shutil.which('google-chrome')
    fails = 0
    def check(name, ok, detail=''):
        nonlocal fails
        fails += 0 if ok else 1
        print(('PASS ' if ok else 'FAIL ') + name + ('  ' + detail if detail else ''))
    shots = [('greatest', 'eclipse=0797-08-26&type=solar&view=17.5,-93&d=2.4&place=17.484,-92.046'),
             ('palenque-max', 'eclipse=0797-08-26&type=solar&offset=20.5&view=17.0,-92.5&d=1.6&place=17.484,-92.046'),
             ('tuxtla-totality', 'eclipse=0797-08-26&type=solar&offset=20.0&view=16.9,-93.0&d=1.35&place=16.75,-93.12')]
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=chrome, headless=True, args=[
                '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = browser.new_page(viewport={'width': 1400, 'height': 900})
            logs = []
            page.on('console', lambda m: logs.append((m.type, m.text)))
            page.on('pageerror', lambda e: logs.append(('pageerror', str(e))))
            for name, q in shots:
                logs.clear()
                page.goto(f'http://127.0.0.1:{port}/index.html?{q}')
                page.wait_for_selector('html[data-ready="1"]', timeout=90000)
                page.wait_for_timeout(800)
                path = os.path.join(a.out, f'maya-0797-08-26-{name}.png')
                page.screenshot(path=path)
                print('saved', path)
                r = page.evaluate(CHECK_JS)
                print(json.dumps({k: v for k, v in r.items() if k != 'info'}, indent=1))
                print('info text:', r['info'].replace('\n', ' | ')[:400])
                e = r['eclipse']
                check(f'[{name}] eclipse is the AD 797 total', e['kind'] == 'total' and abs(e['gamma'] - 0.2555) < 1e-3, e['date'])
                check(f'[{name}] ΔT ≈ 49 min, σ ≈ 80 s', abs(e['deltaT'] - 2957) < 5 and 60 < e['sigma'] < 100,
                      f"{e['deltaT']:.0f} s ± {e['sigma']:.0f} s")
                dlat = abs(r['globeSubsolar']['lat'] - r['subsolar']['lat'])
                dlon = abs((r['globeSubsolar']['lon'] - r['subsolar']['lon'] + 540) % 360 - 180)
                check(f'[{name}] globe subsolar point = subsolarPoint(jd, ΔT)', dlat < 1e-6 and dlon < 1e-6,
                      f"{r['globeSubsolar']['lat']:.4f}, {r['globeSubsolar']['lon']:.4f}")
                p, lp = r['palenque'], r['layerPalenque']
                check(f'[{name}] layer localInfo(Palenque) = localCircumstances', lp is not None and lp['kind'] == p['kind'] and abs(lp['mag'] - p['mag']) < 1e-9,
                      f"{p['kind']} {p['mag']:.4f} max {p['max']} Sun {p['alt']:.0f}°")
                check(f'[{name}] ΔT note shown', 'ΔT' in r['info'] and ('±' in r['info']), '')
                errs = [t for k, t in logs if k in ('error', 'pageerror')]
                check(f'[{name}] no console errors', not errs, '; '.join(errs)[:300])
                txt = page.evaluate("() => document.body.innerText")
                check(f'[{name}] readouts show clock times on Julian dates', not re.search(r'max \(Julian\)|C1 \(Julian\)', txt), '')
            browser.close()
    finally:
        srv.terminate()
    print('failures:', fails)
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
