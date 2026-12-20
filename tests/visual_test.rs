use vml_core::visual::{PropertyBounds, VisualConfig};
use vml_core::ga::{drude_interband_reflectance, drude_interband_refractive_index};

#[test]
fn test_property_bounds_normalization_and_unnormalization() {
    let bounds = PropertyBounds::new(0.0, 10.0);

    assert_eq!(bounds.normalize(0.0), 0.0);
    assert_eq!(bounds.normalize(10.0), 1.0);
    assert!((bounds.normalize(5.0) - 0.5).abs() < 1e-12);
    assert_eq!(bounds.normalize(-1.0), 0.0);
    assert_eq!(bounds.normalize(15.0), 1.0);

    assert_eq!(bounds.unnormalize(0.0), 0.0);
    assert_eq!(bounds.unnormalize(1.0), 10.0);
    assert!((bounds.unnormalize(0.5) - 5.0).abs() < 1e-12);

    for i in 0..=100 {
        let x = (i as f64) * 0.1;
        let roundtrip = bounds.unnormalize(bounds.normalize(x));
        assert!((x - roundtrip).abs() < 1e-12);
    }
}

#[test]
fn test_visual_toml_parsing_and_seven_physical_properties() {
    let toml_str = r##"
name = "StandardPhysicalDomain"
description = "VizDL v1.1 7-parameter physical domain boundaries"

[properties.plasma_energy]
min = 0.0
max = 20.0

[properties.electron_damping]
min = 0.0
max = 5.0

[properties.refractive_index]
min = 1.0
max = 5.0

[properties.energy_gap]
min = 0.0
max = 10.0

[properties.roughness]
min = 0.0
max = 1.0

[properties.scattering]
min = 0.0
max = 1000.0

[properties.excitation]
min = 0.0
max = 1.0
"##;
    let config = VisualConfig::from_toml(toml_str).expect("Failed to parse VisualConfig");
    assert_eq!(config.name, "StandardPhysicalDomain");
    assert_eq!(config.get_bounds("plasma_energy"), PropertyBounds::new(0.0, 20.0));
    assert_eq!(config.get_bounds("electron_damping"), PropertyBounds::new(0.0, 5.0));
    assert_eq!(config.get_bounds("refractive_index"), PropertyBounds::new(1.0, 5.0));
    assert_eq!(config.get_bounds("energy_gap"), PropertyBounds::new(0.0, 10.0));
    assert_eq!(config.get_bounds("roughness"), PropertyBounds::new(0.0, 1.0));
    assert_eq!(config.get_bounds("scattering"), PropertyBounds::new(0.0, 1000.0));
    assert_eq!(config.get_bounds("excitation"), PropertyBounds::new(0.0, 1.0));
}

#[test]
fn test_visual_toml_file_loads_at_root_with_seven_properties() {
    let config = VisualConfig::load_or_default();
    assert_eq!(config.name, "VisualWorld");
    assert_eq!(config.get_bounds("plasma_energy"), PropertyBounds::new(0.0, 20.0));
    assert_eq!(config.get_bounds("electron_damping"), PropertyBounds::new(0.0, 5.0));
    assert_eq!(config.get_bounds("refractive_index"), PropertyBounds::new(1.0, 5.0));
    assert_eq!(config.get_bounds("energy_gap"), PropertyBounds::new(0.0, 10.0));
    assert_eq!(config.get_bounds("roughness"), PropertyBounds::new(0.0, 1.0));
    assert_eq!(config.get_bounds("scattering"), PropertyBounds::new(0.0, 1000.0));
    assert_eq!(config.get_bounds("excitation"), PropertyBounds::new(0.0, 1.0));

    assert!(!std::path::Path::new("visual.toml").exists(), "visual.toml should live in tests/, not repo root");
    assert!(!std::path::Path::new("examples/visual.toml").exists(), "Duplicate examples/visual.toml must be removed");
    let raw_root = std::fs::read_to_string("tests/visual.toml").expect("tests/visual.toml must exist");
    let root_cfg = VisualConfig::from_toml(&raw_root).expect("Failed to parse tests/visual.toml");
    for key in ["plasma_energy", "electron_damping", "refractive_index", "energy_gap", "roughness", "scattering", "excitation"] {
        assert!(root_cfg.properties.contains_key(key), "tests/visual.toml missing key '{}'", key);
    }
    assert!(!root_cfg.properties.contains_key("electron_density"), "tests/visual.toml must not contain legacy electron_density");
}

