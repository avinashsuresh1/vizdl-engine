use crate::color::{AppearanceConfig, ColorValue, DEFAULT_COLOR};
use crate::curve::CurveConfig;
use crate::polynomial::{Polynomial, PolynomialConfig};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum PathMode {
    Sweep,
    #[serde(alias = "revolute")]
    Revolve,
}

impl Default for PathMode {
    fn default() -> Self {
        PathMode::Sweep
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapsConfig {
    pub start: bool,
    pub end: bool,
}

impl Default for CapsConfig {
    fn default() -> Self {
        Self {
            start: false,
            end: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathConfig {
    #[serde(default)]
    pub mode: PathMode,

    // Sweep mode properties
    pub curve: Option<String>,
    pub start_point: Option<[f64; 3]>,
    pub end_point: Option<[f64; 3]>,
    pub curvature: Option<PolynomialConfig>,
    pub scale_profile: Option<PolynomialConfig>,

    // Revolve mode properties: axis, tiltAngle, offset, traceAngle
    pub axis: Option<String>,

    #[serde(rename = "tiltAngle", alias = "tilt_angle", alias = "axisTilt")]
    pub tilt_angle: Option<f64>, // Tilt angle of rotation axis line in degrees (default 90.0)

    pub offset: Option<f64>,     // Signed distance from reference line to axis line (default 0.0)

    #[serde(rename = "traceAngle", alias = "trace_angle", alias = "angle")]
    pub trace_angle: Option<f64>, // Revolution trace angle in degrees (default 360.0)
}

impl PathConfig {
    pub fn to_curve_config(&self) -> CurveConfig {
        CurveConfig {
            name: self.curve.clone().unwrap_or_else(|| "sweep_path".to_string()),
            description: None,
            start_point: self.start_point,
            end_point: self.end_point,
            curvature: self.curvature.clone(),
            curves: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeshConfig {
    pub name: String,

    #[serde(alias = "profile")]
    pub surface: CurveConfig,

    pub path: PathConfig,
    pub scale_profile: Option<PolynomialConfig>,
    pub caps: Option<CapsConfig>,
    pub transform_position: Option<[f64; 3]>,
    pub transform_rotation: Option<[f64; 3]>,
    pub transform_scale: Option<[f64; 3]>,
    pub material: Option<String>,
    pub color: Option<ColorValue>,
    pub appearance: Option<AppearanceConfig>,
}

impl MeshConfig {
    pub fn get_effective_color(&self) -> [f32; 3] {
        if let Some(ref c) = self.color {
            c.to_rgb()
        } else if let Some(ref a) = self.appearance {
            a.get_effective_color()
        } else if let Some(ref mat_name) = self.material {
            if let Some(mat) = crate::material::MaterialConfig::get_builtin_material(mat_name) {
                mat.get_effective_color()
            } else {
                DEFAULT_COLOR
            }
        } else {
            DEFAULT_COLOR
        }
    }

    pub fn generate_mesh(&self, surface_steps: usize, path_steps: usize) -> GeneratedMesh {
        let mut mesh = generate_mesh_from_config_with_color(
            &self.surface,
            &self.path,
            self.scale_profile.as_ref(),
            self.caps.as_ref(),
            None,
            surface_steps,
            path_steps,
            Some(self.get_effective_color()),
        );
        apply_mesh_transform(
            &mut mesh,
            self.transform_position,
            self.transform_rotation,
            self.transform_scale,
        );
        mesh
    }
}

/// Applies local scale, planar GA rotor rotation `[xy, yz, xz]` (degrees), and
/// translation (`T * R * S`) to generated mesh vertices and normals.
/// Normals use inverse-transpose scaling so non-uniform scales stay perpendicular.
pub fn apply_mesh_transform(
    mesh: &mut GeneratedMesh,
    position: Option<[f64; 3]>,
    rotation_deg: Option<[f64; 3]>,
    scale: Option<[f64; 3]>,
) {
    let s = scale.unwrap_or([1.0, 1.0, 1.0]);
    let rot = rotation_deg.unwrap_or([0.0, 0.0, 0.0]);
    let pos = position.unwrap_or([0.0, 0.0, 0.0]);

    let has_scale = (s[0] - 1.0).abs() > 1e-12 || (s[1] - 1.0).abs() > 1e-12 || (s[2] - 1.0).abs() > 1e-12;
    let has_rot = rot[0].abs() > 1e-12 || rot[1].abs() > 1e-12 || rot[2].abs() > 1e-12;
    let has_pos = pos[0].abs() > 1e-12 || pos[1].abs() > 1e-12 || pos[2].abs() > 1e-12;

    if !has_scale && !has_rot && !has_pos {
        return;
    }

    let inv_s = [
        if s[0].abs() > 1e-12 { 1.0 / s[0] } else { 1.0 },
        if s[1].abs() > 1e-12 { 1.0 / s[1] } else { 1.0 },
        if s[2].abs() > 1e-12 { 1.0 / s[2] } else { 1.0 },
    ];
    let rotor = if has_rot {
        Some(crate::ga::Rotor3D::from_planar_rotations_deg(rot[0], rot[1], rot[2]))
    } else {
        None
    };

    for i in 0..mesh.vertex_count {
        let base = i * 3;
        let mut p = [
            mesh.positions[base] as f64 * s[0],
            mesh.positions[base + 1] as f64 * s[1],
            mesh.positions[base + 2] as f64 * s[2],
        ];
        if let Some(r) = rotor {
            p = r.rotate_vector(p);
        }
        mesh.positions[base] = (p[0] + pos[0]) as f32;
        mesh.positions[base + 1] = (p[1] + pos[1]) as f32;
        mesh.positions[base + 2] = (p[2] + pos[2]) as f32;

        let mut n = [
            mesh.normals[base] as f64 * inv_s[0],
            mesh.normals[base + 1] as f64 * inv_s[1],
            mesh.normals[base + 2] as f64 * inv_s[2],
        ];
        if let Some(r) = rotor {
            n = r.rotate_vector(n);
        }
        let n_len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if n_len > 1e-12 {
            mesh.normals[base] = (n[0] / n_len) as f32;
            mesh.normals[base + 1] = (n[1] / n_len) as f32;
            mesh.normals[base + 2] = (n[2] / n_len) as f32;
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedMesh {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    #[serde(default)]
    pub colors: Vec<f32>,
    pub indices: Vec<u32>,
    pub vertex_count: usize,
    pub index_count: usize,
}

/// Calculates the 2D Centroid (Cx, Cy) of an evaluated surface curve
pub fn calculate_surface_centroid(surface_points: &[[f64; 3]]) -> (f64, f64) {
    let m = surface_points.len();
    if m == 0 {
        return (0.0, 0.0);
    }

    let mut signed_area = 0.0;
    let mut cx_sum = 0.0;
    let mut cy_sum = 0.0;

    for i in 0..m {
        let next_idx = (i + 1) % m;
        let x0 = surface_points[i][0];
        let y0 = surface_points[i][1];
        let x1 = surface_points[next_idx][0];
        let y1 = surface_points[next_idx][1];

        let cross = x0 * y1 - x1 * y0;
        signed_area += cross;
        cx_sum += (x0 + x1) * cross;
        cy_sum += (y0 + y1) * cross;
    }

    signed_area *= 0.5;

    if signed_area.abs() > 1e-6 {
        let cx = cx_sum / (6.0 * signed_area);
        let cy = cy_sum / (6.0 * signed_area);
        (cx, cy)
    } else {
        let sum_x: f64 = surface_points.iter().map(|p| p[0]).sum();
        let sum_y: f64 = surface_points.iter().map(|p| p[1]).sum();
        (sum_x / (m as f64), sum_y / (m as f64))
    }
}

pub fn generate_mesh_from_config(
    surface_config: &CurveConfig,
    path_config: &PathConfig,
    mesh_scale_profile: Option<&PolynomialConfig>,
    caps: Option<&CapsConfig>,
    offset_pos: Option<[f64; 3]>,
    surface_steps: usize,
    path_steps: usize,
) -> GeneratedMesh {
    generate_mesh_from_config_with_color(
        surface_config,
        path_config,
        mesh_scale_profile,
        caps,
        offset_pos,
        surface_steps,
        path_steps,
        None,
    )
}

pub fn generate_mesh_from_config_with_color(
    surface_config: &CurveConfig,
    path_config: &PathConfig,
    mesh_scale_profile: Option<&PolynomialConfig>,
    caps: Option<&CapsConfig>,
    offset_pos: Option<[f64; 3]>,
    surface_steps: usize,
    path_steps: usize,
    color: Option<[f32; 3]>,
) -> GeneratedMesh {
    let rgb = color.unwrap_or(DEFAULT_COLOR);
    let surface_eval = surface_config.evaluate(surface_steps);
    let m = surface_eval.points.len();

    let offset = offset_pos.unwrap_or([0.0, 0.0, 0.0]);
    let start_pt = surface_config.start_point.unwrap_or([0.0, 0.0, 0.0]);

    match path_config.mode {
        PathMode::Revolve => {
            let total_angle_deg = path_config.trace_angle.unwrap_or(360.0);
            let total_angle_rad = total_angle_deg.to_radians();
            let tilt_angle_deg = path_config.tilt_angle.unwrap_or(90.0);
            let tilt_angle_rad = tilt_angle_deg.to_radians();
            let n = path_steps.max(16);

            let surface_coords: Vec<[f64; 3]> = surface_eval.points.iter().map(|pt| pt.position).collect();
            let (centroid_x, centroid_y) = calculate_surface_centroid(&surface_coords);

            let axis_mode = path_config.axis.as_deref().unwrap_or("origin");
            let axis_offset_dist = path_config.offset.unwrap_or(0.0);

            let (axis_origin_x, axis_origin_y) = if axis_mode == "centroid" {
                (centroid_x + axis_offset_dist, centroid_y)
            } else {
                (start_pt[0] + axis_offset_dist, start_pt[1])
            };

            let ux = tilt_angle_rad.cos();
            let uy = tilt_angle_rad.sin();

            let mut positions = Vec::with_capacity(m * (n + 1) * 3);
            let mut normals = Vec::with_capacity(m * (n + 1) * 3);
            let mut uvs = Vec::with_capacity(m * (n + 1) * 2);
            let mut colors = Vec::with_capacity(m * (n + 1) * 3);
            let mut indices = Vec::with_capacity(m * n * 6);

            for i in 0..=n {
                let theta = (i as f64 / n as f64) * total_angle_rad;
                let v = i as f64 / n as f64;
                let cos_t = theta.cos();
                let sin_t = theta.sin();

                for (j, surf_pt) in surface_eval.points.iter().enumerate() {
                    let u = j as f64 / m as f64;

                    let rx = surf_pt.position[0] - axis_origin_x;
                    let ry = surf_pt.position[1] - axis_origin_y;

                    let h = rx * ux + ry * uy;
                    let r = rx * (-uy) + ry * ux;

                    let px = offset[0] + axis_origin_x + h * ux + r * (-uy) * cos_t;
                    let py = offset[1] + axis_origin_y + h * uy + r * ux * cos_t;
                    let pz = offset[2] + surf_pt.position[2] + r * sin_t;

                    positions.push(px as f32);
                    positions.push(py as f32);
                    positions.push(pz as f32);

                    let nrx = surf_pt.normal[0];
                    let nry = surf_pt.normal[1];
                    let nh = nrx * ux + nry * uy;
                    let nr = nrx * (-uy) + nry * ux;

                    let nx = nh * ux + nr * (-uy) * cos_t;
                    let ny = nh * uy + nr * ux * cos_t;
                    let nz = nr * sin_t;
                    let n_len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);

                    normals.push((nx / n_len) as f32);
                    normals.push((ny / n_len) as f32);
                    normals.push((nz / n_len) as f32);

                    uvs.push(u as f32);
                    uvs.push(v as f32);

                    colors.push(rgb[0]);
                    colors.push(rgb[1]);
                    colors.push(rgb[2]);
                }
            }

            for i in 0..n {
                for j in 0..(m - 1) {
                    let idx0 = (i * m + j) as u32;
                    let idx1 = (i * m + (j + 1)) as u32;
                    let idx2 = ((i + 1) * m + j) as u32;
                    let idx3 = ((i + 1) * m + (j + 1)) as u32;

                    indices.push(idx0);
                    indices.push(idx2);
                    indices.push(idx1);

                    indices.push(idx1);
                    indices.push(idx2);
                    indices.push(idx3);
                }
            }

            let vertex_count = positions.len() / 3;
            let index_count = indices.len();

            GeneratedMesh {
                positions,
                normals,
                uvs,
                colors,
                indices,
                vertex_count,
                index_count,
            }
        }
        PathMode::Sweep => {
            let scale_config = path_config.scale_profile.as_ref()
                .or(mesh_scale_profile)
                .expect("Sweep mode requires scale_profile polynomial");

            let scale_poly = Polynomial::from_config(scale_config);
            let curve_config = path_config.to_curve_config();
            let path_eval = curve_config.evaluate(path_steps);
            let n = path_eval.points.len();

            let surface_coords: Vec<[f64; 3]> = surface_eval.points.iter().map(|pt| pt.position).collect();
            let (centroid_x, centroid_y) = calculate_surface_centroid(&surface_coords);

            let mut positions = Vec::with_capacity(m * n * 3);
            let mut normals = Vec::with_capacity(m * n * 3);
            let mut uvs = Vec::with_capacity(m * n * 2);
            let mut colors = Vec::with_capacity(m * n * 3);
            let mut indices = Vec::with_capacity((m - 1) * (n - 1) * 6);

            for path_pt in &path_eval.points {
                let v = path_pt.s / path_eval.total_length.max(1e-6);
                let current_scale = scale_poly.eval(path_pt.s).max(0.0);

                for surf_pt in &surface_eval.points {
                    let u = surf_pt.s / surface_eval.total_length.max(1e-6);

                    let ox = (surf_pt.position[0] - centroid_x) * current_scale;
                    let oy = (surf_pt.position[1] - centroid_y) * current_scale;

                    let px = offset[0] + path_pt.position[0] + ox * path_pt.normal[0] + oy * path_pt.binormal[0];
                    let py = offset[1] + path_pt.position[1] + ox * path_pt.normal[1] + oy * path_pt.binormal[1];
                    let pz = offset[2] + path_pt.position[2] + ox * path_pt.normal[2] + oy * path_pt.binormal[2];

                    positions.push(px as f32);
                    positions.push(py as f32);
                    positions.push(pz as f32);

                    let nx = surf_pt.normal[0] * path_pt.normal[0] + surf_pt.normal[1] * path_pt.binormal[0];
                    let ny = surf_pt.normal[0] * path_pt.normal[1] + surf_pt.normal[1] * path_pt.binormal[1];
                    let nz = surf_pt.normal[0] * path_pt.normal[2] + surf_pt.normal[1] * path_pt.binormal[2];
                    let n_len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);

                    normals.push((nx / n_len) as f32);
                    normals.push((ny / n_len) as f32);
                    normals.push((nz / n_len) as f32);

                    uvs.push(u as f32);
                    uvs.push(v as f32);

                    colors.push(rgb[0]);
                    colors.push(rgb[1]);
                    colors.push(rgb[2]);
                }
            }

            for i in 0..(n - 1) {
                for j in 0..(m - 1) {
                    let idx0 = (i * m + j) as u32;
                    let idx1 = (i * m + (j + 1)) as u32;
                    let idx2 = ((i + 1) * m + j) as u32;
                    let idx3 = ((i + 1) * m + (j + 1)) as u32;

                    indices.push(idx0);
                    indices.push(idx2);
                    indices.push(idx1);

                    indices.push(idx1);
                    indices.push(idx2);
                    indices.push(idx3);
                }
            }

            if let Some(c) = caps {
                if c.start && scale_poly.eval(0.0) > 1e-4 {
                    let start_center_idx = (positions.len() / 3) as u32;
                    let p0 = &path_eval.points[0];
                    positions.push((offset[0] + p0.position[0]) as f32);
                    positions.push((offset[1] + p0.position[1]) as f32);
                    positions.push((offset[2] + p0.position[2]) as f32);

                    normals.push((-p0.tangent[0]) as f32);
                    normals.push((-p0.tangent[1]) as f32);
                    normals.push((-p0.tangent[2]) as f32);
                    uvs.push(0.5);
                    uvs.push(0.5);
                    colors.push(rgb[0]);
                    colors.push(rgb[1]);
                    colors.push(rgb[2]);

                    for j in 0..(m - 1) {
                        let ring_idx0 = j as u32;
                        let ring_idx1 = (j + 1) as u32;
                        indices.push(start_center_idx);
                        indices.push(ring_idx0);
                        indices.push(ring_idx1);
                    }
                }

                if c.end && scale_poly.eval(path_eval.total_length) > 1e-4 {
                    let end_center_idx = (positions.len() / 3) as u32;
                    let pn = &path_eval.points[n - 1];
                    positions.push((offset[0] + pn.position[0]) as f32);
                    positions.push((offset[1] + pn.position[1]) as f32);
                    positions.push((offset[2] + pn.position[2]) as f32);

                    normals.push((pn.tangent[0]) as f32);
                    normals.push((pn.tangent[1]) as f32);
                    normals.push((pn.tangent[2]) as f32);
                    uvs.push(0.5);
                    uvs.push(0.5);
                    colors.push(rgb[0]);
                    colors.push(rgb[1]);
                    colors.push(rgb[2]);

                    let base_ring_offset = (n - 1) * m;
                    for j in 0..(m - 1) {
                        let ring_idx0 = (base_ring_offset + j) as u32;
                        let ring_idx1 = (base_ring_offset + j + 1) as u32;
                        indices.push(end_center_idx);
                        indices.push(ring_idx1);
                        indices.push(ring_idx0);
                    }
                }
            }

            let vertex_count = positions.len() / 3;
            let index_count = indices.len();

            GeneratedMesh {
                positions,
                normals,
                uvs,
                colors,
                indices,
                vertex_count,
                index_count,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::curve::CurveConfig;
    use crate::polynomial::PolynomialConfig;

    #[test]
    fn test_revolute_sphere_mesh_generation() {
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

        let mesh = generate_mesh_from_config(
            &surface,
            &path,
            None,
            None,
            None,
            36,
            40,
        );

        assert!(mesh.vertex_count > 0);
        assert!(mesh.index_count > 0);
        assert_eq!(mesh.positions.len(), mesh.vertex_count * 3);
        assert_eq!(mesh.normals.len(), mesh.vertex_count * 3);
        assert_eq!(mesh.uvs.len(), mesh.vertex_count * 2);
        assert_eq!(mesh.colors.len(), mesh.vertex_count * 3);
    }
}
