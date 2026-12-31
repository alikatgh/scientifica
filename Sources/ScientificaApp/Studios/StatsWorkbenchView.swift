// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import ScientificaCore
import SwiftUI

struct StatsWorkbenchView: View {
    @Bindable var state: AppState
    @State private var activeTab: StatsTab = .twoSample

    // Two-Sample state
    @State private var groupAInput: String = "12.4, 13.1, 11.8, 14.0, 12.9, 13.5, 12.2"
    @State private var groupBInput: String = "10.2, 9.8, 11.1, 10.5, 9.9, 10.8, 10.1"

    // Meta-Analysis state
    @State private var metaStudies: [MetaStudyInput] = [
        MetaStudyInput(studyLabel: "Chen et al. (2022)", effectSize: 0.42, standardError: 0.14, sampleSize: 120),
        MetaStudyInput(studyLabel: "Patel et al. (2023)", effectSize: 0.58, standardError: 0.18, sampleSize: 84),
        MetaStudyInput(studyLabel: "Lindqvist et al. (2024)", effectSize: 0.25, standardError: 0.12, sampleSize: 196),
        MetaStudyInput(studyLabel: "Okonkwo et al. (2025)", effectSize: 0.61, standardError: 0.16, sampleSize: 110)
    ]
    @State private var newStudyLabel: String = ""
    @State private var newStudyEffect: String = ""
    @State private var newStudySE: String = ""

    // Multiple testing state
    @State private var fdrInput: String = "Endpoint 1, 0.004\nEndpoint 2, 0.018\nEndpoint 3, 0.041\nEndpoint 4, 0.120\nEndpoint 5, 0.430"

    // ROC-AUC state
    @State private var rocInput: String = "0.96, 1\n0.91, 1\n0.84, 1\n0.77, 1\n0.68, 0\n0.62, 1\n0.51, 0\n0.44, 0\n0.33, 0\n0.19, 0"

    // Kaplan-Meier Survival state
    @State private var kmArmAInput: String = "2, 1\n3, 1\n5, 1\n6, 0\n7, 1\n9, 1\n11, 0"
    @State private var kmArmBInput: String = "10, 1\n14, 0\n17, 1\n20, 0\n23, 1\n26, 0\n30, 0"

    // Regression & ANOVA state
    @State private var regInput: String = "1.0, 2.2\n2.0, 3.9\n3.0, 6.1\n4.0, 8.2\n5.0, 9.8\n6.0, 12.3\n7.0, 14.1"
    @State private var anovaInput: String = "Control: 10.1, 9.8, 10.4, 10.0, 9.9\nLow Dose: 12.3, 12.7, 11.9, 12.4, 12.1\nHigh Dose: 16.0, 15.6, 16.5, 16.2, 15.9"

    // Paired / Bland-Altman & 2x2 Contingency state
    @State private var pairedPreInput: String = "100, 110, 120, 130, 140, 150, 160, 170"
    @State private var pairedPostInput: String = "104, 115, 126, 134, 146, 155, 166, 174"
    @State private var cellA: Int = 18
    @State private var cellB: Int = 7
    @State private var cellC: Int = 6
    @State private var cellD: Int = 19

    // Power state
    @State private var powerEffectD: Double = 0.5
    @State private var powerAlpha: Double = 0.05
    @State private var targetPower: Double = 0.80

    // Bench state
    @State private var stockConc: Double = 10.0
    @State private var targetConc: Double = 0.5
    @State private var targetVol: Double = 50.0
    @State private var molarityM: Double = 0.1
    @State private var volumeLiters: Double = 0.25
    @State private var molecularWeight: Double = 58.44

    enum StatsTab: String, CaseIterable, Identifiable {
        case twoSample = "Two-Sample"
        case paired = "Paired / B–A"
        case contingency = "2×2 Fisher"
        case metaAnalysis = "Meta-Analysis"
        case regression = "Regression"
        case anova = "ANOVA"
        case fdr = "FDR"
        case roc = "ROC-AUC"
        case survival = "Survival (KM)"
        case power = "Power & n"
        case bench = "Bench"
        var id: String { rawValue }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Biostatistics & Meta-Analysis Workbench")
                        .font(.headline)
                    Text("100% offline verified Swift numerics for reading checks, peer review & systematic synthesis")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(ScientificaTheme.surface)

            Divider()

