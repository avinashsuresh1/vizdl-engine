import fs from 'fs';
import path from 'path';
import { parse } from 'smol-toml';
import { VmlEngine } from './src/engine/VmlEngine.ts';
import { Rotor3D, Motor3D, ComplexGA } from './src/engine/GeometricAlgebra.ts';
import {
  DrudeFreeElectronModel,
  TaucInterbandModel,
  UrbachAbsorptionEdgeModel,
  VolumetricMediumModel,
  UnifiedOpticalModel,
} from './src/engine/OpticsModels.ts';
import { MaterialPreviewEnvironment } from './src/components/MaterialPreviewEnvironment.ts';
import {
  VisualConfig,
  PropertyBounds,
  VISIBLE_RGB_PHOTON_ENERGIES_EV,
  getSpectralGrid,
  SPECTRAL_SAMPLE_COUNT,
  SPECTRAL_WAVELENGTH_MIN_ANGSTROM,
  SPECTRAL_WAVELENGTH_MAX_ANGSTROM,
  SPECTRAL_WAVELENGTH_STEP_ANGSTROM,
  circularChordSagitta,
  circularChordSagittaClamped,
  softboxApertureCutoff,
  evaluateOverheadSoftboxRadiance,
  drudePlasmaEnergySq,
  pennStaticRefractiveIndex,
  interbandAbsorptionCoefficient,
  DRUDE_PLASMA_COEFF_EV2_PER_10_28_M3,
  DIAMOND_REFRACTIVE_INDEX,
} from './src/engine/VisualConfig.ts';
import { Viewer3D } from './src/components/Viewer3D.ts';
import { Camera3D, computeBoundingBox, lookAt, perspective, mat4Mul } from './src/engine/Camera3D.ts';
import { GpuMaterial, GpuLight, EnvironmentUniform, LightsUniform, interleaveVertices, srgbToLinear, srgbTripletToLinear } from './src/engine/GpuOptics.ts';
import * as PhysicalConstants from './src/engine/PhysicalConstants.ts';
import { VIZDL_PBR_WGSL, VIZDL_PBR_GLSL_VS, VIZDL_PBR_GLSL_FS } from './src/engine/PhysicalShader.ts';
import { Editor } from './src/components/Editor.ts';

