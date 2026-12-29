// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Chemistry & Wet-Lab Engine: 118 IUPAC elements, formula parser, buffers & physical chemistry.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ElementInfo {
    pub z: u8,
    pub symbol: &'static str,
    pub name: &'static str,
    pub atomic_mass: f64,
    pub category: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BufferRecipe {
    pub code: &'static str,
    pub name: &'static str,
    pub ph: f64,
    pub pka: f64,
    pub recipe_1l: &'static str,
    pub notes: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormulaResult {
    pub formula: String,
    pub molar_mass_g_mol: f64,
    pub composition: BTreeMap<String, usize>,
    pub mass_percent: BTreeMap<String, f64>,
}

pub const ELEMENTS: &[ElementInfo] = &[
    ElementInfo { z: 1, symbol: "H", name: "Hydrogen", atomic_mass: 1.008, category: "Nonmetal" },
    ElementInfo { z: 2, symbol: "He", name: "Helium", atomic_mass: 4.002602, category: "Noble Gas" },
    ElementInfo { z: 3, symbol: "Li", name: "Lithium", atomic_mass: 6.94, category: "Alkali Metal" },
    ElementInfo { z: 4, symbol: "Be", name: "Beryllium", atomic_mass: 9.012183, category: "Alkaline Earth" },
    ElementInfo { z: 5, symbol: "B", name: "Boron", atomic_mass: 10.81, category: "Metalloid" },
    ElementInfo { z: 6, symbol: "C", name: "Carbon", atomic_mass: 12.011, category: "Nonmetal" },
    ElementInfo { z: 7, symbol: "N", name: "Nitrogen", atomic_mass: 14.007, category: "Nonmetal" },
    ElementInfo { z: 8, symbol: "O", name: "Oxygen", atomic_mass: 15.999, category: "Nonmetal" },
    ElementInfo { z: 9, symbol: "F", name: "Fluorine", atomic_mass: 18.998403, category: "Halogen" },
    ElementInfo { z: 10, symbol: "Ne", name: "Neon", atomic_mass: 20.1797, category: "Noble Gas" },
    ElementInfo { z: 11, symbol: "Na", name: "Sodium", atomic_mass: 22.989769, category: "Alkali Metal" },
    ElementInfo { z: 12, symbol: "Mg", name: "Magnesium", atomic_mass: 24.305, category: "Alkaline Earth" },
    ElementInfo { z: 13, symbol: "Al", name: "Aluminium", atomic_mass: 26.981539, category: "Post-Transition" },
    ElementInfo { z: 14, symbol: "Si", name: "Silicon", atomic_mass: 28.085, category: "Metalloid" },
    ElementInfo { z: 15, symbol: "P", name: "Phosphorus", atomic_mass: 30.973762, category: "Nonmetal" },
    ElementInfo { z: 16, symbol: "S", name: "Sulfur", atomic_mass: 32.06, category: "Nonmetal" },
    ElementInfo { z: 17, symbol: "Cl", name: "Chlorine", atomic_mass: 35.45, category: "Halogen" },
    ElementInfo { z: 18, symbol: "Ar", name: "Argon", atomic_mass: 39.948, category: "Noble Gas" },
    ElementInfo { z: 19, symbol: "K", name: "Potassium", atomic_mass: 39.0983, category: "Alkali Metal" },
    ElementInfo { z: 20, symbol: "Ca", name: "Calcium", atomic_mass: 40.078, category: "Alkaline Earth" },
    ElementInfo { z: 21, symbol: "Sc", name: "Scandium", atomic_mass: 44.955908, category: "Transition Metal" },
    ElementInfo { z: 22, symbol: "Ti", name: "Titanium", atomic_mass: 47.867, category: "Transition Metal" },
    ElementInfo { z: 23, symbol: "V", name: "Vanadium", atomic_mass: 50.9415, category: "Transition Metal" },
    ElementInfo { z: 24, symbol: "Cr", name: "Chromium", atomic_mass: 51.9961, category: "Transition Metal" },
    ElementInfo { z: 25, symbol: "Mn", name: "Manganese", atomic_mass: 54.938044, category: "Transition Metal" },
    ElementInfo { z: 26, symbol: "Fe", name: "Iron", atomic_mass: 55.845, category: "Transition Metal" },
    ElementInfo { z: 27, symbol: "Co", name: "Cobalt", atomic_mass: 58.933194, category: "Transition Metal" },
    ElementInfo { z: 28, symbol: "Ni", name: "Nickel", atomic_mass: 58.6934, category: "Transition Metal" },
    ElementInfo { z: 29, symbol: "Cu", name: "Copper", atomic_mass: 63.546, category: "Transition Metal" },
    ElementInfo { z: 30, symbol: "Zn", name: "Zinc", atomic_mass: 65.38, category: "Transition Metal" },
    ElementInfo { z: 31, symbol: "Ga", name: "Gallium", atomic_mass: 69.723, category: "Post-Transition" },
    ElementInfo { z: 32, symbol: "Ge", name: "Germanium", atomic_mass: 72.630, category: "Metalloid" },
    ElementInfo { z: 33, symbol: "As", name: "Arsenic", atomic_mass: 74.921595, category: "Metalloid" },
    ElementInfo { z: 34, symbol: "Se", name: "Selenium", atomic_mass: 78.971, category: "Nonmetal" },
    ElementInfo { z: 35, symbol: "Br", name: "Bromine", atomic_mass: 79.904, category: "Halogen" },
    ElementInfo { z: 36, symbol: "Kr", name: "Krypton", atomic_mass: 83.798, category: "Noble Gas" },
    ElementInfo { z: 37, symbol: "Rb", name: "Rubidium", atomic_mass: 85.4678, category: "Alkali Metal" },
    ElementInfo { z: 38, symbol: "Sr", name: "Strontium", atomic_mass: 87.62, category: "Alkaline Earth" },
    ElementInfo { z: 39, symbol: "Y", name: "Yttrium", atomic_mass: 88.90584, category: "Transition Metal" },
    ElementInfo { z: 40, symbol: "Zr", name: "Zirconium", atomic_mass: 91.224, category: "Transition Metal" },
    ElementInfo { z: 41, symbol: "Nb", name: "Niobium", atomic_mass: 92.90637, category: "Transition Metal" },
    ElementInfo { z: 42, symbol: "Mo", name: "Molybdenum", atomic_mass: 95.95, category: "Transition Metal" },
    ElementInfo { z: 43, symbol: "Tc", name: "Technetium", atomic_mass: 98.0, category: "Transition Metal" },
    ElementInfo { z: 44, symbol: "Ru", name: "Ruthenium", atomic_mass: 101.07, category: "Transition Metal" },
    ElementInfo { z: 45, symbol: "Rh", name: "Rhodium", atomic_mass: 102.9055, category: "Transition Metal" },
    ElementInfo { z: 46, symbol: "Pd", name: "Palladium", atomic_mass: 106.42, category: "Transition Metal" },
    ElementInfo { z: 47, symbol: "Ag", name: "Silver", atomic_mass: 107.8682, category: "Transition Metal" },
    ElementInfo { z: 48, symbol: "Cd", name: "Cadmium", atomic_mass: 112.414, category: "Transition Metal" },
    ElementInfo { z: 49, symbol: "In", name: "Indium", atomic_mass: 114.818, category: "Post-Transition" },
    ElementInfo { z: 50, symbol: "Sn", name: "Tin", atomic_mass: 118.71, category: "Post-Transition" },
    ElementInfo { z: 51, symbol: "Sb", name: "Antimony", atomic_mass: 121.76, category: "Metalloid" },
    ElementInfo { z: 52, symbol: "Te", name: "Tellurium", atomic_mass: 127.60, category: "Metalloid" },
    ElementInfo { z: 53, symbol: "I", name: "Iodine", atomic_mass: 126.90447, category: "Halogen" },
    ElementInfo { z: 54, symbol: "Xe", name: "Xenon", atomic_mass: 131.293, category: "Noble Gas" },
    ElementInfo { z: 55, symbol: "Cs", name: "Cesium", atomic_mass: 132.90545, category: "Alkali Metal" },
    ElementInfo { z: 56, symbol: "Ba", name: "Barium", atomic_mass: 137.327, category: "Alkaline Earth" },
    ElementInfo { z: 57, symbol: "La", name: "Lanthanum", atomic_mass: 138.90547, category: "Lanthanide" },
    ElementInfo { z: 58, symbol: "Ce", name: "Cerium", atomic_mass: 140.116, category: "Lanthanide" },
    ElementInfo { z: 59, symbol: "Pr", name: "Praseodymium", atomic_mass: 140.90766, category: "Lanthanide" },
    ElementInfo { z: 60, symbol: "Nd", name: "Neodymium", atomic_mass: 144.242, category: "Lanthanide" },
    ElementInfo { z: 61, symbol: "Pm", name: "Promethium", atomic_mass: 145.0, category: "Lanthanide" },
    ElementInfo { z: 62, symbol: "Sm", name: "Samarium", atomic_mass: 150.36, category: "Lanthanide" },
    ElementInfo { z: 63, symbol: "Eu", name: "Europium", atomic_mass: 151.964, category: "Lanthanide" },
    ElementInfo { z: 64, symbol: "Gd", name: "Gadolinium", atomic_mass: 157.25, category: "Lanthanide" },
    ElementInfo { z: 65, symbol: "Tb", name: "Terbium", atomic_mass: 158.92535, category: "Lanthanide" },
    ElementInfo { z: 66, symbol: "Dy", name: "Dysprosium", atomic_mass: 162.500, category: "Lanthanide" },
    ElementInfo { z: 67, symbol: "Ho", name: "Holmium", atomic_mass: 164.93033, category: "Lanthanide" },
    ElementInfo { z: 68, symbol: "Er", name: "Erbium", atomic_mass: 167.259, category: "Lanthanide" },
    ElementInfo { z: 69, symbol: "Tm", name: "Thulium", atomic_mass: 168.93422, category: "Lanthanide" },
    ElementInfo { z: 70, symbol: "Yb", name: "Ytterbium", atomic_mass: 173.045, category: "Lanthanide" },
    ElementInfo { z: 71, symbol: "Lu", name: "Lutetium", atomic_mass: 174.9668, category: "Lanthanide" },
    ElementInfo { z: 72, symbol: "Hf", name: "Hafnium", atomic_mass: 178.49, category: "Transition Metal" },
    ElementInfo { z: 73, symbol: "Ta", name: "Tantalum", atomic_mass: 180.94788, category: "Transition Metal" },
    ElementInfo { z: 74, symbol: "W", name: "Tungsten", atomic_mass: 183.84, category: "Transition Metal" },
    ElementInfo { z: 75, symbol: "Re", name: "Rhenium", atomic_mass: 186.207, category: "Transition Metal" },
    ElementInfo { z: 76, symbol: "Os", name: "Osmium", atomic_mass: 190.23, category: "Transition Metal" },
    ElementInfo { z: 77, symbol: "Ir", name: "Iridium", atomic_mass: 192.217, category: "Transition Metal" },
    ElementInfo { z: 78, symbol: "Pt", name: "Platinum", atomic_mass: 195.084, category: "Transition Metal" },
    ElementInfo { z: 79, symbol: "Au", name: "Gold", atomic_mass: 196.966569, category: "Transition Metal" },
    ElementInfo { z: 80, symbol: "Hg", name: "Mercury", atomic_mass: 200.592, category: "Transition Metal" },
    ElementInfo { z: 81, symbol: "Tl", name: "Thallium", atomic_mass: 204.38, category: "Post-Transition" },
    ElementInfo { z: 82, symbol: "Pb", name: "Lead", atomic_mass: 207.2, category: "Post-Transition" },
    ElementInfo { z: 83, symbol: "Bi", name: "Bismuth", atomic_mass: 208.9804, category: "Post-Transition" },
    ElementInfo { z: 84, symbol: "Po", name: "Polonium", atomic_mass: 209.0, category: "Metalloid" },
    ElementInfo { z: 85, symbol: "At", name: "Astatine", atomic_mass: 210.0, category: "Halogen" },
    ElementInfo { z: 86, symbol: "Rn", name: "Radon", atomic_mass: 222.0, category: "Noble Gas" },
    ElementInfo { z: 87, symbol: "Fr", name: "Francium", atomic_mass: 223.0, category: "Alkali Metal" },
    ElementInfo { z: 88, symbol: "Ra", name: "Radium", atomic_mass: 226.0, category: "Alkaline Earth" },
    ElementInfo { z: 89, symbol: "Ac", name: "Actinium", atomic_mass: 227.0, category: "Actinide" },
    ElementInfo { z: 90, symbol: "Th", name: "Thorium", atomic_mass: 232.0377, category: "Actinide" },
    ElementInfo { z: 91, symbol: "Pa", name: "Protactinium", atomic_mass: 231.03588, category: "Actinide" },
    ElementInfo { z: 92, symbol: "U", name: "Uranium", atomic_mass: 238.02891, category: "Actinide" },
    ElementInfo { z: 93, symbol: "Np", name: "Neptunium", atomic_mass: 237.0, category: "Actinide" },
    ElementInfo { z: 94, symbol: "Pu", name: "Plutonium", atomic_mass: 244.0, category: "Actinide" },
    ElementInfo { z: 95, symbol: "Am", name: "Americium", atomic_mass: 243.0, category: "Actinide" },
    ElementInfo { z: 96, symbol: "Cm", name: "Curium", atomic_mass: 247.0, category: "Actinide" },
    ElementInfo { z: 97, symbol: "Bk", name: "Berkelium", atomic_mass: 247.0, category: "Actinide" },
    ElementInfo { z: 98, symbol: "Cf", name: "Californium", atomic_mass: 251.0, category: "Actinide" },
    ElementInfo { z: 99, symbol: "Es", name: "Einsteinium", atomic_mass: 252.0, category: "Actinide" },
    ElementInfo { z: 100, symbol: "Fm", name: "Fermium", atomic_mass: 257.0, category: "Actinide" },
    ElementInfo { z: 101, symbol: "Md", name: "Mendelevium", atomic_mass: 258.0, category: "Actinide" },
    ElementInfo { z: 102, symbol: "No", name: "Nobelium", atomic_mass: 259.0, category: "Actinide" },
    ElementInfo { z: 103, symbol: "Lr", name: "Lawrencium", atomic_mass: 266.0, category: "Actinide" },
    ElementInfo { z: 104, symbol: "Rf", name: "Rutherfordium", atomic_mass: 267.0, category: "Transition Metal" },
    ElementInfo { z: 105, symbol: "Db", name: "Dubnium", atomic_mass: 268.0, category: "Transition Metal" },
    ElementInfo { z: 106, symbol: "Sg", name: "Seaborgium", atomic_mass: 269.0, category: "Transition Metal" },
    ElementInfo { z: 107, symbol: "Bh", name: "Bohrium", atomic_mass: 270.0, category: "Transition Metal" },
    ElementInfo { z: 108, symbol: "Hs", name: "Hassium", atomic_mass: 277.0, category: "Transition Metal" },
    ElementInfo { z: 109, symbol: "Mt", name: "Meitnerium", atomic_mass: 278.0, category: "Transition Metal" },
    ElementInfo { z: 110, symbol: "Ds", name: "Darmstadtium", atomic_mass: 281.0, category: "Transition Metal" },
    ElementInfo { z: 111, symbol: "Rg", name: "Roentgenium", atomic_mass: 282.0, category: "Transition Metal" },
    ElementInfo { z: 112, symbol: "Cn", name: "Copernicium", atomic_mass: 285.0, category: "Transition Metal" },
    ElementInfo { z: 113, symbol: "Nh", name: "Nihonium", atomic_mass: 286.0, category: "Post-Transition" },
    ElementInfo { z: 114, symbol: "Fl", name: "Flerovium", atomic_mass: 289.0, category: "Post-Transition" },
    ElementInfo { z: 115, symbol: "Mc", name: "Moscovium", atomic_mass: 290.0, category: "Post-Transition" },
    ElementInfo { z: 116, symbol: "Lv", name: "Livermorium", atomic_mass: 293.0, category: "Post-Transition" },
    ElementInfo { z: 117, symbol: "Ts", name: "Tennessine", atomic_mass: 294.0, category: "Halogen" },
    ElementInfo { z: 118, symbol: "Og", name: "Oganesson", atomic_mass: 294.0, category: "Noble Gas" },
];

pub const WET_LAB_BUFFERS: &[BufferRecipe] = &[
    BufferRecipe { code: "PBS", name: "Phosphate-Buffered Saline (1x)", ph: 7.4, pka: 7.21, recipe_1l: "8.0 g NaCl, 0.2 g KCl, 1.44 g Na2HPO4, 0.24 g KH2PO4 in 1 L ddH2O", notes: "Autoclave 20 min at 121 °C; standard isotonic physiological wash." },
    BufferRecipe { code: "TBS", name: "Tris-Buffered Saline (1x)", ph: 7.6, pka: 8.06, recipe_1l: "6.05 g Tris base, 8.76 g NaCl; adjust to pH 7.6 with 1 M HCl", notes: "Preferred over PBS for phospho-antibody Western blots." },
    BufferRecipe { code: "TAE", name: "Tris-Acetate-EDTA (50x Stock)", ph: 8.3, pka: 8.06, recipe_1l: "242 g Tris base, 57.1 mL glacial acetic acid, 100 mL 0.5 M EDTA (pH 8.0)", notes: "Dilute 1:50 for agarose DNA gel electrophoresis (>1 kb fragments)." },
    BufferRecipe { code: "TBE", name: "Tris-Borate-EDTA (10x Stock)", ph: 8.3, pka: 8.06, recipe_1l: "108 g Tris base, 55 g boric acid, 40 mL 0.5 M EDTA (pH 8.0)", notes: "High buffering capacity for <1 kb DNA/RNA gels and sequencing." },
    BufferRecipe { code: "HEPES", name: "HEPES Buffer (1 M Stock)", ph: 7.4, pka: 7.55, recipe_1l: "238.3 g HEPES free acid in 800 mL ddH2O; adjust pH with NaOH; qs 1 L", notes: "Zwitterionic Good's buffer; filter-sterilize (0.22 µm), protect from light." },
    BufferRecipe { code: "MES", name: "MES Buffer (0.5 M Stock)", ph: 6.1, pka: 6.15, recipe_1l: "97.6 g MES monohydrate in 800 mL ddH2O; adjust pH with NaOH; qs 1 L", notes: "Acidic biological buffer (pH 5.5–6.7); low metal chelation." },
    BufferRecipe { code: "MOPS", name: "MOPS Running Buffer (10x)", ph: 7.0, pka: 7.20, recipe_1l: "41.8 g MOPS, 6.8 g sodium acetate·3H2O, 20 mL 0.5 M EDTA (pH 8.0)", notes: "Standard denaturing RNA formaldehyde gel running buffer." },
    BufferRecipe { code: "RIPA", name: "RIPA Lysis Buffer (1x)", ph: 7.4, pka: 8.06, recipe_1l: "50 mM Tris-HCl pH 7.4, 150 mM NaCl, 1% NP-40, 0.5% Na-deoxycholate, 0.1% SDS", notes: "Add protease/phosphatase inhibitors fresh on ice immediately before lysis." },
    BufferRecipe { code: "TE", name: "Tris-EDTA Storage Buffer (1x)", ph: 8.0, pka: 8.06, recipe_1l: "10 mL 1 M Tris-HCl (pH 8.0), 2 mL 0.5 M EDTA (pH 8.0) in 1 L ddH2O", notes: "Chelates Mg2+ to inhibit DNases during long-term DNA storage." },
    BufferRecipe { code: "LB", name: "Lysogeny Broth (Miller)", ph: 7.0, pka: 7.00, recipe_1l: "10 g tryptone, 5 g yeast extract, 10 g NaCl in 1 L ddH2O", notes: "Autoclave 20 min; cool to <55 °C before adding antibiotics." },
    BufferRecipe { code: "SSC", name: "Saline-Sodium Citrate (20x)", ph: 7.0, pka: 6.40, recipe_1l: "175.3 g NaCl, 88.2 g trisodium citrate·2H2O in 1 L ddH2O; pH 7.0", notes: "Stringency wash buffer for Northern/Southern/FISH hybridization." },
    BufferRecipe { code: "TRIS", name: "Tris-HCl Stock (1 M)", ph: 8.0, pka: 8.06, recipe_1l: "121.14 g Tris base in 800 mL ddH2O; adjust pH with conc. HCl; qs 1 L", notes: "Note temperature dependence: dpKa/dT = -0.028 / °C." },
    BufferRecipe { code: "CITRATE", name: "Sodium Citrate Buffer (0.1 M)", ph: 6.0, pka: 6.40, recipe_1l: "2.94 g trisodium citrate·2H2O in 1 L ddH2O; adjust to pH 6.0 with HCl", notes: "Heat-induced epitope retrieval (HIER) for FFPE immunohistochemistry." },
    BufferRecipe { code: "ACETATE", name: "Sodium Acetate (3 M)", ph: 5.2, pka: 4.76, recipe_1l: "408.1 g sodium acetate·3H2O in 800 mL ddH2O; adjust pH with glacial acetic acid", notes: "Use 0.1 volume with 2.5 volumes EtOH for nucleic acid precipitation." },
    BufferRecipe { code: "SDSPAGE", name: "Laemmli Running Buffer (10x)", ph: 8.3, pka: 8.06, recipe_1l: "30.3 g Tris base, 144.0 g glycine, 10.0 g SDS in 1 L ddH2O", notes: "Do not adjust pH with acid/base; natural pH ~8.3 when diluted to 1x." },
];

pub fn lookup_element(query: &str) -> Option<&'static ElementInfo> {
    let q = query.trim();
    if let Ok(z) = q.parse::<u8>() {
        return ELEMENTS.iter().find(|e| e.z == z);
    }
    let ql = q.to_lowercase();
    ELEMENTS
        .iter()
        .find(|e| e.symbol.eq_ignore_ascii_case(q) || e.name.to_lowercase() == ql)
}