            Picker("Module", selection: $activeTab) {
                ForEach(StatsTab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    switch activeTab {
                    case .twoSample: twoSamplePane
                    case .paired: pairedPane
                    case .contingency: contingencyPane
                    case .metaAnalysis: metaAnalysisPane
                    case .regression: regressionPane
                    case .anova: anovaPane
                    case .fdr: fdrPane
                    case .roc: rocPane
                    case .survival: survivalPane
                    case .power: powerPane
                    case .bench: benchPane
                    }
                }
                .padding(18)
            }
        }
    }

    // MARK: - 1. Two-Sample Welch t-Test & Effect Sizes

    private var twoSamplePane: some View {
        let aVals = StatsWorkbench.parseNumbers(groupAInput)
        let bVals = StatsWorkbench.parseNumbers(groupBInput)
        let res = StatsWorkbench.welchTTest(groupA: aVals, groupB: bVals)

        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Group A (Treatment / Condition A) — n = \(aVals.count)")
                        .font(.caption.weight(.semibold))
                    TextEditor(text: $groupAInput)
                        .font(.system(size: 12, design: .monospaced))
                        .frame(height: 82)
                        .padding(6)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Group B (Control / Condition B) — n = \(bVals.count)")
                        .font(.caption.weight(.semibold))
                    TextEditor(text: $groupBInput)
                        .font(.system(size: 12, design: .monospaced))
                        .frame(height: 82)
                        .padding(6)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                }
            }

            if let res {
                let mw = AdvancedBiostatisticsEngine.mannWhitneyU(groupA: aVals, groupB: bVals)
                HStack(spacing: 14) {
                    statBox("Welch t", String(format: "%.4f", res.welchT))
                    statBox("df", String(format: "%.2f", res.degreesOfFreedom))
                    statBox("Two-Tailed p", formatP(res.twoTailedPValue), accent: res.twoTailedPValue < 0.05 ? .green : .primary)
                    statBox("Cohen's d", String(format: "%.3f", res.cohensD))
                    statBox("Hedges' g", String(format: "%.3f", res.hedgesG))
                }
                if let mw {
                    HStack(spacing: 14) {
                        statBox("Mann-Whitney U", String(format: "%.1f", mw.uStatistic))
                        statBox("Tie-Corrected Z", String(format: "%+.3f", mw.zScore))
                        statBox("Non-Parametric p", formatP(mw.twoTailedPValue), accent: mw.twoTailedPValue < 0.05 ? .green : .primary)
                        statBox("Rank-Biserial r", String(format: "%+.3f", mw.rankBiserialR))
                    }
                }

                HStack(spacing: 14) {
                    descriptiveCard("Group A Summary", stats: res.groupA)
                    descriptiveCard("Group B Summary", stats: res.groupB)
                }
            } else {
                Text("Enter at least 2 numeric values in each group (comma, space, or newline separated).")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }

    // MARK: - 2. DerSimonian-Laird Random-Effects Meta-Analysis + Forest Plot

    private var metaAnalysisPane: some View {
        let result = StatsWorkbench.randomEffectsMetaAnalysis(metaStudies)

        return VStack(alignment: .leading, spacing: 14) {
            if let result {
                HStack(spacing: 12) {
                    statBox("Random-Effects Pooled", String(format: "%.3f [%.3f, %.3f]", result.randomEffect, result.randomCI95Low, result.randomCI95High), accent: ScientificaTheme.accent)
                    statBox("p-value (z = \(String(format: "%.2f", result.zScore)))", formatP(result.twoTailedPValue))
                    statBox("Heterogeneity I²", String(format: "%.1f%%", result.iSquaredPercent))
                    statBox("τ² / Cochran Q", String(format: "%.4f / %.2f", result.tauSquared, result.cochranQ))
                }

                // Native Forest Plot Canvas
                VStack(alignment: .leading, spacing: 6) {
                    Text("Forest Plot (DerSimonian-Laird Random Effects, 95% CI)")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    ForestPlotCanvasView(result: result)
                        .frame(height: CGFloat(max(180, (result.studies.count + 2) * 34)))
                        .padding(12)
                        .background(ScientificaTheme.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
                }

                // Publication Bias Funnel Plot + Egger's Test
                if let egger = AdvancedBiostatisticsEngine.eggerBiasTest(metaStudies) {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("Publication Bias Funnel Plot & Egger's Regression Test")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            Spacer()
                            Text(String(format: "Egger intercept = %+.3f (SE = %.3f, t = %+.2f, p = %@)", egger.intercept, egger.se, egger.tStat, formatP(egger.twoTailedPValue)))
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(egger.twoTailedPValue < 0.05 ? .orange : .secondary)
                        }
                        FunnelPlotCanvasView(result: result)
                            .frame(height: 200)
                            .padding(12)
                            .background(ScientificaTheme.surface)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
                    }
                }
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("Included Studies")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)

                ForEach(metaStudies) { study in
                    HStack {
                        Text(study.studyLabel)
                            .font(.system(size: 12, weight: .medium))
                            .frame(width: 200, alignment: .leading)
                        Text(String(format: "ES = %.3f  (SE = %.3f)  95%% CI [%.3f, %.3f]", study.effectSize, study.standardError, study.ci95Low, study.ci95High))
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundStyle(.secondary)
                        Spacer()
                        Button {
                            metaStudies.removeAll { $0.id == study.id }
                        } label: {
                            Image(systemName: "trash")
                                .font(.caption)
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 5))
                }

                HStack(spacing: 8) {
                    TextField("Study (e.g. Sato 2026)", text: $newStudyLabel)
                        .textFieldStyle(.roundedBorder)
                    TextField("Effect Size", text: $newStudyEffect)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 110)
                    TextField("Std Error", text: $newStudySE)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 110)
                    Button("Add Study") {
                        guard let es = Double(newStudyEffect), let se = Double(newStudySE), se > 0 else { return }
                        let label = newStudyLabel.trimmingCharacters(in: .whitespacesAndNewlines)
                        metaStudies.append(MetaStudyInput(studyLabel: label.isEmpty ? "Study \(metaStudies.count + 1)" : label, effectSize: es, standardError: se))
                        newStudyLabel = ""
                        newStudyEffect = ""
                        newStudySE = ""
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
            }
        }
    }

    // MARK: - 2b. OLS Regression & Correlation

    private var regressionPane: some View {
        let pairs: [(Double, Double)] = regInput
            .split(whereSeparator: \.isNewline)
            .compactMap { line in
                let parts = line.split(whereSeparator: { $0 == "," || $0 == ";" || $0.isWhitespace }).map(String.init)
                guard parts.count >= 2, let x = Double(parts[0]), let y = Double(parts[1]) else { return nil }
                return (x, y)
            }
        let reg = AdvancedBiostatisticsEngine.correlationAndRegression(x: pairs.map(\.0), y: pairs.map(\.1))

        return HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                Text("Paired Observations (x, y per line)")
                    .font(.caption.weight(.semibold))
                TextEditor(text: $regInput)
                    .font(.system(size: 12, design: .monospaced))
                    .frame(height: 170)
                    .padding(6)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                if let reg {
                    HStack(spacing: 10) {
                        statBox("OLS Fit", String(format: "y = %.3fx %+.3f", reg.slope, reg.intercept), accent: ScientificaTheme.accent)
                        statBox("R² / Res SE", String(format: "%.4f / %.3f", reg.pearsonR2, reg.residualSE))
                    }
                    HStack(spacing: 10) {
                        statBox("Slope 95% CI", String(format: "[%.3f, %.3f]", reg.slopeCI95Low, reg.slopeCI95High))
                        statBox("Pearson r / Spearman ρ", String(format: "%.3f / %.3f (p=%@)", reg.pearsonR, reg.spearmanRho, formatP(reg.pearsonPValue)))
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            if let reg {
                VStack(alignment: .leading, spacing: 6) {
                    Text("OLS Scatter & Fitted Line (n = \(reg.n))")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    RegressionScatterCanvasView(points: pairs, result: reg)
                        .frame(width: 280, height: 260)
                        .padding(10)
                        .background(ScientificaTheme.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
                }
            }
        }
    }

    // MARK: - 2c. One-Way ANOVA & Tukey-Kramer Post-Hoc

    private var anovaPane: some View {
        let groups: [(label: String, values: [Double])] = anovaInput
            .split(whereSeparator: \.isNewline)
            .enumerated()
            .compactMap { idx, line in
                let raw = String(line)
                if let colon = raw.firstIndex(of: ":") {
                    let lbl = raw[..<colon].trimmingCharacters(in: .whitespaces)
                    let nums = StatsWorkbench.parseNumbers(String(raw[raw.index(after: colon)...]))
                    return nums.count >= 2 ? (lbl.isEmpty ? "Group \(idx + 1)" : lbl, nums) : nil
                }
                let nums = StatsWorkbench.parseNumbers(raw)
                return nums.count >= 2 ? ("Group \(idx + 1)", nums) : nil
            }
        let res = AdvancedBiostatisticsEngine.oneWayANOVATukey(groups)

        return VStack(alignment: .leading, spacing: 14) {
            Text("One group per line (`Label: v1, v2, v3, ...`):")
                .font(.caption)
                .foregroundStyle(.secondary)
            TextEditor(text: $anovaInput)
                .font(.system(size: 12, design: .monospaced))
                .frame(height: 100)
                .padding(6)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 6))

            if let res {
                HStack(spacing: 12) {
                    statBox("F(\(Int(res.dfBetween)), \(Int(res.dfWithin)))", String(format: "%.3f", res.fStatistic), accent: ScientificaTheme.accent)
                    statBox("Omnibus p", formatP(res.pValue), accent: res.pValue < 0.05 ? .green : .primary)
                    statBox("η² (Eta²)", String(format: "%.4f", res.etaSquared))
                    statBox("ω² (Omega²)", String(format: "%.4f", res.omegaSquared))
                }
                VStack(spacing: 4) {
                    ForEach(res.pairwise.indices, id: \.self) { i in
                        let pw = res.pairwise[i]
                        HStack {
                            Text("\(pw.groupA) vs \(pw.groupB)").frame(width: 190, alignment: .leading)
                            Text(String(format: "Δ = %+.3f", pw.meanDiff)).frame(width: 90, alignment: .trailing)
                            Text(String(format: "Tukey q = %.2f", pw.tukeyQ)).frame(width: 110, alignment: .trailing)
                            Text("Holm p = \(formatP(pw.holmP))")
                                .foregroundStyle(pw.holmP < 0.05 ? .green : .secondary)
                                .frame(width: 130, alignment: .trailing)
                            Spacer()
                        }
                        .font(.system(size: 12, design: .monospaced))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 5))
                    }
                }
            }
        }
    }

    // MARK: - 3. Multiple-Testing Correction

    private var fdrPane: some View {
        let parsed: [(label: String, p: Double)] = fdrInput
            .split(whereSeparator: \.isNewline)
            .enumerated()
            .compactMap { idx, line in
                let parts = line.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
                if parts.count >= 2, let p = Double(parts[1]) {
                    return (parts[0], p)
                } else if parts.count == 1, let p = Double(parts[0]) {
                    return ("Test \(idx + 1)", p)
                }
                return nil
            }
        let rows = StatsWorkbench.adjustPValues(parsed)

        return VStack(alignment: .leading, spacing: 12) {
            Text("Enter one test per line (`Label, p-value` or raw `p-value`):")
                .font(.caption)
                .foregroundStyle(.secondary)
            TextEditor(text: $fdrInput)
                .font(.system(size: 12, design: .monospaced))
                .frame(height: 100)
                .padding(6)
                .background(ScientificaTheme.secondarySurface)
                .clipShape(RoundedRectangle(cornerRadius: 6))

            if !rows.isEmpty {
                VStack(spacing: 4) {
                    HStack {
                        Text("Hypothesis").frame(width: 170, alignment: .leading)
                        Text("Raw p").frame(width: 90, alignment: .trailing)
                        Text("Bonferroni").frame(width: 100, alignment: .trailing)
                        Text("Holm").frame(width: 100, alignment: .trailing)
                        Text("BH FDR (q)").frame(width: 100, alignment: .trailing)
                        Spacer()
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 8)

                    ForEach(rows) { row in
                        HStack {
                            Text(row.label).frame(width: 170, alignment: .leading)
                            Text(formatP(row.rawP)).frame(width: 90, alignment: .trailing)
                            Text(formatP(row.bonferroniP)).frame(width: 100, alignment: .trailing)
                            Text(formatP(row.holmP)).frame(width: 100, alignment: .trailing)
                            Text(formatP(row.bhFDRQ))
                                .fontWeight(row.bhFDRQ < 0.05 ? .semibold : .regular)
                                .foregroundStyle(row.bhFDRQ < 0.05 ? .green : .primary)
                                .frame(width: 100, alignment: .trailing)
                            Spacer()
                        }
                        .font(.system(size: 12, design: .monospaced))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 5))
                    }
                }
            }
        }
    }

    // MARK: - 3b. ROC-AUC & Optimal Youden Threshold

    private var rocPane: some View {
        let pairs: [(score: Double, isPositive: Bool)] = rocInput
            .split(whereSeparator: \.isNewline)
            .compactMap { line in
                let parts = line.split(whereSeparator: { $0 == "," || $0 == ";" || $0.isWhitespace }).map(String.init)
                guard parts.count >= 2, let s = Double(parts[0]) else { return nil }
                let pos = ["1", "true", "pos", "+"].contains(parts[1].lowercased())
                return (s, pos)
            }
        let roc = AdvancedBiostatisticsEngine.computeROCAUC(scoresAndLabels: pairs)

        return HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                Text("Scores & Binary Labels (score, 1|0 per line)")
                    .font(.caption.weight(.semibold))
                TextEditor(text: $rocInput)
                    .font(.system(size: 12, design: .monospaced))
                    .frame(height: 170)
                    .padding(6)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                if let roc {
                    HStack(spacing: 10) {
                        statBox("ROC-AUC (95% CI)", String(format: "%.3f [%.2f, %.2f]", roc.auc, roc.ci95Low, roc.ci95High), accent: ScientificaTheme.accent)
                        statBox("Hanley-McNeil SE", String(format: "%.4f", roc.seHanleyMcNeil))
                    }
                    HStack(spacing: 10) {
                        statBox("Optimal Threshold (J=\(String(format: "%.2f", roc.optimalYoudenJ)))", String(format: "%.3f", roc.optimalThreshold))
                        statBox("Sens / Spec", String(format: "%.0f%% / %.0f%%", roc.optimalSensitivity * 100, roc.optimalSpecificity * 100))
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            if let roc {
                VStack(alignment: .leading, spacing: 6) {
                    Text("ROC Curve (n+ = \(roc.nPos), n− = \(roc.nNeg))")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    ROCCurveCanvasView(result: roc)
                        .frame(width: 280, height: 260)
                        .padding(10)
                        .background(ScientificaTheme.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
                }
            }
        }
    }

    // MARK: - 3c. Kaplan-Meier Survival & Mantel-Cox Log-Rank

    private var survivalPane: some View {
        func parseArm(_ raw: String, group: Int) -> [AdvancedBiostatisticsEngine.SurvivalObs] {
            raw.split(whereSeparator: \.isNewline).compactMap { line in
                let parts = line.split(whereSeparator: { $0 == "," || $0 == ";" || $0.isWhitespace }).map(String.init)
                guard parts.count >= 2, let t = Double(parts[0]), t >= 0 else { return nil }
                let ev = ["1", "true", "event", "e"].contains(parts[1].lowercased())
                return .init(time: t, event: ev, group: group)
            }
        }
        let km = AdvancedBiostatisticsEngine.kaplanMeierLogRank(parseArm(kmArmAInput, group: 0) + parseArm(kmArmBInput, group: 1))

        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Control / Arm A (time, event 1|0)")
                        .font(.caption.weight(.semibold))
                    TextEditor(text: $kmArmAInput)
                        .font(.system(size: 12, design: .monospaced))
                        .frame(height: 110)
                        .padding(6)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Treatment / Arm B (time, event 1|0)")
                        .font(.caption.weight(.semibold))
                    TextEditor(text: $kmArmBInput)
                        .font(.system(size: 12, design: .monospaced))
                        .frame(height: 110)
                        .padding(6)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                }
            }

            if let km {
                HStack(spacing: 12) {
                    statBox("Arm A Median (n=\(km.groupA.n))", km.groupA.medianSurvival.map { String(format: "%.1f", $0) } ?? "NR")
                    statBox("Arm B Median (n=\(km.groupB?.n ?? 0))", km.groupB?.medianSurvival.map { String(format: "%.1f", $0) } ?? "NR")
                    statBox("Log-Rank χ² / p", km.logRankChi2 != nil && km.logRankP != nil ? String(format: "%.2f · p=%@", km.logRankChi2!, formatP(km.logRankP!)) : "1-arm", accent: ScientificaTheme.accent)
                    statBox("Approx HR (B/A)", km.hazardRatioApprox.map { String(format: "%.3f", $0) } ?? "—")
                }

                VStack(alignment: .leading, spacing: 6) {
                    Text("Kaplan-Meier Step Curve (Blue = Arm A · Green = Arm B · Ticks = Censored)")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    KaplanMeierCanvasView(result: km)
                        .frame(height: 220)
                        .padding(12)
                        .background(ScientificaTheme.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
                }
            }
        }
    }

    // MARK: - 4. Power & Sample Size

    private var powerPane: some View {
        let calc = StatsWorkbench.requiredSampleSizeTwoSample(effectSizeD: powerEffectD, alpha: powerAlpha, power: targetPower)
        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("Expected Effect Size (Cohen's d): \(String(format: "%.2f", powerEffectD))")
                        .font(.caption.weight(.semibold).monospacedDigit())
                    Slider(value: $powerEffectD, in: 0.1...2.0, step: 0.05)
                }
                HStack {
                    Text("Two-Sided α: \(String(format: "%.3f", powerAlpha))")
                        .font(.caption.weight(.semibold).monospacedDigit())
                    Picker("", selection: $powerAlpha) {
                        Text("0.05").tag(0.05)
                        Text("0.01").tag(0.01)
                        Text("0.005").tag(0.005)
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 220)
                }
                HStack {
                    Text("Target Statistical Power (1 − β): \(Int(targetPower * 100))%")
                        .font(.caption.weight(.semibold).monospacedDigit())
                    Picker("", selection: $targetPower) {
                        Text("80%").tag(0.80)
                        Text("90%").tag(0.90)
                        Text("95%").tag(0.95)
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 220)
                }
            }
            .padding(14)
            .background(ScientificaTheme.secondarySurface)
            .clipShape(RoundedRectangle(cornerRadius: 8))

            if let calc {
                HStack(spacing: 14) {
                    statBox("Required n / Group", "\(calc.requiredPerGroup)", accent: ScientificaTheme.accent)
                    statBox("Total Sample Size (2-Arm)", "\(calc.totalSampleSize)", accent: .primary)
                    statBox("Assumptions", "Two-sided normal approx., equal allocation")
                }
            }
        }
    }

    // MARK: - 5. Bench Dilution & Molarity

    private var pairedPane: some View {
        let pre = StatsWorkbench.parseNumbers(pairedPreInput)
        let post = StatsWorkbench.parseNumbers(pairedPostInput)
        let res = AdvancedBiostatisticsEngine.pairedTWilcoxonBlandAltman(pre: pre, post: post)
        let pairs = Array(zip(pre, post))
        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Baseline / Method A").font(.caption.weight(.semibold))
                    TextField("100, 110, 120...", text: $pairedPreInput).textFieldStyle(.roundedBorder)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Post / Method B").font(.caption.weight(.semibold))
                    TextField("104, 115, 126...", text: $pairedPostInput).textFieldStyle(.roundedBorder)
                }
            }
            if let res {
                HStack(spacing: 10) {
                    statBox("Mean Δ (95% CI)", String(format: "%+.3f [%+.2f, %+.2f]", res.meanDiff, res.diffCI95Low, res.diffCI95High), accent: ScientificaTheme.accent)
                    statBox("Paired t (df=\(Int(res.df)))", String(format: "%.3f (p=%@)", res.tStat, formatP(res.tPTwoTailed)))
                    statBox("Wilcoxon Signed-Rank", String(format: "W+=%.0f (p=%@, r=%+.2f)", res.wilcoxonWPlus, formatP(res.wilcoxonP), res.rankBiserialR))
                    statBox("Bland–Altman 95% LoA", String(format: "[%+.2f, %+.2f]", res.baLoaLow, res.baLoaHigh))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Bland–Altman Agreement Plot (Bias ± 1.96 SD)").font(.caption.weight(.semibold))
                    BlandAltmanCanvasView(pairs: pairs, result: res)
                        .frame(height: 220)
                        .background(ScientificaTheme.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
                }
            }
        }
    }

    private var contingencyPane: some View {
        let res = AdvancedBiostatisticsEngine.contingency2x2Exact(a: cellA, b: cellB, c: cellC, d: cellD)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Exposed + Event (a)").font(.caption)
                    TextField("a", value: $cellA, format: .number).textFieldStyle(.roundedBorder).frame(width: 90)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Exposed + No Event (b)").font(.caption)
                    TextField("b", value: $cellB, format: .number).textFieldStyle(.roundedBorder).frame(width: 90)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Unexposed + Event (c)").font(.caption)
                    TextField("c", value: $cellC, format: .number).textFieldStyle(.roundedBorder).frame(width: 90)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Unexposed + No Event (d)").font(.caption)
                    TextField("d", value: $cellD, format: .number).textFieldStyle(.roundedBorder).frame(width: 90)
                }
            }
            if let res {
                HStack(spacing: 10) {
                    statBox("Fisher's Exact (2-tail)", "p = \(formatP(res.fisherExactP))", accent: ScientificaTheme.accent)
                    statBox("Pearson / Yates χ²", String(format: "%.2f / %.2f (p=%@)", res.chi2Pearson, res.chi2Yates, formatP(res.chi2PearsonP)))
                    statBox("Odds Ratio (95% CI)", String(format: "%.2f [%.2f, %.2f]", res.oddsRatio, res.orCI95Low, res.orCI95High))
                    statBox("Risk Ratio (95% CI)", String(format: "%.2f [%.2f, %.2f]", res.riskRatio, res.rrCI95Low, res.rrCI95High))
                }
                HStack(spacing: 10) {
                    statBox("Sensitivity / Specificity", String(format: "%.1f%% / %.1f%%", res.sensitivity * 100, res.specificity * 100))
                    statBox("PPV / NPV", String(format: "%.1f%% / %.1f%%", res.ppv * 100, res.npv * 100))
                    statBox("ARR / NNT", String(format: "%+.3f / %@", res.arr, res.nnt.map { String(format: "%.1f", $0) } ?? "∞"))
                    statBox("Matthews MCC", String(format: "%+.3f", res.mcc))
                }
            }
        }
    }

    private var benchPane: some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                Text("Stock Dilution (C₁V₁ = C₂V₂)")
                    .font(.subheadline.weight(.semibold))
                labeledNumberField("Stock Concentration (C₁)", value: $stockConc)
                labeledNumberField("Target Concentration (C₂)", value: $targetConc)
                labeledNumberField("Final Volume (V₂, mL)", value: $targetVol)
                if let v1 = StatsWorkbench.dilutionStockVolume(stockConc: stockConc, targetConc: targetConc, targetVolume: targetVol) {
                    let diluent = max(0, targetVol - v1)
                    statBox("Pipette Stock (V₁)", String(format: "%.3f mL (+ %.3f mL diluent)", v1, diluent), accent: ScientificaTheme.accent)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(ScientificaTheme.surface)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))

            VStack(alignment: .leading, spacing: 10) {
                Text("Molarity Solution Mass (g = M × V × MW)")
                    .font(.subheadline.weight(.semibold))
                labeledNumberField("Target Molarity (mol/L)", value: $molarityM)
                labeledNumberField("Final Volume (L)", value: $volumeLiters)
                labeledNumberField("Molecular Weight (g/mol)", value: $molecularWeight)
                if let grams = StatsWorkbench.molarityMassGrams(molarityM: molarityM, volumeLiters: volumeLiters, molecularWeightGPerMol: molecularWeight) {
                    statBox("Mass Required", String(format: "%.4f g (%.2f mg)", grams, grams * 1000.0), accent: ScientificaTheme.accent)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(ScientificaTheme.surface)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
        }
    }

    private func labeledNumberField(_ label: String, value: Binding<Double>) -> some View {
        HStack {
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
            Spacer()
            TextField("", value: value, format: .number)
                .textFieldStyle(.roundedBorder)
                .frame(width: 110)
        }
    }

    private func statBox(_ title: String, _ value: String, accent: Color = .primary) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.caption2)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.system(size: 13.5, weight: .semibold).monospacedDigit())
                .foregroundStyle(accent)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 7))
        .overlay(RoundedRectangle(cornerRadius: 7).stroke(ScientificaTheme.separator, lineWidth: 0.6))
    }

    private func descriptiveCard(_ title: String, stats: DescriptiveStats) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(.caption.weight(.semibold))
            Text(String(format: "Mean ± SD: %.3f ± %.3f  (SEM: %.3f)", stats.mean, stats.sd, stats.sem))
                .font(.system(size: 11.5, design: .monospaced))
            Text(String(format: "Median (IQR): %.3f (%.3f)", stats.median, stats.iqr))
                .font(.system(size: 11.5, design: .monospaced))
            Text(String(format: "95%% CI: [%.3f, %.3f]", stats.ci95Low, stats.ci95High))
                .font(.system(size: 11.5, design: .monospaced))
                .foregroundStyle(.secondary)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ScientificaTheme.secondarySurface)
        .clipShape(RoundedRectangle(cornerRadius: 7))
    }

    private func formatP(_ p: Double) -> String {
        if p < 0.0001 { return "< 0.0001" }
        return String(format: "%.4f", p)
    }
}