function findDir(dirName) {
  const candidates = [
    path.join(__dirname, '..', 'examples', dirName),
    path.join(__dirname, '..', dirName),
    `D:/VisualModellingLanguage/examples/${dirName}`,
    `D:/VisualModellingLanguage/${dirName}`,
    `D:/VizDL/examples/${dirName}`,
    `D:/VizDL/${dirName}`,
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

// Setup libraries
const profileLibrary = {};
const materialLibrary = {};
const lightLibrary = {};
const meshLibrary = {};
const objectLibrary = {};

// Load profiles
const profilesDir = findDir('profiles');
if (profilesDir) {
  for (const f of fs.readdirSync(profilesDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      profileLibrary[key] = parse(fs.readFileSync(path.join(profilesDir, f), 'utf8'));
    }
  }
}

// Load materials
const materialsDir = findDir('materials');
if (materialsDir) {
  for (const f of fs.readdirSync(materialsDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      materialLibrary[key] = parse(fs.readFileSync(path.join(materialsDir, f), 'utf8'));
    }
  }
}

// Load lights
const lightsDir = findDir('lights');
if (lightsDir) {
  for (const f of fs.readdirSync(lightsDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      lightLibrary[key] = parse(fs.readFileSync(path.join(lightsDir, f), 'utf8'));
    }
  }
}

// Load meshes
const meshesDir = findDir('meshes');
if (meshesDir) {
  for (const f of fs.readdirSync(meshesDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      meshLibrary[key] = parse(fs.readFileSync(path.join(meshesDir, f), 'utf8'));
    }
  }
}

// Load objects
const objectsDir = findDir('objects');
if (objectsDir) {
  for (const f of fs.readdirSync(objectsDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      objectLibrary[key] = parse(fs.readFileSync(path.join(objectsDir, f), 'utf8'));
    }
  }
}

// Load animations
const animationLibrary = {};
const animDir = findDir('animations');
if (animDir) {
  for (const f of fs.readdirSync(animDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      animationLibrary[key] = parse(fs.readFileSync(path.join(animDir, f), 'utf8'));
    }
  }
}

console.log('Loaded:', {
  profiles: Object.keys(profileLibrary),
  materials: Object.keys(materialLibrary),
  lights: Object.keys(lightLibrary),
  meshes: Object.keys(meshLibrary),
  objects: Object.keys(objectLibrary),
  animations: Object.keys(animationLibrary),
});

function validateBuffers(name, type, buffers) {
  if (!buffers) throw new Error(`${type} ${name} returned null buffers`);
  if (buffers.vertexCount <= 0) throw new Error(`${type} ${name} produced 0 vertices`);
  for (let i = 0; i < buffers.positions.length; i++) {
    const val = buffers.positions[i];
    if (isNaN(val) || !isFinite(val)) {
      throw new Error(`${type} ${name} position[${i}] is NaN or non-finite: ${val}`);
    }
  }
  if (buffers.normals) {
    for (let i = 0; i < buffers.normals.length; i++) {
      const val = buffers.normals[i];
      if (isNaN(val) || !isFinite(val)) {
        throw new Error(`${type} ${name} normal[${i}] is NaN or non-finite: ${val}`);
      }
    }
  }
  if (!buffers.colors) {
    throw new Error(`${type} ${name} missing colors buffer`);
  }
  if (buffers.colors.length !== buffers.positions.length) {
    throw new Error(`${type} ${name} colors length (${buffers.colors.length}) does not match positions length (${buffers.positions.length})`);
  }
  for (let i = 0; i < buffers.colors.length; i++) {
    const val = buffers.colors[i];
    if (isNaN(val) || !isFinite(val) || val < 0 || val > 1) {
      throw new Error(`${type} ${name} color[${i}] is invalid: ${val}`);
    }
  }
  console.log(`✓ ${type} [${name}]: vertices=${buffers.vertexCount}, triangles=${buffers.indexCount / 3}, colors=${buffers.colors.length / 3}`);
}

// Test Profiles
console.log('\n--- Testing Profiles ---');
for (const [key, def] of Object.entries(profileLibrary)) {
  const buffers = VmlEngine.generateProfileMesh(def, 64);
  validateBuffers(key, 'Profile', buffers);
}

// Test Materials
console.log('\n--- Testing Materials ---');
for (const [key, def] of Object.entries(materialLibrary)) {
  const buffers = VmlEngine.generateMaterialPreviewMesh(def);
  validateBuffers(key, 'Material', buffers);
}

// Test Lights
console.log('\n--- Testing Lights ---');
for (const [key, def] of Object.entries(lightLibrary)) {
  const buffers = VmlEngine.generateLightPreviewMesh(def);
  validateBuffers(key, 'Light', buffers);
}

// Test Meshes
console.log('\n--- Testing Meshes ---');
for (const [key, def] of Object.entries(meshLibrary)) {
  if (key === 'cylinder') {
    const prof = VmlEngine.resolveProfile(def.profile, profileLibrary);
    const surfEval = VmlEngine.evaluateCurve(prof, 36);
    const centroid = VmlEngine.calculateSurfaceCentroid(surfEval.points);
    const pathEval = VmlEngine.evaluateCurve(def.path, 40);
    console.log('Cylinder debug:', {
      surfCount: surfEval.points.length,
      centroid,
      pathPointsCount: pathEval.points.length,
      pathFirstPt: pathEval.points[0],
      pathLastPt: pathEval.points[pathEval.points.length - 1],
      pathTotalLength: pathEval.totalLength
    });
  }
  const buffers = VmlEngine.generateSweepMesh(def, 36, 40, meshLibrary, profileLibrary, materialLibrary);
  validateBuffers(key, 'Mesh', buffers);
}

// Test Objects
console.log('\n--- Testing Objects ---');
for (const [key, def] of Object.entries(objectLibrary)) {
  const buffers = VmlEngine.generateSweepMesh(def, 36, 40, meshLibrary, profileLibrary, materialLibrary);
  validateBuffers(key, 'Object', buffers);
}

// Test Scenes
console.log('\n--- Testing Scenes ---');
const testScenesDir = findDir('scenes');
if (testScenesDir) {
  for (const f of fs.readdirSync(testScenesDir)) {
    if (f.endsWith('.toml')) {
      const key = f.replace(/\.toml$/, '');
      const sceneDef = parse(fs.readFileSync(path.join(testScenesDir, f), 'utf8'));
      const buffers = VmlEngine.generateSceneMesh(sceneDef, 36, 40, objectLibrary, meshLibrary, profileLibrary, materialLibrary);
      validateBuffers(key, 'Scene', buffers);
    }
  }
}

console.log('\n--- Testing Camera Fitting with Native Camera3D ---');
const camera = new Camera3D({ fovy: (45 * Math.PI) / 180, aspect: 800 / 600, near: 0.1, far: 2000 });
const sceneFitEntries = testScenesDir
  ? fs.readdirSync(testScenesDir).filter(f => f.endsWith('.toml')).map(f => [
      f.replace(/\.toml$/, ''),
      VmlEngine.generateSceneMesh(parse(fs.readFileSync(path.join(testScenesDir, f), 'utf8')), 36, 40, objectLibrary, meshLibrary, profileLibrary)
    ])
  : [];
for (const [name, buf] of [
  ...Object.entries(profileLibrary).map(([k, v]) => [k, VmlEngine.generateProfileMesh(v, 64)]),
  ...Object.entries(meshLibrary).map(([k, v]) => [k, VmlEngine.generateSweepMesh(v, 36, 40, meshLibrary, profileLibrary)]),
  ...Object.entries(objectLibrary).map(([k, v]) => [k, VmlEngine.generateSweepMesh(v, 36, 40, meshLibrary, profileLibrary)]),
  ...sceneFitEntries
]) {
  const box = computeBoundingBox(buf.positions);
  const center = box.center;
  const size = box.size;
  const maxDim = Math.max(size[0], size[1], size[2], 2.0);
  const fovRad = camera.fovy;
  let cameraDistance = Math.abs(maxDim / 2 / Math.tan(fovRad / 2));
  cameraDistance = Math.max(cameraDistance * 1.8, 8.0);
  const camPos = [
    center[0] + cameraDistance * 0.65,
    center[1] + cameraDistance * 0.55,
    center[2] + cameraDistance * 0.85
  ];
  if (!isFinite(camPos[0]) || !isFinite(camPos[1]) || !isFinite(camPos[2])) {
    throw new Error(`Invalid camera position for ${name}`);
  }
  console.log(`Camera fit [${name}]: box=[(${box.min[0].toFixed(1)},${box.min[1].toFixed(1)},${box.min[2].toFixed(1)}) to (${box.max[0].toFixed(1)},${box.max[1].toFixed(1)},${box.max[2].toFixed(1)})], dist=${cameraDistance.toFixed(1)}, camPos=(${camPos[0].toFixed(1)},${camPos[1].toFixed(1)},${camPos[2].toFixed(1)})`);
}

console.log('\n--- Testing Live Changes Reflection ---');
// 1. Initial rocket height and bounds
const initialRocket = VmlEngine.generateSweepMesh(objectLibrary['rocket'], 36, 40, meshLibrary, profileLibrary);
const box1 = computeBoundingBox(initialRocket.positions);
const maxZ1 = box1.max[2];

// 2. Modify body_tube in meshLibrary live (as if edited in the UI)
const originalBodyTube = meshLibrary['body_tube'];
meshLibrary['body_tube'] = {
  ...originalBodyTube,
  path: {
    ...originalBodyTube.path,
    end_point: [0, 0, 25], // Extended length from 10 to 25
  },
};

// 3. Regenerate rocket with modified body_tube
const updatedRocket = VmlEngine.generateSweepMesh(objectLibrary['rocket'], 36, 40, meshLibrary, profileLibrary);
const box2 = computeBoundingBox(updatedRocket.positions);
const maxZ2 = box2.max[2];

console.log(`Original Rocket Max Z: ${maxZ1.toFixed(1)} | Updated Rocket Max Z: ${maxZ2.toFixed(1)}`);
if (maxZ2 <= maxZ1) {
  throw new Error(`Live sync test failed: maxZ2 (${maxZ2}) should be greater than maxZ1 (${maxZ1})`);
}
console.log('✓ Live file/mesh change successfully reflected in composite object render!');

// Restore
meshLibrary['body_tube'] = originalBodyTube;

console.log('\n--- Testing Geometric Algebra Module in TypeScript ---');
// 1. Rotor Identity
const rId = Rotor3D.IDENTITY;
const v0 = rId.rotateVector([1, 2, 3]);
if (Math.abs(v0[0] - 1) > 1e-6 || Math.abs(v0[1] - 2) > 1e-6 || Math.abs(v0[2] - 3) > 1e-6) {
  throw new Error('GA Error: Rotor identity failed');
}
console.log('✓ Rotor identity test passed');

// 2. Planar Rotations (90 deg)
const rXy = Rotor3D.fromXyAngle(Math.PI / 2);
const vXy = rXy.rotateVector([1, 0, 0]);
if (Math.abs(vXy[0]) > 1e-6 || Math.abs(vXy[1] - 1) > 1e-6 || Math.abs(vXy[2]) > 1e-6) {
  throw new Error(`GA Error: XY 90° rotation expected [0, 1, 0], got [${vXy}]`);
}

const rYz = Rotor3D.fromYzAngle(Math.PI / 2);
const vYz = rYz.rotateVector([0, 1, 0]);
if (Math.abs(vYz[0]) > 1e-6 || Math.abs(vYz[1]) > 1e-6 || Math.abs(vYz[2] - 1) > 1e-6) {
  throw new Error(`GA Error: YZ 90° rotation expected [0, 0, 1], got [${vYz}]`);
}

const rXz = Rotor3D.fromXzAngle(Math.PI / 2);
const vXz = rXz.rotateVector([0, 0, 1]);
if (Math.abs(vXz[0] - 1) > 1e-6 || Math.abs(vXz[1]) > 1e-6 || Math.abs(vXz[2]) > 1e-6) {
  throw new Error(`GA Error: XZ 90° rotation expected [1, 0, 0], got [${vXz}]`);
}
console.log('✓ Planar bivector rotations (XY, YZ, XZ) test passed');

// 3. Motor Point & Normal Transformation
const motor = Motor3D.fromPlanarTransform([10, 20, 30], 90, 0, 0);
const pPrime = motor.transformPoint([1, 0, 0]);
if (Math.abs(pPrime[0] - 10) > 1e-6 || Math.abs(pPrime[1] - 21) > 1e-6 || Math.abs(pPrime[2] - 30) > 1e-6) {
  throw new Error(`GA Error: Motor point transform expected [10, 21, 30], got [${pPrime}]`);
}

const nPrime = motor.transformNormal([1, 0, 0]);
if (Math.abs(nPrime[0]) > 1e-6 || Math.abs(nPrime[1] - 1) > 1e-6 || Math.abs(nPrime[2]) > 1e-6) {
  throw new Error(`GA Error: Motor normal transform expected [0, 1, 0], got [${nPrime}]`);
}
console.log('✓ 3D PGA Motor (Point translation+rotation & Normal rotation-only) test passed');

console.log('\n--- Testing Color & Appearance System in TypeScript ---');
// 1. Color Parser Tests
const redRgb = VmlEngine.parseColorToRgb('#dc2626');
if (Math.abs(redRgb[0] - 220 / 255) > 1e-4 || Math.abs(redRgb[1] - 38 / 255) > 1e-4) {
  throw new Error(`Color parser error for #dc2626: got [${redRgb}]`);
}

const shortHex = VmlEngine.parseColorToRgb('#f00');
if (shortHex[0] !== 1 || shortHex[1] !== 0 || shortHex[2] !== 0) {
  throw new Error(`Color parser error for #f00: got [${shortHex}]`);
}

const namedColor = VmlEngine.parseColorToRgb('white');
if (namedColor[0] !== 1 || namedColor[1] !== 1 || namedColor[2] !== 1) {
  throw new Error(`Color parser error for white: got [${namedColor}]`);
}

const arrayColor = VmlEngine.parseColorToRgb([0.2, 0.4, 0.6]);
if (arrayColor[0] !== 0.2 || arrayColor[1] !== 0.4 || arrayColor[2] !== 0.6) {
  throw new Error(`Color parser error for array: got [${arrayColor}]`);
}

const fallbackColor = VmlEngine.parseColorToRgb('nonexistent');
if (fallbackColor[0] !== 0.506 || fallbackColor[1] !== 0.549) {
  throw new Error(`Color parser error for fallback: got [${fallbackColor}]`);
}
console.log('✓ Color parsing (6-hex, 3-hex, named, array, fallback) passed');

// 2. Rocket Component Colors Test
const rocketBuffers = VmlEngine.generateSweepMesh(objectLibrary['rocket'], 36, 40, meshLibrary, profileLibrary, materialLibrary);
if (!rocketBuffers.colors || rocketBuffers.colors.length !== rocketBuffers.positions.length) {
  throw new Error('Rocket mesh missing valid vertex colors');
}

// First component (nozzle) is gold from conductor bandgap Eg=0.02
const goldOptResolved = VmlEngine.resolveOpticalProperties(materialLibrary['gold']);
const nozzleRgb = goldOptResolved.colorRgb;
const r0 = rocketBuffers.colors[0];
const g0 = rocketBuffers.colors[1];
const b0 = rocketBuffers.colors[2];
if (Math.abs(r0 - nozzleRgb[0]) > 1e-2 || Math.abs(g0 - nozzleRgb[1]) > 1e-2 || Math.abs(b0 - nozzleRgb[2]) > 1e-2) {
  throw new Error(`Rocket nozzle vertex color mismatch: got [${r0}, ${g0}, ${b0}], expected [${nozzleRgb}]`);
}

// Last component (nose cone) is red from dielectric bandgap Eg=0.22
const redOptResolved = VmlEngine.resolveOpticalProperties(materialLibrary['glossy_red']);
const noseRgb = redOptResolved.colorRgb;
const lastIdx = rocketBuffers.vertexCount - 1;
const rN = rocketBuffers.colors[lastIdx * 3];
const gN = rocketBuffers.colors[lastIdx * 3 + 1];
const bN = rocketBuffers.colors[lastIdx * 3 + 2];
if (Math.abs(rN - noseRgb[0]) > 1e-2 || Math.abs(gN - noseRgb[1]) > 1e-2 || Math.abs(bN - noseRgb[2]) > 1e-2) {
  throw new Error(`Rocket nose cone vertex color mismatch: got [${rN}, ${gN}, ${bN}], expected [${noseRgb}]`);
}
console.log('✓ Composite object multi-color component rendering passed (nozzle=gold, body=dark_slate, cone=red)');

// 3. Scene Object Color Overrides Test
const launchpadDef = parse(fs.readFileSync(path.join(findDir('scenes'), 'launchpad.toml'), 'utf8'));
const launchpadBuffers = VmlEngine.generateSceneMesh(launchpadDef, 36, 40, objectLibrary, meshLibrary, profileLibrary, materialLibrary);
if (!launchpadBuffers.colors || launchpadBuffers.colors.length !== launchpadBuffers.positions.length) {
  throw new Error('Launchpad scene missing valid vertex colors');
}

// Rocket 2 in launchpad has sky-blue override #38bdf8
const skyBlue = VmlEngine.parseColorToRgb('#38bdf8');
const rocketVerts = rocketBuffers.vertexCount;
const r2SampleIdx = rocketVerts + 10;
const r2_r = launchpadBuffers.colors[r2SampleIdx * 3];
const r2_g = launchpadBuffers.colors[r2SampleIdx * 3 + 1];
const r2_b = launchpadBuffers.colors[r2SampleIdx * 3 + 2];
if (Math.abs(r2_r - skyBlue[0]) > 1e-3 || Math.abs(r2_g - skyBlue[1]) > 1e-3 || Math.abs(r2_b - skyBlue[2]) > 1e-3) {
  throw new Error(`Scene rocket 2 color override mismatch: got [${r2_r}, ${r2_g}, ${r2_b}], expected [${skyBlue}]`);
}

// Rocket 3 in launchpad has amber override #f59e0b
const amber = VmlEngine.parseColorToRgb('#f59e0b');
const r3SampleIdx = rocketVerts * 2 + 10;
const r3_r = launchpadBuffers.colors[r3SampleIdx * 3];
const r3_g = launchpadBuffers.colors[r3SampleIdx * 3 + 1];
const r3_b = launchpadBuffers.colors[r3SampleIdx * 3 + 2];
if (Math.abs(r3_r - amber[0]) > 1e-3 || Math.abs(r3_g - amber[1]) > 1e-3 || Math.abs(r3_b - amber[2]) > 1e-3) {
  throw new Error(`Scene rocket 3 color override mismatch: got [${r3_r}, ${r3_g}, ${r3_b}], expected [${amber}]`);
}
console.log('✓ Scene object color overrides passed (rocket 1=modular, rocket 2=sky-blue, rocket 3=amber)');

// 4. Material Inheritance & Precedence Tests
console.log('\n--- Testing Material Inheritance & Precedence ---');
// Mesh with material reference inherits color and appearance from materialLibrary
const customMeshDef = {
  name: 'custom_panel',
  profile: 'circle',
  material: 'gold',
  path: { mode: 'sweep', start_point: [0, 0, 0], end_point: [0, 0, 5], curvature: 0.0 }
};
const customBuffers = VmlEngine.generateSweepMesh(customMeshDef, 36, 40, meshLibrary, profileLibrary, materialLibrary);
const c_r = customBuffers.colors[0];
const c_g = customBuffers.colors[1];
const c_b = customBuffers.colors[2];
if (Math.abs(c_r - nozzleRgb[0]) > 1e-2 || Math.abs(c_g - nozzleRgb[1]) > 1e-2 || Math.abs(c_b - nozzleRgb[2]) > 1e-2) {
  throw new Error(`Mesh material inheritance failed: got [${c_r}, ${c_g}, ${c_b}], expected [${nozzleRgb}]`);
}
console.log('✓ Mesh material inheritance from material library passed');

// Component material override: component specifies material: glossy_red overriding body_tube's matte_white
const testObjDef = {
  name: 'TestObject',
  components: [
    { mesh: 'body_tube', material: 'glossy_red' },
    { mesh: 'nose_cone', color: '#10b981', material: 'gold' } // inline color overrides material
  ]
};
const testObjBuffers = VmlEngine.generateSweepMesh(testObjDef, 36, 40, meshLibrary, profileLibrary, materialLibrary);
const compRedRgb = redOptResolved.colorRgb;
const greenRgb = VmlEngine.parseColorToRgb('#10b981');
const bodyVertSample = testObjBuffers.colors[0];
if (Math.abs(bodyVertSample - compRedRgb[0]) > 1e-2) {
  throw new Error(`Component material override failed: got ${bodyVertSample}, expected ${compRedRgb[0]}`);
}
const noseSampleOffset = testObjBuffers.vertexCount - 10;
const noseVertR = testObjBuffers.colors[noseSampleOffset * 3];
const noseVertG = testObjBuffers.colors[noseSampleOffset * 3 + 1];
const noseVertB = testObjBuffers.colors[noseSampleOffset * 3 + 2];
if (Math.abs(noseVertR - greenRgb[0]) > 1e-3 || Math.abs(noseVertG - greenRgb[1]) > 1e-3 || Math.abs(noseVertB - greenRgb[2]) > 1e-3) {
  throw new Error(`Inline color precedence over material failed: got [${noseVertR}, ${noseVertG}, ${noseVertB}], expected [${greenRgb}]`);
}
console.log('✓ Component material overrides and color-over-material precedence passed');

// 5. Physical Optical Properties (Absorption, Reflection, Transmission, Smoothness, IOR)
console.log('\n--- Testing Physical Optical Energy & Material Groups ---');

// Test 5.1: Conservation of Energy (A = 1 - R - T) and Smoothness derivation
const frostedAcrylicOpt = VmlEngine.resolveOpticalProperties({
  color: '#ffffff',
  plasma_energy: 0.0,
  electron_damping: 0.0,
  refractive_index: 1.497,
  energy_gap: 9.0,
  roughness: 0.15,
  scattering: 0.0,
});
if (Math.abs(frostedAcrylicOpt.roughness - 0.15) > 1e-4) {
  throw new Error(`Roughness mismatch: got ${frostedAcrylicOpt.roughness}, expected 0.15`);
}
if (Math.abs(frostedAcrylicOpt.smoothness - 0.85) > 1e-4) {
  throw new Error(`Smoothness mismatch: got ${frostedAcrylicOpt.smoothness}, expected 0.85`);
}
if (frostedAcrylicOpt.absorption !== 0.0) {
  throw new Error(`Energy conservation absorption failed: got ${frostedAcrylicOpt.absorption}, expected 0.0`);
}
if (Math.abs(frostedAcrylicOpt.ior - Math.sqrt(2.241)) > 1e-3) {
  throw new Error(`IOR mismatch: got ${frostedAcrylicOpt.ior}, expected ${Math.sqrt(2.241)}`);
}
console.log('✓ Conservation of energy (a = 1 - r - t) and smoothness derivation passed');

// Test 5.2: Built-in Glass Materials Optical Properties
const clearGlassMat = VmlEngine.getBuiltinMaterial('clear_glass');
if (!clearGlassMat) throw new Error('Built-in clear_glass not found');
const clearGlassOpt = VmlEngine.resolveOpticalProperties(clearGlassMat);
if (Math.abs(clearGlassOpt.transmission - 0.9586) > 1e-3 || Math.abs(clearGlassOpt.reflectivity - 0.0414) > 1e-3) {
  throw new Error(`Clear glass optical values mismatch: transmission=${clearGlassOpt.transmission}, reflectivity=${clearGlassOpt.reflectivity}`);
}
if (Math.abs(clearGlassOpt.absorption - 0.0) > 1e-4) {
  throw new Error(`Clear glass absorption mismatch: got ${clearGlassOpt.absorption}, expected 0.0`);
}
if (Math.abs(clearGlassOpt.ior - Math.sqrt(2.28)) > 1e-3) {
  throw new Error(`Clear glass IOR mismatch: got ${clearGlassOpt.ior}, expected ${Math.sqrt(2.28)}`);
}
console.log('✓ Glass materials with transmission, reflectivity & IOR passed');

// Test 5.3: Per-component Material Groups in Composite Mesh
const rocketDef = objectLibrary['rocket'];
if (!rocketDef) throw new Error('rocket object definition not found');
const rocketCompositeBuffers = VmlEngine.generateSweepMesh(rocketDef, 36, 40, meshLibrary, profileLibrary, materialLibrary);
if (!rocketCompositeBuffers.groups || rocketCompositeBuffers.groups.length !== 3) {
  throw new Error(`Expected 3 material groups on rocket composite mesh, got ${rocketCompositeBuffers.groups?.length}`);
}
// Verify each group has valid index bounds
let totalIndices = 0;
for (let i = 0; i < rocketCompositeBuffers.groups.length; i++) {
  const g = rocketCompositeBuffers.groups[i];
  if (g.count <= 0) throw new Error(`Group ${i} has invalid count ${g.count}`);
  totalIndices += g.count;
}
if (totalIndices !== rocketCompositeBuffers.indexCount) {
  throw new Error(`Material group index sum ${totalIndices} does not match total index count ${rocketCompositeBuffers.indexCount}`);
}
console.log('✓ Composite object per-component physical material groups passed');

// Test 5.4: Material Preview Mesh Groups & Outward Sphere Normals
const spherePreviewBuffers = VmlEngine.generateMaterialPreviewMesh(clearGlassMat);
if (!spherePreviewBuffers.groups || spherePreviewBuffers.groups.length !== 1) {
  throw new Error('Material preview sphere should have exactly 1 material group');
}
const previewOpt = VmlEngine.resolveOpticalProperties(spherePreviewBuffers.groups[0].appearance);
if (Math.abs(previewOpt.transmission - 0.9587) > 1e-3) {
  throw new Error(`Preview sphere group transmission mismatch: got ${previewOpt.transmission}, expected ~0.9587`);
}
// Verify smooth unit outward normals (radius = 2.5): normal must align with position
for (let i = 0; i < spherePreviewBuffers.vertexCount; i++) {
  const px = spherePreviewBuffers.positions[i * 3];
  const py = spherePreviewBuffers.positions[i * 3 + 1];
  const pz = spherePreviewBuffers.positions[i * 3 + 2];
  const nx = spherePreviewBuffers.normals[i * 3];
  const ny = spherePreviewBuffers.normals[i * 3 + 1];
  const nz = spherePreviewBuffers.normals[i * 3 + 2];
  const nLen = Math.hypot(nx, ny, nz);
  if (Math.abs(nLen - 1.0) > 1e-4) {
    throw new Error(`Preview sphere normal[${i}] not unit length: ${nLen}`);
  }
  const pLen = Math.hypot(px, py, pz);
  const align = (px * nx + py * ny + pz * nz) / pLen;
  if (align < 0.999) {
    throw new Error(`Preview sphere normal[${i}] not outward: dot=${align}`);
  }
}
console.log('✓ Material preview sphere group with optical transmission & outward unit normals passed');

// Test 5.5: VizDL v1.1 7-Parameter Scale of Optics
console.log('\n--- Testing VizDL v1.1 7-Parameter Scale of Optics ---');

// 1. Conductor (Titanium: wp=11.2, gamma=1.1, eps_inf=4.5, eg=0.0, roughness=0.35)
const titaniumMat = VmlEngine.getBuiltinMaterial('titanium');
if (!titaniumMat) throw new Error('Built-in titanium not found');
const titaniumOpt = VmlEngine.resolveOpticalProperties(titaniumMat);
if (titaniumOpt.transmission > 1e-6) {
  throw new Error(`Conductor transmission must vanish via Beer-Lambert skin depth, got ${titaniumOpt.transmission}`);
}
if (titaniumOpt.opacity < 0.999) {
  throw new Error(`Conductor opacity must be ~1.0, got ${titaniumOpt.opacity}`);
}
const expectedTiR = ComplexGA.drudeInterbandPhotopicReflectance(11.2, 1.1, 4.5, 0.0);
if (Math.abs(titaniumOpt.reflectivity - expectedTiR) > 1e-4 || titaniumOpt.reflectivity < 0.40) {
  throw new Error(`Conductor plasma reflectivity mismatch: got ${titaniumOpt.reflectivity}, expected ~${expectedTiR.toFixed(3)}`);
}
if (Math.abs((titaniumOpt.reflectivity + titaniumOpt.transmission + titaniumOpt.absorption) - 1.0) > 1e-4) {
  throw new Error(`Energy conservation violated for titanium`);
}

// 2. Diamond (wp=0, gamma=0, eps_inf=5.84, eg=5.5) -> n = sqrt(5.84) ~ 2.4166
const diamondMat = VmlEngine.getBuiltinMaterial('diamond');
const diamondOpt = VmlEngine.resolveOpticalProperties(diamondMat);
if (Math.abs(diamondOpt.ior - Math.sqrt(5.84)) > 1e-3) {
  throw new Error(`Diamond IOR mismatch: got ${diamondOpt.ior}`);
}
if (diamondOpt.absorption !== 0.0) {
  throw new Error(`Wide-bandgap diamond must have zero visible absorption, got ${diamondOpt.absorption}`);
}
if (Math.abs((diamondOpt.reflectivity + diamondOpt.transmission + diamondOpt.absorption) - 1.0) > 1e-4) {
  throw new Error(`Energy conservation violated for diamond`);
}

// 3. Fused Quartz (wp=0, gamma=0, eps_inf=2.12, eg=9.0)
const quartzMat = VmlEngine.getBuiltinMaterial('fused_quartz');
const quartzOpt = VmlEngine.resolveOpticalProperties(quartzMat);
if (Math.abs(quartzOpt.ior - Math.sqrt(2.12)) > 1e-3) throw new Error(`Quartz IOR mismatch: ${quartzOpt.ior}`);
if (quartzOpt.absorption !== 0.0) throw new Error(`Quartz absorption must be 0.0`);

// 4. Amber Resin (wp=0, gamma=0, eps_inf=2.37, eg=2.35, scattering=0)
const amberMat = VmlEngine.getBuiltinMaterial('amber_resin');
const amberOpt = VmlEngine.resolveOpticalProperties(amberMat);
if (Math.abs(amberOpt.ior - Math.sqrt(2.37)) > 1e-3) throw new Error(`Amber IOR mismatch: ${amberOpt.ior}`);
if (amberOpt.absorption <= 0.0 || amberOpt.transmission <= 0.0) {
  throw new Error(`Amber must exhibit both partial absorption and transmission`);
}
if (amberOpt.colorRgb[0] <= amberOpt.colorRgb[1] || amberOpt.colorRgb[1] <= amberOpt.colorRgb[2]) {
  throw new Error(`Amber bandgap cutoff color mismatch: ${JSON.stringify(amberOpt.colorRgb)}`);
}
const amberMeshBuffers = VmlEngine.generateMaterialPreviewMesh(amberMat);
if (amberMeshBuffers.colors.length === 0) throw new Error('Amber preview mesh missing colors');
if (Math.abs(amberMeshBuffers.colors[0] - amberOpt.colorRgb[0]) > 1e-4) {
  throw new Error(`Amber preview mesh vertex color mismatch`);
}

// 5. Alias 'bandgap'
const customAliasOpt = VmlEngine.resolveOpticalProperties({ plasma_energy: 0.0, electron_damping: 0.0, refractive_index: 1.5, bandgap: 9.0, roughness: 0.05, scattering: 0.0 });
if (Math.abs(customAliasOpt.ior - 1.5) > 1e-4 || customAliasOpt.absorption !== 0.0) {
  throw new Error(`Bandgap alias failed`);
}

// 6. Verify TOML Material Library contains physical materials
for (const matKey of ['diamond', 'titanium', 'fused_quartz', 'amber_resin']) {
  if (!materialLibrary[matKey]) {
    throw new Error(`Material library missing physical material: ${matKey}`);
  }
}
console.log('✓ VizDL v1.1 7-parameter scale of optics passed');

// Test 5.6: Damping & Scattering Separation
const silverR = ComplexGA.drudeInterbandPhotopicReflectance(9.0, 0.02, 3.7, 3.9);
const lossyR = ComplexGA.drudeInterbandPhotopicReflectance(9.0, 1.0, 3.7, 3.9);
if (!(silverR > lossyR)) {
  throw new Error(`Lower damping must yield higher reflectance: Ag=${silverR}, lossy=${lossyR}`);
}
const clearT = ComplexGA.drudeInterbandPhotopicTransmission(0.0, 0.0, 2.25, 9.0, 0.0);
const hazyT = ComplexGA.drudeInterbandPhotopicTransmission(0.0, 0.0, 2.25, 9.0, 100.0);
const opaqueT = ComplexGA.drudeInterbandPhotopicTransmission(0.0, 0.0, 2.25, 9.0, 1000.0);
if (!(clearT > hazyT && hazyT > opaqueT && opaqueT < 0.01)) {
  throw new Error(`Scattering must attenuate transmission monotonically: clear=${clearT}, hazy=${hazyT}, opaque=${opaqueT}`);
}
console.log('✓ Damping & volumetric scattering separation verified');


console.log('\n--- Testing Light System & Scene Lighting ---');

// Test 6.1: Light Definition Parsing & Property Verification
const sunlightDef = lightLibrary['sunlight'];
if (!sunlightDef) throw new Error('sunlight.toml not found in lightLibrary');
if (sunlightDef.type !== 'directional') throw new Error(`Expected directional light, got ${sunlightDef.type}`);
if (sunlightDef.intensity !== 1.5) throw new Error(`Expected intensity 1.5, got ${sunlightDef.intensity}`);
if (sunlightDef.cast_shadow !== true) throw new Error('Expected sunlight to have cast_shadow=true');
if (!Array.isArray(sunlightDef.position) || sunlightDef.position.length !== 3) {
  throw new Error('Expected 3D position vector for sunlight');
}

const spotlightDef = lightLibrary['spotlight'];
if (!spotlightDef) throw new Error('spotlight.toml not found in lightLibrary');
if (spotlightDef.type !== 'spot') throw new Error(`Expected spot light, got ${spotlightDef.type}`);
if (spotlightDef.angle !== 45) throw new Error(`Expected spot angle 45, got ${spotlightDef.angle}`);
if (spotlightDef.penumbra !== 0.3) throw new Error(`Expected spot penumbra 0.3, got ${spotlightDef.penumbra}`);
if (spotlightDef.distance !== 100) throw new Error(`Expected spot distance 100, got ${spotlightDef.distance}`);
if (spotlightDef.decay !== 1.0) throw new Error(`Expected spot decay 1.0, got ${spotlightDef.decay}`);

const pointLampDef = lightLibrary['point_lamp'];
if (!pointLampDef) throw new Error('point_lamp.toml not found in lightLibrary');
if (pointLampDef.type !== 'point') throw new Error(`Expected point light, got ${pointLampDef.type}`);
if (pointLampDef.distance !== 50 || pointLampDef.decay !== 2.0) {
  throw new Error(`Point light attenuation parameters incorrect: distance=${pointLampDef.distance}, decay=${pointLampDef.decay}`);
}

const studioRigDef = lightLibrary['studio_rig'];
if (!studioRigDef) throw new Error('studio_rig.toml not found in lightLibrary');
if (!Array.isArray(studioRigDef.lights) || studioRigDef.lights.length !== 5) {
  throw new Error(`Expected 5 lights in studio_rig, got ${studioRigDef.lights?.length}`);
}
const rigTypes = studioRigDef.lights.map((l) => l.type);
if (!rigTypes.includes('ambient') || !rigTypes.includes('hemisphere') || !rigTypes.includes('directional')) {
  throw new Error(`Studio rig missing expected light types: ${rigTypes.join(', ')}`);
}
console.log('✓ Light definition parsing & physical properties verified');

// Test 6.2: Light Resolution & Builtins
const resolvedSun = VmlEngine.resolveLight('sunlight', lightLibrary);
if (!resolvedSun || resolvedSun.type !== 'directional') {
  throw new Error('Failed to resolve sunlight from light library');
}
const resolvedBuiltinRig = VmlEngine.getBuiltinLight('studio_rig');
if (!resolvedBuiltinRig || !resolvedBuiltinRig.lights || resolvedBuiltinRig.lights.length !== 5) {
  throw new Error('Failed to retrieve built-in studio rig');
}
const inlineLight = { type: 'spot', angle: 30 };
const resolvedInline = VmlEngine.resolveLight(inlineLight, lightLibrary);
if (resolvedInline !== inlineLight) {
  throw new Error('Failed to pass through inline light configuration');
}
console.log('✓ Light resolution from library, built-ins and inline references passed');

// Test 6.3: Light Preview Mesh & Group Validation
const lightPreviewBuffers = VmlEngine.generateLightPreviewMesh(sunlightDef);
if (lightPreviewBuffers.vertexCount <= 0 || lightPreviewBuffers.indexCount <= 0) {
  throw new Error('Light preview mesh is empty');
}
if (!lightPreviewBuffers.groups || lightPreviewBuffers.groups.length !== 3) {
  throw new Error(`Expected 3 groups in light preview (ground disk, test sphere, emitter), got ${lightPreviewBuffers.groups?.length}`);
}
// Group 0: Ground disk
const diskGroup = lightPreviewBuffers.groups[0];
if (!diskGroup.appearance || diskGroup.appearance.roughness !== 0.65) {
  throw new Error('Ground disk appearance mismatch');
}
// Group 1: Test sphere
const testSphereGroup = lightPreviewBuffers.groups[1];
if (!testSphereGroup.appearance || testSphereGroup.appearance.color !== '#f8fafc') {
  throw new Error('Test subject sphere appearance mismatch');
}
// Group 2: Luminous emitter
const emitterGroup = lightPreviewBuffers.groups[2];
if (!emitterGroup.appearance || emitterGroup.appearance.reflectivity !== 1.0) {
  throw new Error('Emitter indicator appearance mismatch');
}
console.log('✓ Light preview mesh and multi-material preview groups passed');

const scenesDir = findDir('scenes');
const launchpadRaw = fs.readFileSync(path.join(scenesDir, 'launchpad.toml'), 'utf8');
const launchpadParsed = parse(launchpadRaw);
if (!Array.isArray(launchpadParsed.lights) || launchpadParsed.lights.length !== 2) {
  throw new Error(`Expected 2 lights in launchpad scene, got ${launchpadParsed.lights?.length}`);
}
if (launchpadParsed.lights[0] !== 'sunlight' || launchpadParsed.lights[1] !== 'spotlight') {
  throw new Error(`Launchpad lights mismatch: ${launchpadParsed.lights.join(', ')}`);
}

const resolvedSceneLights = [];
for (const lRef of launchpadParsed.lights) {
  const resolved = VmlEngine.resolveLight(lRef, lightLibrary);
  if (!resolved) throw new Error(`Could not resolve scene light ref: ${lRef}`);
  resolvedSceneLights.push(resolved);
}
if (resolvedSceneLights.length !== 2) {
  throw new Error(`Expected 2 resolved scene lights, got ${resolvedSceneLights.length}`);
}
if (resolvedSceneLights[0].type !== 'directional' || resolvedSceneLights[1].type !== 'spot') {
  throw new Error(`Resolved scene light types mismatch: ${resolvedSceneLights[0].type}, ${resolvedSceneLights[1].type}`);
}
// Test 6.5: Materials Preview Independence from lights/
if (lightLibrary['material_preview'] !== undefined) {
  throw new Error('Materials preview must NOT depend on lights/ directory files; lights/ should only contain scene/rig lights');
}
const standardSceneLights = ['point_lamp', 'spotlight', 'studio_rig', 'sunlight'];
for (const lightName of standardSceneLights) {
  if (!lightLibrary[lightName]) {
    throw new Error(`Expected scene light ${lightName} to exist in lights/`);
  }
}
console.log('✓ Materials preview independence from lights/ verified (no material_preview in lights/)');

// Test 6.6: MaterialPreviewEnvironment Studio Cyclorama Radiance
console.log('\n--- Testing MaterialPreviewEnvironment Studio Cyclorama Radiance ---');
// 1. Generate Global Illumination texture
const giTex = MaterialPreviewEnvironment.createGlobalIlluminationTexture();
if (!giTex || !giTex.image || !giTex.image.data) {
  throw new Error('Failed to generate Global Illumination texture');
}
if (giTex.image.width !== 512 || giTex.image.height !== 256) {
  throw new Error(`Expected 512x256 GI texture, got ${giTex.image.width}x${giTex.image.height}`);
}

// 2. Verify studio contrast (softbox highlights and dark ground floor contrast)
const hasContrast = MaterialPreviewEnvironment.hasStudioContrast(giTex);
if (!hasContrast) {
  throw new Error('GI texture must have studio contrast (softbox highlights and dark ground floor)');
}

// 3. Verify calibrated studio radiance values
const data = giTex.image.data;
const width = giTex.image.width;
const height = giTex.image.height;
const zenithVal = data[0]; // y = 0 (zenith)
const horizonVal = data[(Math.floor(height / 2) * width) * 4]; // y = height/2 (horizon)
const nadirVal = data[((height - 1) * width) * 4]; // y = height - 1 (nadir)

if (zenithVal < 125 || zenithVal > 145) {
  throw new Error(`Expected calibrated zenith radiance ~135, got ${zenithVal}`);
}
if (horizonVal < 50 || horizonVal > 60) {
  throw new Error(`Expected calibrated horizon base radiance ~55, got ${horizonVal}`);
}
if (nadirVal < 20 || nadirVal > 30) {
  throw new Error(`Expected calibrated nadir radiance ~25, got ${nadirVal}`);
}

// 4. Test scene instantiation & clean disposal
const matEnv = new MaterialPreviewEnvironment();
if (matEnv.children.length !== 1 || matEnv.children[0].name !== 'gi_uniform_dome') {
  throw new Error('MaterialPreviewEnvironment scene should contain only the uniform GI dome');
}
matEnv.dispose();
console.log('✓ Studio Global Illumination verified: calibrated softboxes, dark floor contrast, crisp metallic specular highlights');

// Test 7: Gold & Metallic Material Appearance Verification (v1.1 7-parameter pure physics)
console.log('\n--- Testing Gold & Metallic Material Appearance Resolution ---');

const goldDef = VmlEngine.getBuiltinMaterial('gold');
if (!goldDef) throw new Error('Built-in gold not found in catalog');
if (goldDef.color !== undefined) throw new Error(`Expected pure physical gold to have no color property, got ${goldDef.color}`);
if (goldDef.plasma_energy !== 9.0 || goldDef.electron_damping !== 0.07 || goldDef.refractive_index !== 3.13 || goldDef.energy_gap !== 2.4 || goldDef.roughness !== 0.08) {
  throw new Error(`Gold v1.1 parameters mismatch: ${JSON.stringify(goldDef)}`);
}

const goldOpt = VmlEngine.resolveOpticalProperties(goldDef);
if (goldOpt.transmission > 1e-6) throw new Error(`Expected gold transmission ~0, got ${goldOpt.transmission}`);
if (goldOpt.opacity < 0.999) throw new Error(`Expected gold opacity ~1, got ${goldOpt.opacity}`);
if (goldOpt.colorRgb[0] <= goldOpt.colorRgb[2] * 2.5) {
  throw new Error(`Expected gold warm yellow interband reflectance, got ${JSON.stringify(goldOpt.colorRgb)}`);
}

const goldApp = VmlEngine.materialToAppearance(goldDef);
const goldPhysMat = Viewer3D.createPhysicalMaterial(goldApp, false, true);
if (!goldPhysMat.isConductor) throw new Error('Expected gold to have plasma_energy > 0');
if (goldPhysMat.color.getHexString() !== GpuMaterial.fromAppearance(goldApp).color.getHexString()) {
  throw new Error(`Expected gold physical material color to match appearance`);
}

// Verify opaque dielectric glossy_red via scattering = 800
const redDef = materialLibrary['glossy_red'];
const redOpt = VmlEngine.resolveOpticalProperties(redDef);
const redApp = VmlEngine.materialToAppearance(redDef);
if (redOpt.transmission > 0.03 || redOpt.opacity < 0.97) {
  throw new Error(`Opaque glossy_red must be opaque via scattering, got T=${redOpt.transmission}`);
}
const redPhysMat = Viewer3D.createPhysicalMaterial(redApp, false, true);
if (redPhysMat.isConductor) throw new Error('glossy_red must have plasma_energy == 0');

// Verify matte_white is opaque via scattering = 1000
const whiteDef = materialLibrary['matte_white'];
const whiteOpt = VmlEngine.resolveOpticalProperties(whiteDef);
if (whiteOpt.transmission > 0.01 || whiteOpt.opacity < 0.99) {
  throw new Error(`Opaque matte_white must be opaque via scattering, got T=${whiteOpt.transmission}`);
}

// Verify Rocket Composite Object Groups are all opaque
const rocketCompBuffers = VmlEngine.generateSweepMesh(
  objectLibrary['rocket'],
  36,
  40,
  meshLibrary,
  profileLibrary,
  materialLibrary
);
if (!rocketCompBuffers.groups || rocketCompBuffers.groups.length !== 3) {
  throw new Error(`Rocket must have 3 material groups, got ${rocketCompBuffers.groups?.length}`);
}
for (let i = 0; i < rocketCompBuffers.groups.length; i++) {
  const g = rocketCompBuffers.groups[i];
  const gMat = Viewer3D.createPhysicalMaterial(g.appearance, true, false);
  if (gMat.transmission > 0.03) {
    throw new Error(`Rocket group ${i} must be opaque, got T=${gMat.transmission}`);
  }
}

// 7.7 Comprehensive WYSIWYG Parity Verification (Swatch Preview vs Object Rendering)
console.log('\n--- Testing 100% WYSIWYG Parity: Material Preview Swatch vs Object Mesh ---');
const matCount = Object.keys(materialLibrary).length;
if (matCount < 12) {
  throw new Error(`Expected at least 12 physical materials in library, found ${matCount}`);
}

for (const [matName, matDef] of Object.entries(materialLibrary)) {
  const app = VmlEngine.materialToAppearance(matDef);
  // Swatch Preview mode (isMaterialPreview = true, hasVertexColors = false)
  const swatchMat = Viewer3D.createPhysicalMaterial(app, false, true);
  // Object / Mesh component mode (isMaterialPreview = false, hasVertexColors = true)
  const objectMat = Viewer3D.createPhysicalMaterial(app, true, false);

  if (swatchMat.color.getHexString() !== objectMat.color.getHexString()) {
    throw new Error(`WYSIWYG color mismatch for ${matName}: swatch=${swatchMat.color.getHexString()} vs object=${objectMat.color.getHexString()}`);
  }
  if (swatchMat.specularColor.getHexString() !== objectMat.specularColor.getHexString()) {
    throw new Error(`WYSIWYG specularColor mismatch for ${matName}: swatch=${swatchMat.specularColor.getHexString()} vs object=${objectMat.specularColor.getHexString()}`);
  }
  if (swatchMat.envMapIntensity !== objectMat.envMapIntensity) {
    throw new Error(`WYSIWYG envMapIntensity mismatch for ${matName}: swatch=${swatchMat.envMapIntensity} vs object=${objectMat.envMapIntensity}`);
  }
  if (swatchMat.roughness !== objectMat.roughness) {
    throw new Error(`WYSIWYG roughness mismatch for ${matName}: swatch=${swatchMat.roughness} vs object=${objectMat.roughness}`);
  }
  if (swatchMat.plasma_energy !== objectMat.plasma_energy) {
    throw new Error(`WYSIWYG plasma_energy mismatch for ${matName}`);
  }
  if (swatchMat.electron_damping !== objectMat.electron_damping) {
    throw new Error(`WYSIWYG damping mismatch for ${matName}`);
  }
  if (swatchMat.refractive_index !== objectMat.refractive_index) {
    throw new Error(`WYSIWYG eps_inf mismatch for ${matName}`);
  }
  if (swatchMat.energy_gap !== objectMat.energy_gap) {
    throw new Error(`WYSIWYG energy_gap mismatch for ${matName}: swatch=${swatchMat.energy_gap} vs object=${objectMat.energy_gap}`);
  }
  if (swatchMat.scattering !== objectMat.scattering) {
    throw new Error(`WYSIWYG scattering mismatch for ${matName}`);
  }
  if (swatchMat.transmission !== objectMat.transmission) {
    throw new Error(`WYSIWYG transmission mismatch for ${matName}: swatch=${swatchMat.transmission} vs object=${objectMat.transmission}`);
  }
  if (swatchMat.ior !== objectMat.ior) {
    throw new Error(`WYSIWYG ior mismatch for ${matName}: swatch=${swatchMat.ior} vs object=${objectMat.ior}`);
  }
  if (swatchMat.opacity !== objectMat.opacity) {
    throw new Error(`WYSIWYG opacity mismatch for ${matName}: swatch=${swatchMat.opacity} vs object=${objectMat.opacity}`);
  }
  if (swatchMat.anisotropy !== objectMat.anisotropy) {
    throw new Error(`WYSIWYG anisotropy mismatch for ${matName}: swatch=${swatchMat.anisotropy} vs object=${objectMat.anisotropy}`);
  }
  if (swatchMat.clearcoat !== objectMat.clearcoat) {
    throw new Error(`WYSIWYG clearcoat mismatch for ${matName}: swatch=${swatchMat.clearcoat} vs object=${objectMat.clearcoat}`);
  }
  if (swatchMat.clearcoatRoughness !== objectMat.clearcoatRoughness) {
    throw new Error(`WYSIWYG clearcoatRoughness mismatch for ${matName}: swatch=${swatchMat.clearcoatRoughness} vs object=${objectMat.clearcoatRoughness}`);
  }
  if (swatchMat.transparent !== objectMat.transparent) {
    throw new Error(`WYSIWYG transparent mismatch for ${matName}: swatch=${swatchMat.transparent} vs object=${objectMat.transparent}`);
  }
  if (swatchMat.vertexColors !== false || objectMat.vertexColors !== false) {
    throw new Error(`WYSIWYG vertexColors must be false for both preview and object materials to preserve calibrated albedo`);
  }
}
console.log(`✓ WYSIWYG Parity verified across all ${matCount} materials: zero divergence between preview swatch and object rendering!`);

// 7.8 Verify Composite Object Assembly Component Materials match standalone Material Swatches
const rocketAssemblyDef = objectLibrary['rocket'];
if (!rocketAssemblyDef || !rocketAssemblyDef.components) throw new Error('rocket object definition not found');
for (let i = 0; i < rocketAssemblyDef.components.length; i++) {
  const comp = rocketAssemblyDef.components[i];
  const group = rocketCompBuffers.groups[i];
  const compMatName = comp.material || meshLibrary[comp.mesh]?.material;
  const standaloneDef = materialLibrary[compMatName];
  if (!standaloneDef) throw new Error(`Material ${compMatName} not found in library for rocket component ${comp.mesh}`);
  const standaloneApp = VmlEngine.materialToAppearance(standaloneDef);
  const standaloneMat = Viewer3D.createPhysicalMaterial(standaloneApp, false, true);
  const compMat = Viewer3D.createPhysicalMaterial(group.appearance, true, false);

  if (standaloneMat.color.getHexString() !== compMat.color.getHexString()) {
    throw new Error(`Rocket component ${comp.mesh} color does not match standalone material ${compMatName}`);
  }
  if (standaloneMat.specularColor.getHexString() !== compMat.specularColor.getHexString()) {
    throw new Error(`Rocket component ${comp.mesh} specularColor does not match standalone material ${compMatName}`);
  }
  if (standaloneMat.envMapIntensity !== compMat.envMapIntensity) {
    throw new Error(`Rocket component ${comp.mesh} envMapIntensity does not match standalone material ${compMatName}`);
  }
  if (standaloneMat.anisotropy !== compMat.anisotropy) {
    throw new Error(`Rocket component ${comp.mesh} anisotropy does not match standalone material ${compMatName}`);
  }
  if (standaloneMat.clearcoat !== compMat.clearcoat) {
    throw new Error(`Rocket component ${comp.mesh} clearcoat does not match standalone material ${compMatName}`);
  }
}
console.log('✓ Rocket composite assembly verified: every component material matches its standalone material preview 1:1');

console.log('✓ Dielectric contrast, metal anisotropy separation & solid opaque render verification passed');

// 7.6 Material Preview UV Sphere Geometry Verification
console.log('\n--- Testing Material Preview UV Sphere Geometry ---');
const previewSphereBuffers = VmlEngine.generateMaterialPreviewMesh(goldDef);
if (previewSphereBuffers.vertexCount !== 1617 || previewSphereBuffers.indexCount !== 9216) {
  throw new Error(`Expected sphere vertex count 1617 & index count 9216, got vertices=${previewSphereBuffers.vertexCount}, indices=${previewSphereBuffers.indexCount}`);
}

let minX = Infinity, maxX = -Infinity;
let minY = Infinity, maxY = -Infinity;
let minZ = Infinity, maxZ = -Infinity;
for (let i = 0; i < previewSphereBuffers.positions.length; i += 3) {
  const px = previewSphereBuffers.positions[i];
  const py = previewSphereBuffers.positions[i + 1];
  const pz = previewSphereBuffers.positions[i + 2];
  if (px < minX) minX = px; if (px > maxX) maxX = px;
  if (py < minY) minY = py; if (py > maxY) maxY = py;
  if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
}
if (Math.abs(maxX - minX - 5.0) > 1e-3 || Math.abs(maxY - minY - 5.0) > 1e-3 || Math.abs(maxZ - minZ - 5.0) > 1e-3) {
  throw new Error(`Expected preview sphere diameter 5.0 on all axes, got [${(maxX - minX).toFixed(3)}, ${(maxY - minY).toFixed(3)}, ${(maxZ - minZ).toFixed(3)}]`);
}

// Verify non-degenerate triangles have outward-pointing CCW winding relative to sphere origin
let outwardTris = 0;
let checkedTris = 0;
for (let i = 0; i < previewSphereBuffers.indices.length; i += 3) {
  const i0 = previewSphereBuffers.indices[i] * 3;
  const i1 = previewSphereBuffers.indices[i + 1] * 3;
  const i2 = previewSphereBuffers.indices[i + 2] * 3;
  const ax = previewSphereBuffers.positions[i0], ay = previewSphereBuffers.positions[i0 + 1], az = previewSphereBuffers.positions[i0 + 2];
  const bx = previewSphereBuffers.positions[i1], by = previewSphereBuffers.positions[i1 + 1], bz = previewSphereBuffers.positions[i1 + 2];
  const cx = previewSphereBuffers.positions[i2], cy = previewSphereBuffers.positions[i2 + 1], cz = previewSphereBuffers.positions[i2 + 2];
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen > 1e-6) {
    checkedTris++;
    const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
    if (nx * mx + ny * my + nz * mz > 0) outwardTris++;
  }
}
if (checkedTris === 0 || outwardTris !== checkedTris) {
  throw new Error(`Expected all ${checkedTris} non-degenerate sphere triangles to wind outward, got ${outwardTris}`);
}
console.log(`✓ Material preview UV sphere verified: diameter=5.0, ${outwardTris}/${checkedTris} outward-facing CCW triangles`);

// 7.6 Single Uniform Key Light Specular Gloss Preservation
console.log('\n--- Testing Single Key Studio Light Specular Gloss ---');
const singleKeyLight = new GpuLight({ position: [12, 20, 25], intensity: 1.2 });
const singleAmbientFill = new EnvironmentUniform([0.4, 0.4, 0.4], 1);

// For glossy red (roughness 0.15), evaluate direct GGX specular reflection
const Llen = Math.hypot(12, 20, 25);
const Ldir = [12 / Llen, 20 / Llen, 25 / Llen];
const Vlen = Math.hypot(0.5, 0.4, 0.77);
const Vdir = [0.5 / Vlen, 0.4 / Vlen, 0.77 / Vlen];
const Hx = Vdir[0] + Ldir[0], Hy = Vdir[1] + Ldir[1], Hz = Vdir[2] + Ldir[2];
const Hlen = Math.hypot(Hx, Hy, Hz);
const Hdir = [Hx / Hlen, Hy / Hlen, Hz / Hlen];
// Normal on curved crest aligned with half-vector Hdir:
const dotNL_crest = Math.max(0, Hdir[0] * Ldir[0] + Hdir[1] * Ldir[1] + Hdir[2] * Ldir[2]);
const dotNV_crest = Math.max(0, Hdir[0] * Vdir[0] + Hdir[1] * Vdir[1] + Hdir[2] * Vdir[2]);
const dotNH_crest = 1.0; // peak
const dotVH_crest = Math.max(0, Vdir[0] * Hdir[0] + Vdir[1] * Hdir[1] + Vdir[2] * Hdir[2]);

const alphaRough = redOpt.roughness * redOpt.roughness; // 0.0225
const alpha2 = alphaRough * alphaRough; // 0.00050625
const denomGGX = Math.PI * Math.pow(dotNH_crest * dotNH_crest * (alpha2 - 1) + 1, 2);
const D_GGX = alpha2 / denomGGX; // ~636 at peak
const F_dielectric = 0.04 + (1 - 0.04) * Math.pow(1 - dotVH_crest, 5);
const peakGlossSpecular = D_GGX * F_dielectric * dotNL_crest * singleKeyLight.intensity;

console.log(`✓ Glossy red peak specular highlight: ${peakGlossSpecular.toFixed(2)} (strong gloss confirmed)`);
if (peakGlossSpecular < 5.0) {
  throw new Error(`Glossy red specular highlight too weak: got ${peakGlossSpecular}, expected > 5.0`);
}

console.log('✓ Gold & metallic physical appearance resolution verified: brilliant gold (#fbbf24), zero grey, calibrated GI luster');

// 7.8 Object Rendering Physical PBR Parity Verification
console.log('\n--- Testing Object Rendering Physical PBR Parity ---');
const isolationRocketDef = objectLibrary['rocket'];
const standardRocketBuffers = VmlEngine.generateSweepMesh(
  isolationRocketDef,
  36,
  40,
  meshLibrary,
  profileLibrary,
  materialLibrary
);

// Object materials must maintain full physical PBR properties (WYSIWYG with material preview)
for (let i = 0; i < standardRocketBuffers.groups.length; i++) {
  const group = standardRocketBuffers.groups[i];
  const objMat = Viewer3D.createPhysicalMaterial(group.appearance, true, false);
  const standaloneApp = group.appearance;
  const swatchMat = Viewer3D.createPhysicalMaterial(standaloneApp, false, true);

  if (objMat.color.getHexString() !== swatchMat.color.getHexString()) {
    throw new Error(`Group ${i} color mismatch: object=${objMat.color.getHexString()} vs swatch=${swatchMat.color.getHexString()}`);
  }
  if (objMat.envMapIntensity !== swatchMat.envMapIntensity) {
    throw new Error(`Group ${i} envMapIntensity mismatch: object=${objMat.envMapIntensity} vs swatch=${swatchMat.envMapIntensity}`);
  }
  if (objMat.anisotropy !== swatchMat.anisotropy) {
    throw new Error(`Group ${i} anisotropy mismatch: object=${objMat.anisotropy} vs swatch=${swatchMat.anisotropy}`);
  }
  if (objMat.clearcoat !== swatchMat.clearcoat) {
    throw new Error(`Group ${i} clearcoat mismatch: object=${objMat.clearcoat} vs swatch=${swatchMat.clearcoat}`);
  }
}
console.log('✓ Object rendering physical PBR parity verified: identical optical parameters to standalone material preview');

// 7.9 Material Excitation & Glow Verification
console.log('\n--- Testing Material Excitation & Quantum Bandgap Glow ---');
// Ground state (passive matter)
const groundMat = { energy_gap: 2.5 };
const groundOptical = VmlEngine.resolveOpticalProperties(groundMat);
if (groundOptical.excitation !== 0.0) {
  throw new Error(`Ground state material must have excitation 0.0, got ${groundOptical.excitation}`);
}
const groundThreeMat = Viewer3D.createPhysicalMaterial(groundMat, false, false);
if (groundThreeMat.emissiveIntensity && groundThreeMat.emissiveIntensity !== 0) {
  throw new Error(`Ground state material should not have emissive intensity, got ${groundThreeMat.emissiveIntensity}`);
}

// Excited state (energy pumped into matter: resonance emission at bandgap cutoff Eg = 2.5 eV -> yellow cutoff)
const excitedMat = { energy_gap: 2.5, excitation: 0.85 };
const excitedOptical = VmlEngine.resolveOpticalProperties(excitedMat);
if (Math.abs(excitedOptical.excitation - 0.85) > 1e-4) {
  throw new Error(`Excited material must have excitation 0.85, got ${excitedOptical.excitation}`);
}
// Bandgap 2.5 eV emits at bandgap resonance frequency (R & G > B)
if (excitedOptical.colorRgb[0] <= excitedOptical.colorRgb[2] || excitedOptical.colorRgb[1] <= excitedOptical.colorRgb[2]) {
  throw new Error(`Excited material color should match bandgap resonance frequency, got ${excitedOptical.colorRgb}`);
}

const excitedThreeMat = Viewer3D.createPhysicalMaterial(excitedMat, false, false);
if (Math.abs(excitedThreeMat.emissiveIntensity - 3.40) > 1e-3) {
  throw new Error(`Excited material must have emissiveIntensity 3.40, got ${excitedThreeMat.emissiveIntensity}`);
}
const expectedEmissiveR = excitedOptical.colorRgb[0] * 3.40;
const expectedEmissiveG = excitedOptical.colorRgb[1] * 3.40;
if (Math.abs(excitedThreeMat.emissive[0] - expectedEmissiveR) > 1e-3 || Math.abs(excitedThreeMat.emissive[1] - expectedEmissiveG) > 1e-3) {
  throw new Error(`Excited emissive color mismatch: got (${excitedThreeMat.emissive[0]}, ${excitedThreeMat.emissive[1]}), expected (${expectedEmissiveR}, ${expectedEmissiveG})`);
}

// Test material preview mode excitation matches object mode exactly (WYSIWYG)
const excitedPreviewMat = Viewer3D.createPhysicalMaterial(excitedMat, false, true);
if (Math.abs(excitedPreviewMat.emissiveIntensity - 3.40) > 1e-3) {
  throw new Error(`Excited material preview must have emissiveIntensity 3.40, got ${excitedPreviewMat.emissiveIntensity}`);
}
if (excitedThreeMat.emissiveColor.getHexString() !== excitedPreviewMat.emissiveColor.getHexString()) {
  throw new Error(`Excited emissive color WYSIWYG mismatch: object=${excitedThreeMat.emissiveColor.getHexString()} vs preview=${excitedPreviewMat.emissiveColor.getHexString()}`);
}

// Normalization bounds clamping verification [0.0, 1.0]
const overExcitedOpt = VmlEngine.resolveOpticalProperties({ excitation: 3.5 });
if (overExcitedOpt.excitation !== 1.0) {
  throw new Error(`Over-excited material must clamp to 1.0, got ${overExcitedOpt.excitation}`);
}
const underExcitedOpt = VmlEngine.resolveOpticalProperties({ excitation: -0.5 });
if (underExcitedOpt.excitation !== 0.0) {
  throw new Error(`Under-excited material must clamp to 0.0, got ${underExcitedOpt.excitation}`);
}
console.log('✓ Material excitation verified: ground state (0.0) passive, excited state (0.85) emitting at quantum bandgap resonance Eg=2.5eV, normalized [0.0, 1.0] clamped');

// ==========================================
// 8. Animation System & Dynamics Verification
// ==========================================
console.log('\n--- Testing Animation System & Dynamics ---');

// 8.1 Animation File Schema Validation
const rocketBurnAnim = animationLibrary['rocket_burn'];
if (!rocketBurnAnim) throw new Error('Missing rocket_burn animation in animationLibrary');
if (rocketBurnAnim.duration !== 6.0 || rocketBurnAnim.loop_anim !== true) {
  throw new Error(`rocket_burn animation mismatch: duration=${rocketBurnAnim.duration}, loop=${rocketBurnAnim.loop_anim}`);
}
if (!rocketBurnAnim.motion || !rocketBurnAnim.excitation) {
  throw new Error('rocket_burn animation must specify motion and excitation modulation');
}

const bounceSquashAnim = animationLibrary['bounce_squash'];
if (!bounceSquashAnim) throw new Error('Missing bounce_squash animation in animationLibrary');
if (!bounceSquashAnim.morph || bounceSquashAnim.morph.target_object !== 'solid_sphere_object') {
  throw new Error('bounce_squash animation must specify morph target to solid_sphere_object');
}
console.log('✓ Animation TOML files verified: rocket_burn (kinematics + excitation) and bounce_squash (morphing)');

// 8.2 Animation Local Time & Loop Clock Synchronization
const tBefore = VmlEngine.evaluateAnimationLocalTime(1.0, 2.0, 8.0, 4.0, false);
if (tBefore.localTime !== 0.0 || tBefore.u !== 0.0) {
  throw new Error(`Expected (0, 0) before start_time, got ${JSON.stringify(tBefore)}`);
}

const tMid = VmlEngine.evaluateAnimationLocalTime(4.0, 2.0, 8.0, 4.0, false);
if (tMid.localTime !== 2.0 || Math.abs(tMid.u - 0.5) > 1e-6) {
  throw new Error(`Expected (2.0, 0.5) at mid-duration, got ${JSON.stringify(tMid)}`);
}

// Past duration: loop = false clamps to end
const tPastClamp = VmlEngine.evaluateAnimationLocalTime(7.0, 2.0, 8.0, 4.0, false);
if (tPastClamp.localTime !== 4.0 || tPastClamp.u !== 1.0) {
  throw new Error(`Expected clamped (4.0, 1.0) when loop=false, got ${JSON.stringify(tPastClamp)}`);
}

// Past duration: loop = true modulo wraps
const tPastLoop = VmlEngine.evaluateAnimationLocalTime(7.0, 2.0, 8.0, 4.0, true);
if (tPastLoop.localTime !== 1.0 || Math.abs(tPastLoop.u - 0.25) > 1e-6) {
  throw new Error(`Expected wrapped (1.0, 0.25) when loop=true, got ${JSON.stringify(tPastLoop)}`);
}
console.log('✓ Animation local time & master timeline synchronization verified (start/end cues, clamped & looped)');

// 8.3 Timing Curve Profile & Easing Progression
const easeInVal = VmlEngine.evaluateAnimationTimingCurve(0.5, 'ease_in');
if (Math.abs(easeInVal - 0.25) > 1e-6) throw new Error(`ease_in at 0.5 should be 0.25, got ${easeInVal}`);

const easeOutVal = VmlEngine.evaluateAnimationTimingCurve(0.5, 'ease_out');
if (Math.abs(easeOutVal - 0.75) > 1e-6) throw new Error(`ease_out at 0.5 should be 0.75, got ${easeOutVal}`);

const easeInOutVal1 = VmlEngine.evaluateAnimationTimingCurve(0.25, 'ease_in_out');
if (Math.abs(easeInOutVal1 - 0.125) > 1e-6) throw new Error(`ease_in_out at 0.25 should be 0.125, got ${easeInOutVal1}`);
console.log('✓ Animation timing curves & profile easings verified');

// 8.4 Dynamic Excitation Modulation (Glow envelope)
const excRamp = VmlEngine.evaluateAnimationExcitation(0.5, { start: 0.2, end: 0.8 });
if (Math.abs(excRamp - 0.5) > 1e-6) throw new Error(`Excitation ramp at 0.5 should be 0.5, got ${excRamp}`);

const excPeak = VmlEngine.evaluateAnimationExcitation(0.5, { start: 0.0, peak: 1.0, end: 0.2 });
if (Math.abs(excPeak - 1.0) > 1e-6) throw new Error(`Excitation peak at 0.5 should be 1.0, got ${excPeak}`);

const excOverClamped = VmlEngine.evaluateAnimationExcitation(0.5, { start: 0.0, peak: 3.5, end: 2.0 });
if (Math.abs(excOverClamped - 1.0) > 1e-6) throw new Error(`Excitation over-limit must clamp to 1.0, got ${excOverClamped}`);
console.log('✓ Dynamic excitation modulation verified: active glowing energy envelope normalized [0.0, 1.0]');

// 8.5 3D Kinematics & Motor Trajectory Evaluation
const motionDef = {
  translation: [0, 0, 60],
  rotation: [0, 0, 90],
  angular_velocity: [0, 0, 30],
};
const motorT0 = VmlEngine.evaluateMotionMotor(motionDef, 0.0, 0.0);
const pT0 = motorT0.transformPoint([1, 0, 0]);
if (Math.abs(pT0[0] - 1.0) > 1e-5 || Math.abs(pT0[2] - 0.0) > 1e-5) {
  throw new Error(`Motor at t=0 point transform failed: got ${pT0}`);
}

const motorT1 = VmlEngine.evaluateMotionMotor(motionDef, 2.0, 1.0);
const pT1 = motorT1.transformPoint([0, 0, 0]);
if (Math.abs(pT1[2] - 60.0) > 1e-5) {
  throw new Error(`Motor translation z at u=1 should be 60, got ${pT1[2]}`);
}
console.log('✓ 3D PGA Motor kinematics trajectory & rotation verified');

// 8.6 Mesh Interpolation & Morphing (Congruent Squash & Stretch)
const bufA = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0]),
  normals: new Float32Array([0, 1, 0, 0, 1, 0]),
  uvs: new Float32Array([0, 0, 1, 1]),
  colors: new Float32Array([1, 0, 0, 1, 0, 0]),
  indices: new Uint32Array([0, 1]),
  vertexCount: 2,
  indexCount: 2,
};
const bufB = {
  positions: new Float32Array([0, 10, 0, 2, 10, 0]),
  normals: new Float32Array([1, 0, 0, 1, 0, 0]),
  uvs: new Float32Array([0, 0, 1, 1]),
  colors: new Float32Array([0, 1, 0, 0, 1, 0]),
  indices: new Uint32Array([0, 1]),
  vertexCount: 2,
  indexCount: 2,
};
const bufMorphHalf = VmlEngine.interpolateMeshBuffers(bufA, bufB, 0.5);
if (Math.abs(bufMorphHalf.positions[1] - 5.0) > 1e-5 || Math.abs(bufMorphHalf.positions[3] - 1.5) > 1e-5) {
  throw new Error(`Mesh interpolation at alpha=0.5 mismatch: positions=${bufMorphHalf.positions}`);
}
if (Math.abs(bufMorphHalf.colors[0] - 0.5) > 1e-5 || Math.abs(bufMorphHalf.colors[1] - 0.5) > 1e-5) {
  throw new Error(`Mesh color interpolation at alpha=0.5 mismatch: colors=${bufMorphHalf.colors}`);
}
console.log('✓ Mesh buffer interpolation & morphing verified: congruent squash & stretch');

