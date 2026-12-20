//! Global physical domain configuration for VizDL.
//!
//! Loads `visual.toml` and provides explicit, deterministic property bounds
//! for normalizing and un-normalizing physical properties:
//!
//! $$u = \frac{x - \text{min}}{\text{max} - \text{min}} \iff x = \text{min} + u \cdot (\text{max} - \text{min})$$

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

/// Code-level physical defaults for condensed-matter properties.
/// Config file (`visual.toml`) values always override these defaults when present.

/// Default minimum free-electron plasma energy in eV (insulators / dielectrics).
pub const DEFAULT_PLASMA_ENERGY_MIN_EV: f64 = 0.0;
/// Default maximum free-electron plasma energy in eV (dense metals like Al ~ 15.8 eV).
pub const DEFAULT_PLASMA_ENERGY_MAX_EV: f64 = 20.0;

/// Default minimum electronic collision / Drude damping rate in eV (lossless).
pub const DEFAULT_ELECTRON_DAMPING_MIN_EV: f64 = 0.0;
/// Default maximum electronic collision / Drude damping rate in eV (heavily damped conductors).
pub const DEFAULT_ELECTRON_DAMPING_MAX_EV: f64 = 5.0;

/// Default minimum high-frequency bound-electron background refractive index (vacuum).
pub const DEFAULT_REFRACTIVE_INDEX_MIN: f64 = 1.0;
/// Default maximum high-frequency bound-electron background refractive index (squared internally to eps_inf = n^2).
pub const DEFAULT_REFRACTIVE_INDEX_MAX: f64 = 5.0;

/// Default minimum bandgap energy in eV (gapless conductors).
pub const DEFAULT_ENERGY_GAP_MIN_EV: f64 = 0.0;
/// Default maximum bandgap energy in eV (deep UV optical insulator cutoff, e.g. quartz SiO2 ~ 9.0 eV, insulators <= 10.0 eV).
pub const DEFAULT_ENERGY_GAP_MAX_EV: f64 = 10.0;

/// Default minimum microfacet roughness RMS slope (atomically flat specular mirror).
pub const DEFAULT_ROUGHNESS_MIN_SLOPE: f64 = 0.0;
/// Default maximum microfacet roughness RMS slope (isotropic Lambertian scatterer limit).
pub const DEFAULT_ROUGHNESS_MAX_SLOPE: f64 = 1.0;

/// Default minimum bulk volumetric scattering coefficient in m^-1 (optically clear medium).
pub const DEFAULT_SCATTERING_MIN_PER_M: f64 = 0.0;
/// Default maximum bulk volumetric scattering coefficient in m^-1 (opaque ceramic/plastic).
pub const DEFAULT_SCATTERING_MAX_PER_M: f64 = 1000.0;

/// Default minimum electronic excitation level (ground state, zero luminescence).
pub const DEFAULT_EXCITATION_MIN_FRACTION: f64 = 0.0;
/// Default maximum electronic excitation level (complete population inversion).
pub const DEFAULT_EXCITATION_MAX_FRACTION: f64 = 1.0;

/// Default characteristic optical path thickness (meters) used when geometry thickness is not supplied.
pub const DEFAULT_OPTICAL_PATH_DEPTH_M: f64 = 0.005;
/// Default dielectric sample radius (micrometers) for Beer-Lambert spectral extinction.
pub const DIELECTRIC_SAMPLE_RADIUS_UM: f64 = 1.65;

// Re-export genuine universal physical constants & international standards from `crate::constants`.
// Everything defined below in this file is a **domain bound or empirical model parameter**,
// NOT a universal constant of nature.
pub use crate::constants::{
    BOLTZMANN_K_EV_K, BOLTZMANN_K_J_K, CIE_D65_WHITEPOINT_X, CIE_D65_WHITEPOINT_Y,
    CIE_D65_WHITEPOINT_Z, DIAMOND_REFRACTIVE_INDEX_D_LINE,
    DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3, ELECTRON_CHARGE_C, ELECTRON_MASS_KG, HBAR_EV_S,
    HC_ANGSTROM_EV, HC_EV_NM, PLANCK_H_EV_S, PLANCK_H_J_S, SPEED_OF_LIGHT_M_S,
    VACUUM_PERMITTIVITY_F_M, VISIBLE_SPECTRUM_MAX_NM, VISIBLE_SPECTRUM_MIN_NM,
};

