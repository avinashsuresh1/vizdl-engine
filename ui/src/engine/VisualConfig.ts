import { parse } from 'smol-toml';
import {
  BOLTZMANN_K_EV_K,
  BOLTZMANN_K_J_K,
  CIE_D65_WHITEPOINT_X,
  CIE_D65_WHITEPOINT_Y,
  CIE_D65_WHITEPOINT_Z,
  DIAMOND_REFRACTIVE_INDEX_D_LINE,
  DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3,
  ELECTRON_CHARGE_C,
  ELECTRON_MASS_KG,
  HBAR_EV_S,
  HC_ANGSTROM_EV,
  HC_EV_NM,
  PLANCK_H_EV_S,
  PLANCK_H_J_S,
  SPEED_OF_LIGHT_M_S,
  VACUUM_PERMITTIVITY_F_M,
  VISIBLE_SPECTRUM_MAX_NM,
  VISIBLE_SPECTRUM_MIN_NM,
} from './PhysicalConstants';

// Re-export genuine universal physical constants & international standards from `PhysicalConstants.ts`.
// Everything defined below in this file is a **domain bound or empirical model parameter**,
// NOT a universal constant of nature.
export {
  BOLTZMANN_K_EV_K,
  BOLTZMANN_K_J_K,
  CIE_D65_WHITEPOINT_X,
  CIE_D65_WHITEPOINT_Y,
  CIE_D65_WHITEPOINT_Z,
  DIAMOND_REFRACTIVE_INDEX_D_LINE,
  DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3,
  ELECTRON_CHARGE_C,
  ELECTRON_MASS_KG,
  HBAR_EV_S,
  HC_ANGSTROM_EV,
  HC_EV_NM,
  PLANCK_H_EV_S,
  PLANCK_H_J_S,
  SPEED_OF_LIGHT_M_S,
  VACUUM_PERMITTIVITY_F_M,
  VISIBLE_SPECTRUM_MAX_NM,
  VISIBLE_SPECTRUM_MIN_NM,
};

/**
 * Global physical domain configuration for VizDL.
 *
 * Defines the physical boundaries [min, max] for the 4 physical material properties:
 * - energy_gap
 * - electron_density
 * - roughness
 * - excitation
 *
 * Provides normalization and un-normalization:
 * u = (x - min) / (max - min) <=> x = min + u * (max - min)
 */

export class PropertyBounds {
  public min: number;
  public max: number;

  constructor(min: number, max: number) {
    this.min = min;
    this.max = max;
  }

  /**
   * Normalizes physical quantity x to dimensionless u in [0, 1]:
   * u = (x - min) / (max - min)
   */
  public normalize(x: number): number {
    const span = this.max - this.min;
    if (Math.abs(span) > 1e-12) {
      return Math.max(0, Math.min(1, (x - this.min) / span));
    }
    return 0.0;
  }

  /**
   * Un-normalizes dimensionless u in [0, 1] to physical quantity x in [min, max]:
   * x = min + u * (max - min)
   */
  public unnormalize(u: number): number {
    const clampedU = Math.max(0, Math.min(1, u));
    return this.min + clampedU * (this.max - this.min);
  }

  /**
   * If value v is in [0, 1], interprets as normalized and un-normalizes it.
   * If v > 1.0, assumes it is already in raw physical units and passes it through.
   */
  public unnormalizeOrPassthrough(v: number): number {
    return v <= 1.0 ? this.unnormalize(v) : v;
  }

  /**
   * If value v > 1.0, normalizes it using the declared bounds: u = (v - min) / (max - min).
   * If value v is in [0, 1], interprets as already normalized and clamps to [0, 1].
   */
  public normalizeOrPassthrough(v: number): number {
    return v > 1.0 ? this.normalize(v) : Math.max(0, Math.min(1, v));
  }
}

/**
 * Clearly labelled code-level physical defaults.
 * Config file (`visual.toml`) values always override these defaults when present.
 */

