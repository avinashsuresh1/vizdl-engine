use std::collections::HashMap;
use vml_core::curve::CurveConfig;
use vml_core::material::MaterialConfig;
use vml_core::parser::{ObjectConfig, RawMeshConfig, ScaleConfig, SceneConfig};
use vml_core::sweep::{apply_mesh_transform, generate_mesh_from_config, CapsConfig, PathConfig, PathMode};
use vml_core::polynomial::PolynomialConfig;

fn bbox(positions: &[f32]) -> ([f32; 3], [f32; 3]) {
    let mut mn = [f32::INFINITY; 3];
    let mut mx = [f32::NEG_INFINITY; 3];
    for chunk in positions.chunks_exact(3) {
        for k in 0..3 {
            mn[k] = mn[k].min(chunk[k]);
            mx[k] = mx[k].max(chunk[k]);
        }
    }
    (mn, mx)
}

#[test]
fn test_scale_config_uniform_and_per_axis_parsing() {
    let obj_uniform = ObjectConfig::from_toml(
        r#"
name = "Uniform"
[[components]]
mesh = "sphere"
scale = 2.5
"#,
    )
    .expect("Failed to parse uniform scale");
    assert_eq!(
        obj_uniform.components.unwrap()[0].scale,
        Some(ScaleConfig::Uniform(2.5))
    );

    let obj_per_axis = ObjectConfig::from_toml(
        r#"
name = "PerAxis"
[[components]]
mesh = "cylinder"
scale = [0.5, 1.5, 3.0]
rotation = [0.0, 90.0, 0.0]
"#,
    )
    .expect("Failed to parse per-axis scale");
    let comp = &obj_per_axis.components.unwrap()[0];
    assert_eq!(comp.scale, Some(ScaleConfig::PerAxis([0.5, 1.5, 3.0])));
    assert_eq!(comp.rotation, Some([0.0, 90.0, 0.0]));
}

#[test]
fn test_apply_mesh_transform_trs_and_normal_invariance() {
    let surface = CurveConfig {
        name: "semi_circle".to_string(),
        description: None,
        start_point: Some([0.0, -1.0, 0.0]),
        end_point: Some([0.0, 1.0, 0.0]),
        curvature: Some(PolynomialConfig::Scalar(1.0)),
        curves: None,
    };
    let path = PathConfig {
        mode: PathMode::Revolve,
        curve: None,
        start_point: None,
        end_point: None,
        curvature: None,
        scale_profile: None,
        axis: Some("origin".to_string()),
        tilt_angle: Some(90.0),
        offset: Some(0.0),
        trace_angle: Some(360.0),
    };

    let mut mesh = generate_mesh_from_config(&surface, &path, None, None, None, 24, 24);
    // Scale (2, 1, 0.5), rotate 90 deg in XY (X->Y, Y->-X), translate (10, 0, 0)
    apply_mesh_transform(&mut mesh, Some([10.0, 0.0, 0.0]), Some([90.0, 0.0, 0.0]), Some([2.0, 1.0, 0.5]));
    let (mn, mx) = bbox(&mesh.positions);
    assert!((mn[0] - 9.0).abs() < 1e-4 && (mx[0] - 11.0).abs() < 1e-4, "X bounds: {:?}", (mn[0], mx[0]));
    assert!((mn[1] - -2.0).abs() < 1e-4 && (mx[1] - 2.0).abs() < 1e-4, "Y bounds: {:?}", (mn[1], mx[1]));
    assert!((mn[2] - -0.5).abs() < 1e-4 && (mx[2] - 0.5).abs() < 1e-4, "Z bounds: {:?}", (mn[2], mx[2]));

    // Every normal must remain unit-length under non-uniform scaling + rotation
    for chunk in mesh.normals.chunks_exact(3) {
        let len = (chunk[0] * chunk[0] + chunk[1] * chunk[1] + chunk[2] * chunk[2]).sqrt();
        assert!((len - 1.0).abs() < 1e-4, "Non-unit normal length: {}", len);
    }
}