// =============================================================================
// Empirical / Model Parameters & Domain Defaults (NOT fundamental constants)
// =============================================================================

/// Drude bulk plasma frequency conversion factor:
/// $(\hbar \omega_p)^2 = \frac{e^2 \hbar^2}{\epsilon_0 m^*} \cdot N_e = 10.60 \cdot N_e \text{ [eV}^2\text{ per } 10^{28}\text{ m}^{-3}\text{]}$
/// where effective mass ratio $m^* / m_e \approx 1.30$ for noble and transition metals.
pub const DRUDE_PLASMA_COEFF_EV2_PER_10_28_M3: f64 = 10.60;

/// Drude bulk electron-phonon collision rate at room temperature ($T = 300\text{ K}$):
/// $\hbar \gamma_{\text{bulk}} \approx 0.04\text{ eV}$ (corresponding to mean free path $\lambda_{\text{mfp}} \approx 38\text{ nm}$).
pub const DRUDE_BULK_DAMPING_EV: f64 = 0.04;

/// Surface microfacet roughness scattering coefficient:
/// $\hbar \gamma_{\text{surface}} = \Gamma_{\text{rough}} \cdot \alpha = 0.35 \cdot \alpha\text{ eV}$.
pub const DRUDE_ROUGHNESS_SCATTERING_COEFF_EV: f64 = 0.35;

/// Threshold bandgap separating gapless/intraband transition metals from noble metals with interband absorption (0.10 eV):
pub const INTERBAND_MIN_BANDGAP_EV: f64 = 0.10;

/// Fermi-Dirac thermal edge broadening factor at room temperature ($E_{\text{onset}} = 0.90 \cdot E_g$):
pub const INTERBAND_FERMI_ONSET_RATIO: f64 = 0.90;

/// Tauc / van Hove joint density of states exponent for noble metal direct transitions ($p = 0.65$):
pub const INTERBAND_TAUC_EXPONENT: f64 = 0.65;

/// Noble metal interband oscillator strength coefficient ($5d \to 6s$ transitions):
pub const INTERBAND_STRENGTH_COEFF: f64 = 3.80;

/// Diamond optical refractive index (standard physical benchmark for dense covalent carbon packing):
pub const DIAMOND_REFRACTIVE_INDEX: f64 = 2.42;

/// Dielectric polarizability scale factor derived from the diamond covalent packing limit:
/// $$\Delta n = n_{\text{diamond}} - 1.0 = 2.42 - 1.0 = 1.42$$
pub const DIELECTRIC_POLARIZABILITY_SCALE: f64 = 1.42;

/// Minimum conduction electron density threshold for metallic Drude plasma ($5.0 \times 10^{28}\text{ m}^{-3}$):
pub const METALLIC_MIN_ELECTRON_DENSITY_N_E: f64 = 5.0;

/// Normalized conduction electron density threshold for metallic behavior ($0.70$ on dimensionless $[0, 1]$ scale):
pub const METALLIC_MIN_NORMALIZED_DENSITY: f64 = 0.70;

/// Maximum bandgap energy for metallic plasma conduction ($3.0\text{ eV}$, visible optical boundary):
pub const METALLIC_MAX_BANDGAP_EV: f64 = 3.0;

/// Near-UV energy cutoff ($\approx 3.20\text{ eV}$, $\lambda \approx 387\text{ nm}$) for wide-bandgap transparent dielectrics:
pub const NEAR_UV_BANDGAP_CUTOFF_EV: f64 = 3.20;

/// Urbach exponential absorption onset energy width ($\Delta E = 0.50\text{ eV}$):
pub const INTERBAND_ABSORPTION_EDGE_WIDTH_EV: f64 = 0.50;

