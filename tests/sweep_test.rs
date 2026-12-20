use vml_core::curve::CurveConfig;
use vml_core::polynomial::PolynomialConfig;
use vml_core::sweep::{generate_mesh_from_config, PathConfig, PathMode};

#[test]
fn test_sweep_mesh_generation() {
    let surface = CurveConfig {
        name: "surface".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: None,
        curvature: Some(PolynomialConfig::Scalar(1.0)),
        curves: None,
    };

    let path = PathConfig {
        curve: None,
        mode: PathMode::Sweep,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([0.0, 0.0, 10.0]),
        curvature: Some(PolynomialConfig::Scalar(0.0)),
        scale_profile: Some(PolynomialConfig::Terms(vec![
            vml_core::polynomial::PolyTerm { power: 0, coeff: 1.0 },
            vml_core::polynomial::PolyTerm { power: 1, coeff: -0.1 },
        ])),
        axis: None,
        tilt_angle: None,
        offset: None,
        trace_angle: None,
    };

    let mesh = generate_mesh_from_config(&surface, &path, None, None, None, 16, 10);

    assert!(mesh.vertex_count > 0);
    assert!(mesh.index_count > 0);
    assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.normals.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.uvs.len(), mesh.vertex_count * 2);
}

#[test]
fn test_revolute_mesh_generation() {
    let surface = CurveConfig {
        name: "surface".to_string(),
        description: None,
        start_point: Some([0.0, -1.0, 0.0]),
        end_point: Some([0.0, 1.0, 0.0]),
        curvature: Some(PolynomialConfig::Scalar(1.0)),
        curves: None,
    };

    let path = PathConfig {
        curve: None,
        mode: PathMode::Revolve,
        start_point: None,
        end_point: None,
        curvature: None,
        scale_profile: None,
        axis: Some("origin".to_string()),
        tilt_angle: Some(90.0),
        offset: Some(0.0),
        trace_angle: Some(360.0),
    };

    let mesh = generate_mesh_from_config(&surface, &path, None, None, None, 16, 16);

    assert!(mesh.vertex_count > 0);
    assert!(mesh.index_count > 0);
    assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
    assert_eq!(mesh.normals.len(), mesh.vertex_count * 3);
}