pub fn lookup_buffer(query: &str) -> Option<&'static BufferRecipe> {
    let q = query.trim().to_lowercase();
    if q.len() < 2 {
        return None;
    }
    if let Some(exact) = WET_LAB_BUFFERS.iter().find(|b| b.code.to_lowercase() == q) {
        return Some(exact);
    }
    if q.len() >= 3 {
        return WET_LAB_BUFFERS.iter().find(|b| b.name.to_lowercase().contains(&q));
    }
    None
}

pub fn atomic_weight(symbol: &str) -> Option<f64> {
    ELEMENTS.iter().find(|e| e.symbol == symbol).map(|e| e.atomic_mass)
}

pub fn formula_molar_mass(formula: &str) -> Option<FormulaResult> {
    let normalized = formula
        .trim()
        .replace('·', ".")
        .replace('*', ".")
        .replace(' ', "");
    if normalized.is_empty() || normalized.len() > 2000 {
        return None;
    }
    let mut total: BTreeMap<String, usize> = BTreeMap::new();
    for seg in normalized.split('.') {
        let s = seg.trim();
        if s.is_empty() {
            continue;
        }
        let chars: Vec<char> = s.chars().collect();
        let mut idx = 0usize;
        let mut lead = 0usize;
        while idx < chars.len() && chars[idx].is_ascii_digit() {
            lead = lead.checked_mul(10)?.checked_add(chars[idx] as usize - '0' as usize)?;
            idx += 1;
        }
        let mult = if idx > 0 {
            if lead == 0 { return None; }
            lead
        } else {
            1
        };
        let parsed = parse_segment(&chars[idx..])?;
        for (k, v) in parsed {
            let scaled = v.checked_mul(mult)?;
            let entry = total.entry(k).or_insert(0);
            *entry = entry.checked_add(scaled)?;
        }
    }
    if total.is_empty() {
        return None;
    }
    let mut mass = 0.0;
    for (sym, cnt) in &total {
        mass += atomic_weight(sym)? * (*cnt as f64);
    }
    if !mass.is_finite() || mass <= 0.0 {
        return None;
    }
    let mut mass_percent = BTreeMap::new();
    for (sym, cnt) in &total {
        let contrib = atomic_weight(sym)? * (*cnt as f64);
        mass_percent.insert(sym.clone(), (contrib / mass) * 100.0);
    }
    Some(FormulaResult {
        formula: formula.trim().to_string(),
        molar_mass_g_mol: mass,
        composition: total,
        mass_percent,
    })
}

