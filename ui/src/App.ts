import { parse } from 'smol-toml';
import { Editor } from './components/Editor';
import { FileExplorer } from './components/FileExplorer';
import { PreviewModal } from './components/PreviewModal';
import { TauriBridge } from './engine/TauriBridge';
import {
  AnimationDefinition,
  CurveDefinition,
  LightDefinition,
  MaterialDefinition,
  MeshDefinition,
  VmlObjectDefinition,
} from './types/geometry';

export class App {
  private editor: Editor;
  private explorer: FileExplorer;
  private previewModal: PreviewModal;
  private presets: Record<string, string> = {};
  private objectLibrary: Record<string, VmlObjectDefinition> = {};
  private meshLibrary: Record<string, MeshDefinition> = {};
  private profileLibrary: Record<string, CurveDefinition> = {};
  private materialLibrary: Record<string, MaterialDefinition> = {};
  private lightLibrary: Record<string, LightDefinition> = {};
  private animationLibrary: Record<string, AnimationDefinition> = {};

  constructor() {
    this.previewModal = new PreviewModal();

    this.editor = new Editor(
      'toml-editor',
      'status-bar',
      'active-file-title',
      'save-file-btn',
      (_objectDef: VmlObjectDefinition) => {
        // Real-time editor update: sync current editor content into in-memory libraries
        this.syncCurrentEditorToLibraries();
      }
    );

    this.explorer = new FileExplorer(
      'file-explorer',
      async (filePath: string, content: string) => {
        this.editor.openFile(filePath, content);
        await this.refreshLibraries();
      },
      async (rootPath: string) => {
        await this.refreshLibraries(rootPath);
      }
    );

    this.setupIDEWiring();
    this.setupUIControls();
    this.loadPresets();
  }

  private syncCurrentEditorToLibraries(): void {
    const currentPath = this.editor.getCurrentFilePath();
    if (!currentPath) return;

    try {
      const text = this.editor.getToml();
      const parsed = parse(text) as any;
      if (!parsed || typeof parsed !== 'object') return;

      const fileKey = currentPath.replace(/^.*[\\/]/, '').replace(/\.toml$/, '');
      const normPath = currentPath.replace(/\\/g, '/').toLowerCase();

      // Check category by path OR by content schema
      const isScene =
        normPath.includes('/scenes/') ||
        normPath.startsWith('scenes/') ||
        (Array.isArray(parsed.objects) && parsed.objects.length > 0);

      const isProfile =
        !isScene &&
        (normPath.includes('/profiles/') ||
          normPath.startsWith('profiles/') ||
          ((parsed.start_point || parsed.curves) && !parsed.path && !parsed.components && !parsed.objects));

      const isMaterial =
        !isScene &&
        !isProfile &&
        (normPath.includes('/materials/') ||
          normPath.startsWith('materials/') ||
          (parsed.roughness !== undefined ||
            parsed.energy_gap !== undefined ||
            parsed.electron_density !== undefined ||
            (parsed.color && !parsed.path && !parsed.components && !parsed.objects && !parsed.curves)));

      const isLight =
        !isScene &&
        !isProfile &&
        !isMaterial &&
        (normPath.includes('/lights/') ||
          normPath.startsWith('lights/') ||
          parsed.type === 'directional' ||
          parsed.type === 'point' ||
          parsed.type === 'spot' ||
          parsed.type === 'ambient' ||
          parsed.type === 'hemisphere' ||
          (Array.isArray(parsed.lights) && !parsed.objects && !parsed.components));

      const isObject =
        !isScene &&
        !isProfile &&
        !isMaterial &&
        !isLight &&
        (normPath.includes('/objects/') ||
          normPath.startsWith('objects/') ||
          (Array.isArray(parsed.components) && parsed.components.length > 0) ||
          (Array.isArray(parsed.meshes) && parsed.meshes.length > 0));

      const isAnimation =
        !isScene &&
        !isProfile &&
        !isMaterial &&
        !isLight &&
        !isObject &&
        (normPath.includes('/animations/') ||
          normPath.startsWith('animations/') ||
          (parsed.duration !== undefined && (parsed.motion || parsed.morph || parsed.excitation || parsed.camera)));

      const isMesh =
        !isScene &&
        !isProfile &&
        !isMaterial &&
        !isLight &&
        !isObject &&
        !isAnimation &&
        (normPath.includes('/meshes/') ||
          normPath.startsWith('meshes/') ||
          (parsed.path && (parsed.profile || parsed.surface || parsed.start_point)));

      const keysToRegister = [fileKey];
      if (typeof parsed.name === 'string' && parsed.name.trim().length > 0) {
        keysToRegister.push(parsed.name.trim().toLowerCase());
      }

      for (const k of keysToRegister) {
        if (isProfile) {
          this.profileLibrary[k] = parsed as CurveDefinition;
        } else if (isMaterial) {
          this.materialLibrary[k] = parsed as MaterialDefinition;
        } else if (isLight) {
          this.lightLibrary[k] = parsed as LightDefinition;
        } else if (isMesh) {
          this.meshLibrary[k] = parsed as MeshDefinition;
        } else if (isObject) {
          this.objectLibrary[k] = parsed as VmlObjectDefinition;
        } else if (isAnimation) {
          this.animationLibrary[k] = parsed as AnimationDefinition;
        }
      }
    } catch {
      // Ignore intermediate syntax errors during typing
    }
  }

