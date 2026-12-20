use vml_core::material::MaterialConfig;
use vml_core::optics::{linear_to_srgb, srgb_to_linear, GpuMaterial};

#[test]
fn test_srgb_linear_roundtrip() {
    for i in 0..=100 {
        let original = (i as f32) / 100.0;
        let linear = srgb_to_linear(original);
        let roundtrip = linear_to_srgb(linear);
        assert!(
            (original - roundtrip).abs() < 1e-4,
            "Failed roundtrip at {}: got {}",
            original,
            roundtrip
        );
    }
}

#[test]
fn test_glossy_red_gpu_material_linear_albedo() {
    let toml_str = r##"
name = "GlossyRed"
description = "Opaque pigmented dielectric polymer with selective blue-green absorption"
plasma_energy = 0.0
electron_damping = 0.0
refractive_index = 1.5
energy_gap = 2.05
roughness = 0.15
scattering = 800.0
"##;
    let red_config = MaterialConfig::from_toml(toml_str).expect("Failed to parse GlossyRed");
    let gpu_mat = GpuMaterial::from_config(&red_config);

    let srgb_col = red_config.get_effective_color();
    assert!(srgb_col[0] > 0.50, "Red channel must dominate: got {:?}", srgb_col);
    assert!(srgb_col[0] > srgb_col[1] * 2.0, "Red must dominate green: got {:?}", srgb_col);
    assert!(gpu_mat.albedo[0] > gpu_mat.albedo[1] * 3.0, "Linear red must dominate green: got {:?}", gpu_mat.albedo);
    assert!(gpu_mat.transmission < 0.03, "High scattering must suppress direct transmission: got {}", gpu_mat.transmission);
    assert!(gpu_mat.opacity > 0.97);
    assert_eq!(gpu_mat.plasma_energy, 0.0);
    assert_eq!(gpu_mat.eps_inf, 2.25);
    assert_eq!(gpu_mat.energy_gap, 2.05);
    assert_eq!(gpu_mat.scattering, 800.0);
    assert_eq!(gpu_mat.roughness, 0.15);
}

#[test]
fn test_multi_frequency_spectral_36_points_and_cie_1931_parity() {
    use vml_core::visual::{
        get_spectral_grid, SPECTRAL_SAMPLE_COUNT, SPECTRAL_WAVELENGTH_MAX_ANGSTROM,
        SPECTRAL_WAVELENGTH_MIN_ANGSTROM, SPECTRAL_WAVELENGTH_STEP_ANGSTROM,
    };
    use vml_core::ga::{
        drude_interband_photopic_reflectance, drude_interband_photopic_transmission,
        drude_interband_spectral_rgb,
    };

    let grid = get_spectral_grid();
    assert_eq!(SPECTRAL_SAMPLE_COUNT, 36);
    assert_eq!(grid.wavelengths_angstrom[0], SPECTRAL_WAVELENGTH_MIN_ANGSTROM);
    assert_eq!(grid.wavelengths_angstrom[35], SPECTRAL_WAVELENGTH_MAX_ANGSTROM);
    assert_eq!(grid.wavelengths_angstrom[1] - grid.wavelengths_angstrom[0], SPECTRAL_WAVELENGTH_STEP_ANGSTROM);

    assert!((grid.photon_energies_ev[0] - 6.1992).abs() < 0.01);
    assert!((grid.photon_energies_ev[35] - 1.3776).abs() < 0.01);

    let sum_r: f64 = grid.weights_r.iter().sum();
    let sum_g: f64 = grid.weights_g.iter().sum();
    let sum_b: f64 = grid.weights_b.iter().sum();
    let sum_y: f64 = grid.weights_photopic_y.iter().sum();
    assert!((sum_r - 1.0).abs() < 1e-10);
    assert!((sum_g - 1.0).abs() < 1e-10);
    assert!((sum_b - 1.0).abs() < 1e-10);
    assert!((sum_y - 1.0).abs() < 1e-10);

    // Wide-gap clear dielectric -> white spectrum
    let col_white = drude_interband_spectral_rgb(0.0, 0.0, 2.40, 9.0);
    assert!((col_white[0] - 1.0).abs() < 1e-3);
    assert!((col_white[1] - 1.0).abs() < 1e-3);
    assert!((col_white[2] - 1.0).abs() < 1e-3);

    // Silver-like conductor (wp=9.0, gamma=0.02, eps_inf=3.7, eg=3.9)
    let col_silver = drude_interband_spectral_rgb(9.0, 0.02, 3.7, 3.9);
    assert!(col_silver[0] > 0.90 && col_silver[1] > 0.90 && col_silver[2] > 0.90);
    let photopic_r = drude_interband_photopic_reflectance(9.0, 0.02, 3.7, 3.9);
    assert!(photopic_r > 0.95);
    let photopic_t = drude_interband_photopic_transmission(9.0, 0.02, 3.7, 3.9, 0.0);
    assert!(photopic_t < 1e-6);
}

