// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Complete IUPAC Periodic Table (118 Elements), Formula Molar Mass & Wet-Lab Chemistry Engine

public struct ChemicalElement: Identifiable, Hashable, Sendable {
    public var id: Int { atomicNumber }
    public let atomicNumber: Int
    public let symbol: String
    public let name: String
    public let atomicMass: Double
    public let category: String
    public let electronegativity: Double?
    public let block: String

    public init(_ z: Int, _ sym: String, _ name: String, _ mass: Double, _ cat: String, _ en: Double?, _ block: String) {
        self.atomicNumber = z
        self.symbol = sym
        self.name = name
        self.atomicMass = mass
        self.category = cat
        self.electronegativity = en
        self.block = block
    }
}

public struct FormulaAnalysis: Sendable, Equatable {
    public let formula: String
    public let molarMassGPerMol: Double
    public let atomCounts: [String: Int]
    public let massPercentByElement: [(symbol: String, count: Int, percent: Double)]

    public static func == (lhs: FormulaAnalysis, rhs: FormulaAnalysis) -> Bool {
        lhs.formula == rhs.formula && abs(lhs.molarMassGPerMol - rhs.molarMassGPerMol) < 1e-6 && lhs.atomCounts == rhs.atomCounts
    }
}

public struct LabBufferRecipe: Identifiable, Hashable, Sendable {
    public var id: String { name }
    public let name: String
    public let pKa: Double
    public let usefulRange: String
    public let standardConcentration: String
    public let recipeSummary: String
}

public struct SerialDilutionStep: Identifiable, Sendable, Equatable {
    public var id: Int { step }
    public let step: Int
    public let concentration: Double
    public let transferVolume: Double
    public let diluentVolume: Double
}

