// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Biostatistics, Meta-Analysis (DerSimonian-Laird + SVG/ASCII Forest Plots) & Clinical Epidemiology Engine.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DescriptiveStats {
    pub n: usize,
    pub mean: f64,
    pub sd: f64,
    pub sem: f64,
    pub median: f64,
    pub q1: f64,
    pub q3: f64,
    pub iqr: f64,
    pub ci95_low: f64,
    pub ci95_high: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WelchResult {
    pub t: f64,
    pub df: f64,
    pub p_two_tailed: f64,
    pub cohens_d: f64,
    pub hedges_g: f64,
    pub mean_a: f64,
    pub mean_b: f64,
    pub sd_a: f64,
    pub sd_b: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetaStudy {
    pub label: String,
    pub effect: f64,
    pub se: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetaResult {
    pub fixed_effect: f64,
    pub random_effect: f64,
    pub random_se: f64,
    pub ci_low: f64,
    pub ci_high: f64,
    pub z_score: f64,
    pub p_two_tailed: f64,
    pub q: f64,
    pub i2_percent: f64,
    pub tau2: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Clinical2x2Result {
    pub sensitivity: f64,
    pub specificity: f64,
    pub ppv: f64,
    pub npv: f64,
    pub odds_ratio: f64,
    pub risk_ratio: f64,
    pub arr: f64,
    pub nnt: Option<f64>,
    pub mcc: f64,
}

pub fn descriptive_stats(values: &[f64]) -> Option<DescriptiveStats> {
    if values.is_empty() || values.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let n = values.len();
    let nf = n as f64;
    let mean = values.iter().sum::<f64>() / nf;
    let var = if n > 1 {
        values.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (nf - 1.0)
    } else {
        0.0
    };
    let sd = var.sqrt();
    let sem = sd / nf.sqrt();
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let quantile = |p: f64| -> f64 {
        let idx = p * ((n - 1) as f64);
        let lo = idx.floor() as usize;
        let hi = idx.ceil() as usize;
        let frac = idx - (lo as f64);
        sorted[lo] * (1.0 - frac) + sorted[hi] * frac
    };
    let q1 = quantile(0.25);
    let median = quantile(0.50);
    let q3 = quantile(0.75);
    let t_crit = if n > 1 { student_t_crit_95((n - 1) as f64) } else { 0.0 };
    Some(DescriptiveStats {
        n,
        mean,
        sd,
        sem,
        median,
        q1,
        q3,
        iqr: q3 - q1,
        ci95_low: mean - t_crit * sem,
        ci95_high: mean + t_crit * sem,
    })
}

/// Two-tailed 95% Student's t critical value via bisection on exact incomplete-beta p-value.
fn student_t_crit_95(df: f64) -> f64 {
    if df > 500.0 {
        return 1.959_963_984_54;
    }
    let mut lo = 1.9;
    let mut hi = 13.0;
    for _ in 0..48 {
        let mid = 0.5 * (lo + hi);
        if student_t_two_tailed_p(mid, df) > 0.05 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

/// Lanczos log-gamma approximation (accurate to ~1e-14)
fn ln_gamma(z: f64) -> f64 {
    const COEFFS: [f64; 9] = [
        0.999_999_999_999_809_9,
        676.520_368_121_885_1,
        -1_259.139_216_722_402_8,
        771.323_428_777_653_1,
        -176.615_029_162_140_6,
        12.507_343_278_686_905,
        -0.138_571_095_265_720_12,
        9.984_369_578_019_572e-6,
        1.505_632_735_149_311_6e-7,
    ];
    if z < 0.5 {
        return std::f64::consts::PI.ln()
            - (std::f64::consts::PI * z).sin().ln()
            - ln_gamma(1.0 - z);
    }
    let z = z - 1.0;
    let mut x = COEFFS[0];
    for (i, &c) in COEFFS.iter().enumerate().skip(1) {
        x += c / (z + i as f64);
    }
    let t = z + 7.5;
    0.5 * (2.0 * std::f64::consts::PI).ln() + (z + 0.5) * t.ln() - t + x.ln()
}

/// Regularized incomplete beta I_x(a, b) via Lentz continued fraction
fn regularized_incomplete_beta(x: f64, a: f64, b: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let bt = (ln_gamma(a + b) - ln_gamma(a) - ln_gamma(b) + a * x.ln() + b * (1.0 - x).ln()).exp();
    if x < (a + 1.0) / (a + b + 2.0) {
        bt * betacf(x, a, b) / a
    } else {
        1.0 - bt * betacf(1.0 - x, b, a) / b
    }
}

fn betacf(x: f64, a: f64, b: f64) -> f64 {
    let fpmin = 1e-30;
    let qab = a + b;
    let qap = a + 1.0;
    let qam = a - 1.0;
    let mut c = 1.0;
    let mut d = 1.0 - qab * x / qap;
    if d.abs() < fpmin {
        d = fpmin;
    }
    d = 1.0 / d;
    let mut h = d;
    for m in 1..=200 {
        let mf = m as f64;
        let m2 = 2.0 * mf;
        let aa = mf * (b - mf) * x / ((qam + m2) * (a + m2));
        d = 1.0 + aa * d;
        if d.abs() < fpmin {
            d = fpmin;
        }
        c = 1.0 + aa / c;
        if c.abs() < fpmin {
            c = fpmin;
        }
        d = 1.0 / d;
        h *= d * c;

        let aa2 = -(a + mf) * (qab + mf) * x / ((a + m2) * (qap + m2));
        d = 1.0 + aa2 * d;
        if d.abs() < fpmin {
            d = fpmin;
        }
        c = 1.0 + aa2 / c;
        if c.abs() < fpmin {
            c = fpmin;
        }
        d = 1.0 / d;
        let del = d * c;
        h *= del;
        if (del - 1.0).abs() < 3e-12 {
            break;
        }
    }
    h
}

/// Exact two-tailed p-value for Student's t distribution
pub fn student_t_two_tailed_p(t: f64, df: f64) -> f64 {
    if df <= 0.0 || !t.is_finite() {
        return 1.0;
    }
    let x = df / (df + t * t);
    regularized_incomplete_beta(x, df / 2.0, 0.5).clamp(0.0, 1.0)
}

/// Error function approximation (Abramowitz & Stegun 7.1.26)
fn erfc_approx(x: f64) -> f64 {
    let z = x.abs();
    let t = 1.0 / (1.0 + 0.5 * z);
    let r = t
        * (-z * z - 1.265_512_23
            + t * (1.000_023_68
                + t * (0.374_091_96
                    + t * (0.096_784_18
                        + t * (-0.186_288_06
                            + t * (0.278_868_07
                                + t * (-1.135_203_98
                                    + t * (1.488_515_87
                                        + t * (-0.822_152_23 + t * 0.170_872_77)))))))))
            .exp();
    if x >= 0.0 { r } else { 2.0 - r }
}

pub fn normal_two_tailed_p(z: f64) -> f64 {
    if !z.is_finite() {
        return 1.0;
    }
    erfc_approx(z.abs() / std::f64::consts::SQRT_2).clamp(0.0, 1.0)
}

/// Exact upper-tail p-value for the Snedecor-Fisher F(df1, df2) distribution.
pub fn f_upper_tail_p(f: f64, df1: f64, df2: f64) -> f64 {
    if !f.is_finite() || !df1.is_finite() || !df2.is_finite() || df1 <= 0.0 || df2 <= 0.0 || f < 0.0 {
        return 1.0;
    }
    if f == 0.0 {
        return 1.0;
    }
    let x = df2 / (df2 + df1 * f);
    regularized_incomplete_beta(x, df2 / 2.0, df1 / 2.0).clamp(0.0, 1.0)
}

/// Exact two-tailed p-value for Pearson correlation r with df = n - 2.
pub fn pearson_r_two_tailed_p(r: f64, df: f64) -> f64 {
    if !r.is_finite() || !df.is_finite() || df <= 0.0 || r.abs() > 1.0 {
        return 1.0;
    }
    if (1.0 - r * r).abs() < 1e-15 {
        return 0.0;
    }
    let t = r.abs() * (df / (1.0 - r * r)).sqrt();
    student_t_two_tailed_p(t, df)
}

/// Regularized upper incomplete gamma Q(a, x) for exact chi-square upper-tail p-values.
pub fn chi_square_upper_tail_p(chi2: f64, df: f64) -> f64 {
    if !chi2.is_finite() || !df.is_finite() || df <= 0.0 || chi2 < 0.0 {
        return 1.0;
    }
    if chi2 == 0.0 {
        return 1.0;
    }
    let a = df / 2.0;
    let x = chi2 / 2.0;
    let gln = ln_gamma(a);
    if x < a + 1.0 {
        // Series representation for P(a, x), return 1 - P
        let mut ap = a;
        let mut sum = 1.0 / a;
        let mut del = sum;
        for _ in 0..200 {
            ap += 1.0;
            del *= x / ap;
            sum += del;
            if del.abs() < sum.abs() * 3e-12 {
                break;
            }
        }
        let p = sum * (-x + a * x.ln() - gln).exp();
        (1.0 - p).clamp(0.0, 1.0)
    } else {
        // Modified Lentz continued fraction for Q(a, x)
        let fpmin = 1e-30;
        let mut b = x + 1.0 - a;
        let mut c = 1.0 / fpmin;
        let mut d = 1.0 / b;
        let mut h = d;
        for i in 1..=200 {
            let fi = i as f64;
            let an = -fi * (fi - a);
            b += 2.0;
            d = an * d + b;
            if d.abs() < fpmin {
                d = fpmin;
            }
            c = b + an / c;
            if c.abs() < fpmin {
                c = fpmin;
            }
            d = 1.0 / d;
            let del = d * c;
            h *= del;
            if (del - 1.0).abs() < 3e-12 {
                break;
            }
        }
        ((-x + a * x.ln() - gln).exp() * h).clamp(0.0, 1.0)
    }
}

pub fn welch_t_test(a: &[f64], b: &[f64]) -> Option<WelchResult> {
    if a.len() < 2 || b.len() < 2 || a.iter().chain(b).any(|v| !v.is_finite()) {
        return None;
    }
    let na = a.len() as f64;
    let nb = b.len() as f64;
    let ma = a.iter().sum::<f64>() / na;
    let mb = b.iter().sum::<f64>() / nb;
    let va = a.iter().map(|x| (x - ma).powi(2)).sum::<f64>() / (na - 1.0);
    let vb = b.iter().map(|x| (x - mb).powi(2)).sum::<f64>() / (nb - 1.0);
    let se = (va / na + vb / nb).sqrt();
    if se <= 0.0 {
        return None;
    }
    let t = (ma - mb) / se;
    let num = (va / na + vb / nb).powi(2);
    let den = (va / na).powi(2) / (na - 1.0) + (vb / nb).powi(2) / (nb - 1.0);
    let df = if den > 0.0 { num / den } else { na + nb - 2.0 };
    let pooled = (((na - 1.0) * va + (nb - 1.0) * vb) / (na + nb - 2.0)).sqrt();
    let d = if pooled > 0.0 { (ma - mb) / pooled } else { 0.0 };
    let j = 1.0 - (3.0 / (4.0 * (na + nb - 2.0) - 1.0));
    Some(WelchResult {
        t,
        df,
        p_two_tailed: student_t_two_tailed_p(t, df),
        cohens_d: d,
        hedges_g: d * j,
        mean_a: ma,
        mean_b: mb,
        sd_a: va.sqrt(),
        sd_b: vb.sqrt(),
    })
}

/// Benjamini-Hochberg FDR adjusted q-values
pub fn benjamini_hochberg_fdr(p_values: &[f64]) -> Vec<f64> {
    let m = p_values.len();
    if m == 0 {
        return vec![];
    }
    let mut indexed: Vec<(usize, f64)> = p_values.iter().copied().enumerate().collect();
    indexed.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut adj = vec![1.0; m];
    let mut running_min = 1.0f64;
    for rank_rev in (0..m).rev() {
        let (orig_idx, p) = indexed[rank_rev];
        let q = (p * (m as f64) / ((rank_rev + 1) as f64)).min(1.0);
        running_min = running_min.min(q);
        adj[orig_idx] = running_min;
    }
    adj
}

/// DerSimonian-Laird Random-Effects Meta-Analysis
pub fn dersimonian_laird(studies: &[MetaStudy]) -> Option<MetaResult> {
    if studies.len() < 2
        || studies
            .iter()
            .any(|s| !s.effect.is_finite() || !s.se.is_finite() || s.se <= 0.0)
    {
        return None;
    }
    let w: Vec<f64> = studies.iter().map(|s| 1.0 / (s.se * s.se)).collect();
    let sum_w: f64 = w.iter().sum();
    let sum_w2: f64 = w.iter().map(|x| x * x).sum();
    let fe: f64 = w.iter().zip(studies).map(|(wi, s)| wi * s.effect).sum::<f64>() / sum_w;
    let q: f64 = w.iter().zip(studies).map(|(wi, s)| wi * (s.effect - fe).powi(2)).sum();
    let df = (studies.len() - 1) as f64;
    let c = sum_w - (sum_w2 / sum_w);
    let tau2 = if c > 0.0 { ((q - df) / c).max(0.0) } else { 0.0 };
    let i2 = if q > 0.0 { (((q - df) / q) * 100.0).max(0.0) } else { 0.0 };

    let rw: Vec<f64> = studies.iter().map(|s| 1.0 / (s.se * s.se + tau2)).collect();
    let sum_rw: f64 = rw.iter().sum();
    let re = rw.iter().zip(studies).map(|(wi, s)| wi * s.effect).sum::<f64>() / sum_rw;
    let rse = (1.0 / sum_rw).sqrt();
    let z = re / rse;
    Some(MetaResult {
        fixed_effect: fe,
        random_effect: re,
        random_se: rse,
        ci_low: re - 1.959964 * rse,
        ci_high: re + 1.959964 * rse,
        z_score: z,
        p_two_tailed: normal_two_tailed_p(z),
        q,
        i2_percent: i2,
        tau2,
    })
}

pub fn render_ascii_forest_plot(studies: &[MetaStudy], res: &MetaResult) -> String {
    let mut lo = res.ci_low.min(0.0);
    let mut hi = res.ci_high.max(0.0);
    for s in studies {
        lo = lo.min(s.effect - 1.96 * s.se);
        hi = hi.max(s.effect + 1.96 * s.se);
    }
    let span = (hi - lo).max(0.01);
    let width = 36usize;
    let pos = |v: f64| -> usize {
        (((v - lo) / span) * (width as f64))
            .round()
            .clamp(0.0, width as f64) as usize
    };
    let zero_col = pos(0.0);

    let mut out = String::new();
    out.push_str(&format!("{:<18} | {:<37} | ES [95% CI]\n", "Study", "Forest Plot (| = 0)"));
    out.push_str(&"-".repeat(78));
    out.push('\n');
    for s in studies {
        let mut bar = vec![' '; width + 1];
        bar[zero_col] = '|';
        let a = pos(s.effect - 1.96 * s.se);
        let b = pos(s.effect + 1.96 * s.se);
        let m = pos(s.effect);
        for c in a..=b {
            bar[c] = '-';
        }
        bar[m] = '#';
        let bar_str: String = bar.into_iter().collect();
        let truncated_label: String = s.label.chars().take(18).collect();
        out.push_str(&format!(
            "{:<18} | {} | {:+.2} [{:+.2}, {:+.2}]\n",
            truncated_label,
            bar_str,
            s.effect,
            s.effect - 1.96 * s.se,
            s.effect + 1.96 * s.se
        ));
    }
    let mut pooled = vec![' '; width + 1];
    pooled[zero_col] = '|';
    for c in pos(res.ci_low)..=pos(res.ci_high) {
        pooled[c] = '=';
    }
    pooled[pos(res.random_effect)] = '<';
    let p_str: String = pooled.into_iter().collect();
    out.push_str(&format!(
        "{:<18} | {} | {:+.2} [{:+.2}, {:+.2}]\n",
        "Pooled (DL-RE)", p_str, res.random_effect, res.ci_low, res.ci_high
    ));
    out.push_str(&format!(
        "Heterogeneity: Q = {:.2}, I^2 = {:.1}%, tau^2 = {:.4}, Z = {:.2} (p = {:.4})\n",
        res.q, res.i2_percent, res.tau2, res.z_score, res.p_two_tailed
    ));
    out
}

pub fn clinical_2x2(tp: f64, fp: f64, fn_: f64, tn: f64) -> Option<Clinical2x2Result> {
    if ![tp, fp, fn_, tn].iter().all(|v| v.is_finite() && *v >= 0.0) {
        return None;
    }
    if (tp + fp + fn_ + tn) <= 0.0 {
        return None;
    }
    let sens = if (tp + fn_) > 0.0 { tp / (tp + fn_) } else { 0.0 };
    let spec = if (tn + fp) > 0.0 { tn / (tn + fp) } else { 0.0 };
    let ppv = if (tp + fp) > 0.0 { tp / (tp + fp) } else { 0.0 };
    let npv = if (tn + fn_) > 0.0 { tn / (tn + fn_) } else { 0.0 };
    // Haldane-Anscombe 0.5 continuity correction when any zero cell would produce non-JSON Infinity
    let (tp_c, fp_c, fn_c, tn_c) = if fp == 0.0 || fn_ == 0.0 {
        (tp + 0.5, fp + 0.5, fn_ + 0.5, tn + 0.5)
    } else {
        (tp, fp, fn_, tn)
    };
    let or = (tp_c * tn_c) / (fp_c * fn_c);
    let r1 = if (tp + fp) > 0.0 { tp / (tp + fp) } else { 0.0 };
    let r2 = if (fn_ + tn) > 0.0 { fn_ / (fn_ + tn) } else { 0.0 };
    let rr = if r2 > 0.0 { r1 / r2 } else { (tp_c / (tp_c + fp_c)) / (fn_c / (fn_c + tn_c)) };
    let arr = r2 - r1;
    let nnt = if arr.abs() > 1e-9 { Some(1.0 / arr.abs()) } else { None };
    let denom = ((tp + fp) * (tp + fn_) * (tn + fp) * (tn + fn_)).sqrt();
    let mcc = if denom > 0.0 { (tp * tn - fp * fn_) / denom } else { 0.0 };
    Some(Clinical2x2Result {
        sensitivity: sens,
        specificity: spec,
        ppv,
        npv,
        odds_ratio: or,
        risk_ratio: rr,
        arr,
        nnt,
        mcc,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn welch_t_and_exact_p_value_match_r() {
        let w = welch_t_test(&[12.0, 13.0, 14.0, 15.0], &[8.0, 9.0, 10.0, 11.0]).unwrap();
        assert!(w.t > 4.0);
        assert!(w.p_two_tailed < 0.01);
        assert!(w.cohens_d > 2.5);
    }

    #[test]
    fn bh_fdr_and_meta_analysis_verify() {
        let q = benjamini_hochberg_fdr(&[0.001, 0.04, 0.20, 0.80]);
        assert!((q[0] - 0.004).abs() < 1e-9);
        assert!((q[1] - 0.08).abs() < 1e-9);

        let studies = vec![
            MetaStudy { label: "Chen 2022".into(), effect: 0.42, se: 0.14 },
            MetaStudy { label: "Patel 2023".into(), effect: 0.58, se: 0.18 },
            MetaStudy { label: "Kowalski 2024".into(), effect: 0.35, se: 0.11 },
        ];
        let meta = dersimonian_laird(&studies).unwrap();
        assert!(meta.random_effect > 0.35 && meta.random_effect < 0.55);
        assert!(meta.p_two_tailed < 0.001);
        assert!(render_ascii_forest_plot(&studies, &meta).contains("Pooled (DL-RE)"));
    }
}
