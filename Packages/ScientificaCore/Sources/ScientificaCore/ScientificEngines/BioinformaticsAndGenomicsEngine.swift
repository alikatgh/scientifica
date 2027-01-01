// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Genomics, Molecular Biology & Sequence Analysis Engine

public struct AminoAcidInfo: Identifiable, Hashable, Sendable {
    public var id: String { code1 }
    public let code1: String
    public let code3: String
    public let name: String
    public let molecularWeightDa: Double
    public let hydropathyKD: Double
    public let polarity: String
}

public struct NucleotideAnalysis: Sendable, Equatable {
    public let length: Int
    public let gcPercent: Double
    public let reverseComplement: String
    public let mRNA: String
    public let translationFrame1: String
    public let wallaceTmC: Double
    public let saltAdjustedTmC: Double
    public let molecularWeightDa: Double
    public let baseCounts: [Character: Int]
}

public struct ProteinAnalysis: Sendable, Equatable {
    public let length: Int
    public let molecularWeightDa: Double
    public let isoelectricPoint: Double
    public let extinctionCoeffReduced: Double
    public let extinctionCoeffOxidized: Double
    public let gravyHydropathy: Double
    public let netChargeAtPH74: Double
}

public struct PairwiseAlignmentResult: Sendable, Equatable {
    public let score: Int
    public let identityPercent: Double
    public let alignedA: String
    public let alignedB: String
}

public struct RestrictionEnzyme: Identifiable, Hashable, Sendable {
    public var id: String { name }
    public let name: String
    public let site: String
    public let overhang: String
    public let optimalTempC: Int
}

public enum BioinformaticsEngine {
    public static let aminoAcids: [AminoAcidInfo] = [
        AminoAcidInfo(code1: "A", code3: "Ala", name: "Alanine", molecularWeightDa: 89.094, hydropathyKD: 1.8, polarity: "Nonpolar"),
        AminoAcidInfo(code1: "R", code3: "Arg", name: "Arginine", molecularWeightDa: 174.203, hydropathyKD: -4.5, polarity: "Basic (+)"),
        AminoAcidInfo(code1: "N", code3: "Asn", name: "Asparagine", molecularWeightDa: 132.119, hydropathyKD: -3.5, polarity: "Polar"),
        AminoAcidInfo(code1: "D", code3: "Asp", name: "Aspartate", molecularWeightDa: 133.104, hydropathyKD: -3.5, polarity: "Acidic (-)"),
        AminoAcidInfo(code1: "C", code3: "Cys", name: "Cysteine", molecularWeightDa: 121.154, hydropathyKD: 2.5, polarity: "Polar"),
        AminoAcidInfo(code1: "Q", code3: "Gln", name: "Glutamine", molecularWeightDa: 146.146, hydropathyKD: -3.5, polarity: "Polar"),
        AminoAcidInfo(code1: "E", code3: "Glu", name: "Glutamate", molecularWeightDa: 147.131, hydropathyKD: -3.5, polarity: "Acidic (-)"),
        AminoAcidInfo(code1: "G", code3: "Gly", name: "Glycine", molecularWeightDa: 75.067, hydropathyKD: -0.4, polarity: "Nonpolar"),
        AminoAcidInfo(code1: "H", code3: "His", name: "Histidine", molecularWeightDa: 155.156, hydropathyKD: -3.2, polarity: "Basic (+)"),
        AminoAcidInfo(code1: "I", code3: "Ile", name: "Isoleucine", molecularWeightDa: 131.175, hydropathyKD: 4.5, polarity: "Nonpolar"),
        AminoAcidInfo(code1: "L", code3: "Leu", name: "Leucine", molecularWeightDa: 131.175, hydropathyKD: 3.8, polarity: "Nonpolar"),
        AminoAcidInfo(code1: "K", code3: "Lys", name: "Lysine", molecularWeightDa: 146.189, hydropathyKD: -3.9, polarity: "Basic (+)"),
        AminoAcidInfo(code1: "M", code3: "Met", name: "Methionine", molecularWeightDa: 149.208, hydropathyKD: 1.9, polarity: "Nonpolar"),
        AminoAcidInfo(code1: "F", code3: "Phe", name: "Phenylalanine", molecularWeightDa: 165.192, hydropathyKD: 2.8, polarity: "Aromatic"),
        AminoAcidInfo(code1: "P", code3: "Pro", name: "Proline", molecularWeightDa: 115.132, hydropathyKD: -1.6, polarity: "Nonpolar"),
        AminoAcidInfo(code1: "S", code3: "Ser", name: "Serine", molecularWeightDa: 105.093, hydropathyKD: -0.8, polarity: "Polar"),
        AminoAcidInfo(code1: "T", code3: "Thr", name: "Threonine", molecularWeightDa: 119.119, hydropathyKD: -0.7, polarity: "Polar"),
        AminoAcidInfo(code1: "W", code3: "Trp", name: "Tryptophan", molecularWeightDa: 204.228, hydropathyKD: -0.9, polarity: "Aromatic"),
        AminoAcidInfo(code1: "Y", code3: "Tyr", name: "Tyrosine", molecularWeightDa: 181.191, hydropathyKD: -1.3, polarity: "Aromatic"),
        AminoAcidInfo(code1: "V", code3: "Val", name: "Valine", molecularWeightDa: 117.148, hydropathyKD: 4.2, polarity: "Nonpolar")
    ]

