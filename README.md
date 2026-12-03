# Animax 3D Studio

3D asset creation, mesh editing, topology inspection, and multi-engine export studio implemented as both a local Three.js web application and a native Windows .NET 8 WPF + OpenGL 3.3 Core desktop application.

## Features

- **Beginner Asset Creation (Offline)**: 1-click parametric prefabs (`Humanoid Blockout`, `Modular Sword`, `Stylized Tree`, `Stylized Rock`), interactive 2D-to-3D Lathe profile builder (`Potion`, `Vase`, `Goblet`, `Pillar`, `Pawn`), local CPU-based `Image-to-3D Relief` (PNG/JPG heightmap with texture), and `SVG / Silhouette Extrude`.
- **Cloud / Remote AI 3D Proxy (Optional)**: Built-in proxy endpoints in `server.js` supporting Gemini concept generation (`gemini-nano-banana-2.1` via Interactions API), Meshy API v2, Tripo3D API v2, or a self-hosted remote CUDA GPU worker (`scripts/ai3d_worker.py`).
- **Modeling & Mesh Editing**: Primitives (`Cube`, `UV Sphere`, `Cylinder`, `Cone`, `Icosahedron`, `Torus`, `Plane`, `Point Light`), transform gizmos (`G`/`R`/`S`), Edit Mode (`Tab`) with proportional soft-selection radius, 1-to-4 midpoint subdivision, Laplacian smoothing, X-axis mirror, normal flip, pivot centering, `1.70m` scale normalization, procedural deformers (`Twist`, `Taper`, `Noise`, `Spherify`), and LOD decimation with restore.
- **Viewport & Materials**: PBR metallic-roughness with normal mapping, 2048x2048 PCF directional shadows (native desktop), PBR presets (`Matte Plastic`, `Brushed Metal`, `Gloss Ceramic`, `Emissive Neon`), MatCap presets, Wireframe, Clay, Sculpt, World Normal, UV Checker, Toon, Quad-View, theme customizer, and `ID`/`EN` localization.
- **Topology & Engine Pipeline**: Surface area (`m^2`), signed volume (`cm^3`), manifold edge checks (open/non-manifold edge counts and watertight check), target checks for Unity, Unreal Engine 5, Godot 4, Blender, Three.js, and 3D printing (`.stl`), multi-engine code snippets, and PNG / 4-in-1 model sheet capture.
- **Formats**: Import `.glb`, `.gltf`, `.obj` + `.mtl`, `.stl`, `.ply`, `.dae`, `.3mf` (plus `.fbx` in the web app); export `.glb`, `.obj`, `.stl`, `.ply` (plus `.gltf` and `.usdz` in the web app).

## Structure

- `index.html`, `src/`: Browser studio built on Three.js ES modules
- `server.js`: Local Node.js static server, asset scanner, and AI 3D proxy
- `AnimaxStudio.Native/`: Native Windows desktop app (C# .NET 8 WPF + OpenGL 3.3 Core)
- `scripts/ai3d_worker.py`: Optional FastAPI worker script for remote CUDA GPU hosts running `Hunyuan3D-2`
- `scripts/audit.mjs`: Static syntax, DOM/CSS, i18n, and codebase audit

## Usage

### Web Studio
```bash
npm install
npm start
```
Open `http://127.0.0.1:4173`. Server endpoints: `/api/health`, `/api/assets`, `/api/capabilities`, `/api/ai3d/providers`, `/api/ai3d/concept`, `/api/ai3d/generate`, `/api/ai3d/poll`.

Copy `.env.example` to `.env` if you want to configure optional AI provider keys (`GEMINI_API_KEY`, `MESHY_API_KEY`, `TRIPO_API_KEY`, `AI_3D_WORKER_URL`). Offline prefabs, 2D-to-3D relief/extrude, Lathe, and all mesh editing tools work without any API keys or CUDA GPU.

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
