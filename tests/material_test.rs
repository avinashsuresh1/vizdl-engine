use std::collections::HashMap;
use vml_core::material::MaterialConfig;
use vml_core::parser::{ObjectConfig, SceneConfig};
use vml_core::visual::VisualConfig;

#[test]
fn test_material_toml_parsing_and_defaults() {
    let toml_str = r##"
        name = "TitaniumShield"
        description = "Aerospace heat shield titanium alloy"
        color = "#475569"
        plasma_energy = 9.0
        electron_damping = 0.05
        refractive_index = 1.924
        energy_gap = 3.9
        roughness = 0.10
        scattering = 0.0
    "##;
    let mat = MaterialConfig::from_toml(toml_str).expect("Failed to parse material TOML");
    assert_eq!(mat.name.as_str(), "TitaniumShield");
    assert_eq!(mat.description.as_deref(), Some("Aerospace heat shield titanium alloy"));
    assert_eq!(mat.plasma_energy, 9.0);
    assert_eq!(mat.electron_damping, 0.05);
    assert_eq!(mat.refractive_index, 1.924);
    assert!((mat.get_eps_inf() - 1.924 * 1.924).abs() < 1e-12);
    assert_eq!(mat.energy_gap, 3.9);
    assert_eq!(mat.roughness, 0.10);
    assert_eq!(mat.scattering, 0.0);
    assert!(mat.get_reflectivity() > 0.85);
    assert!(mat.get_transmission() < 1e-6);
    assert!(mat.get_opacity() > 0.999);

    let effective_color = mat.get_effective_color();
    assert!((effective_color[0] - 0.2784).abs() < 0.01);
    assert!((effective_color[1] - 0.3333).abs() < 0.01);
    assert!((effective_color[2] - 0.4117).abs() < 0.01);
}

#[test]
fn test_material_yaml_parsing_and_defaults() {
    let yaml = r##"
name: TitaniumShield
description: Aerospace heat shield titanium alloy
color: "#475569"
plasma_energy: 9.0
electron_damping: 0.05
refractive_index: 1.924
energy_gap: 3.9
roughness: 0.10
scattering: 0.0
"##;
    let mat = MaterialConfig::from_yaml(yaml).expect("Failed to parse material YAML");
    assert_eq!(mat.name.as_str(), "TitaniumShield");
    assert_eq!(mat.plasma_energy, 9.0);
    assert_eq!(mat.electron_damping, 0.05);
    assert_eq!(mat.refractive_index, 1.924);
    assert!((mat.get_eps_inf() - 1.924 * 1.924).abs() < 1e-12);
    assert_eq!(mat.energy_gap, 3.9);
    assert_eq!(mat.roughness, 0.10);
    assert!(mat.get_reflectivity() > 0.85);
    assert!(mat.get_transmission() < 1e-6);
    assert!(mat.get_opacity() > 0.999);
}

#[test]
fn test_builtin_materials() {
    let slate = MaterialConfig::get_builtin_material("dark_slate").expect("dark_slate should exist");
    assert_eq!(slate.name.as_str(), "DarkSlate");
    assert_eq!(slate.roughness, 0.55);
    assert!(slate.get_reflectivity() < 0.10);
    assert!(slate.get_absorption() > 0.85);
    assert!(slate.get_transmission() < 0.02);
    assert!(slate.get_opacity() > 0.98);

    let white = MaterialConfig::get_builtin_material("matte_white").expect("matte_white should exist");
    assert_eq!(white.name.as_str(), "MatteWhite");
    assert_eq!(white.roughness, 0.85);
    assert!(white.get_reflectivity() < 0.20);
    assert!(white.get_transmission() < 0.01);
    assert!(white.get_opacity() > 0.99);

    let red = MaterialConfig::get_builtin_material("glossy_red").expect("glossy_red should exist");
    assert_eq!(red.name.as_str(), "GlossyRed");
    assert_eq!(red.roughness, 0.15);
    assert!(red.get_reflectivity() < 0.20);
    assert!(red.get_transmission() < 0.03);
    assert!(red.get_opacity() > 0.97);

    assert!(MaterialConfig::get_builtin_material("unknown_xyz").is_none());
}