    /// Complete 64-codon standard genetic code (DNA triplets).
    public static let standardCodonTable: [String: String] = [
        "TTT": "F", "TTC": "F", "TTA": "L", "TTG": "L",
        "CTT": "L", "CTC": "L", "CTA": "L", "CTG": "L",
        "ATT": "I", "ATC": "I", "ATA": "I", "ATG": "M",
        "GTT": "V", "GTC": "V", "GTA": "V", "GTG": "V",
        "TCT": "S", "TCC": "S", "TCA": "S", "TCG": "S",
        "CCT": "P", "CCC": "P", "CCA": "P", "CCG": "P",
        "ACT": "T", "ACC": "T", "ACA": "T", "ACG": "T",
        "GCT": "A", "GCC": "A", "GCA": "A", "GCG": "A",
        "TAT": "Y", "TAC": "Y", "TAA": "*", "TAG": "*",
        "CAT": "H", "CAC": "H", "CAA": "Q", "CAG": "Q",
        "AAT": "N", "AAC": "N", "AAA": "K", "AAG": "K",
        "GAT": "D", "GAC": "D", "GAA": "E", "GAG": "E",
        "TGT": "C", "TGC": "C", "TGA": "*", "TGG": "W",
        "CGT": "R", "CGC": "R", "CGA": "R", "CGG": "R",
        "AGT": "S", "AGC": "S", "AGA": "R", "AGG": "R",
        "GGT": "G", "GGC": "G", "GGA": "G", "GGG": "G"
    ]

