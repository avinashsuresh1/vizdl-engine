//! Animation Engine for Visual Modelling Language (VML)
//!
//! Provides deterministic kinematic motion along 3D profile paths,
//! 2D timing curve profiles & easings, mesh morphing/interpolation,
//! quantum excitation modulation, and director camera animation.

use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use crate::curve::CurveConfig;
use crate::ga::Motor3D;
use crate::sweep::GeneratedMesh;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct MotionConfig {
    /// Reference to a 3D path curve profile in profiles/ (Curve Traversal)
    pub path: Option<String>,
    /// Motion mode: "traverse" (curve traversal) or "revolve" (axis revolution)
    pub mode: Option<String>,
    /// Axis of revolution ("x", "y", "z")
    pub axis: Option<String>,
    /// Total revolution angle in degrees (e.g. 360.0)
    pub angle: Option<f64>,
    /// Radial offset distance from the revolution axis
    pub offset: Option<f64>,
    /// Reference to a 2D timing curve profile in profiles/ or easing name
    pub timing: Option<String>,
    /// Direct translation delta vector [dx, dy, dz] over animation duration
    pub translation: Option<[f64; 3]>,
    /// Planar rotation angles in degrees [xy, yz, xz]
    pub rotation: Option<[f64; 3]>,
    /// Continuous angular velocity in degrees/second [xy, yz, xz]
    pub angular_velocity: Option<[f64; 3]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MorphConfig {
    /// Target object in objects/ to interpolate towards
    pub target_object: String,
    /// Reference to a 2D timing curve profile in profiles/ or easing name
    pub timing: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExcitationAnimConfig {
    /// Initial excitation at start (u = 0.0)
    pub start: f64,
    /// Optional peak excitation midway or envelope
    pub peak: Option<f64>,
    /// Final excitation at end (u = 1.0)
    pub end: f64,
    /// Timing profile curve or easing name
    pub timing: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CameraAnimConfig {
    /// 3D path trajectory profile for camera position
    pub path: Option<String>,
    /// 3D path trajectory profile for camera look-at target
    pub target_path: Option<String>,
    /// Static look-at target position [x, y, z]
    pub target: Option<[f64; 3]>,
    /// Timing profile curve or easing name
    pub timing: Option<String>,
    /// Field of view start in degrees
    pub fov_start: Option<f64>,
    /// Field of view end in degrees
    pub fov_end: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnimationConfig {
    pub name: String,
    pub description: Option<String>,
    pub duration: f64,
    #[serde(default)]
    pub loop_anim: Option<bool>,
    pub motion: Option<MotionConfig>,
    pub morph: Option<MorphConfig>,
    pub excitation: Option<ExcitationAnimConfig>,
    pub camera: Option<CameraAnimConfig>,
}

impl AnimationConfig {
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
}

/// Evaluates local animation time and normalized progression u in [0.0, 1.0] from global scene time
pub fn evaluate_local_time(
    global_time: f64,
    start_time: Option<f64>,
    end_time: Option<f64>,
    anim_duration: f64,
    loop_anim: bool,
) -> (f64, f64) {
    let t_start = start_time.unwrap_or(0.0);
    let duration = if anim_duration > 0.0 { anim_duration } else { 1.0 };

    if global_time < t_start {
        return (0.0, 0.0);
    }

    let elapsed = global_time - t_start;

    if let Some(t_end) = end_time {
        if global_time > t_end {
            if loop_anim {
                let local = elapsed % duration;
                let u = (local / duration).clamp(0.0, 1.0);
                return (local, u);
            } else {
                return (duration, 1.0);
            }
        }
    }

    if loop_anim {
        let local = elapsed % duration;
        let u = (local / duration).clamp(0.0, 1.0);
        (local, u)
    } else {
        let local = elapsed.min(duration);
        let u = (local / duration).clamp(0.0, 1.0);
        (local, u)
    }
}

/// Evaluates timing curve / easing parameter u in [0.0, 1.0] -> alpha in [0.0, 1.0]
pub fn evaluate_timing_curve(
    u: f64,
    timing_name: Option<&str>,
    profile_lib: &HashMap<String, CurveConfig>,
) -> f64 {
    let u_clamped = u.clamp(0.0, 1.0);
    let name = match timing_name {
        Some(n) if !n.is_empty() => n,
        _ => return u_clamped,
    };

    match name {
        "linear" => u_clamped,
        "ease_in" => u_clamped * u_clamped,
        "ease_out" => 1.0 - (1.0 - u_clamped) * (1.0 - u_clamped),
        "ease_in_out" => {
            if u_clamped < 0.5 {
                2.0 * u_clamped * u_clamped
            } else {
                1.0 - (-2.0 * u_clamped + 2.0).powi(2) / 2.0
            }
        }
        custom_name => {
            if let Some(curve) = profile_lib.get(custom_name) {
                let evaluated = curve.evaluate(64);
                let pts = &evaluated.points;
                if pts.len() >= 2 {
                    let total_idx = ((pts.len() - 1) as f64 * u_clamped) as usize;
                    let idx = total_idx.min(pts.len() - 1);
                    let mut min_y = f64::MAX;
                    let mut max_y = f64::MIN;
                    for p in pts {
                        let y = p.position[1];
                        if y < min_y { min_y = y; }
                        if y > max_y { max_y = y; }
                    }
                    if (max_y - min_y).abs() > 1e-6 {
                        return ((pts[idx].position[1] - min_y) / (max_y - min_y)).clamp(0.0, 1.0);
                    }
                }
            }
            u_clamped
        }
    }
}

/// Evaluates dynamic material excitation over time
pub fn evaluate_excitation(
    u_eased: f64,
    cfg: &ExcitationAnimConfig,
) -> f64 {
    let raw = if let Some(peak) = cfg.peak {
        if u_eased < 0.5 {
            let alpha = u_eased * 2.0;
            (1.0 - alpha) * cfg.start + alpha * peak
        } else {
            let alpha = (u_eased - 0.5) * 2.0;
            (1.0 - alpha) * peak + alpha * cfg.end
        }
    } else {
        (1.0 - u_eased) * cfg.start + u_eased * cfg.end
    };
    raw.clamp(0.0, 1.0)
}

/// Evaluates 3D PGA Motor for kinematic motion along profile paths and rotations
pub fn evaluate_motion_motor(
    motion: &MotionConfig,
    local_time: f64,
    u_eased: f64,
    profile_lib: &HashMap<String, CurveConfig>,
) -> Motor3D {
    // 1. Translation & Revolution
    let mut translation = [0.0, 0.0, 0.0];
    let is_revolve = motion.mode.as_deref() == Some("revolve")
        || (motion.axis.is_some() && (motion.angle.is_some() || motion.offset.is_some()));

    let mut xy_deg = 0.0;
    let mut yz_deg = 0.0;
    let mut xz_deg = 0.0;

    if is_revolve {
        let axis_str = motion.axis.as_deref().unwrap_or("z").to_lowercase();
        let total_angle = motion.angle.unwrap_or(360.0);
        let theta_deg = total_angle * u_eased;
        let theta_rad = theta_deg.to_radians();
        let r = motion.offset.unwrap_or(0.0);

        match axis_str.as_str() {
            "x" => {
                translation[1] += r * theta_rad.cos();
                translation[2] += r * theta_rad.sin();
                yz_deg += theta_deg;
            }
            "y" => {
                translation[0] += r * theta_rad.cos();
                translation[2] += r * theta_rad.sin();
                xz_deg += theta_deg;
            }
            _ => {
                // "z" default
                translation[0] += r * theta_rad.cos();
                translation[1] += r * theta_rad.sin();
                xy_deg += theta_deg;
            }
        }
    } else if let Some(ref path_name) = motion.path {
        if let Some(curve) = profile_lib.get(path_name) {
            let evaluated = curve.evaluate(64);
            let pts = &evaluated.points;
            if pts.len() >= 2 {
                let total_idx = ((pts.len() - 1) as f64 * u_eased) as usize;
                let idx = total_idx.min(pts.len() - 1);
                translation = pts[idx].position;
            }
        }
    } else if let Some(trans) = motion.translation {
        translation = [
            trans[0] * u_eased,
            trans[1] * u_eased,
            trans[2] * u_eased,
        ];
    }

    // 2. Direct Rotation & Angular Velocity
    if let Some(rot) = motion.rotation {
        xy_deg += rot[0] * u_eased;
        yz_deg += rot[1] * u_eased;
        xz_deg += rot[2] * u_eased;
    }

    if let Some(omega) = motion.angular_velocity {
        xy_deg += omega[0] * local_time;
        yz_deg += omega[1] * local_time;
        xz_deg += omega[2] * local_time;
    }

    Motor3D::from_planar_transform(translation, xy_deg, yz_deg, xz_deg)
}

/// Evaluates director camera position, look-at target, and FOV
pub fn evaluate_camera(
    camera_anim: &CameraAnimConfig,
    u_eased: f64,
    profile_lib: &HashMap<String, CurveConfig>,
) -> ([f64; 3], [f64; 3], f64) {
    let mut pos = [0.0, 0.0, 10.0];
    let mut target = camera_anim.target.unwrap_or([0.0, 0.0, 0.0]);
    let fov = match (camera_anim.fov_start, camera_anim.fov_end) {
        (Some(s), Some(e)) => (1.0 - u_eased) * s + u_eased * e,
        (Some(s), None) => s,
        (None, Some(e)) => e,
        _ => 50.0,
    };

    if let Some(ref path_name) = camera_anim.path {
        if let Some(curve) = profile_lib.get(path_name) {
            let evaluated = curve.evaluate(64);
            let pts = &evaluated.points;
            if pts.len() >= 2 {
                let idx = (((pts.len() - 1) as f64 * u_eased) as usize).min(pts.len() - 1);
                pos = pts[idx].position;
            }
        }
    }

    if let Some(ref target_path_name) = camera_anim.target_path {
        if let Some(curve) = profile_lib.get(target_path_name) {
            let evaluated = curve.evaluate(64);
            let pts = &evaluated.points;
            if pts.len() >= 2 {
                let idx = (((pts.len() - 1) as f64 * u_eased) as usize).min(pts.len() - 1);
                target = pts[idx].position;
            }
        }
    }

    (pos, target, fov)
}

/// Interpolates between two congruent meshes (morph targets) with parameter alpha in [0.0, 1.0]
pub fn interpolate_meshes(
    mesh_a: &GeneratedMesh,
    mesh_b: &GeneratedMesh,
    alpha: f64,
) -> GeneratedMesh {
    let a_val = (alpha as f32).clamp(0.0, 1.0);
    let inv_a = 1.0 - a_val;

    if mesh_a.vertex_count == mesh_b.vertex_count && mesh_a.positions.len() == mesh_b.positions.len() {
        let n = mesh_a.positions.len();
        let mut positions = Vec::with_capacity(n);
        let mut normals = Vec::with_capacity(mesh_a.normals.len().max(mesh_b.normals.len()));
        let mut uvs = Vec::with_capacity(mesh_a.uvs.len().max(mesh_b.uvs.len()));
        let mut colors = Vec::with_capacity(mesh_a.colors.len().max(mesh_b.colors.len()));

        for i in (0..n).step_by(3) {
            let px = inv_a * mesh_a.positions[i] + a_val * mesh_b.positions[i];
            let py = inv_a * mesh_a.positions[i + 1] + a_val * mesh_b.positions[i + 1];
            let pz = inv_a * mesh_a.positions[i + 2] + a_val * mesh_b.positions[i + 2];
            positions.push(px);
            positions.push(py);
            positions.push(pz);

            if i + 2 < mesh_a.normals.len() && i + 2 < mesh_b.normals.len() {
                let nx = inv_a * mesh_a.normals[i] + a_val * mesh_b.normals[i];
                let ny = inv_a * mesh_a.normals[i + 1] + a_val * mesh_b.normals[i + 1];
                let nz = inv_a * mesh_a.normals[i + 2] + a_val * mesh_b.normals[i + 2];
                let len = (nx * nx + ny * ny + nz * nz).sqrt();
                if len > 1e-6 {
                    normals.push(nx / len);
                    normals.push(ny / len);
                    normals.push(nz / len);
                } else {
                    normals.push(nx);
                    normals.push(ny);
                    normals.push(nz);
                }
            }
        }

        let uv_len = mesh_a.uvs.len().min(mesh_b.uvs.len());
        for i in (0..uv_len).step_by(2) {
            uvs.push(inv_a * mesh_a.uvs[i] + a_val * mesh_b.uvs[i]);
            uvs.push(inv_a * mesh_a.uvs[i + 1] + a_val * mesh_b.uvs[i + 1]);
        }

        let color_len = mesh_a.colors.len().min(mesh_b.colors.len());
        for i in 0..color_len {
            colors.push(inv_a * mesh_a.colors[i] + a_val * mesh_b.colors[i]);
        }

        GeneratedMesh {
            positions,
            normals,
            uvs,
            colors,
            indices: mesh_a.indices.clone(),
            vertex_count: mesh_a.vertex_count,
            index_count: mesh_a.index_count,
        }
    } else {
        if a_val < 0.5 {
            mesh_a.clone()
        } else {
            mesh_b.clone()
        }
    }
}
