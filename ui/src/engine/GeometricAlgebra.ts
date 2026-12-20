/**
 * 3D Geometric Algebra ($\mathcal{G}_3$ / 3D PGA) Engine for VizDL
 *
 * Implements deterministic bivector rotors and motors for:
 * 1. Planar orientations (XY, YZ, XZ) without gimbal lock
 * 2. Scene object motor transformations (orientation + position)
 * 3. Continuous frame transport along curve sweep paths
 */

import { UnifiedOpticalModel } from './OpticsModels';

// Lazily instantiated so module evaluation order between GeometricAlgebra and
// OpticsModels cannot hit a temporal dead zone.
let cachedOpticalModel: UnifiedOpticalModel | null = null;
function getDefaultOpticalModel(): UnifiedOpticalModel {
  if (cachedOpticalModel === null) {
    cachedOpticalModel = UnifiedOpticalModel.v1_1Default();
  }
  return cachedOpticalModel;
}

export class Bivector3D {
  public yz: number; // e23 (rotations around X)
  public xz: number; // e31 (rotations around Y)
  public xy: number; // e12 (rotations around Z)

  constructor(yz: number = 0, xz: number = 0, xy: number = 0) {
    this.yz = yz;
    this.xz = xz;
    this.xy = xy;
  }

  public normSquared(): number {
    return this.yz * this.yz + this.xz * this.xz + this.xy * this.xy;
  }

  public norm(): number {
    return Math.sqrt(this.normSquared());
  }
}

/**
 * Planar spinor / even multivector in 2D Geometric Algebra ($\mathcal{G}_2^+$).
 * Isomorphic to the field of complex numbers $\mathbb{C}$:
 * $z = s + b I$, where $I = e_{12}$ is the unit plane bivector satisfying $I^2 = -1$.
 */
export class ComplexGA {
  public s: number; // Scalar component (Real part)
  public b: number; // Bivector component along I = e12 (Imaginary part)

  public static readonly ZERO = new ComplexGA(0.0, 0.0);
  public static readonly ONE = new ComplexGA(1.0, 0.0);
  public static readonly I = new ComplexGA(0.0, 1.0);

  constructor(s: number = 0.0, b: number = 0.0) {
    this.s = s;
    this.b = b;
  }

  public normSquared(): number {
    return this.s * this.s + this.b * this.b;
  }

  public norm(): number {
    return Math.sqrt(this.normSquared());
  }

  /** Reversion of the even multivector: $\widetilde{z} = s - b I$ (complex conjugate) */
  public reverse(): ComplexGA {
    return new ComplexGA(this.s, -this.b);
  }

  /** Geometric product of two planar even multivectors: $z_1 \cdot z_2$ */
  public mul(other: ComplexGA): ComplexGA {
    return new ComplexGA(
      this.s * other.s - this.b * other.b,
      this.s * other.b + this.b * other.s
    );
  }

  /** Geometric inverse: $z^{-1} = \widetilde{z} / \|z\|^2$ */
  public inv(): ComplexGA {
    const n2 = this.normSquared();
    if (n2 > 1e-18) {
      return new ComplexGA(this.s / n2, -this.b / n2);
    }
    return ComplexGA.ZERO;
  }

  /** Geometric division: $z_1 / z_2 = z_1 \cdot z_2^{-1}$ */
  public div(other: ComplexGA): ComplexGA {
    return this.mul(other.inv());
  }

  public add(other: ComplexGA): ComplexGA {
    return new ComplexGA(this.s + other.s, this.b + other.b);
  }

  public sub(other: ComplexGA): ComplexGA {
    return new ComplexGA(this.s - other.s, this.b - other.b);
  }

  public scale(factor: number): ComplexGA {
    return new ComplexGA(this.s * factor, this.b * factor);
  }

  /**
   * Analytical principal square root in Geometric Algebra: $\sqrt{z} = u + v I$
   * such that $(u + v I)^2 = s + b I$.
   */
  public sqrt(): ComplexGA {
    const r = this.norm();
    const u = Math.sqrt(Math.max(0, (r + this.s) * 0.5));
    const sign = this.b < 0.0 ? -1.0 : 1.0;
    const v = sign * Math.sqrt(Math.max(0, (r - this.s) * 0.5));
    return new ComplexGA(u, v);
  }

