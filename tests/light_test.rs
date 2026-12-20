use std::collections::HashMap;
use vml_core::light::{LightConfig, LightType};
use vml_core::parser::SceneConfig;

#[test]
fn test_directional_light_toml_parsing() {
    let toml_str = r##"
        name = "Sun"
        type = "directional"
        color = "#fffbeb"
        intensity = 1.8
        position = [50.0, 100.0, 50.0]
        target = [0.0, 0.0, 0.0]
        cast_shadow = true
    "##;
    let light = LightConfig::from_toml(toml_str).expect("Failed to parse directional light TOML");
    assert_eq!(light.name.as_deref(), Some("Sun"));
    assert_eq!(light.light_type, Some(LightType::Directional));
    assert_eq!(light.get_intensity(), 1.8);
    assert_eq!(light.get_position(), [50.0, 100.0, 50.0]);
    assert_eq!(light.get_target(), [0.0, 0.0, 0.0]);
    assert_eq!(light.cast_shadow, Some(true));

    let c = light.get_effective_color();
    assert!((c[0] - 1.0).abs() < 1e-3);
    assert!((c[1] - 0.9843).abs() < 1e-3);
}

#[test]
fn test_spot_light_and_point_light_toml_parsing() {
    let spot_toml = r##"
        name = "GantrySpot"
        type = "spot"
        color = "#ffffff"
        intensity = 3.0
        position = [10.0, 25.0, 10.0]
        target = [0.0, 5.0, 0.0]
        angle = 30.0
        penumbra = 0.25
        distance = 80.0
        decay = 2.0
    "##;
    let spot = LightConfig::from_toml(spot_toml).expect("Failed to parse spot light TOML");
    assert_eq!(spot.light_type, Some(LightType::Spot));
    assert_eq!(spot.get_intensity(), 3.0);
    assert_eq!(spot.distance, Some(80.0));
    assert_eq!(spot.decay, Some(2.0));
    assert_eq!(spot.penumbra, Some(0.25));
    assert!((spot.get_angle_radians() - std::f64::consts::PI / 6.0).abs() < 1e-4);

    let point_toml = r##"
        name = "ThrusterGlow"
        type = "point"
        color = "#f97316"
        intensity = 2.5
        position = [0.0, 0.0, -2.0]
        distance = 25.0
        decay = 2.0
    "##;
    let point = LightConfig::from_toml(point_toml).expect("Failed to parse point light TOML");
    assert_eq!(point.light_type, Some(LightType::Point));
    assert_eq!(point.get_intensity(), 2.5);
    assert_eq!(point.get_position(), [0.0, 0.0, -2.0]);
}

#[test]
fn test_multi_light_rig_toml_parsing() {
    let rig_toml = r##"
        name = "LaunchpadStudio"
        description = "3-point light rig for spaceport"

        [[lights]]
        type = "ambient"
        color = "#ffffff"
        intensity = 0.3

        [[lights]]
        type = "directional"
        color = "#ffffff"
        intensity = 1.5
        position = [40.0, 60.0, 40.0]

        [[lights]]
        type = "directional"
        color = "#38bdf8"
        intensity = 0.5
        position = [-20.0, -10.0, -20.0]
    "##;
    let rig = LightConfig::from_toml(rig_toml).expect("Failed to parse multi-light rig TOML");
    assert_eq!(rig.name.as_deref(), Some("LaunchpadStudio"));
    let sub_lights = rig.lights.expect("rig should contain sub-lights");
    assert_eq!(sub_lights.len(), 3);
    assert_eq!(sub_lights[0].light_type, Some(LightType::Ambient));
    assert_eq!(sub_lights[0].get_intensity(), 0.3);
    assert_eq!(sub_lights[1].light_type, Some(LightType::Directional));
    assert_eq!(sub_lights[1].get_position(), [40.0, 60.0, 40.0]);
}

#[test]
fn test_directional_light_yaml_parsing() {
    let yaml = r##"
name: Sun
type: directional
color: "#fffbeb"
intensity: 1.8
position: [50.0, 100.0, 50.0]
target: [0.0, 0.0, 0.0]
cast_shadow: true
"##;
    let light = LightConfig::from_yaml(yaml).expect("Failed to parse directional light YAML");
    assert_eq!(light.name.as_deref(), Some("Sun"));
    assert_eq!(light.light_type, Some(LightType::Directional));
    assert_eq!(light.get_intensity(), 1.8);
    assert_eq!(light.get_position(), [50.0, 100.0, 50.0]);
    assert_eq!(light.get_target(), [0.0, 0.0, 0.0]);
    assert_eq!(light.cast_shadow, Some(true));

    let c = light.get_effective_color();
    assert!((c[0] - 1.0).abs() < 1e-3);
    assert!((c[1] - 0.9843).abs() < 1e-3);
}