  private async refreshLibraries(rootPath?: string): Promise<void> {
    try {
      const root = rootPath || this.explorer?.getCurrentRootPath() || localStorage.getItem('vizdl_workspace_root') || '.';
      const tree = await TauriBridge.listWorkspaceFiles(root);
      for (const file of tree.files) {
        const text = await TauriBridge.readFileText(file.path);
        try {
          const parsed = parse(text) as any;
          if (parsed && typeof parsed === 'object') {
            const key = file.name.replace(/\.toml$/, '');
            if (file.category === 'profiles') {
              this.profileLibrary[key] = parsed as CurveDefinition;
            } else if (file.category === 'materials') {
              this.materialLibrary[key] = parsed as MaterialDefinition;
            } else if (file.category === 'meshes') {
              this.meshLibrary[key] = parsed as MeshDefinition;
            } else if (file.category === 'objects') {
              this.objectLibrary[key] = parsed as VmlObjectDefinition;
            } else if (file.category === 'animations') {
              this.animationLibrary[key] = parsed as AnimationDefinition;
            }
          }
        } catch {
          // Ignore parse errors in partial files
        }
      }
      // Ensure current editor content takes precedence over on-disk files
      this.syncCurrentEditorToLibraries();
    } catch (err) {
      console.warn('Could not load workspace libraries:', err);
    }
  }

  private setupIDEWiring(): void {
    // Handle Save action from Editor
    this.editor.setOnSaveCallback(async (filePath: string, content: string) => {
      await TauriBridge.saveFileText(filePath, content);
      this.explorer.setFileDirty(filePath, false);
      await this.refreshLibraries();
    });

    // Sync Dirty Indicator with File Explorer
    this.editor.setOnDirtyChangeCallback((filePath: string, isDirty: boolean) => {
      this.explorer.setFileDirty(filePath, isDirty);
    });
  }

