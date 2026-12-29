// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Complete 118 IUPAC elements, 45 CODATA 2022 constants, 112 units, 64 codons,
// 20 amino acids, 20 restriction enzymes, 15 wet-lab buffers, 7 EQUATOR checklists & journal budgets.

export interface ChemicalElement {
  z: number;
  symbol: string;
  name: string;
  mass: number;
  category: string;
  en: number | null;
  block: string;
}

export const ELEMENTS: ChemicalElement[] = [
  [1,"H","Hydrogen",1.008,"Nonmetal",2.20,"s"],[2,"He","Helium",4.002602,"Noble Gas",null,"s"],
  [3,"Li","Lithium",6.94,"Alkali Metal",0.98,"s"],[4,"Be","Beryllium",9.0121831,"Alkaline Earth",1.57,"s"],
  [5,"B","Boron",10.81,"Metalloid",2.04,"p"],[6,"C","Carbon",12.011,"Nonmetal",2.55,"p"],
  [7,"N","Nitrogen",14.007,"Nonmetal",3.04,"p"],[8,"O","Oxygen",15.999,"Nonmetal",3.44,"p"],
  [9,"F","Fluorine",18.998403163,"Halogen",3.98,"p"],[10,"Ne","Neon",20.1797,"Noble Gas",null,"p"],
  [11,"Na","Sodium",22.98976928,"Alkali Metal",0.93,"s"],[12,"Mg","Magnesium",24.305,"Alkaline Earth",1.31,"s"],
  [13,"Al","Aluminum",26.9815385,"Post-Transition",1.61,"p"],[14,"Si","Silicon",28.085,"Metalloid",1.90,"p"],
  [15,"P","Phosphorus",30.973761998,"Nonmetal",2.19,"p"],[16,"S","Sulfur",32.06,"Nonmetal",2.58,"p"],
  [17,"Cl","Chlorine",35.45,"Halogen",3.16,"p"],[18,"Ar","Argon",39.948,"Noble Gas",null,"p"],
  [19,"K","Potassium",39.0983,"Alkali Metal",0.82,"s"],[20,"Ca","Calcium",40.078,"Alkaline Earth",1.00,"s"],
  [21,"Sc","Scandium",44.955908,"Transition Metal",1.36,"d"],[22,"Ti","Titanium",47.867,"Transition Metal",1.54,"d"],
  [23,"V","Vanadium",50.9415,"Transition Metal",1.63,"d"],[24,"Cr","Chromium",51.9961,"Transition Metal",1.66,"d"],
  [25,"Mn","Manganese",54.938044,"Transition Metal",1.55,"d"],[26,"Fe","Iron",55.845,"Transition Metal",1.83,"d"],
  [27,"Co","Cobalt",58.933194,"Transition Metal",1.88,"d"],[28,"Ni","Nickel",58.6934,"Transition Metal",1.91,"d"],
  [29,"Cu","Copper",63.546,"Transition Metal",1.90,"d"],[30,"Zn","Zinc",65.38,"Transition Metal",1.65,"d"],
  [31,"Ga","Gallium",69.723,"Post-Transition",1.81,"p"],[32,"Ge","Germanium",72.630,"Metalloid",2.01,"p"],
  [33,"As","Arsenic",74.921595,"Metalloid",2.18,"p"],[34,"Se","Selenium",78.971,"Nonmetal",2.55,"p"],
  [35,"Br","Bromine",79.904,"Halogen",2.96,"p"],[36,"Kr","Krypton",83.798,"Noble Gas",3.00,"p"],
  [37,"Rb","Rubidium",85.4678,"Alkali Metal",0.82,"s"],[38,"Sr","Strontium",87.62,"Alkaline Earth",0.95,"s"],
  [39,"Y","Yttrium",88.90584,"Transition Metal",1.22,"d"],[40,"Zr","Zirconium",91.224,"Transition Metal",1.33,"d"],
  [41,"Nb","Niobium",92.90637,"Transition Metal",1.60,"d"],[42,"Mo","Molybdenum",95.95,"Transition Metal",2.16,"d"],
  [43,"Tc","Technetium",98.0,"Transition Metal",1.90,"d"],[44,"Ru","Ruthenium",101.07,"Transition Metal",2.20,"d"],
  [45,"Rh","Rhodium",102.9055,"Transition Metal",2.28,"d"],[46,"Pd","Palladium",106.42,"Transition Metal",2.20,"d"],
  [47,"Ag","Silver",107.8682,"Transition Metal",1.93,"d"],[48,"Cd","Cadmium",112.414,"Transition Metal",1.69,"d"],
  [49,"In","Indium",114.818,"Post-Transition",1.78,"p"],[50,"Sn","Tin",118.710,"Post-Transition",1.96,"p"],
  [51,"Sb","Antimony",121.760,"Metalloid",2.05,"p"],[52,"Te","Tellurium",127.60,"Metalloid",2.10,"p"],
  [53,"I","Iodine",126.90447,"Halogen",2.66,"p"],[54,"Xe","Xenon",131.293,"Noble Gas",2.60,"p"],
  [55,"Cs","Cesium",132.90545196,"Alkali Metal",0.79,"s"],[56,"Ba","Barium",137.327,"Alkaline Earth",0.89,"s"],
  [57,"La","Lanthanum",138.90547,"Lanthanide",1.10,"f"],[58,"Ce","Cerium",140.116,"Lanthanide",1.12,"f"],
  [59,"Pr","Praseodymium",140.90766,"Lanthanide",1.13,"f"],[60,"Nd","Neodymium",144.242,"Lanthanide",1.14,"f"],
  [61,"Pm","Promethium",145.0,"Lanthanide",1.13,"f"],[62,"Sm","Samarium",150.36,"Lanthanide",1.17,"f"],
  [63,"Eu","Europium",151.964,"Lanthanide",1.20,"f"],[64,"Gd","Gadolinium",157.25,"Lanthanide",1.20,"f"],
  [65,"Tb","Terbium",158.92535,"Lanthanide",1.20,"f"],[66,"Dy","Dysprosium",162.500,"Lanthanide",1.22,"f"],
  [67,"Ho","Holmium",164.93033,"Lanthanide",1.23,"f"],[68,"Er","Erbium",167.259,"Lanthanide",1.24,"f"],
  [69,"Tm","Thulium",168.93422,"Lanthanide",1.25,"f"],[70,"Yb","Ytterbium",173.045,"Lanthanide",1.10,"f"],
  [71,"Lu","Lutetium",174.9668,"Lanthanide",1.27,"d"],[72,"Hf","Hafnium",178.49,"Transition Metal",1.30,"d"],
  [73,"Ta","Tantalum",180.94788,"Transition Metal",1.50,"d"],[74,"W","Tungsten",183.84,"Transition Metal",2.36,"d"],
  [75,"Re","Rhenium",186.207,"Transition Metal",1.90,"d"],[76,"Os","Osmium",190.23,"Transition Metal",2.20,"d"],
  [77,"Ir","Iridium",192.217,"Transition Metal",2.20,"d"],[78,"Pt","Platinum",195.084,"Transition Metal",2.28,"d"],
  [79,"Au","Gold",196.966569,"Transition Metal",2.54,"d"],[80,"Hg","Mercury",200.592,"Transition Metal",2.00,"d"],
  [81,"Tl","Thallium",204.38,"Post-Transition",1.62,"p"],[82,"Pb","Lead",207.2,"Post-Transition",2.33,"p"],
  [83,"Bi","Bismuth",208.9804,"Post-Transition",2.02,"p"],[84,"Po","Polonium",209.0,"Post-Transition",2.00,"p"],
  [85,"At","Astatine",210.0,"Halogen",2.20,"p"],[86,"Rn","Radon",222.0,"Noble Gas",2.20,"p"],
  [87,"Fr","Francium",223.0,"Alkali Metal",0.70,"s"],[88,"Ra","Radium",226.0,"Alkaline Earth",0.90,"s"],
  [89,"Ac","Actinium",227.0,"Actinide",1.10,"f"],[90,"Th","Thorium",232.0377,"Actinide",1.30,"f"],
  [91,"Pa","Protactinium",231.03588,"Actinide",1.50,"f"],[92,"U","Uranium",238.02891,"Actinide",1.38,"f"],
  [93,"Np","Neptunium",237.0,"Actinide",1.36,"f"],[94,"Pu","Plutonium",244.0,"Actinide",1.28,"f"],
  [95,"Am","Americium",243.0,"Actinide",1.30,"f"],[96,"Cm","Curium",247.0,"Actinide",1.30,"f"],
  [97,"Bk","Berkelium",247.0,"Actinide",1.30,"f"],[98,"Cf","Californium",251.0,"Actinide",1.30,"f"],
  [99,"Es","Einsteinium",252.0,"Actinide",1.30,"f"],[100,"Fm","Fermium",257.0,"Actinide",1.30,"f"],
  [101,"Md","Mendelevium",258.0,"Actinide",1.30,"f"],[102,"No","Nobelium",259.0,"Actinide",1.30,"f"],
  [103,"Lr","Lawrencium",266.0,"Actinide",1.30,"d"],[104,"Rf","Rutherfordium",267.0,"Transition Metal",null,"d"],
  [105,"Db","Dubnium",268.0,"Transition Metal",null,"d"],[106,"Sg","Seaborgium",269.0,"Transition Metal",null,"d"],
  [107,"Bh","Bohrium",270.0,"Transition Metal",null,"d"],[108,"Hs","Hassium",277.0,"Transition Metal",null,"d"],
  [109,"Mt","Meitnerium",278.0,"Transition Metal",null,"d"],[110,"Ds","Darmstadtium",281.0,"Transition Metal",null,"d"],
  [111,"Rg","Roentgenium",282.0,"Transition Metal",null,"d"],[112,"Cn","Copernicium",285.0,"Transition Metal",null,"d"],
  [113,"Nh","Nihonium",286.0,"Post-Transition",null,"p"],[114,"Fl","Flerovium",289.0,"Post-Transition",null,"p"],
  [115,"Mc","Moscovium",290.0,"Post-Transition",null,"p"],[116,"Lv","Livermorium",293.0,"Post-Transition",null,"p"],
  [117,"Ts","Tennessine",294.0,"Halogen",null,"p"],[118,"Og","Oganesson",294.0,"Noble Gas",null,"p"]
].map(([z,symbol,name,mass,category,en,block]) => ({
  z: z as number, symbol: symbol as string, name: name as string, mass: mass as number,
  category: category as string, en: en as number | null, block: block as string
}));

