import { parse } from 'smol-toml';
import { VmlEngine } from '../engine/VmlEngine';
import {
  AnimationDefinition,
  CurveDefinition,
  LightDefinition,
  MaterialDefinition,
  MeshBuffers,
  MeshDefinition,
  VmlObjectDefinition,
  VmlSceneDefinition,
} from '../types/geometry';
import { Viewer3D } from './Viewer3D';

export class PreviewModal {
  private backdropEl: HTMLElement;
  private viewportEl: HTMLElement;
  private fileTitleEl: HTMLElement;
  private typeBadgeEl: HTMLElement;
  private statsEl: HTMLElement;
  private closeBtn: HTMLButtonElement;
  private wireframeBtn: HTMLButtonElement;
  private rotateBtn: HTMLButtonElement;

  private viewer: Viewer3D | null = null;
  private isOpen: boolean = false;
  private animFrameId: number | null = null;
  private animStartTime: number = 0;

  constructor() {
    this.backdropEl = document.getElementById('preview-modal')!;
    this.viewportEl = document.getElementById('modal-viewport')!;
    this.fileTitleEl = document.getElementById('modal-file-title')!;
    this.typeBadgeEl = document.getElementById('modal-type-badge')!;
    this.statsEl = document.getElementById('modal-stats')!;
    this.closeBtn = document.getElementById('modal-close-btn') as HTMLButtonElement;
    this.wireframeBtn = document.getElementById('modal-wireframe-btn') as HTMLButtonElement;
    this.rotateBtn = document.getElementById('modal-rotate-btn') as HTMLButtonElement;

    this.setupEventListeners();
  }