private struct ForestPlotCanvasView: View {
    let result: MetaAnalysisResult

    var body: some View {
        Canvas { ctx, size in
            let leftLabelW: CGFloat = 175
            let rightStatsW: CGFloat = 145
            let plotX0 = leftLabelW
            let plotW = max(80, size.width - leftLabelW - rightStatsW)
            let rowH: CGFloat = 28
            let topPad: CGFloat = 14

            let allLows = result.studies.map(\.ci95Low) + [result.randomCI95Low, 0.0]
            let allHighs = result.studies.map(\.ci95High) + [result.randomCI95High, 0.0]
            let minVal = (allLows.min() ?? -1.0) - 0.15
            let maxVal = (allHighs.max() ?? 1.0) + 0.15
            let span = max(0.01, maxVal - minVal)

            func xPos(_ v: Double) -> CGFloat {
                plotX0 + CGFloat((v - minVal) / span) * plotW
            }

            // Null-effect vertical dashed line at 0.0
            let zeroX = xPos(0.0)
            var zeroLine = Path()
            zeroLine.move(to: CGPoint(x: zeroX, y: topPad - 4))
            zeroLine.addLine(to: CGPoint(x: zeroX, y: topPad + CGFloat(result.studies.count + 1) * rowH))
            ctx.stroke(zeroLine, with: .color(.secondary.opacity(0.6)), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))

            // Individual studies
            for (idx, study) in result.studies.enumerated() {
                let y = topPad + CGFloat(idx) * rowH + rowH / 2
                let labelText = Text(study.studyLabel).font(.system(size: 11)).foregroundStyle(.primary)
                ctx.draw(labelText, at: CGPoint(x: 4, y: y), anchor: .leading)

                let xLo = xPos(study.ci95Low)
                let xHi = xPos(study.ci95High)
                let xEst = xPos(study.effectSize)

                var whisker = Path()
                whisker.move(to: CGPoint(x: xLo, y: y))
                whisker.addLine(to: CGPoint(x: xHi, y: y))
                ctx.stroke(whisker, with: .color(.primary.opacity(0.75)), lineWidth: 1.5)

                let wt = idx < result.randomWeightsPercent.count ? result.randomWeightsPercent[idx] : 20.0
                let sq = max(6, min(14, CGFloat(sqrt(wt) * 1.9)))
                let rect = CGRect(x: xEst - sq / 2, y: y - sq / 2, width: sq, height: sq)
                ctx.fill(Path(rect), with: .color(ScientificaTheme.accent))

                let statText = Text(String(format: "%.2f [%.2f, %.2f]", study.effectSize, study.ci95Low, study.ci95High))
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundStyle(.secondary)
                ctx.draw(statText, at: CGPoint(x: size.width - 4, y: y), anchor: .trailing)
            }

            // Pooled Random-Effects Diamond
            let py = topPad + CGFloat(result.studies.count) * rowH + rowH / 2 + 4
            let pooledLabel = Text("Pooled (RE)").font(.system(size: 11.5, weight: .semibold)).foregroundStyle(.primary)
            ctx.draw(pooledLabel, at: CGPoint(x: 4, y: py), anchor: .leading)

            let pxLo = xPos(result.randomCI95Low)
            let pxHi = xPos(result.randomCI95High)
            let pxMid = xPos(result.randomEffect)
            var diamond = Path()
            diamond.move(to: CGPoint(x: pxLo, y: py))
            diamond.addLine(to: CGPoint(x: pxMid, y: py - 7))
            diamond.addLine(to: CGPoint(x: pxHi, y: py))
            diamond.addLine(to: CGPoint(x: pxMid, y: py + 7))
            diamond.closeSubpath()
            ctx.fill(diamond, with: .color(ScientificaTheme.accent))

            let pooledStat = Text(String(format: "%.2f [%.2f, %.2f]", result.randomEffect, result.randomCI95Low, result.randomCI95High))
                .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                .foregroundStyle(.primary)
            ctx.draw(pooledStat, at: CGPoint(x: size.width - 4, y: py), anchor: .trailing)
        }
    }
}