  /**
   * Evaluates the unified VizDL v1.1 7-parameter complex relative permittivity
   * by delegating to `UnifiedOpticalModel.v1_1Default()`.
   */
  public static drudeInterbandPermittivity(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    photonEnergyEv: number
  ): ComplexGA {
    return getDefaultOpticalModel().permittivity(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv,
      photonEnergyEv
    );
  }

  /**
   * Computes complex refractive index n~ = n + i*k via `UnifiedOpticalModel.v1_1Default()`.
   */
  public static drudeInterbandRefractiveIndex(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    photonEnergyEv: number
  ): ComplexGA {
    return getDefaultOpticalModel().refractiveIndex(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv,
      photonEnergyEv
    );
  }

  /** Exact power reflectance R = |(n~ - 1)/(n~ + 1)|^2 at normal incidence. */
  public static drudeInterbandReflectance(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    photonEnergyEv: number
  ): number {
    return getDefaultOpticalModel().reflectance(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv,
      photonEnergyEv
    );
  }

  /** Spectral transmittance combining Beer-Lambert extinction and volumetric scattering. */
  public static drudeInterbandTransmission(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    scatteringPerM: number,
    photonEnergyEv: number
  ): number {
    return getDefaultOpticalModel().transmission(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv,
      scatteringPerM,
      photonEnergyEv
    );
  }

  /** sRGB intrinsic color integrated over the 36-point CIE 1931 spectral grid. */
  public static drudeInterbandSpectralRgb(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number
  ): [number, number, number] {
    return getDefaultOpticalModel().spectralRgb(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv
    );
  }

  /** Photopic luminous reflectance integrated over the 36-wavelength spectral grid. */
  public static drudeInterbandPhotopicReflectance(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number
  ): number {
    return getDefaultOpticalModel().photopicReflectance(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv
    );
  }

  /** Photopic luminous transmission integrated over the 36-wavelength spectral grid. */
  public static drudeInterbandPhotopicTransmission(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    scatteringPerM: number
  ): number {
    return getDefaultOpticalModel().photopicTransmission(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv,
      scatteringPerM
    );
  }

  /** Photopic refractive index integrated over the 36-wavelength spectral grid. */
  public static drudeInterbandPhotopicIor(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number
  ): number {
    return getDefaultOpticalModel().photopicIor(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv
    );
  }

  /** Photopic absorption A = 1 - R - T strictly enforcing energy conservation. */
  public static drudeInterbandPhotopicAbsorption(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    scatteringPerM: number
  ): number {
    return getDefaultOpticalModel().photopicAbsorption(
      plasmaEnergyEv,
      dampingEv,
      epsInf,
      energyGapEv,
      scatteringPerM
    );
  }
}

export class Rotor3D {
  public s: number;
  public b: Bivector3D;

  public static readonly IDENTITY = new Rotor3D(1.0, new Bivector3D(0, 0, 0));

  constructor(s: number, b: Bivector3D) {
    this.s = s;
    this.b = b;
    this.normalize();
  }

  public normalize(): void {
    const mag = Math.sqrt(this.s * this.s + this.b.normSquared());
    if (mag > 1e-12) {
      const inv = 1.0 / mag;
      this.s *= inv;
      this.b.yz *= inv;
      this.b.xz *= inv;
      this.b.xy *= inv;
    } else {
      this.s = 1.0;
      this.b.yz = 0;
      this.b.xz = 0;
      this.b.xy = 0;
    }
  }

  /**
   * Creates a rotor for a rotation in the XY plane by angle in radians
   */
  public static fromXyAngle(rad: number): Rotor3D {
    const half = rad * 0.5;
    return new Rotor3D(Math.cos(half), new Bivector3D(0, 0, Math.sin(half)));
  }

  /**
   * Creates a rotor for a rotation in the YZ plane by angle in radians
   */
  public static fromYzAngle(rad: number): Rotor3D {
    const half = rad * 0.5;
    return new Rotor3D(Math.cos(half), new Bivector3D(Math.sin(half), 0, 0));
  }

  /**
   * Creates a rotor for a rotation in the XZ plane by angle in radians
   */
  public static fromXzAngle(rad: number): Rotor3D {
    const half = rad * 0.5;
    return new Rotor3D(Math.cos(half), new Bivector3D(0, Math.sin(half), 0));
  }