/** Default minimum free-electron plasma energy in eV (insulators / dielectrics). */
export const DEFAULT_PLASMA_ENERGY_MIN_EV = 0.0;
/** Default maximum free-electron plasma energy in eV (dense metals like Al ~ 15.8 eV). */
export const DEFAULT_PLASMA_ENERGY_MAX_EV = 20.0;

/** Default minimum electronic collision / Drude damping rate in eV (lossless). */
export const DEFAULT_ELECTRON_DAMPING_MIN_EV = 0.0;
/** Default maximum electronic collision / Drude damping rate in eV (heavily damped conductors). */
export const DEFAULT_ELECTRON_DAMPING_MAX_EV = 5.0;

/** Default minimum high-frequency bound-electron background refractive index (vacuum). */
export const DEFAULT_REFRACTIVE_INDEX_MIN = 1.0;
/** Default maximum high-frequency bound-electron background refractive index (squared internally to eps_inf = n^2). */
export const DEFAULT_REFRACTIVE_INDEX_MAX = 5.0;

/** Default minimum bandgap energy in eV (gapless conductors). */
export const DEFAULT_ENERGY_GAP_MIN_EV = 0.0;
/** Default maximum bandgap energy in eV (deep UV optical insulator cutoff, e.g. quartz SiO2 ~ 9.0 eV, insulators <= 10.0 eV). */
export const DEFAULT_ENERGY_GAP_MAX_EV = 10.0;

/** Default minimum microfacet roughness RMS slope (atomically flat specular mirror). */
export const DEFAULT_ROUGHNESS_MIN_SLOPE = 0.0;
/** Default maximum microfacet roughness RMS slope (isotropic Lambertian scatterer limit). */
export const DEFAULT_ROUGHNESS_MAX_SLOPE = 1.0;

/** Default minimum bulk volumetric scattering coefficient in m^-1 (optically clear medium). */
export const DEFAULT_SCATTERING_MIN_PER_M = 0.0;
/** Default maximum bulk volumetric scattering coefficient in m^-1 (opaque ceramic/plastic). */
export const DEFAULT_SCATTERING_MAX_PER_M = 1000.0;

/** Default minimum electronic excitation level (ground state, zero luminescence). */
export const DEFAULT_EXCITATION_MIN_FRACTION = 0.0;
/** Default maximum electronic excitation level (complete population inversion). */
export const DEFAULT_EXCITATION_MAX_FRACTION = 1.0;

/** Default characteristic optical path thickness (meters) used when geometry thickness is not supplied. */
export const DEFAULT_OPTICAL_PATH_DEPTH_M = 0.005;
/** Default dielectric sample radius (micrometers) for Beer-Lambert spectral extinction. */
export const DIELECTRIC_SAMPLE_RADIUS_UM = 1.65;

// =============================================================================
// Empirical / Model Parameters & Domain Defaults (NOT fundamental constants)
// =============================================================================

/**
 * Drude bulk plasma frequency conversion factor:
 * (hbar * omega_p)^2 = (e^2 * hbar^2 / (eps_0 * m*)) * N_e = 10.60 * N_e [eV^2 per 10^28 m^-3]
 * where effective mass ratio m* / m_e ~ 1.30 for noble and transition metals.
 */
export const DRUDE_PLASMA_COEFF_EV2_PER_10_28_M3 = 10.60;

/** Drude bulk electron-phonon collision rate at room temperature (T = 300 K): hbar * gamma_bulk ~ 0.04 eV */
export const DRUDE_BULK_DAMPING_EV = 0.04;

/** Surface microfacet roughness scattering coefficient: hbar * gamma_surface = 0.35 * alpha eV */
export const DRUDE_ROUGHNESS_SCATTERING_COEFF_EV = 0.35;

/** Threshold bandgap separating gapless/intraband transition metals from noble metals with interband absorption (0.10 eV) */
export const INTERBAND_MIN_BANDGAP_EV = 0.10;

/** Fermi-Dirac thermal edge broadening factor at room temperature (E_onset = 0.90 * E_g) */
export const INTERBAND_FERMI_ONSET_RATIO = 0.90;

