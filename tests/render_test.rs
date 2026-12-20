use vml_core::curve::CurveConfig;
use vml_core::material::MaterialConfig;
use vml_core::optics::GpuMaterial;
use vml_core::polynomial::PolynomialConfig;
use vml_core::render::{Camera, GpuLight, OffscreenRenderer};
use vml_core::sweep::{PathConfig, PathMode};

fn create_test_sphere() -> vml_core::sweep::GeneratedMesh {
    let surface = CurveConfig {
        name: "semi_circle".to_string(),
        description: None,
        start_point: Some([0.0, -1.0, 0.0]),
        end_point: Some([0.0, 1.0, 0.0]),
        curvature: Some(PolynomialConfig::Scalar(1.0)),
        curves: None,
    };

    let path = PathConfig {
        mode: PathMode::Revolve,
        curve: None,
        start_point: None,
        end_point: None,
        curvature: None,
        scale_profile: None,
        axis: Some("origin".to_string()),
        tilt_angle: Some(90.0),
        offset: Some(0.0),
        trace_angle: Some(360.0),
    };

    vml_core::sweep::generate_mesh_from_config_with_color(
        &surface,
        &path,
        None,
        None,
        None,
        24,
        24,
        Some([1.0, 1.0, 1.0]),
    )
}

fn get_mesh_center(mesh: &vml_core::sweep::GeneratedMesh) -> [f32; 3] {
    let mut min = [f32::MAX; 3];
    let mut max = [f32::MIN; 3];
    for chunk in mesh.positions.chunks_exact(3) {
        for i in 0..3 {
            if chunk[i] < min[i] { min[i] = chunk[i]; }
            if chunk[i] > max[i] { max[i] = chunk[i]; }
        }
    }
    [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5]
}

#[test]
fn test_offscreen_renderer_initialization() {
    let renderer = OffscreenRenderer::new(128, 128);
    assert!(renderer.is_ok(), "OffscreenRenderer must initialize cleanly: {:?}", renderer.err());
    let r = renderer.unwrap();
    assert_eq!(r.width, 128);
    assert_eq!(r.height, 128);
}

#[test]
fn test_offscreen_render_glossy_red_sphere() {
    let renderer = OffscreenRenderer::new(128, 128).expect("Renderer initialization failed");
    let sphere = create_test_sphere();
    let center = get_mesh_center(&sphere);

    let mat_config = MaterialConfig::get_builtin_material("glossy_red")
        .expect("glossy_red builtin must exist");
    let gpu_mat = GpuMaterial::from_config(&mat_config);

    let camera = Camera {
        eye: [center[0], center[1], center[2] + 3.0],
        target: center,
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    let lights = vec![GpuLight {
        position: [center[0], center[1] + 2.0, center[2] + 5.0],
        light_type: 0, // Directional
        color: [1.0, 1.0, 1.0],
        intensity: std::f32::consts::PI, // Direct key light illuminance
        direction: [0.0, 0.0, -1.0],
        _pad: 0.0,
    }];

    let pixels = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, Some(&lights), Some([0.1, 0.1, 0.1]))
        .expect("Render mesh failed");

    assert_eq!(pixels.len(), 128 * 128 * 4);

    let mut max_red_dominance = i32::MIN;
    let mut sample_pos = (0, 0);
    for y in 0..128 {
        for x in 0..128 {
            let idx = (y * 128 + x) * 4;
            let pr = pixels[idx] as i32;
            let pg = pixels[idx + 1] as i32;
            let diff = pr - pg;
            if diff > max_red_dominance {
                max_red_dominance = diff;
                sample_pos = (x, y);
            }
        }
    }
    let sample_idx = (sample_pos.1 * 128 + sample_pos.0) * 4;
    let r = pixels[sample_idx];
    let g = pixels[sample_idx + 1];
    let b = pixels[sample_idx + 2];
    let a = pixels[sample_idx + 3];

    // Sphere must be visible and dominant red
    assert_eq!(a, 255);
    assert!(r > 150, "Red channel must be pronounced, got {}", r);
    assert!((r as f32) > (g as f32) * 1.8, "Red ({}) must dominate green ({})", r, g);
    assert!((r as f32) > (b as f32) * 1.8, "Red ({}) must dominate blue ({})", r, b);
}

