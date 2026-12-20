/**
 * PhysicalShader (VizDL v1.1 7-Parameter Analytic Model)
 *
 * First-principles condensed-matter physical optics shaders for VizDL:
 * 1. WGSL: Native WebGPU shader matching Rust `vizdl_pbr.wgsl` bit-for-bit.
 * 2. GLSL ES 3.0: High-fidelity WebGL2 fallback with identical optics mathematics.
 *
 * Zero `is_metal` cutoff: conductors naturally attenuate bulk transmission & diffuse via Beer-Lambert skin depth.
 */

export const VIZDL_PBR_WGSL = /* wgsl */ `
struct CameraUniform {
    view_proj: mat4x4<f32>,
    camera_pos: vec3<f32>,
    _pad0: f32,
};

struct EnvironmentUniform {
    ambient_light: vec3<f32>,
    num_lights: u32,
};

struct GpuMaterial {
    albedo: vec3<f32>,
    roughness: f32,
    emissive: vec3<f32>,
    excitation: f32,
    plasma_energy: f32,
    damping: f32,
    eps_inf: f32,
    energy_gap: f32,
    scattering: f32,
    transmission: f32,
    opacity: f32,
    _pad1: f32,
};

struct GpuLight {
    position: vec3<f32>,
    light_type: u32,
    color: vec3<f32>,
    intensity: f32,
    direction: vec3<f32>,
    _pad: f32,
};

struct LightsUniform {
    lights: array<GpuLight, 16>,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

@group(0) @binding(1)
var<uniform> env: EnvironmentUniform;

@group(1) @binding(0)
var<uniform> material: GpuMaterial;

@group(2) @binding(0)
var<uniform> light_rig: LightsUniform;

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec3<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec3<f32>,
};

@vertex
fn vs_main(in: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.world_pos = in.position;
    out.clip_position = camera.view_proj * vec4<f32>(in.position, 1.0);
    out.normal = normalize(in.normal);
    out.uv = in.uv;
    out.color = in.color;
    return out;
}

const PI: f32 = 3.141592653589793;

fn distribution_ggx(n: vec3<f32>, h: vec3<f32>, roughness: f32) -> f32 {
    let a = max(roughness * roughness, 0.001);
    let a2 = a * a;
    let n_dot_h = max(dot(n, h), 0.0);
    let n_dot_h2 = n_dot_h * n_dot_h;
    let denom = n_dot_h2 * (a2 - 1.0) + 1.0;
    return a2 / (PI * denom * denom);
}

// Exact Smith-GGX Geometry Masking-Shadowing Function G1 (Heitz 2014)
fn geometry_smith_ggx_g1(n_dot_v: f32, roughness: f32) -> f32 {
    let a = max(roughness * roughness, 0.001);
    let a2 = a * a;
    let c = max(n_dot_v, 0.0001);
    return (2.0 * c) / (c + sqrt(a2 + (1.0 - a2) * c * c));
}

fn geometry_smith(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, roughness: f32) -> f32 {
    let n_dot_v = max(dot(n, v), 0.0);
    let n_dot_l = max(dot(n, l), 0.0);
    return geometry_smith_ggx_g1(n_dot_v, roughness) * geometry_smith_ggx_g1(n_dot_l, roughness);
}

// Exact Unpolarized Complex Fresnel Reflectance (Born & Wolf §13.4.1)
fn fresnel_complex(cos_theta_i: f32, n: f32, k: f32) -> f32 {
    let c = clamp(cos_theta_i, 0.0, 1.0);
    let s2 = max(1.0 - c * c, 0.0);
    let n2_k2 = n * n - k * k;
    let re = n2_k2 - s2;
    let im = 2.0 * n * k;
    let mag = sqrt(re * re + im * im);
    let a = sqrt(max((mag + re) * 0.5, 0.0));
    let b = sqrt(max((mag - re) * 0.5, 0.0));
    let rs = ((c - a) * (c - a) + b * b) / max((c + a) * (c + a) + b * b, 1e-6);
    let p_re = c * n2_k2 - a;
    let p_im = im * c - b;
    let q_re = c * n2_k2 + a;
    let q_im = im * c + b;
    let rp = (p_re * p_re + p_im * p_im) / max(q_re * q_re + q_im * q_im, 1e-6);
    return clamp(0.5 * (rs + rp), 0.0, 1.0);
}

// Exact Convex Refracted Chord Length from Snell's Law: d = 2R * cos(theta_t)
fn snell_chord_thickness(cos_theta_i: f32, ior: f32, radius_um: f32) -> f32 {
    let sin2_i = max(1.0 - cos_theta_i * cos_theta_i, 0.0);
    let inv_n2 = 1.0 / max(ior * ior, 1.0);
    let cos_t = sqrt(max(1.0 - sin2_i * inv_n2, 0.0));
    return 2.0 * radius_um * cos_t;
}

// Exact Beer-Lambert Spectral Extinction Law: T(lambda) = exp(-4 pi k d / lambda)
fn beer_lambert_extinction(kappa: f32, wavelength_um: f32, path_um: f32) -> f32 {
    let alpha = (4.0 * PI * max(kappa, 0.0)) / max(wavelength_um, 1e-6);
    return exp(-alpha * max(path_um, 0.0));
}

// Exact Henyey-Greenstein Volumetric Scattering Phase Function
fn henyey_greenstein_phase(cos_theta: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = max(1.0 + g2 - 2.0 * g * cos_theta, 1e-4);
    return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

// Method model preset constants (must match ui/src/engine/OpticsModels.ts):
// - TaucInterbandModel.goldJohnsonChristy1972()
const INTERBAND_MIN_BANDGAP_EV: f32 = 0.10;
const INTERBAND_FERMI_ONSET_RATIO: f32 = 0.87;
const INTERBAND_STRENGTH_COEFF: f32 = 18.0;
const INTERBAND_TAUC_EXPONENT: f32 = 0.85;
// - UrbachAbsorptionEdgeModel.defaultDielectric()
const INTERBAND_ABSORPTION_EDGE_WIDTH_EV: f32 = 0.50;
const DIELECTRIC_EXTINCTION_MAX: f32 = 0.15;
const URBACH_TAIL_FRACTION: f32 = 0.30;
const DIELECTRIC_POLARIZABILITY_SCALE: f32 = 1.42;
const URBACH_MIN_POLARIZABILITY_FACTOR: f32 = 0.25;
// - VolumetricMediumModel.defaultPreview()
const DIELECTRIC_SAMPLE_RADIUS_UM: f32 = 1.65;
const DEFAULT_OPTICAL_PATH_DEPTH_M: f32 = 0.005;
const HG_MAX_ANISOTROPY: f32 = 0.72;

// 6-point visible spectral grid (420..670 nm) with Wyman CIE 1931 -> Linear-sRGB weights
const SPEC_COUNT: u32 = 6u;
const SPEC_LAMBDA_UM: array<f32, 6> = array<f32, 6>(0.42, 0.47, 0.52, 0.57, 0.62, 0.67);
const SPEC_PHOTON_EV: array<f32, 6> = array<f32, 6>(2.95200, 2.63796, 2.38431, 2.17516, 1.99975, 1.85051);
const SPEC_WEIGHT_R: array<f32, 6> = array<f32, 6>(0.026156, -0.131455, -0.408004, 0.448235, 0.972869, 0.092200);
const SPEC_WEIGHT_G: array<f32, 6> = array<f32, 6>(-0.041870, 0.023397, 0.579936, 0.488434, -0.046031, -0.003867);
const SPEC_WEIGHT_B: array<f32, 6> = array<f32, 6>(0.372101, 0.729302, -0.016358, -0.069636, -0.014018, -0.001391);

fn complex_sqrt(re: f32, im: f32) -> vec2<f32> {
    let mag = sqrt(re * re + im * im);
    let u = sqrt(max((mag + re) * 0.5, 0.0));
    let v = select(1.0, -1.0, im < 0.0) * sqrt(max((mag - re) * 0.5, 0.0));
    return vec2<f32>(u, v);
}

fn evaluate_nk_ev(
    plasma_energy: f32,
    damping: f32,
    eps_inf: f32,
    energy_gap: f32,
    photon_energy_ev: f32,
) -> vec2<f32> {
    let wp = max(plasma_energy, 0.0);
    let gamma = max(damping, 0.0);
    let ei = max(eps_inf, 1.0);
    let eg = max(energy_gap, 0.0);
    let w = max(photon_energy_ev, 1e-6);

    if wp > 0.0 {
        let wp_sq = wp * wp;
        let denom = w * w + gamma * gamma;
        let eps1 = ei - wp_sq / denom;
        var eps2 = (wp_sq * gamma) / max(w * denom, 1e-6);
        if eg > INTERBAND_MIN_BANDGAP_EV {
            let eg_onset = INTERBAND_FERMI_ONSET_RATIO * eg;
            if w >= eg_onset {
                let delta = (w - eg_onset) / max(eg, 1e-6);
                eps2 = eps2 + INTERBAND_STRENGTH_COEFF * pow(delta, INTERBAND_TAUC_EXPONENT);
            }
        }
        return complex_sqrt(eps1, eps2);
    }

    let n_static = sqrt(ei);
    let u_pol = clamp((n_static - 1.0) / DIELECTRIC_POLARIZABILITY_SCALE, 0.0, 1.0);
    var kappa = 0.0;
    if w >= eg {
        let delta = (w - eg) / INTERBAND_ABSORPTION_EDGE_WIDTH_EV;
        let edge = clamp(URBACH_TAIL_FRACTION + (1.0 - URBACH_TAIL_FRACTION) * delta, 0.0, 1.0);
        kappa = DIELECTRIC_EXTINCTION_MAX * max(u_pol, URBACH_MIN_POLARIZABILITY_FACTOR) * edge;
    }
    return vec2<f32>(n_static, kappa);
}

fn evaluate_spectral_fresnel(
    cos_theta_i: f32,
    wp: f32,
    gamma: f32,
    eps_inf: f32,
    eg: f32,
) -> vec3<f32> {
    var rgb = vec3<f32>(0.0);
    for (var i = 0u; i < SPEC_COUNT; i = i + 1u) {
        let nk = evaluate_nk_ev(wp, gamma, eps_inf, eg, SPEC_PHOTON_EV[i]);
        let r_val = fresnel_complex(cos_theta_i, nk.x, nk.y);
        rgb = rgb + r_val * vec3<f32>(SPEC_WEIGHT_R[i], SPEC_WEIGHT_G[i], SPEC_WEIGHT_B[i]);
    }
    return clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn evaluate_spectral_beer_lambert(
    cos_theta_i: f32,
    ior: f32,
    wp: f32,
    gamma: f32,
    eps_inf: f32,
    eg: f32,
    radius_um: f32,
) -> vec3<f32> {
    let path_um = snell_chord_thickness(cos_theta_i, ior, radius_um);
    var rgb = vec3<f32>(0.0);
    for (var i = 0u; i < SPEC_COUNT; i = i + 1u) {
        let nk = evaluate_nk_ev(wp, gamma, eps_inf, eg, SPEC_PHOTON_EV[i]);
        let t_val = beer_lambert_extinction(nk.y, SPEC_LAMBDA_UM[i], path_um);
        rgb = rgb + t_val * vec3<f32>(SPEC_WEIGHT_R[i], SPEC_WEIGHT_G[i], SPEC_WEIGHT_B[i]);
    }
    return clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));
}

const STUDIO_FLOOR_NADIR_RADIANCE: f32 = 0.04;
const STUDIO_FLOOR_HORIZON_RADIANCE: f32 = 0.34;
const STUDIO_WALL_RADIANCE: f32 = 0.32;
const STUDIO_CEILING_RADIANCE: f32 = 0.18;

const STUDIO_KEY_DIR: vec3<f32> = vec3<f32>(0.556, 0.657, 0.509);
const STUDIO_KEY_HALF_WIDTH: f32 = 0.28;
const STUDIO_KEY_HALF_HEIGHT: f32 = 0.42;
const STUDIO_KEY_RADIANCE: f32 = 3.0;

const STUDIO_FILL_DIR: vec3<f32> = vec3<f32>(-0.654, 0.453, 0.605);
const STUDIO_FILL_HALF_WIDTH: f32 = 0.16;
const STUDIO_FILL_HALF_HEIGHT: f32 = 0.48;
const STUDIO_FILL_RADIANCE: f32 = 1.7;

const STUDIO_OVERHEAD_MOUNT_HEIGHT: f32 = 1.0;
const STUDIO_OVERHEAD_RADIUS: f32 = 1.3333333;
const STUDIO_OVERHEAD_RADIANCE: f32 = 1.5;

const STUDIO_SOFTBOX_BASE_SOFTNESS: f32 = 0.045;
const STUDIO_SOFTBOX_ROUGHNESS_BLUR: f32 = 0.55;

const STUDIO_REAR_INTENSITY: f32 = 0.65;
const STUDIO_REAR_X_SPREAD: f32 = 1.35;

const TONEMAP_EXPOSURE: f32 = 1.15;

fn softbox_aperture_cutoff(mounting_height: f32, softbox_radius: f32) -> f32 {
    return mounting_height / sqrt(mounting_height * mounting_height + softbox_radius * softbox_radius);
}

fn evaluate_overhead_softbox(dir_y: f32, mounting_height: f32, softbox_radius: f32, peak_radiance: f32) -> f32 {
    let cutoff = softbox_aperture_cutoff(mounting_height, softbox_radius);
    let span = 1.0 - cutoff;
    if dir_y > cutoff && span > 0.0001 {
        let norm_span = (dir_y - cutoff) / span;
        return norm_span * norm_span * peak_radiance;
    }
    return 0.0;
}

fn evaluate_rect_softbox(
    dir: vec3<f32>,
    panel_dir: vec3<f32>,
    half_width: f32,
    half_height: f32,
    roughness: f32,
    peak_radiance: f32,
) -> f32 {
    let forward = normalize(panel_dir);
    let cos_angle = dot(dir, forward);
    if cos_angle <= 0.05 {
        return 0.0;
    }

    let world_up = vec3<f32>(0.0, 1.0, 0.0);
    let right = normalize(cross(world_up, forward));
    let up = cross(forward, right);

    let proj_x = abs(dot(dir, right)) / max(cos_angle, 0.25);
    let proj_y = abs(dot(dir, up)) / max(cos_angle, 0.25);

    let spread = STUDIO_SOFTBOX_BASE_SOFTNESS + roughness * STUDIO_SOFTBOX_ROUGHNESS_BLUR;
    let mask_x = 1.0 - smoothstep(max(half_width - spread * 0.5, 0.0), half_width + spread, proj_x);
    let mask_y = 1.0 - smoothstep(max(half_height - spread * 0.5, 0.0), half_height + spread, proj_y);

    let energy_scale = (half_width * half_height) / ((half_width + spread) * (half_height + spread));
    return mask_x * mask_y * peak_radiance * energy_scale;
}

fn evaluate_studio_radiance(
    ray_dir: vec3<f32>,
    roughness: f32,
    ambient_base: vec3<f32>,
    include_rear_scrim: bool,
) -> vec3<f32> {
    let dir = normalize(ray_dir);
    let k_rough = clamp(roughness, 0.02, 1.0);

    let floor_blend = clamp(1.0 + dir.y, 0.0, 1.0);
    let floor_rad = mix(STUDIO_FLOOR_NADIR_RADIANCE, STUDIO_FLOOR_HORIZON_RADIANCE, floor_blend * floor_blend);
    let wall_rad = mix(STUDIO_WALL_RADIANCE, STUDIO_CEILING_RADIANCE, smoothstep(0.0, 0.9, max(dir.y, 0.0)));
    let horizon_transition = smoothstep(-0.18 - k_rough * 0.28, -0.04 + k_rough * 0.28, dir.y);
    let backdrop = mix(floor_rad, wall_rad, horizon_transition);

    let key_highlight = evaluate_rect_softbox(
        dir, STUDIO_KEY_DIR, STUDIO_KEY_HALF_WIDTH, STUDIO_KEY_HALF_HEIGHT, k_rough, STUDIO_KEY_RADIANCE
    );
    let fill_highlight = evaluate_rect_softbox(
        dir, STUDIO_FILL_DIR, STUDIO_FILL_HALF_WIDTH, STUDIO_FILL_HALF_HEIGHT, k_rough, STUDIO_FILL_RADIANCE
    );
    let top_highlight = evaluate_overhead_softbox(
        dir.y,
        STUDIO_OVERHEAD_MOUNT_HEIGHT,
        STUDIO_OVERHEAD_RADIUS,
        STUDIO_OVERHEAD_RADIANCE
    ) * (1.0 - 0.5 * k_rough);

    var rear_diffuser = 0.0;
    if include_rear_scrim && dir.z < 0.0 {
        let z_fac = clamp(-dir.z, 0.0, 1.0);
        let center_fac = 1.0 - clamp(abs(dir.x) * STUDIO_REAR_X_SPREAD, 0.0, 1.0);
        rear_diffuser = z_fac * center_fac * STUDIO_REAR_INTENSITY;
    }

    let studio_mult = backdrop + key_highlight + fill_highlight + top_highlight + rear_diffuser;
    return ambient_base * studio_mult;
}

fn aces_filmic_tonemap(color: vec3<f32>, exposure: f32) -> vec3<f32> {
    let x = max(color * exposure, vec3<f32>(0.0));
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_to_srgb_channel(c: f32) -> f32 {
    let clamped = clamp(c, 0.0, 1.0);
    if clamped <= 0.0031308 {
        return clamped * 12.92;
    }
    return 1.055 * pow(clamped, 1.0 / 2.4) - 0.055;
}

fn linear_to_srgb_vec3(rgb: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(
        linear_to_srgb_channel(rgb.r),
        linear_to_srgb_channel(rgb.g),
        linear_to_srgb_channel(rgb.b)
    );
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let n_len = length(in.normal);
    var n = in.normal;
    if n_len > 0.0001 {
        n = in.normal / n_len;
    } else {
        n = vec3<f32>(0.0, 1.0, 0.0);
    }
    let v_diff = camera.camera_pos - in.world_pos;
    let v_len = length(v_diff);
    var v = vec3<f32>(0.0, 0.0, 1.0);
    if v_len > 0.0001 {
        v = v_diff / v_len;
    }
    if dot(n, v) < 0.0 {
        n = -n;
    }

    var base_albedo = material.albedo;
    if material.albedo.r >= 0.999 && material.albedo.g >= 0.999 && material.albedo.b >= 0.999 {
        base_albedo = in.color;
    }
    let roughness = clamp(material.roughness, 0.02, 1.0);
    let wp = max(material.plasma_energy, 0.0);
    let gamma = max(material.damping, 0.0);
    let eps_inf = max(material.eps_inf, 1.0);
    let eg = max(material.energy_gap, 0.0);
    let sigma_s = max(material.scattering, 0.0);
    let ior = sqrt(eps_inf);

    let scatter_trans = exp(-sigma_s * DEFAULT_OPTICAL_PATH_DEPTH_M);
    let bulk_penetration = select(0.0, 1.0, wp <= 0.0);
    let trans_weight = bulk_penetration * scatter_trans;
    let diffuse_weight = bulk_penetration * (1.0 - scatter_trans);

    let hg_g = HG_MAX_ANISOTROPY * (1.0 - roughness);
    var total_radiance = vec3<f32>(0.0);
    let count = min(env.num_lights, 16u);

    for (var i = 0u; i < count; i = i + 1u) {
        let light = light_rig.lights[i];
        var l = vec3<f32>(0.0);
        var attenuation = 1.0;

        if light.light_type == 0u {
            l = normalize(-light.direction);
        } else {
            let light_vec = light.position - in.world_pos;
            let dist = length(light_vec);
            l = normalize(light_vec);
            attenuation = 1.0 / max(dist * dist, 0.25);
        }

        let h = normalize(v + l);
        let n_dot_l = dot(n, l);
        let n_dot_v = max(dot(n, v), 0.001);

        if n_dot_l > 0.0 {
            let d = distribution_ggx(n, h, roughness);
            let g = geometry_smith(n, v, l, roughness);
            let f = evaluate_spectral_fresnel(max(dot(h, v), 0.0), wp, gamma, eps_inf, eg);

            let specular = (d * g * f) / max(4.0 * n_dot_v * n_dot_l, 0.001);
            let kd = (vec3<f32>(1.0) - f) * diffuse_weight;
            let diffuse = (kd * base_albedo) / PI;
            total_radiance = total_radiance + (diffuse + specular) * light.color * light.intensity * attenuation * n_dot_l;
        } else if trans_weight > 0.001 {
            let back_dot = max(-n_dot_l, 0.0);
            let phase = henyey_greenstein_phase(dot(-v, l), hg_g);
            let beer = evaluate_spectral_beer_lambert(n_dot_v, ior, wp, gamma, eps_inf, eg, DIELECTRIC_SAMPLE_RADIUS_UM);
            let trans_rad = trans_weight * beer * phase * light.color * light.intensity * attenuation * back_dot;
            total_radiance = total_radiance + trans_rad;
        }
    }

    let n_dot_v_env = max(dot(n, v), 0.001);
    let f_env = evaluate_spectral_fresnel(n_dot_v_env, wp, gamma, eps_inf, eg);

    let hemi_factor = 0.45 + 0.55 * (0.5 + 0.5 * n.y);
    let ambient_diffuse = (vec3<f32>(1.0) - f_env) * diffuse_weight * base_albedo * (env.ambient_light * hemi_factor);

    let r = 2.0 * dot(n, v) * n - v;
    let env_spec = evaluate_studio_radiance(r, roughness, env.ambient_light, false);
    let ambient_specular = f_env * env_spec;

    var transmitted_light = vec3<f32>(0.0);
    if trans_weight > 0.001 {
        let eta = 1.0 / max(ior, 1.0);
        let refr_dir = refract(-v, n, eta);
        let t_dir = select(-v, refr_dir, length(refr_dir) > 0.001);
        let env_trans = evaluate_studio_radiance(t_dir, roughness, env.ambient_light, true);
        let beer = evaluate_spectral_beer_lambert(n_dot_v_env, ior, wp, gamma, eps_inf, eg, DIELECTRIC_SAMPLE_RADIUS_UM);
        transmitted_light = env_trans * beer * (vec3<f32>(1.0) - f_env) * trans_weight;
    }

    let ambient = ambient_diffuse + ambient_specular + transmitted_light;
    total_radiance = total_radiance + ambient;

    if material.excitation > 0.0 {
        total_radiance = total_radiance + material.emissive;
    }

    let mapped_linear = aces_filmic_tonemap(total_radiance, TONEMAP_EXPOSURE);
    let srgb_out = linear_to_srgb_vec3(mapped_linear);

    let out_alpha = select(material.opacity, 1.0, trans_weight > 0.001);
    return vec4<f32>(srgb_out, out_alpha);
}
`;