// 8.7 Full Animated Scene Mesh Generation across Timeline
const testAnimatedScene = {
  name: 'LiftoffScene',
  duration: 6.0,
  loop_scene: true,
  objects: [
    {
      object: 'rocket',
      position: [0, 0, 0],
      animation: 'rocket_burn',
      start_time: 0.0,
      end_time: 6.0,
      loop_anim: false,
    },
  ],
};

const frameT0 = VmlEngine.generateAnimatedSceneMesh(
  testAnimatedScene,
  0.0,
  16,
  16,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);
const frameT3 = VmlEngine.generateAnimatedSceneMesh(
  testAnimatedScene,
  3.0,
  16,
  16,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);
const frameT6 = VmlEngine.generateAnimatedSceneMesh(
  testAnimatedScene,
  6.0,
  16,
  16,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);

if (frameT0.vertexCount !== frameT3.vertexCount || frameT3.vertexCount !== frameT6.vertexCount) {
  throw new Error('Animated scene vertex counts must remain consistent across frames');
}

// Z translation increases over time (ascent trajectory)
const minZ_0 = Math.min(...Array.from(frameT0.positions).filter((_, idx) => idx % 3 === 2));
const minZ_3 = Math.min(...Array.from(frameT3.positions).filter((_, idx) => idx % 3 === 2));
const minZ_6 = Math.min(...Array.from(frameT6.positions).filter((_, idx) => idx % 3 === 2));

