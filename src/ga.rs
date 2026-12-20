//! 3D Geometric Algebra ($\mathcal{G}_3$ / 3D PGA) Engine
//!
//! Provides deterministic bivector rotors and motors for orientation,
//! scene assembly, and parallel transport along curves.

use serde::{Deserialize, Serialize};

/// 3D Bivector representing oriented plane elements:
/// - `xy` (or $e_{12}$): the XY coordinate plane
/// - `yz` (or $e_{23}$): the YZ coordinate plane
/// - `xz` (or $e_{31}$): the XZ/ZX coordinate plane
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Bivector3D {
    pub yz: f64, // e23 (rotations around X)
    pub xz: f64, // e31 (rotations around Y)
    pub xy: f64, // e12 (rotations around Z)
}

impl Bivector3D {
    pub const ZERO: Self = Self { yz: 0.0, xz: 0.0, xy: 0.0 };

    pub fn new(yz: f64, xz: f64, xy: f64) -> Self {
        Self { yz, xz, xy }
    }

    pub fn norm_squared(&self) -> f64 {
        self.yz * self.yz + self.xz * self.xz + self.xy * self.xy
    }

    pub fn norm(&self) -> f64 {
        self.norm_squared().sqrt()
    }
}

/// Planar spinor / even multivector in 2D Geometric Algebra ($\mathcal{G}_2^+$).
/// Isomorphic to the field of complex numbers $\mathbb{C}$:
/// $z = s + b I$, where $I = e_{12}$ is the unit plane bivector satisfying $I^2 = -1$.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ComplexGA {
    pub s: f64, // Scalar component (Real part)
    pub b: f64, // Bivector component along I = e12 (Imaginary part)
}

impl ComplexGA {
    pub const ZERO: Self = Self { s: 0.0, b: 0.0 };
    pub const ONE: Self = Self { s: 1.0, b: 0.0 };
    pub const I: Self = Self { s: 0.0, b: 1.0 };

    pub fn new(s: f64, b: f64) -> Self {
        Self { s, b }
    }

    pub fn norm_squared(&self) -> f64 {
        self.s * self.s + self.b * self.b
    }

    pub fn norm(&self) -> f64 {
        self.norm_squared().sqrt()
    }

    /// Reversion of the even multivector: $\widetilde{z} = s - b I$ (complex conjugate)
    pub fn reverse(&self) -> Self {
        Self {
            s: self.s,
            b: -self.b,
        }
    }

    /// Geometric product of two planar even multivectors: $z_1 \cdot z_2$
    pub fn mul(&self, other: &Self) -> Self {
        Self {
            s: self.s * other.s - self.b * other.b,
            b: self.s * other.b + self.b * other.s,
        }
    }

    /// Geometric inverse: $z^{-1} = \widetilde{z} / \|z\|^2$
    pub fn inv(&self) -> Self {
        let n2 = self.norm_squared();
        if n2 > 1e-18 {
            Self {
                s: self.s / n2,
                b: -self.b / n2,
            }
        } else {
            Self::ZERO
        }
    }

    /// Geometric division: $z_1 / z_2 = z_1 \cdot z_2^{-1}$
    pub fn div(&self, other: &Self) -> Self {
        self.mul(&other.inv())
    }

    pub fn add(&self, other: &Self) -> Self {
        Self {
            s: self.s + other.s,
            b: self.b + other.b,
        }
    }

    pub fn sub(&self, other: &Self) -> Self {
        Self {
            s: self.s - other.s,
            b: self.b - other.b,
        }
    }

    pub fn scale(&self, factor: f64) -> Self {
        Self {
            s: self.s * factor,
            b: self.b * factor,
        }
    }

    /// Analytical principal square root in Geometric Algebra: $\sqrt{z} = u + v I$
    /// such that $(u + v I)^2 = s + b I$.
    pub fn sqrt(&self) -> Self {
        let r = self.norm();
        let u = ((r + self.s) * 0.5).max(0.0).sqrt();
        let sign = if self.b < 0.0 { -1.0 } else { 1.0 };
        let v = sign * ((r - self.s) * 0.5).max(0.0).sqrt();
        Self { s: u, b: v }
    }
}

/// Evaluates the unified VizDL v1.1 7-parameter complex relative permittivity
/// $\tilde{\epsilon}(\omega) = \epsilon_\infty - \frac{\omega_p^2}{\omega^2 + i\gamma\omega} + \tilde{\epsilon}_{\text{interband}}(\omega; E_g)$
/// by delegating to [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_permittivity(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
    photon_energy_ev: f64,
) -> ComplexGA {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().permittivity(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
        photon_energy_ev,
    )
}

/// Computes the complex refractive index $\tilde{n}(\omega) = n(\omega) + I \kappa(\omega)$
/// by delegating to [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_refractive_index(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
    photon_energy_ev: f64,
) -> ComplexGA {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().refractive_index(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
        photon_energy_ev,
    )
}

