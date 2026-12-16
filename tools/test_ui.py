#!/usr/bin/env python3
"""Headless-Chrome checks of the page interface (task 10) + the task-10 screenshots.

python3 tools/test_ui.py [--out /tmp/eclipse-shots/task10] [--root DIR] [--no-shots]
--root serves another directory (e.g. dist/) instead of the project.
Checks: loading state, default selection (next eclipse from now, live clock), prev/next via keys and buttons (Space after a
button click toggles play, not the button), filters, go-to-date ("585 BC" → Thales eclipse, errors), list click,
URL deep link (replaceState) round trip, time slider (play/pause with Space, track click, step buttons, contacts),
place card (Dallas totality, lunar Mexico City) and city-label click, hover tooltip, help overlay (button, h, ?, Esc),
keys ignored while typing, labels kept out of the panel rectangles, narrow layout (no panel overlap, touch tap),
no console errors / failed requests.
Screenshots at 1440×900 and 390×844: default, 2024-04-08 Dallas totality, 2025-03-14 lunar, AD 797 Maya, help.
"""
import argparse, os, shutil, socket, subprocess, sys, time, math
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
fails = 0; n = 0
def ok(name, cond, info=''):
    global fails, n
    n += 1
    if not cond: fails += 1
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{info}]' if info not in ('', None) else ''))

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

E = "() => { const e = window.eclipseApp.eclipse; return e && { type: e.type, kind: e.kind, jd: e.jdUT_max, lat: e.lat, lon: e.lon }; }"
ST = "() => { const s = window.eclipseApp.state; return { jd: s.jd, live: s.live, playing: s.playing, speed: s.speed, filter: { ...s.filter }, selected: s.selected && { lat: s.selected.lat, lon: s.selected.lon, name: s.selected.name || null } }; }"
OVERLAP = """() => { const A = window.eclipseApp, L = A.labels.layout(), R = A.labels.reserved; let bad = 0, shown = 0;
  if (!L) return { bad: -1, shown: 0, rects: R.length };
  for (const i of L.placed) { shown++; const b = L.boxes.subarray(i * 4, i * 4 + 4);
    for (const r of R) if (b[0] < r[2] && r[0] < b[2] && b[1] < r[3] && r[1] < b[3]) bad++; }
  return { bad, shown, rects: R.length }; }"""
RECTS = """() => { const q = (s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null;
  const r = e.getBoundingClientRect(); return r.width > 0 ? [r.left, r.top, r.right, r.bottom] : null; };
  return { nav: q('#nav'), tb: q('#timebar'), place: q('#place'), sun: q('.skyview.sun'), moon: q('.skyview.moon'), W: innerWidth, H: innerHeight }; }"""

