import { FileNode, TauriBridge, WorkspaceTree } from '../engine/TauriBridge';

export class FileExplorer {
  private container: HTMLElement;
  private onFileSelectCallback: (filePath: string, content: string) => void;
  private onWorkspaceChangeCallback?: (rootPath: string) => void;
  private activeFilePath: string | null = null;
  private dirtyFiles: Set<string> = new Set();
  private currentRootPath: string = '.';

  constructor(
    containerId: string,
    onFileSelect: (filePath: string, content: string) => void,
    onWorkspaceChange?: (rootPath: string) => void
  ) {
    this.container = document.getElementById(containerId)!;
    this.onFileSelectCallback = onFileSelect;
    this.onWorkspaceChangeCallback = onWorkspaceChange;

    const savedRoot = localStorage.getItem('vizdl_workspace_root');
    if (savedRoot) {
      this.currentRootPath = savedRoot;
    }

    this.renderSkeleton();
    this.loadTree(this.currentRootPath);
  }

  public getCurrentRootPath(): string {
    return this.currentRootPath;
  }

  public setOnWorkspaceChange(callback: (rootPath: string) => void): void {
    this.onWorkspaceChangeCallback = callback;
  }

  public setFileDirty(filePath: string, isDirty: boolean): void {
    if (isDirty) {
      this.dirtyFiles.add(filePath);
    } else {
      this.dirtyFiles.delete(filePath);
    }
    this.updateDirtyIndicators();
  }

  public async selectFile(filePath: string): Promise<void> {
    try {
      const content = await TauriBridge.readFileText(filePath);
      this.activeFilePath = filePath;
      this.updateActiveHighlight();
      this.onFileSelectCallback(filePath, content);
    } catch (err) {
      console.error(`Failed to select file ${filePath}:`, err);
    }
  }

  private getDisplayFolder(): string {
    if (!this.currentRootPath || this.currentRootPath === '.') {
      return 'WORKSPACE';
    }
    const clean = this.currentRootPath.replace(/[\\/]+$/, '');
    const parts = clean.split(/[\\/]/);
    return parts[parts.length - 1] || 'WORKSPACE';
  }

  private updateHeaderTitle(): void {
    const label = document.getElementById('workspace-folder-label');
    if (label) {
      label.textContent = `EXPLORER: ${this.getDisplayFolder()}`;
      label.parentElement?.setAttribute('title', this.currentRootPath);
    }
  }

  private renderSkeleton(): void {
    this.container.innerHTML = `
      <div class="explorer-header">
        <div class="explorer-title" id="explorer-workspace-title" title="${this.currentRootPath}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
          <span id="workspace-folder-label">EXPLORER: ${this.getDisplayFolder()}</span>
        </div>
        <div class="explorer-actions">
          <button id="open-folder-btn" class="icon-btn" title="Open Workspace Folder">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
            </svg>
          </button>
          <button id="new-file-btn" class="icon-btn" title="New VizDL File">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>
        </div>
      </div>
      <div id="explorer-tree" class="explorer-tree"></div>
    `;

    document.getElementById('open-folder-btn')!.addEventListener('click', async () => {
      try {
        const selected = await TauriBridge.openWorkspaceDialog();
        if (selected) {
          this.currentRootPath = selected;
          localStorage.setItem('vizdl_workspace_root', selected);
          this.updateHeaderTitle();
          await this.loadTree(selected);
          if (this.onWorkspaceChangeCallback) {
            this.onWorkspaceChangeCallback(selected);
          }
        }
      } catch (err) {
        console.error('Failed to open workspace directory:', err);
      }
    });

    document.getElementById('new-file-btn')!.addEventListener('click', async () => {
      const fileName = prompt('Enter new VizDL file path (e.g. objects/my_object.toml):');
      if (fileName) {
        const fullPath = (this.currentRootPath && this.currentRootPath !== '.')
          ? `${this.currentRootPath}/${fileName}`.replace(/\\/g, '/')
          : fileName;
        const baseName = fileName.replace(/^.*[\\/]/, '').replace(/\.toml$/, '');
        const defaultContent = `name = "${baseName}"\ndescription = "New VizDL specification"\n`;
        await TauriBridge.createWorkspaceFile(fullPath, defaultContent);
        await this.loadTree();
        await this.selectFile(fullPath);
      }
    });
  }

