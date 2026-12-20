import {
  AppearanceConfig,
  ColorValue,
  CurveDefinition,
  CurveSegment,
  EvaluatedCurve,
  EvaluatedCurvePoint,
  LightDefinition,
  LightType,
  MaterialDefinition,
  MeshBuffers,
  MeshDefinition,
  MeshGroup,
  PlanarOrientation,
  AnimationDefinition,
  CameraAnimConfig,
  ExcitationAnimConfig,
  MorphConfig,
  MotionConfig,
  PolynomialConfig,
  ProfileReference,
  SceneLightRef,
  VmlObjectDefinition,
  VmlSceneDefinition,
} from '../types/geometry';
import { Bivector3D, ComplexGA, Motor3D, Rotor3D } from './GeometricAlgebra';
import {
  VisualConfig,
  VISIBLE_RGB_PHOTON_ENERGIES_EV,
  circularChordSagittaClamped,
} from './VisualConfig';

export const DEFAULT_COLOR: [number, number, number] = [0.506, 0.549, 0.973]; // #818cf8

export class Polynomial {
  private readonly coeffs: number[];

  constructor(coeffs: number[]) {
    this.coeffs = coeffs.length === 0 ? [0] : coeffs;
  }

  public static fromConfig(config: PolynomialConfig): Polynomial {
    if (typeof config === 'number') {
      return new Polynomial([config]);
    } else if (Array.isArray(config)) {
      if (config.length > 0 && typeof config[0] === 'object' && 'power' in config[0]) {
        const terms = config as { power: number; coeff: number }[];
        const maxPower = Math.max(...terms.map((t) => t.power), 0);
        const coeffs = new Array(maxPower + 1).fill(0);
        for (const t of terms) {
          coeffs[t.power] += t.coeff;
        }
        return new Polynomial(coeffs);
      } else {
        return new Polynomial(config as number[]);
      }
    }
    return new Polynomial([0]);
  }

  public hasHigherOrderTerms(): boolean {
    for (let i = 1; i < this.coeffs.length; i++) {
      if (Math.abs(this.coeffs[i]) > 1e-12) return true;
    }
    return false;
  }

  public integrateIndefinite(): Polynomial {
    const newCoeffs: number[] = [0];
    for (let i = 0; i < this.coeffs.length; i++) {
      newCoeffs.push(this.coeffs[i] / (i + 1));
    }
    return new Polynomial(newCoeffs);
  }

  public eval(s: number): number {
    let sum = 0;
    let sPower = 1;
    for (const a of this.coeffs) {
      sum += a * sPower;
      sPower *= s;
    }
    return sum;
  }
}

export interface OpticalProperties {
  colorRgb: [number, number, number];
  roughness: number;
  smoothness: number;
  reflectivity: number;
  transmission: number;
  absorption: number;
  ior: number;
  opacity: number;
  excitation: number;
}

export class VmlEngine {
  public static materialToAppearance(mat?: MaterialDefinition, _config: VisualConfig = VisualConfig.getActiveConfig()): AppearanceConfig | undefined {
    if (!mat) return undefined;
    const optical = this.resolveOpticalProperties(mat, _config);
    return {
      plasma_energy: typeof mat.plasma_energy === 'number' ? Math.max(0.0, mat.plasma_energy) : 0.0,
      electron_damping: typeof mat.electron_damping === 'number' ? Math.max(0.0, mat.electron_damping) : 0.0,
      refractive_index: typeof mat.refractive_index === 'number' ? Math.max(1.0, mat.refractive_index) : 1.5,
      energy_gap: typeof mat.energy_gap === 'number'
        ? Math.max(0.0, mat.energy_gap)
        : (typeof mat.bandgap === 'number' ? Math.max(0.0, mat.bandgap) : 9.0),
      bandgap: typeof mat.bandgap === 'number' ? Math.max(0.0, mat.bandgap) : undefined,
      roughness: optical.roughness,
      scattering: typeof mat.scattering === 'number' ? Math.max(0.0, mat.scattering) : 0.0,
      excitation: optical.excitation,
      color: mat.color || [optical.colorRgb[0], optical.colorRgb[1], optical.colorRgb[2]],
      smoothness: optical.smoothness,
      reflectivity: optical.reflectivity,
      transmission: optical.transmission,
      absorption: optical.absorption,
      ior: optical.ior,
      opacity: optical.opacity,
    };
  }

  public static resolveOpticalProperties(
    matOrApp?: MaterialDefinition | AppearanceConfig,
    _config: VisualConfig = VisualConfig.getActiveConfig()
  ): OpticalProperties {
    const wp = typeof matOrApp?.plasma_energy === 'number' ? Math.max(0.0, matOrApp.plasma_energy) : 0.0;
    const gamma = typeof matOrApp?.electron_damping === 'number' ? Math.max(0.0, matOrApp.electron_damping) : 0.0;
    const nStatic = typeof matOrApp?.refractive_index === 'number' ? Math.max(1.0, matOrApp.refractive_index) : 1.5;
    const epsInf = nStatic * nStatic;
    const eg = typeof matOrApp?.energy_gap === 'number'
      ? Math.max(0.0, matOrApp.energy_gap)
      : (typeof matOrApp?.bandgap === 'number' ? Math.max(0.0, matOrApp.bandgap) : 9.0);
    const scattering = typeof matOrApp?.scattering === 'number' ? Math.max(0.0, matOrApp.scattering) : 0.0;
    const app = matOrApp as AppearanceConfig | undefined;

    // 1. Roughness / Smoothness (micro-topography)
    let roughness = 0.35;
    if (typeof matOrApp?.roughness === 'number') {
      roughness = Math.max(0, Math.min(1, matOrApp.roughness));
    } else if (typeof app?.smoothness === 'number') {
      roughness = Math.max(0, Math.min(1, 1 - app.smoothness));
    }
    const smoothness = 1 - roughness;

    // 2. Index of Refraction (n)
    let ior: number;
    if (typeof app?.ior === 'number') {
      ior = Math.max(1.0, app.ior);
    } else if (typeof app?.refraction === 'number') {
      ior = Math.max(1.0, app.refraction);
    } else {
      ior = ComplexGA.drudeInterbandPhotopicIor(wp, gamma, epsInf, eg);
    }

    // 3. Reflectivity (R)
    let reflectivity: number;
    if (typeof app?.reflectivity === 'number') {
      reflectivity = Math.max(0, Math.min(1, app.reflectivity));
    } else if (typeof app?.reflection === 'number') {
      reflectivity = Math.max(0, Math.min(1, app.reflection));
    } else {
      reflectivity = ComplexGA.drudeInterbandPhotopicReflectance(wp, gamma, epsInf, eg);
    }

    // 4. Transmission (T)
    let transmission: number;
    if (typeof app?.transmission === 'number') {
      transmission = Math.max(0, Math.min(1, app.transmission));
    } else if (typeof app?.opacity === 'number') {
      transmission = Math.max(0, Math.min(1, 1 - app.opacity));
    } else {
      transmission = ComplexGA.drudeInterbandPhotopicTransmission(wp, gamma, epsInf, eg, scattering);
    }

    // 5. Absorption (A = 1 - R - T)
    let absorption: number;
    if (typeof app?.absorption === 'number') {
      absorption = Math.max(0, Math.min(1, app.absorption));
    } else {
      absorption = ComplexGA.drudeInterbandPhotopicAbsorption(wp, gamma, epsInf, eg, scattering);
    }

    // 6. Opacity
    let opacity = Math.max(0, Math.min(1, 1 - transmission));
    if (typeof app?.opacity === 'number') {
      opacity = Math.max(0, Math.min(1, app.opacity));
    }

    // 7. Color resolution from the unified 7-parameter complex refractive index
    const hasPhysical = matOrApp && (
      typeof matOrApp.plasma_energy === 'number' ||
      typeof matOrApp.refractive_index === 'number' ||
      typeof matOrApp.energy_gap === 'number' ||
      typeof matOrApp.bandgap === 'number'
    );
    const defaultColor = hasPhysical
      ? ComplexGA.drudeInterbandSpectralRgb(wp, gamma, epsInf, eg)
      : DEFAULT_COLOR;
    const colorRgb = this.parseColorToRgb(matOrApp?.color, defaultColor);
    const excitation = typeof matOrApp?.excitation === 'number'
      ? Math.max(0, Math.min(1, matOrApp.excitation))
      : 0.0;

    return {
      colorRgb,
      roughness,
      smoothness,
      reflectivity,
      transmission,
      absorption,
      ior,
      opacity,
      excitation,
    };
  }

  /**
   * Computes spectral color from first principles of condensed-matter bandgap absorption
   * by direct evaluation of the complex refractive index across visible spectral primaries.
   */
  public static resolveBandgapColor(egEv: number): [number, number, number] {
    return ComplexGA.drudeInterbandSpectralRgb(0.0, 0.0, 2.25, egEv);
  }

  public static parseColorToRgb(
    color?: ColorValue,
    defaultColor: [number, number, number] = DEFAULT_COLOR
  ): [number, number, number] {
    if (!color) return defaultColor;

    if (Array.isArray(color)) {
      if (color.length >= 3) {
        const r = color[0], g = color[1], b = color[2];
        const scale = (r > 1 || g > 1 || b > 1) ? 255 : 1;
        return [
          Math.max(0, Math.min(1, r / scale)),
          Math.max(0, Math.min(1, g / scale)),
          Math.max(0, Math.min(1, b / scale)),
        ];
      }
      return defaultColor;
    }

    if (typeof color === 'string') {
      const s = color.trim().toLowerCase().replace(/^#/, '');
      if (s.length === 6) {
        const r = parseInt(s.substring(0, 2), 16);
        const g = parseInt(s.substring(2, 4), 16);
        const b = parseInt(s.substring(4, 6), 16);
        if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
          return [r / 255, g / 255, b / 255];
        }
      } else if (s.length === 3) {
        const r = parseInt(s[0] + s[0], 16);
        const g = parseInt(s[1] + s[1], 16);
        const b = parseInt(s[2] + s[2], 16);
        if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
          return [r / 255, g / 255, b / 255];
        }
      }

      switch (s) {
        case 'red': return [1.0, 0.0, 0.0];
        case 'green': return [0.0, 0.8, 0.0];
        case 'blue': return [0.0, 0.0, 1.0];
        case 'white': return [1.0, 1.0, 1.0];
        case 'black': return [0.05, 0.05, 0.05];
        case 'gray':
        case 'grey': return [0.5, 0.5, 0.5];
        case 'light_gray':
        case 'lightgray': return [0.8, 0.8, 0.8];
        case 'dark_gray':
        case 'darkgray': return [0.2, 0.2, 0.2];
        case 'slate': return [0.39, 0.45, 0.55];
        case 'dark_slate':
        case 'darkslate': return [0.2, 0.25, 0.33];
        case 'yellow': return [1.0, 0.9, 0.0];
        case 'orange': return [1.0, 0.5, 0.0];
        case 'cyan': return [0.0, 0.8, 0.9];
        case 'magenta':
        case 'purple': return [0.8, 0.2, 0.8];
        case 'indigo': return DEFAULT_COLOR;
        case 'gold': return [1.0, 0.84, 0.0];
        case 'silver': return [0.75, 0.75, 0.75];
        case 'bronze': return [0.8, 0.5, 0.2];
        default: return defaultColor;
      }
    }

