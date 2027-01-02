// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Pure-TypeScript verified offline scientific engines matching ScientificaCore (Swift) & scientifica-cli (Rust).

import {
  AMINO_ACIDS,
  CODATA_2022,
  CODON_TABLE,
  ELEMENT_BY_SYMBOL,
  ELEMENTS,
  JOURNAL_BUDGETS,
  LAB_BUFFERS,
  REPORTING_CHECKLISTS,
  RESTRICTION_ENZYMES,
  UNITS,
} from "./scientificData";
import { grimmerTest } from "./manuscriptEngine";
import { formatCitation } from "./parityEngines";
import type { LabEntry, Publication, RebuttalProject, ScreeningRecord } from "./types";

// MARK: - Special Math Functions (Lanczos lgamma, erf, Acklam inverse normal, regularized incomplete beta)

function lgamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  }
  const zm = z - 1;
  let x = p[0]!;
  for (let i = 1; i < p.length; i++) x += p[i]! / (zm + i);
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function erfc(x: number): number {
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.5 * ax);
  // Numerical Recipes complementary error function (accurate to ~1.2e-7 across all |x|, zero cancellation in tails!)
  const ans =
    t *
    Math.exp(
      -ax * ax -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

export function standardNormalCDF(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : x < 0 ? 0 : Number.NaN;
  return 0.5 * erfc(-x / Math.SQRT2);
}

export function inverseStandardNormal(p: number): number {
  if (!Number.isFinite(p) || p < 0 || p > 1) return Number.NaN;
  if (p === 0) return -Infinity;
  if (p === 1) return Infinity;
  const c0 = Math.min(1 - 1e-15, Math.max(1e-15, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.3577518672690, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-7.784894002430293e-3, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (c0 < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(c0));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (c0 <= 1 - 0.02425) {
    const q = c0 - 0.5;
    const r = q * q;
    return (((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - c0));
  return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (xv: number, av: number, bv: number) => {
    const eps = 3e-12, fpMin = 1e-30;
    const qab = av + bv, qap = av + 1, qam = av - 1;
    let c = 1, d = 1 - (qab * xv) / qap;
    if (Math.abs(d) < fpMin) d = fpMin;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 200; m++) {
      const m2 = 2 * m;
      let aa = (m * (bv - m) * xv) / ((qam + m2) * (av + m2));
      d = 1 + aa * d; if (Math.abs(d) < fpMin) d = fpMin;
      c = 1 + aa / c; if (Math.abs(c) < fpMin) c = fpMin;
      d = 1 / d; h *= d * c;
      aa = (-(av + m) * (qab + m) * xv) / ((av + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < fpMin) d = fpMin;
      c = 1 + aa / c; if (Math.abs(c) < fpMin) c = fpMin;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < eps) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (bt * cf(x, a, b)) / a : 1 - (bt * cf(1 - x, b, a)) / b;
}

export function twoTailedStudentTPValue(tAbs: number, df: number): number {
  if (!Number.isFinite(tAbs) || !Number.isFinite(df) || df <= 0) return 1;
  const x = df / (df + tAbs * tAbs);
  return Math.min(1, Math.max(0, regularizedBeta(x, df / 2, 0.5)));
}

export function chiSquareUpperTailP(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || !Number.isFinite(df) || df <= 0 || chi2 <= 0) return 1;
  // For very large df (> 1000), Wilson-Hilferty cube-root normal approximation is fast and accurate to ~1e-5
  if (df > 1000) {
    const k = 2 / (9 * df);
    const z = (Math.cbrt(chi2 / df) - (1 - k)) / Math.sqrt(k);
    return Math.min(1, Math.max(0, 0.5 * erfc(z / Math.SQRT2)));
  }
  const a = df / 2;
  const x = chi2 / 2;
  const gln = lgamma(a);
  const maxIter = Math.max(400, Math.ceil(df * 4));
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let i = 0; i < maxIter; i++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-12) break;
    }
    return Math.min(1, Math.max(0, 1 - sum * Math.exp(-x + a * Math.log(x) - gln)));
  }
  const fpMin = 1e-30;
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-12) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

export interface RocPoint {
  threshold: number;
  fpr: number;
  tpr: number;
}

export interface RocAucResult {
  auc: number;
  seHanleyMcNeil: number;
  ci95Low: number;
  ci95High: number;
  optimalThreshold: number;
  optimalYoudenJ: number;
  optimalSensitivity: number;
  optimalSpecificity: number;
  nPos: number;
  nNeg: number;
  curve: RocPoint[];
}

export function computeROCAUC(
  rawPairs: Array<{ score: number; positive: boolean }>
): RocAucResult | null {
  const pairs = rawPairs.filter(p => Number.isFinite(p.score)).sort((a, b) => b.score - a.score);
  const nPos = pairs.filter(p => p.positive).length;
  const nNeg = pairs.length - nPos;
  if (nPos === 0 || nNeg === 0) return null;

  const curve: RocPoint[] = [{ threshold: Infinity, fpr: 0, tpr: 0 }];
  let tp = 0;
  let fp = 0;
  let i = 0;
  while (i < pairs.length) {
    const thr = pairs[i]!.score;
    while (i < pairs.length && Math.abs(pairs[i]!.score - thr) <= 1e-12) {
      if (pairs[i]!.positive) tp++;
      else fp++;
      i++;
    }
    curve.push({ threshold: thr, fpr: fp / nNeg, tpr: tp / nPos });
  }
  let auc = 0;
  for (let k = 1; k < curve.length; k++) {
    auc += (curve[k]!.fpr - curve[k - 1]!.fpr) * 0.5 * (curve[k - 1]!.tpr + curve[k]!.tpr);
  }
  auc = Math.min(1, Math.max(0, auc));
  const q1 = auc / (2 - auc);
  const q2 = (2 * auc * auc) / (1 + auc);
  const se = Math.sqrt(
    Math.max(
      0,
      (auc * (1 - auc) + (nPos - 1) * (q1 - auc * auc) + (nNeg - 1) * (q2 - auc * auc)) /
        (nPos * nNeg)
    )
  );
  let bestJ = -2;
  let best = curve[1]!;
  for (let k = 1; k < curve.length; k++) {
    const pt = curve[k]!;
    const j = pt.tpr - pt.fpr;
    if (j > bestJ) {
      bestJ = j;
      best = pt;
    }
  }
  return {
    auc,
    seHanleyMcNeil: se,
    ci95Low: Math.max(0, auc - 1.959964 * se),
    ci95High: Math.min(1, auc + 1.959964 * se),
    optimalThreshold: best.threshold,
    optimalYoudenJ: bestJ,
    optimalSensitivity: best.tpr,
    optimalSpecificity: 1 - best.fpr,
    nPos,
    nNeg,
    curve,
  };
}

export interface SurvivalObs {
  time: number;
  event: boolean;
  group: 0 | 1;
}

export interface KmPoint {
  time: number;
  survival: number;
  seGreenwood: number;
  atRisk: number;
  events: number;
  censored: number;
}

export interface KmGroupSummary {
  group: 0 | 1;
  n: number;
  events: number;
  medianSurvival: number | null;
  points: KmPoint[];
}

export interface KaplanMeierResult {
  groupA: KmGroupSummary;
  groupB: KmGroupSummary | null;
  logRankChi2: number | null;
  logRankP: number | null;
  hazardRatioApprox: number | null;
}

function computeSingleKM(group: 0 | 1, obs: Array<{ time: number; event: boolean }>): KmGroupSummary {
  const sorted = obs.filter(o => Number.isFinite(o.time) && o.time >= 0).sort((a, b) => a.time - b.time);
  const nTotal = sorted.length;
  const totalEvents = sorted.filter(o => o.event).length;
  const points: KmPoint[] = [{ time: 0, survival: 1, seGreenwood: 0, atRisk: nTotal, events: 0, censored: 0 }];
  let atRisk = nTotal;
  let surv = 1;
  let gw = 0;
  let medianSurvival: number | null = null;
  let i = 0;
  while (i < sorted.length) {
    const t = sorted[i]!.time;
    let d = 0;
    let c = 0;
    while (i < sorted.length && Math.abs(sorted[i]!.time - t) <= 1e-12) {
      if (sorted[i]!.event) d++;
      else c++;
      i++;
    }
    if (d > 0 && atRisk > 0) {
      surv *= 1 - d / atRisk;
      if (atRisk > d) gw += d / (atRisk * (atRisk - d));
      if (medianSurvival === null && surv <= 0.5 + 1e-12) medianSurvival = t;
    }
    points.push({
      time: t,
      survival: Math.min(1, Math.max(0, surv)),
      seGreenwood: Math.min(1, Math.max(0, surv * Math.sqrt(gw))),
      atRisk,
      events: d,
      censored: c,
    });
    atRisk = Math.max(0, atRisk - d - c);
  }
  return { group, n: nTotal, events: totalEvents, medianSurvival, points };
}

export function kaplanMeierLogRank(observations: SurvivalObs[]): KaplanMeierResult | null {
  const aObs = observations.filter(o => o.group === 0 && Number.isFinite(o.time) && o.time >= 0);
  const bObs = observations.filter(o => o.group === 1 && Number.isFinite(o.time) && o.time >= 0);
  if (aObs.length === 0) return null;
  const groupA = computeSingleKM(0, aObs);
  if (bObs.length === 0) {
    return { groupA, groupB: null, logRankChi2: null, logRankP: null, hazardRatioApprox: null };
  }
  const groupB = computeSingleKM(1, bObs);
  const rawTimes = [...aObs, ...bObs]
    .filter(o => o.event)
    .map(o => o.time)
    .sort((x, y) => x - y);
  const uniqueTimes: number[] = [];
  for (const t of rawTimes) {
    if (uniqueTimes.length > 0 && Math.abs(uniqueTimes[uniqueTimes.length - 1]! - t) <= 1e-12) continue;
    uniqueTimes.push(t);
  }
  let o1 = 0, e1 = 0, o2 = 0, e2 = 0, vSum = 0;
  for (const t of uniqueTimes) {
    const n1 = aObs.filter(o => o.time >= t - 1e-12).length;
    const n2 = bObs.filter(o => o.time >= t - 1e-12).length;
    const n = n1 + n2;
    if (n <= 1) continue;
    const d1 = aObs.filter(o => o.event && Math.abs(o.time - t) <= 1e-12).length;
    const d2 = bObs.filter(o => o.event && Math.abs(o.time - t) <= 1e-12).length;
    const d = d1 + d2;
    o1 += d1;
    e1 += n1 * (d / n);
    o2 += d2;
    e2 += n2 * (d / n);
    vSum += (n1 * n2 * d * (n - d)) / (n * n * (n - 1));
  }
  const logRankChi2 = vSum > 1e-12 ? (o1 - e1) ** 2 / vSum : 0;
  const logRankP = vSum > 1e-12 ? chiSquareUpperTailP(logRankChi2, 1) : 1;
  const hazardRatioApprox = o1 > 0 && e1 > 0 && e2 > 0 ? (o2 / e2) / (o1 / e1) : null;
  return { groupA, groupB, logRankChi2, logRankP, hazardRatioApprox };
}

function escapeXmlSvg(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Standalone publication-grade SVG exporter for DerSimonian-Laird Forest Plot. */
export function exportForestPlotSVG(meta: NonNullable<ReturnType<typeof derSimonianLaird>>): string {
  const rawMin = Math.min(0, meta.ciLow, ...meta.studies.map(s => s.effect - 1.96 * s.se));
  const rawMax = Math.max(0, meta.ciHigh, ...meta.studies.map(s => s.effect + 1.96 * s.se));
  const pad = Math.max(0.15, (rawMax - rawMin) * 0.12);
  const minV = rawMin - pad;
  const maxV = rawMax + pad;
  const plotLeft = 185, plotWidth = 345;
  const x = (v: number) => plotLeft + ((v - minV) / Math.max(0.01, maxV - minV)) * plotWidth;
  const h = (meta.studies.length + 2) * 32 + 48;
  const pooledY = 44 + meta.studies.length * 32 + 12;
  const rows = meta.studies
    .map((s, i) => {
      const y = 44 + i * 32;
      const lo = s.effect - 1.96 * s.se;
      const hi = s.effect + 1.96 * s.se;
      const wt = meta.weightsPct[i] ?? 0;
      const sq = Math.max(6, Math.min(13, Math.sqrt(wt) * 1.9));
      return `<text x="8" y="${y + 4}" font-size="11.5" fill="#111827">${escapeXmlSvg(s.label)}</text>` +
        `<line x1="${x(lo).toFixed(1)}" y1="${y}" x2="${x(hi).toFixed(1)}" y2="${y}" stroke="#1f2937" stroke-width="1.5"/>` +
        `<rect x="${(x(s.effect) - sq / 2).toFixed(1)}" y="${(y - sq / 2).toFixed(1)}" width="${sq.toFixed(1)}" height="${sq.toFixed(1)}" fill="#2563eb"/>` +
        `<text x="665" y="${y + 4}" text-anchor="end" font-size="11" font-family="monospace" fill="#111827">${s.effect.toFixed(2)} [${lo.toFixed(2)}, ${hi.toFixed(2)}]</text>` +
        `<text x="732" y="${y + 4}" text-anchor="end" font-size="11" font-family="monospace" fill="#4b5563">${wt.toFixed(0)}%</text>`;
    })
    .join("\n  ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 ${h}" width="740" height="${h}" font-family="system-ui, sans-serif">
  <rect width="740" height="${h}" fill="#ffffff"/>
  <text x="8" y="20" font-size="11" font-weight="700" fill="#4b5563">Study</text>
  <text x="${plotLeft + plotWidth / 2}" y="20" text-anchor="middle" font-size="11" font-weight="700" fill="#4b5563">Effect Size (95% CI)</text>
  <text x="665" y="20" text-anchor="end" font-size="11" font-weight="700" fill="#4b5563">Estimate [95% CI]</text>
  <text x="732" y="20" text-anchor="end" font-size="11" font-weight="700" fill="#4b5563">Wt</text>
  <line x1="0" y1="28" x2="740" y2="28" stroke="#d1d5db"/>
  <line x1="${x(0).toFixed(1)}" y1="28" x2="${x(0).toFixed(1)}" y2="${pooledY + 24}" stroke="#6b7280" stroke-dasharray="4 3"/>
  ${rows}
  <line x1="0" y1="${pooledY - 18}" x2="740" y2="${pooledY - 18}" stroke="#d1d5db"/>
  <text x="8" y="${pooledY + 4}" font-size="12" font-weight="700" fill="#111827">Pooled (DL-RE)</text>
  <polygon points="${x(meta.ciLow).toFixed(1)},${pooledY} ${x(meta.randomEffect).toFixed(1)},${pooledY - 7} ${x(meta.ciHigh).toFixed(1)},${pooledY} ${x(meta.randomEffect).toFixed(1)},${pooledY + 7}" fill="#2563eb"/>
  <text x="665" y="${pooledY + 4}" text-anchor="end" font-size="11.5" font-weight="700" font-family="monospace" fill="#2563eb">${meta.randomEffect.toFixed(2)} [${meta.ciLow.toFixed(2)}, ${meta.ciHigh.toFixed(2)}]</text>
  <text x="732" y="${pooledY + 4}" text-anchor="end" font-size="11" font-weight="700" font-family="monospace" fill="#111827">100%</text>
</svg>`;
}

/** Standalone publication-grade SVG exporter for ROC-AUC Curve. */
export function exportRocSVG(roc: RocAucResult): string {
  const l = 52, t = 28, s = 260;
  const px = (fpr: number) => l + fpr * s;
  const py = (tpr: number) => t + (1 - tpr) * s;
  const pts = roc.curve.map(pt => `${px(pt.fpr).toFixed(1)},${py(pt.tpr).toFixed(1)}`).join(" ");
  const area = `${l},${t + s} ${pts} ${l + s},${t + s}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 340" width="360" height="340" font-family="system-ui, sans-serif">
  <rect width="360" height="340" fill="#ffffff"/>
  <text x="${l}" y="18" font-size="11.5" font-weight="700" fill="#111827">ROC Curve · AUC = ${roc.auc.toFixed(3)} [${roc.ci95Low.toFixed(2)}, ${roc.ci95High.toFixed(2)}]</text>
  <rect x="${l}" y="${t}" width="${s}" height="${s}" fill="#fafafa" stroke="#d1d5db"/>
  <line x1="${l}" y1="${t + s}" x2="${l + s}" y2="${t}" stroke="#9ca3af" stroke-dasharray="4 3"/>
  <polygon points="${area}" fill="#2563eb" fill-opacity="0.12"/>
  <polyline points="${pts}" fill="none" stroke="#2563eb" stroke-width="2.4"/>
  <circle cx="${px(1 - roc.optimalSpecificity).toFixed(1)}" cy="${py(roc.optimalSensitivity).toFixed(1)}" r="4.5" fill="#16a34a" stroke="#ffffff" stroke-width="1.5"/>
  <text x="${l + s / 2}" y="${t + s + 32}" text-anchor="middle" font-size="11" fill="#4b5563">False Positive Rate (1 − Specificity)</text>
  <text x="16" y="${t + s / 2}" text-anchor="middle" font-size="11" fill="#4b5563" transform="rotate(-90 16 ${t + s / 2})">True Positive Rate (Sensitivity)</text>
</svg>`;
}

/** Standalone publication-grade SVG exporter for Kaplan-Meier Survival Plot. */
export function exportKaplanMeierSVG(km: KaplanMeierResult): string {
  const l = 52, t = 28, w = 560, h = 220;
  const maxT = Math.max(1, ...[...km.groupA.points, ...(km.groupB?.points ?? [])].map(p => p.time));
  const sx = (v: number) => l + (v / maxT) * w;
  const sy = (s: number) => t + (1 - s) * h;
  const stepPath = (pts: KmPoint[]) => {
    if (pts.length === 0) return "";
    let d = `M ${sx(pts[0]!.time).toFixed(1)} ${sy(pts[0]!.survival).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      d += ` L ${sx(pts[i]!.time).toFixed(1)} ${sy(pts[i - 1]!.survival).toFixed(1)} L ${sx(pts[i]!.time).toFixed(1)} ${sy(pts[i]!.survival).toFixed(1)}`;
    }
    return d;
  };
  const ticks = (pts: KmPoint[], color: string) =>
    pts
      .filter(p => p.censored > 0)
      .map(p => `<line x1="${sx(p.time).toFixed(1)}" y1="${(sy(p.survival) - 4).toFixed(1)}" x2="${sx(p.time).toFixed(1)}" y2="${(sy(p.survival) + 4).toFixed(1)}" stroke="${color}" stroke-width="1.6"/>`)
      .join("");
  const subtitle = km.logRankP !== null ? `Log-Rank χ² = ${(km.logRankChi2 ?? 0).toFixed(2)}, p = ${km.logRankP < 0.0001 ? "< 0.0001" : km.logRankP.toFixed(4)}` : "Single-Arm Cohort";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 290" width="640" height="290" font-family="system-ui, sans-serif">
  <rect width="640" height="290" fill="#ffffff"/>
  <text x="${l}" y="18" font-size="11.5" font-weight="700" fill="#111827">Kaplan–Meier Survival Curve · ${escapeXmlSvg(subtitle)}</text>
  <rect x="${l}" y="${t}" width="${w}" height="${h}" fill="#fafafa" stroke="#d1d5db"/>
  <line x1="${l}" y1="${sy(0.5).toFixed(1)}" x2="${l + w}" y2="${sy(0.5).toFixed(1)}" stroke="#9ca3af" stroke-dasharray="4 3"/>
  <path d="${stepPath(km.groupA.points)}" fill="none" stroke="#2563eb" stroke-width="2.4"/>
  ${ticks(km.groupA.points, "#2563eb")}
  ${km.groupB ? `<path d="${stepPath(km.groupB.points)}" fill="none" stroke="#16a34a" stroke-width="2.4"/>${ticks(km.groupB.points, "#16a34a")}` : ""}
  <text x="${l + w / 2}" y="${t + h + 32}" text-anchor="middle" font-size="11" fill="#4b5563">Time (vertical ticks = right-censored)</text>
</svg>`;
}

// MARK: - Egger's Funnel Asymmetry, Tie-Corrected Mann-Whitney U, OLS Regression & ANOVA + Tukey (v4.3)

export interface EggerBiasResult {
  kStudies: number;
  intercept: number;
  slope: number;
  se: number;
  tStat: number;
  df: number;
  pTwoTailed: number;
}

export function eggerBiasTest(studies: MetaStudyInput[]): EggerBiasResult | null {
  const valid = studies.filter(s => Number.isFinite(s.effect) && Number.isFinite(s.se) && s.se > 0);
  const k = valid.length;
  if (k < 3) return null;
  const xs = valid.map(s => 1 / s.se);
  const ys = valid.map(s => s.effect / s.se);
  const mx = xs.reduce((a, b) => a + b, 0) / k;
  const my = ys.reduce((a, b) => a + b, 0) / k;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < k; i++) {
    const dx = xs[i]! - mx;
    sxx += dx * dx;
    sxy += dx * (ys[i]! - my);
  }
  if (!Number.isFinite(sxx) || sxx <= 1e-15) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const df = k - 2;
  let sse = 0;
  for (let i = 0; i < k; i++) {
    const e = ys[i]! - (intercept + slope * xs[i]!);
    sse += e * e;
  }
  const s2 = Math.max(0, sse / df);
  const se = Math.sqrt(s2 * (1 / k + (mx * mx) / sxx));
  let tStat = 0, pTwoTailed = 1;
  if (se > 1e-15) {
    tStat = intercept / se;
    pTwoTailed = twoTailedStudentTPValue(Math.abs(tStat), df);
  } else if (Math.abs(intercept) > 1e-15) {
    tStat = Math.sign(intercept) * 1e9;
    pTwoTailed = 0;
  }
  return { kStudies: k, intercept, slope, se, tStat, df, pTwoTailed };
}

/** Standalone publication-grade SVG exporter for Meta-Analysis Funnel Plot (with Egger caption). */
export function exportFunnelPlotSVG(
  meta: NonNullable<ReturnType<typeof derSimonianLaird>>,
  egger?: EggerBiasResult | null
): string {
  const l = 56, t = 28, w = 440, h = 220;
  const maxSE = Math.max(0.05, ...meta.studies.map(s => s.se)) * 1.15;
  const minX = Math.min(meta.randomEffect - 1.96 * maxSE, ...meta.studies.map(s => s.effect)) - 0.1;
  const maxX = Math.max(meta.randomEffect + 1.96 * maxSE, ...meta.studies.map(s => s.effect)) + 0.1;
  const spanX = Math.max(0.01, maxX - minX);
  const sx = (es: number) => l + ((es - minX) / spanX) * w;
  const sy = (se: number) => t + (se / maxSE) * h;
  const apexX = sx(meta.randomEffect).toFixed(1);
  const leftBaseX = sx(meta.randomEffect - 1.959964 * maxSE).toFixed(1);
  const rightBaseX = sx(meta.randomEffect + 1.959964 * maxSE).toFixed(1);
  const dots = meta.studies
    .map(s => `<circle cx="${sx(s.effect).toFixed(1)}" cy="${sy(s.se).toFixed(1)}" r="4.5" fill="#2563eb" stroke="#ffffff" stroke-width="1.2"/>`)
    .join("\n  ");
  const cap = egger
    ? `Egger intercept = ${egger.intercept >= 0 ? "+" : ""}${egger.intercept.toFixed(3)} (t = ${egger.tStat.toFixed(2)}, p = ${egger.pTwoTailed < 0.0001 ? "< 0.0001" : egger.pTwoTailed.toFixed(4)})`
    : `k = ${meta.studies.length} studies`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 530 295" width="530" height="295" font-family="system-ui, sans-serif">
  <rect width="530" height="295" fill="#ffffff"/>
  <text x="${l}" y="18" font-size="11.5" font-weight="700" fill="#111827">Funnel Plot (95% Pseudo-CI) · ${escapeXmlSvg(cap)}</text>
  <rect x="${l}" y="${t}" width="${w}" height="${h}" fill="#fafafa" stroke="#d1d5db"/>
  <polygon points="${apexX},${t} ${leftBaseX},${t + h} ${rightBaseX},${t + h}" fill="#2563eb" fill-opacity="0.08" stroke="#9ca3af" stroke-dasharray="4 3"/>
  <line x1="${apexX}" y1="${t}" x2="${apexX}" y2="${t + h}" stroke="#2563eb" stroke-width="1.3"/>
  ${dots}
  <text x="${l + w / 2}" y="${t + h + 32}" text-anchor="middle" font-size="11" fill="#4b5563">Effect Size (Pooled DL-RE = ${meta.randomEffect.toFixed(3)})</text>
  <text x="16" y="${t + h / 2}" text-anchor="middle" font-size="11" fill="#4b5563" transform="rotate(-90 16 ${t + h / 2})">Standard Error (inverted)</text>
</svg>`;
}

function studentTCrit95(df: number): number {
  if (df > 500) return 1.95996398454;
  let lo = 1.9, hi = 13.0;
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    if (twoTailedStudentTPValue(mid, df) > 0.05) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function averageRanksAndTies(values: number[]): { ranks: number[]; tieCubicSum: number } {
  const n = values.length;
  const indexed = values.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(n).fill(0);
  let tieCubicSum = 0;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(indexed[j + 1]!.v - indexed[i]!.v) <= 1e-12) j++;
    const avg = (i + j + 2) / 2;
    const t = j - i + 1;
    if (t > 1) tieCubicSum += t * t * t - t;
    for (let k = i; k <= j; k++) ranks[indexed[k]!.idx] = avg;
    i = j + 1;
  }
  return { ranks, tieCubicSum };
}

export interface MannWhitneyResult {
  nA: number;
  nB: number;
  uStat: number;
  uA: number;
  zScore: number;
  pTwoTailed: number;
  rankBiserialR: number;
  tieCorrection: number;
}

function exactMannWhitneyTwoTailedP(n1: number, n2: number, uMin: number): number {
  const maxU = n1 * n2;
  const target = Math.floor(uMin + 1e-9);
  if (target < 0) return 0;
  // DP: dp[k][u] = number of subsets of size k from (n1+n2) items achieving U-stat = u
  let dp: Float64Array[] = Array.from({ length: n1 + 1 }, () => new Float64Array(maxU + 1));
  dp[0]![0] = 1;
  for (let i = 0; i < n1 + n2; i++) {
    const next = Array.from({ length: n1 + 1 }, () => new Float64Array(maxU + 1));
    for (let k = 0; k <= Math.min(i, n1); k++) {
      const row = dp[k]!;
      const chosenInB = i - k;
      for (let u = 0; u <= maxU; u++) {
        const cnt = row[u]!;
        if (cnt === 0) continue;
        // Put item i in group B
        if (chosenInB < n2) next[k]![u] += cnt;
        // Put item i in group A (adds `chosenInB` to U_A)
        if (k < n1 && u + chosenInB <= maxU) next[k + 1]![u + chosenInB] += cnt;
      }
    }
    dp = next;
  }
  let total = 0;
  let tail = 0;
  const finalRow = dp[n1]!;
  for (let u = 0; u <= maxU; u++) {
    total += finalRow[u]!;
    if (u <= target) tail += finalRow[u]!;
  }
  return total > 0 ? Math.min(1, (2 * tail) / total) : 1;
}

export function mannWhitneyU(rawA: number[], rawB: number[]): MannWhitneyResult | null {
  const a = rawA.filter(Number.isFinite);
  const b = rawB.filter(Number.isFinite);
  if (a.length === 0 || b.length === 0) return null;
  const n1 = a.length, n2 = b.length, nTot = n1 + n2;
  if (nTot <= 1) return null;
  const { ranks, tieCubicSum } = averageRanksAndTies([...a, ...b]);
  let rankSumA = 0;
  for (let i = 0; i < n1; i++) rankSumA += ranks[i]!;
  const u1 = rankSumA - (n1 * (n1 + 1)) / 2;
  const u2 = n1 * n2 - u1;
  const uMin = Math.min(u1, u2);
  const meanU = (n1 * n2) / 2;
  const tieFactor = Math.max(0, 1 - tieCubicSum / (nTot * (nTot * nTot - 1)));
  const varU = ((n1 * n2 * (nTot + 1)) / 12) * tieFactor;
  if (varU <= 1e-15) return null;
  const zScore = (u1 - meanU) / Math.sqrt(varU);
  const pTwoTailed =
    tieCubicSum === 0 && n1 * n2 <= 400
      ? exactMannWhitneyTwoTailedP(n1, n2, uMin)
      : Math.min(1, Math.max(0, 2 * (1 - standardNormalCDF(Math.abs(zScore)))));
  const rankBiserialR = Math.max(-1, Math.min(1, (2 * u1) / (n1 * n2) - 1));
  return { nA: n1, nB: n2, uStat: uMin, uA: u1, zScore, pTwoTailed, rankBiserialR, tieCorrection: tieFactor };
}

export interface RegressionResult {
  n: number;
  pearsonR: number;
  rSquared: number;
  pearsonP: number;
  spearmanRho: number;
  spearmanP: number;
  slope: number;
  intercept: number;
  slopeSE: number;
  slopeCI95Low: number;
  slopeCI95High: number;
  residualSE: number;
}

export function correlationAndRegression(rawX: number[], rawY: number[]): RegressionResult | null {
  const len = Math.min(rawX.length, rawY.length);
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < len; i++) {
    const xv = rawX[i]!, yv = rawY[i]!;
    if (Number.isFinite(xv) && Number.isFinite(yv)) pairs.push([xv, yv]);
  }
  const n = pairs.length;
  if (n < 3) return null;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / n;
  const my = pairs.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pairs) {
    const dx = x - mx, dy = y - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  if (sxx <= 1e-15 || syy <= 1e-15) return null;
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  const df = n - 2;
  const pearsonP = Math.abs(1 - r * r) < 1e-15 ? 0 : twoTailedStudentTPValue(Math.abs(r) * Math.sqrt(df / (1 - r * r)), df);
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (const [x, y] of pairs) {
    const e = y - (intercept + slope * x);
    sse += e * e;
  }
  const residualSE = Math.sqrt(Math.max(0, sse / df));
  const slopeSE = residualSE / Math.sqrt(sxx);
  const tCrit = studentTCrit95(df);

  const rx = averageRanksAndTies(pairs.map(p => p[0])).ranks;
  const ry = averageRanksAndTies(pairs.map(p => p[1])).ranks;
  const mrx = rx.reduce((a, b) => a + b, 0) / n;
  const mry = ry.reduce((a, b) => a + b, 0) / n;
  let srxx = 0, sryy = 0, srxy = 0;
  for (let i = 0; i < n; i++) {
    const da = rx[i]! - mrx, db = ry[i]! - mry;
    srxx += da * da; sryy += db * db; srxy += da * db;
  }
  const rho = srxx > 1e-15 && sryy > 1e-15 ? Math.max(-1, Math.min(1, srxy / Math.sqrt(srxx * sryy))) : 0;
  const spearmanP = Math.abs(1 - rho * rho) < 1e-15 ? 0 : twoTailedStudentTPValue(Math.abs(rho) * Math.sqrt(df / (1 - rho * rho)), df);
  return {
    n,
    pearsonR: r,
    rSquared: r * r,
    pearsonP,
    spearmanRho: rho,
    spearmanP,
    slope,
    intercept,
    slopeSE,
    slopeCI95Low: slope - tCrit * slopeSE,
    slopeCI95High: slope + tCrit * slopeSE,
    residualSE,
  };
}

/** Standalone publication-grade SVG exporter for OLS Scatter & Fitted Regression Plot. */
export function exportRegressionSVG(
  points: Array<{ x: number; y: number }>,
  reg: RegressionResult
): string {
  const l = 54, t = 28, w = 320, h = 230;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const padX = Math.max(0.25, (maxX - minX) * 0.1), padY = Math.max(0.25, (maxY - minY) * 0.12);
  const x0 = minX - padX, x1 = maxX + padX, y0 = minY - padY, y1 = maxY + padY;
  const sx = (v: number) => l + ((v - x0) / Math.max(1e-6, x1 - x0)) * w;
  const sy = (v: number) => t + (1 - (v - y0) / Math.max(1e-6, y1 - y0)) * h;
  const dots = points
    .map(p => `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="4" fill="#111827"/>`)
    .join("\n  ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 410 300" width="410" height="300" font-family="system-ui, sans-serif">
  <rect width="410" height="300" fill="#ffffff"/>
  <text x="${l}" y="18" font-size="11.5" font-weight="700" fill="#111827">OLS Fit: y = ${reg.slope.toFixed(3)}x ${reg.intercept >= 0 ? "+" : "−"} ${Math.abs(reg.intercept).toFixed(3)} · R² = ${reg.rSquared.toFixed(3)}</text>
  <rect x="${l}" y="${t}" width="${w}" height="${h}" fill="#fafafa" stroke="#d1d5db"/>
  <line x1="${sx(x0).toFixed(1)}" y1="${sy(reg.intercept + reg.slope * x0).toFixed(1)}" x2="${sx(x1).toFixed(1)}" y2="${sy(reg.intercept + reg.slope * x1).toFixed(1)}" stroke="#2563eb" stroke-width="2.2"/>
  ${dots}
  <text x="${l + w / 2}" y="${t + h + 30}" text-anchor="middle" font-size="11" fill="#4b5563">Predictor X (r = ${reg.pearsonR.toFixed(3)}, ρ = ${reg.spearmanRho.toFixed(3)})</text>
</svg>`;
}

export interface AnovaPairwiseComparison {
  groupA: string;
  groupB: string;
  meanDiff: number;
  tukeyQ: number;
  tukeyP: number;
  rawP: number;
  holmP: number;
}

/**
 * Upper-tail probability P(Q_{k,df} >= q) for Tukey's Studentized Range distribution.
 * Integrates the exact normal range CDF P(Range(Z_1..Z_k) <= q*s) against the chi(df) density.
 */
export function studentizedRangeUpperTailP(q: number, k: number, df: number): number {
  if (!Number.isFinite(q) || q <= 0 || k < 2 || df <= 0) return 1;
  if (k === 2) return twoTailedStudentTPValue(q / Math.SQRT2, df);

  // Normal range CDF: F_W(w) = k * integral_{-inf}^{inf} phi(z) * (Phi(z+w) - Phi(z))^{k-1} dz
  const normalRangeCdf = (w: number): number => {
    if (w <= 0) return 0;
    const steps = 48;
    const lo = -6.5;
    const hi = 6.5;
    const h = (hi - lo) / steps;
    const invSqrt2Pi = 1 / Math.sqrt(2 * Math.PI);
    let sum = 0;
    for (let i = 0; i <= steps; i++) {
      const z = lo + i * h;
      const weight = i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2;
      const diff = Math.max(0, standardNormalCDF(z + w) - standardNormalCDF(z));
      sum += weight * invSqrt2Pi * Math.exp(-0.5 * z * z) * diff ** (k - 1);
    }
    return Math.min(1, Math.max(0, k * (h / 3) * sum));
  };

  if (df > 500) {
    return Math.min(1, Math.max(0, 1 - normalRangeCdf(q)));
  }

  // Integrate over s = sqrt(chi2 / df) using Simpson's rule around s = 1
  const halfDf = df / 2;
  const logConst = halfDf * Math.log(halfDf) + Math.log(2) - lgamma(halfDf);
  const sSd = 1 / Math.sqrt(2 * df);
  const sLo = Math.max(1e-4, 1 - 6 * sSd);
  const sHi = 1 + 6.5 * sSd;
  const sSteps = 32;
  const hs = (sHi - sLo) / sSteps;
  let cdf = 0;
  for (let i = 0; i <= sSteps; i++) {
    const s = sLo + i * hs;
    const weight = i === 0 || i === sSteps ? 1 : i % 2 === 1 ? 4 : 2;
    const logPdf = logConst + (df - 1) * Math.log(s) - halfDf * s * s;
    cdf += weight * Math.exp(logPdf) * normalRangeCdf(q * s);
  }
  return Math.min(1, Math.max(0, 1 - (hs / 3) * cdf));
}

export interface AnovaTukeyResult {
  kGroups: number;
  totalN: number;
  dfB: number;
  dfW: number;
  f: number;
  p: number;
  eta2: number;
  omega2: number;
  pairwise: AnovaPairwiseComparison[];
}

export function oneWayANOVATukey(groups: Array<{ label: string; values: number[] }>): AnovaTukeyResult | null {
  const valid = groups
    .map(g => ({ label: g.label, values: g.values.filter(Number.isFinite) }))
    .filter(g => g.values.length >= 2);
  const k = valid.length;
  if (k < 2) return null;
  const all = valid.flatMap(g => g.values);
  const totalN = all.length;
  if (totalN <= k) return null;
  const grand = all.reduce((s, v) => s + v, 0) / totalN;
  const means = valid.map(g => g.values.reduce((s, v) => s + v, 0) / g.values.length);
  let ssb = 0, ssw = 0;
  for (let i = 0; i < k; i++) {
    const vals = valid[i]!.values;
    ssb += vals.length * (means[i]! - grand) ** 2;
    for (const v of vals) ssw += (v - means[i]!) ** 2;
  }
  const dfB = k - 1, dfW = totalN - k;
  const msB = ssb / dfB, msW = ssw / dfW;
  if (!Number.isFinite(msW) || msW <= 0 || !Number.isFinite(msB)) return null;
  const f = msB / msW;
  const p = Math.min(1, Math.max(0, regularizedBeta(dfW / (dfW + dfB * f), dfW / 2, dfB / 2)));
  const ssTot = ssb + ssw;
  const raw: Array<{ a: string; b: string; diff: number; q: number; rp: number }> = [];
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const diff = means[i]! - means[j]!;
      const seTk = Math.sqrt(0.5 * msW * (1 / valid[i]!.values.length + 1 / valid[j]!.values.length));
      const q = seTk > 1e-15 ? Math.abs(diff) / seTk : 0;
      const rp = twoTailedStudentTPValue(q / Math.SQRT2, dfW);
      raw.push({ a: valid[i]!.label, b: valid[j]!.label, diff, q, rp });
    }
  }
  const m = raw.length;
  const order = raw.map((_, idx) => idx).sort((a, b) => raw[a]!.rp - raw[b]!.rp);
  const holm = new Array<number>(m).fill(1);
  let rMax = 0;
  for (let rank = 0; rank < m; rank++) {
    const idx = order[rank]!;
    rMax = Math.max(rMax, Math.min(1, raw[idx]!.rp * (m - rank)));
    holm[idx] = rMax;
  }
  return {
    kGroups: k,
    totalN,
    dfB,
    dfW,
    f,
    p,
    eta2: ssTot > 0 ? ssb / ssTot : 0,
    omega2: Math.max(0, (ssb - dfB * msW) / (ssTot + msW)),
    pairwise: raw.map((r, idx) => ({
      groupA: r.a,
      groupB: r.b,
      meanDiff: r.diff,
      tukeyQ: r.q,
      tukeyP: studentizedRangeUpperTailP(r.q, k, dfW),
      rawP: r.rp,
      holmP: holm[idx]!,
    })),
  };
}

// MARK: - Exact 2x2 Contingency (Fisher's Exact, Pearson/Yates Chi2, Woolf OR & Katz RR 95% CIs)

export interface Contingency2x2ExactResult {
  a: number;
  b: number;
  c: number;
  d: number;
  totalN: number;
  chi2Pearson: number;
  chi2PearsonP: number;
  chi2Yates: number;
  chi2YatesP: number;
  fisherExactP: number;
  oddsRatio: number;
  orCI95Low: number;
  orCI95High: number;
  riskRatio: number;
  rrCI95Low: number;
  rrCI95High: number;
  riskExposed: number;
  riskUnexposed: number;
  arr: number;
  nnt: number | null;
  sensitivity: number;
  specificity: number;
  ppv: number;
  npv: number;
  mcc: number;
  haldaneCorrected: boolean;
}

function logChooseInt(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);
}

export function contingency2x2Exact(aIn: number, bIn: number, cIn: number, dIn: number): Contingency2x2ExactResult | null {
  const a = Math.round(aIn), b = Math.round(bIn), c = Math.round(cIn), d = Math.round(dIn);
  if (![a, b, c, d].every(v => Number.isFinite(v) && v >= 0)) return null;
  const totalN = a + b + c + d;
  if (totalN <= 0) return null;
  const r1 = a + b, r2 = c + d, c1 = a + c, c2 = b + d;
  const denom = r1 * r2 * c1 * c2;
  const det = a * d - b * c;
  let chi2Pearson = 0, chi2PearsonP = 1, chi2Yates = 0, chi2YatesP = 1, mcc = 0;
  if (denom > 0) {
    chi2Pearson = (totalN * det * det) / denom;
    chi2PearsonP = chiSquareUpperTailP(chi2Pearson, 1);
    const yAbs = Math.max(0, Math.abs(det) - 0.5 * totalN);
    chi2Yates = (totalN * yAbs * yAbs) / denom;
    chi2YatesP = chiSquareUpperTailP(chi2Yates, 1);
    mcc = det / Math.sqrt(denom);
  }

  const lo = Math.max(0, c1 - r2);
  const hi = Math.min(r1, c1);
  let fisherExactP = chi2PearsonP;
  if (hi >= lo && hi - lo <= 100_000) {
    const logDen = logChooseInt(totalN, c1);
    const logPObs = logChooseInt(r1, a) + logChooseInt(r2, c1 - a) - logDen;
    let sum = 0;
    for (let k = lo; k <= hi; k++) {
      const logPk = logChooseInt(r1, k) + logChooseInt(r2, c1 - k) - logDen;
      if (logPk <= logPObs + 1e-12) sum += Math.exp(logPk);
    }
    fisherExactP = Math.min(1, Math.max(0, sum));
  }

  const haldaneCorrected = a === 0 || b === 0 || c === 0 || d === 0;
  const aa = haldaneCorrected ? a + 0.5 : a;
  const bb = haldaneCorrected ? b + 0.5 : b;
  const cc = haldaneCorrected ? c + 0.5 : c;
  const dd = haldaneCorrected ? d + 0.5 : d;
  const z = 1.95996398454;
  const oddsRatio = (aa * dd) / (bb * cc);
  const seLnOR = Math.sqrt(1 / aa + 1 / bb + 1 / cc + 1 / dd);
  const orCI95Low = Math.exp(Math.log(oddsRatio) - z * seLnOR);
  const orCI95High = Math.exp(Math.log(oddsRatio) + z * seLnOR);

  // Only apply Haldane +0.5 to Risk Ratio when a == 0 or c == 0 (never bias finite RR when b == 0 or d == 0!)
  const rrZero = a === 0 || c === 0;
  const ra = rrZero ? a + 0.5 : a;
  const rb = rrZero ? b + 0.5 : b;
  const rc = rrZero ? c + 0.5 : c;
  const rd = rrZero ? d + 0.5 : d;
  const p1c = ra / (ra + rb), p2c = rc / (rc + rd);
  const riskRatio = p1c / p2c;
  const seLnRR = Math.sqrt(Math.max(0, (1 / ra - 1 / (ra + rb)) + (1 / rc - 1 / (rc + rd))));
  const rrCI95Low = Math.exp(Math.log(riskRatio) - z * seLnRR);
  const rrCI95High = Math.exp(Math.log(riskRatio) + z * seLnRR);

  const riskExposed = r1 > 0 ? a / r1 : 0;
  const riskUnexposed = r2 > 0 ? c / r2 : 0;
  const arr = riskUnexposed - riskExposed;
  const nnt = Math.abs(arr) > 1e-12 ? 1 / arr : null;

  return {
    a, b, c, d, totalN,
    chi2Pearson, chi2PearsonP, chi2Yates, chi2YatesP, fisherExactP,
    oddsRatio, orCI95Low, orCI95High,
    riskRatio, rrCI95Low, rrCI95High,
    riskExposed, riskUnexposed, arr, nnt,
    sensitivity: c1 > 0 ? a / c1 : 0,
    specificity: c2 > 0 ? d / c2 : 0,
    ppv: r1 > 0 ? a / r1 : 0,
    npv: r2 > 0 ? d / r2 : 0,
    mcc, haldaneCorrected,
  };
}

// MARK: - Paired Student's t-Test, Tie-Corrected Wilcoxon Signed-Rank & Bland-Altman

export interface PairedAgreementResult {
  nPairs: number;
  meanDiff: number;
  sdDiff: number;
  semDiff: number;
  df: number;
  tStat: number;
  tPTwoTailed: number;
  diffCI95Low: number;
  diffCI95High: number;
  cohensDz: number;
  wilcoxonNonZeroN: number;
  wilcoxonWPlus: number;
  wilcoxonWMinus: number;
  wilcoxonW: number;
  wilcoxonZ: number;
  wilcoxonP: number;
  rankBiserialR: number;
  baBias: number;
  baSd: number;
  baLoaLow: number;
  baLoaHigh: number;
  proportionalBiasSlope: number | null;
  proportionalBiasP: number | null;
}

export function pairedTWilcoxonBlandAltman(pre: number[], post: number[]): PairedAgreementResult | null {
  const len = Math.min(pre.length, post.length);
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < len; i++) {
    const x = pre[i]!, y = post[i]!;
    if (Number.isFinite(x) && Number.isFinite(y)) pairs.push([x, y]);
  }
  const n = pairs.length;
  if (n < 2) return null;
  const diffs = pairs.map(([x, y]) => y - x);
  const means = pairs.map(([x, y]) => 0.5 * (x + y));
  const meanDiff = diffs.reduce((s, v) => s + v, 0) / n;
  const sdDiff = Math.sqrt(Math.max(0, diffs.reduce((s, v) => s + (v - meanDiff) ** 2, 0) / (n - 1)));
  const semDiff = sdDiff / Math.sqrt(n);
  const df = n - 1;
  const tStat = semDiff > 1e-15 ? meanDiff / semDiff : Math.abs(meanDiff) > 1e-15 ? Math.sign(meanDiff) * Infinity : 0;
  const tPTwoTailed = semDiff > 1e-15 ? twoTailedStudentTPValue(Math.abs(tStat), df) : Math.abs(meanDiff) > 1e-15 ? 0 : 1;
  const tCrit = studentTCrit95(df);
  const cohensDz = sdDiff > 1e-15 ? meanDiff / sdDiff : Math.abs(meanDiff) > 1e-15 ? Math.sign(meanDiff) * Infinity : 0;

  const nz = diffs.filter(d => Math.abs(d) > 1e-12);
  const m = nz.length;
  let wPlus = 0, wMinus = 0, wStat = 0, wZ = 0, wP = 1, rbc = 0;
  if (m > 0) {
    const { ranks, tieCubicSum } = averageRanksAndTies(nz.map(d => Math.abs(d)));
    for (let i = 0; i < m; i++) {
      if (nz[i]! > 0) wPlus += ranks[i]!;
      else wMinus += ranks[i]!;
    }
    wStat = Math.min(wPlus, wMinus);
    const meanW = (m * (m + 1)) / 4;
    const varW = (m * (m + 1) * (2 * m + 1) - 0.5 * tieCubicSum) / 24;
    if (varW > 1e-15) {
      const delta = wPlus - meanW;
      const mag = Math.max(0, Math.abs(delta) - 0.5) / Math.sqrt(varW);
      wZ = delta >= 0 ? mag : -mag;
      wP = Math.min(1, Math.max(0, erfc(Math.abs(wZ) / Math.SQRT2)));
    }
    // Exact two-tailed Wilcoxon signed-rank p-value for untied small samples (m <= 20)
    if (tieCubicSum === 0 && m <= 20) {
      const maxS = (m * (m + 1)) / 2;
      const targetW = Math.floor(wStat + 1e-9);
      const dp = new Float64Array(maxS + 1);
      dp[0] = 1;
      for (let r = 1; r <= m; r++) {
        for (let s = maxS; s >= r; s--) {
          dp[s] += dp[s - r]!;
        }
      }
      let tail = 0;
      for (let s = 0; s <= Math.min(targetW, maxS); s++) tail += dp[s]!;
      wP = Math.min(1, (2 * tail) / 2 ** m);
    }
    rbc = (wPlus - wMinus) / ((m * (m + 1)) / 2);
  }
  const z95 = 1.95996398454;
  const prop = correlationAndRegression(means, diffs);
  return {
    nPairs: n,
    meanDiff,
    sdDiff,
    semDiff,
    df,
    tStat,
    tPTwoTailed,
    diffCI95Low: meanDiff - tCrit * semDiff,
    diffCI95High: meanDiff + tCrit * semDiff,
    cohensDz,
    wilcoxonNonZeroN: m,
    wilcoxonWPlus: wPlus,
    wilcoxonWMinus: wMinus,
    wilcoxonW: wStat,
    wilcoxonZ: wZ,
    wilcoxonP: wP,
    rankBiserialR: rbc,
    baBias: meanDiff,
    baSd: sdDiff,
    baLoaLow: meanDiff - z95 * sdDiff,
    baLoaHigh: meanDiff + z95 * sdDiff,
    proportionalBiasSlope: prop ? prop.slope : null,
    proportionalBiasP: prop ? prop.pearsonP : null,
  };
}

/** Standalone publication-grade SVG exporter for Bland–Altman Method Agreement Plot. */
export function exportBlandAltmanSVG(
  pairs: Array<{ pre: number; post: number }>,
  res: PairedAgreementResult
): string {
  const l = 58, t = 30, w = 360, h = 220;
  const means = pairs.map(p => 0.5 * (p.pre + p.post));
  const diffs = pairs.map(p => p.post - p.pre);
  const minX = Math.min(...means), maxX = Math.max(...means);
  const padX = Math.max(0.5, (maxX - minX) * 0.1);
  const x0 = minX - padX, x1 = maxX + padX;
  const rawMinY = Math.min(res.baLoaLow, ...diffs);
  const rawMaxY = Math.max(res.baLoaHigh, ...diffs);
  const padY = Math.max(0.5, (rawMaxY - rawMinY) * 0.18);
  const y0 = rawMinY - padY, y1 = rawMaxY + padY;
  const sx = (v: number) => l + ((v - x0) / Math.max(1e-6, x1 - x0)) * w;
  const sy = (v: number) => t + (1 - (v - y0) / Math.max(1e-6, y1 - y0)) * h;
  const dots = means
    .map((m, i) => `<circle cx="${sx(m).toFixed(1)}" cy="${sy(diffs[i]!).toFixed(1)}" r="4" fill="#111827"/>`)
    .join("\n  ");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 300" width="460" height="300" font-family="system-ui, sans-serif">
  <rect width="460" height="300" fill="#ffffff"/>
  <text x="${l}" y="18" font-size="11.5" font-weight="700" fill="#111827">Bland–Altman Agreement · Bias = ${res.baBias >= 0 ? "+" : ""}${res.baBias.toFixed(3)} · 95% LoA [${res.baLoaLow.toFixed(2)}, ${res.baLoaHigh.toFixed(2)}]</text>
  <rect x="${l}" y="${t}" width="${w}" height="${h}" fill="#fafafa" stroke="#d1d5db"/>
  <line x1="${l}" y1="${sy(res.baBias).toFixed(1)}" x2="${l + w}" y2="${sy(res.baBias).toFixed(1)}" stroke="#2563eb" stroke-width="1.8"/>
  <line x1="${l}" y1="${sy(res.baLoaHigh).toFixed(1)}" x2="${l + w}" y2="${sy(res.baLoaHigh).toFixed(1)}" stroke="#ea580c" stroke-width="1.4" stroke-dasharray="5 3"/>
  <line x1="${l}" y1="${sy(res.baLoaLow).toFixed(1)}" x2="${l + w}" y2="${sy(res.baLoaLow).toFixed(1)}" stroke="#ea580c" stroke-width="1.4" stroke-dasharray="5 3"/>
  ${dots}
  <text x="${l + w / 2}" y="${t + h + 30}" text-anchor="middle" font-size="11" fill="#4b5563">Mean of Method A &amp; Method B (n = ${res.nPairs})</text>
</svg>`;
}

export function parseNumbers(raw: string): number[] {
  return raw
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(s => s.length > 0)
    .map(Number)
    .filter(n => Number.isFinite(n));
}

// MARK: - Chemistry: Molecular Formula Parser (Parentheses + Hydrates)

export interface FormulaAnalysis {
  formula: string;
  molarMass: number;
  counts: Record<string, number>;
  percents: Array<{ symbol: string; count: number; percent: number }>;
}

export function analyzeFormula(raw: string): FormulaAnalysis | null {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 2000) return null;
  const segments = cleaned.replace(/·|\*/g, ".").split(".");
  const total: Record<string, number> = Object.create(null);
  for (const seg of segments) {
    const s = seg.trim();
    if (!s) continue;
    let idx = 0, mult = 0;
    while (idx < s.length && /\d/.test(s[idx]!)) {
      mult = mult * 10 + Number(s[idx]);
      if (mult > 1_000_000) return null;
      idx++;
    }
    const factor = idx > 0 ? (mult > 0 ? mult : -1) : 1;
    if (factor <= 0) return null;
    const parsed = parseSegment(s.slice(idx));
    if (!parsed) return null;
    for (const [k, v] of Object.entries(parsed)) {
      const next = (total[k] ?? 0) + v * factor;
      if (!Number.isSafeInteger(next) || next > 1e12) return null;
      total[k] = next;
    }
  }
  const keys = Object.keys(total);
  if (keys.length === 0) return null;
  let mass = 0;
  for (const k of keys) {
    const el = ELEMENT_BY_SYMBOL.get(k);
    if (!el) return null;
    mass += el.mass * total[k]!;
  }
  if (!Number.isFinite(mass) || mass <= 0) return null;
  const percents = keys.sort().map(k => ({
    symbol: k,
    count: total[k]!,
    percent: (ELEMENT_BY_SYMBOL.get(k)!.mass * total[k]! / mass) * 100,
  }));
  return { formula: cleaned, molarMass: mass, counts: { ...total }, percents };
}

function parseSegment(s: string): Record<string, number> | null {
  let i = 0;
  const stack: Array<{ opener: string | null; counts: Record<string, number> }> = [
    { opener: null, counts: Object.create(null) },
  ];
  const readInt = (): number | null => {
    const start = i;
    let v = 0;
    while (i < s.length && /\d/.test(s[i]!)) {
      v = v * 10 + Number(s[i]);
      if (v > 1_000_000) return null;
      i++;
    }
    if (i === start) return 1;
    return v > 0 ? v : null;
  };
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === "(" || ch === "[") {
      if (stack.length > 32) return null;
      stack.push({ opener: ch, counts: Object.create(null) }); i++;
    } else if (ch === ")" || ch === "]") {
      if (stack.length <= 1) return null;
      const expected = ch === ")" ? "(" : "[";
      i++;
      const m = readInt();
      if (m === null) return null;
      const grp = stack.pop()!;
      if (grp.opener !== expected) return null;
      const top = stack[stack.length - 1]!.counts;
      for (const [k, v] of Object.entries(grp.counts)) {
        const next = (top[k] ?? 0) + v * m;
        if (!Number.isSafeInteger(next) || next > 1e12) return null;
        top[k] = next;
      }
    } else if (/[A-Z]/.test(ch)) {
      let sym = ch; i++;
      while (i < s.length && /[a-z]/.test(s[i]!)) { sym += s[i]; i++; }
      if (!ELEMENT_BY_SYMBOL.has(sym)) return null;
      const cnt = readInt();
      if (cnt === null) return null;
      const top = stack[stack.length - 1]!.counts;
      const next = (top[sym] ?? 0) + cnt;
      if (!Number.isSafeInteger(next) || next > 1e12) return null;
      top[sym] = next;
    } else {
      return null;
    }
  }
  return stack.length === 1 ? stack[0]!.counts : null;
}

