#!/usr/bin/env python3
"""Independent eclipse reference values for tools/verify/run.mjs (verification only, never shipped).

Shares NO code with js/astro/: positions come from JPL ephemerides and standard libraries, the eclipse geometry
is re-derived here from first principles (shadow axis, topocentric disc separation, Danjon shadow).

  python3 -I tools/verify/independent.py TARGETS.json OUT.json [--de421 PATH/de421.bsp] [--de406 DIR]

* Modern (1900-2050): Skyfield (Rhodes) + JPL DE421 (de421.bsp from the PyPI wheel skyfield-data 7.0.0).
  Apparent positions (light time, aberration, deflection), IAU 2000A nutation, IAU 2006 precession, ITRS frame
  (no polar motion), WGS84 observers; Earth rotation from a constant delta_t = the value given in TARGETS (ours),
  so geometry is compared at equal ΔT.
* Ancient (-1999..1900): JPL DE406 (PyPI package de406 1997.1, old jplephem .npy layout; -3000..+3000) read with
  our own Chebyshev evaluator + ERFA (pyerfa): ab() aberration, ltpb() long-term precession (Vondrak 2011),
  nut00a() nutation, gst06() sidereal time. ΔT = value given in TARGETS (the Canon's).
Conventions as NASA: Moon radius k1 = 0.2725076 R (penumbral contacts), k2 = 0.272281 R (umbral), Sun 959.63"
at 1 AU, lunar shadow by Danjon (1.01 x Earth's parallax), Earth radius 6378.137 km, WGS84.
"""
import json, math, sys
import numpy as np

R = 6378.137
F = 1 / 298.257223563
E2 = F * (2 - F)
AU = 149597870.7
K1, K2 = 0.2725076, 0.272281
RSUN = AU * math.tan(959.63 / 206264.80624709636)
ASEC = math.pi / 648000

args = sys.argv[1:]
TARGETS, OUT = args[0], args[1]
DE421 = args[args.index('--de421') + 1] if '--de421' in args else None
DE406_DIR = args[args.index('--de406') + 1] if '--de406' in args else None

# ----------------------------------------------------------------------------------------------- providers
class Skyfield:
    name = 'Skyfield + JPL DE421'
    def __init__(self, path):
        from skyfield.api import load_file, load
        from skyfield.framelib import itrs
        self.load, self.itrs = load, itrs
        self.eph = load_file(path)
        self.earth, self.sun, self.moon = self.eph['earth'], self.eph['sun'], self.eph['moon']
        self.ts = {}
    def sun_moon(self, jdtt, dT):
        """ECEF (ITRS) apparent vectors in km, arrays (3, N)."""
        ts = self.ts.get(dT) or self.ts.setdefault(dT, self.load.timescale(delta_t=dT))
        t = ts.tt_jd(np.atleast_1d(np.asarray(jdtt, float)))
        e = self.earth.at(t)
        S = e.observe(self.sun).apparent().frame_xyz(self.itrs).km
        M = e.observe(self.moon).apparent().frame_xyz(self.itrs).km
        return S, M

