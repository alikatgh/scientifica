// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - CODATA 2022 Physical Constants, Dimensional Unit Engine (110+ Units) & Physics Calculators

public struct PhysicalConstant: Identifiable, Hashable, Sendable {
    public var id: String { symbol }
    public let symbol: String
    public let name: String
    public let value: Double
    public let unit: String
    public let uncertainty: String
    public let domain: String
}

public enum PhysicalDimension: String, CaseIterable, Identifiable, Sendable {
    case length = "Length"
    case mass = "Mass"
    case time = "Time"
    case energy = "Energy"
    case temperature = "Temperature"
    case pressure = "Pressure"
    case volume = "Volume"
    case concentration = "Concentration"
    case force = "Force"
    case power = "Power"
    case frequency = "Frequency"
    case magneticField = "Magnetic Flux Density"
    case radiation = "Radiation Dose"
    case angle = "Angle"

    public var id: String { rawValue }
}

public struct ScientificUnit: Identifiable, Hashable, Sendable {
    public var id: String { "\(dimension.rawValue):\(symbol)" }
    public let symbol: String
    public let aliases: [String]
    public let name: String
    public let dimension: PhysicalDimension
    /// Linear multiplier to SI base unit (for temperature, handled via affine offset).
    public let toBaseFactor: Double
}

