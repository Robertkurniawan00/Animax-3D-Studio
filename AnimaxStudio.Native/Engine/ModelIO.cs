using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Xml.Linq;

namespace AnimaxStudio.Native.Engine;

public static class ModelIO
{
    public const string SupportedOpenFilter =
        "3D Assets (*.glb;*.gltf;*.obj;*.stl;*.ply;*.3mf;*.dae)|*.glb;*.gltf;*.obj;*.stl;*.ply;*.3mf;*.dae|All Files (*.*)|*.*";

    public static SceneNode ImportFile(string filePath)
    {
        string ext = Path.GetExtension(filePath).ToLowerInvariant();
        string baseName = Path.GetFileNameWithoutExtension(filePath);
        return ext switch
        {
            ".glb" => LoadGlb(filePath, baseName),
            ".gltf" => LoadGltf(filePath, baseName),
            ".obj" => LoadObj(filePath, baseName),
            ".stl" => LoadStl(filePath, baseName),
            ".ply" => LoadPly(filePath, baseName),
            ".3mf" => Load3mf(filePath, baseName),
            ".dae" => LoadDae(filePath, baseName),
            _ => throw new NotSupportedException($"Format '{ext}' is not supported. Supported: .glb, .gltf, .obj, .stl, .ply, .3mf, .dae"),
        };
    }