// MARK: - Units & Physics Conversions

export function evaluateInlineConversion(query: string): { result: number; formatted: string } | null {
  const trimmed = query.trim();
  let lhsRaw: string;
  let toTok: string;
  const toMatch = /^(.+?)\s+(?:to|->)\s+(.+)$/i.exec(trimmed);
  if (toMatch) {
    lhsRaw = toMatch[1]!.trim();
    toTok = toMatch[2]!.trim();
  } else {
    // Split on the LAST ` in ` so "10 in in cm" parses LHS="10 in", RHS="cm"
    const inMatch = /^(.+)\s+in\s+(\S+(?:\s+\S+)*)$/i.exec(trimmed);
    if (!inMatch) return null;
    lhsRaw = inMatch[1]!.trim();
    toTok = inMatch[2]!.trim();
  }
  const attachedMatch = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.+)$/.exec(lhsRaw);
  if (!attachedMatch) return null;
  const val = Number(attachedMatch[1]);
  if (!Number.isFinite(val)) return null;
  const fromTok = attachedMatch[2]!.trim();

  // Case-sensitive photon wavelength <-> energy shortcut (never hijack nanomolar "nM"!)
  const isNanometer = fromTok === "nm" || fromTok.toLowerCase() === "nanometer" || fromTok.toLowerCase() === "nanometers";
  const isElectronvolt = toTok === "eV" || toTok === "ev" || toTok.toLowerCase() === "electronvolt";
  if (isNanometer && isElectronvolt && val > 0) {
    const ev = 1239.8419843320026 / val;
    return { result: ev, formatted: `${val} nm photon = ${ev.toPrecision(6)} eV` };
  }
  const fromIsEv = fromTok === "eV" || fromTok === "ev" || fromTok.toLowerCase() === "electronvolt";
  const toIsNm = toTok === "nm" || toTok.toLowerCase() === "nanometer" || toTok.toLowerCase() === "nanometers";
  if (fromIsEv && toIsNm && val > 0) {
    const nm = 1239.8419843320026 / val;
    return { result: nm, formatted: `${val} eV photon = ${nm.toPrecision(6)} nm` };
  }
  // Case-sensitive match first (distinguishes mW vs MW, mM vs MM, nm vs nM, etc.)
  // Case-insensitive fallback ONLY for full unit names (length >= 3) or unambiguous non-SI-prefix tokens
  const allMatches = (tok: string) => {
    const exact = UNITS.filter(u => u.symbol === tok || u.aliases.includes(tok));
    if (exact.length > 0) return exact;
    const tl = tok.toLowerCase();
    // Never case-fold 1-2 char SI-prefixed symbols like "mW"/"MW" or "nM"/"nm"
    if (tok.length <= 2) {
      return UNITS.filter(u => u.dimension === "Temperature" && u.aliases.some(a => a.toLowerCase() === tl));
    }
    return UNITS.filter(
      u => u.name.toLowerCase() === tl || u.aliases.some(a => a.length >= 3 && a.toLowerCase() === tl)
    );
  };
  const fromCands = allMatches(fromTok);
  const toCands = allMatches(toTok);
  let uFrom = fromCands[0];
  let uTo = toCands[0];
  outer: for (const f of fromCands) {
    for (const t of toCands) {
      if (f.dimension === t.dimension) {
        uFrom = f;
        uTo = t;
        break outer;
      }
    }
  }
  if (!uFrom || !uTo || uFrom.dimension !== uTo.dimension) return null;

  let res: number;
  if (uFrom.dimension === "Temperature") {
    const k = uFrom.symbol === "K" ? val : uFrom.symbol === "°C" ? val + 273.15 : ((val - 32) * 5) / 9 + 273.15;
    if (k < -1e-9) return null; // Reject unphysical temperatures below 0 K
    res = uTo.symbol === "K" ? k : uTo.symbol === "°C" ? k - 273.15 : ((k - 273.15) * 9) / 5 + 32;
  } else {
    res = val * (uFrom.toBase / uTo.toBase);
  }
  const dispFrom = uFrom.symbol === "rad_ang" ? "rad" : uFrom.symbol;
  const dispTo = uTo.symbol === "rad_ang" ? "rad" : uTo.symbol;
  return { result: res, formatted: `${val} ${dispFrom} = ${Number(res.toPrecision(8))} ${dispTo}` };
}

