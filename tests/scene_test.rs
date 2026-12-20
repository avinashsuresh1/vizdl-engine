use vml_core::{process_toml_to_mesh, process_yaml_to_mesh};

#[test]
fn test_scene_mesh_generation_via_process_toml() {
    let toml_str = r#"
        name = "TestLaunchPadScene"
        description = "A 3D Spaceport Scene assembling multiple positioned and oriented rocket objects"

        [[objects]]
        object = "rocket"
        position = [0.0, 0.0, 0.0]
        orientation = { xy = 0.0, yz = 0.0, xz = 0.0 }

        [[objects]]
        object = "rocket"
        position = [20.0, 0.0, 0.0]
        orientation = { xy = 15.0, yz = 0.0, xz = 30.0 }

        [[objects]]
        object = "rocket"
        position = [-20.0, 0.0, 0.0]
        orientation = [0.0, 0.0, 45.0]
    "#;

    let mesh_res = process_toml_to_mesh(toml_str, 16, 16);
    assert!(mesh_res.is_ok(), "Expected scene TOML to generate mesh successfully: {:?}", mesh_res.err());

    let mesh = mesh_res.unwrap();
    assert!(mesh.vertex_count > 0);
    assert!(mesh.index_count > 0);
    assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.normals.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.uvs.len(), mesh.vertex_count * 2);
}

#[test]
fn test_scene_mesh_generation_via_process_yaml() {
    let yaml = r#"
name: TestLaunchPadScene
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
"#;

    let mesh_res = process_yaml_to_mesh(yaml, 16, 16);
    assert!(mesh_res.is_ok(), "Expected scene YAML to generate mesh successfully: {:?}", mesh_res.err());

    let mesh = mesh_res.unwrap();
    assert!(mesh.vertex_count > 0);
    assert!(mesh.index_count > 0);
    assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.normals.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.uvs.len(), mesh.vertex_count * 2);
}

#[test]
fn test_excited_objects_emit_lights_into_scene() {
    use std::collections::HashMap;
    use vml_core::material::MaterialConfig;
    use vml_core::parser::{ObjectConfig, SceneConfig};

    let scene_toml = r#"
name = "BeaconSpaceport"

[[objects]]
object = "passive_tower"
position = [0.0, 0.0, 0.0]

[[objects]]
object = "excited_beacon"
position = [10.0, 20.0, 30.0]
"#;
    let scene = SceneConfig::from_toml(scene_toml).expect("Failed to parse scene");

    let mut mat_lib = HashMap::new();
    mat_lib.insert(
        "amber_glow".to_string(),
        MaterialConfig {
            name: "AmberGlow".to_string(),
            description: None,
            plasma_energy: 0.0,
            electron_damping: 0.0,
            refractive_index: 1.539,
            energy_gap: 2.35,
            roughness: 0.1,
            scattering: 0.0,
            color: None,
            excitation: Some(0.8),
        },
    );
    mat_lib.insert(
        "passive_alloy".to_string(),
        MaterialConfig {
            name: "PassiveAlloy".to_string(),
            description: None,
            plasma_energy: 9.0,
            electron_damping: 0.05,
            refractive_index: 1.924,
            energy_gap: 0.0,
            roughness: 0.5,
            scattering: 0.0,
            color: None,
            excitation: Some(0.0),
        },
    );

    let tower_toml = r#"
name = "passive_tower"
material = "passive_alloy"
surface = "circle"
[path]
mode = "sweep"
start_point = [0.0, 0.0, 0.0]
end_point = [0.0, 0.0, 10.0]
"#;

    let beacon_toml = r#"
name = "excited_beacon"
material = "amber_glow"
surface = "circle"
[path]
mode = "sweep"
start_point = [0.0, 0.0, 0.0]
end_point = [0.0, 0.0, 2.0]
"#;

    let mut obj_lib = HashMap::new();
    obj_lib.insert("passive_tower".to_string(), ObjectConfig::from_toml(tower_toml).unwrap());
    obj_lib.insert("excited_beacon".to_string(), ObjectConfig::from_toml(beacon_toml).unwrap());

    let empty_mesh_lib = HashMap::new();
    let empty_prof_lib = HashMap::new();

    let extracted_lights = scene.extract_lights_from_excited_objects(
        &obj_lib,
        &empty_mesh_lib,
        &empty_prof_lib,
        &mat_lib,
    );

    // Only the excited beacon matter emits photons!
    assert_eq!(extracted_lights.len(), 1, "Expected exactly 1 light from excited beacon");
    let beacon_light = &extracted_lights[0];
    assert_eq!(beacon_light.light_type, Some(vml_core::light::LightType::Point));
    assert_eq!(beacon_light.get_position(), [10.0, 20.0, 30.0]);
    assert!((beacon_light.get_intensity() - 0.8 * 30.0).abs() < 1e-4); // 0.8 * 30.0 = 24.0
    // Physical amber cutoff emission: dominant red, warm green, absorbed blue
    let c = beacon_light.get_effective_color();
    assert!(c[0] > 0.95);
    assert!(c[0] > c[1] && c[1] > c[2]);
    assert!(c[2] < 0.35);
}

