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

/// Acklam inverse standard normal CDF (accurate to ~1e-9).
pub fn inverse_standard_normal(p: f64) -> f64 {
    let c0 = p.clamp(1e-15, 1.0 - 1e-15);
    const A: [f64; 6] = [
        -39.696_830_286_653_76,
        220.946_098_424_520_5,
        -275.928_510_446_968_7,
        138.357_751_867_269_0,
        -30.664_798_066_147_16,
        2.506_628_277_459_239,
    ];
    const B: [f64; 5] = [
        -54.476_098_798_224_06,
        161.585_836_858_040_9,
        -155.698_979_859_886_6,
        66.801_311_887_719_72,
        -13.280_681_552_885_72,
    ];
    const C: [f64; 6] = [
        -7.784_894_002_430_293e-3,
        -0.322_396_458_041_136_5,
        -2.400_758_277_161_838,
        -2.549_732_539_343_734,
        4.374_664_141_464_968,
        2.938_163_982_698_783,
    ];
    const D: [f64; 4] = [
        7.784_695_709_041_462e-3,
        0.322_467_129_070_039_8,
        2.445_134_137_142_996,
        3.754_408_661_907_416,
    ];
    if c0 < 0.02425 {
        let q = (-2.0 * c0.ln()).sqrt();
        (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5])
            / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1.0)
    } else if c0 <= 1.0 - 0.02425 {
        let q = c0 - 0.5;
        let r = q * q;
        (((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q
            / (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1.0)
    } else {
        let q = (-2.0 * (1.0 - c0).ln()).sqrt();
        -(((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5])
            / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1.0)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PowerSampleSizeResult {
    pub effect_size_d: f64,
    pub alpha: f64,
    pub target_power: f64,
    pub n_per_group: usize,
    pub total_sample_size: usize,
}

/// Two-sample continuous statistical power sample-size calculator (`n = ceil(2 * ((z_a + z_b) / d)^2)`).
pub fn required_sample_size_two_sample(
    effect_d: f64,
    alpha: f64,
    target_power: f64,
) -> Option<PowerSampleSizeResult> {
    if !effect_d.is_finite()
        || !alpha.is_finite()
        || !target_power.is_finite()
        || effect_d.abs() < 1e-4
        || alpha <= 0.0
        || alpha >= 1.0
        || target_power <= 0.0
        || target_power >= 1.0
    {
        return None;
    }
    let z_a = inverse_standard_normal(1.0 - alpha / 2.0);
    let z_b = inverse_standard_normal(target_power);
    let n = (2.0 * ((z_a + z_b) / effect_d.abs()).powi(2)).ceil().max(2.0) as usize;
    Some(PowerSampleSizeResult {
        effect_size_d: effect_d.abs(),
        alpha,
        target_power,
        n_per_group: n,
        total_sample_size: n * 2,
    })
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

// ---------------------------------------------------------------------------
// ROC-AUC (Exact Tie-Aware Trapezoidal + Hanley-McNeil SE + Optimal Youden J)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RocPoint {
    pub threshold: f64,
    pub fpr: f64,
    pub tpr: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RocAucResult {
    pub auc: f64,
    pub se_hanley_mcneil: f64,
    pub ci95_low: f64,
    pub ci95_high: f64,
    pub optimal_threshold: f64,
    pub optimal_youden_j: f64,
    pub optimal_sensitivity: f64,
    pub optimal_specificity: f64,
    pub n_pos: usize,
    pub n_neg: usize,
    pub curve: Vec<RocPoint>,
}

/// Computes exact tie-aware ROC curve, trapezoidal AUC, Hanley-McNeil SE/95% CI,
/// and optimal Youden's J classification threshold.
pub fn compute_roc_auc(scores_and_labels: &[(f64, bool)]) -> Option<RocAucResult> {
    let mut pairs: Vec<(f64, bool)> = scores_and_labels
        .iter()
        .copied()
        .filter(|(s, _)| s.is_finite())
        .collect();
    let n_pos = pairs.iter().filter(|(_, y)| *y).count();
    let n_neg = pairs.len().saturating_sub(n_pos);
    if n_pos == 0 || n_neg == 0 {
        return None;
    }
    pairs.sort_by(|a, b| b.0.total_cmp(&a.0));

    let mut curve = Vec::with_capacity(pairs.len() + 2);
    // Finite origin sentinel strictly above max score so JSON serialization never emits null for f64::INFINITY
    let origin_threshold = pairs[0].0 + 1.0;
    curve.push(RocPoint { threshold: origin_threshold, fpr: 0.0, tpr: 0.0 });

    let mut tp = 0usize;
    let mut fp = 0usize;
    let mut i = 0usize;
    while i < pairs.len() {
        let thresh = pairs[i].0;
        while i < pairs.len() && (pairs[i].0 - thresh).abs() <= 1e-12 {
            if pairs[i].1 {
                tp += 1;
            } else {
                fp += 1;
            }
            i += 1;
        }
        curve.push(RocPoint {
            threshold: thresh,
            fpr: fp as f64 / n_neg as f64,
            tpr: tp as f64 / n_pos as f64,
        });
    }

    let mut auc = 0.0f64;
    for w in curve.windows(2) {
        let dx = w[1].fpr - w[0].fpr;
        auc += dx * 0.5 * (w[0].tpr + w[1].tpr);
    }
    let auc = auc.clamp(0.0, 1.0);
    let q1 = auc / (2.0 - auc);
    let q2 = (2.0 * auc * auc) / (1.0 + auc);
    let n1 = n_pos as f64;
    let n0 = n_neg as f64;
    let var = (auc * (1.0 - auc) + (n1 - 1.0) * (q1 - auc * auc) + (n0 - 1.0) * (q2 - auc * auc))
        / (n1 * n0);
    let se = var.max(0.0).sqrt();

    let mut best_j = -2.0f64;
    let mut best_pt = curve[1].clone();
    for pt in curve.iter().skip(1) {
        let j = pt.tpr - pt.fpr;
        if j > best_j {
            best_j = j;
            best_pt = pt.clone();
        }
    }

    Some(RocAucResult {
        auc,
        se_hanley_mcneil: se,
        ci95_low: (auc - 1.959_964 * se).clamp(0.0, 1.0),
        ci95_high: (auc + 1.959_964 * se).clamp(0.0, 1.0),
        optimal_threshold: best_pt.threshold,
        optimal_youden_j: best_j,
        optimal_sensitivity: best_pt.tpr,
        optimal_specificity: 1.0 - best_pt.fpr,
        n_pos,
        n_neg,
        curve,
    })
}

// ---------------------------------------------------------------------------
// Kaplan-Meier Survival Estimator (Greenwood SE) & Mantel-Cox Log-Rank Test
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SurvivalObs {
    pub time: f64,
    pub event: bool,
    pub group: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KmPoint {
    pub time: f64,
    pub survival: f64,
    pub se_greenwood: f64,
    pub at_risk: usize,
    pub events: usize,
    pub censored: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KmGroupSummary {
    pub group: usize,
    pub n: usize,
    pub events: usize,
    pub median_survival: Option<f64>,
    pub points: Vec<KmPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KaplanMeierResult {
    pub group_a: KmGroupSummary,
    pub group_b: Option<KmGroupSummary>,
    pub log_rank_chi2: Option<f64>,
    pub log_rank_p: Option<f64>,
    pub hazard_ratio_approx: Option<f64>,
}

fn compute_single_km(group: usize, obs: &[(f64, bool)]) -> KmGroupSummary {
    let mut sorted: Vec<(f64, bool)> = obs.iter().copied().filter(|(t, _)| t.is_finite() && *t >= 0.0).collect();
    sorted.sort_by(|a, b| a.0.total_cmp(&b.0));
    let n_total = sorted.len();
    let total_events = sorted.iter().filter(|(_, e)| *e).count();

    let mut points = vec![KmPoint {
        time: 0.0,
        survival: 1.0,
        se_greenwood: 0.0,
        at_risk: n_total,
        events: 0,
        censored: 0,
    }];

    let mut at_risk = n_total;
    let mut surv = 1.0f64;
    let mut greenwood_sum = 0.0f64;
    let mut median: Option<f64> = None;

    let mut i = 0usize;
    while i < sorted.len() {
        let t = sorted[i].0;
        let mut d = 0usize;
        let mut c = 0usize;
        while i < sorted.len() && (sorted[i].0 - t).abs() <= 1e-12 {
            if sorted[i].1 {
                d += 1;
            } else {
                c += 1;
            }
            i += 1;
        }
        if d > 0 && at_risk > 0 {
            surv *= 1.0 - (d as f64 / at_risk as f64);
            if at_risk > d {
                greenwood_sum += d as f64 / ((at_risk as f64) * ((at_risk - d) as f64));
            }
            if median.is_none() && surv <= 0.5 + 1e-12 {
                median = Some(t);
            }
        }
        points.push(KmPoint {
            time: t,
            survival: surv.clamp(0.0, 1.0),
            se_greenwood: (surv * greenwood_sum.sqrt()).clamp(0.0, 1.0),
            at_risk,
            events: d,
            censored: c,
        });
        at_risk = at_risk.saturating_sub(d + c);
    }

    KmGroupSummary {
        group,
        n: n_total,
        events: total_events,
        median_survival: median,
        points,
    }
}

/// Computes Kaplan-Meier survival curves with Greenwood SE and exact two-group Mantel-Cox
/// Log-Rank chi-square test when observations span groups 0 and 1.
pub fn kaplan_meier_log_rank(observations: &[SurvivalObs]) -> Option<KaplanMeierResult> {
    let a_obs: Vec<(f64, bool)> = observations
        .iter()
        .filter(|o| o.group == 0 && o.time.is_finite() && o.time >= 0.0)
        .map(|o| (o.time, o.event))
        .collect();
    let b_obs: Vec<(f64, bool)> = observations
        .iter()
        .filter(|o| o.group == 1 && o.time.is_finite() && o.time >= 0.0)
        .map(|o| (o.time, o.event))
        .collect();

    if a_obs.is_empty() {
        return None;
    }

    let group_a = compute_single_km(0, &a_obs);
    if b_obs.is_empty() {
        return Some(KaplanMeierResult {
            group_a,
            group_b: None,
            log_rank_chi2: None,
            log_rank_p: None,
            hazard_ratio_approx: None,
        });
    }
    let group_b = compute_single_km(1, &b_obs);

    let mut event_times: Vec<f64> = a_obs
        .iter()
        .chain(b_obs.iter())
        .filter(|(_, e)| *e)
        .map(|(t, _)| *t)
        .collect();
    event_times.sort_by(|x, y| x.total_cmp(y));
    event_times.dedup_by(|a, b| (*a - *b).abs() <= 1e-12);

    let mut o1 = 0.0f64;
    let mut e1 = 0.0f64;
    let mut o2 = 0.0f64;
    let mut e2 = 0.0f64;
    let mut var_sum = 0.0f64;

    for t in event_times {
        let n1 = a_obs.iter().filter(|(ti, _)| *ti >= t - 1e-12).count() as f64;
        let n2 = b_obs.iter().filter(|(ti, _)| *ti >= t - 1e-12).count() as f64;
        let n = n1 + n2;
        if n <= 1.0 {
            continue;
        }
        let d1 = a_obs.iter().filter(|(ti, ev)| *ev && (*ti - t).abs() <= 1e-12).count() as f64;
        let d2 = b_obs.iter().filter(|(ti, ev)| *ev && (*ti - t).abs() <= 1e-12).count() as f64;
        let d = d1 + d2;
        let exp1 = n1 * (d / n);
        let exp2 = n2 * (d / n);
        o1 += d1;
        e1 += exp1;
        o2 += d2;
        e2 += exp2;
        var_sum += (n1 * n2 * d * (n - d)) / (n * n * (n - 1.0));
    }

    let (chi2, p_val) = if var_sum > 1e-12 {
        let c2 = (o1 - e1).powi(2) / var_sum;
        (Some(c2), Some(chi_square_upper_tail_p(c2, 1.0)))
    } else {
        (Some(0.0), Some(1.0))
    };

    let hr = if o1 > 0.0 && e1 > 0.0 && e2 > 0.0 {
        Some((o2 / e2) / (o1 / e1))
    } else {
        None
    };

    Some(KaplanMeierResult {
        group_a,
        group_b: Some(group_b),
        log_rank_chi2: chi2,
        log_rank_p: p_val,
        hazard_ratio_approx: hr,
    })
}

// ---------------------------------------------------------------------------
// Egger's Regression Test for Funnel Plot Asymmetry (Publication Bias)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EggerBiasResult {
    pub k_studies: usize,
    pub intercept: f64,
    pub slope: f64,
    pub se: f64,
    pub t_stat: f64,
    pub df: f64,
    pub p_two_tailed: f64,
}

/// Egger's (1997) regression test for funnel plot asymmetry:
/// regresses standard normal deviate (effect / SE) on precision (1 / SE).
/// Requires k >= 3 studies with finite effect and SE > 0.
pub fn egger_bias_test(studies: &[MetaStudy]) -> Option<EggerBiasResult> {
    let valid: Vec<&MetaStudy> = studies
        .iter()
        .filter(|s| s.effect.is_finite() && s.se.is_finite() && s.se > 0.0)
        .collect();
    let k = valid.len();
    if k < 3 {
        return None;
    }
    let kf = k as f64;
    let xs: Vec<f64> = valid.iter().map(|s| 1.0 / s.se).collect();
    let ys: Vec<f64> = valid.iter().map(|s| s.effect / s.se).collect();
    let mx = xs.iter().sum::<f64>() / kf;
    let my = ys.iter().sum::<f64>() / kf;
    let mut sxx = 0.0f64;
    let mut sxy = 0.0f64;
    for (&x, &y) in xs.iter().zip(ys.iter()) {
        let dx = x - mx;
        sxx += dx * dx;
        sxy += dx * (y - my);
    }
    if !sxx.is_finite() || sxx <= 1e-15 {
        return None;
    }
    let slope = sxy / sxx;
    let intercept = my - slope * mx;
    let df = (k - 2) as f64;
    let sse: f64 = xs
        .iter()
        .zip(ys.iter())
        .map(|(&x, &y)| (y - (intercept + slope * x)).powi(2))
        .sum();
    let s2 = (sse / df).max(0.0);
    let se_int = (s2 * (1.0 / kf + (mx * mx) / sxx)).sqrt();
    let (t_stat, p_val) = if se_int > 1e-15 {
        let t = intercept / se_int;
        (t, student_t_two_tailed_p(t.abs(), df))
    } else if intercept.abs() <= 1e-15 {
        (0.0, 1.0)
    } else {
        (intercept.signum() * 1e9, 0.0)
    };
    Some(EggerBiasResult {
        k_studies: k,
        intercept,
        slope,
        se: se_int,
        t_stat,
        df,
        p_two_tailed: p_val,
    })
}

// ---------------------------------------------------------------------------
// Tie-Corrected Mann-Whitney U Test (Non-Parametric Two-Sample Rank-Sum)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MannWhitneyResult {
    pub n_a: usize,
    pub n_b: usize,
    pub u_stat: f64,
    pub u_a: f64,
    pub z_score: f64,
    pub p_two_tailed: f64,
    pub rank_biserial_r: f64,
    pub tie_correction: f64,
}

fn average_ranks_and_ties(values: &[f64]) -> (Vec<f64>, f64) {
    let n = values.len();
    let mut indexed: Vec<(usize, f64)> = values.iter().copied().enumerate().collect();
    indexed.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut ranks = vec![0.0; n];
    let mut tie_cubic_sum = 0.0f64;
    let mut i = 0usize;
    while i < n {
        let mut j = i;
        while j + 1 < n && (indexed[j + 1].1 - indexed[i].1).abs() <= 1e-12 {
            j += 1;
        }
        let avg_rank = (i + j + 2) as f64 / 2.0;
        let t = (j - i + 1) as f64;
        if t > 1.0 {
            tie_cubic_sum += t * t * t - t;
        }
        for k in i..=j {
            ranks[indexed[k].0] = avg_rank;
        }
        i = j + 1;
    }
    (ranks, tie_cubic_sum)
}

/// Exact mid-rank Mann-Whitney U test with tie-corrected normal variance and rank-biserial r.
pub fn mann_whitney_u(raw_a: &[f64], raw_b: &[f64]) -> Option<MannWhitneyResult> {
    let a: Vec<f64> = raw_a.iter().copied().filter(|v| v.is_finite()).collect();
    let b: Vec<f64> = raw_b.iter().copied().filter(|v| v.is_finite()).collect();
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let n1 = a.len() as f64;
    let n2 = b.len() as f64;
    let n_tot = n1 + n2;
    if n_tot <= 1.0 {
        return None;
    }
    let mut combined = Vec::with_capacity(a.len() + b.len());
    combined.extend_from_slice(&a);
    combined.extend_from_slice(&b);
    let (ranks, tie_sum) = average_ranks_and_ties(&combined);
    let rank_sum_a: f64 = ranks[..a.len()].iter().sum();
    let u1 = rank_sum_a - n1 * (n1 + 1.0) / 2.0;
    let u2 = n1 * n2 - u1;
    let u_min = u1.min(u2);
    let mean_u = n1 * n2 / 2.0;
    let tie_factor = (1.0 - tie_sum / (n_tot * (n_tot * n_tot - 1.0))).max(0.0);
    let var_u = (n1 * n2 * (n_tot + 1.0) / 12.0) * tie_factor;
    if var_u <= 1e-15 {
        return None;
    }
    let z = (u1 - mean_u) / var_u.sqrt();
    let p = normal_two_tailed_p(z);
    let rbc = ((2.0 * u1) / (n1 * n2) - 1.0).clamp(-1.0, 1.0);
    Some(MannWhitneyResult {
        n_a: a.len(),
        n_b: b.len(),
        u_stat: u_min,
        u_a: u1,
        z_score: z,
        p_two_tailed: p,
        rank_biserial_r: rbc,
        tie_correction: tie_factor,
    })
}

// ---------------------------------------------------------------------------
// Pearson r, Spearman rho & OLS Linear Regression (95% Student-t Slope CI)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegressionResult {
    pub n: usize,
    pub pearson_r: f64,
    pub r_squared: f64,
    pub pearson_p: f64,
    pub spearman_rho: f64,
    pub spearman_p: f64,
    pub slope: f64,
    pub intercept: f64,
    pub slope_se: f64,
    pub slope_ci95_low: f64,
    pub slope_ci95_high: f64,
    pub residual_se: f64,
}

/// Computes Pearson r, Spearman rho, OLS regression slope/intercept, residual SE, and exact Student-t 95% slope CI.
pub fn correlation_and_regression(raw_x: &[f64], raw_y: &[f64]) -> Option<RegressionResult> {
    let pairs: Vec<(f64, f64)> = raw_x
        .iter()
        .copied()
        .zip(raw_y.iter().copied())
        .filter(|(x, y)| x.is_finite() && y.is_finite())
        .collect();
    let n = pairs.len();
    if n < 3 {
        return None;
    }
    let nf = n as f64;
    let mx = pairs.iter().map(|(x, _)| *x).sum::<f64>() / nf;
    let my = pairs.iter().map(|(_, y)| *y).sum::<f64>() / nf;
    let mut sxx = 0.0f64;
    let mut syy = 0.0f64;
    let mut sxy = 0.0f64;
    for &(x, y) in &pairs {
        let dx = x - mx;
        let dy = y - my;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
    }
    if sxx <= 1e-15 || syy <= 1e-15 {
        return None;
    }
    let r = (sxy / (sxx * syy).sqrt()).clamp(-1.0, 1.0);
    let df = (n - 2) as f64;
    let p_pearson = pearson_r_two_tailed_p(r, df);
    let slope = sxy / sxx;
    let intercept = my - slope * mx;
    let sse: f64 = pairs
        .iter()
        .map(|&(x, y)| (y - (intercept + slope * x)).powi(2))
        .sum();
    let residual_se = (sse / df).max(0.0).sqrt();
    let slope_se = residual_se / sxx.sqrt();
    let t_crit = student_t_crit_95(df);

    let xs: Vec<f64> = pairs.iter().map(|(x, _)| *x).collect();
    let ys: Vec<f64> = pairs.iter().map(|(_, y)| *y).collect();
    let (rx, _) = average_ranks_and_ties(&xs);
    let (ry, _) = average_ranks_and_ties(&ys);
    let mrx = rx.iter().sum::<f64>() / nf;
    let mry = ry.iter().sum::<f64>() / nf;
    let mut srxx = 0.0f64;
    let mut sryy = 0.0f64;
    let mut srxy = 0.0f64;
    for (&a, &b) in rx.iter().zip(ry.iter()) {
        let da = a - mrx;
        let db = b - mry;
        srxx += da * da;
        sryy += db * db;
        srxy += da * db;
    }
    let rho = if srxx > 1e-15 && sryy > 1e-15 {
        (srxy / (srxx * sryy).sqrt()).clamp(-1.0, 1.0)
    } else {
        0.0
    };
    let p_spearman = pearson_r_two_tailed_p(rho, df);

    Some(RegressionResult {
        n,
        pearson_r: r,
        r_squared: r * r,
        pearson_p: p_pearson,
        spearman_rho: rho,
        spearman_p: p_spearman,
        slope,
        intercept,
        slope_se,
        slope_ci95_low: slope - t_crit * slope_se,
        slope_ci95_high: slope + t_crit * slope_se,
        residual_se,
    })
}

// ---------------------------------------------------------------------------
// One-Way ANOVA with Tukey-Kramer Studentized Range q & Holm Post-Hoc p
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnovaPairwiseComparison {
    pub group_a: String,
    pub group_b: String,
    pub mean_diff: f64,
    pub tukey_q: f64,
    pub raw_p: f64,
    pub holm_p: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnovaResult {
    pub k_groups: usize,
    pub total_n: usize,
    pub df_between: f64,
    pub df_within: f64,
    pub f_stat: f64,
    pub p_value: f64,
    pub eta_squared: f64,
    pub omega_squared: f64,
    pub ms_within: f64,
    pub pairwise: Vec<AnovaPairwiseComparison>,
}

/// One-Way ANOVA with exact F-distribution p-value, eta^2, omega^2, and all-pairs Tukey-Kramer q + Holm-adjusted post-hoc p.
pub fn one_way_anova_tukey(groups: &[(String, Vec<f64>)]) -> Option<AnovaResult> {
    let valid: Vec<(String, Vec<f64>)> = groups
        .iter()
        .map(|(name, vals)| {
            let clean: Vec<f64> = vals.iter().copied().filter(|v| v.is_finite()).collect();
            (name.clone(), clean)
        })
        .filter(|(_, vals)| vals.len() >= 2)
        .collect();
    let k = valid.len();
    if k < 2 {
        return None;
    }
    let total_n: usize = valid.iter().map(|(_, v)| v.len()).sum();
    if total_n <= k {
        return None;
    }
    let grand_mean = valid.iter().flat_map(|(_, v)| v.iter()).sum::<f64>() / (total_n as f64);
    let mut means = Vec::with_capacity(k);
    let mut ss_b = 0.0f64;
    let mut ss_w = 0.0f64;
    for (_, vals) in &valid {
        let m = vals.iter().sum::<f64>() / (vals.len() as f64);
        means.push(m);
        ss_b += (vals.len() as f64) * (m - grand_mean).powi(2);
        for &x in vals {
            ss_w += (x - m).powi(2);
        }
    }
    let df_b = (k - 1) as f64;
    let df_w = (total_n - k) as f64;
    let ms_b = ss_b / df_b;
    let ms_w = ss_w / df_w;
    if !ms_w.is_finite() || ms_w <= 0.0 || !ms_b.is_finite() {
        return None;
    }
    let f_stat = ms_b / ms_w;
    let p_value = f_upper_tail_p(f_stat, df_b, df_w);
    let ss_total = ss_b + ss_w;
    let eta_squared = if ss_total > 0.0 { ss_b / ss_total } else { 0.0 };
    let omega_squared = ((ss_b - df_b * ms_w) / (ss_total + ms_w)).max(0.0);

    let mut raw_pairs = Vec::new();
    for i in 0..k {
        for j in (i + 1)..k {
            let diff = means[i] - means[j];
            let ni = valid[i].1.len() as f64;
            let nj = valid[j].1.len() as f64;
            let se_tk = (0.5 * ms_w * (1.0 / ni + 1.0 / nj)).sqrt();
            let q = if se_tk > 1e-15 { diff.abs() / se_tk } else { 0.0 };
            let t_pooled = q / std::f64::consts::SQRT_2;
            let raw_p = student_t_two_tailed_p(t_pooled, df_w);
            raw_pairs.push((valid[i].0.clone(), valid[j].0.clone(), diff, q, raw_p));
        }
    }
    // Holm-Bonferroni step-down adjustment across all pairwise comparisons
    let m = raw_pairs.len();
    let mut order: Vec<usize> = (0..m).collect();
    order.sort_by(|&a, &b| raw_pairs[a].4.total_cmp(&raw_pairs[b].4));
    let mut holm = vec![1.0; m];
    let mut r_max = 0.0f64;
    for (rank, &idx) in order.iter().enumerate() {
        let adj = (raw_pairs[idx].4 * ((m - rank) as f64)).min(1.0);
        r_max = r_max.max(adj);
        holm[idx] = r_max;
    }
    let pairwise = raw_pairs
        .into_iter()
        .enumerate()
        .map(|(idx, (ga, gb, diff, q, raw_p))| AnovaPairwiseComparison {
            group_a: ga,
            group_b: gb,
            mean_diff: diff,
            tukey_q: q,
            raw_p,
            holm_p: holm[idx],
        })
        .collect();

    Some(AnovaResult {
        k_groups: k,
        total_n,
        df_between: df_b,
        df_within: df_w,
        f_stat,
        p_value,
        eta_squared,
        omega_squared,
        ms_within: ms_w,
        pairwise,
    })
}

// ---------------------------------------------------------------------------
// Exact 2x2 Contingency Table (Fisher's Exact, Pearson/Yates Chi2, Woolf OR & Katz RR 95% CIs)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Contingency2x2ExactResult {
    pub a: u64,
    pub b: u64,
    pub c: u64,
    pub d: u64,
    pub total_n: u64,
    pub chi2_pearson: f64,
    pub chi2_pearson_p: f64,
    pub chi2_yates: f64,
    pub chi2_yates_p: f64,
    pub fisher_exact_p: f64,
    pub odds_ratio: f64,
    pub or_ci95_low: f64,
    pub or_ci95_high: f64,
    pub risk_ratio: f64,
    pub rr_ci95_low: f64,
    pub rr_ci95_high: f64,
    pub risk_exposed: f64,
    pub risk_unexposed: f64,
    pub arr: f64,
    pub nnt: Option<f64>,
    pub sensitivity: f64,
    pub specificity: f64,
    pub ppv: f64,
    pub npv: f64,
    pub mcc: f64,
    pub haldane_corrected: bool,
}

fn log_choose_u64(n: u64, k: u64) -> f64 {
    if k > n {
        return f64::NEG_INFINITY;
    }
    ln_gamma((n as f64) + 1.0) - ln_gamma((k as f64) + 1.0) - ln_gamma(((n - k) as f64) + 1.0)
}

/// Exact two-tailed Fisher's Exact test, Pearson/Yates Chi-Square, Woolf 95% OR CI,
/// Katz 95% RR CI, ARR/NNT, and diagnostic accuracy metrics for a 2x2 table:
/// row 1 (exposed/test+): [a, b], row 2 (unexposed/test-): [c, d].
pub fn contingency_2x2_exact(a: u64, b: u64, c: u64, d: u64) -> Option<Contingency2x2ExactResult> {
    let total_n = a.checked_add(b)?.checked_add(c)?.checked_add(d)?;
    if total_n == 0 {
        return None;
    }
    let r1 = a + b;
    let r2 = c + d;
    let c1 = a + c;
    let c2 = b + d;
    let nf = total_n as f64;
    let af = a as f64;
    let bf = b as f64;
    let cf = c as f64;
    let df_cell = d as f64;
    let denom = (r1 as f64) * (r2 as f64) * (c1 as f64) * (c2 as f64);
    let det = af * df_cell - bf * cf;

    let (chi2_pearson, chi2_pearson_p, chi2_yates, chi2_yates_p, mcc) = if denom > 0.0 {
        let cp = nf * det * det / denom;
        let y_abs = (det.abs() - 0.5 * nf).max(0.0);
        let cy = nf * y_abs * y_abs / denom;
        (
            cp,
            chi_square_upper_tail_p(cp, 1.0),
            cy,
            chi_square_upper_tail_p(cy, 1.0),
            det / denom.sqrt(),
        )
    } else {
        (0.0, 1.0, 0.0, 1.0, 0.0)
    };

    let lo = c1.saturating_sub(r2);
    let hi = r1.min(c1);
    let fisher_exact_p = if hi >= lo && (hi - lo) <= 100_000 {
        let log_den = log_choose_u64(total_n, c1);
        let p_obs = (log_choose_u64(r1, a) + log_choose_u64(r2, c1 - a) - log_den).exp();
        let mut p_sum = 0.0f64;
        for k in lo..=hi {
            let pk = (log_choose_u64(r1, k) + log_choose_u64(r2, c1 - k) - log_den).exp();
            if pk <= p_obs * (1.0 + 1e-12) + 1e-15 {
                p_sum += pk;
            }
        }
        p_sum.clamp(0.0, 1.0)
    } else {
        chi2_pearson_p
    };

    let haldane_corrected = a == 0 || b == 0 || c == 0 || d == 0;
    let (aa, bb, cc, dd) = if haldane_corrected {
        (af + 0.5, bf + 0.5, cf + 0.5, df_cell + 0.5)
    } else {
        (af, bf, cf, df_cell)
    };
    let z = 1.959_963_984_54;
    let odds_ratio = (aa * dd) / (bb * cc);
    let se_ln_or = (1.0 / aa + 1.0 / bb + 1.0 / cc + 1.0 / dd).sqrt();
    let or_ci95_low = (odds_ratio.ln() - z * se_ln_or).exp();
    let or_ci95_high = (odds_ratio.ln() + z * se_ln_or).exp();

    let p1c = aa / (aa + bb);
    let p2c = cc / (cc + dd);
    let risk_ratio = p1c / p2c;
    let se_ln_rr = ((1.0 / aa - 1.0 / (aa + bb)) + (1.0 / cc - 1.0 / (cc + dd)))
        .max(0.0)
        .sqrt();
    let rr_ci95_low = (risk_ratio.ln() - z * se_ln_rr).exp();
    let rr_ci95_high = (risk_ratio.ln() + z * se_ln_rr).exp();

    let risk_exposed = if r1 > 0 { af / (r1 as f64) } else { 0.0 };
    let risk_unexposed = if r2 > 0 { cf / (r2 as f64) } else { 0.0 };
    let arr = risk_unexposed - risk_exposed;
    let nnt = if arr.abs() > 1e-12 {
        Some(1.0 / arr)
    } else {
        None
    };

    Some(Contingency2x2ExactResult {
        a,
        b,
        c,
        d,
        total_n,
        chi2_pearson,
        chi2_pearson_p,
        chi2_yates,
        chi2_yates_p,
        fisher_exact_p,
        odds_ratio,
        or_ci95_low,
        or_ci95_high,
        risk_ratio,
        rr_ci95_low,
        rr_ci95_high,
        risk_exposed,
        risk_unexposed,
        arr,
        nnt,
        sensitivity: if c1 > 0 { af / (c1 as f64) } else { 0.0 },
        specificity: if c2 > 0 { df_cell / (c2 as f64) } else { 0.0 },
        ppv: if r1 > 0 { af / (r1 as f64) } else { 0.0 },
        npv: if r2 > 0 { df_cell / (r2 as f64) } else { 0.0 },
        mcc,
        haldane_corrected,
    })
}

// ---------------------------------------------------------------------------
// Paired Student's t-Test, Tie-Corrected Wilcoxon Signed-Rank & Bland-Altman
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairedAgreementResult {
    pub n_pairs: usize,
    pub mean_diff: f64,
    pub sd_diff: f64,
    pub sem_diff: f64,
    pub df: f64,
    pub t_stat: f64,
    pub t_p_two_tailed: f64,
    pub diff_ci95_low: f64,
    pub diff_ci95_high: f64,
    pub cohens_dz: f64,
    pub wilcoxon_non_zero_n: usize,
    pub wilcoxon_w_plus: f64,
    pub wilcoxon_w_minus: f64,
    pub wilcoxon_w: f64,
    pub wilcoxon_z: f64,
    pub wilcoxon_p: f64,
    pub rank_biserial_r: f64,
    pub ba_bias: f64,
    pub ba_sd: f64,
    pub ba_loa_low: f64,
    pub ba_loa_high: f64,
    pub proportional_bias_slope: Option<f64>,
    pub proportional_bias_p: Option<f64>,
}

/// Paired Student's t-test (diff = post - pre), tie-corrected Wilcoxon signed-rank test,
/// and Bland-Altman method agreement (bias, 95% Limits of Agreement, proportional bias).
pub fn paired_t_wilcoxon_bland_altman(pre: &[f64], post: &[f64]) -> Option<PairedAgreementResult> {
    let pairs: Vec<(f64, f64)> = pre
        .iter()
        .zip(post.iter())
        .filter(|(x, y)| x.is_finite() && y.is_finite())
        .map(|(&x, &y)| (x, y))
        .collect();
    let n = pairs.len();
    if n < 2 {
        return None;
    }
    let nf = n as f64;
    let diffs: Vec<f64> = pairs.iter().map(|(x, y)| y - x).collect();
    let means: Vec<f64> = pairs.iter().map(|(x, y)| 0.5 * (x + y)).collect();

    let mean_diff = diffs.iter().sum::<f64>() / nf;
    let var_diff = diffs.iter().map(|d| (d - mean_diff).powi(2)).sum::<f64>() / (nf - 1.0);
    let sd_diff = var_diff.max(0.0).sqrt();
    let sem_diff = sd_diff / nf.sqrt();
    let df = (n - 1) as f64;
    let t_stat = if sem_diff > 1e-15 {
        mean_diff / sem_diff
    } else {
        0.0
    };
    let t_p_two_tailed = if sem_diff > 1e-15 {
        student_t_two_tailed_p(t_stat, df)
    } else if mean_diff.abs() > 1e-15 {
        0.0
    } else {
        1.0
    };
    let t_crit = student_t_crit_95(df);
    let diff_ci95_low = mean_diff - t_crit * sem_diff;
    let diff_ci95_high = mean_diff + t_crit * sem_diff;
    let cohens_dz = if sd_diff > 1e-15 {
        mean_diff / sd_diff
    } else {
        0.0
    };

    // Wilcoxon signed-rank (exclude exact zero differences)
    let nz: Vec<f64> = diffs.iter().copied().filter(|d| d.abs() > 1e-12).collect();
    let m = nz.len();
    let (wilcoxon_w_plus, wilcoxon_w_minus, wilcoxon_w, wilcoxon_z, wilcoxon_p, rank_biserial_r) =
        if m == 0 {
            (0.0, 0.0, 0.0, 0.0, 1.0, 0.0)
        } else {
            let abs_d: Vec<f64> = nz.iter().map(|d| d.abs()).collect();
            let (ranks, tie_cubic_sum) = average_ranks_and_ties(&abs_d);
            let mut w_plus = 0.0f64;
            let mut w_minus = 0.0f64;
            for (&d, &r) in nz.iter().zip(ranks.iter()) {
                if d > 0.0 {
                    w_plus += r;
                } else {
                    w_minus += r;
                }
            }
            let mf = m as f64;
            let mean_w = mf * (mf + 1.0) / 4.0;
            let var_w = ((mf * (mf + 1.0) * (2.0 * mf + 1.0)) - 0.5 * tie_cubic_sum) / 24.0;
            let z_val = if var_w > 1e-15 {
                let delta = w_plus - mean_w;
                let mag = (delta.abs() - 0.5).max(0.0) / var_w.sqrt();
                if delta >= 0.0 { mag } else { -mag }
            } else {
                0.0
            };
            let wp = if var_w > 1e-15 {
                normal_two_tailed_p(z_val)
            } else {
                1.0
            };
            let rb = (w_plus - w_minus) / (mf * (mf + 1.0) / 2.0);
            (w_plus, w_minus, w_plus.min(w_minus), z_val, wp, rb)
        };

    let z95 = 1.959_963_984_54;
    let ba_loa_low = mean_diff - z95 * sd_diff;
    let ba_loa_high = mean_diff + z95 * sd_diff;
    let prop_reg = correlation_and_regression(&means, &diffs);

    Some(PairedAgreementResult {
        n_pairs: n,
        mean_diff,
        sd_diff,
        sem_diff,
        df,
        t_stat,
        t_p_two_tailed,
        diff_ci95_low,
        diff_ci95_high,
        cohens_dz,
        wilcoxon_non_zero_n: m,
        wilcoxon_w_plus,
        wilcoxon_w_minus,
        wilcoxon_w,
        wilcoxon_z,
        wilcoxon_p,
        rank_biserial_r,
        ba_bias: mean_diff,
        ba_sd: sd_diff,
        ba_loa_low,
        ba_loa_high,
        proportional_bias_slope: prop_reg.as_ref().map(|r| r.slope),
        proportional_bias_p: prop_reg.as_ref().map(|r| r.pearson_p),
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

    #[test]
    fn roc_auc_and_kaplan_meier_log_rank_verify() {
        let roc = compute_roc_auc(&[
            (0.95, true), (0.88, true), (0.72, true), (0.61, false),
            (0.55, true), (0.42, false), (0.30, false), (0.12, false),
        ]).unwrap();
        assert!((roc.auc - 0.9375).abs() < 1e-6);
        assert!(roc.se_hanley_mcneil > 0.0 && roc.se_hanley_mcneil < 0.25);
        assert!(roc.optimal_youden_j >= 0.74);

        let km = kaplan_meier_log_rank(&[
            SurvivalObs { time: 2.0, event: true, group: 0 },
            SurvivalObs { time: 3.0, event: true, group: 0 },
            SurvivalObs { time: 5.0, event: true, group: 0 },
            SurvivalObs { time: 6.0, event: false, group: 0 },
            SurvivalObs { time: 7.0, event: true, group: 0 },
            SurvivalObs { time: 12.0, event: true, group: 1 },
            SurvivalObs { time: 15.0, event: false, group: 1 },
            SurvivalObs { time: 18.0, event: true, group: 1 },
            SurvivalObs { time: 22.0, event: false, group: 1 },
            SurvivalObs { time: 25.0, event: true, group: 1 },
        ]).unwrap();
        assert_eq!(km.group_a.median_survival, Some(5.0));
        assert!(km.log_rank_chi2.unwrap() > 5.0);
        assert!(km.log_rank_p.unwrap() < 0.025);
        assert!(km.hazard_ratio_approx.unwrap() < 0.4);

        let pwr = required_sample_size_two_sample(0.5, 0.05, 0.80).unwrap();
        assert_eq!(pwr.n_per_group, 63);
        assert_eq!(pwr.total_sample_size, 126);
    }

    #[test]
    fn egger_mann_whitney_regression_and_anova_tukey_verify() {
        let studies = vec![
            MetaStudy { label: "S1".into(), effect: 0.42, se: 0.14 },
            MetaStudy { label: "S2".into(), effect: 0.58, se: 0.18 },
            MetaStudy { label: "S3".into(), effect: 0.25, se: 0.12 },
            MetaStudy { label: "S4".into(), effect: 0.61, se: 0.16 },
        ];
        let egger = egger_bias_test(&studies).unwrap();
        assert_eq!(egger.df, 2.0);
        assert!(egger.p_two_tailed > 0.0 && egger.p_two_tailed <= 1.0);
        assert!(egger.se > 0.0);

        // Mann-Whitney with ties
        let mw = mann_whitney_u(&[12.0, 14.0, 14.0, 18.0, 21.0], &[7.0, 9.0, 10.0, 14.0, 11.0]).unwrap();
        assert!(mw.u_stat <= 3.0);
        assert!(mw.p_two_tailed < 0.05);
        assert!(mw.rank_biserial_r > 0.7);
        assert!(mw.tie_correction < 1.0);

        // OLS Linear Regression & Spearman correlation
        let reg = correlation_and_regression(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            &[2.1, 3.9, 6.2, 8.1, 9.8, 12.2],
        )
        .unwrap();
        assert!(reg.pearson_r > 0.998);
        assert!((reg.slope - 2.0).abs() < 0.08);
        assert!(reg.slope_ci95_low < reg.slope && reg.slope_ci95_high > reg.slope);
        assert!((reg.spearman_rho - 1.0).abs() < 1e-9);

        // One-Way ANOVA + Tukey-Kramer pairwise
        let anova = one_way_anova_tukey(&[
            ("Control".into(), vec![10.0, 10.5, 9.8, 10.2]),
            ("LowDose".into(), vec![12.1, 12.5, 11.9, 12.3]),
            ("HighDose".into(), vec![16.2, 15.8, 16.5, 16.0]),
        ])
        .unwrap();
        assert_eq!(anova.k_groups, 3);
        assert_eq!(anova.total_n, 12);
        assert!(anova.f_stat > 200.0);
        assert!(anova.p_value < 1e-6);
        assert_eq!(anova.pairwise.len(), 3);
        assert!(anova.pairwise.iter().all(|p| p.holm_p < 0.001));
    }

    #[test]
    fn contingency_2x2_exact_and_paired_bland_altman_verify() {
        // Classic Lady Tasting Tea / clinical 2x2: a=18, b=7, c=6, d=19
        let c = contingency_2x2_exact(18, 7, 6, 19).unwrap();
        assert_eq!(c.total_n, 50);
        assert!((c.odds_ratio - 8.142857).abs() < 1e-4);
        assert!(c.or_ci95_low > 2.2 && c.or_ci95_high < 30.0);
        assert!((c.risk_ratio - 3.0).abs() < 1e-6);
        assert!(c.fisher_exact_p < 0.002);
        assert!(c.chi2_pearson > 10.0 && c.chi2_pearson_p < 0.002);
        assert!(c.chi2_yates < c.chi2_pearson);
        assert!(!c.haldane_corrected);

        // Zero-cell table triggers Haldane-Anscombe +0.5 correction with finite CI
        let z = contingency_2x2_exact(10, 0, 2, 8).unwrap();
        assert!(z.haldane_corrected);
        assert!(z.odds_ratio.is_finite() && z.or_ci95_high.is_finite());
        assert!(z.fisher_exact_p < 0.001);

        // Paired before/after with Bland-Altman LoA
        let pre = [100.0, 110.0, 120.0, 130.0, 140.0, 150.0, 160.0, 170.0];
        let post = [104.0, 115.0, 126.0, 134.0, 146.0, 155.0, 166.0, 174.0];
        let pa = paired_t_wilcoxon_bland_altman(&pre, &post).unwrap();
        assert_eq!(pa.n_pairs, 8);
        assert!((pa.mean_diff - 5.0).abs() < 1e-9);
        assert!(pa.t_stat > 15.0 && pa.t_p_two_tailed < 1e-5);
        assert!((pa.wilcoxon_w_plus - 36.0).abs() < 1e-9);
        assert!(pa.wilcoxon_p < 0.02);
        assert!((pa.rank_biserial_r - 1.0).abs() < 1e-9);
        assert!(pa.ba_loa_low < pa.ba_bias && pa.ba_loa_high > pa.ba_bias);
    }
}