#[test]
fn test_config_file_overrides_code_level_defaults() {
    use vml_core::visual::{
        DEFAULT_ELECTRON_DAMPING_MAX_EV, DEFAULT_ENERGY_GAP_MAX_EV, DEFAULT_REFRACTIVE_INDEX_MAX,
        DEFAULT_EXCITATION_MAX_FRACTION, DEFAULT_PLASMA_ENERGY_MAX_EV,
        DEFAULT_ROUGHNESS_MAX_SLOPE, DEFAULT_SCATTERING_MAX_PER_M,
    };

    assert_eq!(DEFAULT_PLASMA_ENERGY_MAX_EV, 20.0);
    assert_eq!(DEFAULT_ELECTRON_DAMPING_MAX_EV, 5.0);
    assert_eq!(DEFAULT_REFRACTIVE_INDEX_MAX, 5.0);
    assert_eq!(DEFAULT_ENERGY_GAP_MAX_EV, 10.0);
    assert_eq!(DEFAULT_ROUGHNESS_MAX_SLOPE, 1.0);
    assert_eq!(DEFAULT_SCATTERING_MAX_PER_M, 1000.0);
    assert_eq!(DEFAULT_EXCITATION_MAX_FRACTION, 1.0);

    let partial_toml = r##"
name = "WideGapDomain"
[properties.energy_gap]
min = 0.0
max = 12.0
"##;
    let config = VisualConfig::from_toml(partial_toml).expect("Failed to parse partial TOML");
    assert_eq!(config.get_bounds("energy_gap").max, 12.0);
    assert_eq!(config.get_bounds("plasma_energy").max, DEFAULT_PLASMA_ENERGY_MAX_EV);
    assert_eq!(config.get_bounds("electron_damping").max, DEFAULT_ELECTRON_DAMPING_MAX_EV);
    assert_eq!(config.get_bounds("refractive_index").max, DEFAULT_REFRACTIVE_INDEX_MAX);
    assert_eq!(config.get_bounds("scattering").max, DEFAULT_SCATTERING_MAX_PER_M);
}

#[test]
fn test_unified_drude_interband_conductor_vs_dielectric() {
    // Silver-like conductor
    let r_ag = drude_interband_reflectance(9.0, 0.02, 3.7, 3.9, 2.25);
    assert!(r_ag > 0.95);

    // Clear glass dielectric (wp = 0)
    let n_glass = drude_interband_refractive_index(0.0, 0.0, 2.28, 9.0, 2.25);
    assert!((n_glass.s - 2.28_f64.sqrt()).abs() < 1e-6);
    assert_eq!(n_glass.b, 0.0);
}

