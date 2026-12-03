using System;

namespace AnimaxStudio.Native.Engine;

public readonly record struct Vec2(float X, float Y);

public readonly record struct Vec3(float X, float Y, float Z)
{
    public static readonly Vec3 Zero = new(0, 0, 0);
    public static readonly Vec3 One = new(1, 1, 1);
    public static readonly Vec3 UnitX = new(1, 0, 0);
    public static readonly Vec3 UnitY = new(0, 1, 0);
    public static readonly Vec3 UnitZ = new(0, 0, 1);

    public float LengthSquared => X * X + Y * Y + Z * Z;
    public float Length => MathF.Sqrt(LengthSquared);

    public Vec3 Normalized()
    {
        float len = Length;
        return len > 1e-6f ? new Vec3(X / len, Y / len, Z / len) : Zero;
    }

    public static Vec3 operator +(Vec3 a, Vec3 b) => new(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
    public static Vec3 operator -(Vec3 a, Vec3 b) => new(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
    public static Vec3 operator -(Vec3 a) => new(-a.X, -a.Y, -a.Z);
    public static Vec3 operator *(Vec3 a, float s) => new(a.X * s, a.Y * s, a.Z * s);
    public static Vec3 operator *(float s, Vec3 a) => new(a.X * s, a.Y * s, a.Z * s);
    public static Vec3 operator /(Vec3 a, float s) => new(a.X / s, a.Y / s, a.Z / s);

    public static float Dot(Vec3 a, Vec3 b) => a.X * b.X + a.Y * b.Y + a.Z * b.Z;

    public static Vec3 Cross(Vec3 a, Vec3 b) => new(
        a.Y * b.Z - a.Z * b.Y,
        a.Z * b.X - a.X * b.Z,
        a.X * b.Y - a.Y * b.X
    );

    public static Vec3 Lerp(Vec3 a, Vec3 b, float t) => new(
        a.X + (b.X - a.X) * t,
        a.Y + (b.Y - a.Y) * t,
        a.Z + (b.Z - a.Z) * t
    );

    public static Vec3 Min(Vec3 a, Vec3 b) => new(MathF.Min(a.X, b.X), MathF.Min(a.Y, b.Y), MathF.Min(a.Z, b.Z));
    public static Vec3 Max(Vec3 a, Vec3 b) => new(MathF.Max(a.X, b.X), MathF.Max(a.Y, b.Y), MathF.Max(a.Z, b.Z));
}

public readonly record struct Vec4(float X, float Y, float Z, float W);

/// <summary>
/// Column-major 4x4 matrix matching OpenGL glUniformMatrix4fv(..., transpose=false).
/// Index formula: col * 4 + row.
/// </summary>
public struct Mat4
{
    public float[] M;

    public static Mat4 Identity
    {
        get
        {
            var m = new float[16];
            m[0] = m[5] = m[10] = m[15] = 1f;
            return new Mat4 { M = m };
        }
    }

    public static Mat4 FromColumnMajor(float[] values)
    {
        var copy = new float[16];
        Array.Copy(values, copy, Math.Min(16, values.Length));
        return new Mat4 { M = copy };
    }

    public static Mat4 CreateTranslation(Vec3 t)
    {
        var res = Identity;
        res.M[12] = t.X;
        res.M[13] = t.Y;
        res.M[14] = t.Z;
        return res;
    }

    public static Mat4 CreateScale(Vec3 s)
    {
        var m = new float[16];
        m[0] = s.X;
        m[5] = s.Y;
        m[10] = s.Z;
        m[15] = 1f;
        return new Mat4 { M = m };
    }

    public static Mat4 CreateRotationX(float rad)
    {
        var res = Identity;
        float c = MathF.Cos(rad), s = MathF.Sin(rad);
        res.M[5] = c; res.M[6] = s;
        res.M[9] = -s; res.M[10] = c;
        return res;
    }

    public static Mat4 CreateRotationY(float rad)
    {
        var res = Identity;
        float c = MathF.Cos(rad), s = MathF.Sin(rad);
        res.M[0] = c; res.M[2] = -s;
        res.M[8] = s; res.M[10] = c;
        return res;
    }

    public static Mat4 CreateRotationZ(float rad)
    {
        var res = Identity;
        float c = MathF.Cos(rad), s = MathF.Sin(rad);
        res.M[0] = c; res.M[1] = s;
        res.M[4] = -s; res.M[5] = c;
        return res;
    }

    public static Mat4 CreateFromQuaternion(float x, float y, float z, float w)
    {
        float xx = x * x, yy = y * y, zz = z * z;
        float xy = x * y, xz = x * z, yz = y * z;
        float wx = w * x, wy = w * y, wz = w * z;

        var m = new float[16];
        m[0] = 1f - 2f * (yy + zz);
        m[1] = 2f * (xy + wz);
        m[2] = 2f * (xz - wy);
        m[3] = 0f;

        m[4] = 2f * (xy - wz);
        m[5] = 1f - 2f * (xx + zz);
        m[6] = 2f * (yz + wx);
        m[7] = 0f;

        m[8] = 2f * (xz + wy);
        m[9] = 2f * (yz - wx);
        m[10] = 1f - 2f * (xx + yy);
        m[11] = 0f;

        m[12] = 0f; m[13] = 0f; m[14] = 0f; m[15] = 1f;
        return new Mat4 { M = m };
    }

    public static Mat4 CreateTRS(Vec3 pos, Vec3 eulerDeg, Vec3 scale)
    {
        const float deg2Rad = MathF.PI / 180f;
        var rx = CreateRotationX(eulerDeg.X * deg2Rad);
        var ry = CreateRotationY(eulerDeg.Y * deg2Rad);
        var rz = CreateRotationZ(eulerDeg.Z * deg2Rad);
        var r = ry * rx * rz;
        return CreateTranslation(pos) * r * CreateScale(scale);
    }

    public static Mat4 CreatePerspective(float fovYRad, float aspect, float near, float far)
    {
        float f = 1f / MathF.Tan(fovYRad * 0.5f);
        var m = new float[16];
        m[0] = f / MathF.Max(0.0001f, aspect);
        m[5] = f;
        m[10] = (far + near) / (near - far);
        m[11] = -1f;
        m[14] = (2f * far * near) / (near - far);
        return new Mat4 { M = m };
    }

    public static Mat4 CreateOrthographic(float halfW, float halfH, float near, float far)
    {
        var m = new float[16];
        m[0] = 1f / MathF.Max(0.0001f, halfW);
        m[5] = 1f / MathF.Max(0.0001f, halfH);
        m[10] = -2f / (far - near);
        m[14] = -(far + near) / (far - near);
        m[15] = 1f;
        return new Mat4 { M = m };
    }

    public static Mat4 CreateLookAt(Vec3 eye, Vec3 target, Vec3 up)
    {
        Vec3 z = (eye - target).Normalized();
        Vec3 x = Vec3.Cross(up, z).Normalized();
        if (x.LengthSquared < 1e-6f) x = Vec3.UnitX;
        Vec3 y = Vec3.Cross(z, x);

        var m = new float[16];
        m[0] = x.X; m[4] = x.Y; m[8] = x.Z;   m[12] = -Vec3.Dot(x, eye);
        m[1] = y.X; m[5] = y.Y; m[9] = y.Z;   m[13] = -Vec3.Dot(y, eye);
        m[2] = z.X; m[6] = z.Y; m[10] = z.Z;  m[14] = -Vec3.Dot(z, eye);
        m[3] = 0f;  m[7] = 0f;  m[11] = 0f;   m[15] = 1f;
        return new Mat4 { M = m };
    }

    public static Mat4 operator *(Mat4 a, Mat4 b)
    {
        var r = new float[16];
        for (int col = 0; col < 4; col++)
        {
            for (int row = 0; row < 4; row++)
            {
                r[col * 4 + row] =
                    a.M[0 * 4 + row] * b.M[col * 4 + 0] +
                    a.M[1 * 4 + row] * b.M[col * 4 + 1] +
                    a.M[2 * 4 + row] * b.M[col * 4 + 2] +
                    a.M[3 * 4 + row] * b.M[col * 4 + 3];
            }
        }
        return new Mat4 { M = r };
    }

    public readonly Vec3 TransformPoint(Vec3 v)
    {
        float x = M[0] * v.X + M[4] * v.Y + M[8] * v.Z + M[12];
        float y = M[1] * v.X + M[5] * v.Y + M[9] * v.Z + M[13];
        float z = M[2] * v.X + M[6] * v.Y + M[10] * v.Z + M[14];
        float w = M[3] * v.X + M[7] * v.Y + M[11] * v.Z + M[15];
        if (MathF.Abs(w) > 1e-6f && MathF.Abs(w - 1f) > 1e-5f)
            return new Vec3(x / w, y / w, z / w);
        return new Vec3(x, y, z);
    }

    public readonly Vec3 TransformVector(Vec3 v) => new(
        M[0] * v.X + M[4] * v.Y + M[8] * v.Z,
        M[1] * v.X + M[5] * v.Y + M[9] * v.Z,
        M[2] * v.X + M[6] * v.Y + M[10] * v.Z
    );

    public readonly bool TryInvert(out Mat4 inv)
    {
        float[] m = M;
        var o = new float[16];

        o[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
        o[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
        o[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
        o[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];

        o[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
        o[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
        o[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
        o[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];

        o[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
        o[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
        o[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
        o[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];

        o[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
        o[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
        o[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
        o[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];

        float det = m[0] * o[0] + m[1] * o[4] + m[2] * o[8] + m[3] * o[12];
        if (MathF.Abs(det) < 1e-8f)
        {
            inv = Identity;
            return false;
        }

        float invDet = 1f / det;
        for (int i = 0; i < 16; i++) o[i] *= invDet;
        inv = new Mat4 { M = o };
        return true;
    }
}

public static class GeometryRay
{
    public static bool IntersectAabb(Vec3 origin, Vec3 dir, Vec3 bMin, Vec3 bMax, out float tHit)
    {
        tHit = float.MaxValue;
        float tMin = 0f;
        float tMax = float.MaxValue;

        if (!Slab(origin.X, dir.X, bMin.X, bMax.X, ref tMin, ref tMax)) return false;
        if (!Slab(origin.Y, dir.Y, bMin.Y, bMax.Y, ref tMin, ref tMax)) return false;
        if (!Slab(origin.Z, dir.Z, bMin.Z, bMax.Z, ref tMin, ref tMax)) return false;

        tHit = tMin;
        return true;
    }

    private static bool Slab(float o, float d, float min, float max, ref float tMin, ref float tMax)
    {
        if (MathF.Abs(d) < 1e-7f) return o >= min && o <= max;
        float invD = 1f / d;
        float t0 = (min - o) * invD;
        float t1 = (max - o) * invD;
        if (t0 > t1) (t0, t1) = (t1, t0);
        tMin = MathF.Max(tMin, t0);
        tMax = MathF.Min(tMax, t1);
        return tMax >= tMin;
    }

    public static bool IntersectTriangle(Vec3 orig, Vec3 dir, Vec3 v0, Vec3 v1, Vec3 v2, out float t)
    {
        t = 0f;
        Vec3 e1 = v1 - v0;
        Vec3 e2 = v2 - v0;
        Vec3 h = Vec3.Cross(dir, e2);
        float a = Vec3.Dot(e1, h);
        if (a > -1e-6f && a < 1e-6f) return false;
        float f = 1f / a;
        Vec3 s = orig - v0;
        float u = f * Vec3.Dot(s, h);
        if (u < 0f || u > 1f) return false;
        Vec3 q = Vec3.Cross(s, e1);
        float v = f * Vec3.Dot(dir, q);
        if (v < 0f || u + v > 1f) return false;
        t = f * Vec3.Dot(e2, q);
        return t > 1e-4f;
    }
}