  public async loadTree(dirPath?: string): Promise<void> {
    const root = dirPath || this.currentRootPath || '.';
    this.currentRootPath = root;
    this.updateHeaderTitle();

    const tree: WorkspaceTree = await TauriBridge.listWorkspaceFiles(root);
    const treeContainer = document.getElementById('explorer-tree')!;
    treeContainer.innerHTML = '';

    const categories: Record<string, FileNode[]> = {
      profiles: [],
      materials: [],
      meshes: [],
      objects: [],
      scenes: [],
      animations: [],
    };

    for (const file of tree.files) {
      if (file.category in categories) {
        categories[file.category].push(file);
      }
    }

    const sections = [
      { key: 'profiles', label: '1. PROFILES (2D)' },
      { key: 'materials', label: '2. MATERIALS (Appearance & Glow)' },
      { key: 'meshes', label: '3. MESHES (3D)' },
      { key: 'objects', label: '4. OBJECTS (Composite)' },
      { key: 'animations', label: '5. ANIMATIONS (Kinematics & Glow)' },
      { key: 'scenes', label: '6. SCENES (3D World)' },
    ];

    let hasFiles = false;

    for (const sec of sections) {
      const items = categories[sec.key];
      if (items.length > 0) hasFiles = true;

      const catEl = document.createElement('div');
      catEl.className = 'tree-category';

      catEl.innerHTML = `
        <div class="category-header">${sec.label} (${items.length})</div>
        <div class="category-items" id="cat-${sec.key}"></div>
      `;
      treeContainer.appendChild(catEl);

      const itemsEl = catEl.querySelector(`#cat-${sec.key}`)!;

      for (const item of items) {
        const fileEl = document.createElement('div');
        fileEl.className = `file-item ${this.activeFilePath === item.path ? 'active' : ''}`;
        fileEl.dataset.path = item.path;

        const isDirty = this.dirtyFiles.has(item.path);

        fileEl.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
          </svg>
          <span class="file-name">${item.name}</span>
          <span class="dirty-dot" style="display: ${isDirty ? 'inline' : 'none'}">●</span>
        `;

        fileEl.addEventListener('click', () => {
          this.selectFile(item.path);
        });

        itemsEl.appendChild(fileEl);
      }
    }

    if (!hasFiles) {
      const emptyEl = document.createElement('div');
      emptyEl.style.padding = '12px 14px';
      emptyEl.style.fontSize = '12px';
      emptyEl.style.color = '#94a3b8';
      emptyEl.innerHTML = `No TOML files found in <code>profiles/</code>, <code>materials/</code>, <code>meshes/</code>, <code>objects/</code>, <code>animations/</code>, or <code>scenes/</code>.<br><br>Click the folder icon above to open your VizDL folder.`;
      treeContainer.appendChild(emptyEl);
    }
  }

  private updateActiveHighlight(): void {
    const items = this.container.querySelectorAll('.file-item');
    items.forEach((el) => {
      const path = (el as HTMLElement).dataset.path;
      if (path === this.activeFilePath) {
        el.classList.add('active');
      } else {
        el.classList.remove('active');
      }
    });
  }

  private updateDirtyIndicators(): void {
    const items = this.container.querySelectorAll('.file-item');
    items.forEach((el) => {
      const path = (el as HTMLElement).dataset.path;
      const dot = el.querySelector('.dirty-dot') as HTMLElement;
      if (dot && path) {
        dot.style.display = this.dirtyFiles.has(path) ? 'inline' : 'none';
      }
    });
  }
}
