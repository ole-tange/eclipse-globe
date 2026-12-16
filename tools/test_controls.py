#!/usr/bin/env python3
"""Headless-Chrome test of js/controls.js: keys, drags, wheel, click/hover, touch, flyTo, resize.
Usage: python3 tools/test_controls.py [--out /tmp/eclipse-shots/controls]
Prints PASS/FAIL lines and saves screenshots."""
import argparse, math, os, shutil, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
fails = 0
def check(name, cond, info=''):
    global fails
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{info}]' if info else ''))
    if not cond: fails += 1

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default='/tmp/eclipse-shots/controls')
    a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    W, H = 1200, 800
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'],
                           cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    chrome = os.environ.get('CHROME') or shutil.which('google-chrome')
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(executable_path=chrome, headless=True, args=[
                '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            ctx = br.new_context(viewport={'width': W, 'height': H}, has_touch=True)
            page = ctx.new_page()
            logs = []
            page.on('console', lambda m: logs.append(m.text))
            page.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
            page.goto(f'http://127.0.0.1:{port}/index.html?t=2024-03-20T12:00Z&view=40,10&d=3.2&parts=')  # parts= : no eclipse drawing (faster frames)
            page.wait_for_selector('html[data-ready="1"]', timeout=60000)
            cam = lambda: page.evaluate('({...window.eclipseApp.controls.cam})')
            ll_at = lambda x, y: page.evaluate(f'window.eclipseApp.controls.latLonAt({x},{y})')
            shot = lambda n: page.screenshot(path=os.path.join(a.out, n + '.png'))
            def hold(key, ms, mods=()):
                for m in mods: page.keyboard.down(m)
                page.keyboard.down(key); page.wait_for_timeout(ms); page.keyboard.up(key)
                for m in reversed(mods): page.keyboard.up(m)
                page.wait_for_timeout(50)
            def setcam(**kw):
                page.evaluate(f'window.eclipseApp.controls.setCam({kw!r})'.replace('True', 'true'))
                page.wait_for_timeout(50)

            c0 = cam(); shot('01_start')
            check('initial cam from URL', abs(c0['lat'] - 40) < 1e-9 and abs(c0['lon'] - 10) < 1e-9 and abs(c0['d'] - 2.2) < 1e-9, c0)
            pos = page.evaluate('window.eclipseApp.camera.position.length()')
            check('camera distance from centre 3.2', abs(pos - 3.2) < 1e-6, pos)

            # --- keys
            hold('ArrowUp', 600); c = cam()
            check('ArrowUp pans north', c['lat'] > c0['lat'] + 5 and abs(c['lon'] - c0['lon']) < 1e-6, (c['lat'], c['lon']))
            setcam(lat=40, lon=10, az=math.pi / 2)
            hold('ArrowUp', 400); c = cam()
            check('ArrowUp with az=90° pans east', c['lon'] > 13 and abs(c['lat'] - 40) < 3, (c['lat'], c['lon']))
            setcam(lat=40, lon=10, az=0)
            hold('ArrowRight', 400); c = cam()
            check('ArrowRight pans east', c['lon'] > 13, c['lon'])
            setcam(lat=40, lon=10, az=0, tilt=0)
            hold('e', 500); c = cam(); check('E rotates az +', 0.3 < c['az'] < 1.0, c['az'])
            hold('q', 500); c = cam(); check('Q rotates back', abs(c['az']) < 0.15, c['az'])
            hold('ArrowRight', 400, ('Control',)); c = cam()
            check('Ctrl+Right rotates (no pan)', c['az'] > 0.2 and abs(c['lon'] - 10) < 1e-6, (c['az'], c['lon']))
            hold('ArrowUp', 600, ('Control',)); c = cam()
            check('Ctrl+Up tilts', c['tilt'] > 0.25 and abs(c['lat'] - 40) < 1e-6, (c['tilt'], c['lat']))
            hold('PageUp', 2500); c = cam()
            check('PgUp tilt clamped at 70°', abs(c['tilt'] - math.radians(70)) < 1e-9, math.degrees(c['tilt']))
            shot('02_tilted'); hold('PageDown', 3000)
            check('PgDn tilt clamped at 0', cam()['tilt'] == 0)
            d0 = cam()['d']; hold('+', 500); d1 = cam()['d']
            # frame dt is capped at 0.1 s, so slow (software-GL) frames lose time: only check direction/magnitude
            check('+ zooms in (d *= exp(-1.6 dt))', 0.4 < d1 / d0 < 0.85, d1 / d0)
            hold('Minus', 500); d2 = cam()['d']; check('- zooms out', d2 > d1 * 1.3, d2 / d1)
            hold('Equal', 300); check('= zooms in', cam()['d'] < d2)
            hold('NumpadAdd', 300); hold('NumpadSubtract', 300)
            hold('d', 600); c = cam(); check('D slides picture right', 0.3 < c['ox'] <= 0.9, c['ox'])
            vo = page.evaluate('window.eclipseApp.camera.view && window.eclipseApp.camera.view.offsetX')
            check('setViewOffset used', vo is not None and vo < 0, vo)
            hold('w', 3000); c = cam(); check('W slide clamped to 0.9', abs(c['oy'] - 0.9) < 1e-9, c['oy'])
            shot('03_slid')
            # resize keeps the view offset consistent
            page.set_viewport_size({'width': 900, 'height': 700}); page.wait_for_timeout(300)
            v = page.evaluate('({...window.eclipseApp.camera.view})')
            check('view offset follows resize', v['fullWidth'] == 900 and abs(v['offsetY'] - 0.9 * 700 / 2) < 1e-6, v)
            shot('04_resized_slid')
            setcam(lat=40, lon=10, az=0, tilt=0, ox=0, oy=0, d=2.2)
            page.set_viewport_size({'width': W, 'height': H}); page.wait_for_timeout(300)
            check('offset cleared', not page.evaluate('window.eclipseApp.camera.view && window.eclipseApp.camera.view.enabled'))
            # stuck-key protection: Shift+= gives '+', release Shift first then '='
            page.keyboard.down('Shift'); page.keyboard.down('Equal'); page.keyboard.up('Shift'); page.keyboard.up('Equal')
            check('Shift-release before key does not leave key stuck', page.evaluate('window.eclipseApp.controls.keys.size') == 0,
                  page.evaluate('[...window.eclipseApp.controls.keys]'))
            page.keyboard.down('ArrowLeft'); page.wait_for_timeout(100)
            page.evaluate('window.dispatchEvent(new Event("blur"))')
            check('blur clears held keys', page.evaluate('window.eclipseApp.controls.keys.size') == 0)
            page.keyboard.up('ArrowLeft')
            # browser-zoom keys are left alone
            r = page.evaluate('''() => { const e = new KeyboardEvent('keydown', {key: '+', ctrlKey: true, cancelable: true});
                window.dispatchEvent(e); return [e.defaultPrevented, window.eclipseApp.controls.keys.size]; }''')
            check('Ctrl/+ not intercepted', r == [False, 0], r)
            # keys ignored in INPUT
            r = page.evaluate('''() => { const i = document.createElement('input'); document.body.appendChild(i); i.focus();
                const e = new KeyboardEvent('keydown', {key: 'ArrowUp', bubbles: true, cancelable: true}); i.dispatchEvent(e);
                const res = [e.defaultPrevented, window.eclipseApp.controls.keys.size]; i.remove(); return res; }''')
            check('keys in INPUT ignored', r == [False, 0], r)
            # , / . = previous / next eclipse (task 10 wires onPrev/onNext); arrows must not change the eclipse
            ejd = lambda: page.evaluate('window.eclipseApp.eclipse && window.eclipseApp.eclipse.jdUT_max')
            j0 = ejd(); page.keyboard.press('Comma'); page.wait_for_timeout(50); j1 = ejd()
            page.keyboard.press('Period'); page.wait_for_timeout(50); j2 = ejd()
            check(', and . call onPrev/onNext', j1 < j0 and abs(j2 - j0) < 1e-9, (j0, j1, j2))
            page.keyboard.press('ArrowLeft'); page.wait_for_timeout(50)
            check('arrows do not trigger prev/next', abs(ejd() - j0) < 1e-9)
            setcam(lat=40, lon=10, az=0, tilt=0, ox=0, oy=0, d=2.2); page.wait_for_timeout(100)   # (setCam cancels the prev/next flight)

            # --- hover + click
            setcam(lat=40, lon=10, az=0, tilt=0, d=2.2)
            page.mouse.move(W / 2, H / 2); page.wait_for_timeout(100)
            hv = page.evaluate('window.eclipseApp.pick.hover')
            check('hover at centre = look-at point', hv and abs(hv['lat'] - 40) < 0.2 and abs(hv['lon'] - 10) < 0.2, hv)
            page.mouse.move(5, 5); page.wait_for_timeout(50)
            check('hover off-globe = null', page.evaluate('window.eclipseApp.pick.hover') is None)
            page.mouse.click(W / 2 + 100, H / 2 - 50); page.wait_for_timeout(50)
            ck = page.evaluate('window.eclipseApp.pick.click'); exp = ll_at(W / 2 + 100, H / 2 - 50)
            check('click reports lat/lon', ck and abs(ck['lat'] - exp['lat']) < 1e-6, (ck, exp))
            check('click (no drag) did not move camera', abs(cam()['lat'] - 40) < 1e-9)
            page.keyboard.down('Control'); page.mouse.click(W / 2 - 100, H / 2); page.keyboard.up('Control')
            ck2 = page.evaluate('window.eclipseApp.pick.click')
            check('Ctrl+click behaves like a click', abs(ck2['lon'] - ll_at(W / 2 - 100, H / 2)['lon']) < 1e-6)

            # --- grab drag
            x0, y0, x1, y1 = W / 2 - 80, H / 2 + 60, W / 2 + 140, H / 2 - 90
            g = ll_at(x0, y0)
            page.mouse.move(x0, y0); page.mouse.down()
            for i in range(1, 21): page.mouse.move(x0 + (x1 - x0) * i / 20, y0 + (y1 - y0) * i / 20)
            g2 = ll_at(x1, y1)
            page.mouse.up(); page.wait_for_timeout(50)
            err = math.hypot(g2['lat'] - g['lat'], (g2['lon'] - g['lon']) * math.cos(math.radians(g['lat'])))
            check('grab keeps the grabbed point under the cursor (<0.01°)', err < 0.01, (g, g2))
            px = page.evaluate(f'''() => {{ const {{THREE, camera, globe}} = window.eclipseApp;
                const p = globe.latLonToVector3({g['lat']}, {g['lon']}).project(camera);
                return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; }}''')
            check('grabbed point projects within 1 px of the cursor', math.hypot(px[0] - x1, px[1] - y1) < 1, px)
            check('drag is not a click', page.evaluate('window.eclipseApp.pick.click')['lon'] == ck2['lon'])
            shot('05_after_grab')
            # tilted grab
            setcam(lat=40, lon=10, az=0.5, tilt=1.0, d=0.3)
            g = ll_at(W / 2, H / 2 + 150); page.mouse.move(W / 2, H / 2 + 150); page.mouse.down()
            for i in range(1, 11): page.mouse.move(W / 2 - 15 * i, H / 2 + 150 - 8 * i)
            g2 = ll_at(W / 2 - 150, H / 2 + 70); page.mouse.up()
            check('tilted grab keeps point under cursor', abs(g2['lat'] - g['lat']) < 0.01 and abs(g2['lon'] - g['lon']) < 0.01, (g, g2))
            # drag into the sky (miss) must not explode
            page.mouse.move(W / 2, H / 2); page.mouse.down()
            for i in range(1, 11): page.mouse.move(W / 2, H / 2 - 40 * i)
            page.mouse.up(); c = cam()
            check('drag into sky stays finite', all(math.isfinite(c[k]) for k in ('lat', 'lon', 'az', 'd')), c)

            # --- right drag / shift drag
            setcam(lat=40, lon=10, az=0, tilt=0.3, d=2.2)
            page.mouse.move(W / 2, H / 2); page.mouse.down(button='right'); page.mouse.move(W / 2 + 100, H / 2 - 50, steps=5); page.mouse.up(button='right')
            c = cam()
            check('right drag: az -= dx*0.005, tilt -= dy*0.004', abs(c['az'] + 0.5) < 1e-6 and abs(c['tilt'] - 0.5) < 1e-6 and abs(c['lat'] - 40) < 1e-9, c)
            setcam(az=0, tilt=0.3)
            page.keyboard.down('Shift'); page.mouse.move(W / 2, H / 2); page.mouse.down(); page.mouse.move(W / 2 - 60, H / 2 + 25, steps=4); page.mouse.up(); page.keyboard.up('Shift')
            c = cam(); check('shift drag rotates/tilts', abs(c['az'] - 0.3) < 1e-6 and abs(c['tilt'] - 0.2) < 1e-6, c)

            # --- wheel (zoom toward cursor)
            setcam(lat=40, lon=10, az=0, tilt=0, d=2.2)
            wx, wy = W / 2 + 200, H / 2 + 100
            page.mouse.move(wx, wy); g = ll_at(wx, wy); d0 = cam()['d']
            page.mouse.wheel(0, -300); page.wait_for_timeout(100)
            d1 = cam()['d']; g2 = ll_at(wx, wy)
            check('wheel d *= exp(deltaY*0.0012)', abs(d1 / d0 - math.exp(-300 * 0.0012)) < 1e-6, d1 / d0)
            check('wheel zooms toward cursor', abs(g2['lat'] - g['lat']) < 0.01 and abs(g2['lon'] - g['lon']) < 0.01, (g, g2))
            r = page.evaluate('''() => { const e = new WheelEvent('wheel', {deltaY: 100, cancelable: true, clientX: 600, clientY: 400});
                document.getElementById('globe').dispatchEvent(e); return e.defaultPrevented; }''')
            check('wheel preventDefault (passive:false)', r)
            near = page.evaluate('[window.eclipseApp.camera.near, window.eclipseApp.camera.far, window.eclipseApp.camera.position.length()]')
            check('near/far follow distance', near[0] < near[2] - 1 and near[1] > near[2], near)

            # --- touch: pinch / twist / two-finger tilt via CDP
            setcam(lat=40, lon=10, az=0, tilt=0, d=2.2)
            cdp = ctx.new_cdp_session(page)
            def touch(type_, pts):
                cdp.send('Input.dispatchTouchEvent', {'type': type_, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
            cx, cy = W / 2, H / 2
            touch('touchStart', [(cx - 50, cy), (cx + 50, cy)])
            for i in range(1, 11): touch('touchMove', [(cx - 50 - 5 * i, cy), (cx + 50 + 5 * i, cy)])
            touch('touchEnd', []); page.wait_for_timeout(50)
            c = cam(); check('pinch out zooms in (d halves when finger distance doubles)', abs(c['d'] - 1.1) < 0.02, c['d'])
            setcam(d=2.2)
            touch('touchStart', [(cx - 100, cy), (cx + 100, cy)])
            for i in range(1, 11):
                a_ = math.radians(3 * i); touch('touchMove', [(cx - 100 * math.cos(a_), cy - 100 * math.sin(a_)), (cx + 100 * math.cos(a_), cy + 100 * math.sin(a_))])
            touch('touchEnd', []); page.wait_for_timeout(50)
            c = cam(); check('two-finger twist rotates az', abs(c['az'] + math.radians(30)) < 0.02, math.degrees(c['az']))
            setcam(az=0, tilt=0)
            touch('touchStart', [(cx - 100, cy), (cx + 100, cy)])
            for i in range(1, 11): touch('touchMove', [(cx - 100, cy - 10 * i), (cx + 100, cy - 10 * i)])
            touch('touchEnd', []); page.wait_for_timeout(50)
            c = cam(); check('two-finger move up tilts', abs(c['tilt'] - 0.4) < 0.02 and abs(c['lat'] - 40) < 1e-6, c)
            setcam(tilt=0); g = ll_at(cx, cy)
            touch('touchStart', [(cx, cy)])
            for i in range(1, 11): touch('touchMove', [(cx + 10 * i, cy + 5 * i)])
            page.wait_for_timeout(100); g2 = ll_at(cx + 100, cy + 50); touch('touchEnd', [])
            check('one-finger touch grab', abs(g2['lat'] - g['lat']) < 0.01 and abs(g2['lon'] - g['lon']) < 0.01, (g, g2))

            # --- flyTo
            page.evaluate('window.eclipseApp.controls.flyTo(35.68, 139.69, 0.5, 1.0)')
            page.wait_for_timeout(300); mid = cam()
            page.wait_for_timeout(1500); c = cam()
            check('flyTo arrives at Tokyo', abs(c['lat'] - 35.68) < 1e-6 and abs(c['lon'] - 139.69) < 1e-6 and abs(c['d'] - 0.5) < 1e-9, c)
            check('flyTo animates (mid-flight in between)', 10 < mid['lon'] < 139 or mid['d'] > 0.5, mid)
            shot('06_tokyo')
            # pole crossing with keys
            setcam(lat=85, lon=10, az=0, tilt=0, d=1)
            hold('ArrowUp', 800); c = cam()
            check('panning across the north pole', c['lat'] < 90 and abs(abs(c['lon'] - 10) - 180) < 0.5 and abs(abs(c['az']) - math.pi) < 0.01, c)
            shot('07_over_pole')
            # zoom limits
            setcam(d=100); check('max zoom clamp', cam()['d'] == 15)
            setcam(d=0); check('min zoom clamp', cam()['d'] == 0.02)
            setcam(d=0.05, tilt=1.2, lat=46.5, lon=8.0, az=2.5); page.wait_for_timeout(150); shot('08_low_tilted_alps')
            setcam(d=15, tilt=0); page.wait_for_timeout(150); shot('09_far')
            errs = [l for l in logs if 'PAGEERROR' in l or 'rror' in l]
            check('no page errors', not errs, errs)
            br.close()
    finally:
        srv.terminate()
    print('FAILURES:', fails)
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
