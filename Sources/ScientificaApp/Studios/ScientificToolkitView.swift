// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import AppKit
import ScientificaCore
import SwiftUI

/// Progressive-disclosure Scientific Toolkit:
/// Quiet, uncluttered discipline tabs giving instant offline access to Chemistry & Periodic Table,
/// Physics & CODATA 2022 Units, Genomics & Alignment, Advanced Biostatistics & Clinical 2×2,
/// ML/Information Theory & GPU VRAM, and Research Integrity (GRIM, EQUATOR Checklists, CRediT, CITATION.cff).
struct ScientificToolkitView: View {
    @Bindable var state: AppState

    // Chemistry state
    @State private var formulaInput: String = "CuSO4·5H2O"
    @State private var elementFilter: String = ""
    @State private var hhPKa: Double = 7.21
    @State private var hhBase: Double = 0.12
    @State private var hhAcid: Double = 0.08
    @State private var rpmInput: Double = 12000
    @State private var rotorRadiusCm: Double = 8.5

    // Physics & Units state
    @State private var unitQuery: String = "532 nm to eV"
    @State private var constantFilter: String = ""
    @State private var lorentzBeta: Double = 0.85
    @State private var wienTempK: Double = 5778

    // Genomics state
    @State private var dnaInput: String = "ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG"
    @State private var proteinInput: String = "MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSG"
    @State private var alignA: String = "GATTACA"
    @State private var alignB: String = "GCATGCU"
    @State private var ctTreatedTarget: Double = 20.1
    @State private var ctTreatedRef: Double = 18.0
    @State private var ctCtrlTarget: Double = 22.3
    @State private var ctCtrlRef: Double = 18.1

    // Advanced Biostats & Clinical 2x2 state
    @State private var anovaText: String = "10.2, 11.1, 10.8, 11.4\n14.5, 15.2, 14.9, 15.8\n18.9, 19.4, 20.1, 19.0"
    @State private var tpCount: Int = 42
    @State private var fpCount: Int = 8
    @State private var fnCount: Int = 6
    @State private var tnCount: Int = 94
    @State private var bayesPrev: Double = 0.05
    @State private var bayesSens: Double = 0.92
    @State private var bayesSpec: Double = 0.94

    // ML & Info Theory state
    @State private var pDistText: String = "0.5, 0.3, 0.2"
    @State private var qDistText: String = "0.33, 0.33, 0.34"
    @State private var modelBillions: Double = 14.0
    @State private var bytesPerWeight: Double = 2.0
    @State private var contextLen: Int = 8192
    @State private var trainTokensB: Double = 100.0