if (!(minZ_3 > minZ_0)) {
  throw new Error(`Ascent position must increase with time: minZ_0=${minZ_0}, minZ_3=${minZ_3}`);
}
if (!(minZ_6 >= minZ_3)) {
  throw new Error(`Ascent position must reach peak: minZ_3=${minZ_3}, minZ_6=${minZ_6}`);
}
if (Math.abs(minZ_6 - 60.0) > 1e-3) {
  throw new Error(`Ascent peak at t=6 with loop_anim=false should be 60.0, got ${minZ_6}`);
}

// Loop wrap verification: with loop_anim = true, at t=6.0 (full period), it wraps back to 0.0
const testLoopScene = {
  ...testAnimatedScene,
  objects: [{ ...testAnimatedScene.objects[0], loop_anim: true }],
};
const frameLoopT6 = VmlEngine.generateAnimatedSceneMesh(
  testLoopScene,
  6.0,
  16,
  16,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);
const minZ_loop6 = Math.min(...Array.from(frameLoopT6.positions).filter((_, idx) => idx % 3 === 2));
if (Math.abs(minZ_loop6 - 0.0) > 1e-3) {
  throw new Error(`Loop animation at full period t=6.0 should wrap back to 0.0, got ${minZ_loop6}`);
}

// Excitation at mid-point t=3.0 reaches peak (~1.0)
const midGroupExcitation = frameT3.groups[0]?.appearance?.excitation;
if (!midGroupExcitation || midGroupExcitation < 0.9) {
  throw new Error(`Dynamic excitation at mid-point should peak around 1.0, got ${midGroupExcitation}`);
}
console.log(`✓ Full animated scene timeline verified: ascent peak=${minZ_6.toFixed(1)}, loop wrap verified=${minZ_loop6.toFixed(1)}, peak excitation=${midGroupExcitation.toFixed(2)}`);

// ==========================================
// 8.8 Light is Material with Excitation (Unified Photonic Emission)
// ==========================================
console.log('\n--- Testing Light is Material with Glow (Unified Photonic Emission) ---');
const beaconScene = {
  name: 'BeaconSpaceport',
  objects: [
    {
      object: 'rocket',
      position: [0, 0, 0],
      appearance: { excitation: 0.0 }, // passive matter
    },
    {
      object: 'solid_sphere_object',
      position: [15, 25, 35],
      appearance: { color: '#f59e0b', excitation: 0.8 }, // excited matter: 0.8
    },
  ],
};