// MARK: - Genomics (DNA, Protein, Needleman-Wunsch, qPCR)

export function analyzeDNA(raw: string, naMolar = 0.05) {
  const dna = raw.split(/\r?\n/).filter(l => !l.trim().startsWith(">")).join("").toUpperCase().replace(/U/g, "T").replace(/[^ATGCN]/g, "");
  if (!dna) return null;
  const n = dna.length;
  const g = (dna.match(/G/g) ?? []).length;
  const c = (dna.match(/C/g) ?? []).length;
  const a = (dna.match(/A/g) ?? []).length;
  const t = (dna.match(/T/g) ?? []).length;
  const gcPercent = ((g + c) / n) * 100;
  const map: Record<string, string> = { A: "T", T: "A", G: "C", C: "G", N: "N" };
  const reverseComplement = [...dna].reverse().map(ch => map[ch] ?? "N").join("");
  let frame1 = "";
  for (let i = 0; i + 2 < n; i += 3) frame1 += CODON_TABLE[dna.slice(i, i + 3)] ?? "X";
  const safeNa = Number.isFinite(naMolar) && naMolar > 0 ? naMolar : 0.05;
  const saltTmC =
    n < 14
      ? 2 * (a + t) + 4 * (g + c)
      : 81.5 + 16.6 * Math.log10(Math.max(1e-6, safeNa)) + 0.41 * gcPercent - 675 / n;
  const mw = Math.max(0, a * 313.21 + t * 304.2 + g * 329.21 + c * 289.18 - 61.96);
  return { length: n, gcPercent, reverseComplement, frame1, saltTmC, mw };
}

