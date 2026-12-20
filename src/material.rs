use crate::color::{AppearanceConfig, ColorValue};
use serde::{Deserialize, Serialize};

/// VizDL v1.1 7-parameter condensed-matter material definition (canonical physical units).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MaterialConfig {
    pub name: String,
    pub description: Option<String>,
    /// Free-electron plasma energy ($\hbar\omega_p$) in eV (`0.0` for insulators; `8–16 eV` for metals).
    #[serde(default)]
    pub plasma_energy: f64,
    /// Electronic collision / Drude damping rate ($\hbar\gamma$) in eV (`>= 0.0`).
    #[serde(default)]
    pub electron_damping: f64,
    /// High-frequency bound-electron background refractive index ($n \ge 1.0$; squared internally to $\epsilon_\infty = n^2$).
    #[serde(default = "default_refractive_index")]
    pub refractive_index: f64,
    /// Interband / absorption onset energy ($E_g$) in eV (`>= 0.0`).
    #[serde(default = "default_energy_gap", alias = "bandgap")]
    pub energy_gap: f64,
    /// Microfacet RMS slope ($\alpha \in [0.0, 1.0]$).
    #[serde(default = "default_roughness")]
    pub roughness: f64,
    /// Bulk volumetric scattering coefficient ($\sigma_s \ge 0.0$, $\text{m}^{-1}$).
    #[serde(default)]
    pub scattering: f64,
    /// Optional non-thermal electronic excitation / emission fraction ($\epsilon \in [0.0, 1.0]$).
    #[serde(default)]
    pub excitation: Option<f64>,
    #[serde(default)]
    pub color: Option<ColorValue>,
}

fn default_refractive_index() -> f64 {
    1.5
}

fn default_energy_gap() -> f64 {
    9.0
}

fn default_roughness() -> f64 {
    0.35
}

impl Default for MaterialConfig {
    fn default() -> Self {
        Self {
            name: "default_material".to_string(),
            description: None,
            plasma_energy: 0.0,
            electron_damping: 0.0,
            refractive_index: 1.5,
            energy_gap: 9.0,
            roughness: 0.5,
            scattering: 0.0,
            excitation: None,
            color: None,
        }
    }
}

impl MaterialConfig {
    /// Squares `refractive_index` to obtain high-frequency permittivity $\epsilon_\infty = n^2$.
    pub fn get_eps_inf(&self) -> f64 {
        let n = self.refractive_index.max(1.0);
        n * n
    }

    pub fn get_excitation(&self) -> f64 {
        self.excitation.unwrap_or(0.0).clamp(0.0, 1.0)
    }

    pub fn is_excited(&self) -> bool {
        self.get_excitation() > 0.0
    }

    pub fn get_roughness(&self) -> f64 {
        self.roughness.clamp(0.0, 1.0)
    }

    pub fn get_smoothness(&self) -> f64 {
        1.0 - self.get_roughness()
    }

    pub fn from_toml(toml_str: &str) -> Result<Self, toml::de::Error> {
        toml::from_str(toml_str)
    }

    pub fn from_yaml(yaml_str: &str) -> Result<Self, serde_yaml::Error> {
        serde_yaml::from_str(yaml_str)
    }

    /// Validates all 7 parameters against the declared `visual.toml` physical domain bounds.
    pub fn validate_with_config(&self, config: &crate::visual::VisualConfig) -> Result<(), String> {
        let checks = [
            ("plasma_energy", self.plasma_energy),
            ("electron_damping", self.electron_damping),
            ("refractive_index", self.refractive_index),
            ("energy_gap", self.energy_gap),
            ("roughness", self.roughness),
            ("scattering", self.scattering),
            ("excitation", self.get_excitation()),
        ];
        for (name, val) in checks {
            let b = config.get_bounds(name);
            if !val.is_finite() || val < b.min || val > b.max {
                return Err(format!(
                    "Material '{}' property '{}' = {} is outside domain [{}, {}]",
                    self.name, name, val, b.min, b.max
                ));
            }
        }
        Ok(())
    }

    pub fn get_effective_color(&self) -> [f32; 3] {
        if let Some(ref c) = self.color {
            c.to_rgb()
        } else {
            crate::ga::drude_interband_spectral_rgb(
                self.plasma_energy,
                self.electron_damping,
                self.get_eps_inf(),
                self.energy_gap,
            )
        }
    }

    pub fn get_ior(&self) -> f64 {
        crate::ga::drude_interband_photopic_ior(
            self.plasma_energy,
            self.electron_damping,
            self.get_eps_inf(),
            self.energy_gap,
        )
    }

    pub fn get_reflectivity(&self) -> f64 {
        crate::ga::drude_interband_photopic_reflectance(
            self.plasma_energy,
            self.electron_damping,
            self.get_eps_inf(),
            self.energy_gap,
        )
    }

    pub fn get_transmission(&self) -> f64 {
        crate::ga::drude_interband_photopic_transmission(
            self.plasma_energy,
            self.electron_damping,
            self.get_eps_inf(),
            self.energy_gap,
            self.scattering,
        )
    }

    pub fn get_absorption(&self) -> f64 {
        crate::ga::drude_interband_photopic_absorption(
            self.plasma_energy,
            self.electron_damping,
            self.get_eps_inf(),
            self.energy_gap,
            self.scattering,
        )
    }

    pub fn get_opacity(&self) -> f64 {
        (1.0 - self.get_transmission()).clamp(0.0, 1.0)
    }

    pub fn is_transmissive_medium(&self) -> bool {
        self.get_transmission() > 0.01
    }

