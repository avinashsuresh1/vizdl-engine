use serde::{Deserialize, Serialize};

pub const DEFAULT_COLOR: [f32; 3] = [0.506, 0.549, 0.973]; // VizDL theme indigo #818cf8

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum ColorValue {
    String(String),
    RgbArray([f32; 3]),
    RgbVec(Vec<f32>),
}

impl ColorValue {
    pub fn to_rgb(&self) -> [f32; 3] {
        match self {
            ColorValue::String(s) => parse_color_str(s),
            ColorValue::RgbArray(arr) => normalize_rgb(arr[0], arr[1], arr[2]),
            ColorValue::RgbVec(vec) => {
                if vec.len() >= 3 {
                    normalize_rgb(vec[0], vec[1], vec[2])
                } else {
                    DEFAULT_COLOR
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct AppearanceConfig {
    pub plasma_energy: Option<f64>,
    pub electron_damping: Option<f64>,
    pub refractive_index: Option<f64>,
    #[serde(alias = "bandgap")]
    pub energy_gap: Option<f64>,
    pub roughness: Option<f64>,
    pub scattering: Option<f64>,
    pub excitation: Option<f64>,
    pub color: Option<ColorValue>,
    pub smoothness: Option<f64>,
    pub reflectivity: Option<f64>,
    pub reflection: Option<f64>,
    pub transmission: Option<f64>,
    pub absorption: Option<f64>,
    pub ior: Option<f64>,
    pub refraction: Option<f64>,
    pub opacity: Option<f64>,
}

impl AppearanceConfig {
    pub fn get_plasma_energy(&self) -> f64 {
        self.plasma_energy.unwrap_or(0.0).max(0.0)
    }

    pub fn get_electron_damping(&self) -> f64 {
        self.electron_damping.unwrap_or(0.0).max(0.0)
    }

    pub fn get_refractive_index(&self) -> f64 {
        self.refractive_index.unwrap_or(1.5).max(1.0)
    }

    /// Squares `refractive_index` to obtain high-frequency permittivity $\epsilon_\infty = n^2$.
    pub fn get_eps_inf(&self) -> f64 {
        let n = self.get_refractive_index();
        n * n
    }

    pub fn get_energy_gap(&self) -> f64 {
        self.energy_gap.unwrap_or(9.0).max(0.0)
    }

    pub fn get_scattering(&self) -> f64 {
        self.scattering.unwrap_or(0.0).max(0.0)
    }

    pub fn get_excitation(&self) -> f64 {
        self.excitation.unwrap_or(0.0).clamp(0.0, 1.0)
    }

    pub fn is_excited(&self) -> bool {
        self.get_excitation() > 0.0
    }

    pub fn get_roughness(&self) -> f64 {
        if let Some(r) = self.roughness {
            r.clamp(0.0, 1.0)
        } else if let Some(s) = self.smoothness {
            (1.0 - s).clamp(0.0, 1.0)
        } else {
            0.35
        }
    }

    pub fn get_smoothness(&self) -> f64 {
        1.0 - self.get_roughness()
    }

    pub fn get_ior(&self) -> f64 {
        if let Some(i) = self.ior {
            i.max(1.0)
        } else if let Some(r) = self.refraction {
            r.max(1.0)
        } else {
            crate::ga::drude_interband_photopic_ior(
                self.get_plasma_energy(),
                self.get_electron_damping(),
                self.get_eps_inf(),
                self.get_energy_gap(),
            )
        }
    }

    pub fn get_reflectivity(&self) -> f64 {
        if let Some(r) = self.reflectivity {
            r.clamp(0.0, 1.0)
        } else if let Some(r) = self.reflection {
            r.clamp(0.0, 1.0)
        } else {
            crate::ga::drude_interband_photopic_reflectance(
                self.get_plasma_energy(),
                self.get_electron_damping(),
                self.get_eps_inf(),
                self.get_energy_gap(),
            )
        }
    }

    pub fn get_transmission(&self) -> f64 {
        if let Some(t) = self.transmission {
            t.clamp(0.0, 1.0)
        } else if let Some(op) = self.opacity {
            (1.0 - op).clamp(0.0, 1.0)
        } else {
            crate::ga::drude_interband_photopic_transmission(
                self.get_plasma_energy(),
                self.get_electron_damping(),
                self.get_eps_inf(),
                self.get_energy_gap(),
                self.get_scattering(),
            )
        }
    }

    pub fn get_absorption(&self) -> f64 {
        if let Some(a) = self.absorption {
            a.clamp(0.0, 1.0)
        } else {
            crate::ga::drude_interband_photopic_absorption(
                self.get_plasma_energy(),
                self.get_electron_damping(),
                self.get_eps_inf(),
                self.get_energy_gap(),
                self.get_scattering(),
            )
        }
    }

    pub fn get_opacity(&self) -> f64 {
        if let Some(op) = self.opacity {
            op.clamp(0.0, 1.0)
        } else {
            (1.0 - self.get_transmission()).clamp(0.0, 1.0)
        }
    }

    pub fn get_effective_color(&self) -> [f32; 3] {
        if let Some(ref c) = self.color {
            c.to_rgb()
        } else if self.plasma_energy.is_some() || self.energy_gap.is_some() || self.refractive_index.is_some() {
            crate::ga::drude_interband_spectral_rgb(
                self.get_plasma_energy(),
                self.get_electron_damping(),
                self.get_eps_inf(),
                self.get_energy_gap(),
            )
        } else {
            DEFAULT_COLOR
        }
    }
}

/// Computes spectral color for a pure dielectric with given energy gap (eV).
pub fn resolve_bandgap_color(eg_ev: f64) -> [f32; 3] {
    crate::ga::drude_interband_spectral_rgb(0.0, 0.0, 2.25, eg_ev)
}

pub fn normalize_rgb(r: f32, g: f32, b: f32) -> [f32; 3] {
    let scale = if r > 1.0 || g > 1.0 || b > 1.0 { 255.0 } else { 1.0 };
    [
        (r / scale).clamp(0.0, 1.0),
        (g / scale).clamp(0.0, 1.0),
        (b / scale).clamp(0.0, 1.0),
    ]
}

pub fn parse_color_str(s: &str) -> [f32; 3] {
    let s_clean = s.trim().to_lowercase();
    let s_clean = s_clean.trim_start_matches('#');

    // 6-digit hex
    if s_clean.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&s_clean[0..2], 16),
            u8::from_str_radix(&s_clean[2..4], 16),
            u8::from_str_radix(&s_clean[4..6], 16),
        ) {
            return [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0];
        }
    }

    // 3-digit hex
    if s_clean.len() == 3 {
        let chars: Vec<char> = s_clean.chars().collect();
        let r_str = format!("{}{}", chars[0], chars[0]);
        let g_str = format!("{}{}", chars[1], chars[1]);
        let b_str = format!("{}{}", chars[2], chars[2]);
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&r_str, 16),
            u8::from_str_radix(&g_str, 16),
            u8::from_str_radix(&b_str, 16),
        ) {
            return [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0];
        }
    }

    // Common named colors
    match s_clean {
        "red" => [1.0, 0.0, 0.0],
        "green" => [0.0, 1.0, 0.0],
        "blue" => [0.0, 0.0, 1.0],
        "white" => [1.0, 1.0, 1.0],
        "black" => [0.0, 0.0, 0.0],
        "yellow" => [1.0, 1.0, 0.0],
        "cyan" => [0.0, 1.0, 1.0],
        "magenta" => [1.0, 0.0, 1.0],
        "orange" => [1.0, 0.5, 0.0],
        "purple" => [0.5, 0.0, 0.5],
        "gray" | "grey" => [0.5, 0.5, 0.5],
        "dark_slate" => [0.2, 0.25, 0.33],
        "slate" => [0.39, 0.45, 0.55],
        "silver" => [0.75, 0.75, 0.75],
        "gold" => [0.96, 0.62, 0.04],
        "amber" => [0.98, 0.75, 0.14],
        "emerald" => [0.06, 0.73, 0.51],
        "sky_blue" => [0.22, 0.74, 0.97],
        _ => DEFAULT_COLOR,
    }
}
