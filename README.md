# vizdl-engine

This is the engine for [VizDL](https://github.com/avinashsuresh1/vizdl-spec), a way to describe 3D scenes in plain TOML files.

Instead of storing large lists of triangles and texture images, you describe *how* a shape curves and *what* a material is made of. The engine turns those descriptions into 3D meshes and renders them with WebGPU (or WebGL2 in the browser UI).

## The Idea, Step by Step

A scene is built in layers, where each file builds on the one before it:

1. **Profile** (`examples/profiles/`) — A flat curve described by how sharply it bends as you move along it. A curvature of `0.0` is a straight line; a constant number bends into a circle.
2. **Mesh** (`examples/meshes/`) — Turns a profile into a 3D shape in one of two ways:
   - *Sweep*: push a cross-section along a path (like making a pipe or a cone).
   - *Revolve*: spin a curve around a line (like making a sphere or a ring).
3. **Material** (`examples/materials/`) — Describes how light interacts with a substance using 7 numbers instead of RGB colors or textures. For example, `examples/materials/gold.toml`:

```toml
name = "Gold"
description = "Noble metal with Drude plasma reflection and 5d->6s interband absorption"
plasma_energy = 9.0
electron_damping = 0.07
refractive_index = 3.13
energy_gap = 2.4
roughness = 0.08
scattering = 0.0
```

   The engine uses these numbers to work out color, shine, and transparency. There are no separate "metal" or "glass" switches. Light sources work the same way: a material with `excitation > 0` glows and lights up nearby objects.
4. **Object** (`examples/objects/`) — Groups meshes together, sets each part's position, rotation, and scale, and assigns materials. For example, `examples/objects/celestial_sun.toml`:

```toml
name = "celestial_sun"
description = "A radiant stellar body of radius 2.0"

[[components]]
name = "core"
mesh = "sphere"
material = "radiant_sun"
position = [0.0, 0.0, 0.0]
scale = 2.0
```

5. **Animation and Scene** (`examples/animations/`, `examples/scenes/`) — Places objects in a world, sets a camera, and optionally moves, rotates, morphs, or pulses them over time. Rotations are handled with 3D rotors rather than Euler angles so they compose cleanly without gimbal lock.

## Two Copies of the Engine

The repo contains two matching implementations of the same math:

- **`src/` (Rust)** — Core library and offscreen renderer using `wgpu`. Used by `src-tauri/` for the desktop app.
- **`ui/src/` (TypeScript)** — Web editor and live 3D viewer. It runs directly in the browser and switches between WebGPU and WebGL2.

Both sides read the same TOML files and share matching shaders (`src/render/shaders/vizdl_pbr.wgsl` and `ui/src/engine/PhysicalShader.ts`).

## Where Approximations Are Used

Not everything in the optics model comes purely from textbook equations. Each method lives in its own class (`src/optics_models.rs` and `ui/src/engine/OpticsModels.ts`) so the parts are easy to inspect:

- `DrudeFreeElectronModel` models free-electron reflection directly from `plasma_energy` and `electron_damping` (with `eps_inf = refractive_index²`).
- `TaucInterbandModel` adds color-shaping absorption for metals using constants fitted to measured gold data (Johnson & Christy, 1972).
- `UrbachAbsorptionEdgeModel` approximates how dielectrics absorb light above `energy_gap` using a linear ramp.
- `VolumetricMediumModel` applies Beer-Lambert absorption and scattering across default preview thicknesses (`1.65 µm` radius, `0.005 m` depth).
- The shaders sample 6 wavelengths in the visible range for speed; the CPU code samples 36 wavelengths. Lighting and tone-mapping exposure are fixed scene/camera values inside the shaders.

## Known Differences From the Spec

A few details in `vizdl-spec` v1.1 are not matched yet:

- Arbitrary 3D revolve axes (`axis = [x, y, z]`) are not handled; only `"origin"` and `"centroid"` are supported.
- End caps use `{ start = bool, end = bool }` instead of `"both" | "none"`.
- `examples/objects/satellite.toml` defines parts inline with `[[meshes]]` rather than referencing separate files via `[[components]]`.

## Layout

```text
src/            Rust core library and WGSL shader
src-tauri/      Desktop app wrapper (Tauri)
tests/          Rust tests
ui/             Browser editor, 3D viewer, and JS tests
examples/       Sample TOML files for each layer
visual.toml     Default min/max ranges for material properties
```

The specification lives in its own repo ([vizdl-spec](https://github.com/avinashsuresh1/vizdl-spec)) and is ignored by `.gitignore`.

## Running

```bash
cargo test            # run Rust tests
cd ui && npm test     # run UI and engine tests
cd ui && npm run build
npm run dev           # launch desktop app
```

<em>Made with Google Antigravity</em>

## Building as standalone executable

```bash
cargo tauri build
```
You will find the executable in src-tauri/target/release
