export interface Vector3D {
  x: number;
  y: number;
  z: number;
}

export interface PolyTerm {
  power: number;
  coeff: number;
}

export type PolynomialConfig = number | number[] | PolyTerm[];

export interface CurveSegment {
  start_point: [number, number, number];
  end_point?: [number, number, number];
  curvature: PolynomialConfig;
}

export interface CurveDefinition {
  start_point?: [number, number, number];
  end_point?: [number, number, number];
  curvature?: PolynomialConfig;
  curves?: CurveSegment[];
}

export type ProfileReference = string | CurveDefinition;

export type PathMode = 'sweep' | 'revolve' | 'revolute';

export type ScaleConfig = number | [number, number, number];

export interface PathDefinition {
  mode?: PathMode;

  // Sweep Mode Properties
  start_point?: [number, number, number];
  end_point?: [number, number, number];
  curvature?: PolynomialConfig;
  scale_profile?: PolynomialConfig;

  // Revolute / Revolve Mode Properties: axis ("origin" | "centroid" | "x" | "y" | "z"), tiltAngle/tilt_angle (deg), offset (signed dist), traceAngle/trace_angle/angle (deg)
  axis?: string;
  tiltAngle?: number;
  tilt_angle?: number;
  offset?: number;
  traceAngle?: number;
  trace_angle?: number;
  angle?: number;
}

export type ColorValue = string | [number, number, number] | number[];

export interface AppearanceConfig {
  plasma_energy?: number;     // Free-electron plasma energy (hbar * omega_p) in eV (>= 0.0)
  electron_damping?: number;  // Electronic collision rate (hbar * gamma) in eV (>= 0.0)
  refractive_index?: number;  // High-frequency bound-electron refractive index (>= 1.0; squared internally to eps_inf = n^2)
  energy_gap?: number;        // Interband / absorption onset energy (E_g) in eV (>= 0.0)
  bandgap?: number;           // Alias for energy_gap
  roughness?: number;         // Microfacet RMS slope alpha [0.0, 1.0]
  scattering?: number;        // Bulk volumetric scattering coefficient (sigma_s) in m^-1 (>= 0.0)
  excitation?: number;        // Electronic excitation fraction [0.0, 1.0]
  color?: ColorValue;
  smoothness?: number;
  reflectivity?: number;
  reflection?: number;
  transmission?: number;
  absorption?: number;
  ior?: number;
  refraction?: number;
  opacity?: number;
  material?: string;
  wireframe?: boolean;
}

export interface MaterialDefinition {
  name?: string;
  description?: string;
  plasma_energy?: number;     // Free-electron plasma energy (hbar * omega_p) in eV (>= 0.0)
  electron_damping?: number;  // Electronic collision rate (hbar * gamma) in eV (>= 0.0)
  refractive_index?: number;  // High-frequency bound-electron refractive index (>= 1.0; squared internally to eps_inf = n^2)
  energy_gap?: number;        // Interband / absorption onset energy (E_g) in eV (>= 0.0)
  bandgap?: number;           // Alias for energy_gap
  roughness?: number;         // Microfacet RMS slope alpha [0.0, 1.0]
  scattering?: number;        // Bulk volumetric scattering coefficient (sigma_s) in m^-1 (>= 0.0)
  excitation?: number;        // Electronic excitation fraction [0.0, 1.0]
  color?: ColorValue;         // Optional pigment or alloy hue
}

export interface CapsConfig {
  start?: boolean;
  end?: boolean;
}

export interface MeshDefinition {
  name?: string;
  profile?: ProfileReference;
  surface?: ProfileReference;
  path: PathDefinition;
  scale_profile?: PolynomialConfig;
  caps?: CapsConfig;
  transform_position?: [number, number, number];
  transform_rotation?: [number, number, number];
  transform_scale?: ScaleConfig;
  material?: string;
  color?: ColorValue;
  appearance?: AppearanceConfig;
}

