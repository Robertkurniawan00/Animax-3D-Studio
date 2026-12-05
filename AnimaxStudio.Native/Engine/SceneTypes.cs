using System;
using System.Collections.Generic;

namespace AnimaxStudio.Native.Engine;

public enum ShadingMode
{
    Wire,
    Clay,
    Sculpt,
    Normal,
    Uv,
    Toon,
    Pbr,
    MatCap
}

public enum MatCapPreset
{
    RedClay,
    Chrome,
    Pearl,
    WarmWax,
    Obsidian
}

public enum LightingPreset
{
    Studio,
    Warm,
    Cyber,
    Contrast,
    Sunset
}

public enum TransformTool
{
    Translate,
    Rotate,
    Scale
}

public sealed class CameraBookmark
{
    public Vec3 Position { get; set; }
    public Vec3 Target { get; set; }
    public string Label { get; set; } = "";
}

public sealed class ModifierParams
{
    public float Twist { get; set; }
    public float Taper { get; set; }
    public float Noise { get; set; }
    public float Spherify { get; set; }
}

public sealed class RawImageData
{
    public byte[] Rgba { get; set; } = Array.Empty<byte>();
    public int Width { get; set; }
    public int Height { get; set; }
}

public sealed class PbrMaterialData
{
    public string Name { get; set; } = "DefaultMaterial";
    public Vec3 BaseColor { get; set; } = new(0.62f, 0.65f, 0.72f);
    public float Roughness { get; set; } = 0.55f;
    public float Metallic { get; set; } = 0.10f;
    public Vec3 Emissive { get; set; } = Vec3.Zero;
    public bool DoubleSided { get; set; }

    public Vec3 OriginalBaseColor { get; set; } = new(0.62f, 0.65f, 0.72f);
    public float OriginalRoughness { get; set; } = 0.55f;
    public float OriginalMetallic { get; set; } = 0.10f;
    public Vec3 OriginalEmissive { get; set; } = Vec3.Zero;

    public RawImageData? DiffuseTexture { get; set; }
    public RawImageData? NormalTexture { get; set; }
    public RawImageData? MetallicRoughnessTexture { get; set; }

    public uint GlDiffuseTex { get; set; }
    public uint GlNormalTex { get; set; }
    public uint GlMrTex { get; set; }
    public bool TexturesUploaded { get; set; }

    public void SnapshotOriginals()
    {
        OriginalBaseColor = BaseColor;
        OriginalRoughness = Roughness;
        OriginalMetallic = Metallic;
        OriginalEmissive = Emissive;
    }

    public void RestoreOriginals()
    {
        BaseColor = OriginalBaseColor;
        Roughness = OriginalRoughness;
        Metallic = OriginalMetallic;
        Emissive = OriginalEmissive;
    }
}

public sealed class MeshPart
{
    public float[] Positions { get; set; } = Array.Empty<float>();
    public float[] Normals { get; set; } = Array.Empty<float>();
    public float[] Uvs { get; set; } = Array.Empty<float>();
    public uint[] Indices { get; set; } = Array.Empty<uint>();

    public float[]? BasePositions { get; set; }
    public float[]? OriginalPositions { get; set; }
    public float[]? OriginalNormals { get; set; }
    public float[]? OriginalUvs { get; set; }
    public uint[]? OriginalIndices { get; set; }

    public PbrMaterialData Material { get; set; } = new();

    public Vec3 LocalBoundsMin { get; set; }
    public Vec3 LocalBoundsMax { get; set; }

    public uint Vao { get; set; }
    public uint VboPos { get; set; }
    public uint VboNorm { get; set; }
    public uint VboUv { get; set; }
    public uint Ebo { get; set; }
    public bool GpuDirty { get; set; } = true;
    public bool Released { get; set; }

    public int VertexCount => Positions.Length / 3;
    public int TriangleCount => Indices.Length / 3;

    public void RecomputeBounds()
    {
        if (Positions.Length < 3)
        {
            LocalBoundsMin = Vec3.Zero;
            LocalBoundsMax = Vec3.Zero;
            return;
        }
        float minX = float.MaxValue, minY = float.MaxValue, minZ = float.MaxValue;
        float maxX = float.MinValue, maxY = float.MinValue, maxZ = float.MinValue;
        for (int i = 0; i < Positions.Length; i += 3)
        {
            float x = Positions[i], y = Positions[i + 1], z = Positions[i + 2];
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
            if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }
        LocalBoundsMin = new Vec3(minX, minY, minZ);
        LocalBoundsMax = new Vec3(maxX, maxY, maxZ);
    }