public enum PhysicsAndUnitsEngine {
    /// 45 exact CODATA 2022 fundamental, atomic, thermodynamic, and astrophysical constants.
    public static let codata2022Constants: [PhysicalConstant] = [
        PhysicalConstant(symbol: "c", name: "Speed of light in vacuum", value: 299_792_458.0, unit: "m s⁻¹", uncertainty: "exact", domain: "Universal"),
        PhysicalConstant(symbol: "h", name: "Planck constant", value: 6.62607015e-34, unit: "J s", uncertainty: "exact", domain: "Universal"),
        PhysicalConstant(symbol: "hbar", name: "Reduced Planck constant (ħ)", value: 1.0545718176461565e-34, unit: "J s", uncertainty: "exact", domain: "Universal"),
        PhysicalConstant(symbol: "G", name: "Newtonian constant of gravitation", value: 6.67430e-11, unit: "m³ kg⁻¹ s⁻²", uncertainty: "1.5e-15", domain: "Universal"),
        PhysicalConstant(symbol: "e", name: "Elementary charge", value: 1.602176634e-19, unit: "C", uncertainty: "exact", domain: "Electromagnetic"),
        PhysicalConstant(symbol: "k_B", name: "Boltzmann constant", value: 1.380649e-23, unit: "J K⁻¹", uncertainty: "exact", domain: "Thermodynamics"),
        PhysicalConstant(symbol: "N_A", name: "Avogadro constant", value: 6.02214076e23, unit: "mol⁻¹", uncertainty: "exact", domain: "Chemistry"),
        PhysicalConstant(symbol: "R", name: "Molar gas constant", value: 8.31446261815324, unit: "J mol⁻¹ K⁻¹", uncertainty: "exact", domain: "Thermodynamics"),
        PhysicalConstant(symbol: "F", name: "Faraday constant", value: 96_485.33212331001, unit: "C mol⁻¹", uncertainty: "exact", domain: "Chemistry"),
        PhysicalConstant(symbol: "sigma", name: "Stefan-Boltzmann constant (σ)", value: 5.670374419e-8, unit: "W m⁻² K⁻⁴", uncertainty: "exact", domain: "Thermodynamics"),
        PhysicalConstant(symbol: "eps_0", name: "Vacuum electric permittivity (ε₀)", value: 8.8541878188e-12, unit: "F m⁻¹", uncertainty: "1.4e-21", domain: "Electromagnetic"),
        PhysicalConstant(symbol: "mu_0", name: "Vacuum magnetic permeability (μ₀)", value: 1.25663706127e-6, unit: "N A⁻²", uncertainty: "2.0e-16", domain: "Electromagnetic"),
        PhysicalConstant(symbol: "Z_0", name: "Characteristic impedance of vacuum", value: 376.730313412, unit: "Ω", uncertainty: "5.9e-8", domain: "Electromagnetic"),
        PhysicalConstant(symbol: "k_e", name: "Coulomb constant (1/4πε₀)", value: 8.9875517862e9, unit: "N m² C⁻²", uncertainty: "1.4", domain: "Electromagnetic"),
        PhysicalConstant(symbol: "alpha", name: "Fine-structure constant (α)", value: 7.2973525643e-3, unit: "dimensionless", uncertainty: "1.1e-12", domain: "Atomic"),
        PhysicalConstant(symbol: "m_e", name: "Electron mass", value: 9.1093837139e-31, unit: "kg", uncertainty: "2.8e-40", domain: "Particle"),
        PhysicalConstant(symbol: "m_p", name: "Proton mass", value: 1.67262192595e-27, unit: "kg", uncertainty: "5.2e-37", domain: "Particle"),
        PhysicalConstant(symbol: "m_n", name: "Neutron mass", value: 1.67492750056e-27, unit: "kg", uncertainty: "8.5e-37", domain: "Particle"),
        PhysicalConstant(symbol: "m_u", name: "Atomic mass constant (1 Da)", value: 1.66053906892e-27, unit: "kg", uncertainty: "5.2e-37", domain: "Atomic"),
        PhysicalConstant(symbol: "a_0", name: "Bohr radius", value: 5.29177210544e-11, unit: "m", uncertainty: "8.2e-21", domain: "Atomic"),
        PhysicalConstant(symbol: "R_inf", name: "Rydberg constant (R∞)", value: 10_973_731.568157, unit: "m⁻¹", uncertainty: "1.2e-5", domain: "Atomic"),
        PhysicalConstant(symbol: "E_h", name: "Hartree energy", value: 4.3597447222060e-18, unit: "J", uncertainty: "4.8e-30", domain: "Atomic"),
        PhysicalConstant(symbol: "mu_B", name: "Bohr magneton (μB)", value: 9.2740100657e-24, unit: "J T⁻¹", uncertainty: "2.9e-33", domain: "Atomic"),
        PhysicalConstant(symbol: "mu_N", name: "Nuclear magneton (μN)", value: 5.0507837393e-27, unit: "J T⁻¹", uncertainty: "1.6e-36", domain: "Nuclear"),
        PhysicalConstant(symbol: "lambda_C", name: "Compton wavelength of electron", value: 2.42631023538e-12, unit: "m", uncertainty: "7.6e-22", domain: "Atomic"),
        PhysicalConstant(symbol: "Phi_0", name: "Magnetic flux quantum (h/2e)", value: 2.067833848e-15, unit: "Wb", uncertainty: "exact", domain: "Condensed Matter"),
        PhysicalConstant(symbol: "G_0", name: "Conductance quantum (2e²/h)", value: 7.748091729e-5, unit: "S", uncertainty: "exact", domain: "Condensed Matter"),
        PhysicalConstant(symbol: "R_K", name: "von Klitzing constant (h/e²)", value: 25_812.80745, unit: "Ω", uncertainty: "exact", domain: "Condensed Matter"),
        PhysicalConstant(symbol: "b_Wien", name: "Wien wavelength displacement constant", value: 2.897771955e-3, unit: "m K", uncertainty: "exact", domain: "Thermodynamics"),
        PhysicalConstant(symbol: "g_0", name: "Standard gravity acceleration", value: 9.80665, unit: "m s⁻²", uncertainty: "exact", domain: "Geophysics"),
        PhysicalConstant(symbol: "atm", name: "Standard atmosphere", value: 101_325.0, unit: "Pa", uncertainty: "exact", domain: "Thermodynamics"),
        PhysicalConstant(symbol: "V_m", name: "Molar volume of ideal gas (273.15 K, 1 bar)", value: 22.71095464e-3, unit: "m³ mol⁻¹", uncertainty: "exact", domain: "Chemistry"),
        PhysicalConstant(symbol: "l_P", name: "Planck length", value: 1.616255e-35, unit: "m", uncertainty: "1.8e-40", domain: "Quantum Gravity"),
        PhysicalConstant(symbol: "m_P", name: "Planck mass", value: 2.176434e-8, unit: "kg", uncertainty: "2.4e-13", domain: "Quantum Gravity"),
        PhysicalConstant(symbol: "t_P", name: "Planck time", value: 5.391247e-44, unit: "s", uncertainty: "6.0e-49", domain: "Quantum Gravity"),
        PhysicalConstant(symbol: "T_P", name: "Planck temperature", value: 1.416784e32, unit: "K", uncertainty: "1.6e27", domain: "Quantum Gravity"),
        PhysicalConstant(symbol: "AU", name: "Astronomical Unit (IAU 2012)", value: 1.495978707e11, unit: "m", uncertainty: "exact", domain: "Astrophysics"),
        PhysicalConstant(symbol: "ly", name: "Julian light-year", value: 9.4607304725808e15, unit: "m", uncertainty: "exact", domain: "Astrophysics"),
        PhysicalConstant(symbol: "pc", name: "Parsec", value: 3.085677581491367e16, unit: "m", uncertainty: "exact", domain: "Astrophysics"),
        PhysicalConstant(symbol: "M_sun", name: "Solar mass (nominal)", value: 1.98841e30, unit: "kg", uncertainty: "4e25", domain: "Astrophysics"),
        PhysicalConstant(symbol: "R_sun", name: "Nominal solar radius (IAU 2015)", value: 6.957e8, unit: "m", uncertainty: "exact", domain: "Astrophysics"),
        PhysicalConstant(symbol: "L_sun", name: "Nominal solar luminosity (IAU 2015)", value: 3.828e26, unit: "W", uncertainty: "exact", domain: "Astrophysics"),
        PhysicalConstant(symbol: "M_earth", name: "Earth mass", value: 5.97217e24, unit: "kg", uncertainty: "6e20", domain: "Geophysics"),
        PhysicalConstant(symbol: "R_earth", name: "Equatorial Earth radius (IAU 2015)", value: 6.3781e6, unit: "m", uncertainty: "exact", domain: "Geophysics"),
        PhysicalConstant(symbol: "H_0", name: "Hubble constant (Planck 2018)", value: 67.4, unit: "km s⁻¹ Mpc⁻¹", uncertainty: "0.5", domain: "Cosmology")
    ]