class DE406:
    name = 'JPL DE406 + ERFA'
    def __init__(self, d):
        import erfa
        self.erfa = erfa
        c = np.load(d + '/constants.npy', allow_pickle=False)  # structured (name, value) array, no pickle
        K = dict((k.decode() if isinstance(k, bytes) else k, v) for k, v in c)
        self.JA, self.JO, self.EMRAT, self.CL = K['jalpha'], K['jomega'], K['EMRAT'], K['CLIGHT']
        self.sets = {n: np.load(d + '/jpl-%s.npy' % n, mmap_mode='r') for n in ('moon', 'sun', 'earthmoon')}
    def cheb(self, name, jd, vel=False):
        s = self.sets[name]
        nset, _, ncoef = s.shape
        dps = (self.JO - self.JA) / nset
        idx, off = divmod(jd - self.JA, dps)
        co = np.array(s[int(idx)])
        x = 2 * off / dps - 1
        T = np.zeros(ncoef); dT = np.zeros(ncoef)
        T[0] = 1; T[1] = x; dT[1] = 1
        for i in range(2, ncoef):
            T[i] = 2 * x * T[i - 1] - T[i - 2]
            dT[i] = 2 * T[i - 1] + 2 * x * dT[i - 1] - dT[i - 2]
        return co @ T, (co @ dT) * 2 / dps
    def earth(self, jd):
        emb, vemb = self.cheb('earthmoon', jd, True)
        m, vm = self.cheb('moon', jd, True)
        return emb - m / (1 + self.EMRAT), vemb - vm / (1 + self.EMRAT)
    def moonb(self, jd):
        emb, _ = self.cheb('earthmoon', jd); m, _ = self.cheb('moon', jd)
        return emb + m * self.EMRAT / (1 + self.EMRAT)
    def sunb(self, jd):
        return self.cheb('sun', jd)[0]
    def apparent(self, jd, target, e, ve):
        p = target(jd) - e
        for _ in range(3):
            p = target(jd - np.linalg.norm(p) / self.CL / 86400) - e
        d = np.linalg.norm(p)
        v = ve / 86400 / self.CL
        sd = np.linalg.norm(e - self.sunb(jd)) / AU
        return self.erfa.ab(p / d, v, sd, math.sqrt(1 - v @ v)) * d
    def sun_moon(self, jdtt, dT):
        jdtt = np.atleast_1d(np.asarray(jdtt, float))
        S = np.zeros((3, len(jdtt))); M = np.zeros((3, len(jdtt)))
        er = self.erfa
        for i, jd in enumerate(jdtt):
            e, ve = self.earth(jd)
            s = self.apparent(jd, self.sunb, e, ve)
            m = self.apparent(jd, self.moonb, e, ve)
            P = er.ltpb(2000 + (jd - 2451545) / 365.25)
            dpsi, deps = er.nut00a(jd, 0)
            N = er.numat(er.obl06(jd, 0), dpsi, deps)
            ut = jd - dT / 86400
            g = er.gst06(ut, 0, jd, 0, N @ P)
            Rz = np.array([[math.cos(g), math.sin(g), 0], [-math.sin(g), math.cos(g), 0], [0, 0, 1]])
            Q = Rz @ N @ P
            S[:, i] = Q @ s; M[:, i] = Q @ m
        return S, M

# ----------------------------------------------------------------------------------------------- geometry
def geodetic_to_ecef(lat, lon, h=0.0):
    la, lo = math.radians(lat), math.radians(lon)
    n = R / math.sqrt(1 - E2 * math.sin(la) ** 2)
    return np.array([(n + h) * math.cos(la) * math.cos(lo), (n + h) * math.cos(la) * math.sin(lo),
                     (n * (1 - E2) + h) * math.sin(la)])

def ecef_to_geodetic(p):
    x, y, z = p
    lon = math.degrees(math.atan2(y, x))
    rho = math.hypot(x, y)
    lat = math.atan2(z, rho * (1 - E2))
    for _ in range(10):
        n = R / math.sqrt(1 - E2 * math.sin(lat) ** 2)
        h = rho / math.cos(lat) - n
        lat = math.atan2(z, rho * (1 - E2 * n / (n + h)))
    return math.degrees(lat), lon

def axis_info(S, M):
    """Shadow axis (Sun->Moon) vs Earth's centre: gamma (signed, Earth radii) and unit vector u."""
    u = (M - S) / np.linalg.norm(M - S, axis=0)
    p = M - np.sum(M * u, axis=0) * u
    g = np.linalg.norm(p, axis=0) / R * np.sign(p[2])
    return g, u

def axis_surface(Sv, Mv):
    """First intersection of the axis with the WGS84 ellipsoid (None if it misses)."""
    u = (Mv - Sv) / np.linalg.norm(Mv - Sv)
    sc = np.array([1, 1, 1 / math.sqrt(1 - E2)])
    m, d = Mv * sc / R, u * sc / R
    a, b, c = d @ d, 2 * m @ d, m @ m - 1
    disc = b * b - 4 * a * c
    if disc < 0:
        return None
    s = (-b - math.sqrt(disc)) / (2 * a)
    return Mv + s * u

