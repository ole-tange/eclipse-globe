# Eclipse maths — independent verification (task 9)

Generated 2026-12-16 03:20 UTC by `node tools/verify/run.mjs` (full −1999…+3000).
All times TT/TD unless marked UT. Δ = ours − reference. Positive Δt = ours later.

## References

| reference | what | how obtained | independent of our code? |
|---|---|---|---|
| NASA **Five Millennium Canon of Solar Eclipses** (Espenak & Meeus 2006), all 11 898 eclipses −1999…+3000 | type, TD of greatest eclipse, ΔT, lunation, γ, magnitude, greatest-eclipse lat/lon/Sun alt, path width, central duration, Besselian elements | JSON from github.com/gmiller123456/FiveMillenniumCanonOfSolarEclipses-Besselian-Elements (raw.githubusercontent.com), `tools/verify/fetch_refs.py` | yes (VSOP87/ELP-2000/82, NASA software) |
| NASA **Saros catalogs** (SEsaros/LEsaros pages, Saros 1–180) | solar: saros, type incl. non-central suffix +/−; lunar: TD of greatest eclipse, type, saros, penumbral/partial/total durations — all 12 064 lunar eclipses −1999…+3000 | PyPI wheel `saros-eclipse` 0.1.1 (binary tables; our own parser, the time encoding inverted exactly) | yes |
| Canon rows transcribed in task 5 (`tests/data/nasa-canon-spot.json`) | lunar γ, umbral/penumbral magnitudes | text extraction of eclipse.gsfc.nasa.gov pages | yes |
| **Skyfield 1.55 + JPL DE421** (1900–2050) | Sun/Moon apparent ITRS positions; our own independent geometry in `tools/verify/independent.py` (shadow axis, topocentric discs, Danjon shadow); also Skyfield's own `eclipselib.lunar_eclipses` | PyPI `skyfield`, `skyfield-data` 7.0.0 (de421.bsp) | yes (JPL numerical ephemeris, IAU 2000A/2006, different code) |
| **JPL DE406 + ERFA** (ancient) | Sun/Moon positions −3000…+3000, Vondrák long-term precession, IAU 2000A nutation, GST06 | PyPI `de406` (1997.1) + `pyerfa`, own Chebyshev reader | yes (ephemeris), shares only the ΔT value passed in |

NASA eclipse.gsfc.nasa.gov itself is blocked here; the catalogs are third-party mirrors of NASA's tables (spot-checked against the task-5 transcriptions: identical). "Eclipse Predictions by Fred Espenak, NASA's GSFC".
Independent providers used in this run: Skyfield + JPL DE421; JPL DE406 + ERFA.

## Summary

* Checks failing their tolerance: **0** (all rows/tables above marked pass/FAIL).
* Solar Canon: 11898/11898 matched; kind differences 2, central/non-central 0, saros 0. Modern (1900–2100) greatest-eclipse time max 0.9 s, |Δγ| ≤ 0.0005, |Δmag| ≤ 0.0008 over all 5000 years.
* Lunar Canon: 11633/11634 matched; kind differences 0, saros 0; modern time max 3.0 s.
* Independent (Skyfield + DE421), 39 central eclipses 1910–2045: greatest eclipse ≤ 0.5 s, |Δγ| ≤ 4e-5, greatest point ≤ 0.74 km, central duration ≤ 0.02 s, path width ≤ 0.07 %.
* Local circumstances at 14 place/eclipse pairs vs Skyfield + DE421: contacts and maximum ≤ 0.62 s, magnitude ≤ 5e-5, obscuration ≤ 5e-5.
* 16 lunar eclipses 2000–2029, all contacts vs Skyfield + DE421: ≤ 0.49 s.
* Maya era AD 250–900 vs JPL DE406: greatest eclipse ≤ 3.4 s, γ ≤ 1e-4 — the real limit is ΔT (σ ≈ 1.3–3 min → paths uncertain by ±30–75 km east–west, see section 6).
* Known reference-side differences (not errors in our code, confirmed independently): Canon path widths for low Sun (section 1/3), Canon limb points of non-central eclipses (≤ 0.2°), Saros tables lacking series outside 1–180; ancient time offsets = ELP-2000/82 (Canon) vs ELP/MPP02 ≈ DE406 (ours).
* Runtime 33 s.

## 1. Solar eclipses: whole Canon (−1999…+3000)

