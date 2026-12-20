use vml_core::ga::{Motor3D, Rotor3D};

#[test]
fn test_rotor_identity() {
    let r = Rotor3D::IDENTITY;
    let v = [1.0, 2.0, 3.0];
    let rotated = r.rotate_vector(v);
    assert!((rotated[0] - 1.0).abs() < 1e-10);
    assert!((rotated[1] - 2.0).abs() < 1e-10);
    assert!((rotated[2] - 3.0).abs() < 1e-10);
}

#[test]
fn test_xy_planar_rotation_90_deg() {
    // 90 deg rotation in XY plane should rotate [1, 0, 0] to [0, 1, 0]
    let r = Rotor3D::from_xy_angle(std::f64::consts::FRAC_PI_2);
    let v = [1.0, 0.0, 0.0];
    let rotated = r.rotate_vector(v);
    assert!((rotated[0] - 0.0).abs() < 1e-10);
    assert!((rotated[1] - 1.0).abs() < 1e-10);
    assert!((rotated[2] - 0.0).abs() < 1e-10);
}

#[test]
fn test_yz_planar_rotation_90_deg() {
    // 90 deg rotation in YZ plane should rotate [0, 1, 0] to [0, 0, 1]
    let r = Rotor3D::from_yz_angle(std::f64::consts::FRAC_PI_2);
    let v = [0.0, 1.0, 0.0];
    let rotated = r.rotate_vector(v);
    assert!((rotated[0] - 0.0).abs() < 1e-10);
    assert!((rotated[1] - 0.0).abs() < 1e-10);
    assert!((rotated[2] - 1.0).abs() < 1e-10);
}

#[test]
fn test_xz_planar_rotation_90_deg() {
    // 90 deg rotation in XZ plane should rotate [0, 0, 1] to [1, 0, 0]
    let r = Rotor3D::from_xz_angle(std::f64::consts::FRAC_PI_2);
    let v = [0.0, 0.0, 1.0];
    let rotated = r.rotate_vector(v);
    assert!((rotated[0] - 1.0).abs() < 1e-10);
    assert!((rotated[1] - 0.0).abs() < 1e-10);
    assert!((rotated[2] - 0.0).abs() < 1e-10);
}

#[test]
fn test_rotor_reversion_inverse() {
    let r = Rotor3D::from_planar_rotations_deg(35.0, -45.0, 60.0);
    let rev = r.reverse();
    let comp = r.compose(&rev);

    assert!((comp.s - 1.0).abs() < 1e-7);
    assert!(comp.b.norm() < 1e-7);
}

#[test]
fn test_motor_point_and_normal_transformation() {
    let motor = Motor3D::from_planar_transform([10.0, 20.0, 30.0], 90.0, 0.0, 0.0);

    // Point translates AND rotates
    let pt = [1.0, 0.0, 0.0];
    let pt_prime = motor.transform_point(pt);
    assert!((pt_prime[0] - 10.0).abs() < 1e-10);
    assert!((pt_prime[1] - 21.0).abs() < 1e-10);
    assert!((pt_prime[2] - 30.0).abs() < 1e-10);

    // Normal rotates only, does NOT translate
    let n = [1.0, 0.0, 0.0];
    let n_prime = motor.transform_normal(n);
    assert!((n_prime[0] - 0.0).abs() < 1e-10);
    assert!((n_prime[1] - 1.0).abs() < 1e-10);
    assert!((n_prime[2] - 0.0).abs() < 1e-10);
}

#[test]
fn test_rotor_and_motor_to_matrix_4x4() {
    let rotor = Rotor3D::from_planar_rotations_deg(30.0, 45.0, 60.0);
    let mat = rotor.to_matrix_4x4();

    // Verify matrix transforms vector identically to rotor.rotate_vector
    let v = [3.0f32, -5.0, 7.0];
    let expected = rotor.rotate_vector_f32(v);

    // Matrix vector product: M * [x, y, z, 0]^T
    let mx = mat[0][0] * v[0] + mat[1][0] * v[1] + mat[2][0] * v[2];
    let my = mat[0][1] * v[0] + mat[1][1] * v[1] + mat[2][1] * v[2];
    let mz = mat[0][2] * v[0] + mat[1][2] * v[1] + mat[2][2] * v[2];

    assert!((mx - expected[0]).abs() < 1e-5);
    assert!((my - expected[1]).abs() < 1e-5);
    assert!((mz - expected[2]).abs() < 1e-5);

    // Test Motor3D matrix transformation
    let motor = Motor3D::new(rotor, [12.0, -8.0, 4.0]);
    let motor_mat = motor.to_matrix_4x4();

    let pt = [2.0f32, 4.0, -1.0];
    let pt_expected = motor.transform_point_f32(pt);

    // Matrix vector product: M * [x, y, z, 1]^T
    let px = motor_mat[0][0] * pt[0] + motor_mat[1][0] * pt[1] + motor_mat[2][0] * pt[2] + motor_mat[3][0];
    let py = motor_mat[0][1] * pt[0] + motor_mat[1][1] * pt[1] + motor_mat[2][1] * pt[2] + motor_mat[3][1];
    let pz = motor_mat[0][2] * pt[0] + motor_mat[1][2] * pt[1] + motor_mat[2][2] * pt[2] + motor_mat[3][2];

    assert!((px - pt_expected[0]).abs() < 1e-5);
    assert!((py - pt_expected[1]).abs() < 1e-5);
    assert!((pz - pt_expected[2]).abs() < 1e-5);
}

