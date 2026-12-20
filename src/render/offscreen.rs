//! Headless Offscreen Renderer for VizDL
//!
//! Renders parametric meshes and scenes directly to CPU buffers or PNG files
//! without opening a window. Enables 100% deterministic visual regression testing.

use crate::optics::GpuMaterial;
use crate::render::camera::Camera;
use crate::render::pipeline::{
    EnvironmentUniform, GpuContext, GpuLight, LightsUniform, VizdlPipeline,
};
use crate::render::vertex::VizdlVertex;
use crate::sweep::GeneratedMesh;
use pollster::FutureExt;
use wgpu::util::DeviceExt;

pub struct OffscreenRenderer {
    pub context: GpuContext,
    pub pipeline: VizdlPipeline,
    pub width: u32,
    pub height: u32,
    pub color_format: wgpu::TextureFormat,
}

impl OffscreenRenderer {
    /// Creates a headless offscreen renderer with specified resolution
    pub fn new(width: u32, height: u32) -> Result<Self, String> {
        let context = GpuContext::new().block_on()?;
        let color_format = wgpu::TextureFormat::Rgba8Unorm;
        let pipeline = VizdlPipeline::new(&context.device, color_format);

        Ok(Self {
            context,
            pipeline,
            width,
            height,
            color_format,
        })
    }

    /// Renders a GeneratedMesh to unpadded RGBA bytes (size: width * height * 4)
    pub fn render_mesh(
        &self,
        mesh: &GeneratedMesh,
        material: &GpuMaterial,
        camera: &Camera,
        lights: Option<&[GpuLight]>,
        ambient: Option<[f32; 3]>,
    ) -> Result<Vec<u8>, String> {
        if mesh.vertex_count == 0 || mesh.indices.is_empty() {
            return Err("Cannot render empty mesh".to_string());
        }

        let device = &self.context.device;
        let queue = &self.context.queue;

        // 1. Color Texture
        let color_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Offscreen Color Texture"),
            size: wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.color_format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let color_view = color_texture.create_view(&wgpu::TextureViewDescriptor::default());

        // 2. Depth Texture
        let depth_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Offscreen Depth Texture"),
            size: wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth24Plus,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        let depth_view = depth_texture.create_view(&wgpu::TextureViewDescriptor::default());

        // 3. Vertex & Index Buffers
        let vertices = VizdlVertex::from_generated_mesh(mesh);
        let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Vertex Buffer"),
            contents: bytemuck::cast_slice(&vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Index Buffer"),
            contents: bytemuck::cast_slice(&mesh.indices),
            usage: wgpu::BufferUsages::INDEX,
        });

        // 4. Uniform Buffers & Bind Groups
        let cam_uniform = camera.to_uniform();
        let cam_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Camera Uniform Buffer"),
            contents: bytemuck::bytes_of(&cam_uniform),
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let mut env_uniform = EnvironmentUniform::default();
        if let Some(amb) = ambient {
            env_uniform.ambient_light = amb;
        }
        if let Some(l_slice) = lights {
            env_uniform.num_lights = l_slice.len().min(16) as u32;
        }

        let env_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Env Uniform Buffer"),
            contents: bytemuck::bytes_of(&env_uniform),
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let frame_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Frame Bind Group"),
            layout: &self.pipeline.frame_bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: cam_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: env_buffer.as_entire_binding(),
                },
            ],
        });

        let mat_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Material Uniform Buffer"),
            contents: bytemuck::bytes_of(material),
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let material_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Material Bind Group"),
            layout: &self.pipeline.material_bind_group_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: mat_buffer.as_entire_binding(),
            }],
        });

        let mut lights_uniform = LightsUniform::default();
        if let Some(l_slice) = lights {
            for (idx, light) in l_slice.iter().take(16).enumerate() {
                lights_uniform.lights[idx] = *light;
            }
        }

        let lights_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Lights Uniform Buffer"),
            contents: bytemuck::bytes_of(&lights_uniform),
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let lights_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Lights Bind Group"),
            layout: &self.pipeline.lights_bind_group_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: lights_buffer.as_entire_binding(),
            }],
        });

        // 5. Command Encoder & Render Pass
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("Render Encoder"),
        });

        {
            let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("Offscreen Render Pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &color_view,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.02,
                            g: 0.02,
                            b: 0.03,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });

            render_pass.set_pipeline(&self.pipeline.pipeline);
            render_pass.set_bind_group(0, &frame_bind_group, &[]);
            render_pass.set_bind_group(1, &material_bind_group, &[]);
            render_pass.set_bind_group(2, &lights_bind_group, &[]);
            render_pass.set_vertex_buffer(0, vertex_buffer.slice(..));
            render_pass.set_index_buffer(index_buffer.slice(..), wgpu::IndexFormat::Uint32);
            render_pass.draw_indexed(0..mesh.indices.len() as u32, 0, 0..1);
        }

        // 6. Copy Texture to Staging Buffer for Readback
        let bytes_per_pixel = 4;
        let unpadded_bytes_per_row = self.width * bytes_per_pixel;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_bytes_per_row = ((unpadded_bytes_per_row + align - 1) / align) * align;
        let buffer_size = (padded_bytes_per_row * self.height) as wgpu::BufferAddress;

        let staging_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("Staging Readback Buffer"),
            size: buffer_size,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &color_texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &staging_buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_bytes_per_row),
                    rows_per_image: Some(self.height),
                },
            },
            wgpu::Extent3d {
                width: self.width,
                height: self.height,
                depth_or_array_layers: 1,
            },
        );

        queue.submit(std::iter::once(encoder.finish()));

        // 7. Map Staging Buffer and Read Back
        let slice = staging_buffer.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            tx.send(res).unwrap();
        });

        let _ = device.poll(wgpu::Maintain::wait());
        rx.recv()
            .map_err(|_| "Failed to receive map result".to_string())?
            .map_err(|e| format!("Buffer map async failed: {:?}", e))?;

        let data = slice.get_mapped_range();
        let mut unpadded_bytes = Vec::with_capacity((self.width * self.height * 4) as usize);

        for row in 0..self.height {
            let start = (row * padded_bytes_per_row) as usize;
            let end = start + unpadded_bytes_per_row as usize;
            unpadded_bytes.extend_from_slice(&data[start..end]);
        }

        drop(data);
        staging_buffer.unmap();

        Ok(unpadded_bytes)
    }

    /// Renders a GeneratedMesh and encodes the output into a PNG byte vector
    pub fn render_mesh_to_png(
        &self,
        mesh: &GeneratedMesh,
        material: &GpuMaterial,
        camera: &Camera,
        lights: Option<&[GpuLight]>,
        ambient: Option<[f32; 3]>,
    ) -> Result<Vec<u8>, String> {
        let rgba_bytes = self.render_mesh(mesh, material, camera, lights, ambient)?;
        let mut png_bytes = Vec::new();

        let img: image::ImageBuffer<image::Rgba<u8>, _> =
            image::ImageBuffer::from_raw(self.width, self.height, rgba_bytes)
                .ok_or_else(|| "Failed to construct ImageBuffer from RGBA bytes".to_string())?;

        let encoder = image::codecs::png::PngEncoder::new(&mut png_bytes);
        img.write_with_encoder(encoder)
            .map_err(|e| format!("PNG encoding failed: {:?}", e))?;

        Ok(png_bytes)
    }
}