  /**
   * Composes 3 planar rotations (in degrees) into a single rotor:
   * Order: XY plane rotation, followed by YZ plane, followed by XZ plane.
   * $R = R_{xz} \cdot R_{yz} \cdot R_{xy}$
   */
  public static fromPlanarRotationsDeg(xyDeg: number, yzDeg: number, xzDeg: number): Rotor3D {
    const rXy = Rotor3D.fromXyAngle((xyDeg * Math.PI) / 180);
    const rYz = Rotor3D.fromYzAngle((yzDeg * Math.PI) / 180);
    const rXz = Rotor3D.fromXzAngle((xzDeg * Math.PI) / 180);

    return rXz.compose(rYz.compose(rXy));
  }

  /**
   * Geometric product of two rotors: $R_1 \cdot R_2$
   */
  public compose(other: Rotor3D): Rotor3D {
    const s1 = this.s;
    const bx1 = this.b.yz;
    const by1 = this.b.xz;
    const bz1 = this.b.xy;

    const s2 = other.s;
    const bx2 = other.b.yz;
    const by2 = other.b.xz;
    const bz2 = other.b.xy;

    const s = s1 * s2 - (bx1 * bx2 + by1 * by2 + bz1 * bz2);
    const yz = s1 * bx2 + bx1 * s2 + (by1 * bz2 - bz1 * by2);
    const xz = s1 * by2 + by1 * s2 + (bz1 * bx2 - bx1 * bz2);
    const xy = s1 * bz2 + bz1 * s2 + (bx1 * by2 - by1 * bx2);

    return new Rotor3D(s, new Bivector3D(yz, xz, xy));
  }

  /**
   * Reversion of the rotor: $\widetilde{R} = s - B$
   */
  public reverse(): Rotor3D {
    return new Rotor3D(this.s, new Bivector3D(-this.b.yz, -this.b.xz, -this.b.xy));
  }

  /**
   * Rotates a 3D vector $\mathbf{v}$ via the sandwich product: $\mathbf{v}' = R \mathbf{v} \widetilde{R}$
   * using the efficient Rodrigues-rotor formula (zero trigonometric calls in the loop)
   */
  public rotateVector(v: [number, number, number]): [number, number, number] {
    const bx = this.b.yz;
    const by = this.b.xz;
    const bz = this.b.xy;

    // t = 2 * (b x v)
    const tx = 2.0 * (by * v[2] - bz * v[1]);
    const ty = 2.0 * (bz * v[0] - bx * v[2]);
    const tz = 2.0 * (bx * v[1] - by * v[0]);

    // v' = v + s * t + (b x t)
    const rx = v[0] + this.s * tx + (by * tz - bz * ty);
    const ry = v[1] + this.s * ty + (bz * tx - bx * tz);
    const rz = v[2] + this.s * tz + (bx * ty - by * tx);

    return [rx, ry, rz];
  }
}

/**
 * 3D PGA Motor combining an orientation rotor and a translation vector
 */
export class Motor3D {
  public rotor: Rotor3D;
  public translation: [number, number, number];

  public static readonly IDENTITY = new Motor3D(Rotor3D.IDENTITY, [0, 0, 0]);

  constructor(rotor: Rotor3D, translation: [number, number, number]) {
    this.rotor = rotor;
    this.translation = translation;
  }

  public static fromPlanarTransform(
    position: [number, number, number],
    xyDeg: number,
    yzDeg: number,
    xzDeg: number
  ): Motor3D {
    const rotor = Rotor3D.fromPlanarRotationsDeg(xyDeg, yzDeg, xzDeg);
    return new Motor3D(rotor, position);
  }

  /**
   * Transforms a 3D point (rotates then translates)
   */
  public transformPoint(p: [number, number, number]): [number, number, number] {
    const rotated = this.rotor.rotateVector(p);
    return [
      rotated[0] + this.translation[0],
      rotated[1] + this.translation[1],
      rotated[2] + this.translation[2],
    ];
  }

  /**
   * Transforms a 3D surface normal (rotates only, normals do not translate)
   */
  public transformNormal(n: [number, number, number]): [number, number, number] {
    return this.rotor.rotateVector(n);
  }

  /**
   * Composes this motor with another motor: $M = M_1 \cdot M_2$
   */
  public compose(other: Motor3D): Motor3D {
    const combinedRotor = this.rotor.compose(other.rotor);
    const rotatedOtherTrans = this.rotor.rotateVector(other.translation);
    const combinedTrans: [number, number, number] = [
      this.translation[0] + rotatedOtherTrans[0],
      this.translation[1] + rotatedOtherTrans[1],
      this.translation[2] + rotatedOtherTrans[2],
    ];
    return new Motor3D(combinedRotor, combinedTrans);
  }
}
