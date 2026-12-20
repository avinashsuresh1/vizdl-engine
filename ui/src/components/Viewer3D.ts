/**
 * Viewer3D
 *
 * Native first-principles 3D physical viewport for VizDL.
 * - Powered by native WebGPU (WGSL physical shader) with automatic WebGL2 fallback.
 * - Zero Three.js dependencies, zero hidden game-engine tone curves, zero unwanted defaults.
 * - Interleaved 48-byte vertex buffers matching the Rust core engine.
 * - Orbit camera controls with smooth drag, pan, zoom, and auto-rotation.
 * - Multi-material group rendering conforming to the Physical Triad (Eg, rho_e, sigma).
 */

import { AppearanceConfig, LightDefinition, MeshBuffers } from '../types/geometry';
import { Camera3D, computeBoundingBox, OrbitController } from '../engine/Camera3D';
import {
  EnvironmentUniform,
  GpuLight,
  GpuMaterial,
  interleaveVertices,
  LightsUniform,
} from '../engine/GpuOptics';
import {
  VIZDL_PBR_GLSL_FS,
  VIZDL_PBR_GLSL_VS,
  VIZDL_PBR_WGSL,
  VIZDL_WIREFRAME_GLSL_FS,
  VIZDL_WIREFRAME_WGSL,
} from '../engine/PhysicalShader';
import { VmlEngine } from '../engine/VmlEngine';

export class Viewer3D {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private camera: Camera3D;
  private controller: OrbitController;
  private detachControls?: () => void;

  public readonly ready: Promise<void>;
  private isWebGpu: boolean = false;
  private isGpuReady: boolean = false;

  // WebGPU Handles
  private gpuDevice: any = null;
  private gpuContext: any = null;
  private gpuFormat: string = 'bgra8unorm';
  private gpuPbrPipeline: any = null;
  private gpuWirePipeline: any = null;
  private gpuDepthTexture: any = null;
  private gpuVertexBuffer: any = null;
  private gpuIndexBuffer: any = null;
  private gpuCameraBuffer: any = null;
  private gpuEnvBuffer: any = null;
  private gpuLightsBuffer: any = null;
  private gpuMaterialBuffers: any[] = [];
  private gpuFrameBindGroup: any = null;
  private gpuLightsBindGroup: any = null;
  private gpuMaterialBindGroups: any[] = [];

  // WebGL2 Handles (Fallback)
  private gl: WebGL2RenderingContext | null = null;
  private glPbrProgram: WebGLProgram | null = null;
  private glWireProgram: WebGLProgram | null = null;
  private glVertexBuffer: WebGLBuffer | null = null;
  private glIndexBuffer: WebGLBuffer | null = null;
  private glVao: WebGLVertexArrayObject | null = null;

  // Scene State
  private currentBuffers: MeshBuffers | null = null;
  private currentAppearance?: AppearanceConfig;
  private currentMaterials: GpuMaterial[] = [];
  private environmentUniform: EnvironmentUniform = new EnvironmentUniform([0.48, 0.48, 0.48], 3);
  private lightsUniform: LightsUniform = new LightsUniform([
    new GpuLight({
      position: [15.0, 25.0, 20.0],
      lightType: 0,
      color: [1.0, 1.0, 1.0],
      intensity: 2.4,
      direction: [-0.55, -0.75, -0.35],
    }),
    new GpuLight({
      position: [-20.0, 15.0, 15.0],
      lightType: 0,
      color: [1.0, 1.0, 1.0],
      intensity: 1.5,
      direction: [0.65, -0.45, -0.35],
    }),
    new GpuLight({
      position: [0.0, 20.0, -25.0],
      lightType: 0,
      color: [1.0, 1.0, 1.0],
      intensity: 1.6,
      direction: [0.0, -0.55, 0.83],
    }),
  ]);

