using System;
using System.Collections.Generic;

namespace AnimaxStudio.Native.Engine;

public static class CsgOps
{
    private const float Eps = 1e-5f;
    private const int MaxCsgPolys = 6500;

    private readonly struct CsgVertex
    {
        public readonly Vec3 Pos;
        public readonly Vec3 Normal;
        public readonly float U;
        public readonly float V;

        public CsgVertex(Vec3 pos, Vec3 normal, float u, float v)
        {
            Pos = pos;
            Normal = normal;
            U = u;
            V = v;
        }

        public CsgVertex Flip() => new(Pos, -Normal, U, V);

        public CsgVertex Lerp(CsgVertex other, float t)
        {
            Vec3 n = new(
                Normal.X + (other.Normal.X - Normal.X) * t,
                Normal.Y + (other.Normal.Y - Normal.Y) * t,
                Normal.Z + (other.Normal.Z - Normal.Z) * t);
            return new CsgVertex(
                new Vec3(Pos.X + (other.Pos.X - Pos.X) * t, Pos.Y + (other.Pos.Y - Pos.Y) * t, Pos.Z + (other.Pos.Z - Pos.Z) * t),
                n.LengthSquared > 1e-10f ? n.Normalized() : Normal,
                U + (other.U - U) * t,
                V + (other.V - V) * t);
        }
    }

    private struct CsgPlane
    {
        public Vec3 Normal;
        public float W;

        public static bool TryCreate(Vec3 a, Vec3 b, Vec3 c, out CsgPlane plane)
        {
            Vec3 cross = Vec3.Cross(b - a, c - a);
            float len = cross.Length;
            if (len < 1e-7f)
            {
                plane = default;
                return false;
            }
            Vec3 n = cross / len;
            plane = new CsgPlane { Normal = n, W = Vec3.Dot(n, a) };
            return true;
        }

        public void Flip()
        {
            Normal = -Normal;
            W = -W;
        }

        public void SplitPolygon(CsgPolygon poly, List<CsgPolygon> coFront, List<CsgPolygon> coBack, List<CsgPolygon> front, List<CsgPolygon> back)
        {
            const int Coplanar = 0, Front = 1, Back = 2, Spanning = 3;
            int polyType = 0;
            Span<int> types = poly.Vertices.Count <= 32 ? stackalloc int[poly.Vertices.Count] : new int[poly.Vertices.Count];

            for (int i = 0; i < poly.Vertices.Count; i++)
            {
                float t = Vec3.Dot(Normal, poly.Vertices[i].Pos) - W;
                int vType = t < -Eps ? Back : t > Eps ? Front : Coplanar;
                polyType |= vType;
                types[i] = vType;
            }

            switch (polyType)
            {
                case Coplanar:
                    (Vec3.Dot(Normal, poly.Plane.Normal) > 0f ? coFront : coBack).Add(poly);
                    break;
                case Front:
                    front.Add(poly);
                    break;
                case Back:
                    back.Add(poly);
                    break;
                case Spanning:
                    var f = new List<CsgVertex>();
                    var b = new List<CsgVertex>();
                    for (int i = 0; i < poly.Vertices.Count; i++)
                    {
                        int j = (i + 1) % poly.Vertices.Count;
                        int ti = types[i], tj = types[j];
                        var vi = poly.Vertices[i];
                        var vj = poly.Vertices[j];
                        if (ti != Back) f.Add(vi);
                        if (ti != Front) b.Add(vi);
                        if ((ti | tj) == Spanning)
                        {
                            float denom = Vec3.Dot(Normal, vj.Pos - vi.Pos);
                            float t = MathF.Abs(denom) > 1e-8f ? Math.Clamp((W - Vec3.Dot(Normal, vi.Pos)) / denom, 0f, 1f) : 0.5f;
                            var v = vi.Lerp(vj, t);
                            f.Add(v);
                            b.Add(v);
                        }
                    }
                    if (f.Count >= 3) front.Add(new CsgPolygon(f));
                    if (b.Count >= 3) back.Add(new CsgPolygon(b));
                    break;
            }
        }
    }