#[test]
fn test_complex_ga_algebra() {
    use vml_core::ga::ComplexGA;

    // 1. Fundamental property: I^2 = -1 in Geometric Algebra
    let i = ComplexGA::I;
    let i_squared = i.mul(&i);
    assert!((i_squared.s - (-1.0)).abs() < 1e-12);
    assert!(i_squared.b.abs() < 1e-12);

    // 2. Geometric product: (3 + 4I) * (1 - 2I) = (3 - (-8)) + (-6 + 4)I = 11 - 2I
    let z1 = ComplexGA::new(3.0, 4.0);
    let z2 = ComplexGA::new(1.0, -2.0);
    let prod = z1.mul(&z2);
    assert!((prod.s - 11.0).abs() < 1e-12);
    assert!((prod.b - (-2.0)).abs() < 1e-12);

    // 3. Inverse: z * z^-1 = 1
    let inv1 = z1.inv();
    let id = z1.mul(&inv1);
    assert!((id.s - 1.0).abs() < 1e-12);
    assert!(id.b.abs() < 1e-12);

    // 4. Square root: sqrt(z)^2 = z
    let z3 = ComplexGA::new(-7.0, 24.0);
    let sqrt3 = z3.sqrt();
    let re_sq = sqrt3.mul(&sqrt3);
    assert!((re_sq.s - z3.s).abs() < 1e-10);
    assert!((re_sq.b - z3.b).abs() < 1e-10);
}

#[test]
fn test_drude_interband_permittivity_and_optics() {
    use vml_core::ga::{
        drude_interband_permittivity, drude_interband_reflectance, drude_interband_refractive_index,
    };

    let photon_vis = 2.25; // ~550 nm green reference photon

    // 1. Conductor (silver-like: wp=9.0 eV, gamma=0.02 eV, eps_inf=3.7, eg=3.9 eV)
    let eps_metal = drude_interband_permittivity(9.0, 0.02, 3.7, 3.9, photon_vis);
    assert!(eps_metal.s < 0.0, "Metal real permittivity must be negative (plasma screening), got {}", eps_metal.s);

    let n_metal = drude_interband_refractive_index(9.0, 0.02, 3.7, 3.9, photon_vis);
    assert!(n_metal.b > 1.8, "Metal extinction kappa must be large, got {}", n_metal.b);

    let r_metal = drude_interband_reflectance(9.0, 0.02, 3.7, 3.9, photon_vis);
    assert!(r_metal > 0.90 && r_metal <= 1.0, "Metal reflectance must be high Drude plasma mirror, got {}", r_metal);

    // 2. Optical dielectric glass (wp=0, gamma=0, eps_inf=2.28, eg=9.0 eV)
    let eps_glass = drude_interband_permittivity(0.0, 0.0, 2.28, 9.0, photon_vis);
    assert!((eps_glass.s - 2.28).abs() < 1e-6, "Glass permittivity must equal eps_inf, got {}", eps_glass.s);

    let n_glass = drude_interband_refractive_index(0.0, 0.0, 2.28, 9.0, photon_vis);
    assert!(n_glass.b < 1e-6, "Glass extinction kappa must be zero, got {}", n_glass.b);
    assert!((n_glass.s - 2.28_f64.sqrt()).abs() < 1e-6, "Glass index must equal sqrt(eps_inf), got {}", n_glass.s);

    let r_glass = drude_interband_reflectance(0.0, 0.0, 2.28, 9.0, photon_vis);
    assert!((r_glass - 0.0413).abs() < 0.005, "Glass Fresnel reflectance must be ~0.041, got {}", r_glass);

    // 3. Diamond (wp=0, gamma=0, eps_inf=5.84, eg=5.5 eV) -> n ~ 2.4166
    let n_diamond = drude_interband_refractive_index(0.0, 0.0, 5.84, 5.5, photon_vis);
    assert_eq!(n_diamond.b, 0.0);
    assert!((n_diamond.s - 5.84_f64.sqrt()).abs() < 1e-6);

    let r_diamond = drude_interband_reflectance(0.0, 0.0, 5.84, 5.5, photon_vis);
    assert!((r_diamond - 0.172).abs() < 0.005, "Diamond Fresnel reflectance must be ~0.172, got {}", r_diamond);
}