    return defaultColor;
  }
  public static parseAxis(meshPath?: any): [number, number, number] {
    const tiltAngle = meshPath?.tiltAngle ?? meshPath?.axisTilt;
    if (typeof tiltAngle === 'number') {
      const rad = (tiltAngle * Math.PI) / 180;
      return [Math.cos(rad), Math.sin(rad), 0];
    }
    return [0, 0, 1]; // Default Z axis
  }

  public static parseOrigin(meshPath?: any): [number, number, number] {
    const offset = meshPath?.offset ?? 0;
    return [offset, 0, 0];
  }

  public static parseOrientation(orient?: PlanarOrientation): { xyRad: number; yzRad: number; xzRad: number } {
    if (!orient) return { xyRad: 0, yzRad: 0, xzRad: 0 };
    if (Array.isArray(orient)) {
      return {
        xyRad: ((orient[0] || 0) * Math.PI) / 180,
        yzRad: ((orient[1] || 0) * Math.PI) / 180,
        xzRad: ((orient[2] || 0) * Math.PI) / 180,
      };
    }
    return {
      xyRad: ((orient.xy || 0) * Math.PI) / 180,
      yzRad: ((orient.yz || 0) * Math.PI) / 180,
      xzRad: ((orient.xz || 0) * Math.PI) / 180,
    };
  }

  public static applyPlanarRotations(
    px: number, py: number, pz: number,
    xyRad: number, yzRad: number, xzRad: number
  ): [number, number, number] {
    const rXy = Rotor3D.fromXyAngle(xyRad);
    const rYz = Rotor3D.fromYzAngle(yzRad);
    const rXz = Rotor3D.fromXzAngle(xzRad);
    const rotor = rXz.compose(rYz.compose(rXy));
    return rotor.rotateVector([px, py, pz]);
  }

  public static resolveProfile(
    profileRef?: ProfileReference,
    profileLibrary?: Record<string, CurveDefinition>
  ): CurveDefinition {
    if (!profileRef) {
      return { start_point: [0, 0, 0], curvature: 1.0 };
    }
    if (typeof profileRef === 'string') {
      if (profileLibrary && profileLibrary[profileRef]) {
        return profileLibrary[profileRef];
      }
      return this.getBuiltinProfile(profileRef);
    }
    return profileRef;
  }

  private static getBuiltinProfile(name: string): CurveDefinition {
    const registry: Record<string, CurveDefinition> = {
      circle: { start_point: [0, 0, 0], curvature: 1.0 },
      semi_circle: { start_point: [0, -1, 0], end_point: [0, 1, 0], curvature: 1.0 },
      d_shape: {
        curves: [
          { start_point: [0, -1, 0], end_point: [0, 1, 0], curvature: 1.0 },
          { start_point: [0, 1, 0], end_point: [0, -1, 0], curvature: 0.0 },
        ],
      },
      square: {
        curves: [
          { start_point: [-1, -1, 0], end_point: [1, -1, 0], curvature: 0 },
          { start_point: [1, -1, 0], end_point: [1, 1, 0], curvature: 0 },
          { start_point: [1, 1, 0], end_point: [-1, 1, 0], curvature: 0 },
          { start_point: [-1, 1, 0], end_point: [-1, -1, 0], curvature: 0 },
        ],
      },
    };
    return registry[name] || { start_point: [0, 0, 0], curvature: 1.0 };
  }

  public static isSegmentClosed(seg: CurveSegment): boolean {
    if (!seg.end_point) return true;
    const [dx, dy, dz] = [
      seg.start_point[0] - seg.end_point[0],
      seg.start_point[1] - seg.end_point[1],
      seg.start_point[2] - seg.end_point[2],
    ];
    return Math.hypot(dx, dy, dz) < 1e-5;
  }

  public static calculateSurfaceCentroid(points: EvaluatedCurvePoint[]): { cx: number; cy: number } {
    const m = points.length;
    if (m === 0) return { cx: 0, cy: 0 };

    let signedArea = 0;
    let cxSum = 0;
    let cySum = 0;

    for (let i = 0; i < m; i++) {
      const nextIdx = (i + 1) % m;
      const x0 = points[i].position.x;
      const y0 = points[i].position.y;
      const x1 = points[nextIdx].position.x;
      const y1 = points[nextIdx].position.y;

      const cross = x0 * y1 - x1 * y0;
      signedArea += cross;
      cxSum += (x0 + x1) * cross;
      cySum += (y0 + y1) * cross;
    }

    signedArea *= 0.5;

    if (Math.abs(signedArea) > 1e-6) {
      return {
        cx: cxSum / (6 * signedArea),
        cy: cySum / (6 * signedArea),
      };
    } else {
      let sumX = 0;
      let sumY = 0;
      for (const p of points) {
        sumX += p.position.x;
        sumY += p.position.y;
      }
      return { cx: sumX / m, cy: sumY / m };
    }
  }

  /**
   * Integrates a unit-speed planar curve with analytic tangent angle `thetaPoly(s)`
   * using composite Simpson's rule (4 sub-intervals per output step).
   */
  private static integrateIntrinsicXY(
    thetaPoly: Polynomial,
    length: number,
    steps: number
  ): { x: number; y: number; s: number; theta: number }[] {
    const subSteps = 4;
    const ds = length / steps;
    const h = ds / subSteps;
    const out: { x: number; y: number; s: number; theta: number }[] = [
      { x: 0, y: 0, s: 0, theta: thetaPoly.eval(0) },
    ];
    let x = 0;
    let y = 0;

    for (let i = 0; i < steps; i++) {
      const s0 = i * ds;
      for (let j = 0; j < subSteps; j++) {
        const a = s0 + j * h;
        const m = a + 0.5 * h;
        const b = a + h;
        const ta = thetaPoly.eval(a);
        const tm = thetaPoly.eval(m);
        const tb = thetaPoly.eval(b);
        x += (h / 6) * (Math.cos(ta) + 4 * Math.cos(tm) + Math.cos(tb));
        y += (h / 6) * (Math.sin(ta) + 4 * Math.sin(tm) + Math.sin(tb));
      }
      const sEnd = (i + 1) * ds;
      out.push({ x, y, s: sEnd, theta: thetaPoly.eval(sEnd) });
    }
    return out;
  }

  private static intrinsicEndpointDistance(thetaPoly: Polynomial, s: number): number {
    const sampleSteps = Math.max(32, Math.min(256, Math.ceil(s * 8)));
    const pts = this.integrateIntrinsicXY(thetaPoly, s, sampleSteps);
    const last = pts[pts.length - 1];
    return Math.hypot(last.x, last.y);
  }

  /**
   * Finds the smallest arc length `L >= chordLen` where `||q(L)|| == chordLen`
   * so the curve preserves its exact unscaled curvature polynomial.
   * If the spiral curls tighter than `chordLen`, returns peak reach length and
   * uniform scale factor `chordLen / maxReach`.
   */
  private static solveIntrinsicArcLength(
    thetaPoly: Polynomial,
    chordLen: number
  ): { length: number; scale: number } {
    const maxS = chordLen * 4.0;
    const scanCount = 64;
    const ds = (maxS - chordLen) / scanCount;

    let prevS = chordLen;
    let prevD = this.intrinsicEndpointDistance(thetaPoly, prevS);
    if (Math.abs(prevD - chordLen) < 1e-6) {
      return { length: prevS, scale: 1.0 };
    }

    let bestS = prevS;
    let bestD = prevD;

    for (let i = 1; i <= scanCount; i++) {
      const s = chordLen + i * ds;
      const d = this.intrinsicEndpointDistance(thetaPoly, s);
      if (d > bestD) {
        bestD = d;
        bestS = s;
      }
      if (prevD < chordLen && d >= chordLen) {
        let lo = prevS;
        let hi = s;
        for (let iter = 0; iter < 40; iter++) {
          const mid = 0.5 * (lo + hi);
          const dm = this.intrinsicEndpointDistance(thetaPoly, mid);
          if (dm < chordLen) lo = mid;
          else hi = mid;
        }
        return { length: 0.5 * (lo + hi), scale: 1.0 };
      }
      prevS = s;
      prevD = d;
    }

    const scale = bestD > 1e-9 ? chordLen / bestD : 1.0;
    return { length: bestS, scale };
  }

  public static evaluateSegment(seg: CurveSegment, steps: number): EvaluatedCurve {
    const isClosed = this.isSegmentClosed(seg);
    const poly = Polynomial.fromConfig(seg.curvature);
    const nSteps = Math.max(8, steps);

    if (poly.hasHigherOrderTerms()) {
      const thetaPoly = poly.integrateIndefinite();
      const p0 = seg.start_point;

      if (isClosed) {
        const k0 = poly.eval(0);
        const length = Math.abs(k0) > 1e-6 ? (2 * Math.PI) / Math.abs(k0) : 2 * Math.PI;
        const local = this.integrateIntrinsicXY(thetaPoly, length, nSteps);
        const points: EvaluatedCurvePoint[] = local.map((pt) => ({
          position: { x: p0[0] + pt.x, y: p0[1] + pt.y, z: p0[2] },
          tangent: { x: Math.cos(pt.theta), y: Math.sin(pt.theta), z: 0 },
          normal: { x: -Math.sin(pt.theta), y: Math.cos(pt.theta), z: 0 },
          binormal: { x: 0, y: 0, z: 1 },
          s: pt.s,
        }));
        return { points, totalLength: length, isClosed: true };
      }

      const p1 = seg.end_point!;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const dz = p1[2] - p0[2];
      const chordLen = Math.hypot(dx, dy, dz) || 1e-6;

      const e1: [number, number, number] = [dx / chordLen, dy / chordLen, dz / chordLen];
      let e2: [number, number, number];
      if (Math.abs(dz) < 1e-6) {
        e2 = [-e1[1], e1[0], 0];
      } else {
        const up: [number, number, number] = Math.abs(e1[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
        const rx = up[1] * e1[2] - up[2] * e1[1];
        const ry = up[2] * e1[0] - up[0] * e1[2];
        const rz = up[0] * e1[1] - up[1] * e1[0];
        const rLen = Math.hypot(rx, ry, rz) || 1e-6;
        e2 = [rx / rLen, ry / rLen, rz / rLen];
      }
      const binormal = {
        x: e1[1] * e2[2] - e1[2] * e2[1],
        y: e1[2] * e2[0] - e1[0] * e2[2],
        z: e1[0] * e2[1] - e1[1] * e2[0],
      };

      const { length: rawLen, scale } = this.solveIntrinsicArcLength(thetaPoly, chordLen);
      const local = this.integrateIntrinsicXY(thetaPoly, rawLen, nSteps);
      const last = local[local.length - 1];
      const alignAngle = -Math.atan2(last.y, last.x);
      const ca = Math.cos(alignAngle);
      const sa = Math.sin(alignAngle);

      const points: EvaluatedCurvePoint[] = local.map((pt) => {
        const rx = (pt.x * ca - pt.y * sa) * scale;
        const ry = (pt.x * sa + pt.y * ca) * scale;
        const tAng = pt.theta + alignAngle;
        const tx = Math.cos(tAng);
        const ty = Math.sin(tAng);
        const nx = -ty;
        const ny = tx;
        return {
          position: {
            x: p0[0] + rx * e1[0] + ry * e2[0],
            y: p0[1] + rx * e1[1] + ry * e2[1],
            z: p0[2] + rx * e1[2] + ry * e2[2],
          },
          tangent: {
            x: tx * e1[0] + ty * e2[0],
            y: tx * e1[1] + ty * e2[1],
            z: tx * e1[2] + ty * e2[2],
          },
          normal: {
            x: nx * e1[0] + ny * e2[0],
            y: nx * e1[1] + ny * e2[1],
            z: nx * e1[2] + ny * e2[2],
          },
          binormal,
          s: pt.s * scale,
        };
      });

      return { points, totalLength: rawLen * scale, isClosed: false };
    }

    if (isClosed) {
      const k0 = poly.eval(0);
      const radius = Math.abs(k0) > 1e-6 ? 1.0 / Math.abs(k0) : 1.0;
      const totalLength = 2 * Math.PI * radius;
      const ds = totalLength / nSteps;

      const points: EvaluatedCurvePoint[] = [];

      for (let i = 0; i <= nSteps; i++) {
        const theta = (i / nSteps) * 2 * Math.PI;
        const s = i * ds;

        const cx = seg.start_point[0] + radius * Math.cos(theta);
        const cy = seg.start_point[1] + radius * Math.sin(theta);
        const cz = seg.start_point[2];

        points.push({
          position: { x: cx, y: cy, z: cz },
          tangent: { x: -Math.sin(theta), y: Math.cos(theta), z: 0 },
          normal: { x: -Math.cos(theta), y: -Math.sin(theta), z: 0 },
          binormal: { x: 0, y: 0, z: 1 },
          s,
        });
      }

      return { points, totalLength, isClosed: true };
    } else {
      const p0 = seg.start_point;
      const p1 = seg.end_point!;
      const k0 = poly.eval(0);

      if (Math.abs(k0) < 1e-6) {
        // Straight Line curve (A line is a curve with curvature 0)
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const dz = p1[2] - p0[2];
        const dist = Math.hypot(dx, dy, dz) || 1e-6;

        const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
        const up = Math.abs(dir.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };

        const nxRaw = dir.y * up.z - dir.z * up.y;
        const nyRaw = dir.z * up.x - dir.x * up.z;
        const nzRaw = dir.x * up.y - dir.y * up.x;
        const nLen = Math.hypot(nxRaw, nyRaw, nzRaw) || 1;
        const normal = { x: nxRaw / nLen, y: nyRaw / nLen, z: nzRaw / nLen };

        const binormal = {
          x: dir.y * normal.z - dir.z * normal.y,
          y: dir.z * normal.x - dir.x * normal.z,
          z: dir.x * normal.y - dir.y * normal.x,
        };

        const points: EvaluatedCurvePoint[] = [];

        for (let i = 0; i <= nSteps; i++) {
          const t = i / nSteps;
          const s = t * dist;
          points.push({
            position: {
              x: p0[0] + dx * t,
              y: p0[1] + dy * t,
              z: p0[2] + dz * t,
            },
            tangent: dir,
            normal,
            binormal,
            s,
          });
        }

        return { points, totalLength: dist, isClosed: false };
      } else {
        // Open Curved Arc between p0 and p1
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const chordLen = Math.hypot(dx, dy) || 1e-6;

        const radius = 1.0 / Math.abs(k0);
        const clampedChord = Math.min(chordLen, 2.0 * radius);
        const halfChord = clampedChord / 2.0;
        const h = Math.sqrt(Math.max(0, radius * radius - halfChord * halfChord));

        const mx = (p0[0] + p1[0]) / 2.0;
        const my = (p0[1] + p1[1]) / 2.0;

        const perpX = -dy / chordLen;
        const perpY = dx / chordLen;

        const sign = k0 > 0 ? 1 : -1;
        const centerX = mx + sign * h * perpX;
        const centerY = my + sign * h * perpY;

        let a0 = Math.atan2(p0[1] - centerY, p0[0] - centerX);
        let a1 = Math.atan2(p1[1] - centerY, p1[0] - centerX);

        if (k0 > 0 && a1 < a0) {
          a1 += 2.0 * Math.PI;
        } else if (k0 < 0 && a1 > a0) {
          a1 -= 2.0 * Math.PI;
        }

        const arcLength = radius * Math.abs(a1 - a0);
        const points: EvaluatedCurvePoint[] = [];

        for (let i = 0; i <= nSteps; i++) {
          const t = i / nSteps;
          const angle = a0 + t * (a1 - a0);
          const s = t * arcLength;

          const px = centerX + radius * Math.cos(angle);
          const py = centerY + radius * Math.sin(angle);
          const pz = p0[2];

          points.push({
            position: { x: px, y: py, z: pz },
            tangent: { x: -Math.sin(angle), y: Math.cos(angle), z: 0 },
            normal: { x: -Math.cos(angle), y: -Math.sin(angle), z: 0 },
            binormal: { x: 0, y: 0, z: 1 },
            s,
          });
        }

        return { points, totalLength: arcLength, isClosed: false };
      }
    }
  }

  public static evaluateCurve(curveDef: CurveDefinition, steps: number): EvaluatedCurve {
    if (curveDef.curves && curveDef.curves.length > 0) {
      const allPoints: EvaluatedCurvePoint[] = [];
      let accumLength = 0;

      for (const seg of curveDef.curves) {
        const evalSeg = this.evaluateSegment(seg, steps);
        for (const pt of evalSeg.points) {
          allPoints.push({
            ...pt,
            s: pt.s + accumLength,
          });
        }
        accumLength += evalSeg.totalLength;
      }

      const first = allPoints[0];
      const last = allPoints[allPoints.length - 1];
      const dist = Math.hypot(
        first.position.x - last.position.x,
        first.position.y - last.position.y,
        first.position.z - last.position.z
      );
      const isClosed = dist < 1e-5;

      return {
        points: allPoints,
        totalLength: accumLength,
        isClosed,
      };
    } else {
      const singleSeg: CurveSegment = {
        start_point: curveDef.start_point || [0, 0, 0],
        end_point: curveDef.end_point,
        curvature: curveDef.curvature !== undefined ? curveDef.curvature : (curveDef.end_point ? 0.0 : 1.0),
      };
      return this.evaluateSegment(singleSeg, steps);
    }
  }

  /**
   * Generates a 3D line tube geometry for rendering 2D curve profiles in the previewer
   */
  public static generateProfileMesh(
    curveDef: CurveDefinition,
    steps: number = 64
  ): MeshBuffers {
    const evalCurve = this.evaluateCurve(curveDef, steps);
    const m = evalCurve.points.length;
    const radius = 0.04;
    const radialSteps = 8;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    // Emerald green for 2D profile curve preview (#10b981)
    const profileRgb = [0.063, 0.725, 0.506];

    for (let i = 0; i < m; i++) {
      const pt = evalCurve.points[i];
      const v = i / m;

      for (let j = 0; j < radialSteps; j++) {
        const phi = (j / radialSteps) * 2 * Math.PI;
        const u = j / radialSteps;

        const nx = Math.cos(phi) * pt.normal.x + Math.sin(phi) * pt.binormal.x;
        const ny = Math.cos(phi) * pt.normal.y + Math.sin(phi) * pt.binormal.y;
        const nz = Math.cos(phi) * pt.normal.z + Math.sin(phi) * pt.binormal.z;

        const px = pt.position.x + radius * nx;
        const py = pt.position.y + radius * ny;
        const pz = pt.position.z + radius * nz;

        positions.push(px, py, pz);
        normals.push(nx, ny, nz);
        uvs.push(u, v);
        colors.push(profileRgb[0], profileRgb[1], profileRgb[2]);
      }
    }

    for (let i = 0; i < m - 1; i++) {
      for (let j = 0; j < radialSteps; j++) {
        const idx0 = i * radialSteps + j;
        const idx1 = i * radialSteps + ((j + 1) % radialSteps);
        const idx2 = (i + 1) * radialSteps + j;
        const idx3 = (i + 1) * radialSteps + ((j + 1) % radialSteps);

        indices.push(idx0, idx2, idx1);
        indices.push(idx1, idx2, idx3);
      }
    }

    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      uvs: new Float32Array(uvs),
      colors: new Float32Array(colors),
      indices: new Uint32Array(indices),
      vertexCount: positions.length / 3,
      indexCount: indices.length,
    };
  }

  public static normalizeScale(scale?: number | [number, number, number]): [number, number, number] {
    if (typeof scale === 'number') {
      return [scale, scale, scale];
    }
    if (Array.isArray(scale) && scale.length >= 3) {
      return [scale[0], scale[1], scale[2]];
    }
    return [1, 1, 1];
  }

  /**
   * Applies local scale, planar GA rotor rotation `[xy, yz, xz]` (degrees),
   * and translation (`T * R * S`) to vertex positions and normals.
   * Normals use inverse-transpose scaling so non-uniform scales stay perpendicular.
   */
  public static applyVertexTransform(
    positions: number[],
    normals: number[],
    position?: [number, number, number],
    rotationDeg?: [number, number, number],
    scale?: number | [number, number, number]
  ): void {
    const s = this.normalizeScale(scale);
    const rot = rotationDeg || [0, 0, 0];
    const pos = position || [0, 0, 0];

    const hasScale = Math.abs(s[0] - 1) > 1e-12 || Math.abs(s[1] - 1) > 1e-12 || Math.abs(s[2] - 1) > 1e-12;
    const hasRot = Math.abs(rot[0]) > 1e-12 || Math.abs(rot[1]) > 1e-12 || Math.abs(rot[2]) > 1e-12;
    const hasPos = Math.abs(pos[0]) > 1e-12 || Math.abs(pos[1]) > 1e-12 || Math.abs(pos[2]) > 1e-12;

    if (!hasScale && !hasRot && !hasPos) return;

    const invS: [number, number, number] = [
      Math.abs(s[0]) > 1e-12 ? 1.0 / s[0] : 1.0,
      Math.abs(s[1]) > 1e-12 ? 1.0 / s[1] : 1.0,
      Math.abs(s[2]) > 1e-12 ? 1.0 / s[2] : 1.0,
    ];
    const rotor = hasRot ? Rotor3D.fromPlanarRotationsDeg(rot[0], rot[1], rot[2]) : null;
    const vertexCount = positions.length / 3;

    for (let i = 0; i < vertexCount; i++) {
      const base = i * 3;
      let p: [number, number, number] = [
        positions[base] * s[0],
        positions[base + 1] * s[1],
        positions[base + 2] * s[2],
      ];
      if (rotor) {
        p = rotor.rotateVector(p);
      }
      positions[base] = p[0] + pos[0];
      positions[base + 1] = p[1] + pos[1];
      positions[base + 2] = p[2] + pos[2];

      let n: [number, number, number] = [
        normals[base] * invS[0],
        normals[base + 1] * invS[1],
        normals[base + 2] * invS[2],
      ];
      if (rotor) {
        n = rotor.rotateVector(n);
      }
      const nLen = Math.hypot(n[0], n[1], n[2]);
      if (nLen > 1e-12) {
        normals[base] = n[0] / nLen;
        normals[base + 1] = n[1] / nLen;
        normals[base + 2] = n[2] / nLen;
      }
    }
  }

  public static generateSingleMesh(
    meshDef: MeshDefinition,
    surfaceSteps: number = 36,
    pathSteps: number = 40,
    profileLibrary?: Record<string, CurveDefinition>
  ): { positions: number[]; normals: number[]; uvs: number[]; colors: number[]; indices: number[] } {
    const profileCurve = this.resolveProfile(meshDef.profile || meshDef.surface, profileLibrary);

    const surfaceEval = this.evaluateCurve(profileCurve, surfaceSteps);
    const m = surfaceEval.points.length;
    const offset: [number, number, number] = [0, 0, 0];
    const mode = meshDef.path?.mode || 'sweep';

    const startPt = profileCurve.start_point || profileCurve.curves?.[0]?.start_point || [0, 0, 0];
    const matFallback = meshDef.material ? this.getBuiltinMaterial(meshDef.material) : undefined;
    const optical = this.resolveOpticalProperties(meshDef.appearance || (matFallback ? this.materialToAppearance(matFallback) : undefined));
    const effectiveColor = this.parseColorToRgb(
      meshDef.color,
      optical.colorRgb
    );

    if (mode === 'revolute' || mode === 'revolve') {
      const totalAngleDeg = meshDef.path?.traceAngle ?? meshDef.path?.trace_angle ?? meshDef.path?.angle ?? 360;
      const totalAngleRad = (totalAngleDeg * Math.PI) / 180;
      const tiltAngleDeg = meshDef.path?.tiltAngle ?? meshDef.path?.tilt_angle ?? 90;
      const tiltAngleRad = (tiltAngleDeg * Math.PI) / 180;
      const n = Math.max(16, pathSteps);

      const centroid = this.calculateSurfaceCentroid(surfaceEval.points);
      const axisMode = meshDef.path?.axis || 'origin';
      const axisOffsetDist = meshDef.path?.offset ?? 0;

      let axisOriginX: number;
      let axisOriginY: number;

      if (axisMode === 'centroid') {
        axisOriginX = centroid.cx + axisOffsetDist;
        axisOriginY = centroid.cy;
      } else {
        // Default: origin (baseline spine line x=0)
        axisOriginX = startPt[0] + axisOffsetDist;
        axisOriginY = startPt[1];
      }

      const ux = Math.cos(tiltAngleRad);
      const uy = Math.sin(tiltAngleRad);

      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];

      for (let i = 0; i <= n; i++) {
        const theta = (i / n) * totalAngleRad;
        const v = i / n;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        for (let j = 0; j < m; j++) {
          const surfPt = surfaceEval.points[j];
          const u = j / m;

          const rx = surfPt.position.x - axisOriginX;
          const ry = surfPt.position.y - axisOriginY;

          const h = rx * ux + ry * uy;
          const r = rx * (-uy) + ry * ux;

          const px = offset[0] + axisOriginX + h * ux + r * (-uy) * cosT;
          const py = offset[1] + axisOriginY + h * uy + r * ux * cosT;
          const pz = offset[2] + surfPt.position.z + r * sinT;

          positions.push(px, py, pz);

          const nrx = surfPt.normal.x;
          const nry = surfPt.normal.y;
          const nh = nrx * ux + nry * uy;
          const nr = nrx * (-uy) + nry * ux;

          const nx = nh * ux + nr * (-uy) * cosT;
          const ny = nh * uy + nr * ux * cosT;
          const nz = nr * sinT;
          const nLen = Math.hypot(nx, ny, nz) || 1;

          normals.push(nx / nLen, ny / nLen, nz / nLen);
          uvs.push(u, v);
          colors.push(effectiveColor[0], effectiveColor[1], effectiveColor[2]);
        }
      }

      for (let i = 0; i < n; i++) {
        for (let j = 0; j < m - 1; j++) {
          const idx0 = i * m + j;
          const idx1 = i * m + (j + 1);
          const idx2 = (i + 1) * m + j;
          const idx3 = (i + 1) * m + (j + 1);

          indices.push(idx0, idx2, idx1);
          indices.push(idx1, idx2, idx3);
        }
      }

      this.applyVertexTransform(
        positions,
        normals,
        meshDef.transform_position,
        meshDef.transform_rotation,
        meshDef.transform_scale
      );
      return { positions, normals, uvs, colors, indices };
    } else {
      const scaleConfig = meshDef.path?.scale_profile || meshDef.scale_profile || 1.0;
      const scalePoly = Polynomial.fromConfig(scaleConfig);

      const curveDef: CurveDefinition = {
        start_point: meshDef.path?.start_point || [0, 0, 0],
        end_point: meshDef.path?.end_point,
        curvature: meshDef.path?.curvature || 0.0,
      };

      const pathEval = this.evaluateCurve(curveDef, pathSteps);
      const n = pathEval.points.length;

      const centroid = this.calculateSurfaceCentroid(surfaceEval.points);

      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];

      for (let i = 0; i < n; i++) {
        const pathPt = pathEval.points[i];
        const v = pathPt.s / (pathEval.totalLength || 1);
        const currentScale = Math.max(0, scalePoly.eval(pathPt.s));

        for (let j = 0; j < m; j++) {
          const surfPt = surfaceEval.points[j];
          const u = surfPt.s / (surfaceEval.totalLength || 1);

          const ox = (surfPt.position.x - centroid.cx) * currentScale;
          const oy = (surfPt.position.y - centroid.cy) * currentScale;

          const px = offset[0] + pathPt.position.x + ox * pathPt.normal.x + oy * pathPt.binormal.x;
          const py = offset[1] + pathPt.position.y + ox * pathPt.normal.y + oy * pathPt.binormal.y;
          const pz = offset[2] + pathPt.position.z + ox * pathPt.normal.z + oy * pathPt.binormal.z;

          positions.push(px, py, pz);

          const nx = surfPt.normal.x * pathPt.normal.x + surfPt.normal.y * pathPt.binormal.x;
          const ny = surfPt.normal.x * pathPt.normal.y + surfPt.normal.y * pathPt.binormal.y;
          const nz = surfPt.normal.x * pathPt.normal.z + surfPt.normal.y * pathPt.binormal.z;
          const nLen = Math.hypot(nx, ny, nz) || 1;

          normals.push(nx / nLen, ny / nLen, nz / nLen);
          uvs.push(u, v);
          colors.push(effectiveColor[0], effectiveColor[1], effectiveColor[2]);
        }
      }

      for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < m - 1; j++) {
          const idx0 = i * m + j;
          const idx1 = i * m + (j + 1);
          const idx2 = (i + 1) * m + j;
          const idx3 = (i + 1) * m + (j + 1);

          indices.push(idx0, idx2, idx1);
          indices.push(idx1, idx2, idx3);
        }
      }

      if (meshDef.caps) {
        if (meshDef.caps.start && scalePoly.eval(0) > 1e-4) {
          const startCenterIdx = positions.length / 3;
          const p0 = pathEval.points[0];
          positions.push(offset[0] + p0.position.x, offset[1] + p0.position.y, offset[2] + p0.position.z);
          normals.push(-p0.tangent.x, -p0.tangent.y, -p0.tangent.z);
          uvs.push(0.5, 0.5);
          colors.push(effectiveColor[0], effectiveColor[1], effectiveColor[2]);

          for (let j = 0; j < m - 1; j++) {
            indices.push(startCenterIdx, j, j + 1);
          }
        }

        if (meshDef.caps.end && scalePoly.eval(pathEval.totalLength) > 1e-4) {
          const endCenterIdx = positions.length / 3;
          const pn = pathEval.points[n - 1];
          positions.push(offset[0] + pn.position.x, offset[1] + pn.position.y, offset[2] + pn.position.z);
          normals.push(pn.tangent.x, pn.tangent.y, pn.tangent.z);
          uvs.push(0.5, 0.5);
          colors.push(effectiveColor[0], effectiveColor[1], effectiveColor[2]);

          const baseRingOffset = (n - 1) * m;
          for (let j = 0; j < m - 1; j++) {
            indices.push(endCenterIdx, baseRingOffset + j + 1, baseRingOffset + j);
          }
        }
      }

      this.applyVertexTransform(
        positions,
        normals,
        meshDef.transform_position,
        meshDef.transform_rotation,
        meshDef.transform_scale
      );
      return { positions, normals, uvs, colors, indices };
    }
  }

  public static generateSweepMesh(
    objectDef: VmlObjectDefinition,
    surfaceSteps: number = 36,
    pathSteps: number = 40,
    meshLibrary?: Record<string, MeshDefinition>,
    profileLibrary?: Record<string, CurveDefinition>,
    materialLibrary?: Record<string, MaterialDefinition>
  ): MeshBuffers {
    let meshDefs: MeshDefinition[] = [];
    const objMat = this.resolveMaterial(objectDef.material, materialLibrary);

    if (objectDef.components && objectDef.components.length > 0) {
      for (const comp of objectDef.components) {
        let baseMesh: MeshDefinition | undefined;
        if (meshLibrary && meshLibrary[comp.mesh]) {
          baseMesh = meshLibrary[comp.mesh];
        } else {
          baseMesh = this.getBuiltinMesh(comp.mesh);
        }

        if (baseMesh) {
          const compMat = this.resolveMaterial(comp.material, materialLibrary);
          const meshMat = this.resolveMaterial(baseMesh.material, materialLibrary);

          const compMaterial = comp.material || baseMesh.material || objectDef.material;

          const compAppearance =
            comp.appearance ||
            (comp.material ? this.materialToAppearance(compMat) : undefined) ||
            baseMesh.appearance ||
            this.materialToAppearance(meshMat) ||
            objectDef.appearance ||
            this.materialToAppearance(objMat);

          const compColor =
            comp.color ||
            comp.appearance?.color ||
            (comp.material ? (compMat?.color || this.materialToAppearance(compMat)?.color) : undefined) ||
            baseMesh.color ||
            baseMesh.appearance?.color ||
            meshMat?.color ||
            this.materialToAppearance(meshMat)?.color ||
            objectDef.color ||
            objectDef.appearance?.color ||
            objMat?.color ||
            this.materialToAppearance(objMat)?.color;

          meshDefs.push({
            ...baseMesh,
            transform_position: comp.position || baseMesh.transform_position,
            transform_rotation: comp.rotation || baseMesh.transform_rotation,
            transform_scale: comp.scale ?? baseMesh.transform_scale,
            material: compMaterial,
            color: compColor,
            appearance: compAppearance,
          });
        }
      }
    } else if (objectDef.meshes && objectDef.meshes.length > 0) {
      for (const m of objectDef.meshes) {
        const meshMat = this.resolveMaterial(m.material, materialLibrary);
        const effectiveAppearance =
          m.appearance ||
          this.materialToAppearance(meshMat) ||
          objectDef.appearance ||
          this.materialToAppearance(objMat);
        const effectiveColor =
          m.color ||
          m.appearance?.color ||
          meshMat?.color ||
          this.materialToAppearance(meshMat)?.color ||
          objectDef.color ||
          objectDef.appearance?.color ||
          objMat?.color ||
          this.materialToAppearance(objMat)?.color;
        const effectiveMaterial = m.material || objectDef.material;

        meshDefs.push({
          ...m,
          material: effectiveMaterial,
          color: effectiveColor,
          appearance: effectiveAppearance,
        });
      }
    } else if ((objectDef.profile || objectDef.surface || objectDef.start_point || objectDef.curves) && objectDef.path) {
      const singleMat = this.resolveMaterial(objectDef.material, materialLibrary);
      const effectiveAppearance =
        objectDef.appearance ||
        this.materialToAppearance(singleMat);
      const effectiveColor =
        objectDef.color ||
        objectDef.appearance?.color ||
        singleMat?.color ||
        this.materialToAppearance(singleMat)?.color;

      meshDefs = [
        {
          name: objectDef.name,
          profile: objectDef.profile || objectDef.surface || {
            start_point: objectDef.start_point,
            end_point: objectDef.end_point,
            curvature: objectDef.curvature !== undefined ? objectDef.curvature : (objectDef.end_point ? 0.0 : 1.0),
            curves: objectDef.curves,
          },
          path: objectDef.path,
          scale_profile: objectDef.scale_profile,
          caps: objectDef.caps,
          material: objectDef.material,
          color: effectiveColor,
          appearance: effectiveAppearance,
        },
      ];
    }

    const allPositions: number[] = [];
    const allNormals: number[] = [];
    const allUvs: number[] = [];
    const allColors: number[] = [];
    const allIndices: number[] = [];
    const groups: MeshGroup[] = [];

    for (const meshDef of meshDefs) {
      const single = this.generateSingleMesh(meshDef, surfaceSteps, pathSteps, profileLibrary);
      const vertexOffset = allPositions.length / 3;
      const indexStart = allIndices.length;

      allPositions.push(...single.positions);
      allNormals.push(...single.normals);
      allUvs.push(...single.uvs);
      allColors.push(...single.colors);

      for (const idx of single.indices) {
        allIndices.push(idx + vertexOffset);
      }

      groups.push({
        start: indexStart,
        count: single.indices.length,
        appearance: meshDef.appearance,
      });
    }

    return {
      positions: new Float32Array(allPositions),
      normals: new Float32Array(allNormals),
      uvs: new Float32Array(allUvs),
      colors: new Float32Array(allColors),
      indices: new Uint32Array(allIndices),
      vertexCount: allPositions.length / 3,
      indexCount: allIndices.length,
      groups,
    };
  }

  public static generateSceneMesh(
    sceneDef: VmlSceneDefinition,
    surfaceSteps: number = 36,
    pathSteps: number = 40,
    objectLibrary?: Record<string, VmlObjectDefinition>,
    meshLibrary?: Record<string, MeshDefinition>,
    profileLibrary?: Record<string, CurveDefinition>,
    materialLibrary?: Record<string, MaterialDefinition>
  ): MeshBuffers {
    const allPositions: number[] = [];
    const allNormals: number[] = [];
    const allUvs: number[] = [];
    const allColors: number[] = [];
    const allIndices: number[] = [];
    const groups: MeshGroup[] = [];

    if (sceneDef.objects && sceneDef.objects.length > 0) {
      for (const sceneObj of sceneDef.objects) {
        let objectDef: VmlObjectDefinition | undefined;
        if (objectLibrary && objectLibrary[sceneObj.object]) {
          objectDef = objectLibrary[sceneObj.object];
        } else {
          objectDef = this.getBuiltinObject(sceneObj.object);
        }

        if (objectDef) {
          const sceneObjColor =
            sceneObj.color ||
            sceneObj.appearance?.color;
          const overrideRgb = sceneObjColor ? this.parseColorToRgb(sceneObjColor) : null;

          const objBuffers = this.generateSweepMesh(
            objectDef,
            surfaceSteps,
            pathSteps,
            meshLibrary,
            profileLibrary,
            materialLibrary
          );

          const pos = (sceneObj.position || [0, 0, 0]) as [number, number, number];
          let xyDeg = 0, yzDeg = 0, xzDeg = 0;
          if (Array.isArray(sceneObj.orientation)) {
            xyDeg = sceneObj.orientation[0] || 0;
            yzDeg = sceneObj.orientation[1] || 0;
            xzDeg = sceneObj.orientation[2] || 0;
          } else if (sceneObj.orientation) {
            xyDeg = sceneObj.orientation.xy || 0;
            yzDeg = sceneObj.orientation.yz || 0;
            xzDeg = sceneObj.orientation.xz || 0;
          }

          const motor = Motor3D.fromPlanarTransform(pos, xyDeg, yzDeg, xzDeg);
          const objScale = this.normalizeScale(sceneObj.scale);
          const invObjScale: [number, number, number] = [
            Math.abs(objScale[0]) > 1e-12 ? 1.0 / objScale[0] : 1.0,
            Math.abs(objScale[1]) > 1e-12 ? 1.0 / objScale[1] : 1.0,
            Math.abs(objScale[2]) > 1e-12 ? 1.0 / objScale[2] : 1.0,
          ];
          const vertexOffset = allPositions.length / 3;
          const indexOffset = allIndices.length;

          for (let i = 0; i < objBuffers.vertexCount; i++) {
            const rawP: [number, number, number] = [
              objBuffers.positions[i * 3] * objScale[0],
              objBuffers.positions[i * 3 + 1] * objScale[1],
              objBuffers.positions[i * 3 + 2] * objScale[2],
            ];
            const [px, py, pz] = motor.transformPoint(rawP);
            allPositions.push(px, py, pz);

            const snx = objBuffers.normals[i * 3] * invObjScale[0];
            const sny = objBuffers.normals[i * 3 + 1] * invObjScale[1];
            const snz = objBuffers.normals[i * 3 + 2] * invObjScale[2];
            const snLen = Math.hypot(snx, sny, snz) || 1.0;
            const rawN: [number, number, number] = [snx / snLen, sny / snLen, snz / snLen];
            const [nx, ny, nz] = motor.transformNormal(rawN);
            allNormals.push(nx, ny, nz);

            allUvs.push(objBuffers.uvs[i * 2], objBuffers.uvs[i * 2 + 1]);

            if (overrideRgb) {
              allColors.push(overrideRgb[0], overrideRgb[1], overrideRgb[2]);
            } else if (objBuffers.colors && objBuffers.colors.length >= (i + 1) * 3) {
              allColors.push(
                objBuffers.colors[i * 3],
                objBuffers.colors[i * 3 + 1],
                objBuffers.colors[i * 3 + 2]
              );
            } else {
              allColors.push(DEFAULT_COLOR[0], DEFAULT_COLOR[1], DEFAULT_COLOR[2]);
            }
          }

          for (let i = 0; i < objBuffers.indices.length; i++) {
            allIndices.push(objBuffers.indices[i] + vertexOffset);
          }

          if (objBuffers.groups && objBuffers.groups.length > 0) {
            for (const g of objBuffers.groups) {
              groups.push({
                start: indexOffset + g.start,
                count: g.count,
                appearance: sceneObj.appearance || g.appearance,
              });
            }
          } else {
            groups.push({
              start: indexOffset,
              count: objBuffers.indices.length,
              appearance: sceneObj.appearance,
            });
          }
        }
      }
    }

    return {
      positions: new Float32Array(allPositions),
      normals: new Float32Array(allNormals),
      uvs: new Float32Array(allUvs),
      colors: new Float32Array(allColors),
      indices: new Uint32Array(allIndices),
      vertexCount: allPositions.length / 3,
      indexCount: allIndices.length,
      groups,
    };
  }

  public static evaluateAnimationLocalTime(
    globalTime: number,
    startTime: number = 0.0,
    endTime?: number,
    duration: number = 1.0,
    loopAnim: boolean = false
  ): { localTime: number; u: number } {
    const tStart = startTime || 0.0;
    const dur = duration > 0 ? duration : 1.0;

    if (globalTime < tStart) {
      return { localTime: 0.0, u: 0.0 };
    }

    const elapsed = globalTime - tStart;

    if (typeof endTime === 'number' && globalTime > endTime) {
      if (loopAnim) {
        const localTime = elapsed % dur;
        const u = Math.max(0, Math.min(1, localTime / dur));
        return { localTime, u };
      } else {
        return { localTime: dur, u: 1.0 };
      }
    }

    if (loopAnim) {
      const localTime = elapsed % dur;
      const u = Math.max(0, Math.min(1, localTime / dur));
      return { localTime, u };
    } else {
      const localTime = Math.min(elapsed, dur);
      const u = Math.max(0, Math.min(1, localTime / dur));
      return { localTime, u };
    }
  }

  public static evaluateAnimationTimingCurve(
    u: number,
    timingName?: string,
    profileLibrary?: Record<string, CurveDefinition | CurveSegment[] | ProfileReference>
  ): number {
    const uClamped = Math.max(0, Math.min(1, u));
    if (!timingName) return uClamped;

    switch (timingName) {
      case 'linear':
        return uClamped;
      case 'ease_in':
        return uClamped * uClamped;
      case 'ease_out':
        return 1.0 - (1.0 - uClamped) * (1.0 - uClamped);
      case 'ease_in_out':
        return uClamped < 0.5
          ? 2.0 * uClamped * uClamped
          : 1.0 - Math.pow(-2.0 * uClamped + 2.0, 2) / 2.0;
      default: {
        if (profileLibrary && (timingName in profileLibrary || this.getBuiltinProfile(timingName))) {
          const profileDef = this.resolveProfile(timingName, profileLibrary as Record<string, CurveDefinition>);
          const evaluated = this.evaluateCurve(profileDef, 64);
          const pts = evaluated.points;
          if (pts.length >= 2) {
            const idx = Math.min(pts.length - 1, Math.floor((pts.length - 1) * uClamped));
            let minY = Infinity, maxY = -Infinity;
            for (const p of pts) {
              if (p.position.y < minY) minY = p.position.y;
              if (p.position.y > maxY) maxY = p.position.y;
            }
            if (Math.abs(maxY - minY) > 1e-6) {
              return Math.max(0, Math.min(1, (pts[idx].position.y - minY) / (maxY - minY)));
            }
          }
        }
        return uClamped;
      }
    }
  }

  public static evaluateAnimationExcitation(
    uEased: number,
    cfg: ExcitationAnimConfig
  ): number {
    let raw = 0;
    if (typeof cfg.peak === 'number') {
      if (uEased < 0.5) {
        const alpha = uEased * 2.0;
        raw = (1.0 - alpha) * cfg.start + alpha * cfg.peak;
      } else {
        const alpha = (uEased - 0.5) * 2.0;
        raw = (1.0 - alpha) * cfg.peak + alpha * cfg.end;
      }
    } else {
      raw = (1.0 - uEased) * cfg.start + uEased * cfg.end;
    }
    return Math.max(0, Math.min(1, raw));
  }

  public static evaluateMotionMotor(
    motion: MotionConfig,
    localTime: number,
    uEased: number,
    profileLibrary?: Record<string, CurveDefinition | CurveSegment[] | ProfileReference>
  ): Motor3D {
    let translation: [number, number, number] = [0, 0, 0];
    const isRevolve =
      motion.mode === 'revolve' ||
      (motion.axis !== undefined && (motion.angle !== undefined || motion.offset !== undefined));

    let xyDeg = 0, yzDeg = 0, xzDeg = 0;

    if (isRevolve) {
      const axisStr = (motion.axis || 'z').toLowerCase();
      const totalAngle = motion.angle !== undefined ? motion.angle : 360.0;
      const thetaDeg = totalAngle * uEased;
      const thetaRad = (thetaDeg * Math.PI) / 180.0;
      const r = motion.offset || 0.0;

      switch (axisStr) {
        case 'x':
          translation[1] += r * Math.cos(thetaRad);
          translation[2] += r * Math.sin(thetaRad);
          yzDeg += thetaDeg;
          break;
        case 'y':
          translation[0] += r * Math.cos(thetaRad);
          translation[2] += r * Math.sin(thetaRad);
          xzDeg += thetaDeg;
          break;
        default:
          // 'z'
          translation[0] += r * Math.cos(thetaRad);
          translation[1] += r * Math.sin(thetaRad);
          xyDeg += thetaDeg;
          break;
      }
    } else if (motion.path) {
      const profileDef = this.resolveProfile(motion.path, profileLibrary as Record<string, CurveDefinition>);
      const evaluated = this.evaluateCurve(profileDef, 64);
      const pts = evaluated.points;
      if (pts.length >= 2) {
        const idx = Math.min(pts.length - 1, Math.floor((pts.length - 1) * uEased));
        translation = [pts[idx].position.x, pts[idx].position.y, pts[idx].position.z];
      }
    } else if (motion.translation) {
      translation = [
        motion.translation[0] * uEased,
        motion.translation[1] * uEased,
        motion.translation[2] * uEased,
      ];
    }

    if (motion.rotation) {
      xyDeg += (motion.rotation[0] || 0) * uEased;
      yzDeg += (motion.rotation[1] || 0) * uEased;
      xzDeg += (motion.rotation[2] || 0) * uEased;
    }

    if (motion.angular_velocity) {
      xyDeg += (motion.angular_velocity[0] || 0) * localTime;
      yzDeg += (motion.angular_velocity[1] || 0) * localTime;
      xzDeg += (motion.angular_velocity[2] || 0) * localTime;
    }

    return Motor3D.fromPlanarTransform(translation, xyDeg, yzDeg, xzDeg);
  }

  public static interpolateMeshBuffers(
    bufferA: MeshBuffers,
    bufferB: MeshBuffers,
    alpha: number
  ): MeshBuffers {
    const a = Math.max(0, Math.min(1, alpha));
    const invA = 1.0 - a;

    if (bufferA.vertexCount === bufferB.vertexCount && bufferA.positions.length === bufferB.positions.length) {
      const n = bufferA.positions.length;
      const positions = new Float32Array(n);
      const normals = new Float32Array(bufferA.normals.length);
      const uvs = new Float32Array(bufferA.uvs.length);
      const colors = new Float32Array(bufferA.colors ? bufferA.colors.length : n);

      for (let i = 0; i < n; i += 3) {
        positions[i] = invA * bufferA.positions[i] + a * bufferB.positions[i];
        positions[i + 1] = invA * bufferA.positions[i + 1] + a * bufferB.positions[i + 1];
        positions[i + 2] = invA * bufferA.positions[i + 2] + a * bufferB.positions[i + 2];

        const nx = invA * bufferA.normals[i] + a * bufferB.normals[i];
        const ny = invA * bufferA.normals[i + 1] + a * bufferB.normals[i + 1];
        const nz = invA * bufferA.normals[i + 2] + a * bufferB.normals[i + 2];
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-6) {
          normals[i] = nx / len;
          normals[i + 1] = ny / len;
          normals[i + 2] = nz / len;
        } else {
          normals[i] = nx;
          normals[i + 1] = ny;
          normals[i + 2] = nz;
        }
      }

      for (let i = 0; i < bufferA.uvs.length; i++) {
        uvs[i] = invA * bufferA.uvs[i] + a * (bufferB.uvs[i] ?? bufferA.uvs[i]);
      }

      if (bufferA.colors && bufferB.colors) {
        for (let i = 0; i < bufferA.colors.length; i++) {
          colors[i] = invA * bufferA.colors[i] + a * bufferB.colors[i];
        }
      }

      return {
        positions,
        normals,
        uvs,
        colors,
        indices: bufferA.indices,
        vertexCount: bufferA.vertexCount,
        indexCount: bufferA.indexCount,
        groups: bufferA.groups,
      };
    } else {
      return a < 0.5 ? bufferA : bufferB;
    }
  }

  public static generateAnimatedSceneMesh(
    sceneDef: VmlSceneDefinition,
    globalTime: number = 0.0,
    surfaceSteps: number = 36,
    pathSteps: number = 40,
    objectLibrary?: Record<string, VmlObjectDefinition>,
    meshLibrary?: Record<string, MeshDefinition>,
    profileLibrary?: Record<string, CurveDefinition>,
    materialLibrary?: Record<string, MaterialDefinition>,
    animationLibrary?: Record<string, AnimationDefinition>
  ): MeshBuffers {
    const allPositions: number[] = [];
    const allNormals: number[] = [];
    const allUvs: number[] = [];
    const allColors: number[] = [];
    const allIndices: number[] = [];
    const groups: MeshGroup[] = [];

    if (sceneDef.objects && sceneDef.objects.length > 0) {
      for (const sceneObj of sceneDef.objects) {
        let objectDef: VmlObjectDefinition | undefined;
        if (objectLibrary && objectLibrary[sceneObj.object]) {
          objectDef = objectLibrary[sceneObj.object];
        } else {
          objectDef = this.getBuiltinObject(sceneObj.object);
        }

        if (objectDef) {
          const pos = (sceneObj.position || [0, 0, 0]) as [number, number, number];
          let xyDeg = 0, yzDeg = 0, xzDeg = 0;
          if (Array.isArray(sceneObj.orientation)) {
            xyDeg = sceneObj.orientation[0] || 0;
            yzDeg = sceneObj.orientation[1] || 0;
            xzDeg = sceneObj.orientation[2] || 0;
          } else if (sceneObj.orientation) {
            xyDeg = sceneObj.orientation.xy || 0;
            yzDeg = sceneObj.orientation.yz || 0;
            xzDeg = sceneObj.orientation.xz || 0;
          }
          const baseMotor = Motor3D.fromPlanarTransform(pos, xyDeg, yzDeg, xzDeg);
          let activeMotor = baseMotor;

          let morphAlpha: number | null = null;
          let targetObjDef: VmlObjectDefinition | undefined = undefined;
          let dynamicExcitation: number | null = null;

          if (sceneObj.animation && animationLibrary && animationLibrary[sceneObj.animation]) {
            const anim = animationLibrary[sceneObj.animation];
            const isLoop = sceneObj.loop_anim !== undefined ? sceneObj.loop_anim : (anim.loop_anim ?? false);
            const { localTime, u } = this.evaluateAnimationLocalTime(
              globalTime,
              sceneObj.start_time,
              sceneObj.end_time,
              anim.duration,
              isLoop
            );

            if (anim.motion) {
              const uMotion = this.evaluateAnimationTimingCurve(u, anim.motion.timing, profileLibrary);
              const animMotor = this.evaluateMotionMotor(anim.motion, localTime, uMotion, profileLibrary);
              activeMotor = baseMotor.compose(animMotor);
            }

            if (anim.morph) {
              const uMorph = this.evaluateAnimationTimingCurve(u, anim.morph.timing, profileLibrary);
              morphAlpha = uMorph;
              targetObjDef = (objectLibrary && objectLibrary[anim.morph.target_object]) || this.getBuiltinObject(anim.morph.target_object);
            }

            if (anim.excitation) {
              const uExc = this.evaluateAnimationTimingCurve(u, anim.excitation.timing, profileLibrary);
              dynamicExcitation = this.evaluateAnimationExcitation(uExc, anim.excitation);
            }
          }

          let objBuffers = this.generateSweepMesh(
            objectDef,
            surfaceSteps,
            pathSteps,
            meshLibrary,
            profileLibrary,
            materialLibrary
          );

          if (morphAlpha !== null && targetObjDef) {
            const targetBuffers = this.generateSweepMesh(
              targetObjDef,
              surfaceSteps,
              pathSteps,
              meshLibrary,
              profileLibrary,
              materialLibrary
            );
            objBuffers = this.interpolateMeshBuffers(objBuffers, targetBuffers, morphAlpha);
          }

          const sceneObjColor = sceneObj.color || sceneObj.appearance?.color;
          const overrideRgb = sceneObjColor ? this.parseColorToRgb(sceneObjColor) : null;
          const objScale = this.normalizeScale(sceneObj.scale);
          const invObjScale: [number, number, number] = [
            Math.abs(objScale[0]) > 1e-12 ? 1.0 / objScale[0] : 1.0,
            Math.abs(objScale[1]) > 1e-12 ? 1.0 / objScale[1] : 1.0,
            Math.abs(objScale[2]) > 1e-12 ? 1.0 / objScale[2] : 1.0,
          ];
          const vertexOffset = allPositions.length / 3;
          const indexOffset = allIndices.length;

          for (let i = 0; i < objBuffers.vertexCount; i++) {
            const rawP: [number, number, number] = [
              objBuffers.positions[i * 3] * objScale[0],
              objBuffers.positions[i * 3 + 1] * objScale[1],
              objBuffers.positions[i * 3 + 2] * objScale[2],
            ];
            const [px, py, pz] = activeMotor.transformPoint(rawP);
            allPositions.push(px, py, pz);

            const snx = objBuffers.normals[i * 3] * invObjScale[0];
            const sny = objBuffers.normals[i * 3 + 1] * invObjScale[1];
            const snz = objBuffers.normals[i * 3 + 2] * invObjScale[2];
            const snLen = Math.hypot(snx, sny, snz) || 1.0;
            const rawN: [number, number, number] = [snx / snLen, sny / snLen, snz / snLen];
            const [nx, ny, nz] = activeMotor.transformNormal(rawN);
            allNormals.push(nx, ny, nz);

            allUvs.push(objBuffers.uvs[i * 2], objBuffers.uvs[i * 2 + 1]);

            if (overrideRgb) {
              allColors.push(overrideRgb[0], overrideRgb[1], overrideRgb[2]);
            } else if (objBuffers.colors && objBuffers.colors.length >= (i + 1) * 3) {
              allColors.push(
                objBuffers.colors[i * 3],
                objBuffers.colors[i * 3 + 1],
                objBuffers.colors[i * 3 + 2]
              );
            } else {
              allColors.push(DEFAULT_COLOR[0], DEFAULT_COLOR[1], DEFAULT_COLOR[2]);
            }
          }

          for (let i = 0; i < objBuffers.indices.length; i++) {
            allIndices.push(objBuffers.indices[i] + vertexOffset);
          }

          if (objBuffers.groups && objBuffers.groups.length > 0) {
            for (const g of objBuffers.groups) {
              const baseApp = sceneObj.appearance || g.appearance;
              const app = (dynamicExcitation !== null && baseApp)
                ? { ...baseApp, excitation: dynamicExcitation }
                : (dynamicExcitation !== null ? { excitation: dynamicExcitation } : baseApp);

              groups.push({
                start: indexOffset + g.start,
                count: g.count,
                appearance: app,
              });
            }
          } else {
            const baseApp = sceneObj.appearance;
            const app = (dynamicExcitation !== null && baseApp)
              ? { ...baseApp, excitation: dynamicExcitation }
              : (dynamicExcitation !== null ? { excitation: dynamicExcitation } : baseApp);

            groups.push({
              start: indexOffset,
              count: objBuffers.indices.length,
              appearance: app,
            });
          }
        }
      }
    }

    return {
      positions: new Float32Array(allPositions),
      normals: new Float32Array(allNormals),
      uvs: new Float32Array(allUvs),
      colors: new Float32Array(allColors),
      indices: new Uint32Array(allIndices),
      vertexCount: allPositions.length / 3,
      indexCount: allIndices.length,
      groups,
    };
  }

  /**
   * Extracts dynamic point light emitters from scene objects whose material or appearance is excited (excitation > 0).
   * In physical optics, matter with excitation radiates photons that illuminate surrounding objects.
   */
  public static extractSceneLights(
    sceneDef: VmlSceneDefinition,
    globalTime: number = 0.0,
    objectLibrary?: Record<string, VmlObjectDefinition>,
    meshLibrary?: Record<string, MeshDefinition>,
    profileLibrary?: Record<string, CurveDefinition>,
    materialLibrary?: Record<string, MaterialDefinition>,
    animationLibrary?: Record<string, AnimationDefinition>
  ): LightDefinition[] {
    const lights: LightDefinition[] = [];
    if (!sceneDef.objects || sceneDef.objects.length === 0) return lights;

    for (const sceneObj of sceneDef.objects) {
      let objectDef: VmlObjectDefinition | undefined;
      if (objectLibrary && objectLibrary[sceneObj.object]) {
        objectDef = objectLibrary[sceneObj.object];
      } else {
        objectDef = this.getBuiltinObject(sceneObj.object);
      }

      if (objectDef) {
        const pos = (sceneObj.position || [0, 0, 0]) as [number, number, number];
        let xyDeg = 0, yzDeg = 0, xzDeg = 0;
        if (Array.isArray(sceneObj.orientation)) {
          xyDeg = sceneObj.orientation[0] || 0;
          yzDeg = sceneObj.orientation[1] || 0;
          xzDeg = sceneObj.orientation[2] || 0;
        } else if (sceneObj.orientation) {
          xyDeg = sceneObj.orientation.xy || 0;
          yzDeg = sceneObj.orientation.yz || 0;
          xzDeg = sceneObj.orientation.xz || 0;
        }
        const baseMotor = Motor3D.fromPlanarTransform(pos, xyDeg, yzDeg, xzDeg);
        let activeMotor = baseMotor;

        let dynamicExcitation: number | null = null;

        if (sceneObj.animation && animationLibrary && animationLibrary[sceneObj.animation]) {
          const anim = animationLibrary[sceneObj.animation];
          const isLoop = sceneObj.loop_anim !== undefined ? sceneObj.loop_anim : (anim.loop_anim ?? false);
          const { localTime, u } = this.evaluateAnimationLocalTime(
            globalTime,
            sceneObj.start_time,
            sceneObj.end_time,
            anim.duration,
            isLoop
          );

          if (anim.motion) {
            const uMotion = this.evaluateAnimationTimingCurve(u, anim.motion.timing, profileLibrary);
            const animMotor = this.evaluateMotionMotor(anim.motion, localTime, uMotion, profileLibrary);
            activeMotor = baseMotor.compose(animMotor);
          }

          if (anim.excitation) {
            const uExc = this.evaluateAnimationTimingCurve(u, anim.excitation.timing, profileLibrary);
            dynamicExcitation = this.evaluateAnimationExcitation(uExc, anim.excitation);
          }
        }

        // Check components or single mesh
        if (objectDef.components && objectDef.components.length > 0) {
          for (const comp of objectDef.components) {
            const compMat = this.resolveMaterial(comp.material || objectDef.material, materialLibrary);
            const exc = dynamicExcitation !== null
              ? dynamicExcitation
              : (sceneObj.appearance?.excitation ?? comp.appearance?.excitation ?? compMat?.excitation ?? 0.0);
            const clampedExc = Math.max(0, Math.min(1, exc));

            if (clampedExc > 0.001) {
              const compPos = (comp.position || [0, 0, 0]) as [number, number, number];
              const [wx, wy, wz] = activeMotor.transformPoint(compPos);

              const optical = this.resolveOpticalProperties(comp.appearance || compMat);
              const colorRgb = optical.colorRgb;

              lights.push({
                name: `${sceneObj.object}_${comp.mesh}_emitter`,
                description: 'Dynamic illumination emitted by excited matter',
                type: 'point',
                color: colorRgb,
                intensity: clampedExc * 30.0,
                position: [wx, wy, wz],
                distance: 120,
                decay: 2.0,
                cast_shadow: true,
              });
            }
          }
        } else {
          const objMat = this.resolveMaterial(objectDef.material, materialLibrary);
          const exc = dynamicExcitation !== null
            ? dynamicExcitation
            : (sceneObj.appearance?.excitation ?? objectDef.appearance?.excitation ?? objMat?.excitation ?? 0.0);
          const clampedExc = Math.max(0, Math.min(1, exc));

          if (clampedExc > 0.001) {
            const [wx, wy, wz] = activeMotor.transformPoint([0, 0, 0]);
            const optical = this.resolveOpticalProperties(objectDef.appearance || objMat);
            const colorRgb = optical.colorRgb;

            lights.push({
              name: `${sceneObj.object}_emitter`,
              description: 'Dynamic illumination emitted by excited matter',
              type: 'point',
              color: colorRgb,
              intensity: clampedExc * 30.0,
              position: [wx, wy, wz],
              distance: 120,
              decay: 2.0,
              cast_shadow: true,
            });
          }
        }
      }
    }

    return lights;
  }

  /**
   * Extracts emitted light sources from an object definition if the object or its components are in an excited state.
   */
  public static extractObjectLights(
    objectDef: VmlObjectDefinition,
    materialLibrary?: Record<string, MaterialDefinition>
  ): LightDefinition[] {
    const lights: LightDefinition[] = [];
    if (!objectDef) return lights;

    if (objectDef.components && objectDef.components.length > 0) {
      for (const comp of objectDef.components) {
        const compMat = this.resolveMaterial(comp.material || objectDef.material, materialLibrary);
        const exc = comp.appearance?.excitation ?? compMat?.excitation ?? objectDef.appearance?.excitation ?? 0.0;
        const clampedExc = Math.max(0, Math.min(1, exc));
        if (clampedExc > 0.001) {
          const optical = this.resolveOpticalProperties(comp.appearance || compMat);
          const pos = (comp.position || [0, 0, 0]) as [number, number, number];
          lights.push({
            name: `${comp.mesh}_emitter`,
            description: 'Dynamic illumination emitted by excited component',
            type: 'point',
            color: optical.colorRgb,
            intensity: clampedExc * 30.0,
            position: pos,
            distance: 120,
            decay: 2.0,
            cast_shadow: true,
          });
        }
      }
    } else {
      const objMat = this.resolveMaterial(objectDef.material, materialLibrary);
      const exc = objectDef.appearance?.excitation ?? objMat?.excitation ?? 0.0;
      const clampedExc = Math.max(0, Math.min(1, exc));
      if (clampedExc > 0.001) {
        const optical = this.resolveOpticalProperties(objectDef.appearance || objMat);
        lights.push({
          name: `${objectDef.name || 'object'}_emitter`,
          description: 'Dynamic illumination emitted by excited object',
          type: 'point',
          color: optical.colorRgb,
          intensity: clampedExc * 30.0,
          position: [0, 0, 0],
          distance: 120,
          decay: 2.0,
          cast_shadow: true,
        });
      }
    }
    return lights;
  }

  public static generateMaterialPreviewMesh(materialDef: MaterialDefinition): MeshBuffers {
    const config = VisualConfig.getActiveConfig();
    const optical = this.resolveOpticalProperties(materialDef, config);
    const effectiveColor = optical.colorRgb;

    // Smooth UV sphere so surface normals span the full studio environment
    // (dark floor horizon, walls, softbox highlights, and Snell chord thickness gradient).
    const radius = 2.5;
    const stacks = 32;
    const slices = 48;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= stacks; i++) {
      const v = i / stacks;
      const phi = v * Math.PI;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);

      for (let j = 0; j <= slices; j++) {
        const u = j / slices;
        const theta = u * Math.PI * 2;
        const nx = sinPhi * Math.cos(theta);
        const ny = cosPhi;
        const nz = sinPhi * Math.sin(theta);

        positions.push(nx * radius, ny * radius, nz * radius);
        normals.push(nx, ny, nz);
        uvs.push(u, v);
        colors.push(effectiveColor[0], effectiveColor[1], effectiveColor[2]);
      }
    }

    for (let i = 0; i < stacks; i++) {
      for (let j = 0; j < slices; j++) {
        const first = i * (slices + 1) + j;
        const second = first + slices + 1;
        // Outward-facing CCW winding
        indices.push(first, first + 1, second);
        indices.push(first + 1, second + 1, second);
      }
    }

    const groups: MeshGroup[] = [
      {
        start: 0,
        count: indices.length,
        appearance: {
          plasma_energy: typeof materialDef.plasma_energy === 'number' ? Math.max(0.0, materialDef.plasma_energy) : 0.0,
          electron_damping: typeof materialDef.electron_damping === 'number' ? Math.max(0.0, materialDef.electron_damping) : 0.0,
          refractive_index: typeof materialDef.refractive_index === 'number' ? Math.max(1.0, materialDef.refractive_index) : 1.5,
          energy_gap: typeof materialDef.energy_gap === 'number'
            ? Math.max(0.0, materialDef.energy_gap)
            : (typeof materialDef.bandgap === 'number' ? Math.max(0.0, materialDef.bandgap) : 9.0),
          roughness: optical.roughness,
          scattering: typeof materialDef.scattering === 'number' ? Math.max(0.0, materialDef.scattering) : 0.0,
          excitation: optical.excitation,
          color: materialDef.color || [effectiveColor[0], effectiveColor[1], effectiveColor[2]],
          smoothness: optical.smoothness,
          reflectivity: optical.reflectivity,
          transmission: optical.transmission,
          absorption: optical.absorption,
          ior: optical.ior,
          opacity: optical.opacity,
        },
      },
    ];

    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      uvs: new Float32Array(uvs),
      colors: new Float32Array(colors),
      indices: new Uint32Array(indices),
      vertexCount: positions.length / 3,
      indexCount: indices.length,
      groups,
    };
  }

  public static resolveMaterial(
    matName?: string,
    materialLibrary?: Record<string, MaterialDefinition>
  ): MaterialDefinition | undefined {
    if (!matName) return undefined;
    if (materialLibrary && materialLibrary[matName]) {
      return materialLibrary[matName];
    }
    return this.getBuiltinMaterial(matName);
  }

  public static getBuiltinMaterial(name: string): MaterialDefinition | undefined {
    const registry: Record<string, MaterialDefinition> = {
      dark_slate: {
        name: 'DarkSlate',
        description: 'Dense carbonaceous mineral composite with strong absorption',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.6,
        energy_gap: 1.2,
        roughness: 0.55,
        scattering: 900.0,
      },
      matte_white: {
        name: 'MatteWhite',
        description: 'Thermal protective ceramic white coating',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.549,
        energy_gap: 9.0,
        roughness: 0.85,
        scattering: 1000.0,
      },
      glossy_red: {
        name: 'GlossyRed',
        description: 'Opaque pigmented dielectric polymer with selective blue-green absorption',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.5,
        energy_gap: 2.05,
        roughness: 0.15,
        scattering: 800.0,
      },
      polished_metal: {
        name: 'PolishedMetal',
        description: 'Polished silver-like conductor with high Drude plasma energy',
        plasma_energy: 9.0,
        electron_damping: 0.02,
        refractive_index: 1.924,
        energy_gap: 3.9,
        roughness: 0.05,
        scattering: 0.0,
      },
      radiant_sun: {
        name: 'RadiantSun',
        description: 'Active matter with maximum quantum electronic pumping',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.0,
        energy_gap: 2.6,
        roughness: 0.55,
        scattering: 1000.0,
        excitation: 1.0,
      },
      sky_blue: {
        name: 'SkyBlue',
        description: 'Vibrant sky-blue coated dielectric',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.5,
        energy_gap: 2.8,
        roughness: 0.25,
        scattering: 700.0,
        color: '#38bdf8',
      },
      amber_glow: {
        name: 'AmberResin',
        description: 'Warm organic dielectric polymer with selective blue-absorption bandgap',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.539,
        energy_gap: 2.15,
        roughness: 0.12,
        scattering: 0.0,
      },
      amber: {
        name: 'AmberResin',
        description: 'Warm organic dielectric polymer with selective blue-absorption bandgap',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.539,
        energy_gap: 2.15,
        roughness: 0.12,
        scattering: 0.0,
      },
      emerald: {
        name: 'Emerald',
        description: 'Vibrant emerald green coating',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.568,
        energy_gap: 2.5,
        roughness: 0.2,
        scattering: 600.0,
        color: '#10b981',
      },
      gold: {
        name: 'Gold',
        description: 'Noble metal with Drude plasma reflection and 5d->6s interband absorption',
        plasma_energy: 9.0,
        electron_damping: 0.07,
        refractive_index: 3.13,
        energy_gap: 2.4,
        roughness: 0.08,
        scattering: 0.0,
      },
      clear_glass: {
        name: 'ClearGlass',
        description: 'Optically pure transparent glass',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.51,
        energy_gap: 9.0,
        roughness: 0.02,
        scattering: 0.0,
      },
      frosted_glass: {
        name: 'FrostedGlass',
        description: 'Translucent diffusing frosted glass',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.51,
        energy_gap: 9.0,
        roughness: 0.4,
        scattering: 40.0,
      },
      tinted_glass: {
        name: 'TintedGlass',
        description: 'Solar radiation filtered tinted glass',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.51,
        energy_gap: 2.45,
        roughness: 0.02,
        scattering: 0.0,
      },
      diamond: {
        name: 'Diamond',
        description: 'Brilliant optical diamond crystal with high refractive index',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 2.417,
        energy_gap: 5.5,
        roughness: 0.01,
        scattering: 0.0,
      },
      titanium: {
        name: 'Titanium',
        description: 'Aerospace conductor titanium alloy with damped metallic reflectance',
        plasma_energy: 11.2,
        electron_damping: 1.1,
        refractive_index: 2.121,
        energy_gap: 0.0,
        roughness: 0.35,
        scattering: 0.0,
      },
      fused_quartz: {
        name: 'FusedQuartz',
        description: 'Optically pure fused silica glass with wide UV bandgap',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.456,
        energy_gap: 9.0,
        roughness: 0.02,
        scattering: 0.0,
      },
      amber_resin: {
        name: 'AmberResin',
        description: 'Warm organic dielectric polymer with selective blue-absorption bandgap',
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.539,
        energy_gap: 2.15,
        roughness: 0.12,
        scattering: 0.0,
      },
    };
    return registry[name];
  }

  private static getBuiltinMesh(name: string): MeshDefinition | undefined {
    const registry: Record<string, MeshDefinition> = {
      engine_nozzle: {
        profile: 'circle',
        path: { mode: 'sweep', start_point: [0, 0, 0], end_point: [0, 0, 5], curvature: 0.0, scale_profile: [1.5, -0.35, 0.06] },
        caps: { start: true, end: false },
        material: 'dark_slate',
      },
      body_tube: {
        profile: 'circle',
        path: { mode: 'sweep', start_point: [0, 0, 0], end_point: [0, 0, 10], curvature: 0.0, scale_profile: 1.5 },
        caps: { start: false, end: false },
        material: 'matte_white',
      },
      nose_cone: {
        profile: 'circle',
        path: { mode: 'sweep', start_point: [0, 0, 0], end_point: [0, 0, 5], curvature: 0.0, scale_profile: [1.5, -0.3] },
        caps: { start: true, end: false },
        material: 'glossy_red',
      },
      cone: {
        profile: 'circle',
        path: { mode: 'sweep', start_point: [0, 0, 0], end_point: [0, 0, 10], curvature: 0.0, scale_profile: [1.0, -0.1] },
        caps: { start: true, end: false },
        color: '#f59e0b',
        appearance: { roughness: 0.4 },
      },
      sphere: {
        profile: 'semi_circle',
        path: { mode: 'revolute', tiltAngle: 90, offset: 0, traceAngle: 360 },
        color: '#3b82f6',
        appearance: { roughness: 0.2 },
      },
      cylinder: {
        profile: 'circle',
        path: { mode: 'sweep', start_point: [0, 0, 0], end_point: [0, 0, 10], curvature: 0.0, scale_profile: 1.0 },
        caps: { start: true, end: true },
        color: '#10b981',
        appearance: { roughness: 0.3 },
      },
    };

    return registry[name];
  }

  private static getBuiltinObject(name: string): VmlObjectDefinition | undefined {
    const registry: Record<string, VmlObjectDefinition> = {
      rocket: {
        name: 'Rocket',
        components: [
          { mesh: 'engine_nozzle', position: [0, 0, 0], material: 'dark_slate' },
          { mesh: 'body_tube', position: [0, 0, 5], material: 'matte_white' },
          { mesh: 'nose_cone', position: [0, 0, 15], material: 'glossy_red' },
        ],
      },
    };
    return registry[name];
  }

  public static resolveLight(
    lightRef?: SceneLightRef,
    lightLibrary?: Record<string, LightDefinition>
  ): LightDefinition | undefined {
    if (!lightRef) return undefined;
    if (typeof lightRef === 'string') {
      if (lightLibrary && lightLibrary[lightRef]) {
        return lightLibrary[lightRef];
      }
      return this.getBuiltinLight(lightRef);
    }
    return lightRef;
  }

  public static getBuiltinLight(name: string): LightDefinition | undefined {
    const registry: Record<string, LightDefinition> = {
      sunlight: {
        name: 'Sunlight',
        type: 'directional',
        color: '#ffffff',
        intensity: 1.5,
        position: [30, 50, 40],
        target: [0, 0, 0],
        cast_shadow: true,
      },
      spotlight: {
        name: 'Spotlight',
        type: 'spot',
        color: '#e0f2fe',
        intensity: 2.0,
        position: [10, 20, 15],
        target: [0, 0, 0],
        angle: 45,
        penumbra: 0.3,
        distance: 100,
        decay: 1.0,
        cast_shadow: true,
      },
      point_lamp: {
        name: 'PointLamp',
        type: 'point',
        color: '#fef08a',
        intensity: 1.2,
        position: [5, 10, 5],
        distance: 50,
        decay: 2.0,
      },
      studio_rig: {
        name: 'StudioRig',
        lights: [
          { type: 'ambient', color: '#f8fafc', intensity: 0.6 },
          { type: 'hemisphere', color: '#e0e7ff', ground_color: '#334155', intensity: 0.8 },
          { type: 'directional', color: '#ffffff', intensity: 1.4, position: [30, 50, 40], target: [0, 0, 0], cast_shadow: true },
          { type: 'directional', color: '#818cf8', intensity: 0.8, position: [-30, -20, -30], target: [0, 0, 0] },
          { type: 'directional', color: '#38bdf8', intensity: 0.5, position: [0, -30, 20], target: [0, 0, 0] },
        ],
      },
      material_preview: {
        name: 'MaterialPreviewLight',
        description: 'Single uniform light source dispersing light evenly for material preview',
        type: 'ambient',
        color: '#ffffff',
        intensity: 1.2,
      },
    };
    return registry[name];
  }

  public static getMaterialPreviewLight(): LightDefinition {
    return {
      name: 'MaterialPreviewLight',
      description: 'Single uniform light source dispersing light evenly for material preview',
      type: 'ambient',
      color: '#ffffff',
      intensity: 1.2,
    };
  }

  public static generateLightPreviewMesh(lightDef: LightDefinition): MeshBuffers {
    const allPositions: number[] = [];
    const allNormals: number[] = [];
    const allUvs: number[] = [];
    const allColors: number[] = [];
    const allIndices: number[] = [];
    const groups: MeshGroup[] = [];

    const addSphere = (
      cx: number, cy: number, cz: number,
      radius: number,
      colorRgb: [number, number, number],
      appearance: AppearanceConfig
    ) => {
      const vOffset = allPositions.length / 3;
      const iOffset = allIndices.length;
      const latBands = 24;
      const longBands = 24;

      for (let lat = 0; lat <= latBands; lat++) {
        const theta = (lat * Math.PI) / latBands;
        const sinTheta = Math.sin(theta);
        const cosTheta = Math.cos(theta);

        for (let lon = 0; lon <= longBands; lon++) {
          const phi = (lon * 2 * Math.PI) / longBands;
          const sinPhi = Math.sin(phi);
          const cosPhi = Math.cos(phi);

          const nx = cosPhi * sinTheta;
          const ny = cosTheta;
          const nz = sinPhi * sinTheta;

          allPositions.push(cx + radius * nx, cy + radius * ny, cz + radius * nz);
          allNormals.push(nx, ny, nz);
          allUvs.push(lon / longBands, 1 - lat / latBands);
          allColors.push(colorRgb[0], colorRgb[1], colorRgb[2]);
        }
      }

      for (let lat = 0; lat < latBands; lat++) {
        for (let lon = 0; lon < longBands; lon++) {
          const first = vOffset + lat * (longBands + 1) + lon;
          const second = first + longBands + 1;

          allIndices.push(first, second, first + 1);
          allIndices.push(second, second + 1, first + 1);
        }
      }

      groups.push({
        start: iOffset,
        count: allIndices.length - iOffset,
        appearance,
      });
    };

    const addGroundDisk = (radius: number, segments: number) => {
      const vOffset = allPositions.length / 3;
      const iOffset = allIndices.length;
      const diskColor = [0.2, 0.25, 0.33];

      allPositions.push(0, 0, 0);
      allNormals.push(0, 1, 0);
      allUvs.push(0.5, 0.5);
      allColors.push(diskColor[0], diskColor[1], diskColor[2]);

      for (let i = 0; i <= segments; i++) {
        const angle = (i / segments) * 2 * Math.PI;
        const x = radius * Math.cos(angle);
        const z = radius * Math.sin(angle);

        allPositions.push(x, 0, z);
        allNormals.push(0, 1, 0);
        allUvs.push(0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle));
        allColors.push(diskColor[0], diskColor[1], diskColor[2]);
      }

      for (let i = 0; i < segments; i++) {
        allIndices.push(vOffset, vOffset + 1 + i, vOffset + 2 + i);
      }

      groups.push({
        start: iOffset,
        count: allIndices.length - iOffset,
        appearance: {
          color: '#334155',
          roughness: 0.65,
          reflectivity: 0.35,
        },
      });
    };

    // 1. Add Ground Pedestal
    addGroundDisk(10.0, 36);

    // 2. Add Test Subject Sphere (Central sphere receiving illumination)
    addSphere(0, 3.0, 0, 3.0, [0.95, 0.95, 0.98], {
      color: '#f8fafc',
      roughness: 0.25,
      reflectivity: 0.85,
    });

    // 3. Add Light Source Emitter Indicator
    const lightRgb = this.parseColorToRgb(lightDef.color || '#fef08a');
    let emitPos: [number, number, number] = [6, 10, 6];
    if (lightDef.position) {
      const px = lightDef.position[0];
      const py = lightDef.position[1];
      const pz = lightDef.position[2];
      const dist = Math.hypot(px, py - 3, pz);
      if (dist > 16) {
        const scale = 14.0 / dist;
        emitPos = [px * scale, 3 + (py - 3) * scale, pz * scale];
      } else {
        emitPos = [px, py, pz];
      }
    }

    addSphere(emitPos[0], emitPos[1], emitPos[2], 0.6, lightRgb, {
      color: lightDef.color || '#fef08a',
      roughness: 0.05,
      reflectivity: 1.0,
    });

    return {
      positions: new Float32Array(allPositions),
      normals: new Float32Array(allNormals),
      uvs: new Float32Array(allUvs),
      colors: new Float32Array(allColors),
      indices: new Uint32Array(allIndices),
      vertexCount: allPositions.length / 3,
      indexCount: allIndices.length,
      groups,
    };
  }
}