/// Peak photopic extinction coefficient for pigmented dielectrics ($\kappa_{\text{max}} = 0.15$):
pub const DIELECTRIC_EXTINCTION_MAX: f64 = 0.15;

/// Urbach exponential band tail edge baseline fraction ($0.30$ baseline, $0.70$ slope):
pub const URBACH_TAIL_FRACTION: f64 = 0.30;

/// Optical path depth scale in 3D swatch cross-section for spectral color integration ($20.0$):
pub const DIELECTRIC_OPTICAL_DEPTH_SCALE: f64 = 20.0;

/// Normalized electron density boundary where bulk diffuse scattering activates ($0.40$):
pub const BULK_SCATTERING_DENSITY_THRESHOLD: f64 = 0.40;

/// Microfacet RMS slope boundary where surface-induced volume diffusion activates ($0.10$):
pub const BULK_SCATTERING_ROUGHNESS_THRESHOLD: f64 = 0.10;

/// Internal transmittance attenuation path length scale ($5.0$):
pub const TRANSMISSION_INTERNAL_PATH_SCALE: f64 = 5.0;

/// Standard default effective mass ratio $m^* / m_e$ for transition/noble metals:
pub const DEFAULT_EFFECTIVE_MASS_RATIO: f64 = 1.30;

/// Standard default mounting height for overhead studio luminaire (meters):
pub const DEFAULT_STUDIO_OVERHEAD_MOUNT_HEIGHT_M: f64 = 1.0;
/// Standard default diffuser radius for overhead studio luminaire (meters):
/// Produces $\cos\theta_{\text{cutoff}} = 1.0 / \sqrt{1.0^2 + (4/3)^2} = 3/5 = 0.60$
pub const DEFAULT_STUDIO_OVERHEAD_RADIUS_M: f64 = 4.0 / 3.0;
/// Standard default peak radiance for overhead studio luminaire:
pub const DEFAULT_STUDIO_OVERHEAD_PEAK_RADIANCE: f64 = 0.45;

/// Computes circular chord sagitta height for a given face curvature radius and chord width:
/// $$h = R - \sqrt{R^2 - (W / 2)^2}$$
///
/// # Preconditions
/// In Euclidean plane geometry, the diameter $D = 2R$ is the maximum chord length of a circle.
/// A circular arc can only span the chord if:
/// $$R \ge \frac{W}{2} \iff W \le 2R$$
///
/// Returns `None` if $R < W/2$ (chord width exceeds circle diameter), or if $R \le 0$ or $W < 0$.
pub fn circular_chord_sagitta(radius: f64, chord_width: f64) -> Option<f64> {
    if radius <= 0.0 || chord_width < 0.0 {
        return None;
    }
    let half_w = chord_width * 0.5;
    if radius < half_w {
        return None;
    }
    Some(radius - (radius * radius - half_w * half_w).sqrt())
}

/// Computes circular chord sagitta with geometric clamping:
/// Clamps $R \ge W/2$ and $W \ge 0$ so that if $R < W/2$, it smoothly saturates
/// to a full semicircle ($h = R = W/2$) instead of failing.
pub fn circular_chord_sagitta_clamped(radius: f64, chord_width: f64) -> f64 {
    let non_neg_w = chord_width.max(0.0);
    let min_r = non_neg_w * 0.5;
    let safe_r = radius.max(min_r);
    circular_chord_sagitta(safe_r, non_neg_w).unwrap_or(0.0)
}

/// Computes the cosine aperture cutoff for an overhead softbox luminaire:
/// $$\cos\theta_{\text{cutoff}} = \frac{H}{\sqrt{H^2 + R^2}}$$
pub fn softbox_aperture_cutoff(mounting_height: f64, softbox_radius: f64) -> f64 {
    let denom = (mounting_height * mounting_height + softbox_radius * softbox_radius).sqrt();
    if denom > 1e-12 {
        mounting_height / denom
    } else {
        1.0
    }
}

