import { parse } from 'smol-toml';
import { VmlObjectDefinition } from '../types/geometry';

export class Editor {
  private textarea: HTMLTextAreaElement;
  private statusElement: HTMLElement;
  private activeFileTitleEl: HTMLElement;
  private saveBtn: HTMLButtonElement;
  private currentFilePath: string | null = null;
  private originalContent: string = '';
  private isDirty: boolean = false;

  private onContentChangeCallback: (objectDef: VmlObjectDefinition) => void;
  private onSaveCallback?: (filePath: string, content: string) => Promise<void>;
  private onDirtyChangeCallback?: (filePath: string, isDirty: boolean) => void;

  constructor(
    textareaId: string,
    statusId: string,
    activeFileTitleId: string,
    saveBtnId: string,
    onContentChange: (objectDef: VmlObjectDefinition) => void
  ) {
    this.textarea = document.getElementById(textareaId) as HTMLTextAreaElement;
    this.statusElement = document.getElementById(statusId) as HTMLElement;
    this.activeFileTitleEl = document.getElementById(activeFileTitleId) as HTMLElement;
    this.saveBtn = document.getElementById(saveBtnId) as HTMLButtonElement;
    this.onContentChangeCallback = onContentChange;

    this.setupEventListeners();
  }

  public setOnSaveCallback(cb: (filePath: string, content: string) => Promise<void>): void {
    this.onSaveCallback = cb;
  }

  public setOnDirtyChangeCallback(cb: (filePath: string, isDirty: boolean) => void): void {
    this.onDirtyChangeCallback = cb;
  }

  public openFile(filePath: string, content: string): void {
    this.currentFilePath = filePath;
    this.originalContent = content;
    this.textarea.value = content;
    this.isDirty = false;
    this.updateHeader();
    this.handleInput();
  }

  public getToml(): string {
    return this.textarea.value;
  }

  public getContent(): string {
    return this.textarea.value;
  }

  public getCurrentFilePath(): string | null {
    return this.currentFilePath;
  }

  public getIsDirty(): boolean {
    return this.isDirty;
  }

  public async saveCurrentFile(): Promise<void> {
    if (!this.currentFilePath || !this.onSaveCallback) return;

    const content = this.textarea.value;
    await this.onSaveCallback(this.currentFilePath, content);
    this.originalContent = content;
    this.isDirty = false;
    this.updateHeader();

    if (this.onDirtyChangeCallback) {
      this.onDirtyChangeCallback(this.currentFilePath, false);
    }

    this.setStatus(`Saved '${this.currentFilePath}' successfully`, 'success');
  }

