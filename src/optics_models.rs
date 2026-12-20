//! Encapsulated optical model classes for VizDL v1.1.
//!
//! Each distinct physical or empirical method lives in its own typed struct
//! that owns its parameters and evaluation logic, rather than scattering
//! magic numbers across optical functions or callers.
//!
//! - [`DrudeFreeElectronModel`]: exact free-electron Drude plasma permittivity.
//! - [`TaucInterbandModel`]: empirical Tauc/van Hove interband absorption onset
//!   (default preset fitted to Johnson & Christy 1972 measured Au reflectance).
//! - [`UrbachAbsorptionEdgeModel`]: empirical linear-ramp absorption edge for
//!   dielectrics above `energy_gap`.
//! - [`VolumetricMediumModel`]: Beer-Lambert extinction and volumetric scattering
//!   over a configured optical path depth.
//! - [`UnifiedOpticalModel`]: composes the four method models above with zero
//!   inline magic numbers.

use crate::constants::HC_EV_NM;
use crate::ga::ComplexGA;
use crate::visual::{get_spectral_grid, SPECTRAL_SAMPLE_COUNT};
use std::f64::consts::PI;

/// Exact free-electron Drude plasma response:
/// $$\epsilon_{\text{Drude}}(\omega) = -\frac{\omega_p^2}{\omega^2 + i\gamma\omega}$$
/// Contains zero empirical constants.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct DrudeFreeElectronModel;

impl DrudeFreeElectronModel {
    pub fn permittivity(&self, plasma_energy_ev: f64, damping_ev: f64, photon_energy_ev: f64) -> ComplexGA {
        let wp = plasma_energy_ev.max(0.0);
        let gamma = damping_ev.max(0.0);
        let w = photon_energy_ev.max(1e-6);

        let wp_sq = wp * wp;
        let denom = w * w + gamma * gamma;
        let eps1 = -wp_sq / denom;
        let eps2 = (wp_sq * gamma) / (w * denom).max(1e-6);
        ComplexGA::new(eps1, eps2)
    }
}

/// Empirical Tauc / van Hove direct interband absorption onset model for conductors:
/// $$\Delta\epsilon_2(\omega) = A \left(\frac{\omega - r_{\text{onset}} E_g}{E_g}\right)^p$$
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TaucInterbandModel {
    /// Minimum bandgap (eV) above which interband transitions activate.
    pub min_bandgap_ev: f64,
    /// Thermal broadening onset ratio (`E_onset = onset_ratio * E_g`).
    pub onset_ratio: f64,
    /// Oscillator strength prefactor `A`.
    pub strength_coeff: f64,
    /// Joint-density-of-states power-law exponent `p`.
    pub exponent: f64,
}

impl TaucInterbandModel {
    pub const fn new(
        min_bandgap_ev: f64,
        onset_ratio: f64,
        strength_coeff: f64,
        exponent: f64,
    ) -> Self {
        Self {
            min_bandgap_ev,
            onset_ratio,
            strength_coeff,
            exponent,
        }
    }

    /// Preset fitted to Johnson & Christy (1972) measured gold normal-incidence
    /// reflectance across 420–670 nm (RMS error 0.017).
    pub const fn gold_johnson_christy_1972() -> Self {
        Self::new(0.10, 0.87, 18.0, 0.85)
    }

    pub fn delta_eps2(&self, energy_gap_ev: f64, photon_energy_ev: f64) -> f64 {
        let eg = energy_gap_ev.max(0.0);
        let w = photon_energy_ev.max(1e-6);
        if eg <= self.min_bandgap_ev {
            return 0.0;
        }
        let onset = self.onset_ratio * eg;
        if w < onset {
            return 0.0;
        }
        let delta = (w - onset) / eg.max(1e-6);
        self.strength_coeff * delta.powf(self.exponent)
    }
}

impl Default for TaucInterbandModel {
    fn default() -> Self {
        Self::gold_johnson_christy_1972()
    }
}

/// Empirical linear-ramp Urbach absorption edge approximation for dielectrics
/// above `energy_gap`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UrbachAbsorptionEdgeModel {
    /// Width of the absorption transition edge above `E_g` (eV).
    pub edge_width_ev: f64,
    /// Peak extinction coefficient `kappa_max`.
    pub extinction_max: f64,
    /// Baseline fractional absorption right at `E_g`.
    pub tail_fraction: f64,
    /// Reference polarizability scale (`n_diamond - 1`).
    pub polarizability_scale: f64,
    /// Lower floor on polarizability scaling so low-index tinted dielectrics retain hue.
    pub min_polarizability_factor: f64,
}

impl UrbachAbsorptionEdgeModel {
    pub const fn new(
        edge_width_ev: f64,
        extinction_max: f64,
        tail_fraction: f64,
        polarizability_scale: f64,
        min_polarizability_factor: f64,
    ) -> Self {
        Self {
            edge_width_ev,
            extinction_max,
            tail_fraction,
            polarizability_scale,
            min_polarizability_factor,
        }
    }

