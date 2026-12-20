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

                if a1 < a0 {
                    a1 += 2.0 * std::f64::consts::PI;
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