#[test]
fn test_tunable_geometric_and_physical_formula_functions() {
    use vml_core::visual::{
        circular_chord_sagitta, circular_chord_sagitta_clamped,
        drude_plasma_energy_sq, evaluate_overhead_softbox_radiance,
        interband_absorption_coefficient, penn_static_refractive_index,
        softbox_aperture_cutoff, DIAMOND_REFRACTIVE_INDEX, DRUDE_PLASMA_COEFF_EV2_PER_10_28_M3,
    };

    let sagitta = circular_chord_sagitta(20.0, 6.0).expect("valid circular chord");
    let expected_sagitta = 20.0 - (400.0 - 9.0f64).sqrt();
    assert!((sagitta - expected_sagitta).abs() < 1e-10);
    assert_eq!(circular_chord_sagitta(2.0, 6.0), None);
    assert_eq!(circular_chord_sagitta_clamped(2.0, 6.0), 3.0);

    let cutoff_345 = softbox_aperture_cutoff(3.0, 4.0);
    assert!((cutoff_345 - 0.60).abs() < 1e-10);
    assert!((evaluate_overhead_softbox_radiance(1.0, 3.0, 4.0, 0.45) - 0.45).abs() < 1e-7);
    assert_eq!(evaluate_overhead_softbox_radiance(0.50, 3.0, 4.0, 0.45), 0.0);

    let omega_p_sq = drude_plasma_energy_sq(1.0, 1.30);
    assert!((omega_p_sq - DRUDE_PLASMA_COEFF_EV2_PER_10_28_M3).abs() < 0.02);

    assert_eq!(penn_static_refractive_index(0.0, DIAMOND_REFRACTIVE_INDEX), 1.0);
    assert_eq!(penn_static_refractive_index(1.0, DIAMOND_REFRACTIVE_INDEX), 2.42);

    assert_eq!(interband_absorption_coefficient(2.0, 2.5, 0.90, 3.80, 0.65), 0.0);
    let abs_above = interband_absorption_coefficient(3.0, 2.5, 0.90, 3.80, 0.65);
    let expected_delta: f64 = (3.0 - 2.25) / 2.5;
    assert!((abs_above - 3.80 * expected_delta.powf(0.65)).abs() < 1e-10);
}

#[test]
fn test_physical_constants_module_accuracy_and_purity() {
    use vml_core::constants::*;
    use vml_core::visual::drude_plasma_energy_sq;

    assert!((PLANCK_H_EV_S - 4.135_667_696e-15).abs() < 1e-22);
    assert!((HBAR_EV_S - 6.582_119_569e-16).abs() < 1e-23);
    assert!((BOLTZMANN_K_EV_K - 8.617_333_262e-5).abs() < 1e-12);
    assert!((HC_EV_NM - 1239.841_984).abs() < 1e-5);
    assert!((HC_ANGSTROM_EV - 12398.419_84).abs() < 1e-4);

    assert!((DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3 - 13.788_423).abs() < 1e-5);
    assert!((DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3 - drude_plasma_energy_sq(1.0, 1.0)).abs() < 1e-10);
    let gold_wp_ev = (5.90 * DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3).sqrt();
    assert!((gold_wp_ev - 9.02).abs() < 0.02);

    assert!((DIAMOND_REFRACTIVE_INDEX_D_LINE - 2.417).abs() < 1e-6);
    assert!((CIE_D65_WHITEPOINT_X - 0.95047).abs() < 1e-6);
    assert_eq!(CIE_D65_WHITEPOINT_Y, 1.0);
    assert!((CIE_D65_WHITEPOINT_Z - 1.08883).abs() < 1e-6);
    assert_eq!(SRGB_TO_LINEAR_THRESHOLD, 0.04045);
    assert_eq!(LINEAR_TO_SRGB_THRESHOLD, 0.0031308);
    assert_eq!(SRGB_LINEAR_SLOPE, 12.92);
    assert_eq!(SRGB_GAMMA, 2.4);
    assert_eq!(SRGB_OFFSET, 0.055);

    let src = std::fs::read_to_string("src/constants.rs").expect("src/constants.rs must exist");
    for line in src.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("pub const ") {
            for banned in [
                "INTERBAND_",
                "STUDIO_",
                "URBACH_",
                "TONEMAP_",
                "HG_MAX_ANISOTROPY",
                "DIELECTRIC_OPTICAL_DEPTH_SCALE",
                "BULK_SCATTERING_",
                "METALLIC_MIN_",
                "DEFAULT_ENERGY_GAP_",
                "METAL_INTERBAND_EPS_INF",
            ] {
                assert!(
                    !trimmed.contains(banned),
                    "Heuristic/model parameter '{}' must not be defined in src/constants.rs",
                    trimmed
                );
            }
        }
    }
}