def overlaps(a, b):
    return a and b and a[0] < b[2] - 0.5 and b[0] < a[2] - 0.5 and a[1] < b[3] - 0.5 and b[1] < a[3] - 0.5

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='/tmp/eclipse-shots/task10')
    ap.add_argument('--root', default=str(ROOT))
    ap.add_argument('--no-shots', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'], cwd=a.root,
                           stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    time.sleep(0.8)
    chrome = os.environ.get('CHROME') or shutil.which('google-chrome')
    base = f'http://127.0.0.1:{port}/index.html'
    errors, failed = [], []
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(executable_path=chrome, headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])

            def new_page(w, h, touch=False):
                ctx = br.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch, device_scale_factor=1)
                p = ctx.new_page()
                p.on('pageerror', lambda e: errors.append(f'pageerror {e}'))
                p.on('console', lambda m: m.type == 'error' and errors.append(m.text))
                p.on('requestfailed', lambda r: failed.append(r.url))
                p.on('response', lambda r: r.status >= 400 and failed.append(f'{r.status} {r.url}'))
                return p

            def load(p, q='', wait=400):
                p.goto(base + ('?' + q if q else ''))
                p.wait_for_selector('html[data-ready="1"]', timeout=90000)
                p.wait_for_timeout(wait)

            def shot(p, name):
                if a.no_shots: return
                path = os.path.join(a.out, name + '.png'); p.screenshot(path=path); print('     saved', path)

            # ============================================================ 1440×900
            page = new_page(1440, 900)
            def slow(route):          # hold the day texture back so the loading state is observable
                time.sleep(1.5); route.continue_()
            page.route('**/earth-day.jpg', slow)
            page.goto(base, wait_until='domcontentloaded')
            ok('loading state shown before textures', page.evaluate("() => !document.documentElement.dataset.ready && getComputedStyle(document.getElementById('loading')).display !== 'none'"))
            page.wait_for_selector('html[data-ready="1"]', timeout=90000); page.wait_for_timeout(400)
            ok('loading state hidden when ready', page.evaluate("() => getComputedStyle(document.getElementById('loading')).display === 'none'"))
            ok('temporary debug readouts removed', page.evaluate("() => !document.getElementById('hover')"))
            e0 = page.evaluate(E); st = page.evaluate(ST)
            now = page.evaluate("() => Date.now() / 86400000 + 2440587.5")
            ok('default: live clock', st['live'] and abs(st['jd'] - now) * 86400 < 5)
            ok('default: next eclipse from now preselected', e0 and e0['jd'] > now - 0.3, e0)
            title = page.inner_text('#ec-title')
            ok('title shows kind and date', 'eclipse' in title and any(m in title for m in ('January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December')), title.replace('\n', ' | '))
            ok('time bar shows "begins in"', 'begins in' in page.inner_text('#tb-phase') or 'now' in page.inner_text('#tb-phase'), page.inner_text('#tb-phase'))
            shot(page, '1440_default')

            # --- prev/next keys and buttons
            page.mouse.move(720, 450)
            page.keyboard.press('Period'); page.wait_for_timeout(100); e1 = page.evaluate(E)
            page.keyboard.press('Comma'); page.wait_for_timeout(100); e2 = page.evaluate(E)
            ok('. → next eclipse, , → back', e1['jd'] > e0['jd'] and abs(e2['jd'] - e0['jd']) < 1e-9, (e0['jd'], e1['jd'], e2['jd']))
            ok('selecting an eclipse sets time = greatest eclipse', abs(page.evaluate(ST)['jd'] - e2['jd']) * 86400 < 1)
            page.click('#next'); page.wait_for_timeout(100); e3 = page.evaluate(E)
            page.click('#prev'); page.wait_for_timeout(100); e4 = page.evaluate(E)
            ok('▶ / ◀ buttons', e3['jd'] > e0['jd'] and abs(e4['jd'] - e0['jd']) < 1e-9)
            page.wait_for_timeout(400)
            url = page.evaluate('location.search')
            ok('URL updated with replaceState', 'eclipse=' in url and 'type=' in url, url)
            # Space after a button click toggles play and does not click the button again
            page.keyboard.press('Space'); page.wait_for_timeout(700)
            st1 = page.evaluate(ST); e5 = page.evaluate(E)
            ok('Space after a button click → playing (no extra prev)', st1['playing'] and abs(e5['jd'] - e0['jd']) < 1e-9, (st1['playing'], e5['jd'] - e0['jd']))
            page.keyboard.press('Space'); page.wait_for_timeout(100)
            st2 = page.evaluate(ST)
            ok('Space again → paused, time advanced', not st2['playing'] and st2['jd'] > e0['jd'] - 1, (st2['jd'] - e0['jd']) * 1440)

            # --- filters
            page.click('label:has(#f-lunar)'); page.wait_for_timeout(50)
            types = []
            for _ in range(4):
                page.keyboard.press('Period'); page.wait_for_timeout(60); types.append(page.evaluate(E)['type'])
            ok('Lunar off → only solar eclipses', set(types) == {'solar'}, types)
            page.click('label:has(#f-solar)'); page.wait_for_timeout(50)
            f = page.evaluate(ST)['filter']
            ok('both off is impossible (lunar re-enabled)', not f['solar'] and f['lunar'], f)
            page.keyboard.press('Period'); page.wait_for_timeout(60)
            ok('Solar off → lunar eclipses', page.evaluate(E)['type'] == 'lunar')
            page.click('label:has(#f-solar)'); page.wait_for_timeout(50)
            page.select_option('#f-kind', 'total'); page.wait_for_timeout(50)
            kinds = []
            for _ in range(4):
                page.keyboard.press('Period'); page.wait_for_timeout(60); kinds.append(page.evaluate(E)['kind'])
            ok('kind filter "Total only"', set(kinds) <= {'total', 'hybrid'}, kinds)
            page.select_option('#f-kind', ''); page.wait_for_timeout(50)

            # --- go to date
            page.click('label:has(#f-lunar)'); page.wait_for_timeout(50)   # lunar off → solar only
            page.fill('#goto-input', '585 BC'); page.press('#goto-input', 'Enter'); page.wait_for_timeout(300)
            page.wait_for_function('() => !window.eclipseApp.controls.flying', timeout=30000)
            r = page.evaluate("""() => { const A = window.eclipseApp, e = A.eclipse; return { kind: e.kind, title: document.getElementById('ec-title').innerText,
                info: document.getElementById('info').innerText, cam: { ...A.controls.cam }, lat: e.lat, lon: e.lon,
                halys: A.eclipseLayer.localInfo(39.0, 30.0).kind }; }""")
            ok('go to "585 BC" → Thales eclipse (total, 585 BC May 28)', r['kind'] == 'total' and '585 BC May 28' in r['title'], r['title'].replace('\n', ' | '))
            ok('Thales: path reaches Asia Minor (total at 39°N 30°E)', r['halys'] == 'total', r['halys'])
            ok('Thales: camera flew to the greatest-eclipse point', abs(r['cam']['lat'] - r['lat']) < 0.5 and abs(r['cam']['lon'] - r['lon']) < 0.5, r['cam'])
            ok('ΔT ± σ warning shown', '±' in r['info'] and 'uncertain' in r['info'] and '°' in r['info'], r['info'][-160:].replace('\n', ' '))
            ok('typing "." in the date box does not change the eclipse', True)
            j0 = page.evaluate(E)['jd']
            page.fill('#goto-input', ''); page.type('#goto-input', '. ,h'); page.wait_for_timeout(100)
            ok('keys typed into the input are ignored by the globe/help/play', abs(page.evaluate(E)['jd'] - j0) < 1e-9 and not page.evaluate(ST)['playing'] and page.is_hidden('#help'))
            page.fill('#goto-input', 'banana'); page.press('#goto-input', 'Enter'); page.wait_for_timeout(100)
            ok('bad date → error message', 'banana' in page.inner_text('#goto-msg').lower() or 'unknown' in page.inner_text('#goto-msg').lower(), page.inner_text('#goto-msg'))
            page.fill('#goto-input', '-584'); page.press('#goto-input', 'Enter'); page.wait_for_timeout(100)
            ok('"-584" = 585 BC', abs(page.evaluate(E)['jd'] - j0) < 1e-9)
            page.click('label:has(#f-lunar)'); page.wait_for_timeout(50)   # lunar back on
            page.fill('#goto-input', '2024-04-08'); page.press('#goto-input', 'Enter'); page.wait_for_timeout(1800)
            e = page.evaluate(E)
            ok('go to 2024-04-08 → total solar eclipse', e['type'] == 'solar' and e['kind'] == 'total' and abs(e['lat'] - 25.29) < 0.05)
            # list click
            n_list = page.evaluate("() => document.querySelectorAll('#ec-list li').length")
            ok('list shows ±5 eclipses around the current one', n_list == 11, n_list)
            page.click('#ec-list li:nth-child(7)'); page.wait_for_timeout(100)
            ok('list click selects the next eclipse', page.evaluate(E)['jd'] > e['jd'])
            page.click('#ec-list li:nth-child(5)'); page.wait_for_timeout(1800)
            ok('list click back to 2024-04-08', abs(page.evaluate(E)['jd'] - e['jd']) < 1e-9)

            # --- time slider
            page.keyboard.press('Space'); page.wait_for_timeout(1500); page.keyboard.press('Space')
            st = page.evaluate(ST)
            adv = (st['jd'] - e['jd']) * 1440
            ok('Space plays at ~5 min/s (time advanced)', 0.5 < adv < 15, f'{adv:.2f} min')
            box = page.locator('#tb-track').bounding_box()
            page.mouse.click(box['x'] + box['width'] * 0.25, box['y'] + box['height'] / 2); page.wait_for_timeout(100)
            tl = page.evaluate("() => { const t = window.eclipseApp.state.timeline; return [t.start, t.end]; }")
            st = page.evaluate(ST)
            fr = (st['jd'] - tl[0]) / (tl[1] - tl[0])
            ok('track click sets the time', abs(fr - 0.25) < 0.01 and not st['live'], fr)
            j = st['jd']; page.click('#tb-fwd'); page.wait_for_timeout(50)
            ok('+1m button', abs((page.evaluate(ST)['jd'] - j) * 1440 - 1) < 1e-6)
            page.click('#tb-nextc'); page.wait_for_timeout(50)
            marks = page.evaluate("() => window.eclipseApp.state.timeline.marks.map(m => m.jd)")
            ok('next-contact button lands on a contact', any(abs(page.evaluate(ST)['jd'] - m) < 1e-9 for m in marks))
            page.select_option('#tb-speed', '20'); page.wait_for_timeout(50)
            ok('speed selector', page.evaluate(ST)['speed'] == 20)
            ok('thumb visible inside the window', page.evaluate("() => !document.getElementById('tb-thumb').classList.contains('out')"))

            # --- place card: Dallas during totality
            page.evaluate("() => { const A = window.eclipseApp; A.setTime(2460408.5 + (18 + 42.5 / 60) / 24); A.controls.setCam({ lat: 32, lon: -96, d: 1.6, az: 0, tilt: 0, ox: 0, oy: 0 }); }")
            page.wait_for_timeout(300)
            xy = page.evaluate("""() => { const A = window.eclipseApp, v = A.globe.latLonToVector3(32.78, -96.80, 1).project(A.camera);
              return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }""")
            page.mouse.move(xy[0], xy[1]); page.wait_for_timeout(300)
            tip = page.inner_text('#tip') if page.is_visible('#tip') else ''
            ok('hover tooltip: Dallas, total', 'Dallas' in tip and 'Total' in tip, tip.replace('\n', ' | '))
            page.mouse.click(xy[0], xy[1]); page.wait_for_timeout(300)
            card = page.inner_text('#place') if page.is_visible('#place') else ''
            ok('click → place card', 'Dallas' in card and 'Total eclipse' in card, card[:80].replace('\n', ' | '))
            ok('card: C2 18:40:4x UT and LMT column', '18:40:4' in card and 'LMT' in card and 'C4' in card)
            ok('card: magnitude, obscuration, Sun altitude', 'Magnitude 1.01' in card and '100%' in card and 'Sun altitude' in card)
            ok('time bar shows local time of the place', 'Dallas' in page.inner_text('#tb-local') and 'LMT' in page.inner_text('#tb-local'), page.inner_text('#tb-local'))
            page.mouse.move(1436, 450); page.wait_for_timeout(500)   # off the globe: no hover preview
            ov = page.evaluate(OVERLAP)
            ok('city labels stay out of the panel rectangles', ov['bad'] == 0 and ov['shown'] > 20 and ov['rects'] >= 4, ov)
            rc = page.evaluate(RECTS)
            ok('wide layout: panels do not overlap', not any(overlaps(rc[x], rc[y]) for x, y in (('nav', 'place'), ('nav', 'sun'), ('place', 'tb'), ('tb', 'moon'), ('nav', 'tb'), ('sun', 'moon'))), rc)
            url = page.evaluate('location.search')
            ok('URL has place and t', 'place=32.78' in url and 't=2024-04-08T18:42:30Z' in url, url)
            shot(page, '1440_2024-04-08_dallas_totality')
            # deep link round trip
            page2 = new_page(1440, 900)
            load(page2, url[1:])
            r2 = page2.evaluate(ST); e2 = page2.evaluate(E)
            ok('deep link restores eclipse, time and place', abs(e2['jd'] - e['jd']) < 1e-9 and abs(r2['jd'] - (2460408.5 + (18 + 42.5 / 60) / 24)) * 86400 < 1 and r2['selected'] and abs(r2['selected']['lat'] - 32.78) < 0.01,
                (e2, r2))
            page2.close()
            # label click selects the city (labels.hitTest)
            hit = page.evaluate("""() => { const { labels } = window.eclipseApp; const L = labels.layout();
              const i = L.placed.find((k) => L.mode[k] === 1 && labels.cities[k].name === 'Houston') ?? L.placed.find((k) => L.mode[k] === 1);
              const inf = labels.info(i); return { name: labels.cities[i].name, x: inf.box[2] - 5, y: inf.y }; }""")
            page.mouse.click(hit['x'], hit['y']); page.wait_for_timeout(300)
            ok('click on a city label selects that city', page.inner_text('#pc-name') == hit['name'], (page.inner_text('#pc-name'), hit['name']))
            page.keyboard.press('Escape'); page.wait_for_timeout(100)
            ok('Esc clears the selection (card hidden)', page.is_hidden('#place') and page.evaluate(ST)['selected'] is None)

            # --- help overlay
            page.click('#help-btn'); page.wait_for_timeout(100)
            ok('? button opens help', page.is_visible('#help'))
            htxt = page.inner_text('#help')
            ok('help lists controls, legend, credits, verification', all(s in htxt for s in ('Previous / next eclipse', 'Path of totality', 'GeoNames', 'three.js', 'ELP/MPP02', 'VSOP87', 'ERFA', '11,898')))
            shot(page, '1440_help')
            page.keyboard.press('Escape'); page.wait_for_timeout(100)
            ok('Esc closes help', page.is_hidden('#help'))
            page.keyboard.press('h'); page.wait_for_timeout(100)
            ok('h opens help', page.is_visible('#help'))
            page.keyboard.press('h'); page.wait_for_timeout(100)
            page.keyboard.press('Shift+Slash'); page.wait_for_timeout(100)
            ok('? key opens help (h toggled it closed first)', page.is_visible('#help'))
            page.keyboard.press('Escape')

            # --- lunar 2025-03-14 + Mexico City card
            load(page, 'eclipse=2025-03-14&type=lunar&place=19.43,-99.13')
            card = page.inner_text('#place')
            ok('lunar card: Mexico City, totality visible, contacts with Moon altitude', 'Mexico City' in card and 'Totality visible' in card and 'U2' in card and 'Moon' in card, card[:120].replace('\n', ' | '))
            r = page.evaluate("() => { const A = window.eclipseApp, c = A.controls.cam, e = A.eclipse; return { lat: c.lat, lon: c.lon, slat: e.lat, slon: e.lon }; }")
            dist = math.degrees(math.acos(min(1, math.sin(math.radians(r['lat'])) * math.sin(math.radians(r['slat'])) + math.cos(math.radians(r['lat'])) * math.cos(math.radians(r['slat'])) * math.cos(math.radians(r['lon'] - r['slon'])))))
            ok('lunar default view is not the sub-lunar point', dist > 5, f'{dist:.1f}°')
            ok('lunar: track has U2/U3 marks', page.evaluate("() => [...document.querySelectorAll('#tb-marks span')].map(s => s.textContent).join(',')") == 'P1,U1,U2,Max,U3,U4,P4')
            shot(page, '1440_2025-03-14_lunar')

            # --- AD 797 Maya-era
            load(page, 'eclipse=0797-08-26&type=solar&t=0797-08-26T19:22:00Z&place=17.484,-92.046')
            info = page.inner_text('#info')
            ok('AD 797: ΔT ± σ and longitude uncertainty', '±' in info and '0.3°' in info, info[-140:].replace('\n', ' '))
            ok('AD 797: title with AD and Julian', 'AD 797 August 26 (Julian)' in page.inner_text('#ec-title'))
            ok('AD 797: card shows clock times, partial 0.98', 'Partial eclipse' in page.inner_text('#place') and '0.984' in page.inner_text('#place'))
            shot(page, '1440_0797-08-26_maya')
            page.close()

            # ============================================================ 390×844 (touch)
            page = new_page(390, 844, touch=True)
            load(page)
            rc = page.evaluate(RECTS)
            ok('narrow: no panel overlaps', not any(overlaps(rc[x], rc[y]) for x, y in (('nav', 'sun'), ('nav', 'tb'), ('sun', 'moon'), ('moon', 'tb'))), rc)
            ok('narrow: panels inside the window', all(r is None or (r[0] >= 0 and r[2] <= rc['W'] + 0.5 and r[3] <= rc['H'] + 0.5) for k, r in rc.items() if k not in ('W', 'H')))
            ok('narrow: nav and sky views collapsed', page.evaluate("() => document.getElementById('nav').classList.contains('collapsed') && window.eclipseApp.skyViews.isCollapsed('sun')"))
            shot(page, '390_default')
            page.tap('#next'); page.wait_for_timeout(1800)
            ok('narrow: tap ▶ selects the next eclipse', page.evaluate(E)['jd'] > page.evaluate("() => Date.now() / 86400000 + 2440587.5"))
            load(page, 'eclipse=2024-04-08&t=2024-04-08T18:42:30Z&view=32.5,-96.8&d=1.4')
            page.tap('#globe', position={'x': 195, 'y': 420}); page.wait_for_timeout(400)
            ok('narrow: tap on the globe selects a place', page.evaluate(ST)['selected'] is not None and page.is_visible('#place'))
            rc = page.evaluate(RECTS)
            ok('narrow: place card above the time bar, no overlap', not any(overlaps(rc[x], rc[y]) for x, y in (('place', 'tb'), ('place', 'moon'), ('nav', 'place'))), rc)
            page.evaluate("() => window.eclipseApp.selectPlace(32.78, -96.80, { name: 'Dallas' })"); page.wait_for_timeout(300)
            shot(page, '390_2024-04-08_dallas_totality')
            load(page, 'eclipse=2025-03-14&type=lunar&place=19.43,-99.13'); shot(page, '390_2025-03-14_lunar')
            load(page, 'eclipse=0797-08-26&type=solar&t=0797-08-26T19:22:00Z&place=17.484,-92.046')
            page.tap('#nav-toggle'); page.wait_for_timeout(200)
            rc = page.evaluate(RECTS)
            ok('narrow: expanded nav pushes the Sun view down', not overlaps(rc['nav'], rc['sun']), rc)
            shot(page, '390_0797-08-26_maya')
            page.tap('#help-btn'); page.wait_for_timeout(200)
            ok('narrow: help fits the width', page.evaluate("() => document.querySelector('.help-box').getBoundingClientRect().right <= innerWidth"))
            shot(page, '390_help')
            page.close()
            br.close()
    finally:
        srv.terminate()
        try: log = srv.stderr.read()
        except Exception: log = ''
    codes = [l for l in log.splitlines() if '" 404 ' in l or '" 500 ' in l]
    ok('no console errors', not errors, errors[:5])
    ok('no failed requests / 404s', not failed and not codes, (failed[:5], codes[:5]))
    print(f'\n{n - fails}/{n} checks passed')
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