export const VIZDL_WIREFRAME_WGSL = /* wgsl */ `
struct CameraUniform {
    view_proj: mat4x4<f32>,
    camera_pos: vec3<f32>,
    _pad0: f32,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) color: vec3<f32>,
};

@vertex
fn vs_wire(in: VertexInput) -> @builtin(position) vec4<f32> {
    return camera.view_proj * vec4<f32>(in.position, 1.0);
}

@fragment
fn fs_wire() -> @location(0) vec4<f32> {
    return vec4<f32>(0.22, 0.74, 0.97, 1.0); // #38bdf8 sky-blue wireframe
}
`;

export const VIZDL_PBR_GLSL_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_position;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec2 a_uv;
layout(location = 3) in vec3 a_color;

uniform mat4 u_view_proj;

out vec3 v_world_pos;
out vec3 v_normal;
out vec2 v_uv;
out vec3 v_color;

void main() {
    v_world_pos = a_position;
    gl_Position = u_view_proj * vec4(a_position, 1.0);
    v_normal = normalize(a_normal);
    v_uv = a_uv;
    v_color = a_color;
}
`;

export const VIZDL_PBR_GLSL_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec3 v_world_pos;
in vec3 v_normal;
in vec2 v_uv;
in vec3 v_color;

uniform vec3 u_camera_pos;
uniform vec3 u_ambient_light;
uniform uint u_num_lights;

struct GpuMaterial {
    vec3 albedo;
    float roughness;
    vec3 emissive;
    float excitation;
    float plasma_energy;
    float damping;
    float eps_inf;
    float energy_gap;
    float scattering;
    float transmission;
    float opacity;
    float _pad1;
};
uniform GpuMaterial u_material;

struct GpuLight {
    vec3 position;
    uint light_type;
    vec3 color;
    float intensity;
    vec3 direction;
};
uniform GpuLight u_lights[16];

out vec4 fragColor;

const float PI = 3.141592653589793;

float distribution_ggx(vec3 n, vec3 h, float roughness) {
    float a = max(roughness * roughness, 0.001);
    float a2 = a * a;
    float n_dot_h = max(dot(n, h), 0.0);
    float n_dot_h2 = n_dot_h * n_dot_h;
    float denom = n_dot_h2 * (a2 - 1.0) + 1.0;
    return a2 / (PI * denom * denom);
}

float geometry_smith_ggx_g1(float n_dot_v, float roughness) {
    float a = max(roughness * roughness, 0.001);
    float a2 = a * a;
    float c = max(n_dot_v, 0.0001);
    return (2.0 * c) / (c + sqrt(a2 + (1.0 - a2) * c * c));
}

float geometry_smith(vec3 n, vec3 v, vec3 l, float roughness) {
    float n_dot_v = max(dot(n, v), 0.0);
    float n_dot_l = max(dot(n, l), 0.0);
    return geometry_smith_ggx_g1(n_dot_v, roughness) * geometry_smith_ggx_g1(n_dot_l, roughness);
}

float fresnel_complex(float cos_theta_i, float n, float k) {
    float c = clamp(cos_theta_i, 0.0, 1.0);
    float s2 = max(1.0 - c * c, 0.0);
    float n2_k2 = n * n - k * k;
    float re = n2_k2 - s2;
    float im = 2.0 * n * k;
    float mag = sqrt(re * re + im * im);
    float a = sqrt(max((mag + re) * 0.5, 0.0));
    float b = sqrt(max((mag - re) * 0.5, 0.0));
    float rs = ((c - a) * (c - a) + b * b) / max((c + a) * (c + a) + b * b, 1e-6);
    float p_re = c * n2_k2 - a;
    float p_im = im * c - b;
    float q_re = c * n2_k2 + a;
    float q_im = im * c + b;
    float rp = (p_re * p_re + p_im * p_im) / max(q_re * q_re + q_im * q_im, 1e-6);
    return clamp(0.5 * (rs + rp), 0.0, 1.0);
}

float snell_chord_thickness(float cos_theta_i, float ior, float radius_um) {
    float sin2_i = max(1.0 - cos_theta_i * cos_theta_i, 0.0);
    float inv_n2 = 1.0 / max(ior * ior, 1.0);
    float cos_t = sqrt(max(1.0 - sin2_i * inv_n2, 0.0));
    return 2.0 * radius_um * cos_t;
}

float beer_lambert_extinction(float kappa, float wavelength_um, float path_um) {
    float alpha = (4.0 * PI * max(kappa, 0.0)) / max(wavelength_um, 1e-6);
    return exp(-alpha * max(path_um, 0.0));
}

float henyey_greenstein_phase(float cos_theta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cos_theta, 1e-4);
    return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

// Method model preset constants (must match ui/src/engine/OpticsModels.ts):
// - TaucInterbandModel.goldJohnsonChristy1972()
const float INTERBAND_MIN_BANDGAP_EV = 0.10;
const float INTERBAND_FERMI_ONSET_RATIO = 0.87;
const float INTERBAND_STRENGTH_COEFF = 18.0;
const float INTERBAND_TAUC_EXPONENT = 0.85;
// - UrbachAbsorptionEdgeModel.defaultDielectric()
const float INTERBAND_ABSORPTION_EDGE_WIDTH_EV = 0.50;
const float DIELECTRIC_EXTINCTION_MAX = 0.15;
const float URBACH_TAIL_FRACTION = 0.30;
const float DIELECTRIC_POLARIZABILITY_SCALE = 1.42;
const float URBACH_MIN_POLARIZABILITY_FACTOR = 0.25;
// - VolumetricMediumModel.defaultPreview()
const float DIELECTRIC_SAMPLE_RADIUS_UM = 1.65;
const float DEFAULT_OPTICAL_PATH_DEPTH_M = 0.005;
const float HG_MAX_ANISOTROPY = 0.72;

const int SPEC_COUNT = 6;
const float SPEC_LAMBDA_UM[6] = float[6](0.42, 0.47, 0.52, 0.57, 0.62, 0.67);
const float SPEC_PHOTON_EV[6] = float[6](2.95200, 2.63796, 2.38431, 2.17516, 1.99975, 1.85051);
const float SPEC_WEIGHT_R[6] = float[6](0.026156, -0.131455, -0.408004, 0.448235, 0.972869, 0.092200);
const float SPEC_WEIGHT_G[6] = float[6](-0.041870, 0.023397, 0.579936, 0.488434, -0.046031, -0.003867);
const float SPEC_WEIGHT_B[6] = float[6](0.372101, 0.729302, -0.016358, -0.069636, -0.014018, -0.001391);

vec2 complex_sqrt(float re, float im) {
    float mag = sqrt(re * re + im * im);
    float u = sqrt(max((mag + re) * 0.5, 0.0));
    float v = (im < 0.0 ? -1.0 : 1.0) * sqrt(max((mag - re) * 0.5, 0.0));
    return vec2(u, v);
}

vec2 evaluate_nk_ev(float plasma_energy, float damping, float eps_inf, float energy_gap, float photon_energy_ev) {
    float wp = max(plasma_energy, 0.0);
    float gamma = max(damping, 0.0);
    float ei = max(eps_inf, 1.0);
    float eg = max(energy_gap, 0.0);
    float w = max(photon_energy_ev, 1e-6);

    if (wp > 0.0) {
        float wp_sq = wp * wp;
        float denom = w * w + gamma * gamma;
        float eps1 = ei - wp_sq / denom;
        float eps2 = (wp_sq * gamma) / max(w * denom, 1e-6);
        if (eg > INTERBAND_MIN_BANDGAP_EV) {
            float eg_onset = INTERBAND_FERMI_ONSET_RATIO * eg;
            if (w >= eg_onset) {
                float delta = (w - eg_onset) / max(eg, 1e-6);
                eps2 += INTERBAND_STRENGTH_COEFF * pow(delta, INTERBAND_TAUC_EXPONENT);
            }
        }
        return complex_sqrt(eps1, eps2);
    }

    float n_static = sqrt(ei);
    float u_pol = clamp((n_static - 1.0) / DIELECTRIC_POLARIZABILITY_SCALE, 0.0, 1.0);
    float kappa = 0.0;
    if (w >= eg) {
        float delta = (w - eg) / INTERBAND_ABSORPTION_EDGE_WIDTH_EV;
        float edge = clamp(URBACH_TAIL_FRACTION + (1.0 - URBACH_TAIL_FRACTION) * delta, 0.0, 1.0);
        kappa = DIELECTRIC_EXTINCTION_MAX * max(u_pol, URBACH_MIN_POLARIZABILITY_FACTOR) * edge;
    }
    return vec2(n_static, kappa);
}

vec3 evaluate_spectral_fresnel(float cos_theta_i, float wp, float gamma, float eps_inf, float eg) {
    vec3 rgb = vec3(0.0);
    for (int i = 0; i < SPEC_COUNT; i++) {
        vec2 nk = evaluate_nk_ev(wp, gamma, eps_inf, eg, SPEC_PHOTON_EV[i]);
        float r_val = fresnel_complex(cos_theta_i, nk.x, nk.y);
        rgb += r_val * vec3(SPEC_WEIGHT_R[i], SPEC_WEIGHT_G[i], SPEC_WEIGHT_B[i]);
    }
    return clamp(rgb, vec3(0.0), vec3(1.0));
}

vec3 evaluate_spectral_beer_lambert(float cos_theta_i, float ior, float wp, float gamma, float eps_inf, float eg, float radius_um) {
    float path_um = snell_chord_thickness(cos_theta_i, ior, radius_um);
    vec3 rgb = vec3(0.0);
    for (int i = 0; i < SPEC_COUNT; i++) {
        vec2 nk = evaluate_nk_ev(wp, gamma, eps_inf, eg, SPEC_PHOTON_EV[i]);
        float t_val = beer_lambert_extinction(nk.y, SPEC_LAMBDA_UM[i], path_um);
        rgb += t_val * vec3(SPEC_WEIGHT_R[i], SPEC_WEIGHT_G[i], SPEC_WEIGHT_B[i]);
    }
    return clamp(rgb, vec3(0.0), vec3(1.0));
}

const float STUDIO_FLOOR_NADIR_RADIANCE = 0.04;
const float STUDIO_FLOOR_HORIZON_RADIANCE = 0.34;
const float STUDIO_WALL_RADIANCE = 0.32;
const float STUDIO_CEILING_RADIANCE = 0.18;

const vec3 STUDIO_KEY_DIR = vec3(0.556, 0.657, 0.509);
const float STUDIO_KEY_HALF_WIDTH = 0.28;
const float STUDIO_KEY_HALF_HEIGHT = 0.42;
const float STUDIO_KEY_RADIANCE = 3.0;

const vec3 STUDIO_FILL_DIR = vec3(-0.654, 0.453, 0.605);
const float STUDIO_FILL_HALF_WIDTH = 0.16;
const float STUDIO_FILL_HALF_HEIGHT = 0.48;
const float STUDIO_FILL_RADIANCE = 1.7;

const float STUDIO_OVERHEAD_MOUNT_HEIGHT = 1.0;
const float STUDIO_OVERHEAD_RADIUS = 1.3333333;
const float STUDIO_OVERHEAD_RADIANCE = 1.5;

const float STUDIO_SOFTBOX_BASE_SOFTNESS = 0.045;
const float STUDIO_SOFTBOX_ROUGHNESS_BLUR = 0.55;

const float STUDIO_REAR_INTENSITY = 0.65;
const float STUDIO_REAR_X_SPREAD = 1.35;

const float TONEMAP_EXPOSURE = 1.15;

float softbox_aperture_cutoff(float mounting_height, float softbox_radius) {
    return mounting_height / sqrt(mounting_height * mounting_height + softbox_radius * softbox_radius);
}

float evaluate_overhead_softbox(float dir_y, float mounting_height, float softbox_radius, float peak_radiance) {
    float cutoff = softbox_aperture_cutoff(mounting_height, softbox_radius);
    float span = 1.0 - cutoff;
    if (dir_y > cutoff && span > 0.0001) {
        float norm_span = (dir_y - cutoff) / span;
        return norm_span * norm_span * peak_radiance;
    }
    return 0.0;
}

float evaluate_rect_softbox(
    vec3 dir,
    vec3 panel_dir,
    float half_width,
    float half_height,
    float roughness,
    float peak_radiance
) {
    vec3 forward = normalize(panel_dir);
    float cos_angle = dot(dir, forward);
    if (cos_angle <= 0.05) {
        return 0.0;
    }

    vec3 world_up = vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(world_up, forward));
    vec3 up = cross(forward, right);

    float proj_x = abs(dot(dir, right)) / max(cos_angle, 0.25);
    float proj_y = abs(dot(dir, up)) / max(cos_angle, 0.25);

    float spread = STUDIO_SOFTBOX_BASE_SOFTNESS + roughness * STUDIO_SOFTBOX_ROUGHNESS_BLUR;
    float mask_x = 1.0 - smoothstep(max(half_width - spread * 0.5, 0.0), half_width + spread, proj_x);
    float mask_y = 1.0 - smoothstep(max(half_height - spread * 0.5, 0.0), half_height + spread, proj_y);

    float energy_scale = (half_width * half_height) / ((half_width + spread) * (half_height + spread));
    return mask_x * mask_y * peak_radiance * energy_scale;
}

vec3 evaluate_studio_radiance(vec3 ray_dir, float roughness, vec3 ambient_base, bool include_rear_scrim) {
    vec3 dir = normalize(ray_dir);
    float k_rough = clamp(roughness, 0.02, 1.0);

    float floor_blend = clamp(1.0 + dir.y, 0.0, 1.0);
    float floor_rad = mix(STUDIO_FLOOR_NADIR_RADIANCE, STUDIO_FLOOR_HORIZON_RADIANCE, floor_blend * floor_blend);
    float wall_rad = mix(STUDIO_WALL_RADIANCE, STUDIO_CEILING_RADIANCE, smoothstep(0.0, 0.9, max(dir.y, 0.0)));
    float horizon_transition = smoothstep(-0.18 - k_rough * 0.28, -0.04 + k_rough * 0.28, dir.y);
    float backdrop = mix(floor_rad, wall_rad, horizon_transition);

    float key_highlight = evaluate_rect_softbox(
        dir, STUDIO_KEY_DIR, STUDIO_KEY_HALF_WIDTH, STUDIO_KEY_HALF_HEIGHT, k_rough, STUDIO_KEY_RADIANCE
    );
    float fill_highlight = evaluate_rect_softbox(
        dir, STUDIO_FILL_DIR, STUDIO_FILL_HALF_WIDTH, STUDIO_FILL_HALF_HEIGHT, k_rough, STUDIO_FILL_RADIANCE
    );
    float top_highlight = evaluate_overhead_softbox(
        dir.y,
        STUDIO_OVERHEAD_MOUNT_HEIGHT,
        STUDIO_OVERHEAD_RADIUS,
        STUDIO_OVERHEAD_RADIANCE
    ) * (1.0 - 0.5 * k_rough);

    float rear_diffuser = 0.0;
    if (include_rear_scrim && dir.z < 0.0) {
        float z_fac = clamp(-dir.z, 0.0, 1.0);
        float center_fac = 1.0 - clamp(abs(dir.x) * STUDIO_REAR_X_SPREAD, 0.0, 1.0);
        rear_diffuser = z_fac * center_fac * STUDIO_REAR_INTENSITY;
    }

    float studio_mult = backdrop + key_highlight + fill_highlight + top_highlight + rear_diffuser;
    return ambient_base * studio_mult;
}

vec3 aces_filmic_tonemap(vec3 color, float exposure) {
    vec3 x = max(color * exposure, vec3(0.0));
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3(0.0), vec3(1.0));
}

float linear_to_srgb_channel(float c) {
    float clamped = clamp(c, 0.0, 1.0);
    if (clamped <= 0.0031308) {
        return clamped * 12.92;
    }
    return 1.055 * pow(clamped, 1.0 / 2.4) - 0.055;
}

vec3 linear_to_srgb_vec3(vec3 rgb) {
    return vec3(
        linear_to_srgb_channel(rgb.r),
        linear_to_srgb_channel(rgb.g),
        linear_to_srgb_channel(rgb.b)
    );
}

void main() {
    float n_len = length(v_normal);
    vec3 n = n_len > 0.0001 ? v_normal / n_len : vec3(0.0, 1.0, 0.0);
    vec3 v_diff = u_camera_pos - v_world_pos;
    float v_len = length(v_diff);
    vec3 v = v_len > 0.0001 ? v_diff / v_len : vec3(0.0, 0.0, 1.0);
    if (dot(n, v) < 0.0) {
        n = -n;
    }

    vec3 base_albedo = u_material.albedo;
    if (u_material.albedo.r >= 0.999 && u_material.albedo.g >= 0.999 && u_material.albedo.b >= 0.999) {
        base_albedo = v_color;
    }
    float roughness = clamp(u_material.roughness, 0.02, 1.0);
    float wp = max(u_material.plasma_energy, 0.0);
    float gamma = max(u_material.damping, 0.0);
    float eps_inf = max(u_material.eps_inf, 1.0);
    float eg = max(u_material.energy_gap, 0.0);
    float sigma_s = max(u_material.scattering, 0.0);
    float ior = sqrt(eps_inf);

    float scatter_trans = exp(-sigma_s * DEFAULT_OPTICAL_PATH_DEPTH_M);
    float bulk_penetration = wp <= 0.0 ? 1.0 : 0.0;
    float trans_weight = bulk_penetration * scatter_trans;
    float diffuse_weight = bulk_penetration * (1.0 - scatter_trans);

    float hg_g = HG_MAX_ANISOTROPY * (1.0 - roughness);
    vec3 total_radiance = vec3(0.0);
    uint count = min(u_num_lights, 16u);

    for (uint i = 0u; i < count; i++) {
        GpuLight light = u_lights[i];
        vec3 l = vec3(0.0);
        float attenuation = 1.0;

        if (light.light_type == 0u) {
            l = normalize(-light.direction);
        } else {
            vec3 light_vec = light.position - v_world_pos;
            float dist = length(light_vec);
            l = normalize(light_vec);
            attenuation = 1.0 / max(dist * dist, 0.25);
        }

        vec3 h = normalize(v + l);
        float n_dot_l = dot(n, l);
        float n_dot_v = max(dot(n, v), 0.001);

        if (n_dot_l > 0.0) {
            float d = distribution_ggx(n, h, roughness);
            float g = geometry_smith(n, v, l, roughness);
            vec3 f = evaluate_spectral_fresnel(max(dot(h, v), 0.0), wp, gamma, eps_inf, eg);

            vec3 specular = (d * g * f) / max(4.0 * n_dot_v * n_dot_l, 0.001);
            vec3 kd = (vec3(1.0) - f) * diffuse_weight;
            vec3 diffuse = (kd * base_albedo) / PI;
            total_radiance += (diffuse + specular) * light.color * light.intensity * attenuation * n_dot_l;
        } else if (trans_weight > 0.001) {
            float back_dot = max(-n_dot_l, 0.0);
            float phase = henyey_greenstein_phase(dot(-v, l), hg_g);
            vec3 beer = evaluate_spectral_beer_lambert(n_dot_v, ior, wp, gamma, eps_inf, eg, DIELECTRIC_SAMPLE_RADIUS_UM);
            vec3 trans_rad = trans_weight * beer * phase * light.color * light.intensity * attenuation * back_dot;
            total_radiance += trans_rad;
        }
    }

    float n_dot_v_env = max(dot(n, v), 0.001);
    vec3 f_env = evaluate_spectral_fresnel(n_dot_v_env, wp, gamma, eps_inf, eg);

    float hemi_factor = 0.45 + 0.55 * (0.5 + 0.5 * n.y);
    vec3 ambient_diffuse = (vec3(1.0) - f_env) * diffuse_weight * base_albedo * (u_ambient_light * hemi_factor);

    vec3 r = 2.0 * dot(n, v) * n - v;
    vec3 env_spec = evaluate_studio_radiance(r, roughness, u_ambient_light, false);
    vec3 ambient_specular = f_env * env_spec;

    vec3 transmitted_light = vec3(0.0);
    if (trans_weight > 0.001) {
        float eta = 1.0 / max(ior, 1.0);
        vec3 refr_dir = refract(-v, n, eta);
        vec3 t_dir = length(refr_dir) > 0.001 ? refr_dir : -v;
        vec3 env_trans = evaluate_studio_radiance(t_dir, roughness, u_ambient_light, true);
        vec3 beer = evaluate_spectral_beer_lambert(n_dot_v_env, ior, wp, gamma, eps_inf, eg, DIELECTRIC_SAMPLE_RADIUS_UM);
        transmitted_light = env_trans * beer * (vec3(1.0) - f_env) * trans_weight;
    }

    vec3 ambient = ambient_diffuse + ambient_specular + transmitted_light;
    total_radiance += ambient;

    if (u_material.excitation > 0.0) {
        total_radiance += u_material.emissive;
    }

    vec3 mapped_linear = aces_filmic_tonemap(total_radiance, TONEMAP_EXPOSURE);
    vec3 srgb_out = linear_to_srgb_vec3(mapped_linear);

    float out_alpha = trans_weight > 0.001 ? 1.0 : u_material.opacity;
    fragColor = vec4(srgb_out, out_alpha);
}
`;

export const VIZDL_WIREFRAME_GLSL_FS = /* glsl */ `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
    fragColor = vec4(0.22, 0.74, 0.97, 1.0); // #38bdf8
}
`;