    // Research Integrity state
    @State private var grimMean: Double = 3.45
    @State private var grimN: Int = 18
    @State private var selectedChecklistCode: String = "CONSORT-2010"
    @State private var checkedItems: Set<String> = []
    @State private var cffTitle: String = "Scientifica"
    @State private var cffVersion: String = "2.0.0"
    @State private var cffRepo: String = "https://github.com/alikatgh/scientifica"

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Scientific Toolkit")
                        .font(.headline)
                    Text("\(OmniCommandCatalog.totalIndexedCapabilitiesCount)+ verified offline capabilities · Press ⌘K anywhere for instant search")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button {
                    state.showCommandPalette = true
                } label: {
                    Label("Omni Search (⌘K)", systemImage: "command")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(ScientificaTheme.surface)

            Divider()

            Picker("Discipline", selection: $state.selectedToolkitTab) {
                Text("Chemistry").tag("chemistry")
                Text("Physics & Units").tag("physics")
                Text("Genomics").tag("genomics")
                Text("Epidemiology & ANOVA").tag("epidemiology")
                Text("ML & Compute").tag("ml")
                Text("Integrity & GRIM").tag("integrity")
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    switch state.selectedToolkitTab {
                    case "physics": physicsPane
                    case "genomics": genomicsPane
                    case "epidemiology": epidemiologyPane
                    case "ml": mlPane
                    case "integrity": integrityPane
                    default: chemistryPane
                    }
                }
                .padding(18)
            }
        }
    }

    // MARK: - Chemistry & Periodic Table

    private var chemistryPane: some View {
        VStack(alignment: .leading, spacing: 14) {
            card("Molecular Formula & Molar Mass Parser (Supports Parentheses & Hydrates)") {
                HStack(spacing: 10) {
                    TextField("Formula (e.g. Ca(OH)2, C6H12O6, CuSO4·5H2O)", text: $formulaInput)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 13, design: .monospaced))
                    if let res = ChemistryEngine.analyzeFormula(formulaInput) {
                        Text(String(format: "%.4f g/mol", res.molarMassGPerMol))
                            .font(.system(size: 14, weight: .semibold, design: .monospaced))
                            .foregroundStyle(ScientificaTheme.accent)
                    }
                }
                if let res = ChemistryEngine.analyzeFormula(formulaInput) {
                    Text(res.massPercentByElement.map { "\($0.symbol)\($0.count): \(String(format: "%.2f%%", $0.percent))" }.joined(separator: "   ·   "))
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                }
            }

            HStack(alignment: .top, spacing: 14) {
                card("Henderson-Hasselbalch Buffer pH") {
                    HStack {
                        Text("pKa").font(.caption); TextField("", value: $hhPKa, format: .number).textFieldStyle(.roundedBorder).frame(width: 70)
                        Text("[A⁻]").font(.caption); TextField("", value: $hhBase, format: .number).textFieldStyle(.roundedBorder).frame(width: 70)
                        Text("[HA]").font(.caption); TextField("", value: $hhAcid, format: .number).textFieldStyle(.roundedBorder).frame(width: 70)
                    }
                    if let ph = ChemistryEngine.hendersonHasselbalchPH(pKa: hhPKa, baseConcentration: hhBase, acidConcentration: hhAcid) {
                        Text(String(format: "Calculated pH = %.3f", ph))
                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                            .foregroundStyle(ScientificaTheme.accent)
                    }
                }
                card("Centrifuge RPM → RCF (× g)") {
                    HStack {
                        Text("RPM").font(.caption); TextField("", value: $rpmInput, format: .number).textFieldStyle(.roundedBorder).frame(width: 90)
                        Text("Radius (cm)").font(.caption); TextField("", value: $rotorRadiusCm, format: .number).textFieldStyle(.roundedBorder).frame(width: 70)
                    }
                    Text(String(format: "RCF = %.1f × g", ChemistryEngine.rpmToRCF(rpm: rpmInput, radiusCm: rotorRadiusCm)))
                        .font(.system(size: 13, weight: .semibold, design: .monospaced))
                        .foregroundStyle(ScientificaTheme.accent)
                }
            }

            card("IUPAC Periodic Table (All 118 Elements) & Classic Lab Buffers") {
                TextField("Filter elements by symbol, name, atomic # or category…", text: $elementFilter)
                    .textFieldStyle(.roundedBorder)
                let matches = ChemistryEngine.elements.filter { el in
                    elementFilter.isEmpty
                        || el.symbol.localizedCaseInsensitiveContains(elementFilter)
                        || el.name.localizedCaseInsensitiveContains(elementFilter)
                        || "\(el.atomicNumber)" == elementFilter
                        || el.category.localizedCaseInsensitiveContains(elementFilter)
                }.prefix(24)

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 155), spacing: 8)], spacing: 8) {
                    ForEach(Array(matches)) { el in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text("\(el.atomicNumber) \(el.symbol)")
                                    .font(.system(size: 13, weight: .bold, design: .monospaced))
                                    .foregroundStyle(ScientificaTheme.accent)
                                Spacer()
                                Text(String(format: "%.3f", el.atomicMass))
                                    .font(.caption2.monospaced())
                            }
                            Text(el.name).font(.caption.weight(.medium))
                            Text(el.category).font(.caption2).foregroundStyle(.secondary)
                        }
                        .padding(8)
                        .background(ScientificaTheme.secondarySurface)
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                    }
                }
            }
        }
    }

    // MARK: - Physics & CODATA 2022 Units

    private var physicsPane: some View {
        VStack(alignment: .leading, spacing: 14) {
            card("Dimensional Unit & Photon Dispersion Converter (112 Units across 14 Dimensions)") {
                TextField("e.g. 532 nm to eV · 37 C to K · 100 kJ/mol to eV · 1 atm to Torr", text: $unitQuery)
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 13, design: .monospaced))
                if let conv = PhysicsAndUnitsEngine.evaluateInlineConversion(unitQuery) {
                    Text(conv.formatted)
                        .font(.system(size: 14, weight: .semibold, design: .monospaced))
                        .foregroundStyle(ScientificaTheme.accent)
                } else {
                    Text("Use format: <value> <unit> to <unit> (also supports photon nm ↔ eV).")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            HStack(spacing: 14) {
                card("Relativity Lorentz Factor γ") {
                    HStack {
                        Text("v/c = \(String(format: "%.2f", lorentzBeta))").font(.caption.monospaced())
                        Slider(value: $lorentzBeta, in: 0.0...0.99, step: 0.01)
                    }
                    if let g = PhysicsAndUnitsEngine.lorentzFactor(betaFractionOfC: lorentzBeta) {
                        Text(String(format: "γ = %.4f (time dilation factor)", g))
                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                            .foregroundStyle(ScientificaTheme.accent)
                    }
                }
                card("Blackbody Wien Peak λ_max") {
                    HStack {
                        Text("T (K)").font(.caption)
                        TextField("", value: $wienTempK, format: .number).textFieldStyle(.roundedBorder).frame(width: 90)
                    }
                    if let nm = PhysicsAndUnitsEngine.wienPeakWavelengthNm(temperatureK: wienTempK) {
                        Text(String(format: "λ_max = %.2f nm (%.3f eV)", nm, PhysicsAndUnitsEngine.photonEnergyEV(wavelengthNm: nm)))
                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                            .foregroundStyle(ScientificaTheme.accent)
                    }
                }
            }

            card("CODATA 2022 Fundamental Physical Constants (\(PhysicsAndUnitsEngine.codata2022Constants.count))") {
                TextField("Filter constants (e.g. Planck, Boltzmann, Solar, hbar)…", text: $constantFilter)
                    .textFieldStyle(.roundedBorder)
                let list = PhysicsAndUnitsEngine.codata2022Constants.filter {
                    constantFilter.isEmpty || $0.name.localizedCaseInsensitiveContains(constantFilter) || $0.symbol.localizedCaseInsensitiveContains(constantFilter) || $0.domain.localizedCaseInsensitiveContains(constantFilter)
                }
                ForEach(list) { c in
                    HStack {
                        Text(c.symbol).font(.system(size: 12, weight: .bold, design: .monospaced)).frame(width: 82, alignment: .leading).foregroundStyle(ScientificaTheme.accent)
                        Text(c.name).font(.caption).lineLimit(1)
                        Spacer()
                        Text(String(format: "%.9g %@", c.value, c.unit))
                            .font(.system(size: 11.5, design: .monospaced))
                            .textSelection(.enabled)
                    }
                    .padding(.vertical, 3)
                }
            }
        }
    }

    // MARK: - Genomics & Sequence Analysis

    private var genomicsPane: some View {
        VStack(alignment: .leading, spacing: 14) {
            card("DNA / RNA Sequence Analyzer (GC%, Tm, Reverse Complement & Translation)") {
                TextEditor(text: $dnaInput)
                    .font(.system(size: 12, design: .monospaced))
                    .frame(height: 54)
                    .padding(5)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                if let res = BioinformaticsEngine.analyzeDNA(dnaInput) {
                    Text(String(format: "Length: %d bp · GC: %.1f%% · Salt Tm: %.1f °C · MW: %.1f Da", res.length, res.gcPercent, res.saltAdjustedTmC, res.molecularWeightDa))
                        .font(.caption.weight(.semibold).monospaced())
                        .foregroundStyle(ScientificaTheme.accent)
                    Text("RevComp: \(res.reverseComplement)").font(.caption.monospaced()).textSelection(.enabled)
                    Text("Frame 1: \(res.translationFrame1)").font(.caption.monospaced()).textSelection(.enabled)
                }
            }

            card("Protein Analytics (MW, Isoelectric Point pI, ε₂₈₀, GRAVY)") {
                TextEditor(text: $proteinInput)
                    .font(.system(size: 12, design: .monospaced))
                    .frame(height: 50)
                    .padding(5)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                if let p = BioinformaticsEngine.analyzeProtein(proteinInput) {
                    Text(String(format: "%d aa · MW: %.2f kDa · pI: %.2f · ε₂₈₀(red): %.0f M⁻¹cm⁻¹ · GRAVY: %.3f · Charge(pH 7.4): %+.2f", p.length, p.molecularWeightDa / 1000.0, p.isoelectricPoint, p.extinctionCoeffReduced, p.gravyHydropathy, p.netChargeAtPH74))
                        .font(.caption.weight(.semibold).monospaced())
                        .foregroundStyle(ScientificaTheme.accent)
                }
            }

            HStack(alignment: .top, spacing: 14) {
                card("Needleman-Wunsch Pairwise Alignment") {
                    TextField("Sequence A", text: $alignA).textFieldStyle(.roundedBorder).font(.caption.monospaced())
                    TextField("Sequence B", text: $alignB).textFieldStyle(.roundedBorder).font(.caption.monospaced())
                    if let aln = BioinformaticsEngine.needlemanWunsch(seqA: alignA, seqB: alignB) {
                        Text(String(format: "Score: %d · Identity: %.1f%%", aln.score, aln.identityPercent))
                            .font(.caption.weight(.semibold)).foregroundStyle(ScientificaTheme.accent)
                        Text("\(aln.alignedA)\n\(aln.alignedB)").font(.system(size: 11.5, design: .monospaced)).textSelection(.enabled)
                    }
                }
                card("qPCR ΔΔCt Relative Fold Change") {
                    HStack {
                        Text("Treated Target/Ref").font(.caption2)
                        TextField("", value: $ctTreatedTarget, format: .number).textFieldStyle(.roundedBorder).frame(width: 55)
                        TextField("", value: $ctTreatedRef, format: .number).textFieldStyle(.roundedBorder).frame(width: 55)
                    }
                    HStack {
                        Text("Control Target/Ref").font(.caption2)
                        TextField("", value: $ctCtrlTarget, format: .number).textFieldStyle(.roundedBorder).frame(width: 55)
                        TextField("", value: $ctCtrlRef, format: .number).textFieldStyle(.roundedBorder).frame(width: 55)
                    }
                    let res = BioinformaticsEngine.qpcrFoldChange(targetCtTreated: ctTreatedTarget, referenceCtTreated: ctTreatedRef, targetCtControl: ctCtrlTarget, referenceCtControl: ctCtrlRef)
                    Text(String(format: "ΔΔCt = %+.2f · Fold Change (2^-ΔΔCt) = %.3f×", res.deltaDeltaCt, res.foldChange))
                        .font(.caption.weight(.semibold).monospaced()).foregroundStyle(ScientificaTheme.accent)
                }
            }
        }
    }

    // MARK: - Advanced Biostatistics & Clinical 2x2

    private var epidemiologyPane: some View {
        let anovaGroups = anovaText.split(whereSeparator: \.isNewline).map { StatsWorkbench.parseNumbers(String($0)) }
        return VStack(alignment: .leading, spacing: 14) {
            card("One-Way ANOVA (One Group per Line)") {
                TextEditor(text: $anovaText)
                    .font(.system(size: 12, design: .monospaced))
                    .frame(height: 76)
                    .padding(5)
                    .background(ScientificaTheme.secondarySurface)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                if let res = AdvancedBiostatisticsEngine.oneWayANOVA(anovaGroups) {
                    Text(String(format: "F(%.0f, %.0f) = %.4f · p = %.5g · η² = %.3f · ω² = %.3f", res.dfBetween, res.dfWithin, res.fStatistic, res.pValue, res.etaSquared, res.omegaSquared))
                        .font(.caption.weight(.semibold).monospaced())
                        .foregroundStyle(ScientificaTheme.accent)
                }
            }

            card("Clinical Epidemiology, Diagnostic Accuracy & Fisher's Exact Test (2×2)") {
                HStack(spacing: 12) {
                    Text("TP"); TextField("", value: $tpCount, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                    Text("FP"); TextField("", value: $fpCount, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                    Text("FN"); TextField("", value: $fnCount, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                    Text("TN"); TextField("", value: $tnCount, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                }
                .font(.caption)
                if let d = AdvancedBiostatisticsEngine.analyze2x2(tp: tpCount, fp: fpCount, fn: fnCount, tn: tnCount) {
                    Text(String(format: "Sens: %.1f%% · Spec: %.1f%% · PPV: %.1f%% · NPV: %.1f%% · F1: %.3f · MCC: %.3f", d.sensitivity * 100, d.specificity * 100, d.ppv * 100, d.npv * 100, d.f1Score, d.mcc))
                        .font(.caption.weight(.semibold).monospaced())
                        .foregroundStyle(ScientificaTheme.accent)
                    Text(String(format: "OR: %.2f [%.2f, %.2f] · Fisher's Exact p = %.5g · χ² = %.2f · Youden J = %.3f", d.oddsRatio, d.oddsRatioCI95.low, d.oddsRatioCI95.high, d.fisherExactTwoTailedP, d.chiSquareStatistic, d.youdenJ))
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                }
            }

            card("Bayes Diagnostic Post-Test Probability") {
                HStack(spacing: 12) {
                    Text("Prevalence"); TextField("", value: $bayesPrev, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                    Text("Sensitivity"); TextField("", value: $bayesSens, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                    Text("Specificity"); TextField("", value: $bayesSpec, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                }.font(.caption)
                if let pPos = AdvancedBiostatisticsEngine.bayesPostTestProbability(prevalence: bayesPrev, sensitivity: bayesSens, specificity: bayesSpec, testPositive: true),
                   let pNeg = AdvancedBiostatisticsEngine.bayesPostTestProbability(prevalence: bayesPrev, sensitivity: bayesSens, specificity: bayesSpec, testPositive: false) {
                    Text(String(format: "P(Disease | +Test) = %.2f%%   ·   P(Disease | −Test) = %.2f%%", pPos * 100, pNeg * 100))
                        .font(.caption.weight(.semibold).monospaced()).foregroundStyle(ScientificaTheme.accent)
                }
            }
        }
    }

    // MARK: - ML, Information Theory & GPU Compute

    private var mlPane: some View {
        let pVals = StatsWorkbench.parseNumbers(pDistText)
        let qVals = StatsWorkbench.parseNumbers(qDistText)
        return VStack(alignment: .leading, spacing: 14) {
            card("Information Theory: Entropy, KL Divergence, JS Divergence & Perplexity") {
                HStack(spacing: 10) {
                    TextField("P distribution", text: $pDistText).textFieldStyle(.roundedBorder).font(.caption.monospaced())
                    TextField("Q distribution", text: $qDistText).textFieldStyle(.roundedBorder).font(.caption.monospaced())
                }
                if let res = MLAndInfoTheoryEngine.analyzeDistributions(p: pVals, q: qVals) {
                    Text(String(format: "H(P) = %.4f bits (PPL %.2f) · KL(P∥Q) = %.4f bits · JS(P,Q) = %.4f bits", res.entropyPBits, res.perplexityP, res.klDivergenceBits, res.jsDivergenceBits))
                        .font(.caption.weight(.semibold).monospaced()).foregroundStyle(ScientificaTheme.accent)
                }
            }

            card("Transformer VRAM, KV-Cache & Chinchilla Compute FLOPs Estimator") {
                HStack(spacing: 12) {
                    Text("Params (B)"); TextField("", value: $modelBillions, format: .number).textFieldStyle(.roundedBorder).frame(width: 65)
                    Text("Bytes/wt"); Picker("", selection: $bytesPerWeight) {
                        Text("FP32 (4B)").tag(4.0)
                        Text("BF16 (2B)").tag(2.0)
                        Text("INT8 (1B)").tag(1.0)
                        Text("Q4 (0.55B)").tag(0.55)
                    }.labelsHidden().frame(width: 110)
                    Text("Ctx"); TextField("", value: $contextLen, format: .number).textFieldStyle(.roundedBorder).frame(width: 75)
                    Text("Tokens (B)"); TextField("", value: $trainTokensB, format: .number).textFieldStyle(.roundedBorder).frame(width: 70)
                }.font(.caption)

                if let mem = MLAndInfoTheoryEngine.estimateTransformerVRAM(parametersBillions: modelBillions, bytesPerWeight: bytesPerWeight, contextLength: contextLen) {
                    Text(String(format: "Weights: %.1f GB · KV Cache: %.2f GB · Inference: %.1f GB · LoRA/QLoRA: %.1f GB · Full AdamW: %.1f GB", mem.weightsGB, mem.kvCacheGB, mem.totalInferenceGB, mem.loraTrainingGB, mem.fullAdamWTrainingGB))
                        .font(.caption.weight(.semibold).monospaced()).foregroundStyle(ScientificaTheme.accent)
                }
                if let comp = MLAndInfoTheoryEngine.estimateTrainingCompute(parametersBillions: modelBillions, tokensBillions: trainTokensB) {
                    Text(String(format: "6ND = %.3e FLOPs · H100 hrs (40%% MFU): %.1f h · A100 hrs: %.1f h · L4 hrs: %.1f h", comp.totalFLOPs, comp.h100HoursAt40PctMFU, comp.a100HoursAt40PctMFU, comp.l4HoursAt35PctMFU))
                        .font(.caption.monospaced()).foregroundStyle(.secondary)
                }
            }
        }
    }

    // MARK: - Research Integrity, GRIM, EQUATOR Checklists & CITATION.cff

    private var integrityPane: some View {
        let issues = ResearchIntegrityEngine.validateLibraryForBibTeX(state.activePublications)
        let activeChecklist = ResearchIntegrityEngine.reportingChecklists.first(where: { $0.code == selectedChecklistCode }) ?? ResearchIntegrityEngine.reportingChecklists[0]

        return VStack(alignment: .leading, spacing: 14) {
            card("GRIM Test — Peer-Review Mean Granularity Forensics") {
                HStack(spacing: 12) {
                    Text("Reported Mean"); TextField("", value: $grimMean, format: .number).textFieldStyle(.roundedBorder).frame(width: 80)
                    Text("Sample Size (n)"); TextField("", value: $grimN, format: .number).textFieldStyle(.roundedBorder).frame(width: 70)
                }.font(.caption)
                if let g = ResearchIntegrityEngine.grimTest(reportedMean: grimMean, sampleSize: grimN) {
                    Text(g.explanation)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(g.isPossible ? .green : .red)
                }
            }

            card("EQUATOR / Preclinical / AI Reporting Guidelines (\(ResearchIntegrityEngine.reportingChecklists.count) Checklists)") {
                Picker("Guideline", selection: $selectedChecklistCode) {
                    ForEach(ResearchIntegrityEngine.reportingChecklists) { chk in
                        Text(chk.name).tag(chk.code)
                    }
                }
                .labelsHidden()
                ForEach(activeChecklist.items, id: \.self) { item in
                    let key = "\(activeChecklist.code):\(item)"
                    Toggle(item, isOn: Binding(
                        get: { checkedItems.contains(key) },
                        set: { if $0 { checkedItems.insert(key) } else { checkedItems.remove(key) } }
                    ))
                    .font(.caption)
                }
            }

            HStack(alignment: .top, spacing: 14) {
                card("CITATION.cff v1.2.0 Generator") {
                    TextField("Software / Artifact Title", text: $cffTitle).textFieldStyle(.roundedBorder)
                    HStack {
                        TextField("Version", text: $cffVersion).textFieldStyle(.roundedBorder).frame(width: 90)
                        TextField("Repository URL", text: $cffRepo).textFieldStyle(.roundedBorder)
                    }
                    Button("Copy CITATION.cff") {
                        let nameParts = state.activeReviewerName.split(separator: " ")
                        let given = nameParts.first.map(String.init) ?? "Researcher"
                        let family = nameParts.dropFirst().joined(separator: " ").isEmpty ? given : nameParts.dropFirst().joined(separator: " ")
                        let cff = ResearchIntegrityEngine.generateCitationCFF(
                            title: cffTitle,
                            version: cffVersion,
                            authors: [(given: given, family: family, orcid: state.activeReviewerORCID)],
                            repositoryURL: cffRepo
                        )
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(cff, forType: .string)
                        state.statusBanner = "Copied CITATION.cff v1.2.0 to clipboard."
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }

                card("Active Library BibTeX & Retraction Audit") {
                    if issues.isEmpty {
                        Label("All \(state.activePublications.count) active records pass BibTeX & retraction checks.", systemImage: "checkmark.circle.fill")
                            .font(.caption)
                            .foregroundStyle(.green)
                    } else {
                        ForEach(issues.prefix(8)) { iss in
                            Text("[\(iss.severity)] \(iss.citekey): \(iss.message)")
                                .font(.caption)
                                .foregroundStyle(iss.severity == "Critical" ? .red : .orange)
                        }
                    }
                }
            }
        }
    }

    private func card<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            content()
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ScientificaTheme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ScientificaTheme.separator, lineWidth: 0.7))
    }
}