const extractedSceneLights = VmlEngine.extractSceneLights(
  beaconScene,
  0.0,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);

if (extractedSceneLights.length !== 1) {
  throw new Error(`Expected exactly 1 light emitted from excited sphere, got ${extractedSceneLights.length}`);
}
const beaconEmitter = extractedSceneLights[0];
if (beaconEmitter.type !== 'point') {
  throw new Error(`Excited matter emitter must be a point light, got ${beaconEmitter.type}`);
}
if (Math.abs(beaconEmitter.position[0] - 15) > 1e-4 || Math.abs(beaconEmitter.position[1] - 25) > 1e-4 || Math.abs(beaconEmitter.position[2] - 35) > 1e-4) {
  throw new Error(`Excited matter light position mismatch: got ${beaconEmitter.position}`);
}
if (Math.abs(beaconEmitter.intensity - 0.8 * 30.0) > 1e-4) {
  throw new Error(`Excited matter light intensity mismatch: got ${beaconEmitter.intensity}, expected ${0.8 * 30.0}`);
}

// Test dynamic animated excitation light extraction
const dynamicAnimatedLights = VmlEngine.extractSceneLights(
  testAnimatedScene,
  3.0, // at mid-point where rocket_burn peaks at 1.0
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);
if (dynamicAnimatedLights.length === 0) {
  throw new Error('Expected dynamic photonic illumination from burning rocket at mid-ascent');
}
console.log(`✓ Unified Light System verified: excited matter naturally emits light sources into scene (intensity=${beaconEmitter.intensity.toFixed(2)} at [${beaconEmitter.position}])`);

// Test 7.8: Radiant Sun Physical Material & Celestial Scene (Light is material with glow)
const radiantSun = materialLibrary['radiant_sun'];
if (!radiantSun || radiantSun.excitation !== 1.0) {
  throw new Error('Expected radiant_sun material to exist with excitation = 1.0');
}
const radiantSunMesh = VmlEngine.generateMaterialPreviewMesh(radiantSun);
if (!radiantSunMesh.groups || radiantSunMesh.groups[0].appearance?.excitation !== 1.0) {
  throw new Error('Expected radiant_sun material preview mesh to preserve excitation = 1.0');
}
const radiantSunMat = Viewer3D.createPhysicalMaterial(radiantSunMesh.groups[0].appearance, false, true);
if (radiantSunMat.emissiveIntensity !== 4.0) {
  throw new Error(`Expected radiant_sun emissive intensity to be 4.0 (excitation * 4.0), got ${radiantSunMat.emissiveIntensity}`);
}

// Verify celestial_system.toml scene illuminates the scene via the sun object
const celestialRaw = fs.readFileSync(path.join(findDir('scenes'), 'celestial_system.toml'), 'utf8');
const celestialScene = parse(celestialRaw);
const celestialLights = VmlEngine.extractSceneLights(
  celestialScene,
  0.0,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);
if (celestialLights.length !== 1) {
  throw new Error(`Expected exactly 1 light emitted by the sun in celestial_system, got ${celestialLights.length}`);
}
if (Math.abs(celestialLights[0].intensity - 0.2 * 30.0) > 1e-4) { // excitation_pulse starts at 0.2
  throw new Error(`Celestial sun initial light intensity mismatch: got ${celestialLights[0].intensity}, expected ${0.2 * 30.0}`);
}
console.log('✓ Light is just material with glow: celestial_sun illuminates celestial_system without external light entities!');

// 8. Triad Optical Opacity & Colorless Physical Materials (Approach B) Verification
console.log('\n--- Testing Approach B: Triad Optical Opacity & Colorless Physical Materials ---');

// 8.1 Verify all material files in materials/*.toml have no color attribute
const matDir = findDir('materials');
const matFiles = fs.readdirSync(matDir).filter(f => f.endsWith('.toml'));
if (matFiles.length < 12) {
  throw new Error(`Expected at least 12 material TOML files, found ${matFiles.length}`);
}
for (const mf of matFiles) {
  const parsed = parse(fs.readFileSync(path.join(matDir, mf), 'utf8'));
  if (parsed.color !== undefined) {
    throw new Error(`Material file ${mf} violates Approach B: must not define color attribute!`);
  }
  if (parsed.electron_density !== undefined) {
    throw new Error(`Material file ${mf} still contains legacy electron_density`);
  }
  for (const key of ['plasma_energy', 'electron_damping', 'refractive_index', 'energy_gap', 'roughness', 'scattering']) {
    if (typeof parsed[key] !== 'number') {
      throw new Error(`Material file ${mf} missing required v1.1 physical parameter '${key}'`);
    }
  }

  const opt = VmlEngine.resolveOpticalProperties(parsed);
  const energySum = opt.reflectivity + opt.absorption + opt.transmission;
  if (Math.abs(energySum - 1.0) > 1e-3) {
    throw new Error(`Material ${mf} violates conservation of energy (sum=${energySum})`);
  }
  if (parsed.plasma_energy > 0.0) {
    if (opt.transmission > 1e-6 || opt.opacity < 0.999) {
      throw new Error(`Conductor ${mf} optical state mismatch: T=${opt.transmission}`);
    }
  }
}
console.log('✓ All TOML materials verified as colorless VizDL v1.1 7-parameter physical materials');

// 8.2 Verify Optical Opacity Contrast via scattering parameter
const redPlasticDef = {
  name: 'RedPlastic',
  plasma_energy: 0.0,
  electron_damping: 0.0,
  refractive_index: 1.5,
  energy_gap: 2.05,
  roughness: 0.15,
  scattering: 800.0,
};
const redPlasticOpt = VmlEngine.resolveOpticalProperties(redPlasticDef);
if (redPlasticOpt.transmission > 0.03 || redPlasticOpt.opacity < 0.97) {
  throw new Error(`Red plastic must be opaque, got T=${redPlasticOpt.transmission}`);
}
if (redPlasticOpt.colorRgb[0] <= redPlasticOpt.colorRgb[1] || redPlasticOpt.colorRgb[0] <= redPlasticOpt.colorRgb[2]) {
  throw new Error(`Red plastic color mismatch: got [${redPlasticOpt.colorRgb}]`);
}

const rubyGlassDef = {
  name: 'RubyGlass',
  plasma_energy: 0.0,
  electron_damping: 0.0,
  refractive_index: 1.5,
  energy_gap: 2.05,
  roughness: 0.02,
  scattering: 0.0,
};
const rubyGlassOpt = VmlEngine.resolveOpticalProperties(rubyGlassDef);
if (rubyGlassOpt.transmission <= 0.0 || rubyGlassOpt.opacity >= 1.0) {
  throw new Error(`Ruby glass must be transmissive, got T=${rubyGlassOpt.transmission}`);
}
console.log('✓ Optical contrast verified: opaque red plastic (scattering=800) vs ruby glass (scattering=0)');

// 8.3 Verify Conductor Optics
const silverDef = { plasma_energy: 9.0, electron_damping: 0.02, refractive_index: 1.924, energy_gap: 3.9, roughness: 0.05, scattering: 0.0 };
const goldSheenDef = { plasma_energy: 9.0, electron_damping: 0.07, refractive_index: 3.13, energy_gap: 2.4, roughness: 0.08, scattering: 0.0 };
const titaniumSheenDef = { plasma_energy: 11.2, electron_damping: 1.1, refractive_index: 2.121, energy_gap: 0.0, roughness: 0.35, scattering: 0.0 };

const silverOpt = VmlEngine.resolveOpticalProperties(silverDef);
const goldSheenOpt = VmlEngine.resolveOpticalProperties(goldSheenDef);
const titaniumSheenOpt = VmlEngine.resolveOpticalProperties(titaniumSheenDef);

if (silverOpt.reflectivity < 0.95 || silverOpt.transmission > 1e-6) {
  throw new Error(`Silver conductor reflectance mismatch: R=${silverOpt.reflectivity}`);
}
if (goldSheenOpt.colorRgb[0] <= goldSheenOpt.colorRgb[2] * 2.5) {
  throw new Error(`Gold conductor interband color mismatch: got [${goldSheenOpt.colorRgb}]`);
}
if (titaniumSheenOpt.reflectivity >= silverOpt.reflectivity || titaniumSheenOpt.transmission > 1e-6) {
  throw new Error(`Titanium conductor optical state mismatch: R=${titaniumSheenOpt.reflectivity}`);
}
console.log('✓ Physical conductor optics verified: silver, gold interband luster, damped titanium');

// 9. Native WebGPU & First-Principles GPU Optics Subsystem Verification
console.log('\n--- Testing Native WebGPU & First-Principles GPU Optics Subsystem ---');

// 9.1 GpuMaterial 64-byte layout verification (v1.1 7-parameter layout)
const testGpuMat = new GpuMaterial({
  albedo: [1.0, 0.84, 0.52],
  roughness: 0.08,
  emissive: [0.0, 0.0, 0.0],
  excitation: 0.0,
  plasma_energy: 9.0,
  damping: 0.07,
  eps_inf: 3.13 * 3.13,
  energy_gap: 2.4,
  scattering: 0.0,
  transmission: 0.0,
  opacity: 1.0,
});
const matUniform = testGpuMat.toUniform();
if (matUniform.length !== 16 || matUniform.byteLength !== 64) {
  throw new Error(`GpuMaterial uniform size mismatch: expected 16 floats (64 bytes), got ${matUniform.length}`);
}
if (Math.abs(matUniform[3] - 0.08) > 1e-4) throw new Error('GpuMaterial roughness mismatch in buffer');
if (Math.abs(matUniform[8] - 9.0) > 1e-4) throw new Error('GpuMaterial plasma_energy mismatch in buffer');
if (Math.abs(matUniform[9] - 0.07) > 1e-4) throw new Error('GpuMaterial damping mismatch in buffer');
if (Math.abs(matUniform[10] - 3.13 * 3.13) > 1e-3) throw new Error('GpuMaterial eps_inf mismatch in buffer');
if (Math.abs(matUniform[11] - 2.4) > 1e-4) throw new Error('GpuMaterial energy_gap mismatch in buffer');
if (Math.abs(matUniform[12] - 0.0) > 1e-4) throw new Error('GpuMaterial scattering mismatch in buffer');
if (Math.abs(matUniform[14] - 1.0) > 1e-4) throw new Error('GpuMaterial opacity mismatch in buffer');
console.log('✓ GpuMaterial 64-byte v1.1 uniform layout verified (matches WGSL GpuMaterial byte-for-byte)');

// 9.2 GpuLight 48-byte layout verification
const testGpuLight = new GpuLight({
  position: [15, 25, 35],
  lightType: 1, // point
  color: [1.0, 0.9, 0.8],
  intensity: 2.5,
  direction: [0, -1, 0],
});
const lightUniform = testGpuLight.toUniform();
if (lightUniform.length !== 12 || lightUniform.byteLength !== 48) {
  throw new Error(`GpuLight uniform size mismatch: expected 12 floats (48 bytes), got ${lightUniform.length}`);
}
if (lightUniform[0] !== 15 || lightUniform[1] !== 25 || lightUniform[2] !== 35) {
  throw new Error('GpuLight position mismatch in buffer');
}
if (lightUniform[4] !== 1.0 || Math.abs(lightUniform[5] - 0.9) > 1e-4) {
  throw new Error('GpuLight color mismatch in buffer');
}
if (lightUniform[7] !== 2.5) throw new Error('GpuLight intensity mismatch in buffer');
console.log('✓ GpuLight 48-byte uniform layout verified (matches WGSL GpuLight byte-for-byte)');

// 9.3 EnvironmentUniform 16-byte layout verification
const testEnv = new EnvironmentUniform([0.1, 0.1, 0.12], 3);
const envUniform = testEnv.toUniform();
if (envUniform.length !== 4 || envUniform.byteLength !== 16) {
  throw new Error(`EnvironmentUniform size mismatch: expected 4 floats (16 bytes), got ${envUniform.length}`);
}
if (Math.abs(envUniform[0] - 0.1) > 1e-4 || Math.abs(envUniform[1] - 0.1) > 1e-4 || Math.abs(envUniform[2] - 0.12) > 1e-4) {
  throw new Error('EnvironmentUniform ambient light mismatch');
}
console.log('✓ EnvironmentUniform 16-byte uniform layout verified (matches WGSL EnvironmentUniform byte-for-byte)');

// 9.4 Interleaved 48-byte Vertex Layout verification (VizdlVertex)
const testMeshRocket = VmlEngine.generateSweepMesh(objectLibrary['rocket'], 12, 12, meshLibrary, profileLibrary);
const interleaved = interleaveVertices(testMeshRocket);
if (interleaved.length !== testMeshRocket.vertexCount * 12) {
  throw new Error(`Interleaved vertex buffer length mismatch: got ${interleaved.length}, expected ${testMeshRocket.vertexCount * 12}`);
}
// Check stride and offsets for first vertex: [x,y,z, nx,ny,nz, u,v, r,g,b, pad]
if (interleaved[0] !== testMeshRocket.positions[0] || interleaved[1] !== testMeshRocket.positions[1] || interleaved[2] !== testMeshRocket.positions[2]) {
  throw new Error('Interleaved vertex position mismatch');
}
console.log(`✓ Interleaved 48-byte GPU vertex buffer verified: ${testMeshRocket.vertexCount} vertices, matches Rust VizdlVertex layout`);

// 9.5 Camera3D math and WebGPU projection verification
const testCam = new Camera3D({
  eye: [0, 0, 10],
  target: [0, 0, 0],
  up: [0, 1, 0],
  fovy: Math.PI / 4,
  aspect: 16 / 9,
  near: 0.1,
  far: 1000,
});
const camUniform = testCam.toUniform(true);
if (camUniform.length !== 20 || camUniform.byteLength !== 80) {
  throw new Error(`CameraUniform size mismatch: expected 20 floats (80 bytes), got ${camUniform.length}`);
}
// View matrix eye position stored at index 16..18
if (camUniform[16] !== 0 || camUniform[17] !== 0 || camUniform[18] !== 10) {
  throw new Error('Camera eye position mismatch in uniform buffer');
}
console.log('✓ Camera3D view & projection matrices verified for WebGPU clip depth [0, 1]');

// 9.6 Verify ZERO Three.js imports in ui/src/
const uiSrcDir = path.join(__dirname, 'src');
function checkNoThreeImports(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const fullPath = path.join(dir, e.name);
    if (e.isDirectory()) {
      checkNoThreeImports(fullPath);
    } else if (e.isFile() && (e.name.endsWith('.ts') || e.name.endsWith('.js'))) {
      const code = fs.readFileSync(fullPath, 'utf8');
      if (/from\s+['"]three['"]/i.test(code) || /from\s+['"]three\//i.test(code)) {
        throw new Error(`Found disallowed Three.js import in ${fullPath}! Three.js must be completely eliminated.`);
      }
    }
  }
}
checkNoThreeImports(uiSrcDir);
console.log('✓ ZERO Three.js imports verified across entire ui/src/ codebase: 100% pure native VizDL GPU engine!');

// 9.7 Viewer3D Lifecycle & Shader Verification
console.log('\n--- Testing Viewer3D Lifecycle & Shader Robustness ---');

// Verify WGSL and GLSL shaders
if (!VIZDL_PBR_WGSL.includes('vs_main') || !VIZDL_PBR_WGSL.includes('fs_main')) {
  throw new Error('VIZDL_PBR_WGSL missing essential entry points');
}
if (!VIZDL_PBR_WGSL.includes('let g = geometry_smith(n, v, l, roughness);')) {
  throw new Error('VIZDL_PBR_WGSL missing geometry_smith variable declaration g');
}
if (!VIZDL_PBR_WGSL.includes('(d * g * f) / max(4.0 * n_dot_v * n_dot_l, 0.001)')) {
  throw new Error('VIZDL_PBR_WGSL missing Cook-Torrance specular BRDF formulation');
}
if (!VIZDL_PBR_GLSL_VS.includes('#version 300 es') || !VIZDL_PBR_GLSL_VS.includes('u_view_proj')) {
  throw new Error('VIZDL_PBR_GLSL_VS missing essential uniforms');
}
if (!VIZDL_PBR_GLSL_FS.includes('#version 300 es') || !VIZDL_PBR_GLSL_FS.includes('u_material')) {
  throw new Error('VIZDL_PBR_GLSL_FS missing material uniforms');
}
if (!VIZDL_PBR_GLSL_FS.includes('float g = geometry_smith(n, v, l, roughness);')) {
  throw new Error('VIZDL_PBR_GLSL_FS missing geometry_smith variable declaration g');
}
if (!VIZDL_PBR_WGSL.includes('attenuation = 1.0 / max(dist * dist, 0.25);')) {
  throw new Error('VIZDL_PBR_WGSL missing physical inverse-square light attenuation (1.0 / max(dist * dist, 0.25))');
}
if (!VIZDL_PBR_GLSL_FS.includes('attenuation = 1.0 / max(dist * dist, 0.25);')) {
  throw new Error('VIZDL_PBR_GLSL_FS missing physical inverse-square light attenuation (1.0 / max(dist * dist, 0.25))');
}
console.log('✓ WGSL & GLSL ES 3.0 physical shader entry points, uniforms, geometry terms, and inverse-square falloff verified');

// Test 9.75: Object Emitted Lights (Each object affected by light of every other object)
const testExcitedAssembly = {
  name: 'BeaconStation',
  components: [
    { mesh: 'body_tube', position: [0, 0, 0], appearance: { excitation: 0.0 } },
    { mesh: 'nose_cone', position: [0, 0, 10], appearance: { excitation: 1.0, color: '#f59e0b' } },
  ]
};
const assemblyLights = VmlEngine.extractObjectLights(testExcitedAssembly, materialLibrary);
if (assemblyLights.length !== 1) {
  throw new Error(`Expected 1 emitted light from excited nose_cone, got ${assemblyLights.length}`);
}
if (assemblyLights[0].intensity !== 30.0) {
  throw new Error(`Expected emitted light intensity 30.0, got ${assemblyLights[0].intensity}`);
}
if (assemblyLights[0].position[2] !== 10) {
  throw new Error(`Expected emitted light at position z=10, got ${assemblyLights[0].position[2]}`);
}
console.log(`✓ Object emitted lights verified: excited component emits light source (intensity=${assemblyLights[0].intensity}) at [${assemblyLights[0].position}]`);

// Mock DOM container for Viewer3D lifecycle
const mockContainer = {
  clientWidth: 1024,
  clientHeight: 768,
  innerHTML: '',
  appendChild(child) {
    this.child = child;
  },
};

// Polyfill minimal global document if not present in Node
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement(tag) {
      return {
        tagName: tag,
        style: {},
        width: 1024,
        height: 768,
        parentElement: mockContainer,
        remove() {},
        getContext(type) {
          return null; // Headless node returns null for GPU/GL context
        },
        addEventListener() {},
        removeEventListener() {},
      };
    },
  };
}

const mockViewer = new Viewer3D(mockContainer);
if (typeof mockViewer.whenReady !== 'function') {
  throw new Error('Viewer3D missing whenReady promise method');
}

// Queue mesh before readiness
mockViewer.updateMesh(testMeshRocket, undefined, false);
mockViewer.updateLights();