    public MeshPart CloneDeep()
    {
        var copy = new MeshPart
        {
            Positions = (float[])Positions.Clone(),
            Normals = (float[])Normals.Clone(),
            Uvs = (float[])Uvs.Clone(),
            Indices = (uint[])Indices.Clone(),
            BasePositions = BasePositions != null ? (float[])BasePositions.Clone() : null,
            OriginalPositions = OriginalPositions != null ? (float[])OriginalPositions.Clone() : null,
            OriginalNormals = OriginalNormals != null ? (float[])OriginalNormals.Clone() : null,
            OriginalUvs = OriginalUvs != null ? (float[])OriginalUvs.Clone() : null,
            OriginalIndices = OriginalIndices != null ? (uint[])OriginalIndices.Clone() : null,
            Material = new PbrMaterialData
            {
                Name = Material.Name,
                BaseColor = Material.BaseColor,
                Roughness = Material.Roughness,
                Metallic = Material.Metallic,
                Emissive = Material.Emissive,
                DoubleSided = Material.DoubleSided,
                DiffuseTexture = Material.DiffuseTexture,
                NormalTexture = Material.NormalTexture,
                MetallicRoughnessTexture = Material.MetallicRoughnessTexture,
            },
            LocalBoundsMin = LocalBoundsMin,
            LocalBoundsMax = LocalBoundsMax,
            GpuDirty = true,
        };
        copy.Material.SnapshotOriginals();
        return copy;
    }
}

public sealed class VertexClusterHandle
{
    public Vec3 Position { get; set; }
    public int[] Indices { get; set; } = Array.Empty<int>();
}

public sealed class SceneNode
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public string Name { get; set; } = "Object";
    public Vec3 Position { get; set; } = Vec3.Zero;
    public Vec3 RotationDeg { get; set; } = Vec3.Zero;
    public Vec3 Scale { get; set; } = Vec3.One;
    public bool Visible { get; set; } = true;

    public bool IsHeroCharacter { get; set; }
    public bool IsPedestal { get; set; }
    public bool IsPointLight { get; set; }
    public string PrimitiveType { get; set; } = "mesh";

    public Vec3 LightColor { get; set; } = new(1.0f, 0.95f, 0.84f);
    public float LightIntensity { get; set; } = 3.5f;

    public ModifierParams? Modifiers { get; set; }
    public List<MeshPart> Parts { get; } = new();

    public int TotalVertices
    {
        get
        {
            int sum = 0;
            foreach (var p in Parts) sum += p.VertexCount;
            return sum;
        }
    }

    public int TotalTriangles
    {
        get
        {
            int sum = 0;
            foreach (var p in Parts) sum += p.TriangleCount;
            return sum;
        }
    }

    public Mat4 ComputeWorldMatrix() => Mat4.CreateTRS(Position, RotationDeg, Scale);

    public (Vec3 Min, Vec3 Max) ComputeWorldBounds()
    {
        if (IsPointLight || Parts.Count == 0)
        {
            var r = new Vec3(0.14f, 0.14f, 0.14f);
            return (Position - r, Position + r);
        }

        var world = ComputeWorldMatrix();
        var wMin = new Vec3(float.MaxValue, float.MaxValue, float.MaxValue);
        var wMax = new Vec3(float.MinValue, float.MinValue, float.MinValue);
        Span<Vec3> corners = stackalloc Vec3[8];

        foreach (var part in Parts)
        {
            var a = part.LocalBoundsMin;
            var b = part.LocalBoundsMax;
            corners[0] = new(a.X, a.Y, a.Z);
            corners[1] = new(b.X, a.Y, a.Z);
            corners[2] = new(a.X, b.Y, a.Z);
            corners[3] = new(b.X, b.Y, a.Z);
            corners[4] = new(a.X, a.Y, b.Z);
            corners[5] = new(b.X, a.Y, b.Z);
            corners[6] = new(a.X, b.Y, b.Z);
            corners[7] = new(b.X, b.Y, b.Z);
            for (int i = 0; i < 8; i++)
            {
                var wp = world.TransformPoint(corners[i]);
                wMin = Vec3.Min(wMin, wp);
                wMax = Vec3.Max(wMax, wp);
            }
        }
        return (wMin, wMax);
    }

    public SceneNode CloneDeep(bool preserveId = true)
    {
        var copy = new SceneNode
        {
            Id = preserveId ? Id : Guid.NewGuid(),
            Name = Name,
            Position = Position,
            RotationDeg = RotationDeg,
            Scale = Scale,
            Visible = Visible,
            IsHeroCharacter = IsHeroCharacter,
            IsPedestal = IsPedestal,
            IsPointLight = IsPointLight,
            PrimitiveType = PrimitiveType,
            LightColor = LightColor,
            LightIntensity = LightIntensity,
            Modifiers = Modifiers != null
                ? new ModifierParams { Twist = Modifiers.Twist, Taper = Modifiers.Taper, Noise = Modifiers.Noise, Spherify = Modifiers.Spherify }
                : null
        };
        foreach (var p in Parts) copy.Parts.Add(p.CloneDeep());
        return copy;
    }
}