#[test]
fn test_animated_excitation_emits_dynamic_lights() {
    use std::collections::HashMap;
    use vml_core::animation::{AnimationConfig, ExcitationAnimConfig, MotionConfig};
    use vml_core::parser::SceneConfig;

    let scene_toml = r#"
name = "PulsingThrusterScene"
duration = 4.0

[[objects]]
object = "rocket"
position = [0.0, 0.0, 0.0]
animation = "thruster_burn"
start_time = 0.0
end_time = 4.0
"#;
    let scene = SceneConfig::from_toml(scene_toml).expect("Failed to parse scene");

    let anim = AnimationConfig {
        name: "thruster_burn".to_string(),
        description: None,
        duration: 4.0,
        loop_anim: Some(false),
        motion: Some(MotionConfig {
            path: None,
            timing: None,
            translation: Some([0.0, 0.0, 40.0]),
            rotation: None,
            angular_velocity: None,
            ..Default::default()
        }),
        morph: None,
        excitation: Some(ExcitationAnimConfig {
            start: 0.0,
            peak: Some(1.0),
            end: 0.0,
            timing: None,
        }),
        camera: None,
    };

    let mut anim_lib = HashMap::new();
    anim_lib.insert("thruster_burn".to_string(), anim);

    let obj_lib = HashMap::new();
    let mesh_lib = HashMap::new();
    let profile_lib = HashMap::new();
    let mat_lib = HashMap::new();

    // At t = 0.0: ground state (excitation = 0.0) -> no lights
    let lights_t0 = scene.extract_animated_lights_from_excited_objects(
        0.0,
        &obj_lib,
        &mesh_lib,
        &profile_lib,
        &mat_lib,
        &anim_lib,
    );
    assert_eq!(lights_t0.len(), 0);

    // At t = 2.0 (mid-duration, u = 0.5): excitation peaks at 1.0 -> thruster glows and illuminates world
    let lights_t2 = scene.extract_animated_lights_from_excited_objects(
        2.0,
        &obj_lib,
        &mesh_lib,
        &profile_lib,
        &mat_lib,
        &anim_lib,
    );
    assert!(!lights_t2.is_empty(), "Expected dynamic illumination at peak excitation");
    // At t = 2.0, z translation is 40.0 * 0.5 = 20.0
    for l in &lights_t2 {
        assert!((l.get_intensity() - 30.0).abs() < 1e-4);
        assert!((l.get_position()[2] >= 20.0));
    }

    // At t = 4.0 (end): returns to ground state (excitation = 0.0)
    let lights_t4 = scene.extract_animated_lights_from_excited_objects(
        4.0,
        &obj_lib,
        &mesh_lib,
        &profile_lib,
        &mat_lib,
        &anim_lib,
    );
    assert_eq!(lights_t4.len(), 0);
}