    public static RawImageData? DecodeImageBytes(byte[] bytes)
    {
        try
        {
            using var ms = new MemoryStream(bytes);
            var decoder = BitmapDecoder.Create(ms, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            BitmapSource frame = decoder.Frames[0];
            if (frame.Format != PixelFormats.Bgra32)
            {
                frame = new FormatConvertedBitmap(frame, PixelFormats.Bgra32, null, 0);
            }
            int w = frame.PixelWidth;
            int h = frame.PixelHeight;
            byte[] bgra = new byte[w * h * 4];
            frame.CopyPixels(bgra, w * 4, 0);
            // Convert BGRA -> RGBA in place
            for (int i = 0; i < bgra.Length; i += 4)
            {
                (bgra[i], bgra[i + 2]) = (bgra[i + 2], bgra[i]);
            }
            return new RawImageData { Rgba = bgra, Width = w, Height = h };
        }
        catch
        {
            return null;
        }
    }

    // ==================== GLB / GLTF 2.0 IMPORTER ====================
    public static SceneNode ImportGlbBytes(byte[] all, string name, string baseDir = ".")
    {
        if (all.Length < 12) throw new InvalidDataException("Invalid GLB header.");
        uint magic = BitConverter.ToUInt32(all, 0);
        if (magic != 0x46546C67) throw new InvalidDataException("Not a valid glTF Binary (.glb) file.");

        int offset = 12;
        byte[]? jsonBytes = null;
        byte[]? binBytes = null;

        while (offset + 8 <= all.Length)
        {
            int chunkLen = BitConverter.ToInt32(all, offset);
            uint chunkType = BitConverter.ToUInt32(all, offset + 4);
            offset += 8;
            if (chunkLen < 0 || chunkLen > all.Length - offset) break;
            if (chunkType == 0x4E4F534A) jsonBytes = all.AsSpan(offset, chunkLen).ToArray();
            else if (chunkType == 0x004E4942) binBytes = all.AsSpan(offset, chunkLen).ToArray();
            offset += chunkLen;
        }

        if (jsonBytes == null) throw new InvalidDataException("GLB missing JSON chunk.");
        return ParseGltfJson(Encoding.UTF8.GetString(jsonBytes), baseDir, name, binBytes);
    }

    private static SceneNode LoadGlb(string path, string name)
        => ImportGlbBytes(File.ReadAllBytes(path), name, Path.GetDirectoryName(path) ?? ".");

    private static SceneNode LoadGltf(string path, string name)
    {
        string json = File.ReadAllText(path);
        return ParseGltfJson(json, Path.GetDirectoryName(path) ?? ".", name, null);
    }

    private static SceneNode ParseGltfJson(string jsonText, string baseDir, string nodeName, byte[]? glbBin)
    {
        using var doc = JsonDocument.Parse(jsonText);
        var root = doc.RootElement;

        var buffers = new List<byte[]>();
        if (root.TryGetProperty("buffers", out var bufArr))
        {
            int idx = 0;
            foreach (var b in bufArr.EnumerateArray())
            {
                if (idx == 0 && glbBin != null && !b.TryGetProperty("uri", out _))
                {
                    buffers.Add(glbBin);
                }
                else if (b.TryGetProperty("uri", out var uriProp))
                {
                    string uri = uriProp.GetString() ?? "";
                    if (uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                    {
                        int comma = uri.IndexOf(',');
                        buffers.Add(Convert.FromBase64String(uri[(comma + 1)..]));
                    }
                    else
                    {
                        string? p = ResolveContainedPath(baseDir, Uri.UnescapeDataString(uri));
                        buffers.Add(p != null && File.Exists(p) ? File.ReadAllBytes(p) : Array.Empty<byte>());
                    }
                }
                else
                {
                    buffers.Add(glbBin ?? Array.Empty<byte>());
                }
                idx++;
            }
        }
        else if (glbBin != null)
        {
            buffers.Add(glbBin);
        }

        byte[] GetBufferViewSpan(int bvIdx, out int byteStride)
        {
            byteStride = 0;
            var bvArr = root.GetProperty("bufferViews");
            if (bvIdx < 0 || bvIdx >= bvArr.GetArrayLength()) return Array.Empty<byte>();
            var bv = bvArr[bvIdx];
            int bufIdx = bv.TryGetProperty("buffer", out var bp) ? bp.GetInt32() : 0;
            int bvOffset = bv.TryGetProperty("byteOffset", out var bo) ? bo.GetInt32() : 0;
            int bvLen = bv.GetProperty("byteLength").GetInt32();
            if (bv.TryGetProperty("byteStride", out var bs)) byteStride = bs.GetInt32();
            if (bufIdx < 0 || bufIdx >= buffers.Count || bvOffset < 0 || bvLen < 0) return Array.Empty<byte>();
            byte[] buf = buffers[bufIdx];
            if (bvOffset >= buf.Length) return Array.Empty<byte>();
            int count = Math.Min(bvLen, buf.Length - bvOffset);
            byte[] slice = new byte[count];
            Buffer.BlockCopy(buf, bvOffset, slice, 0, count);
            return slice;
        }

        // Decode images
        var decodedImages = new Dictionary<int, RawImageData?>();
        RawImageData? ResolveTexture(int texIdx)
        {
            if (!root.TryGetProperty("textures", out var texArr) || texIdx >= texArr.GetArrayLength()) return null;
            var texEl = texArr[texIdx];
            if (!texEl.TryGetProperty("source", out var srcProp)) return null;
            int imgIdx = srcProp.GetInt32();
            if (decodedImages.TryGetValue(imgIdx, out var cached)) return cached;

            RawImageData? img = null;
            if (root.TryGetProperty("images", out var imgArr) && imgIdx < imgArr.GetArrayLength())
            {
                var imgEl = imgArr[imgIdx];
                if (imgEl.TryGetProperty("bufferView", out var bvProp))
                {
                    img = DecodeImageBytes(GetBufferViewSpan(bvProp.GetInt32(), out _));
                }
                else if (imgEl.TryGetProperty("uri", out var uriProp))
                {
                    string uri = uriProp.GetString() ?? "";
                    if (uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                    {
                        int comma = uri.IndexOf(',');
                        img = DecodeImageBytes(Convert.FromBase64String(uri[(comma + 1)..]));
                    }
                    else
                    {
                        string? p = ResolveContainedPath(baseDir, Uri.UnescapeDataString(uri));
                        if (p != null && File.Exists(p)) img = DecodeImageBytes(File.ReadAllBytes(p));
                    }
                }
            }
            decodedImages[imgIdx] = img;
            return img;
        }

        // Materials
        var materials = new List<PbrMaterialData>();
        if (root.TryGetProperty("materials", out var matArr))
        {
            foreach (var m in matArr.EnumerateArray())
            {
                var mat = new PbrMaterialData
                {
                    Name = m.TryGetProperty("name", out var np) ? (np.GetString() ?? "Mat") : "Mat",
                    DoubleSided = m.TryGetProperty("doubleSided", out var ds) && ds.GetBoolean()
                };
                if (m.TryGetProperty("pbrMetallicRoughness", out var pbr))
                {
                    if (pbr.TryGetProperty("baseColorFactor", out var bcf) && bcf.GetArrayLength() >= 3)
                        mat.BaseColor = new Vec3(bcf[0].GetSingle(), bcf[1].GetSingle(), bcf[2].GetSingle());
                    else
                        mat.BaseColor = Vec3.One;

                    mat.Roughness = pbr.TryGetProperty("roughnessFactor", out var rf) ? rf.GetSingle() : 0.85f;
                    mat.Metallic = pbr.TryGetProperty("metallicFactor", out var mf) ? mf.GetSingle() : 0.0f;

                    if (pbr.TryGetProperty("baseColorTexture", out var bct) && bct.TryGetProperty("index", out var bcti))
                        mat.DiffuseTexture = ResolveTexture(bcti.GetInt32());
                    if (pbr.TryGetProperty("metallicRoughnessTexture", out var mrt) && mrt.TryGetProperty("index", out var mrti))
                        mat.MetallicRoughnessTexture = ResolveTexture(mrti.GetInt32());
                }
                if (m.TryGetProperty("normalTexture", out var nt) && nt.TryGetProperty("index", out var nti))
                    mat.NormalTexture = ResolveTexture(nti.GetInt32());
                if (m.TryGetProperty("emissiveFactor", out var ef) && ef.GetArrayLength() >= 3)
                    mat.Emissive = new Vec3(ef[0].GetSingle(), ef[1].GetSingle(), ef[2].GetSingle());

                mat.SnapshotOriginals();
                materials.Add(mat);
            }
        }

        float[] ReadAccessorFloats(int accIdx, int comps)
        {
            var acc = root.GetProperty("accessors")[accIdx];
            int count = acc.GetProperty("count").GetInt32();
            int accOff = acc.TryGetProperty("byteOffset", out var ao) ? ao.GetInt32() : 0;
            int compType = acc.GetProperty("componentType").GetInt32();
            bool normalized = acc.TryGetProperty("normalized", out var np) && np.GetBoolean();
            int bvIdx = acc.GetProperty("bufferView").GetInt32();
            byte[] span = GetBufferViewSpan(bvIdx, out int stride);
            int compBytes = compType == 5126 ? 4 : (compType == 5123 || compType == 5122 ? 2 : 1);
            if (stride == 0) stride = comps * compBytes;

            var outArr = new float[count * comps];
            for (int i = 0; i < count; i++)
            {
                int rowBase = accOff + i * stride;
                for (int c = 0; c < comps; c++)
                {
                    int p = rowBase + c * compBytes;
                    if (p + compBytes > span.Length) break;
                    outArr[i * comps + c] = compType switch
                    {
                        5126 => BitConverter.ToSingle(span, p),
                        5123 => normalized ? BitConverter.ToUInt16(span, p) / 65535f : BitConverter.ToUInt16(span, p),
                        5121 => normalized ? span[p] / 255f : span[p],
                        _ => 0f
                    };
                }
            }
            return outArr;
        }

        uint[] ReadAccessorIndices(int accIdx, int fallbackVertCount)
        {
            if (accIdx < 0)
            {
                var seq = new uint[fallbackVertCount];
                for (int i = 0; i < fallbackVertCount; i++) seq[i] = (uint)i;
                return seq;
            }
            var acc = root.GetProperty("accessors")[accIdx];
            int count = acc.GetProperty("count").GetInt32();
            int accOff = acc.TryGetProperty("byteOffset", out var ao) ? ao.GetInt32() : 0;
            int compType = acc.GetProperty("componentType").GetInt32();
            int bvIdx = acc.GetProperty("bufferView").GetInt32();
            byte[] span = GetBufferViewSpan(bvIdx, out int stride);
            int step = stride > 0 ? stride : (compType == 5125 ? 4 : compType == 5123 ? 2 : 1);

            var outArr = new uint[count];
            for (int i = 0; i < count; i++)
            {
                int p = accOff + i * step;
                outArr[i] = compType switch
                {
                    5125 => BitConverter.ToUInt32(span, p),
                    5123 => BitConverter.ToUInt16(span, p),
                    5121 => span[p],
                    _ => 0u
                };
            }
            return outArr;
        }

        // Traverse nodes & accumulate world transforms
        var nodeTransforms = new List<(int MeshIdx, Mat4 World)>();
        void TraverseNode(int nIdx, Mat4 parentWorld)
        {
            var nEl = root.GetProperty("nodes")[nIdx];
            Mat4 local = Mat4.Identity;
            if (nEl.TryGetProperty("matrix", out var matEl) && matEl.GetArrayLength() == 16)
            {
                float[] mf = new float[16];
                for (int k = 0; k < 16; k++) mf[k] = matEl[k].GetSingle();
                local = Mat4.FromColumnMajor(mf);
            }
            else
            {
                Vec3 t = Vec3.Zero;
                Vec3 s = Vec3.One;
                Mat4 r = Mat4.Identity;
                if (nEl.TryGetProperty("translation", out var tp) && tp.GetArrayLength() == 3)
                    t = new Vec3(tp[0].GetSingle(), tp[1].GetSingle(), tp[2].GetSingle());
                if (nEl.TryGetProperty("scale", out var sp) && sp.GetArrayLength() == 3)
                    s = new Vec3(sp[0].GetSingle(), sp[1].GetSingle(), sp[2].GetSingle());
                if (nEl.TryGetProperty("rotation", out var rp) && rp.GetArrayLength() == 4)
                    r = Mat4.CreateFromQuaternion(rp[0].GetSingle(), rp[1].GetSingle(), rp[2].GetSingle(), rp[3].GetSingle());
                local = Mat4.CreateTranslation(t) * r * Mat4.CreateScale(s);
            }

            Mat4 world = parentWorld * local;
            if (nEl.TryGetProperty("mesh", out var meshProp))
                nodeTransforms.Add((meshProp.GetInt32(), world));

            if (nEl.TryGetProperty("children", out var chArr))
                foreach (var c in chArr.EnumerateArray())
                    TraverseNode(c.GetInt32(), world);
        }

        if (root.TryGetProperty("scenes", out var scenesArr) && scenesArr.GetArrayLength() > 0)
        {
            int sceneIdx = root.TryGetProperty("scene", out var scProp) ? scProp.GetInt32() : 0;
            var sc = scenesArr[sceneIdx];
            if (sc.TryGetProperty("nodes", out var rootNodes))
                foreach (var rn in rootNodes.EnumerateArray())
                    TraverseNode(rn.GetInt32(), Mat4.Identity);
        }
        else if (root.TryGetProperty("meshes", out var mArr))
        {
            for (int i = 0; i < mArr.GetArrayLength(); i++) nodeTransforms.Add((i, Mat4.Identity));
        }

        var result = new SceneNode { Name = nodeName, PrimitiveType = "glb" };
        var meshesArr = root.GetProperty("meshes");

        foreach (var (meshIdx, world) in nodeTransforms)
        {
            var meshEl = meshesArr[meshIdx];
            foreach (var prim in meshEl.GetProperty("primitives").EnumerateArray())
            {
                if (prim.TryGetProperty("mode", out var modeP) && modeP.GetInt32() != 4) continue;
                var attrs = prim.GetProperty("attributes");
                if (!attrs.TryGetProperty("POSITION", out var posAcc)) continue;

                float[] positions = ReadAccessorFloats(posAcc.GetInt32(), 3);
                int vertCount = positions.Length / 3;
                float[] normals = attrs.TryGetProperty("NORMAL", out var normAcc)
                    ? ReadAccessorFloats(normAcc.GetInt32(), 3)
                    : new float[vertCount * 3];
                float[] uvs = attrs.TryGetProperty("TEXCOORD_0", out var uvAcc)
                    ? ReadAccessorFloats(uvAcc.GetInt32(), 2)
                    : new float[vertCount * 2];
                uint[] indices = ReadAccessorIndices(prim.TryGetProperty("indices", out var idxAcc) ? idxAcc.GetInt32() : -1, vertCount);

                // Bake node transform into local mesh positions & normals
                for (int i = 0; i < vertCount; i++)
                {
                    int o = i * 3;
                    var p = world.TransformPoint(new Vec3(positions[o], positions[o + 1], positions[o + 2]));
                    positions[o] = p.X; positions[o + 1] = p.Y; positions[o + 2] = p.Z;
                    var n = world.TransformVector(new Vec3(normals[o], normals[o + 1], normals[o + 2])).Normalized();
                    normals[o] = n.X; normals[o + 1] = n.Y; normals[o + 2] = n.Z;
                }

                var mat = prim.TryGetProperty("material", out var matIdxP) && matIdxP.GetInt32() < materials.Count
                    ? materials[matIdxP.GetInt32()]
                    : new PbrMaterialData();

                var part = new MeshPart
                {
                    Positions = positions,
                    Normals = normals,
                    Uvs = uvs,
                    Indices = indices,
                    Material = mat
                };
                if (!attrs.TryGetProperty("NORMAL", out _)) GeometryOps.RecomputeNormalsAndBounds(part);
                else part.RecomputeBounds();
                result.Parts.Add(part);
            }
        }

        if (result.Parts.Count == 0)
            throw new InvalidDataException("No triangle mesh primitives found in glTF/GLB.");
        return result;
    }

    // ==================== OBJ + MTL IMPORTER ====================
    private static SceneNode LoadObj(string path, string name)
    {
        var rawPos = new List<Vec3>();
        var rawNorm = new List<Vec3>();
        var rawUv = new List<Vec2>();
        var mtls = new Dictionary<string, PbrMaterialData>(StringComparer.OrdinalIgnoreCase);
        string dir = Path.GetDirectoryName(path) ?? ".";

        var grouped = new Dictionary<string, (List<float> P, List<float> N, List<float> U, List<uint> I, Dictionary<(int, int, int), uint> Map)>();
        string currentMat = "default";

        void EnsureGroup(string key)
        {
            if (!grouped.ContainsKey(key))
                grouped[key] = (new List<float>(), new List<float>(), new List<float>(), new List<uint>(), new Dictionary<(int, int, int), uint>());
        }
        EnsureGroup(currentMat);

        foreach (string rawLine in File.ReadLines(path))
        {
            string line = rawLine.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            string[] tok = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            switch (tok[0])
            {
                case "mtllib" when tok.Length >= 2:
                {
                    string? mtlPath = ResolveContainedPath(dir, line[7..].Trim());
                    if (mtlPath != null) LoadMtlFile(mtlPath, dir, mtls);
                    break;
                }
                case "usemtl" when tok.Length >= 2:
                    currentMat = tok[1];
                    EnsureGroup(currentMat);
                    break;
                case "v" when tok.Length >= 4:
                    rawPos.Add(new Vec3(ParseF(tok[1]), ParseF(tok[2]), ParseF(tok[3])));
                    break;
                case "vt" when tok.Length >= 3:
                    rawUv.Add(new Vec2(ParseF(tok[1]), 1f - ParseF(tok[2])));
                    break;
                case "vn" when tok.Length >= 4:
                    rawNorm.Add(new Vec3(ParseF(tok[1]), ParseF(tok[2]), ParseF(tok[3])));
                    break;
                case "f" when tok.Length >= 4:
                {
                    var g = grouped[currentMat];
                    uint AddVertex(string spec)
                    {
                        string[] sub = spec.Split('/');
                        int vi = ResolveObjIndex(sub[0], rawPos.Count);
                        int ti = sub.Length > 1 && sub[1].Length > 0 ? ResolveObjIndex(sub[1], rawUv.Count) : -1;
                        int ni = sub.Length > 2 && sub[2].Length > 0 ? ResolveObjIndex(sub[2], rawNorm.Count) : -1;
                        var key = (vi, ti, ni);
                        if (g.Map.TryGetValue(key, out uint existing)) return existing;

                        uint idx = (uint)(g.P.Count / 3);
                        Vec3 p = vi >= 0 && vi < rawPos.Count ? rawPos[vi] : Vec3.Zero;
                        Vec2 u = ti >= 0 && ti < rawUv.Count ? rawUv[ti] : new Vec2(0, 0);
                        Vec3 n = ni >= 0 && ni < rawNorm.Count ? rawNorm[ni] : Vec3.UnitY;
                        g.P.Add(p.X); g.P.Add(p.Y); g.P.Add(p.Z);
                        g.U.Add(u.X); g.U.Add(u.Y);
                        g.N.Add(n.X); g.N.Add(n.Y); g.N.Add(n.Z);
                        g.Map[key] = idx;
                        return idx;
                    }

                    uint v0 = AddVertex(tok[1]);
                    uint prev = AddVertex(tok[2]);
                    for (int k = 3; k < tok.Length; k++)
                    {
                        uint cur = AddVertex(tok[k]);
                        g.I.Add(v0); g.I.Add(prev); g.I.Add(cur);
                        prev = cur;
                    }
                    break;
                }
            }
        }

        var node = new SceneNode { Name = name, PrimitiveType = "obj" };
        foreach (var (matName, g) in grouped)
        {
            if (g.I.Count == 0) continue;
            var mat = mtls.TryGetValue(matName, out var foundMat) ? foundMat : new PbrMaterialData { Name = matName };
            var part = new MeshPart
            {
                Positions = g.P.ToArray(),
                Normals = g.N.ToArray(),
                Uvs = g.U.ToArray(),
                Indices = g.I.ToArray(),
                Material = mat
            };
            if (rawNorm.Count == 0) GeometryOps.RecomputeNormalsAndBounds(part);
            else part.RecomputeBounds();
            node.Parts.Add(part);
        }
        return node;
    }

    private static void LoadMtlFile(string mtlPath, string dir, Dictionary<string, PbrMaterialData> dict)
    {
        if (!File.Exists(mtlPath)) return;
        PbrMaterialData? cur = null;
        foreach (string raw in File.ReadLines(mtlPath))
        {
            string line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            string[] tok = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            switch (tok[0])
            {
                case "newmtl" when tok.Length >= 2:
                    cur = new PbrMaterialData { Name = tok[1] };
                    dict[tok[1]] = cur;
                    break;
                case "Kd" when cur != null && tok.Length >= 4:
                    cur.BaseColor = new Vec3(ParseF(tok[1]), ParseF(tok[2]), ParseF(tok[3]));
                    cur.SnapshotOriginals();
                    break;
                case "map_Kd" when cur != null && tok.Length >= 2:
                {
                    string? texPath = ResolveContainedPath(dir, line[7..].Trim());
                    if (texPath != null && File.Exists(texPath)) cur.DiffuseTexture = DecodeImageBytes(File.ReadAllBytes(texPath));
                    break;
                }
                case "map_Bump" or "bump" when cur != null && tok.Length >= 2:
                {
                    string? texPath = ResolveContainedPath(dir, tok[^1]);
                    if (texPath != null && File.Exists(texPath)) cur.NormalTexture = DecodeImageBytes(File.ReadAllBytes(texPath));
                    break;
                }
            }
        }
    }

    private static string? ResolveContainedPath(string baseDir, string relativePath)
    {
        if (string.IsNullOrWhiteSpace(relativePath) || relativePath.Contains('\0')) return null;
        if (Path.IsPathRooted(relativePath)) return null;
        string rootFull = Path.GetFullPath(baseDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string candidate = Path.GetFullPath(Path.Combine(rootFull, relativePath));
        return candidate.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase) ? candidate : null;
    }

    private static int ResolveObjIndex(string s, int count)
    {
        int i = int.Parse(s, CultureInfo.InvariantCulture);
        return i > 0 ? i - 1 : count + i;
    }

    // ==================== STL / PLY / 3MF / DAE IMPORTERS ====================
    private static SceneNode LoadStl(string path, string name)
    {
        byte[] data = File.ReadAllBytes(path);
        var pos = new List<float>();
        var norm = new List<float>();
        var uv = new List<float>();
        var idx = new List<uint>();

        bool isAscii = data.Length >= 84 && Encoding.ASCII.GetString(data, 0, Math.Min(256, data.Length)).Contains("facet normal");
        if (isAscii && (ulong)BitConverter.ToUInt32(data, 80) * 50UL + 84UL != (ulong)data.Length)
        {
            Vec3 curNorm = Vec3.UnitY;
            foreach (string raw in File.ReadLines(path))
            {
                string line = raw.Trim();
                if (line.StartsWith("facet normal", StringComparison.OrdinalIgnoreCase))
                {
                    var t = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                    if (t.Length >= 5) curNorm = new Vec3(ParseF(t[2]), ParseF(t[3]), ParseF(t[4]));
                }
                else if (line.StartsWith("vertex", StringComparison.OrdinalIgnoreCase))
                {
                    var t = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                    if (t.Length >= 4)
                    {
                        idx.Add((uint)(pos.Count / 3));
                        pos.Add(ParseF(t[1])); pos.Add(ParseF(t[2])); pos.Add(ParseF(t[3]));
                        norm.Add(curNorm.X); norm.Add(curNorm.Y); norm.Add(curNorm.Z);
                        uv.Add(0); uv.Add(0);
                    }
                }
            }
        }
        else if (data.Length >= 84)
        {
            uint tris = BitConverter.ToUInt32(data, 80);
            int off = 84;
            for (uint t = 0; t < tris && off + 50 <= data.Length; t++)
            {
                float nx = BitConverter.ToSingle(data, off), ny = BitConverter.ToSingle(data, off + 4), nz = BitConverter.ToSingle(data, off + 8);
                for (int v = 0; v < 3; v++)
                {
                    int vo = off + 12 + v * 12;
                    idx.Add((uint)(pos.Count / 3));
                    pos.Add(BitConverter.ToSingle(data, vo));
                    pos.Add(BitConverter.ToSingle(data, vo + 4));
                    pos.Add(BitConverter.ToSingle(data, vo + 8));
                    norm.Add(nx); norm.Add(ny); norm.Add(nz);
                    uv.Add(0); uv.Add(0);
                }
                off += 50;
            }
        }

        var part = new MeshPart { Positions = pos.ToArray(), Normals = norm.ToArray(), Uvs = uv.ToArray(), Indices = idx.ToArray() };
        GeometryOps.RecomputeNormalsAndBounds(part);
        var node = new SceneNode { Name = name, PrimitiveType = "stl" };
        node.Parts.Add(part);
        return node;
    }

    private static SceneNode LoadPly(string path, string name)
    {
        using var sr = new StreamReader(path);
        int vertCount = 0, faceCount = 0;
        string? line;
        while ((line = sr.ReadLine()) != null)
        {
            line = line.Trim();
            if (line.StartsWith("element vertex"))
            {
                var pt = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (pt.Length >= 3) vertCount = int.Parse(pt[2]);
            }
            else if (line.StartsWith("element face"))
            {
                var pt = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (pt.Length >= 3) faceCount = int.Parse(pt[2]);
            }
            else if (line == "end_header") break;
        }

        var pos = new float[vertCount * 3];
        var norm = new float[vertCount * 3];
        var uv = new float[vertCount * 2];
        for (int i = 0; i < vertCount && (line = sr.ReadLine()) != null; i++)
        {
            var t = line.Trim().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (t.Length < 3) continue;
            pos[i * 3] = ParseF(t[0]); pos[i * 3 + 1] = ParseF(t[1]); pos[i * 3 + 2] = ParseF(t[2]);
            if (t.Length >= 6) { norm[i * 3] = ParseF(t[3]); norm[i * 3 + 1] = ParseF(t[4]); norm[i * 3 + 2] = ParseF(t[5]); }
        }

        var idx = new List<uint>(faceCount * 3);
        for (int f = 0; f < faceCount && (line = sr.ReadLine()) != null; f++)
        {
            var t = line.Trim().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (t.Length < 4) continue;
            int n = int.Parse(t[0]);
            uint v0 = uint.Parse(t[1]);
            for (int k = 2; k + 1 <= n && k + 1 < t.Length; k++)
            {
                idx.Add(v0); idx.Add(uint.Parse(t[k])); idx.Add(uint.Parse(t[k + 1]));
            }
        }

        var part = new MeshPart { Positions = pos, Normals = norm, Uvs = uv, Indices = idx.ToArray() };
        GeometryOps.RecomputeNormalsAndBounds(part);
        var node = new SceneNode { Name = name, PrimitiveType = "ply" };
        node.Parts.Add(part);
        return node;
    }

    private static SceneNode Load3mf(string path, string name)
    {
        using var zip = ZipFile.OpenRead(path);
        var modelEntry = zip.GetEntry("3D/3dmodel.model") ?? throw new InvalidDataException("Missing 3D/3dmodel.model in .3mf");
        using var stream = modelEntry.Open();
        var xdoc = XDocument.Load(stream);
        var node = new SceneNode { Name = name, PrimitiveType = "3mf" };

        foreach (var meshEl in xdoc.Descendants().Where(e => e.Name.LocalName == "mesh"))
        {
            var pos = new List<float>();
            foreach (var v in meshEl.Descendants().Where(e => e.Name.LocalName == "vertex"))
            {
                pos.Add(ParseF(v.Attribute("x")?.Value));
                pos.Add(ParseF(v.Attribute("z")?.Value)); // 3MF Z-up -> Y-up
                pos.Add(ParseF(v.Attribute("y")?.Value));
            }
            var idx = new List<uint>();
            foreach (var tr in meshEl.Descendants().Where(e => e.Name.LocalName == "triangle"))
            {
                idx.Add(uint.Parse(tr.Attribute("v1")?.Value ?? "0"));
                idx.Add(uint.Parse(tr.Attribute("v3")?.Value ?? "0")); // Flip winding after Y/Z axis swap
                idx.Add(uint.Parse(tr.Attribute("v2")?.Value ?? "0"));
            }
            if (pos.Count >= 9 && idx.Count >= 3)
            {
                var part = new MeshPart
                {
                    Positions = pos.ToArray(),
                    Normals = new float[pos.Count],
                    Uvs = new float[(pos.Count / 3) * 2],
                    Indices = idx.ToArray()
                };
                GeometryOps.RecomputeNormalsAndBounds(part);
                node.Parts.Add(part);
            }
        }
        return node;
    }

    private static SceneNode LoadDae(string path, string name)
    {
        var xdoc = XDocument.Load(path);
        var node = new SceneNode { Name = name, PrimitiveType = "dae" };
        foreach (var meshEl in xdoc.Descendants().Where(e => e.Name.LocalName == "mesh"))
        {
            var floatArrays = meshEl.Elements().Where(e => e.Name.LocalName == "source").ToDictionary(
                s => s.Attribute("id")?.Value ?? "",
                s => (s.Descendants().FirstOrDefault(x => x.Name.LocalName == "float_array")?.Value ?? "")
                    .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                    .Select(ParseF).ToArray()
            );
            var vertsEl = meshEl.Elements().FirstOrDefault(e => e.Name.LocalName == "vertices");
            string? posSrc = vertsEl?.Elements().FirstOrDefault(e => e.Attribute("semantic")?.Value == "POSITION")
                ?.Attribute("source")?.Value.TrimStart('#');
            if (posSrc == null || !floatArrays.TryGetValue(posSrc, out float[]? posArr)) continue;

            var trisEl = meshEl.Elements().FirstOrDefault(e => e.Name.LocalName == "triangles" || e.Name.LocalName == "polylist");
            if (trisEl == null) continue;
            int stride = trisEl.Elements().Count(e => e.Name.LocalName == "input");
            var pVals = (trisEl.Elements().FirstOrDefault(e => e.Name.LocalName == "p")?.Value ?? "")
                .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                .Select(uint.Parse).ToArray();

            var idx = new List<uint>();
            for (int i = 0; i < pVals.Length; i += Math.Max(1, stride)) idx.Add(pVals[i]);

            var part = new MeshPart
            {
                Positions = posArr,
                Normals = new float[posArr.Length],
                Uvs = new float[(posArr.Length / 3) * 2],
                Indices = idx.ToArray()
            };
            GeometryOps.RecomputeNormalsAndBounds(part);
            node.Parts.Add(part);
        }
        return node;
    }

    public static void NormalizeHeroCharacter(SceneNode hero)
    {
        var (bMin, bMax) = hero.ComputeWorldBounds();
        Vec3 size = bMax - bMin;
        float maxH = MathF.Max(0.01f, size.Y);
        if (maxH > 3.2f || maxH < 0.4f)
        {
            float s = 1.9f / maxH;
            hero.Scale = new Vec3(s, s, s);
        }
        (bMin, bMax) = hero.ComputeWorldBounds();
        Vec3 center = (bMin + bMax) * 0.5f;
        hero.Position = new Vec3(-center.X, -bMin.Y, -center.Z);
    }

    // ==================== EXPORTERS (.OBJ, .STL, .PLY, .GLB) ====================
    public static void ExportObj(IEnumerable<SceneNode> nodes, string filePath)
    {
        using var sw = new StreamWriter(filePath, false, Encoding.UTF8);
        sw.WriteLine("# Exported by Animax 3D Studio (Native Windows)");
        uint vOffset = 1;

        foreach (var node in nodes)
        {
            if (node.IsPointLight || !node.Visible) continue;
            Mat4 world = node.ComputeWorldMatrix();
            sw.WriteLine($"o {node.Name}");

            foreach (var part in node.Parts)
            {
                for (int i = 0; i < part.VertexCount; i++)
                {
                    var p = world.TransformPoint(new Vec3(part.Positions[i * 3], part.Positions[i * 3 + 1], part.Positions[i * 3 + 2]));
                    sw.WriteLine(string.Format(CultureInfo.InvariantCulture, "v {0:F6} {1:F6} {2:F6}", p.X, p.Y, p.Z));
                }
                for (int i = 0; i < part.VertexCount; i++)
                {
                    sw.WriteLine(string.Format(CultureInfo.InvariantCulture, "vt {0:F6} {1:F6}", part.Uvs[i * 2], 1f - part.Uvs[i * 2 + 1]));
                }
                for (int i = 0; i < part.VertexCount; i++)
                {
                    var n = world.TransformVector(new Vec3(part.Normals[i * 3], part.Normals[i * 3 + 1], part.Normals[i * 3 + 2])).Normalized();
                    sw.WriteLine(string.Format(CultureInfo.InvariantCulture, "vn {0:F6} {1:F6} {2:F6}", n.X, n.Y, n.Z));
                }
                for (int t = 0; t + 2 < part.Indices.Length; t += 3)
                {
                    uint a = vOffset + part.Indices[t];
                    uint b = vOffset + part.Indices[t + 1];
                    uint c = vOffset + part.Indices[t + 2];
                    sw.WriteLine($"f {a}/{a}/{a} {b}/{b}/{b} {c}/{c}/{c}");
                }
                vOffset += (uint)part.VertexCount;
            }
        }
    }

    public static void ExportStlBinary(IEnumerable<SceneNode> nodes, string filePath)
    {
        var tris = new List<(Vec3 A, Vec3 B, Vec3 C, Vec3 N)>();
        foreach (var node in nodes)
        {
            if (node.IsPointLight || !node.Visible) continue;
            Mat4 world = node.ComputeWorldMatrix();
            foreach (var part in node.Parts)
            {
                for (int t = 0; t + 2 < part.Indices.Length; t += 3)
                {
                    int i0 = (int)part.Indices[t] * 3;
                    int i1 = (int)part.Indices[t + 1] * 3;
                    int i2 = (int)part.Indices[t + 2] * 3;
                    var a = world.TransformPoint(new Vec3(part.Positions[i0], part.Positions[i0 + 1], part.Positions[i0 + 2]));
                    var b = world.TransformPoint(new Vec3(part.Positions[i1], part.Positions[i1 + 1], part.Positions[i1 + 2]));
                    var c = world.TransformPoint(new Vec3(part.Positions[i2], part.Positions[i2 + 1], part.Positions[i2 + 2]));
                    var n = Vec3.Cross(b - a, c - a).Normalized();
                    tris.Add((a, b, c, n));
                }
            }
        }

        using var bw = new BinaryWriter(File.Create(filePath));
        byte[] header = new byte[80];
        Encoding.ASCII.GetBytes("Animax 3D Studio Native STL").CopyTo(header, 0);
        bw.Write(header);
        bw.Write((uint)tris.Count);
        foreach (var (a, b, c, n) in tris)
        {
            bw.Write(n.X); bw.Write(n.Y); bw.Write(n.Z);
            bw.Write(a.X); bw.Write(a.Y); bw.Write(a.Z);
            bw.Write(b.X); bw.Write(b.Y); bw.Write(b.Z);
            bw.Write(c.X); bw.Write(c.Y); bw.Write(c.Z);
            bw.Write((ushort)0);
        }
    }

    public static void ExportPly(IEnumerable<SceneNode> nodes, string filePath)
    {
        var verts = new List<(Vec3 P, Vec3 N)>();
        var faces = new List<(uint A, uint B, uint C)>();
        foreach (var node in nodes)
        {
            if (node.IsPointLight || !node.Visible) continue;
            Mat4 world = node.ComputeWorldMatrix();
            foreach (var part in node.Parts)
            {
                uint offset = (uint)verts.Count;
                for (int i = 0; i < part.VertexCount; i++)
                {
                    var p = world.TransformPoint(new Vec3(part.Positions[i * 3], part.Positions[i * 3 + 1], part.Positions[i * 3 + 2]));
                    var n = world.TransformVector(new Vec3(part.Normals[i * 3], part.Normals[i * 3 + 1], part.Normals[i * 3 + 2])).Normalized();
                    verts.Add((p, n));
                }
                for (int t = 0; t + 2 < part.Indices.Length; t += 3)
                    faces.Add((offset + part.Indices[t], offset + part.Indices[t + 1], offset + part.Indices[t + 2]));
            }
        }

        using var sw = new StreamWriter(filePath, false, Encoding.ASCII);
        sw.WriteLine("ply\nformat ascii 1.0");
        sw.WriteLine($"element vertex {verts.Count}");
        sw.WriteLine("property float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz");
        sw.WriteLine($"element face {faces.Count}");
        sw.WriteLine("property list uchar int vertex_indices\nend_header");
        foreach (var (p, n) in verts)
            sw.WriteLine(string.Format(CultureInfo.InvariantCulture, "{0:F6} {1:F6} {2:F6} {3:F6} {4:F6} {5:F6}", p.X, p.Y, p.Z, n.X, n.Y, n.Z));
        foreach (var (a, b, c) in faces)
            sw.WriteLine($"3 {a} {b} {c}");
    }

    public static void ExportGlb(IEnumerable<SceneNode> nodes, string filePath)
    {
        using var binStream = new MemoryStream();
        var bufferViews = new List<object>();
        var accessors = new List<object>();
        var materialsJson = new List<object>();
        var meshesJson = new List<object>();
        var nodesJson = new List<object>();
        var rootNodeIndices = new List<int>();

        void Align4(MemoryStream ms)
        {
            while (ms.Length % 4 != 0) ms.WriteByte(0);
        }

        foreach (var node in nodes)
        {
            if (node.IsPointLight || !node.Visible || node.Parts.Count == 0) continue;
            Mat4 world = node.ComputeWorldMatrix();
            var prims = new List<object>();

            foreach (var part in node.Parts)
            {
                int vc = part.VertexCount;
                float[] wPos = new float[vc * 3];
                float[] wNorm = new float[vc * 3];
                float minX = float.MaxValue, minY = float.MaxValue, minZ = float.MaxValue;
                float maxX = float.MinValue, maxY = float.MinValue, maxZ = float.MinValue;

                for (int i = 0; i < vc; i++)
                {
                    var p = world.TransformPoint(new Vec3(part.Positions[i * 3], part.Positions[i * 3 + 1], part.Positions[i * 3 + 2]));
                    wPos[i * 3] = p.X; wPos[i * 3 + 1] = p.Y; wPos[i * 3 + 2] = p.Z;
                    if (p.X < minX) minX = p.X; if (p.X > maxX) maxX = p.X;
                    if (p.Y < minY) minY = p.Y; if (p.Y > maxY) maxY = p.Y;
                    if (p.Z < minZ) minZ = p.Z; if (p.Z > maxZ) maxZ = p.Z;

                    var n = world.TransformVector(new Vec3(part.Normals[i * 3], part.Normals[i * 3 + 1], part.Normals[i * 3 + 2])).Normalized();
                    wNorm[i * 3] = n.X; wNorm[i * 3 + 1] = n.Y; wNorm[i * 3 + 2] = n.Z;
                }

                // POSITION
                Align4(binStream);
                int posOff = (int)binStream.Position;
                binStream.Write(MemoryMarshal.AsBytes(wPos.AsSpan()));
                int posBv = bufferViews.Count;
                bufferViews.Add(new { buffer = 0, byteOffset = posOff, byteLength = wPos.Length * 4, target = 34962 });
                int posAcc = accessors.Count;
                accessors.Add(new { bufferView = posBv, componentType = 5126, count = vc, type = "VEC3", min = new[] { minX, minY, minZ }, max = new[] { maxX, maxY, maxZ } });

                // NORMAL
                Align4(binStream);
                int normOff = (int)binStream.Position;
                binStream.Write(MemoryMarshal.AsBytes(wNorm.AsSpan()));
                int normBv = bufferViews.Count;
                bufferViews.Add(new { buffer = 0, byteOffset = normOff, byteLength = wNorm.Length * 4, target = 34962 });
                int normAcc = accessors.Count;
                accessors.Add(new { bufferView = normBv, componentType = 5126, count = vc, type = "VEC3" });

                // TEXCOORD_0
                Align4(binStream);
                int uvOff = (int)binStream.Position;
                binStream.Write(MemoryMarshal.AsBytes(part.Uvs.AsSpan()));
                int uvBv = bufferViews.Count;
                bufferViews.Add(new { buffer = 0, byteOffset = uvOff, byteLength = part.Uvs.Length * 4, target = 34962 });
                int uvAcc = accessors.Count;
                accessors.Add(new { bufferView = uvBv, componentType = 5126, count = vc, type = "VEC2" });

                // INDICES
                Align4(binStream);
                int idxOff = (int)binStream.Position;
                binStream.Write(MemoryMarshal.AsBytes(part.Indices.AsSpan()));
                int idxBv = bufferViews.Count;
                bufferViews.Add(new { buffer = 0, byteOffset = idxOff, byteLength = part.Indices.Length * 4, target = 34963 });
                int idxAcc = accessors.Count;
                accessors.Add(new { bufferView = idxBv, componentType = 5125, count = part.Indices.Length, type = "SCALAR" });

                int matIdx = materialsJson.Count;
                var m = part.Material;
                materialsJson.Add(new
                {
                    name = m.Name,
                    doubleSided = m.DoubleSided,
                    pbrMetallicRoughness = new
                    {
                        baseColorFactor = new[] { m.BaseColor.X, m.BaseColor.Y, m.BaseColor.Z, 1f },
                        metallicFactor = m.Metallic,
                        roughnessFactor = m.Roughness
                    }
                });

                prims.Add(new
                {
                    attributes = new { POSITION = posAcc, NORMAL = normAcc, TEXCOORD_0 = uvAcc },
                    indices = idxAcc,
                    material = matIdx
                });
            }

            int meshIdx = meshesJson.Count;
            meshesJson.Add(new { name = node.Name, primitives = prims });
            rootNodeIndices.Add(nodesJson.Count);
            nodesJson.Add(new { name = node.Name, mesh = meshIdx });
        }

        Align4(binStream);
        byte[] binBytes = binStream.ToArray();

        var gltfRoot = new
        {
            asset = new { version = "2.0", generator = "Animax 3D Studio Native" },
            scene = 0,
            scenes = new[] { new { nodes = rootNodeIndices } },
            nodes = nodesJson,
            meshes = meshesJson,
            materials = materialsJson,
            bufferViews,
            accessors,
            buffers = new[] { new { byteLength = binBytes.Length } }
        };

        string jsonStr = JsonSerializer.Serialize(gltfRoot);
        byte[] jsonBytesRaw = Encoding.UTF8.GetBytes(jsonStr);
        int jsonPad = (4 - (jsonBytesRaw.Length % 4)) % 4;
        byte[] jsonBytes = new byte[jsonBytesRaw.Length + jsonPad];
        Buffer.BlockCopy(jsonBytesRaw, 0, jsonBytes, 0, jsonBytesRaw.Length);
        for (int i = 0; i < jsonPad; i++) jsonBytes[jsonBytesRaw.Length + i] = 0x20;

        uint totalLen = (uint)(12 + 8 + jsonBytes.Length + 8 + binBytes.Length);
        using var bw = new BinaryWriter(File.Create(filePath));
        bw.Write(0x46546C67u); // "glTF"
        bw.Write(2u);
        bw.Write(totalLen);
        bw.Write((uint)jsonBytes.Length);
        bw.Write(0x4E4F534Au); // "JSON"
        bw.Write(jsonBytes);
        bw.Write((uint)binBytes.Length);
        bw.Write(0x004E4942u); // "BIN"
        bw.Write(binBytes);
    }

    private static float ParseF(string? s)
        => float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out float v) ? v : 0f;
}