/** Tauc / van Hove joint density of states exponent for noble metal direct transitions (p = 0.65) */
export const INTERBAND_TAUC_EXPONENT = 0.65;

/** Noble metal interband oscillator strength coefficient (5d -> 6s transitions) */
export const INTERBAND_STRENGTH_COEFF = 3.80;

/** Diamond optical refractive index (standard physical benchmark for dense covalent carbon packing) */
export const DIAMOND_REFRACTIVE_INDEX = 2.42;

/**
 * Dielectric polarizability scale factor derived from the diamond covalent packing limit:
 * Delta n = n_diamond - 1.0 = 2.42 - 1.0 = 1.42
 */
export const DIELECTRIC_POLARIZABILITY_SCALE = 1.42;

/** Minimum conduction electron density threshold for metallic Drude plasma (5.0 * 10^28 m^-3) */
export const METALLIC_MIN_ELECTRON_DENSITY_N_E = 5.0;

/** Normalized conduction electron density threshold for metallic behavior (0.70 on [0, 1] scale) */
export const METALLIC_MIN_NORMALIZED_DENSITY = 0.70;

/** Maximum bandgap energy for metallic plasma conduction (3.0 eV, visible optical boundary) */
export const METALLIC_MAX_BANDGAP_EV = 3.0;

/** Near-UV energy cutoff (~3.20 eV, lambda ~ 387 nm) for wide-bandgap transparent dielectrics */
export const NEAR_UV_BANDGAP_CUTOFF_EV = 3.20;

/** Urbach exponential absorption onset energy width (Delta E = 0.50 eV) */
export const INTERBAND_ABSORPTION_EDGE_WIDTH_EV = 0.50;

/** Peak photopic extinction coefficient for pigmented dielectrics (kappa_max = 0.15) */
export const DIELECTRIC_EXTINCTION_MAX = 0.15;

/** Urbach exponential band tail edge baseline fraction (0.30 baseline, 0.70 slope) */
export const URBACH_TAIL_FRACTION = 0.30;

/** Optical path depth scale in 3D swatch cross-section for spectral color integration (20.0) */
export const DIELECTRIC_OPTICAL_DEPTH_SCALE = 20.0;

/** Normalized electron density boundary where bulk diffuse scattering activates (0.40) */
export const BULK_SCATTERING_DENSITY_THRESHOLD = 0.40;

/** Microfacet RMS slope boundary where surface-induced volume diffusion activates (0.10) */
export const BULK_SCATTERING_ROUGHNESS_THRESHOLD = 0.10;

/** Internal transmittance attenuation path length scale (5.0) */
export const TRANSMISSION_INTERNAL_PATH_SCALE = 5.0;

/** Standard default effective mass ratio m* / m_e for noble and transition metals */
export const DEFAULT_EFFECTIVE_MASS_RATIO = 1.30;

/** Default overhead studio luminaire mounting height in meters */
export const DEFAULT_STUDIO_OVERHEAD_MOUNT_HEIGHT_M = 1.0;
/** Default overhead studio luminaire diffuser radius in meters (4/3 ratio -> cos(theta) = 3/5 = 0.60) */
export const DEFAULT_STUDIO_OVERHEAD_RADIUS_M = 4.0 / 3.0;
/** Default overhead studio luminaire peak radiance */
export const DEFAULT_STUDIO_OVERHEAD_PEAK_RADIANCE = 0.45;

/**
 * Calculates circular chord sagitta height:
 * h = R - sqrt(R^2 - (W/2)^2)
 *
 * Precondition: The diameter D = 2R is the longest chord of a circle.
 * Therefore, a real circular arc can only span the chord if R >= W / 2.
 *
 * Returns null if R < W / 2 (chord width exceeds diameter), or if R <= 0 or W < 0.
 */
export function circularChordSagitta(radius: number, chordWidth: number): number | null {
  if (radius <= 0 || chordWidth < 0) {
    return null;
  }
  const halfW = chordWidth * 0.5;
  if (radius < halfW) {
    return null;
  }
  return radius - Math.sqrt(radius * radius - halfW * halfW);
}