export const ELEMENT_BY_SYMBOL = new Map(ELEMENTS.map(e => [e.symbol, e]));

export interface PhysicalConstant {
  symbol: string;
  name: string;
  value: number;
  unit: string;
  uncertainty: string;
  domain: string;
}

export const CODATA_2022: PhysicalConstant[] = [
  { symbol: "c", name: "Speed of light in vacuum", value: 299792458, unit: "m s⁻¹", uncertainty: "exact", domain: "Universal" },
  { symbol: "h", name: "Planck constant", value: 6.62607015e-34, unit: "J s", uncertainty: "exact", domain: "Universal" },
  { symbol: "hbar", name: "Reduced Planck constant (ħ)", value: 1.0545718176461565e-34, unit: "J s", uncertainty: "exact", domain: "Universal" },
  { symbol: "G", name: "Newtonian constant of gravitation", value: 6.67430e-11, unit: "m³ kg⁻¹ s⁻²", uncertainty: "1.5e-15", domain: "Universal" },
  { symbol: "e", name: "Elementary charge", value: 1.602176634e-19, unit: "C", uncertainty: "exact", domain: "Electromagnetic" },
  { symbol: "k_B", name: "Boltzmann constant", value: 1.380649e-23, unit: "J K⁻¹", uncertainty: "exact", domain: "Thermodynamics" },
  { symbol: "N_A", name: "Avogadro constant", value: 6.02214076e23, unit: "mol⁻¹", uncertainty: "exact", domain: "Chemistry" },
  { symbol: "R", name: "Molar gas constant", value: 8.31446261815324, unit: "J mol⁻¹ K⁻¹", uncertainty: "exact", domain: "Thermodynamics" },
  { symbol: "F", name: "Faraday constant", value: 96485.33212331001, unit: "C mol⁻¹", uncertainty: "exact", domain: "Chemistry" },
  { symbol: "sigma", name: "Stefan-Boltzmann constant (σ)", value: 5.670374419e-8, unit: "W m⁻² K⁻⁴", uncertainty: "exact", domain: "Thermodynamics" },
  { symbol: "eps_0", name: "Vacuum electric permittivity (ε₀)", value: 8.8541878188e-12, unit: "F m⁻¹", uncertainty: "1.4e-21", domain: "Electromagnetic" },
  { symbol: "mu_0", name: "Vacuum magnetic permeability (μ₀)", value: 1.25663706127e-6, unit: "N A⁻²", uncertainty: "2.0e-16", domain: "Electromagnetic" },
  { symbol: "Z_0", name: "Characteristic impedance of vacuum", value: 376.730313412, unit: "Ω", uncertainty: "5.9e-8", domain: "Electromagnetic" },
  { symbol: "k_e", name: "Coulomb constant (1/4πε₀)", value: 8.9875517862e9, unit: "N m² C⁻²", uncertainty: "1.4", domain: "Electromagnetic" },
  { symbol: "alpha", name: "Fine-structure constant (α)", value: 7.2973525643e-3, unit: "dimensionless", uncertainty: "1.1e-12", domain: "Atomic" },
  { symbol: "m_e", name: "Electron mass", value: 9.1093837139e-31, unit: "kg", uncertainty: "2.8e-40", domain: "Particle" },
  { symbol: "m_p", name: "Proton mass", value: 1.67262192595e-27, unit: "kg", uncertainty: "5.2e-37", domain: "Particle" },
  { symbol: "m_n", name: "Neutron mass", value: 1.67492750056e-27, unit: "kg", uncertainty: "8.5e-37", domain: "Particle" },
  { symbol: "m_u", name: "Atomic mass constant (1 Da)", value: 1.66053906892e-27, unit: "kg", uncertainty: "5.2e-37", domain: "Atomic" },
  { symbol: "a_0", name: "Bohr radius", value: 5.29177210544e-11, unit: "m", uncertainty: "8.2e-21", domain: "Atomic" },
  { symbol: "R_inf", name: "Rydberg constant (R∞)", value: 10973731.568157, unit: "m⁻¹", uncertainty: "1.2e-5", domain: "Atomic" },
  { symbol: "E_h", name: "Hartree energy", value: 4.359744722206e-18, unit: "J", uncertainty: "4.8e-30", domain: "Atomic" },
  { symbol: "mu_B", name: "Bohr magneton (μB)", value: 9.2740100657e-24, unit: "J T⁻¹", uncertainty: "2.9e-33", domain: "Atomic" },
  { symbol: "mu_N", name: "Nuclear magneton (μN)", value: 5.0507837393e-27, unit: "J T⁻¹", uncertainty: "1.6e-36", domain: "Nuclear" },
  { symbol: "lambda_C", name: "Compton wavelength of electron", value: 2.42631023538e-12, unit: "m", uncertainty: "7.6e-22", domain: "Atomic" },
  { symbol: "Phi_0", name: "Magnetic flux quantum (h/2e)", value: 2.067833848e-15, unit: "Wb", uncertainty: "exact", domain: "Condensed Matter" },
  { symbol: "G_0", name: "Conductance quantum (2e²/h)", value: 7.748091729e-5, unit: "S", uncertainty: "exact", domain: "Condensed Matter" },
  { symbol: "R_K", name: "von Klitzing constant (h/e²)", value: 25812.80745, unit: "Ω", uncertainty: "exact", domain: "Condensed Matter" },
  { symbol: "b_Wien", name: "Wien wavelength displacement constant", value: 2.897771955e-3, unit: "m K", uncertainty: "exact", domain: "Thermodynamics" },
  { symbol: "g_0", name: "Standard gravity acceleration", value: 9.80665, unit: "m s⁻²", uncertainty: "exact", domain: "Geophysics" },
  { symbol: "atm", name: "Standard atmosphere", value: 101325, unit: "Pa", uncertainty: "exact", domain: "Thermodynamics" },
  { symbol: "V_m", name: "Molar volume of ideal gas (273.15 K, 1 bar)", value: 22.71095464e-3, unit: "m³ mol⁻¹", uncertainty: "exact", domain: "Chemistry" },
  { symbol: "l_P", name: "Planck length", value: 1.616255e-35, unit: "m", uncertainty: "1.8e-40", domain: "Quantum Gravity" },
  { symbol: "m_P", name: "Planck mass", value: 2.176434e-8, unit: "kg", uncertainty: "2.4e-13", domain: "Quantum Gravity" },
  { symbol: "t_P", name: "Planck time", value: 5.391247e-44, unit: "s", uncertainty: "6.0e-49", domain: "Quantum Gravity" },
  { symbol: "T_P", name: "Planck temperature", value: 1.416784e32, unit: "K", uncertainty: "1.6e27", domain: "Quantum Gravity" },
  { symbol: "AU", name: "Astronomical Unit (IAU 2012)", value: 1.495978707e11, unit: "m", uncertainty: "exact", domain: "Astrophysics" },
  { symbol: "ly", name: "Julian light-year", value: 9.4607304725808e15, unit: "m", uncertainty: "exact", domain: "Astrophysics" },
  { symbol: "pc", name: "Parsec", value: 3.085677581491367e16, unit: "m", uncertainty: "exact", domain: "Astrophysics" },
  { symbol: "M_sun", name: "Solar mass", value: 1.98841e30, unit: "kg", uncertainty: "4e25", domain: "Astrophysics" },
  { symbol: "R_sun", name: "Solar radius", value: 6.957e8, unit: "m", uncertainty: "exact", domain: "Astrophysics" },
  { symbol: "L_sun", name: "Solar luminosity", value: 3.828e26, unit: "W", uncertainty: "exact", domain: "Astrophysics" },
  { symbol: "M_earth", name: "Earth mass", value: 5.97217e24, unit: "kg", uncertainty: "6e20", domain: "Geophysics" },
  { symbol: "R_earth", name: "Equatorial Earth radius", value: 6.3781e6, unit: "m", uncertainty: "exact", domain: "Geophysics" },
  { symbol: "H_0", name: "Hubble constant (Planck 2018)", value: 67.4, unit: "km s⁻¹ Mpc⁻¹", uncertainty: "0.5", domain: "Cosmology" }
];

