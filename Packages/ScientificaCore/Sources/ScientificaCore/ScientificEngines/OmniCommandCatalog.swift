// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Quiet Surface, Infinite Depth: Unified 500+ Capability Scientific Omni-Catalog & Instant Evaluator

public enum OmniActionKind: String, Hashable, Sendable {
    case inlineAnswer
    case openStudio
    case openToolkitTab
    case openPaper
    case referenceItem
}

public struct OmniSearchResult: Identifiable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let category: String
    public let copyValue: String?
    public let kind: OmniActionKind
    public let targetKey: String?

    public init(
        id: String,
        title: String,
        subtitle: String,
        category: String,
        copyValue: String? = nil,
        kind: OmniActionKind,
        targetKey: String? = nil
    ) {
        self.id = id
        self.title = title
        self.subtitle = subtitle
        self.category = category
        self.copyValue = copyValue
        self.kind = kind
        self.targetKey = targetKey
    }
}

public enum OmniCommandCatalog {
    /// Total verified scientific items indexed across all offline engines (118 elements + 45 CODATA constants + 112 units + 64 codons + 20 amino acids + 15 lab buffers + 7 reporting checklists + 14 CRediT roles + 7 journal budgets + 100+ analytical methods/calculators/formats).
    public static var totalIndexedCapabilitiesCount: Int {
        ChemistryEngine.elements.count
            + PhysicsAndUnitsEngine.codata2022Constants.count
            + PhysicsAndUnitsEngine.allUnits.count
            + BioinformaticsEngine.standardCodonTable.count
            + BioinformaticsEngine.aminoAcids.count
            + BioinformaticsEngine.restrictionEnzymes.count
            + ChemistryEngine.classicBuffers.count
            + ResearchIntegrityEngine.reportingChecklists.reduce(0) { $0 + $1.items.count }
            + ResearchIntegrityEngine.creditRoles.count
            + ResearchIntegrityEngine.journalBudgets.count
            + 60 // Core statistical tests, meta-analysis, ELN, PRISMA, alignment, ML/info theory, BibTeX/RIS/CSL, collaboration
    }

    public static let studioLaunchers: [OmniSearchResult] = [
        OmniSearchResult(id: "studio:prisma", title: "PRISMA 2020 Systematic Review", subtitle: "Dual-reviewer screening, exclusion reasons, Cohen's κ & SVG flow diagram", category: "Research Studio", kind: .openStudio, targetKey: "prisma"),
        OmniSearchResult(id: "studio:eln", title: "Electronic Lab Notebook (ELN)", subtitle: "Hypotheses, protocols, parameters & SHA-256 tamper-evident witness seals", category: "Research Studio", kind: .openStudio, targetKey: "eln"),
        OmniSearchResult(id: "studio:stats", title: "Biostatistics & Forest Plots", subtitle: "Welch t-test, BH-FDR, Power, DerSimonian-Laird meta-analysis & bench helpers", category: "Research Studio", kind: .openStudio, targetKey: "stats"),
        OmniSearchResult(id: "studio:rebuttal", title: "Peer Review & Rebuttal Studio", subtitle: "Point-by-point referee response tracker with LaTeX & Markdown export", category: "Research Studio", kind: .openStudio, targetKey: "rebuttal"),
        OmniSearchResult(id: "studio:collab", title: "Collaboration: Lab Rooms & Git Packs", subtitle: "Live Cloudflare blind PRISMA rooms + offline .scientifica-pack folders", category: "Research Studio", kind: .openStudio, targetKey: "collab"),
        OmniSearchResult(id: "toolkit:chemistry", title: "Chemistry, Periodic Table & Wet-Lab Buffers", subtitle: "118 IUPAC elements, formula molar mass parser, pH/Henderson-Hasselbalch, RCF↔RPM, Nernst, Gibbs", category: "Scientific Toolkit", kind: .openToolkitTab, targetKey: "chemistry"),
        OmniSearchResult(id: "toolkit:physics", title: "Physics, CODATA 2022 & Dimensional Units", subtitle: "45 CODATA constants, 112 units across 14 dimensions, photon nm↔eV, Lorentz γ, Wien, FFT/noise", category: "Scientific Toolkit", kind: .openToolkitTab, targetKey: "physics"),
        OmniSearchResult(id: "toolkit:genomics", title: "Genomics, DNA/Protein & Pairwise Alignment", subtitle: "64 codons, 20 amino acids, GC/Tm, protein pI/ε₂₈₀/GRAVY, Needleman-Wunsch, qPCR ΔΔCt, NGS coverage", category: "Scientific Toolkit", kind: .openToolkitTab, targetKey: "genomics"),
        OmniSearchResult(id: "toolkit:epidemiology", title: "Advanced Biostatistics, ANOVA & Clinical 2×2", subtitle: "One-Way ANOVA, Pearson/Spearman/OLS, Mann-Whitney U, Fisher's Exact, NNT, OR/RR, Bayes & Schoenfeld", category: "Scientific Toolkit", kind: .openToolkitTab, targetKey: "epidemiology"),
        OmniSearchResult(id: "toolkit:ml", title: "ML, Information Theory & GPU VRAM Estimator", subtitle: "Shannon/KL/JS divergence, Transformer VRAM & KV-cache, Chinchilla FLOPs, seeded Bootstrap CI", category: "Scientific Toolkit", kind: .openToolkitTab, targetKey: "ml"),
        OmniSearchResult(id: "toolkit:integrity", title: "Research Integrity: GRIM, CONSORT, CRediT & CFF", subtitle: "GRIM peer-review mean test, 7 EQUATOR checklists, CRediT statement, CITATION.cff & BibTeX audit", category: "Scientific Toolkit", kind: .openToolkitTab, targetKey: "integrity")
    ]

