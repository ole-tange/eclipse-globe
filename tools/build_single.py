#!/usr/bin/env python3
"""Build one self-contained offline HTML file (works from file://) out of dist/.
Usage: python3 tools/build_single.py [out.html]   (needs esbuild in /tmp/esb/node_modules/.bin)"""
import base64, json, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'eclipse-globe-offline.html')
ESBUILD = os.environ.get('ESBUILD', '/tmp/esb/node_modules/.bin/esbuild')

tmp = tempfile.mkdtemp(prefix='single-')
src = os.path.join(tmp, 'src')
shutil.copytree(DIST, src)

def patch(rel, old, new):
    p = os.path.join(src, rel)
    s = open(p).read()
    assert old in s, (rel, old)
    open(p, 'w').write(s.replace(old, new))

# assets come from inlined data URIs instead of files
patch('js/globe.js', 'loader.load(assetBase + file,', 'loader.load((window.__ASSETS && window.__ASSETS[file]) || assetBase + file,')
patch('js/skyviews.js', "moonImg.src = assetBase + 'moon.jpg';", "moonImg.src = (window.__ASSETS && window.__ASSETS['moon.jpg']) || assetBase + 'moon.jpg';")
patch('js/labels.js', 'const ready = (cities ? Promise.resolve(cities)', 'cities = cities || window.__CITIES;\n  const ready = (cities ? Promise.resolve(cities)')

bundle = os.path.join(tmp, 'bundle.js')
subprocess.run([ESBUILD, os.path.join(src, 'js/main.js'), '--bundle', '--format=iife', '--minify',
                '--target=es2020', f'--alias:three={os.path.join(src, "vendor/three.module.js")}',
                f'--alias:three/addons={os.path.join(src, "vendor/addons")}', f'--outfile={bundle}'], check=True)

def data_uri(name, mime):
    with open(os.path.join(src, 'assets', name), 'rb') as f:
        return f'data:{mime};base64,' + base64.b64encode(f.read()).decode()

assets = {n: data_uri(n, 'image/jpeg') for n in ('earth-day.jpg', 'earth-night.jpg', 'earth-day-8k.jpg', 'earth-night-8k.jpg', 'earth-specular.jpg', 'moon.jpg')}
cities = json.load(open(os.path.join(src, 'assets/cities.json')))
css = open(os.path.join(src, 'css/ui.css')).read()
js = open(bundle).read()
safe = lambda s: s.replace('</script', '<\\/script').replace('<!--', '<\\!--')

html = open(os.path.join(src, 'index.html')).read()
html = html.replace('<link rel="stylesheet" href="css/ui.css">', '<style>\n' + css.replace('</style', '<\\/style') + '\n</style>')
html = re.sub(r'<script type="importmap">.*?</script>\s*', '', html, flags=re.S)
data = ('<script>window.__ASSETS=' + safe(json.dumps(assets)) + ';window.__CITIES=' +
        safe(json.dumps(cities, ensure_ascii=False, separators=(',', ':'))) + ';</script>\n')
html = html.replace('<script type="module" src="js/main.js"></script>', data + '<script>\n' + safe(js) + '\n</script>')
assert 'src="js/' not in html and 'href="css/' not in html
open(OUT, 'w').write(html)
shutil.rmtree(tmp)
print(OUT, os.path.getsize(OUT), 'bytes')
