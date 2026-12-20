//! Condensed-Matter Physical Optics Kernel for VizDL v1.1.
//!
//! Resolves the minimal 7-parameter analytic material model
//! (`plasma_energy`, `electron_damping`, `refractive_index`, `energy_gap`, `roughness`, `scattering`, `excitation`)
//! directly into a 64-byte GPU uniform struct (`eps_inf = refractive_index^2`) with strict Linear-sRGB radiometry.

use bytemuck::{Pod, Zeroable};
use crate::constants::{
    LINEAR_TO_SRGB_THRESHOLD, SRGB_GAMMA, SRGB_LINEAR_SLOPE, SRGB_OFFSET, SRGB_TO_LINEAR_THRESHOLD,
};
use crate::material::MaterialConfig;

/// IEC 61966-2-1 standard transfer curve: sRGB [0.0, 1.0] to Linear-sRGB [0.0, 1.0]
pub fn srgb_to_linear(c: f32) -> f32 {
    let c = c.clamp(0.0, 1.0);
    if c <= SRGB_TO_LINEAR_THRESHOLD {
        c / SRGB_LINEAR_SLOPE
    } else {
        ((c + SRGB_OFFSET) / (1.0 + SRGB_OFFSET)).powf(SRGB_GAMMA)
    }
}

/// IEC 61966-2-1 standard transfer curve: Linear-sRGB [0.0, 1.0] to sRGB [0.0, 1.0]
pub fn linear_to_srgb(c: f32) -> f32 {
    let c = c.clamp(0.0, 1.0);
    if c <= LINEAR_TO_SRGB_THRESHOLD {
        c * SRGB_LINEAR_SLOPE
    } else {
        (1.0 + SRGB_OFFSET) * c.powf(1.0 / SRGB_GAMMA) - SRGB_OFFSET
    }
}

/// Converts an sRGB color triplet [r, g, b] to Linear-sRGB
pub fn srgb_triplet_to_linear(rgb: [f32; 3]) -> [f32; 3] {
    [
        srgb_to_linear(rgb[0]),
        srgb_to_linear(rgb[1]),
        srgb_to_linear(rgb[2]),
    ]
}

/// Converts a Linear-sRGB triplet [r, g, b] to display sRGB
pub fn linear_triplet_to_srgb(rgb: [f32; 3]) -> [f32; 3] {
    [
        linear_to_srgb(rgb[0]),
        linear_to_srgb(rgb[1]),
        linear_to_srgb(rgb[2]),
    ]
}

/// 64-byte GPU-aligned uniform buffer representation of the VizDL v1.1 7-parameter material model.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct GpuMaterial {
    /// Intrinsic albedo in strict Linear-sRGB space
    pub albedo: [f32; 3],
    /// Microfacet RMS slope alpha in [0.0, 1.0]
    pub roughness: f32,

    /// Radiative emission color in Linear-sRGB space
    pub emissive: [f32; 3],
    /// Electronic excitation fraction in [0.0, 1.0]
    pub excitation: f32,

    /// Free-electron plasma energy (hbar * omega_p) in eV
    pub plasma_energy: f32,
    /// Electronic collision rate (hbar * gamma) in eV
    pub damping: f32,
    /// High-frequency bound-electron background permittivity (>= 1.0)
    pub eps_inf: f32,
    /// Interband / absorption onset energy (E_g) in eV
    pub energy_gap: f32,

    /// Bulk volumetric scattering coefficient (sigma_s) in m^-1
    pub scattering: f32,
    /// Derived photopic transmission in [0.0, 1.0]
    pub transmission: f32,
    /// Derived bulk opacity (1 - transmission) in [0.0, 1.0]
    pub opacity: f32,
    pub _pad1: f32,
}

impl Default for GpuMaterial {
    fn default() -> Self {
        Self {
            albedo: srgb_triplet_to_linear([0.506, 0.549, 0.973]),
            roughness: 0.35,
            emissive: [0.0, 0.0, 0.0],
            excitation: 0.0,
            plasma_energy: 0.0,
            damping: 0.0,
            eps_inf: 2.25,
            energy_gap: 9.0,
            scattering: 0.0,
            transmission: 0.96,
            opacity: 0.04,
            _pad1: 0.0,
        }
    }
}

impl GpuMaterial {
    /// Resolves a high-level `MaterialConfig` into exact GPU physical parameters.
    pub fn from_config(config: &MaterialConfig) -> Self {
        let srgb_col = config.get_effective_color();
        let linear_albedo = srgb_triplet_to_linear(srgb_col);

        let roughness = config.get_roughness() as f32;
        let plasma_energy = config.plasma_energy.max(0.0) as f32;
        let damping = config.electron_damping.max(0.0) as f32;
        let eps_inf = config.get_eps_inf() as f32;
        let energy_gap = config.energy_gap.max(0.0) as f32;
        let scattering = config.scattering.max(0.0) as f32;
        let transmission = config.get_transmission() as f32;
        let opacity = config.get_opacity() as f32;
        let excitation = config.get_excitation() as f32;

        let emissive = if excitation > 0.0 {
            [
                linear_albedo[0] * excitation * 4.0,
                linear_albedo[1] * excitation * 4.0,
                linear_albedo[2] * excitation * 4.0,
            ]
        } else {
            [0.0, 0.0, 0.0]
        };

        Self {
            albedo: linear_albedo,
            roughness,
            emissive,
            excitation,
            plasma_energy,
            damping,
            eps_inf,
            energy_gap,
            scattering,
            transmission,
            opacity,
            _pad1: 0.0,
        }
    }

    /// Computes total reflectance (specular Fresnel + diffuse backscattering for opaque media).
    pub fn get_total_reflectivity(&self) -> f32 {
        let r0 = crate::ga::drude_interband_photopic_reflectance(
            self.plasma_energy as f64,
            self.damping as f64,
            self.eps_inf as f64,
            self.energy_gap as f64,
        ) as f32;
        if self.plasma_energy > 0.0 || self.transmission > 0.001 {
            r0
        } else {
            let a = crate::ga::drude_interband_photopic_absorption(
                self.plasma_energy as f64,
                self.damping as f64,
                self.eps_inf as f64,
                self.energy_gap as f64,
                self.scattering as f64,
            ) as f32;
            (1.0 - a).clamp(0.0, 1.0)
        }
    }
}
