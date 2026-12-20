/**
 * GpuOptics (VizDL v1.1 7-Parameter Analytic Material Model)
 *
 * First-principles GPU uniform structures and vertex layouts matching
 * VizDL's WebGPU WGSL physical optics shader and Rust core engine byte-for-byte.
 */

import { AppearanceConfig, MeshBuffers } from '../types/geometry';
import {
  SRGB_GAMMA,
  SRGB_LINEAR_SLOPE,
  SRGB_OFFSET,
  SRGB_TO_LINEAR_THRESHOLD,
} from './PhysicalConstants';
import { VmlEngine } from './VmlEngine';

/**
 * IEC 61966-2-1 standard transfer curve: sRGB [0.0, 1.0] to Linear-sRGB [0.0, 1.0]
 * Matches Rust `vml_core::optics::srgb_to_linear`.
 */
export function srgbToLinear(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  if (clamped <= SRGB_TO_LINEAR_THRESHOLD) {
    return clamped / SRGB_LINEAR_SLOPE;
  }
  return Math.pow((clamped + SRGB_OFFSET) / (1.0 + SRGB_OFFSET), SRGB_GAMMA);
}

/**
 * Converts an sRGB color triplet [r, g, b] to Linear-sRGB.
 * Matches Rust `vml_core::optics::srgb_triplet_to_linear`.
 */
export function srgbTripletToLinear(rgb: [number, number, number]): [number, number, number] {
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
}

export interface GpuMaterialParams {
  albedo?: [number, number, number];
  roughness?: number;
  emissive?: [number, number, number];
  excitation?: number;
  plasma_energy?: number;
  damping?: number;
  eps_inf?: number;
  energy_gap?: number;
  scattering?: number;
  transmission?: number;
  opacity?: number;
}

/**
 * GPU representation of a VizDL v1.1 7-parameter physical material.
 * Size: 64 bytes (16 floats, std140/WGSL aligned).
 */
export class GpuMaterial {
  public albedo: [number, number, number] = [0.506, 0.549, 0.973];
  public roughness: number = 0.35;
  public emissive: [number, number, number] = [0.0, 0.0, 0.0];
  public excitation: number = 0.0;
  public plasma_energy: number = 0.0;
  public damping: number = 0.0;
  public eps_inf: number = 2.25;
  public energy_gap: number = 9.0;
  public scattering: number = 0.0;
  public transmission: number = 0.96;
  public opacity: number = 0.04;

  // Derived convenience getters for UI inspection & tests
  public get color(): { getHexString: () => string; r: number; g: number; b: number } {
    const r = this.albedo[0], g = this.albedo[1], b = this.albedo[2];
    const hex = (
      (Math.round(r * 255) << 16) |
      (Math.round(g * 255) << 8) |
      Math.round(b * 255)
    ).toString(16).padStart(6, '0');
    return { getHexString: () => hex, r, g, b };
  }

  public get emissiveColor(): { getHexString: () => string; r: number; g: number; b: number } {
    const r = this.emissive[0], g = this.emissive[1], b = this.emissive[2];
    const hex = (
      (Math.round(r * 255) << 16) |
      (Math.round(g * 255) << 8) |
      Math.round(b * 255)
    ).toString(16).padStart(6, '0');
    return { getHexString: () => hex, r, g, b };
  }

  public get emissiveIntensity(): number {
    return this.excitation * 4.0;
  }

  public get specularColor(): { getHexString: () => string; r: number; g: number; b: number } {
    return { getHexString: () => 'ffffff', r: 1, g: 1, b: 1 };
  }

  public get transparent(): boolean {
    return this.transmission > 0.01 || this.opacity < 0.999;
  }

  public get isConductor(): boolean {
    return this.plasma_energy > 0.0;
  }

  public get ior(): number {
    return Math.sqrt(Math.max(1.0, this.eps_inf));
  }

  public get vertexColors(): boolean {
    return false;
  }