/**
 * Calculates circular chord sagitta with geometric clamping:
 * Clamps R >= W/2 and W >= 0 so that if R < W/2, it smoothly saturates
 * to a full semicircle (h = R = W/2) instead of failing.
 */
export function circularChordSagittaClamped(radius: number, chordWidth: number): number {
  const nonNegW = Math.max(0, chordWidth);
  const minR = nonNegW * 0.5;
  const safeR = Math.max(minR, radius);
  return circularChordSagitta(safeR, nonNegW) ?? 0.0;
}

/**
 * Computes the cosine aperture cutoff for an overhead softbox luminaire:
 * cos(theta_cutoff) = H / sqrt(H^2 + R^2)
 */
export function softboxApertureCutoff(mountingHeight: number, softboxRadius: number): number {
  const denom = Math.sqrt(mountingHeight * mountingHeight + softboxRadius * softboxRadius);
  return denom > 1e-12 ? mountingHeight / denom : 1.0;
}

/**
 * Evaluates overhead softbox luminaire radiance highlight from mounting geometry:
 */
export function evaluateOverheadSoftboxRadiance(
  dirY: number,
  mountingHeight: number = DEFAULT_STUDIO_OVERHEAD_MOUNT_HEIGHT_M,
  softboxRadius: number = DEFAULT_STUDIO_OVERHEAD_RADIUS_M,
  peakRadiance: number = DEFAULT_STUDIO_OVERHEAD_PEAK_RADIANCE
): number {
  const cutoff = softboxApertureCutoff(mountingHeight, softboxRadius);
  const span = 1.0 - cutoff;
  if (dirY > cutoff && span > 1e-6) {
    const normSpan = (dirY - cutoff) / span;
    return normSpan * normSpan * peakRadiance;
  }
  return 0.0;
}

/**
 * Evaluates Drude bulk plasma frequency squared (hbar * omega_p)^2 directly from fundamental CODATA constants:
 * (hbar * omega_p)^2 = (e^2 * hbar^2 / (eps_0 * m_e * (m_eff / m_e))) * (N_e * 10^28)
 */
export function drudePlasmaEnergySq(
  electronDensity10_28_m3: number,
  effectiveMassRatio: number = DEFAULT_EFFECTIVE_MASS_RATIO
): number {
  const mStar = ELECTRON_MASS_KG * effectiveMassRatio;
  const nSi = electronDensity10_28_m3 * 1.0e28;
  const omegaPSqSi = (nSi * ELECTRON_CHARGE_C * ELECTRON_CHARGE_C) / (VACUUM_PERMITTIVITY_F_M * mStar);
  return omegaPSqSi * (HBAR_EV_S * HBAR_EV_S);
}

/**
 * Evaluates Penn model static dielectric refractive index:
 * n_0 = 1 + (n_max - 1) * u_ed
 */
export function pennStaticRefractiveIndex(
  normalizedDensity: number,
  maxRefractiveIndex: number = DIAMOND_REFRACTIVE_INDEX
): number {
  const clampedU = Math.max(0, Math.min(1, normalizedDensity));
  return 1.0 + (maxRefractiveIndex - 1.0) * clampedU;
}

/**
 * Evaluates noble metal interband bound electron absorption (Tauc / van Hove direct transitions):
 */
export function interbandAbsorptionCoefficient(
  photonEnergyEv: number,
  bandgapEv: number,
  onsetRatio: number = INTERBAND_FERMI_ONSET_RATIO,
  strengthCoeff: number = INTERBAND_STRENGTH_COEFF,
  taucExponent: number = INTERBAND_TAUC_EXPONENT
): number {
  const onset = onsetRatio * bandgapEv;
  if (photonEnergyEv >= onset && bandgapEv > 1e-6) {
    const delta = (photonEnergyEv - onset) / bandgapEv;
    return strengthCoeff * Math.pow(delta, taucExponent);
  }
  return 0.0;
}