public enum ChemistryEngine {
    /// Complete IUPAC 118-element periodic table with standard atomic weights.
    public static let elements: [ChemicalElement] = [
        ChemicalElement(1, "H", "Hydrogen", 1.008, "Nonmetal", 2.20, "s"),
        ChemicalElement(2, "He", "Helium", 4.002602, "Noble Gas", nil, "s"),
        ChemicalElement(3, "Li", "Lithium", 6.94, "Alkali Metal", 0.98, "s"),
        ChemicalElement(4, "Be", "Beryllium", 9.0121831, "Alkaline Earth", 1.57, "s"),
        ChemicalElement(5, "B", "Boron", 10.81, "Metalloid", 2.04, "p"),
        ChemicalElement(6, "C", "Carbon", 12.011, "Nonmetal", 2.55, "p"),
        ChemicalElement(7, "N", "Nitrogen", 14.007, "Nonmetal", 3.04, "p"),
        ChemicalElement(8, "O", "Oxygen", 15.999, "Nonmetal", 3.44, "p"),
        ChemicalElement(9, "F", "Fluorine", 18.998403163, "Halogen", 3.98, "p"),
        ChemicalElement(10, "Ne", "Neon", 20.1797, "Noble Gas", nil, "p"),
        ChemicalElement(11, "Na", "Sodium", 22.98976928, "Alkali Metal", 0.93, "s"),
        ChemicalElement(12, "Mg", "Magnesium", 24.305, "Alkaline Earth", 1.31, "s"),
        ChemicalElement(13, "Al", "Aluminum", 26.9815385, "Post-Transition", 1.61, "p"),
        ChemicalElement(14, "Si", "Silicon", 28.085, "Metalloid", 1.90, "p"),
        ChemicalElement(15, "P", "Phosphorus", 30.973761998, "Nonmetal", 2.19, "p"),
        ChemicalElement(16, "S", "Sulfur", 32.06, "Nonmetal", 2.58, "p"),
        ChemicalElement(17, "Cl", "Chlorine", 35.45, "Halogen", 3.16, "p"),
        ChemicalElement(18, "Ar", "Argon", 39.948, "Noble Gas", nil, "p"),
        ChemicalElement(19, "K", "Potassium", 39.0983, "Alkali Metal", 0.82, "s"),
        ChemicalElement(20, "Ca", "Calcium", 40.078, "Alkaline Earth", 1.00, "s"),
        ChemicalElement(21, "Sc", "Scandium", 44.955908, "Transition Metal", 1.36, "d"),
        ChemicalElement(22, "Ti", "Titanium", 47.867, "Transition Metal", 1.54, "d"),
        ChemicalElement(23, "V", "Vanadium", 50.9415, "Transition Metal", 1.63, "d"),
        ChemicalElement(24, "Cr", "Chromium", 51.9961, "Transition Metal", 1.66, "d"),
        ChemicalElement(25, "Mn", "Manganese", 54.938044, "Transition Metal", 1.55, "d"),
        ChemicalElement(26, "Fe", "Iron", 55.845, "Transition Metal", 1.83, "d"),
        ChemicalElement(27, "Co", "Cobalt", 58.933194, "Transition Metal", 1.88, "d"),
        ChemicalElement(28, "Ni", "Nickel", 58.6934, "Transition Metal", 1.91, "d"),
        ChemicalElement(29, "Cu", "Copper", 63.546, "Transition Metal", 1.90, "d"),
        ChemicalElement(30, "Zn", "Zinc", 65.38, "Transition Metal", 1.65, "d"),
        ChemicalElement(31, "Ga", "Gallium", 69.723, "Post-Transition", 1.81, "p"),
        ChemicalElement(32, "Ge", "Germanium", 72.630, "Metalloid", 2.01, "p"),
        ChemicalElement(33, "As", "Arsenic", 74.921595, "Metalloid", 2.18, "p"),
        ChemicalElement(34, "Se", "Selenium", 78.971, "Nonmetal", 2.55, "p"),
        ChemicalElement(35, "Br", "Bromine", 79.904, "Halogen", 2.96, "p"),
        ChemicalElement(36, "Kr", "Krypton", 83.798, "Noble Gas", 3.00, "p"),
        ChemicalElement(37, "Rb", "Rubidium", 85.4678, "Alkali Metal", 0.82, "s"),
        ChemicalElement(38, "Sr", "Strontium", 87.62, "Alkaline Earth", 0.95, "s"),
        ChemicalElement(39, "Y", "Yttrium", 88.90584, "Transition Metal", 1.22, "d"),
        ChemicalElement(40, "Zr", "Zirconium", 91.224, "Transition Metal", 1.33, "d"),
        ChemicalElement(41, "Nb", "Niobium", 92.90637, "Transition Metal", 1.60, "d"),
        ChemicalElement(42, "Mo", "Molybdenum", 95.95, "Transition Metal", 2.16, "d"),
        ChemicalElement(43, "Tc", "Technetium", 98.0, "Transition Metal", 1.90, "d"),
        ChemicalElement(44, "Ru", "Ruthenium", 101.07, "Transition Metal", 2.20, "d"),
        ChemicalElement(45, "Rh", "Rhodium", 102.90550, "Transition Metal", 2.28, "d"),
        ChemicalElement(46, "Pd", "Palladium", 106.42, "Transition Metal", 2.20, "d"),
        ChemicalElement(47, "Ag", "Silver", 107.8682, "Transition Metal", 1.93, "d"),
        ChemicalElement(48, "Cd", "Cadmium", 112.414, "Transition Metal", 1.69, "d"),
        ChemicalElement(49, "In", "Indium", 114.818, "Post-Transition", 1.78, "p"),
        ChemicalElement(50, "Sn", "Tin", 118.710, "Post-Transition", 1.96, "p"),
        ChemicalElement(51, "Sb", "Antimony", 121.760, "Metalloid", 2.05, "p"),
        ChemicalElement(52, "Te", "Tellurium", 127.60, "Metalloid", 2.10, "p"),
        ChemicalElement(53, "I", "Iodine", 126.90447, "Halogen", 2.66, "p"),
        ChemicalElement(54, "Xe", "Xenon", 131.293, "Noble Gas", 2.60, "p"),
        ChemicalElement(55, "Cs", "Cesium", 132.90545196, "Alkali Metal", 0.79, "s"),
        ChemicalElement(56, "Ba", "Barium", 137.327, "Alkaline Earth", 0.89, "s"),
        ChemicalElement(57, "La", "Lanthanum", 138.90547, "Lanthanide", 1.10, "f"),
        ChemicalElement(58, "Ce", "Cerium", 140.116, "Lanthanide", 1.12, "f"),
        ChemicalElement(59, "Pr", "Praseodymium", 140.90766, "Lanthanide", 1.13, "f"),
        ChemicalElement(60, "Nd", "Neodymium", 144.242, "Lanthanide", 1.14, "f"),
        ChemicalElement(61, "Pm", "Promethium", 145.0, "Lanthanide", 1.13, "f"),
        ChemicalElement(62, "Sm", "Samarium", 150.36, "Lanthanide", 1.17, "f"),
        ChemicalElement(63, "Eu", "Europium", 151.964, "Lanthanide", 1.20, "f"),
        ChemicalElement(64, "Gd", "Gadolinium", 157.25, "Lanthanide", 1.20, "f"),
        ChemicalElement(65, "Tb", "Terbium", 158.92535, "Lanthanide", 1.20, "f"),
        ChemicalElement(66, "Dy", "Dysprosium", 162.500, "Lanthanide", 1.22, "f"),
        ChemicalElement(67, "Ho", "Holmium", 164.93033, "Lanthanide", 1.23, "f"),
        ChemicalElement(68, "Er", "Erbium", 167.259, "Lanthanide", 1.24, "f"),
        ChemicalElement(69, "Tm", "Thulium", 168.93422, "Lanthanide", 1.25, "f"),
        ChemicalElement(70, "Yb", "Ytterbium", 173.045, "Lanthanide", 1.10, "f"),
        ChemicalElement(71, "Lu", "Lutetium", 174.9668, "Lanthanide", 1.27, "d"),
        ChemicalElement(72, "Hf", "Hafnium", 178.49, "Transition Metal", 1.30, "d"),
        ChemicalElement(73, "Ta", "Tantalum", 180.94788, "Transition Metal", 1.50, "d"),
        ChemicalElement(74, "W", "Tungsten", 183.84, "Transition Metal", 2.36, "d"),
        ChemicalElement(75, "Re", "Rhenium", 186.207, "Transition Metal", 1.90, "d"),
        ChemicalElement(76, "Os", "Osmium", 190.23, "Transition Metal", 2.20, "d"),
        ChemicalElement(77, "Ir", "Iridium", 192.217, "Transition Metal", 2.20, "d"),
        ChemicalElement(78, "Pt", "Platinum", 195.084, "Transition Metal", 2.28, "d"),
        ChemicalElement(79, "Au", "Gold", 196.966569, "Transition Metal", 2.54, "d"),
        ChemicalElement(80, "Hg", "Mercury", 200.592, "Transition Metal", 2.00, "d"),
        ChemicalElement(81, "Tl", "Thallium", 204.38, "Post-Transition", 1.62, "p"),
        ChemicalElement(82, "Pb", "Lead", 207.2, "Post-Transition", 2.33, "p"),
        ChemicalElement(83, "Bi", "Bismuth", 208.98040, "Post-Transition", 2.02, "p"),
        ChemicalElement(84, "Po", "Polonium", 209.0, "Post-Transition", 2.00, "p"),
        ChemicalElement(85, "At", "Astatine", 210.0, "Halogen", 2.20, "p"),
        ChemicalElement(86, "Rn", "Radon", 222.0, "Noble Gas", 2.20, "p"),
        ChemicalElement(87, "Fr", "Francium", 223.0, "Alkali Metal", 0.70, "s"),
        ChemicalElement(88, "Ra", "Radium", 226.0, "Alkaline Earth", 0.90, "s"),
        ChemicalElement(89, "Ac", "Actinium", 227.0, "Actinide", 1.10, "f"),
        ChemicalElement(90, "Th", "Thorium", 232.0377, "Actinide", 1.30, "f"),
        ChemicalElement(91, "Pa", "Protactinium", 231.03588, "Actinide", 1.50, "f"),
        ChemicalElement(92, "U", "Uranium", 238.02891, "Actinide", 1.38, "f"),
        ChemicalElement(93, "Np", "Neptunium", 237.0, "Actinide", 1.36, "f"),
        ChemicalElement(94, "Pu", "Plutonium", 244.0, "Actinide", 1.28, "f"),
        ChemicalElement(95, "Am", "Americium", 243.0, "Actinide", 1.30, "f"),
        ChemicalElement(96, "Cm", "Curium", 247.0, "Actinide", 1.30, "f"),
        ChemicalElement(97, "Bk", "Berkelium", 247.0, "Actinide", 1.30, "f"),
        ChemicalElement(98, "Cf", "Californium", 251.0, "Actinide", 1.30, "f"),
        ChemicalElement(99, "Es", "Einsteinium", 252.0, "Actinide", 1.30, "f"),
        ChemicalElement(100, "Fm", "Fermium", 257.0, "Actinide", 1.30, "f"),
        ChemicalElement(101, "Md", "Mendelevium", 258.0, "Actinide", 1.30, "f"),
        ChemicalElement(102, "No", "Nobelium", 259.0, "Actinide", 1.30, "f"),
        ChemicalElement(103, "Lr", "Lawrencium", 266.0, "Actinide", 1.30, "d"),
        ChemicalElement(104, "Rf", "Rutherfordium", 267.0, "Transition Metal", nil, "d"),
        ChemicalElement(105, "Db", "Dubnium", 268.0, "Transition Metal", nil, "d"),
        ChemicalElement(106, "Sg", "Seaborgium", 269.0, "Transition Metal", nil, "d"),
        ChemicalElement(107, "Bh", "Bohrium", 270.0, "Transition Metal", nil, "d"),
        ChemicalElement(108, "Hs", "Hassium", 277.0, "Transition Metal", nil, "d"),
        ChemicalElement(109, "Mt", "Meitnerium", 278.0, "Transition Metal", nil, "d"),
        ChemicalElement(110, "Ds", "Darmstadtium", 281.0, "Transition Metal", nil, "d"),
        ChemicalElement(111, "Rg", "Roentgenium", 282.0, "Transition Metal", nil, "d"),
        ChemicalElement(112, "Cn", "Copernicium", 285.0, "Transition Metal", nil, "d"),
        ChemicalElement(113, "Nh", "Nihonium", 286.0, "Post-Transition", nil, "p"),
        ChemicalElement(114, "Fl", "Flerovium", 289.0, "Post-Transition", nil, "p"),
        ChemicalElement(115, "Mc", "Moscovium", 290.0, "Post-Transition", nil, "p"),
        ChemicalElement(116, "Lv", "Livermorium", 293.0, "Post-Transition", nil, "p"),
        ChemicalElement(117, "Ts", "Tennessine", 294.0, "Halogen", nil, "p"),
        ChemicalElement(118, "Og", "Oganesson", 294.0, "Noble Gas", nil, "p")
    ]