def golden(f, a, b, tol=1e-9):
    g = (math.sqrt(5) - 1) / 2
    c, d = b - g * (b - a), a + g * (b - a)
    fc, fd = f(c), f(d)
    while b - a > tol:
        if fc < fd:
            b, d, fd = d, c, fc; c = b - g * (b - a); fc = f(c)
        else:
            a, c, fc = c, d, fd; d = a + g * (b - a); fd = f(d)
    return (a + b) / 2

def parabolic_min(t, y):
    i = int(np.argmin(y))
    i = min(max(i, 1), len(y) - 2)
    y0, y1, y2 = y[i - 1], y[i], y[i + 1]
    den = y0 - 2 * y1 + y2
    dx = 0.5 * (y0 - y2) / den if den != 0 else 0
    h = t[1] - t[0]
    return t[i] + dx * h, y1 - 0.25 * (y0 - y2) * dx

def roots(t, y):
    """Sign changes of y(t) by linear interpolation (dense grid)."""
    out = []
    s = np.sign(y)
    for i in np.nonzero(s[:-1] * s[1:] < 0)[0]:
        out.append(t[i] - y[i] * (t[i + 1] - t[i]) / (y[i + 1] - y[i]))
    return out

def overlap(s, r, m):
    """Fraction of the Sun's disc (radius r) covered by the Moon (radius m) at centre distance s."""
    if s >= r + m: return 0.0
    if s <= abs(r - m): return min(1.0, (m / r) ** 2)
    a = math.acos((s * s + r * r - m * m) / (2 * s * r)); b = math.acos((s * s + m * m - r * r) / (2 * s * m))
    return (r * r * (a - math.sin(2 * a) / 2) + m * m * (b - math.sin(2 * b) / 2)) / (math.pi * r * r)

def disc_quantities(S, M, O):
    """Topocentric separation and radii (radians) for observer O (km ECEF) over arrays S, M (3,N)."""
    s, m = S - O[:, None], M - O[:, None]
    ds, dm = np.linalg.norm(s, axis=0), np.linalg.norm(m, axis=0)
    sep = np.arctan2(np.linalg.norm(np.cross(s.T, m.T), axis=1), np.sum(s * m, axis=0))
    rs = np.arcsin(RSUN / ds)
    rm1, rm2 = np.arcsin(K1 * R / dm), np.arcsin(K2 * R / dm)
    nrm = O * np.array([1, 1, 1 / (1 - E2)]); nrm = nrm / np.linalg.norm(nrm)
    alt = np.degrees(np.arcsin(np.sum(s * nrm[:, None], axis=0) / ds))
    return sep, rs, rm1, rm2, alt

# ----------------------------------------------------------------------------------------------- solar
def solar_greatest(P, jd0, dT, span=0.15):
    f = lambda t: abs(axis_info(*P.sun_moon(t, dT))[0][0])
    t = golden(f, jd0 - span, jd0 + span, 1e-8)
    S, M = P.sun_moon(t, dT)
    g, _ = axis_info(S, M)
    res = {'jdTT': t, 'gamma': float(g[0])}
    pt = axis_surface(S[:, 0], M[:, 0])
    if pt is not None:
        res['lat'], res['lon'] = ecef_to_geodetic(pt)
    return res