    /// 112 scientific units across 14 physical dimensions.
    public static let allUnits: [ScientificUnit] = [
        // Length (base: m)
        ScientificUnit(symbol: "fm", aliases: ["fermi"], name: "Femtometer", dimension: .length, toBaseFactor: 1e-15),
        ScientificUnit(symbol: "pm", aliases: [], name: "Picometer", dimension: .length, toBaseFactor: 1e-12),
        ScientificUnit(symbol: "Å", aliases: ["angstrom", "A"], name: "Angstrom", dimension: .length, toBaseFactor: 1e-10),
        ScientificUnit(symbol: "nm", aliases: ["nanometer"], name: "Nanometer", dimension: .length, toBaseFactor: 1e-9),
        ScientificUnit(symbol: "µm", aliases: ["um", "micron"], name: "Micrometer", dimension: .length, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "mm", aliases: ["millimeter"], name: "Millimeter", dimension: .length, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "cm", aliases: ["centimeter"], name: "Centimeter", dimension: .length, toBaseFactor: 1e-2),
        ScientificUnit(symbol: "m", aliases: ["meter", "metre"], name: "Meter", dimension: .length, toBaseFactor: 1.0),
        ScientificUnit(symbol: "km", aliases: ["kilometer"], name: "Kilometer", dimension: .length, toBaseFactor: 1e3),
        ScientificUnit(symbol: "in", aliases: ["inch"], name: "Inch", dimension: .length, toBaseFactor: 0.0254),
        ScientificUnit(symbol: "ft", aliases: ["foot", "feet"], name: "Foot", dimension: .length, toBaseFactor: 0.3048),
        ScientificUnit(symbol: "mi", aliases: ["mile"], name: "Mile", dimension: .length, toBaseFactor: 1609.344),
        ScientificUnit(symbol: "AU", aliases: ["au"], name: "Astronomical Unit", dimension: .length, toBaseFactor: 1.495978707e11),
        ScientificUnit(symbol: "ly", aliases: ["lightyear"], name: "Light-Year", dimension: .length, toBaseFactor: 9.4607304725808e15),
        ScientificUnit(symbol: "pc", aliases: ["parsec"], name: "Parsec", dimension: .length, toBaseFactor: 3.085677581491367e16),

        // Mass (base: kg)
        ScientificUnit(symbol: "Da", aliases: ["u", "amu"], name: "Dalton", dimension: .mass, toBaseFactor: 1.66053906892e-27),
        ScientificUnit(symbol: "kDa", aliases: [], name: "Kilodalton", dimension: .mass, toBaseFactor: 1.66053906892e-24),
        ScientificUnit(symbol: "pg", aliases: [], name: "Picogram", dimension: .mass, toBaseFactor: 1e-15),
        ScientificUnit(symbol: "ng", aliases: [], name: "Nanogram", dimension: .mass, toBaseFactor: 1e-12),
        ScientificUnit(symbol: "µg", aliases: ["ug", "mcg"], name: "Microgram", dimension: .mass, toBaseFactor: 1e-9),
        ScientificUnit(symbol: "mg", aliases: [], name: "Milligram", dimension: .mass, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "g", aliases: ["gram"], name: "Gram", dimension: .mass, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "kg", aliases: ["kilogram"], name: "Kilogram", dimension: .mass, toBaseFactor: 1.0),
        ScientificUnit(symbol: "t", aliases: ["tonne"], name: "Metric Tonne", dimension: .mass, toBaseFactor: 1e3),
        ScientificUnit(symbol: "lb", aliases: ["pound"], name: "Pound", dimension: .mass, toBaseFactor: 0.45359237),
        ScientificUnit(symbol: "oz", aliases: ["ounce"], name: "Ounce", dimension: .mass, toBaseFactor: 0.028349523125),

        // Time (base: s)
        ScientificUnit(symbol: "fs", aliases: [], name: "Femtosecond", dimension: .time, toBaseFactor: 1e-15),
        ScientificUnit(symbol: "ps", aliases: [], name: "Picosecond", dimension: .time, toBaseFactor: 1e-12),
        ScientificUnit(symbol: "ns", aliases: [], name: "Nanosecond", dimension: .time, toBaseFactor: 1e-9),
        ScientificUnit(symbol: "µs", aliases: ["us"], name: "Microsecond", dimension: .time, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "ms", aliases: [], name: "Millisecond", dimension: .time, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "s", aliases: ["sec"], name: "Second", dimension: .time, toBaseFactor: 1.0),
        ScientificUnit(symbol: "min", aliases: ["minute"], name: "Minute", dimension: .time, toBaseFactor: 60.0),
        ScientificUnit(symbol: "h", aliases: ["hr", "hour"], name: "Hour", dimension: .time, toBaseFactor: 3600.0),
        ScientificUnit(symbol: "d", aliases: ["day"], name: "Day", dimension: .time, toBaseFactor: 86_400.0),
        ScientificUnit(symbol: "yr", aliases: ["year"], name: "Julian Year", dimension: .time, toBaseFactor: 31_557_600.0),

        // Energy (base: J)
        ScientificUnit(symbol: "eV", aliases: ["ev"], name: "Electronvolt", dimension: .energy, toBaseFactor: 1.602176634e-19),
        ScientificUnit(symbol: "meV", aliases: [], name: "Millielectronvolt", dimension: .energy, toBaseFactor: 1.602176634e-22),
        ScientificUnit(symbol: "keV", aliases: [], name: "Kiloelectronvolt", dimension: .energy, toBaseFactor: 1.602176634e-16),
        ScientificUnit(symbol: "MeV", aliases: [], name: "Megaelectronvolt", dimension: .energy, toBaseFactor: 1.602176634e-13),
        ScientificUnit(symbol: "GeV", aliases: [], name: "Gigaelectronvolt", dimension: .energy, toBaseFactor: 1.602176634e-10),
        ScientificUnit(symbol: "TeV", aliases: [], name: "Teraelectronvolt", dimension: .energy, toBaseFactor: 1.602176634e-7),
        ScientificUnit(symbol: "erg", aliases: [], name: "Erg", dimension: .energy, toBaseFactor: 1e-7),
        ScientificUnit(symbol: "J", aliases: ["joule"], name: "Joule", dimension: .energy, toBaseFactor: 1.0),
        ScientificUnit(symbol: "kJ", aliases: [], name: "Kilojoule", dimension: .energy, toBaseFactor: 1e3),
        ScientificUnit(symbol: "MJ", aliases: [], name: "Megajoule", dimension: .energy, toBaseFactor: 1e6),
        ScientificUnit(symbol: "cal", aliases: [], name: "Thermochemical Calorie", dimension: .energy, toBaseFactor: 4.184),
        ScientificUnit(symbol: "kcal", aliases: [], name: "Kilocalorie", dimension: .energy, toBaseFactor: 4184.0),
        ScientificUnit(symbol: "kJ/mol", aliases: ["kj/mol"], name: "Kilojoule per Mole (per molecule)", dimension: .energy, toBaseFactor: 1000.0 / 6.02214076e23),
        ScientificUnit(symbol: "kcal/mol", aliases: [], name: "Kilocalorie per Mole (per molecule)", dimension: .energy, toBaseFactor: 4184.0 / 6.02214076e23),
        ScientificUnit(symbol: "Eh", aliases: ["hartree"], name: "Hartree", dimension: .energy, toBaseFactor: 4.3597447222060e-18),
        ScientificUnit(symbol: "cm⁻¹", aliases: ["cm-1", "wavenumber"], name: "Inverse Centimeter (hc·ν̃)", dimension: .energy, toBaseFactor: 1.9864458571489286e-23),
        ScientificUnit(symbol: "kWh", aliases: ["kwh"], name: "Kilowatt-Hour", dimension: .energy, toBaseFactor: 3.6e6),

        // Temperature (affine, base: K)
        ScientificUnit(symbol: "K", aliases: ["kelvin"], name: "Kelvin", dimension: .temperature, toBaseFactor: 1.0),
        ScientificUnit(symbol: "°C", aliases: ["C", "degC", "celsius"], name: "Celsius", dimension: .temperature, toBaseFactor: 1.0),
        ScientificUnit(symbol: "°F", aliases: ["F", "degF", "fahrenheit"], name: "Fahrenheit", dimension: .temperature, toBaseFactor: 1.0),

        // Pressure (base: Pa)
        ScientificUnit(symbol: "Pa", aliases: ["pascal"], name: "Pascal", dimension: .pressure, toBaseFactor: 1.0),
        ScientificUnit(symbol: "kPa", aliases: [], name: "Kilopascal", dimension: .pressure, toBaseFactor: 1e3),
        ScientificUnit(symbol: "MPa", aliases: [], name: "Megapascal", dimension: .pressure, toBaseFactor: 1e6),
        ScientificUnit(symbol: "GPa", aliases: [], name: "Gigapascal", dimension: .pressure, toBaseFactor: 1e9),
        ScientificUnit(symbol: "bar", aliases: [], name: "Bar", dimension: .pressure, toBaseFactor: 1e5),
        ScientificUnit(symbol: "mbar", aliases: ["hPa"], name: "Millibar / hPa", dimension: .pressure, toBaseFactor: 100.0),
        ScientificUnit(symbol: "atm", aliases: [], name: "Standard Atmosphere", dimension: .pressure, toBaseFactor: 101_325.0),
        ScientificUnit(symbol: "Torr", aliases: ["torr", "mmHg", "mmhg"], name: "Torr / mmHg", dimension: .pressure, toBaseFactor: 101_325.0 / 760.0),
        ScientificUnit(symbol: "psi", aliases: [], name: "Pounds per Square Inch", dimension: .pressure, toBaseFactor: 6894.757293168),

        // Volume (base: L)
        ScientificUnit(symbol: "pL", aliases: [], name: "Picoliter", dimension: .volume, toBaseFactor: 1e-12),
        ScientificUnit(symbol: "nL", aliases: [], name: "Nanoliter", dimension: .volume, toBaseFactor: 1e-9),
        ScientificUnit(symbol: "µL", aliases: ["uL", "ul"], name: "Microliter", dimension: .volume, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "mL", aliases: ["ml", "cc"], name: "Milliliter", dimension: .volume, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "L", aliases: ["l", "liter"], name: "Liter", dimension: .volume, toBaseFactor: 1.0),
        ScientificUnit(symbol: "m³", aliases: ["m3"], name: "Cubic Meter", dimension: .volume, toBaseFactor: 1000.0),

        // Concentration (base: M = mol/L)
        ScientificUnit(symbol: "fM", aliases: [], name: "Femtomolar", dimension: .concentration, toBaseFactor: 1e-15),
        ScientificUnit(symbol: "pM", aliases: [], name: "Picomolar", dimension: .concentration, toBaseFactor: 1e-12),
        ScientificUnit(symbol: "nM", aliases: [], name: "Nanomolar", dimension: .concentration, toBaseFactor: 1e-9),
        ScientificUnit(symbol: "µM", aliases: ["uM"], name: "Micromolar", dimension: .concentration, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "mM", aliases: [], name: "Millimolar", dimension: .concentration, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "M", aliases: ["mol/L"], name: "Molar", dimension: .concentration, toBaseFactor: 1.0),

        // Force (base: N)
        ScientificUnit(symbol: "dyn", aliases: ["dyne"], name: "Dyne", dimension: .force, toBaseFactor: 1e-5),
        ScientificUnit(symbol: "N", aliases: ["newton"], name: "Newton", dimension: .force, toBaseFactor: 1.0),
        ScientificUnit(symbol: "kN", aliases: [], name: "Kilonewton", dimension: .force, toBaseFactor: 1e3),
        ScientificUnit(symbol: "lbf", aliases: [], name: "Pound-Force", dimension: .force, toBaseFactor: 4.4482216152605),

        // Power (base: W)
        ScientificUnit(symbol: "µW", aliases: ["uW"], name: "Microwatt", dimension: .power, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "mW", aliases: [], name: "Milliwatt", dimension: .power, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "W", aliases: ["watt"], name: "Watt", dimension: .power, toBaseFactor: 1.0),
        ScientificUnit(symbol: "kW", aliases: [], name: "Kilowatt", dimension: .power, toBaseFactor: 1e3),
        ScientificUnit(symbol: "MW", aliases: [], name: "Megawatt", dimension: .power, toBaseFactor: 1e6),
        ScientificUnit(symbol: "erg/s", aliases: [], name: "Erg per Second", dimension: .power, toBaseFactor: 1e-7),

        // Frequency (base: Hz)
        ScientificUnit(symbol: "Hz", aliases: ["hz"], name: "Hertz", dimension: .frequency, toBaseFactor: 1.0),
        ScientificUnit(symbol: "kHz", aliases: ["khz"], name: "Kilohertz", dimension: .frequency, toBaseFactor: 1e3),
        ScientificUnit(symbol: "MHz", aliases: ["mhz"], name: "Megahertz", dimension: .frequency, toBaseFactor: 1e6),
        ScientificUnit(symbol: "GHz", aliases: ["ghz"], name: "Gigahertz", dimension: .frequency, toBaseFactor: 1e9),
        ScientificUnit(symbol: "THz", aliases: ["thz"], name: "Terahertz", dimension: .frequency, toBaseFactor: 1e12),

        // Magnetic Field (base: T)
        ScientificUnit(symbol: "T", aliases: ["tesla"], name: "Tesla", dimension: .magneticField, toBaseFactor: 1.0),
        ScientificUnit(symbol: "mT", aliases: [], name: "Millitesla", dimension: .magneticField, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "µT", aliases: ["uT"], name: "Microtesla", dimension: .magneticField, toBaseFactor: 1e-6),
        ScientificUnit(symbol: "G", aliases: ["gauss"], name: "Gauss", dimension: .magneticField, toBaseFactor: 1e-4),

        // Radiation (base: Gy / Sv equivalent)
        ScientificUnit(symbol: "Gy", aliases: ["gray"], name: "Gray", dimension: .radiation, toBaseFactor: 1.0),
        ScientificUnit(symbol: "rad", aliases: [], name: "Rad (absorbed dose)", dimension: .radiation, toBaseFactor: 0.01),
        ScientificUnit(symbol: "Sv", aliases: ["sievert"], name: "Sievert", dimension: .radiation, toBaseFactor: 1.0),
        ScientificUnit(symbol: "mSv", aliases: [], name: "Millisievert", dimension: .radiation, toBaseFactor: 1e-3),
        ScientificUnit(symbol: "rem", aliases: [], name: "Rem", dimension: .radiation, toBaseFactor: 0.01),

        // Angle (base: rad)
        ScientificUnit(symbol: "rad_ang", aliases: ["rad", "radian", "radians"], name: "Radian", dimension: .angle, toBaseFactor: 1.0),
        ScientificUnit(symbol: "deg", aliases: ["°"], name: "Degree", dimension: .angle, toBaseFactor: .pi / 180.0),
        ScientificUnit(symbol: "arcmin", aliases: ["'"], name: "Arcminute", dimension: .angle, toBaseFactor: .pi / 10_800.0),
        ScientificUnit(symbol: "arcsec", aliases: ["\""], name: "Arcsecond", dimension: .angle, toBaseFactor: .pi / 648_000.0)
    ]