    private sealed class CsgPolygon
    {
        public readonly List<CsgVertex> Vertices;
        public CsgPlane Plane;

        public CsgPolygon(List<CsgVertex> vertices)
        {
            Vertices = vertices;
            if (!CsgPlane.TryCreate(vertices[0].Pos, vertices[1].Pos, vertices[2].Pos, out Plane))
            {
                Plane = new CsgPlane { Normal = Vec3.UnitY, W = 0f };
            }
        }

        public void Flip()
        {
            Vertices.Reverse();
            for (int i = 0; i < Vertices.Count; i++) Vertices[i] = Vertices[i].Flip();
            Plane.Flip();
        }
    }

    private sealed class BspNode
    {
        private CsgPlane? _plane;
        private BspNode? _front;
        private BspNode? _back;
        private List<CsgPolygon> _polygons = new();

        public BspNode() { }
        public BspNode(List<CsgPolygon> polygons) => Build(polygons);

        public void Invert()
        {
            for (int i = 0; i < _polygons.Count; i++) _polygons[i].Flip();
            if (_plane is { } pl) { pl.Flip(); _plane = pl; }
            _front?.Invert();
            _back?.Invert();
            (_front, _back) = (_back, _front);
        }

        public List<CsgPolygon> ClipPolygons(List<CsgPolygon> polygons)
        {
            if (_plane is not { } pl) return new List<CsgPolygon>(polygons);
            var front = new List<CsgPolygon>();
            var back = new List<CsgPolygon>();
            foreach (var p in polygons) pl.SplitPolygon(p, front, back, front, back);
            front = _front != null ? _front.ClipPolygons(front) : front;
            back = _back != null ? _back.ClipPolygons(back) : new List<CsgPolygon>();
            front.AddRange(back);
            return front;
        }

        public void ClipTo(BspNode bsp)
        {
            _polygons = bsp.ClipPolygons(_polygons);
            _front?.ClipTo(bsp);
            _back?.ClipTo(bsp);
        }

        public List<CsgPolygon> AllPolygons()
        {
            var res = new List<CsgPolygon>(_polygons);
            if (_front != null) res.AddRange(_front.AllPolygons());
            if (_back != null) res.AddRange(_back.AllPolygons());
            return res;
        }

        public void Build(List<CsgPolygon> polygons)
        {
            if (polygons.Count == 0) return;
            _plane ??= polygons[0].Plane;
            var pl = _plane.Value;
            var front = new List<CsgPolygon>();
            var back = new List<CsgPolygon>();
            foreach (var p in polygons) pl.SplitPolygon(p, _polygons, _polygons, front, back);
            if (front.Count > 0)
            {
                _front ??= new BspNode();
                _front.Build(front);
            }
            if (back.Count > 0)
            {
                _back ??= new BspNode();
                _back.Build(back);
            }
        }
    }

    private static List<CsgPolygon> ExtractWorldPolygons(SceneNode node)
    {
        var polys = new List<CsgPolygon>();
        Mat4 world = node.ComputeWorldMatrix();

        foreach (var part in node.Parts)
        {
            float[] pos = part.Positions;
            float[] norm = part.Normals;
            float[] uv = part.Uvs;
            uint[] idx = part.Indices;

            for (int t = 0; t + 2 < idx.Length; t += 3)
            {
                int i0 = (int)idx[t], i1 = (int)idx[t + 1], i2 = (int)idx[t + 2];
                Vec3 p0 = world.TransformPoint(new Vec3(pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]));
                Vec3 p1 = world.TransformPoint(new Vec3(pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]));
                Vec3 p2 = world.TransformPoint(new Vec3(pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]));
                if (!CsgPlane.TryCreate(p0, p1, p2, out var fPlane)) continue;