    public static let bySymbol: [String: ChemicalElement] = Dictionary(uniqueKeysWithValues: elements.map { ($0.symbol, $0) })

    public static func lookupElement(_ query: String) -> ChemicalElement? {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if let z = Int(trimmed) {
            return elements.first(where: { $0.atomicNumber == z })
        }
        return elements.first(where: {
            $0.symbol.caseInsensitiveCompare(trimmed) == .orderedSame
                || $0.name.caseInsensitiveCompare(trimmed) == .orderedSame
        })
    }

    /// Parses chemical formulas including nested parentheses and hydrates (e.g. `Ca(OH)2`, `C6H12O6`, `CuSO4·5H2O`, `Fe2(SO4)3`).
    public static func analyzeFormula(_ raw: String) -> FormulaAnalysis? {
        let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { return nil }
        let segments = cleaned
            .replacingOccurrences(of: "·", with: ".")
            .replacingOccurrences(of: "*", with: ".")
            .split(separator: ".")

        var totalCounts: [String: Int] = [:]
        for seg in segments {
            let s = String(seg).trimmingCharacters(in: .whitespaces)
            guard !s.isEmpty else { continue }
            var idx = s.startIndex
            var leadingMult = 0
            while idx < s.endIndex, let d = s[idx].wholeNumberValue {
                let (m1, ov1) = leadingMult.multipliedReportingOverflow(by: 10)
                let (m2, ov2) = m1.addingReportingOverflow(d)
                guard !ov1, !ov2, m2 <= 10_000 else { return nil }
                leadingMult = m2
                idx = s.index(after: idx)
            }
            let mult = leadingMult > 0 ? leadingMult : 1
            guard let parsed = parseSegment(String(s[idx...])) else { return nil }
            for (sym, cnt) in parsed {
                let (scaled, ov1) = cnt.multipliedReportingOverflow(by: mult)
                let (sum, ov2) = (totalCounts[sym] ?? 0).addingReportingOverflow(scaled)
                guard !ov1, !ov2 else { return nil }
                totalCounts[sym] = sum
            }
        }
        guard !totalCounts.isEmpty else { return nil }

        var totalMass = 0.0
        for (sym, cnt) in totalCounts {
            guard let el = bySymbol[sym] else { return nil }
            totalMass += el.atomicMass * Double(cnt)
        }
        guard totalMass > 0 else { return nil }

        let breakdown = totalCounts.keys.sorted().compactMap { sym -> (String, Int, Double)? in
            guard let el = bySymbol[sym], let cnt = totalCounts[sym] else { return nil }
            return (sym, cnt, (el.atomicMass * Double(cnt) / totalMass) * 100.0)
        }
        return FormulaAnalysis(
            formula: cleaned,
            molarMassGPerMol: totalMass,
            atomCounts: totalCounts,
            massPercentByElement: breakdown
        )
    }