/** Visible spectrum photon energy boundaries (eV) */
export const VISIBLE_PHOTON_ENERGY_MIN_EV = 1.65; // ~750 nm (red)
export const VISIBLE_PHOTON_ENERGY_MAX_EV = 3.10; // ~400 nm (violet)
export const VISIBLE_BANDGAP_NORM_MIN = 0.05;
export const VISIBLE_BANDGAP_NORM_MAX = 0.90;

/**
 * Spectral wavelength domain boundaries and step size:
 * Range: 2000 Angstrom (200 nm, UV) to 9000 Angstrom (900 nm, near-IR)
 * Step: 200 Angstrom (20 nm) -> exactly 36 discrete spectral wavelengths.
 */
export const SPECTRAL_WAVELENGTH_MIN_ANGSTROM = 2000.0;
export const SPECTRAL_WAVELENGTH_MAX_ANGSTROM = 9000.0;
export const SPECTRAL_WAVELENGTH_STEP_ANGSTROM = 200.0;
export const SPECTRAL_SAMPLE_COUNT = 36;

/**
 * Analytical Wyman, Sloan, & Shirley (2013) CIE 1931 standard observer multi-lobe Gaussian evaluation.
 * lambdaNm in [200, 900] nm.
 */
export function wymanCie1931Xyz(lambdaNm: number): [number, number, number] {
  const g = (l: number, u: number, s1: number, s2: number) => {
    const s = l < u ? s1 : s2;
    const diff = (l - u) / s;
    return Math.exp(-0.5 * diff * diff);
  };
  const x = 1.056 * g(lambdaNm, 599.8, 37.9, 31.0)
          + 0.362 * g(lambdaNm, 442.0, 16.0, 26.7)
          - 0.065 * g(lambdaNm, 501.1, 20.4, 18.9);
  const y = 0.821 * g(lambdaNm, 568.8, 46.9, 40.5)
          + 0.286 * g(lambdaNm, 530.9, 16.3, 31.1);
  const z = 1.217 * g(lambdaNm, 437.0, 11.8, 36.0)
          + 0.681 * g(lambdaNm, 459.0, 26.0, 13.8);
  return [Math.max(0, x), Math.max(0, y), Math.max(0, z)];
}

export interface SpectralGrid {
  wavelengthsAngstrom: number[];
  photonEnergiesEv: number[];
  weightsR: number[];
  weightsG: number[];
  weightsB: number[];
  weightsPhotopicY: number[];
}

let cachedSpectralGrid: SpectralGrid | null = null;

export function getSpectralGrid(): SpectralGrid {
  if (cachedSpectralGrid) return cachedSpectralGrid;

  const wavelengths: number[] = [];
  const energies: number[] = [];
  const rawXyz: [number, number, number][] = [];

  let sumX = 0, sumY = 0, sumZ = 0;

  for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
    const l = SPECTRAL_WAVELENGTH_MIN_ANGSTROM + i * SPECTRAL_WAVELENGTH_STEP_ANGSTROM;
    wavelengths.push(l);
    energies.push(HC_ANGSTROM_EV / l);

    const [x, y, z] = wymanCie1931Xyz(l / 10.0);
    rawXyz.push([x, y, z]);

    sumX += x;
    sumY += y;
    sumZ += z;
  }

  const weightsR: number[] = [];
  const weightsG: number[] = [];
  const weightsB: number[] = [];
  const weightsPhotopicY: number[] = [];

  for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
    const [x, y, z] = rawXyz[i];
    const xNorm = sumX > 1e-12 ? (x / sumX) * CIE_D65_WHITEPOINT_X : 0;
    const yNorm = sumY > 1e-12 ? (y / sumY) * CIE_D65_WHITEPOINT_Y : 0;
    const zNorm = sumZ > 1e-12 ? (z / sumZ) * CIE_D65_WHITEPOINT_Z : 0;

    // Linear sRGB transformation from CIE 1931 XYZ (IEC 61966-2-1):
    weightsR.push( 3.2404542 * xNorm - 1.5371385 * yNorm - 0.4985314 * zNorm);
    weightsG.push(-0.9692660 * xNorm + 1.8760108 * yNorm + 0.0415560 * zNorm);
    weightsB.push( 0.0556434 * xNorm - 0.2040259 * yNorm + 1.0572252 * zNorm);
    weightsPhotopicY.push(yNorm);
  }

  let sumR = 0, sumG = 0, sumB = 0, sumYNorm = 0;
  for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
    sumR += weightsR[i];
    sumG += weightsG[i];
    sumB += weightsB[i];
    sumYNorm += weightsPhotopicY[i];
  }

  if (Math.abs(sumR) > 1e-12) {
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) weightsR[i] /= sumR;
  }
  if (Math.abs(sumG) > 1e-12) {
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) weightsG[i] /= sumG;
  }
  if (Math.abs(sumB) > 1e-12) {
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) weightsB[i] /= sumB;
  }
  if (Math.abs(sumYNorm) > 1e-12) {
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) weightsPhotopicY[i] /= sumYNorm;
  }

  cachedSpectralGrid = {
    wavelengthsAngstrom: wavelengths,
    photonEnergiesEv: energies,
    weightsR,
    weightsG,
    weightsB,
    weightsPhotopicY,
  };
  return cachedSpectralGrid;
}

