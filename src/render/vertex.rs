//! Interleaved Vertex Layout for GPU Rendering in VizDL
//!
//! Provides memory-aligned 48-byte vertex structures matching the
//! WebGPU vertex buffer specification.

use bytemuck::{Pod, Zeroable};
use crate::sweep::GeneratedMesh;

/// Interleaved GPU Vertex Layout.
/// Byte size: 48 bytes (12 floats, 16-byte aligned).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct VizdlVertex {
    /// 3D Position [x, y, z]
    pub position: [f32; 3],
    /// 3D Surface Normal [nx, ny, nz]
    pub normal: [f32; 3],
    /// 2D Texture / Parametric Coordinates [u, v]
    pub uv: [f32; 2],
    /// Linear-sRGB Vertex Color [r, g, b]
    pub color: [f32; 3],
    /// Alignment padding to ensure 16-byte boundary
    pub _pad: f32,
}

impl VizdlVertex {
    /// Describes the vertex layout for the wgpu render pipeline
    pub fn desc() -> wgpu::VertexBufferLayout<'static> {
        use std::mem;
        wgpu::VertexBufferLayout {
            array_stride: mem::size_of::<VizdlVertex>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                // Position: location 0
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x3,
                },
                // Normal: location 1
                wgpu::VertexAttribute {
                    offset: mem::size_of::<[f32; 3]>() as wgpu::BufferAddress,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32x3,
                },
                // UV: location 2
                wgpu::VertexAttribute {
                    offset: mem::size_of::<[f32; 6]>() as wgpu::BufferAddress,
                    shader_location: 2,
                    format: wgpu::VertexFormat::Float32x2,
                },
                // Color: location 3
                wgpu::VertexAttribute {
                    offset: mem::size_of::<[f32; 8]>() as wgpu::BufferAddress,
                    shader_location: 3,
                    format: wgpu::VertexFormat::Float32x3,
                },
            ],
        }
    }

    /// Converts a GeneratedMesh into an interleaved Vec<VizdlVertex>
    pub fn from_generated_mesh(mesh: &GeneratedMesh) -> Vec<Self> {
        let count = mesh.vertex_count;
        let mut vertices = Vec::with_capacity(count);

        for i in 0..count {
            let px = mesh.positions.get(i * 3).copied().unwrap_or(0.0);
            let py = mesh.positions.get(i * 3 + 1).copied().unwrap_or(0.0);
            let pz = mesh.positions.get(i * 3 + 2).copied().unwrap_or(0.0);

            let nx = mesh.normals.get(i * 3).copied().unwrap_or(0.0);
            let ny = mesh.normals.get(i * 3 + 1).copied().unwrap_or(0.0);
            let nz = mesh.normals.get(i * 3 + 2).copied().unwrap_or(1.0);

            let u = mesh.uvs.get(i * 2).copied().unwrap_or(0.0);
            let v = mesh.uvs.get(i * 2 + 1).copied().unwrap_or(0.0);

            let cr = mesh.colors.get(i * 3).copied().unwrap_or(1.0);
            let cg = mesh.colors.get(i * 3 + 1).copied().unwrap_or(1.0);
            let cb = mesh.colors.get(i * 3 + 2).copied().unwrap_or(1.0);

            vertices.push(VizdlVertex {
                position: [px, py, pz],
                normal: [nx, ny, nz],
                uv: [u, v],
                color: [cr, cg, cb],
                _pad: 0.0,
            });
        }

        vertices
    }
}
