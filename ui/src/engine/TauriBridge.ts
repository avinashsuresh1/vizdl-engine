import { invoke } from '@tauri-apps/api/core';
import { CurveDefinition, MeshBuffers, MeshDefinition, VmlObjectDefinition } from '../types/geometry';
import { VmlEngine } from './VmlEngine';

export interface FileNode {
  name: string;
  path: string;
  category: 'profiles' | 'materials' | 'meshes' | 'objects' | 'scenes' | 'animations' | 'other';
  is_dir: boolean;
}

export interface WorkspaceTree {
  root_path: string;
  files: FileNode[];
}

export class TauriBridge {
  private static isTauriAvailable(): boolean {
    return (
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI_IPC__' in window || '__TAURI__' in window)
    );
  }

  public static async generateMesh(
    contentStr: string,
    parsedObjectDef: VmlObjectDefinition,
    meshLibrary?: Record<string, MeshDefinition>,
    profileLibrary?: Record<string, CurveDefinition>
  ): Promise<MeshBuffers> {
    if (this.isTauriAvailable()) {
      try {
        const rawResult = await invoke<{
          positions: number[];
          normals: number[];
          uvs: number[];
          indices: number[];
          vertex_count: number;
          index_count: number;
        }>('generate_mesh_from_toml', { tomlStr: contentStr });

        return {
          positions: new Float32Array(rawResult.positions),
          normals: new Float32Array(rawResult.normals),
          uvs: new Float32Array(rawResult.uvs),
          indices: new Uint32Array(rawResult.indices),
          vertexCount: rawResult.vertex_count,
          indexCount: rawResult.index_count,
        };
      } catch (err) {
        console.warn('Native Tauri IPC call failed, falling back to TypeScript VmlEngine:', err);
      }
    }

    // Fallback to strongly typed client-side TypeScript VmlEngine math
    return VmlEngine.generateSweepMesh(parsedObjectDef, 36, 40, meshLibrary, profileLibrary);
  }

  public static async openWorkspaceDialog(): Promise<string | null> {
    if (this.isTauriAvailable()) {
      try {
        return await invoke<string | null>('open_workspace_dialog');
      } catch (err) {
        console.warn('Failed to open native folder picker dialog via Tauri IPC:', err);
      }
    }
    return null;
  }