  constructor(params?: GpuMaterialParams) {
    if (params) {
      if (params.albedo) this.albedo = [...params.albedo];
      if (params.roughness !== undefined) this.roughness = params.roughness;
      if (params.emissive) this.emissive = [...params.emissive];
      if (params.excitation !== undefined) this.excitation = params.excitation;
      if (params.plasma_energy !== undefined) this.plasma_energy = Math.max(0.0, params.plasma_energy);
      if (params.damping !== undefined) this.damping = Math.max(0.0, params.damping);
      if (params.eps_inf !== undefined) this.eps_inf = Math.max(1.0, params.eps_inf);
      if (params.energy_gap !== undefined) this.energy_gap = Math.max(0.0, params.energy_gap);
      if (params.scattering !== undefined) this.scattering = Math.max(0.0, params.scattering);
      if (params.transmission !== undefined) this.transmission = params.transmission;
      if (params.opacity !== undefined) this.opacity = params.opacity;
    }
  }

  /**
   * Resolves a physical AppearanceConfig into a physical GpuMaterial.
   */
  public static fromAppearance(appearance?: AppearanceConfig): GpuMaterial {
    const optical = VmlEngine.resolveOpticalProperties(appearance);
    // Strict Linear-sRGB parity with Rust `vml_core::optics::GpuMaterial::from_config`
    const albedo = srgbTripletToLinear(optical.colorRgb);

    let emissive: [number, number, number] = [0.0, 0.0, 0.0];
    if (optical.excitation > 0) {
      emissive = [
        albedo[0] * optical.excitation * 4.0,
        albedo[1] * optical.excitation * 4.0,
        albedo[2] * optical.excitation * 4.0,
      ];
    }

    return new GpuMaterial({
      albedo,
      roughness: optical.roughness,
      emissive,
      excitation: optical.excitation,
      plasma_energy: typeof appearance?.plasma_energy === 'number' ? appearance.plasma_energy : 0.0,
      damping: typeof appearance?.electron_damping === 'number' ? appearance.electron_damping : 0.0,
      eps_inf: typeof appearance?.refractive_index === 'number' ? Math.max(1.0, appearance.refractive_index) ** 2 : 2.25,
      energy_gap: typeof appearance?.energy_gap === 'number'
        ? appearance.energy_gap
        : (typeof appearance?.bandgap === 'number' ? appearance.bandgap : 9.0),
      scattering: typeof appearance?.scattering === 'number' ? appearance.scattering : 0.0,
      transmission: optical.transmission,
      opacity: optical.opacity,
    });
  }

  /**
   * Serializes into a 64-byte Float32Array matching WGSL struct GpuMaterial:
   *   albedo: vec3<f32>, roughness: f32,
   *   emissive: vec3<f32>, excitation: f32,
   *   plasma_energy: f32, damping: f32, eps_inf: f32, energy_gap: f32,
   *   scattering: f32, transmission: f32, opacity: f32, _pad1: f32,
   */
  public toUniform(): Float32Array {
    const buf = new Float32Array(16);
    buf[0] = this.albedo[0];
    buf[1] = this.albedo[1];
    buf[2] = this.albedo[2];
    buf[3] = this.roughness;

    buf[4] = this.emissive[0];
    buf[5] = this.emissive[1];
    buf[6] = this.emissive[2];
    buf[7] = this.excitation;

    buf[8] = this.plasma_energy;
    buf[9] = this.damping;
    buf[10] = this.eps_inf;
    buf[11] = this.energy_gap;

    buf[12] = this.scattering;
    buf[13] = this.transmission;
    buf[14] = this.opacity;
    buf[15] = 0.0;

    return buf;
  }
}

/**
 * GPU representation of a light source.
 * Size: 48 bytes (12 floats, std140/WGSL aligned).
 */
