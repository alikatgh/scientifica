// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room CODATA 2022 Physical Constants & Dimensional Unit Engine.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhysicalConstant {
    pub symbol: &'static str,
    pub name: &'static str,
    pub value: f64,
    pub unit: &'static str,
    pub uncertainty: &'static str,
}

pub const CODATA_CONSTANTS: &[PhysicalConstant] = &[
    PhysicalConstant { symbol: "c", name: "Speed of light in vacuum", value: 299_792_458.0, unit: "m s^-1", uncertainty: "exact" },
    PhysicalConstant { symbol: "h", name: "Planck constant", value: 6.626_070_15e-34, unit: "J Hz^-1", uncertainty: "exact" },
    PhysicalConstant { symbol: "hbar", name: "Reduced Planck constant", value: 1.054_571_817e-34, unit: "J s", uncertainty: "exact (derived)" },
    PhysicalConstant { symbol: "e", name: "Elementary charge", value: 1.602_176_634e-19, unit: "C", uncertainty: "exact" },
    PhysicalConstant { symbol: "kB", name: "Boltzmann constant", value: 1.380_649e-23, unit: "J K^-1", uncertainty: "exact" },
    PhysicalConstant { symbol: "NA", name: "Avogadro constant", value: 6.022_140_76e23, unit: "mol^-1", uncertainty: "exact" },
    PhysicalConstant { symbol: "R", name: "Molar gas constant", value: 8.314_462_618, unit: "J mol^-1 K^-1", uncertainty: "exact (derived)" },
    PhysicalConstant { symbol: "F", name: "Faraday constant", value: 96_485.332_12, unit: "C mol^-1", uncertainty: "exact (derived)" },
    PhysicalConstant { symbol: "G", name: "Newtonian constant of gravitation", value: 6.674_30e-11, unit: "m^3 kg^-1 s^-2", uncertainty: "2.2e-5 rel." },
    PhysicalConstant { symbol: "g0", name: "Standard acceleration of gravity", value: 9.806_65, unit: "m s^-2", uncertainty: "exact" },
    PhysicalConstant { symbol: "me", name: "Electron mass", value: 9.109_383_713_9e-31, unit: "kg", uncertainty: "3.1e-10 rel." },
    PhysicalConstant { symbol: "mp", name: "Proton mass", value: 1.672_621_925_95e-27, unit: "kg", uncertainty: "3.1e-10 rel." },
    PhysicalConstant { symbol: "mn", name: "Neutron mass", value: 1.674_927_500_56e-27, unit: "kg", uncertainty: "5.1e-10 rel." },
    PhysicalConstant { symbol: "u", name: "Atomic mass constant", value: 1.660_539_068_92e-27, unit: "kg", uncertainty: "3.1e-10 rel." },
    PhysicalConstant { symbol: "alpha", name: "Fine-structure constant", value: 7.297_352_564_3e-3, unit: "dimensionless", uncertainty: "1.6e-10 rel." },
    PhysicalConstant { symbol: "eps0", name: "Vacuum electric permittivity", value: 8.854_187_818_8e-12, unit: "F m^-1", uncertainty: "1.6e-10 rel." },
    PhysicalConstant { symbol: "mu0", name: "Vacuum magnetic permeability", value: 1.256_637_061_27e-6, unit: "N A^-2", uncertainty: "1.6e-10 rel." },
    PhysicalConstant { symbol: "sigma", name: "Stefan-Boltzmann constant", value: 5.670_374_419e-8, unit: "W m^-2 K^-4", uncertainty: "exact (derived)" },
    PhysicalConstant { symbol: "a0", name: "Bohr radius", value: 5.291_772_105_44e-11, unit: "m", uncertainty: "1.6e-10 rel." },
    PhysicalConstant { symbol: "Rinf", name: "Rydberg constant", value: 10_973_731.568_157, unit: "m^-1", uncertainty: "1.1e-12 rel." },
    PhysicalConstant { symbol: "muB", name: "Bohr magneton", value: 9.274_010_065_7e-24, unit: "J T^-1", uncertainty: "3.1e-10 rel." },
    PhysicalConstant { symbol: "hc", name: "Photon energy-wavelength product", value: 1_239.841_984_332, unit: "eV nm", uncertainty: "exact (derived)" },
    PhysicalConstant { symbol: "atm", name: "Standard atmosphere", value: 101_325.0, unit: "Pa", uncertainty: "exact" },
    PhysicalConstant { symbol: "AU", name: "Astronomical unit", value: 149_597_870_700.0, unit: "m", uncertainty: "exact" },
    PhysicalConstant { symbol: "pc", name: "Parsec", value: 3.085_677_581_491e16, unit: "m", uncertainty: "exact (derived)" },
];

pub fn lookup_constant(query: &str) -> Option<&'static PhysicalConstant> {
    let q = query.trim().to_lowercase();
    CODATA_CONSTANTS
        .iter()
        .find(|c| c.symbol.to_lowercase() == q || c.name.to_lowercase().contains(&q))
}