export interface ObjectComponent {
  mesh: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: ScaleConfig;
  material?: string;
  color?: ColorValue;
  appearance?: AppearanceConfig;
}

export interface VmlObjectDefinition {
  name: string;
  description?: string;
  components?: ObjectComponent[];
  meshes?: MeshDefinition[];
  material?: string;
  color?: ColorValue;
  appearance?: AppearanceConfig;
  profile?: ProfileReference;
  surface?: ProfileReference;
  path?: PathDefinition;
  scale_profile?: PolynomialConfig;
  caps?: CapsConfig;

  // Single profile curve fields for shorthand definitions
  start_point?: [number, number, number];
  end_point?: [number, number, number];
  curvature?: PolynomialConfig;
  curves?: CurveSegment[];
}

// 3D Orientation represented by 3 planar rotations: XY, YZ, XZ plane rotations
export interface PlanarRotations {
  xy?: number; // Rotation in XY plane (around Z axis, in degrees)
  yz?: number; // Rotation in YZ plane (around X axis, in degrees)
  xz?: number; // Rotation in XZ plane (around Y axis, in degrees)
}

export type PlanarOrientation = [number, number, number] | PlanarRotations;

export type LightType = 'directional' | 'point' | 'spot' | 'ambient' | 'hemisphere';

export interface LightDefinition {
  name?: string;
  description?: string;
  type?: LightType;
  color?: ColorValue;
  intensity?: number;
  position?: [number, number, number];
  target?: [number, number, number];
  direction?: [number, number, number];
  distance?: number;
  decay?: number;
  angle?: number; // Spot beam angle in degrees
  penumbra?: number;
  ground_color?: ColorValue; // For hemisphere light
  cast_shadow?: boolean;
  lights?: LightDefinition[]; // Multi-light rigs
}

export type SceneLightRef = string | LightDefinition;

export interface MotionConfig {
  path?: string;
  timing?: string;
  mode?: string;
  axis?: string;
  angle?: number;
  offset?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number];
  angular_velocity?: [number, number, number];
}

export interface MorphConfig {
  target_object: string;
  timing?: string;
}

export interface ExcitationAnimConfig {
  start: number;
  peak?: number;
  end: number;
  timing?: string;
}

export interface CameraAnimConfig {
  path?: string;
  target_path?: string;
  target?: [number, number, number];
  timing?: string;
  fov_start?: number;
  fov_end?: number;
}

export interface AnimationDefinition {
  name: string;
  description?: string;
  duration: number;
  loop_anim?: boolean;
  motion?: MotionConfig;
  morph?: MorphConfig;
  excitation?: ExcitationAnimConfig;
  camera?: CameraAnimConfig;
}

export interface SceneCameraRef {
  position?: [number, number, number];
  target?: [number, number, number];
  fov?: number;
  animation?: string;
}

export interface SceneObjectRef {
  object: string;
  position?: [number, number, number];
  orientation?: PlanarOrientation;
  scale?: ScaleConfig;
  color?: ColorValue;
  appearance?: AppearanceConfig;
  animation?: string;
  start_time?: number;
  end_time?: number;
  loop_anim?: boolean;
}

export interface VmlSceneDefinition {
  name: string;
  description?: string;
  duration?: number;
  fps?: number;
  loop_scene?: boolean;
  camera?: SceneCameraRef;
  objects: SceneObjectRef[];
  lights?: SceneLightRef[];
}

export interface EvaluatedCurvePoint {
  position: Vector3D;
  tangent: Vector3D;
  normal: Vector3D;
  binormal: Vector3D;
  s: number;
}

export interface EvaluatedCurve {
  points: EvaluatedCurvePoint[];
  totalLength: number;
  isClosed: boolean;
}

export interface MeshGroup {
  start: number;
  count: number;
  appearance?: AppearanceConfig;
}

export interface MeshBuffers {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors?: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  groups?: MeshGroup[];
}
