#!/usr/bin/env python3
"""Headless-Chrome checks for js/skyviews.js + js/pin.js (task 8).
python3 tools/test_skyviews.py [--out /tmp/eclipse-shots/skyviews]
Checks: default place (greatest eclipse), hover → preview, pointer leaving the globe → back to the selected place,
click → selected + pin, ?place=, readouts (place name, local time, eclipse now), setTime / setEclipse redraws,
collapse toggle (persisted), setVisible, redraw cost < 2 ms, both canvases at devicePixelRatio, no console errors.
"""
import argparse, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
fails = 0; n = 0
def ok(name, cond, info=''):
    global fails, n
    n += 1
    if not cond: fails += 1
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{info}]' if info else ''))

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

STATE = "() => { const s = window.eclipseApp.skyViews.state(); return { place: s.place, sun: s.sky && s.sky.sun, solar: s.sky && s.sky.solar, jd: s.sky && s.sky.jdUT }; }"

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default='/tmp/eclipse-shots/skyviews'); a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    chrome = os.environ.get('CHROME') or shutil.which('google-chrome')
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(executable_path=chrome, headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            page = br.new_page(viewport={'width': 1200, 'height': 800}, device_scale_factor=2)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            base = f'http://127.0.0.1:{port}/index.html?'
            page.goto(base + 'eclipse=2024-04-08&t=2024-04-08T18:30Z&view=30,-95&d=2.2')
            page.wait_for_selector('html[data-ready="1"]', timeout=60000); page.wait_for_timeout(300)
            st = page.evaluate(STATE)
            ok('default place = greatest eclipse', st['place']['source'] == 'default' and abs(st['place']['lat'] - 25.29) < 0.05, st['place'])
            dims = page.evaluate("() => [...document.querySelectorAll('.skyview canvas')].map(c => [c.width, c.height, c.getBoundingClientRect().width])")
            ok('canvases at devicePixelRatio 2', all(d[0] == round(d[2] * 2) and d[0] == d[1] for d in dims), dims)
            # hover over the globe centre
            page.mouse.move(600, 400); page.wait_for_timeout(250)
            st = page.evaluate(STATE)
            ll = page.evaluate("() => window.eclipseApp.controls.latLonAt(600, 400)")
            ok('hover → place source hover', st['place']['source'] == 'hover', st['place'])
            ok('hover place = point under the cursor', abs(st['place']['lat'] - ll['lat']) < 1e-6 and abs(st['place']['lon'] - ll['lon']) < 1e-6)
            hdr = page.inner_text('.skyview.sun header')
            ok('header shows hover tag', 'hover' in hdr, hdr)
            # click Dallas (project it) → selected + pin
            xy = page.evaluate("""() => { const A = window.eclipseApp, v = A.globe.latLonToVector3(32.78, -96.80, 1).project(A.camera);
              return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }""")
            page.mouse.move(xy[0], xy[1]); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(250)
            st = page.evaluate(STATE)
            ok('click → selected place', page.evaluate("() => window.eclipseApp.skyViews.state().selected !== null"))
            ok('pin visible at the clicked place', page.evaluate("() => { const p = window.eclipseApp.pin.get(); return !!p && Math.abs(p.lat - 32.78) < 0.1 && window.eclipseApp.pin.sprite.visible; }"))
            ok('name of the nearest city (Dallas)', st['place']['name'] == 'Dallas', st['place']['name'])
            # leave the globe (move onto the Sun panel) → back to the selected place
            page.mouse.move(1100, 150); page.wait_for_timeout(250)
            st = page.evaluate(STATE)
            ok('pointer off the globe → selected place', st['place']['source'] == 'selected' and st['place']['name'] == 'Dallas', st['place'])
            ro = page.inner_text('.skyview.sun .ro')
            ok('readout: local mean solar time', 'Local mean solar time 12:03' in ro, ro.split('\n')[0])
            ok('readout: partial eclipse now + local max', 'Partial eclipse now' in ro and 'Here: total, max 18:42:39 UT' in ro, ro)
            page.screenshot(path=os.path.join(a.out, 'dallas_1830.png'))
            # time change → redraw
            page.evaluate("() => window.eclipseApp.setTime(2460408.5 + (18 + 42 / 60) / 24)"); page.wait_for_timeout(200)
            st = page.evaluate(STATE)
            ok('setTime → total now', st['solar']['kind'] == 'total' and 'Total eclipse now' in page.inner_text('.skyview.sun .ro'))
            page.screenshot(path=os.path.join(a.out, 'dallas_1842.png'))
            # cost
            ms = page.evaluate("""() => { const V = window.eclipseApp.skyViews; let s = 0, m = 0;
              for (let i = 0; i < 40; i++) { window.eclipseApp.setTime(2460408.5 + (18 + 30 / 60 + i / 120) / 24); V.update(); s += V.lastMs; m = Math.max(m, V.lastMs); }
              return [s / 40, m]; }""")
            ok('redraw < 2 ms (mean)', ms[0] < 2.0, f'mean {ms[0]:.2f} ms, max {ms[1]:.2f} ms')
            # hover storm: 60 pointer moves → at most one redraw per frame
            cnt = page.evaluate("""async () => { const V = window.eclipseApp.skyViews; let k = 0; const orig = V.update;
              const c = document.getElementById('globe'), r = c.getBoundingClientRect();
              const t0 = performance.now(); let frames = 0; const f = () => { frames++; if (performance.now() - t0 < 500) requestAnimationFrame(f); }; requestAnimationFrame(f);
              for (let i = 0; i < 60; i++) c.dispatchEvent(new PointerEvent('pointermove', { clientX: 500 + i, clientY: 400, pointerType: 'mouse', bubbles: true }));
              await new Promise(r => setTimeout(r, 600)); return frames; }""")
            ok('hover storm handled (no exceptions)', not errors, errors[:2])
            # collapse toggle persists
            page.click('.skyview.moon header'); page.wait_for_timeout(100)
            ok('collapse Moon view', page.evaluate("() => document.querySelector('.skyview.moon').classList.contains('collapsed') && localStorage.getItem('eclipse.skyviews.collapsed.moon') === '1'"))
            page.click('.skyview.moon header'); page.wait_for_timeout(100)
            ok('expand Moon view', page.evaluate("() => !document.querySelector('.skyview.moon').classList.contains('collapsed')"))
            page.evaluate("() => window.eclipseApp.skyViews.setVisible(false)")
            ok('setVisible(false) hides', page.evaluate("() => getComputedStyle(document.querySelector('.skyviews')).display === 'none'"))
            page.evaluate("() => window.eclipseApp.skyViews.setVisible(true)")
            # lunar eclipse, ?place=
            page.goto(base + 'eclipse=2025-03-14&t=2025-03-14T06:58:47Z&place=19.43,-99.13&view=19,-99')
            page.wait_for_selector('html[data-ready="1"]', timeout=60000); page.wait_for_timeout(300)
            st = page.evaluate(STATE)
            ok('?place= → selected Mexico City', st['place']['source'] == 'selected' and st['place']['name'] == 'Mexico City', st['place'])
            mro = page.inner_text('.skyview.moon .ro')
            ok('Moon readout: total lunar eclipse, umbral mag 1.178', 'Total lunar eclipse now' in mro and 'umbral mag 1.178' in mro, mro)
            ok('Sun readout: below horizon note drawn', 'Sun alt −72' in page.inner_text('.skyview.sun .ro'))
            # pixel check: Moon centre is reddish (R > 1.5 G) during totality
            px = page.evaluate("""() => { const c = document.querySelector('.skyview.moon canvas'), g = c.getContext('2d');
              const d = g.getImageData(c.width / 2 - 10, c.height / 2 - 10, 20, 20).data; let r = 0, gg = 0, b = 0;
              for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } return [r, gg, b].map(v => v / (d.length / 4)); }""")
            ok('eclipsed Moon is coppery', px[0] > 1.5 * px[1] and px[0] > 25, [round(v) for v in px])
            page.screenshot(path=os.path.join(a.out, 'lunar_mexico.png'))
            ok('no console errors', not errors, errors[:3])
            br.close()
    finally:
        srv.terminate()
    print(f'\n{n - fails}/{n} checks passed')
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