  private isWireframe: boolean = false;
  private autoRotate: boolean = false;
  private isMaterialPreviewMode: boolean = false;
  private animFrameId: number | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';

    container.innerHTML = '';
    container.appendChild(this.canvas);

    const width = Math.max(1, container.clientWidth || 800);
    const height = Math.max(1, container.clientHeight || 600);
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);

    this.camera = new Camera3D({
      eye: [25, 20, 35],
      target: [0, 5, 0],
      fovy: (45 * Math.PI) / 180,
      aspect: width / height,
    });

    this.controller = new OrbitController(this.camera);
    this.detachControls = this.controller.attach(this.canvas);

    this.ready = this.initGpuPipeline();
    this.ready.then(() => {
      this.isGpuReady = true;
      this.resize();
      if (this.currentBuffers) {
        this.uploadMesh(this.currentBuffers);
        this.fitCameraToObject();
      }
      this.uploadLights();
      this.renderFrame();
    });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.resize());
      ro.observe(container);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => this.resize());
    }
    this.startAnimationLoop();
  }

  public async whenReady(): Promise<void> {
    await this.ready;
  }

  /**
   * Initializes WebGPU or WebGL2
   */
  private async initGpuPipeline(): Promise<void> {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator && (navigator as any).gpu) {
      try {
        const adapter = await (navigator as any).gpu.requestAdapter({
          powerPreference: 'high-performance',
        });
        if (adapter) {
          const device = await adapter.requestDevice();
          const context = this.canvas.getContext('webgpu');
          if (context) {
            this.gpuDevice = device;
            this.gpuContext = context;
            this.gpuFormat = (navigator as any).gpu.getPreferredCanvasFormat();
            this.gpuContext.configure({
              device: this.gpuDevice,
              format: this.gpuFormat,
              alphaMode: 'opaque',
            });
            this.setupWebGpuPipelines();
            this.isWebGpu = true;
            return;
          }
        }
      } catch (err) {
        console.warn('WebGPU initialization failed, falling back to WebGL2:', err);
        // Replace canvas since canvas.getContext('webgpu') permanently locks canvas context
        if (this.canvas.parentElement) {
          this.canvas.remove();
          this.canvas = document.createElement('canvas');
          this.canvas.style.width = '100%';
          this.canvas.style.height = '100%';
          this.canvas.style.display = 'block';
          this.canvas.style.touchAction = 'none';
          this.container.appendChild(this.canvas);
          if (this.detachControls) this.detachControls();
          this.detachControls = this.controller.attach(this.canvas);
        }
      }
    }

    // Fallback: WebGL2
    this.setupWebGL2Pipeline();
    this.isWebGpu = false;
  }

  // =========================================================================
  // WebGPU Setup
  // =========================================================================

  private setupWebGpuPipelines(): void {
    const device = this.gpuDevice;

    const pbrShader = device.createShaderModule({
      label: 'VizDL PBR WGSL',
      code: VIZDL_PBR_WGSL,
    });

    const wireShader = device.createShaderModule({
      label: 'VizDL Wireframe WGSL',
      code: VIZDL_WIREFRAME_WGSL,
    });

    // Vertex layout: 48 bytes stride (12 floats)
    const vertexBufferLayout = {
      arrayStride: 48,
      stepMode: 'vertex',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },  // position
        { shaderLocation: 1, offset: 12, format: 'float32x3' }, // normal
        { shaderLocation: 2, offset: 24, format: 'float32x2' }, // uv
        { shaderLocation: 3, offset: 32, format: 'float32x3' }, // color
      ],
    };

    // Frame Bind Group Layout (Group 0: camera + env)
    const stageVertex = typeof GPUShaderStage !== 'undefined' ? GPUShaderStage.VERTEX : 1;
    const stageFragment = typeof GPUShaderStage !== 'undefined' ? GPUShaderStage.FRAGMENT : 2;

    const frameLayout = device.createBindGroupLayout({
      label: 'Frame Layout',
      entries: [
        { binding: 0, visibility: stageVertex | stageFragment, buffer: { type: 'uniform' } },
        { binding: 1, visibility: stageFragment, buffer: { type: 'uniform' } },
      ],
    });

    // Material Bind Group Layout (Group 1: material)
    const materialLayout = device.createBindGroupLayout({
      label: 'Material Layout',
      entries: [
        { binding: 0, visibility: stageFragment, buffer: { type: 'uniform' } },
      ],
    });

    // Lights Bind Group Layout (Group 2: lights)
    const lightsLayout = device.createBindGroupLayout({
      label: 'Lights Layout',
      entries: [
        { binding: 0, visibility: stageFragment, buffer: { type: 'uniform' } },
      ],
    });

    const pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [frameLayout, materialLayout, lightsLayout],
    });

    this.gpuPbrPipeline = device.createRenderPipeline({
      label: 'VizDL PBR Pipeline',
      layout: pipelineLayout,
      vertex: {
        module: pbrShader,
        entryPoint: 'vs_main',
        buffers: [vertexBufferLayout],
      },
      fragment: {
        module: pbrShader,
        entryPoint: 'fs_main',
        targets: [{ format: this.gpuFormat }],
      },
      primitive: {
        topology: 'triangle-list',
        cullMode: 'none',
      },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less-equal',
      },
    });

    const wirePipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [frameLayout],
    });

    this.gpuWirePipeline = device.createRenderPipeline({
      label: 'VizDL Wireframe Pipeline',
      layout: wirePipelineLayout,
      vertex: {
        module: wireShader,
        entryPoint: 'vs_wire',
        buffers: [vertexBufferLayout],
      },
      fragment: {
        module: wireShader,
        entryPoint: 'fs_wire',
        targets: [{ format: this.gpuFormat }],
      },
      primitive: {
        topology: 'line-list',
        cullMode: 'none',
      },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less-equal',
      },
    });

    // Uniform Buffers
    const usageUniformDst = (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.UNIFORM : 0x0040) |
                            (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.COPY_DST : 0x0008);

    this.gpuCameraBuffer = device.createBuffer({
      size: 80,
      usage: usageUniformDst,
    });
    this.gpuEnvBuffer = device.createBuffer({
      size: 16,
      usage: usageUniformDst,
    });
    this.gpuLightsBuffer = device.createBuffer({
      size: 768,
      usage: usageUniformDst,
    });

    this.gpuFrameBindGroup = device.createBindGroup({
      layout: frameLayout,
      entries: [
        { binding: 0, resource: { buffer: this.gpuCameraBuffer } },
        { binding: 1, resource: { buffer: this.gpuEnvBuffer } },
      ],
    });

    this.gpuLightsBindGroup = device.createBindGroup({
      layout: lightsLayout,
      entries: [{ binding: 0, resource: { buffer: this.gpuLightsBuffer } }],
    });
  }

  private ensureDepthTexture(): void {
    if (!this.isWebGpu || !this.gpuDevice) return;
    const width = Math.max(1, this.canvas.width);
    const height = Math.max(1, this.canvas.height);
    if (
      !this.gpuDepthTexture ||
      this.gpuDepthTexture.width !== width ||
      this.gpuDepthTexture.height !== height
    ) {
      if (this.gpuDepthTexture) this.gpuDepthTexture.destroy();
      this.gpuDepthTexture = this.gpuDevice.createTexture({
        size: [width, height],
        format: 'depth24plus',
        usage: (typeof GPUTextureUsage !== 'undefined' ? GPUTextureUsage.RENDER_ATTACHMENT : 0x10),
      });
    }
  }

  // =========================================================================
  // WebGL2 Setup (Fallback)
  // =========================================================================

  private setupWebGL2Pipeline(): void {
    const gl = this.canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!gl) {
      console.error('Neither WebGPU nor WebGL2 is available in this environment');
      return;
    }
    this.gl = gl;

    const compileShader = (src: string, type: number): WebGLShader => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(`Shader compile error: ${gl.getShaderInfoLog(s)}`);
      }
      return s;
    };

    const createProg = (vsSrc: string, fsSrc: string): WebGLProgram => {
      const p = gl.createProgram()!;
      gl.attachShader(p, compileShader(vsSrc, gl.VERTEX_SHADER));
      gl.attachShader(p, compileShader(fsSrc, gl.FRAGMENT_SHADER));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error(`Program link error: ${gl.getProgramInfoLog(p)}`);
      }
      return p;
    };

    this.glPbrProgram = createProg(VIZDL_PBR_GLSL_VS, VIZDL_PBR_GLSL_FS);
    this.glWireProgram = createProg(VIZDL_PBR_GLSL_VS, VIZDL_WIREFRAME_GLSL_FS);

    this.glVao = gl.createVertexArray();
    this.glVertexBuffer = gl.createBuffer();
    this.glIndexBuffer = gl.createBuffer();
  }

  // =========================================================================
  // Public Interface
  // =========================================================================

  public static createPhysicalMaterial(
    appearance?: AppearanceConfig,
    _hasVertexColors: boolean = false,
    _isMatPreview: boolean = false
  ): GpuMaterial {
    return GpuMaterial.fromAppearance(appearance);
  }

  public updateMesh(
    buffers: MeshBuffers,
    appearance?: AppearanceConfig,
    isMaterial: boolean = false
  ): void {
    this.currentBuffers = buffers;
    this.currentAppearance = appearance;
    this.isMaterialPreviewMode = isMaterial;

    if (!buffers || buffers.vertexCount === 0) {
      return;
    }

    // Resolve material groups
    if (buffers.groups && buffers.groups.length > 0) {
      this.currentMaterials = buffers.groups.map(g =>
        GpuMaterial.fromAppearance(g.appearance || appearance)
      );
    } else {
      this.currentMaterials = [GpuMaterial.fromAppearance(appearance)];
    }

    if (this.isGpuReady) {
      this.uploadMesh(buffers);
      this.renderFrame();
    }
  }

  private uploadMesh(buffers: MeshBuffers): void {
    if (this.isWebGpu && this.gpuDevice) {
      this.uploadWebGpuMesh(buffers);
    } else if (this.gl) {
      this.uploadWebGL2Mesh(buffers);
    }
  }

  private uploadWebGpuMesh(buffers: MeshBuffers): void {
    const device = this.gpuDevice;
    const vertexData = interleaveVertices(buffers);

    const usageVertexDst = (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.VERTEX : 0x0020) |
                           (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.COPY_DST : 0x0008);
    const usageIndexDst = (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.INDEX : 0x0010) |
                          (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.COPY_DST : 0x0008);
    const usageUniformDst = (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.UNIFORM : 0x0040) |
                            (typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.COPY_DST : 0x0008);

    if (this.gpuVertexBuffer) this.gpuVertexBuffer.destroy();
    this.gpuVertexBuffer = device.createBuffer({
      size: Math.max(48, vertexData.byteLength),
      usage: usageVertexDst,
    });
    device.queue.writeBuffer(this.gpuVertexBuffer, 0, vertexData);

    let indices = buffers.indices;
    if (this.isWireframe) {
      indices = this.buildWireframeIndices(buffers.indices);
    }

    if (this.gpuIndexBuffer) this.gpuIndexBuffer.destroy();
    this.gpuIndexBuffer = device.createBuffer({
      size: Math.max(4, indices.byteLength),
      usage: usageIndexDst,
    });
    device.queue.writeBuffer(this.gpuIndexBuffer, 0, indices);

    // Upload Material Uniform Buffers
    for (const buf of this.gpuMaterialBuffers) buf.destroy();
    this.gpuMaterialBuffers = [];
    this.gpuMaterialBindGroups = [];

    const matLayout = this.gpuPbrPipeline.getBindGroupLayout(1);
    for (const mat of this.currentMaterials) {
      const matBuf = device.createBuffer({
        size: 64,
        usage: usageUniformDst,
      });
      device.queue.writeBuffer(matBuf, 0, mat.toUniform());
      this.gpuMaterialBuffers.push(matBuf);

      const bindGroup = device.createBindGroup({
        layout: matLayout,
        entries: [{ binding: 0, resource: { buffer: matBuf } }],
      });
      this.gpuMaterialBindGroups.push(bindGroup);
    }
  }

  private uploadWebGL2Mesh(buffers: MeshBuffers): void {
    const gl = this.gl;
    if (!gl) return;

    const vertexData = interleaveVertices(buffers);
    gl.bindVertexArray(this.glVao);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.glVertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.DYNAMIC_DRAW);

    // Stride = 48 bytes (12 floats)
    // 0: position (Float32x3)
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);

    // 1: normal (Float32x3)
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);

    // 2: uv (Float32x2)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 48, 24);

    // 3: color (Float32x3)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 48, 32);

    let indices = buffers.indices;
    if (this.isWireframe) {
      indices = this.buildWireframeIndices(buffers.indices);
    }

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.glIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);

    gl.bindVertexArray(null);
  }

  private buildWireframeIndices(triIndices: Uint32Array): Uint32Array {
    const lines = new Uint32Array(triIndices.length * 2);
    let out = 0;
    for (let i = 0; i < triIndices.length; i += 3) {
      const a = triIndices[i], b = triIndices[i + 1], c = triIndices[i + 2];
      lines[out++] = a; lines[out++] = b;
      lines[out++] = b; lines[out++] = c;
      lines[out++] = c; lines[out++] = a;
    }
    return lines;
  }

  private uploadLights(): void {
    if (this.isWebGpu && this.gpuDevice) {
      this.gpuDevice.queue.writeBuffer(this.gpuLightsBuffer, 0, this.lightsUniform.toUniform());
      this.gpuDevice.queue.writeBuffer(this.gpuEnvBuffer, 0, this.environmentUniform.toUniform());
    }
  }

  public updateLights(
    explicitLights?: LightDefinition[],
    excitedLights?: LightDefinition[],
    includeStudioFallback: boolean = false
  ): void {
    const gpuLights: GpuLight[] = [];

    const addLightDef = (ld: LightDefinition) => {
      if (ld.type === 'ambient') {
        const parsedCol = ld.color ? VmlEngine.parseColorToRgb(ld.color) : [1.0, 1.0, 1.0];
        const intensity = ld.intensity !== undefined ? ld.intensity : 1.0;
        this.environmentUniform.ambientLight = [
          (parsedCol[0] ?? 1.0) * intensity,
          (parsedCol[1] ?? 1.0) * intensity,
          (parsedCol[2] ?? 1.0) * intensity,
        ];
        return;
      }

      const pos: [number, number, number] = ld.position ? [ld.position[0], ld.position[1], ld.position[2]] : [10.0, 20.0, 30.0];
      const parsedCol = ld.color ? VmlEngine.parseColorToRgb(ld.color) : [1.0, 1.0, 1.0];
      const col: [number, number, number] = [parsedCol[0] ?? 1.0, parsedCol[1] ?? 1.0, parsedCol[2] ?? 1.0];
      const intensity = ld.intensity !== undefined ? ld.intensity : 1.0;
      let lightType = 0;
      if (ld.type === 'point') lightType = 1;
      else if (ld.type === 'spot') lightType = 2;

      let dir: [number, number, number] = [-0.5, -1.0, -0.5];
      if (ld.direction) {
        dir = [ld.direction[0], ld.direction[1], ld.direction[2]];
      } else if (ld.target && ld.position) {
        dir = [ld.target[0] - ld.position[0], ld.target[1] - ld.position[1], ld.target[2] - ld.position[2]];
      }

      gpuLights.push(new GpuLight({
        position: pos,
        lightType,
        color: col,
        intensity,
        direction: dir,
      }));
    };

    const studioLights: GpuLight[] = [
      new GpuLight({
        position: [15.0, 25.0, 20.0],
        lightType: 0,
        color: [1.0, 1.0, 1.0],
        intensity: 2.4,
        direction: [-0.55, -0.75, -0.35],
      }),
      new GpuLight({
        position: [-20.0, 15.0, 15.0],
        lightType: 0,
        color: [1.0, 1.0, 1.0],
        intensity: 1.5,
        direction: [0.65, -0.45, -0.35],
      }),
      new GpuLight({
        position: [0.0, 20.0, -25.0],
        lightType: 0,
        color: [1.0, 1.0, 1.0],
        intensity: 1.6,
        direction: [0.0, -0.55, 0.83],
      }),
    ];

    if (includeStudioFallback) {
      for (const sl of studioLights) gpuLights.push(sl);
    }
    if (explicitLights && explicitLights.length > 0) {
      for (const l of explicitLights) addLightDef(l);
    }
    if (excitedLights && excitedLights.length > 0) {
      for (const l of excitedLights) addLightDef(l);
    }

    if (gpuLights.length === 0) {
      for (const sl of studioLights) gpuLights.push(sl);
    }

    this.lightsUniform = new LightsUniform(gpuLights);
    this.environmentUniform.numLights = Math.min(gpuLights.length, 16);

    if (this.isGpuReady) {
      this.uploadLights();
      this.renderFrame();
    }
  }

  public setMaterialPreviewLighting(extraLights?: LightDefinition[]): void {
    this.environmentUniform.ambientLight = [0.55, 0.55, 0.55];
    this.updateLights(undefined, extraLights, true);
  }

  public toggleWireframe(): boolean {
    this.isWireframe = !this.isWireframe;
    if (this.currentBuffers && this.isGpuReady) {
      this.uploadMesh(this.currentBuffers);
    }
    this.renderFrame();
    return this.isWireframe;
  }

  public toggleAutoRotate(): boolean {
    this.autoRotate = !this.autoRotate;
    return this.autoRotate;
  }

  public getCurrentMesh(): any {
    if (!this.currentBuffers) return null;
    return {
      buffers: this.currentBuffers,
      boundingBox: computeBoundingBox(this.currentBuffers.positions),
    };
  }

  public fitCameraToObject(meshOrBuffers?: any): void {
    const buffers = meshOrBuffers?.buffers || meshOrBuffers || this.currentBuffers;
    if (!buffers || !buffers.positions || buffers.positions.length === 0) return;
    const box = computeBoundingBox(buffers.positions);
    this.controller.fitToBounds(box);
    this.renderFrame();
  }

  public setCameraPosition(eye: [number, number, number], target?: [number, number, number], fovyDeg?: number): void {
    this.camera.eye = [...eye];
    if (target) this.camera.target = [...target];
    if (fovyDeg !== undefined) this.camera.fovy = (fovyDeg * Math.PI) / 180;
    this.controller.syncFromCamera();
    this.renderFrame();
  }

  public resize(container?: HTMLElement): void {
    const el = container || this.container;
    const width = Math.max(1, el.clientWidth || 800);
    const height = Math.max(1, el.clientHeight || 600);
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.camera.aspect = width / height;

    if (this.isWebGpu && this.gpuDevice) {
      this.ensureDepthTexture();
    } else if (this.gl) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    this.renderFrame();
  }

  // =========================================================================
  // Rendering Loop
  // =========================================================================

  private startAnimationLoop(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    const loop = () => {
      if (this.autoRotate) {
        this.controller.azimuth += 0.008;
        this.controller.updateCamera();
      }
      this.renderFrame();
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  public renderFrame(): void {
    if (!this.isGpuReady || !this.currentBuffers || this.currentBuffers.vertexCount === 0) return;

    if (this.isWebGpu && this.gpuDevice) {
      this.renderWebGpu();
    } else if (this.gl) {
      this.renderWebGL2();
    }
  }

  private renderWebGpu(): void {
    const device = this.gpuDevice;
    if (!device || !this.gpuVertexBuffer || !this.gpuIndexBuffer) return;
    this.ensureDepthTexture();
    if (!this.gpuDepthTexture) return;

    const queue = device.queue;

    // Update Camera Uniform
    queue.writeBuffer(this.gpuCameraBuffer, 0, this.camera.toUniform(true));

    const commandEncoder = device.createCommandEncoder();
    const textureView = this.gpuContext.getCurrentTexture().createView();

    const passEncoder = commandEncoder.beginRenderPass({
      colorAttachments: [
        {
          view: textureView,
          clearValue: { r: 0.094, g: 0.125, b: 0.184, a: 1.0 }, // #18202f
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.gpuDepthTexture.createView(),
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });

    if (this.isWireframe) {
      passEncoder.setPipeline(this.gpuWirePipeline);
      passEncoder.setBindGroup(0, this.gpuFrameBindGroup);
      passEncoder.setVertexBuffer(0, this.gpuVertexBuffer);
      passEncoder.setIndexBuffer(this.gpuIndexBuffer, 'uint32');
      const count = this.currentBuffers.indices.length * 2;
      passEncoder.drawIndexed(count, 1, 0, 0, 0);
    } else {
      if (this.gpuMaterialBindGroups.length === 0) {
        passEncoder.end();
        queue.submit([commandEncoder.finish()]);
        return;
      }

      passEncoder.setPipeline(this.gpuPbrPipeline);
      passEncoder.setBindGroup(0, this.gpuFrameBindGroup);
      passEncoder.setBindGroup(2, this.gpuLightsBindGroup);
      passEncoder.setVertexBuffer(0, this.gpuVertexBuffer);
      passEncoder.setIndexBuffer(this.gpuIndexBuffer, 'uint32');

      const groups = this.currentBuffers.groups;
      if (groups && groups.length > 0) {
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i];
          const bindGroup = this.gpuMaterialBindGroups[i] || this.gpuMaterialBindGroups[0];
          if (bindGroup) {
            passEncoder.setBindGroup(1, bindGroup);
            passEncoder.drawIndexed(g.count, 1, g.start, 0, 0);
          }
        }
      } else {
        const bindGroup = this.gpuMaterialBindGroups[0];
        if (bindGroup) {
          passEncoder.setBindGroup(1, bindGroup);
          passEncoder.drawIndexed(this.currentBuffers.indexCount, 1, 0, 0, 0);
        }
      }
    }

    passEncoder.end();
    queue.submit([commandEncoder.finish()]);
  }

  private renderWebGL2(): void {
    const gl = this.gl;
    if (!gl || !this.currentBuffers || this.currentBuffers.vertexCount === 0) return;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0.094, 0.125, 0.184, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.bindVertexArray(this.glVao);

    const program = this.isWireframe ? this.glWireProgram! : this.glPbrProgram!;
    gl.useProgram(program);

    // Uniform: Camera View-Projection
    const vpLoc = gl.getUniformLocation(program, 'u_view_proj');
    if (vpLoc) {
      gl.uniformMatrix4fv(vpLoc, false, this.camera.buildViewProjMatrix(false));
    }

    if (this.isWireframe) {
      const lineCount = this.currentBuffers.indices.length * 2;
      gl.drawElements(gl.LINES, lineCount, gl.UNSIGNED_INT, 0);
    } else {
      // Uniforms: Camera Pos, Ambient, Lights
      const camPosLoc = gl.getUniformLocation(program, 'u_camera_pos');
      if (camPosLoc) gl.uniform3fv(camPosLoc, this.camera.eye);

      const ambLoc = gl.getUniformLocation(program, 'u_ambient_light');
      if (ambLoc) gl.uniform3fv(ambLoc, this.environmentUniform.ambientLight);

      const numLightsLoc = gl.getUniformLocation(program, 'u_num_lights');
      if (numLightsLoc) gl.uniform1ui(numLightsLoc, this.environmentUniform.numLights);

      // Upload up to 16 lights
      for (let i = 0; i < Math.min(this.lightsUniform.lights.length, 16); i++) {
        const l = this.lightsUniform.lights[i];
        gl.uniform3fv(gl.getUniformLocation(program, `u_lights[${i}].position`), l.position);
        gl.uniform1ui(gl.getUniformLocation(program, `u_lights[${i}].light_type`), l.lightType);
        gl.uniform3fv(gl.getUniformLocation(program, `u_lights[${i}].color`), l.color);
        gl.uniform1f(gl.getUniformLocation(program, `u_lights[${i}].intensity`), l.intensity);
        gl.uniform3fv(gl.getUniformLocation(program, `u_lights[${i}].direction`), l.direction);
      }

      const groups = this.currentBuffers.groups;
      if (groups && groups.length > 0) {
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i];
          const mat = this.currentMaterials[i] || this.currentMaterials[0];
          this.bindGlMaterial(gl, program, mat);
          // start offset in bytes: start * 4 (uint32)
          gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, g.start * 4);
        }
      } else {
        const mat = this.currentMaterials[0];
        if (mat) this.bindGlMaterial(gl, program, mat);
        gl.drawElements(gl.TRIANGLES, this.currentBuffers.indexCount, gl.UNSIGNED_INT, 0);
      }
    }

    gl.bindVertexArray(null);
  }

  private bindGlMaterial(gl: WebGL2RenderingContext, program: WebGLProgram, mat?: GpuMaterial): void {
    if (!mat) return;
    gl.uniform3fv(gl.getUniformLocation(program, 'u_material.albedo'), mat.albedo);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.roughness'), mat.roughness);
    gl.uniform3fv(gl.getUniformLocation(program, 'u_material.emissive'), mat.emissive);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.excitation'), mat.excitation);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.plasma_energy'), mat.plasma_energy);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.damping'), mat.damping);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.eps_inf'), mat.eps_inf);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.energy_gap'), mat.energy_gap);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.scattering'), mat.scattering);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.transmission'), mat.transmission);
    gl.uniform1f(gl.getUniformLocation(program, 'u_material.opacity'), mat.opacity);
  }

  public dispose(): void {
    if (this.animFrameId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.detachControls) {
      this.detachControls();
    }

    if (this.isWebGpu && this.gpuDevice) {
      if (this.gpuVertexBuffer) this.gpuVertexBuffer.destroy();
      if (this.gpuIndexBuffer) this.gpuIndexBuffer.destroy();
      if (this.gpuDepthTexture) this.gpuDepthTexture.destroy();
      if (this.gpuCameraBuffer) this.gpuCameraBuffer.destroy();
      if (this.gpuEnvBuffer) this.gpuEnvBuffer.destroy();
      if (this.gpuLightsBuffer) this.gpuLightsBuffer.destroy();
      for (const b of this.gpuMaterialBuffers) b.destroy();
    } else if (this.gl) {
      const gl = this.gl;
      if (this.glVertexBuffer) gl.deleteBuffer(this.glVertexBuffer);
      if (this.glIndexBuffer) gl.deleteBuffer(this.glIndexBuffer);
      if (this.glVao) gl.deleteVertexArray(this.glVao);
      if (this.glPbrProgram) gl.deleteProgram(this.glPbrProgram);
      if (this.glWireProgram) gl.deleteProgram(this.glWireProgram);
    }
  }
}