private struct ROCCurveCanvasView: View {
    let result: AdvancedBiostatisticsEngine.RocAucResult

    var body: some View {
        Canvas { ctx, size in
            let padL: CGFloat = 28, padB: CGFloat = 22, padT: CGFloat = 10, padR: CGFloat = 10
            let w = max(40, size.width - padL - padR)
            let h = max(40, size.height - padT - padB)
            func pt(_ fpr: Double, _ tpr: Double) -> CGPoint {
                CGPoint(x: padL + CGFloat(fpr) * w, y: padT + CGFloat(1.0 - tpr) * h)
            }
            ctx.stroke(Path(CGRect(x: padL, y: padT, width: w, height: h)), with: .color(.secondary.opacity(0.35)), lineWidth: 1)
            var diag = Path()
            diag.move(to: pt(0, 0)); diag.addLine(to: pt(1, 1))
            ctx.stroke(diag, with: .color(.secondary.opacity(0.5)), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))

            var curve = Path()
            if let first = result.curve.first {
                curve.move(to: pt(first.fpr, first.tpr))
                for p in result.curve.dropFirst() { curve.addLine(to: pt(p.fpr, p.tpr)) }
            }
            ctx.stroke(curve, with: .color(ScientificaTheme.accent), lineWidth: 2.2)

            let opt = pt(1.0 - result.optimalSpecificity, result.optimalSensitivity)
            ctx.fill(Path(ellipseIn: CGRect(x: opt.x - 4.5, y: opt.y - 4.5, width: 9, height: 9)), with: .color(.green))
        }
    }
}