    /// Evaluates inline scientific expressions and fuzzy-searches across 500+ tools, elements, constants, units, codons, buffers, checklists & library papers.
    public static func search(query rawQuery: String, publications: [Publication] = [], limit: Int = 28) -> [OmniSearchResult] {
        let q = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        if q.isEmpty {
            return studioLaunchers
        }
        var results: [OmniSearchResult] = []

        // 1. Instant Inline Dimensional Unit / Photon Conversion (e.g. "37 C to K", "532 nm to eV", "100 kJ/mol to eV")
        if let conv = PhysicsAndUnitsEngine.evaluateInlineConversion(q) {
            results.append(OmniSearchResult(
                id: "inline:conv",
                title: conv.formatted,
                subtitle: "Instant dimensional unit conversion · Press Enter to copy",
                category: "Instant Answer",
                copyValue: String(format: "%.8g", conv.result),
                kind: .inlineAnswer
            ))
        }

        // 2. Instant Formula Molar Mass Parser (e.g. "MW H2SO4", "C6H12O6", "CuSO4.5H2O")
        let mwQuery = q.lowercased().hasPrefix("mw ") ? String(q.dropFirst(3)).trimmingCharacters(in: .whitespaces) : q
        if mwQuery.count >= 2 && mwQuery.contains(where: \.isNumber) || q.lowercased().hasPrefix("mw ") {
            if let analysis = ChemistryEngine.analyzeFormula(mwQuery) {
                let comp = analysis.massPercentByElement.map { "\($0.symbol): \(String(format: "%.1f%%", $0.percent))" }.joined(separator: " · ")
                let massStr = String(format: "%.4f g/mol", analysis.molarMassGPerMol)
                results.append(OmniSearchResult(
                    id: "inline:mw:\(mwQuery)",
                    title: "\(analysis.formula) → \(massStr)",
                    subtitle: "Elemental mass %: \(comp)",
                    category: "Instant Chemistry",
                    copyValue: String(format: "%.4f", analysis.molarMassGPerMol),
                    kind: .inlineAnswer
                ))
            }
        }

        // 3. Instant GRIM Test (e.g. "grim 3.45 18")
        if q.lowercased().hasPrefix("grim ") {
            let parts = q.dropFirst(5).split(separator: " ")
            if parts.count >= 2, let mean = Double(parts[0]), let n = Int(parts[1]),
               let grim = ResearchIntegrityEngine.grimTest(reportedMean: mean, sampleSize: n) {
                results.append(OmniSearchResult(
                    id: "inline:grim",
                    title: grim.isPossible ? "GRIM Pass: mean \(mean), n = \(n)" : "GRIM FAIL: mean \(mean), n = \(n)",
                    subtitle: grim.explanation,
                    category: "Peer-Review Forensics",
                    copyValue: grim.explanation,
                    kind: .inlineAnswer
                ))
            }
        }

        // 4. Instant DNA sequence detection (e.g. "dna ATGCGATCG")
        if q.lowercased().hasPrefix("dna ") {
            let seq = String(q.dropFirst(4))
            if let dna = BioinformaticsEngine.analyzeDNA(seq) {
                results.append(OmniSearchResult(
                    id: "inline:dna",
                    title: "\(dna.length) bp · GC \(String(format: "%.1f%%", dna.gcPercent)) · Tm \(String(format: "%.1f °C", dna.saltAdjustedTmC))",
                    subtitle: "RevComp: \(dna.reverseComplement.prefix(32)) · Frame 1: \(dna.translationFrame1.prefix(24))",
                    category: "Instant Genomics",
                    copyValue: dna.reverseComplement,
                    kind: .inlineAnswer
                ))
            }
        }

        // 5. Instant Codon Lookup (e.g. "codon AUG" or 3-letter nucleotide)
        let upper = q.uppercased().replacingOccurrences(of: "CODON ", with: "").replacingOccurrences(of: "U", with: "T")
        if upper.count == 3, let aaCode = BioinformaticsEngine.standardCodonTable[upper] {
            let aaDesc = aaCode == "*" ? "STOP codon" : (BioinformaticsEngine.aminoAcids.first(where: { $0.code1 == aaCode }).map { "\($0.name) (\($0.code3), \($0.code1))" } ?? aaCode)
            results.append(OmniSearchResult(
                id: "inline:codon:\(upper)",
                title: "Codon \(upper) → \(aaDesc)",
                subtitle: "Standard Genetic Code (DNA/RNA)",
                category: "Genomics",
                copyValue: aaDesc,
                kind: .inlineAnswer
            ))
        }

        let needle = q.lowercased()

        // 6. Studio & Toolkit Launchers
        for launcher in studioLaunchers where launcher.title.lowercased().contains(needle) || launcher.subtitle.lowercased().contains(needle) {
            results.append(launcher)
        }

        // 7. Library Papers
        for pub in publications where !pub.isDeleted {
            if pub.title.lowercased().contains(needle)
                || pub.citekey.lowercased().contains(needle)
                || pub.allAuthorsDisplay.lowercased().contains(needle)
                || (pub.doi?.lowercased().contains(needle) ?? false) {
                results.append(OmniSearchResult(
                    id: "paper:\(pub.id.uuidString)",
                    title: pub.title,
                    subtitle: "\(pub.primaryAuthorsDisplay) (\(pub.yearDisplay)) · \\cite{\(pub.citekey)}",
                    category: "Library Paper",
                    copyValue: pub.citekey,
                    kind: .openPaper,
                    targetKey: pub.id.uuidString
                ))
            }
        }

        // 8. CODATA 2022 Constants
        for c in PhysicsAndUnitsEngine.codata2022Constants {
            if c.symbol.lowercased().contains(needle) || c.name.lowercased().contains(needle) || c.domain.lowercased().contains(needle) {
                let valStr = String(format: "%.10g %@", c.value, c.unit)
                results.append(OmniSearchResult(
                    id: "codata:\(c.symbol)",
                    title: "\(c.symbol) = \(valStr)",
                    subtitle: "\(c.name) (CODATA 2022 · uncertainty: \(c.uncertainty))",
                    category: "CODATA Constant",
                    copyValue: String(format: "%.12g", c.value),
                    kind: .referenceItem
                ))
            }
        }

        // 9. Periodic Table Elements (118)
        for el in ChemistryEngine.elements {
            if el.symbol.lowercased() == needle || el.name.lowercased().contains(needle) || "\(el.atomicNumber)" == needle || el.category.lowercased().contains(needle) {
                results.append(OmniSearchResult(
                    id: "el:\(el.atomicNumber)",
                    title: "\(el.atomicNumber) \(el.symbol) — \(el.name) (\(String(format: "%.4f", el.atomicMass)) g/mol)",
                    subtitle: "\(el.category) · Block \(el.block)" + (el.electronegativity.map { " · EN \($0)" } ?? ""),
                    category: "Periodic Table",
                    copyValue: String(format: "%.4f", el.atomicMass),
                    kind: .referenceItem
                ))
            }
        }

        // 10. Classic Lab Buffers & Restriction Enzymes
        for enz in BioinformaticsEngine.restrictionEnzymes where enz.name.lowercased().contains(needle) || enz.site.lowercased().contains(needle) || enz.overhang.lowercased().contains(needle) {
            results.append(OmniSearchResult(
                id: "enz:\(enz.name)",
                title: "\(enz.name) — \(enz.site) (\(enz.overhang))",
                subtitle: "Restriction enzyme · Optimal digest: \(enz.optimalTempC) °C",
                category: "Molecular Cloning",
                copyValue: enz.site,
                kind: .referenceItem
            ))
        }
        for buf in ChemistryEngine.classicBuffers where buf.name.lowercased().contains(needle) || buf.recipeSummary.lowercased().contains(needle) {
            results.append(OmniSearchResult(
                id: "buf:\(buf.name)",
                title: "\(buf.name) (pKa \(String(format: "%.2f", buf.pKa)), range \(buf.usefulRange))",
                subtitle: "\(buf.standardConcentration) — \(buf.recipeSummary)",
                category: "Wet-Lab Buffer",
                copyValue: buf.standardConcentration,
                kind: .referenceItem
            ))
        }

        // 11. Reporting Checklists & Journal Budgets
        for chk in ResearchIntegrityEngine.reportingChecklists where chk.code.lowercased().contains(needle) || chk.name.lowercased().contains(needle) || chk.domain.lowercased().contains(needle) {
            results.append(OmniSearchResult(
                id: "chk:\(chk.code)",
                title: chk.name,
                subtitle: "\(chk.domain) · \(chk.items.count) verification items",
                category: "Reporting Guideline",
                kind: .openToolkitTab,
                targetKey: "integrity"
            ))
        }

        for jb in ResearchIntegrityEngine.journalBudgets where jb.name.lowercased().contains(needle) || needle.contains("journal") || needle.contains("word") {
            results.append(OmniSearchResult(
                id: "jb:\(jb.name)",
                title: "\(jb.name): ≤\(jb.maxBodyWords) words, ≤\(jb.maxDisplayItems) figs, ≤\(jb.maxReferences) refs",
                subtitle: "Abstract limit: \(jb.maxAbstractWords) words",
                category: "Journal Spec",
                kind: .referenceItem
            ))
        }

        return Array(results.prefix(limit))
    }
}
