pub mod animation;
pub mod color;
pub mod constants;
pub mod curve;
pub mod ga;
pub mod light;
pub mod material;
pub mod optics;
pub mod optics_models;
pub mod parser;
pub mod polynomial;
pub mod render;
pub mod sweep;
pub mod visual;

use parser::{ObjectConfig, RawMeshConfig, SceneConfig};
use std::collections::HashMap;
use sweep::GeneratedMesh;

pub fn process_toml_to_mesh(
    toml_str: &str,
    surface_steps: usize,
    path_steps: usize,
) -> Result<GeneratedMesh, String> {
    // 1. Check if input is a 3D World Scene
    if let Ok(scene_config) = SceneConfig::from_toml(toml_str) {
        if !scene_config.objects.is_empty() {
            let empty_obj_lib = HashMap::new();
            let empty_mesh_lib = HashMap::new();
            let empty_profile_lib = HashMap::new();
            let scene_mesh = scene_config.get_resolved_scene_mesh(
                &empty_obj_lib,
                &empty_mesh_lib,
                &empty_profile_lib,
                surface_steps,
                path_steps,
            );
            if scene_mesh.vertex_count > 0 {
                return Ok(scene_mesh);
            }
        }
    }

    // 2. Parse as Object / Mesh
    let config = ObjectConfig::from_toml(toml_str)
        .or_else(|_| {
            RawMeshConfig::from_toml(toml_str).map(|raw| ObjectConfig {
                name: raw.name.clone().unwrap_or_else(|| "Mesh".to_string()),
                description: raw.description.clone(),
                components: None,
                meshes: Some(vec![raw.clone()]),
                material: raw.material,
                color: raw.color,
                appearance: raw.appearance,
                surface: None,
                path: None,
                scale_profile: None,
                caps: None,
            })
        })
        .map_err(|e| e.to_string())?;

    let empty_mesh_lib = HashMap::new();
    let empty_profile_lib = HashMap::new();
    let mesh_configs = config.get_resolved_mesh_configs(&empty_mesh_lib, &empty_profile_lib);

    if mesh_configs.is_empty() {
        return Err("No valid mesh definitions found in object specification".to_string());
    }

    let mut combined_positions = Vec::new();
    let mut combined_normals = Vec::new();
    let mut combined_uvs = Vec::new();
    let mut combined_colors = Vec::new();
    let mut combined_indices = Vec::new();

    for mesh_cfg in mesh_configs {
        let single_mesh = mesh_cfg.generate_mesh(surface_steps, path_steps);

        let vertex_offset = (combined_positions.len() / 3) as u32;

        combined_positions.extend(single_mesh.positions);
        combined_normals.extend(single_mesh.normals);
        combined_uvs.extend(single_mesh.uvs);
        combined_colors.extend(single_mesh.colors);

        for idx in single_mesh.indices {
            combined_indices.push(idx + vertex_offset);
        }
    }

    let vertex_count = combined_positions.len() / 3;
    let index_count = combined_indices.len();

    Ok(GeneratedMesh {
        positions: combined_positions,
        normals: combined_normals,
        uvs: combined_uvs,
        colors: combined_colors,
        indices: combined_indices,
        vertex_count,
        index_count,
    })
}

pub fn process_yaml_to_mesh(
    yaml_str: &str,
    surface_steps: usize,
    path_steps: usize,
) -> Result<GeneratedMesh, String> {
    // Check if input is valid TOML first
    if let Ok(mesh) = process_toml_to_mesh(yaml_str, surface_steps, path_steps) {
        return Ok(mesh);
    }

    // 1. Check if input is a 3D World Scene
    if let Ok(scene_config) = SceneConfig::from_yaml(yaml_str) {
        if !scene_config.objects.is_empty() {
            let empty_obj_lib = HashMap::new();
            let empty_mesh_lib = HashMap::new();
            let empty_profile_lib = HashMap::new();
            let scene_mesh = scene_config.get_resolved_scene_mesh(
                &empty_obj_lib,
                &empty_mesh_lib,
                &empty_profile_lib,
                surface_steps,
                path_steps,
            );
            if scene_mesh.vertex_count > 0 {
                return Ok(scene_mesh);
            }
        }
    }

    // 2. Parse as Object / Mesh
    let config = ObjectConfig::from_yaml(yaml_str).map_err(|e| e.to_string())?;
    let empty_mesh_lib = HashMap::new();
    let empty_profile_lib = HashMap::new();
    let mesh_configs = config.get_resolved_mesh_configs(&empty_mesh_lib, &empty_profile_lib);

    if mesh_configs.is_empty() {
        return Err("No valid mesh definitions found in object specification".to_string());
    }

    let mut combined_positions = Vec::new();
    let mut combined_normals = Vec::new();
    let mut combined_uvs = Vec::new();
    let mut combined_colors = Vec::new();
    let mut combined_indices = Vec::new();

    for mesh_cfg in mesh_configs {
        let single_mesh = mesh_cfg.generate_mesh(surface_steps, path_steps);

        let vertex_offset = (combined_positions.len() / 3) as u32;

        combined_positions.extend(single_mesh.positions);
        combined_normals.extend(single_mesh.normals);
        combined_uvs.extend(single_mesh.uvs);
        combined_colors.extend(single_mesh.colors);

        for idx in single_mesh.indices {
            combined_indices.push(idx + vertex_offset);
        }
    }

    let vertex_count = combined_positions.len() / 3;
    let index_count = combined_indices.len();

    Ok(GeneratedMesh {
        positions: combined_positions,
        normals: combined_normals,
        uvs: combined_uvs,
        colors: combined_colors,
        indices: combined_indices,
        vertex_count,
        index_count,
    })
}