fn parse_segment(chars: &[char]) -> Option<BTreeMap<String, usize>> {
    let mut i = 0usize;
    let mut stack: Vec<(Option<char>, BTreeMap<String, usize>)> = vec![(None, BTreeMap::new())];
    let read_int = |idx: &mut usize| -> Option<usize> {
        let start = *idx;
        let mut v = 0usize;
        while *idx < chars.len() && chars[*idx].is_ascii_digit() {
            v = v.checked_mul(10)?.checked_add(chars[*idx] as usize - '0' as usize)?;
            *idx += 1;
        }
        if *idx == start {
            Some(1)
        } else if v == 0 {
            None
        } else {
            Some(v)
        }
    };
    while i < chars.len() {
        let ch = chars[i];
        if ch == '(' || ch == '[' {
            if stack.len() > 32 {
                return None;
            }
            stack.push((Some(ch), BTreeMap::new()));
            i += 1;
        } else if ch == ')' || ch == ']' {
            if stack.len() <= 1 {
                return None;
            }
            let expected = if ch == ')' { '(' } else { '[' };
            i += 1;
            let m = read_int(&mut i)?;
            let (opener, group) = stack.pop()?;
            if opener != Some(expected) {
                return None;
            }
            let top = &mut stack.last_mut()?.1;
            for (k, v) in group {
                let scaled = v.checked_mul(m)?;
                let entry = top.entry(k).or_insert(0);
                *entry = entry.checked_add(scaled)?;
            }
        } else if ch.is_ascii_uppercase() {
            let mut sym = String::new();
            sym.push(ch);
            i += 1;
            while i < chars.len() && chars[i].is_ascii_lowercase() {
                sym.push(chars[i]);
                i += 1;
            }
            atomic_weight(&sym)?;
            let cnt = read_int(&mut i)?;
            let top = &mut stack.last_mut()?.1;
            let entry = top.entry(sym).or_insert(0);
            *entry = entry.checked_add(cnt)?;
        } else {
            return None;
        }
    }
    if stack.len() == 1 {
        stack.pop().map(|(_, m)| m)
    } else {
        None
    }
}