  public static async listWorkspaceFiles(dirPath: string): Promise<WorkspaceTree> {
    if (this.isTauriAvailable()) {
      try {
        return await invoke<WorkspaceTree>('list_workspace_files', { dirPath });
      } catch (err) {
        console.warn('Failed to list workspace files via Tauri IPC:', err);
      }
    }

    // Client-side fallback for preset files
    return {
      root_path: dirPath,
      files: [
        { name: 'circle.toml', path: 'profiles/circle.toml', category: 'profiles', is_dir: false },
        { name: 'semi_circle.toml', path: 'profiles/semi_circle.toml', category: 'profiles', is_dir: false },
        { name: 'd_shape.toml', path: 'profiles/d_shape.toml', category: 'profiles', is_dir: false },
        { name: 'square.toml', path: 'profiles/square.toml', category: 'profiles', is_dir: false },
        { name: 'amber_resin.toml', path: 'materials/amber_resin.toml', category: 'materials', is_dir: false },
        { name: 'clear_glass.toml', path: 'materials/clear_glass.toml', category: 'materials', is_dir: false },
        { name: 'dark_slate.toml', path: 'materials/dark_slate.toml', category: 'materials', is_dir: false },
        { name: 'diamond.toml', path: 'materials/diamond.toml', category: 'materials', is_dir: false },
        { name: 'frosted_glass.toml', path: 'materials/frosted_glass.toml', category: 'materials', is_dir: false },
        { name: 'fused_quartz.toml', path: 'materials/fused_quartz.toml', category: 'materials', is_dir: false },
        { name: 'glossy_red.toml', path: 'materials/glossy_red.toml', category: 'materials', is_dir: false },
        { name: 'gold.toml', path: 'materials/gold.toml', category: 'materials', is_dir: false },
        { name: 'matte_white.toml', path: 'materials/matte_white.toml', category: 'materials', is_dir: false },
        { name: 'polished_metal.toml', path: 'materials/polished_metal.toml', category: 'materials', is_dir: false },
        { name: 'tinted_glass.toml', path: 'materials/tinted_glass.toml', category: 'materials', is_dir: false },
        { name: 'titanium.toml', path: 'materials/titanium.toml', category: 'materials', is_dir: false },
        { name: 'radiant_sun.toml', path: 'materials/radiant_sun.toml', category: 'materials', is_dir: false },
        { name: 'body_tube.toml', path: 'meshes/body_tube.toml', category: 'meshes', is_dir: false },
        { name: 'cone.toml', path: 'meshes/cone.toml', category: 'meshes', is_dir: false },
        { name: 'cylinder.toml', path: 'meshes/cylinder.toml', category: 'meshes', is_dir: false },
        { name: 'engine_nozzle.toml', path: 'meshes/engine_nozzle.toml', category: 'meshes', is_dir: false },
        { name: 'nose_cone.toml', path: 'meshes/nose_cone.toml', category: 'meshes', is_dir: false },
        { name: 'revolved_sphere.toml', path: 'meshes/revolved_sphere.toml', category: 'meshes', is_dir: false },
        { name: 'sphere.toml', path: 'meshes/sphere.toml', category: 'meshes', is_dir: false },
        { name: 'celestial_sun.toml', path: 'objects/celestial_sun.toml', category: 'objects', is_dir: false },
        { name: 'rocket.toml', path: 'objects/rocket.toml', category: 'objects', is_dir: false },
        { name: 'satellite.toml', path: 'objects/satellite.toml', category: 'objects', is_dir: false },
        { name: 'solid_cone_object.toml', path: 'objects/solid_cone_object.toml', category: 'objects', is_dir: false },
        { name: 'solid_sphere_object.toml', path: 'objects/solid_sphere_object.toml', category: 'objects', is_dir: false },
        { name: 'celestial_system.toml', path: 'scenes/celestial_system.toml', category: 'scenes', is_dir: false },
        { name: 'launchpad.toml', path: 'scenes/launchpad.toml', category: 'scenes', is_dir: false },
        { name: 'excitation_pulse.toml', path: 'animations/excitation_pulse.toml', category: 'animations', is_dir: false },
        { name: 'orbital_spin.toml', path: 'animations/orbital_spin.toml', category: 'animations', is_dir: false },
        { name: 'rocket_burn.toml', path: 'animations/rocket_burn.toml', category: 'animations', is_dir: false },
        { name: 'bounce_squash.toml', path: 'animations/bounce_squash.toml', category: 'animations', is_dir: false },
      ],
    };
  }

  public static async readFileText(filePath: string): Promise<string> {
    if (this.isTauriAvailable()) {
      try {
        return await invoke<string>('read_file_text', { filePath });
      } catch (err) {
        console.warn('Failed to read file via Tauri IPC:', err);
      }
    }

    const localContent = localStorage.getItem(`vml_file_${filePath}`);
    if (localContent) return localContent;

    return '';
  }

  public static async saveFileText(filePath: string, content: string): Promise<void> {
    if (this.isTauriAvailable()) {
      try {
        await invoke('save_file_text', { filePath, content });
        return;
      } catch (err) {
        console.warn('Failed to save file via Tauri IPC:', err);
      }
    }

    localStorage.setItem(`vml_file_${filePath}`, content);
  }

  public static async createWorkspaceFile(filePath: string, initialContent: string): Promise<void> {
    if (this.isTauriAvailable()) {
      try {
        await invoke('create_workspace_file', { filePath, initialContent });
        return;
      } catch (err) {
        console.warn('Failed to create file via Tauri IPC:', err);
      }
    }

    localStorage.setItem(`vml_file_${filePath}`, initialContent);
  }
}
