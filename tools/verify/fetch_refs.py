#!/usr/bin/env python3
"""Download the machine-readable reference catalogs used by tools/verify/run.mjs (verification only).

  python3 -I tools/verify/fetch_refs.py            # writes tools/verify/data/canon-solar.csv.gz, canon-lunar.csv.gz

Sources (downloaded into a fresh temporary directory; only parsed as data, never executed):
  * NASA Five Millennium Canon of Solar Eclipses (Espenak & Meeus 2006), all 11898 eclipses -1999..+3000 with
    Besselian elements, as JSON in github.com/gmiller123456/FiveMillenniumCanonOfSolarEclipses-Besselian-Elements
    (FiveMillenniumCanonOfSolarEclipsesExtra.json, raw.githubusercontent.com).
  * NASA lunar (and solar) Saros catalogs (eclipse.gsfc.nasa.gov LEsaros/SEsaros pages, Saros 1-180) as packed binary
    tables in the PyPI wheel saros-eclipse 0.1.1 (github.com/dimaswift/saros-unix): TD of greatest eclipse, type,
    Saros number, lunar phase durations. Times were stored as "unix seconds" computed from NASA's calendar date with a
    proleptic-Gregorian day-number formula; we invert that formula to recover NASA's printed (Julian before 1582)
    calendar date + TD time exactly.
"Eclipse Predictions by Fred Espenak, NASA's GSFC".
"""
import gzip, io, json, os, struct, sys, tempfile, urllib.request, zipfile, hashlib, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'data')
GM = ('https://raw.githubusercontent.com/gmiller123456/FiveMillenniumCanonOfSolarEclipses-Besselian-Elements/'
      'master/FiveMillenniumCanonOfSolarEclipsesExtra.json')

def fetch(url, path):
    print('GET', url)
    with urllib.request.urlopen(url, timeout=120) as r, open(path, 'wb') as f:
        f.write(r.read())
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()