private struct KaplanMeierCanvasView: View {
    let result: AdvancedBiostatisticsEngine.KaplanMeierResult

    var body: some View {
        Canvas { ctx, size in
            let padL: CGFloat = 34, padB: CGFloat = 22, padT: CGFloat = 10, padR: CGFloat = 12
            let w = max(60, size.width - padL - padR)
            let h = max(60, size.height - padT - padB)
            let allT = (result.groupA.points + (result.groupB?.points ?? [])).map(\.time)
            let maxT = max(1.0, allT.max() ?? 1.0)
            func pt(_ t: Double, _ s: Double) -> CGPoint {
                CGPoint(x: padL + CGFloat(t / maxT) * w, y: padT + CGFloat(1.0 - s) * h)
            }
            ctx.stroke(Path(CGRect(x: padL, y: padT, width: w, height: h)), with: .color(.secondary.opacity(0.35)), lineWidth: 1)
            var mid = Path()
            mid.move(to: pt(0, 0.5)); mid.addLine(to: pt(maxT, 0.5))
            ctx.stroke(mid, with: .color(.secondary.opacity(0.35)), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))

            func drawArm(_ pts: [AdvancedBiostatisticsEngine.KmPoint], color: Color) {
                guard let first = pts.first else { return }
                var path = Path()
                path.move(to: pt(first.time, first.survival))
                for i in 1..<pts.count {
                    path.addLine(to: pt(pts[i].time, pts[i - 1].survival))
                    path.addLine(to: pt(pts[i].time, pts[i].survival))
                }
                ctx.stroke(path, with: .color(color), lineWidth: 2.2)
                for p in pts where p.censored > 0 {
                    let c = pt(p.time, p.survival)
                    var tick = Path()
                    tick.move(to: CGPoint(x: c.x, y: c.y - 4)); tick.addLine(to: CGPoint(x: c.x, y: c.y + 4))
                    ctx.stroke(tick, with: .color(color), lineWidth: 1.5)
                }
            }
            drawArm(result.groupA.points, color: .blue)
            if let gb = result.groupB { drawArm(gb.points, color: .green) }
        }
    }
}