    public static func stripFASTA(_ raw: String) -> String {
        raw.split(whereSeparator: \.isNewline)
            .filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix(">") }
            .joined()
            .uppercased()
            .filter { $0.isLetter }
    }

    public static func reverseComplement(_ raw: String) -> String {
        let seq = stripFASTA(raw)
        let map: [Character: Character] = ["A": "T", "T": "A", "U": "A", "G": "C", "C": "G", "N": "N"]
        return String(seq.reversed().map { map[$0] ?? "N" })
    }

    public static func translateDNA(_ raw: String) -> String {
        let dna = stripFASTA(raw).replacingOccurrences(of: "U", with: "T")
        let chars = Array(dna)
        var out = ""
        var i = 0
        while i + 2 < chars.count {
            let codon = String(chars[i...(i + 2)])
            out.append(standardCodonTable[codon] ?? "X")
            i += 3
        }
        return out
    }

    public static func analyzeDNA(_ raw: String, naMolar: Double = 0.05) -> NucleotideAnalysis? {
        let dna = stripFASTA(raw).replacingOccurrences(of: "U", with: "T")
        guard !dna.isEmpty else { return nil }
        var counts: [Character: Int] = ["A": 0, "T": 0, "G": 0, "C": 0]
        for ch in dna { counts[ch, default: 0] += 1 }
        let a = counts["A", default: 0]
        let t = counts["T", default: 0]
        let g = counts["G", default: 0]
        let c = counts["C", default: 0]
        let n = dna.count
        let gcPct = Double(g + c) / Double(n) * 100.0
        let wallaceTm = n < 14
            ? Double(2 * (a + t) + 4 * (g + c))
            : 64.9 + 41.0 * Double(g + c - 16) / Double(n)
        let saltTm = n < 14
            ? wallaceTm
            : 81.5 + 16.6 * log10(max(1e-6, naMolar)) + 0.41 * gcPct - (675.0 / Double(n))
        let mw = Double(a) * 313.21 + Double(t) * 304.20 + Double(g) * 329.21 + Double(c) * 289.18 - 61.96

        return NucleotideAnalysis(
            length: n,
            gcPercent: gcPct,
            reverseComplement: reverseComplement(dna),
            mRNA: dna.replacingOccurrences(of: "T", with: "U"),
            translationFrame1: translateDNA(dna),
            wallaceTmC: wallaceTm,
            saltAdjustedTmC: saltTm,
            molecularWeightDa: max(0, mw),
            baseCounts: counts
        )
    }

    public static func analyzeProtein(_ raw: String) -> ProteinAnalysis? {
        let seq = stripFASTA(raw)
        let byCode = Dictionary(uniqueKeysWithValues: aminoAcids.map { ($0.code1.first!, $0) })
        let residues = seq.compactMap { byCode[$0] }
        guard !residues.isEmpty else { return nil }
        let waterDa = 18.01528
        let mw = residues.reduce(0.0) { $0 + $1.molecularWeightDa } - Double(residues.count - 1) * waterDa
        let gravy = residues.reduce(0.0) { $0 + $1.hydropathyKD } / Double(residues.count)

        let trp = Double(seq.filter { $0 == "W" }.count)
        let tyr = Double(seq.filter { $0 == "Y" }.count)
        let cys = Double(seq.filter { $0 == "C" }.count)
        let extReduced = trp * 5500.0 + tyr * 1490.0
        let extOxidized = extReduced + floor(cys / 2.0) * 125.0

        func charge(at pH: Double) -> Double {
            var q = 1.0 / (1.0 + pow(10.0, pH - 8.6)) // N-term
            q -= 1.0 / (1.0 + pow(10.0, 3.6 - pH))    // C-term
            for ch in seq {
                switch ch {
                case "K": q += 1.0 / (1.0 + pow(10.0, pH - 10.8))
                case "R": q += 1.0 / (1.0 + pow(10.0, pH - 12.5))
                case "H": q += 1.0 / (1.0 + pow(10.0, pH - 6.5))
                case "D": q -= 1.0 / (1.0 + pow(10.0, 3.9 - pH))
                case "E": q -= 1.0 / (1.0 + pow(10.0, 4.1 - pH))
                case "C": q -= 1.0 / (1.0 + pow(10.0, 8.5 - pH))
                case "Y": q -= 1.0 / (1.0 + pow(10.0, 10.1 - pH))
                default: break
                }
            }
            return q
        }

        // Bisection for isoelectric point pI
        var lo = 0.0, hi = 14.0
        for _ in 0..<40 {
            let mid = (lo + hi) / 2.0
            if charge(at: mid) > 0 { lo = mid } else { hi = mid }
        }
        return ProteinAnalysis(
            length: residues.count,
            molecularWeightDa: mw,
            isoelectricPoint: (lo + hi) / 2.0,
            extinctionCoeffReduced: extReduced,
            extinctionCoeffOxidized: extOxidized,
            gravyHydropathy: gravy,
            netChargeAtPH74: charge(at: 7.4)
        )
    }

    /// Global Needleman-Wunsch pairwise sequence alignment (capped at 400 bp/aa per sequence for instant UI responsiveness).
    public static func needlemanWunsch(seqA: String, seqB: String, match: Int = 2, mismatch: Int = -1, gap: Int = -2) -> PairwiseAlignmentResult? {
        let a = Array(stripFASTA(seqA).prefix(400))
        let b = Array(stripFASTA(seqB).prefix(400))
        guard !a.isEmpty, !b.isEmpty else { return nil }
        let m = a.count, n = b.count
        var dp = Array(repeating: Array(repeating: 0, count: n + 1), count: m + 1)
        for i in 1...m { dp[i][0] = i * gap }
        for j in 1...n { dp[0][j] = j * gap }
        for i in 1...m {
            for j in 1...n {
                let diag = dp[i - 1][j - 1] + (a[i - 1] == b[j - 1] ? match : mismatch)
                let up = dp[i - 1][j] + gap
                let left = dp[i][j - 1] + gap
                dp[i][j] = max(diag, max(up, left))
            }
        }
        var alignA: [Character] = []
        var alignB: [Character] = []
        var i = m, j = n
        var matches = 0
        while i > 0 || j > 0 {
            if i > 0 && j > 0 && dp[i][j] == dp[i - 1][j - 1] + (a[i - 1] == b[j - 1] ? match : mismatch) {
                alignA.append(a[i - 1])
                alignB.append(b[j - 1])
                if a[i - 1] == b[j - 1] { matches += 1 }
                i -= 1; j -= 1
            } else if i > 0 && dp[i][j] == dp[i - 1][j] + gap {
                alignA.append(a[i - 1]); alignB.append("-"); i -= 1
            } else {
                alignA.append("-"); alignB.append(b[j - 1]); j -= 1
            }
        }
        let alignedLen = max(1, alignA.count)
        return PairwiseAlignmentResult(
            score: dp[m][n],
            identityPercent: Double(matches) / Double(alignedLen) * 100.0,
            alignedA: String(alignA.reversed()),
            alignedB: String(alignB.reversed())
        )
    }

    // MARK: - Molecular Bench Helpers (qPCR, NGS Coverage, DNA Copy Number)

    public static func qpcrFoldChange(
        targetCtTreated: Double,
        referenceCtTreated: Double,
        targetCtControl: Double,
        referenceCtControl: Double
    ) -> (deltaDeltaCt: Double, foldChange: Double) {
        let dTreated = targetCtTreated - referenceCtTreated
        let dControl = targetCtControl - referenceCtControl
        let ddCt = dTreated - dControl
        return (ddCt, pow(2.0, -ddCt))
    }

    public static func dnaCopyNumber(massNanograms: Double, lengthBasePairs: Double, isDoubleStranded: Bool = true) -> Double? {
        guard massNanograms >= 0, lengthBasePairs > 0 else { return nil }
        let avogadro = 6.02214076e23
        let daltonsPerBp = isDoubleStranded ? 650.0 : 330.0
        return (massNanograms * 1e-9 * avogadro) / (lengthBasePairs * daltonsPerBp)
    }

    public static func ngsCoverageDepth(readCount: Double, readLengthBp: Double, genomeSizeBp: Double) -> Double? {
        guard genomeSizeBp > 0, readCount >= 0, readLengthBp >= 0 else { return nil }
        return (readCount * readLengthBp) / genomeSizeBp
    }

    /// 20 standard molecular cloning & Golden Gate restriction enzymes.
    public static let restrictionEnzymes: [RestrictionEnzyme] = [
        RestrictionEnzyme(name: "EcoRI", site: "G^AATTC", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "BamHI", site: "G^GATCC", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "HindIII", site: "A^AGCTT", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "NotI", site: "GC^GGCCGC", overhang: "5' Sticky (8-cutter)", optimalTempC: 37),
        RestrictionEnzyme(name: "XhoI", site: "C^TCGAG", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "SalI", site: "G^TCGAC", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "KpnI", site: "GGTAC^C", overhang: "3' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "SacI", site: "GAGCT^C", overhang: "3' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "PstI", site: "CTGCA^G", overhang: "3' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "SmaI", site: "CCC^GGG", overhang: "Blunt", optimalTempC: 25),
        RestrictionEnzyme(name: "EcoRV", site: "GAT^ATC", overhang: "Blunt", optimalTempC: 37),
        RestrictionEnzyme(name: "NcoI", site: "C^CATGG", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "NdeI", site: "CA^TATG", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "BglII", site: "A^GATCT", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "XbaI", site: "T^CTAGA", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "SpeI", site: "A^CTAGT", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "NheI", site: "G^CTAGC", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "ClaI", site: "AT^CGAT", overhang: "5' Sticky", optimalTempC: 37),
        RestrictionEnzyme(name: "ApaI", site: "GGGCC^C", overhang: "3' Sticky", optimalTempC: 25),
        RestrictionEnzyme(name: "BsaI", site: "GGTCTC(1/5)", overhang: "Type IIS (Golden Gate)", optimalTempC: 37)
    ]

    /// Finds matching restriction enzyme recognition sites in a DNA sequence.
    public static func findRestrictionSites(in rawDNA: String) -> [(enzyme: RestrictionEnzyme, positions: [Int])] {
        let dna = stripFASTA(rawDNA).replacingOccurrences(of: "U", with: "T")
        var matches: [(RestrictionEnzyme, [Int])] = []
        for enz in restrictionEnzymes {
            let motif = enz.site.replacingOccurrences(of: "^", with: "").components(separatedBy: "(").first ?? ""
            guard !motif.isEmpty else { continue }
            var positions: [Int] = []
            var start = dna.startIndex
            while let range = dna.range(of: motif, range: start..<dna.endIndex) {
                positions.append(dna.distance(from: dna.startIndex, to: range.lowerBound) + 1)
                start = dna.index(after: range.lowerBound)
            }
            if !positions.isEmpty {
                matches.append((enz, positions))
            }
        }
        return matches
    }
}