    pub fn to_appearance(&self) -> AppearanceConfig {
        AppearanceConfig {
            plasma_energy: Some(self.plasma_energy.max(0.0)),
            electron_damping: Some(self.electron_damping.max(0.0)),
            refractive_index: Some(self.refractive_index.max(1.0)),
            energy_gap: Some(self.energy_gap.max(0.0)),
            roughness: Some(self.get_roughness()),
            scattering: Some(self.scattering.max(0.0)),
            excitation: Some(self.get_excitation()),
            color: self.color.clone(),
            smoothness: Some(self.get_smoothness()),
            reflectivity: Some(self.get_reflectivity()),
            reflection: None,
            transmission: Some(self.get_transmission()),
            absorption: Some(self.get_absorption()),
            ior: Some(self.get_ior()),
            refraction: None,
            opacity: Some(self.get_opacity()),
        }
    }

    pub fn get_builtin_material(name: &str) -> Option<MaterialConfig> {
        match name {
            "dark_slate" => Some(MaterialConfig {
                name: "DarkSlate".to_string(),
                description: Some("Dense carbonaceous mineral composite with strong absorption".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.6,
                energy_gap: 1.2,
                roughness: 0.55,
                scattering: 900.0,
                excitation: None,
                color: None,
            }),
            "matte_white" => Some(MaterialConfig {
                name: "MatteWhite".to_string(),
                description: Some("Thermal protective ceramic white coating".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.549,
                energy_gap: 9.0,
                roughness: 0.85,
                scattering: 1000.0,
                excitation: None,
                color: None,
            }),
            "glossy_red" => Some(MaterialConfig {
                name: "GlossyRed".to_string(),
                description: Some("Opaque pigmented dielectric polymer with selective blue-green absorption".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.5,
                energy_gap: 2.05,
                roughness: 0.15,
                scattering: 800.0,
                excitation: None,
                color: None,
            }),
            "polished_metal" => Some(MaterialConfig {
                name: "PolishedMetal".to_string(),
                description: Some("Polished silver-like conductor with high Drude plasma energy".to_string()),
                plasma_energy: 9.0,
                electron_damping: 0.02,
                refractive_index: 1.924,
                energy_gap: 3.9,
                roughness: 0.05,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "radiant_sun" | "sun_material" => Some(MaterialConfig {
                name: "RadiantSun".to_string(),
                description: Some("Active matter with maximum quantum electronic pumping".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.0,
                energy_gap: 2.6,
                roughness: 0.55,
                scattering: 1000.0,
                excitation: Some(1.0),
                color: None,
            }),
            "sky_blue" => Some(MaterialConfig {
                name: "SkyBlue".to_string(),
                description: Some("Vibrant sky-blue coated conductor".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.5,
                energy_gap: 2.8,
                roughness: 0.25,
                scattering: 700.0,
                excitation: None,
                color: Some(ColorValue::String("#38bdf8".to_string())),
            }),
            "amber_glow" | "amber" | "amber_resin" => Some(MaterialConfig {
                name: "AmberResin".to_string(),
                description: Some("Warm organic dielectric polymer with selective blue-absorption bandgap".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.539,
                energy_gap: 2.15,
                roughness: 0.12,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "emerald" => Some(MaterialConfig {
                name: "Emerald".to_string(),
                description: Some("Vibrant emerald green coating".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.568,
                energy_gap: 2.5,
                roughness: 0.2,
                scattering: 600.0,
                excitation: None,
                color: Some(ColorValue::String("#10b981".to_string())),
            }),
            "gold" => Some(MaterialConfig {
                name: "Gold".to_string(),
                description: Some("Noble metal with Drude plasma reflection and 5d->6s interband absorption".to_string()),
                plasma_energy: 9.0,
                electron_damping: 0.07,
                refractive_index: 3.13,
                energy_gap: 2.4,
                roughness: 0.08,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "clear_glass" => Some(MaterialConfig {
                name: "ClearGlass".to_string(),
                description: Some("Optically pure transparent glass".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.51,
                energy_gap: 9.0,
                roughness: 0.02,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "frosted_glass" => Some(MaterialConfig {
                name: "FrostedGlass".to_string(),
                description: Some("Translucent diffusing frosted glass".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.51,
                energy_gap: 9.0,
                roughness: 0.4,
                scattering: 40.0,
                excitation: None,
                color: None,
            }),
            "tinted_glass" => Some(MaterialConfig {
                name: "TintedGlass".to_string(),
                description: Some("Solar radiation filtered tinted glass".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.51,
                energy_gap: 2.45,
                roughness: 0.02,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "diamond" => Some(MaterialConfig {
                name: "Diamond".to_string(),
                description: Some("Brilliant optical diamond crystal with high refractive index".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 2.417,
                energy_gap: 5.5,
                roughness: 0.01,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "titanium" => Some(MaterialConfig {
                name: "Titanium".to_string(),
                description: Some("Aerospace conductor titanium alloy with damped metallic reflectance".to_string()),
                plasma_energy: 11.2,
                electron_damping: 1.1,
                refractive_index: 2.121,
                energy_gap: 0.0,
                roughness: 0.35,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            "fused_quartz" => Some(MaterialConfig {
                name: "FusedQuartz".to_string(),
                description: Some("Optically pure fused silica glass with wide UV bandgap".to_string()),
                plasma_energy: 0.0,
                electron_damping: 0.0,
                refractive_index: 1.456,
                energy_gap: 9.0,
                roughness: 0.02,
                scattering: 0.0,
                excitation: None,
                color: None,
            }),
            _ => None,
        }
    }
}