export function analyzeProtein(raw: string) {
  const seq = raw.split(/\r?\n/).filter(l => !l.trim().startsWith(">")).join("").toUpperCase().replace(/[^A-Z]/g, "");
  const aaMap = new Map(AMINO_ACIDS.map(a => [a.code1, a]));
  const residues = [...seq].map(ch => aaMap.get(ch)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  if (residues.length === 0) return null;
  const mw = residues.reduce((s, r) => s + r.mw, 0) - (residues.length - 1) * 18.01528;
  const gravy = residues.reduce((s, r) => s + r.kd, 0) / residues.length;
  const trp = [...seq].filter(c => c === "W").length;
  const tyr = [...seq].filter(c => c === "Y").length;
  const extReduced = trp * 5500 + tyr * 1490;
  const charge = (pH: number) => {
    let q = 1 / (1 + 10 ** (pH - 8.6)) - 1 / (1 + 10 ** (3.6 - pH));
    for (const ch of seq) {
      if (ch === "K") q += 1 / (1 + 10 ** (pH - 10.8));
      else if (ch === "R") q += 1 / (1 + 10 ** (pH - 12.5));
      else if (ch === "H") q += 1 / (1 + 10 ** (pH - 6.5));
      else if (ch === "D") q -= 1 / (1 + 10 ** (3.9 - pH));
      else if (ch === "E") q -= 1 / (1 + 10 ** (4.1 - pH));
      else if (ch === "C") q -= 1 / (1 + 10 ** (8.5 - pH));
      else if (ch === "Y") q -= 1 / (1 + 10 ** (10.1 - pH));
    }
    return q;
  };
  let lo = 0, hi = 14;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (charge(mid) > 0) lo = mid; else hi = mid;
  }
  return { length: residues.length, mw, pI: (lo + hi) / 2, extReduced, gravy, chargePH74: charge(7.4) };
}

