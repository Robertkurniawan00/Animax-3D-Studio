# Animax 3D Studio

Aplikasi **3D Modeling, Mesh Editing, Topology Inspection & Multi-Engine Pipeline** (Web Three.js + Native Windows C# .NET 8 WPF & OpenGL 3.3 Core).

## Fitur Utama
- **Modeling & Editing:** Primitif (`Cube`, `UV Sphere`, `Cylinder`, `Cone`, `Icosahedron`, `Torus`, `Plane`, `Point Light`), Edit Mode (`Tab`) dengan *Proportional Soft-Selection*, **Subdivide (1→4)**, **Laplacian Smooth**, **Mirror X**, **Flip Normals**, **Center Pivot**, **Normalize Scale (1.70m)**, **Procedural Modifiers** (`Twist`, `Taper`, `Noise`, `Spherify`), dan **LOD Decimate / Restore**.
- **Material & Viewport:** PBR Metallic-Roughness + Normal Map, Shadow Map 2048×2048 PCF (Native), Preset Material PBR (*Matte, Metal, Ceramic, Neon*), MatCap, Wire, Clay, Sculpt, Normal, UV, Toon, Quad-View, serta *UI Theme Customizer* + dwibahasa `ID`/`EN`.
- **Analitika Geometri & Engine Pipeline:** Luas permukaan ($\text{m}^2$), volume ($\text{cm}^3$), status *Watertight* (*open/non-manifold edges*), audit kesiapan Unity/UE5/Godot/Blender/Three.js/3D Print, Code Bridge, ekspor `.glb/.obj/.stl/.ply`, serta CLI batch `--process` pada `AnimaxStudio.exe`.

## Cara Menjalankan
1. **Web Studio & API (`server.js`):**
   ```bash
   npm install
   npm start
   ```
   Buka `http://127.0.0.1:4173`. Endpoint tersedia: `/api/health`, `/api/assets`, `/api/capabilities`.
2. **Aplikasi Native Windows (.NET 8 SDK):**
   ```bash
   npm run native:publish
   ```
   Lalu jalankan `AnimaxStudio.Native/publish/AnimaxStudio.exe` atau mode CLI batch:
   ```bash
   AnimaxStudio.exe --process input.obj output.glb --smooth --decimate 0.5 --normalize 1.7
   ```
3. **Audit Kode & Test:** `npm run audit` dan `npm run native:test`.