  private setupEventListeners(): void {
    this.textarea.addEventListener('input', () => {
      this.checkDirtyState();
      this.handleInput();
    });

    // Keyboard shortcut Ctrl+S or Cmd+S for Save
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        this.saveCurrentFile();
      }
    });

    this.saveBtn.addEventListener('click', () => {
      this.saveCurrentFile();
    });
  }

  private checkDirtyState(): void {
    const dirty = this.textarea.value !== this.originalContent;
    if (dirty !== this.isDirty) {
      this.isDirty = dirty;
      this.updateHeader();
      if (this.currentFilePath && this.onDirtyChangeCallback) {
        this.onDirtyChangeCallback(this.currentFilePath, dirty);
      }
    }
  }

  private updateHeader(): void {
    const title = this.currentFilePath || 'Untitled.toml';
    const dirtyMark = this.isDirty ? ' ●' : '';
    this.activeFileTitleEl.textContent = `${title}${dirtyMark}`;
    this.saveBtn.disabled = !this.isDirty;
  }

  private handleInput(): void {
    const text = this.textarea.value;
    try {
      const parsed = parse(text) as any;

      if (!parsed || typeof parsed !== 'object') {
        throw new Error('TOML document must be a table');
      }

      const normPath = (this.currentFilePath || '').toLowerCase().replace(/\\/g, '/');

      // 1. Check if 3D World Scene
      if (Array.isArray(parsed.objects)) {
        for (const [idx, obj] of parsed.objects.entries()) {
          if (!obj.object || typeof obj.object !== 'string') {
            throw new Error(`Scene object #${idx + 1} missing valid 'object' reference name`);
          }
        }
        this.setStatus('Valid 3D World Scene Specification', 'success');
      }
      // 2. Check if modular composite object referencing mesh files
      else if (Array.isArray(parsed.components) && parsed.components.length > 0) {
        for (const [idx, comp] of parsed.components.entries()) {
          if (!comp.mesh || typeof comp.mesh !== 'string') {
            throw new Error(`Component #${idx + 1} missing valid 'mesh' reference string`);
          }
        }
        this.setStatus('Valid Composite Object Specification', 'success');
      }
      // 3. Check if inline multi-mesh object
      else if (Array.isArray(parsed.meshes) && parsed.meshes.length > 0) {
        for (const [idx, mesh] of parsed.meshes.entries()) {
          const profileRef = mesh.profile || mesh.surface;
          if (!profileRef) {
            throw new Error(`Mesh #${idx + 1} missing valid 'profile' definition`);
          }
          if (typeof profileRef === 'object' && !profileRef.start_point && !profileRef.curves) {
            throw new Error(`Mesh #${idx + 1} profile missing 'start_point' or 'curves'`);
          }
          if (!mesh.path) {
            throw new Error(`Mesh #${idx + 1} missing valid 'path' definition`);
          }
        }
        this.setStatus('Valid Multi-Mesh Object Specification', 'success');
      }
      // 4. Check if Material specification
      else if (
        normPath.includes('/materials/') ||
        normPath.startsWith('materials/') ||
        parsed.plasma_energy !== undefined ||
        parsed.electron_damping !== undefined ||
        parsed.refractive_index !== undefined ||
        parsed.energy_gap !== undefined ||
        parsed.bandgap !== undefined ||
        parsed.scattering !== undefined ||
        (parsed.roughness !== undefined && !parsed.path && !parsed.profile && !parsed.surface && !parsed.curves)
      ) {
        if (
          parsed.plasma_energy === undefined &&
          parsed.electron_damping === undefined &&
          parsed.refractive_index === undefined &&
          parsed.energy_gap === undefined &&
          parsed.bandgap === undefined &&
          parsed.roughness === undefined &&
          parsed.scattering === undefined
        ) {
          throw new Error("Material must define physical properties ('plasma_energy', 'electron_damping', 'refractive_index', 'energy_gap', 'roughness', 'scattering')");
        }
        this.setStatus('Valid VizDL v1.1 Physical Material Specification', 'success');
      }
      // 5. Check if Light specification
      else if (
        normPath.includes('/lights/') ||
        normPath.startsWith('lights/') ||
        parsed.type === 'directional' ||
        parsed.type === 'point' ||
        parsed.type === 'spot' ||
        parsed.type === 'ambient' ||
        parsed.type === 'hemisphere' ||
        (Array.isArray(parsed.lights) && !parsed.objects && !parsed.components)
      ) {
        this.setStatus('Valid Light Specification', 'success');
      }
      // 6. Check if Animation specification
      else if (
        normPath.includes('/animations/') ||
        normPath.startsWith('animations/') ||
        (parsed.duration !== undefined && (parsed.motion || parsed.morph || parsed.excitation || parsed.camera))
      ) {
        this.setStatus('Valid Animation Specification', 'success');
      }
      // 7. Check if Visual Config (visual.toml)
      else if (
        normPath.endsWith('visual.toml') ||
        (parsed.energy_gap && typeof parsed.energy_gap === 'object' && parsed.energy_gap.min !== undefined)
      ) {
        this.setStatus('Valid Visual Config Specification', 'success');
      }
      // 8. Check if 2D Profile Curve
      else if (
        (parsed.start_point || parsed.curves) &&
        !parsed.path
      ) {
        this.setStatus('Valid 2D Profile Curve Specification', 'success');
      }
      // 9. Check if single mesh / profile file
      else {
        const profileRef = parsed.profile || parsed.surface;
        if (!profileRef && !parsed.start_point && !parsed.curves && !parsed.path) {
          throw new Error("Missing valid 'profile', 'path', 'components', or 'objects' definition");
        }
        if (profileRef && typeof profileRef === 'object' && !profileRef.start_point && !profileRef.curves) {
          throw new Error("Profile definition missing 'start_point' or 'curves'");
        }
        this.setStatus('Valid VizDL Mesh Specification', 'success');
      }

      this.onContentChangeCallback(parsed as VmlObjectDefinition);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setStatus(`TOML Syntax Error: ${msg}`, 'error');
    }
  }

  private setStatus(message: string, type: 'success' | 'error'): void {
    this.statusElement.textContent = message;
    this.statusElement.className = `status-bar ${type}`;
  }
}