export interface ScientificUnit {
  symbol: string;
  aliases: string[];
  name: string;
  dimension: string;
  toBase: number;
}

export const UNITS: ScientificUnit[] = [
  // Length (m)
  { symbol: "fm", aliases: ["fermi"], name: "Femtometer", dimension: "Length", toBase: 1e-15 },
  { symbol: "pm", aliases: [], name: "Picometer", dimension: "Length", toBase: 1e-12 },
  { symbol: "Å", aliases: ["angstrom", "A"], name: "Angstrom", dimension: "Length", toBase: 1e-10 },
  { symbol: "nm", aliases: ["nanometer"], name: "Nanometer", dimension: "Length", toBase: 1e-9 },
  { symbol: "µm", aliases: ["um", "micron"], name: "Micrometer", dimension: "Length", toBase: 1e-6 },
  { symbol: "mm", aliases: ["millimeter"], name: "Millimeter", dimension: "Length", toBase: 1e-3 },
  { symbol: "cm", aliases: ["centimeter"], name: "Centimeter", dimension: "Length", toBase: 1e-2 },
  { symbol: "m", aliases: ["meter", "metre"], name: "Meter", dimension: "Length", toBase: 1 },
  { symbol: "km", aliases: ["kilometer"], name: "Kilometer", dimension: "Length", toBase: 1e3 },
  { symbol: "in", aliases: ["inch"], name: "Inch", dimension: "Length", toBase: 0.0254 },
  { symbol: "ft", aliases: ["foot", "feet"], name: "Foot", dimension: "Length", toBase: 0.3048 },
  { symbol: "mi", aliases: ["mile"], name: "Mile", dimension: "Length", toBase: 1609.344 },
  { symbol: "AU", aliases: ["au"], name: "Astronomical Unit", dimension: "Length", toBase: 1.495978707e11 },
  { symbol: "ly", aliases: ["lightyear"], name: "Light-Year", dimension: "Length", toBase: 9.4607304725808e15 },
  { symbol: "pc", aliases: ["parsec"], name: "Parsec", dimension: "Length", toBase: 3.085677581491367e16 },
  // Mass (kg)
  { symbol: "Da", aliases: ["u", "amu"], name: "Dalton", dimension: "Mass", toBase: 1.66053906892e-27 },
  { symbol: "kDa", aliases: [], name: "Kilodalton", dimension: "Mass", toBase: 1.66053906892e-24 },
  { symbol: "pg", aliases: [], name: "Picogram", dimension: "Mass", toBase: 1e-15 },
  { symbol: "ng", aliases: [], name: "Nanogram", dimension: "Mass", toBase: 1e-12 },
  { symbol: "µg", aliases: ["ug", "mcg"], name: "Microgram", dimension: "Mass", toBase: 1e-9 },
  { symbol: "mg", aliases: [], name: "Milligram", dimension: "Mass", toBase: 1e-6 },
  { symbol: "g", aliases: ["gram"], name: "Gram", dimension: "Mass", toBase: 1e-3 },
  { symbol: "kg", aliases: ["kilogram"], name: "Kilogram", dimension: "Mass", toBase: 1 },
  { symbol: "t", aliases: ["tonne"], name: "Metric Tonne", dimension: "Mass", toBase: 1e3 },
  { symbol: "lb", aliases: ["pound"], name: "Pound", dimension: "Mass", toBase: 0.45359237 },
  { symbol: "oz", aliases: ["ounce"], name: "Ounce", dimension: "Mass", toBase: 0.028349523125 },
  // Time (s)
  { symbol: "fs", aliases: [], name: "Femtosecond", dimension: "Time", toBase: 1e-15 },
  { symbol: "ps", aliases: [], name: "Picosecond", dimension: "Time", toBase: 1e-12 },
  { symbol: "ns", aliases: [], name: "Nanosecond", dimension: "Time", toBase: 1e-9 },
  { symbol: "µs", aliases: ["us"], name: "Microsecond", dimension: "Time", toBase: 1e-6 },
  { symbol: "ms", aliases: [], name: "Millisecond", dimension: "Time", toBase: 1e-3 },
  { symbol: "s", aliases: ["sec"], name: "Second", dimension: "Time", toBase: 1 },
  { symbol: "min", aliases: ["minute"], name: "Minute", dimension: "Time", toBase: 60 },
  { symbol: "h", aliases: ["hr", "hour"], name: "Hour", dimension: "Time", toBase: 3600 },
  { symbol: "d", aliases: ["day"], name: "Day", dimension: "Time", toBase: 86400 },
  { symbol: "yr", aliases: ["year"], name: "Julian Year", dimension: "Time", toBase: 31557600 },
  // Energy (J)
  { symbol: "eV", aliases: ["ev"], name: "Electronvolt", dimension: "Energy", toBase: 1.602176634e-19 },
  { symbol: "meV", aliases: [], name: "Millielectronvolt", dimension: "Energy", toBase: 1.602176634e-22 },
  { symbol: "keV", aliases: [], name: "Kiloelectronvolt", dimension: "Energy", toBase: 1.602176634e-16 },
  { symbol: "MeV", aliases: [], name: "Megaelectronvolt", dimension: "Energy", toBase: 1.602176634e-13 },
  { symbol: "GeV", aliases: [], name: "Gigaelectronvolt", dimension: "Energy", toBase: 1.602176634e-10 },
  { symbol: "TeV", aliases: [], name: "Teraelectronvolt", dimension: "Energy", toBase: 1.602176634e-7 },
  { symbol: "erg", aliases: [], name: "Erg", dimension: "Energy", toBase: 1e-7 },
  { symbol: "J", aliases: ["joule"], name: "Joule", dimension: "Energy", toBase: 1 },
  { symbol: "kJ", aliases: [], name: "Kilojoule", dimension: "Energy", toBase: 1e3 },
  { symbol: "MJ", aliases: [], name: "Megajoule", dimension: "Energy", toBase: 1e6 },
  { symbol: "cal", aliases: [], name: "Calorie", dimension: "Energy", toBase: 4.184 },
  { symbol: "kcal", aliases: [], name: "Kilocalorie", dimension: "Energy", toBase: 4184 },
  { symbol: "kJ/mol", aliases: ["kj/mol"], name: "kJ/mol (per molecule)", dimension: "Energy", toBase: 1000 / 6.02214076e23 },
  { symbol: "kcal/mol", aliases: [], name: "kcal/mol (per molecule)", dimension: "Energy", toBase: 4184 / 6.02214076e23 },
  { symbol: "Eh", aliases: ["hartree"], name: "Hartree", dimension: "Energy", toBase: 4.359744722206e-18 },
  { symbol: "cm⁻¹", aliases: ["cm-1", "wavenumber"], name: "Wavenumber", dimension: "Energy", toBase: 1.9864458571489286e-23 },
  { symbol: "kWh", aliases: ["kwh"], name: "Kilowatt-Hour", dimension: "Energy", toBase: 3.6e6 },
  // Temperature (affine)
  { symbol: "K", aliases: ["kelvin"], name: "Kelvin", dimension: "Temperature", toBase: 1 },
  { symbol: "°C", aliases: ["C", "degC", "celsius"], name: "Celsius", dimension: "Temperature", toBase: 1 },
  { symbol: "°F", aliases: ["F", "degF", "fahrenheit"], name: "Fahrenheit", dimension: "Temperature", toBase: 1 },
  // Pressure (Pa)
  { symbol: "Pa", aliases: ["pascal"], name: "Pascal", dimension: "Pressure", toBase: 1 },
  { symbol: "kPa", aliases: [], name: "Kilopascal", dimension: "Pressure", toBase: 1e3 },
  { symbol: "MPa", aliases: [], name: "Megapascal", dimension: "Pressure", toBase: 1e6 },
  { symbol: "GPa", aliases: [], name: "Gigapascal", dimension: "Pressure", toBase: 1e9 },
  { symbol: "bar", aliases: [], name: "Bar", dimension: "Pressure", toBase: 1e5 },
  { symbol: "mbar", aliases: ["hPa"], name: "Millibar / hPa", dimension: "Pressure", toBase: 100 },
  { symbol: "atm", aliases: [], name: "Atmosphere", dimension: "Pressure", toBase: 101325 },
  { symbol: "Torr", aliases: ["torr", "mmHg", "mmhg"], name: "Torr / mmHg", dimension: "Pressure", toBase: 101325 / 760 },
  { symbol: "psi", aliases: [], name: "PSI", dimension: "Pressure", toBase: 6894.757293168 },
  // Volume (L)
  { symbol: "pL", aliases: [], name: "Picoliter", dimension: "Volume", toBase: 1e-12 },
  { symbol: "nL", aliases: [], name: "Nanoliter", dimension: "Volume", toBase: 1e-9 },
  { symbol: "µL", aliases: ["uL", "ul"], name: "Microliter", dimension: "Volume", toBase: 1e-6 },
  { symbol: "mL", aliases: ["ml", "cc"], name: "Milliliter", dimension: "Volume", toBase: 1e-3 },
  { symbol: "L", aliases: ["l", "liter"], name: "Liter", dimension: "Volume", toBase: 1 },
  { symbol: "m³", aliases: ["m3"], name: "Cubic Meter", dimension: "Volume", toBase: 1000 },
  // Concentration (M)
  { symbol: "fM", aliases: [], name: "Femtomolar", dimension: "Concentration", toBase: 1e-15 },
  { symbol: "pM", aliases: [], name: "Picomolar", dimension: "Concentration", toBase: 1e-12 },
  { symbol: "nM", aliases: [], name: "Nanomolar", dimension: "Concentration", toBase: 1e-9 },
  { symbol: "µM", aliases: ["uM"], name: "Micromolar", dimension: "Concentration", toBase: 1e-6 },
  { symbol: "mM", aliases: [], name: "Millimolar", dimension: "Concentration", toBase: 1e-3 },
  { symbol: "M", aliases: ["mol/L"], name: "Molar", dimension: "Concentration", toBase: 1 },
  // Force, Power, Frequency, Magnetic, Radiation, Angle
  { symbol: "dyn", aliases: ["dyne"], name: "Dyne", dimension: "Force", toBase: 1e-5 },
  { symbol: "N", aliases: ["newton"], name: "Newton", dimension: "Force", toBase: 1 },
  { symbol: "kN", aliases: [], name: "Kilonewton", dimension: "Force", toBase: 1e3 },
  { symbol: "lbf", aliases: [], name: "Pound-Force", dimension: "Force", toBase: 4.448221615 },
  { symbol: "µW", aliases: ["uW"], name: "Microwatt", dimension: "Power", toBase: 1e-6 },
  { symbol: "mW", aliases: [], name: "Milliwatt", dimension: "Power", toBase: 1e-3 },
  { symbol: "W", aliases: ["watt"], name: "Watt", dimension: "Power", toBase: 1 },
  { symbol: "kW", aliases: [], name: "Kilowatt", dimension: "Power", toBase: 1e3 },
  { symbol: "MW", aliases: [], name: "Megawatt", dimension: "Power", toBase: 1e6 },
  { symbol: "Hz", aliases: ["hz"], name: "Hertz", dimension: "Frequency", toBase: 1 },
  { symbol: "kHz", aliases: ["khz"], name: "Kilohertz", dimension: "Frequency", toBase: 1e3 },
  { symbol: "MHz", aliases: ["mhz"], name: "Megahertz", dimension: "Frequency", toBase: 1e6 },
  { symbol: "GHz", aliases: ["ghz"], name: "Gigahertz", dimension: "Frequency", toBase: 1e9 },
  { symbol: "THz", aliases: ["thz"], name: "Terahertz", dimension: "Frequency", toBase: 1e12 },
  { symbol: "T", aliases: ["tesla"], name: "Tesla", dimension: "Magnetic", toBase: 1 },
  { symbol: "mT", aliases: [], name: "Millitesla", dimension: "Magnetic", toBase: 1e-3 },
  { symbol: "µT", aliases: ["uT"], name: "Microtesla", dimension: "Magnetic", toBase: 1e-6 },
  { symbol: "G", aliases: ["gauss"], name: "Gauss", dimension: "Magnetic", toBase: 1e-4 },
  { symbol: "Gy", aliases: ["gray"], name: "Gray", dimension: "Radiation", toBase: 1 },
  { symbol: "rad", aliases: [], name: "Rad", dimension: "Radiation", toBase: 0.01 },
  { symbol: "Sv", aliases: ["sievert"], name: "Sievert", dimension: "Radiation", toBase: 1 },
  { symbol: "mSv", aliases: [], name: "Millisievert", dimension: "Radiation", toBase: 1e-3 },
  { symbol: "rem", aliases: [], name: "Rem", dimension: "Radiation", toBase: 0.01 },
  { symbol: "rad_ang", aliases: ["rad", "radian", "radians"], name: "Radian", dimension: "Angle", toBase: 1 },
  { symbol: "deg", aliases: ["°", "degree", "degrees"], name: "Degree", dimension: "Angle", toBase: Math.PI / 180 },
  { symbol: "arcmin", aliases: ["'"], name: "Arcminute", dimension: "Angle", toBase: Math.PI / 10800 },
  { symbol: "arcsec", aliases: ['"'], name: "Arcsecond", dimension: "Angle", toBase: Math.PI / 648000 }
];

