// Full ELP/MPP02 lunar theory (Chapront & Francou 2003), LLR-fitted constants, for generating
// and verifying the truncated series in js/astro/data/elpmpp02.js. Not shipped to the page.
// Data: the 14 series files of ELP/MPP02 as re-formatted (radians/km) in
// github.com/ytliu0/ElpMpp02 (originals: ftp://cyrano-se.obspm.fr/pub/2_lunar_solutions/2_elpmpp02/).
// This is an independent JavaScript implementation of the published algorithm.
import fs from 'node:fs';

const PI = Math.PI;
const SEC = PI / 648000;      // arcsec -> rad
const DEG = PI / 180;

// ---- constants fitted to LLR (Chapront & Francou 2003, "corr = 0")
export const PARAMS = {
  Dw1_0: -0.10525, Dw2_0: 0.16826, Dw3_0: -0.10760, Deart_0: -0.04012, Dperi: -0.04854,
  Dw1_1: -0.32311, Dgam: 0.00069, De: 0.00005, Deart_1: 0.01442, Dep: 0.00226,
  Dw2_1: 0.08017, Dw3_1: -0.04317, Dw1_2: -0.03794, Dw1_3: 0, Dw1_4: 0, Dw2_2: 0, Dw2_3: 0, Dw3_2: 0, Dw3_3: 0,
};

function derived(p) {
  const am = 0.074801329, alpha = 0.002571881, dtsm = 2 * alpha / (3 * am), xa = 2 * alpha / 3;
  const bp = [[0.311079095, -0.103837907], [-0.004482398, 0.000668287], [-0.001102485, -0.001298072],
    [0.001056062, -0.000178028], [0.000050928, -0.000037342]];
  const w11 = (1732559343.73604 + p.Dw1_1) * SEC;
  const w21 = (14643420.3171 + p.Dw2_1) * SEC;
  const w31 = (-6967919.5383 + p.Dw3_1) * SEC;
  const x2 = w21 / w11, x3 = w31 / w11;
  const y2 = am * bp[0][0] + xa * bp[4][0], y3 = am * bp[0][1] + xa * bp[4][1];
  const Cw2_1 = (x2 - y2) * p.Dw1_1 + (y2 / am) * p.Deart_1 + w11 * bp[1][0] * p.Dgam + w11 * bp[2][0] * p.De + w11 * bp[3][0] * p.Dep;
  const Cw3_1 = (x3 - y3) * p.Dw1_1 + (y3 / am) * p.Deart_1 + w11 * bp[1][1] * p.Dgam + w11 * bp[2][1] * p.De + w11 * bp[3][1] * p.Dep;
  const delnu_nu = (0.55604 + p.Dw1_1) * SEC / w11;
  const dele = (0.01789 + p.De) * SEC;
  const delg = (-0.08066 + p.Dgam) * SEC;
  const delnp_nu = (-0.06424 + p.Deart_1) * SEC / w11;
  const delep = (-0.12879 + p.Dep) * SEC;
  return {
    Cw2_1, Cw3_1,
    fB1: -am * delnu_nu + delnp_nu, fB2: delg, fB3: dele, fB4: delep, fB5: -xa * delnu_nu + dtsm * delnp_nu,
    fA: 1 - 2 / 3 * delnu_nu,
  };
}

/** Argument polynomials, radians, coefficients of T^0..T^4 (T = TDB Julian centuries from J2000). */
export function argPolys(p = PARAMS) {
  const d = derived(p);
  const dms = (dg, m, s) => (dg + m / 60 * Math.sign(dg || 1) + s / 3600 * Math.sign(dg || 1)) * DEG;
  // note: the C++/Fortran write e.g. (-142 + 18/60 + 59.95571/3600) deg literally; keep that form
  const lit = (dg, m, s) => (dg + m / 60 + s / 3600) * DEG;
  const W1 = [lit(-142, 18, 59.95571 + p.Dw1_0), (1732559343.73604 + p.Dw1_1) * SEC, (-6.8084 + p.Dw1_2) * SEC, (0.006604 + p.Dw1_3) * SEC, (-3.169e-5 + p.Dw1_4) * SEC];
  const W2 = [lit(83, 21, 11.67475 + p.Dw2_0), (14643420.3171 + p.Dw2_1 + d.Cw2_1) * SEC, (-38.2631 + p.Dw2_2) * SEC, (-0.045047 + p.Dw2_3) * SEC, 0.00021301 * SEC];
  const W3 = [lit(125, 2, 40.39816 + p.Dw3_0), (-6967919.5383 + p.Dw3_1 + d.Cw3_1) * SEC, (6.359 + p.Dw3_2) * SEC, (0.007625 + p.Dw3_3) * SEC, -3.586e-5 * SEC];
  const Ea = [lit(100, 27, 59.13885 + p.Deart_0), (129597742.293 + p.Deart_1) * SEC, -0.0202 * SEC, 9e-6 * SEC, 1.5e-7 * SEC];
  const pom = [lit(102, 56, 14.45766 + p.Dperi), 1161.24342 * SEC, 0.529265 * SEC, -1.1814e-4 * SEC, 1.1379e-5 * SEC];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const lin = (a0, a1) => [a0, a1, 0, 0, 0];
  const D = add(sub(W1, Ea), [PI, 0, 0, 0, 0]);
  const F = sub(W1, W3), L = sub(W1, W2), Lp = sub(Ea, pom);
  const zeta = add(W1, [0, 0.02438029560881907, 0, 0, 0]);
  const Me = lin(lit(-108, 15, 3.216919), 538101628.66888 * SEC);
  const Ve = lin(lit(-179, 58, 44.758419), 210664136.45777 * SEC);
  const EM = lin(lit(100, 27, 59.13885), 129597742.293 * SEC);
  const Ma = lin(lit(-5, 26, 3.642778), 68905077.65936 * SEC);
  const Ju = lin(lit(34, 21, 5.379392), 10925660.57335 * SEC);
  const Sa = lin(lit(50, 4, 38.902495), 4399609.33632 * SEC);
  const Ur = lin(lit(-46, 3, 4.354234), 1542482.57845 * SEC);
  const Ne = lin(lit(-56, 20, 56.808371), 786547.897 * SEC);
  void dms;
  return { W1, D, F, L, Lp, zeta, Me, Ve, EM, Ma, Ju, Sa, Ur, Ne, facs: d };
}