private struct FunnelPlotCanvasView: View {
    let result: MetaAnalysisResult

    var body: some View {
        Canvas { ctx, size in
            let padL: CGFloat = 36, padR: CGFloat = 14, padT: CGFloat = 12, padB: CGFloat = 20
            let w = max(60, size.width - padL - padR)
            let h = max(60, size.height - padT - padB)
            let maxSE = max(0.05, (result.studies.map(\.standardError).max() ?? 0.2) * 1.15)
            let minX = min(result.randomEffect - 1.96 * maxSE, result.studies.map(\.effectSize).min() ?? 0) - 0.1
            let maxX = max(result.randomEffect + 1.96 * maxSE, result.studies.map(\.effectSize).max() ?? 0) + 0.1
            let spanX = max(0.01, maxX - minX)

            func pt(_ es: Double, _ se: Double) -> CGPoint {
                CGPoint(x: padL + CGFloat((es - minX) / spanX) * w, y: padT + CGFloat(se / maxSE) * h)
            }
            ctx.stroke(Path(CGRect(x: padL, y: padT, width: w, height: h)), with: .color(.secondary.opacity(0.35)), lineWidth: 1)

            var funnel = Path()
            funnel.move(to: pt(result.randomEffect, 0))
            funnel.addLine(to: pt(result.randomEffect - 1.959964 * maxSE, maxSE))
            funnel.addLine(to: pt(result.randomEffect + 1.959964 * maxSE, maxSE))
            funnel.closeSubpath()
            ctx.fill(funnel, with: .color(ScientificaTheme.accent.opacity(0.08)))
            ctx.stroke(funnel, with: .color(.secondary.opacity(0.45)), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))

            var centerLine = Path()
            centerLine.move(to: pt(result.randomEffect, 0))
            centerLine.addLine(to: pt(result.randomEffect, maxSE))
            ctx.stroke(centerLine, with: .color(ScientificaTheme.accent.opacity(0.75)), lineWidth: 1.2)

            for s in result.studies {
                let c = pt(s.effectSize, s.standardError)
                ctx.fill(Path(ellipseIn: CGRect(x: c.x - 4, y: c.y - 4, width: 8, height: 8)), with: .color(ScientificaTheme.accent))
            }
        }
    }
}

