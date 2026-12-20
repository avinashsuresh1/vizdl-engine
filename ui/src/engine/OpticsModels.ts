/**
 * Encapsulated optical model classes for VizDL v1.1.
 *
 * Mirrors Rust `src/optics_models.rs`. Each distinct physical or empirical
 * method lives in its own named class that owns its parameters and evaluation
 * logic, keeping callers and shader constants free of inline magic numbers.
 */

import { HC_EV_NM } from './PhysicalConstants';
import { getSpectralGrid, SPECTRAL_SAMPLE_COUNT } from './VisualConfig';
import { ComplexGA } from './GeometricAlgebra';

/**
 * Exact free-electron Drude plasma response:
 * eps_Drude(w) = -wp^2 / (w^2 + i*gamma*w)
 * Contains zero empirical constants.
 */
export class DrudeFreeElectronModel {
  public permittivity(
    plasmaEnergyEv: number,
    dampingEv: number,
    photonEnergyEv: number
  ): ComplexGA {
    const wp = Math.max(0.0, plasmaEnergyEv);
    const gamma = Math.max(0.0, dampingEv);
    const w = Math.max(1e-6, photonEnergyEv);
    const wpSq = wp * wp;
    const denom = w * w + gamma * gamma;
    const eps1 = -wpSq / denom;
    const eps2 = (wpSq * gamma) / Math.max(1e-6, w * denom);
    return new ComplexGA(eps1, eps2);
  }
}

/**
 * Empirical Tauc / van Hove direct interband absorption onset model for conductors:
 * delta_eps2(w) = strengthCoeff * ((w - onsetRatio * Eg) / Eg)^exponent
 */
export class TaucInterbandModel {
  constructor(
    public readonly minBandgapEv: number,
    public readonly onsetRatio: number,
    public readonly strengthCoeff: number,
    public readonly exponent: number
  ) {}

  /**
   * Preset fitted to Johnson & Christy (1972) measured gold normal-incidence
   * reflectance across 420–670 nm (RMS error 0.017).
   */
  public static goldJohnsonChristy1972(): TaucInterbandModel {
    return new TaucInterbandModel(0.10, 0.87, 18.0, 0.85);
  }

  public deltaEps2(energyGapEv: number, photonEnergyEv: number): number {
    const eg = Math.max(0.0, energyGapEv);
    const w = Math.max(1e-6, photonEnergyEv);
    if (eg <= this.minBandgapEv) return 0.0;
    const onset = this.onsetRatio * eg;
    if (w < onset) return 0.0;
    const delta = (w - onset) / Math.max(1e-6, eg);
    return this.strengthCoeff * Math.pow(delta, this.exponent);
  }
}

/**
 * Empirical linear-ramp Urbach absorption edge approximation for dielectrics
 * above `energy_gap`.
 */
export class UrbachAbsorptionEdgeModel {
  constructor(
    public readonly edgeWidthEv: number,
    public readonly extinctionMax: number,
    public readonly tailFraction: number,
    public readonly polarizabilityScale: number,
    public readonly minPolarizabilityFactor: number
  ) {}

  public static defaultDielectric(): UrbachAbsorptionEdgeModel {
    return new UrbachAbsorptionEdgeModel(0.50, 0.15, 0.30, 1.42, 0.25);
  }

  public extinction(epsInf: number, energyGapEv: number, photonEnergyEv: number): number {
    const nStatic = Math.sqrt(Math.max(1.0, epsInf));
    const eg = Math.max(0.0, energyGapEv);
    const w = Math.max(1e-6, photonEnergyEv);
    if (w < eg) return 0.0;
    const uPol = Math.max(0.0, Math.min(1.0, (nStatic - 1.0) / this.polarizabilityScale));
    const delta = (w - eg) / Math.max(1e-6, this.edgeWidthEv);
    const edge = Math.max(0.0, Math.min(1.0, this.tailFraction + (1.0 - this.tailFraction) * delta));
    return this.extinctionMax * Math.max(this.minPolarizabilityFactor, uPol) * edge;
  }
}

/**
 * Bulk optical path and volumetric scattering model encapsulating the
 * characteristic sample thickness used when geometry thickness is omitted.
 */
export class VolumetricMediumModel {
  constructor(
    public readonly sampleRadiusUm: number,
    public readonly opticalPathDepthM: number,
    public readonly maxHgAnisotropy: number
  ) {}

  public static defaultPreview(): VolumetricMediumModel {
    return new VolumetricMediumModel(1.65, 0.005, 0.72);
  }

  public beerLambertTransmittance(kappa: number, photonEnergyEv: number): number {
    const lambdaUm = (HC_EV_NM / Math.max(1e-6, photonEnergyEv)) * 1e-3;
    const pathUm = 2.0 * Math.max(0.0, this.sampleRadiusUm);
    return Math.exp(-(4.0 * Math.PI * Math.max(0.0, kappa) * pathUm) / Math.max(1e-6, lambdaUm));
  }

  public scatteringTransmittance(scatteringPerM: number): number {
    return Math.exp(-Math.max(0.0, scatteringPerM) * Math.max(0.0, this.opticalPathDepthM));
  }

  public anisotropy(roughness: number): number {
    const clamped = Math.max(0.0, Math.min(1.0, roughness));
    return this.maxHgAnisotropy * (1.0 - clamped);
  }
}

/**
 * Composed VizDL v1.1 optical model uniting free-electron Drude dispersion,
 * interband conductor absorption, dielectric absorption-edge extinction, and
 * volumetric scattering with zero inline magic numbers.
 */
