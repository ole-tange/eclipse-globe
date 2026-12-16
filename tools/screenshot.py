#!/usr/bin/env python3
"""Screenshot the eclipse globe in headless Chromium (Playwright) and run in-page checks.

Usage:
  python3 tools/screenshot.py [--out DIR] [--size 1200x800] [--checks] QUERY [QUERY ...]
  e.g. python3 tools/screenshot.py --checks "t=2024-03-20T12:00Z&debug=1" "t=2024-06-21T12:00Z"
Each QUERY is appended to index.html?... ; the PNG name is derived from it.
Serves the project with `python3 -m http.server` on a free port. Uses $CHROME (or
/usr/bin/google-chrome if present, else Playwright's bundled chromium) with SwiftShader WebGL.
--checks: raycasts the globe mesh at known lat/lon and compares the hit UV with the
equirectangular expectation, and prints the subsolar point.
"""
import argparse, os, re, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent

CHECK_JS = r"""
() => {
  const { THREE, globe } = window.eclipseApp;
  const ray = new THREE.Raycaster();
  const out = [];
  for (const [name, lat, lon] of [['Greenwich',51.48,0],['Tokyo',35.68,139.69],['New York',40.71,-74.01],
       ['Sydney',-33.87,151.21],['Quito',-0.18,-78.47],['Anchorage',61.22,-149.9],['near N pole',89,45],['lon 179.5',0,179.5],['lon -179.5',0,-179.5]]) {
    const p = globe.latLonToVector3(lat, lon, 3);
    ray.set(p, p.clone().negate().normalize());
    const hit = ray.intersectObject(globe.mesh)[0];
    const back = globe.vector3ToLatLon(hit.point);
    const eu = (lon + 180) / 360, ev = (lat + 90) / 180;
    out.push({ name, lat, lon, uv: [hit.uv.x, hit.uv.y], expectUv: [eu, ev],
      uvErr: Math.max(Math.abs(hit.uv.x - eu), Math.abs(hit.uv.y - ev)), back: [back.lat, back.lon] });
  }
  return { checks: out, subsolar: globe.subsolar, sunDir: globe.getSunDirection().toArray() };
}
"""

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('queries', nargs='+')
    ap.add_argument('--out', default='/tmp/eclipse-shots')
    ap.add_argument('--size', default='1200x800')
    ap.add_argument('--checks', action='store_true')
    a = ap.parse_args()
    w, h = map(int, a.size.split('x'))
    os.makedirs(a.out, exist_ok=True)
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'],
                           cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    chrome = os.environ.get('CHROME') or (shutil.which('google-chrome') or None)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=chrome, headless=True, args=[
                '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = browser.new_page(viewport={'width': w, 'height': h})
            logs = []
            page.on('console', lambda m: logs.append(f'[{m.type}] {m.text}'))
            page.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
            for q in a.queries:
                logs.clear()
                url = f'http://127.0.0.1:{port}/index.html?{q}'
                page.goto(url)
                try:
                    page.wait_for_selector('html[data-ready="1"]', timeout=60000)
                except Exception:
                    print('!! page never became ready:', url)
                page.wait_for_timeout(300)
                name = re.sub(r'[^A-Za-z0-9._-]+', '_', q).strip('_') or 'default'
                path = os.path.join(a.out, name + '.png')
                page.screenshot(path=path)
                print('saved', path)
                if a.checks:
                    r = page.evaluate(CHECK_JS)
                    ss = r['subsolar']
                    print(f"  subsolar lat {ss['lat']:.4f} lon {ss['lon']:.4f}  sunDir {[round(x,4) for x in r['sunDir']]}")
                    for c in r['checks']:
                        flag = 'OK ' if c['uvErr'] < 2e-3 else 'BAD'
                        print(f"  {flag} {c['name']:<12} uv {c['uv'][0]:.4f},{c['uv'][1]:.4f} expect {c['expectUv'][0]:.4f},{c['expectUv'][1]:.4f}"
                              f"  back {c['back'][0]:.3f},{c['back'][1]:.3f}")
                for l in logs:
                    print('  ', l)
            browser.close()
    finally:
        srv.terminate()

if __name__ == '__main__':
    main()
