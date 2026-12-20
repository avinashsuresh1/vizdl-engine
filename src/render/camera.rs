//! Camera and Projection Math for VizDL Renderer
//!
//! Provides perspective projection and look-at view matrices tailored for
//! WebGPU's coordinate system ($z \in [0, 1]$).

use bytemuck::{Pod, Zeroable};

/// 3D Camera Configuration
#[derive(Debug, Clone, Copy)]
pub struct Camera {
    pub eye: [f32; 3],
    pub target: [f32; 3],
    pub up: [f32; 3],
    pub aspect: f32,
    pub fovy: f32, // In radians
    pub znear: f32,
    pub zfar: f32,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            eye: [0.0, 0.0, 15.0],
            target: [0.0, 0.0, 0.0],
            up: [0.0, 1.0, 0.0],
            aspect: 16.0 / 9.0,
            fovy: 45.0f32.to_radians(),
            znear: 0.1,
            zfar: 1000.0,
        }
    }
}

/// Helper vector normalization
fn normalize(v: [f32; 3]) -> [f32; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if len > 1e-6 {
        [v[0] / len, v[1] / len, v[2] / len]
    } else {
        [0.0, 0.0, 0.0]
    }
}

/// Helper cross product
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

/// Helper dot product
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Multiply two 4x4 column-major matrices: C = A * B
pub fn mat4_mul(a: &[[f32; 4]; 4], b: &[[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut out = [[0.0; 4]; 4];
    for col in 0..4 {
        for row in 0..4 {
            out[col][row] = a[0][row] * b[col][0]
                + a[1][row] * b[col][1]
                + a[2][row] * b[col][2]
                + a[3][row] * b[col][3];
        }
    }
    out
}

impl Camera {
    /// Builds a Look-At view matrix (column-major)
    pub fn build_view_matrix(&self) -> [[f32; 4]; 4] {
        let f = normalize([
            self.target[0] - self.eye[0],
            self.target[1] - self.eye[1],
            self.target[2] - self.eye[2],
        ]);
        let s = normalize(cross(f, self.up));
        let u = cross(s, f);

        [
            [s[0], u[0], -f[0], 0.0],
            [s[1], u[1], -f[1], 0.0],
            [s[2], u[2], -f[2], 0.0],
            [-dot(s, self.eye), -dot(u, self.eye), dot(f, self.eye), 1.0],
        ]
    }

    /// Builds a Perspective projection matrix tailored for WebGPU depth [0, 1]
    pub fn build_projection_matrix(&self) -> [[f32; 4]; 4] {
        let f = 1.0 / (self.fovy * 0.5).tan();
        let range_inv = 1.0 / (self.znear - self.zfar);

        [
            [f / self.aspect, 0.0, 0.0, 0.0],
            [0.0, f, 0.0, 0.0],
            [0.0, 0.0, self.zfar * range_inv, -1.0],
            [0.0, 0.0, self.znear * self.zfar * range_inv, 0.0],
        ]
    }

    /// Builds the combined View-Projection matrix: VP = P * V
    pub fn build_view_proj_matrix(&self) -> [[f32; 4]; 4] {
        let view = self.build_view_matrix();
        let proj = self.build_projection_matrix();
        mat4_mul(&proj, &view)
    }

    /// Converts to a GPU-ready CameraUniform
    pub fn to_uniform(&self) -> CameraUniform {
        CameraUniform {
            view_proj: self.build_view_proj_matrix(),
            camera_pos: self.eye,
            _pad0: 0.0,
        }
    }
}

/// GPU-aligned camera uniform struct (std140 compatible)
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct CameraUniform {
    pub view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 3],
    pub _pad0: f32,
}