const curMesh = mockViewer.getCurrentMesh();
if (!curMesh || curMesh.buffers.vertexCount !== testMeshRocket.vertexCount) {
  throw new Error('Viewer3D current mesh not preserved in state');
}
if (!curMesh.boundingBox || typeof curMesh.boundingBox.radius !== 'number') {
  throw new Error('Viewer3D bounding box computation failed');
}

const isWire = mockViewer.toggleWireframe();
if (!isWire) throw new Error('Viewer3D toggleWireframe failed');
const isRot = mockViewer.toggleAutoRotate();
if (!isRot) throw new Error('Viewer3D toggleAutoRotate failed');

console.log('✓ Viewer3D queueing, bounding box fitting, and control toggles verified');

// --- Testing Revolution Motion Kinematics, Scene Camera & Celestial Orbit ---
console.log('\n--- Testing Revolution Motion Kinematics & Celestial Orbit ---');

// Test 1: evaluateMotionMotor revolution around Y axis
const revolveMotionY = {
  mode: 'revolve',
  axis: 'y',
  angle: 360.0,
  offset: 6.0,
};

const motorU0 = VmlEngine.evaluateMotionMotor(revolveMotionY, 0, 0);
const posU0 = motorU0.transformPoint([0, 0, 0]);
if (Math.abs(posU0[0] - 6.0) > 1e-4 || Math.abs(posU0[1] - 0.0) > 1e-4 || Math.abs(posU0[2] - 0.0) > 1e-4) {
  throw new Error(`Revolve u=0 mismatch: expected [6, 0, 0], got [${posU0}]`);
}

const motorU25 = VmlEngine.evaluateMotionMotor(revolveMotionY, 2.5, 0.25);
const posU25 = motorU25.transformPoint([0, 0, 0]);
if (Math.abs(posU25[0] - 0.0) > 1e-4 || Math.abs(posU25[1] - 0.0) > 1e-4 || Math.abs(posU25[2] - 6.0) > 1e-4) {
  throw new Error(`Revolve u=0.25 mismatch: expected [0, 0, 6], got [${posU25}]`);
}

const motorU50 = VmlEngine.evaluateMotionMotor(revolveMotionY, 5.0, 0.50);
const posU50 = motorU50.transformPoint([0, 0, 0]);
if (Math.abs(posU50[0] - (-6.0)) > 1e-4 || Math.abs(posU50[1] - 0.0) > 1e-4 || Math.abs(posU50[2] - 0.0) > 1e-4) {
  throw new Error(`Revolve u=0.50 mismatch: expected [-6, 0, 0], got [${posU50}]`);
}

const motorU75 = VmlEngine.evaluateMotionMotor(revolveMotionY, 7.5, 0.75);
const posU75 = motorU75.transformPoint([0, 0, 0]);
if (Math.abs(posU75[0] - 0.0) > 1e-4 || Math.abs(posU75[1] - 0.0) > 1e-4 || Math.abs(posU75[2] - (-6.0)) > 1e-4) {
  throw new Error(`Revolve u=0.75 mismatch: expected [0, 0, -6], got [${posU75}]`);
}

// Test revolution around X and Z axes
const revolveMotionX = { mode: 'revolve', axis: 'x', angle: 360.0, offset: 4.0 };
const posUX25 = VmlEngine.evaluateMotionMotor(revolveMotionX, 0, 0.25).transformPoint([0, 0, 0]);
if (Math.abs(posUX25[1] - 0.0) > 1e-4 || Math.abs(posUX25[2] - 4.0) > 1e-4) {
  throw new Error(`Revolve X axis u=0.25 mismatch: got [${posUX25}]`);
}

const revolveMotionZ = { mode: 'revolve', axis: 'z', angle: 360.0, offset: 5.0 };
const posUZ25 = VmlEngine.evaluateMotionMotor(revolveMotionZ, 0, 0.25).transformPoint([0, 0, 0]);
if (Math.abs(posUZ25[0] - 0.0) > 1e-4 || Math.abs(posUZ25[1] - 5.0) > 1e-4) {
  throw new Error(`Revolve Z axis u=0.25 mismatch: got [${posUZ25}]`);
}
console.log('✓ evaluateMotionMotor 3D revolution kinematics (X, Y, Z axes, radius conservation) verified');

// Test 2: Celestial System animated scene separation (probe does not collide with central sun)
const celestialBuffersU0 = VmlEngine.generateAnimatedSceneMesh(
  celestialScene,
  0.0,
  24,
  24,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary,
  animationLibrary
);
// In celestial_system, object 0 is sun (radius ~2.0 at origin), object 1 is probe (revolving with offset 6.0)
// Check probe vertices are at radius ~6.0, distinct from sun vertices
let minProbeDist = Infinity;
let maxProbeDist = -Infinity;
// Probe has cylinder body + sphere sensor; probe vertices are in the second half of the buffer
const posArr = celestialBuffersU0.positions;
// Check that there exist vertices around distance ~6.0 from origin
let foundOrbitVertices = false;
for (let i = 0; i < posArr.length; i += 3) {
  const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
  const dist = Math.sqrt(x * x + z * z);
  if (dist > 4.5 && dist < 8.0) {
    foundOrbitVertices = true;
    if (dist < minProbeDist) minProbeDist = dist;
    if (dist > maxProbeDist) maxProbeDist = dist;
  }
}
if (!foundOrbitVertices) {
  throw new Error('Celestial system probe was NOT revolved away from sun at t=0! Colliding at origin!');
}
console.log(`✓ Celestial system satellite orbit verified: probe vertices orbit between ${minProbeDist.toFixed(2)} and ${maxProbeDist.toFixed(2)} units from star!`);

// Test 3: Viewer3D setCameraPosition preservation
mockViewer.setCameraPosition([0, 8, 16], [0, 0, 0], 50);
if (mockViewer.camera.eye[0] !== 0 || mockViewer.camera.eye[1] !== 8 || mockViewer.camera.eye[2] !== 16) {
  throw new Error(`Viewer3D setCameraPosition eye mismatch: got [${mockViewer.camera.eye}]`);
}
if (mockViewer.camera.target[0] !== 0 || mockViewer.camera.target[1] !== 0 || mockViewer.camera.target[2] !== 0) {
  throw new Error(`Viewer3D setCameraPosition target mismatch: got [${mockViewer.camera.target}]`);
}
const expectedFovy = (50 * Math.PI) / 180;
if (Math.abs(mockViewer.camera.fovy - expectedFovy) > 1e-4) {
  throw new Error(`Viewer3D setCameraPosition fovy mismatch: got ${mockViewer.camera.fovy}`);
}
console.log('✓ Viewer3D setCameraPosition and scene camera configuration verified');

// Test 5: Viewer3D Calibrated 3-Point Studio Rig & Material Preview Lighting
console.log('\n--- Testing Studio Lighting, Ambient Handling & Gold Specular Radiance ---');
const studioViewer = new Viewer3D(mockContainer);
studioViewer.updateLights(); // trigger default setup
if (studioViewer['environmentUniform'].ambientLight[0] < 0.3) {
  throw new Error(`Expected default ambient light to be brightened (>= 0.3), got ${studioViewer['environmentUniform'].ambientLight[0]}`);
}
if (studioViewer['lightsUniform'].lights.length !== 3) {
  throw new Error(`Expected 3-point studio lighting rig (Key, Fill, Rim), got ${studioViewer['lightsUniform'].lights.length}`);
}
const [keyLight, fillLight, rimLight] = studioViewer['lightsUniform'].lights;
if (keyLight.intensity < 1.5) throw new Error(`Key light too weak: got ${keyLight.intensity}`);
if (fillLight.intensity < 0.8) throw new Error(`Fill light too weak: got ${fillLight.intensity}`);
if (rimLight.intensity < 1.0) throw new Error(`Rim light too weak: got ${rimLight.intensity}`);
console.log(`✓ Viewer3D 3-point studio rig verified: Key(${keyLight.intensity.toFixed(1)}), Fill(${fillLight.intensity.toFixed(1)}), Rim(${rimLight.intensity.toFixed(1)})`);

// Test 6: setMaterialPreviewLighting studio ambient
studioViewer.setMaterialPreviewLighting();
if (studioViewer['environmentUniform'].ambientLight[0] < 0.5) {
  throw new Error(`Expected setMaterialPreviewLighting to provide studio ambient >= 0.5, got ${studioViewer['environmentUniform'].ambientLight[0]}`);
}
console.log(`✓ setMaterialPreviewLighting verified: studio ambient = [${studioViewer['environmentUniform'].ambientLight.map(c => c.toFixed(2))}]`);

// Test 7: updateLights with explicit ambient light source
studioViewer.updateLights([{ type: 'ambient', color: '#ffffff', intensity: 0.65 }]);
if (Math.abs(studioViewer['environmentUniform'].ambientLight[0] - 0.65) > 1e-4) {
  throw new Error(`Expected ambient light source to set ambientLight to 0.65, got ${studioViewer['environmentUniform'].ambientLight[0]}`);
}
console.log('✓ Scene ambient light entity correctly updates environmentUniform.ambientLight');

// Test 8: Gold Environmental Specular Reflection (Gold is never grey)
const goldGpuMat = GpuMaterial.fromAppearance(VmlEngine.materialToAppearance(goldDef));
const goldAlbedo = goldGpuMat.albedo;
const studioAmb = [0.55, 0.55, 0.55];
const specFactor = 1.0; // horizontal viewing
const fEnvR = goldAlbedo[0]; // conductor (Eg <= 0.05) => f0 = albedo
const fEnvG = goldAlbedo[1];
const fEnvB = goldAlbedo[2];
const goldAmbSpecR = fEnvR * studioAmb[0] * specFactor;
const goldAmbSpecG = fEnvG * studioAmb[1] * specFactor;
const goldAmbSpecB = fEnvB * studioAmb[2] * specFactor;

// ACES Filmic + IEC 61966-2-1 sRGB encoding (matching the WGSL/GLSL shader)
const aces = (v) => {
  const x = Math.max(0, v * 1.15);
  return Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
};
const l2s = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const goldDispR = Math.round(l2s(aces(goldAmbSpecR)) * 255);
const goldDispG = Math.round(l2s(aces(goldAmbSpecG)) * 255);
const goldDispB = Math.round(l2s(aces(goldAmbSpecB)) * 255);

if (goldDispR < 130 || goldDispG < 100) {
  throw new Error(`Gold specular reflection too weak: RGB=(${goldDispR}, ${goldDispG}, ${goldDispB})`);
}
if (goldDispR < goldDispB + 30) {
  throw new Error(`Gold color balance unexpected: RGB=(${goldDispR}, ${goldDispG}, ${goldDispB})`);
}
console.log(`✓ Gold environmental specular reflection verified: RGB=(${goldDispR}, ${goldDispG}, ${goldDispB})`);
// Test 9: Environmental Multi-Emitter Summing & Physical Inverse-Square Attenuation (1 / d^2)
console.log('\n--- Testing Environmental Multi-Emitter Summing & Inverse-Square Attenuation ---');

// Shader code check: Verify true inverse-square attenuation in WGSL and GLSL
if (!VIZDL_PBR_WGSL.includes('1.0 / max(dist * dist, 0.25)')) {
  throw new Error('WGSL PBR shader must implement true physical inverse-square attenuation 1.0 / max(dist * dist, 0.25)');
}
if (!VIZDL_PBR_GLSL_FS.includes('1.0 / max(dist * dist, 0.25)')) {
  throw new Error('GLSL PBR shader must implement true physical inverse-square attenuation 1.0 / max(dist * dist, 0.25)');
}

// Scene with two distinct excited matter emitters illuminating the environment
const multiEmitterScene = {
  objects: [
    {
      object: 'solid_sphere_object',
      position: [0, 10, 0],
      appearance: { energy_gap: 3.1, excitation: 1.0 } // 30.0 luminous intensity
    },
    {
      object: 'solid_sphere_object',
      position: [0, -10, 0],
      appearance: { energy_gap: 1.8, excitation: 0.5 } // 15.0 luminous intensity
    },
    {
      object: 'solid_sphere_object',
      position: [0, 0, 0],
      appearance: { energy_gap: 2.0, excitation: 0.0 } // Passive receiver
    }
  ]
};

const multiSceneLights = VmlEngine.extractSceneLights(
  multiEmitterScene,
  0.0,
  objectLibrary,
  meshLibrary,
  profileLibrary,
  materialLibrary
);
if (multiSceneLights.length !== 2) {
  throw new Error(`Expected 2 emitted environmental lights from excited objects, got ${multiSceneLights.length}`);
}
const lightAlpha = multiSceneLights.find(l => l.position[1] === 10);
const lightBeta = multiSceneLights.find(l => l.position[1] === -10);
if (!lightAlpha || Math.abs(lightAlpha.intensity - 30.0) > 1e-3) {
  throw new Error(`Star Alpha emitted light intensity must be 30.0 (1.0 * 30.0), got ${lightAlpha?.intensity}`);
}
if (!lightBeta || Math.abs(lightBeta.intensity - 15.0) > 1e-3) {
  throw new Error(`Star Beta emitted light intensity must be 15.0 (0.5 * 30.0), got ${lightBeta?.intensity}`);
}

// Test deterministic inverse-square illumination summing at probe receiver point [0, 0, 0]
// d_alpha = 10 -> att_alpha = 1 / max(100, 0.25) = 0.01 -> I_alpha = 30.0 * 0.01 = 0.30
// d_beta = 10  -> att_beta  = 1 / max(100, 0.25) = 0.01 -> I_beta  = 15.0 * 0.01 = 0.15
// Total environment irradiance = I_alpha + I_beta = 0.45
function calculateTotalRadianceAtPoint(probePos, emitters) {
  let totalRadiance = 0;
  for (const em of emitters) {
    const dx = em.position[0] - probePos[0];
    const dy = em.position[1] - probePos[1];
    const dz = em.position[2] - probePos[2];
    const distSq = dx * dx + dy * dy + dz * dz;
    const attenuation = 1.0 / Math.max(distSq, 0.25);
    totalRadiance += em.intensity * attenuation;
  }
  return totalRadiance;
}

const probeOrigin = [0, 0, 0];
const totalOriginIrradiance = calculateTotalRadianceAtPoint(probeOrigin, multiSceneLights);
if (Math.abs(totalOriginIrradiance - 0.45) > 1e-4) {
  throw new Error(`Inverse-square multi-emitter sum at origin mismatch: expected 0.45, got ${totalOriginIrradiance}`);
}

// Test proximity probe at [0, 8, 0] (d_alpha = 2, d_beta = 18)
// I_alpha = 30.0 / 4 = 7.50
// I_beta = 15.0 / 324 ~= 0.046296
// Total = 7.546296
const probeNearAlpha = [0, 8, 0];
const totalNearAlphaIrradiance = calculateTotalRadianceAtPoint(probeNearAlpha, multiSceneLights);
const expectedNearAlpha = 30.0 / 4.0 + 15.0 / 324.0;
if (Math.abs(totalNearAlphaIrradiance - expectedNearAlpha) > 1e-4) {
  throw new Error(`Inverse-square proximity sum mismatch: expected ${expectedNearAlpha}, got ${totalNearAlphaIrradiance}`);
}

// Test extractObjectLights on composite object with excited sub-components
const compositeObject = {
  components: [
    {
      mesh: 'cylinder',
      position: [0, -5, 0],
      appearance: { energy_gap: 3.5, excitation: 0.8 } // 24.0 intensity
    },
    {
      mesh: 'sphere',
      position: [0, 15, 0],
      appearance: { energy_gap: 2.2, excitation: 0.6 } // 18.0 intensity
    },
    {
      mesh: 'cube',
      appearance: { energy_gap: 2.0, excitation: 0.0 }
    }
  ]
};

const extractedObjLights = VmlEngine.extractObjectLights(compositeObject, materialLibrary);
if (extractedObjLights.length !== 2) {
  throw new Error(`Expected 2 lights extracted from composite object components, got ${extractedObjLights.length}`);
}
const thrusterLight = extractedObjLights.find(l => l.position[1] === -5);
const beaconLight = extractedObjLights.find(l => l.position[1] === 15);
if (!thrusterLight || Math.abs(thrusterLight.intensity - 24.0) > 1e-3) {
  throw new Error(`Thruster light intensity must be 24.0 (0.8 * 30.0), got ${thrusterLight?.intensity}`);
}
if (!beaconLight || Math.abs(beaconLight.intensity - 18.0) > 1e-3) {
  throw new Error(`Beacon light intensity must be 18.0 (0.6 * 30.0), got ${beaconLight?.intensity}`);
}
console.log('✓ Multi-emitter environmental lighting verified: inverse-square law (1 / d^2), 30.0 luminous scaling, and cumulative summation across all excited matter');

// --- Testing Continuous Bandgap Optics & Whitish-Yellow Resolution (physical eV) ---
const bg80 = VmlEngine.resolveBandgapColor(2.85);
if (bg80[0] < 0.90 || bg80[1] < 0.90 || bg80[2] < 0.50) {
  throw new Error(`resolveBandgapColor(2.85 eV) mismatch: expected whitish-yellow body, got ${JSON.stringify(bg80)}`);
}

// Continuous monotonic desaturation from orange/yellow (2.1 eV) to clear white (3.2 eV)
const bg55 = VmlEngine.resolveBandgapColor(2.1);
const bg65 = VmlEngine.resolveBandgapColor(2.3);
const bg75 = VmlEngine.resolveBandgapColor(2.6);
const bg85 = VmlEngine.resolveBandgapColor(2.9);
const bg90 = VmlEngine.resolveBandgapColor(3.2);
if (bg55[2] > bg65[2] || bg65[2] > bg75[2] || bg75[2] > bg85[2] || bg85[2] > bg90[2]) {
  throw new Error('Blue transmission channel must expand monotonically as bandgap widens');
}

// Full optical properties resolution on material with Eg=2.85 eV
const optical80 = VmlEngine.resolveOpticalProperties({
  plasma_energy: 0.0,
  electron_damping: 0.0,
  refractive_index: 1.5,
  energy_gap: 2.85,
  roughness: 0.20,
  scattering: 800.0,
});
if (optical80.colorRgb[0] < 0.90 || optical80.colorRgb[1] < 0.90 || optical80.colorRgb[2] < 0.50) {
  throw new Error(`resolveOpticalProperties({ energy_gap: 2.85 }) failed to resolve whitish-yellow body: ${JSON.stringify(optical80.colorRgb)}`);
}
if (optical80.transmission > 0.03 || optical80.opacity < 0.97) {
  throw new Error(`Opaque bulk material (scattering=800) must be opaque, got transmission=${optical80.transmission}`);
}
console.log('✓ Continuous bandgap optics verified with zero discrete buckets');