#[test]
fn test_offscreen_render_excited_vs_passive_matter_in_darkness() {
    let renderer = OffscreenRenderer::new(64, 64).expect("Renderer initialization failed");
    let sphere = create_test_sphere();

    let camera = Camera {
        eye: [0.0, 0.0, 3.5],
        target: [0.0, 0.0, 0.0],
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    // Darkness: Zero lights, zero ambient illumination
    let zero_ambient = [0.0, 0.0, 0.0];
    let no_lights: [GpuLight; 0] = [];

    // Case 1: Passive matter (\epsilon = 0.0) in darkness
    let passive_mat = GpuMaterial::from_config(&MaterialConfig {
        name: "PassiveMatter".to_string(),
        description: None,
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.539,
        energy_gap: 2.35,
        roughness: 0.20,
        scattering: 0.0,
        color: None,
        excitation: Some(0.0), // Ground state
    });

    let passive_pixels = renderer
        .render_mesh(&sphere, &passive_mat, &camera, Some(&no_lights), Some(zero_ambient))
        .expect("Render passive matter failed");

    let center_idx = (32 * 64 + 32) * 4;
    let pr = passive_pixels[center_idx];
    let pg = passive_pixels[center_idx + 1];
    let pb = passive_pixels[center_idx + 2];

    // Passive matter in darkness emits NO light
    assert!(pr < 10 && pg < 10 && pb < 10, "Passive matter in darkness must be dark, got [{}, {}, {}]", pr, pg, pb);

    // Case 2: Excited matter (\epsilon = 1.0) in darkness
    let excited_mat = GpuMaterial::from_config(&MaterialConfig {
        name: "ExcitedBeacon".to_string(),
        description: None,
        plasma_energy: 0.0,
        electron_damping: 0.0,
        refractive_index: 1.539,
        energy_gap: 2.35, // Amber cutoff
        roughness: 0.10,
        scattering: 0.0,
        color: None,
        excitation: Some(1.0), // Fully excited
    });

    let excited_pixels = renderer
        .render_mesh(&sphere, &excited_mat, &camera, Some(&no_lights), Some(zero_ambient))
        .expect("Render excited matter failed");

    let er = excited_pixels[center_idx];
    let eg = excited_pixels[center_idx + 1];
    let eb = excited_pixels[center_idx + 2];

    // Excited matter glows with radiant luminosity even in complete darkness!
    assert!(er > 50, "Excited matter must radiate photon luminance, got red={}", er);
    assert!(eg > 30, "Excited matter must radiate photon luminance, got green={}", eg);
    assert!(er > eb, "Amber glow must have red > blue: r={}, b={}", er, eb);
}

#[test]
fn test_render_determinism() {
    let renderer = OffscreenRenderer::new(64, 64).expect("Renderer initialization failed");
    let sphere = create_test_sphere();

    let mat_config = MaterialConfig::get_builtin_material("dark_slate").expect("dark_slate exists");
    let gpu_mat = GpuMaterial::from_config(&mat_config);

    let camera = Camera {
        eye: [0.0, 0.0, 3.5],
        target: [0.0, 0.0, 0.0],
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    let run1 = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, None, None)
        .expect("Run 1 failed");
    let run2 = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, None, None)
        .expect("Run 2 failed");

    assert_eq!(run1.len(), run2.len());
    assert_eq!(run1, run2, "Rendering must be 100% bit-for-bit deterministic across multiple invocations");
}