    pub const fn default_dielectric() -> Self {
        Self::new(0.50, 0.15, 0.30, 1.42, 0.25)
    }

    pub fn extinction(&self, eps_inf: f64, energy_gap_ev: f64, photon_energy_ev: f64) -> f64 {
        let n_static = eps_inf.max(1.0).sqrt();
        let eg = energy_gap_ev.max(0.0);
        let w = photon_energy_ev.max(1e-6);
        if w < eg {
            return 0.0;
        }
        let u_pol = ((n_static - 1.0) / self.polarizability_scale).clamp(0.0, 1.0);
        let delta = (w - eg) / self.edge_width_ev.max(1e-6);
        let edge = (self.tail_fraction + (1.0 - self.tail_fraction) * delta).clamp(0.0, 1.0);
        self.extinction_max * u_pol.max(self.min_polarizability_factor) * edge
    }
}

impl Default for UrbachAbsorptionEdgeModel {
    fn default() -> Self {
        Self::default_dielectric()
    }
}

/// Bulk optical path and volumetric scattering model encapsulating the
/// characteristic sample thickness used when geometry thickness is omitted.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VolumetricMediumModel {
    /// Characteristic sample radius in micrometers for Beer-Lambert extinction.
    pub sample_radius_um: f64,
    /// Characteristic optical path depth in meters for volumetric scattering.
    pub optical_path_depth_m: f64,
    /// Maximum forward-scattering Henyey-Greenstein anisotropy `g`.
    pub max_hg_anisotropy: f64,
}

impl VolumetricMediumModel {
    pub const fn new(
        sample_radius_um: f64,
        optical_path_depth_m: f64,
        max_hg_anisotropy: f64,
    ) -> Self {
        Self {
            sample_radius_um,
            optical_path_depth_m,
            max_hg_anisotropy,
        }
    }

    pub const fn default_preview() -> Self {
        Self::new(1.65, 0.005, 0.72)
    }

    /// Exact Beer-Lambert transmittance `exp(-4 * pi * kappa * d / lambda)` across diameter `2 * sample_radius_um`.
    pub fn beer_lambert_transmittance(&self, kappa: f64, photon_energy_ev: f64) -> f64 {
        let lambda_um = (HC_EV_NM / photon_energy_ev.max(1e-6)) * 1.0e-3;
        let path_um = 2.0 * self.sample_radius_um.max(0.0);
        (-(4.0 * PI * kappa.max(0.0) * path_um) / lambda_um.max(1e-6)).exp()
    }

    /// Exponential volumetric scattering attenuation `exp(-sigma_s * d)`.
    pub fn scattering_transmittance(&self, scattering_per_m: f64) -> f64 {
        (-scattering_per_m.max(0.0) * self.optical_path_depth_m.max(0.0)).exp()
    }

    /// Forward-scattering anisotropy coupled linearly to smoothness `(1 - roughness)`.
    pub fn anisotropy(&self, roughness: f64) -> f64 {
        self.max_hg_anisotropy * (1.0 - roughness.clamp(0.0, 1.0))
    }
}

impl Default for VolumetricMediumModel {
    fn default() -> Self {
        Self::default_preview()
    }
}

/// Composed VizDL v1.1 optical model uniting free-electron Drude dispersion,
/// interband conductor absorption, dielectric absorption-edge extinction, and
/// volumetric scattering with zero inline magic numbers.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct UnifiedOpticalModel {
    pub drude: DrudeFreeElectronModel,
    pub interband: TaucInterbandModel,
    pub dielectric_edge: UrbachAbsorptionEdgeModel,
    pub medium: VolumetricMediumModel,
}

impl UnifiedOpticalModel {
    pub const fn new(
        drude: DrudeFreeElectronModel,
        interband: TaucInterbandModel,
        dielectric_edge: UrbachAbsorptionEdgeModel,
        medium: VolumetricMediumModel,
    ) -> Self {
        Self {
            drude,
            interband,
            dielectric_edge,
            medium,
        }
    }

    pub const fn v1_1_default() -> Self {
        Self::new(
            DrudeFreeElectronModel,
            TaucInterbandModel::gold_johnson_christy_1972(),
            UrbachAbsorptionEdgeModel::default_dielectric(),
            VolumetricMediumModel::default_preview(),
        )
    }

    pub fn permittivity(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
        photon_energy_ev: f64,
    ) -> ComplexGA {
        let wp = plasma_energy_ev.max(0.0);
        let ei = eps_inf.max(1.0);
        let drude_eps = self.drude.permittivity(wp, damping_ev, photon_energy_ev);
        let extra_eps2 = if wp > 0.0 {
            self.interband.delta_eps2(energy_gap_ev, photon_energy_ev)
        } else {
            0.0
        };
        ComplexGA::new(ei + drude_eps.s, drude_eps.b + extra_eps2)
    }

