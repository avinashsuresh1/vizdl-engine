/**
 * Camera3D & OrbitController
 *
 * Pure first-principles 3D camera mathematics and orbit interaction for VizDL.
 * Provides:
 * - LookAt view matrix
 * - Perspective projection matrix (supporting WebGPU depth [0, 1] and WebGL depth [-1, 1])
 * - Matrix multiplication & column-major buffer serialization
 * - Smooth spherical orbit controls (rotate, pan, zoom, fit to bounding box)
 * - Zero external dependencies.
 */

export interface BoundingBox3D {
  min: [number, number, number];
  max: [number, number, number];
  center: [number, number, number];
  size: [number, number, number];
  radius: number;
}

export function computeBoundingBox(positions: Float32Array): BoundingBox3D {
  if (!positions || positions.length < 3) {
    return {
      min: [-1, -1, -1],
      max: [1, 1, 1],
      center: [0, 0, 0],
      size: [2, 2, 2],
      radius: Math.sqrt(3),
    };
  }

  let minX = positions[0], maxX = positions[0];
  let minY = positions[1], maxY = positions[1];
  let minZ = positions[2], maxZ = positions[2];

  for (let i = 3; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  const sx = maxX - minX;
  const sy = maxY - minY;
  const sz = maxZ - minZ;

  const radius = Math.hypot(sx, sy, sz) * 0.5 || 1.0;

  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center: [cx, cy, cz],
    size: [sx, sy, sz],
    radius,
  };
}

export function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

export function lookAt(
  eye: [number, number, number],
  target: [number, number, number],
  up: [number, number, number] = [0, 1, 0]
): Float32Array {
  let fx = target[0] - eye[0];
  let fy = target[1] - eye[1];
  let fz = target[2] - eye[2];
  const flen = Math.hypot(fx, fy, fz) || 1e-6;
  fx /= flen; fy /= flen; fz /= flen;

  let sx = fy * up[2] - fz * up[1];
  let sy = fz * up[0] - fx * up[2];
  let sz = fx * up[1] - fy * up[0];
  const slen = Math.hypot(sx, sy, sz) || 1e-6;
  sx /= slen; sy /= slen; sz /= slen;

  const ux = sy * fz - sz * fy;
  const uy = sz * fx - sx * fz;
  const uz = sx * fy - sy * fx;

  const dotS = sx * eye[0] + sy * eye[1] + sz * eye[2];
  const dotU = ux * eye[0] + uy * eye[1] + uz * eye[2];
  const dotF = fx * eye[0] + fy * eye[1] + fz * eye[2];

  return new Float32Array([
    sx, ux, -fx, 0,
    sy, uy, -fy, 0,
    sz, uz, -fz, 0,
    -dotS, -dotU, dotF, 1,
  ]);
}

export function perspective(
  fovyRad: number,
  aspect: number,
  near: number,
  far: number,
  isWebGpu: boolean = true
): Float32Array {
  const f = 1.0 / Math.tan(fovyRad * 0.5);
  const rangeInv = 1.0 / (near - far);

  if (isWebGpu) {
    // WebGPU clip depth: [0, 1]
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, far * rangeInv, -1,
      0, 0, near * far * rangeInv, 0,
    ]);
  } else {
    // WebGL clip depth: [-1, 1]
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * rangeInv, -1,
      0, 0, (2 * near * far) * rangeInv, 0,
    ]);
  }
}

export class Camera3D {
  public eye: [number, number, number];
  public target: [number, number, number];
  public up: [number, number, number];
  public fovy: number; // in radians
  public aspect: number;
  public near: number;
  public far: number;

  constructor(options?: {
    eye?: [number, number, number];
    target?: [number, number, number];
    up?: [number, number, number];
    fovy?: number;
    aspect?: number;
    near?: number;
    far?: number;
  }) {
    this.eye = options?.eye || [25, 20, 35];
    this.target = options?.target || [0, 5, 0];
    this.up = options?.up || [0, 1, 0];
    this.fovy = options?.fovy !== undefined ? options.fovy : (45 * Math.PI) / 180;
    this.aspect = options?.aspect || 16 / 9;
    this.near = options?.near || 0.1;
    this.far = options?.far || 2000.0;
  }

  public buildViewMatrix(): Float32Array {
    return lookAt(this.eye, this.target, this.up);
  }