def local_solar(P, lat, lon, h, jd0, dT, half=0.17, step=1.0):
    """Local circumstances by dense sampling (1 s) of the topocentric discs around jd0 (TT)."""
    t = jd0 + np.arange(-half * 86400, half * 86400 + step, step) / 86400
    S, M = P.sun_moon(t, dT)
    O = geodetic_to_ecef(lat, lon, h)
    sep, rs, rm1, rm2, alt = disc_quantities(S, M, O)
    tmax, smin = parabolic_min(t, sep)
    i = int(np.argmin(np.abs(t - tmax)))
    out = {'max': tmax, 'sep': smin}
    c14 = roots(t, sep - (rs + rm1))
    c23 = roots(t, sep - np.abs(rm2 - rs))
    out['C1'] = min([x for x in c14 if x < tmax], default=None)
    out['C4'] = max([x for x in c14 if x > tmax], default=None)
    out['C2'] = max([x for x in c23 if x < tmax], default=None)
    out['C3'] = min([x for x in c23 if x > tmax], default=None)
    r, m1, m2 = rs[i], rm1[i], rm2[i]
    out['magnitude'] = (r + m1 - smin) / (2 * r + m1 - m2)
    out['obscuration'] = overlap(smin, r, m1)
    out['ratio'] = m2 / r
    out['sunAlt'] = float(alt[i])
    return out

def limb_point(P, jd_g, dT):
    """WGS84 surface point closest to the shadow axis (non-central eclipses), geodetic lat/lon."""
    S, M = P.sun_moon(jd_g, dT); S, M = S[:, 0], M[:, 0]
    u = (M - S) / np.linalg.norm(M - S)
    def dist(la, lo):
        la, lo = np.radians(la), np.radians(lo)
        n = R / np.sqrt(1 - E2 * np.sin(la) ** 2)
        p = np.stack([n * np.cos(la) * np.cos(lo), n * np.cos(la) * np.sin(lo), n * (1 - E2) * np.sin(la)])
        v = p - M[:, None, None] if p.ndim == 3 else p - M
        w = np.tensordot(u, v, axes=1)
        return np.linalg.norm(v - (u[:, None, None] * w if p.ndim == 3 else u * w), axis=0)
    LA, LO = np.meshgrid(np.arange(-89.5, 90, 0.5), np.arange(-180, 180, 0.5), indexing='ij')
    D = dist(LA, LO)
    i, j = np.unravel_index(np.argmin(D), D.shape)
    la, lo, st = LA[i, j], LO[i, j], 0.25
    while st > 1e-7:
        c = min((float(dist(la + a * st, lo + b * st)), la + a * st, lo + b * st) for a in (-1, 0, 1) for b in (-1, 0, 1))
        if c[1] == la and c[2] == lo: st /= 2
        la, lo = c[1], c[2]
    return la, lo

def central_duration_width(P, jd_g, lat, lon, dT):
    """Duration of the central phase at (lat, lon) and path width perpendicular to the central line."""
    loc = local_solar(P, lat, lon, 0, jd_g, dT, half=0.02, step=0.5)
    dur = (loc['C3'] - loc['C2']) * 86400 if loc['C2'] and loc['C3'] else None
    # central-line direction from axis points 60 s apart
    pts = []
    for dt in (-60, 60):
        S, M = P.sun_moon(jd_g + dt / 86400, dT)
        pts.append(axis_surface(S[:, 0], M[:, 0]))
    G = geodetic_to_ecef(lat, lon)
    nrm = G * np.array([1, 1, 1 / (1 - E2)]); nrm /= np.linalg.norm(nrm)
    v = pts[1] - pts[0]; v -= (v @ nrm) * nrm; v /= np.linalg.norm(v)
    perp = np.cross(nrm, v)
    t = jd_g + np.arange(-900, 901, 2.0) / 86400
    S, M = P.sun_moon(t, dT)

    def surf(d):
        q = G + d * perp
        la, lo = ecef_to_geodetic(q)
        return geodetic_to_ecef(la, lo)

    def f(d):
        sep, rs, _, rm2, _ = disc_quantities(S, M, surf(d))
        y = sep - np.abs(rm2 - rs)
        return parabolic_min(t, y)[1]

    lim = []
    for sgn in (1, -1):
        a, b = 0.0, 20.0
        while f(sgn * b) < 0 and b < 3000: a, b = b, b * 1.6
        for _ in range(40):
            mid = (a + b) / 2
            if f(sgn * mid) < 0: a = mid
            else: b = mid
        lim.append(surf(sgn * (a + b) / 2))
    width = float(np.linalg.norm(lim[0] - lim[1]))
    return dur, width, loc