    pub fn refractive_index(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
        photon_energy_ev: f64,
    ) -> ComplexGA {
        if plasma_energy_ev.max(0.0) > 0.0 {
            self.permittivity(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev, photon_energy_ev)
                .sqrt()
        } else {
            let n_static = eps_inf.max(1.0).sqrt();
            let kappa = self.dielectric_edge.extinction(eps_inf, energy_gap_ev, photon_energy_ev);
            ComplexGA::new(n_static, kappa)
        }
    }

    pub fn reflectance(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
        photon_energy_ev: f64,
    ) -> f64 {
        let n_tilde = self.refractive_index(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev, photon_energy_ev);
        let num = n_tilde.sub(&ComplexGA::ONE);
        let den = n_tilde.add(&ComplexGA::ONE);
        num.div(&den).norm_squared().clamp(0.0, 1.0)
    }

    pub fn transmission(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
        scattering_per_m: f64,
        photon_energy_ev: f64,
    ) -> f64 {
        let n_tilde = self.refractive_index(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev, photon_energy_ev);
        let num = n_tilde.sub(&ComplexGA::ONE);
        let den = n_tilde.add(&ComplexGA::ONE);
        let r = num.div(&den).norm_squared().clamp(0.0, 1.0);
        let unabsorbed = (1.0 - r).max(0.0);
        let beer = self.medium.beer_lambert_transmittance(n_tilde.b, photon_energy_ev);
        let scatter_trans = self.medium.scattering_transmittance(scattering_per_m);
        (unabsorbed * beer * scatter_trans).clamp(0.0, 1.0)
    }

    pub fn spectral_rgb(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
    ) -> [f32; 3] {
        let grid = get_spectral_grid();
        let mut r_accum = 0.0;
        let mut g_accum = 0.0;
        let mut b_accum = 0.0;
        let is_conductor = plasma_energy_ev.max(0.0) > 0.0;

        for i in 0..SPECTRAL_SAMPLE_COUNT {
            let w = grid.photon_energies_ev[i];
            let n_tilde = self.refractive_index(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev, w);
            let sample = if is_conductor {
                let num = n_tilde.sub(&ComplexGA::ONE);
                let den = n_tilde.add(&ComplexGA::ONE);
                num.div(&den).norm_squared().clamp(0.0, 1.0)
            } else {
                self.medium.beer_lambert_transmittance(n_tilde.b, w).clamp(0.0, 1.0)
            };
            r_accum += sample * grid.weights_r[i];
            g_accum += sample * grid.weights_g[i];
            b_accum += sample * grid.weights_b[i];
        }

        [
            r_accum.clamp(0.0, 1.0) as f32,
            g_accum.clamp(0.0, 1.0) as f32,
            b_accum.clamp(0.0, 1.0) as f32,
        ]
    }

    pub fn photopic_reflectance(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
    ) -> f64 {
        let grid = get_spectral_grid();
        let mut total_r = 0.0;
        for i in 0..SPECTRAL_SAMPLE_COUNT {
            let w = grid.photon_energies_ev[i];
            total_r += self.reflectance(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev, w)
                * grid.weights_photopic_y[i];
        }
        total_r.clamp(0.0, 1.0)
    }

    pub fn photopic_transmission(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
        scattering_per_m: f64,
    ) -> f64 {
        let grid = get_spectral_grid();
        let mut total_t = 0.0;
        for i in 0..SPECTRAL_SAMPLE_COUNT {
            let w = grid.photon_energies_ev[i];
            total_t += self.transmission(
                plasma_energy_ev,
                damping_ev,
                eps_inf,
                energy_gap_ev,
                scattering_per_m,
                w,
            ) * grid.weights_photopic_y[i];
        }
        total_t.clamp(0.0, 1.0)
    }

    pub fn photopic_ior(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
    ) -> f64 {
        let grid = get_spectral_grid();
        let mut total_n = 0.0;
        for i in 0..SPECTRAL_SAMPLE_COUNT {
            let w = grid.photon_energies_ev[i];
            let n_tilde = self.refractive_index(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev, w);
            total_n += n_tilde.s * grid.weights_photopic_y[i];
        }
        total_n.max(1.0)
    }

    pub fn photopic_absorption(
        &self,
        plasma_energy_ev: f64,
        damping_ev: f64,
        eps_inf: f64,
        energy_gap_ev: f64,
        scattering_per_m: f64,
    ) -> f64 {
        let r = self.photopic_reflectance(plasma_energy_ev, damping_ev, eps_inf, energy_gap_ev);
        let t = self.photopic_transmission(
            plasma_energy_ev,
            damping_ev,
            eps_inf,
            energy_gap_ev,
            scattering_per_m,
        );
        let a = 1.0 - (r + t);
        if a < 1e-4 { 0.0 } else { a.clamp(0.0, 1.0) }
    }
}