export class GpuLight {
  public position: [number, number, number] = [10.0, 20.0, 30.0];
  public lightType: number = 0; // 0 = Directional, 1 = Point, 2 = Spot
  public color: [number, number, number] = [1.0, 1.0, 1.0];
  public intensity: number = 1.0;
  public direction: [number, number, number] = [-0.5, -1.0, -0.5];

  constructor(options?: Partial<GpuLight>) {
    if (options) {
      if (options.position) this.position = [...options.position];
      if (options.lightType !== undefined) this.lightType = options.lightType;
      if (options.color) this.color = [...options.color];
      if (options.intensity !== undefined) this.intensity = options.intensity;
      if (options.direction) this.direction = [...options.direction];
    }
  }

  public toUniform(): Float32Array {
    const buf = new Float32Array(12);
    buf[0] = this.position[0];
    buf[1] = this.position[1];
    buf[2] = this.position[2];
    new Uint32Array(buf.buffer, 12, 1)[0] = this.lightType;

    buf[4] = this.color[0];
    buf[5] = this.color[1];
    buf[6] = this.color[2];
    buf[7] = this.intensity;

    buf[8] = this.direction[0];
    buf[9] = this.direction[1];
    buf[10] = this.direction[2];
    buf[11] = 0.0;

    return buf;
  }
}

/**
 * Environment uniform matching WGSL struct EnvironmentUniform (16 bytes).
 */
export class EnvironmentUniform {
  public ambientLight: [number, number, number] = [0.25, 0.25, 0.25];
  public numLights: number = 0;

  constructor(ambientLight: [number, number, number] = [0.25, 0.25, 0.25], numLights: number = 0) {
    this.ambientLight = [...ambientLight];
    this.numLights = numLights;
  }

  public toUniform(): Float32Array {
    const buf = new Float32Array(4);
    buf[0] = this.ambientLight[0];
    buf[1] = this.ambientLight[1];
    buf[2] = this.ambientLight[2];
    new Uint32Array(buf.buffer, 12, 1)[0] = this.numLights;
    return buf;
  }
}

/**
 * Array of up to 16 GPU lights matching WGSL struct LightsUniform (768 bytes).
 */
export class LightsUniform {
  public lights: GpuLight[] = [];

  constructor(lights: GpuLight[] = []) {
    this.lights = lights.slice(0, 16);
  }

  public toUniform(): Float32Array {
    const buf = new Float32Array(16 * 12);
    for (let i = 0; i < Math.min(this.lights.length, 16); i++) {
      buf.set(this.lights[i].toUniform(), i * 12);
    }
    return buf;
  }
}

/**
 * Interleaves separate vertex arrays from MeshBuffers into a single 48-byte stride Float32Array.
 * Matches Rust `vml_core::render::vertex::Vertex` byte-for-byte.
 */
export function interleaveVertices(buffers: MeshBuffers): Float32Array {
  const count = buffers.vertexCount;
  const out = new Float32Array(count * 12);
  const pos = buffers.positions;
  const norm = buffers.normals;
  const uv = buffers.uvs;
  const col = buffers.colors;

  for (let i = 0; i < count; i++) {
    const o = i * 12;
    const p = i * 3;
    const u = i * 2;

    out[o + 0] = pos[p + 0] || 0;
    out[o + 1] = pos[p + 1] || 0;
    out[o + 2] = pos[p + 2] || 0;

    out[o + 3] = norm ? (norm[p + 0] ?? 0) : 0;
    out[o + 4] = norm ? (norm[p + 1] ?? 1) : 1;
    out[o + 5] = norm ? (norm[p + 2] ?? 0) : 0;

    out[o + 6] = uv ? (uv[u + 0] ?? 0) : 0;
    out[o + 7] = uv ? (uv[u + 1] ?? 0) : 0;

    out[o + 8] = col ? (col[p + 0] ?? 1) : 1;
    out[o + 9] = col ? (col[p + 1] ?? 1) : 1;
    out[o + 10] = col ? (col[p + 2] ?? 1) : 1;
    out[o + 11] = 0.0;
  }

  return out;
}
