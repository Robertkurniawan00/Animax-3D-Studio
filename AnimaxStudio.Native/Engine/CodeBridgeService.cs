using System;
using System.Collections.Generic;
using System.Globalization;

namespace AnimaxStudio.Native.Engine;

public sealed record AuditItem(string Status, string Message);

public sealed record EngineProfileMeta(string Label, int MaxTris, string ScaleNote);

public static class CodeBridgeService
{
    public static readonly Dictionary<string, EngineProfileMeta> EngineProfiles = new()
    {
        ["unity"] = new("Unity (URP / HDRP)", 150_000, "1 unit = 1m (Right-Handed glTF -> Left-Handed Z-flipped)"),
        ["unreal"] = new("Unreal Engine 5 (Nanite)", 1_500_000, "1 unit = 1cm (FBX/GLB Auto-Scale 100x recommended)"),
        ["godot"] = new("Godot 4.x (Forward+)", 180_000, "Native glTF 2.0 (.glb) 1:1 Y-up meter pipeline"),
        ["blender"] = new("Blender 4.x (Cycles / Eevee)", 2_000_000, "Z-up meter coordinate conversion on glTF/OBJ import"),
        ["threejs"] = new("Three.js / WebGL 2.0", 120_000, "DRACO/Meshopt LOD recommended under 120k triangles"),
        ["print3d"] = new("3D Print (Cura / Bambu)", 3_000_000, "Manifold solid STL (scale 1000x to mm in slicer)"),
    };

    public static List<AuditItem> EvaluateCompatibility(SceneNode? node, string profileKey, string lang)
    {
        var list = new List<AuditItem>();
        bool en = lang == "en";
        var profile = EngineProfiles.GetValueOrDefault(profileKey, EngineProfiles["unity"]);

        if (node == null || node.IsPointLight)
        {
            list.Add(new("warn", en
                ? "Select a mesh object to inspect engine readiness."
                : "Pilih objek mesh untuk mengecek kesiapan game engine."));
            return list;
        }

        int tris = node.TotalTriangles;
        int verts = node.TotalVertices;
        var topo = GeometryOps.ComputeTopologyMetrics(node);

        if (tris <= profile.MaxTris)
        {
            list.Add(new("ok", en
                ? $"Triangle count {tris:N0} fits {profile.Label} budget (≤ {profile.MaxTris:N0})."
                : $"Jumlah triangle {tris:N0} aman untuk budget {profile.Label} (≤ {profile.MaxTris:N0})."));
        }
        else
        {
            list.Add(new("warn", en
                ? $"High poly ({tris:N0} tris > {profile.MaxTris:N0}). Use Native LOD Decimator before export."
                : $"Poligon tinggi ({tris:N0} tris > {profile.MaxTris:N0}). Gunakan LOD Decimator sebelum export."));
        }

        var (bMin, bMax) = node.ComputeWorldBounds();
        Vec3 dims = bMax - bMin;
        list.Add(new(dims.Y >= 0.1f && dims.Y <= 12f ? "ok" : "warn", en
            ? $"Real-world bounds: {dims.X:F2} × {dims.Y:F2} × {dims.Z:F2} m ({profile.ScaleNote})."
            : $"Ukuran dunia nyata: {dims.X:F2} × {dims.Y:F2} × {dims.Z:F2} m ({profile.ScaleNote})."));

        list.Add(new("ok", en
            ? $"Area {topo.AreaM2:F2} m² • Signed Vol {topo.VolumeCm3:N0} cm³"
            : $"Luas {topo.AreaM2:F2} m² • Volume {topo.VolumeCm3:N0} cm³"));

        if (!topo.TopologySkipped)
        {
            list.Add(new(topo.IsWatertight ? "ok" : "warn", en
                ? (topo.IsWatertight ? "Manifold Watertight ✓ (0 open / non-manifold edges)." : $"Topology: {topo.OpenEdges} open, {topo.NonManifoldEdges} non-manifold edges.")
                : (topo.IsWatertight ? "Topologi Watertight ✓ (0 edge terbuka/non-manifold)." : $"Topologi: {topo.OpenEdges} edge terbuka, {topo.NonManifoldEdges} non-manifold.")));
        }

        bool groundOk = MathF.Abs(bMin.Y) < 0.03f;
        list.Add(new(groundOk ? "ok" : "warn", en
            ? (groundOk ? "Pivot/floor grounded at Y ≈ 0.00m." : $"Lowest vertex at Y = {bMin.Y:F2}m (click Snap to Floor).")
            : (groundOk ? "Posisi kaki menapak lantai Y ≈ 0.00m." : $"Titik terbawah di Y = {bMin.Y:F2}m (klik Snap to Floor).")));

        bool hasUvs = node.Parts.Exists(p => p.Uvs.Length >= 2);
        list.Add(new(hasUvs ? "ok" : "error", en
            ? (hasUvs ? $"UV coordinates present ({verts:N0} vertices, {node.Parts.Count} material slot)." : "Missing UV coordinates (bake/unwrap recommended).")
            : (hasUvs ? $"Koordinat UV tersedia ({verts:N0} vertex, {node.Parts.Count} slot material)." : "Koordinat UV kosong (perlu UV unwrap).")));

        return list;
    }

