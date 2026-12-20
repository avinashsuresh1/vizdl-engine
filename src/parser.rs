use crate::color::{AppearanceConfig, ColorValue};
use crate::curve::CurveConfig;
use crate::polynomial::PolynomialConfig;
use crate::sweep::{CapsConfig, GeneratedMesh, MeshConfig, PathConfig};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ProfileRef {
    Name(String),
    Inline(CurveConfig),
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ScaleConfig {
    Uniform(f64),
    PerAxis([f64; 3]),
}

impl ScaleConfig {
    pub fn to_vec3(self) -> [f64; 3] {
        match self {
            ScaleConfig::Uniform(s) => [s, s, s],
            ScaleConfig::PerAxis(v) => v,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectComponent {
    pub mesh: String,
    pub position: Option<[f64; 3]>,
    pub rotation: Option<[f64; 3]>,
    pub scale: Option<ScaleConfig>,
    pub material: Option<String>,
    pub color: Option<ColorValue>,
    pub appearance: Option<AppearanceConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawMeshConfig {
    pub name: Option<String>,
    pub description: Option<String>,
    #[serde(alias = "profile")]
    pub surface: Option<ProfileRef>,
    pub path: Option<PathConfig>,
    pub scale_profile: Option<PolynomialConfig>,
    pub caps: Option<CapsConfig>,
    pub transform_position: Option<[f64; 3]>,
    pub transform_rotation: Option<[f64; 3]>,
    pub transform_scale: Option<ScaleConfig>,
    pub material: Option<String>,
    pub color: Option<ColorValue>,
    pub appearance: Option<AppearanceConfig>,
}

impl RawMeshConfig {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectConfig {
    pub name: String,
    pub description: Option<String>,
    pub components: Option<Vec<ObjectComponent>>,
    pub meshes: Option<Vec<RawMeshConfig>>,
    pub material: Option<String>,
    pub color: Option<ColorValue>,
    pub appearance: Option<AppearanceConfig>,

    // Single mesh fallback fields
    #[serde(alias = "profile")]
    pub surface: Option<ProfileRef>,
    pub path: Option<PathConfig>,
    pub scale_profile: Option<PolynomialConfig>,
    pub caps: Option<CapsConfig>,
}

// 3D Orientation represented by 3 planar rotations: XY, YZ, XZ plane rotations
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanarRotations {
    #[serde(default)]
    pub xy: f64, // Rotation in XY plane (around Z axis, in degrees)
    #[serde(default)]
    pub yz: f64, // Rotation in YZ plane (around X axis, in degrees)
    #[serde(default)]
    pub xz: f64, // Rotation in XZ plane (around Y axis, in degrees)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum OrientationConfig {
    Array([f64; 3]), // [xy_deg, yz_deg, xz_deg]
    Struct(PlanarRotations),
}

impl OrientationConfig {
    pub fn to_degrees(&self) -> (f64, f64, f64) {
        match self {
            OrientationConfig::Array(arr) => (arr[0], arr[1], arr[2]),
            OrientationConfig::Struct(rot) => (rot.xy, rot.yz, rot.xz),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneObjectRef {
    pub object: String,
    pub position: Option<[f64; 3]>,
    pub orientation: Option<OrientationConfig>,
    pub scale: Option<ScaleConfig>,
    pub color: Option<ColorValue>,
    pub appearance: Option<AppearanceConfig>,
    pub animation: Option<String>,
    pub start_time: Option<f64>,
    pub end_time: Option<f64>,
    pub loop_anim: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SceneCameraRef {
    pub position: Option<[f64; 3]>,
    pub target: Option<[f64; 3]>,
    pub fov: Option<f64>,
    pub animation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum SceneLightRef {
    Name(String),
    Config(crate::light::LightConfig),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneConfig {
    pub name: String,
    pub description: Option<String>,
    pub duration: Option<f64>,
    pub fps: Option<f64>,
    pub loop_scene: Option<bool>,
    pub camera: Option<SceneCameraRef>,
    pub objects: Vec<SceneObjectRef>,
    pub lights: Option<Vec<SceneLightRef>>,
}

impl SceneConfig {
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

    pub fn get_resolved_lights(
        &self,
        light_lib: &HashMap<String, crate::light::LightConfig>,
    ) -> Vec<crate::light::LightConfig> {
        let mut resolved = Vec::new();
        if let Some(ref lights) = self.lights {
            for l_ref in lights {
                match l_ref {
                    SceneLightRef::Name(name) => {
                        if let Some(l) = light_lib.get(name) {
                            resolved.push(l.clone());
                        } else if let Some(l) = crate::light::LightConfig::get_builtin_light(name) {
                            resolved.push(l);
                        }
                    }
                    SceneLightRef::Config(cfg) => {
                        resolved.push(cfg.clone());
                    }
                }
            }
        }
        resolved
    }

    /// Extracts dynamic illumination light sources from scene objects whose material or appearance is in an excited state (excitation > 0).
    /// Matter with excitation naturally radiates photons into the surrounding world.
    pub fn extract_lights_from_excited_objects(
        &self,
        object_lib: &HashMap<String, ObjectConfig>,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
        material_lib: &HashMap<String, crate::material::MaterialConfig>,
    ) -> Vec<crate::light::LightConfig> {
        let empty_anim_lib = HashMap::new();
        self.extract_animated_lights_from_excited_objects(
            0.0,
            object_lib,
            mesh_lib,
            profile_lib,
            material_lib,
            &empty_anim_lib,
        )
    }

    /// Extracts dynamic illumination light sources from animated scene objects at global_time.
    pub fn extract_animated_lights_from_excited_objects(
        &self,
        global_time: f64,
        object_lib: &HashMap<String, ObjectConfig>,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
        material_lib: &HashMap<String, crate::material::MaterialConfig>,
        animation_lib: &HashMap<String, crate::animation::AnimationConfig>,
    ) -> Vec<crate::light::LightConfig> {
        let mut lights = Vec::new();

        for scene_obj in &self.objects {
            let obj_config = if let Some(o) = object_lib.get(&scene_obj.object) {
                Some(o.clone())
            } else if scene_obj.object == "rocket" {
                Some(ObjectConfig {
                    name: "Rocket".to_string(),
                    description: Some("Modular rocket object".to_string()),
                    components: Some(vec![
                        ObjectComponent {
                            mesh: "engine_nozzle".to_string(),
                            position: Some([0.0, 0.0, 0.0]),
                            rotation: None,
                            scale: None,
                            material: Some("dark_slate".to_string()),
                            color: Some(ColorValue::String("#334155".to_string())),
                            appearance: None,
                        },
                        ObjectComponent {
                            mesh: "body_tube".to_string(),
                            position: Some([0.0, 0.0, 5.0]),
                            rotation: None,
                            scale: None,
                            material: Some("matte_white".to_string()),
                            color: Some(ColorValue::String("#f8fafc".to_string())),
                            appearance: None,
                        },
                        ObjectComponent {
                            mesh: "nose_cone".to_string(),
                            position: Some([0.0, 0.0, 15.0]),
                            rotation: None,
                            scale: None,
                            material: Some("glossy_red".to_string()),
                            color: Some(ColorValue::String("#dc2626".to_string())),
                            appearance: None,
                        },
                    ]),
                    meshes: None,
                    material: None,
                    color: None,
                    appearance: None,
                    surface: None,
                    path: None,
                    scale_profile: None,
                    caps: None,
                })
            } else {
                None
            };

            if let Some(obj) = obj_config {
                let (base_xy, base_yz, base_xz) = scene_obj
                    .orientation
                    .as_ref()
                    .map(|o| o.to_degrees())
                    .unwrap_or((0.0, 0.0, 0.0));
                let base_pos = scene_obj.position.unwrap_or([0.0, 0.0, 0.0]);
                let base_motor = crate::ga::Motor3D::from_planar_transform(base_pos, base_xy, base_yz, base_xz);

                let mut active_motor = base_motor;
                let mut anim_excitation: Option<f64> = None;

                if let Some(ref anim_name) = scene_obj.animation {
                    if let Some(anim) = animation_lib.get(anim_name) {
                        let is_loop = scene_obj.loop_anim.or(anim.loop_anim).unwrap_or(false);
                        let (local_t, u) = crate::animation::evaluate_local_time(
                            global_time,
                            scene_obj.start_time,
                            scene_obj.end_time,
                            anim.duration,
                            is_loop,
                        );

                        if let Some(ref motion_cfg) = anim.motion {
                            let u_motion = crate::animation::evaluate_timing_curve(
                                u,
                                motion_cfg.timing.as_deref(),
                                profile_lib,
                            );
                            let anim_motor = crate::animation::evaluate_motion_motor(
                                motion_cfg,
                                local_t,
                                u_motion,
                                profile_lib,
                            );
                            let comb_rotor = base_motor.rotor.compose(&anim_motor.rotor);
                            let rotated_anim_trans = base_motor.rotor.rotate_vector(anim_motor.translation);
                            let comb_trans = [
                                base_motor.translation[0] + rotated_anim_trans[0],
                                base_motor.translation[1] + rotated_anim_trans[1],
                                base_motor.translation[2] + rotated_anim_trans[2],
                            ];
                            active_motor = crate::ga::Motor3D::new(comb_rotor, comb_trans);
                        }

                        if let Some(ref exc_cfg) = anim.excitation {
                            let u_exc = crate::animation::evaluate_timing_curve(
                                u,
                                exc_cfg.timing.as_deref(),
                                profile_lib,
                            );
                            anim_excitation = Some(crate::animation::evaluate_excitation(u_exc, exc_cfg));
                        }
                    }
                }

                let mesh_configs = obj.get_resolved_mesh_configs_with_materials(mesh_lib, profile_lib, material_lib);
                for mesh_cfg in mesh_configs {
                    let exc = anim_excitation
                        .or_else(|| scene_obj.appearance.as_ref().map(|a| a.get_excitation()))
                        .or_else(|| mesh_cfg.appearance.as_ref().map(|a| a.get_excitation()))
                        .unwrap_or(0.0)
                        .clamp(0.0, 1.0);

                    if exc > 1e-4 {
                        let color_rgb = mesh_cfg.get_effective_color();
                        let mesh_pos = mesh_cfg.transform_position.unwrap_or([0.0, 0.0, 0.0]);
                        let world_emitter_pos = active_motor.transform_point(mesh_pos);
                        let hex_str = format!(
                            "#{:02x}{:02x}{:02x}",
                            (color_rgb[0] * 255.0).round() as u8,
                            (color_rgb[1] * 255.0).round() as u8,
                            (color_rgb[2] * 255.0).round() as u8
                        );
                        lights.push(crate::light::LightConfig {
                            name: Some(format!("{}_glow_emitter", scene_obj.object)),
                            description: Some("Dynamic illumination emitted by excited matter".to_string()),
                            light_type: Some(crate::light::LightType::Point),
                            color: Some(ColorValue::String(hex_str)),
                            intensity: Some(exc * 30.0),
                            position: Some(world_emitter_pos),
                            target: None,
                            angle: None,
                            penumbra: None,
                            distance: Some(120.0),
                            decay: Some(2.0),
                            cast_shadow: Some(true),
                            ground_color: None,
                            lights: None,
                        });
                    }
                }
            }
        }

        lights
    }

    pub fn get_resolved_scene_mesh(
        &self,
        object_lib: &HashMap<String, ObjectConfig>,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
        surface_steps: usize,
        path_steps: usize,
    ) -> GeneratedMesh {
        let empty_mat_lib = HashMap::new();
        self.get_resolved_scene_mesh_with_materials(
            object_lib,
            mesh_lib,
            profile_lib,
            &empty_mat_lib,
            surface_steps,
            path_steps,
        )
    }

    pub fn get_resolved_scene_mesh_with_materials(
        &self,
        object_lib: &HashMap<String, ObjectConfig>,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
        material_lib: &HashMap<String, crate::material::MaterialConfig>,
        surface_steps: usize,
        path_steps: usize,
    ) -> GeneratedMesh {
        let mut combined_positions = Vec::new();
        let mut combined_normals = Vec::new();
        let mut combined_uvs = Vec::new();
        let mut combined_colors = Vec::new();
        let mut combined_indices = Vec::new();

        for scene_obj in &self.objects {
            let obj_config = if let Some(o) = object_lib.get(&scene_obj.object) {
                Some(o.clone())
            } else if scene_obj.object == "rocket" {
                Some(ObjectConfig {
                    name: "Rocket".to_string(),
                    description: Some("Modular rocket object".to_string()),
                    components: Some(vec![
                        ObjectComponent {
                            mesh: "engine_nozzle".to_string(),
                            position: Some([0.0, 0.0, 0.0]),
                            rotation: None,
                            scale: None,
                            material: Some("dark_slate".to_string()),
                            color: Some(ColorValue::String("#334155".to_string())),
                            appearance: None,
                        },
                        ObjectComponent {
                            mesh: "body_tube".to_string(),
                            position: Some([0.0, 0.0, 5.0]),
                            rotation: None,
                            scale: None,
                            material: Some("matte_white".to_string()),
                            color: Some(ColorValue::String("#f8fafc".to_string())),
                            appearance: None,
                        },
                        ObjectComponent {
                            mesh: "nose_cone".to_string(),
                            position: Some([0.0, 0.0, 15.0]),
                            rotation: None,
                            scale: None,
                            material: Some("glossy_red".to_string()),
                            color: Some(ColorValue::String("#dc2626".to_string())),
                            appearance: None,
                        },
                    ]),
                    meshes: None,
                    material: None,
                    color: None,
                    appearance: None,
                    surface: None,
                    path: None,
                    scale_profile: None,
                    caps: None,
                })
            } else {
                None
            };

            if let Some(obj) = obj_config {
                let mesh_configs = obj.get_resolved_mesh_configs_with_materials(mesh_lib, profile_lib, material_lib);
                let (xy_deg, yz_deg, xz_deg) = scene_obj
                    .orientation
                    .as_ref()
                    .map(|o| o.to_degrees())
                    .unwrap_or((0.0, 0.0, 0.0));

                let pos = scene_obj.position.unwrap_or([0.0, 0.0, 0.0]);
                let motor = crate::ga::Motor3D::from_planar_transform(pos, xy_deg, yz_deg, xz_deg);

                let scene_color = scene_obj.color.clone()
                    .or_else(|| scene_obj.appearance.as_ref().and_then(|a| a.color.clone()));

                for mut mesh_cfg in mesh_configs {
                    if let Some(ref sc) = scene_color {
                        mesh_cfg.color = Some(sc.clone());
                    }

                    let mut single_mesh = mesh_cfg.generate_mesh(surface_steps, path_steps);
                    if let Some(sc) = scene_obj.scale {
                        crate::sweep::apply_mesh_transform(&mut single_mesh, None, None, Some(sc.to_vec3()));
                    }

                    let vertex_offset = (combined_positions.len() / 3) as u32;

                    for i in 0..single_mesh.vertex_count {
                        let rx = single_mesh.positions[i * 3];
                        let ry = single_mesh.positions[i * 3 + 1];
                        let rz = single_mesh.positions[i * 3 + 2];
                        let transformed_pos = motor.transform_point_f32([rx, ry, rz]);

                        combined_positions.extend_from_slice(&transformed_pos);

                        let rnx = single_mesh.normals[i * 3];
                        let rny = single_mesh.normals[i * 3 + 1];
                        let rnz = single_mesh.normals[i * 3 + 2];
                        let transformed_normal = motor.transform_normal_f32([rnx, rny, rnz]);

                        combined_normals.extend_from_slice(&transformed_normal);

                        combined_uvs.push(single_mesh.uvs[i * 2]);
                        combined_uvs.push(single_mesh.uvs[i * 2 + 1]);

                        combined_colors.push(single_mesh.colors[i * 3]);
                        combined_colors.push(single_mesh.colors[i * 3 + 1]);
                        combined_colors.push(single_mesh.colors[i * 3 + 2]);
                    }

                    for idx in single_mesh.indices {
                        combined_indices.push(idx + vertex_offset);
                    }
                }
            }
        }

        let vertex_count = combined_positions.len() / 3;
        let index_count = combined_indices.len();

        GeneratedMesh {
            positions: combined_positions,
            normals: combined_normals,
            uvs: combined_uvs,
            colors: combined_colors,
            indices: combined_indices,
            vertex_count,
            index_count,
        }
    }

    pub fn get_resolved_animated_scene_mesh(
        &self,
        global_time: f64,
        object_lib: &HashMap<String, ObjectConfig>,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
        material_lib: &HashMap<String, crate::material::MaterialConfig>,
        animation_lib: &HashMap<String, crate::animation::AnimationConfig>,
        surface_steps: usize,
        path_steps: usize,
    ) -> GeneratedMesh {
        let mut combined_positions = Vec::new();
        let mut combined_normals = Vec::new();
        let mut combined_uvs = Vec::new();
        let mut combined_colors = Vec::new();
        let mut combined_indices = Vec::new();

        for scene_obj in &self.objects {
            let obj_config = if let Some(o) = object_lib.get(&scene_obj.object) {
                Some(o.clone())
            } else if scene_obj.object == "rocket" {
                Some(ObjectConfig {
                    name: "Rocket".to_string(),
                    description: Some("Modular rocket object".to_string()),
                    components: Some(vec![
                        ObjectComponent {
                            mesh: "engine_nozzle".to_string(),
                            position: Some([0.0, 0.0, 0.0]),
                            rotation: None,
                            scale: None,
                            material: Some("dark_slate".to_string()),
                            color: Some(ColorValue::String("#334155".to_string())),
                            appearance: None,
                        },
                        ObjectComponent {
                            mesh: "body_tube".to_string(),
                            position: Some([0.0, 0.0, 5.0]),
                            rotation: None,
                            scale: None,
                            material: Some("matte_white".to_string()),
                            color: Some(ColorValue::String("#f8fafc".to_string())),
                            appearance: None,
                        },
                        ObjectComponent {
                            mesh: "nose_cone".to_string(),
                            position: Some([0.0, 0.0, 15.0]),
                            rotation: None,
                            scale: None,
                            material: Some("glossy_red".to_string()),
                            color: Some(ColorValue::String("#dc2626".to_string())),
                            appearance: None,
                        },
                    ]),
                    meshes: None,
                    material: None,
                    color: None,
                    appearance: None,
                    surface: None,
                    path: None,
                    scale_profile: None,
                    caps: None,
                })
            } else {
                None
            };

            if let Some(obj) = obj_config {
                let (base_xy, base_yz, base_xz) = scene_obj
                    .orientation
                    .as_ref()
                    .map(|o| o.to_degrees())
                    .unwrap_or((0.0, 0.0, 0.0));
                let base_pos = scene_obj.position.unwrap_or([0.0, 0.0, 0.0]);
                let base_motor = crate::ga::Motor3D::from_planar_transform(base_pos, base_xy, base_yz, base_xz);

                let mut active_motor = base_motor;
                let mut morph_alpha: Option<f64> = None;
                let mut target_obj_config: Option<ObjectConfig> = None;
                let mut anim_excitation: Option<f64> = None;

                if let Some(ref anim_name) = scene_obj.animation {
                    if let Some(anim) = animation_lib.get(anim_name) {
                        let is_loop = scene_obj.loop_anim.or(anim.loop_anim).unwrap_or(false);
                        let (local_t, u) = crate::animation::evaluate_local_time(
                            global_time,
                            scene_obj.start_time,
                            scene_obj.end_time,
                            anim.duration,
                            is_loop,
                        );

                        if let Some(ref motion_cfg) = anim.motion {
                            let u_motion = crate::animation::evaluate_timing_curve(
                                u,
                                motion_cfg.timing.as_deref(),
                                profile_lib,
                            );
                            let anim_motor = crate::animation::evaluate_motion_motor(
                                motion_cfg,
                                local_t,
                                u_motion,
                                profile_lib,
                            );
                            let comb_rotor = base_motor.rotor.compose(&anim_motor.rotor);
                            let rotated_anim_trans = base_motor.rotor.rotate_vector(anim_motor.translation);
                            let comb_trans = [
                                base_motor.translation[0] + rotated_anim_trans[0],
                                base_motor.translation[1] + rotated_anim_trans[1],
                                base_motor.translation[2] + rotated_anim_trans[2],
                            ];
                            active_motor = crate::ga::Motor3D::new(comb_rotor, comb_trans);
                        }

                        if let Some(ref morph_cfg) = anim.morph {
                            let u_morph = crate::animation::evaluate_timing_curve(
                                u,
                                morph_cfg.timing.as_deref(),
                                profile_lib,
                            );
                            morph_alpha = Some(u_morph);
                            target_obj_config = object_lib.get(&morph_cfg.target_object).cloned();
                        }

                        if let Some(ref exc_cfg) = anim.excitation {
                            let u_exc = crate::animation::evaluate_timing_curve(
                                u,
                                exc_cfg.timing.as_deref(),
                                profile_lib,
                            );
                            anim_excitation = Some(crate::animation::evaluate_excitation(u_exc, exc_cfg));
                        }
                    }
                }

                let mesh_configs = obj.get_resolved_mesh_configs_with_materials(mesh_lib, profile_lib, material_lib);
                let scene_color = scene_obj.color.clone()
                    .or_else(|| scene_obj.appearance.as_ref().and_then(|a| a.color.clone()));

                let mut primary_mesh_parts = Vec::new();
                for mut mesh_cfg in mesh_configs {
                    if let Some(ref sc) = scene_color {
                        mesh_cfg.color = Some(sc.clone());
                    }
                    if let Some(exc) = anim_excitation {
                        if let Some(ref mut app) = mesh_cfg.appearance {
                            app.excitation = Some(exc);
                        }
                    }
                    primary_mesh_parts.push(mesh_cfg.generate_mesh(surface_steps, path_steps));
                }

                let final_meshes = if let (Some(alpha), Some(target_obj)) = (morph_alpha, target_obj_config) {
                    let target_configs = target_obj.get_resolved_mesh_configs_with_materials(mesh_lib, profile_lib, material_lib);
                    let mut morphed = Vec::new();
                    for (i, p_mesh) in primary_mesh_parts.into_iter().enumerate() {
                        if i < target_configs.len() {
                            let t_mesh = target_configs[i].generate_mesh(surface_steps, path_steps);
                            morphed.push(crate::animation::interpolate_meshes(&p_mesh, &t_mesh, alpha));
                        } else {
                            morphed.push(p_mesh);
                        }
                    }
                    morphed
                } else {
                    primary_mesh_parts
                };

                for mut single_mesh in final_meshes {
                    if let Some(sc) = scene_obj.scale {
                        crate::sweep::apply_mesh_transform(&mut single_mesh, None, None, Some(sc.to_vec3()));
                    }
                    let vertex_offset = (combined_positions.len() / 3) as u32;

                    for i in 0..single_mesh.vertex_count {
                        let rx = single_mesh.positions[i * 3];
                        let ry = single_mesh.positions[i * 3 + 1];
                        let rz = single_mesh.positions[i * 3 + 2];
                        let transformed_pos = active_motor.transform_point_f32([rx, ry, rz]);

                        combined_positions.extend_from_slice(&transformed_pos);

                        let rnx = single_mesh.normals[i * 3];
                        let rny = single_mesh.normals[i * 3 + 1];
                        let rnz = single_mesh.normals[i * 3 + 2];
                        let transformed_normal = active_motor.transform_normal_f32([rnx, rny, rnz]);

                        combined_normals.extend_from_slice(&transformed_normal);

                        combined_uvs.push(single_mesh.uvs[i * 2]);
                        combined_uvs.push(single_mesh.uvs[i * 2 + 1]);

                        combined_colors.push(single_mesh.colors[i * 3]);
                        combined_colors.push(single_mesh.colors[i * 3 + 1]);
                        combined_colors.push(single_mesh.colors[i * 3 + 2]);
                    }

                    for idx in single_mesh.indices {
                        combined_indices.push(idx + vertex_offset);
                    }
                }
            }
        }

        let vertex_count = combined_positions.len() / 3;
        let index_count = combined_indices.len();

        GeneratedMesh {
            positions: combined_positions,
            normals: combined_normals,
            uvs: combined_uvs,
            colors: combined_colors,
            indices: combined_indices,
            vertex_count,
            index_count,
        }
    }
}

impl ObjectConfig {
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

    pub fn resolve_profile(
        profile_ref: &Option<ProfileRef>,
        profile_lib: &HashMap<String, CurveConfig>,
    ) -> CurveConfig {
        match profile_ref {
            Some(ProfileRef::Inline(ref curve)) => curve.clone(),
            Some(ProfileRef::Name(ref name)) => {
                if let Some(found) = profile_lib.get(name) {
                    found.clone()
                } else {
                    Self::get_builtin_profile(name)
                }
            }
            None => CurveConfig {
                name: "default_profile".to_string(),
                description: None,
                start_point: Some([0.0, 0.0, 0.0]),
                end_point: None,
                curvature: Some(PolynomialConfig::Scalar(1.0)),
                curves: None,
            },
        }
    }

    pub fn get_builtin_profile(name: &str) -> CurveConfig {
        match name {
            "circle" => CurveConfig {
                name: "circle".to_string(),
                description: Some("2D circle profile".to_string()),
                start_point: Some([0.0, 0.0, 0.0]),
                end_point: None,
                curvature: Some(PolynomialConfig::Scalar(1.0)),
                curves: None,
            },
            "semi_circle" => CurveConfig {
                name: "semi_circle".to_string(),
                description: Some("1D semi-circle curve profile".to_string()),
                start_point: Some([0.0, -1.0, 0.0]),
                end_point: Some([0.0, 1.0, 0.0]),
                curvature: Some(PolynomialConfig::Scalar(1.0)),
                curves: None,
            },
            "d_shape" => CurveConfig {
                name: "d_shape".to_string(),
                description: Some("2D D-shaped profile".to_string()),
                start_point: None,
                end_point: None,
                curvature: None,
                curves: Some(vec![
                    crate::curve::CurveSegment {
                        name: Some("straight_edge".to_string()),
                        start_point: [0.0, -1.0, 0.0],
                        end_point: Some([0.0, 1.0, 0.0]),
                        curvature: PolynomialConfig::Scalar(1.0),
                    },
                    crate::curve::CurveSegment {
                        name: Some("curved_edge".to_string()),
                        start_point: [0.0, 1.0, 0.0],
                        end_point: Some([0.0, -1.0, 0.0]),
                        curvature: PolynomialConfig::Scalar(0.0),
                    },
                ]),
            },
            _ => CurveConfig {
                name: "unknown_profile".to_string(),
                description: None,
                start_point: Some([0.0, 0.0, 0.0]),
                end_point: None,
                curvature: Some(PolynomialConfig::Scalar(1.0)),
                curves: None,
            },
        }
    }

    pub fn get_builtin_mesh(name: &str) -> Option<RawMeshConfig> {
        match name {
            "engine_nozzle" => Some(RawMeshConfig {
                name: Some("engine_nozzle".to_string()),
                description: Some("De Laval engine nozzle".to_string()),
                surface: Some(ProfileRef::Name("circle".to_string())),
                path: Some(PathConfig {
                    mode: crate::sweep::PathMode::Sweep,
                    curve: None,
                    start_point: Some([0.0, 0.0, 0.0]),
                    end_point: Some([0.0, 0.0, 5.0]),
                    curvature: Some(PolynomialConfig::Scalar(0.0)),
                    scale_profile: Some(PolynomialConfig::Terms(vec![
                        crate::polynomial::PolyTerm { power: 0, coeff: 1.5 },
                        crate::polynomial::PolyTerm { power: 1, coeff: -0.35 },
                        crate::polynomial::PolyTerm { power: 2, coeff: 0.06 },
                    ])),
                    axis: None,
                    tilt_angle: None,
                    offset: None,
                    trace_angle: None,
                }),
                scale_profile: None,
                caps: Some(CapsConfig { start: true, end: false }),
                transform_position: None,
                transform_rotation: None,
                transform_scale: None,
                material: Some("dark_slate".to_string()),
                color: None,
                appearance: None,
            }),
            "body_tube" => Some(RawMeshConfig {
                name: Some("body_tube".to_string()),
                description: Some("Cylindrical rocket body tube".to_string()),
                surface: Some(ProfileRef::Name("circle".to_string())),
                path: Some(PathConfig {
                    mode: crate::sweep::PathMode::Sweep,
                    curve: None,
                    start_point: Some([0.0, 0.0, 0.0]),
                    end_point: Some([0.0, 0.0, 10.0]),
                    curvature: Some(PolynomialConfig::Scalar(0.0)),
                    scale_profile: Some(PolynomialConfig::Scalar(1.5)),
                    axis: None,
                    tilt_angle: None,
                    offset: None,
                    trace_angle: None,
                }),
                scale_profile: None,
                caps: Some(CapsConfig { start: false, end: false }),
                transform_position: None,
                transform_rotation: None,
                transform_scale: None,
                material: Some("matte_white".to_string()),
                color: None,
                appearance: None,
            }),
            "nose_cone" => Some(RawMeshConfig {
                name: Some("nose_cone".to_string()),
                description: Some("Aerodynamic nose cone".to_string()),
                surface: Some(ProfileRef::Name("circle".to_string())),
                path: Some(PathConfig {
                    mode: crate::sweep::PathMode::Sweep,
                    curve: None,
                    start_point: Some([0.0, 0.0, 0.0]),
                    end_point: Some([0.0, 0.0, 5.0]),
                    curvature: Some(PolynomialConfig::Scalar(0.0)),
                    scale_profile: Some(PolynomialConfig::Terms(vec![
                        crate::polynomial::PolyTerm { power: 0, coeff: 1.5 },
                        crate::polynomial::PolyTerm { power: 1, coeff: -0.3 },
                    ])),
                    axis: None,
                    tilt_angle: None,
                    offset: None,
                    trace_angle: None,
                }),
                scale_profile: None,
                caps: Some(CapsConfig { start: true, end: false }),
                transform_position: None,
                transform_rotation: None,
                transform_scale: None,
                material: Some("glossy_red".to_string()),
                color: None,
                appearance: None,
            }),
            _ => None,
        }
    }

    pub fn get_resolved_mesh_configs(
        &self,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
    ) -> Vec<MeshConfig> {
        let empty_mat_lib = HashMap::new();
        self.get_resolved_mesh_configs_with_materials(mesh_lib, profile_lib, &empty_mat_lib)
    }

    pub fn get_resolved_mesh_configs_with_materials(
        &self,
        mesh_lib: &HashMap<String, RawMeshConfig>,
        profile_lib: &HashMap<String, CurveConfig>,
        material_lib: &HashMap<String, crate::material::MaterialConfig>,
    ) -> Vec<MeshConfig> {
        let mut resolved = Vec::new();

        let obj_mat = self.material.as_deref().and_then(|name| {
            material_lib
                .get(name)
                .cloned()
                .or_else(|| crate::material::MaterialConfig::get_builtin_material(name))
        });

        if let Some(ref comps) = self.components {
            for comp in comps {
                let raw_mesh = if let Some(m) = mesh_lib.get(&comp.mesh) {
                    Some(m.clone())
                } else {
                    Self::get_builtin_mesh(&comp.mesh)
                };

                if let Some(m) = raw_mesh {
                    let surface = Self::resolve_profile(&m.surface, profile_lib);
                    if let Some(path) = m.path {
                        let comp_mat = comp.material.as_deref().and_then(|name| {
                            material_lib
                                .get(name)
                                .cloned()
                                .or_else(|| crate::material::MaterialConfig::get_builtin_material(name))
                        });

                        let mesh_mat = m.material.as_deref().and_then(|name| {
                            material_lib
                                .get(name)
                                .cloned()
                                .or_else(|| crate::material::MaterialConfig::get_builtin_material(name))
                        });

                        let effective_material = comp
                            .material
                            .clone()
                            .or_else(|| m.material.clone())
                            .or_else(|| self.material.clone());

                        let effective_appearance = comp
                            .appearance
                            .clone()
                            .or_else(|| {
                                if comp.material.is_some() {
                                    comp_mat.as_ref().map(|mat| mat.to_appearance())
                                } else {
                                    None
                                }
                            })
                            .or_else(|| m.appearance.clone())
                            .or_else(|| mesh_mat.as_ref().map(|mat| mat.to_appearance()))
                            .or_else(|| self.appearance.clone())
                            .or_else(|| obj_mat.as_ref().map(|mat| mat.to_appearance()));

                        let effective_color = comp
                            .color
                            .clone()
                            .or_else(|| comp.appearance.as_ref().and_then(|a| a.color.clone()))
                            .or_else(|| {
                                if comp.material.is_some() {
                                    comp_mat.as_ref().map(|mat| {
                                        if let Some(ref c) = mat.color {
                                            c.clone()
                                        } else {
                                            crate::color::ColorValue::RgbArray(mat.get_effective_color())
                                        }
                                    })
                                } else {
                                    None
                                }
                            })
                            .or_else(|| m.color.clone())
                            .or_else(|| m.appearance.as_ref().and_then(|a| a.color.clone()))
                            .or_else(|| mesh_mat.as_ref().map(|mat| {
                                if let Some(ref c) = mat.color {
                                    c.clone()
                                } else {
                                    crate::color::ColorValue::RgbArray(mat.get_effective_color())
                                }
                            }))
                            .or_else(|| self.color.clone())
                            .or_else(|| self.appearance.as_ref().and_then(|a| a.color.clone()))
                            .or_else(|| obj_mat.as_ref().map(|mat| {
                                if let Some(ref c) = mat.color {
                                    c.clone()
                                } else {
                                    crate::color::ColorValue::RgbArray(mat.get_effective_color())
                                }
                            }));

                        resolved.push(MeshConfig {
                            name: m.name.clone().unwrap_or_else(|| comp.mesh.clone()),
                            surface,
                            path,
                            scale_profile: m.scale_profile,
                            caps: m.caps,
                            transform_position: comp.position.or(m.transform_position),
                            transform_rotation: comp.rotation.or(m.transform_rotation),
                            transform_scale: comp.scale.or(m.transform_scale).map(|s| s.to_vec3()),
                            material: effective_material,
                            color: effective_color,
                            appearance: effective_appearance,
                        });
                    }
                }
            }
        } else if let Some(ref list) = self.meshes {
            for m in list {
                let surface = Self::resolve_profile(&m.surface, profile_lib);
                if let Some(path) = m.path.clone() {
                    let mesh_mat = m.material.as_deref().and_then(|name| {
                        material_lib
                            .get(name)
                            .cloned()
                            .or_else(|| crate::material::MaterialConfig::get_builtin_material(name))
                    });

                    let effective_color = m
                        .color
                        .clone()
                        .or_else(|| m.appearance.as_ref().and_then(|a| a.color.clone()))
                        .or_else(|| mesh_mat.as_ref().map(|mat| {
                            if let Some(ref c) = mat.color {
                                c.clone()
                            } else {
                                ColorValue::RgbArray(mat.get_effective_color())
                            }
                        }))
                        .or_else(|| self.color.clone())
                        .or_else(|| self.appearance.as_ref().and_then(|a| a.color.clone()))
                        .or_else(|| obj_mat.as_ref().map(|mat| {
                            if let Some(ref c) = mat.color {
                                c.clone()
                            } else {
                                ColorValue::RgbArray(mat.get_effective_color())
                            }
                        }));

                    let effective_appearance = m
                        .appearance
                        .clone()
                        .or_else(|| mesh_mat.as_ref().map(|mat| mat.to_appearance()))
                        .or_else(|| obj_mat.as_ref().map(|mat| mat.to_appearance()));

                    let effective_material = m.material.clone().or_else(|| self.material.clone());

                    resolved.push(MeshConfig {
                        name: m.name.clone().unwrap_or_else(|| "mesh".to_string()),
                        surface,
                        path,
                        scale_profile: m.scale_profile.clone(),
                        caps: m.caps.clone(),
                        transform_position: m.transform_position,
                        transform_rotation: m.transform_rotation,
                        transform_scale: m.transform_scale.map(|s| s.to_vec3()),
                        material: effective_material,
                        color: effective_color,
                        appearance: effective_appearance,
                    });
                }
            }
        } else if self.surface.is_some() && self.path.is_some() {
            let surface = Self::resolve_profile(&self.surface, profile_lib);
            let effective_color = self
                .color
                .clone()
                .or_else(|| self.appearance.as_ref().and_then(|a| a.color.clone()))
                .or_else(|| obj_mat.as_ref().map(|mat| {
                    if let Some(ref c) = mat.color {
                        c.clone()
                    } else {
                        ColorValue::RgbArray(mat.get_effective_color())
                    }
                }));

            let effective_appearance = self
                .appearance
                .clone()
                .or_else(|| obj_mat.as_ref().map(|mat| mat.to_appearance()));

            resolved.push(MeshConfig {
                name: self.name.clone(),
                surface,
                path: self.path.clone().unwrap(),
                scale_profile: self.scale_profile.clone(),
                caps: self.caps.clone(),
                transform_position: None,
                transform_rotation: None,
                transform_scale: None,
                material: self.material.clone(),
                color: effective_color,
                appearance: effective_appearance,
            });
        }

        resolved
    }
}