private struct RegressionScatterCanvasView: View {
    let points: [(Double, Double)]
    let result: CorrelationResult

    var body: some View {
        Canvas { ctx, size in
            let padL: CGFloat = 28, padR: CGFloat = 12, padT: CGFloat = 10, padB: CGFloat = 20
            let w = max(40, size.width - padL - padR)
            let h = max(40, size.height - padT - padB)
            let xs = points.map(\.0)
            let ys = points.map(\.1)
            let minX = (xs.min() ?? 0) - 0.5, maxX = (xs.max() ?? 1) + 0.5
            let minY = (ys.min() ?? 0) - 0.5, maxY = (ys.max() ?? 1) + 0.5
            let spanX = max(1e-6, maxX - minX), spanY = max(1e-6, maxY - minY)

            func pt(_ x: Double, _ y: Double) -> CGPoint {
                CGPoint(x: padL + CGFloat((x - minX) / spanX) * w, y: padT + CGFloat(1.0 - (y - minY) / spanY) * h)
            }
            ctx.stroke(Path(CGRect(x: padL, y: padT, width: w, height: h)), with: .color(.secondary.opacity(0.35)), lineWidth: 1)

            var fit = Path()
            fit.move(to: pt(minX, result.intercept + result.slope * minX))
            fit.addLine(to: pt(maxX, result.intercept + result.slope * maxX))
            ctx.stroke(fit, with: .color(ScientificaTheme.accent), lineWidth: 2.0)

            for (x, y) in points {
                let c = pt(x, y)
                ctx.fill(Path(ellipseIn: CGRect(x: c.x - 3.5, y: c.y - 3.5, width: 7, height: 7)), with: .color(.primary))
            }
        }
    }
}