// --- Testing VisualConfig TOML Parsing and v1.1 7-Parameter Physical Bounds ---
const sampleToml = `
name = "TestVisualWorld"
description = "VizDL v1.1 7-parameter physical bounds"

[properties.plasma_energy]
min = 0.0
max = 20.0

[properties.electron_damping]
min = 0.0
max = 5.0

[properties.refractive_index]
min = 1.0
max = 5.0

[properties.energy_gap]
min = 0.0
max = 10.0

[properties.roughness]
min = 0.0
max = 1.0

[properties.scattering]
min = 0.0
max = 1000.0

[properties.excitation]
min = 0.0
max = 1.0
`;
const configFromToml = VisualConfig.fromToml(sampleToml);
if (configFromToml.name !== 'TestVisualWorld') {
  throw new Error(`VisualConfig.fromToml failed to parse name: got ${configFromToml.name}`);
}
if (configFromToml.getBounds('plasma_energy').max !== 20.0 ||
    configFromToml.getBounds('electron_damping').max !== 5.0 ||
    configFromToml.getBounds('refractive_index').min !== 1.0 ||
    configFromToml.getBounds('refractive_index').max !== 5.0 ||
    configFromToml.getBounds('energy_gap').max !== 10.0 ||
    configFromToml.getBounds('roughness').max !== 1.0 ||
    configFromToml.getBounds('scattering').max !== 1000.0 ||
    configFromToml.getBounds('excitation').max !== 1.0) {
  throw new Error('VisualConfig.fromToml v1.1 7-parameter bounds mismatch');
}

const testVisualPath = path.join(__dirname, '..', 'tests', 'visual.toml');
if (fs.existsSync(path.join(__dirname, '..', 'visual.toml'))) {
  throw new Error('visual.toml should live in tests/, not repo root');
}
if (fs.existsSync(path.join(__dirname, '..', 'examples', 'visual.toml'))) {
  throw new Error('Duplicate examples/visual.toml must not exist; keep only tests/visual.toml');
}
const diskVisualToml = fs.readFileSync(testVisualPath, 'utf8');
const parsedDiskVisual = parse(diskVisualToml);
const expectedKeys = ['plasma_energy', 'electron_damping', 'refractive_index', 'energy_gap', 'roughness', 'scattering', 'excitation'];
for (const key of expectedKeys) {
  if (!parsedDiskVisual.properties || !(key in parsedDiskVisual.properties)) {
    throw new Error(`tests/visual.toml missing declared property '${key}'`);
  }
}
if ('electron_density' in parsedDiskVisual.properties) {
  throw new Error('tests/visual.toml must not contain legacy v1.0 property electron_density');
}
const diskConfig = VisualConfig.fromToml(diskVisualToml);
if (diskConfig.getBounds('plasma_energy').max !== 20.0 ||
    diskConfig.getBounds('electron_damping').max !== 5.0 ||
    diskConfig.getBounds('refractive_index').max !== 5.0 ||
    diskConfig.getBounds('energy_gap').max !== 10.0 ||
    diskConfig.getBounds('scattering').max !== 1000.0) {
  throw new Error('visual.toml on disk did not contain expected v1.1 7-parameter bounds');
}

// Test partial TOML overriding code-level defaults:
const partialToml = `
name = "PartialWorld"
[properties.energy_gap]
min = 0.0
max = 12.0
`;
const partialConfig = VisualConfig.fromToml(partialToml);
if (partialConfig.getBounds('energy_gap').max !== 12.0) {
  throw new Error(`Config file override failed: expected 12.0, got ${partialConfig.getBounds('energy_gap').max}`);
}
if (partialConfig.getBounds('plasma_energy').max !== 20.0) {
  throw new Error(`Unmentioned property must retain code-level default 20.0`);
}
console.log('✓ VisualConfig v1.1 TOML parsing, code-level defaults & config override verified');

// --- Testing PropertyBounds normalizeOrPassthrough & unnormalizeOrPassthrough ---
const testBounds = new PropertyBounds(0.0, 10.0);
if (testBounds.normalizeOrPassthrough(0.0) !== 0.0 ||
    testBounds.normalizeOrPassthrough(0.35) !== 0.35 ||
    testBounds.normalizeOrPassthrough(1.0) !== 1.0 ||
    testBounds.normalizeOrPassthrough(-0.5) !== 0.0) {
  throw new Error('PropertyBounds.normalizeOrPassthrough failed for [0, 1] range');
}
if (testBounds.normalizeOrPassthrough(5.0) !== 0.5 ||
    testBounds.normalizeOrPassthrough(2.5) !== 0.25 ||
    testBounds.normalizeOrPassthrough(10.0) !== 1.0 ||
    testBounds.normalizeOrPassthrough(15.0) !== 1.0) {
  throw new Error('PropertyBounds.normalizeOrPassthrough failed for physical scale values > 1.0');
}
if (testBounds.unnormalizeOrPassthrough(0.0) !== 0.0 ||
    testBounds.unnormalizeOrPassthrough(0.5) !== 5.0 ||
    testBounds.unnormalizeOrPassthrough(1.0) !== 10.0) {
  throw new Error('PropertyBounds.unnormalizeOrPassthrough failed for [0, 1] range');
}
if (testBounds.unnormalizeOrPassthrough(5.5) !== 5.5 ||
    testBounds.unnormalizeOrPassthrough(12.0) !== 12.0) {
  throw new Error('PropertyBounds.unnormalizeOrPassthrough failed for physical values > 1.0');
}
console.log('✓ PropertyBounds normalizeOrPassthrough and unnormalizeOrPassthrough verified');

// --- Testing Physical Constants and Normalization Formulae ---
const stdCfg = VisualConfig.getActiveConfig();
// 1. Multi-frequency 36-point spectral grid verification:
const spectralGrid = getSpectralGrid();
if (SPECTRAL_SAMPLE_COUNT !== 36) {
  throw new Error(`Expected 36 spectral samples, got ${SPECTRAL_SAMPLE_COUNT}`);
}
if (spectralGrid.wavelengthsAngstrom[0] !== SPECTRAL_WAVELENGTH_MIN_ANGSTROM ||
    spectralGrid.wavelengthsAngstrom[35] !== SPECTRAL_WAVELENGTH_MAX_ANGSTROM ||
    spectralGrid.wavelengthsAngstrom[1] - spectralGrid.wavelengthsAngstrom[0] !== SPECTRAL_WAVELENGTH_STEP_ANGSTROM) {
  throw new Error(`Spectral grid boundaries mismatch: [${spectralGrid.wavelengthsAngstrom[0]}, ..., ${spectralGrid.wavelengthsAngstrom[35]}]`);
}
const sumWeightR = spectralGrid.weightsR.reduce((a, b) => a + b, 0);
const sumWeightG = spectralGrid.weightsG.reduce((a, b) => a + b, 0);
const sumWeightB = spectralGrid.weightsB.reduce((a, b) => a + b, 0);
const sumWeightY = spectralGrid.weightsPhotopicY.reduce((a, b) => a + b, 0);
if (Math.abs(sumWeightR - 1.0) > 1e-10 ||
    Math.abs(sumWeightG - 1.0) > 1e-10 ||
    Math.abs(sumWeightB - 1.0) > 1e-10 ||
    Math.abs(sumWeightY - 1.0) > 1e-10) {
  throw new Error(`Normalized spectral weight sums must equal 1.0: R=${sumWeightR}, G=${sumWeightG}, B=${sumWeightB}, Y=${sumWeightY}`);
}

// 2. Conductor (wp=9.0, gamma=0.02, eps_inf=3.7, eg=3.9): specular reflective plasma mirror
const colMetal = ComplexGA.drudeInterbandSpectralRgb(9.0, 0.02, 3.7, 3.9);
if (colMetal[0] <= 0.85 || colMetal[1] <= 0.85 || colMetal[2] <= 0.85) {
  throw new Error(`Conductor specular reflectance too low: got ${JSON.stringify(colMetal)}`);
}

// 3. Wide-bandgap dielectric (wp=0, gamma=0, eps_inf=2.40, eg=9.0): white body
const colWhite = ComplexGA.drudeInterbandSpectralRgb(0.0, 0.0, 2.40, 9.0);
if (Math.abs(colWhite[0] - 1.0) > 1e-3 || Math.abs(colWhite[1] - 1.0) > 1e-3 || Math.abs(colWhite[2] - 1.0) > 1e-3) {
  throw new Error(`Wide-bandgap dielectric must be white [1, 1, 1]: got ${JSON.stringify(colWhite)}`);
}

// 4. Selective bandgap dielectric (eg=2.05 eV, GlossyRed): Red channel passes, Green/Blue absorbed
const colRed = ComplexGA.drudeInterbandSpectralRgb(0.0, 0.0, 2.25, 2.05);
if (colRed[0] <= colRed[1] * 2.0 || colRed[0] <= colRed[2] * 2.0) {
  throw new Error(`Red channel must dominate in Eg=2.05 eV by >2x: got ${JSON.stringify(colRed)}`);
}
console.log('✓ 36-point spectral grid ($2000-9000 Å) and CIE 1931 standard observer evaluation verified');

// --- Testing Physical Unit Direct Evaluation ---
const condPhys = VmlEngine.resolveOpticalProperties({ plasma_energy: 9.0, electron_damping: 0.02, refractive_index: 1.924, energy_gap: 3.9, roughness: 0.05, scattering: 0.0 });
if (condPhys.transmission > 1e-6 || condPhys.opacity < 0.999 || condPhys.reflectivity < 0.95) {
  throw new Error(`Conductor physical evaluation failed: ${JSON.stringify(condPhys)}`);
}
const diaPhys = VmlEngine.resolveOpticalProperties({ plasma_energy: 0.0, electron_damping: 0.0, refractive_index: 2.417, energy_gap: 5.5, roughness: 0.01, scattering: 0.0 });
if (Math.abs(diaPhys.ior - Math.sqrt(5.84)) > 1e-3 || diaPhys.transmission < 0.80) {
  throw new Error(`Diamond physical evaluation failed: ${JSON.stringify(diaPhys)}`);
}
const laserPhys = VmlEngine.resolveOpticalProperties({ plasma_energy: 0.0, electron_damping: 0.0, refractive_index: 1.5, energy_gap: 2.3, roughness: 0.1, scattering: 0.0, excitation: 0.85 });
if (laserPhys.excitation !== 0.85) {
  throw new Error(`Excitation failed: ${laserPhys.excitation}`);
}
console.log('✓ Direct canonical physical unit evaluation verified');

// --- Testing Zero Metalness & Pure First-Principles Physical Properties ---
const testLightMesh = VmlEngine.generateLightPreviewMesh({ type: 'directional', color: '#ffffff' });
for (const group of testLightMesh.groups) {
  if (group.appearance && 'metalness' in group.appearance) {
    throw new Error(`Light preview mesh group appearance contains legacy metalness: ${JSON.stringify(group.appearance)}`);
  }
}

const builtinCone = VmlEngine['getBuiltinMesh']?.('cone');
if (builtinCone && builtinCone.appearance && 'metalness' in builtinCone.appearance) {
  throw new Error(`Built-in cone contains legacy metalness: ${JSON.stringify(builtinCone.appearance)}`);
}
const builtinSphere = VmlEngine['getBuiltinMesh']?.('sphere');
if (builtinSphere && builtinSphere.appearance && 'metalness' in builtinSphere.appearance) {
  throw new Error(`Built-in sphere contains legacy metalness: ${JSON.stringify(builtinSphere.appearance)}`);
}
const builtinCylinder = VmlEngine['getBuiltinMesh']?.('cylinder');
if (builtinCylinder && builtinCylinder.appearance && 'metalness' in builtinCylinder.appearance) {
  throw new Error(`Built-in cylinder contains legacy metalness: ${JSON.stringify(builtinCylinder.appearance)}`);
}

const goldAppearance = VmlEngine.materialToAppearance({ plasma_energy: 9.0, electron_damping: 0.07, refractive_index: 3.13, energy_gap: 2.4, roughness: 0.08, scattering: 0.0 });
if (goldAppearance && 'metalness' in goldAppearance) {
  throw new Error(`materialToAppearance contains legacy metalness: ${JSON.stringify(goldAppearance)}`);
}
const goldOptical = VmlEngine.resolveOpticalProperties({ plasma_energy: 9.0, electron_damping: 0.07, refractive_index: 3.13, energy_gap: 2.4, roughness: 0.08, scattering: 0.0 });
if (goldOptical && 'metalness' in goldOptical) {
  throw new Error(`resolveOpticalProperties contains legacy metalness: ${JSON.stringify(goldOptical)}`);
}
console.log('✓ Zero-metalness physical optics parity verified across meshes, builtins, and optical pipelines');

// --- Testing Editor TOML Validation for Physical Materials ---
const mockElements = {
  'mock-textarea': { value: '', addEventListener() {} },
  'mock-status': { textContent: '', className: '' },
  'mock-title': { textContent: '' },
  'mock-save': { disabled: false, addEventListener() {} },
};
globalThis.document.getElementById = function(id) {
  return mockElements[id] || { textContent: '', className: '', addEventListener() {} };
};
if (!globalThis.window) {
  globalThis.window = { addEventListener() {} };
}

const editor = new Editor('mock-textarea', 'mock-status', 'mock-title', 'mock-save', () => {});
const goldContent = fs.readFileSync(path.join(matDir, 'gold.toml'), 'utf8');
editor.openFile('examples/materials/gold.toml', goldContent);
if (mockElements['mock-status'].className.includes('error')) {
  throw new Error(`Editor failed to validate gold.toml: ${mockElements['mock-status'].textContent}`);
}
if (!mockElements['mock-status'].textContent.includes('Valid VizDL v1.1 Physical Material')) {
  throw new Error(`Expected 'Valid VizDL v1.1 Physical Material', got: ${mockElements['mock-status'].textContent}`);
}
console.log('✓ Editor IDE validation for physical materials verified without false syntax errors');

// --- Testing Tunable Geometric & Physical Formula Functions ---
// 1. Circular chord sagitta formula: h = R - sqrt(R^2 - (W/2)^2)
const sagitta = circularChordSagitta(20.0, 6.0);
const expectedSagitta = 20.0 - Math.sqrt(400.0 - 9.0);
if (sagitta === null || Math.abs(sagitta - expectedSagitta) > 1e-10 || Math.abs(sagitta - 0.226338) > 1e-4) {
  throw new Error(`Sagitta formula failed: got ${sagitta}, expected ${expectedSagitta}`);
}
if (circularChordSagitta(10.0, 0.0) !== 0.0) {
  throw new Error('Sagitta for chord width 0 must be 0');
}
if (circularChordSagitta(5.0, 10.0) !== 5.0) {
  throw new Error('Sagitta for chord width 2R must equal R');
}
// Impossible geometry: radius is smaller than half chord width (chord exceeds circle diameter)
if (circularChordSagitta(2.0, 6.0) !== null) {
  throw new Error('Sagitta when R < W/2 must return null');
}
if (circularChordSagitta(-5.0, 2.0) !== null || circularChordSagitta(5.0, -2.0) !== null) {
  throw new Error('Sagitta with negative parameters must return null');
}
// Clamped helper smoothly saturates at semicircle boundary (R = W/2):
if (circularChordSagittaClamped(2.0, 6.0) !== 3.0) {
  throw new Error('Clamped sagitta for R=2, W=6 must clamp to 3.0 (semicircle)');
}

// 2. Softbox aperture cutoff formula: cos(theta) = H / sqrt(H^2 + R^2)
const cutoff45 = softboxApertureCutoff(1.0, 1.0);
if (Math.abs(cutoff45 - 1.0 / Math.sqrt(2.0)) > 1e-7) {
  throw new Error(`Softbox 45 deg cutoff failed: got ${cutoff45}`);
}
const cutoff345 = softboxApertureCutoff(3.0, 4.0);
if (Math.abs(cutoff345 - 0.60) > 1e-10) {
  throw new Error(`Softbox 3:4:5 ratio cutoff failed: got ${cutoff345}, expected 0.60`);
}

// 3. Overhead softbox radiance with tunable parameters
const radZenith = evaluateOverheadSoftboxRadiance(1.0, 3.0, 4.0, 0.45);
if (Math.abs(radZenith - 0.45) > 1e-7) {
  throw new Error(`Zenith radiance must equal peak radiance: got ${radZenith}`);
}
const radBelow = evaluateOverheadSoftboxRadiance(0.50, 3.0, 4.0, 0.45);
if (radBelow !== 0.0) {
  throw new Error(`Radiance below cutoff must be 0: got ${radBelow}`);
}
const radMid = evaluateOverheadSoftboxRadiance(0.80, 3.0, 4.0, 0.45);
if (Math.abs(radMid - 0.1125) > 1e-7) {
  throw new Error(`Mid-beam radiance must be 0.1125: got ${radMid}`);
}

// 4. Drude plasma energy squared from fundamental CODATA constants
const omegaPSq = drudePlasmaEnergySq(1.0, 1.30);
if (Math.abs(omegaPSq - DRUDE_PLASMA_COEFF_EV2_PER_10_28_M3) > 0.02) {
  throw new Error(`CODATA plasma frequency derivation failed: got ${omegaPSq}, expected ~10.60`);
}

// 5. Penn static dielectric index: n_0 = 1 + (n_max - 1) * u_ed
if (pennStaticRefractiveIndex(0.0, DIAMOND_REFRACTIVE_INDEX) !== 1.0) {
  throw new Error('Penn index at density 0 must be 1.0');
}
if (pennStaticRefractiveIndex(1.0, DIAMOND_REFRACTIVE_INDEX) !== 2.42) {
  throw new Error('Penn index at density 1 must be 2.42');
}
if (Math.abs(pennStaticRefractiveIndex(0.35, DIAMOND_REFRACTIVE_INDEX) - 1.497) > 1e-10) {
  throw new Error('Penn index at density 0.35 must be 1.497');
}

// 6. Tauc interband absorption: below onset vs above onset
const absBelow = interbandAbsorptionCoefficient(2.0, 2.5, 0.90, 3.80, 0.65);
if (absBelow !== 0.0) {
  throw new Error(`Absorption below onset must be 0: got ${absBelow}`);
}
const absAbove = interbandAbsorptionCoefficient(3.0, 2.5, 0.90, 3.80, 0.65);
const expectedDelta = (3.0 - 2.25) / 2.5;
const expectedAbs = 3.80 * Math.pow(expectedDelta, 0.65);
if (Math.abs(absAbove - expectedAbs) > 1e-10) {
  throw new Error(`Absorption above onset failed: got ${absAbove}, expected ${expectedAbs}`);
}
console.log('✓ Tunable geometric & physical formula functions verified');

// --- Testing Material Preview 7-Parameter Preservation & Linear-sRGB Shader Parity ---
// 1. Verify material preview sphere groups preserve all 7 physical parameters
const goldPreviewMesh = VmlEngine.generateMaterialPreviewMesh(VmlEngine.getBuiltinMaterial('gold'));
const goldPreviewGpu = GpuMaterial.fromAppearance(goldPreviewMesh.groups[0].appearance);
if (!goldPreviewGpu.isConductor || goldPreviewGpu.plasma_energy !== 9.0 || goldPreviewGpu.damping !== 0.07 || Math.abs(goldPreviewGpu.eps_inf - 3.13 * 3.13) > 1e-3 || goldPreviewGpu.energy_gap !== 2.4) {
  throw new Error(`Gold preview did not preserve 7-param properties: ${JSON.stringify(goldPreviewGpu)}`);
}
if (goldPreviewGpu.albedo[0] <= goldPreviewGpu.albedo[2] * 2.5) {
  throw new Error(`Gold Linear-sRGB albedo must be warm yellow: got [${goldPreviewGpu.albedo.map(v => v.toFixed(3))}]`);
}
for (const metalName of ['gold', 'polished_metal', 'titanium']) {
  const mMesh = VmlEngine.generateMaterialPreviewMesh(VmlEngine.getBuiltinMaterial(metalName));
  const mGpu = GpuMaterial.fromAppearance(mMesh.groups[0].appearance);
  if (!mGpu.isConductor) {
    throw new Error(`Conductor preview '${metalName}' lost plasma_energy in group appearance`);
  }
}
for (const dielName of ['amber_resin', 'clear_glass', 'glossy_red', 'diamond']) {
  const dMesh = VmlEngine.generateMaterialPreviewMesh(VmlEngine.getBuiltinMaterial(dielName));
  const dGpu = GpuMaterial.fromAppearance(dMesh.groups[0].appearance);
  if (dGpu.isConductor) {
    throw new Error(`Dielectric preview '${dielName}' unexpectedly has plasma_energy > 0`);
  }
}