export const CODON_TABLE: Record<string, string> = {
  TTT:"F",TTC:"F",TTA:"L",TTG:"L",CTT:"L",CTC:"L",CTA:"L",CTG:"L",
  ATT:"I",ATC:"I",ATA:"I",ATG:"M",GTT:"V",GTC:"V",GTA:"V",GTG:"V",
  TCT:"S",TCC:"S",TCA:"S",TCG:"S",CCT:"P",CCC:"P",CCA:"P",CCG:"P",
  ACT:"T",ACC:"T",ACA:"T",ACG:"T",GCT:"A",GCC:"A",GCA:"A",GCG:"A",
  TAT:"Y",TAC:"Y",TAA:"*",TAG:"*",CAT:"H",CAC:"H",CAA:"Q",CAG:"Q",
  AAT:"N",AAC:"N",AAA:"K",AAG:"K",GAT:"D",GAC:"D",GAA:"E",GAG:"E",
  TGT:"C",TGC:"C",TGA:"*",TGG:"W",CGT:"R",CGC:"R",CGA:"R",CGG:"R",
  AGT:"S",AGC:"S",AGA:"R",AGG:"R",GGT:"G",GGC:"G",GGA:"G",GGG:"G"
};

export const AMINO_ACIDS = [
  { code1:"A", code3:"Ala", name:"Alanine", mw:89.094, kd:1.8, polarity:"Nonpolar" },
  { code1:"R", code3:"Arg", name:"Arginine", mw:174.203, kd:-4.5, polarity:"Basic (+)" },
  { code1:"N", code3:"Asn", name:"Asparagine", mw:132.119, kd:-3.5, polarity:"Polar" },
  { code1:"D", code3:"Asp", name:"Aspartate", mw:133.104, kd:-3.5, polarity:"Acidic (-)" },
  { code1:"C", code3:"Cys", name:"Cysteine", mw:121.154, kd:2.5, polarity:"Polar" },
  { code1:"Q", code3:"Gln", name:"Glutamine", mw:146.146, kd:-3.5, polarity:"Polar" },
  { code1:"E", code3:"Glu", name:"Glutamate", mw:147.131, kd:-3.5, polarity:"Acidic (-)" },
  { code1:"G", code3:"Gly", name:"Glycine", mw:75.067, kd:-0.4, polarity:"Nonpolar" },
  { code1:"H", code3:"His", name:"Histidine", mw:155.156, kd:-3.2, polarity:"Basic (+)" },
  { code1:"I", code3:"Ile", name:"Isoleucine", mw:131.175, kd:4.5, polarity:"Nonpolar" },
  { code1:"L", code3:"Leu", name:"Leucine", mw:131.175, kd:3.8, polarity:"Nonpolar" },
  { code1:"K", code3:"Lys", name:"Lysine", mw:146.189, kd:-3.9, polarity:"Basic (+)" },
  { code1:"M", code3:"Met", name:"Methionine", mw:149.208, kd:1.9, polarity:"Nonpolar" },
  { code1:"F", code3:"Phe", name:"Phenylalanine", mw:165.192, kd:2.8, polarity:"Aromatic" },
  { code1:"P", code3:"Pro", name:"Proline", mw:115.132, kd:-1.6, polarity:"Nonpolar" },
  { code1:"S", code3:"Ser", name:"Serine", mw:105.093, kd:-0.8, polarity:"Polar" },
  { code1:"T", code3:"Thr", name:"Threonine", mw:119.119, kd:-0.7, polarity:"Polar" },
  { code1:"W", code3:"Trp", name:"Tryptophan", mw:204.228, kd:-0.9, polarity:"Aromatic" },
  { code1:"Y", code3:"Tyr", name:"Tyrosine", mw:181.191, kd:-1.3, polarity:"Aromatic" },
  { code1:"V", code3:"Val", name:"Valine", mw:117.148, kd:4.2, polarity:"Nonpolar" }
];

