use std::collections::HashMap;
use vml_core::animation::{
    evaluate_excitation, evaluate_local_time, evaluate_motion_motor,
    evaluate_timing_curve, interpolate_meshes, AnimationConfig,
    ExcitationAnimConfig, MotionConfig,
};
use vml_core::parser::SceneConfig;
use vml_core::sweep::GeneratedMesh;

#[test]
fn test_animation_toml_and_yaml_parsing() {
    let toml_content = r#"
name = "Launch Thruster"
description = "Rocket ascent with engine ignition and squash-and-stretch"
duration = 4.0
loop_anim = true

[motion]
path = "launch_arc"
timing = "ease_in_out"
translation = [0.0, 100.0, 0.0]
rotation = [0.0, 0.0, 45.0]
angular_velocity = [0.0, 360.0, 0.0]

[morph]
target_object = "squashed_rocket"
timing = "ease_in"

[excitation]
start = 0.0
peak = 3.5
end = 1.2
timing = "ease_out"

[camera]
path = "camera_orbit"
target = [0.0, 50.0, 0.0]
fov_start = 60.0
fov_end = 45.0
"#;

    let anim_toml = AnimationConfig::from_toml(toml_content).expect("Failed to parse animation TOML");
    assert_eq!(anim_toml.name, "Launch Thruster");
    assert_eq!(anim_toml.duration, 4.0);
    assert_eq!(anim_toml.loop_anim, Some(true));

    let motion = anim_toml.motion.as_ref().unwrap();
    assert_eq!(motion.path.as_deref(), Some("launch_arc"));
    assert_eq!(motion.timing.as_deref(), Some("ease_in_out"));
    assert_eq!(motion.translation, Some([0.0, 100.0, 0.0]));
    assert_eq!(motion.angular_velocity, Some([0.0, 360.0, 0.0]));

    let morph = anim_toml.morph.as_ref().unwrap();
    assert_eq!(morph.target_object, "squashed_rocket");

    let exc = anim_toml.excitation.as_ref().unwrap();
    assert_eq!(exc.start, 0.0);
    assert_eq!(exc.peak, Some(3.5));
    assert_eq!(exc.end, 1.2);

    let cam = anim_toml.camera.as_ref().unwrap();
    assert_eq!(cam.fov_start, Some(60.0));
    assert_eq!(cam.fov_end, Some(45.0));

    // Test YAML serialization / deserialization roundtrip
    let yaml_str = anim_toml.to_yaml().expect("Failed to serialize to YAML");
    let anim_yaml = AnimationConfig::from_yaml(&yaml_str).expect("Failed to parse animation YAML");
    assert_eq!(anim_yaml.name, anim_toml.name);
    assert_eq!(anim_yaml.duration, anim_toml.duration);
}

#[test]
fn test_local_time_and_loop_evaluation() {
    // start_time = 2.0, duration = 2.0, loop = false
    let (t_local, u) = evaluate_local_time(1.0, Some(2.0), None, 2.0, false);
    assert_eq!(t_local, 0.0);
    assert_eq!(u, 0.0);

    let (t_local, u) = evaluate_local_time(2.0, Some(2.0), None, 2.0, false);
    assert_eq!(t_local, 0.0);
    assert_eq!(u, 0.0);

    let (t_local, u) = evaluate_local_time(3.0, Some(2.0), None, 2.0, false);
    assert_eq!(t_local, 1.0);
    assert_eq!(u, 0.5);

    let (t_local, u) = evaluate_local_time(4.0, Some(2.0), None, 2.0, false);
    assert_eq!(t_local, 2.0);
    assert_eq!(u, 1.0);

    // Past duration: loop = false clamps to end
    let (t_local, u) = evaluate_local_time(5.5, Some(2.0), None, 2.0, false);
    assert_eq!(t_local, 2.0);
    assert_eq!(u, 1.0);

    // Loop = true: wraps smoothly
    let (t_local, u) = evaluate_local_time(5.0, Some(2.0), None, 2.0, true);
    assert_eq!(t_local, 1.0);
    assert_eq!(u, 0.5);

    // With explicit end_time = 6.0 and loop = false
    let (t_local, u) = evaluate_local_time(7.0, Some(2.0), Some(6.0), 2.0, false);
    assert_eq!(t_local, 2.0);
    assert_eq!(u, 1.0);
}

