//! Fundamental Physical Constants & International Standards for VizDL.
//!
//! This module contains **strictly** universal physical constants (SI 2019 / CODATA 2022),
//! exact derived unit-conversion constants, measured optical reference standards, and
//! international colorimetry/transfer standards (CIE 1931 D65, IEC 61966-2-1 sRGB).
//!
//! **Nothing heuristic belongs here.** Empirical model parameters (interband fit coefficients,
//! scattering scales, classification thresholds), normalization domain bounds (`visual.toml`),
//! studio lighting rig settings, and camera tone-mapping exposure live separately in
//! `src/visual.rs` and the shaders.

use std::f64::consts::PI;

// =============================================================================
// 1. Exact SI / CODATA 2022 Fundamental Physical Constants
// =============================================================================

/// Speed of light in vacuum $c$ (exact SI defining constant, m/s).
pub const SPEED_OF_LIGHT_M_S: f64 = 299_792_458.0;

/// Planck constant $h$ (exact SI defining constant, J·s).
pub const PLANCK_H_J_S: f64 = 6.626_070_15e-34;

/// Elementary charge $e$ (exact SI defining constant, C).
pub const ELECTRON_CHARGE_C: f64 = 1.602_176_634e-19;

/// Boltzmann constant $k_B$ (exact SI defining constant, J/K).
pub const BOLTZMANN_K_J_K: f64 = 1.380_649e-23;

/// Vacuum electric permittivity $\varepsilon_0$ (CODATA 2022, F/m).
pub const VACUUM_PERMITTIVITY_F_M: f64 = 8.854_187_8128e-12;

/// Electron rest mass $m_e$ (CODATA 2022, kg).
pub const ELECTRON_MASS_KG: f64 = 9.109_383_7015e-31;

// =============================================================================
// 2. Exact Derived Physical Constants (computed directly from Section 1)
// =============================================================================

/// Planck constant in eV·s: $h / e$.
pub const PLANCK_H_EV_S: f64 = PLANCK_H_J_S / ELECTRON_CHARGE_C;

/// Reduced Planck constant $\hbar = h / (2\pi)$ in eV·s.
pub const HBAR_EV_S: f64 = PLANCK_H_EV_S / (2.0 * PI);

/// Boltzmann constant in eV/K: $k_B / e$.
pub const BOLTZMANN_K_EV_K: f64 = BOLTZMANN_K_J_K / ELECTRON_CHARGE_C;

/// Photon energy–wavelength product $hc$ in eV·nm: $(h/e) \cdot c \cdot 10^9$.
pub const HC_EV_NM: f64 = PLANCK_H_EV_S * SPEED_OF_LIGHT_M_S * 1.0e9;

/// Photon energy–wavelength product $hc$ in eV·Å: $hc_{\text{eV·nm}} \cdot 10$.
pub const HC_ANGSTROM_EV: f64 = HC_EV_NM * 10.0;

/// Free-electron Drude plasma frequency squared prefactor for bare electron mass ($m^* = m_e$):
/// $$(\hbar \omega_p)^2 / N_e = \frac{e^2 \hbar^2}{\varepsilon_0 m_e} \times 10^{28} \approx 13.788423\text{ eV}^2 / (10^{28}\text{ m}^{-3})$$
pub const DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3: f64 =
    (ELECTRON_CHARGE_C * ELECTRON_CHARGE_C * HBAR_EV_S * HBAR_EV_S)
        / (VACUUM_PERMITTIVITY_F_M * ELECTRON_MASS_KG)
        * 1.0e28;

// =============================================================================
// 3. Measured Optical & Electromagnetic Reference Constants
// =============================================================================

/// Measured refractive index of diamond at the sodium D-line (589.3 nm, 20 °C).
pub const DIAMOND_REFRACTIVE_INDEX_D_LINE: f64 = 2.417;

/// Standard CIE photopic visible spectrum lower wavelength bound (nm).
pub const VISIBLE_SPECTRUM_MIN_NM: f64 = 380.0;

/// Standard CIE photopic visible spectrum upper wavelength bound (nm).
pub const VISIBLE_SPECTRUM_MAX_NM: f64 = 750.0;

// =============================================================================
// 4. International Colorimetry & Transfer Standards
// =============================================================================

/// CIE 1931 2° standard observer D65 whitepoint tristimulus X coordinate (Y = 1).
pub const CIE_D65_WHITEPOINT_X: f64 = 0.95047;
/// CIE 1931 2° standard observer D65 whitepoint tristimulus Y coordinate.
pub const CIE_D65_WHITEPOINT_Y: f64 = 1.00000;
/// CIE 1931 2° standard observer D65 whitepoint tristimulus Z coordinate (Y = 1).
pub const CIE_D65_WHITEPOINT_Z: f64 = 1.08883;

/// IEC 61966-2-1 sRGB→Linear piecewise linear segment threshold.
pub const SRGB_TO_LINEAR_THRESHOLD: f32 = 0.04045;
/// IEC 61966-2-1 Linear→sRGB piecewise linear segment threshold.
pub const LINEAR_TO_SRGB_THRESHOLD: f32 = 0.0031308;
/// IEC 61966-2-1 piecewise linear segment slope.
pub const SRGB_LINEAR_SLOPE: f32 = 12.92;
/// IEC 61966-2-1 power-curve exponent $\gamma$.
pub const SRGB_GAMMA: f32 = 2.4;
/// IEC 61966-2-1 power-curve offset $a$.
pub const SRGB_OFFSET: f32 = 0.055;