/**
 * Standard primary visible photon energies in eV for trichromatic spectral evaluation
 * [Red ~650 nm (1.91 eV), Green ~550 nm photopic reference (2.25 eV), Blue ~450 nm (2.75 eV)]:
 * Retained for backwards compatibility; superseded by multi-frequency `SpectralGrid`.
 */
export const VISIBLE_RGB_PHOTON_ENERGIES_EV = [1.91, 2.25, 2.75] as const;


/**
 * Standard default visual.toml configuration content.
 */
export const DEFAULT_VISUAL_TOML = `name = "VisualWorld"
description = "Global physical domain boundaries for the VizDL v1.1 7-parameter condensed-matter material model"

[properties.plasma_energy]
min = ${DEFAULT_PLASMA_ENERGY_MIN_EV}
max = ${DEFAULT_PLASMA_ENERGY_MAX_EV}

[properties.electron_damping]
min = ${DEFAULT_ELECTRON_DAMPING_MIN_EV}
max = ${DEFAULT_ELECTRON_DAMPING_MAX_EV}

[properties.refractive_index]
min = ${DEFAULT_REFRACTIVE_INDEX_MIN}
max = ${DEFAULT_REFRACTIVE_INDEX_MAX}

[properties.energy_gap]
min = ${DEFAULT_ENERGY_GAP_MIN_EV}
max = ${DEFAULT_ENERGY_GAP_MAX_EV}

[properties.roughness]
min = ${DEFAULT_ROUGHNESS_MIN_SLOPE}
max = ${DEFAULT_ROUGHNESS_MAX_SLOPE}

[properties.scattering]
min = ${DEFAULT_SCATTERING_MIN_PER_M}
max = ${DEFAULT_SCATTERING_MAX_PER_M}

[properties.excitation]
min = ${DEFAULT_EXCITATION_MIN_FRACTION}
max = ${DEFAULT_EXCITATION_MAX_FRACTION}
`;

export class VisualConfig {
  public name: string;
  public description?: string;
  public properties: Record<string, PropertyBounds>;

  constructor(
    name: string = 'VisualWorld',
    description: string = 'Global physical domain boundaries for the VizDL v1.1 7-parameter condensed-matter material model',
    properties: Record<string, PropertyBounds> = {}
  ) {
    this.name = name;
    this.description = description;
    this.properties = properties;
  }