#[test]
fn test_timing_curve_easings() {
    let empty_lib = HashMap::new();

    // Linear
    assert_eq!(evaluate_timing_curve(0.0, Some("linear"), &empty_lib), 0.0);
    assert_eq!(evaluate_timing_curve(0.5, Some("linear"), &empty_lib), 0.5);
    assert_eq!(evaluate_timing_curve(1.0, Some("linear"), &empty_lib), 1.0);

    // Ease in (u^2)
    assert!((evaluate_timing_curve(0.5, Some("ease_in"), &empty_lib) - 0.25).abs() < 1e-6);

    // Ease out (1 - (1-u)^2)
    assert!((evaluate_timing_curve(0.5, Some("ease_out"), &empty_lib) - 0.75).abs() < 1e-6);

    // Ease in out
    assert!((evaluate_timing_curve(0.25, Some("ease_in_out"), &empty_lib) - 0.125).abs() < 1e-6);
    assert!((evaluate_timing_curve(0.75, Some("ease_in_out"), &empty_lib) - 0.875).abs() < 1e-6);
}

#[test]
fn test_excitation_modulation() {
    // Ramp without peak: start = 0.2, end = 0.8
    let cfg1 = ExcitationAnimConfig {
        start: 0.2,
        peak: None,
        end: 0.8,
        timing: None,
    };
    assert_eq!(evaluate_excitation(0.0, &cfg1), 0.2);
    assert_eq!(evaluate_excitation(0.5, &cfg1), 0.5);
    assert_eq!(evaluate_excitation(1.0, &cfg1), 0.8);

    // Envelope with peak: start = 0.0, peak = Some(1.0), end = 0.1
    let cfg2 = ExcitationAnimConfig {
        start: 0.0,
        peak: Some(1.0),
        end: 0.1,
        timing: None,
    };
    assert_eq!(evaluate_excitation(0.0, &cfg2), 0.0);
    assert_eq!(evaluate_excitation(0.5, &cfg2), 1.0);
    assert_eq!(evaluate_excitation(1.0, &cfg2), 0.1);

    // Normalization bounds clamping on over-excited values
    let cfg3 = ExcitationAnimConfig {
        start: 0.0,
        peak: Some(3.5),
        end: 2.0,
        timing: None,
    };
    assert_eq!(evaluate_excitation(0.5, &cfg3), 1.0);
    assert_eq!(evaluate_excitation(1.0, &cfg3), 1.0);
}