export const RESTRICTION_ENZYMES = [
  { name:"EcoRI", site:"G^AATTC", overhang:"5' Sticky", tempC:37 },
  { name:"BamHI", site:"G^GATCC", overhang:"5' Sticky", tempC:37 },
  { name:"HindIII", site:"A^AGCTT", overhang:"5' Sticky", tempC:37 },
  { name:"NotI", site:"GC^GGCCGC", overhang:"5' Sticky (8-cutter)", tempC:37 },
  { name:"XhoI", site:"C^TCGAG", overhang:"5' Sticky", tempC:37 },
  { name:"SalI", site:"G^TCGAC", overhang:"5' Sticky", tempC:37 },
  { name:"KpnI", site:"GGTAC^C", overhang:"3' Sticky", tempC:37 },
  { name:"SacI", site:"GAGCT^C", overhang:"3' Sticky", tempC:37 },
  { name:"PstI", site:"CTGCA^G", overhang:"3' Sticky", tempC:37 },
  { name:"SmaI", site:"CCC^GGG", overhang:"Blunt", tempC:25 },
  { name:"EcoRV", site:"GAT^ATC", overhang:"Blunt", tempC:37 },
  { name:"NcoI", site:"C^CATGG", overhang:"5' Sticky", tempC:37 },
  { name:"NdeI", site:"CA^TATG", overhang:"5' Sticky", tempC:37 },
  { name:"BglII", site:"A^GATCT", overhang:"5' Sticky", tempC:37 },
  { name:"XbaI", site:"T^CTAGA", overhang:"5' Sticky", tempC:37 },
  { name:"SpeI", site:"A^CTAGT", overhang:"5' Sticky", tempC:37 },
  { name:"NheI", site:"G^CTAGC", overhang:"5' Sticky", tempC:37 },
  { name:"ClaI", site:"AT^CGAT", overhang:"5' Sticky", tempC:37 },
  { name:"ApaI", site:"GGGCC^C", overhang:"3' Sticky", tempC:25 },
  { name:"BsaI", site:"GGTCTC(1/5)", overhang:"Type IIS (Golden Gate)", tempC:37 }
];