    public static string GenerateCode(string engineKey, SceneNode? node, string activeFile)
    {
        string objName = node?.Name ?? PathSafe("Animax_Asset");
        string safeObj = EscapeLiteral(objName);
        string safeFile = EscapeLiteral(activeFile);
        Vec3 pos = node?.Position ?? Vec3.Zero;
        Vec3 rot = node?.RotationDeg ?? Vec3.Zero;
        Vec3 scl = node?.Scale ?? Vec3.One;
        var inv = CultureInfo.InvariantCulture;
        string pStr = string.Format(inv, "{0:F2}f, {1:F2}f, {2:F2}f", pos.X, pos.Y, pos.Z);
        string rStr = string.Format(inv, "{0:F1}f, {1:F1}f, {2:F1}f", rot.X, rot.Y, rot.Z);
        string sStr = string.Format(inv, "{0:F2}f, {1:F2}f, {2:F2}f", scl.X, scl.Y, scl.Z);

        return engineKey switch
        {
            "unity" => $@"// Unity C#: Instantiate {safeObj}
using UnityEngine;

public class Spawn{PathSafe(objName)} : MonoBehaviour {{
    public GameObject assetPrefab; // Import {safeFile}
    void Start() {{
        var go = Instantiate(assetPrefab, new Vector3({pStr}), Quaternion.Euler({rStr}));
        go.transform.localScale = new Vector3({sStr});
    }}
}}",
            "godot" => $@"# Godot 4 GDScript: Load {safeObj}
extends Node3D

func _ready() -> void:
    var scene = preload(""res://assets/{safeFile}"")
    var inst = scene.instantiate()
    inst.position = Vector3({pos.X.ToString("F2", inv)}, {pos.Y.ToString("F2", inv)}, {pos.Z.ToString("F2", inv)})
    inst.rotation_degrees = Vector3({rot.X.ToString("F1", inv)}, {rot.Y.ToString("F1", inv)}, {rot.Z.ToString("F1", inv)})
    inst.scale = Vector3({scl.X.ToString("F2", inv)}, {scl.Y.ToString("F2", inv)}, {scl.Z.ToString("F2", inv)})
    add_child(inst)",
            "unreal" => $@"// Unreal Engine 5 C++: Spawn {safeObj} (cm scale)
FVector Location({(pos.X * 100f).ToString("F1", inv)}f, {(pos.Z * 100f).ToString("F1", inv)}f, {(pos.Y * 100f).ToString("F1", inv)}f);
FRotator Rotation({rot.X.ToString("F1", inv)}f, {rot.Y.ToString("F1", inv)}f, {rot.Z.ToString("F1", inv)}f);
FVector Scale({scl.X.ToString("F2", inv)}f, {scl.Z.ToString("F2", inv)}f, {scl.Y.ToString("F2", inv)}f);
AActor* Spawned = GetWorld()->SpawnActor<AActor>(AssetClass, FTransform(Rotation, Location, Scale));",
            "blender" => $@"# Blender Python (bpy): Import {safeFile}
import bpy, math

bpy.ops.import_scene.gltf(filepath=r""{safeFile}"")
obj = bpy.context.active_object
obj.name = ""{safeObj}""
obj.location = ({pos.X.ToString("F2", inv)}, {pos.Z.ToString("F2", inv)}, {pos.Y.ToString("F2", inv)})
obj.rotation_euler = (math.radians({rot.X.ToString("F1", inv)}), math.radians({rot.Z.ToString("F1", inv)}), math.radians({rot.Y.ToString("F1", inv)}))
obj.scale = ({scl.X.ToString("F2", inv)}, {scl.Z.ToString("F2", inv)}, {scl.Y.ToString("F2", inv)})",
            "babylon" => $@"// Babylon.js: ImportMesh {safeFile}
BABYLON.SceneLoader.ImportMeshAsync("""", ""./"", ""{safeFile}"", scene).then((res) => {{
    if (res.meshes.length === 0) return;
    const root = res.meshes[0];
    root.position = new BABYLON.Vector3({pos.X.ToString("F2", inv)}, {pos.Y.ToString("F2", inv)}, {pos.Z.ToString("F2", inv)});
    root.scaling = new BABYLON.Vector3({scl.X.ToString("F2", inv)}, {scl.Y.ToString("F2", inv)}, {scl.Z.ToString("F2", inv)});
}});",
            _ => $@"// Three.js ES Module: Load {safeFile}
import {{ GLTFLoader }} from 'three/addons/loaders/GLTFLoader.js';

new GLTFLoader().load('./{safeFile}', (gltf) => {{
    const model = gltf.scene;
    model.position.set({pos.X.ToString("F2", inv)}, {pos.Y.ToString("F2", inv)}, {pos.Z.ToString("F2", inv)});
    model.scale.set({scl.X.ToString("F2", inv)}, {scl.Y.ToString("F2", inv)}, {scl.Z.ToString("F2", inv)});
    scene.add(model);
}});"
        };
    }

    private static string EscapeLiteral(string s)
        => s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("'", "\\'").Replace("\r", "").Replace("\n", "");

    private static string PathSafe(string s)
    {
        var chars = new char[s.Length];
        int len = 0;
        foreach (char c in s)
        {
            if (char.IsLetterOrDigit(c) || c == '_') chars[len++] = c;
        }
        return len == 0 ? "Asset" : new string(chars, 0, len);
    }
}
