#!/usr/bin/env python3
"""Reference Sun/Moon positions from JPL DE406 (verification only, not shipped to the page).

Needs: pip install numpy pyerfa ; pip download --no-deps de406 (PyPI package by B. Rhodes, old
jplephem .npy format, -3000..+3000) and unpack it; pass the directory holding constants.npy.

  python3 tools/astro/de406_ref.py /tmp/pyref/x/de406-1997.1/de406 tests/data/de406-sunmoon.json

For N pseudo-random TT instants between -1999 and +3000 (plus fixed ones) writes:
  jdTT, moonJ2000 (geometric geocentric Moon, km, J2000 *ecliptic* frame, eps0 = 84381.406"),
  sunJ2000 (apparent geocentric Sun direction (light time + aberration) * geometric distance, AU, J2000 ecliptic),
  moonApp / sunApp: apparent RA/Dec of date (deg, true equator & equinox; Vondrak 2011 long-term
  precession eraLtpb + IAU 2000A nutation) and distances (km / AU).
"""
import sys, json, math
import numpy as np
import erfa

D = sys.argv[1]
OUT = sys.argv[2]
N = int(sys.argv[3]) if len(sys.argv) > 3 else 600

c = np.load(D + '/constants.npy', allow_pickle=True)
K = dict((k.decode() if isinstance(k, bytes) else k, v) for k, v in c)
JA, JO = K['jalpha'], K['jomega']
EMRAT, AU, CL = K['EMRAT'], K['AU'], K['CLIGHT']
sets = {n: np.load(D + '/jpl-%s.npy' % n, mmap_mode='r') for n in ('moon', 'sun', 'earthmoon')}

def cheb(name, jd):
    s = sets[name]
    nset, _, ncoef = s.shape
    dps = (JO - JA) / nset
    idx, off = divmod(jd - JA, dps)
    idx = int(idx)
    co = np.array(s[idx])
    x = 2 * off / dps - 1
    T = np.zeros(ncoef); dT = np.zeros(ncoef)
    T[0] = 1; T[1] = x; dT[1] = 1
    for i in range(2, ncoef):
        T[i] = 2 * x * T[i - 1] - T[i - 2]
        dT[i] = 2 * T[i - 1] + 2 * x * dT[i - 1] - dT[i - 2]
    pos = co @ T
    vel = (co @ dT) * 2 / dps  # km/day
    return pos, vel

def earth_bary(jd):
    emb, vemb = cheb('earthmoon', jd)
    m, vm = cheb('moon', jd)
    return emb - m / (1 + EMRAT), vemb - vm / (1 + EMRAT)

def moon_bary(jd):
    emb, _ = cheb('earthmoon', jd)
    m, _ = cheb('moon', jd)
    return emb + m * EMRAT / (1 + EMRAT)

def sun_bary(jd):
    return cheb('sun', jd)[0]

eps0 = 84381.406 / 3600 * math.pi / 180
ce, se = math.cos(eps0), math.sin(eps0)
def eq2ecl(v):
    return [v[0], ce * v[1] + se * v[2], -se * v[1] + ce * v[2]]

def apparent(jd, target):
    """Apparent geocentric direction (light time + aberration) times the geometric distance (km, ICRF axes)."""
    e, ve = earth_bary(jd)
    p = target(jd) - e
    for _ in range(3):
        tau = np.linalg.norm(p) / CL / 86400
        p = target(jd - tau) - e
    d = np.linalg.norm(p)
    sdist = np.linalg.norm(e - sun_bary(jd)) / AU
    v = ve / 86400 / CL
    bm1 = math.sqrt(1 - v @ v)
    u = erfa.ab(p / d, v, sdist, bm1)
    return u * np.linalg.norm(target(jd) - e)   # apparent direction, geometric distance

def ofdate(jd, vec):
    epj = 2000 + (jd - 2451545) / 365.25
    P = erfa.ltpb(epj)                       # ICRS -> mean equator & equinox of date
    dpsi, deps = erfa.nut00a(jd, 0)
    epsa = erfa.obl06(jd, 0)                 # nutation matrix around the mean obliquity
    Nm = erfa.numat(epsa, dpsi, deps)
    v = Nm @ (P @ vec)
    r = np.linalg.norm(v)
    ra = math.degrees(math.atan2(v[1], v[0])) % 360
    dec = math.degrees(math.asin(v[2] / r))
    return ra, dec, r, math.degrees(dpsi), math.degrees(deps)

rng = np.random.default_rng(20261215)
lo = 2451545 + (-1999 - 2000) * 365.25
hi = 2451545 + (3000 - 2000) * 365.25
jds = list(rng.uniform(lo, hi, N))
jds += [2448724.5, 2448908.5, 2451545.0, 2460409.26, 1507900.5, 990557.0, 1999000.5]
rows = []
for jd in jds:
    m, _ = cheb('moon', jd)
    sunapp = apparent(jd, sun_bary)
    moonapp = apparent(jd, moon_bary)
    mra, mdec, mr, dpsi, deps = ofdate(jd, moonapp)
    sra, sdec, sr, _, _ = ofdate(jd, sunapp)
    rows.append({
        'jdTT': jd,
        'moonJ2000': eq2ecl(list(m)),
        'sunJ2000': eq2ecl(list(sunapp / AU)),
        'moonApp': [mra, mdec, mr],
        'sunApp': [sra, sdec, sr / AU],
        'nut': [dpsi, deps],
    })
with open(OUT, 'w') as f:
    json.dump({'source': 'JPL DE406 via PyPI de406 (1997.1); ERFA ltpb + nut00a + obl06; ab()',
               'rows': rows}, f, separators=(',', ':'))
print('wrote', len(rows), 'rows to', OUT)