#[test]
fn test_conservation_of_energy_all_materials() {
    let mat_dir = std::path::Path::new("examples/materials");
    let config = vml_core::visual::VisualConfig::load_or_default();
    let mut count = 0;
    for entry in std::fs::read_dir(mat_dir).expect("Failed to read materials directory") {
        let path = entry.expect("Invalid entry").path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            let content = std::fs::read_to_string(&path).expect("Failed to read material toml");
            let mat = MaterialConfig::from_toml(&content).expect("Failed to parse material toml");
            mat.validate_with_config(&config).expect("Material failed visual.toml validation");

            let r = mat.get_reflectivity();
            let t = mat.get_transmission();
            let a = mat.get_absorption();
            let total = r + t + a;
            assert!(
                (total - 1.0).abs() < 1e-4,
                "Material {:?} violates R + T + A = 1: R({}) + T({}) + A({}) = {}",
                path, r, t, a, total
            );
            count += 1;
        }
    }
    assert!(count >= 13, "Expected at least 13 material examples, got {}", count);
}

#[test]
fn test_metallic_conductors_drude_properties() {
    let metal_toml = r##"
name = "PolishedMetal"
plasma_energy = 9.0
electron_damping = 0.02
refractive_index = 1.924
energy_gap = 3.9
roughness = 0.05
scattering = 0.0
"##;
    let metal = MaterialConfig::from_toml(metal_toml).expect("Failed to parse PolishedMetal");
    let gpu_mat = GpuMaterial::from_config(&metal);

    assert_eq!(std::mem::size_of::<GpuMaterial>(), 64);
    assert_eq!(gpu_mat.plasma_energy, 9.0);
    assert_eq!(gpu_mat.damping, 0.02);
    assert!((gpu_mat.eps_inf - 1.924 * 1.924).abs() < 1e-4);
    assert_eq!(gpu_mat.energy_gap, 3.9);
    assert!(gpu_mat.transmission < 1e-6);
    assert!(gpu_mat.opacity > 0.999);
    assert!(metal.get_reflectivity() >= 0.95);

    // Gold with 5d -> 6s interband absorption (Eg = 2.4 eV, eps_inf = 9.8)
    let gold = MaterialConfig::get_builtin_material("gold").expect("Failed to get Gold");
    let gpu_gold = GpuMaterial::from_config(&gold);
    assert!(gold.get_reflectivity() >= 0.70);
    assert!(gpu_gold.transmission < 1e-6);
    assert!(gpu_gold.albedo[0] > gpu_gold.albedo[2] * 2.5, "Gold red must exceed blue: {:?}", gpu_gold.albedo);

    // Damping effect: higher collision rate strictly lowers reflectance (Ag vs lossy Ti)
    let silver_r = MaterialConfig::get_builtin_material("polished_metal").unwrap().get_reflectivity();
    let ti_r = MaterialConfig::get_builtin_material("titanium").unwrap().get_reflectivity();
    assert!(silver_r > ti_r, "Low-damping silver ({}) must out-reflect damped titanium ({})", silver_r, ti_r);
}