#[test]
fn test_mesh_interpolation_morphing() {
    let mesh_a = GeneratedMesh {
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        normals: vec![0.0, 1.0, 0.0, 0.0, 1.0, 0.0],
        uvs: vec![0.0, 0.0, 1.0, 1.0],
        colors: vec![1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        indices: vec![0, 1],
        vertex_count: 2,
        index_count: 2,
    };

    let mesh_b = GeneratedMesh {
        positions: vec![0.0, 10.0, 0.0, 2.0, 10.0, 0.0],
        normals: vec![1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        uvs: vec![0.0, 0.0, 1.0, 1.0],
        colors: vec![0.0, 1.0, 0.0, 0.0, 1.0, 0.0],
        indices: vec![0, 1],
        vertex_count: 2,
        index_count: 2,
    };

    // Alpha = 0.0
    let morphed_0 = interpolate_meshes(&mesh_a, &mesh_b, 0.0);
    assert_eq!(morphed_0.positions[1], 0.0);
    assert_eq!(morphed_0.colors[0], 1.0);

    // Alpha = 0.5
    let morphed_half = interpolate_meshes(&mesh_a, &mesh_b, 0.5);
    assert_eq!(morphed_half.positions[1], 5.0); // mid-point Y
    assert_eq!(morphed_half.positions[3], 1.5); // mid-point X
    assert_eq!(morphed_half.colors[0], 0.5);
    assert_eq!(morphed_half.colors[1], 0.5);

    // Alpha = 1.0
    let morphed_1 = interpolate_meshes(&mesh_a, &mesh_b, 1.0);
    assert_eq!(morphed_1.positions[1], 10.0);
    assert_eq!(morphed_1.colors[1], 1.0);
}

#[test]
fn test_motion_kinematics_motor() {
    let motion = MotionConfig {
        path: None,
        timing: None,
        translation: Some([0.0, 0.0, 10.0]),
        rotation: Some([90.0, 0.0, 0.0]),
        angular_velocity: Some([0.0, 360.0, 0.0]), // 360 deg/sec around Y
        ..Default::default()
    };

    let empty_lib = HashMap::new();

    // At t = 0.0, u = 0.0
    let motor_0 = evaluate_motion_motor(&motion, 0.0, 0.0, &empty_lib);
    let p0 = motor_0.transform_point([1.0, 0.0, 0.0]);
    assert!((p0[0] - 1.0).abs() < 1e-5);
    assert!((p0[1] - 0.0).abs() < 1e-5);
    assert!((p0[2] - 0.0).abs() < 1e-5);

    // At t = 1.0, u = 1.0: translation is z=10.0
    let motor_1 = evaluate_motion_motor(&motion, 1.0, 1.0, &empty_lib);
    let p1 = motor_1.transform_point([0.0, 0.0, 0.0]);
    assert!((p1[2] - 10.0).abs() < 1e-5);
}

#[test]
fn test_animated_scene_mesh_generation() {
    let scene_toml = r#"
name = "Animated Test Scene"
duration = 10.0
fps = 60.0
loop_scene = true

[[objects]]
object = "rocket"
position = [0.0, 0.0, 0.0]
animation = "liftoff"
start_time = 0.0
end_time = 10.0
"#;

    let scene: SceneConfig = SceneConfig::from_toml(scene_toml).expect("Failed to parse scene");
    assert_eq!(scene.duration, Some(10.0));
    assert_eq!(scene.fps, Some(60.0));
    assert_eq!(scene.objects[0].animation.as_deref(), Some("liftoff"));

    let anim = AnimationConfig {
        name: "liftoff".to_string(),
        description: None,
        duration: 10.0,
        loop_anim: Some(false),
        motion: Some(MotionConfig {
            path: None,
            timing: Some("linear".to_string()),
            translation: Some([0.0, 0.0, 50.0]),
            rotation: None,
            angular_velocity: None,
            ..Default::default()
        }),
        morph: None,
        excitation: Some(ExcitationAnimConfig {
            start: 0.0,
            peak: Some(1.0),
            end: 1.0,
            timing: None,
        }),
        camera: None,
    };

    let mut anim_lib = HashMap::new();
    anim_lib.insert("liftoff".to_string(), anim);

    let obj_lib = HashMap::new();
    let mesh_lib = HashMap::new();
    let profile_lib = HashMap::new();
    let material_lib = HashMap::new();

    // At t = 0.0
    let mesh_t0 = scene.get_resolved_animated_scene_mesh(
        0.0,
        &obj_lib,
        &mesh_lib,
        &profile_lib,
        &material_lib,
        &anim_lib,
        16,
        16,
    );
    assert!(mesh_t0.vertex_count > 0);

    // At t = 10.0 (progress u = 1.0, translation z = +50.0)
    let mesh_t10 = scene.get_resolved_animated_scene_mesh(
        10.0,
        &obj_lib,
        &mesh_lib,
        &profile_lib,
        &material_lib,
        &anim_lib,
        16,
        16,
    );
    assert_eq!(mesh_t0.vertex_count, mesh_t10.vertex_count);

    // Verify translation delta of z positions is approximately 50.0
    let z0 = mesh_t0.positions[2];
    let z10 = mesh_t10.positions[2];
    assert!((z10 - z0 - 50.0).abs() < 1e-3, "Expected Z translation delta of 50.0, got {}", z10 - z0);
}

#[test]
fn test_four_pillars_of_animation() {
    let mut profile_lib = HashMap::new();

    // 1. Pillar 1: Curve Traversal along a curve profile
    // Curve: straight line from (0, 0, 0) to (10, 20, 30)
    let path_curve = vml_core::curve::CurveConfig {
        name: "flight_path".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([10.0, 20.0, 30.0]),
        curvature: Some(vml_core::polynomial::PolynomialConfig::Scalar(0.0)),
        curves: None,
    };
    profile_lib.insert("flight_path".to_string(), path_curve);

    let traverse_motion = MotionConfig {
        path: Some("flight_path".to_string()),
        timing: None,
        ..Default::default()
    };
    let motor_at_start = evaluate_motion_motor(&traverse_motion, 0.0, 0.0, &profile_lib);
    let pt_start = motor_at_start.transform_point([0.0, 0.0, 0.0]);
    assert!((pt_start[0]).abs() < 1e-4);
    assert!((pt_start[1]).abs() < 1e-4);
    assert!((pt_start[2]).abs() < 1e-4);

    let motor_at_end = evaluate_motion_motor(&traverse_motion, 1.0, 1.0, &profile_lib);
    let pt_end = motor_at_end.transform_point([0.0, 0.0, 0.0]);
    assert!((pt_end[0] - 10.0).abs() < 1e-4);
    assert!((pt_end[1] - 20.0).abs() < 1e-4);
    assert!((pt_end[2] - 30.0).abs() < 1e-4);

    // 2. Pillar 2: Revolution of object around axis
    let revolve_motion = MotionConfig {
        mode: Some("revolve".to_string()),
        axis: Some("z".to_string()),
        angle: Some(360.0),
        offset: Some(5.0),
        ..Default::default()
    };
    // At u = 0.0: angle 0 deg -> (5.0, 0.0, 0.0)
    let rev_motor_0 = evaluate_motion_motor(&revolve_motion, 0.0, 0.0, &profile_lib);
    let rev_pt_0 = rev_motor_0.transform_point([0.0, 0.0, 0.0]);
    assert!((rev_pt_0[0] - 5.0).abs() < 1e-4);
    assert!((rev_pt_0[1]).abs() < 1e-4);

    // At u = 0.25: angle 90 deg -> (0.0, 5.0, 0.0)
    let rev_motor_90 = evaluate_motion_motor(&revolve_motion, 0.25, 0.25, &profile_lib);
    let rev_pt_90 = rev_motor_90.transform_point([0.0, 0.0, 0.0]);
    assert!((rev_pt_90[0]).abs() < 1e-4);
    assert!((rev_pt_90[1] - 5.0).abs() < 1e-4);

    // At u = 0.50: angle 180 deg -> (-5.0, 0.0, 0.0)
    let rev_motor_180 = evaluate_motion_motor(&revolve_motion, 0.50, 0.50, &profile_lib);
    let rev_pt_180 = rev_motor_180.transform_point([0.0, 0.0, 0.0]);
    assert!((rev_pt_180[0] - (-5.0)).abs() < 1e-4);
    assert!((rev_pt_180[1]).abs() < 1e-4);

    // 3. Pillar 3: Morphing of one object into another (ball and deformed ball)
    let ball_mesh = GeneratedMesh {
        positions: vec![0.0, 0.0, 1.0, 1.0, 0.0, 0.0],
        normals: vec![0.0, 0.0, 1.0, 1.0, 0.0, 0.0],
        uvs: vec![0.0, 0.0, 1.0, 1.0],
        colors: vec![1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        indices: vec![0, 1],
        vertex_count: 2,
        index_count: 2,
    };
    let deformed_ball_mesh = GeneratedMesh {
        positions: vec![0.0, 0.0, 0.5, 1.5, 0.0, 0.0], // Squashed in Z, stretched in X!
        normals: vec![0.0, 0.0, 1.0, 1.0, 0.0, 0.0],
        uvs: vec![0.0, 0.0, 1.0, 1.0],
        colors: vec![1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        indices: vec![0, 1],
        vertex_count: 2,
        index_count: 2,
    };
    let morphed_halfway = interpolate_meshes(&ball_mesh, &deformed_ball_mesh, 0.5);
    // At alpha = 0.5: Z vertex should be halfway between 1.0 and 0.5 = 0.75
    assert!((morphed_halfway.positions[2] - 0.75).abs() < 1e-4);
    // X vertex should be halfway between 1.0 and 1.5 = 1.25
    assert!((morphed_halfway.positions[3] - 1.25).abs() < 1e-4);

    // 4. Pillar 4: Glow based on varying excitation
    let exc_cfg = ExcitationAnimConfig {
        start: 0.1,
        peak: Some(0.9),
        end: 0.3,
        timing: None,
    };
    assert!((evaluate_excitation(0.0, &exc_cfg) - 0.1).abs() < 1e-4);
    assert!((evaluate_excitation(0.5, &exc_cfg) - 0.9).abs() < 1e-4); // Peak glow!
    assert!((evaluate_excitation(1.0, &exc_cfg) - 0.3).abs() < 1e-4);
}