  public buildProjectionMatrix(isWebGpu: boolean = true): Float32Array {
    return perspective(this.fovy, this.aspect, this.near, this.far, isWebGpu);
  }

  public buildViewProjMatrix(isWebGpu: boolean = true): Float32Array {
    const v = this.buildViewMatrix();
    const p = this.buildProjectionMatrix(isWebGpu);
    return mat4Mul(p, v);
  }

  /**
   * Serializes into an 80-byte CameraUniform (16 floats mat4 + 3 floats eye + 1 float pad)
   * Matching WGSL `struct CameraUniform` and Rust `CameraUniform`.
   */
  public toUniform(isWebGpu: boolean = true): Float32Array {
    const vp = this.buildViewProjMatrix(isWebGpu);
    const buf = new Float32Array(20);
    buf.set(vp, 0);
    buf[16] = this.eye[0];
    buf[17] = this.eye[1];
    buf[18] = this.eye[2];
    buf[19] = 0.0; // padding
    return buf;
  }
}

export class OrbitController {
  public camera: Camera3D;
  public target: [number, number, number] = [0, 5, 0];
  public distance: number = 45;
  public azimuth: number = Math.PI / 4; // 45 deg
  public elevation: number = Math.PI / 6; // 30 deg

  private isDragging: boolean = false;
  private dragMode: 'orbit' | 'pan' = 'orbit';
  private lastX: number = 0;
  private lastY: number = 0;

  constructor(camera: Camera3D) {
    this.camera = camera;
    this.syncFromCamera();
  }

  public syncFromCamera(): void {
    this.target = [...this.camera.target];
    const dx = this.camera.eye[0] - this.target[0];
    const dy = this.camera.eye[1] - this.target[1];
    const dz = this.camera.eye[2] - this.target[2];
    this.distance = Math.max(0.1, Math.hypot(dx, dy, dz));
    this.elevation = Math.asin(Math.max(-1, Math.min(1, dy / this.distance)));
    this.azimuth = Math.atan2(dx, dz);
    this.updateCamera();
  }

  public updateCamera(): void {
    const cosEl = Math.cos(this.elevation);
    const sinEl = Math.sin(this.elevation);
    const sinAz = Math.sin(this.azimuth);
    const cosAz = Math.cos(this.azimuth);

    this.camera.eye = [
      this.target[0] + this.distance * cosEl * sinAz,
      this.target[1] + this.distance * sinEl,
      this.target[2] + this.distance * cosEl * cosAz,
    ];
    this.camera.target = [...this.target];
  }

  public fitToBounds(box: BoundingBox3D): void {
    this.target = [...box.center];
    // Distance = (radius / sin(fov / 2)) * 1.15 to ensure comfortable margin
    const halfFov = this.camera.fovy * 0.5;
    const requiredDist = (box.radius / Math.sin(halfFov)) * 1.15;
    this.distance = Math.max(1.0, requiredDist);
    this.updateCamera();
  }

  public attach(element: HTMLElement): () => void {
    const onPointerDown = (e: PointerEvent) => {
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      try { element.setPointerCapture(e.pointerId); } catch (_) {}
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.dragMode === 'orbit') {
        const speed = 0.006;
        this.azimuth -= dx * speed;
        const maxEl = Math.PI * 0.49;
        this.elevation = Math.max(-maxEl, Math.min(maxEl, this.elevation + dy * speed));
      } else {
        // Pan parallel to camera right & up vectors
        const panSpeed = this.distance * 0.0015;
        const sinAz = Math.sin(this.azimuth);
        const cosAz = Math.cos(this.azimuth);

        // Camera right in XZ: [cosAz, 0, -sinAz]
        this.target[0] -= dx * panSpeed * cosAz;
        this.target[2] += dx * panSpeed * sinAz;
        this.target[1] += dy * panSpeed;
      }

      this.updateCamera();
    };

    const onPointerUp = (e: PointerEvent) => {
      this.isDragging = false;
      try { element.releasePointerCapture(e.pointerId); } catch (_) {}
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const zoomFactor = 1.0 + Math.sign(e.deltaY) * 0.08;
      this.distance = Math.max(0.1, Math.min(5000, this.distance * zoomFactor));
      this.updateCamera();
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', onPointerUp);
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('contextmenu', onContextMenu);

    return () => {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerUp);
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('contextmenu', onContextMenu);
    };
  }
}