export function needlemanWunsch(seqA: string, seqB: string, match = 2, mismatch = -1, gap = -2) {
  const a = seqA.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 300);
  const b = seqB.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 300);
  if (!a || !b) return null;
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) dp[i]![0] = i * gap;
  for (let j = 1; j <= n; j++) dp[0]![j] = j * gap;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i]![j] = Math.max(
        dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? match : mismatch),
        dp[i - 1]![j]! + gap,
        dp[i]![j - 1]! + gap
      );
    }
  }
  const aa: string[] = [], bb: string[] = [];
  let i = m, j = n, matches = 0;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i]![j] === dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? match : mismatch)) {
      aa.push(a[i - 1]!); bb.push(b[j - 1]!);
      if (a[i - 1] === b[j - 1]) matches++;
      i--; j--;
    } else if (i > 0 && dp[i]![j] === dp[i - 1]![j]! + gap) {
      aa.push(a[i - 1]!); bb.push("-"); i--;
    } else {
      aa.push("-"); bb.push(b[j - 1]!); j--;
    }
  }
  return {
    score: dp[m]![n]!,
    identityPercent: (matches / Math.max(1, aa.length)) * 100,
    alignedA: aa.reverse().join(""),
    alignedB: bb.reverse().join(""),
  };
}

// MARK: - Biostatistics, Meta-Analysis, ANOVA, Fisher's Exact, GRIM & Cohen's Kappa