/// Henderson-Hasselbalch: pH = pKa + log10([A-]/[HA])
pub fn henderson_hasselbalch(pka: f64, base_conc: f64, acid_conc: f64) -> Option<f64> {
    if !pka.is_finite() || !base_conc.is_finite() || !acid_conc.is_finite() || base_conc <= 0.0 || acid_conc <= 0.0 {
        return None;
    }
    let ph = pka + (base_conc / acid_conc).log10();
    ph.is_finite().then_some(ph)
}

/// Beer-Lambert Law: A = epsilon * path_cm * conc_molar -> returns concentration (M)
pub fn beer_lambert_conc(absorbance: f64, epsilon_m_cm: f64, path_cm: f64) -> Option<f64> {
    if !absorbance.is_finite() || !epsilon_m_cm.is_finite() || !path_cm.is_finite() || epsilon_m_cm <= 0.0 || path_cm <= 0.0 {
        return None;
    }
    let c = absorbance / (epsilon_m_cm * path_cm);
    c.is_finite().then_some(c)
}

/// Centrifuge RCF (x g) from rotor radius (cm) and RPM
pub fn rpm_to_rcf(radius_cm: f64, rpm: f64) -> f64 {
    1.118e-5 * radius_cm * rpm * rpm
}

/// Centrifuge RPM from rotor radius (cm) and RCF (x g)
pub fn rcf_to_rpm(radius_cm: f64, rcf: f64) -> Option<f64> {
    if !radius_cm.is_finite() || !rcf.is_finite() || radius_cm <= 0.0 || rcf < 0.0 {
        return None;
    }
    let rpm = (rcf / (1.118e-5 * radius_cm)).sqrt();
    rpm.is_finite().then_some(rpm)
}