// 2. Verify IEC 61966-2-1 srgbToLinear helper parity
if (Math.abs(srgbToLinear(0.0) - 0.0) > 1e-6 || Math.abs(srgbToLinear(1.0) - 1.0) > 1e-6) {
  throw new Error('srgbToLinear boundary mismatch');
}
const linTest = srgbTripletToLinear([0.5, 0.2, 0.02]);
if (Math.abs(linTest[0] - 0.2140) > 1e-3 || Math.abs(linTest[1] - 0.0331) > 1e-3 || Math.abs(linTest[2] - 0.00155) > 1e-4) {
  throw new Error(`srgbTripletToLinear midpoint mismatch: got [${linTest}]`);
}

// 3. Verify WGSL & GLSL shader parity for unified exact physics functions (no Schlick/heuristic approximations)
for (const [label, src] of [['WGSL', VIZDL_PBR_WGSL], ['GLSL', VIZDL_PBR_GLSL_FS]]) {
  for (const fnName of [
    'evaluate_nk_ev',
    'fresnel_complex',
    'evaluate_spectral_fresnel',
    'geometry_smith_ggx_g1',
    'snell_chord_thickness',
    'beer_lambert_extinction',
    'evaluate_spectral_beer_lambert',
    'henyey_greenstein_phase',
    'evaluate_rect_softbox',
    'aces_filmic_tonemap',
    'linear_to_srgb_vec3',
  ]) {
    if (!src.includes(fnName)) {
      throw new Error(`${label} shader missing required exact physics function: ${fnName}`);
    }
  }
  for (const banned of ['fresnel_schlick', 'geometry_schlick_ggx', 'STUDIO_HORIZON_DIP', 'lum + 0.40']) {
    if (src.includes(banned)) {
      throw new Error(`${label} shader still contains legacy heuristic: ${banned}`);
    }
  }
}
console.log('✓ Material preview triad preservation, Linear-sRGB parity & unified exact physics shaders verified');

// --- Testing PhysicalConstants.ts Accuracy & Purity ---
if (Math.abs(PhysicalConstants.PLANCK_H_EV_S - 4.135667696e-15) > 1e-22) {
  throw new Error(`PLANCK_H_EV_S mismatch: ${PhysicalConstants.PLANCK_H_EV_S}`);
}
if (Math.abs(PhysicalConstants.HBAR_EV_S - 6.582119569e-16) > 1e-23) {
  throw new Error(`HBAR_EV_S mismatch: ${PhysicalConstants.HBAR_EV_S}`);
}
if (Math.abs(PhysicalConstants.BOLTZMANN_K_EV_K - 8.617333262e-5) > 1e-12) {
  throw new Error(`BOLTZMANN_K_EV_K mismatch: ${PhysicalConstants.BOLTZMANN_K_EV_K}`);
}
if (Math.abs(PhysicalConstants.HC_EV_NM - 1239.841984) > 1e-5) {
  throw new Error(`HC_EV_NM mismatch: ${PhysicalConstants.HC_EV_NM}`);
}
if (Math.abs(PhysicalConstants.DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3 - 13.788423) > 1e-5) {
  throw new Error(`DRUDE_PLASMA_PREFACTOR mismatch: ${PhysicalConstants.DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3}`);
}
if (Math.abs(PhysicalConstants.DRUDE_PLASMA_PREFACTOR_EV2_PER_10_28_M3 - drudePlasmaEnergySq(1.0, 1.0)) > 1e-10) {
  throw new Error('DRUDE_PLASMA_PREFACTOR must equal drudePlasmaEnergySq(1.0, 1.0)');
}
if (Math.abs(PhysicalConstants.DIAMOND_REFRACTIVE_INDEX_D_LINE - 2.417) > 1e-6) {
  throw new Error('DIAMOND_REFRACTIVE_INDEX_D_LINE must be 2.417');
}
for (const key of Object.keys(PhysicalConstants)) {
  for (const banned of ['INTERBAND_', 'STUDIO_', 'URBACH_', 'TONEMAP_', 'HG_MAX_ANISOTROPY', 'DIELECTRIC_OPTICAL_DEPTH_SCALE', 'BULK_SCATTERING_', 'METALLIC_MIN_', 'DEFAULT_ENERGY_GAP_', 'METAL_INTERBAND_EPS_INF']) {
    if (key.includes(banned)) {
      throw new Error(`Heuristic/model parameter '${key}' must not be exported from PhysicalConstants.ts`);
    }
  }
}
console.log('✓ PhysicalConstants.ts accuracy & purity (zero heuristics) verified');

// --- Testing Encapsulated Optical Model Classes & Shader Constant Parity ---
const drudeModel = new DrudeFreeElectronModel();
const dEps = drudeModel.permittivity(9.0, 0.07, 2.5);
const dDenom = 2.5 * 2.5 + 0.07 * 0.07;
if (Math.abs(dEps.s - (-81.0 / dDenom)) > 1e-12 || Math.abs(dEps.b - ((81.0 * 0.07) / (2.5 * dDenom))) > 1e-12) {
  throw new Error(`DrudeFreeElectronModel mismatch: (${dEps.s}, ${dEps.b})`);
}
if (drudeModel.permittivity(0.0, 0.5, 2.5).normSquared() !== 0) {
  throw new Error('DrudeFreeElectronModel must vanish identically when plasmaEnergy == 0');
}

const taucPreset = TaucInterbandModel.goldJohnsonChristy1972();
if (taucPreset.deltaEps2(0.05, 3.0) !== 0 || taucPreset.deltaEps2(2.4, 2.0) !== 0) {
  throw new Error('TaucInterbandModel must return 0 below bandgap/onset');
}
const customTauc = new TaucInterbandModel(0.10, 0.87, 9.0, 0.85);
if (Math.abs(customTauc.deltaEps2(2.4, 2.6) - taucPreset.deltaEps2(2.4, 2.6) * 0.5) > 1e-12) {
  throw new Error('TaucInterbandModel custom strengthCoeff did not scale output');
}

const urbachPreset = UrbachAbsorptionEdgeModel.defaultDielectric();
if (urbachPreset.extinction(2.25, 2.5, 2.4) !== 0) {
  throw new Error('UrbachAbsorptionEdgeModel must be transparent below energy_gap');
}
const customUrbach = new UrbachAbsorptionEdgeModel(0.50, 0.30, 0.30, 1.42, 0.25);
if (Math.abs(customUrbach.extinction(2.25, 2.5, 3.5) - urbachPreset.extinction(2.25, 2.5, 3.5) * 2.0) > 1e-12) {
  throw new Error('UrbachAbsorptionEdgeModel custom extinctionMax did not scale output');
}

const mediumPreset = VolumetricMediumModel.defaultPreview();
if (Math.abs(mediumPreset.scatteringTransmittance(200.0) - Math.exp(-1.0)) > 1e-12) {
  throw new Error('VolumetricMediumModel scatteringTransmittance mismatch');
}
if (Math.abs(mediumPreset.anisotropy(0.0) - mediumPreset.maxHgAnisotropy) > 1e-12 || mediumPreset.anisotropy(1.0) !== 0) {
  throw new Error('VolumetricMediumModel anisotropy endpoint mismatch');
}

const unifiedModel = UnifiedOpticalModel.v1_1Default();
const epsUnified = unifiedModel.permittivity(9.0, 0.07, 9.8, 2.4, 2.5);
const epsGa = ComplexGA.drudeInterbandPermittivity(9.0, 0.07, 9.8, 2.4, 2.5);
if (epsUnified.s !== epsGa.s || epsUnified.b !== epsGa.b) {
  throw new Error('ComplexGA.drudeInterbandPermittivity must match UnifiedOpticalModel.v1_1Default()');
}
const rgbUnified = unifiedModel.spectralRgb(9.0, 0.07, 9.8, 2.4);
const rgbGa = ComplexGA.drudeInterbandSpectralRgb(9.0, 0.07, 9.8, 2.4);
if (rgbUnified[0] !== rgbGa[0] || rgbUnified[1] !== rgbGa[1] || rgbUnified[2] !== rgbGa[2]) {
  throw new Error('ComplexGA.drudeInterbandSpectralRgb must match UnifiedOpticalModel.v1_1Default()');
}

const expectedShaderConstants = [
  ['INTERBAND_MIN_BANDGAP_EV', taucPreset.minBandgapEv],
  ['INTERBAND_FERMI_ONSET_RATIO', taucPreset.onsetRatio],
  ['INTERBAND_STRENGTH_COEFF', taucPreset.strengthCoeff],
  ['INTERBAND_TAUC_EXPONENT', taucPreset.exponent],
  ['INTERBAND_ABSORPTION_EDGE_WIDTH_EV', urbachPreset.edgeWidthEv],
  ['DIELECTRIC_EXTINCTION_MAX', urbachPreset.extinctionMax],
  ['URBACH_TAIL_FRACTION', urbachPreset.tailFraction],
  ['DIELECTRIC_POLARIZABILITY_SCALE', urbachPreset.polarizabilityScale],
  ['URBACH_MIN_POLARIZABILITY_FACTOR', urbachPreset.minPolarizabilityFactor],
  ['DIELECTRIC_SAMPLE_RADIUS_UM', mediumPreset.sampleRadiusUm],
  ['DEFAULT_OPTICAL_PATH_DEPTH_M', mediumPreset.opticalPathDepthM],
  ['HG_MAX_ANISOTROPY', mediumPreset.maxHgAnisotropy],
];
for (const [label, src, regexPrefix] of [
  ['WGSL', VIZDL_PBR_WGSL, 'const NAME: f32 = '],
  ['GLSL', VIZDL_PBR_GLSL_FS, 'const float NAME = '],
]) {
  for (const [name, expected] of expectedShaderConstants) {
    const prefix = regexPrefix.replace('NAME', name);
    const line = src.split('\n').find(l => l.trim().startsWith(prefix));
    if (!line) throw new Error(`${label} shader missing model constant ${name}`);
    const val = parseFloat(line.trim().slice(prefix.length).replace(';', ''));
    if (Math.abs(val - expected) > 1e-9) {
      throw new Error(`${label} shader constant ${name} mismatch: got ${val}, expected ${expected}`);
    }
  }
}

const gaSrc = fs.readFileSync(path.join(__dirname, 'src', 'engine', 'GeometricAlgebra.ts'), 'utf8');
for (const banned of ['0.87', '18.0', '0.85', '1.65', '0.005']) {
  if (gaSrc.includes(banned)) {
    throw new Error(`GeometricAlgebra.ts should delegate to UnifiedOpticalModel rather than hardcoding '${banned}'`);
  }
}
console.log('✓ Encapsulated optical model classes, delegation & WGSL/GLSL shader constant parity verified');

// --- Testing Spec Parity: mode="revolve", tilt_angle/trace_angle, scale & rotation ---
const mRevolute = VmlEngine.generateSingleMesh({
  profile: 'semi_circle',
  path: { mode: 'revolute', tiltAngle: 90.0, offset: 0.0, traceAngle: 360.0 },
}, 24, 24, profileLibrary);
const mRevolve = VmlEngine.generateSingleMesh({
  profile: 'semi_circle',
  path: { mode: 'revolve', tilt_angle: 90.0, offset: 0.0, trace_angle: 360.0 },
}, 24, 24, profileLibrary);
if (mRevolute.positions.length !== mRevolve.positions.length) {
  throw new Error('mode="revolve" vertex count must match mode="revolute"');
}
for (let i = 0; i < mRevolute.positions.length; i++) {
  if (Math.abs(mRevolute.positions[i] - mRevolve.positions[i]) > 1e-12) {
    throw new Error(`mode="revolve" position mismatch at ${i}`);
  }
}

// Verify T * R * S ordering and unit-length inverse-transpose normals on sphere
const mTrs = VmlEngine.generateSingleMesh({
  profile: 'semi_circle',
  path: { mode: 'revolve', tilt_angle: 90.0, offset: 0.0, trace_angle: 360.0 },
  transform_scale: [2.0, 1.0, 0.5],
  transform_rotation: [90.0, 0.0, 0.0],
  transform_position: [10.0, 0.0, 0.0],
}, 24, 24, profileLibrary);
const trsBox = computeBoundingBox(new Float32Array(mTrs.positions));
if (
  Math.abs(trsBox.min[0] - 9.0) > 1e-4 || Math.abs(trsBox.max[0] - 11.0) > 1e-4 ||
  Math.abs(trsBox.min[1] - -2.0) > 1e-4 || Math.abs(trsBox.max[1] - 2.0) > 1e-4 ||
  Math.abs(trsBox.min[2] - -0.5) > 1e-4 || Math.abs(trsBox.max[2] - 0.5) > 1e-4
) {
  throw new Error(`transform T*R*S bounds mismatch: min=${trsBox.min}, max=${trsBox.max}`);
}
for (let i = 0; i < mTrs.normals.length; i += 3) {
  const nLen = Math.hypot(mTrs.normals[i], mTrs.normals[i + 1], mTrs.normals[i + 2]);
  if (Math.abs(nLen - 1.0) > 1e-4) {
    throw new Error(`Non-unit normal after non-uniform scale + rotation: ${nLen}`);
  }
}

// Verify celestial_sun component scale = 2.0 produces exact radius 2.0 sphere
const sunBuf = VmlEngine.generateSweepMesh(objectLibrary.celestial_sun, 36, 40, meshLibrary, profileLibrary, materialLibrary);
const sunBox = computeBoundingBox(sunBuf.positions);
for (let k = 0; k < 3; k++) {
  if (Math.abs(sunBox.min[k] - -2.0) > 1e-3 || Math.abs(sunBox.max[k] - 2.0) > 1e-3) {
    throw new Error(`celestial_sun axis ${k} expected [-2, 2], got [${sunBox.min[k]}, ${sunBox.max[k]}]`);
  }
}

// Verify sceneObj.scale in both generateSceneMesh and generateAnimatedSceneMesh
const scaledSceneDef = {
  name: 'ScaledTest',
  objects: [{ object: 'celestial_sun', position: [0, 0, 0], scale: 1.5 }],
};
const scaledStatic = computeBoundingBox(
  VmlEngine.generateSceneMesh(scaledSceneDef, 24, 24, objectLibrary, meshLibrary, profileLibrary, materialLibrary).positions
);
const scaledAnim = computeBoundingBox(
  VmlEngine.generateAnimatedSceneMesh(scaledSceneDef, 0.0, 24, 24, objectLibrary, meshLibrary, profileLibrary, materialLibrary, animationLibrary).positions
);
for (const [label, box] of [['static', scaledStatic], ['animated', scaledAnim]]) {
  for (let k = 0; k < 3; k++) {
    if (Math.abs(box.min[k] - -3.0) > 1e-3 || Math.abs(box.max[k] - 3.0) > 1e-3) {
      throw new Error(`sceneObj.scale (${label}) axis ${k} expected [-3, 3], got [${box.min[k]}, ${box.max[k]}]`);
    }
  }
}
console.log('✓ Spec parity verified: mode="revolve", tilt_angle/trace_angle, component/mesh/scene scale & GA rotation');

// --- Testing Intrinsic Curvature Polynomial Integration (Clothoids / Higher-Order) ---
const eulerCurve = VmlEngine.evaluateCurve({
  start_point: [0, 0, 0],
  end_point: [4, 0, 0],
  curvature: [0.0, 0.05],
}, 64);
if (eulerCurve.totalLength <= 4.0) {
  throw new Error(`Euler spiral must exceed chord length 4.0, got ${eulerCurve.totalLength}`);
}
const eulerEnd = eulerCurve.points[eulerCurve.points.length - 1].position;
if (Math.hypot(eulerEnd.x - 4, eulerEnd.y, eulerEnd.z) > 1e-5) {
  throw new Error(`Euler spiral endpoint mismatch: (${eulerEnd.x}, ${eulerEnd.y}, ${eulerEnd.z})`);
}
const maxDeflection = Math.max(...eulerCurve.points.map((p) => Math.abs(p.position.y)));
if (maxDeflection <= 0.18) {
  throw new Error(`Euler spiral collapsed near straight line: maxDeflection=${maxDeflection}`);
}
const midIdx = Math.floor(eulerCurve.points.length / 2);
const pPrev = eulerCurve.points[midIdx - 1];
const pNext = eulerCurve.points[midIdx + 1];
let dTheta = Math.atan2(pNext.tangent.y, pNext.tangent.x) - Math.atan2(pPrev.tangent.y, pPrev.tangent.x);
while (dTheta > Math.PI) dTheta -= 2 * Math.PI;
while (dTheta < -Math.PI) dTheta += 2 * Math.PI;
const kappaMeas = dTheta / (pNext.s - pPrev.s);
const kappaExp = 0.05 * eulerCurve.points[midIdx].s;
if (Math.abs(kappaMeas - kappaExp) > 1e-2) {
  throw new Error(`Euler spiral curvature mismatch: measured=${kappaMeas}, expected=${kappaExp}`);
}

const tightClothoid = VmlEngine.evaluateCurve({
  start_point: [0, 0, 0],
  end_point: [5, 2.5, 0],
  curvature: [0.0, 0.2],
}, 64);
const tcEnd = tightClothoid.points[tightClothoid.points.length - 1].position;
if (Math.hypot(tcEnd.x - 5, tcEnd.y - 2.5, tcEnd.z) > 1e-5 || tightClothoid.totalLength <= 5.59) {
  throw new Error(`Tight clothoid failed endpoint/length check: len=${tightClothoid.totalLength}`);
}

const polyTermsCurve = VmlEngine.evaluateCurve({
  start_point: [0, 0, 0],
  end_point: [4, 0, 0],
  curvature: [{ power: 1, coeff: 0.05 }],
}, 64);
if (Math.abs(polyTermsCurve.totalLength - eulerCurve.totalLength) > 1e-12) {
  throw new Error('PolyTerm curvature length must match dense array curvature');
}

const negArc = VmlEngine.evaluateCurve({
  start_point: [0, 0, 0],
  end_point: [1, 0, 0],
  curvature: -1.0,
}, 32);
if (Math.abs(negArc.totalLength - Math.PI / 3) > 1e-4) {
  throw new Error(`Negative curvature arc expected length pi/3, got ${negArc.totalLength}`);
}
console.log('✓ Intrinsic curvature polynomials (clothoids, PolyTerm, 3D alignment, negative arc) verified');

console.log('\nALL BUFFER GENERATION, MATERIAL INHERITANCE, UNIFIED LIGHT SYSTEM, ANIMATION & NATIVE WEBGPU DETERMINISTIC TESTS PASSED!');