export function welchTTest(rawA: number[], rawB: number[]) {
  const a = rawA.filter(Number.isFinite);
  const b = rawB.filter(Number.isFinite);
  if (a.length < 2 || b.length < 2) return null;
  const na = a.length, nb = b.length;
  const ma = a.reduce((s, v) => s + v, 0) / na;
  const mb = b.reduce((s, v) => s + v, 0) / nb;
  const va = a.reduce((s, v) => s + (v - ma) ** 2, 0) / (na - 1);
  const vb = b.reduce((s, v) => s + (v - mb) ** 2, 0) / (nb - 1);
  const se = Math.sqrt(va / na + vb / nb);
  if (!Number.isFinite(se) || se <= 0) return null;
  const t = (ma - mb) / se;
  const num = (va / na + vb / nb) ** 2;
  const den = (va / na) ** 2 / (na - 1) + (vb / nb) ** 2 / (nb - 1);
  const df = den > 0 ? num / den : na + nb - 2;
  const p = twoTailedStudentTPValue(Math.abs(t), df);
  const pooledSD = Math.sqrt(Math.max(1e-18, ((na - 1) * va + (nb - 1) * vb) / (na + nb - 2)));
  const cohensD = (ma - mb) / pooledSD;
  const hedgesG = cohensD * (1 - 3 / (4 * (na + nb - 2) - 1));
  if (!Number.isFinite(t) || !Number.isFinite(p)) return null;
  return { ma, mb, sda: Math.sqrt(va), sdb: Math.sqrt(vb), t, df, p, cohensD, hedgesG };
}

export interface MetaStudyInput {
  id: string;
  label: string;
  effect: number;
  se: number;
}

export function derSimonianLaird(studies: MetaStudyInput[]) {
  const valid = studies.filter(s => Number.isFinite(s.se) && s.se > 0 && Number.isFinite(s.effect));
  if (valid.length < 2) return null;
  const w = valid.map(s => 1 / (s.se * s.se));
  const sumW = w.reduce((s, v) => s + v, 0);
  if (!Number.isFinite(sumW) || sumW <= 0) return null;
  const sumW2 = w.reduce((s, v) => s + v * v, 0);
  const fe = valid.reduce((s, st, i) => s + w[i]! * st.effect, 0) / sumW;
  const q = valid.reduce((s, st, i) => s + w[i]! * (st.effect - fe) ** 2, 0);
  const df = valid.length - 1;
  const c = sumW - sumW2 / sumW;
  const tau2 = c > 0 ? Math.max(0, (q - df) / c) : 0;
  const i2 = q > 0 ? Math.max(0, ((q - df) / q) * 100) : 0;
  const rw = valid.map(s => 1 / (s.se * s.se + tau2));
  const sumRW = rw.reduce((s, v) => s + v, 0);
  const re = valid.reduce((s, st, i) => s + rw[i]! * st.effect, 0) / sumRW;
  const rse = Math.sqrt(1 / sumRW);
  const z = re / rse;
  const p = 2 * (1 - standardNormalCDF(Math.abs(z)));
  return {
    studies: valid,
    randomEffect: re,
    randomSE: rse,
    ciLow: re - 1.959964 * rse,
    ciHigh: re + 1.959964 * rse,
    z,
    p,
    q,
    i2,
    tau2,
    weightsPct: rw.map(x => (x / sumRW) * 100),
  };
}

export function adjustPValues(items: Array<{ label: string; p: number }>) {
  const finiteItems = items.filter(it => Number.isFinite(it.p));
  const m = finiteItems.length;
  if (m === 0) return [];
  const indexed = finiteItems.map((it, idx) => ({ idx, label: it.label, p: Math.min(1, Math.max(0, it.p)) }));
  const sorted = [...indexed].sort((a, b) => a.p - b.p);
  const holm = Array(m).fill(1);
  let rMax = 0;
  for (let i = 0; i < m; i++) { rMax = Math.max(rMax, Math.min(1, sorted[i]!.p * (m - i))); holm[i] = rMax; }
  const bh = Array(m).fill(1);
  let rMin = 1;
  for (let i = m - 1; i >= 0; i--) { rMin = Math.min(rMin, (sorted[i]!.p * m) / (i + 1)); bh[i] = Math.min(1, rMin); }
  return sorted
    .map((item, rank) => ({
      idx: item.idx,
      label: item.label,
      rawP: item.p,
      bonferroni: Math.min(1, item.p * m),
      holm: holm[rank]!,
      bhFDR: bh[rank]!,
    }))
    .sort((a, b) => a.idx - b.idx);
}

export function oneWayANOVA(groups: number[][]) {
  const valid = groups.map(g => g.filter(Number.isFinite)).filter(g => g.length >= 2);
  if (valid.length < 2) return null;
  const all = valid.flat();
  const nTotal = all.length, k = valid.length;
  if (nTotal <= k) return null;
  const grand = all.reduce((s, v) => s + v, 0) / nTotal;
  let ssb = 0, ssw = 0;
  for (const g of valid) {
    const gm = g.reduce((s, v) => s + v, 0) / g.length;
    ssb += g.length * (gm - grand) ** 2;
    for (const v of g) ssw += (v - gm) ** 2;
  }
  const dfB = k - 1, dfW = nTotal - k;
  const msB = ssb / dfB, msW = ssw / dfW;
  if (!Number.isFinite(msW) || msW <= 0 || !Number.isFinite(msB)) return null;
  const f = msB / msW;
  const p = regularizedBeta(dfW / (dfW + dfB * f), dfW / 2, dfB / 2);
  if (!Number.isFinite(f) || !Number.isFinite(p)) return null;
  return { dfB, dfW, f, p, eta2: ssb / (ssb + ssw), omega2: Math.max(0, (ssb - dfB * msW) / (ssb + ssw + msW)) };
}

export function analyze2x2(tp: number, fp: number, fn: number, tn: number) {
  if (![tp, fp, fn, tn].every(Number.isFinite)) return null;
  const n = tp + fp + fn + tn;
  if (!Number.isFinite(n) || n <= 0 || tp < 0 || fp < 0 || fn < 0 || tn < 0) return null;
  const sens = tp + fn > 0 ? tp / (tp + fn) : 0;
  const spec = fp + tn > 0 ? tn / (fp + tn) : 0;
  const ppv = tp + fp > 0 ? tp / (tp + fp) : 0;
  const npv = fn + tn > 0 ? tn / (fn + tn) : 0;
  const f1 = 2 * tp + fp + fn > 0 ? (2 * tp) / (2 * tp + fp + fn) : 0;
  const mccDen = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
  const mcc = mccDen > 0 ? (tp * tn - fp * fn) / mccDen : 0;
  const aa = tp === 0 || fp === 0 || fn === 0 || tn === 0 ? tp + 0.5 : tp;
  const bb = tp === 0 || fp === 0 || fn === 0 || tn === 0 ? fp + 0.5 : fp;
  const cc = tp === 0 || fp === 0 || fn === 0 || tn === 0 ? fn + 0.5 : fn;
  const dd = tp === 0 || fp === 0 || fn === 0 || tn === 0 ? tn + 0.5 : tn;
  const or = (aa * dd) / (bb * cc);
  const logChoose = (nv: number, kv: number) => (kv < 0 || kv > nv ? -Infinity : lgamma(nv + 1) - lgamma(kv + 1) - lgamma(nv - kv + 1));
  const r1 = tp + fp, r2 = fn + tn, c1 = tp + fn;
  let fisherP = 1;
  // Use exact Fisher hypergeometric for bounded tables; Pearson chi-square (df=1) for huge N so UI never freezes
  const lo = Math.max(0, c1 - r2);
  const hi = Math.min(r1, c1);
  if (Number.isInteger(tp) && Number.isInteger(fp) && Number.isInteger(fn) && Number.isInteger(tn) && hi - lo <= 10_000) {
    const logDen = logChoose(n, c1);
    const logPObs = logChoose(r1, tp) + logChoose(r2, c1 - tp) - logDen;
    fisherP = 0;
    for (let k = lo; k <= hi; k++) {
      const logPk = logChoose(r1, k) + logChoose(r2, c1 - k) - logDen;
      if (logPk <= logPObs + 1e-12) fisherP += Math.exp(logPk);
    }
  } else if (r1 > 0 && r2 > 0 && c1 > 0 && fp + tn > 0) {
    const chi2 = (n * (tp * tn - fp * fn) ** 2) / (r1 * r2 * c1 * (fp + tn));
    fisherP = 2 * (1 - standardNormalCDF(Math.sqrt(Math.max(0, chi2))));
  }
  return { sens, spec, ppv, npv, f1, mcc, youdenJ: sens + spec - 1, or, fisherP: Math.min(1, Math.max(0, fisherP)) };
}

