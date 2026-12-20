use std::collections::HashMap;
use vml_core::parser::{ObjectConfig, RawMeshConfig, SceneConfig};

#[test]
fn test_mesh_toml_parsing() {
    let toml_str = r##"
        name = "TestCone"
        description = "A unit test cone mesh"

        [surface]
        name = "cone_surface"
        start_point = [0.0, 0.0, 0.0]
        curvature = 1.0

        [path]
        mode = "sweep"
        start_point = [0.0, 0.0, 0.0]
        end_point = [0.0, 0.0, 10.0]
        curvature = 0.0
        scale_profile = [1.0, -0.1]

        [caps]
        start = true
        end = false
    "##;

    let config = ObjectConfig::from_toml(toml_str).expect("Failed to parse valid mesh TOML");
    assert_eq!(config.name, "TestCone");

    let empty_mesh_lib = HashMap::new();
    let empty_profile_lib = HashMap::new();
    let resolved = config.get_resolved_mesh_configs(&empty_mesh_lib, &empty_profile_lib);
    assert_eq!(resolved.len(), 1);

    // Also verify RawMeshConfig::from_toml
    let raw = RawMeshConfig::from_toml(toml_str).expect("Failed to parse RawMeshConfig from TOML");
    assert_eq!(raw.name.as_deref(), Some("TestCone"));
}

#[test]
fn test_object_assembly_toml_parsing() {
    let toml_str = r##"
        name = "Rocket"
        description = "A 3D rocket object assembling modular mesh references"

        [[components]]
        mesh = "engine_nozzle"
        position = [0.0, 0.0, 0.0]

        [[components]]
        mesh = "body_tube"
        position = [0.0, 0.0, 5.0]

        [[components]]
        mesh = "nose_cone"
        position = [0.0, 0.0, 15.0]
    "##;

    let config = ObjectConfig::from_toml(toml_str).expect("Failed to parse valid object assembly TOML");
    assert_eq!(config.name, "Rocket");
    assert_eq!(config.components.as_ref().unwrap().len(), 3);
    assert_eq!(config.components.as_ref().unwrap()[0].mesh, "engine_nozzle");
}

#[test]
fn test_scene_toml_parsing() {
    let toml_str = r##"
        name = "LaunchPadScene"
        description = "A 3D Spaceport Scene assembling multiple positioned and oriented rocket objects"
        lights = ["sunlight", "spotlight"]

        [[objects]]
        object = "rocket"
        position = [0.0, 0.0, 0.0]
        orientation = { xy = 0.0, yz = 0.0, xz = 0.0 }

        [[objects]]
        object = "rocket"
        position = [20.0, 0.0, 0.0]
        orientation = { xy = 15.0, yz = 0.0, xz = 30.0 }
        color = "#38bdf8"

        [[objects]]
        object = "rocket"
        position = [-20.0, 0.0, 0.0]
        orientation = [0.0, 0.0, 45.0]
        color = "#f59e0b"
    "##;

    let scene = SceneConfig::from_toml(toml_str).expect("Failed to parse valid scene TOML");
    assert_eq!(scene.name, "LaunchPadScene");
    assert_eq!(scene.objects.len(), 3);
    assert_eq!(scene.objects[0].object, "rocket");
    assert_eq!(scene.objects[1].position, Some([20.0, 0.0, 0.0]));
    assert_eq!(scene.lights.as_ref().map(|l| l.len()), Some(2));
}

#[test]
fn test_mesh_yaml_parsing() {
    let yaml = r##"
name: "TestCone"
description: "A unit test cone mesh"
surface:
  name: "cone_surface"
  start_point: [0.0, 0.0, 0.0]
  curvature: 1.0
path:
  mode: sweep
  start_point: [0.0, 0.0, 0.0]
  end_point: [0.0, 0.0, 10.0]
  curvature: 0.0
  scale_profile: [1.0, -0.1]
caps:
  start: true
  end: false
"##;

    let config = ObjectConfig::from_yaml(yaml).expect("Failed to parse valid mesh YAML");
    assert_eq!(config.name, "TestCone");

    let empty_mesh_lib = HashMap::new();
    let empty_profile_lib = HashMap::new();
    let resolved = config.get_resolved_mesh_configs(&empty_mesh_lib, &empty_profile_lib);
    assert_eq!(resolved.len(), 1);
}

#[test]
fn test_object_assembly_yaml_parsing() {
    let yaml = r##"
name: "Rocket"
description: "A 3D rocket object assembling modular mesh references"
components:
  - mesh: "engine_nozzle"
    position: [0.0, 0.0, 0.0]
  - mesh: "body_tube"
    position: [0.0, 0.0, 5.0]
  - mesh: "nose_cone"
    position: [0.0, 0.0, 15.0]
"##;

    let config = ObjectConfig::from_yaml(yaml).expect("Failed to parse valid object assembly YAML");
    assert_eq!(config.name, "Rocket");
    assert_eq!(config.components.as_ref().unwrap().len(), 3);
    assert_eq!(config.components.as_ref().unwrap()[0].mesh, "engine_nozzle");
}

#[test]
fn test_scene_yaml_parsing() {
    let yaml = r##"
name: LaunchPadScene
description: A 3D Spaceport Scene assembling multiple positioned and oriented rocket objects

objects:
  - object: rocket
    position: [0, 0, 0]
    orientation:
      xy: 0
      yz: 0
      xz: 0

  - object: rocket
    position: [20, 0, 0]
    orientation:
      xy: 15
      yz: 0
      xz: 30

  - object: rocket
    position: [-20, 0, 0]
    orientation: [0, 0, 45]
"##;

    let scene = SceneConfig::from_yaml(yaml).expect("Failed to parse valid scene YAML");
    assert_eq!(scene.name, "LaunchPadScene");
    assert_eq!(scene.objects.len(), 3);
    assert_eq!(scene.objects[0].object, "rocket");
    assert_eq!(scene.objects[1].position, Some([20.0, 0.0, 0.0]));
}