  private setupEventListeners(): void {
    this.closeBtn.addEventListener('click', () => this.close());

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    });

    this.wireframeBtn.addEventListener('click', () => {
      if (this.viewer) {
        const active = this.viewer.toggleWireframe();
        this.wireframeBtn.classList.toggle('active', active);
      }
    });

    this.rotateBtn.addEventListener('click', () => {
      if (this.viewer) {
        const active = this.viewer.toggleAutoRotate();
        this.rotateBtn.classList.toggle('active', active);
      }
    });
  }

  public async openPreview(
    filePath: string,
    content: string,
    objectLibrary?: Record<string, VmlObjectDefinition>,
    meshLibrary?: Record<string, MeshDefinition>,
    profileLibrary?: Record<string, CurveDefinition>,
    materialLibrary?: Record<string, MaterialDefinition>,
    lightLibrary?: Record<string, LightDefinition>,
    animationLibrary?: Record<string, AnimationDefinition>
  ): Promise<void> {
    this.stopAnimationLoop();
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    this.fileTitleEl.textContent = filePath;

    if (!this.viewer) {
      this.viewer = new Viewer3D(this.viewportEl);
    }
    await this.viewer.whenReady();

    const startTime = performance.now();

    try {
      const parsed = parse(content) as any;
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid TOML document: Root must be a table');
      }

      let buffers: MeshBuffers;
      const normalizedPath = filePath.replace(/\\/g, '/').toLowerCase();

      // Check category by schema and path
      const isScene =
        (Array.isArray(parsed.objects) && parsed.objects.length > 0) ||
        ('objects' in parsed && Array.isArray(parsed.objects)) ||
        normalizedPath.includes('/scenes/') ||
        normalizedPath.startsWith('scenes/');

      const isProfile =
        !isScene &&
        (normalizedPath.includes('/profiles/') ||
          normalizedPath.startsWith('profiles/') ||
          ((parsed.start_point || parsed.curves) && !parsed.path && !parsed.components && !parsed.objects));

      const isMaterial =
        !isScene &&
        !isProfile &&
        (normalizedPath.includes('/materials/') ||
          normalizedPath.startsWith('materials/') ||
          (parsed.plasma_energy !== undefined ||
            parsed.electron_damping !== undefined ||
            parsed.refractive_index !== undefined ||
            parsed.scattering !== undefined ||
            parsed.roughness !== undefined ||
            parsed.energy_gap !== undefined ||
            (parsed.color && !parsed.path && !parsed.components && !parsed.objects && !parsed.curves)));

      const isLight =
        !isScene &&
        !isProfile &&
        !isMaterial &&
        (normalizedPath.includes('/lights/') ||
          normalizedPath.startsWith('lights/') ||
          parsed.type === 'directional' ||
          parsed.type === 'point' ||
          parsed.type === 'spot' ||
          parsed.type === 'ambient' ||
          parsed.type === 'hemisphere' ||
          (Array.isArray(parsed.lights) && !parsed.objects && !parsed.components));

      const isAnimation =
        !isScene &&
        !isProfile &&
        !isMaterial &&
        !isLight &&
        (normalizedPath.includes('/animations/') ||
          normalizedPath.startsWith('animations/') ||
          (parsed.duration !== undefined && (parsed.motion || parsed.morph || parsed.excitation || parsed.camera)));

      // 1. Scene Preview (3D World)
      if (isScene) {
        const sceneDef = parsed as VmlSceneDefinition;
        const isAnimatedScene = Array.isArray(sceneDef.objects) && sceneDef.objects.some((o) => !!o.animation);

        this.typeBadgeEl.textContent = isAnimatedScene ? 'ANIMATED SCENE' : '3D WORLD SCENE';
        this.typeBadgeEl.style.borderColor = isAnimatedScene ? '#a855f7' : '#f59e0b';
        this.typeBadgeEl.style.color = isAnimatedScene ? '#c084fc' : '#fcd34d';

        // Resolve explicit scene lights if specified
        let explicitLights: LightDefinition[] | undefined = undefined;
        if (sceneDef.lights && Array.isArray(sceneDef.lights) && sceneDef.lights.length > 0) {
          explicitLights = [];
          for (const lRef of sceneDef.lights) {
            const resolved = VmlEngine.resolveLight(lRef, lightLibrary);
            if (resolved) explicitLights.push(resolved);
          }
        }

        if (isAnimatedScene) {
          buffers = VmlEngine.generateAnimatedSceneMesh(
            sceneDef,
            0.0,
            36,
            40,
            objectLibrary,
            meshLibrary,
            profileLibrary,
            materialLibrary,
            animationLibrary
          );
          const initialExcitedLights = VmlEngine.extractSceneLights(
            sceneDef,
            0.0,
            objectLibrary,
            meshLibrary,
            profileLibrary,
            materialLibrary,
            animationLibrary
          );
          this.viewer.updateLights(explicitLights, initialExcitedLights);

          const duration = sceneDef.duration || 5.0;
          const isLoop = sceneDef.loop_scene ?? true;
          this.startAnimationLoop(
            (t) => {
              const dynamicLights = VmlEngine.extractSceneLights(
                sceneDef,
                t,
                objectLibrary,
                meshLibrary,
                profileLibrary,
                materialLibrary,
                animationLibrary
              );
              this.viewer.updateLights(explicitLights, dynamicLights);
              return VmlEngine.generateAnimatedSceneMesh(
                sceneDef,
                t,
                24,
                24,
                objectLibrary,
                meshLibrary,
                profileLibrary,
                materialLibrary,
                animationLibrary
              );
            },
            duration,
            isLoop
          );
        } else {
          buffers = VmlEngine.generateSceneMesh(
            sceneDef,
            36,
            40,
            objectLibrary,
            meshLibrary,
            profileLibrary,
            materialLibrary
          );
          const excitedLights = VmlEngine.extractSceneLights(
            sceneDef,
            0.0,
            objectLibrary,
            meshLibrary,
            profileLibrary,
            materialLibrary,
            animationLibrary
          );
          this.viewer.updateLights(explicitLights, excitedLights);
        }
      }
      // 2. Animation Preview (Kinematic motion, morphing, or excitation)
      else if (isAnimation) {
        this.typeBadgeEl.textContent = 'ANIMATION';
        this.typeBadgeEl.style.borderColor = '#a855f7';
        this.typeBadgeEl.style.color = '#c084fc';

        const animDef = parsed as AnimationDefinition;
        const testObj = animDef.morph?.target_object || 'rocket';
        const virtualScene: VmlSceneDefinition = {
          name: animDef.name,
          duration: animDef.duration,
          objects: [
            {
              object: testObj,
              position: [0, 0, 0],
              animation: 'current_preview_anim',
              start_time: 0,
              end_time: animDef.duration,
              loop_anim: animDef.loop_anim ?? true,
            },
          ],
        };
        const activeAnimLib = { ...animationLibrary, current_preview_anim: animDef };

        buffers = VmlEngine.generateAnimatedSceneMesh(
          virtualScene,
          0.0,
          36,
          40,
          objectLibrary,
          meshLibrary,
          profileLibrary,
          materialLibrary,
          activeAnimLib
        );
        const initialExcitedLights = VmlEngine.extractSceneLights(
          virtualScene,
          0.0,
          objectLibrary,
          meshLibrary,
          profileLibrary,
          materialLibrary,
          activeAnimLib
        );
        this.viewer.updateLights(undefined, initialExcitedLights);

        const duration = animDef.duration || 4.0;
        const isLoop = animDef.loop_anim ?? true;
        this.startAnimationLoop(
          (t) => {
            const dynamicLights = VmlEngine.extractSceneLights(
              virtualScene,
              t,
              objectLibrary,
              meshLibrary,
              profileLibrary,
              materialLibrary,
              activeAnimLib
            );
            this.viewer.updateLights(undefined, dynamicLights);
            return VmlEngine.generateAnimatedSceneMesh(
              virtualScene,
              t,
              24,
              24,
              objectLibrary,
              meshLibrary,
              profileLibrary,
              materialLibrary,
              activeAnimLib
            );
          },
          duration,
          isLoop
        );
      }
      // 3. Profile Preview (rendered as 3D tube)
      else if (isProfile) {
        this.typeBadgeEl.textContent = '2D PROFILE';
        this.typeBadgeEl.style.borderColor = '#10b981';
        this.typeBadgeEl.style.color = '#6ee7b7';

        const curveDef = parsed as CurveDefinition;
        buffers = VmlEngine.generateProfileMesh(curveDef, 64);
        this.viewer.updateLights();
      }
      // 4. Material Preview (rendered as sample sphere with material appearance)
      else if (isMaterial) {
        this.typeBadgeEl.textContent = 'MATERIAL';
        this.typeBadgeEl.style.borderColor = '#fbbf24';
        this.typeBadgeEl.style.color = '#fde68a';

        const matDef = parsed as MaterialDefinition;
        buffers = VmlEngine.generateMaterialPreviewMesh(matDef);
        const exc = matDef.excitation ?? 0.0;
        if (exc > 0.001) {
          const optical = VmlEngine.resolveOpticalProperties(matDef);
          const excitedLight: LightDefinition = {
            name: `${matDef.name}_material_emitter`,
            type: 'point',
            color: optical.colorRgb,
            intensity: Math.min(1.0, exc) * 30.0,
            position: [0.0, 0.0, 0.0],
            distance: 120,
            decay: 2.0,
          };
          this.viewer.setMaterialPreviewLighting([excitedLight]);
        } else {
          this.viewer.setMaterialPreviewLighting();
        }
      }
      // 5. Light Preview (rendered as test stage illuminated by the light)
      else if (isLight) {
        this.typeBadgeEl.textContent = 'LIGHT SOURCE';
        this.typeBadgeEl.style.borderColor = '#38bdf8';
        this.typeBadgeEl.style.color = '#7dd3fc';

        const lightDef = parsed as LightDefinition;
        buffers = VmlEngine.generateLightPreviewMesh(lightDef);

        const resolvedLights = lightDef.lights && lightDef.lights.length > 0
          ? lightDef.lights
          : [lightDef];
        this.viewer.updateLights(resolvedLights);
      }
      // 6. Mesh or Composite Object Preview
      else {
        const isObject = Array.isArray(parsed.components) && parsed.components.length > 0;
        this.typeBadgeEl.textContent = isObject ? 'COMPOSITE OBJECT' : '3D MESH';
        this.typeBadgeEl.style.borderColor = isObject ? '#ec4899' : '#6366f1';
        this.typeBadgeEl.style.color = isObject ? '#f472b6' : '#a5b4fc';

        const objectDef = parsed as VmlObjectDefinition;
        buffers = VmlEngine.generateSweepMesh(
          objectDef,
          36,
          40,
          meshLibrary,
          profileLibrary,
          materialLibrary
        );
        const excitedLights = VmlEngine.extractObjectLights(objectDef, materialLibrary);
        this.viewer.updateLights(undefined, excitedLights, true);
      }

      if (buffers.vertexCount === 0) {
        throw new Error('Mesh generation produced 0 vertices. Check that referenced profiles or meshes exist.');
      }

      const effectiveAppearance = isMaterial
        ? VmlEngine.materialToAppearance(parsed as MaterialDefinition)
        : (parsed.appearance || (parsed.material ? VmlEngine.materialToAppearance(VmlEngine.resolveMaterial(parsed.material, materialLibrary)) : undefined));

      this.viewer.updateMesh(buffers, effectiveAppearance, isMaterial);

      // Force layout resize after modal container becomes visible
      const triggerFit = () => {
        if (this.viewer) {
          this.viewer.resize(this.viewportEl);
          if (isScene && (parsed as VmlSceneDefinition).camera) {
            const cam = (parsed as VmlSceneDefinition).camera!;
            if (cam.position) {
              const eye: [number, number, number] = [cam.position[0], cam.position[1], cam.position[2]];
              const target: [number, number, number] | undefined = cam.target
                ? [cam.target[0], cam.target[1], cam.target[2]]
                : undefined;
              this.viewer.setCameraPosition(eye, target, cam.fov);
              return;
            }
          }
          const mesh = this.viewer.getCurrentMesh();
          if (mesh) {
            this.viewer.fitCameraToObject(mesh);
          }
        }
      };

      requestAnimationFrame(triggerFit);
      setTimeout(triggerFit, 50);

      const renderTime = (performance.now() - startTime).toFixed(2);
      this.statsEl.textContent = `Vertices: ${buffers.vertexCount.toLocaleString()} | Triangles: ${(buffers.indexCount / 3).toLocaleString()} | Compute: ${renderTime}ms`;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.statsEl.textContent = `Preview Error: ${msg}`;
      console.error('Preview error:', err);
    }
  }

  private startAnimationLoop(
    generateFrame: (t: number) => MeshBuffers,
    duration: number,
    isLoop: boolean
  ): void {
    this.stopAnimationLoop();
    this.animStartTime = performance.now();

    const tick = () => {
      if (!this.isOpen || !this.viewer) return;
      const elapsed = (performance.now() - this.animStartTime) / 1000;
      const t = isLoop ? (elapsed % duration) : Math.min(elapsed, duration);
      try {
        const frameBuffers = generateFrame(t);
        this.viewer.updateMesh(frameBuffers, undefined, false);
        this.statsEl.textContent = `Time: ${t.toFixed(2)}s / ${duration.toFixed(1)}s | Vertices: ${frameBuffers.vertexCount.toLocaleString()} | Triangles: ${(frameBuffers.indexCount / 3).toLocaleString()}`;
      } catch (e) {
        console.warn('Animation frame error:', e);
      }
      this.animFrameId = requestAnimationFrame(tick);
    };

    this.animFrameId = requestAnimationFrame(tick);
  }

  private stopAnimationLoop(): void {
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  public close(): void {
    this.isOpen = false;
    this.stopAnimationLoop();
    this.backdropEl.classList.add('hidden');
  }
}