export function grimTest(reportedMean: number, sampleSize: number, decimals = 2) {
  if (!Number.isFinite(reportedMean) || !Number.isInteger(sampleSize) || sampleSize <= 0 || decimals < 0 || decimals > 6) return null;
  const scale = 10 ** decimals;
  if (sampleSize >= scale) {
    return { isPossible: true, nearest: reportedMean, explanation: `GRIM is uninformative when n (${sampleSize}) ≥ 10^${decimals}.` };
  }
  const target = reportedMean * sampleSize;
  const lo = Math.floor(target), hi = Math.ceil(target);
  const half = 0.5 / scale + 1e-9;
  let possible = false, best = lo / sampleSize, bestDiff = Infinity;
  for (const c of [lo, hi]) {
    const m = c / sampleSize;
    const d = Math.abs(m - reportedMean);
    if (d < bestDiff) { bestDiff = d; best = m; }
    if (d <= half) possible = true;
  }
  const nearest = Math.round(best * scale) / scale;
  const explanation = possible
    ? `GRIM Pass: integer sum ${Math.round(best * sampleSize)} / ${sampleSize} rounds to ${reportedMean.toFixed(decimals)}.`
    : `GRIM FAIL: no integer sum / ${sampleSize} rounds to ${reportedMean.toFixed(decimals)} (nearest valid: ${nearest.toFixed(decimals)}).`;
  return { isPossible: possible, nearest, explanation };
}

export function cohensKappa(records: ScreeningRecord[], reviewerA: string, reviewerB: string) {
  const normA = reviewerA.trim().toLowerCase();
  const normB = reviewerB.trim().toLowerCase();
  let a1b1 = 0, a1b0 = 0, a0b1 = 0, a0b0 = 0;
  for (const r of records) {
    const va = [...r.votes].reverse().find(v => v.reviewerName.trim().toLowerCase() === normA);
    const vb = [...r.votes].reverse().find(v => v.reviewerName.trim().toLowerCase() === normB);
    if (!va || !vb) continue;
    if (!["Include", "Exclude"].includes(va.decision) || !["Include", "Exclude"].includes(vb.decision)) continue;
    if (va.decision === "Include" && vb.decision === "Include") a1b1++;
    else if (va.decision === "Include" && vb.decision === "Exclude") a1b0++;
    else if (va.decision === "Exclude" && vb.decision === "Include") a0b1++;
    else a0b0++;
  }
  const n = a1b1 + a1b0 + a0b1 + a0b0;
  if (n === 0) return null;
  const po = (a1b1 + a0b0) / n;
  const pa = (a1b1 + a1b0) / n;
  const pb = (a1b1 + a0b1) / n;
  const pe = pa * pb + (1 - pa) * (1 - pb);
  const kappa = Math.abs(1 - pe) < 1e-12 ? 1 : (po - pe) / (1 - pe);
  const interp = kappa < 0 ? "Poor" : kappa < 0.2 ? "Slight" : kappa < 0.4 ? "Fair" : kappa < 0.6 ? "Moderate" : kappa < 0.8 ? "Substantial" : "Almost Perfect";
  return { paired: n, po, kappa, interpretation: interp };
}

export function analyzeInfoTheory(rawP: number[], rawQ: number[]) {
  const n = Math.min(rawP.length, rawQ.length);
  if (n < 2) return null;
  const cleanP = rawP.slice(0, n).map(v => (Number.isFinite(v) && v > 0 ? v : 0));
  const cleanQ = rawQ.slice(0, n).map(v => (Number.isFinite(v) && v > 0 ? v : 0));
  const sp = cleanP.reduce((s, v) => s + v, 0);
  const sq = cleanQ.reduce((s, v) => s + v, 0);
  if (!Number.isFinite(sp) || !Number.isFinite(sq) || sp <= 0 || sq <= 0) return null;
  const p = cleanP.map(v => v / sp);
  const q = cleanQ.map(v => v / sq);
  let hP = 0, kl = 0, js = 0;
  for (let i = 0; i < n; i++) {
    const pi = p[i]!, qi = q[i]!, mi = 0.5 * (pi + qi);
    if (pi > 0) {
      hP -= pi * Math.log2(pi);
      kl = qi === 0 ? Infinity : kl + pi * Math.log2(pi / qi);
      js += 0.5 * pi * Math.log2(pi / mi);
    }
    if (qi > 0) js += 0.5 * qi * Math.log2(qi / mi);
  }
  return { hP, kl: kl === Infinity ? Infinity : Math.max(0, kl), js: Math.max(0, js), ppl: 2 ** hP };
}

export function estimateTransformerVRAM(paramsB: number, bytesPerWeight = 2, ctx = 8192) {
  const safeParams = Number.isFinite(paramsB) && paramsB > 0 ? paramsB : 0;
  const safeBytes = Number.isFinite(bytesPerWeight) && bytesPerWeight > 0 ? bytesPerWeight : 2;
  const safeCtx = Number.isFinite(ctx) && ctx > 0 ? ctx : 0;
  const weightsGB = (safeParams * 1e9 * safeBytes) / 1073741824;
  const kvGB = (2 * 40 * 8 * 128 * safeCtx * 2) / 1073741824;
  const infGB = weightsGB + kvGB + Math.max(0.5, weightsGB * 0.12);
  const loraGB = weightsGB + kvGB + Math.max(2, safeParams * 0.28);
  const fullAdamGB = (safeParams * 1e9 * 18) / 1073741824 + kvGB * 2;
  return { weightsGB, kvGB, infGB, loraGB, fullAdamGB };
}

// MARK: - Web Crypto SHA-256 ELN Witnessing (Canonical JSON — immune to delimiter injection & locale drift)

