#!/usr/bin/env python3
"""Headless-Chrome checks for js/labels.js (city label overlay).
python3 tools/test_labels.py [--out /tmp/eclipse-shots/labels]
Checks: labels drawn, update time, positions agree with three.js projection after rotating/tilting/
WASD offset/resizing, back-side cities hidden, no overlapping label boxes, hitTest, devicePixelRatio 2.
"""
import argparse, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent

VERIFY_JS = r"""
() => {
  const { THREE, camera, labels } = window.eclipseApp;
  const L = labels.layout(); const cities = labels.cities;
  const w = labels.canvas.clientWidth, h = labels.canvas.clientHeight;
  let worst = 0, backShown = 0, overlaps = 0, shown = 0, dots = 0;
  const v = new THREE.Vector3();
  for (const i of L.placed) {
    const c = cities[i];
    if (L.mode[i] === 3) dots++; else shown++;
    const p = window.eclipseApp.globe.latLonToVector3(c.lat, c.lon, 1.0005, v);
    const toCam = camera.position.clone().sub(p);
    if (p.dot(toCam) <= 0) backShown++;
    p.project(camera);
    const info = labels.info(i);
    worst = Math.max(worst, Math.hypot((p.x + 1) / 2 * w - info.x, (1 - p.y) / 2 * h - info.y));
  }
  const B = L.boxes, P = L.placed;
  for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) {
    const i = P[a] * 4, j = P[b] * 4;
    if (B[i] < B[j + 2] && B[j] < B[i + 2] && B[i + 1] < B[j + 3] && B[j + 1] < B[i + 3]) overlaps++;
  }
  return { worst, backShown, overlaps, shown, dots, ms: labels.lastMs, canvasW: labels.canvas.width, cssW: w };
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
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default='/tmp/eclipse-shots/labels'); a = ap.parse_args()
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
            for dpr in (1, 2):
                page = br.new_page(viewport={'width': 1200, 'height': 800}, device_scale_factor=dpr)
                errs = []
                page.on('pageerror', lambda e: errs.append(str(e)))
                page.goto(f'http://127.0.0.1:{port}/index.html?t=2024-03-20T12:00Z&view=48,8&d=2.2&parts=')
                page.wait_for_selector('html[data-ready="1"]', timeout=60000)
                page.wait_for_timeout(200)
                def verify(tag):
                    page.wait_for_timeout(150)
                    r = page.evaluate(VERIFY_JS)
                    check(f'[dpr {dpr}] {tag}: labels shown', r['shown'] > 10, f"shown {r['shown']} dots {r['dots']}")
                    check(f'[dpr {dpr}] {tag}: positions match three.js', r['worst'] < 0.1, f"worst {r['worst']:.4f}px")
                    check(f'[dpr {dpr}] {tag}: no back-side city', r['backShown'] == 0)
                    check(f'[dpr {dpr}] {tag}: no overlapping boxes', r['overlaps'] == 0)
                    check(f'[dpr {dpr}] {tag}: update time', r['ms'] < 8, f"{r['ms']:.2f} ms")
                    check(f'[dpr {dpr}] {tag}: canvas backing store = css·dpr', r['canvasW'] == r['cssW'] * dpr)
                    page.screenshot(path=os.path.join(a.out, f'dpr{dpr}_{tag}.png'))
                verify('start')
                # rotate (Q held), tilt (PgUp), pan (arrow), WASD slide
                for key, ms in (('q', 600), ('PageUp', 900), ('ArrowRight', 500), ('d', 500), ('w', 400)):
                    page.keyboard.down(key); page.wait_for_timeout(ms); page.keyboard.up(key)
                    verify(f'after_{key}')
                cam = page.evaluate('({...window.eclipseApp.controls.cam})')
                check(f'[dpr {dpr}] camera rotated/tilted/slid', abs(cam['az']) > 0.03 and cam['tilt'] > 0.1 and abs(cam['ox']) > 0.05, str(cam))
                page.set_viewport_size({'width': 900, 'height': 700})
                verify('resized')
                # hitTest: a labelled city at its dot and on its label text
                hit = page.evaluate("""() => { const { labels } = window.eclipseApp; const L = labels.layout();
                  const i = L.placed.find((k) => L.mode[k] === 1); const c = labels.cities[i]; const inf = labels.info(i);
                  const a = labels.hitTest(inf.x + 1, inf.y + 1); const b = labels.hitTest(inf.box[2] - 4, inf.y);
                  const none = labels.hitTest(-50, -50);
                  return { name: c.name, a: a && a.name, b: b && b.name, none }; }""")
                check(f'[dpr {dpr}] hitTest dot/label', hit['a'] == hit['name'] and hit['b'] == hit['name'] and hit['none'] is None, str(hit))
                page.evaluate('window.eclipseApp.labels.setVisible(false)')
                check(f'[dpr {dpr}] setVisible(false) clears', page.evaluate('window.eclipseApp.labels.shown().length') == 0)
                page.evaluate('window.eclipseApp.labels.setVisible(true)')
                check(f'[dpr {dpr}] no page errors', not errs, str(errs))
                page.close()
            # timing on a whole-Earth view (most candidates visible)
            page = br.new_page(viewport={'width': 1600, 'height': 1000})
            page.goto(f'http://127.0.0.1:{port}/index.html?t=2024-03-20T12:00Z&view=30,80&d=3&parts=')
            page.wait_for_selector('html[data-ready="1"]', timeout=60000)
            t = page.evaluate("""() => { const l = window.eclipseApp.labels; const a = [];
              for (let k = 0; k < 50; k++) { l.update(); a.push(l.lastMs); } a.sort((x, y) => x - y);
              return { median: a[25], max: a[49] }; }""")
            check('update() time whole-Earth Asia view (median)', t['median'] < 5, f"median {t['median']:.2f} ms, max {t['max']:.2f} ms")
            br.close()
    finally:
        srv.terminate()
    print('FAILURES:', fails)
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