#[test]
fn test_offscreen_render_to_png() {
    let renderer = OffscreenRenderer::new(256, 256).expect("Renderer initialization failed");
    let sphere = create_test_sphere();

    let mat_config = MaterialConfig::get_builtin_material("amber_resin").expect("amber_resin exists");
    let gpu_mat = GpuMaterial::from_config(&mat_config);

    let camera = Camera {
        eye: [0.0, 0.0, 3.5],
        target: [0.0, 0.0, 0.0],
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    let studio_lights = vec![
        GpuLight {
            position: [15.0, 25.0, 20.0],
            light_type: 0,
            color: [1.0, 1.0, 1.0],
            intensity: 2.4,
            direction: [-0.55, -0.75, -0.35],
            _pad: 0.0,
        },
        GpuLight {
            position: [-20.0, 15.0, 15.0],
            light_type: 0,
            color: [1.0, 1.0, 1.0],
            intensity: 1.5,
            direction: [0.65, -0.45, -0.35],
            _pad: 0.0,
        },
        GpuLight {
            position: [0.0, 20.0, -25.0],
            light_type: 0,
            color: [1.0, 1.0, 1.0],
            intensity: 1.6,
            direction: [0.0, -0.55, 0.83],
            _pad: 0.0,
        },
    ];

    let png_bytes = renderer
        .render_mesh_to_png(&sphere, &gpu_mat, &camera, Some(&studio_lights), Some([0.55, 0.55, 0.55]))
        .expect("PNG render failed");

    // Check PNG signature: 137 80 78 71 13 10 26 10
    assert!(png_bytes.len() > 8);
    assert_eq!(&png_bytes[0..8], &[137, 80, 78, 71, 13, 10, 26, 10]);

    // Save amber_resin preview to artifacts directory
    let artifact_dir = std::path::Path::new("C:/Users/Admin/.gemini/antigravity/brain/aa5f8009-0423-49aa-87ad-7a5d9259efbd");
    if artifact_dir.exists() {
        let _ = std::fs::write(artifact_dir.join("amber_resin_preview.png"), &png_bytes);
    }

    // Now render gold sphere
    let gold_config = MaterialConfig::get_builtin_material("gold").expect("gold exists");
    let gold_mat = GpuMaterial::from_config(&gold_config);
    let gold_png = renderer
        .render_mesh_to_png(&sphere, &gold_mat, &camera, Some(&studio_lights), Some([0.55, 0.55, 0.55]))
        .expect("Gold PNG render failed");
    if artifact_dir.exists() {
        let _ = std::fs::write(artifact_dir.join("gold_preview.png"), &gold_png);
    }

    // Decode back with image crate and verify dimensions
    let decoded = image::load_from_memory(&png_bytes).expect("Failed to decode PNG");
    assert_eq!(decoded.width(), 256);
    assert_eq!(decoded.height(), 256);
}

#[test]
fn test_offscreen_render_gold_metallic_luster_not_black() {
    let renderer = OffscreenRenderer::new(64, 64).expect("Renderer initialization failed");
    let sphere = create_test_sphere();

    let mat_config = MaterialConfig::get_builtin_material("gold").expect("gold builtin must exist");
    let gpu_mat = GpuMaterial::from_config(&mat_config);

    let camera = Camera {
        eye: [0.0, 0.0, 3.5],
        target: [0.0, 0.0, 0.0],
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    // Environment ambient lighting: [0.4, 0.4, 0.4]
    let ambient = [0.4, 0.4, 0.4];
    let lights: [GpuLight; 0] = [];

    let pixels = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, Some(&lights), Some(ambient))
        .expect("Render gold sphere failed");

    // Sample center of sphere
    let center_idx = (32 * 64 + 32) * 4;
    let r = pixels[center_idx];
    let g = pixels[center_idx + 1];
    let b = pixels[center_idx + 2];

    // Gold must reflect environment in rich golden luster and NEVER be pitch black or flat chrome
    println!("Rendered Gold center pixel: R={}, G={}, B={}", r, g, b);
    assert!(r > 100, "Gold red reflectance must be pronounced in ambient, got {}", r);
    assert!(g > 80, "Gold green reflectance must be visible, got {}", g);
    assert!(r as f32 > b as f32 * 1.4, "Gold must reflect red/yellow over blue: got R={}, B={}", r, b);
    assert!(g as f32 > b as f32 * 1.2, "Gold green must exceed blue: got G={}, B={}", g, b);
}

#[test]
fn test_offscreen_render_amber_resin_translucent_glow() {
    let renderer = OffscreenRenderer::new(64, 64).expect("Renderer initialization failed");
    let sphere = create_test_sphere();

    let mat_config = MaterialConfig::get_builtin_material("amber_resin").expect("amber_resin builtin must exist");
    let gpu_mat = GpuMaterial::from_config(&mat_config);

    let camera = Camera {
        eye: [0.0, 0.0, 3.5],
        target: [0.0, 0.0, 0.0],
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    // Backlight positioned behind the sphere to test transillumination transmission:
    let lights = vec![GpuLight {
        position: [0.0, 5.0, -10.0],
        light_type: 0, // Directional backlight pointing towards +Z into camera
        color: [1.0, 1.0, 1.0],
        intensity: 2.0,
        direction: [0.0, 0.0, 1.0],
        _pad: 0.0,
    }];
    let ambient = [0.4, 0.4, 0.4];

    let pixels = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, Some(&lights), Some(ambient))
        .expect("Render amber resin failed");

    let center_idx = (32 * 64 + 32) * 4;
    let r = pixels[center_idx];
    let g = pixels[center_idx + 1];
    let b = pixels[center_idx + 2];

    println!("Amber Resin GPU Mat: albedo={:?}, T={}, wp={}, ei={}, Eg={}", gpu_mat.albedo, gpu_mat.transmission, gpu_mat.plasma_energy, gpu_mat.eps_inf, gpu_mat.energy_gap);
    println!("Rendered Amber Resin center pixel: R={}, G={}, B={}", r, g, b);
    assert!(r > 120, "Amber resin must transmit warm luminous red radiance, got {}", r);
    assert!(g > 40, "Amber resin must have amber-gold green content, got {}", g);
    assert!(r as f32 > b as f32 * 2.0, "Amber resin must strongly absorb blue relative to red: R={}, B={}", r, b);
    assert!(r > g, "Amber resin red must exceed green: R={}, G={}", r, g);
}

#[test]
fn test_typescript_physical_shader_wgsl_validation() {
    let renderer = OffscreenRenderer::new(64, 64).expect("Renderer initialization failed");
    let device = &renderer.context.device;

    let ts_path = std::path::Path::new("ui/src/engine/PhysicalShader.ts");
    assert!(ts_path.exists(), "ui/src/engine/PhysicalShader.ts must exist");
    let ts_content = std::fs::read_to_string(ts_path).expect("Failed to read PhysicalShader.ts");

    // Extract VIZDL_PBR_WGSL
    let pbr_marker = "export const VIZDL_PBR_WGSL = /* wgsl */ `";
    let start_pbr = ts_content.find(pbr_marker).expect("VIZDL_PBR_WGSL start marker not found");
    let pbr_slice = &ts_content[start_pbr + pbr_marker.len()..];
    let end_pbr = pbr_slice.find("`;").expect("VIZDL_PBR_WGSL end marker not found");
    let pbr_wgsl = &pbr_slice[..end_pbr];

    // Compile shader module with wgpu device - will fail deterministically if syntax or variables are invalid
    let _pbr_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("TypeScript VIZDL_PBR_WGSL Validation"),
        source: wgpu::ShaderSource::Wgsl(pbr_wgsl.into()),
    });

    // Extract VIZDL_WIREFRAME_WGSL
    let wire_marker = "export const VIZDL_WIREFRAME_WGSL = /* wgsl */ `";
    let start_wire = ts_content.find(wire_marker).expect("VIZDL_WIREFRAME_WGSL start marker not found");
    let wire_slice = &ts_content[start_wire + wire_marker.len()..];
    let end_wire = wire_slice.find("`;").expect("VIZDL_WIREFRAME_WGSL end marker not found");
    let wire_wgsl = &wire_slice[..end_wire];

    let _wire_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("TypeScript VIZDL_WIREFRAME_WGSL Validation"),
        source: wgpu::ShaderSource::Wgsl(wire_wgsl.into()),
    });
}