    private static func parseSegment(_ s: String) -> [String: Int]? {
        guard s.count <= 2000 else { return nil }
        let chars = Array(s)
        var i = 0
        var stack: [(opener: Character?, counts: [String: Int])] = [(nil, [:])]

        func readInt() -> Int? {
            let start = i
            var val = 0
            while i < chars.count, let d = chars[i].wholeNumberValue {
                let (m1, ov1) = val.multipliedReportingOverflow(by: 10)
                let (m2, ov2) = m1.addingReportingOverflow(d)
                guard !ov1, !ov2, m2 <= 100_000 else { return nil }
                val = m2
                i += 1
            }
            if i == start { return 1 }
            return val > 0 ? val : nil
        }

        while i < chars.count {
            let ch = chars[i]
            if ch == "(" || ch == "[" {
                guard stack.count <= 32 else { return nil }
                stack.append((ch, [:]))
                i += 1
            } else if ch == ")" || ch == "]" {
                guard stack.count > 1 else { return nil }
                let expected: Character = ch == ")" ? "(" : "["
                i += 1
                guard let mult = readInt() else { return nil }
                let (opener, group) = stack.removeLast()
                guard opener == expected else { return nil }
                for (sym, cnt) in group {
                    let (scaled, ovMul) = cnt.multipliedReportingOverflow(by: mult)
                    guard !ovMul else { return nil }
                    let (sum, ovAdd) = (stack[stack.count - 1].counts[sym] ?? 0).addingReportingOverflow(scaled)
                    guard !ovAdd, sum <= 1_000_000_000 else { return nil }
                    stack[stack.count - 1].counts[sym] = sum
                }
            } else if ch.isUppercase {
                var sym = String(ch)
                i += 1
                while i < chars.count, chars[i].isLowercase {
                    sym.append(chars[i])
                    i += 1
                }
                guard bySymbol[sym] != nil else { return nil }
                guard let count = readInt() else { return nil }
                let (sum, ov) = (stack[stack.count - 1].counts[sym] ?? 0).addingReportingOverflow(count)
                guard !ov, sum <= 1_000_000_000 else { return nil }
                stack[stack.count - 1].counts[sym] = sum
            } else {
                return nil
            }
        }
        guard stack.count == 1 else { return nil }
        return stack[0].counts
    }

