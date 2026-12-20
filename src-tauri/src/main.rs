// Prevents additional console window on Windows in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use vml_core::sweep::GeneratedMesh;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub category: String, // "profiles" | "meshes" | "objects" | "scenes" | "other"
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceTree {
    pub root_path: String,
    pub files: Vec<FileNode>,
}

/// Native Tauri IPC Command to generate 3D sweep mesh from TOML using Rust core engine
#[tauri::command]
fn generate_mesh_from_toml(toml_str: String) -> Result<GeneratedMesh, String> {
    vml_core::process_toml_to_mesh(&toml_str, 36, 40)
}

/// Native Tauri IPC Command to generate 3D sweep mesh using Rust core engine (supports TOML or YAML)
#[tauri::command]
fn generate_mesh_from_yaml(yaml_str: String) -> Result<GeneratedMesh, String> {
    vml_core::process_toml_to_mesh(&yaml_str, 36, 40)
        .or_else(|_| vml_core::process_yaml_to_mesh(&yaml_str, 36, 40))
}

/// Opens native OS file explorer folder picker dialog box
#[tauri::command]
async fn open_workspace_dialog() -> Result<Option<String>, String> {
    let folder = rfd::AsyncFileDialog::new()
        .set_title("Select VizDL Workspace Directory")
        .pick_folder()
        .await;

    match folder {
        Some(handle) => Ok(Some(handle.path().to_string_lossy().to_string())),
        None => Ok(None),
    }
}

/// Resolves the effective workspace root directory
fn resolve_root(dir_path: &str) -> PathBuf {
    let path = PathBuf::from(dir_path);
    if dir_path != "." && !dir_path.is_empty() && path.exists() {
        return path;
    }

    // Try current directory
    if path.join("profiles").exists() || path.join("objects").exists() || path.join("materials").exists() || path.join("meshes").exists() || path.join("animations").exists() || path.join("scenes").exists() {
        return path;
    }

    // Check executable directory and ancestor directories (for release binary running from target/release)
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let mut curr = exe_dir.to_path_buf();
            for _ in 0..5 {
                if curr.join("profiles").exists() || curr.join("objects").exists() || curr.join("materials").exists() || curr.join("meshes").exists() || curr.join("animations").exists() || curr.join("scenes").exists() {
                    return curr;
                }
                if let Some(parent) = curr.parent() {
                    curr = parent.to_path_buf();
                } else {
                    break;
                }
            }
        }
    }

    PathBuf::from(".")
}

/// Lists all YAML files in profiles/, materials/, meshes/, objects/, scenes/, lights/, and animations/ folders
#[tauri::command]
fn list_workspace_files(dir_path: String) -> Result<WorkspaceTree, String> {
    let root = resolve_root(&dir_path);
    let mut files = Vec::new();
    let categories = vec!["profiles", "materials", "meshes", "objects", "scenes", "animations"];

    for category in categories {
        let cat_dir = root.join(category);
        if cat_dir.is_dir() {
            if let Ok(entries) = fs::read_dir(&cat_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_file() && path.extension().map_or(false, |ext| ext == "toml" || ext == "yaml" || ext == "yml") {
                        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                            files.push(FileNode {
                                name: name.to_string(),
                                path: path.to_string_lossy().to_string(),
                                category: category.to_string(),
                                is_dir: false,
                            });
                        }
                    }
                }
            }
        }
    }

    Ok(WorkspaceTree {
        root_path: root.to_string_lossy().to_string(),
        files,
    })
}

/// Resolves relative file paths against the resolved workspace root
fn resolve_file_path(file_path: &str) -> PathBuf {
    let p = Path::new(file_path);
    if p.is_absolute() && p.exists() {
        return p.to_path_buf();
    }
    let root = resolve_root(".");
    let full = root.join(file_path);
    if full.exists() {
        return full;
    }
    if p.is_absolute() {
        return p.to_path_buf();
    }
    full
}

/// Reads file text from disk
#[tauri::command]
fn read_file_text(file_path: String) -> Result<String, String> {
    let path = resolve_file_path(&file_path);
    fs::read_to_string(&path).map_err(|e| format!("Failed to read file '{}': {}", path.display(), e))
}

/// Saves file text content to disk
#[tauri::command]
fn save_file_text(file_path: String, content: String) -> Result<(), String> {
    let path = resolve_file_path(&file_path);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&path, content).map_err(|e| format!("Failed to save file '{}': {}", path.display(), e))
}

/// Creates a new workspace YAML file on disk
#[tauri::command]
fn create_workspace_file(file_path: String, initial_content: String) -> Result<(), String> {
    let path = resolve_file_path(&file_path);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&path, initial_content).map_err(|e| format!("Failed to create file '{}': {}", path.display(), e))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            generate_mesh_from_toml,
            generate_mesh_from_yaml,
            open_workspace_dialog,
            list_workspace_files,
            read_file_text,
            save_file_text,
            create_workspace_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running VizDL Desktop application");
}
