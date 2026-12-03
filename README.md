# Animax 3D Studio

3D modeling, mesh editing, topology inspection, and multi-engine export studio available as a local Three.js web app and a native Windows .NET 8 WPF + OpenGL 3.3 Core desktop application.

## Features

- **Modeling & Mesh Editing**: Primitives (`Cube`, `UV Sphere`, `Cylinder`, `Cone`, `Icosahedron`, `Torus`, `Plane`, `Point Light`), transform tools (`G`/`R`/`S`), Edit Mode (`Tab`) with proportional soft-selection radius, 1-to-4 midpoint subdivision, Laplacian smoothing, X-axis mirror, normal flip, pivot centering, `1.70m` scale normalization, procedural deformers (`Twist`, `Taper`, `Noise`, `Spherify`), and LOD decimation with restore.
- **Viewport & Materials**: PBR metallic-roughness with normal mapping, 2048x2048 PCF directional shadow mapping (native desktop), PBR presets (`Matte Plastic`, `Brushed Metal`, `Gloss Ceramic`, `Emissive Neon`), MatCap presets, Wireframe, Clay, Sculpt, World Normal, UV Checker, Toon, Quad-View, theme customizer, and `ID`/`EN` localization.
- **Topology & Engine Pipeline**: Surface area (`m^2`), signed volume (`cm^3`), manifold edge checks (open/non-manifold edge counts and watertight check), target checks for Unity, Unreal Engine 5, Godot 4, Blender, Three.js, and 3D printing (`.stl`), multi-engine code snippets, and PNG / 4-in-1 model sheet capture.
- **Formats**: Import `.glb`, `.gltf`, `.obj` + `.mtl`, `.stl`, `.ply`, `.dae`, `.3mf` (plus `.fbx` in the web app); export `.glb`, `.obj`, `.stl`, `.ply` (plus `.gltf` and `.usdz` in the web app).

## Structure

- `index.html`, `src/` — Browser studio built on Three.js ES modules
- `server.js` — Local Node.js static and metadata server
- `AnimaxStudio.Native/` — Native Windows desktop app (C# .NET 8 WPF + OpenGL 3.3 Core)
- `scripts/audit.mjs` — Static syntax, DOM/CSS, i18n, and codebase audit

## Usage

### Web Studio
```bash
npm install
npm start
```
Open `http://127.0.0.1:4173`. Server endpoints: `/api/health`, `/api/assets`, `/api/capabilities`.

### Native Windows App (.NET 8 SDK)
```bash
npm run native:publish
```
Run `AnimaxStudio.Native/publish/AnimaxStudio.exe`, or use the headless batch CLI:
```bash
AnimaxStudio.exe --process input.obj output.glb --smooth --decimate 0.5 --normalize 1.7
```

### Verification
```bash
npm run audit
npm run native:test
```