#[test]
fn test_excited_material_radiant_emission() {
    let excited_toml = r##"
name = "ExcitedRuby"
plasma_energy = 0.0
electron_damping = 0.0
refractive_index = 1.5
energy_gap = 2.05
roughness = 0.15
scattering = 800.0
excitation = 0.8
"##;
    let ruby = MaterialConfig::from_toml(excited_toml).expect("Failed to parse ExcitedRuby");
    let gpu_mat = GpuMaterial::from_config(&ruby);

    assert_eq!(gpu_mat.excitation, 0.8);
    assert!((gpu_mat.emissive[0] - gpu_mat.albedo[0] * 0.8 * 4.0).abs() < 1e-4);
    assert!((gpu_mat.emissive[1] - gpu_mat.albedo[1] * 0.8 * 4.0).abs() < 1e-4);
    assert!((gpu_mat.emissive[2] - gpu_mat.albedo[2] * 0.8 * 4.0).abs() < 1e-4);
    assert!(gpu_mat.emissive[0] > gpu_mat.emissive[1] * 3.0);
}

#[test]
fn test_dump_all_material_properties() {
    let mats = [
        "amber_resin", "clear_glass", "dark_slate", "diamond",
        "frosted_glass", "fused_quartz", "glossy_red", "gold",
        "matte_white", "polished_metal", "radiant_sun", "tinted_glass", "titanium",
    ];
    println!("\n=== VIZDL v1.1 7-PARAMETER OPTICAL PROPERTIES DUMP ===");
    for name in mats {
        let mat = MaterialConfig::get_builtin_material(name).unwrap();
        let gpu_mat = GpuMaterial::from_config(&mat);
        println!(
            "{:<16} wp={:<4.1} g={:<4.2} ei={:<4.2} Eg={:<4.2} r={:<4.2} s={:<6.1} | Albedo=[{:.3}, {:.3}, {:.3}] | R={:.3} T={:.3} A={:.3} IOR={:.3}",
            name,
            mat.plasma_energy, mat.electron_damping, mat.refractive_index, mat.energy_gap, mat.roughness, mat.scattering,
            gpu_mat.albedo[0], gpu_mat.albedo[1], gpu_mat.albedo[2],
            mat.get_reflectivity(), mat.get_transmission(), mat.get_absorption(), mat.get_ior()
        );
        match name {
            "gold" => {
                assert!(mat.get_reflectivity() >= 0.70);
                assert!(gpu_mat.transmission < 1e-6);
                assert!(gpu_mat.albedo[0] > gpu_mat.albedo[2] * 2.5);
            }
            "polished_metal" => {
                assert!(mat.get_reflectivity() >= 0.95);
                assert!(gpu_mat.transmission < 1e-6);
            }
            "clear_glass" | "fused_quartz" => {
                assert!(mat.get_transmission() > 0.90);
                assert!(mat.get_absorption() < 1e-4);
            }
            "diamond" => {
                assert!((mat.get_ior() - 2.4166).abs() < 0.01);
                assert!(mat.get_transmission() > 0.80);
            }
            _ => {}
        }
    }
    println!("======================================================\n");
}

