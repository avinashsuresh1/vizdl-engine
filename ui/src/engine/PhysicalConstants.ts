/**
 * Fundamental Physical Constants & International Standards for VizDL.
 *
 * Mirror of Rust `src/constants.rs`.
 * Contains **strictly** universal physical constants (SI 2019 / CODATA 2022),
 * exact derived unit-conversion constants, measured optical reference standards, and
 * international colorimetry/transfer standards (CIE 1931 D65, IEC 61966-2-1 sRGB).
 *
 * **Nothing heuristic belongs here.** Empirical model parameters (interband fit coefficients,
 * scattering scales, classification thresholds), normalization domain bounds (`visual.toml`),
 * studio lighting rig settings, and camera tone-mapping exposure live separately in
 * `VisualConfig.ts` and the shaders.
 */

// =============================================================================
// 1. Exact SI / CODATA 2022 Fundamental Physical Constants
// =============================================================================

/** Speed of light in vacuum c (exact SI defining constant, m/s). */
export const SPEED_OF_LIGHT_M_S = 299792458.0;

/** Planck constant h (exact SI defining constant, J·s). */
export const PLANCK_H_J_S = 6.62607015e-34;

/** Elementary charge e (exact SI defining constant, C). */
export const ELECTRON_CHARGE_C = 1.602176634e-19;

/** Boltzmann constant k_B (exact SI defining constant, J/K). */
export const BOLTZMANN_K_J_K = 1.380649e-23;

/** Vacuum electric permittivity eps_0 (CODATA 2022, F/m). */
export const VACUUM_PERMITTIVITY_F_M = 8.8541878128e-12;

/** Electron rest mass m_e (CODATA 2022, kg). */
export const ELECTRON_MASS_KG = 9.1093837015e-31;

// =============================================================================
// 2. Exact Derived Physical Constants (computed directly from Section 1)
// =============================================================================

/** Planck constant in eV·s: h / e. */
export const PLANCK_H_EV_S = PLANCK_H_J_S / ELECTRON_CHARGE_C;

/** Reduced Planck constant hbar = h / (2 * pi) in eV·s. */
export const HBAR_EV_S = PLANCK_H_EV_S / (2.0 * Math.PI);

/** Boltzmann constant in eV/K: k_B / e. */
export const BOLTZMANN_K_EV_K = BOLTZMANN_K_J_K / ELECTRON_CHARGE_C;

/** Photon energy–wavelength product hc in eV·nm: (h/e) * c * 10^9. */
export const HC_EV_NM = PLANCK_H_EV_S * SPEED_OF_LIGHT_M_S * 1.0e9;

/** Photon energy–wavelength product hc in eV·Angstrom: hc_eV_nm * 10. */
export const HC_ANGSTROM_EV = HC_EV_NM * 10.0;

/**
 * Free-electron Drude plasma frequency squared prefactor for bare electron mass (m_eff = m_e):
 * (hbar * omega_p)^2 / N_e = (e^2 * hbar^2 / (eps_0 * m_e)) * 10^28 ~ 13.788423 eV^2 / (10^28 m^-3)
 */
export const DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3 =
  ((ELECTRON_CHARGE_C * ELECTRON_CHARGE_C * HBAR_EV_S * HBAR_EV_S) /
    (VACUUM_PERMITTIVITY_F_M * ELECTRON_MASS_KG)) *
  1.0e28;

// =============================================================================
// 3. Measured Optical & Electromagnetic Reference Constants
// =============================================================================

/** Measured refractive index of diamond at the sodium D-line (589.3 nm, 20 C). */
export const DIAMOND_REFRACTIVE_INDEX_D_LINE = 2.417;

/** Standard CIE photopic visible spectrum lower wavelength bound (nm). */
export const VISIBLE_SPECTRUM_MIN_NM = 380.0;

/** Standard CIE photopic visible spectrum upper wavelength bound (nm). */
export const VISIBLE_SPECTRUM_MAX_NM = 750.0;

// =============================================================================
// 4. International Colorimetry & Transfer Standards
// =============================================================================

/** CIE 1931 2-degree standard observer D65 whitepoint tristimulus X coordinate (Y = 1). */
export const CIE_D65_WHITEPOINT_X = 0.95047;
/** CIE 1931 2-degree standard observer D65 whitepoint tristimulus Y coordinate. */
export const CIE_D65_WHITEPOINT_Y = 1.00000;
/** CIE 1931 2-degree standard observer D65 whitepoint tristimulus Z coordinate (Y = 1). */
export const CIE_D65_WHITEPOINT_Z = 1.08883;

/** IEC 61966-2-1 sRGB to Linear piecewise linear segment threshold. */
export const SRGB_TO_LINEAR_THRESHOLD = 0.04045;
/** IEC 61966-2-1 Linear to sRGB piecewise linear segment threshold. */
export const LINEAR_TO_SRGB_THRESHOLD = 0.0031308;
/** IEC 61966-2-1 piecewise linear segment slope. */
export const SRGB_LINEAR_SLOPE = 12.92;
/** IEC 61966-2-1 power-curve exponent gamma. */
export const SRGB_GAMMA = 2.4;
/** IEC 61966-2-1 power-curve offset a. */
export const SRGB_OFFSET = 0.055;