#[test]
fn test_excited_emitter_illuminates_passive_matter_inverse_square() {
    let renderer = OffscreenRenderer::new(64, 64).expect("Renderer initialization failed");
    let sphere = create_test_sphere();

    // Passive ground-state matter: matte white ceramic (excitation = 0.0)
    let mat_config = MaterialConfig::get_builtin_material("matte_white").expect("matte_white exists");
    let gpu_mat = GpuMaterial::from_config(&mat_config);

    let camera = Camera {
        eye: [0.0, 0.0, 3.5],
        target: [0.0, 0.0, 0.0],
        up: [0.0, 1.0, 0.0],
        aspect: 1.0,
        fovy: 45.0f32.to_radians(),
        znear: 0.1,
        zfar: 100.0,
    };

    let zero_ambient = [0.0, 0.0, 0.0];

    // Case 1: Pure darkness (0 ambient, 0 emitters) -> sphere is pitch black
    let dark_pixels = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, Some(&[]), Some(zero_ambient))
        .expect("Render dark failed");
    let center_idx = (32 * 64 + 32) * 4;
    assert!(dark_pixels[center_idx] < 5, "Passive matter in darkness must be dark");

    // Case 2: Nearby excited point emitter at [0.0, 0.0, 2.0] with intensity 30.0
    // Distance from center of sphere surface at [0, 0, 1] is d = 1.0 -> attenuation = 1.0 / max(1^2, 0.25) = 1.0
    let emitter_near = [GpuLight {
        position: [0.0, 0.0, 2.0],
        light_type: 1, // Point light emitter
        color: [1.0, 0.8, 0.3], // Amber/gold emission
        intensity: 30.0,
        direction: [0.0, 0.0, -1.0],
        _pad: 0.0,
    }];
    let near_pixels = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, Some(&emitter_near), Some(zero_ambient))
        .expect("Render near emitter failed");
    let near_r = near_pixels[center_idx];
    assert!(near_r > 150, "Nearby excited emitter must brightly illuminate passive matter: got {}", near_r);

    // Case 3: Farther excited point emitter at [0.0, 0.0, 5.0]
    // Distance from center of sphere surface at [0, 0, 1] is d = 4.0 -> attenuation = 1.0 / 16.0
    let emitter_far = [GpuLight {
        position: [0.0, 0.0, 5.0],
        light_type: 1,
        color: [1.0, 0.8, 0.3],
        intensity: 30.0,
        direction: [0.0, 0.0, -1.0],
        _pad: 0.0,
    }];
    let far_pixels = renderer
        .render_mesh(&sphere, &gpu_mat, &camera, Some(&emitter_far), Some(zero_ambient))
        .expect("Render far emitter failed");
    let far_r = far_pixels[center_idx];

    // Inverse-square law: near_r must be significantly brighter than far_r!
    assert!(near_r > far_r, "Near emitter light ({}) must exceed far emitter light ({})", near_r, far_r);
    assert!(far_r > 10, "Far emitter must still illuminate passive matter noticeably: got {}", far_r);
}