#[test]
fn test_encapsulated_optical_model_classes_and_shader_parity() {
    use vml_core::ga::{
        drude_interband_permittivity, drude_interband_photopic_absorption,
        drude_interband_photopic_ior, drude_interband_photopic_reflectance,
        drude_interband_photopic_transmission, drude_interband_reflectance,
        drude_interband_refractive_index, drude_interband_spectral_rgb,
        drude_interband_transmission,
    };
    use vml_core::optics_models::{
        DrudeFreeElectronModel, TaucInterbandModel, UnifiedOpticalModel,
        UrbachAbsorptionEdgeModel, VolumetricMediumModel,
    };

    // 1. DrudeFreeElectronModel: exact analytic formula with zero empirical constants
    let drude = DrudeFreeElectronModel;
    let d_eps = drude.permittivity(9.0, 0.07, 2.5);
    let denom = 2.5_f64 * 2.5 + 0.07 * 0.07;
    assert!((d_eps.s - (-81.0 / denom)).abs() < 1e-12);
    assert!((d_eps.b - (81.0 * 0.07 / (2.5 * denom))).abs() < 1e-12);
    assert_eq!(drude.permittivity(0.0, 0.5, 2.5).s, 0.0);
    assert_eq!(drude.permittivity(0.0, 0.5, 2.5).b, 0.0);

    // 2. TaucInterbandModel: preset vs custom parameters
    let tauc = TaucInterbandModel::gold_johnson_christy_1972();
    assert_eq!(tauc.delta_eps2(0.05, 3.0), 0.0); // below min_bandgap_ev
    assert_eq!(tauc.delta_eps2(2.4, 2.0), 0.0); // below onset_ratio * 2.4 = 2.088
    let above_default = tauc.delta_eps2(2.4, 2.6);
    assert!(above_default > 0.0);
    let custom_tauc = TaucInterbandModel::new(0.10, 0.87, 9.0, 0.85);
    assert!((custom_tauc.delta_eps2(2.4, 2.6) - above_default * 0.5).abs() < 1e-12);

    // 3. UrbachAbsorptionEdgeModel: preset vs custom parameters
    let urbach = UrbachAbsorptionEdgeModel::default_dielectric();
    assert_eq!(urbach.extinction(2.25, 2.5, 2.4), 0.0); // transparent below Eg
    let k_edge = urbach.extinction(2.25, 2.5, 2.5);
    let k_deep = urbach.extinction(2.25, 2.5, 3.5);
    assert!(k_edge > 0.0 && k_deep > k_edge);
    let custom_urbach = UrbachAbsorptionEdgeModel::new(0.50, 0.30, 0.30, 1.42, 0.25);
    assert!((custom_urbach.extinction(2.25, 2.5, 3.5) - k_deep * 2.0).abs() < 1e-12);

    // 4. VolumetricMediumModel: exact Beer-Lambert, scattering, and HG anisotropy
    let medium = VolumetricMediumModel::default_preview();
    assert!((medium.beer_lambert_transmittance(0.0, 2.5) - 1.0).abs() < 1e-12);
    assert!((medium.scattering_transmittance(0.0) - 1.0).abs() < 1e-12);
    assert!((medium.scattering_transmittance(200.0) - (-1.0_f64).exp()).abs() < 1e-12);
    assert!((medium.anisotropy(0.0) - medium.max_hg_anisotropy).abs() < 1e-12);
    assert!((medium.anisotropy(1.0) - 0.0).abs() < 1e-12);
    let thicker = VolumetricMediumModel::new(3.3, 0.01, 0.5);
    assert!(thicker.beer_lambert_transmittance(0.05, 2.5) < medium.beer_lambert_transmittance(0.05, 2.5));
    assert!(thicker.scattering_transmittance(100.0) < medium.scattering_transmittance(100.0));

    // 5. UnifiedOpticalModel parity with ga::drude_interband_*
    let model = UnifiedOpticalModel::v1_1_default();
    assert_eq!(
        model.permittivity(9.0, 0.07, 9.8, 2.4, 2.5),
        drude_interband_permittivity(9.0, 0.07, 9.8, 2.4, 2.5)
    );
    assert_eq!(
        model.refractive_index(0.0, 0.0, 2.25, 2.15, 2.6),
        drude_interband_refractive_index(0.0, 0.0, 2.25, 2.15, 2.6)
    );
    assert_eq!(
        model.reflectance(9.0, 0.07, 9.8, 2.4, 2.38),
        drude_interband_reflectance(9.0, 0.07, 9.8, 2.4, 2.38)
    );
    assert_eq!(
        model.transmission(0.0, 0.0, 2.25, 2.15, 10.0, 2.6),
        drude_interband_transmission(0.0, 0.0, 2.25, 2.15, 10.0, 2.6)
    );
    assert_eq!(
        model.spectral_rgb(9.0, 0.07, 9.8, 2.4),
        drude_interband_spectral_rgb(9.0, 0.07, 9.8, 2.4)
    );
    assert_eq!(
        model.photopic_reflectance(9.0, 0.07, 9.8, 2.4),
        drude_interband_photopic_reflectance(9.0, 0.07, 9.8, 2.4)
    );
    assert_eq!(
        model.photopic_transmission(0.0, 0.0, 2.25, 2.15, 10.0),
        drude_interband_photopic_transmission(0.0, 0.0, 2.25, 2.15, 10.0)
    );
    assert_eq!(
        model.photopic_ior(9.0, 0.07, 9.8, 2.4),
        drude_interband_photopic_ior(9.0, 0.07, 9.8, 2.4)
    );
    assert_eq!(
        model.photopic_absorption(0.0, 0.0, 2.25, 2.15, 10.0),
        drude_interband_photopic_absorption(0.0, 0.0, 2.25, 2.15, 10.0)
    );

    // 6. Custom UnifiedOpticalModel changes output deterministically
    let custom_model = UnifiedOpticalModel::new(drude, custom_tauc, custom_urbach, thicker);
    assert!(custom_model.permittivity(9.0, 0.07, 9.8, 2.4, 2.6).b < model.permittivity(9.0, 0.07, 9.8, 2.4, 2.6).b);

    // 7. Shader constant parity with Rust model presets
    let wgsl = std::fs::read_to_string("src/render/shaders/vizdl_pbr.wgsl")
        .expect("Failed to read vizdl_pbr.wgsl");
    let expected_constants: [(&str, f64); 12] = [
        ("INTERBAND_MIN_BANDGAP_EV", tauc.min_bandgap_ev),
        ("INTERBAND_FERMI_ONSET_RATIO", tauc.onset_ratio),
        ("INTERBAND_STRENGTH_COEFF", tauc.strength_coeff),
        ("INTERBAND_TAUC_EXPONENT", tauc.exponent),
        ("INTERBAND_ABSORPTION_EDGE_WIDTH_EV", urbach.edge_width_ev),
        ("DIELECTRIC_EXTINCTION_MAX", urbach.extinction_max),
        ("URBACH_TAIL_FRACTION", urbach.tail_fraction),
        ("DIELECTRIC_POLARIZABILITY_SCALE", urbach.polarizability_scale),
        ("URBACH_MIN_POLARIZABILITY_FACTOR", urbach.min_polarizability_factor),
        ("DIELECTRIC_SAMPLE_RADIUS_UM", medium.sample_radius_um),
        ("DEFAULT_OPTICAL_PATH_DEPTH_M", medium.optical_path_depth_m),
        ("HG_MAX_ANISOTROPY", medium.max_hg_anisotropy),
    ];
    for (name, expected) in expected_constants {
        let prefix = format!("const {}: f32 = ", name);
        let line = wgsl
            .lines()
            .find(|l| l.trim_start().starts_with(&prefix))
            .unwrap_or_else(|| panic!("Missing shader constant {}", name));
        let val_str = line
            .trim_start()
            .strip_prefix(&prefix)
            .unwrap()
            .trim_end_matches(';')
            .trim();
        let val: f64 = val_str.parse().unwrap();
        assert!(
            (val - expected).abs() < 1e-9,
            "Shader constant {} mismatch: got {}, expected {}",
            name, val, expected
        );
    }

    // 8. Ensure ga.rs delegates rather than embedding raw interband fit literals
    let ga_src = std::fs::read_to_string("src/ga.rs").expect("Failed to read src/ga.rs");
    for banned in ["0.87", "18.0", "0.85", "1.65", "0.005"] {
        assert!(
            !ga_src.contains(banned),
            "src/ga.rs should delegate to UnifiedOpticalModel rather than hardcoding '{}'",
            banned
        );
    }
}