/// Convert between common scientific units (temperature, photon energy/wavelength, energy, pressure, length, mass).
pub fn convert_units(val: f64, from: &str, to: &str) -> Option<f64> {
    let f = from.trim().to_lowercase();
    let t = to.trim().to_lowercase();
    if f == t {
        return Some(val);
    }

    // Temperature
    match (f.as_str(), t.as_str()) {
        ("c" | "°c" | "celsius", "k" | "kelvin") => return Some(val + 273.15),
        ("k" | "kelvin", "c" | "°c" | "celsius") => return Some(val - 273.15),
        ("c" | "°c" | "celsius", "f" | "°f" | "fahrenheit") => return Some(val * 9.0 / 5.0 + 32.0),
        ("f" | "°f" | "fahrenheit", "c" | "°c" | "celsius") => return Some((val - 32.0) * 5.0 / 9.0),
        ("k" | "kelvin", "f" | "°f" | "fahrenheit") => return Some((val - 273.15) * 9.0 / 5.0 + 32.0),
        ("f" | "°f" | "fahrenheit", "k" | "kelvin") => return Some((val - 32.0) * 5.0 / 9.0 + 273.15),
        // Spectroscopy / Photon energy
        ("nm", "ev") if val > 0.0 => return Some(1239.8419843320026 / val),
        ("ev", "nm") if val > 0.0 => return Some(1239.8419843320026 / val),
        ("nm", "thz") if val > 0.0 => return Some(299_792.458 / val),
        ("thz", "nm") if val > 0.0 => return Some(299_792.458 / val),
        ("nm", "cm-1" | "cm^-1") if val > 0.0 => return Some(1e7 / val),
        ("cm-1" | "cm^-1", "nm") if val > 0.0 => return Some(1e7 / val),
        ("ev", "cm-1" | "cm^-1") => return Some(val * 8065.543937),
        ("cm-1" | "cm^-1", "ev") => return Some(val / 8065.543937),
        _ => {}
    }

    // Energy (canonical: Joules)
    if let (Some(fj), Some(tj)) = (energy_to_j(&f), energy_to_j(&t)) {
        return Some(val * fj / tj);
    }
    // Pressure (canonical: Pascals)
    if let (Some(fp), Some(tp)) = (pressure_to_pa(&f), pressure_to_pa(&t)) {
        return Some(val * fp / tp);
    }
    // Length (canonical: meters)
    if let (Some(fl), Some(tl)) = (length_to_m(&f), length_to_m(&t)) {
        return Some(val * fl / tl);
    }
    // Mass (canonical: kg)
    if let (Some(fm), Some(tm)) = (mass_to_kg(&f), mass_to_kg(&t)) {
        return Some(val * fm / tm);
    }

    None
}

fn energy_to_j(u: &str) -> Option<f64> {
    Some(match u {
        "j" | "joule" | "joules" => 1.0,
        "kj" => 1e3,
        "ev" => 1.602_176_634e-19,
        "mev" => 1.602_176_634e-13,
        "gev" => 1.602_176_634e-10,
        "kj/mol" => 1e3 / 6.022_140_76e23,
        "kcal/mol" => 4_184.0 / 6.022_140_76e23,
        "cal" => 4.184,
        "kcal" => 4_184.0,
        "ha" | "hartree" => 4.359_744_722_206e-18,
        _ => return None,
    })
}

fn pressure_to_pa(u: &str) -> Option<f64> {
    Some(match u {
        "pa" => 1.0,
        "kpa" => 1e3,
        "mpa" => 1e6,
        "gpa" => 1e9,
        "bar" => 1e5,
        "mbar" => 100.0,
        "atm" => 101_325.0,
        "torr" | "mmhg" => 101_325.0 / 760.0,
        "psi" => 6_894.757_293_168,
        _ => return None,
    })
}

fn length_to_m(u: &str) -> Option<f64> {
    Some(match u {
        "pm" => 1e-12,
        "a" | "angstrom" | "å" => 1e-10,
        "nm" => 1e-9,
        "um" | "µm" => 1e-6,
        "mm" => 1e-3,
        "cm" => 1e-2,
        "m" => 1.0,
        "km" => 1e3,
        "in" | "inch" => 0.0254,
        "au" => 149_597_870_700.0,
        "ly" => 9.460_730_472_580_8e15,
        "pc" => 3.085_677_581_491e16,
        _ => return None,
    })
}

fn mass_to_kg(u: &str) -> Option<f64> {
    Some(match u {
        "pg" => 1e-15,
        "ng" => 1e-12,
        "ug" | "µg" => 1e-9,
        "mg" => 1e-6,
        "g" => 1e-3,
        "kg" => 1.0,
        "da" | "amu" | "u" => 1.660_539_068_92e-27,
        "kda" => 1.660_539_068_92e-24,
        "lb" => 0.453_592_37,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spectroscopy_and_dimensional_conversions_verify() {
        assert!((convert_units(532.0, "nm", "eV").unwrap() - 2.33053).abs() < 1e-3);
        assert!((convert_units(1.0, "eV", "kJ/mol").unwrap() - 96.4853).abs() < 1e-2);
        assert!((convert_units(1.0, "atm", "Torr").unwrap() - 760.0).abs() < 1e-6);
        assert!((convert_units(37.0, "C", "K").unwrap() - 310.15).abs() < 1e-6);
        assert_eq!(lookup_constant("hbar").unwrap().symbol, "hbar");
    }
}