/// Evaluates overhead softbox luminaire radiance highlight from mounting geometry:
pub fn evaluate_overhead_softbox_radiance(
    dir_y: f64,
    mounting_height: f64,
    softbox_radius: f64,
    peak_radiance: f64,
) -> f64 {
    let cutoff = softbox_aperture_cutoff(mounting_height, softbox_radius);
    let span = 1.0 - cutoff;
    if dir_y > cutoff && span > 1e-6 {
        let norm_span = (dir_y - cutoff) / span;
        norm_span * norm_span * peak_radiance
    } else {
        0.0
    }
}

/// Evaluates Drude bulk plasma frequency squared $(\hbar \omega_p)^2$ directly from fundamental CODATA constants:
/// $$(\hbar \omega_p)^2 = \frac{e^2 \hbar^2}{\epsilon_0 m_e (m^* / m_e)} \cdot (N_e \times 10^{28})$$
pub fn drude_plasma_energy_sq(electron_density_10_28_m3: f64, effective_mass_ratio: f64) -> f64 {
    let m_star = ELECTRON_MASS_KG * effective_mass_ratio;
    let n_si = electron_density_10_28_m3 * 1.0e28;
    let omega_p_sq_si = (n_si * ELECTRON_CHARGE_C * ELECTRON_CHARGE_C) / (VACUUM_PERMITTIVITY_F_M * m_star);
    omega_p_sq_si * (HBAR_EV_S * HBAR_EV_S)
}

/// Evaluates Penn model static dielectric refractive index:
/// $$n_0 = 1 + (n_{\text{max}} - 1) \cdot u_{\text{ed}}$$
pub fn penn_static_refractive_index(normalized_density: f64, max_refractive_index: f64) -> f64 {
    1.0 + (max_refractive_index - 1.0) * normalized_density.clamp(0.0, 1.0)
}

/// Evaluates noble metal interband bound electron absorption (Tauc / van Hove direct transitions):
pub fn interband_absorption_coefficient(
    photon_energy_ev: f64,
    bandgap_ev: f64,
    onset_ratio: f64,
    strength_coeff: f64,
    tauc_exponent: f64,
) -> f64 {
    let onset = onset_ratio * bandgap_ev;
    if photon_energy_ev >= onset && bandgap_ev > 1e-6 {
        let delta = (photon_energy_ev - onset) / bandgap_ev;
        strength_coeff * delta.powf(tauc_exponent)
    } else {
        0.0
    }
}

/// Visible spectrum photon energy boundaries (eV):
pub const VISIBLE_PHOTON_ENERGY_MIN_EV: f64 = 1.65; // ~750 nm (red)
pub const VISIBLE_PHOTON_ENERGY_MAX_EV: f64 = 3.10; // ~400 nm (violet)
pub const VISIBLE_BANDGAP_NORM_MIN: f64 = 0.05;
pub const VISIBLE_BANDGAP_NORM_MAX: f64 = 0.90;

/// Spectral wavelength domain boundaries and step size:
/// Range: 2000 Angstrom (200 nm, UV) to 9000 Angstrom (900 nm, near-IR)
/// Step: 200 Angstrom (20 nm) -> exactly 36 discrete spectral wavelengths.
pub const SPECTRAL_WAVELENGTH_MIN_ANGSTROM: f64 = 2000.0;
pub const SPECTRAL_WAVELENGTH_MAX_ANGSTROM: f64 = 9000.0;
pub const SPECTRAL_WAVELENGTH_STEP_ANGSTROM: f64 = 200.0;
pub const SPECTRAL_SAMPLE_COUNT: usize = 36;

/// Analytical Wyman, Sloan, & Shirley (2013) CIE 1931 standard observer multi-lobe Gaussian evaluation.
/// $\lambda_{\text{nm}} \in [200, 900]\text{ nm}$.
pub fn wyman_cie_1931_xyz(lambda_nm: f64) -> [f64; 3] {
    let g = |l: f64, u: f64, s1: f64, s2: f64| -> f64 {
        let s = if l < u { s1 } else { s2 };
        let diff = (l - u) / s;
        (-0.5 * diff * diff).exp()
    };
    let x = 1.056 * g(lambda_nm, 599.8, 37.9, 31.0)
          + 0.362 * g(lambda_nm, 442.0, 16.0, 26.7)
          - 0.065 * g(lambda_nm, 501.1, 20.4, 18.9);
    let y = 0.821 * g(lambda_nm, 568.8, 46.9, 40.5)
          + 0.286 * g(lambda_nm, 530.9, 16.3, 31.1);
    let z = 1.217 * g(lambda_nm, 437.0, 11.8, 36.0)
          + 0.681 * g(lambda_nm, 459.0, 26.0, 13.8);
    [x.max(0.0), y.max(0.0), z.max(0.0)]
}