  private setupUIControls(): void {
    const previewBtn = document.getElementById('preview-btn')!;
    previewBtn.addEventListener('click', () => this.handleTriggerPreview());

    // Keyboard shortcut Ctrl+P or Cmd+P to trigger Preview Modal
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
        e.preventDefault();
        this.handleTriggerPreview();
      }
    });

    const presetSelect = document.getElementById('preset-select') as HTMLSelectElement;
    presetSelect.addEventListener('change', (e) => {
      const key = (e.target as HTMLSelectElement).value;
      if (this.presets[key]) {
        this.editor.openFile(`presets/${key}.toml`, this.presets[key]);
      }
    });
  }

  private async handleTriggerPreview(): Promise<void> {
    const filePath = this.editor.getCurrentFilePath() || 'Untitled.toml';
    const content = this.editor.getToml();
    await this.refreshLibraries();
    this.syncCurrentEditorToLibraries();
    await this.previewModal.openPreview(
      filePath,
      content,
      this.objectLibrary,
      this.meshLibrary,
      this.profileLibrary,
      this.materialLibrary,
      this.lightLibrary,
      this.animationLibrary
    );
  }

  private async loadPresets(): Promise<void> {
    this.presets['celestial_system'] = `name = "celestial_system"
description = "A self-illuminating stellar system with an orbiting probe"
duration = 10.0
fps = 60.0
loop = true

[camera]
position = [0.0, 8.0, 16.0]
target = [0.0, 0.0, 0.0]
fov = 50.0

# Central self-illuminating sun (light is material with glow)
[[objects]]
name = "sun"
object = "celestial_sun"
position = [0.0, 0.0, 0.0]
animation = "excitation_pulse"

# Orbiting satellite illuminated by the sun
[[objects]]
name = "probe"
object = "satellite"
position = [0.0, 0.0, 0.0]
animation = "orbital_spin"
start_time = 0.0
`;

    this.presets['celestial_sun'] = `name = "celestial_sun"
description = "A radiant stellar body"

[[components]]
name = "core"
mesh = "revolved_sphere"
material = "radiant_sun"
position = [0.0, 0.0, 0.0]
scale = 2.0
`;

    this.presets['radiant_sun'] = `name = "radiant_sun"
description = "Active matter with maximum quantum electronic pumping"
energy_gap = 0.88
electron_density = 0.40
roughness = 0.20
excitation = 1.0
`;

    this.presets['launchpad_scene'] = `name = "LaunchPadScene"
description = "A 3D Spaceport Scene assembling multiple positioned and oriented rocket objects"

[[objects]]
object = "rocket"
position = [0.0, 0.0, 0.0]
orientation = { xy = 0.0, yz = 0.0, xz = 0.0 }

[[objects]]
object = "rocket"
position = [20.0, 0.0, 0.0]
orientation = { xy = 15.0, yz = 0.0, xz = 30.0 }
color = "#38bdf8"

[[objects]]
object = "rocket"
position = [-20.0, 0.0, 0.0]
orientation = [0.0, 0.0, 45.0]
color = "#f59e0b"
`;

    this.presets['rocket_assembly'] = `name = "Rocket"
description = "A 3D Rocket Object assembling modular mesh files"

[[components]]
mesh = "engine_nozzle"
position = [0.0, 0.0, 0.0]
color = "#334155"

[[components]]
mesh = "body_tube"
position = [0.0, 0.0, 5.0]
color = "#f8fafc"

[[components]]
mesh = "nose_cone"
position = [0.0, 0.0, 15.0]
color = "#dc2626"
`;

    this.presets['sphere'] = `name = "SolidSphere"
description = "A 3D unit sphere created by revolving a 1D semi-circle curve profile"
material = "clear_glass"
profile = "semi_circle"

[path]
mode = "revolute"
tilt_angle = 90.0
offset = 0.0
trace_angle = 360.0
`;

    this.presets['rocket_nozzle'] = `name = "EngineNozzle"
description = "A De Laval nozzle mesh using path sweep mode"
material = "dark_slate"
profile = "circle"

[path]
mode = "sweep"
start_point = [0.0, 0.0, 0.0]
end_point = [0.0, 0.0, 5.0]
curvature = 0.0
scale_profile = [1.5, -0.35, 0.06]

[caps]
start = true
end = false
`;

    this.presets['cone'] = `name = "SolidCone"
description = "A solid 3D cone mesh using path sweep mode"
material = "gold"
profile = "circle"

[path]
mode = "sweep"
start_point = [0.0, 0.0, 0.0]
end_point = [0.0, 0.0, 10.0]
curvature = 0.0
scale_profile = [1.0, -0.1]

[caps]
start = true
end = false
`;

    this.presets['cylinder'] = `name = "SolidCylinder"
description = "A uniform solid 3D cylinder using path sweep mode"
profile = "circle"

[path]
mode = "sweep"
start_point = [0.0, 0.0, 0.0]
end_point = [0.0, 0.0, 10.0]
curvature = 0.0
scale_profile = 1.0

[caps]
start = true
end = true
`;

    this.presets['vase'] = `name = "OrganicVase"
description = "An elegant curved vase mesh using sweep mode with a polynomial profile"
profile = "circle"

[path]
mode = "sweep"
start_point = [0.0, 0.0, 0.0]
end_point = [0.0, 0.0, 12.0]
curvature = 0.0
scale_profile = [1.2, -0.4, 0.08]

[caps]
start = true
end = false
`;

    await this.refreshLibraries();

    // Try to open scenes/launchpad.toml from explorer, fallback to preset
    try {
      await this.explorer.selectFile('scenes/launchpad.toml');
    } catch {
      this.editor.openFile('scenes/launchpad.toml', this.presets['launchpad_scene']);
    }
  }
}

// Instantiate application on window load
window.addEventListener('DOMContentLoaded', () => {
  new App();
});