/// Dilution solver C1 * V1 = C2 * V2 -> returns V1 (volume of stock needed)
pub fn dilution_v1(c1: f64, c2: f64, v2: f64) -> Option<f64> {
    if !c1.is_finite() || !c2.is_finite() || !v2.is_finite() || c1 <= 0.0 || c2 < 0.0 || v2 < 0.0 {
        return None;
    }
    let v1 = (c2 * v2) / c1;
    v1.is_finite().then_some(v1)
}

/// Gibbs free energy: dG = dH - T * dS (kJ/mol, K, kJ/(mol*K))
pub fn gibbs_free_energy(dh_kj: f64, temp_k: f64, ds_kj_k: f64) -> f64 {
    dh_kj - temp_k * ds_kj_k
}

/// Radioactive / first-order exponential decay: N(t) = N0 * (0.5)^(t / t_half)
pub fn exponential_decay(n0: f64, elapsed: f64, half_life: f64) -> Option<f64> {
    if !n0.is_finite() || !elapsed.is_finite() || !half_life.is_finite() || half_life <= 0.0 {
        return None;
    }
    let n = n0 * 0.5_f64.powf(elapsed / half_life);
    n.is_finite().then_some(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn periodic_table_has_all_118_elements() {
        assert_eq!(ELEMENTS.len(), 118);
        assert_eq!(lookup_element("Au").unwrap().z, 79);
        assert_eq!(lookup_element("118").unwrap().symbol, "Og");
    }

    #[test]
    fn hydrates_and_nested_groups_parse_accurately() {
        let cuso4 = formula_molar_mass("CuSO4·5H2O").unwrap();
        assert!((cuso4.molar_mass_g_mol - 249.68).abs() < 0.1);
        let caoh2 = formula_molar_mass("Ca(OH)2").unwrap();
        assert!((caoh2.molar_mass_g_mol - 74.093).abs() < 0.05);
        assert!(formula_molar_mass("C6H12O6").unwrap().molar_mass_g_mol > 180.0);
    }

    #[test]
    fn wet_lab_calculators_work() {
        assert!((henderson_hasselbalch(7.21, 1.0, 1.0).unwrap() - 7.21).abs() < 1e-9);
        assert!((dilution_v1(10.0, 1.0, 50.0).unwrap() - 5.0).abs() < 1e-9);
        let rcf = rpm_to_rcf(10.0, 10_000.0);
        let rpm = rcf_to_rpm(10.0, rcf).unwrap();
        assert!((rpm - 10_000.0).abs() < 1e-6);
    }
}