#[test]
fn test_spot_light_and_point_light_yaml_parsing() {
    let spot_yaml = r##"
name: GantrySpot
type: spot
color: "#ffffff"
intensity: 3.0
position: [10.0, 25.0, 10.0]
target: [0.0, 5.0, 0.0]
angle: 30.0
penumbra: 0.25
distance: 80.0
decay: 2.0
"##;
    let spot = LightConfig::from_yaml(spot_yaml).expect("Failed to parse spot light YAML");
    assert_eq!(spot.light_type, Some(LightType::Spot));
    assert_eq!(spot.get_intensity(), 3.0);
    assert_eq!(spot.distance, Some(80.0));
    assert_eq!(spot.decay, Some(2.0));
    assert_eq!(spot.penumbra, Some(0.25));
    assert!((spot.get_angle_radians() - std::f64::consts::PI / 6.0).abs() < 1e-4);

    let point_yaml = r##"
name: ThrusterGlow
type: point
color: "#f97316"
intensity: 2.5
position: [0.0, 0.0, -2.0]
distance: 25.0
decay: 2.0
"##;
    let point = LightConfig::from_yaml(point_yaml).expect("Failed to parse point light YAML");
    assert_eq!(point.light_type, Some(LightType::Point));
    assert_eq!(point.get_intensity(), 2.5);
    assert_eq!(point.get_position(), [0.0, 0.0, -2.0]);
}

#[test]
fn test_multi_light_rig_parsing() {
    let rig_yaml = r##"
name: LaunchpadStudio
description: 3-point light rig for spaceport
lights:
  - type: ambient
    color: "#ffffff"
    intensity: 0.3
  - type: directional
    color: "#ffffff"
    intensity: 1.5
    position: [40.0, 60.0, 40.0]
  - type: directional
    color: "#38bdf8"
    intensity: 0.5
    position: [-20.0, -10.0, -20.0]
"##;
    let rig = LightConfig::from_yaml(rig_yaml).expect("Failed to parse multi-light rig");
    assert_eq!(rig.name.as_deref(), Some("LaunchpadStudio"));
    let sub_lights = rig.lights.expect("rig should contain sub-lights");
    assert_eq!(sub_lights.len(), 3);
    assert_eq!(sub_lights[0].light_type, Some(LightType::Ambient));
    assert_eq!(sub_lights[0].get_intensity(), 0.3);
    assert_eq!(sub_lights[1].light_type, Some(LightType::Directional));
    assert_eq!(sub_lights[1].get_position(), [40.0, 60.0, 40.0]);
}

#[test]
fn test_builtin_lights() {
    let sun = LightConfig::get_builtin_light("sunlight").expect("sunlight should exist");
    assert_eq!(sun.light_type, Some(LightType::Directional));
    assert_eq!(sun.get_intensity(), 1.5);

    let spot = LightConfig::get_builtin_light("spotlight").expect("spotlight should exist");
    assert_eq!(spot.light_type, Some(LightType::Spot));
    assert_eq!(spot.get_intensity(), 2.5);

    let rig = LightConfig::get_builtin_light("studio_rig").expect("studio_rig should exist");
    assert!(rig.lights.is_some());
    assert_eq!(rig.lights.as_ref().unwrap().len(), 4);

    let mat_light = LightConfig::get_builtin_light("material_preview").expect("material_preview should exist");
    assert_eq!(mat_light.light_type, Some(LightType::Ambient));
    assert_eq!(mat_light.get_effective_color(), [1.0, 1.0, 1.0]);
    assert_eq!(mat_light.get_intensity(), 1.2);
    assert!(mat_light.lights.is_none(), "Must be exactly one light source, not a multi-light rig");
}

#[test]
fn test_scene_light_references_and_resolution() {
    let scene_toml = r##"
        name = "launchpad_night"
        description = "Night launch scene illuminated by spotlights"
        lights = ["sunlight", "spotlight"]

        [[objects]]
        object = "rocket"
        position = [0.0, 0.0, 0.0]
    "##;
    let scene = SceneConfig::from_toml(scene_toml).expect("Failed to parse scene with lights from TOML");
    assert_eq!(scene.objects.len(), 1);
    assert!(scene.lights.is_some());
    let lights_ref = scene.lights.as_ref().unwrap();
    assert_eq!(lights_ref.len(), 2);

    let empty_lib = HashMap::new();
    let resolved_lights = scene.get_resolved_lights(&empty_lib);
    assert_eq!(resolved_lights.len(), 2);
    assert_eq!(resolved_lights[0].light_type, Some(LightType::Directional));
    assert_eq!(resolved_lights[1].light_type, Some(LightType::Spot));
}