/// Precomputed or lazily initialized 36-point spectral grid.
#[derive(Debug, Clone, PartialEq)]
pub struct SpectralGrid {
    pub wavelengths_angstrom: [f64; SPECTRAL_SAMPLE_COUNT],
    pub photon_energies_ev: [f64; SPECTRAL_SAMPLE_COUNT],
    pub weights_r: [f64; SPECTRAL_SAMPLE_COUNT],
    pub weights_g: [f64; SPECTRAL_SAMPLE_COUNT],
    pub weights_b: [f64; SPECTRAL_SAMPLE_COUNT],
    pub weights_photopic_y: [f64; SPECTRAL_SAMPLE_COUNT],
}

impl Default for SpectralGrid {
    fn default() -> Self {
        Self::new()
    }
}

impl SpectralGrid {
    pub fn new() -> Self {
        let mut wavelengths = [0.0; SPECTRAL_SAMPLE_COUNT];
        let mut energies = [0.0; SPECTRAL_SAMPLE_COUNT];
        let mut raw_xyz = [[0.0; 3]; SPECTRAL_SAMPLE_COUNT];
        let mut sum_x = 0.0;
        let mut sum_y = 0.0;
        let mut sum_z = 0.0;

        for i in 0..SPECTRAL_SAMPLE_COUNT {
            let l = SPECTRAL_WAVELENGTH_MIN_ANGSTROM + (i as f64) * SPECTRAL_WAVELENGTH_STEP_ANGSTROM;
            wavelengths[i] = l;
            energies[i] = HC_ANGSTROM_EV / l;

            let xyz = wyman_cie_1931_xyz(l / 10.0);
            raw_xyz[i] = xyz;

            sum_x += xyz[0];
            sum_y += xyz[1];
            sum_z += xyz[2];
        }

        let mut weights_r = [0.0; SPECTRAL_SAMPLE_COUNT];
        let mut weights_g = [0.0; SPECTRAL_SAMPLE_COUNT];
        let mut weights_b = [0.0; SPECTRAL_SAMPLE_COUNT];
        let mut weights_photopic_y = [0.0; SPECTRAL_SAMPLE_COUNT];

        for i in 0..SPECTRAL_SAMPLE_COUNT {
            let x_norm = if sum_x > 1e-12 { raw_xyz[i][0] / sum_x * CIE_D65_WHITEPOINT_X } else { 0.0 };
            let y_norm = if sum_y > 1e-12 { raw_xyz[i][1] / sum_y * CIE_D65_WHITEPOINT_Y } else { 0.0 };
            let z_norm = if sum_z > 1e-12 { raw_xyz[i][2] / sum_z * CIE_D65_WHITEPOINT_Z } else { 0.0 };

            // Linear sRGB transformation from CIE 1931 XYZ (IEC 61966-2-1):
            weights_r[i] =  3.2404542 * x_norm - 1.5371385 * y_norm - 0.4985314 * z_norm;
            weights_g[i] = -0.9692660 * x_norm + 1.8760108 * y_norm + 0.0415560 * z_norm;
            weights_b[i] =  0.0556434 * x_norm - 0.2040259 * y_norm + 1.0572252 * z_norm;
            weights_photopic_y[i] = y_norm;
        }

        let mut sum_r = 0.0;
        let mut sum_g = 0.0;
        let mut sum_b = 0.0;
        let mut sum_y_norm = 0.0;

        for i in 0..SPECTRAL_SAMPLE_COUNT {
            sum_r += weights_r[i];
            sum_g += weights_g[i];
            sum_b += weights_b[i];
            sum_y_norm += weights_photopic_y[i];
        }

        if sum_r.abs() > 1e-12 {
            for i in 0..SPECTRAL_SAMPLE_COUNT { weights_r[i] /= sum_r; }
        }
        if sum_g.abs() > 1e-12 {
            for i in 0..SPECTRAL_SAMPLE_COUNT { weights_g[i] /= sum_g; }
        }
        if sum_b.abs() > 1e-12 {
            for i in 0..SPECTRAL_SAMPLE_COUNT { weights_b[i] /= sum_b; }
        }
        if sum_y_norm.abs() > 1e-12 {
            for i in 0..SPECTRAL_SAMPLE_COUNT { weights_photopic_y[i] /= sum_y_norm; }
        }

        Self {
            wavelengths_angstrom: wavelengths,
            photon_energies_ev: energies,
            weights_r,
            weights_g,
            weights_b,
            weights_photopic_y,
        }
    }
}