    // MARK: - Wet-Lab Buffers & Calculators

    public static let classicBuffers: [LabBufferRecipe] = [
        LabBufferRecipe(name: "PBS (1×)", pKa: 7.21, usefulRange: "6.2 – 8.2", standardConcentration: "137 mM NaCl, 2.7 mM KCl, 10 mM Na₂HPO₄, 1.8 mM KH₂PO₄", recipeSummary: "Adjust to pH 7.4 with HCl; autoclave or 0.22 µm sterile filter."),
        LabBufferRecipe(name: "Tris-HCl", pKa: 8.06, usefulRange: "7.0 – 9.0", standardConcentration: "50 mM – 1 M", recipeSummary: "MW 121.14 g/mol; temperature-sensitive (−0.028 pH/°C). Adjust at working temp."),
        LabBufferRecipe(name: "HEPES", pKa: 7.48, usefulRange: "6.8 – 8.2", standardConcentration: "10 – 50 mM", recipeSummary: "MW 238.30 g/mol; zwitterionic Good's buffer ideal for mammalian cell culture."),
        LabBufferRecipe(name: "MES", pKa: 6.10, usefulRange: "5.5 – 6.7", standardConcentration: "20 – 100 mM", recipeSummary: "MW 195.24 g/mol; minimal metal-ion binding for plant & enzyme assays."),
        LabBufferRecipe(name: "MOPS", pKa: 7.20, usefulRange: "6.5 – 7.9", standardConcentration: "20 – 50 mM", recipeSummary: "MW 209.26 g/mol; standard for RNA denaturing agarose gels."),
        LabBufferRecipe(name: "Sodium Acetate", pKa: 4.76, usefulRange: "3.8 – 5.8", standardConcentration: "0.1 – 3.0 M", recipeSummary: "3 M pH 5.2 standard for ethanol precipitation of nucleic acids."),
        LabBufferRecipe(name: "Citrate", pKa: 6.40, usefulRange: "3.0 – 6.2", standardConcentration: "10 – 100 mM", recipeSummary: "Triprotic (pKa 3.13, 4.76, 6.40); standard for antigen retrieval (10 mM, pH 6.0)."),
        LabBufferRecipe(name: "Carbonate-Bicarbonate", pKa: 10.33, usefulRange: "9.2 – 10.6", standardConcentration: "50 mM", recipeSummary: "pH 9.6 coating buffer for ELISA plates."),
        LabBufferRecipe(name: "Borate", pKa: 9.24, usefulRange: "8.2 – 10.2", standardConcentration: "50 – 100 mM", recipeSummary: "Used in capillary electrophoresis and nucleic acid TBE."),
        LabBufferRecipe(name: "TAE (1×)", pKa: 8.06, usefulRange: "pH 8.3", standardConcentration: "40 mM Tris, 20 mM acetic acid, 1 mM EDTA", recipeSummary: "Standard agarose gel electrophoresis for large dsDNA & gel extraction."),
        LabBufferRecipe(name: "TBE (1×)", pKa: 8.06, usefulRange: "pH 8.3", standardConcentration: "89 mM Tris, 89 mM boric acid, 2 mM EDTA", recipeSummary: "Higher buffering capacity for PAGE & small DNA fragments (<1 kb)."),
        LabBufferRecipe(name: "TBS (1×)", pKa: 8.06, usefulRange: "pH 7.4 – 7.6", standardConcentration: "50 mM Tris-Cl, 150 mM NaCl", recipeSummary: "Preferred over PBS for phospho-protein Western blots (no inorganic phosphate)."),
        LabBufferRecipe(name: "RIPA Lysis", pKa: 8.06, usefulRange: "pH 7.4 – 8.0", standardConcentration: "50 mM Tris, 150 mM NaCl, 1% NP-40, 0.5% deoxycholate, 0.1% SDS", recipeSummary: "Stringent whole-cell protein extraction; add protease/phosphatase inhibitors fresh."),
        LabBufferRecipe(name: "Glycine-HCl", pKa: 2.34, usefulRange: "2.2 – 3.6", standardConcentration: "100 mM", recipeSummary: "Antibody affinity elution buffer (pH 2.5–3.0); neutralize immediately with 1 M Tris pH 9."),
        LabBufferRecipe(name: "LB Media", pKa: 7.00, usefulRange: "pH 7.0", standardConcentration: "10 g/L tryptone, 5 g/L yeast extract, 10 g/L NaCl", recipeSummary: "Autoclave 20 min at 121 °C; cool to 55 °C before adding antibiotics.")
    ]