#[test]
fn test_mesh_inheriting_from_material_library() {
    let mesh_yaml = r##"
name: custom_panel
surface: circle
material: solar_blue
path:
  mode: sweep
  start_point: [0.0, 0.0, 0.0]
  end_point: [0.0, 0.0, 4.0]
"##;
    let obj_config = ObjectConfig::from_yaml(mesh_yaml).expect("Failed to parse mesh YAML");

    let mut mat_lib = HashMap::new();
    mat_lib.insert(
        "solar_blue".to_string(),
        MaterialConfig {
            name: "SolarBlue".to_string(),
            description: None,
            plasma_energy: 9.0,
            electron_damping: 0.03,
            refractive_index: 1.924,
            energy_gap: 3.9,
            roughness: 0.1,
            scattering: 0.0,
            color: Some(vml_core::color::ColorValue::String("#2563eb".to_string())),
            excitation: None,
        },
    );

    let resolved = obj_config.get_resolved_mesh_configs_with_materials(
        &HashMap::new(),
        &HashMap::new(),
        &mat_lib,
    );

    assert_eq!(resolved.len(), 1);
    let r = &resolved[0];
    assert_eq!(r.material.as_deref(), Some("solar_blue"));
    let app = r.appearance.as_ref().expect("appearance should be resolved");
    assert_eq!(app.plasma_energy, Some(9.0));
    assert_eq!(app.roughness, Some(0.1));
    assert!(app.reflectivity.unwrap() > 0.85);
    assert!(app.transmission.unwrap() < 1e-6);
}

#[test]
fn test_component_material_override_and_precedence() {
    let rocket_yaml = r##"
name: Rocket
components:
  - mesh: engine_nozzle
    position: [0.0, 0.0, 0.0]
    material: dark_slate
  - mesh: body_tube
    position: [0.0, 0.0, 5.0]
    material: glossy_red
  - mesh: nose_cone
    position: [0.0, 0.0, 15.0]
    color: "#eab308"
    material: dark_slate
"##;
    let obj = ObjectConfig::from_yaml(rocket_yaml).expect("Failed to parse rocket YAML");
    let resolved = obj.get_resolved_mesh_configs_with_materials(
        &HashMap::new(),
        &HashMap::new(),
        &HashMap::new(),
    );
    assert_eq!(resolved.len(), 3);
    assert_eq!(resolved[0].material.as_deref(), Some("dark_slate"));
    let c1 = resolved[1].get_effective_color();
    assert!(c1[0] > 0.50 && c1[0] > c1[1] * 2.0);
    let c2 = resolved[2].get_effective_color();
    assert!((c2[0] - 0.9176).abs() < 0.01);
    assert!((c2[1] - 0.7019).abs() < 0.01);
    assert!((c2[2] - 0.0313).abs() < 0.01);
}

#[test]
fn test_scene_does_not_define_materials_and_preserves_object_mesh_materials() {
    let scene_yaml = r##"
name: Launchpad
objects:
  - object: rocket
    position: [0.0, 0.0, 0.0]
"##;
    let scene = SceneConfig::from_yaml(scene_yaml).expect("Failed to parse scene YAML");
    let mesh = scene.get_resolved_scene_mesh_with_materials(
        &HashMap::new(),
        &HashMap::new(),
        &HashMap::new(),
        &HashMap::new(),
        16,
        16,
    );
    assert!(mesh.vertex_count > 0);
}

#[test]
fn test_profiles_do_not_have_materials() {
    let circle_toml = r##"
name = "circle"
start_point = [0.0, 0.0, 0.0]
curvature = 1.0
"##;
    let profile = vml_core::curve::CurveConfig::from_toml(circle_toml).unwrap();
    assert_eq!(profile.name, "circle");
}