pub fn get_spectral_grid() -> &'static SpectralGrid {
    static GRID: std::sync::OnceLock<SpectralGrid> = std::sync::OnceLock::new();
    GRID.get_or_init(SpectralGrid::new)
}

/// Standard primary visible photon energies in eV for trichromatic spectral evaluation
/// [Red ~650 nm (1.91 eV), Green ~550 nm photopic reference (2.25 eV), Blue ~450 nm (2.75 eV)]:
/// Retained for backwards compatibility; superseded by multi-frequency `SpectralGrid`.
pub const VISIBLE_RGB_PHOTON_ENERGIES_EV: [f64; 3] = [1.91, 2.25, 2.75];



/// Physical domain boundaries [min, max] for a property.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PropertyBounds {
    pub min: f64,
    pub max: f64,
}

impl PropertyBounds {
    pub fn new(min: f64, max: f64) -> Self {
        Self { min, max }
    }

    /// Normalizes physical quantity x in [min, max] to dimensionless u in [0, 1]:
    /// $u = \frac{x - \text{min}}{\text{max} - \text{min}}$
    pub fn normalize(&self, x: f64) -> f64 {
        let span = self.max - self.min;
        if span.abs() > 1e-12 {
            ((x - self.min) / span).clamp(0.0, 1.0)
        } else {
            0.0
        }
    }

    /// Un-normalizes dimensionless u in [0, 1] to physical quantity x in [min, max]:
    /// $x = \text{min} + u \cdot (\text{max} - \text{min})$
    pub fn unnormalize(&self, u: f64) -> f64 {
        self.min + u.clamp(0.0, 1.0) * (self.max - self.min)
    }

    /// If value v is in [0, 1], interprets as normalized and un-normalizes it.
    /// If v > 1.0, assumes it is already in raw physical units and passes it through.
    pub fn unnormalize_or_passthrough(&self, v: f64) -> f64 {
        if v <= 1.0 {
            self.unnormalize(v)
        } else {
            v
        }
    }

    /// If value v > 1.0, normalizes it using the declared bounds: u = (v - min) / (max - min).
    /// If value v is in [0, 1], interprets as already normalized and clamps to [0, 1].
    pub fn normalize_or_passthrough(&self, v: f64) -> f64 {
        if v > 1.0 {
            self.normalize(v)
        } else {
            v.clamp(0.0, 1.0)
        }
    }
}

/// Global visual configuration loaded from `visual.toml`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VisualConfig {
    pub name: String,
    pub description: Option<String>,
    #[serde(default)]
    pub properties: HashMap<String, PropertyBounds>,
}

impl Default for VisualConfig {
    fn default() -> Self {
        Self::load_or_default()
    }
}