    public static func hendersonHasselbalchPH(pKa: Double, baseConcentration: Double, acidConcentration: Double) -> Double? {
        guard baseConcentration > 0, acidConcentration > 0 else { return nil }
        return pKa + log10(baseConcentration / acidConcentration)
    }

    public static func hendersonHasselbalchRatio(targetPH: Double, pKa: Double) -> Double {
        pow(10.0, targetPH - pKa)
    }

    public static func beerLambertConcentration(absorbance: Double, extinctionCoeffMPerCm: Double, pathLengthCm: Double = 1.0) -> Double? {
        guard extinctionCoeffMPerCm > 0, pathLengthCm > 0, absorbance >= 0 else { return nil }
        return absorbance / (extinctionCoeffMPerCm * pathLengthCm)
    }

    public static func serialDilutionPlan(
        startConcentration: Double,
        dilutionFactor: Double,
        finalVolumePerTube: Double,
        steps: Int
    ) -> [SerialDilutionStep] {
        guard startConcentration > 0, dilutionFactor > 1.0, finalVolumePerTube > 0, steps > 0 else { return [] }
        let transfer = finalVolumePerTube / dilutionFactor
        let diluent = finalVolumePerTube - transfer
        var out: [SerialDilutionStep] = []
        var conc = startConcentration
        for s in 1...min(steps, 24) {
            conc /= dilutionFactor
            out.append(SerialDilutionStep(step: s, concentration: conc, transferVolume: transfer, diluentVolume: diluent))
        }
        return out
    }