#[test]
fn test_optical_energy_conservation_and_glass_models() {
    let clear = MaterialConfig::get_builtin_material("clear_glass").unwrap();
    assert!((clear.get_ior() - 2.28_f64.sqrt()).abs() < 1e-3);
    assert_eq!(clear.get_roughness(), 0.02);
    assert!((clear.get_reflectivity() - 0.0413).abs() < 1e-3);
    assert_eq!(clear.get_absorption(), 0.0);
    assert!((clear.get_transmission() - (1.0 - clear.get_reflectivity())).abs() < 1e-4);

    let frosted = MaterialConfig::get_builtin_material("frosted_glass").unwrap();
    assert!((frosted.get_ior() - 2.28_f64.sqrt()).abs() < 1e-3);
    assert_eq!(frosted.get_roughness(), 0.4);
    assert!(frosted.get_transmission() < clear.get_transmission(), "Frosted scattering must attenuate direct transmission");

    let diamond = MaterialConfig::get_builtin_material("diamond").unwrap();
    assert!((diamond.get_ior() - 5.84_f64.sqrt()).abs() < 1e-3);
    assert_eq!(diamond.get_absorption(), 0.0);
    assert!(diamond.get_reflectivity() > 0.16 && diamond.get_reflectivity() < 0.18);

    let quartz = MaterialConfig::get_builtin_material("fused_quartz").unwrap();
    assert!((quartz.get_ior() - 2.12_f64.sqrt()).abs() < 1e-3);
    assert_eq!(quartz.get_absorption(), 0.0);

    let amber = MaterialConfig::get_builtin_material("amber_resin").unwrap();
    assert!(amber.get_absorption() > 0.0);
    assert!(amber.get_transmission() > 0.30);
    let amber_col = amber.get_effective_color();
    assert!(amber_col[0] > amber_col[1] && amber_col[1] > amber_col[2]);

    let ti = MaterialConfig::get_builtin_material("titanium").unwrap();
    assert!(ti.get_transmission() < 1e-6);
    assert!(ti.get_reflectivity() > 0.40);
}

#[test]
fn test_material_excitation_and_validation() {
    let config = VisualConfig::load_or_default();

    let passive = MaterialConfig::get_builtin_material("amber_resin").unwrap();
    assert_eq!(passive.get_excitation(), 0.0);
    passive.validate_with_config(&config).unwrap();

    let over_excited = MaterialConfig {
        excitation: Some(2.5),
        ..Default::default()
    };
    assert_eq!(over_excited.get_excitation(), 1.0);

    let bad_eps = MaterialConfig {
        refractive_index: 0.5, // Invalid: < 1.0
        ..Default::default()
    };
    assert!(bad_eps.validate_with_config(&config).is_err(), "refractive_index < 1.0 must fail validation");

    let bad_wp = MaterialConfig {
        plasma_energy: -1.0,
        ..Default::default()
    };
    assert!(bad_wp.validate_with_config(&config).is_err(), "Negative plasma_energy must fail validation");
}

#[test]
fn test_all_toml_materials_are_valid_v1_1_7_param_colorless_materials() {
    let config = VisualConfig::load_or_default();
    let mat_dir = std::path::Path::new("examples/materials");
    let mut count = 0;

    for entry in std::fs::read_dir(mat_dir).expect("Failed to read materials directory") {
        let path = entry.expect("Invalid entry").path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            let content = std::fs::read_to_string(&path).expect("Failed to read material toml");
            assert!(!content.contains("electron_density"), "{:?} still contains legacy electron_density", path);
            for key in ["plasma_energy", "electron_damping", "refractive_index", "energy_gap", "roughness", "scattering"] {
                assert!(content.contains(key), "{:?} missing required v1.1 parameter '{}'", path, key);
            }

            let mat = MaterialConfig::from_toml(&content).expect("Failed to parse material toml");
            assert_eq!(mat.color, None, "Material {:?} must not define arbitrary color", path);
            mat.validate_with_config(&config).expect("Material must lie within visual.toml bounds");

            let r = mat.get_reflectivity();
            let t = mat.get_transmission();
            let a = mat.get_absorption();
            assert!((r + t + a - 1.0).abs() < 1e-4, "{:?} violates R+T+A=1", path);

            if mat.plasma_energy > 0.0 {
                assert!(t < 1e-6, "{:?} conductor must have near-zero bulk transmission", path);
            }

            count += 1;
        }
    }

    assert!(count >= 13, "Expected at least 13 v1.1 material files, got {}", count);
}

#[test]
fn test_scattering_continuously_transitions_clear_to_opaque() {
    let clear = MaterialConfig {
        name: "Clear".to_string(),
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.5,
        energy_gap: 9.0,
        roughness: 0.1,
        scattering: 0.0,
        ..Default::default()
    };
    let hazy = MaterialConfig {
        scattering: 100.0,
        ..clear.clone()
    };
    let opaque = MaterialConfig {
        scattering: 1000.0,
        ..clear.clone()
    };
    assert!(clear.get_transmission() > hazy.get_transmission());
    assert!(hazy.get_transmission() > opaque.get_transmission());
    assert!(opaque.get_transmission() < 0.01);
}