  /**
   * Baseline code-level defaults for the v1.1 7-parameter material model.
   */
  public static defaultProperties(): Record<string, PropertyBounds> {
    return {
      plasma_energy: new PropertyBounds(DEFAULT_PLASMA_ENERGY_MIN_EV, DEFAULT_PLASMA_ENERGY_MAX_EV),
      electron_damping: new PropertyBounds(DEFAULT_ELECTRON_DAMPING_MIN_EV, DEFAULT_ELECTRON_DAMPING_MAX_EV),
      refractive_index: new PropertyBounds(DEFAULT_REFRACTIVE_INDEX_MIN, DEFAULT_REFRACTIVE_INDEX_MAX),
      energy_gap: new PropertyBounds(DEFAULT_ENERGY_GAP_MIN_EV, DEFAULT_ENERGY_GAP_MAX_EV),
      roughness: new PropertyBounds(DEFAULT_ROUGHNESS_MIN_SLOPE, DEFAULT_ROUGHNESS_MAX_SLOPE),
      scattering: new PropertyBounds(DEFAULT_SCATTERING_MIN_PER_M, DEFAULT_SCATTERING_MAX_PER_M),
      excitation: new PropertyBounds(DEFAULT_EXCITATION_MIN_FRACTION, DEFAULT_EXCITATION_MAX_FRACTION),
    };
  }

  private static _activeConfig: VisualConfig | null = null;

  public static default(): VisualConfig {
    return VisualConfig.fromToml(DEFAULT_VISUAL_TOML);
  }

  public static getActiveConfig(): VisualConfig {
    if (!this._activeConfig) {
      this._activeConfig = this.default();
    }
    return this._activeConfig;
  }

  public static setActiveConfig(config: VisualConfig): void {
    this._activeConfig = config;
  }

  /**
   * Parses VisualConfig from TOML string.
   * Any property defined in the TOML string overrides the code-level default.
   */
  public static fromToml(tomlStr: string): VisualConfig {
    const parsed = parse(tomlStr) as any;
    const name = parsed.name || 'VisualWorld';
    const description = parsed.description;
    // Start with code-level defaults, then override with config file declarations:
    const properties: Record<string, PropertyBounds> = this.defaultProperties();
    if (parsed.properties && typeof parsed.properties === 'object') {
      for (const [key, val] of Object.entries(parsed.properties)) {
        if (val && typeof val === 'object') {
          const defaultBounds = properties[key] || new PropertyBounds(0.0, 1.0);
          const min = typeof (val as any).min === 'number' ? (val as any).min : defaultBounds.min;
          const max = typeof (val as any).max === 'number' ? (val as any).max : defaultBounds.max;
          properties[key] = new PropertyBounds(min, max);
        }
      }
    }
    return new VisualConfig(name, description, properties);
  }

  /**
   * Retrieves property bounds: config file declarations override code-level defaults.
   */
  public getBounds(property: string): PropertyBounds {
    if (this.properties[property]) {
      return this.properties[property];
    }
    const alias = property === 'bandgap' ? 'energy_gap' : property;
    if (this.properties[alias]) {
      return this.properties[alias];
    }
    switch (property) {
      case 'plasma_energy':
        return new PropertyBounds(DEFAULT_PLASMA_ENERGY_MIN_EV, DEFAULT_PLASMA_ENERGY_MAX_EV);
      case 'electron_damping':
        return new PropertyBounds(DEFAULT_ELECTRON_DAMPING_MIN_EV, DEFAULT_ELECTRON_DAMPING_MAX_EV);
      case 'refractive_index':
        return new PropertyBounds(DEFAULT_REFRACTIVE_INDEX_MIN, DEFAULT_REFRACTIVE_INDEX_MAX);
      case 'energy_gap':
      case 'bandgap':
        return new PropertyBounds(DEFAULT_ENERGY_GAP_MIN_EV, DEFAULT_ENERGY_GAP_MAX_EV);
      case 'roughness':
        return new PropertyBounds(DEFAULT_ROUGHNESS_MIN_SLOPE, DEFAULT_ROUGHNESS_MAX_SLOPE);
      case 'scattering':
        return new PropertyBounds(DEFAULT_SCATTERING_MIN_PER_M, DEFAULT_SCATTERING_MAX_PER_M);
      case 'excitation':
        return new PropertyBounds(DEFAULT_EXCITATION_MIN_FRACTION, DEFAULT_EXCITATION_MAX_FRACTION);
      default:
        return new PropertyBounds(0.0, 1.0);
    }
  }
}
