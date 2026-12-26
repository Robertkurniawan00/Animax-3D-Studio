using System;
using System.Collections.Generic;

namespace AnimaxStudio.Native.Engine;

public static class GeometryOps
{
    public const int MaxEditVertices = 5000;
    public const int MaxModVertices = 15000;

    public static MeshPart CreateSpherePart(float radius, int segs, int rings, Vec3 color)
    {
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        for (int y = 0; y <= rings; y++)
        {
            float v = (float)y / rings;
            float phi = v * MathF.PI;
            for (int x = 0; x <= segs; x++)
            {
                float u = (float)x / segs;
                float theta = u * MathF.PI * 2f;
                float nx = -MathF.Cos(theta) * MathF.Sin(phi);
                float ny = MathF.Cos(phi);
                float nz = MathF.Sin(theta) * MathF.Sin(phi);
                pos.Add(nx * radius); pos.Add(ny * radius); pos.Add(nz * radius);
                norm.Add(nx); norm.Add(ny); norm.Add(nz);
                uv.Add(u); uv.Add(1f - v);
            }
        }
        int stride = segs + 1;
        for (int y = 0; y < rings; y++)
        {
            for (int x = 0; x < segs; x++)
            {
                uint a = (uint)(y * stride + x);
                uint b = a + (uint)stride;
                idx.Add(a); idx.Add(b); idx.Add(a + 1);
                idx.Add(b); idx.Add(b + 1); idx.Add(a + 1);
            }
        }
        var part = new MeshPart
        {
            Positions = pos.ToArray(),
            Normals = norm.ToArray(),
            Uvs = uv.ToArray(),
            Indices = idx.ToArray(),
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.55f, Metallic = 0.12f }
        };
        part.Material.SnapshotOriginals();
        part.RecomputeBounds();
        return part;
    }

    public static MeshPart CreateBoxPart(float w, float h, float d, int seg, Vec3 color)
    {
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        void AddFace(Vec3 origin, Vec3 uDir, Vec3 vDir, Vec3 nDir)
        {
            uint baseIdx = (uint)(pos.Count / 3);
            for (int iy = 0; iy <= seg; iy++)
            {
                float ty = (float)iy / seg;
                for (int ix = 0; ix <= seg; ix++)
                {
                    float tx = (float)ix / seg;
                    Vec3 p = origin + uDir * tx + vDir * ty;
                    pos.Add(p.X); pos.Add(p.Y); pos.Add(p.Z);
                    norm.Add(nDir.X); norm.Add(nDir.Y); norm.Add(nDir.Z);
                    uv.Add(tx); uv.Add(ty);
                }
            }
            int row = seg + 1;
            for (int iy = 0; iy < seg; iy++)
            {
                for (int ix = 0; ix < seg; ix++)
                {
                    uint a = baseIdx + (uint)(iy * row + ix);
                    uint b = a + 1;
                    uint c = a + (uint)row;
                    uint d0 = c + 1;
                    idx.Add(a); idx.Add(b); idx.Add(c);
                    idx.Add(b); idx.Add(d0); idx.Add(c);
                }
            }
        }

        float hw = w * 0.5f, hh = h * 0.5f, hd = d * 0.5f;
        AddFace(new(-hw, -hh, hd), new(w, 0, 0), new(0, h, 0), Vec3.UnitZ);
        AddFace(new(hw, -hh, -hd), new(-w, 0, 0), new(0, h, 0), -Vec3.UnitZ);
        AddFace(new(hw, -hh, hd), new(0, 0, -d), new(0, h, 0), Vec3.UnitX);
        AddFace(new(-hw, -hh, -hd), new(0, 0, d), new(0, h, 0), -Vec3.UnitX);
        AddFace(new(-hw, hh, hd), new(w, 0, 0), new(0, 0, -d), Vec3.UnitY);
        AddFace(new(-hw, -hh, -hd), new(w, 0, 0), new(0, 0, d), -Vec3.UnitY);

        var part = new MeshPart
        {
            Positions = pos.ToArray(),
            Normals = norm.ToArray(),
            Uvs = uv.ToArray(),
            Indices = idx.ToArray(),
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.55f, Metallic = 0.12f }
        };
        part.Material.SnapshotOriginals();
        part.RecomputeBounds();
        return part;
    }

    public static MeshPart CreateCylinderPart(float radTop, float radBot, float height, int segs, Vec3 color)
    {
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        float hh = height * 0.5f;
        int rings = 2;
        for (int y = 0; y <= rings; y++)
        {
            float v = (float)y / rings;
            float py = -hh + v * height;
            float r = radBot + (radTop - radBot) * v;
            for (int x = 0; x <= segs; x++)
            {
                float u = (float)x / segs;
                float a = u * MathF.PI * 2f;
                float ca = MathF.Cos(a), sa = MathF.Sin(a);
                pos.Add(ca * r); pos.Add(py); pos.Add(sa * r);
                Vec3 n = new Vec3(ca, (radBot - radTop) / MathF.Max(0.01f, height), sa).Normalized();
                norm.Add(n.X); norm.Add(n.Y); norm.Add(n.Z);
                uv.Add(u); uv.Add(v);
            }
        }
        int row = segs + 1;
        for (int y = 0; y < rings; y++)
        {
            for (int x = 0; x < segs; x++)
            {
                uint a = (uint)(y * row + x);
                uint b = a + (uint)row;
                idx.Add(a); idx.Add(a + 1); idx.Add(b);
                idx.Add(a + 1); idx.Add(b + 1); idx.Add(b);
            }
        }

        void AddCap(float yPos, float r, bool top)
        {
            if (r <= 1e-4f) return;
            uint centerIdx = (uint)(pos.Count / 3);
            pos.Add(0); pos.Add(yPos); pos.Add(0);
            norm.Add(0); norm.Add(top ? 1f : -1f); norm.Add(0);
            uv.Add(0.5f); uv.Add(0.5f);

            for (int x = 0; x <= segs; x++)
            {
                float a = (float)x / segs * MathF.PI * 2f;
                float ca = MathF.Cos(a), sa = MathF.Sin(a);
                pos.Add(ca * r); pos.Add(yPos); pos.Add(sa * r);
                norm.Add(0); norm.Add(top ? 1f : -1f); norm.Add(0);
                uv.Add(ca * 0.5f + 0.5f); uv.Add(sa * 0.5f + 0.5f);
            }
            for (int x = 0; x < segs; x++)
            {
                uint i1 = centerIdx + 1 + (uint)x;
                uint i2 = i1 + 1;
                if (top) { idx.Add(centerIdx); idx.Add(i2); idx.Add(i1); }
                else { idx.Add(centerIdx); idx.Add(i1); idx.Add(i2); }
            }
        }

        AddCap(hh, radTop, true);
        AddCap(-hh, radBot, false);

        var part = new MeshPart
        {
            Positions = pos.ToArray(),
            Normals = norm.ToArray(),
            Uvs = uv.ToArray(),
            Indices = idx.ToArray(),
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.55f, Metallic = 0.12f }
        };
        part.Material.SnapshotOriginals();
        part.RecomputeBounds();
        return part;
    }

    public static MeshPart CreateTorusPart(float majorR, float minorR, int radialSeg, int tubularSeg, Vec3 color)
    {
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        for (int j = 0; j <= radialSeg; j++)
        {
            float v = (float)j / radialSeg;
            float phi = v * MathF.PI * 2f;
            float cp = MathF.Cos(phi), sp = MathF.Sin(phi);
            for (int i = 0; i <= tubularSeg; i++)
            {
                float u = (float)i / tubularSeg;
                float theta = u * MathF.PI * 2f;
                float ct = MathF.Cos(theta), st = MathF.Sin(theta);

                float x = (majorR + minorR * cp) * ct;
                float y = minorR * sp;
                float z = (majorR + minorR * cp) * st;

                Vec3 c = new(majorR * ct, 0, majorR * st);
                Vec3 n = (new Vec3(x, y, z) - c).Normalized();

                pos.Add(x); pos.Add(y); pos.Add(z);
                norm.Add(n.X); norm.Add(n.Y); norm.Add(n.Z);
                uv.Add(u); uv.Add(v);
            }
        }
        int row = tubularSeg + 1;
        for (int j = 0; j < radialSeg; j++)
        {
            for (int i = 0; i < tubularSeg; i++)
            {
                uint a = (uint)(j * row + i);
                uint b = a + (uint)row;
                idx.Add(a); idx.Add(b); idx.Add(a + 1);
                idx.Add(b); idx.Add(b + 1); idx.Add(a + 1);
            }
        }
        var part = new MeshPart
        {
            Positions = pos.ToArray(),
            Normals = norm.ToArray(),
            Uvs = uv.ToArray(),
            Indices = idx.ToArray(),
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.55f, Metallic = 0.12f }
        };
        part.Material.SnapshotOriginals();
        part.RecomputeBounds();
        return part;
    }

    public static MeshPart CreatePlanePart(float w, float d, int seg, Vec3 color)
    {
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        float hw = w * 0.5f, hd = d * 0.5f;
        for (int z = 0; z <= seg; z++)
        {
            float tz = (float)z / seg;
            for (int x = 0; x <= seg; x++)
            {
                float tx = (float)x / seg;
                pos.Add(-hw + tx * w); pos.Add(0f); pos.Add(-hd + tz * d);
                norm.Add(0); norm.Add(1); norm.Add(0);
                uv.Add(tx); uv.Add(tz);
            }
        }
        int row = seg + 1;
        for (int z = 0; z < seg; z++)
        {
            for (int x = 0; x < seg; x++)
            {
                uint a = (uint)(z * row + x);
                uint b = a + (uint)row;
                idx.Add(a); idx.Add(b); idx.Add(a + 1);
                idx.Add(b); idx.Add(b + 1); idx.Add(a + 1);
            }
        }
        var part = new MeshPart
        {
            Positions = pos.ToArray(),
            Normals = norm.ToArray(),
            Uvs = uv.ToArray(),
            Indices = idx.ToArray(),
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.65f, Metallic = 0.08f, DoubleSided = true }
        };
        part.Material.SnapshotOriginals();
        part.RecomputeBounds();
        return part;
    }

    public static MeshPart CreateIcosahedronPart(float radius, Vec3 color)
    {
        float t = (1f + MathF.Sqrt(5f)) * 0.5f;
        Vec3[] raw =
        {
            new(-1, t, 0), new(1, t, 0), new(-1, -t, 0), new(1, -t, 0),
            new(0, -1, t), new(0, 1, t), new(0, -1, -t), new(0, 1, -t),
            new(t, 0, -1), new(t, 0, 1), new(-t, 0, -1), new(-t, 0, 1)
        };
        var pos = new float[raw.Length * 3];
        var norm = new float[raw.Length * 3];
        var uv = new float[raw.Length * 2];
        for (int i = 0; i < raw.Length; i++)
        {
            Vec3 n = raw[i].Normalized();
            Vec3 p = n * radius;
            pos[i * 3] = p.X; pos[i * 3 + 1] = p.Y; pos[i * 3 + 2] = p.Z;
            norm[i * 3] = n.X; norm[i * 3 + 1] = n.Y; norm[i * 3 + 2] = n.Z;
            uv[i * 2] = MathF.Atan2(n.Z, n.X) / (MathF.PI * 2f) + 0.5f;
            uv[i * 2 + 1] = MathF.Asin(Math.Clamp(n.Y, -1f, 1f)) / MathF.PI + 0.5f;
        }
        uint[] idx =
        {
            0,11,5, 0,5,1, 0,1,7, 0,7,10, 0,10,11,
            1,5,9, 5,11,4, 11,10,2, 10,7,6, 7,1,8,
            3,9,4, 3,4,2, 3,2,6, 3,6,8, 3,8,9,
            4,9,5, 2,4,11, 6,2,10, 8,6,7, 9,8,1
        };
        var part = new MeshPart
        {
            Positions = pos,
            Normals = norm,
            Uvs = uv,
            Indices = idx,
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.55f, Metallic = 0.12f }
        };
        part.Material.SnapshotOriginals();
        part.RecomputeBounds();
        return part;
    }

    public static SceneNode CreatePrimitiveNode(string type, string name)
    {
        if (type == "pointlight")
        {
            return new SceneNode
            {
                Name = name,
                Position = new Vec3(1.6f, 2.2f, 1.6f),
                IsPointLight = true,
                PrimitiveType = "pointlight",
                LightColor = new Vec3(1.0f, 0.95f, 0.84f),
                LightIntensity = 4.2f
            };
        }

        var defaultCol = new Vec3(0.60f, 0.64f, 0.72f);
        MeshPart part = type switch
        {
            "sphere" => CreateSpherePart(0.35f, 24, 16, defaultCol),
            "cylinder" => CreateCylinderPart(0.42f, 0.42f, 0.55f, 24, defaultCol),
            "cone" => CreateCylinderPart(0.0f, 0.42f, 0.7f, 24, defaultCol),
            "icosahedron" => CreateIcosahedronPart(0.38f, defaultCol),
            "torus" => CreateTorusPart(0.35f, 0.12f, 16, 32, defaultCol),
            "plane" => CreatePlanePart(3.0f, 3.0f, 8, defaultCol),
            _ => CreateBoxPart(0.6f, 0.6f, 0.6f, 4, defaultCol),
        };

        var node = new SceneNode
        {
            Name = name,
            Position = new Vec3(0.95f, type == "plane" ? 0.005f : 0.35f, 0f),
            PrimitiveType = type,
        };
        node.Parts.Add(part);
        InitModifierBaseData(node);
        return node;
    }

    public static SceneNode CreatePedestalNode()
    {
        var part = CreateCylinderPart(0.92f, 0.98f, 0.08f, 48, new Vec3(0.16f, 0.17f, 0.21f));
        part.Material.Roughness = 0.45f;
        part.Material.Metallic = 0.25f;
        part.Material.SnapshotOriginals();
        var node = new SceneNode
        {
            Name = "Studio_Pedestal",
            Position = new Vec3(0f, -0.041f, 0f),
            IsPedestal = true,
            PrimitiveType = "pedestal"
        };
        node.Parts.Add(part);
        return node;
    }

    public static void InitModifierBaseData(SceneNode node)
    {
        if (node.Parts.Count != 1 || node.IsPointLight) return;
        var part = node.Parts[0];
        if (part.VertexCount > MaxModVertices) return;
        part.BasePositions = (float[])part.Positions.Clone();
        node.Modifiers = new ModifierParams();
    }

    public static bool CanUseModifiers(SceneNode? node)
        => node != null && !node.IsPointLight && node.Parts.Count == 1 && node.Parts[0].BasePositions != null && node.TotalVertices <= MaxModVertices;

    public static void ApplyModifiers(SceneNode node)
    {
        if (!CanUseModifiers(node)) return;
        var part = node.Parts[0];
        var mods = node.Modifiers!;
        float[] basePos = part.BasePositions!;
        float[] pos = part.Positions;
        float twistRad = mods.Twist * (MathF.PI / 180f);

        for (int i = 0; i < part.VertexCount; i++)
        {
            int o = i * 3;
            float x = basePos[o], y = basePos[o + 1], z = basePos[o + 2];

            if (MathF.Abs(mods.Taper) > 1e-4f)
            {
                float factor = MathF.Max(0.05f, 1f + y * mods.Taper * 0.5f);
                x *= factor;
                z *= factor;
            }
            if (MathF.Abs(twistRad) > 1e-4f)
            {
                float a = y * twistRad * 0.6f;
                float ca = MathF.Cos(a), sa = MathF.Sin(a);
                (x, z) = (x * ca - z * sa, x * sa + z * ca);
            }
            if (mods.Noise > 0f)
            {
                float n = MathF.Sin(x * 4.1f + y * 3.7f) * MathF.Cos(z * 4.3f + y * 2.9f);
                x += n * mods.Noise * 0.35f;
                y += MathF.Cos(x * 3.3f + z * 3.9f) * mods.Noise * 0.35f;
                z += MathF.Sin(z * 4.7f + x * 2.1f) * mods.Noise * 0.35f;
            }
            if (mods.Spherify > 0f)
            {
                float len = MathF.Sqrt(x * x + y * y + z * z);
                if (len < 1e-6f) len = 1f;
                const float r = 0.45f;
                x += ((x / len) * r - x) * mods.Spherify;
                y += ((y / len) * r - y) * mods.Spherify;
                z += ((z / len) * r - z) * mods.Spherify;
            }
            pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
        }
        RecomputeNormalsAndBounds(part);
    }

    public static void RecomputeNormalsAndBounds(MeshPart part)
    {
        float[] pos = part.Positions;
        float[] norm = part.Normals;
        Array.Clear(norm, 0, norm.Length);

        for (int t = 0; t + 2 < part.Indices.Length; t += 3)
        {
            int i0 = (int)part.Indices[t] * 3;
            int i1 = (int)part.Indices[t + 1] * 3;
            int i2 = (int)part.Indices[t + 2] * 3;
            if (i0 + 2 >= pos.Length || i1 + 2 >= pos.Length || i2 + 2 >= pos.Length) continue;

            var p0 = new Vec3(pos[i0], pos[i0 + 1], pos[i0 + 2]);
            var p1 = new Vec3(pos[i1], pos[i1 + 1], pos[i1 + 2]);
            var p2 = new Vec3(pos[i2], pos[i2 + 1], pos[i2 + 2]);
            Vec3 fn = Vec3.Cross(p1 - p0, p2 - p0);

            norm[i0] += fn.X; norm[i0 + 1] += fn.Y; norm[i0 + 2] += fn.Z;
            norm[i1] += fn.X; norm[i1 + 1] += fn.Y; norm[i1 + 2] += fn.Z;
            norm[i2] += fn.X; norm[i2 + 1] += fn.Y; norm[i2 + 2] += fn.Z;
        }

        for (int i = 0; i < norm.Length; i += 3)
        {
            var n = new Vec3(norm[i], norm[i + 1], norm[i + 2]).Normalized();
            if (n.LengthSquared < 1e-6f) n = Vec3.UnitY;
            norm[i] = n.X; norm[i + 1] = n.Y; norm[i + 2] = n.Z;
        }
        part.RecomputeBounds();
        part.GpuDirty = true;
    }

    public static List<VertexClusterHandle> BuildVertexClusters(SceneNode node)
    {
        var result = new List<VertexClusterHandle>();
        if (node.Parts.Count != 1) return result;
        var part = node.Parts[0];
        var map = new Dictionary<string, (Vec3 Pos, List<int> Indices)>();

        for (int i = 0; i < part.VertexCount; i++)
        {
            float x = part.Positions[i * 3];
            float y = part.Positions[i * 3 + 1];
            float z = part.Positions[i * 3 + 2];
            string key = $"{x:F3}_{y:F3}_{z:F3}";
            if (!map.TryGetValue(key, out var entry))
            {
                entry = (new Vec3(x, y, z), new List<int>());
                map[key] = entry;
            }
            entry.Indices.Add(i);
        }

        foreach (var kv in map.Values)
        {
            result.Add(new VertexClusterHandle { Position = kv.Pos, Indices = kv.Indices.ToArray() });
        }
        return result;
    }

    public static void MoveVertexClusterSoft(SceneNode node, List<VertexClusterHandle> allHandles, VertexClusterHandle active, Vec3 delta, float softRadius)
    {
        if (node.Parts.Count != 1) return;
        var part = node.Parts[0];

        if (softRadius > 0.005f)
        {
            Vec3 centerBefore = active.Position - delta;
            foreach (var h in allHandles)
            {
                if (h == active)
                {
                    foreach (int idx in h.Indices)
                    {
                        int o = idx * 3;
                        if (o + 2 < part.Positions.Length)
                        {
                            part.Positions[o] = h.Position.X; part.Positions[o + 1] = h.Position.Y; part.Positions[o + 2] = h.Position.Z;
                        }
                    }
                    continue;
                }
                float d = (h.Position - centerBefore).Length;
                if (d < softRadius)
                {
                    float w = 0.5f * (1f + MathF.Cos(MathF.PI * (d / softRadius)));
                    h.Position += delta * w;
                    foreach (int idx in h.Indices)
                    {
                        int o = idx * 3;
                        if (o + 2 < part.Positions.Length)
                        {
                            part.Positions[o] = h.Position.X; part.Positions[o + 1] = h.Position.Y; part.Positions[o + 2] = h.Position.Z;
                        }
                    }
                }
            }
        }
        else
        {
            foreach (int idx in active.Indices)
            {
                int o = idx * 3;
                if (o + 2 >= part.Positions.Length) continue;
                part.Positions[o] = active.Position.X;
                part.Positions[o + 1] = active.Position.Y;
                part.Positions[o + 2] = active.Position.Z;
            }
        }
        RecomputeNormalsAndBounds(part);
    }

    public static bool SubdivideNode(SceneNode node)
    {
        if (node.IsPointLight || node.Parts.Count == 0 || node.TotalTriangles > 25_000) return false;
        foreach (var part in node.Parts)
        {
            var pos = new List<float>(part.Positions);
            var norm = new List<float>(part.Normals);
            var uv = new List<float>(part.Uvs);
            var edgeMid = new Dictionary<ulong, uint>();

            uint GetMid(uint a, uint b)
            {
                ulong key = a < b ? (((ulong)a << 32) | b) : (((ulong)b << 32) | a);
                if (edgeMid.TryGetValue(key, out uint existing)) return existing;
                uint ni = (uint)(pos.Count / 3);
                int ia = (int)a * 3, ib = (int)b * 3;
                pos.Add(0.5f * (pos[ia] + pos[ib]));
                pos.Add(0.5f * (pos[ia + 1] + pos[ib + 1]));
                pos.Add(0.5f * (pos[ia + 2] + pos[ib + 2]));
                Vec3 mn = new Vec3(0.5f * (norm[ia] + norm[ib]), 0.5f * (norm[ia + 1] + norm[ib + 1]), 0.5f * (norm[ia + 2] + norm[ib + 2])).Normalized();
                if (mn.LengthSquared < 1e-6f) mn = Vec3.UnitY;
                norm.Add(mn.X); norm.Add(mn.Y); norm.Add(mn.Z);
                int ua = (int)a * 2, ub = (int)b * 2;
                uv.Add(0.5f * (uv[ua] + uv[ub]));
                uv.Add(0.5f * (uv[ua + 1] + uv[ub + 1]));
                edgeMid[key] = ni;
                return ni;
            }

            var outIdx = new List<uint>(part.Indices.Length * 4);
            for (int t = 0; t + 2 < part.Indices.Length; t += 3)
            {
                uint i0 = part.Indices[t], i1 = part.Indices[t + 1], i2 = part.Indices[t + 2];
                uint m01 = GetMid(i0, i1), m12 = GetMid(i1, i2), m20 = GetMid(i2, i0);
                outIdx.Add(i0); outIdx.Add(m01); outIdx.Add(m20);
                outIdx.Add(i1); outIdx.Add(m12); outIdx.Add(m01);
                outIdx.Add(i2); outIdx.Add(m20); outIdx.Add(m12);
                outIdx.Add(m01); outIdx.Add(m12); outIdx.Add(m20);
            }

            part.Positions = pos.ToArray();
            part.Normals = norm.ToArray();
            part.Uvs = uv.ToArray();
            part.Indices = outIdx.ToArray();
            part.OriginalPositions = null;
            part.OriginalNormals = null;
            part.OriginalUvs = null;
            part.OriginalIndices = null;
            RecomputeNormalsAndBounds(part);
        }
        InitModifierBaseData(node);
        return true;
    }

    public static bool LaplacianSmoothNode(SceneNode node, float lambda = 0.45f)
    {
        if (node.IsPointLight || node.Parts.Count == 0 || node.TotalVertices > 45_000) return false;
        foreach (var part in node.Parts)
        {
            int vc = part.VertexCount;
            var weldMap = new Dictionary<(int, int, int), int>(vc);
            var v2w = new int[vc];
            var sumP = new List<Vec3>();
            var cnts = new List<int>();

            for (int i = 0; i < vc; i++)
            {
                float x = part.Positions[i * 3], y = part.Positions[i * 3 + 1], z = part.Positions[i * 3 + 2];
                var k = ((int)MathF.Round(x * 2000f), (int)MathF.Round(y * 2000f), (int)MathF.Round(z * 2000f));
                if (!weldMap.TryGetValue(k, out int wid))
                {
                    wid = sumP.Count;
                    weldMap[k] = wid;
                    sumP.Add(new Vec3(x, y, z));
                    cnts.Add(1);
                }
                else
                {
                    sumP[wid] += new Vec3(x, y, z);
                    cnts[wid]++;
                }
                v2w[i] = wid;
            }

            var wCoords = new Vec3[sumP.Count];
            var adj = new HashSet<int>[sumP.Count];
            for (int i = 0; i < sumP.Count; i++)
            {
                wCoords[i] = sumP[i] / cnts[i];
                adj[i] = new HashSet<int>();
            }
            for (int t = 0; t + 2 < part.Indices.Length; t += 3)
            {
                int a = v2w[part.Indices[t]], b = v2w[part.Indices[t + 1]], c = v2w[part.Indices[t + 2]];
                if (a != b) { adj[a].Add(b); adj[b].Add(a); }
                if (b != c) { adj[b].Add(c); adj[c].Add(b); }
                if (c != a) { adj[c].Add(a); adj[a].Add(c); }
            }

            var nextW = new Vec3[sumP.Count];
            for (int i = 0; i < sumP.Count; i++)
            {
                if (adj[i].Count == 0) { nextW[i] = wCoords[i]; continue; }
                Vec3 avg = Vec3.Zero;
                foreach (int ni in adj[i]) avg += wCoords[ni];
                avg /= adj[i].Count;
                nextW[i] = wCoords[i] + (avg - wCoords[i]) * lambda;
            }
            for (int i = 0; i < vc; i++)
            {
                Vec3 np = nextW[v2w[i]];
                part.Positions[i * 3] = np.X; part.Positions[i * 3 + 1] = np.Y; part.Positions[i * 3 + 2] = np.Z;
            }
            RecomputeNormalsAndBounds(part);
        }
        InitModifierBaseData(node);
        return true;
    }

    public static bool FlipNormalsNode(SceneNode node)
    {
        if (node.IsPointLight || node.Parts.Count == 0) return false;
        foreach (var part in node.Parts)
        {
            for (int t = 0; t + 2 < part.Indices.Length; t += 3)
            {
                (part.Indices[t + 1], part.Indices[t + 2]) = (part.Indices[t + 2], part.Indices[t + 1]);
            }
            RecomputeNormalsAndBounds(part);
        }
        return true;
    }

    public static bool MirrorNodeX(SceneNode node)
    {
        if (node.IsPointLight || node.Parts.Count == 0) return false;
        foreach (var part in node.Parts)
        {
            for (int i = 0; i < part.Positions.Length; i += 3) part.Positions[i] = -part.Positions[i];
            for (int t = 0; t + 2 < part.Indices.Length; t += 3)
                (part.Indices[t + 1], part.Indices[t + 2]) = (part.Indices[t + 2], part.Indices[t + 1]);
            RecomputeNormalsAndBounds(part);
        }
        InitModifierBaseData(node);
        return true;
    }

    public static bool CenterPivotNode(SceneNode node)
    {
        if (node.IsPointLight || node.Parts.Count == 0) return false;
        var bMin = new Vec3(float.MaxValue, float.MaxValue, float.MaxValue);
        var bMax = new Vec3(float.MinValue, float.MinValue, float.MinValue);
        foreach (var p in node.Parts)
        {
            p.RecomputeBounds();
            bMin = Vec3.Min(bMin, p.LocalBoundsMin);
            bMax = Vec3.Max(bMax, p.LocalBoundsMax);
        }
        Vec3 localCenter = (bMin + bMax) * 0.5f;
        foreach (var p in node.Parts)
        {
            for (int i = 0; i < p.Positions.Length; i += 3)
            {
                p.Positions[i] -= localCenter.X;
                p.Positions[i + 1] -= localCenter.Y;
                p.Positions[i + 2] -= localCenter.Z;
            }
            p.RecomputeBounds();
            p.GpuDirty = true;
        }
        Mat4 rotScale = Mat4.CreateTRS(Vec3.Zero, node.RotationDeg, node.Scale);
        node.Position += rotScale.TransformPoint(localCenter);
        InitModifierBaseData(node);
        return true;
    }

    public static bool NormalizeScale(SceneNode node, float targetHeightMeters = 1.70f)
    {
        if (node.IsPointLight || node.Parts.Count == 0) return false;
        var (bMin, bMax) = node.ComputeWorldBounds();
        float h = MathF.Max(0.001f, bMax.Y - bMin.Y);
        float factor = targetHeightMeters / h;
        node.Scale *= factor;
        var (nMin, _) = node.ComputeWorldBounds();
        node.Position += new Vec3(0f, -nMin.Y, 0f);
        return true;
    }

    /// <summary>
    /// UV-preserving spatial-grid LOD vertex-clustering decimator. Keeps Original buffers (including UVs) intact for instant Restore.
    /// </summary>
    public static int DecimateNode(SceneNode node, float ratio)
    {
        int processed = 0;
        foreach (var part in node.Parts)
        {
            if (part.OriginalPositions == null)
            {
                part.OriginalPositions = (float[])part.Positions.Clone();
                part.OriginalNormals = (float[])part.Normals.Clone();
                part.OriginalUvs = (float[])part.Uvs.Clone();
                part.OriginalIndices = (uint[])part.Indices.Clone();
            }

            float[] srcPos = part.OriginalPositions;
            float[] srcNorm = part.OriginalNormals!;
            float[] srcUv = part.OriginalUvs ?? Array.Empty<float>();
            uint[] srcIdx = part.OriginalIndices!;
            int srcVerts = srcPos.Length / 3;
            if (srcVerts < 120) continue;

            part.RecomputeBounds();
            Vec3 span = part.LocalBoundsMax - part.LocalBoundsMin;
            float maxDim = MathF.Max(0.01f, MathF.Max(span.X, MathF.Max(span.Y, span.Z)));
            float targetVerts = MathF.Max(32f, srcVerts * Math.Clamp(ratio, 0.1f, 0.95f));
            int gridRes = Math.Clamp((int)MathF.Sqrt(targetVerts * 1.45f), 6, 180);
            float cellSize = maxDim / gridRes;
            bool hasUv = srcUv.Length >= srcVerts * 2;

            var cellToNew = new Dictionary<(int, int, int, int, int), uint>(srcVerts / 2);
            var sumPos = new List<Vec3>();
            var sumNorm = new List<Vec3>();
            var sumUv = new List<Vec2>();
            var counts = new List<int>();
            var remap = new uint[srcVerts];

            for (int i = 0; i < srcVerts; i++)
            {
                float x = srcPos[i * 3], y = srcPos[i * 3 + 1], z = srcPos[i * 3 + 2];
                float u = hasUv ? srcUv[i * 2] : 0f;
                float v = hasUv ? srcUv[i * 2 + 1] : 0f;
                int gx = (int)MathF.Floor((x - part.LocalBoundsMin.X) / cellSize);
                int gy = (int)MathF.Floor((y - part.LocalBoundsMin.Y) / cellSize);
                int gz = (int)MathF.Floor((z - part.LocalBoundsMin.Z) / cellSize);
                int uq = hasUv ? (int)MathF.Floor(u * 12f) : 0;
                int vq = hasUv ? (int)MathF.Floor(v * 12f) : 0;
                var key = (gx, gy, gz, uq, vq);

                if (!cellToNew.TryGetValue(key, out uint newIdx))
                {
                    newIdx = (uint)sumPos.Count;
                    cellToNew[key] = newIdx;
                    sumPos.Add(new Vec3(x, y, z));
                    sumNorm.Add(new Vec3(srcNorm[i * 3], srcNorm[i * 3 + 1], srcNorm[i * 3 + 2]));
                    sumUv.Add(new Vec2(u, v));
                    counts.Add(1);
                }
                else
                {
                    int c = (int)newIdx;
                    sumPos[c] += new Vec3(x, y, z);
                    sumNorm[c] += new Vec3(srcNorm[i * 3], srcNorm[i * 3 + 1], srcNorm[i * 3 + 2]);
                    sumUv[c] = new Vec2(sumUv[c].X + u, sumUv[c].Y + v);
                    counts[c]++;
                }
                remap[i] = newIdx;
            }

            var newIndices = new List<uint>(srcIdx.Length / 2);
            for (int t = 0; t + 2 < srcIdx.Length; t += 3)
            {
                uint a = remap[srcIdx[t]];
                uint b = remap[srcIdx[t + 1]];
                uint c = remap[srcIdx[t + 2]];
                if (a != b && b != c && a != c)
                {
                    newIndices.Add(a); newIndices.Add(b); newIndices.Add(c);
                }
            }

            if (newIndices.Count < 3) continue;

            var newPos = new float[sumPos.Count * 3];
            var newNorm = new float[sumPos.Count * 3];
            var newUv = new float[sumPos.Count * 2];
            for (int i = 0; i < sumPos.Count; i++)
            {
                int cnt = counts[i];
                Vec3 p = sumPos[i] / cnt;
                Vec3 n = sumNorm[i].Normalized();
                if (n.LengthSquared < 1e-6f) n = Vec3.UnitY;
                newPos[i * 3] = p.X; newPos[i * 3 + 1] = p.Y; newPos[i * 3 + 2] = p.Z;
                newNorm[i * 3] = n.X; newNorm[i * 3 + 1] = n.Y; newNorm[i * 3 + 2] = n.Z;
                newUv[i * 2] = sumUv[i].X / cnt; newUv[i * 2 + 1] = sumUv[i].Y / cnt;
            }

            part.Positions = newPos;
            part.Normals = newNorm;
            part.Uvs = newUv;
            part.Indices = newIndices.ToArray();
            part.RecomputeBounds();
            part.GpuDirty = true;
            processed++;
        }
        return processed;
    }

    public static int RestoreOriginalLod(SceneNode node)
    {
        int restored = 0;
        foreach (var part in node.Parts)
        {
            if (part.OriginalPositions == null || part.OriginalIndices == null) continue;
            if (part.Positions.Length == part.OriginalPositions.Length && part.Indices.Length == part.OriginalIndices.Length) continue;

            part.Positions = (float[])part.OriginalPositions.Clone();
            part.Normals = (float[])part.OriginalNormals!.Clone();
            part.Indices = (uint[])part.OriginalIndices.Clone();
            part.Uvs = part.OriginalUvs != null ? (float[])part.OriginalUvs.Clone() : new float[part.VertexCount * 2];
            part.RecomputeBounds();
            part.GpuDirty = true;
            restored++;
        }
        return restored;
    }

    public sealed record MeshTopologyReport(
        double AreaM2,
        double VolumeCm3,
        int OpenEdges,
        int NonManifoldEdges,
        bool IsWatertight,
        bool TopologySkipped);

    /// <summary>
    /// Exact computational geometry metrics: Surface Area (m^2), Signed Volume (cm^3) via Divergence Theorem,
    /// and packed-64bit-key manifold half-edge audit.
    /// </summary>
    public static MeshTopologyReport ComputeTopologyMetrics(SceneNode node)
    {
        double areaM2 = 0;
        double signedVolM3 = 0;
        int totalTris = node.TotalTriangles;
        bool checkEdges = !node.IsPointLight && totalTris > 0 && totalTris <= 350_000;
        var edgeCounts = checkEdges ? new Dictionary<ulong, int>(Math.Min(totalTris * 2, 262144)) : null;
        Mat4 world = node.ComputeWorldMatrix();

        foreach (var part in node.Parts)
        {
            float[] pos = part.Positions;
            uint[] idx = part.Indices;
            int vertCount = part.VertexCount;
            uint[]? welded = null;

            if (checkEdges && edgeCounts != null)
            {
                welded = new uint[vertCount];
                var vMap = new Dictionary<(int, int, int), uint>(vertCount);
                for (int i = 0; i < vertCount; i++)
                {
                    var key = (
                        (int)MathF.Round(pos[i * 3] * 2000f),
                        (int)MathF.Round(pos[i * 3 + 1] * 2000f),
                        (int)MathF.Round(pos[i * 3 + 2] * 2000f));
                    if (!vMap.TryGetValue(key, out uint wid))
                    {
                        wid = (uint)vMap.Count;
                        vMap[key] = wid;
                    }
                    welded[i] = wid;
                }
            }

            for (int t = 0; t + 2 < idx.Length; t += 3)
            {
                int i0 = (int)idx[t], i1 = (int)idx[t + 1], i2 = (int)idx[t + 2];
                if (i0 * 3 + 2 >= pos.Length || i1 * 3 + 2 >= pos.Length || i2 * 3 + 2 >= pos.Length) continue;

                Vec3 p0 = world.TransformPoint(new Vec3(pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]));
                Vec3 p1 = world.TransformPoint(new Vec3(pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]));
                Vec3 p2 = world.TransformPoint(new Vec3(pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]));

                Vec3 c = Vec3.Cross(p1 - p0, p2 - p0);
                areaM2 += 0.5 * c.Length;
                signedVolM3 += Vec3.Dot(p0, Vec3.Cross(p1, p2)) / 6.0;

                if (welded != null && edgeCounts != null)
                {
                    uint w0 = welded[i0], w1 = welded[i1], w2 = welded[i2];
                    static void PushEdge(Dictionary<ulong, int> map, uint a, uint b)
                    {
                        if (a == b) return;
                        ulong key = a < b ? (((ulong)a << 32) | b) : (((ulong)b << 32) | a);
                        map[key] = map.TryGetValue(key, out int prev) ? prev + 1 : 1;
                    }
                    PushEdge(edgeCounts, w0, w1);
                    PushEdge(edgeCounts, w1, w2);
                    PushEdge(edgeCounts, w2, w0);
                }
            }
        }

        int openEdges = 0, nonManifold = 0;
        if (edgeCounts != null)
        {
            foreach (int count in edgeCounts.Values)
            {
                if (count == 1) openEdges++;
                else if (count > 2) nonManifold++;
            }
        }

        bool watertight = checkEdges && openEdges == 0 && nonManifold == 0;
        return new MeshTopologyReport(
            areaM2,
            Math.Abs(signedVolM3) * 1_000_000.0,
            openEdges,
            nonManifold,
            watertight,
            !checkEdges);
    }

    private static MeshPart OffsetScalePart(MeshPart part, Vec3 offset, Vec3? scale = null, float rotZ = 0f)
    {
        Vec3 sc = scale ?? new Vec3(1f, 1f, 1f);
        float c = MathF.Cos(rotZ), s = MathF.Sin(rotZ);
        float[] pos = part.Positions;
        float[] norm = part.Normals;
        for (int i = 0; i < part.VertexCount; i++)
        {
            int o = i * 3;
            float x = pos[o] * sc.X;
            float y = pos[o + 1] * sc.Y;
            float z = pos[o + 2] * sc.Z;
            if (MathF.Abs(rotZ) > 1e-5f)
            {
                (x, y) = (x * c - y * s, x * s + y * c);
                float nx = norm[o], ny = norm[o + 1];
                norm[o] = nx * c - ny * s;
                norm[o + 1] = nx * s + ny * c;
            }
            pos[o] = x + offset.X;
            pos[o + 1] = y + offset.Y;
            pos[o + 2] = z + offset.Z;
        }
        part.RecomputeBounds();
        return part;
    }

    public static MeshPart CreateLathePart(IReadOnlyList<(float r, float y)> profile, int radialSegs, Vec3 color)
    {
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        int rows = profile.Count;
        for (int yIdx = 0; yIdx < rows; yIdx++)
        {
            float v = rows > 1 ? (float)yIdx / (rows - 1) : 0f;
            var (r, py) = profile[yIdx];
            for (int i = 0; i <= radialSegs; i++)
            {
                float u = (float)i / radialSegs;
                float a = u * MathF.PI * 2f;
                float ca = MathF.Cos(a), sa = MathF.Sin(a);
                pos.Add(r * ca); pos.Add(py); pos.Add(r * sa);
                norm.Add(ca); norm.Add(0f); norm.Add(sa);
                uv.Add(u); uv.Add(v);
            }
        }
        int stride = radialSegs + 1;
        for (int yIdx = 0; yIdx < rows - 1; yIdx++)
        {
            for (int i = 0; i < radialSegs; i++)
            {
                uint a = (uint)(yIdx * stride + i);
                uint b = a + (uint)stride;
                idx.Add(a); idx.Add(a + 1); idx.Add(b);
                idx.Add(b); idx.Add(a + 1); idx.Add(b + 1);
            }
        }
        var part = new MeshPart
        {
            Positions = pos.ToArray(),
            Normals = norm.ToArray(),
            Uvs = uv.ToArray(),
            Indices = idx.ToArray(),
            Material = new PbrMaterialData { BaseColor = color, Roughness = 0.36f, Metallic = 0.14f, DoubleSided = true }
        };
        RecomputeNormalsAndBounds(part);
        part.Material.SnapshotOriginals();
        return part;
    }

    public static SceneNode CreatePrefabNode(string type, string name, float heightScale = 1.7f)
    {
        var node = new SceneNode { Name = name, PrimitiveType = type };
        float s = Math.Clamp(heightScale, 0.5f, 2.5f) / 1.7f;

        if (type == "humanoid")
        {
            var skin = new Vec3(0.89f, 0.71f, 0.60f);
            var tunic = new Vec3(0.25f, 0.43f, 0.65f);
            var pants = new Vec3(0.17f, 0.20f, 0.27f);
            var boots = new Vec3(0.12f, 0.14f, 0.17f);

            node.Parts.Add(OffsetScalePart(CreateSpherePart(0.115f * s, 18, 12, skin), new Vec3(0f, 1.56f * s, 0f)));
            node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.048f * s, 0.055f * s, 0.08f * s, 12, skin), new Vec3(0f, 1.41f * s, 0f)));
            node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.175f * s, 0.135f * s, 0.44f * s, 14, tunic), new Vec3(0f, 1.15f * s, 0f)));
            node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.135f * s, 0.125f * s, 0.16f * s, 14, pants), new Vec3(0f, 0.85f * s, 0f)));

            foreach (float sx in new[] { 1f, -1f })
            {
                float armX = 0.245f * sx * s;
                node.Parts.Add(OffsetScalePart(CreateSpherePart(0.058f * s, 12, 8, tunic), new Vec3(armX, 1.32f * s, 0f)));
                node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.048f * s, 0.042f * s, 0.27f * s, 10, tunic), new Vec3(armX + 0.025f * sx * s, 1.17f * s, 0f), null, -0.1f * sx));
                node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.040f * s, 0.032f * s, 0.25f * s, 10, skin), new Vec3(armX + 0.05f * sx * s, 0.91f * s, 0.02f * s), null, -0.06f * sx));
                node.Parts.Add(OffsetScalePart(CreateBoxPart(0.055f * s, 0.09f * s, 0.04f * s, 1, skin), new Vec3(armX + 0.06f * sx * s, 0.75f * s, 0.03f * s)));

                float legX = 0.095f * sx * s;
                node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.068f * s, 0.054f * s, 0.39f * s, 12, pants), new Vec3(legX, 0.59f * s, 0f)));
                node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.052f * s, 0.038f * s, 0.37f * s, 12, pants), new Vec3(legX, 0.23f * s, 0f)));
                node.Parts.Add(OffsetScalePart(CreateBoxPart(0.085f * s, 0.07f * s, 0.19f * s, 1, boots), new Vec3(legX, 0.035f * s, 0.045f * s)));
            }
        }
        else if (type == "sword")
        {
            var steel = new Vec3(0.80f, 0.84f, 0.88f);
            var gold = new Vec3(0.83f, 0.61f, 0.21f);
            var gripCol = new Vec3(0.29f, 0.18f, 0.12f);

            node.Parts.Add(OffsetScalePart(CreateSpherePart(0.042f, 10, 8, gold), new Vec3(0f, 0.042f, 0f)));
            node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.023f, 0.020f, 0.24f, 12, gripCol), new Vec3(0f, 0.18f, 0f)));
            node.Parts.Add(OffsetScalePart(CreateBoxPart(0.30f, 0.036f, 0.062f, 1, gold), new Vec3(0f, 0.30f, 0f)));
            node.Parts.Add(OffsetScalePart(CreateBoxPart(0.082f, 0.72f * s, 0.022f, 2, steel), new Vec3(0f, 0.31f + 0.36f * s, 0f)));
            node.Parts.Add(OffsetScalePart(CreateCylinderPart(0f, 0.045f, 0.18f * s, 4, steel), new Vec3(0f, 0.31f + 0.72f * s + 0.09f * s, 0f), new Vec3(1f, 1f, 0.35f)));
            foreach (var p in node.Parts.Skip(3)) { p.Material.Metallic = 0.84f; p.Material.Roughness = 0.25f; p.Material.SnapshotOriginals(); }
        }
        else if (type == "tree")
        {
            float trunkH = 1.05f * s;
            node.Parts.Add(OffsetScalePart(CreateCylinderPart(0.06f * s, 0.13f * s, trunkH, 9, new Vec3(0.42f, 0.28f, 0.18f)), new Vec3(0f, trunkH * 0.5f, 0f)));
            var leaves = new[] { new Vec3(0.24f, 0.55f, 0.25f), new Vec3(0.30f, 0.65f, 0.30f), new Vec3(0.18f, 0.46f, 0.21f) };
            for (int i = 0; i < 4; i++)
            {
                float angle = i * 2.39996f;
                float spread = i == 0 ? 0f : 0.26f * s;
                float r = (0.46f - i * 0.045f) * s;
                node.Parts.Add(OffsetScalePart(CreateIcosahedronPart(r, leaves[i % leaves.Length]), new Vec3(MathF.Cos(angle) * spread, trunkH * (0.85f + i * 0.15f), MathF.Sin(angle) * spread)));
            }
        }
        else if (type == "rock")
        {
            float baseRadius = 0.42f * s;
            var rock = CreateIcosahedronPart(baseRadius, new Vec3(0.49f, 0.52f, 0.57f));
            node.Parts.Add(rock);
            SubdivideNode(node);
            rock = node.Parts[0];
            for (int i = 0; i < rock.VertexCount; i++)
            {
                int o = i * 3;
                float x = rock.Positions[o], y = rock.Positions[o + 1], z = rock.Positions[o + 2];
                float len = MathF.Sqrt(x * x + y * y + z * z);
                if (len < 1e-5f) continue;
                float nx = x / len, ny = y / len, nz = z / len;
                float ridge = MathF.Sin(nx * 3.1f + 3f) * MathF.Cos(ny * 2.7f - 1.5f) * 0.55f + MathF.Sin(nz * 4.3f + nx * 2.2f) * 0.45f;
                float f = baseRadius * MathF.Max(0.45f, 1f + ridge * 0.26f);
                rock.Positions[o] = nx * f;
                rock.Positions[o + 1] = ny * f * (ny < -0.25f ? 0.72f : 1f);
                rock.Positions[o + 2] = nz * f;
            }
            RecomputeNormalsAndBounds(rock);
            OffsetScalePart(rock, new Vec3(0f, -rock.LocalBoundsMin.Y, 0f));
        }
        else if (type == "vase" || type == "goblet" || type == "pillar" || type == "pawn" || type == "potion")
        {
            var profile = type switch
            {
                "vase" => new (float r, float y)[] { (0f, 0f), (0.20f, 0f), (0.24f, 0.12f), (0.35f, 0.36f), (0.30f, 0.58f), (0.16f, 0.78f), (0.22f, 0.94f), (0f, 1.0f) },
                "goblet" => new (float r, float y)[] { (0f, 0f), (0.24f, 0f), (0.22f, 0.06f), (0.06f, 0.14f), (0.055f, 0.44f), (0.28f, 0.66f), (0.30f, 0.96f), (0.25f, 0.96f), (0f, 0.54f) },
                "pillar" => new (float r, float y)[] { (0f, 0f), (0.32f, 0f), (0.32f, 0.08f), (0.22f, 0.16f), (0.19f, 0.80f), (0.33f, 0.94f), (0.33f, 1.0f), (0f, 1.0f) },
                "pawn" => new (float r, float y)[] { (0f, 0f), (0.30f, 0f), (0.28f, 0.10f), (0.14f, 0.48f), (0.19f, 0.56f), (0.09f, 0.63f), (0.17f, 0.80f), (0f, 0.98f) },
                _ => new (float r, float y)[] { (0f, 0f), (0.24f, 0f), (0.31f, 0.14f), (0.32f, 0.30f), (0.18f, 0.50f), (0.10f, 0.64f), (0.10f, 0.82f), (0.14f, 0.88f), (0f, 0.90f) }
            };
            var scaled = new List<(float r, float y)>(profile.Length);
            foreach (var (r, py) in profile) scaled.Add((r * s, py * s));
            node.Parts.Add(CreateLathePart(scaled, 28, new Vec3(0.24f, 0.72f, 0.94f)));
        }

        InitModifierBaseData(node);
        return node;
    }

    public static bool ApplyHumanoidPose(SceneNode node, string poseKey)
    {
        if (node.PrimitiveType != "humanoid") return false;
        var (bMin, bMax) = node.ComputeWorldBounds();
        float curH = Math.Clamp((bMax - bMin).Y / MathF.Max(0.1f, node.Scale.Y), 0.5f, 2.5f);
        float s = curH / 1.7f;

        var posed = new SceneNode { Name = node.Name, PrimitiveType = "humanoid" };
        float armAngle = poseKey switch
        {
            "tpose" => 1.48f,
            "idle" => 0.18f,
            "walk" => 0.35f,
            _ => 0.55f // "apose"
        };
        float armFwd = poseKey == "walk" ? 0.28f : 0f;

        // Re-pose arm parts (indices 5..12) around shoulder Y = 1.32*s cleanly
        var armY = 1.32f * s;
        var baseBody = CreatePrefabNode("humanoid", node.Name, curH);
        for (int i = 0; i < 4; i++) posed.Parts.Add(baseBody.Parts[i]);

        var tunic = new Vec3(0.25f, 0.43f, 0.65f);
        var skin = new Vec3(0.89f, 0.71f, 0.60f);
        var pants = new Vec3(0.17f, 0.20f, 0.27f);
        var boots = new Vec3(0.12f, 0.14f, 0.17f);

        foreach (float sx in new[] { 1f, -1f })
        {
            float armX = 0.23f * sx * s;
            float dxUpper = MathF.Sin(armAngle) * 0.15f * sx * s;
            float dyUpper = -MathF.Cos(armAngle) * 0.15f * s;
            float dxFore = MathF.Sin(armAngle) * 0.42f * sx * s;
            float dyFore = -MathF.Cos(armAngle) * 0.42f * s;
            float dzShift = sx * armFwd * s;

            posed.Parts.Add(OffsetScalePart(CreateSpherePart(0.058f * s, 12, 8, tunic), new Vec3(armX, armY, 0f)));
            posed.Parts.Add(OffsetScalePart(CreateCylinderPart(0.048f * s, 0.042f * s, 0.27f * s, 10, tunic), new Vec3(armX + dxUpper, armY + dyUpper, dzShift * 0.4f), null, armAngle * sx));
            posed.Parts.Add(OffsetScalePart(CreateCylinderPart(0.040f * s, 0.032f * s, 0.25f * s, 10, skin), new Vec3(armX + dxFore, armY + dyFore, dzShift), null, armAngle * sx));
            posed.Parts.Add(OffsetScalePart(CreateBoxPart(0.055f * s, 0.09f * s, 0.04f * s, 1, skin), new Vec3(armX + dxFore * 1.32f, armY + dyFore * 1.32f, dzShift * 1.1f), null, armAngle * sx));

            float legX = 0.095f * sx * s;
            float legZ = poseKey == "walk" ? -sx * 0.16f * s : 0f;
            posed.Parts.Add(OffsetScalePart(CreateCylinderPart(0.068f * s, 0.054f * s, 0.39f * s, 12, pants), new Vec3(legX, 0.59f * s, legZ * 0.5f)));
            posed.Parts.Add(OffsetScalePart(CreateCylinderPart(0.052f * s, 0.038f * s, 0.37f * s, 12, pants), new Vec3(legX, 0.23f * s, legZ)));
            posed.Parts.Add(OffsetScalePart(CreateBoxPart(0.085f * s, 0.07f * s, 0.19f * s, 1, boots), new Vec3(legX, 0.035f * s, 0.045f * s + legZ)));
        }

        node.Parts.Clear();
        foreach (var p in posed.Parts) node.Parts.Add(p);
        InitModifierBaseData(node);
        return true;
    }

    public static bool AutoBoxUvNode(SceneNode node, float tileScale = 1.0f)
    {
        if (node.IsPointLight || node.Parts.Count == 0) return false;
        foreach (var part in node.Parts)
        {
            part.RecomputeBounds();
            Vec3 min = part.LocalBoundsMin;
            Vec3 size = part.LocalBoundsMax - min;
            float invSpan = tileScale / MathF.Max(size.X, MathF.Max(size.Y, MathF.Max(size.Z, 1e-4f)));

            float[] srcPos = part.Positions;
            float[] srcNorm = part.Normals;
            uint[] idx = part.Indices;
            int triVerts = (idx.Length / 3) * 3;
            if (triVerts == 0) continue;

            var newPos = new float[triVerts * 3];
            var newNorm = new float[triVerts * 3];
            var newUv = new float[triVerts * 2];
            var newIdx = new uint[triVerts];

            for (int t = 0; t + 2 < idx.Length; t += 3)
            {
                int i0 = (int)idx[t], i1 = (int)idx[t + 1], i2 = (int)idx[t + 2];
                Vec3 p0 = new(srcPos[i0 * 3], srcPos[i0 * 3 + 1], srcPos[i0 * 3 + 2]);
                Vec3 p1 = new(srcPos[i1 * 3], srcPos[i1 * 3 + 1], srcPos[i1 * 3 + 2]);
                Vec3 p2 = new(srcPos[i2 * 3], srcPos[i2 * 3 + 1], srcPos[i2 * 3 + 2]);
                Vec3 fn = Vec3.Cross(p1 - p0, p2 - p0);
                float ax = MathF.Abs(fn.X), ay = MathF.Abs(fn.Y), az = MathF.Abs(fn.Z);

                int[] cornerIds = { i0, i1, i2 };
                for (int k = 0; k < 3; k++)
                {
                    int outV = t + k;
                    int srcV = cornerIds[k];
                    float px = srcPos[srcV * 3], py = srcPos[srcV * 3 + 1], pz = srcPos[srcV * 3 + 2];
                    newPos[outV * 3] = px; newPos[outV * 3 + 1] = py; newPos[outV * 3 + 2] = pz;
                    if (srcNorm.Length > srcV * 3 + 2)
                    {
                        newNorm[outV * 3] = srcNorm[srcV * 3];
                        newNorm[outV * 3 + 1] = srcNorm[srcV * 3 + 1];
                        newNorm[outV * 3 + 2] = srcNorm[srcV * 3 + 2];
                    }
                    float vx = (px - min.X) * invSpan;
                    float vy = (py - min.Y) * invSpan;
                    float vz = (pz - min.Z) * invSpan;
                    if (ax >= ay && ax >= az) { newUv[outV * 2] = vz; newUv[outV * 2 + 1] = vy; }
                    else if (ay >= ax && ay >= az) { newUv[outV * 2] = vx; newUv[outV * 2 + 1] = vz; }
                    else { newUv[outV * 2] = vx; newUv[outV * 2 + 1] = vy; }
                    newIdx[outV] = (uint)outV;
                }
            }

            part.Positions = newPos;
            part.Normals = newNorm;
            part.Uvs = newUv;
            part.Indices = newIdx;
            RecomputeNormalsAndBounds(part);
        }
        InitModifierBaseData(node);
        return true;
    }

    public static SceneNode JoinNodes(IReadOnlyList<SceneNode> nodes, string name)
    {
        var outNode = new SceneNode { Name = name, PrimitiveType = "joined" };
        Vec3 totalMin = new(float.MaxValue, float.MaxValue, float.MaxValue);
        Vec3 totalMax = new(float.MinValue, float.MinValue, float.MinValue);

        foreach (var src in nodes)
        {
            if (src.IsPointLight) continue;
            Mat4 world = src.ComputeWorldMatrix();
            foreach (var p in src.Parts)
            {
                var cp = p.CloneDeep();
                for (int i = 0; i < cp.VertexCount; i++)
                {
                    int o = i * 3;
                    Vec3 wp = world.TransformPoint(new Vec3(cp.Positions[o], cp.Positions[o + 1], cp.Positions[o + 2]));
                    cp.Positions[o] = wp.X; cp.Positions[o + 1] = wp.Y; cp.Positions[o + 2] = wp.Z;
                    totalMin = Vec3.Min(totalMin, wp);
                    totalMax = Vec3.Max(totalMax, wp);

                    Vec3 wn = world.TransformVector(new Vec3(cp.Normals[o], cp.Normals[o + 1], cp.Normals[o + 2])).Normalized();
                    cp.Normals[o] = wn.X; cp.Normals[o + 1] = wn.Y; cp.Normals[o + 2] = wn.Z;
                }
                cp.RecomputeBounds();
                outNode.Parts.Add(cp);
            }
        }

        if (outNode.Parts.Count == 0)
            throw new InvalidOperationException("No valid mesh geometry found to join.");

        Vec3 center = (totalMin + totalMax) * 0.5f;
        foreach (var p in outNode.Parts)
        {
            for (int i = 0; i < p.VertexCount; i++)
            {
                p.Positions[i * 3] -= center.X;
                p.Positions[i * 3 + 1] -= center.Y;
                p.Positions[i * 3 + 2] -= center.Z;
            }
            p.RecomputeBounds();
        }
        outNode.Position = center;
        InitModifierBaseData(outNode);
        return outNode;
    }
}