                CsgVertex ReadV(int vi, Vec3 wp)
                {
                    Vec3 n = norm.Length > vi * 3 + 2
                        ? world.TransformVector(new Vec3(norm[vi * 3], norm[vi * 3 + 1], norm[vi * 3 + 2])).Normalized()
                        : fPlane.Normal;
                    float u = uv.Length > vi * 2 + 1 ? uv[vi * 2] : 0f;
                    float v = uv.Length > vi * 2 + 1 ? uv[vi * 2 + 1] : 0f;
                    return new CsgVertex(wp, n, u, v);
                }

                polys.Add(new CsgPolygon(new List<CsgVertex>(3) { ReadV(i0, p0), ReadV(i1, p1), ReadV(i2, p2) }));
            }
        }
        return polys;
    }

    public static SceneNode PerformBoolean(SceneNode nodeA, SceneNode nodeB, string op, string name)
    {
        var polysA = ExtractWorldPolygons(nodeA);
        var polysB = ExtractWorldPolygons(nodeB);
        if (polysA.Count == 0 || polysB.Count == 0)
            throw new InvalidOperationException("Both selected nodes must contain mesh triangles for CSG.");
        if (polysA.Count + polysB.Count > MaxCsgPolys)
            throw new InvalidOperationException($"CSG limit is {MaxCsgPolys} combined polygons.");

        var a = new BspNode(polysA);
        var b = new BspNode(polysB);

        switch (op.ToLowerInvariant())
        {
            case "union":
                a.ClipTo(b);
                b.ClipTo(a);
                b.Invert();
                b.ClipTo(a);
                b.Invert();
                a.Build(b.AllPolygons());
                break;
            case "subtract":
                a.Invert();
                a.ClipTo(b);
                b.ClipTo(a);
                b.Invert();
                b.ClipTo(a);
                b.Invert();
                a.Build(b.AllPolygons());
                a.Invert();
                break;
            case "intersect":
                a.Invert();
                b.ClipTo(a);
                b.Invert();
                a.ClipTo(b);
                b.ClipTo(a);
                a.Build(b.AllPolygons());
                a.Invert();
                break;
            default:
                throw new ArgumentException($"Unsupported CSG operation: {op}");
        }

        var resultPolys = a.AllPolygons();
        if (resultPolys.Count == 0)
            throw new InvalidOperationException("CSG operation produced empty geometry.");

        var outPos = new List<float>();
        var outNorm = new List<float>();
        var outUv = new List<float>();
        var outIdx = new List<uint>();

        foreach (var p in resultPolys)
        {
            for (int j = 2; j < p.Vertices.Count; j++)
            {
                foreach (var v in new[] { p.Vertices[0], p.Vertices[j - 1], p.Vertices[j] })
                {
                    uint vi = (uint)(outPos.Count / 3);
                    outPos.Add(v.Pos.X); outPos.Add(v.Pos.Y); outPos.Add(v.Pos.Z);
                    outNorm.Add(v.Normal.X); outNorm.Add(v.Normal.Y); outNorm.Add(v.Normal.Z);
                    outUv.Add(v.U); outUv.Add(v.V);
                    outIdx.Add(vi);
                }
            }
        }

        var part = new MeshPart
        {
            Positions = outPos.ToArray(),
            Normals = outNorm.ToArray(),
            Uvs = outUv.ToArray(),
            Indices = outIdx.ToArray(),
            Material = nodeA.Parts[0].CloneDeep().Material
        };
        part.RecomputeBounds();
        Vec3 center = (part.LocalBoundsMin + part.LocalBoundsMax) * 0.5f;
        for (int i = 0; i < part.VertexCount; i++)
        {
            part.Positions[i * 3] -= center.X;
            part.Positions[i * 3 + 1] -= center.Y;
            part.Positions[i * 3 + 2] -= center.Z;
        }
        part.RecomputeBounds();

        var outNode = new SceneNode { Name = name, Position = center, PrimitiveType = $"csg-{op}" };
        outNode.Parts.Add(part);
        GeometryOps.InitModifierBaseData(outNode);
        return outNode;
    }
}
