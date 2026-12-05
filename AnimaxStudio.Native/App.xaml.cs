using System;
using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Windows;
using AnimaxStudio.Native.Engine;

namespace AnimaxStudio.Native;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        if (e.Args.Length > 0 && e.Args[0] == "--self-test")
        {
            RunHeadlessVerification();
            Shutdown(0);
            return;
        }
        if (e.Args.Length >= 3 && e.Args[0] == "--process")
        {
            int code = RunBatchProcess(e.Args);
            Shutdown(code);
            return;
        }
        base.OnStartup(e);
        if (e.Args.Length > 0 && e.Args[0] == "--gpu-smoke")
        {
            Environment.SetEnvironmentVariable("ANIMAX_GPU_SMOKE", "1");
        }
    }

    private static int RunBatchProcess(string[] args)
    {
        try
        {
            string inputPath = Path.GetFullPath(args[1]);
            string outputPath = Path.GetFullPath(args[2]);
            var node = ModelIO.ImportFile(inputPath);

            for (int i = 3; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--subdivide": GeometryOps.SubdivideNode(node); break;
                    case "--smooth": GeometryOps.LaplacianSmoothNode(node, 0.45f); break;
                    case "--mirror-x": GeometryOps.MirrorNodeX(node); break;
                    case "--flip-normals": GeometryOps.FlipNormalsNode(node); break;
                    case "--center-pivot": GeometryOps.CenterPivotNode(node); break;
                    case "--snap-floor":
                        var (bMin, _) = node.ComputeWorldBounds();
                        node.Position += new Vec3(0f, -bMin.Y, 0f);
                        break;
                    case "--decimate" when i + 1 < args.Length && float.TryParse(args[i + 1], NumberStyles.Float, CultureInfo.InvariantCulture, out float ratio):
                        GeometryOps.DecimateNode(node, ratio);
                        i++;
                        break;
                    case "--normalize" when i + 1 < args.Length && float.TryParse(args[i + 1], NumberStyles.Float, CultureInfo.InvariantCulture, out float meters):
                        GeometryOps.NormalizeScale(node, meters);
                        i++;
                        break;
                }
            }

            string ext = Path.GetExtension(outputPath).ToLowerInvariant();
            switch (ext)
            {
                case ".glb": ModelIO.ExportGlb(new[] { node }, outputPath); break;
                case ".obj": ModelIO.ExportObj(new[] { node }, outputPath); break;
                case ".stl": ModelIO.ExportStlBinary(new[] { node }, outputPath); break;
                case ".ply": ModelIO.ExportPly(new[] { node }, outputPath); break;
                default: throw new NotSupportedException($"Unsupported export extension: {ext}");
            }

            var topo = GeometryOps.ComputeTopologyMetrics(node);
            var report = new
            {
                status = "ok",
                input = Path.GetFileName(inputPath),
                output = Path.GetFileName(outputPath),
                vertices = node.TotalVertices,
                triangles = node.TotalTriangles,
                areaM2 = Math.Round(topo.AreaM2, 4),
                volumeCm3 = Math.Round(topo.VolumeCm3, 2),
                watertight = topo.IsWatertight
            };
            Console.WriteLine(JsonSerializer.Serialize(report));
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }

    private static void RunHeadlessVerification()
    {
        var cube = GeometryOps.CreatePrimitiveNode("cube", "TestCube");
        var cubeTopo = GeometryOps.ComputeTopologyMetrics(cube);
        if (!cubeTopo.IsWatertight || cubeTopo.VolumeCm3 < 200000)
            throw new InvalidOperationException($"Cube topology/volume check failed: watertight={cubeTopo.IsWatertight}, vol={cubeTopo.VolumeCm3}");

        cube.Modifiers!.Twist = 45f;
        cube.Modifiers!.Taper = 0.2f;
        GeometryOps.ApplyModifiers(cube);
        int decimated = GeometryOps.DecimateNode(cube, 0.5f);
        if (decimated <= 0) throw new InvalidOperationException("Decimation failed.");
        if (cube.Parts[0].Uvs.Length != cube.Parts[0].VertexCount * 2 || cube.Parts[0].Uvs.All(v => v == 0f))
            throw new InvalidOperationException("DecimateNode failed to preserve UVs.");
        int restored = GeometryOps.RestoreOriginalLod(cube);
        if (restored <= 0) throw new InvalidOperationException("LOD restore failed.");
        if (cube.Parts[0].Uvs.Length != cube.Parts[0].VertexCount * 2 || cube.Parts[0].Uvs.All(v => v == 0f))
            throw new InvalidOperationException("RestoreOriginalLod failed to restore UVs.");

        int preSubTris = cube.TotalTriangles;
        if (!GeometryOps.SubdivideNode(cube) || cube.TotalTriangles != preSubTris * 4)
            throw new InvalidOperationException("SubdivideNode failed 1->4 check.");
        if (!GeometryOps.LaplacianSmoothNode(cube, 0.4f))
            throw new InvalidOperationException("LaplacianSmoothNode failed.");
        if (!GeometryOps.MirrorNodeX(cube) || !GeometryOps.FlipNormalsNode(cube) || !GeometryOps.CenterPivotNode(cube))
            throw new InvalidOperationException("Mirror/Flip/CenterPivot failed.");

        var humanoid = GeometryOps.CreatePrefabNode("humanoid", "TestHumanoid");
        if (!GeometryOps.ApplyHumanoidPose(humanoid, "tpose"))
            throw new InvalidOperationException("Humanoid pose application failed.");
        var sword = GeometryOps.CreatePrefabNode("sword", "TestSword");
        var rock = GeometryOps.CreatePrefabNode("rock", "TestRock");
        var vase = GeometryOps.CreatePrefabNode("vase", "TestVase");
        if (humanoid.TotalTriangles < 200 || sword.TotalTriangles < 40 || rock.TotalTriangles < 40 || vase.TotalTriangles < 100)
            throw new InvalidOperationException("Prefab verification failed.");

        if (!GeometryOps.AutoBoxUvNode(cube, 1.0f))
            throw new InvalidOperationException("AutoBoxUvNode failed.");

        var boxA = GeometryOps.CreatePrimitiveNode("cube", "BoxA");
        var boxB = GeometryOps.CreatePrimitiveNode("cube", "BoxB");
        boxB.Position = boxA.Position + new Vec3(0.25f, 0.25f, 0.25f);
        var csgSub = CsgOps.PerformBoolean(boxA, boxB, "subtract", "SubAB");
        var joined = GeometryOps.JoinNodes(new[] { boxA, boxB }, "JoinAB");
        if (csgSub.TotalTriangles < 12 || joined.TotalTriangles != boxA.TotalTriangles + boxB.TotalTriangles)
            throw new InvalidOperationException("CSG or Join verification failed.");

        string tmpDir = Path.Combine(Path.GetTempPath(), "animax_native_verify_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tmpDir);
        try
        {
            ModelIO.ExportGlb(new[] { cube }, Path.Combine(tmpDir, "out.glb"));
            ModelIO.ExportObj(new[] { cube }, Path.Combine(tmpDir, "out.obj"));
            ModelIO.ExportStlBinary(new[] { cube }, Path.Combine(tmpDir, "out.stl"));
            ModelIO.ExportPly(new[] { cube }, Path.Combine(tmpDir, "out.ply"));
            int cliCode = RunBatchProcess(new[] { "--process", Path.Combine(tmpDir, "out.obj"), Path.Combine(tmpDir, "cli.glb"), "--normalize", "1.7", "--snap-floor" });
            if (cliCode != 0) throw new InvalidOperationException("CLI batch --process failed.");
            var reimported = ModelIO.ImportFile(Path.Combine(tmpDir, "out.glb"));
            if (reimported.TotalTriangles != cube.TotalTriangles)
                throw new InvalidOperationException("Roundtrip GLB mismatch.");
        }
        finally
        {
            Directory.Delete(tmpDir, true);
        }

        Console.WriteLine($"SELF-TEST PASS | Cube={cube.TotalTriangles} tris | Humanoid={humanoid.TotalTriangles} tris | CSGSub={csgSub.TotalTriangles} tris | Joined={joined.TotalTriangles} tris");
    }
}