impl VisualConfig {
    /// Baseline code-level defaults for the v1.1 7-parameter material model.
    pub fn default_properties() -> HashMap<String, PropertyBounds> {
        let mut props = HashMap::new();
        props.insert(
            "plasma_energy".to_string(),
            PropertyBounds::new(DEFAULT_PLASMA_ENERGY_MIN_EV, DEFAULT_PLASMA_ENERGY_MAX_EV),
        );
        props.insert(
            "electron_damping".to_string(),
            PropertyBounds::new(DEFAULT_ELECTRON_DAMPING_MIN_EV, DEFAULT_ELECTRON_DAMPING_MAX_EV),
        );
        props.insert(
            "refractive_index".to_string(),
            PropertyBounds::new(DEFAULT_REFRACTIVE_INDEX_MIN, DEFAULT_REFRACTIVE_INDEX_MAX),
        );
        props.insert(
            "energy_gap".to_string(),
            PropertyBounds::new(DEFAULT_ENERGY_GAP_MIN_EV, DEFAULT_ENERGY_GAP_MAX_EV),
        );
        props.insert(
            "roughness".to_string(),
            PropertyBounds::new(DEFAULT_ROUGHNESS_MIN_SLOPE, DEFAULT_ROUGHNESS_MAX_SLOPE),
        );
        props.insert(
            "scattering".to_string(),
            PropertyBounds::new(DEFAULT_SCATTERING_MIN_PER_M, DEFAULT_SCATTERING_MAX_PER_M),
        );
        props.insert(
            "excitation".to_string(),
            PropertyBounds::new(DEFAULT_EXCITATION_MIN_FRACTION, DEFAULT_EXCITATION_MAX_FRACTION),
        );
        props
    }

    pub fn from_toml(toml_str: &str) -> Result<Self, toml::de::Error> {
        let mut config: Self = toml::from_str(toml_str)?;
        let mut merged = Self::default_properties();
        for (k, v) in config.properties {
            merged.insert(k, v);
        }
        config.properties = merged;
        Ok(config)
    }

    /// Retrieves property bounds: config file values override code-level defaults.
    pub fn get_bounds(&self, property: &str) -> PropertyBounds {
        if let Some(bounds) = self.properties.get(property) {
            *bounds
        } else if property == "bandgap" {
            self.get_bounds("energy_gap")
        } else {
            match property {
                "plasma_energy" => PropertyBounds::new(DEFAULT_PLASMA_ENERGY_MIN_EV, DEFAULT_PLASMA_ENERGY_MAX_EV),
                "electron_damping" => PropertyBounds::new(DEFAULT_ELECTRON_DAMPING_MIN_EV, DEFAULT_ELECTRON_DAMPING_MAX_EV),
                "refractive_index" => PropertyBounds::new(DEFAULT_REFRACTIVE_INDEX_MIN, DEFAULT_REFRACTIVE_INDEX_MAX),
                "energy_gap" => PropertyBounds::new(DEFAULT_ENERGY_GAP_MIN_EV, DEFAULT_ENERGY_GAP_MAX_EV),
                "roughness" => PropertyBounds::new(DEFAULT_ROUGHNESS_MIN_SLOPE, DEFAULT_ROUGHNESS_MAX_SLOPE),
                "scattering" => PropertyBounds::new(DEFAULT_SCATTERING_MIN_PER_M, DEFAULT_SCATTERING_MAX_PER_M),
                "excitation" => PropertyBounds::new(DEFAULT_EXCITATION_MIN_FRACTION, DEFAULT_EXCITATION_MAX_FRACTION),
                _ => PropertyBounds::new(0.0, 1.0),
            }
        }
    }

    /// Loads `visual.toml` from standard locations or returns default.
    pub fn load_or_default() -> Self {
        let toml_candidates = [
            "visual.toml",
            "examples/visual.toml",
            "../visual.toml",
            "D:/VisualModellingLanguage/visual.toml",
            "D:/VisualModellingLanguage/examples/visual.toml",
            "D:/VizDL/visual.toml",
            "D:/VizDL/examples/visual.toml",
        ];

        for path_str in toml_candidates {
            let path = Path::new(path_str);
            if path.exists() {
                if let Ok(content) = std::fs::read_to_string(path) {
                    if let Ok(config) = Self::from_toml(&content) {
                        return config;
                    }
                }
            }
        }

        Self {
            name: "VisualWorld".to_string(),
            description: Some("Global physical scale boundaries for condensed-matter properties".to_string()),
            properties: Self::default_properties(),
        }
    }
}