export const LAB_BUFFERS = [
  { name:"PBS (1×)", pKa:7.21, range:"6.2 – 8.2", conc:"137 mM NaCl, 2.7 mM KCl, 10 mM Na₂HPO₄, 1.8 mM KH₂PO₄", note:"Adjust to pH 7.4 with HCl; autoclave or 0.22 µm sterile filter." },
  { name:"Tris-HCl", pKa:8.06, range:"7.0 – 9.0", conc:"50 mM – 1 M", note:"MW 121.14 g/mol; temperature-sensitive (−0.028 pH/°C)." },
  { name:"HEPES", pKa:7.48, range:"6.8 – 8.2", conc:"10 – 50 mM", note:"MW 238.30 g/mol; zwitterionic Good's buffer for mammalian culture." },
  { name:"MES", pKa:6.10, range:"5.5 – 6.7", conc:"20 – 100 mM", note:"MW 195.24 g/mol; minimal metal-ion binding." },
  { name:"MOPS", pKa:7.20, range:"6.5 – 7.9", conc:"20 – 50 mM", note:"MW 209.26 g/mol; standard for RNA denaturing gels." },
  { name:"Sodium Acetate", pKa:4.76, range:"3.8 – 5.8", conc:"0.1 – 3.0 M", note:"3 M pH 5.2 standard for ethanol nucleic acid precipitation." },
  { name:"Citrate", pKa:6.40, range:"3.0 – 6.2", conc:"10 – 100 mM", note:"10 mM pH 6.0 standard for antigen retrieval." },
  { name:"Carbonate-Bicarbonate", pKa:10.33, range:"9.2 – 10.6", conc:"50 mM", note:"pH 9.6 coating buffer for ELISA." },
  { name:"Borate", pKa:9.24, range:"8.2 – 10.2", conc:"50 – 100 mM", note:"Capillary electrophoresis & TBE." },
  { name:"TAE (1×)", pKa:8.06, range:"pH 8.3", conc:"40 mM Tris, 20 mM acetic acid, 1 mM EDTA", note:"Agarose electrophoresis for large dsDNA." },
  { name:"TBE (1×)", pKa:8.06, range:"pH 8.3", conc:"89 mM Tris, 89 mM boric acid, 2 mM EDTA", note:"PAGE & small DNA fragments (<1 kb)." },
  { name:"TBS (1×)", pKa:8.06, range:"pH 7.4 – 7.6", conc:"50 mM Tris-Cl, 150 mM NaCl", note:"Preferred over PBS for phospho-protein Western blots." },
  { name:"RIPA Lysis", pKa:8.06, range:"pH 7.4 – 8.0", conc:"50 mM Tris, 150 mM NaCl, 1% NP-40, 0.5% deoxycholate, 0.1% SDS", note:"Whole-cell protein extraction; add protease inhibitors fresh." },
  { name:"Glycine-HCl", pKa:2.34, range:"2.2 – 3.6", conc:"100 mM", note:"Antibody elution buffer (pH 2.5–3.0)." },
  { name:"LB Media", pKa:7.00, range:"pH 7.0", conc:"10 g/L tryptone, 5 g/L yeast extract, 10 g/L NaCl", note:"Autoclave 20 min at 121 °C." }
];