    /// Converts centrifuge RPM to Relative Centrifugal Force (× g) for rotor radius in cm.
    public static func rpmToRCF(rpm: Double, radiusCm: Double) -> Double {
        1.118e-5 * radiusCm * rpm * rpm
    }

    public static func rcfToRPM(rcf: Double, radiusCm: Double) -> Double? {
        guard rcf >= 0, radiusCm > 0 else { return nil }
        return sqrt(rcf / (1.118e-5 * radiusCm))
    }

    /// Gibbs free energy ΔG (kJ/mol) and equilibrium constant K_eq at temperature T (K).
    public static func gibbsFreeEnergy(deltaHKJPerMol: Double, deltaSJPerMolK: Double, temperatureK: Double) -> (deltaGKJPerMol: Double, kEq: Double)? {
        guard temperatureK > 0 else { return nil }
        let dg = deltaHKJPerMol - temperatureK * (deltaSJPerMolK / 1000.0)
        let rKJ = 0.008314462618
        let keq = exp(-dg / (rKJ * temperatureK))
        return (dg, keq)
    }

    /// Nernst cell potential E (V) at temperature T (K) for n electrons transferred and reaction quotient Q.
    public static func nernstPotential(eStandardVolts: Double, electronsN: Int, reactionQuotientQ: Double, temperatureK: Double = 298.15) -> Double? {
        guard electronsN > 0, reactionQuotientQ > 0, temperatureK > 0 else { return nil }
        let r = 8.314462618
        let f = 96485.33212
        return eStandardVolts - ((r * temperatureK) / (Double(electronsN) * f)) * log(reactionQuotientQ)
    }

    /// Radioactive / first-order exponential decay N(t) = N0 * 2^(-t / t_half).
    public static func radioactiveDecay(initialAmount: Double, halfLife: Double, elapsedTime: Double) -> Double? {
        guard initialAmount >= 0, halfLife > 0, elapsedTime >= 0 else { return nil }
        return initialAmount * pow(0.5, elapsedTime / halfLife)
    }
}