export async function canonicalLabEntryHash(entry: LabEntry): Promise<string> {
  const codePointCmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const sortedParams = [...entry.parameters]
    .sort((a, b) => codePointCmp(a.key, b.key) || codePointCmp(a.value, b.value) || codePointCmp(a.unit, b.unit))
    .map(p => ({ key: p.key, value: p.value, unit: p.unit }));
  const canonical = JSON.stringify({
    v: 2,
    id: entry.id,
    projectCode: entry.projectCode,
    title: entry.title,
    authorName: entry.authorName,
    hypothesis: entry.hypothesis,
    hypothesisStatus: entry.hypothesisStatus,
    protocolSteps: entry.protocolSteps,
    observations: entry.observations,
    parameters: sortedParams,
    supportingPubIDs: [...entry.supportingPubIDs].sort(codePointCmp),
    contradictingPubIDs: [...entry.contradictingPubIDs].sort(codePointCmp),
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// MARK: - Exporters (BibTeX, Rebuttal LaTeX/MD, Evidence Matrix, PRISMA SVG, CITATION.cff)

export function exportBibTeX(pubs: Publication[]): string {
  return pubs.map(p => formatCitation(p, "BibTeX")).join("\n\n");
}

export function exportRebuttalLaTeX(project: RebuttalProject): string {
  const map: Record<string, string> = {
    "\\": "\\textbackslash{}",
    "{": "\\{",
    "}": "\\}",
    "&": "\\&",
    "%": "\\%",
    "$": "\\$",
    "_": "\\_",
    "#": "\\#",
    "^": "\\textasciicircum{}",
    "~": "\\textasciitilde{}",
  };
  const esc = (s: string) => s.replace(/[\\{}&%$_#^~]/g, ch => map[ch] ?? ch);
  const lines = [
    "% Generated by Scientifica Web Peer Review Studio",
    "\\section*{Point-by-Point Response to Reviewers}",
    `\\textbf{Manuscript:} ${esc(project.manuscriptTitle)}\\\\`,
    project.targetJournal ? `\\textbf{Venue:} ${esc(project.targetJournal)} (${esc(project.roundLabel)})\\\\` : "",
    "", esc(project.coverLetterOpening), "",
  ];
  for (const c of project.comments) {
    lines.push(`\\paragraph{[${esc(c.commentCode)}] (${esc(c.reviewerLabel)} — ${esc(c.severity)})}`);
    lines.push(`\\begin{quote}\\itshape ${esc(c.reviewerComment)}\\end{quote}`);
    const cites = c.evidenceCitekeys.length ? ` \\cite{${c.evidenceCitekeys.join(", ")}}` : "";
    lines.push(`\\textbf{Response:} ${esc(c.authorResponse)}${cites}`);
    if (c.manuscriptChange) lines.push(`\\\\\\textbf{Revision:} ${esc(c.manuscriptChange)}`);
    lines.push("");
  }
  return lines.join("\n");
}

export function exportPrismaSVG(counts: { identified: number; screened: number; excluded: number; included: number }): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 380" font-family="-apple-system,sans-serif">
  <rect width="700" height="380" fill="#FFFFFF"/>
  <text x="350" y="34" text-anchor="middle" font-size="17" font-weight="700" fill="#222222">PRISMA 2020 Flow Diagram</text>
  <rect x="60" y="60" width="270" height="62" rx="8" fill="#F8F8F8" stroke="#0265DC" stroke-width="1.5"/>
  <text x="195" y="86" text-anchor="middle" font-size="13" font-weight="600" fill="#222222">Records Identified</text>
  <text x="195" y="108" text-anchor="middle" font-size="14" fill="#0265DC">n = ${counts.identified}</text>
  <line x1="195" y1="122" x2="195" y2="160" stroke="#6E6E6E" stroke-width="1.5"/>
  <rect x="60" y="160" width="270" height="62" rx="8" fill="#F8F8F8" stroke="#0265DC" stroke-width="1.5"/>
  <text x="195" y="186" text-anchor="middle" font-size="13" font-weight="600" fill="#222222">Records Screened</text>
  <text x="195" y="208" text-anchor="middle" font-size="14" fill="#0265DC">n = ${counts.screened}</text>
  <line x1="330" y1="191" x2="380" y2="191" stroke="#6E6E6E" stroke-width="1.5"/>
  <rect x="380" y="160" width="260" height="62" rx="8" fill="#FFFFFF" stroke="#D31510" stroke-width="1.3"/>
  <text x="510" y="186" text-anchor="middle" font-size="13" font-weight="600" fill="#222222">Records Excluded</text>
  <text x="510" y="208" text-anchor="middle" font-size="14" fill="#D31510">n = ${counts.excluded}</text>
  <line x1="195" y1="222" x2="195" y2="264" stroke="#6E6E6E" stroke-width="1.5"/>
  <rect x="60" y="264" width="270" height="66" rx="8" fill="#0265DC"/>
  <text x="195" y="292" text-anchor="middle" font-size="14" font-weight="700" fill="#FFFFFF">Studies Included</text>
  <text x="195" y="314" text-anchor="middle" font-size="15" font-weight="600" fill="#E5F0FE">n = ${counts.included}</text>
</svg>`;
}

export function generateCitationCFF(title: string, version: string, authorName: string, repo: string): string {
  const parts = authorName.trim().split(/\s+/);
  const given = parts[0] ?? "Researcher";
  const family = parts.slice(1).join(" ") || given;
  const date = new Date().toISOString().slice(0, 10);
  const q = (s: string) => JSON.stringify(s.replace(/[\r\n]+/g, " ").trim());
  return `cff-version: 1.2.0\nmessage: "If you use this software, please cite it as below."\ntitle: ${q(title)}\nversion: ${q(version)}\ndate-released: ${date}\nlicense: Apache-2.0\nrepository-code: ${q(repo)}\nauthors:\n  - family-names: ${q(family)}\n    given-names: ${q(given)}\n`;
}

// MARK: - Unified ⌘K Omni-Search Evaluator (510+ Offline Capabilities)

export interface OmniResult {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  copyValue?: string;
  action?: { type: "nav"; dest: string; subtab?: string } | { type: "paper"; id: string };
}

export function searchOmniCatalog(rawQuery: string, publications: Publication[] = [], limit = 24): OmniResult[] {
  const q = rawQuery.trim();
  const launchers: OmniResult[] = [
    { id: "nav:discover", title: "Find & Download Papers (OpenAlex, arXiv, PubMed)", subtitle: "Search 250M+ scholarly works and 1-click download legal Open-Access PDFs straight to local library", category: "Workspace", action: { type: "nav", dest: "discover" } },
    { id: "nav:library", title: "Research Library & Evidence Matrix", subtitle: "Browse papers, drag-and-drop local PDFs, cite in 8 styles & resolve DOIs", category: "Workspace", action: { type: "nav", dest: "library" } },
    { id: "nav:prisma", title: "PRISMA 2020 Systematic Review", subtitle: "Dual-reviewer screening, exclusion taxonomy, Cohen's κ & SVG flow export", category: "Research Studio", action: { type: "nav", dest: "prisma" } },
    { id: "nav:eln", title: "Electronic Lab Notebook (ELN)", subtitle: "Hypotheses, protocols, parameters & Web Crypto SHA-256 witness seals", category: "Research Studio", action: { type: "nav", dest: "eln" } },
    { id: "nav:stats", title: "Biostatistics & Meta-Analysis Forest Plots", subtitle: "Welch t-test, BH-FDR, Power, DerSimonian-Laird SVG Forest Plot & bench helpers", category: "Research Studio", action: { type: "nav", dest: "stats" } },
    { id: "nav:rebuttal", title: "Peer Review & Rebuttal Studio", subtitle: "Track referee comments, attach library citekeys & export LaTeX / Markdown", category: "Research Studio", action: { type: "nav", dest: "rebuttal" } },
    { id: "nav:scholarly", title: "Citations, Live .bib, Duplicates & Retraction Audit", subtitle: "8 citation styles, BibTeX/RIS/CSL-JSON, Live .bib sync, Duplicate Merger & Manuscript Scanner", category: "Research Studio", action: { type: "nav", dest: "scholarly" } },
    { id: "nav:collab", title: "Collaboration: Live Lab Rooms & Git Packs", subtitle: "Connect to collab.scientifica.aulenor.com (blind PRISMA) or export .scientifica-pack", category: "Research Studio", action: { type: "nav", dest: "collab" } },
    { id: "tk:chem", title: "Chemistry, Periodic Table (118) & Buffers", subtitle: "Formula molar mass parser, Henderson-Hasselbalch, RPM↔RCF & 15 buffers", category: "Scientific Toolkit", action: { type: "nav", dest: "toolkit", subtab: "chemistry" } },
    { id: "tk:phys", title: "Physics, CODATA 2022 & 112 Units", subtitle: "Dimensional converter, photon nm↔eV, Lorentz γ, Wien λ_max", category: "Scientific Toolkit", action: { type: "nav", dest: "toolkit", subtab: "physics" } },
    { id: "tk:gen", title: "Genomics, DNA/Protein & Alignment", subtitle: "64 codons, 20 restriction enzymes, GC/Tm, protein pI/ε₂₈₀ & Needleman-Wunsch", category: "Scientific Toolkit", action: { type: "nav", dest: "toolkit", subtab: "genomics" } },
    { id: "tk:epi", title: "ANOVA, Fisher's Exact & Clinical 2×2", subtitle: "One-Way ANOVA, Sensitivity/Specificity/OR/NNT/MCC & Bayes post-test", category: "Scientific Toolkit", action: { type: "nav", dest: "toolkit", subtab: "epidemiology" } },
    { id: "tk:ml", title: "ML, Information Theory & GPU VRAM", subtitle: "Shannon/KL/JS divergence & Transformer VRAM / KV-cache estimator", category: "Scientific Toolkit", action: { type: "nav", dest: "toolkit", subtab: "ml" } },
    { id: "tk:int", title: "Integrity: GRIM, EQUATOR Checklists & CFF", subtitle: "Peer-review GRIM mean test, CONSORT/PRISMA/TRIPOD+AI & CITATION.cff", category: "Scientific Toolkit", action: { type: "nav", dest: "toolkit", subtab: "integrity" } },
  ];
  if (!q) return launchers;

  const out: OmniResult[] = [];
  const conv = evaluateInlineConversion(q);
  if (conv) {
    out.push({ id: "inline:conv", title: conv.formatted, subtitle: "Instant dimensional conversion · Click or Enter to copy", category: "Instant Answer", copyValue: String(conv.result) });
  }
  const mwRaw = q.toLowerCase().startsWith("mw ") ? q.slice(3).trim() : q;
  if (q.toLowerCase().startsWith("mw ") || (mwRaw.length >= 2 && /\d/.test(mwRaw))) {
    const f = analyzeFormula(mwRaw);
    if (f) {
      out.push({
        id: `inline:mw:${mwRaw}`,
        title: `${f.formula} → ${f.molarMass.toFixed(4)} g/mol`,
        subtitle: f.percents.map(p => `${p.symbol}: ${p.percent.toFixed(1)}%`).join(" · "),
        category: "Instant Chemistry",
        copyValue: f.molarMass.toFixed(4),
      });
    }
  }
  if (q.toLowerCase().startsWith("grimmer ")) {
    const parts = q.slice(8).trim().split(/\s+/);
    const mTok = parts[0] ?? "";
    const sdTok = parts[1] ?? "";
    const m = Number(mTok), sd = Number(sdTok), n = Number(parts[2]);
    const dm = mTok.includes(".") ? mTok.split(".")[1]!.length : 0;
    const ds = sdTok.includes(".") ? sdTok.split(".")[1]!.length : 0;
    if (Number.isFinite(m) && Number.isFinite(sd) && Number.isInteger(n) && n >= 2) {
      const gr = grimmerTest(m, sd, n, dm, ds, true);
      out.push({
        id: "inline:grimmer",
        title: gr.passed ? `GRIMMER Pass (${mTok} ± ${sdTok}, n=${n})` : `GRIMMER FAIL (${mTok} ± ${sdTok}, n=${n})`,
        subtitle: gr.reason,
        category: "Peer-Review Forensics",
        copyValue: gr.reason,
      });
    }
  }
  if (q.toLowerCase().startsWith("grim ")) {
    const parts = q.slice(5).trim().split(/\s+/);
    const meanTok = parts[0] ?? "";
    const m = Number(meanTok), n = Number(parts[1]);
    const inferredDec = meanTok.includes(".") ? meanTok.split(".")[1]!.length : 2;
    const dec = parts[2] && Number.isInteger(Number(parts[2])) ? Number(parts[2]) : inferredDec;
    if (Number.isFinite(m) && Number.isInteger(n) && n > 0) {
      const g = grimTest(m, n, dec);
      if (g) out.push({ id: "inline:grim", title: g.isPossible ? `GRIM Pass (${meanTok}, n=${n})` : `GRIM FAIL (${meanTok}, n=${n})`, subtitle: g.explanation, category: "Peer-Review Forensics", copyValue: g.explanation });
    }
  }
  if (q.toLowerCase().startsWith("dna ")) {
    const d = analyzeDNA(q.slice(4));
    if (d) out.push({ id: "inline:dna", title: `${d.length} bp · GC ${d.gcPercent.toFixed(1)}% · Tm ${d.saltTmC.toFixed(1)} °C`, subtitle: `RevComp: ${d.reverseComplement.slice(0, 32)} · Frame 1: ${d.frame1.slice(0, 24)}`, category: "Instant Genomics", copyValue: d.reverseComplement });
  }
  const cod = q.toUpperCase().replace(/^CODON\s+/, "").replace(/U/g, "T");
  if (cod.length === 3 && CODON_TABLE[cod]) {
    const aa = CODON_TABLE[cod]!;
    const full = aa === "*" ? "STOP codon" : AMINO_ACIDS.find(a => a.code1 === aa)?.name ?? aa;
    out.push({ id: `codon:${cod}`, title: `Codon ${cod} → ${full} (${aa})`, subtitle: "Standard Genetic Code", category: "Genomics", copyValue: full });
  }

  const needle = q.toLowerCase();
  for (const l of launchers) if (l.title.toLowerCase().includes(needle) || l.subtitle.toLowerCase().includes(needle)) out.push(l);
  for (const p of publications) {
    if (p.title.toLowerCase().includes(needle) || p.authors.toLowerCase().includes(needle) || p.citekey.toLowerCase().includes(needle) || (p.doi?.toLowerCase().includes(needle) ?? false)) {
      out.push({ id: `paper:${p.id}`, title: p.title, subtitle: `${p.authors} (${p.year ?? "n.d."}) · \\cite{${p.citekey}}`, category: "Library Paper", copyValue: p.citekey, action: { type: "paper", id: p.id } });
    }
  }
  for (const c of CODATA_2022) {
    if (c.symbol.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle) || c.domain.toLowerCase().includes(needle)) {
      out.push({ id: `codata:${c.symbol}`, title: `${c.symbol} = ${c.value} ${c.unit}`, subtitle: `${c.name} (CODATA 2022 · ${c.uncertainty})`, category: "CODATA Constant", copyValue: String(c.value) });
    }
  }
  for (const el of ELEMENTS) {
    if (el.symbol.toLowerCase() === needle || el.name.toLowerCase().includes(needle) || String(el.z) === needle || el.category.toLowerCase().includes(needle)) {
      out.push({ id: `el:${el.z}`, title: `${el.z} ${el.symbol} — ${el.name} (${el.mass} g/mol)`, subtitle: `${el.category} · Block ${el.block}`, category: "Periodic Table", copyValue: String(el.mass) });
    }
  }
  for (const enz of RESTRICTION_ENZYMES) {
    if (enz.name.toLowerCase().includes(needle) || enz.site.toLowerCase().includes(needle)) {
      out.push({ id: `enz:${enz.name}`, title: `${enz.name} — ${enz.site} (${enz.overhang})`, subtitle: `Restriction enzyme · ${enz.tempC} °C`, category: "Molecular Cloning", copyValue: enz.site });
    }
  }
  for (const buf of LAB_BUFFERS) {
    if (buf.name.toLowerCase().includes(needle) || buf.note.toLowerCase().includes(needle)) {
      out.push({ id: `buf:${buf.name}`, title: `${buf.name} (pKa ${buf.pKa}, ${buf.range})`, subtitle: `${buf.conc} — ${buf.note}`, category: "Wet-Lab Buffer", copyValue: buf.conc });
    }
  }
  for (const chk of REPORTING_CHECKLISTS) {
    if (chk.code.toLowerCase().includes(needle) || chk.name.toLowerCase().includes(needle)) {
      out.push({ id: `chk:${chk.code}`, title: chk.name, subtitle: `${chk.domain} · ${chk.items.length} items`, category: "Reporting Guideline", action: { type: "nav", dest: "toolkit", subtab: "integrity" } });
    }
  }
  for (const jb of JOURNAL_BUDGETS) {
    if (jb.name.toLowerCase().includes(needle) || needle.includes("journal")) {
      out.push({ id: `jb:${jb.name}`, title: `${jb.name}: ≤${jb.body} words, ≤${jb.figs} figs, ≤${jb.refs} refs`, subtitle: `Abstract limit: ${jb.abstract} words`, category: "Journal Spec" });
    }
  }
  return out.slice(0, limit);
}
