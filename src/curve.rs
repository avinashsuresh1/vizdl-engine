use crate::polynomial::{Polynomial, PolynomialConfig};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CurveSegment {
    #[serde(default)]
    pub name: Option<String>,
    pub start_point: [f64; 3],
    pub end_point: Option<[f64; 3]>,
    pub curvature: PolynomialConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CurveConfig {
    pub name: String,
    pub description: Option<String>,
    pub start_point: Option<[f64; 3]>,
    pub end_point: Option<[f64; 3]>,
    pub curvature: Option<PolynomialConfig>,
    pub curves: Option<Vec<CurveSegment>>,
}

impl Default for CurveConfig {
    fn default() -> Self {
        Self {
            name: "default_curve".to_string(),
            description: None,
            start_point: None,
            end_point: None,
            curvature: None,
            curves: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct CurvePoint {
    pub position: [f64; 3],
    pub tangent: [f64; 3],
    pub normal: [f64; 3],
    pub binormal: [f64; 3],
    pub s: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EvaluatedCurve {
    pub points: Vec<CurvePoint>,
    pub total_length: f64,
    pub is_closed: bool,
}

impl CurveSegment {
    /// Integrates a unit-speed planar curve with analytic tangent angle `theta_poly(s)`
    /// using composite Simpson's rule (4 sub-intervals per output step for smooth curves).
    fn integrate_intrinsic_xy(theta_poly: &Polynomial, length: f64, steps: usize) -> Vec<(f64, f64, f64, f64)> {
        let sub_steps = 4;
        let ds = length / (steps as f64);
        let h = ds / (sub_steps as f64);
        let mut out = Vec::with_capacity(steps + 1);
        let mut x = 0.0;
        let mut y = 0.0;
        out.push((0.0, 0.0, 0.0, theta_poly.eval(0.0)));

        for i in 0..steps {
            let s0 = i as f64 * ds;
            for j in 0..sub_steps {
                let a = s0 + j as f64 * h;
                let m = a + 0.5 * h;
                let b = a + h;
                let ta = theta_poly.eval(a);
                let tm = theta_poly.eval(m);
                let tb = theta_poly.eval(b);
                x += (h / 6.0) * (ta.cos() + 4.0 * tm.cos() + tb.cos());
                y += (h / 6.0) * (ta.sin() + 4.0 * tm.sin() + tb.sin());
            }
            let s_end = (i + 1) as f64 * ds;
            out.push((x, y, s_end, theta_poly.eval(s_end)));
        }
        out
    }

    /// Evaluates endpoint distance `||q(s)||` of the unit-speed intrinsic curve.
    fn intrinsic_endpoint_distance(theta_poly: &Polynomial, s: f64) -> f64 {
        let sample_steps = (s * 8.0).ceil().clamp(32.0, 256.0) as usize;
        let pts = Self::integrate_intrinsic_xy(theta_poly, s, sample_steps);
        let (x, y, _, _) = pts[pts.len() - 1];
        (x * x + y * y).sqrt()
    }

    /// Finds the smallest arc length `L >= chord_len` where `||q(L)|| == chord_len`
    /// so the curve preserves its exact unscaled curvature polynomial.
    /// If the spiral curls tighter than `chord_len` (no crossing), returns the
    /// arc length at peak reach and the uniform scale factor `chord_len / max_reach`.
    fn solve_intrinsic_arc_length(theta_poly: &Polynomial, chord_len: f64) -> (f64, f64) {
        let max_s = chord_len * 4.0;
        let scan_count = 64;
        let ds = (max_s - chord_len) / (scan_count as f64);

        let mut prev_s = chord_len;
        let mut prev_d = Self::intrinsic_endpoint_distance(theta_poly, prev_s);
        if (prev_d - chord_len).abs() < 1e-6 {
            return (prev_s, 1.0);
        }

        let mut best_s = prev_s;
        let mut best_d = prev_d;

        for i in 1..=scan_count {
            let s = chord_len + i as f64 * ds;
            let d = Self::intrinsic_endpoint_distance(theta_poly, s);
            if d > best_d {
                best_d = d;
                best_s = s;
            }
            if prev_d < chord_len && d >= chord_len {
                let mut lo = prev_s;
                let mut hi = s;
                for _ in 0..40 {
                    let mid = 0.5 * (lo + hi);
                    let dm = Self::intrinsic_endpoint_distance(theta_poly, mid);
                    if dm < chord_len {
                        lo = mid;
                    } else {
                        hi = mid;
                    }
                }
                return (0.5 * (lo + hi), 1.0);
            }
            prev_s = s;
            prev_d = d;
        }

        let scale = if best_d > 1e-9 { chord_len / best_d } else { 1.0 };
        (best_s, scale)
    }

    pub fn is_closed(&self) -> bool {
        match self.end_point {
            None => true,
            Some(ep) => {
                let dx = self.start_point[0] - ep[0];
                let dy = self.start_point[1] - ep[1];
                let dz = self.start_point[2] - ep[2];
                (dx * dx + dy * dy + dz * dz).sqrt() < 1e-5
            }
        }
    }

    pub fn evaluate(&self, steps: usize) -> EvaluatedCurve {
        let poly = Polynomial::from_config(&self.curvature);
        let n_steps = steps.max(8);

        if poly.has_higher_order_terms() {
            let theta_poly = poly.integrate_indefinite();
            let p0 = self.start_point;

            if self.is_closed() {
                let k0 = poly.eval(0.0);
                let length = if k0.abs() > 1e-6 {
                    2.0 * std::f64::consts::PI / k0.abs()
                } else {
                    2.0 * std::f64::consts::PI
                };
                let local = Self::integrate_intrinsic_xy(&theta_poly, length, n_steps);
                let points = local
                    .into_iter()
                    .map(|(x, y, s, theta)| CurvePoint {
                        position: [p0[0] + x, p0[1] + y, p0[2]],
                        tangent: [theta.cos(), theta.sin(), 0.0],
                        normal: [-theta.sin(), theta.cos(), 0.0],
                        binormal: [0.0, 0.0, 1.0],
                        s,
                    })
                    .collect();
                return EvaluatedCurve {
                    points,
                    total_length: length,
                    is_closed: true,
                };
            }

            let p1 = self.end_point.expect("Open curve requires end_point");
            let dx = p1[0] - p0[0];
            let dy = p1[1] - p0[1];
            let dz = p1[2] - p0[2];
            let chord_len = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-6);

            let e1 = [dx / chord_len, dy / chord_len, dz / chord_len];
            let e2 = if dz.abs() < 1e-6 {
                [-e1[1], e1[0], 0.0]
            } else {
                let up = if e1[2].abs() < 0.9 { [0.0, 0.0, 1.0] } else { [0.0, 1.0, 0.0] };
                let rx = up[1] * e1[2] - up[2] * e1[1];
                let ry = up[2] * e1[0] - up[0] * e1[2];
                let rz = up[0] * e1[1] - up[1] * e1[0];
                let rlen = (rx * rx + ry * ry + rz * rz).sqrt().max(1e-6);
                [rx / rlen, ry / rlen, rz / rlen]
            };
            let binormal = [
                e1[1] * e2[2] - e1[2] * e2[1],
                e1[2] * e2[0] - e1[0] * e2[2],
                e1[0] * e2[1] - e1[1] * e2[0],
            ];

            let (raw_len, scale) = Self::solve_intrinsic_arc_length(&theta_poly, chord_len);
            let local = Self::integrate_intrinsic_xy(&theta_poly, raw_len, n_steps);
            let (end_x, end_y, _, _) = local[local.len() - 1];
            let align_angle = -end_y.atan2(end_x);
            let ca = align_angle.cos();
            let sa = align_angle.sin();

            let points = local
                .into_iter()
                .map(|(lx, ly, s, theta)| {
                    let rx = (lx * ca - ly * sa) * scale;
                    let ry = (lx * sa + ly * ca) * scale;
                    let t_ang = theta + align_angle;
                    let tx = t_ang.cos();
                    let ty = t_ang.sin();
                    let nx = -ty;
                    let ny = tx;
                    CurvePoint {
                        position: [
                            p0[0] + rx * e1[0] + ry * e2[0],
                            p0[1] + rx * e1[1] + ry * e2[1],
                            p0[2] + rx * e1[2] + ry * e2[2],
                        ],
                        tangent: [
                            tx * e1[0] + ty * e2[0],
                            tx * e1[1] + ty * e2[1],
                            tx * e1[2] + ty * e2[2],
                        ],
                        normal: [
                            nx * e1[0] + ny * e2[0],
                            nx * e1[1] + ny * e2[1],
                            nx * e1[2] + ny * e2[2],
                        ],
                        binormal,
                        s: s * scale,
                    }
                })
                .collect();

            return EvaluatedCurve {
                points,
                total_length: raw_len * scale,
                is_closed: false,
            };
        }

        if self.is_closed() {
            let k0 = poly.eval(0.0);
            let radius = if k0.abs() > 1e-6 { 1.0 / k0.abs() } else { 1.0 };
            let total_length = 2.0 * std::f64::consts::PI * radius;
            let ds = total_length / (n_steps as f64);

            let mut points = Vec::with_capacity(n_steps + 1);

            for i in 0..=n_steps {
                let theta = (i as f64 / n_steps as f64) * 2.0 * std::f64::consts::PI;
                let s = i as f64 * ds;

                let cx = self.start_point[0] + radius * theta.cos();
                let cy = self.start_point[1] + radius * theta.sin();
                let cz = self.start_point[2];

                let tangent = [-theta.sin(), theta.cos(), 0.0];
                let normal = [-theta.cos(), -theta.sin(), 0.0];
                let binormal = [0.0, 0.0, 1.0];

                points.push(CurvePoint {
                    position: [cx, cy, cz],
                    tangent,
                    normal,
                    binormal,
                    s,
                });
            }

            EvaluatedCurve {
                points,
                total_length,
                is_closed: true,
            }
        } else {
            let p0 = self.start_point;
            let p1 = self.end_point.expect("Open curve requires end_point");
            let k0 = poly.eval(0.0);

            if k0.abs() < 1e-6 {
                // Straight Line between p0 and p1 (A line is a curve with curvature 0)
                let dx = p1[0] - p0[0];
                let dy = p1[1] - p0[1];
                let dz = p1[2] - p0[2];
                let dist = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-6);

                let dir = [dx / dist, dy / dist, dz / dist];
                let up = if dir[0].abs() < 0.9 { [1.0, 0.0, 0.0] } else { [0.0, 1.0, 0.0] };

                let nx_raw = dir[1] * up[2] - dir[2] * up[1];
                let ny_raw = dir[2] * up[0] - dir[0] * up[2];
                let nz_raw = dir[0] * up[1] - dir[1] * up[0];
                let n_len = (nx_raw * nx_raw + ny_raw * ny_raw + nz_raw * nz_raw).sqrt().max(1e-6);

                let normal = [nx_raw / n_len, ny_raw / n_len, nz_raw / n_len];
                let binormal = [
                    dir[1] * normal[2] - dir[2] * normal[1],
                    dir[2] * normal[0] - dir[0] * normal[2],
                    dir[0] * normal[1] - dir[1] * normal[0],
                ];

                let mut points = Vec::with_capacity(n_steps + 1);

                for i in 0..=n_steps {
                    let t = i as f64 / n_steps as f64;
                    let s = t * dist;
                    let px = p0[0] + dx * t;
                    let py = p0[1] + dy * t;
                    let pz = p0[2] + dz * t;

                    points.push(CurvePoint {
                        position: [px, py, pz],
                        tangent: dir,
                        normal,
                        binormal,
                        s,
                    });
                }

                EvaluatedCurve {
                    points,
                    total_length: dist,
                    is_closed: false,
                }
            } else {
                // Open Curved Arc between p0 and p1
                let dx = p1[0] - p0[0];
                let dy = p1[1] - p0[1];
                let chord_len = (dx * dx + dy * dy).sqrt().max(1e-6);

                let radius = 1.0 / k0.abs();
                let clamped_chord = chord_len.min(2.0 * radius);
                let half_chord = clamped_chord / 2.0;
                let h = (radius * radius - half_chord * half_chord).sqrt();

                let mx = (p0[0] + p1[0]) / 2.0;
                let my = (p0[1] + p1[1]) / 2.0;

                let perp_x = -dy / chord_len;
                let perp_y = dx / chord_len;

                let sign = if k0 > 0.0 { 1.0 } else { -1.0 };
                let center_x = mx + sign * h * perp_x;
                let center_y = my + sign * h * perp_y;

                let a0 = (p0[1] - center_y).atan2(p0[0] - center_x);
                let mut a1 = (p1[1] - center_y).atan2(p1[0] - center_x);

                if k0 > 0.0 && a1 < a0 {
                    a1 += 2.0 * std::f64::consts::PI;
                } else if k0 < 0.0 && a1 > a0 {
                    a1 -= 2.0 * std::f64::consts::PI;
                }

                let arc_length = radius * (a1 - a0).abs();
                let arc_steps = n_steps;
                let mut points = Vec::with_capacity(arc_steps + 1);

                for i in 0..=arc_steps {
                    let t = i as f64 / arc_steps as f64;
                    let angle = a0 + t * (a1 - a0);
                    let s = t * arc_length;

                    let px = center_x + radius * angle.cos();
                    let py = center_y + radius * angle.sin();
                    let pz = p0[2];

                    let tangent = [-angle.sin(), angle.cos(), 0.0];
                    let normal = [-angle.cos(), -angle.sin(), 0.0];
                    let binormal = [0.0, 0.0, 1.0];

                    points.push(CurvePoint {
                        position: [px, py, pz],
                        tangent,
                        normal,
                        binormal,
                        s,
                    });
                }

                EvaluatedCurve {
                    points,
                    total_length: arc_length,
                    is_closed: false,
                }
            }
        }
    }
}

impl CurveConfig {
    pub fn from_toml(toml_str: &str) -> Result<Self, toml::de::Error> {
        toml::from_str(toml_str)
    }

    pub fn to_toml(&self) -> Result<String, toml::ser::Error> {
        toml::to_string(self)
    }

    pub fn from_yaml(yaml_str: &str) -> Result<Self, serde_yaml::Error> {
        serde_yaml::from_str(yaml_str)
    }

    pub fn to_yaml(&self) -> Result<String, serde_yaml::Error> {
        serde_yaml::to_string(self)
    }

    pub fn evaluate(&self, steps: usize) -> EvaluatedCurve {
        if let Some(ref curve_list) = self.curves {
            let mut all_points = Vec::new();
            let mut accum_length = 0.0;

            for seg in curve_list {
                let eval = seg.evaluate(steps);
                for mut pt in eval.points {
                    pt.s += accum_length;
                    all_points.push(pt);
                }
                accum_length += eval.total_length;
            }

            let is_closed = if let (Some(first), Some(last)) = (all_points.first(), all_points.last()) {
                let dx = first.position[0] - last.position[0];
                let dy = first.position[1] - last.position[1];
                let dz = first.position[2] - last.position[2];
                (dx * dx + dy * dy + dz * dz).sqrt() < 1e-5
            } else {
                false
            };

            EvaluatedCurve {
                points: all_points,
                total_length: accum_length,
                is_closed,
            }
        } else {
            let single_seg = CurveSegment {
                name: Some(self.name.clone()),
                start_point: self.start_point.unwrap_or([0.0, 0.0, 0.0]),
                end_point: self.end_point,
                curvature: self.curvature.clone().unwrap_or(PolynomialConfig::Scalar(1.0)),
            };
            single_seg.evaluate(steps)
        }
    }
}
