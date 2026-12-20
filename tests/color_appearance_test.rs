use std::collections::HashMap;
use vml_core::color::{parse_color_str, ColorValue, DEFAULT_COLOR};
use vml_core::parser::{ObjectConfig, SceneConfig};
use vml_core::{process_toml_to_mesh, process_yaml_to_mesh};

#[test]
fn test_color_parsing_hex_and_names() {
    // 6-digit hex with hash
    let c1 = parse_color_str("#dc2626");
    assert!((c1[0] - 220.0 / 255.0).abs() < 1e-4);
    assert!((c1[1] - 38.0 / 255.0).abs() < 1e-4);
    assert!((c1[2] - 38.0 / 255.0).abs() < 1e-4);

    // 3-digit hex
    let c2 = parse_color_str("#f00");
    assert_eq!(c2, [1.0, 0.0, 0.0]);

    // Named colors
    let c3 = parse_color_str("red");
    assert_eq!(c3, [1.0, 0.0, 0.0]);

    let c4 = parse_color_str("white");
    assert_eq!(c4, [1.0, 1.0, 1.0]);

    let c5 = parse_color_str("dark_slate");
    assert_eq!(c5, [0.2, 0.25, 0.33]);

    // Fallback default color
    let c6 = parse_color_str("nonexistent_color");
    assert_eq!(c6, DEFAULT_COLOR);
}

#[test]
fn test_color_value_array_and_vec() {
    let cv_arr = ColorValue::RgbArray([0.2, 0.4, 0.6]);
    assert_eq!(cv_arr.to_rgb(), [0.2, 0.4, 0.6]);

    let cv_255 = ColorValue::RgbArray([255.0, 0.0, 128.0]);
    assert_eq!(cv_255.to_rgb()[0], 1.0);
    assert_eq!(cv_255.to_rgb()[1], 0.0);
    assert!((cv_255.to_rgb()[2] - 128.0 / 255.0).abs() < 1e-3);
}

#[test]
fn test_mesh_toml_with_color_and_appearance() {
    let toml_str = r##"
        name = "RedCone"
        profile = "circle"
        color = "#dc2626"

        [appearance]
        roughness = 0.2
        metalness = 0.8

        [path]
        mode = "sweep"
        start_point = [0.0, 0.0, 0.0]
        end_point = [0.0, 0.0, 5.0]
        curvature = 0.0
        scale_profile = [1.5, -0.3]

        [caps]
        start = true
        end = false
    "##;

    let mesh = process_toml_to_mesh(toml_str, 16, 20).expect("Mesh generation from TOML should succeed");
    assert!(mesh.vertex_count > 0);
    assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.colors.len(), mesh.vertex_count * 3);

    let expected_r = 220.0 / 255.0;
    let expected_g = 38.0 / 255.0;
    let expected_b = 38.0 / 255.0;

    for i in 0..mesh.vertex_count {
        let r = mesh.colors[i * 3];
        let g = mesh.colors[i * 3 + 1];
        let b = mesh.colors[i * 3 + 2];

        assert!((r - expected_r).abs() < 1e-3, "Red channel mismatch at vertex {}", i);
        assert!((g - expected_g).abs() < 1e-3, "Green channel mismatch at vertex {}", i);
        assert!((b - expected_b).abs() < 1e-3, "Blue channel mismatch at vertex {}", i);
    }
}

