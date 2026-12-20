use vml_core::curve::CurveConfig;
use vml_core::polynomial::PolynomialConfig;

#[test]
fn test_closed_curve_detection() {
    let closed_curve = CurveConfig {
        name: "closed_curve".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: None, // Omitted end point => Closed!
        curvature: Some(PolynomialConfig::Scalar(1.0)),
        curves: None,
    };
    let eval_closed = closed_curve.evaluate(32);
    assert!(eval_closed.is_closed);

    let open_curve = CurveConfig {
        name: "open_curve".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([0.0, 0.0, 10.0]),
        curvature: Some(PolynomialConfig::Scalar(0.0)),
        curves: None,
    };
    let eval_open = open_curve.evaluate(32);
    assert!(!eval_open.is_closed);
}

#[test]
fn test_circle_curve_evaluation() {
    let circle_curve = CurveConfig {
        name: "circle_curve".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: None,
        curvature: Some(PolynomialConfig::Scalar(1.0)), // k = 1 => Radius R = 1, Length = 2*pi
        curves: None,
    };
    let eval = circle_curve.evaluate(32);
    assert!(eval.is_closed);
    assert!((eval.total_length - 2.0 * std::f64::consts::PI).abs() < 1e-4);
    assert_eq!(eval.points.len(), 33);
}

#[test]
fn test_curve_toml_parsing_single_and_multi_segment() {
    // 1. Single closed curve profile (circle)
    let circle_toml = r#"
        name = "circle"
        start_point = [0.0, 0.0, 0.0]
        curvature = 1.0
    "#;
    let circle = CurveConfig::from_toml(circle_toml).expect("Valid circle TOML");
    assert_eq!(circle.name, "circle");
    assert_eq!(circle.start_point, Some([0.0, 0.0, 0.0]));
    assert!(circle.end_point.is_none());
    let eval_circle = circle.evaluate(32);
    assert!(eval_circle.is_closed);
    assert!((eval_circle.total_length - 2.0 * std::f64::consts::PI).abs() < 1e-4);

    // 2. Multi-segment curve profile (d_shape)
    let d_shape_toml = r#"
        name = "d_shape"
        description = "2D D-shaped profile"

        [[curves]]
        start_point = [0.0, -2.0, 0.0]
        end_point = [0.0, 2.0, 0.0]
        curvature = 0.5

        [[curves]]
        start_point = [0.0, 2.0, 0.0]
        end_point = [0.0, -2.0, 0.0]
        curvature = 0.0
    "#;
    let d_shape = CurveConfig::from_toml(d_shape_toml).expect("Valid d_shape TOML");
    assert_eq!(d_shape.name, "d_shape");
    assert_eq!(d_shape.curves.as_ref().map(|c| c.len()), Some(2));
    let eval_d = d_shape.evaluate(32);
    assert!(eval_d.is_closed);

    // 3. Curve profile missing mandatory name must fail parsing
    let missing_name_toml = r#"
        start_point = [0.0, 0.0, 0.0]
        curvature = 1.0
    "#;
    assert!(CurveConfig::from_toml(missing_name_toml).is_err(), "Curve without name must fail parsing");
}