#[test]
fn test_celestial_examples_parse_and_scale() {
    let mut meshes = HashMap::new();
    let mut profiles = HashMap::new();
    let mut materials = HashMap::new();
    let mut objects = HashMap::new();

    for entry in std::fs::read_dir("examples/profiles").unwrap() {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            let key = path.file_stem().unwrap().to_str().unwrap().to_string();
            let raw = std::fs::read_to_string(&path).unwrap();
            if let Ok(cfg) = toml::from_str::<CurveConfig>(&raw) {
                profiles.insert(key, cfg);
            } else {
                // Handle profile files omitting `name` (e.g. semi_circle.toml)
                let with_name = format!("name = \"{}\"\n{}", key, raw);
                let cfg: CurveConfig = toml::from_str(&with_name).unwrap();
                profiles.insert(key, cfg);
            }
        }
    }

    for entry in std::fs::read_dir("examples/meshes").unwrap() {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            let key = path.file_stem().unwrap().to_str().unwrap().to_string();
            let raw = std::fs::read_to_string(&path).unwrap();
            let cfg = RawMeshConfig::from_toml(&raw)
                .unwrap_or_else(|e| panic!("Failed to parse mesh {:?}: {}", path, e));
            meshes.insert(key, cfg);
        }
    }

    for entry in std::fs::read_dir("examples/materials").unwrap() {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            let key = path.file_stem().unwrap().to_str().unwrap().to_string();
            let raw = std::fs::read_to_string(&path).unwrap();
            materials.insert(key, MaterialConfig::from_toml(&raw).unwrap());
        }
    }

    for entry in std::fs::read_dir("examples/objects").unwrap() {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            let key = path.file_stem().unwrap().to_str().unwrap().to_string();
            let raw = std::fs::read_to_string(&path).unwrap();
            let cfg = ObjectConfig::from_toml(&raw)
                .unwrap_or_else(|e| panic!("Failed to parse object {:?}: {}", path, e));
            objects.insert(key, cfg);
        }
    }

    // Verify celestial_sun component scale = 2.0 produces exact radius 2.0 sphere
    let sun = objects.get("celestial_sun").unwrap();
    let sun_cfgs = sun.get_resolved_mesh_configs_with_materials(&meshes, &profiles, &materials);
    assert_eq!(sun_cfgs.len(), 1);
    let sun_mesh = sun_cfgs[0].generate_mesh(36, 40);
    let (mn, mx) = bbox(&sun_mesh.positions);
    for k in 0..3 {
        assert!((mn[k] - -2.0).abs() < 1e-3, "sun min[{}] = {}", k, mn[k]);
        assert!((mx[k] - 2.0).abs() < 1e-3, "sun max[{}] = {}", k, mx[k]);
    }

    // Verify SceneObjectRef.scale scales scene mesh in get_resolved_scene_mesh
    let scene_scaled = SceneConfig::from_toml(
        r#"
name = "ScaledSun"
[[objects]]
object = "celestial_sun"
position = [0.0, 0.0, 0.0]
scale = 1.5
"#,
    )
    .unwrap();
    let scaled_mesh = scene_scaled.get_resolved_scene_mesh(&objects, &meshes, &profiles, 24, 24);
    let (smn, smx) = bbox(&scaled_mesh.positions);
    for k in 0..3 {
        assert!((smn[k] - -3.0).abs() < 1e-3, "scaled sun min[{}] = {}", k, smn[k]);
        assert!((smx[k] - 3.0).abs() < 1e-3, "scaled sun max[{}] = {}", k, smx[k]);
    }

    // Verify celestial_system.toml parses cleanly in Rust (earth, orbit, probe, distant sun)
    let cel_raw = std::fs::read_to_string("examples/scenes/celestial_system.toml").unwrap();
    let cel = SceneConfig::from_toml(&cel_raw).expect("Failed to parse celestial_system.toml");
    assert_eq!(cel.objects.len(), 4);
    assert_eq!(cel.objects[0].object, "earth");

    // Verify earth globe + flush continents + polar caps sit cleanly on R = 2.0..2.035
    let earth = objects.get("earth").expect("earth.toml must exist");
    let earth_cfgs = earth.get_resolved_mesh_configs_with_materials(&meshes, &profiles, &materials);
    assert_eq!(earth_cfgs.len(), 9);
    for cfg in &earth_cfgs {
        let m = cfg.generate_mesh(16, 16);
        for p in m.positions.chunks_exact(3) {
            let r = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
            assert!((1.999..=2.035).contains(&r), "earth mesh '{}' vertex radius out of range: {}", cfg.name, r);
        }
    }

    // Verify sweep mesh transform_scale + caps
    let mut sweep_mesh = generate_mesh_from_config(
        &CurveConfig {
            name: "circle".to_string(),
            description: None,
            start_point: Some([0.0, 0.0, 0.0]),
            end_point: None,
            curvature: Some(PolynomialConfig::Scalar(1.0)),
            curves: None,
        },
        &PathConfig {
            mode: PathMode::Sweep,
            curve: None,
            start_point: Some([0.0, 0.0, 0.0]),
            end_point: Some([0.0, 0.0, 4.0]),
            curvature: Some(PolynomialConfig::Scalar(0.0)),
            scale_profile: Some(PolynomialConfig::Scalar(1.0)),
            axis: None,
            tilt_angle: None,
            offset: None,
            trace_angle: None,
        },
        None,
        Some(&CapsConfig { start: true, end: true }),
        None,
        16,
        8,
    );
    apply_mesh_transform(&mut sweep_mesh, None, None, Some([0.5, 0.5, 2.0]));
    let (bmn, bmx) = bbox(&sweep_mesh.positions);
    assert!((bmn[0] - -0.5).abs() < 1e-3 && (bmx[0] - 0.5).abs() < 1e-3);
    assert!((bmx[2] - 8.0).abs() < 1e-3);
}
