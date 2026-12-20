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

#[test]
fn test_clothoid_linear_curvature_polynomial_exact_match() {
    // Gentle Euler spiral: k(s) = 0.05 * s, chord = 4.0 (reaches chord unscaled)
    let curve = CurveConfig {
        name: "euler_spiral".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([4.0, 0.0, 0.0]),
        curvature: Some(PolynomialConfig::Dense(vec![0.0, 0.05])),
        curves: None,
    };
    let eval = curve.evaluate(64);
    assert!(!eval.is_closed);
    assert!(eval.total_length > 4.0, "Curved spiral must be longer than chord 4.0, got {}", eval.total_length);

    let first = &eval.points[0];
    let last = eval.points.last().unwrap();
    for k in 0..3 {
        assert!((first.position[k] - [0.0, 0.0, 0.0][k]).abs() < 1e-9);
        assert!((last.position[k] - [4.0, 0.0, 0.0][k]).abs() < 1e-5);
    }

    // Check genuine non-linear curvature (not collapsed to a straight line)
    let max_abs_y = eval.points.iter().map(|p| p.position[1].abs()).fold(0.0_f64, f64::max);
    assert!(max_abs_y > 0.18, "Expected significant Euler spiral deflection, got {}", max_abs_y);

    // Verify discrete curvature dtheta/ds matches k(s) = 0.05 * s along the curve
    let mid = eval.points.len() / 2;
    let p_prev = &eval.points[mid - 1];
    let p_next = &eval.points[mid + 1];
    let a_prev = p_prev.tangent[1].atan2(p_prev.tangent[0]);
    let a_next = p_next.tangent[1].atan2(p_next.tangent[0]);
    let mut d_theta = a_next - a_prev;
    while d_theta > std::f64::consts::PI { d_theta -= 2.0 * std::f64::consts::PI; }
    while d_theta < -std::f64::consts::PI { d_theta += 2.0 * std::f64::consts::PI; }
    let d_s = p_next.s - p_prev.s;
    let kappa_measured = d_theta / d_s;
    let kappa_expected = 0.05 * eval.points[mid].s;
    assert!(
        (kappa_measured - kappa_expected).abs() < 1e-2,
        "Measured curvature {} != expected {}",
        kappa_measured,
        kappa_expected
    );

    // Verify orthonormal right-handed Frenet frame
    for p in &eval.points {
        let t_len = (p.tangent[0].powi(2) + p.tangent[1].powi(2) + p.tangent[2].powi(2)).sqrt();
        let n_len = (p.normal[0].powi(2) + p.normal[1].powi(2) + p.normal[2].powi(2)).sqrt();
        let dot_tn = p.tangent[0] * p.normal[0] + p.tangent[1] * p.normal[1] + p.tangent[2] * p.normal[2];
        assert!((t_len - 1.0).abs() < 1e-9);
        assert!((n_len - 1.0).abs() < 1e-9);
        assert!(dot_tn.abs() < 1e-9);
    }
}

#[test]
fn test_tight_clothoid_polyterm_3d_and_negative_arc() {
    // 1. Tightly curled spec clothoid (k(s) = 0.2 * s, chord = sqrt(31.25))
    let spec_clothoid = CurveConfig::from_toml(
        r#"
name = "clothoid_spiral"
start_point = [0.0, 0.0, 0.0]
end_point = [5.0, 2.5, 0.0]
curvature = [0.0, 0.2]
"#,
    )
    .unwrap();
    let eval = spec_clothoid.evaluate(64);
    let last = eval.points.last().unwrap();
    assert!((last.position[0] - 5.0).abs() < 1e-5);
    assert!((last.position[1] - 2.5).abs() < 1e-5);
    assert!(eval.total_length > 5.59, "Tight clothoid must curve beyond straight chord");
    for p in &eval.points {
        assert!(p.position.iter().all(|v| v.is_finite()));
    }

    // 2. PolyTerm format matches dense format identically
    let terms_curve = CurveConfig {
        name: "terms_spiral".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([4.0, 0.0, 0.0]),
        curvature: Some(PolynomialConfig::Terms(vec![vml_core::polynomial::PolyTerm {
            power: 1,
            coeff: 0.05,
        }])),
        curves: None,
    };
    let dense_curve = CurveConfig {
        name: "dense_spiral".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([4.0, 0.0, 0.0]),
        curvature: Some(PolynomialConfig::Dense(vec![0.0, 0.05])),
        curves: None,
    };
    let e_t = terms_curve.evaluate(32);
    let e_d = dense_curve.evaluate(32);
    assert!((e_t.total_length - e_d.total_length).abs() < 1e-12);

    // 3. 3D polynomial curve connects exact 3D endpoints
    let curve_3d = CurveConfig {
        name: "spiral_3d".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([3.0, 0.0, 4.0]),
        curvature: Some(PolynomialConfig::Dense(vec![0.0, 0.04])),
        curves: None,
    };
    let e_3d = curve_3d.evaluate(48);
    let end_3d = e_3d.points.last().unwrap();
    assert!((end_3d.position[0] - 3.0).abs() < 1e-5);
    assert!((end_3d.position[1] - 0.0).abs() < 1e-5);
    assert!((end_3d.position[2] - 4.0).abs() < 1e-5);

    // 4. Negative constant curvature takes short clockwise arc (pi/3, not 5*pi/3)
    let neg_arc = CurveConfig {
        name: "neg_arc".to_string(),
        description: None,
        start_point: Some([0.0, 0.0, 0.0]),
        end_point: Some([1.0, 0.0, 0.0]),
        curvature: Some(PolynomialConfig::Scalar(-1.0)),
        curves: None,
    };
    let e_neg = neg_arc.evaluate(32);
    assert!(
        (e_neg.total_length - std::f64::consts::FRAC_PI_3).abs() < 1e-4,
        "Expected short arc length pi/3 ({}), got {}",
        std::f64::consts::FRAC_PI_3,
        e_neg.total_length
    );
}
