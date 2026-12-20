//! VizDL GPU Rendering Subsystem
//!
//! Provides WebGPU / WGSL first-principles physical rendering, camera math,
//! vertex layouts, and headless offscreen rendering.

pub mod camera;
pub mod offscreen;
pub mod pipeline;
pub mod vertex;

pub use camera::{Camera, CameraUniform};
pub use offscreen::OffscreenRenderer;
pub use pipeline::{EnvironmentUniform, GpuContext, GpuLight, LightsUniform, VizdlPipeline};
pub use vertex::VizdlVertex;