/// Exact power reflectance $R = \frac{(n-1)^2 + \kappa^2}{(n+1)^2 + \kappa^2}$ at normal incidence,
/// delegated to [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_reflectance(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
    photon_energy_ev: f64,
) -> f64 {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().reflectance(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
        photon_energy_ev,
    )
}

/// Spectral transmittance combining Beer-Lambert electronic extinction and volumetric bulk scattering,
/// delegated to [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_transmission(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
    scattering_per_m: f64,
    photon_energy_ev: f64,
) -> f64 {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().transmission(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
        scattering_per_m,
        photon_energy_ev,
    )
}

/// Evaluates sRGB intrinsic color directly from the 7-parameter complex refractive index
/// integrated over the 36-point CIE 1931 spectral grid via
/// [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_spectral_rgb(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
) -> [f32; 3] {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().spectral_rgb(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
    )
}

/// Photopic luminous reflectance integrated over the 36-wavelength spectral grid via
/// [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_photopic_reflectance(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
) -> f64 {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().photopic_reflectance(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
    )
}

/// Photopic luminous transmission integrated over the 36-wavelength spectral grid via
/// [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_photopic_transmission(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
    scattering_per_m: f64,
) -> f64 {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().photopic_transmission(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
        scattering_per_m,
    )
}

/// Photopic refractive index integrated over the 36-wavelength spectral grid via
/// [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_photopic_ior(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
) -> f64 {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().photopic_ior(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
    )
}

/// Photopic absorption $A = 1 - R - T$ strictly enforcing energy conservation via
/// [`crate::optics_models::UnifiedOpticalModel::v1_1_default`].
pub fn drude_interband_photopic_absorption(
    plasma_energy_ev: f64,
    damping_ev: f64,
    eps_inf: f64,
    energy_gap_ev: f64,
    scattering_per_m: f64,
) -> f64 {
    crate::optics_models::UnifiedOpticalModel::v1_1_default().photopic_absorption(
        plasma_energy_ev,
        damping_ev,
        eps_inf,
        energy_gap_ev,
        scattering_per_m,
    )
}

/// 3D Rotor representing an orientation in $\mathcal{G}_3$.
/// $R = s + B = s + b_{23} e_{23} + b_{31} e_{31} + b_{12} e_{12}$
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rotor3D {
    pub s: f64, // Scalar part
    pub b: Bivector3D, // Bivector part
}

impl Rotor3D {
    pub const IDENTITY: Self = Self {
        s: 1.0,
        b: Bivector3D::ZERO,
    };

    pub fn new(s: f64, b: Bivector3D) -> Self {
        let mut r = Self { s, b };
        r.normalize();
        r
    }

    /// Normalizes the rotor to unit magnitude
    pub fn normalize(&mut self) {
        let mag = (self.s * self.s + self.b.norm_squared()).sqrt();
        if mag > 1e-12 {
            let inv = 1.0 / mag;
            self.s *= inv;
            self.b.yz *= inv;
            self.b.xz *= inv;
            self.b.xy *= inv;
        } else {
            *self = Self::IDENTITY;
        }
    }

    /// Creates a rotor from a rotation in the XY plane by angle in radians
    pub fn from_xy_angle(rad: f64) -> Self {
        let half = rad * 0.5;
        Self {
            s: half.cos(),
            b: Bivector3D::new(0.0, 0.0, half.sin()),
        }
    }

    /// Creates a rotor from a rotation in the YZ plane by angle in radians
    pub fn from_yz_angle(rad: f64) -> Self {
        let half = rad * 0.5;
        Self {
            s: half.cos(),
            b: Bivector3D::new(half.sin(), 0.0, 0.0),
        }
    }

    /// Creates a rotor from a rotation in the XZ plane by angle in radians
    pub fn from_xz_angle(rad: f64) -> Self {
        let half = rad * 0.5;
        Self {
            s: half.cos(),
            b: Bivector3D::new(0.0, half.sin(), 0.0),
        }
    }

    /// Creates a composite rotor from the 3 VizDL planar rotations (in degrees):
    /// Sequential order: XY plane rotation, followed by YZ plane, followed by XZ plane.
    /// $R = R_{xz} \cdot R_{yz} \cdot R_{xy}$
    pub fn from_planar_rotations_deg(xy_deg: f64, yz_deg: f64, xz_deg: f64) -> Self {
        let r_xy = Self::from_xy_angle(xy_deg.to_radians());
        let r_yz = Self::from_yz_angle(yz_deg.to_radians());
        let r_xz = Self::from_xz_angle(xz_deg.to_radians());

        r_xz.compose(&r_yz.compose(&r_xy))
    }