#[test]
fn test_object_component_color_overrides_toml() {
    let toml_str = r##"
        name = "MultiColoredRocket"

        [[components]]
        mesh = "engine_nozzle"
        position = [0.0, 0.0, 0.0]
        color = "#334155"

        [[components]]
        mesh = "body_tube"
        position = [0.0, 0.0, 5.0]
        color = "#ffffff"

        [[components]]
        mesh = "nose_cone"
        position = [0.0, 0.0, 15.0]
        color = "#dc2626"
    "##;

    let obj = ObjectConfig::from_toml(toml_str).expect("Valid object TOML");
    let mesh_lib = HashMap::new();
    let profile_lib = HashMap::new();
    let resolved_configs = obj.get_resolved_mesh_configs(&mesh_lib, &profile_lib);

    assert_eq!(resolved_configs.len(), 3);
    assert_eq!(resolved_configs[0].get_effective_color(), parse_color_str("#334155"));
    assert_eq!(resolved_configs[1].get_effective_color(), [1.0, 1.0, 1.0]);
    assert_eq!(resolved_configs[2].get_effective_color(), parse_color_str("#dc2626"));

    let mesh = process_toml_to_mesh(toml_str, 16, 20).expect("Composite mesh generation should succeed");
    assert_eq!(mesh.colors.len(), mesh.positions.len());
}

#[test]
fn test_mesh_yaml_with_color_and_appearance() {
    let yaml = r##"
name: RedCone
profile: circle
color: "#dc2626"
appearance:
  roughness: 0.2
  metalness: 0.8
path:
  mode: sweep
  start_point: [0, 0, 0]
  end_point: [0, 0, 5]
  curvature: 0.0
  scale_profile: [1.5, -0.3]
caps:
  start: true
  end: false
"##;

    let mesh = process_yaml_to_mesh(yaml, 16, 20).expect("Mesh generation should succeed");
    assert!(mesh.vertex_count > 0);
    assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.colors.len(), mesh.vertex_count * 3);
}

#[test]
fn test_object_component_color_overrides() {
    let yaml = r##"
name: MultiColoredRocket
components:
  - mesh: engine_nozzle
    position: [0, 0, 0]
    color: "#334155" # Dark slate nozzle

  - mesh: body_tube
    position: [0, 0, 5]
    color: "#ffffff" # Pure white body

  - mesh: nose_cone
    position: [0, 0, 15]
    color: "#dc2626" # Red nose cone
"##;

    let obj = ObjectConfig::from_yaml(yaml).expect("Valid object YAML");
    let mesh_lib = HashMap::new();
    let profile_lib = HashMap::new();
    let resolved_configs = obj.get_resolved_mesh_configs(&mesh_lib, &profile_lib);

    assert_eq!(resolved_configs.len(), 3);
    assert_eq!(resolved_configs[0].get_effective_color(), parse_color_str("#334155"));
    assert_eq!(resolved_configs[1].get_effective_color(), [1.0, 1.0, 1.0]);
    assert_eq!(resolved_configs[2].get_effective_color(), parse_color_str("#dc2626"));

    let mesh = process_yaml_to_mesh(yaml, 16, 20).expect("Composite mesh generation should succeed");
    assert_eq!(mesh.colors.len(), mesh.positions.len());
}

#[test]
fn test_scene_object_color_override() {
    let toml_str = r##"
        name = "MultiRocketSpaceport"

        [[objects]]
        object = "rocket"
        position = [0.0, 0.0, 0.0]

        [[objects]]
        object = "rocket"
        position = [20.0, 0.0, 0.0]
        color = "#38bdf8"
    "##;

    let scene = SceneConfig::from_toml(toml_str).expect("Valid scene TOML");
    let obj_lib = HashMap::new();
    let mesh_lib = HashMap::new();
    let profile_lib = HashMap::new();

    let scene_mesh = scene.get_resolved_scene_mesh(&obj_lib, &mesh_lib, &profile_lib, 16, 20);
    assert_eq!(scene_mesh.colors.len(), scene_mesh.positions.len());

    let sky_blue = parse_color_str("#38bdf8");
    let half_verts = scene_mesh.vertex_count / 2;

    for i in half_verts..scene_mesh.vertex_count {
        let r = scene_mesh.colors[i * 3];
        let g = scene_mesh.colors[i * 3 + 1];
        let b = scene_mesh.colors[i * 3 + 2];

        assert!((r - sky_blue[0]).abs() < 1e-3);
        assert!((g - sky_blue[1]).abs() < 1e-3);
        assert!((b - sky_blue[2]).abs() < 1e-3);
    }
}