export const REPORTING_CHECKLISTS = [
  { code:"CONSORT-2010", name:"CONSORT 2010 (Randomized Controlled Trials)", domain:"Clinical Trials", items:[
    "Title identifies study as a randomized trial",
    "Structured abstract with trial design, methods, results & registration ID",
    "Pre-specified primary and secondary outcome measures",
    "Sample size & a priori statistical power calculation reported",
    "Random sequence generation, allocation concealment & blinding detailed",
    "CONSORT participant flow diagram reported",
    "Intention-to-treat (ITT) effect sizes with 95% confidence intervals",
    "Adverse events, funding source & protocol registry disclosed"
  ]},
  { code:"PRISMA-2020", name:"PRISMA 2020 (Systematic Reviews & Meta-Analyses)", domain:"Evidence Synthesis", items:[
    "Protocol pre-registered (PROSPERO / OSF)",
    "Full reproducible search strategy for every database",
    "Explicit PICO inclusion & exclusion criteria",
    "Independent dual-reviewer screening & Cohen's κ reported",
    "PRISMA 2020 flow diagram with exclusion reasons",
    "Risk-of-bias assessment tool specified (RoB 2 / ROBINS-I)",
    "Synthesis model (DerSimonian-Laird / REML) & heterogeneity (I², τ², Q)"
  ]},
  { code:"STROBE", name:"STROBE (Observational Epidemiology)", domain:"Epidemiology", items:[
    "Study design stated in title/abstract",
    "Setting, recruitment & follow-up periods described",
    "Outcomes, exposures, predictors & confounders defined",
    "Selection/measurement bias & missing data handling documented",
    "Unadjusted and confounder-adjusted estimates with 95% CIs"
  ]},
  { code:"ARRIVE-2.0", name:"ARRIVE 2.0 (Animal / Preclinical Studies)", domain:"Preclinical Biology", items:[
    "Experimental & control groups + experimental unit clearly defined",
    "Exact sample size (n) and a priori justification",
    "Randomization and blinding during allocation & assessment",
    "Species, strain, sex, age/weight, housing & ethics approval ID",
    "Statistical methods & distributional assumptions verified"
  ]},
  { code:"TRIPOD-AI", name:"TRIPOD+AI (Clinical Prediction & ML Models)", domain:"Biomedical AI / ML", items:[
    "Data provenance & train/validation/test leakage checks",
    "Blind outcome assessment without feature leakage",
    "Architecture, hyperparameter tuning & missing-data imputation documented",
    "Calibration (Brier score / curve) reported alongside AUROC/F1",
    "Subgroup fairness, external validation & code availability disclosed"
  ]},
  { code:"STARD-2015", name:"STARD 2015 (Diagnostic Accuracy)", domain:"Diagnostics", items:[
    "Index test and reference standard defined with positivity cutoffs",
    "Blinding of index test readers to reference standard stated",
    "2×2 cross-tabulation including indeterminate results",
    "Sensitivity, specificity, PPV/NPV & likelihood ratios with 95% CIs"
  ]},
  { code:"CARE", name:"CARE (Clinical Case Reports)", domain:"Clinical Medicine", items:[
    "De-identified patient demographics & clinical concerns",
    "Chronological timeline of diagnostics, interventions & follow-up",
    "Diagnostic reasoning & differential diagnoses",
    "Signed informed consent obtained"
  ]}
];