# ----------------------------------------------------------------------------------------------- lunar
def lunar_quantities(S, M):
    ds, dm = np.linalg.norm(S, axis=0), np.linalg.norm(M, axis=0)
    ang = np.arctan2(np.linalg.norm(np.cross(-S.T, M.T), axis=1), np.sum(-S * M, axis=0))
    pm, ps = np.arcsin(R / dm), 8.794 * ASEC * AU / ds
    ss = np.arcsin(RSUN / ds)
    rm = np.arcsin(K1 * R / dm)
    return ang, 1.01 * pm - ss + ps, 1.01 * pm + ss + ps, rm, dm

def lunar(P, jd0, dT, half=0.2, step=1.0):
    t = jd0 + np.arange(-half * 86400, half * 86400 + step, step) / 86400
    S, M = P.sun_moon(t, dT)
    ang, ru, rp, rm, dm = lunar_quantities(S, M)
    tmax, amin = parabolic_min(t, ang)
    i = int(np.argmin(np.abs(t - tmax)))
    # sign of gamma: Moon north (+z of date ~ ECEF z) of the shadow axis
    axis = -S[:, i] / np.linalg.norm(S[:, i])
    north = np.sign(M[2, i] / dm[i] - axis[2] * (M[:, i] @ axis) / dm[i])
    out = {'max': tmax, 'gamma': float(north * math.sin(amin) * dm[i] / R),
           'umbral': float((ru[i] + rm[i] - amin) / (2 * rm[i])),
           'penumbral': float((rp[i] + rm[i] - amin) / (2 * rm[i]))}
    for name, y in (('P', ang - (rp + rm)), ('U', ang - (ru + rm)), ('T', ang - (ru - rm))):
        r = roots(t, y)
        a = [x for x in r if x < tmax]; b = [x for x in r if x > tmax]
        out[name + '1'] = max(a) if a else None
        out[name + '4'] = min(b) if b else None
    out = {('U2' if k == 'T1' else 'U3' if k == 'T4' else k): v for k, v in out.items()}
    return out

def lunar_greatest_scalar(P, jd0, dT):
    def f(t):
        S, M = P.sun_moon(t, dT)
        return lunar_quantities(S, M)[0][0]
    t = golden(f, jd0 - 0.1, jd0 + 0.1, 1e-8)
    S, M = P.sun_moon(t, dT)
    ang, ru, rp, rm, dm = lunar_quantities(S, M)
    axis = -S[:, 0] / np.linalg.norm(S[:, 0])
    north = np.sign(M[2, 0] - axis[2] * (M[:, 0] @ axis))
    return {'max': t, 'gamma': float(north * math.sin(ang[0]) * dm[0] / R),
            'umbral': float((ru[0] + rm[0] - ang[0]) / (2 * rm[0])),
            'penumbral': float((rp[0] + rm[0] - ang[0]) / (2 * rm[0]))}

def grazing_solar(P, jd0, dT):
    """Does the umbra/antumbra touch the ellipsoid? min over time of (separation - |rM - rS|) at the limb point
    closest to the axis (arcsec; < 0 = the central phase is seen somewhere, Sun on the horizon)."""
    g = solar_greatest(P, jd0, dT, span=0.06)
    best = None
    for dt in np.arange(-40, 41, 2) / 1440:
        t = g['jdTT'] + dt
        la, lo = limb_point(P, t, dT)
        S, M = P.sun_moon(t, dT)
        sep, rs, rm1, rm2, alt = disc_quantities(S, M, geodetic_to_ecef(la, lo))
        v = float(sep[0] - abs(rm2[0] - rs[0])) / ASEC
        if best is None or v < best[0]:
            best = (v, bool(rm2[0] > rs[0]))
    return {'gamma': g['gamma'], 'margin': best[0], 'moonBigger': best[1]}

