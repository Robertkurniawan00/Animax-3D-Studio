# Animax 3D Studio

3D asset creation, mesh editing, topology diagnostics, and multi-engine export studio implemented as both a local Three.js web application and a native Windows .NET 8 WPF + OpenGL 3.3 Core desktop application.

## Features

- **Parametric Creators & Rigged Poses**: 1-click generators for rigged `Humanoid Blockout` (`A-Pose`, `T-Pose`, `Idle`, `Walk`), `Modular Sword`, `Stylized Tree`, `Stylized Rock`, and 2D Lathe / 360-degree revolve profiles (`Potion`, `Vase`, `Goblet`, `Pillar`, `Pawn`).
- **Modeling, Kitbashing & Painting**: Transform gizmos (`G`/`R`/`S`), Edit Mode (`Tab`) with proportional soft-selection radius, 1-to-4 midpoint subdivision, Laplacian smoothing, X-axis mirror, normal flip, pivot centering, `1.70m` scale normalization, `Auto Box UV Projection`, `Vertex Color Brush`, `Join / Merge` with color preservation, BSP Boolean CSG (`Union`, `Subtract`, `Intersect`), procedural deformers (`Twist`, `Taper`, `Noise`, `Spherify`), and LOD decimation with restore.
- **Cloud / Remote AI 3D Proxy (Optional)**: Built-in proxy endpoints in `server.js` and the native desktop AI dialog supporting Gemini concept sheet generation (`gemini-nano-banana-2.1` via Interactions API), Meshy API v2, Tripo3D API v2, or a self-hosted remote CUDA GPU worker (`scripts/ai3d_worker.py`).
- **Viewport & Materials**: 5-panel softbox studio PMREM rig, curved halo backdrop dome shader, dual rim lighting with soft contact shadow, infinite fade dual-scale grid shader with automatic light/dark HUD contrast, PBR metallic-roughness with normal mapping, 2048x2048 PCF directional shadows, PBR presets (`Matte Plastic`, `Brushed Metal`, `Gloss Ceramic`, `Emissive Neon`), MatCap presets, Wireframe, Clay, Sculpt, World Normal, UV Checker, Toon, Quad-View, floating axis gizmo, theme customizer, and `ID`/`EN` localization.
- **Workflow & UI/UX**: Matte graphite DCC workspace with collapsible inspector accordions, persistent layout state (`localStorage`), outliner live search filter, scrubbable `X/Y/Z` numeric labels (hold `Shift` for fine precision), `World`/`Local` transform space toggle, Command Palette (`Ctrl+K`), Isolate Selected (`/`), and action-specific Undo/Redo labels.
- **Topology & Engine Pipeline**: Surface area (`m^2`), signed volume (`cm^3`), manifold edge checks (open/non-manifold edge counts and watertight check), target checks for Unity, Unreal Engine 5, Godot 4, Blender, Three.js, and 3D printing (`.stl`), multi-engine code snippets, and PNG / 4-in-1 model sheet capture.
- **Formats**: Import `.glb`, `.gltf`, `.obj` + `.mtl`, `.stl`, `.ply`, `.dae`, `.3mf` (plus `.fbx` in the web app); export `.glb`, `.obj`, `.stl`, `.ply` (plus `.gltf` and `.usdz` in the web app).

## Structure

- `index.html`, `src/`: Browser studio built on Three.js ES modules (`creators.js`, `csg.js`, `meshTools.js`, `aiBridge.js`, `exporters.js`, `importers.js`, `codeBridge.js`, `engineAudit.js`)
- `server.js`: Local Node.js static server, asset scanner, and AI 3D proxy
- `AnimaxStudio.Native/`: Native Windows desktop app (C# .NET 8 WPF + OpenGL 3.3 Core + scene snapshot Undo/Redo)
- `tests/run-tests.mjs`: Automated geometry, CSG Boolean, Auto UV, vertex painting, and server API tests
- `scripts/ai3d_worker.py`: Optional FastAPI worker script for remote CUDA GPU hosts running `Hunyuan3D-2`
- `scripts/audit.mjs`: Static syntax, DOM/CSS, i18n, and codebase audit

## Usage

### Web Studio
```bash
npm install
npm start
```
Open `http://127.0.0.1:4173`. Server endpoints: `/api/health`, `/api/assets`, `/api/capabilities`, `/api/ai3d/providers`, `/api/ai3d/concept`, `/api/ai3d/generate`, `/api/ai3d/poll`.

Copy `.env.example` to `.env` if you want to configure optional cloud AI provider keys (`GEMINI_API_KEY`, `MESHY_API_KEY`, `TRIPO_API_KEY`, `AI_3D_WORKER_URL`). All parametric creators, Lathe, CSG Boolean, Auto Box UV, Vertex Painting, and mesh tools work offline without API keys or CUDA.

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
npm test
npm run audit
npm run native:test
```