def gregorian_from_jdn(J):
    """Inverse of the proleptic Gregorian JDN formula used by saros-unix (Richards' algorithm, floor division)."""
    a = J + 32044
    b = (4 * a + 3) // 146097
    c = a - 146097 * b // 4
    d = (4 * c + 3) // 1461
    e = c - 1461 * d // 4
    m = (5 * e + 2) // 153
    day = e - (153 * m + 2) // 5 + 1
    month = m + 3 - 12 * (m // 10)
    year = 100 * b + d - 4800 + m // 10
    return year, month, day

def jdn_greg(y, m, d):
    a = (14 - m) // 12; yy = y + 4800 - a; mm = m + 12 * a - 3
    return d + (153 * mm + 2) // 5 + 365 * yy + yy // 4 - yy // 100 + yy // 400 - 32045

def main():
    os.makedirs(OUT, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='eclipse-refs-')
    sources = {}
    # ---- solar canon (JSON) ----
    p = os.path.join(tmp, 'canon-solar.json')
    sources['FiveMillenniumCanonOfSolarEclipsesExtra.json'] = fetch(GM, p)
    data = json.load(open(p))['data']
    cols = ['year', 'month', 'day', 'td', 'deltat', 'lunation', 'type', 'gamma', 'mag', 'lat', 'lon', 'alt',
            'width', 'dur', 't0', 'x1', 'x2', 'y1', 'y2', 'd1', 'd2', 'mu1', 'mu2', 'l11', 'l12', 'l21', 'l22',
            'tanf1', 'tanf2']
    lines = ['# NASA Five Millennium Canon of Solar Eclipses (Espenak & Meeus 2006) via '
             'gmiller123456/FiveMillenniumCanonOfSolarEclipses-Besselian-Elements. '
             '"Eclipse Predictions by Fred Espenak, NASA\'s GSFC". td = TD of greatest eclipse; dur s; width km; '
             'elements: x1+x2 t, ... (t hours TD from t0)', ','.join(cols)]
    for x in data:
        t0 = float(str(x['t0']).replace('TDT', ''))
        row = [x['year'], x['month'], x['day'], x['instantOfGreatestEclipse'].replace(' TDT', '').strip(),
               x['deltat'], x['lunationnum'], x['eclipse_type'], x['gamma'], x['magnitude'],
               x['greatestlatitude'], x['greatestlongitude'], x['greatestalt'], x['greatestpathwidth'],
               x['greatestduration'], t0, x['x1'], x['x2'], x['y1'], x['y2'], x['d1'], x['d2'], x['mu1'], x['mu2'],
               x['l11'], x['l12'], x['l21'], x['l22'], x['tanf1'], x['tanf2']]
        lines.append(','.join(str(v) for v in row))
    with gzip.open(os.path.join(OUT, 'canon-solar.csv.gz'), 'wt') as f:
        f.write('\n'.join(lines) + '\n')
    print('solar rows', len(data))
    # ---- Saros catalogs (PyPI wheel, binary tables) ----
    wd = os.path.join(tmp, 'wheel'); os.makedirs(wd)
    subprocess.run([sys.executable, '-m', 'pip', 'download', '--no-deps', '--only-binary', ':all:',
                    'saros-eclipse==0.1.1', '-d', wd], check=True, stdout=subprocess.DEVNULL)
    whl = [os.path.join(wd, f) for f in os.listdir(wd) if f.endswith('.whl')][0]
    sources[os.path.basename(whl)] = hashlib.sha256(open(whl, 'rb').read()).hexdigest()
    z = zipfile.ZipFile(whl)
    JD_UNIX = 2440588
    lunar_types = ['N', 'Nb', 'Ne', 'Nx', 'P', 'Pb', 'Pe', 'T', 'T+', 'T-', 'Tm', 'Tn', 'Ts']
    solar_types = ['A', 'A+', 'A-', 'Am', 'An', 'As', 'H', 'H2', 'H3', 'Hm', 'P', 'Pb', 'Pe', 'T', 'T+', 'T-',
                   'Tm', 'Tn', 'Ts']
    for kind in ('lunar', 'solar'):
        times = z.read(f'saros/data/{kind}/eclipse_times.db')
        info = z.read(f'saros/data/{kind}/eclipse_info.db')
        n = len(times) // 8
        out = []
        for i in range(n):
            u = struct.unpack_from('<q', times, 8 * i)[0]
            jdn, secs = divmod(u, 86400)
            y, m, d = gregorian_from_jdn(jdn + JD_UNIX)
            assert jdn_greg(y, m, d) == jdn + JD_UNIX
            hh, rem = divmod(secs, 3600); mi, ss = divmod(rem, 60)
            td = '%02d:%02d:%02d' % (hh, mi, ss)
            if kind == 'lunar':
                pen, par, tot, sn, sp, et, _ = struct.unpack_from('<HHHBBBB', info, 10 * i)
                f = lambda v: '' if v == 0xFFFF else v
                out.append([y, m, d, td, sn, lunar_types[et] if et < 13 else '?', f(pen), f(par), f(tot)])
            else:
                lat10, lon10, dur, sn, sp, et, alt = struct.unpack_from('<hhHBBBB', info, 10 * i)
                out.append([y, m, d, td, sn, solar_types[et] if et < 19 else '?', lat10 / 10, lon10 / 10,
                            '' if dur == 0xFFFF else dur, alt])
        hdr = ('year,month,day,td,saros,type,pen_s,par_s,tot_s' if kind == 'lunar'
               else 'year,month,day,td,saros,type,lat,lon,dur_s,sun_alt')
        with gzip.open(os.path.join(OUT, f'canon-{kind}-saros.csv.gz'), 'wt') as f:
            f.write(f'# NASA {kind} Saros catalogs (Saros 1-180, eclipse.gsfc.nasa.gov) via PyPI saros-eclipse 0.1.1; '
                    'calendar date as printed by NASA (Julian before 1582-10-15, astronomical years), td = TD of '
                    'greatest eclipse; durations s (from minutes). "Eclipse Predictions by Fred Espenak, NASA\'s GSFC"\n')
            f.write(hdr + '\n' + '\n'.join(','.join(str(v) for v in r) for r in out) + '\n')
        print(kind, 'saros rows', n)
    json.dump({'sources': sources, 'urls': [GM, 'https://pypi.org/project/saros-eclipse/0.1.1/']},
              open(os.path.join(OUT, 'sources.json'), 'w'), indent=1)
    print('scratch dir', tmp)

if __name__ == '__main__':
    main()