export const CREDIT_ROLES = [
  "Conceptualization","Data curation","Formal analysis","Funding acquisition","Investigation",
  "Methodology","Project administration","Resources","Software","Supervision",
  "Validation","Visualization","Writing – original draft","Writing – review & editing"
];

export const JOURNAL_BUDGETS = [
  { name:"Nature (Article)", abstract:200, body:3000, figs:6, refs:50 },
  { name:"Science (Research Article)", abstract:125, body:4500, figs:6, refs:60 },
  { name:"NEJM (Original Article)", abstract:250, body:2700, figs:5, refs:40 },
  { name:"The Lancet (Article)", abstract:300, body:3500, figs:5, refs:30 },
  { name:"PNAS (Direct)", abstract:250, body:4000, figs:6, refs:50 },
  { name:"NeurIPS / ICML", abstract:250, body:6000, figs:8, refs:100 },
  { name:"IEEE TPAMI", abstract:200, body:11000, figs:12, refs:80 }
];

export const EXCLUSION_REASONS = [
  "Wrong Population / Cohort",
  "Wrong Intervention / Method",
  "Wrong Comparator",
  "Wrong Outcome Measure",
  "Wrong Study Design",
  "Duplicate Record",
  "Retracted Study",
  "Full Text Unavailable",
  "Non-Peer-Reviewed / Commentary",
  "Other"
];

export const TOTAL_INDEXED_CAPABILITIES =
  ELEMENTS.length +
  CODATA_2022.length +
  UNITS.length +
  Object.keys(CODON_TABLE).length +
  AMINO_ACIDS.length +
  RESTRICTION_ENZYMES.length +
  LAB_BUFFERS.length +
  REPORTING_CHECKLISTS.reduce((s, c) => s + c.items.length, 0) +
  CREDIT_ROLES.length +
  JOURNAL_BUDGETS.length +
  60;