private struct BlandAltmanCanvasView: View {
    let pairs: [(Double, Double)]
    let result: AdvancedBiostatisticsEngine.PairedAgreementResult

    var body: some View {
        Canvas { ctx, size in
            let padL: CGFloat = 34, padR: CGFloat = 14, padT: CGFloat = 14, padB: CGFloat = 20
            let w = max(60, size.width - padL - padR)
            let h = max(60, size.height - padT - padB)
            let means = pairs.map { 0.5 * ($0.0 + $0.1) }
            let diffs = pairs.map { $0.1 - $0.0 }
            let minX = (means.min() ?? 0) - 1, maxX = (means.max() ?? 1) + 1
            let minY = min(result.baLoaLow, diffs.min() ?? 0) - max(0.5, result.baSd * 0.4)
            let maxY = max(result.baLoaHigh, diffs.max() ?? 0) + max(0.5, result.baSd * 0.4)
            let spanX = max(1e-6, maxX - minX), spanY = max(1e-6, maxY - minY)

            func pt(_ x: Double, _ y: Double) -> CGPoint {
                CGPoint(x: padL + CGFloat((x - minX) / spanX) * w, y: padT + CGFloat(1.0 - (y - minY) / spanY) * h)
            }
            ctx.stroke(Path(CGRect(x: padL, y: padT, width: w, height: h)), with: .color(.secondary.opacity(0.35)), lineWidth: 1)

            for (val, col, dash) in [
                (result.baBias, ScientificaTheme.accent, [CGFloat]()),
                (result.baLoaHigh, Color.orange, [4, 3]),
                (result.baLoaLow, Color.orange, [4, 3]),
            ] {
                var ln = Path()
                ln.move(to: pt(minX, val))
                ln.addLine(to: pt(maxX, val))
                ctx.stroke(ln, with: .color(col), style: StrokeStyle(lineWidth: 1.4, dash: dash))
            }
            for i in 0..<pairs.count {
                let c = pt(means[i], diffs[i])
                ctx.fill(Path(ellipseIn: CGRect(x: c.x - 3.5, y: c.y - 3.5, width: 7, height: 7)), with: .color(.primary))
            }
        }
    }
}