def subsolar(P, jdtt, dT):
    S, _ = P.sun_moon(jdtt, dT)
    s = S[:, 0]
    return {'lat': math.degrees(math.atan2(s[2], math.hypot(s[0], s[1]))),
            'lon': math.degrees(math.atan2(s[1], s[0]))}

# ----------------------------------------------------------------------------------------------- main
def main():
    T = json.load(open(TARGETS))
    out = {'providers': {}, 'solarCentral': [], 'local': [], 'lunar': [], 'ancientSolar': [], 'ancientLunar': [],
           'subsolar': [], 'skyfieldLunar': []}
    if DE421:
        P = Skyfield(DE421)
        out['providers']['modern'] = P.name
        for e in T['solarCentral']:
            g = solar_greatest(P, e['jdTT'], e['deltaT'])
            r = {'id': e['id'], **g}
            if 'lat' in g:
                dur, width, loc = central_duration_width(P, g['jdTT'], g['lat'], g['lon'], e['deltaT'])
                r.update(duration=dur, width=width, sunAlt=loc['sunAlt'])
            out['solarCentral'].append(r)
            print('solar', e['id'], r.get('width'), r.get('duration'), flush=True)
        out['solarLimb'] = []
        for e in T.get('solarLimb', []):
            g = solar_greatest(P, e['jdTT'], e['deltaT'])
            la, lo = limb_point(P, g['jdTT'], e['deltaT'])
            out['solarLimb'].append({'id': e['id'], 'jdTT': g['jdTT'], 'gamma': g['gamma'], 'lat': la, 'lon': lo})
            print('limb', e['id'], la, lo, flush=True)
        for c in T['local']:
            loc = local_solar(P, c['lat'], c['lon'], c.get('height', 0), c['jdTT'], c['deltaT'])
            out['local'].append({'id': c['id'], **loc})
            print('local', c['id'], flush=True)
        for e in T['lunar']:
            out['lunar'].append({'id': e['id'], **lunar(P, e['jdTT'], e['deltaT'])})
            print('lunar', e['id'], flush=True)
        for s in T['subsolar']:
            if 1900 <= s['year'] <= 2050:
                out['subsolar'].append({'id': s['id'], 'provider': 'modern', **subsolar(P, s['jdTT'], s['deltaT'])})
        # Skyfield's own lunar-eclipse finder (Explanatory Supplement 11.2.3, Danjon) as a catalog-level check
        from skyfield import eclipselib
        ts = P.load.timescale()
        t, y, det = eclipselib.lunar_eclipses(ts.tt(1900, 1, 1), ts.tt(2050, 1, 1), P.eph)
        for i in range(len(t)):
            out['skyfieldLunar'].append([float(t.tt[i]), int(y[i]), float(det['umbral_magnitude'][i]),
                                         float(det['penumbral_magnitude'][i])])
    if DE406_DIR:
        P = DE406(DE406_DIR)
        out['providers']['ancient'] = P.name
        for e in T['ancientSolar']:
            out['ancientSolar'].append({'id': e['id'], **solar_greatest(P, e['jdTT'], e['deltaT'], span=0.06)})
            print('ancient solar', e['id'], flush=True)
        for e in T['ancientLunar']:
            out['ancientLunar'].append({'id': e['id'], **lunar_greatest_scalar(P, e['jdTT'], e['deltaT'])})
            print('ancient lunar', e['id'], flush=True)
        out['grazingSolar'] = [{'id': e['id'], **grazing_solar(P, e['jdTT'], e['deltaT'])} for e in T.get('grazingSolar', [])]
        out['grazingLunar'] = [{'id': e['id'], **lunar_greatest_scalar(P, e['jdTT'], e['deltaT'])} for e in T.get('grazingLunar', [])]
        for s in T['subsolar']:
            out['subsolar'].append({'id': s['id'], 'provider': 'ancient', **subsolar(P, s['jdTT'], s['deltaT'])})
    json.dump(out, open(OUT, 'w'), indent=0)
    print('wrote', OUT)

if __name__ == '__main__':
    main()