/**
 * Load all terms as {coord: 0 lon|1 lat|2 dist, k: power of T, A, phase0, mult[13]} where the term is
 * A * T^k * sin(phase0 + sum mult_i * arg_i); arg order D F L Lp Me Ve EM Ma Ju Sa Ur Ne zeta.
 * Main-problem distance (cosine) terms get phase0 = pi/2.
 */
export function loadTerms(dir) {
  const args = argPolys();
  const f = args.facs;
  const terms = [];
  const readLines = (name) => fs.readFileSync(`${dir}/${name}`, 'utf8').trim().split('\n').slice(1).map((l) => l.trim().split(/\s+/).map(Number));
  const ra0 = 384747.961370173 / 384747.980674318;
  [['elp_main.long', 0], ['elp_main.lat', 1], ['elp_main.dist', 2]].forEach(([name, coord]) => {
    for (const v of readLines(name)) {
      const [i0, i1, i2, i3, A, B1, B2, B3, B4, B5] = v;
      let amp = (coord === 2 ? f.fA : 1) * A + f.fB1 * B1 + f.fB2 * B2 + f.fB3 * B3 + f.fB4 * B4 + f.fB5 * B5;
      if (coord === 2) amp *= ra0;
      terms.push({ coord, k: 0, A: amp, phase0: coord === 2 ? PI / 2 : 0, mult: [i0, i1, i2, i3, 0, 0, 0, 0, 0, 0, 0, 0, 0], main: true });
    }
  });
  const pert = [['longT0', 0, 0], ['longT1', 0, 1], ['longT2', 0, 2], ['longT3', 0, 3], ['latT0', 1, 0], ['latT1', 1, 1], ['latT2', 1, 2],
    ['distT0', 2, 0], ['distT1', 2, 1], ['distT2', 2, 2], ['distT3', 2, 3]];
  for (const [suf, coord, k] of pert) {
    for (const v of readLines('elp_pert.' + suf)) {
      const mult = v.slice(0, 13);
      let A = v[13];
      if (coord === 2) A *= ra0;
      terms.push({ coord, k, A, phase0: v[14], mult, main: false });
    }
  }
  return { terms, args };
}

const ARG_ORDER = ['D', 'F', 'L', 'Lp', 'Me', 'Ve', 'EM', 'Ma', 'Ju', 'Sa', 'Ur', 'Ne', 'zeta'];
export { ARG_ORDER };

/** Phase polynomial (5 coefficients) of a term. */
export function termPoly(term, args) {
  const c = [term.phase0, 0, 0, 0, 0];
  for (let j = 0; j < 13; j++) {
    const m = term.mult[j];
    if (!m) continue;
    const a = args[ARG_ORDER[j]];
    for (let q = 0; q < 5; q++) c[q] += m * a[q];
  }
  return c;
}

/** Laskar P,Q rotation (mean ecliptic of date / departure point -> J2000 ecliptic & equinox). */
export function toJ2000(T, lon, lat, r) {
  const T2 = T * T, T3 = T2 * T, T4 = T3 * T, T5 = T4 * T;
  const x0 = r * Math.cos(lon) * Math.cos(lat), y0 = r * Math.sin(lon) * Math.cos(lat), z0 = r * Math.sin(lat);
  const P = 0.10180391e-4 * T + 0.47020439e-6 * T2 - 0.5417367e-9 * T3 - 0.2507948e-11 * T4 + 0.463486e-14 * T5;
  const Q = -0.113469002e-3 * T + 0.12372674e-6 * T2 + 0.12654170e-8 * T3 - 0.1371808e-11 * T4 - 0.320334e-14 * T5;
  const sq = Math.sqrt(1 - P * P - Q * Q);
  return [
    (1 - 2 * P * P) * x0 + 2 * P * Q * y0 + 2 * P * sq * z0,
    2 * P * Q * x0 + (1 - 2 * Q * Q) * y0 - 2 * Q * sq * z0,
    -2 * P * sq * x0 + 2 * Q * sq * y0 + (1 - 2 * P * P - 2 * Q * Q) * z0,
  ];
}

/** Build an evaluator over a term list (each with coord,k,A,poly). Returns f(T) -> {lon, lat, r, xyz}. */
export function makeEvaluator(terms, args) {
  const prepared = terms.map((t) => ({ ...t, poly: t.poly || termPoly(t, args) }));
  const W1 = args.W1;
  return function (T) {
    const s = [0, 0, 0];
    const Tk = [1, T, T * T, T * T * T];
    for (const t of prepared) {
      const c = t.poly;
      const ph = c[0] + T * (c[1] + T * (c[2] + T * (c[3] + T * c[4])));
      s[t.coord] += t.A * Tk[t.k] * Math.sin(ph);
    }
    const lon = W1[0] + T * (W1[1] + T * (W1[2] + T * (W1[3] + T * W1[4]))) + s[0];
    const lat = s[1];
    const r = s[2];
    return { lon, lat, r, xyz: toJ2000(T, lon, lat, r) };
  };
}