    /// Geometric product of two rotors: $R_1 \cdot R_2$
    pub fn compose(&self, other: &Self) -> Self {
        let s1 = self.s;
        let bx1 = self.b.yz;
        let by1 = self.b.xz;
        let bz1 = self.b.xy;

        let s2 = other.s;
        let bx2 = other.b.yz;
        let by2 = other.b.xz;
        let bz2 = other.b.xy;

        let s = s1 * s2 - (bx1 * bx2 + by1 * by2 + bz1 * bz2);
        let yz = s1 * bx2 + bx1 * s2 + (by1 * bz2 - bz1 * by2);
        let xz = s1 * by2 + by1 * s2 + (bz1 * bx2 - bx1 * bz2);
        let xy = s1 * bz2 + bz1 * s2 + (bx1 * by2 - by1 * bx2);

        let mut result = Self {
            s,
            b: Bivector3D::new(yz, xz, xy),
        };
        result.normalize();
        result
    }

    /// Reversion of the rotor: $\widetilde{R} = s - B$
    pub fn reverse(&self) -> Self {
        Self {
            s: self.s,
            b: Bivector3D::new(-self.b.yz, -self.b.xz, -self.b.xy),
        }
    }

    /// Rotates a 3D vector $\mathbf{v}$ via the sandwich product: $\mathbf{v}' = R \mathbf{v} \widetilde{R}$
    pub fn rotate_vector(&self, v: [f64; 3]) -> [f64; 3] {
        let bx = self.b.yz;
        let by = self.b.xz;
        let bz = self.b.xy;

        // t = 2 * (b x v)
        let tx = 2.0 * (by * v[2] - bz * v[1]);
        let ty = 2.0 * (bz * v[0] - bx * v[2]);
        let tz = 2.0 * (bx * v[1] - by * v[0]);

        // v' = v + s * t + (b x t)
        let rx = v[0] + self.s * tx + (by * tz - bz * ty);
        let ry = v[1] + self.s * ty + (bz * tx - bx * tz);
        let rz = v[2] + self.s * tz + (bx * ty - by * tx);

        [rx, ry, rz]
    }

    /// Rotates a 3D vector of f32 components
    pub fn rotate_vector_f32(&self, v: [f32; 3]) -> [f32; 3] {
        let res = self.rotate_vector([v[0] as f64, v[1] as f64, v[2] as f64]);
        [res[0] as f32, res[1] as f32, res[2] as f32]
    }

    /// Converts rotor to a 4x4 column-major transformation matrix
    pub fn to_matrix_4x4(&self) -> [[f32; 4]; 4] {
        let c0 = self.rotate_vector([1.0, 0.0, 0.0]);
        let c1 = self.rotate_vector([0.0, 1.0, 0.0]);
        let c2 = self.rotate_vector([0.0, 0.0, 1.0]);
        [
            [c0[0] as f32, c0[1] as f32, c0[2] as f32, 0.0],
            [c1[0] as f32, c1[1] as f32, c1[2] as f32, 0.0],
            [c2[0] as f32, c2[1] as f32, c2[2] as f32, 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ]
    }
}

/// 3D PGA Motor combining a rotation rotor and a translation vector
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Motor3D {
    pub rotor: Rotor3D,
    pub translation: [f64; 3],
}

impl Motor3D {
    pub const IDENTITY: Self = Self {
        rotor: Rotor3D::IDENTITY,
        translation: [0.0, 0.0, 0.0],
    };

    pub fn new(rotor: Rotor3D, translation: [f64; 3]) -> Self {
        Self { rotor, translation }
    }

    pub fn from_planar_transform(
        position: [f64; 3],
        xy_deg: f64,
        yz_deg: f64,
        xz_deg: f64,
    ) -> Self {
        let rotor = Rotor3D::from_planar_rotations_deg(xy_deg, yz_deg, xz_deg);
        Self {
            rotor,
            translation: position,
        }
    }

    /// Transforms a 3D point (rotates then translates)
    pub fn transform_point(&self, p: [f64; 3]) -> [f64; 3] {
        let rotated = self.rotor.rotate_vector(p);
        [
            rotated[0] + self.translation[0],
            rotated[1] + self.translation[1],
            rotated[2] + self.translation[2],
        ]
    }

    /// Transforms a 3D point with f32 coordinates
    pub fn transform_point_f32(&self, p: [f32; 3]) -> [f32; 3] {
        let res = self.transform_point([p[0] as f64, p[1] as f64, p[2] as f64]);
        [res[0] as f32, res[1] as f32, res[2] as f32]
    }

    /// Transforms a surface normal (rotates only, normals do not translate)
    pub fn transform_normal(&self, n: [f64; 3]) -> [f64; 3] {
        self.rotor.rotate_vector(n)
    }

    /// Transforms a surface normal with f32 coordinates
    pub fn transform_normal_f32(&self, n: [f32; 3]) -> [f32; 3] {
        let res = self.transform_normal([n[0] as f64, n[1] as f64, n[2] as f64]);
        [res[0] as f32, res[1] as f32, res[2] as f32]
    }

    /// Converts motor to a 4x4 column-major affine transformation matrix
    pub fn to_matrix_4x4(&self) -> [[f32; 4]; 4] {
        let mut m = self.rotor.to_matrix_4x4();
        m[3] = [
            self.translation[0] as f32,
            self.translation[1] as f32,
            self.translation[2] as f32,
            1.0,
        ];
        m
    }
}