Our search (`findEclipses`, ΔT model `canon` = the Canon's own ΔT polynomials) vs all 11898 Canon eclipses, matched by lunation number. Scan time 5.9 s for 23963 eclipses.

|  | all | partial | annular | total | hybrid | non-central total/annular |
|---|---|---|---|---|---|---|
| Canon | 11898 | 4200 | 3956 | 3173 | 569 | 93 |
| ours | 11900 | 4202 | 3955 | 3174 | 569 | 94 |

Unmatched Canon rows: 0. Kind differences: 2 — -1577-3-30 Canon P γ 1.0109 mag 0.9998 / ours total γ 1.0107 mag 1.0001 — DE406: the umbra touches the Earth's limb by 0.16″ → total; 332-3-13 Canon A γ 1.0036 mag 0.9779 / ours partial γ 1.0037 mag 0.9777 — DE406: the antumbra misses the Earth's limb by 0.25″ → partial. (Sub-arcsecond grazing cases.)
Central/non-central differences: 0.
Saros differences: 0 (of 11604 with a Saros-catalog row).

Per era (|Δ| max; time also rms and mean). Canon lat/lon are rounded to 0.1° (±0.05° = ±5.6 km), γ/magnitude to 0.0001.

| years | n | Δt greatest max/rms/mean (s) | |ΔΔT| s | |Δγ| | |Δmag| | greatest point, central: n: dist max / rms (km) | limb or Sun < 5°: n: dist max / rms (km) | tolerance (t, γ, mag, central, limb) |  |
|---|---|---|---|---|---|---|---|---|---|
| -1999…-1001 | 2399 | 102.0 / 55.7 / -53.5 | 0.15 | 0.0005 | 0.0008 | 1536: 47.8 / 21.1 | 863: 31.5 / 14.9 | 150 s, 0.001, 0.001, 80 km, 80 km | pass |
| -1000…-1 | 2372 | 50.7 / 26.7 / -25.4 | 0.12 | 0.0004 | 0.0006 | 1490: 28.6 / 11.0 | 882: 29.9 / 11.5 | 60 s, 0.0008, 0.0008, 40 km, 40 km | pass |
| 0…999 | 2352 | 17.5 / 9.1 / -8.4 | 0.09 | 0.0002 | 0.0004 | 1506: 13.4 / 5.5 | 846: 23.0 / 10.2 | 20 s, 0.0006, 0.0006, 20 km, 30 km | pass |
| 1000…1599 | 1416 | 4.3 / 1.6 / -1.2 | 0.07 | 0.0002 | 0.0002 | 909: 8.1 / 4.2 | 507: 22.6 / 9.9 | 10 s, 0.0006, 0.0006, 12 km, 30 km | pass |
| 1600…1899 | 741 | 1.1 / 0.4 / +0.2 | 0.05 | 0.0001 | 0.0001 | 471: 7.1 / 4.2 | 270: 20.4 / 9.8 | 5 s, 0.0006, 0.0006, 12 km, 30 km | pass |
| 1900…2099 | 452 | 0.9 / 0.3 / +0.1 | 0.09 | 0.0001 | 0.0001 | 287: 7.4 / 4.1 | 165: 23.5 / 10.7 | 3 s, 0.0006, 0.0006, 12 km, 30 km | pass |
| 2100…3000 | 2166 | 6.8 / 3.1 / -2.4 | 0.08 | 0.0002 | 0.0003 | 1371: 9.5 / 4.3 | 795: 22.2 / 9.8 | 10 s, 0.0006, 0.0006, 12 km, 30 km | pass |

Non-central eclipses (partial, and total/annular whose axis misses the Earth): the greatest-eclipse point is on the Earth's limb (Sun on the horizon). The Canon's limb points differ from ours by up to ~0.2° in latitude — sometimes they look like geocentric instead of geodetic latitudes, sometimes not. An independent computation (closest WGS84 surface point to the shadow axis, Skyfield/DE421, section 3) agrees with ours to ≤ 0.01° for 2022-10-25 (ours 61.77°N 77.28°E, Canon 61.6°N 77.4°E) and 2025-03-29 (ours 61.25°N 77.21°W, Canon 61.1°N 77.1°W).

The time offset grows into the past because the Canon used ELP-2000/82 (with the ṅ correction) while we use ELP/MPP02 (LLR); ours agrees with JPL DE406 there (section 5, and task 5: Moon vs DE406 ≤ 16″ at −2000). It is far below σ(ΔT) (37 min at 2000 BC). The longitude differences in the oldest era follow from the same time offset (15″ of rotation per second).

### Besselian elements at the Canon's t0 (our `besselianAt`, Canon ΔT) vs the Canon's polynomial constant terms

x, y, l1, l2 in Earth radii (1e-4 ER ≈ 0.64 km), d and μ in degrees. NASA tabulates μ for ΔT = 0 (ΔT is applied when longitudes are computed), so ours is evaluated with ΔT = 0 here. x/y differences in the old eras are the Moon-theory time offset of the first table (x moves ~0.55 ER/h); d differences at −2000 (≤ 12″) are the precession model (Vondrák 2011 vs the Canon's older precession).

| years | n | |Δx| | |Δy| | |Δd|° | |Δμ|° | |Δl1| | |Δl2| | tolerance |  |
|---|---|---|---|---|---|---|---|---|---|
| -1999…-1001 | 2399 | 1.5e-2 | 7.9e-3 | 3.3e-3 | 1.1e-3 | 3.0e-5 | 1.0e-5 | x,y 2e-2, d 5e-3°, μ 5e-3°, l 5e-5 | pass |
| -1000…-1 | 2372 | 7.4e-3 | 3.9e-3 | 1.3e-3 | 1.0e-3 | 2.6e-5 | 6.4e-6 | x,y 1e-2, d 2e-3°, μ 5e-3°, l 5e-5 | pass |
| 0…999 | 2352 | 2.5e-3 | 1.4e-3 | 4.5e-4 | 9.8e-4 | 2.5e-5 | 4.9e-6 | x,y 3e-3, d 1e-3°, μ 5e-3°, l 5e-5 | pass |
| 1000…1599 | 1416 | 6.3e-4 | 3.7e-4 | 2.6e-4 | 7.2e-4 | 2.4e-5 | 4.3e-6 | x,y 1e-3, d 5e-4°, μ 5e-3°, l 5e-5 | pass |
| 1600…1899 | 741 | 8.2e-5 | 6.3e-5 | 1.3e-4 | 3.8e-4 | 2.4e-5 | 4.3e-6 | x,y 2e-4, d 2e-4°, μ 5e-3°, l 5e-5 | pass |
| 1900…2099 | 452 | 6.7e-5 | 5.0e-5 | 4.1e-5 | 1.2e-4 | 2.4e-5 | 4.3e-6 | x,y 2e-4, d 2e-4°, μ 5e-3°, l 5e-5 | pass |
| 2100…3000 | 2166 | 9.7e-4 | 4.3e-4 | 4.1e-4 | 1.1e-3 | 2.4e-5 | 4.4e-6 | x,y 2e-3, d 5e-4°, μ 5e-3°, l 5e-5 | pass |

### Central duration and path width at greatest eclipse (`greatestEclipseCircumstances`) — every central eclipse

Tolerance per eclipse: duration max(1.5 s, 1 %) (Canon rounds to 1 s), width max(1 km, 1 %) (Canon 0.1 km) when the Sun is ≥ 35° high at greatest eclipse. For lower Sun the Canon's widths are systematically NARROWER than the true width perpendicular to the track (up to ~10 % near γ ≈ ±0.97); the independent Skyfield/DE421 geometry in section 3 (1910-05-09, 1932-03-07, 1979-08-22, 2026-02-17, 2033-03-30 …) agrees with OURS to ≤ 0.1 %, so these are listed as information (mean / max relative difference), not failures.

| years | n central | Δduration max/rms (s) | Sun ≥ 25°: n: Δwidth max/rms (km) | max |Δwidth| % | Sun < 25°: n: Δwidth mean / max | outside tol. |  |
|---|---|---|---|---|---|---|---|
| -1999…-1001 | 1522 | 0.7 / 0.30 | 1261: 2.91 / 0.31 | 6.92 | 261: +1.5 % / 28.4 % | 0 | pass |
| -1000…-1 | 1483 | 0.7 / 0.31 | 1229: 2.26 / 0.24 | 22.84 | 254: +1.6 % / 26.8 % | 0 | pass |
| 0…999 | 1493 | 0.7 / 0.31 | 1232: 1.81 / 0.23 | 11.19 | 261: +1.0 % / 23.9 % | 0 | pass |
| 1000…1599 | 903 | 0.7 / 0.31 | 738: 2.38 / 0.27 | 10.31 | 165: +1.2 % / 32.1 % | 0 | pass |
| 1600…1899 | 470 | 0.7 / 0.29 | 394: 1.12 / 0.25 | 14.45 | 76: +0.7 % / 7.1 % | 0 | pass |
| 1900…2099 | 287 | 0.6 / 0.31 | 227: 1.63 / 0.19 | 35.78 | 60: -0.3 % / 64.8 % | 0 | pass |
| 2100…3000 | 1359 | 0.7 / 0.31 | 1141: 2.07 / 0.24 | 5.47 | 218: +0.9 % / 15.4 % | 0 | pass |

## 2. Lunar eclipses: whole Canon (−1999…+3000)

Our search (Danjon shadow, ΔT `canon`) vs the 11634 NASA lunar eclipses of the Saros catalogs in the range, matched by time.

|  | all | penumbral | partial | total |
|---|---|---|---|---|
| Canon | 11634 | 4137 | 4037 | 3460 |
| ours | 12063 | 4377 | 4206 | 3480 |

The Saros tables only cover series 1–180, so 430 of our eclipses in series -20…0 and 181…183 (mostly before −1300 and after 2890) have no Canon row here; the task-5 totals of the full lunar Canon (12 064: 4378 penumbral, 4207 partial, 3479 total) vs ours (12063: 4377, 4206, 3480) still hold. Ours in series 1–180 without a row: 0.
Canon rows we do not find: 1 — -780-12-13 N (Saros 61, penumbral phase 5.2 min; DE406 penumbral magnitude -0.00018: grazing).
Kind differences: 0. Saros differences: 0.

| years | n | Δt greatest max/rms/mean (s) | Δ pen. dur. max/rms (min) | Δ partial max/rms | Δ total max/rms | durations outside tol. | time tol. |  |
|---|---|---|---|---|---|---|---|---|
| -1999…-1001 | 2011 | 107.1 / 53.4 / -51.2 | 1.53 / 0.105 | 0.52 / 0.071 | 1.24 / 0.105 | 0 | 150 s | pass |
| -1000…-1 | 2390 | 50.2 / 26.8 / -25.5 | 2.76 / 0.126 | 1.31 / 0.083 | 1.14 / 0.084 | 0 | 60 s | pass |
| 0…999 | 2395 | 17.7 / 9.1 / -8.4 | 2.84 / 0.099 | 0.46 / 0.060 | 1.43 / 0.086 | 0 | 20 s | pass |
| 1000…1599 | 1449 | 6.9 / 1.8 / -1.2 | 0.86 / 0.080 | 0.92 / 0.053 | 0.22 / 0.035 | 0 | 10 s | pass |
| 1600…1899 | 755 | 3.4 / 0.9 / +0.1 | 0.44 / 0.070 | 0.08 / 0.035 | 0.07 / 0.030 | 0 | 5 s | pass |
| 1900…2099 | 457 | 3.0 / 0.7 / +0.1 | 0.75 / 0.079 | 0.07 / 0.034 | 0.13 / 0.032 | 0 | 5 s | pass |
| 2100…3000 | 2176 | 8.4 / 3.2 / -2.3 | 0.64 / 0.072 | 0.22 / 0.037 | 0.20 / 0.037 | 0 | 10 s | pass |

Durations (ours from `lunarCircumstances`, refined contacts) vs the Saros tables (rounded to 0.1 min). Duration tolerance max(0.2 min (0.25–0.4 before AD 1000), dur·δm/mag) with δm = the era’s magnitude tolerance of section 1 (0.0006 … 0.001): the largest differences are grazing phases (e.g. 2027-07-18 penumbral magnitude 0.0013, 11.8 min) where a 0.0001 magnitude difference changes the duration by minutes.

### Lunar γ and magnitudes vs 35 transcribed Canon rows

|Δγ| max 0.0002, |Δ umbral mag| max 0.0003, |Δ penumbral mag| max 0.0003 (tolerance 0.0006) — pass.

<details><summary>rows (ours / Canon)</summary>

| date | type | γ | umbral mag | penumbral mag | Δt s |
|---|---|---|---|---|---|
| 2018-07-27 | T+ | 0.1168 / 0.1168 | 1.6086 / 1.6087 | 2.6791 / 2.6792 | +0 |
| 2019-01-21 | T | 0.3684 / 0.3684 | 1.1952 / 1.1953 | 2.1683 / 2.1684 | +0 |
| 2021-05-26 | T | 0.4774 / 0.4774 | 1.0094 / 1.0095 | 1.9539 / 1.954 | -0 |
| 2022-11-08 | T+ | 0.2570 / 0.257 | 1.3588 / 1.3589 | 2.4142 / 2.4143 | +0 |
| 2023-05-05 | N | -1.0349 / -1.0349 | -0.0457 / -0.0457 | 0.9636 / 0.9636 | -1 |
| 2023-10-28 | P | 0.9471 / 0.9471 | 0.1220 / 0.122 | 1.1179 / 1.1181 | -1 |
| 2025-03-14 | T | 0.3484 / 0.3484 | 1.1784 / 1.1784 | 2.2594 / 2.2595 | +0 |
| 2025-09-07 | T | -0.2752 / -0.2752 | 1.3618 / 1.3619 | 2.3439 / 2.344 | -0 |
| 2029-06-26 | T+ | 0.0124 / 0.0124 | 1.8435 / 1.8436 | 2.8265 / 2.8266 | +1 |
| 0790-01-06 | N | -1.5250 / -1.525 | -0.9410 / -0.9409 | 0.0599 / 0.0601 | -5 |
| 0790-02-04 | N | 1.1732 / 1.1732 | -0.2821 / -0.2819 | 0.6919 / 0.6922 | -4 |
| 0790-07-01 | N | 1.4567 / 1.4568 | -0.8190 / -0.819 | 0.1886 / 0.1886 | -5 |
| 0790-07-30 | N | -1.2567 / -1.2566 | -0.4680 / -0.4677 | 0.5722 / 0.5725 | -4 |
| 0790-12-26 | P | -0.9043 / -0.9044 | 0.1692 / 0.1691 | 1.2284 / 1.2283 | -5 |
| 0791-06-20 | P | 0.6454 / 0.6455 | 0.6949 / 0.6948 | 1.6520 / 1.652 | -6 |
| 0791-12-15 | T | -0.2356 / -0.2357 | 1.3747 / 1.3746 | 2.4772 / 2.4772 | -6 |
| 0792-06-09 | T | -0.1021 / -0.102 | 1.7002 / 1.7005 | 2.6403 / 2.6406 | -6 |
| 0792-12-03 | T | 0.4415 / 0.4413 | 1.0001 / 1.0004 | 2.0964 / 2.0967 | -6 |
| 0793-05-30 | P | -0.8615 / -0.8615 | 0.2936 / 0.2938 | 1.2601 / 1.2604 | -5 |
| 0793-11-22 | N | 1.1001 / 1.1 | -0.1834 / -0.1832 | 0.8623 / 0.8626 | -6 |
| 0794-04-20 | N | 1.0538 / 1.0539 | -0.1013 / -0.1015 | 0.9502 / 0.9501 | -3 |
| 0794-10-13 | P | -0.9681 / -0.9682 | 0.0973 / 0.0972 | 1.0654 / 1.0653 | -4 |
| 0795-04-09 | T | 0.3222 / 0.3224 | 1.2277 / 1.2275 | 2.3062 / 2.3061 | -5 |
| 0795-10-03 | T | -0.2894 / -0.2895 | 1.3423 / 1.3421 | 2.3110 / 2.311 | -5 |
| 0796-03-28 | T | -0.4226 / -0.4225 | 1.0547 / 1.055 | 2.1107 / 2.111 | -6 |
| 0796-09-21 | T | 0.4304 / 0.4303 | 1.0632 / 1.0635 | 2.0729 / 2.0732 | -6 |
| 0797-02-16 | Ne | 1.5428 / 1.543 | -0.9664 / -0.9666 | 0.0196 / 0.0196 | -3 |
| 0797-03-17 | N | -1.1301 / -1.1301 | -0.2179 / -0.2178 | 0.7863 / 0.7865 | -7 |
| 0797-09-11 | N | 1.2065 / 1.2065 | -0.3867 / -0.3866 | 0.6751 / 0.6753 | -7 |
| 0798-02-05 | P | 0.8366 / 0.8368 | 0.3407 / 0.3405 | 1.3044 / 1.3042 | -5 |
| 0798-08-01 | P | -0.9451 / -0.9452 | 0.0894 / 0.0892 | 1.1586 / 1.1585 | -4 |
| 0799-01-26 | T | 0.1655 / 0.1656 | 1.5609 / 1.5608 | 2.5475 / 2.5475 | -4 |
| 0799-07-21 | T | -0.1583 / -0.1584 | 1.5560 / 1.5559 | 2.5789 / 2.5789 | -5 |
| 0800-01-15 | P | -0.5540 / -0.5539 | 0.8203 / 0.8205 | 1.8628 / 1.863 | -4 |
| 0800-07-10 | P | 0.6038 / 0.6037 | 0.7658 / 0.766 | 1.7337 / 1.734 | -4 |

</details>

### Cross-check with astronomy-engine 2.1 (npm), 1900–2100

|  | ours | astronomy-engine | kind differences | Δt max / rms (s) |
|---|---|---|---|---|
| solar | 454 | 454 | 21 | 11.8 / 3.7 |
| lunar | 459 | 459 | 3 | 18.1 / 5.1 |

Kind differences are known model differences (task 5): AE calls non-central total/annular eclipses "partial" and uses a different lunar shadow model (grazing umbral cases).

## 3. Solar path geometry vs Skyfield + DE421 (independent geometry)

Greatest eclipse = minimum distance of the shadow axis from the Earth's centre; point = axis ∩ WGS84; duration = C2→C3 at that point from topocentric disc radii (k2 = 0.272281, Sun 959.63″); width = distance between the two places on the perpendicular to the track where the umbra/antumbra just touches (min over time of separation − |rMoon − rSun| = 0). Same ΔT on both sides (ours).

| date | kind | Δt (s) | γ (Δγ) | greatest lat, lon (ours) | Δpos (km) | duration s ours / ref | width km ours / ref | Canon (dur, width, Sun alt) | tol 3 s, 3e-4, 3 km, 1 s, max(1 km, 0.5 %) |
|---|---|---|---|---|---|---|---|---|---|
| 1961-08-11 | annular | +0.5 | -0.8859 (+0.00000) | -45.83, 4.04 | 0.07 | 395.4 / 395.4 | 503.9 / 503.8 | 395 s, 499.5 km, Sun 27.3° | pass |
| 1910-05-09 | total | +0.2 | -0.9437 (-0.00001) | -48.18, 125.24 | 0.10 | 255.2 / 255.2 | 602.5 / 602.3 | 255 s, 594.5 km, Sun 18.8° | pass |
| 1932-03-07 | annular | +0.4 | -0.9673 (+0.00002) | -60.74, 134.42 | 0.51 | 319.2 / 319.2 | 1204.2 / 1203.5 | 319 s, 1083.1 km, Sun 14.1° | pass |
| 1979-08-22 | annular | +0.4 | -0.9632 (+0.00002) | -59.58, -108.53 | 0.41 | 362.8 / 362.8 | 1021.0 / 1020.6 | 363 s, 953.1 km, Sun 14.9° | pass |
| 1985-11-12 | total | +0.1 | -0.9795 (+0.00002) | -68.55, -142.62 | 0.58 | 118.7 / 118.7 | 708.2 / 708.3 | 119 s, 690.1 km, Sun 10.8° | pass |
| 2021-12-04 | total | +0.3 | -0.9526 (+0.00004) | -76.78, -46.21 | 0.74 | 114.4 / 114.4 | 417.6 / 417.7 | 114 s, 418.7 km, Sun 17.2° | pass |
| 2026-02-17 | annular | -0.1 | -0.9743 (+0.00000) | -64.72, 86.73 | 0.07 | 139.7 / 139.7 | 637.6 / 637.5 | 140 s, 616.3 km, Sun 12.3° | pass |
| 2033-03-30 | total | +0.1 | 0.9778 (+0.00001) | 71.32, -155.86 | 0.20 | 156.9 / 156.9 | 817.9 / 817.3 | 157 s, 781.1 km, Sun 11.2° | pass |
| 1919-05-29 | total | +0.2 | -0.2955 (-0.00000) | 4.38, -16.71 | 0.05 | 410.6 / 410.6 | 244.3 / 244.3 | 411 s, 244.4 km, Sun 72.8° | pass |
| 1955-06-20 | total | +0.1 | -0.1528 (-0.00001) | 14.76, 116.99 | 0.07 | 427.6 / 427.6 | 253.5 / 253.5 | 428 s, 253.7 km, Sun 81.3° | pass |
| 1973-06-30 | total | +0.2 | -0.0785 (-0.00002) | 18.84, 5.63 | 0.16 | 423.4 / 423.4 | 256.3 / 256.3 | 424 s, 256.5 km, Sun 85.6° | pass |
| 1991-07-11 | total | +0.1 | -0.0041 (-0.00002) | 22.00, -105.21 | 0.16 | 412.9 / 412.9 | 257.8 / 257.8 | 413 s, 258.0 km, Sun 89.9° | pass |
| 1999-08-11 | total | +0.0 | 0.5062 (-0.00001) | 45.08, 24.30 | 0.09 | 142.8 / 142.8 | 112.2 / 112.2 | 143 s, 112.3 km, Sun 59.3° | pass |
| 2001-06-21 | total | +0.1 | -0.5702 (-0.00002) | -11.26, 2.75 | 0.18 | 296.4 / 296.4 | 200.1 / 200.1 | 297 s, 200.0 km, Sun 55.2° | pass |
| 2002-06-10 | annular | +0.1 | 0.1994 (+0.00003) | 34.55, -178.62 | 0.19 | 22.9 / 22.9 | 13.5 / 13.5 | 23 s, 13.5 km, Sun 78.3° | pass |
| 2005-04-08 | hybrid | +0.0 | -0.3473 (+0.00001) | -10.57, -118.99 | 0.06 | 42.0 / 42.0 | 27.0 / 27.0 | 42 s, 27.0 km, Sun 69.6° | pass |
| 2006-03-29 | total | +0.3 | 0.3843 (-0.00003) | 23.15, 16.75 | 0.17 | 246.5 / 246.5 | 183.5 / 183.5 | 247 s, 183.5 km, Sun 67.3° | pass |
| 2009-07-22 | total | +0.1 | 0.0698 (-0.00001) | 24.22, 144.12 | 0.06 | 398.7 / 398.7 | 258.3 / 258.3 | 399 s, 258.5 km, Sun 85.9° | pass |
| 2010-07-11 | total | -0.0 | -0.6788 (-0.00000) | -19.75, -121.88 | 0.01 | 320.1 / 320.1 | 259.0 / 258.9 | 320 s, 258.6 km, Sun 47.1° | pass |
| 2012-05-20 | annular | +0.1 | 0.4828 (-0.00002) | 49.09, 176.27 | 0.13 | 346.4 / 346.4 | 237.0 / 237.0 | 346 s, 236.9 km, Sun 60.9° | pass |
| 2012-11-13 | total | +0.3 | -0.3719 (-0.00003) | -39.96, -161.34 | 0.27 | 242.1 / 242.1 | 178.9 / 178.9 | 242 s, 179.0 km, Sun 68.0° | pass |
| 2013-11-03 | hybrid | +0.1 | 0.3271 (-0.00003) | 3.49, -11.70 | 0.21 | 99.4 / 99.4 | 57.5 / 57.5 | 100 s, 57.5 km, Sun 70.9° | pass |
| 2015-03-20 | total | +0.2 | 0.9454 (+0.00000) | 64.43, -6.65 | 0.08 | 166.8 / 166.8 | 465.2 / 465.1 | 167 s, 462.5 km, Sun 18.5° | pass |
| 2016-03-09 | total | +0.3 | 0.2610 (+0.00002) | 10.12, 148.79 | 0.23 | 249.3 / 249.3 | 155.0 / 155.0 | 249 s, 155.1 km, Sun 74.8° | pass |
| 2017-08-21 | total | +0.1 | 0.4367 (-0.00002) | 36.97, -87.67 | 0.16 | 160.0 / 160.0 | 114.7 / 114.7 | 160 s, 114.7 km, Sun 63.9° | pass |
| 2019-07-02 | total | +0.2 | -0.6466 (+0.00000) | -17.39, -109.00 | 0.05 | 272.7 / 272.7 | 200.8 / 200.8 | 273 s, 200.6 km, Sun 49.6° | pass |
| 2020-06-21 | annular | +0.0 | 0.1209 (+0.00001) | 30.52, 79.66 | 0.08 | 38.3 / 38.3 | 21.2 / 21.2 | 38 s, 21.2 km, Sun 82.9° | pass |
| 2020-12-14 | total | -0.0 | -0.2939 (+0.00002) | -40.33, -67.96 | 0.14 | 129.6 / 129.6 | 90.1 / 90.1 | 130 s, 90.2 km, Sun 72.7° | pass |
| 2021-06-10 | annular | +0.1 | 0.9152 (+0.00000) | 80.81, -66.78 | 0.04 | 231.2 / 231.2 | 528.6 / 528.5 | 231 s, 526.8 km, Sun 23.3° | pass |
| 2023-04-20 | hybrid | +0.2 | -0.3951 (+0.00001) | -9.59, 125.77 | 0.09 | 76.0 / 76.0 | 48.9 / 48.9 | 76 s, 49.0 km, Sun 66.7° | pass |
| 2023-10-14 | annular | +0.1 | 0.3753 (-0.00001) | 11.37, -83.11 | 0.10 | 317.1 / 317.1 | 187.5 / 187.5 | 317 s, 187.4 km, Sun 67.9° | pass |
| 2024-04-08 | total | +0.1 | 0.3431 (-0.00003) | 25.29, -104.15 | 0.17 | 267.9 / 267.9 | 197.5 / 197.5 | 268 s, 197.5 km, Sun 69.8° | pass |
| 2024-10-02 | annular | +0.1 | -0.3509 (-0.00001) | -21.95, -114.52 | 0.11 | 444.9 / 444.9 | 266.6 / 266.5 | 445 s, 266.5 km, Sun 69.3° | pass |
| 2026-08-12 | total | +0.1 | 0.8977 (-0.00001) | 65.22, -25.24 | 0.22 | 138.1 / 138.1 | 293.5 / 293.5 | 138 s, 293.9 km, Sun 25.8° | pass |
| 2027-08-02 | total | +0.1 | 0.1421 (-0.00001) | 25.50, 33.17 | 0.10 | 382.4 / 382.4 | 257.6 / 257.6 | 383 s, 257.7 km, Sun 81.7° | pass |
| 2028-07-22 | total | +0.0 | -0.6056 (+0.00002) | -15.58, 126.69 | 0.14 | 309.6 / 309.6 | 230.3 / 230.3 | 310 s, 230.2 km, Sun 52.6° | pass |
| 2030-06-01 | annular | +0.0 | 0.5626 (-0.00001) | 56.53, 80.04 | 0.06 | 320.9 / 320.9 | 249.7 / 249.7 | 321 s, 249.6 km, Sun 55.5° | pass |
| 2034-03-20 | total | +0.2 | 0.2894 (+0.00002) | 16.06, 22.20 | 0.19 | 249.2 / 249.1 | 159.1 / 159.1 | 249 s, 159.1 km, Sun 73.1° | pass |
| 2045-08-12 | total | +0.3 | 0.2116 (+0.00001) | 25.91, -78.56 | 0.13 | 365.5 / 365.5 | 255.5 / 255.5 | 366 s, 255.6 km, Sun 77.6° | pass |

### 3b. Greatest eclipse of non-central eclipses (point on the limb)

Reference: the WGS84 surface point closest to the shadow axis at greatest eclipse (geodetic, Skyfield/DE421).

| date | kind | γ | ours lat, lon | independent lat, lon | Δ (km) | Canon lat, lon | ours − Canon (km) | tol 2 km |
|---|---|---|---|---|---|---|---|---|
| 2022-10-25 | partial | 1.0701 | 61.767, 77.278 | 61.769, 77.282 | 0.30 | 61.6, 77.4 | 19.7 | pass |
| 2025-3-29 | partial | 1.0405 | 61.254, -77.206 | 61.254, -77.210 | 0.24 | 61.1, -77.1 | 18.0 | pass |
| 2011-1-4 | partial | 1.0627 | 64.675, 20.894 | 64.677, 20.892 | 0.27 | 64.7, 20.8 | 5.3 | pass |
| 2011-7-1 | partial | -1.4917 | -65.167, 28.689 | -65.170, 28.688 | 0.28 | -65.2, 28.6 | 5.5 | pass |
| 2018-8-11 | partial | 1.1476 | 70.431, 174.651 | 70.429, 174.657 | 0.30 | 70.4, 174.5 | 6.6 | pass |
| 1974-12-13 | partial | 1.0797 | 66.767, -69.397 | 66.770, -69.397 | 0.28 | 66.8, -69.4 | 3.7 | pass |
| 2029-6-12 | partial | 1.2943 | 66.768, -66.174 | 66.765, -66.174 | 0.28 | 66.8, -66.2 | 3.8 | pass |
| 1967-11-2 | total | -1.0007 | -62.153, -28.052 | -62.152, -28.055 | 0.25 | -62.0, -27.8 | 21.5 | pass |
| 2014-4-29 | annular | -1.0000 | -70.696, 131.110 | -70.697, 131.116 | 0.30 | -70.6, 131.3 | 12.7 | pass |

The first seven rows are low-Sun (|γ| > 0.94) eclipses where the Canon's width differs from ours by 2–10 %: the independent geometry sides with ours, i.e. the Canon tabulates a narrower (approximate or differently defined) width there. NASA's own maps/path tables for such eclipses (e.g. 2026-02-17) are not available offline here to settle the definition.

## 4. Local circumstances vs Skyfield + DE421

Contacts from topocentric apparent Sun/Moon (C1/C4: Moon radius k1, C2/C3: k2), maximum = minimum separation; magnitude = (rS + rM1 − s)/(2rS + rM1 − rM2) (= NASA (L1 − m)/(L1 + L2)), obscuration with k1. No refraction, no limb profile, sea level. Same ΔT.

| place, date | kind | max (UT) | ΔC1 / ΔC2 / ΔC3 / ΔC4 (s) | Δmax (s) | magnitude (Δ) | obscuration (Δ) | Sun alt ref | tol 2 s, 5e-4 |
|---|---|---|---|---|---|---|---|---|
| Dallas 2024-04-08 | total | 18:42:39 | +0.25 / +0.37 / +0.17 / +0.28 | +0.27 | 1.0147 (-0.00004) | 1.0000 (+0.00000) | 64.6 | pass |
| Mazatlán 2024-04-08 | total | 18:09:35 | +0.25 / +0.31 / +0.23 / +0.29 | +0.27 | 1.0213 (-0.00004) | 1.0000 (+0.00000) | 69.1 | pass |
| New York 2024-04-08 | partial | 19:25:35 | +0.21 / – / – / +0.25 | +0.08 | 0.9105 (+0.00005) | 0.8995 (+0.00005) | 43.4 | pass |
| Carbondale 2017-08-21 | total | 18:21:24 | +0.13 / +0.16 / +0.07 / +0.10 | +0.11 | 1.0124 (-0.00004) | 1.0000 (+0.00000) | 63.7 | pass |
| Albuquerque 2023-10-14 | annular | 16:37:00 | +0.21 / +0.18 / +0.22 / +0.19 | +0.20 | 0.9703 (+0.00002) | 0.8973 (-0.00004) | 36.2 | pass |
| Exmouth 2023-04-20 | total | 03:30:18 | +0.16 / +0.11 / +0.24 / +0.20 | +0.18 | 1.0033 (+0.00002) | 1.0000 (+0.00000) | 54.3 | pass |
| Copenhagen 2025-03-29 | partial | 11:22:20 | +0.10 / – / – / +0.47 | +0.62 | 0.3224 (+0.00005) | 0.2118 (+0.00005) | 37.9 | pass |
| Copenhagen 2026-08-12 | partial | 18:03:38 | +0.04 / – / – / +0.02 | -0.15 | 0.8633 (-0.00002) | 0.8353 (-0.00005) | 5.5 | pass |
| Reykjavik 2026-08-12 | total | 17:48:48 | +0.03 / +0.21 / -0.15 / +0.03 | +0.03 | 1.0019 (-0.00002) | 1.0000 (+0.00000) | 24.5 | pass |
| Madrid 2026-08-12 | partial | 18:32:23 | +0.02 / – / – / +0.03 | +0.02 | 0.9988 (+0.00003) | 0.9998 (+0.00001) | 7.2 | pass |
| Luxor 2027-08-02 | total | 10:05:18 | +0.23 / +0.19 / +0.22 / +0.19 | +0.21 | 1.0351 (+0.00003) | 1.0000 (+0.00000) | 81.8 | pass |
| Sydney 2028-07-22 | total | 04:01:31 | +0.14 / +0.13 / +0.14 / +0.14 | +0.14 | 1.0243 (+0.00003) | 1.0000 (+0.00000) | 28.9 | pass |
| Falmouth (Cornwall) 1999-08-11 | total | 10:12:21 | +0.12 / +0.12 / +0.11 / +0.11 | +0.12 | 1.0129 (-0.00002) | 1.0000 (+0.00000) | 46.0 | pass |
| Tokyo 2030-06-01 | partial | 08:07:52 | -0.06 / – / – / -0.02 | -0.50 | 0.7949 (+0.00001) | 0.7231 (+0.00000) | 18.7 | pass |

Worst: contacts 0.62 s, magnitude 5.3e-5, obscuration 4.7e-5.

## 5. Lunar eclipses vs Skyfield + DE421 (contacts) and Skyfield eclipselib (catalog)

Independent: angular distance of the Moon from the anti-Sun direction (apparent geocentric), Danjon shadow (1.01 × Earth parallax), Moon radius k1 = 0.2725076; contacts where distance = rP + rM, rU + rM, rU − rM. Ours = `lunarCircumstances` (refined contacts). Same ΔT.

| date | kind | max (UT) | ΔP1 / ΔU1 / ΔU2 / ΔU3 / ΔU4 / ΔP4 (s) | Δmax (s) | γ (Δ) | umbral mag (Δ) | penumbral mag (Δ) | tol 3 s, 3e-4, 5e-4 |
|---|---|---|---|---|---|---|---|---|
| 2000-01-21 | total | 04:43:30 | +0.1 / +0.1 / +0.1 / +0.1 / +0.1 / +0.1 | +0.1 | -0.2957 (-0.00001) | 1.3245 (-0.00000) | 2.3059 (-0.00001) | pass |
| 2003-11-09 | total | 01:18:33 | +0.1 / +0.0 / -0.1 / +0.2 / +0.1 / +0.0 | +0.1 | -0.4319 (+0.00000) | 1.0178 (+0.00001) | 2.1138 (-0.00000) | pass |
| 2007-08-28 | total | 10:37:21 | +0.1 / +0.0 / -0.0 / +0.2 / +0.1 / +0.1 | +0.1 | -0.2145 (+0.00002) | 1.4757 (+0.00004) | 2.4525 (+0.00003) | pass |
| 2010-12-21 | total | 08:16:57 | +0.0 / -0.0 / -0.1 / +0.2 / +0.1 / +0.0 | +0.1 | 0.3214 (-0.00002) | 1.2561 (+0.00004) | 2.2806 (+0.00003) | pass |
| 2011-06-15 | total | 20:12:37 | +0.2 / +0.2 / +0.2 / +0.2 / +0.2 / +0.2 | +0.2 | 0.0897 (+0.00001) | 1.6998 (-0.00001) | 2.6867 (-0.00002) | pass |
| 2014-04-15 | total | 07:45:40 | +0.2 / +0.1 / +0.1 / +0.2 / +0.2 / +0.1 | +0.2 | -0.3017 (+0.00000) | 1.2906 (+0.00001) | 2.3181 (+0.00000) | pass |
| 2015-09-28 | total | 02:47:09 | +0.2 / +0.2 / +0.1 / +0.5 / +0.4 / +0.3 | +0.3 | -0.3295 (+0.00003) | 1.2764 (+0.00007) | 2.2296 (+0.00005) | pass |
| 2018-07-27 | total | 20:21:45 | +0.1 / +0.1 / +0.1 / +0.2 / +0.1 / +0.1 | +0.1 | 0.1168 (-0.00001) | 1.6086 (+0.00002) | 2.6791 (+0.00001) | pass |
| 2019-01-21 | total | 05:12:18 | +0.2 / +0.2 / +0.2 / +0.2 / +0.2 / +0.2 | +0.3 | 0.3684 (+0.00000) | 1.1952 (-0.00000) | 2.1683 (-0.00001) | pass |
| 2021-05-26 | total | 11:18:43 | +0.1 / +0.1 / +0.1 / +0.2 / +0.1 / +0.1 | +0.1 | 0.4774 (+0.00000) | 1.0094 (+0.00000) | 1.9539 (-0.00001) | pass |
| 2022-11-08 | total | 10:59:12 | +0.1 / +0.0 / +0.1 / +0.1 / +0.1 / +0.0 | +0.1 | 0.2570 (+0.00001) | 1.3588 (-0.00001) | 2.4142 (-0.00002) | pass |
| 2023-10-28 | partial | 20:14:07 | +0.2 / +0.4 / – / – / -0.3 / -0.1 | +0.0 | 0.9471 (+0.00002) | 0.1220 (-0.00004) | 1.1179 (-0.00005) | pass |
| 2024-03-25 | penumbral | 07:12:51 | +0.0 / – / – / – / – / +0.1 | +0.1 | 1.0609 (-0.00001) | -0.1324 (+0.00003) | 0.9556 (+0.00002) | pass |
| 2025-03-14 | total | 06:58:47 | -0.0 / -0.1 / -0.2 / +0.1 / -0.0 / -0.1 | -0.0 | 0.3484 (-0.00001) | 1.1784 (+0.00003) | 2.2594 (+0.00002) | pass |
| 2025-09-07 | total | 18:11:48 | -0.0 / -0.1 / -0.1 / +0.1 / +0.0 / -0.0 | +0.0 | -0.2752 (+0.00001) | 1.3618 (+0.00002) | 2.3439 (+0.00001) | pass |
| 2029-06-26 | total | 03:22:13 | +0.1 / +0.1 / +0.1 / +0.1 / +0.1 / +0.1 | +0.1 | 0.0124 (-0.00001) | 1.8435 (+0.00002) | 2.8265 (+0.00001) | pass |

Worst contact/maximum difference: 0.49 s.

Skyfield `eclipselib.lunar_eclipses` 1900–2050: 343 eclipses, ours 343; kind differences 1 (2015-04-04 Skyfield partial / ours total (umbral 1.0008 vs 0.9995)). Time of greatest eclipse Δ max 2.3 s / rms 1.6 s (Skyfield takes the maximum of the geometric Sun–Moon elongation, a slightly different definition); umbral magnitude Δ mean +0.0004 max 0.0028, penumbral Δ mean -0.0007 max 0.0024 (Skyfield uses Moon radius 1737.1 km and Sun 696 340 km vs NASA's k = 0.2725076 and 959.63″). The kind difference is a grazing total (NASA Canon: total, 4.7 min; ours 4.6 min) that Skyfield's smaller Moon/Sun radii make partial. Count/kind check — pass.

## 6. Maya era (AD 250–900), Thales (585 BC) and the −1999 edge

Independent = JPL DE406 + ERFA with the same ΔT (the Canon polynomials). Time of greatest eclipse in TT. **The longitude of an ancient path is only as good as ΔT**: a ΔT error of δ seconds shifts every path and visibility curve by δ × 0.00418° in longitude (15″ of Earth rotation per second; ≈ 0.46 km per s at the equator, 0.44 km at Tikal). The σ column is the 1-σ ΔT uncertainty used by the page (Morrison & Stephenson 2004 / Canon formula) and the corresponding east–west shift.

| greatest eclipse (TT, Julian) | why listed | kind ours / Canon | γ | mag | Δt vs Canon (s) | Δt vs DE406 (s) | Δγ vs DE406 | Δpos vs DE406 (km) | greatest point (ours) | ΔT ± σ → lon ± | tol vs DE406 30 s (45 s before −1000), 5e-4, 25 km |
|---|---|---|---|---|---|---|---|---|---|---|---|
| -0584-05-28 19:28:18 TT | Thales, 585 BC | total / T | 0.3203 | 1.0798 | -32 | -0.5 | -0.00001 | 0.1 | 38.2, -44.9 | 306.4 min ± 7.7 min → ±1.93° | pass |
| -1999-06-12 03:13:16 TT | first Canon eclipse | total / T | -0.2699 | 1.0733 | -95 | -29.1 | +0.00003 | 15.3 | 6.0, -32.9 | 774.0 min ± 19.4 min → ±4.87° | pass |
| -1999-12-05 23:43:48 TT | −1999 Dec annular | annular / A | -0.2320 | 0.9382 | -95 | -20.0 | -0.00009 | 9.2 | -32.9, 11.2 | 773.8 min ± 19.4 min → ±4.87° | pass |
| 0790-07-16 19:49:19 TT | AD 790 Jul 16 | total / T | -0.0525 | 1.0296 | -5 | +2.8 | -0.00000 | 1.2 | 18.0, -104.1 | 50.3 min ± 1.4 min → ±0.34° | pass |
| 0342-08-17 22:33:05 TT | central at Copán | annular / A | 0.3314 | 0.9374 | -8 | +3.2 | +0.00002 | 1.2 | 32.4, -122.2 | 120.5 min ± 2.9 min → ±0.72° | pass |
| 0447-01-02 23:00:44 TT | central at Calakmul | total / T | 0.1970 | 1.0373 | -10 | +3.0 | +0.00005 | 1.4 | -11.8, -139.5 | 103.4 min ± 2.5 min → ±0.63° | pass |
| 0450-04-27 20:55:17 TT | central at Tikal, Palenque, Calakmul | total / T | -0.0212 | 1.0765 | -11 | +3.0 | -0.00001 | 1.3 | 13.1, -108.9 | 102.8 min ± 2.5 min → ±0.63° | pass |
| 0474-12-24 22:31:43 TT | central at Palenque, Calakmul | total / T | 0.5038 | 1.0332 | -9 | +2.8 | -0.00001 | 1.3 | 6.7, -130.3 | 98.8 min ± 2.4 min → ±0.61° | pass |
| 0552-05-09 14:43:41 TT | central at Tikal, Copán | annular / A | 0.6039 | 0.9455 | -6 | +3.3 | +0.00002 | 1.0 | 51.6, -41.5 | 86.2 min ± 2.2 min → ±0.54° | pass |
| 0624-06-21 16:12:28 TT | central at Palenque, Chichén Itzá, Calakmul | annular / A | 0.2518 | 0.9481 | -6 | +3.0 | +0.00001 | 1.1 | 38.3, -46.2 | 74.8 min ± 1.9 min → ±0.48° | pass |
| 0630-08-14 00:17:46 TT | central at Tikal, Palenque, Calakmul | total / T | 0.6750 | 1.0631 | -6 | +2.4 | -0.00002 | 0.8 | 50.9, -138.7 | 73.8 min ± 1.9 min → ±0.48° | pass |
| 0642-07-02 22:35:01 TT | central at Palenque, Copán | annular / A | 0.1641 | 0.9477 | -6 | +3.1 | +0.00004 | 1.2 | 32.7, -140.5 | 71.9 min ± 1.9 min → ±0.47° | pass |
| 0689-12-17 17:55:59 TT | central at Calakmul | annular / A | 0.6699 | 0.9225 | -7 | +3.1 | +0.00001 | 1.3 | 18.4, -76.4 | 64.7 min ± 1.7 min → ±0.43° | pass |
| 0696-08-03 18:13:45 TT | central at Copán | annular / A | -0.0753 | 0.9439 | -6 | +2.9 | +0.00000 | 1.3 | 12.6, -77.4 | 63.7 min ± 1.7 min → ±0.42° | pass |
| 0744-01-19 17:56:30 TT | central at Tikal, Copán | annular / A | 0.6419 | 0.9227 | -6 | +3.3 | +0.00001 | 1.4 | 18.4, -84.1 | 56.8 min ± 1.5 min → ±0.38° | pass |
| 0847-12-11 15:54:09 TT | central at Tikal, Calakmul | annular / A | 0.2805 | 0.9654 | -4 | +2.8 | -0.00000 | 1.2 | -7.4, -46.0 | 42.7 min ± 1.3 min → ±0.31° | pass |
| 0757-10-17 22:05:08 TT | Tikal partial 0.125 | annular / A | 0.2348 | 0.9868 | -7 | +2.8 | -0.00001 | 1.3 | 1.3, -135.1 | 54.8 min ± 1.5 min → ±0.37° | pass |
| 0758-04-12 14:46:12 TT | Tikal partial 0.518 | total / T | 0.4003 | 1.0295 | -6 | +3.1 | +0.00002 | 1.3 | 30.8, -40.4 | 54.7 min ± 1.5 min → ±0.37° | pass |
| 0761-02-09 23:08:46 TT | Tikal partial 0.900 | annular / A | -0.1006 | 0.9686 | -6 | +3.1 | +0.00001 | 1.4 | -18.5, -146.9 | 54.3 min ± 1.5 min → ±0.37° | pass |
| 0765-11-17 19:38:56 TT | Tikal partial 0.682 | total / T | 0.4431 | 1.0388 | -5 | +2.9 | +0.00001 | 1.2 | 6.0, -101.2 | 53.7 min ± 1.4 min → ±0.36° | pass |
| 0767-04-03 13:57:05 TT | Tikal partial 0.316 | total / T | 0.9421 | 1.0311 | -6 | +3.1 | +0.00000 | 0.6 | 69.2, -66.9 | 53.5 min ± 1.4 min → ±0.36° | pass |
| 0769-03-12 22:08:58 TT | Tikal partial 0.031 | total / T | -0.5146 | 1.0412 | -5 | +3.2 | +0.00001 | 1.3 | -31.1, -126.0 | 53.2 min ± 1.4 min → ±0.36° | pass |
| 0771-01-20 20:20:34 TT | Tikal partial 0.168 | annular / A | 0.9209 | 0.9125 | -6 | +3.4 | +0.00000 | 1.0 | 47.5, -119.3 | 52.9 min ± 1.4 min → ±0.36° | pass |
| 0772-01-09 20:01:12 TT | Tikal partial 0.429 | annular / A | 0.2248 | 0.9358 | -6 | +3.4 | +0.00000 | 1.5 | -8.7, -105.1 | 52.8 min ± 1.4 min → ±0.36° | pass |
| 0774-11-08 18:33:04 TT | Tikal partial 0.184 | total / T | 0.9241 | 1.0209 | -6 | +2.8 | -0.00001 | 0.9 | 45.0, -60.4 | 52.4 min ± 1.4 min → ±0.36° | pass |
| 0776-04-22 22:13:22 TT | Tikal partial 0.043 | total / T | 0.3358 | 1.0356 | -7 | +3.1 | +0.00003 | 1.3 | 31.4, -150.8 | 52.2 min ± 1.4 min → ±0.35° | pass |
| 0777-04-12 13:44:08 TT | Tikal partial 0.360 | partial / P | 1.0486 | 0.9277 | -6 | +3.1 | -0.00000 | – | 61.5, -122.3 | 52.1 min ± 1.4 min → ±0.35° | pass |
| 0778-08-26 23:14:37 TT | Tikal partial 0.467 | annular / A | 0.9794 | 0.9864 | -5 | +2.9 | +0.00000 | 0.5 | 63.1, -71.8 | 51.9 min ± 1.4 min → ±0.35° | pass |
| 0783-06-04 20:03:12 TT | Tikal partial 0.756 | annular / A | -0.1579 | 0.9489 | -6 | +3.1 | -0.00002 | 1.4 | 13.9, -108.9 | 51.2 min ± 1.4 min → ±0.35° | pass |
| 0786-04-03 13:51:23 TT | Tikal partial 0.422 | total / T | 0.2551 | 1.0709 | -5 | +3.0 | -0.00000 | 1.2 | 21.0, -19.2 | 50.8 min ± 1.4 min → ±0.35° | pass |

Note: the remaining Δt vs DE406 is ELP/MPP02 vs DE406 (different tidal acceleration fits), seconds to tens of seconds before AD 0 — negligible next to σ(ΔT).

### Lunar eclipses (total eclipses seen from Tikal AD 755–790, Babylon −720, first of the range)

| greatest eclipse (TT) | why listed | kind | γ | umbral mag | Δt vs DE406 (s) | Δγ | Δ umbral mag | ΔT ± σ | tol 30 s, 5e-4, 1e-3 |
|---|---|---|---|---|---|---|---|---|---|
| 0763-06-30 02:38:35 TT | total, seen from Tikal | total | -0.0051 | 1.8353 | +2.9 | +0.00001 | +0.00002 | 54.0 ± 1.5 min | pass |
| 0767-10-12 06:58:33 TT | total, seen from Tikal | total | -0.3912 | 1.1513 | +2.8 | +0.00001 | +0.00002 | 53.4 ± 1.4 min | pass |
| 0770-08-11 09:22:00 TT | total, seen from Tikal | total | 0.1431 | 1.5655 | +2.9 | +0.00001 | -0.00001 | 53.0 ± 1.4 min | pass |
| 0773-12-04 03:42:24 TT | total, seen from Tikal | total | -0.2287 | 1.3880 | +3.3 | -0.00000 | +0.00000 | 52.5 ± 1.4 min | pass |
| 0774-05-30 05:44:52 TT | total, seen from Tikal | total | -0.1765 | 1.5638 | +3.0 | -0.00000 | -0.00000 | 52.5 ± 1.4 min | pass |
| 0781-01-15 01:47:51 TT | total, seen from Tikal | total | 0.1532 | 1.5834 | +2.7 | -0.00002 | +0.00005 | 51.6 ± 1.4 min | pass |
| 0781-07-10 09:29:44 TT | total, seen from Tikal | total | -0.0841 | 1.6913 | +2.8 | +0.00000 | +0.00001 | 51.5 ± 1.4 min | pass |
| 0784-11-02 03:02:24 TT | total, seen from Tikal | total | 0.3291 | 1.2397 | +2.8 | -0.00001 | +0.00002 | 51.0 ± 1.4 min | pass |
| 0785-04-29 07:32:09 TT | total, seen from Tikal | total | 0.3892 | 1.1262 | +3.1 | -0.00000 | +0.00001 | 51.0 ± 1.4 min | pass |
| 0788-02-26 04:48:10 TT | total, seen from Tikal | total | -0.2113 | 1.4713 | +2.8 | +0.00003 | +0.00006 | 50.6 ± 1.4 min | pass |
| -0720-03-20 00:19:58 TT | Babylon, Almagest | total | 0.1712 | 1.5224 | +0.9 | +0.00003 | -0.00004 | 342.2 ± 8.6 min | pass |
| -2000-12-31 16:18:53 TT | −1999 range edge (2000 BC Dec 31) | partial | 0.9317 | 0.1640 | -25.8 | +0.00002 | -0.00003 | 774.2 ± 19.4 min | pass |

Lunar eclipse times and magnitudes do not depend on ΔT (only the UT clock time and where the Moon is up do).

### Central solar eclipses at Maya sites AD 250–900 (our computation, ΔT = Canon polynomials)

| date (UT, Julian) | kind | site(s): local max UT, duration, Sun alt | ΔT ± σ | path shift ±1σ |
|---|---|---|---|---|
| 0342-08-17 20:32 | annular | Copán 22:06:52 301 s, 30° | 120.5 ± 2.9 min | ±0.72° (±75 km) |
| 0447-01-02 21:17 | total | Calakmul 22:58:17 31 s, 8° | 103.4 ± 2.5 min | ±0.63° (±66 km) |
| 0450-04-27 19:12 | total | Tikal 20:06:48 235 s, 58°; Palenque 20:01:15 358 s, 62°; Calakmul 20:06:39 360 s, 58° | 102.8 ± 2.5 min | ±0.63° (±66 km) |
| 0474-12-24 20:52 | total | Palenque 22:16:58 78 s, 18°; Calakmul 22:18:45 87 s, 15° | 98.8 ± 2.4 min | ±0.61° (±64 km) |
| 0552-05-09 13:17 | annular | Tikal 11:44:47 179 s, 3°; Copán 11:41:33 135 s, 2° | 86.2 ± 2.2 min | ±0.54° (±57 km) |
| 0624-06-21 14:57 | annular | Palenque 13:10:47 267 s, 21°; Chichén Itzá 13:16:28 214 s, 26°; Calakmul 13:12:23 179 s, 24° | 74.8 ± 1.9 min | ±0.48° (±51 km) |
| 0630-08-13 23:03 | total | Tikal 00:19:55 147 s, -0°; Palenque 00:20:17 147 s, 2°; Calakmul 00:18:56 83 s, 0° | 73.8 ± 1.9 min | ±0.48° (±50 km) |
| 0642-07-02 21:23 | annular | Palenque 23:12:37 193 s, 19°; Copán 23:16:08 273 s, 15° | 71.9 ± 1.9 min | ±0.47° (±49 km) |
| 0689-12-17 16:51 | annular | Calakmul 16:04:08 491 s, 40° | 64.7 ± 1.7 min | ±0.43° (±45 km) |
| 0696-08-03 17:10 | annular | Copán 16:24:50 315 s, 67° | 63.7 ± 1.7 min | ±0.42° (±44 km) |
| 0744-01-19 16:59 | annular | Tikal 16:40:08 152 s, 47°; Copán 16:37:23 555 s, 49° | 56.8 ± 1.5 min | ±0.38° (±40 km) |
| 0847-12-11 15:11 | annular | Tikal 13:26:26 208 s, 13°; Calakmul 13:26:16 43 s, 12° | 42.7 ± 1.3 min | ±0.31° (±33 km) |

### ΔT sensitivity: total eclipse of AD 797 Aug 26 (path across Veracruz, Chiapas, Guatemala)

Same eclipse, local circumstances recomputed with ΔT shifted by k·σ (σ = 80 s). Palenque lies just outside the path at the nominal ΔT; only a ΔT 2–3 σ larger (an east–west shift of 71–106 km) puts it inside — so a statement like "totality was seen at Palenque" is NOT supported, while "a deep partial eclipse (≈ 98 %)" is robust. Screenshots: `/mnt/project-files/eclipse-screens/task9/maya-0797-08-26-*.png` (`python3 tools/verify/browser_maya.py`).

| ΔT shift | ΔT | Palenque | Tikal | Tuxtla (central line) |
|---|---|---|---|---|
| -3 σ | 45.3 min | partial 0.961 | partial 0.911 | total 1.000 (49 s) |
| -2 σ | 46.6 min | partial 0.968 | partial 0.919 | total 1.008 (184 s) |
| -1 σ | 47.9 min | partial 0.976 | partial 0.926 | total 1.016 (233 s) |
| +0 σ | 49.3 min | partial 0.984 | partial 0.934 | total 1.024 (253 s) |
| +1 σ | 50.6 min | partial 0.991 | partial 0.942 | total 1.021 (251 s) |
| +2 σ | 52.0 min | partial 0.999 | partial 0.949 | total 1.014 (224 s) |
| +3 σ | 53.3 min | total 1.007 (171 s) | partial 0.957 | total 1.006 (162 s) |

## 7. Subsolar point (day/night terminator) at old dates

Our `subsolarPoint(jdUT, ΔT)` (what `globe.setTime` uses, with the default ΔT) vs DE406/ERFA (and Skyfield/DE421 where available) with the same ΔT. A ΔT error moves the terminator in longitude exactly like an eclipse path.

| UT | reference | subsolar lat, lon (ours) | Δlat (″) | Δlon (″) | ΔT ± σ → lon ± | tol 36″ (lon 90″ before −1000) |
|---|---|---|---|---|---|---|
| -1999-6-12 3h UT | DE406/ERFA | 21.092, 132.245 | -0.4 | +61.0 | 46438 s ± 1167 s → ±4.87° | pass |
| -584-5-28 14h UT | DE406/ERFA | 20.366, -32.134 | +0.2 | -4.5 | 18384 s ± 462 s → ±1.93° | pass |
| 250-3-21 12h UT | DE406/ERFA | 0.101, 1.959 | +0.3 | +0.9 | 8123 s ± 195 s → ±0.81° | pass |
| 790-7-16 19h UT | DE406/ERFA | 20.919, -104.040 | +0.0 | +2.6 | 3015 s ± 82 s → ±0.34° | pass |
| 1500-6-21 12h UT | DE406/ERFA | 23.211, 0.633 | -0.3 | +1.0 | 195 s ± 20 s → ±0.08° | pass |
| 1919-5-29 13h UT | Skyfield/DE421 | 21.503, -15.730 | -0.4 | -0.4 | 21 s ± 0 s → ±0.00° | pass |
| 1919-5-29 13h UT | DE406/ERFA | 21.503, -15.730 | -0.4 | -0.4 | 21 s ± 0 s → ±0.00° | pass |
| 2024-4-8 18h UT | Skyfield/DE421 | 7.587, -89.591 | +0.2 | +0.2 | 69 s ± 0 s → ±0.00° | pass |
| 2024-4-8 18h UT | DE406/ERFA | 7.587, -89.591 | +0.2 | +0.2 | 69 s ± 0 s → ±0.00° | pass |

The ~1′ longitude offset at −2000 is a sidereal-time convention difference: we use the IAU 1982 (Meeus 12.4) GMST polynomial + equation of the equinoxes, ERFA uses ERA − equation of the origins with the long-term precession matrix; extrapolated 4000 years they differ by ~1′ (= 4 s of ΔT, 2 km). The ΔT values for ancient dates were themselves fitted with the classical GMST convention, so this is absorbed in ΔT; σ(ΔT) there is ~20 min (5°).