export class UnifiedOpticalModel {
  constructor(
    public readonly drude: DrudeFreeElectronModel,
    public readonly interband: TaucInterbandModel,
    public readonly dielectricEdge: UrbachAbsorptionEdgeModel,
    public readonly medium: VolumetricMediumModel
  ) {}

  public static v1_1Default(): UnifiedOpticalModel {
    return new UnifiedOpticalModel(
      new DrudeFreeElectronModel(),
      TaucInterbandModel.goldJohnsonChristy1972(),
      UrbachAbsorptionEdgeModel.defaultDielectric(),
      VolumetricMediumModel.defaultPreview()
    );
  }

  public permittivity(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    photonEnergyEv: number
  ): ComplexGA {
    const wp = Math.max(0.0, plasmaEnergyEv);
    const ei = Math.max(1.0, epsInf);
    const drudeEps = this.drude.permittivity(wp, dampingEv, photonEnergyEv);
    const extraEps2 = wp > 0.0 ? this.interband.deltaEps2(energyGapEv, photonEnergyEv) : 0.0;
    return new ComplexGA(ei + drudeEps.s, drudeEps.b + extraEps2);
  }

  public refractiveIndex(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    photonEnergyEv: number
  ): ComplexGA {
    if (Math.max(0.0, plasmaEnergyEv) > 0.0) {
      return this.permittivity(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, photonEnergyEv).sqrt();
    }
    const nStatic = Math.sqrt(Math.max(1.0, epsInf));
    const kappa = this.dielectricEdge.extinction(epsInf, energyGapEv, photonEnergyEv);
    return new ComplexGA(nStatic, kappa);
  }

  public reflectance(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    photonEnergyEv: number
  ): number {
    const nTilde = this.refractiveIndex(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, photonEnergyEv);
    const num = nTilde.sub(ComplexGA.ONE);
    const den = nTilde.add(ComplexGA.ONE);
    return Math.max(0, Math.min(1, num.div(den).normSquared()));
  }

  public transmission(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    scatteringPerM: number,
    photonEnergyEv: number
  ): number {
    const nTilde = this.refractiveIndex(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, photonEnergyEv);
    const num = nTilde.sub(ComplexGA.ONE);
    const den = nTilde.add(ComplexGA.ONE);
    const r = Math.max(0, Math.min(1, num.div(den).normSquared()));
    const unabsorbed = Math.max(0, 1.0 - r);
    const beer = this.medium.beerLambertTransmittance(nTilde.b, photonEnergyEv);
    const scatterTrans = this.medium.scatteringTransmittance(scatteringPerM);
    return Math.max(0, Math.min(1, unabsorbed * beer * scatterTrans));
  }

  public spectralRgb(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number
  ): [number, number, number] {
    const grid = getSpectralGrid();
    let rAccum = 0.0;
    let gAccum = 0.0;
    let bAccum = 0.0;
    const isConductor = Math.max(0.0, plasmaEnergyEv) > 0.0;

    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
      const w = grid.photonEnergiesEv[i];
      const nTilde = this.refractiveIndex(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, w);
      let sample: number;
      if (isConductor) {
        const num = nTilde.sub(ComplexGA.ONE);
        const den = nTilde.add(ComplexGA.ONE);
        sample = Math.max(0, Math.min(1, num.div(den).normSquared()));
      } else {
        sample = Math.max(0, Math.min(1, this.medium.beerLambertTransmittance(nTilde.b, w)));
      }
      rAccum += sample * grid.weightsR[i];
      gAccum += sample * grid.weightsG[i];
      bAccum += sample * grid.weightsB[i];
    }

    return [
      Math.max(0, Math.min(1, rAccum)),
      Math.max(0, Math.min(1, gAccum)),
      Math.max(0, Math.min(1, bAccum)),
    ];
  }

  public photopicReflectance(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number
  ): number {
    const grid = getSpectralGrid();
    let totalR = 0.0;
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
      const w = grid.photonEnergiesEv[i];
      totalR += this.reflectance(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, w) * grid.weightsPhotopicY[i];
    }
    return Math.max(0, Math.min(1, totalR));
  }

  public photopicTransmission(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    scatteringPerM: number
  ): number {
    const grid = getSpectralGrid();
    let totalT = 0.0;
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
      const w = grid.photonEnergiesEv[i];
      totalT +=
        this.transmission(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, scatteringPerM, w) *
        grid.weightsPhotopicY[i];
    }
    return Math.max(0, Math.min(1, totalT));
  }

  public photopicIor(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number
  ): number {
    const grid = getSpectralGrid();
    let totalN = 0.0;
    for (let i = 0; i < SPECTRAL_SAMPLE_COUNT; i++) {
      const w = grid.photonEnergiesEv[i];
      const nTilde = this.refractiveIndex(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, w);
      totalN += nTilde.s * grid.weightsPhotopicY[i];
    }
    return Math.max(1.0, totalN);
  }

  public photopicAbsorption(
    plasmaEnergyEv: number,
    dampingEv: number,
    epsInf: number,
    energyGapEv: number,
    scatteringPerM: number
  ): number {
    const r = this.photopicReflectance(plasmaEnergyEv, dampingEv, epsInf, energyGapEv);
    const t = this.photopicTransmission(plasmaEnergyEv, dampingEv, epsInf, energyGapEv, scatteringPerM);
    const a = 1.0 - (r + t);
    return a < 1e-4 ? 0.0 : Math.max(0, Math.min(1, a));
  }
}