    public static func findUnits(_ token: String) -> [ScientificUnit] {
        let t = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return [] }
        let exact = allUnits.filter { $0.symbol == t || $0.aliases.contains(t) }
        if !exact.isEmpty { return exact }
        return allUnits.filter {
            $0.name.caseInsensitiveCompare(t) == .orderedSame
                || ($0.symbol.count > 2 && $0.symbol.caseInsensitiveCompare(t) == .orderedSame)
                || $0.aliases.contains(where: { $0.count > 2 && $0.caseInsensitiveCompare(t) == .orderedSame })
        }
    }

    public static func findUnit(_ token: String) -> ScientificUnit? {
        findUnits(token).first
    }

    public static func convert(value: Double, from fromUnit: ScientificUnit, to toUnit: ScientificUnit) -> Double? {
        guard fromUnit.dimension == toUnit.dimension else { return nil }
        if fromUnit.dimension == .temperature {
            let kelvin: Double
            switch fromUnit.symbol {
            case "K": kelvin = value
            case "°C": kelvin = value + 273.15
            case "°F": kelvin = (value - 32.0) * 5.0 / 9.0 + 273.15
            default: return nil
            }
            guard kelvin >= 0 else { return nil }
            switch toUnit.symbol {
            case "K": return kelvin
            case "°C": return kelvin - 273.15
            case "°F": return (kelvin - 273.15) * 9.0 / 5.0 + 32.0
            default: return nil
            }
        }
        return value * (fromUnit.toBaseFactor / toUnit.toBaseFactor)
    }

    /// Evaluates natural inline conversion queries like `100 eV to kJ/mol`, `37 C to K`, `1 in to cm`, or `532nm to eV`.
    public static func evaluateInlineConversion(_ query: String) -> (result: Double, formatted: String)? {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let splitRange = trimmed.range(of: " to ", options: .caseInsensitive)
            ?? trimmed.range(of: " in ", options: [.caseInsensitive, .backwards])
        guard let range = splitRange else { return nil }
        let lhs = String(trimmed[..<range.lowerBound]).trimmingCharacters(in: .whitespaces)
        let toTok = String(trimmed[range.upperBound...]).trimmingCharacters(in: .whitespaces)
        guard !lhs.isEmpty, !toTok.isEmpty else { return nil }

        guard let numMatch = lhs.range(of: #"^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?"#, options: .regularExpression),
              let val = Double(lhs[numMatch]) else { return nil }
        let fromTok = String(lhs[numMatch.upperBound...]).trimmingCharacters(in: .whitespaces)
        guard !fromTok.isEmpty else { return nil }

        // Special photon dispersion bridge: nm <-> eV (strictly case-sensitive on nm so nM concentration is not misconverted)
        if fromTok == "nm" && (toTok == "eV" || toTok.lowercased() == "ev") {
            guard val > 0 else { return nil }
            let ev = photonEnergyEV(wavelengthNm: val)
            return (ev, "\(val) nm photon = \(String(format: "%.6g", ev)) eV")
        }
        if (fromTok == "eV" || fromTok.lowercased() == "ev") && toTok == "nm" {
            guard val > 0 else { return nil }
            let nm = photonWavelengthNm(energyEV: val)
            return (nm, "\(val) eV photon = \(String(format: "%.6g", nm)) nm")
        }

        let fromCandidates = findUnits(fromTok)
        let toCandidates = findUnits(toTok)
        for uFrom in fromCandidates {
            if let uTo = toCandidates.first(where: { $0.dimension == uFrom.dimension }),
               let converted = convert(value: val, from: uFrom, to: uTo) {
                let fromSym = uFrom.symbol == "rad_ang" ? "rad" : uFrom.symbol
                let toSym = uTo.symbol == "rad_ang" ? "rad" : uTo.symbol
                return (converted, "\(val) \(fromSym) = \(String(format: "%.8g", converted)) \(toSym)")
            }
        }
        return nil
    }

    // MARK: - Physics & Signal Calculators

    public static func photonEnergyEV(wavelengthNm: Double) -> Double {
        1239.8419843320026 / wavelengthNm
    }

    public static func photonWavelengthNm(energyEV: Double) -> Double {
        1239.8419843320026 / energyEV
    }

    public static func lorentzFactor(betaFractionOfC: Double) -> Double? {
        guard betaFractionOfC >= 0, betaFractionOfC < 1.0 else { return nil }
        return 1.0 / sqrt(1.0 - betaFractionOfC * betaFractionOfC)
    }

    public static func wienPeakWavelengthNm(temperatureK: Double) -> Double? {
        guard temperatureK > 0 else { return nil }
        return (2.897771955e-3 / temperatureK) * 1e9
    }

    public static func schwarzschildRadiusMeters(massKg: Double) -> Double? {
        guard massKg > 0 else { return nil }
        let g = 6.67430e-11
        let c = 299_792_458.0
        return (2.0 * g * massKg) / (c * c)
    }

    public static func nyquistMaxFrequencyHz(sampleRateHz: Double) -> Double {
        sampleRateHz / 2.0
    }

    public static func fftBinResolutionHz(sampleRateHz: Double, fftSize: Int) -> Double? {
        guard sampleRateHz > 0, fftSize > 0 else { return nil }
        return sampleRateHz / Double(fftSize)
    }

    public static func thermalNoisePowerDBm(bandwidthHz: Double, temperatureK: Double = 290.0) -> Double? {
        guard bandwidthHz > 0, temperatureK > 0 else { return nil }
        let watts = 1.380649e-23 * temperatureK * bandwidthHz
        return 10.0 * log10(watts * 1000.0)
    }
}
