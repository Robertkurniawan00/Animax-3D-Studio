using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using AnimaxStudio.Native.Engine;
using AnimaxStudio.Native.Services;

namespace AnimaxStudio.Native;

public partial class MainWindow : Window
{
    public sealed class OutlinerRow
    {
        public SceneNode Node { get; init; } = null!;
        public string IconTag => Node.IsPointLight ? "[LGT]" : (Node.IsHeroCharacter ? "[CHR]" : (Node.IsPedestal ? "[STG]" : "[MSH]"));
        public string DisplayName => Node.Visible ? Node.Name : $"{Node.Name} (hidden)";
    }

    private sealed record UndoSnapshot(List<SceneNode> Nodes, Guid? SelectedId);
    private const int MaxUndoDepth = 25;

    private readonly List<SceneNode> _sceneNodes = new();
    private SceneNode? _heroNode;
    private SceneNode? _pedestalNode;
    private SceneNode? _selectedNode;

    private readonly CameraBookmark?[] _bookmarks = new CameraBookmark?[3];
    private readonly Stack<UndoSnapshot> _undoStack = new();
    private readonly Stack<UndoSnapshot> _redoStack = new();
    private readonly Dictionary<Guid, GeometryOps.MeshTopologyReport> _topoCache = new();

    private UiThemeConfig _themeConfig = new();
    private string _lang = "id";
    private string _activeCharacterFile = "animax_asset.glb";
    private string _projectRootDir = Environment.CurrentDirectory;
    private int _objectCounter = 1;
    private bool _suppressUiEvents;

    public MainWindow()
    {
        InitializeComponent();
        _projectRootDir = ResolveProjectRoot();
        _themeConfig = ThemeManager.Load();

        SourceInitialized += (_, _) => ThemeManager.Apply(_themeConfig, this, persist: false);
        Loaded += MainWindow_Loaded;
    }

    private static string ResolveProjectRoot()
    {
        string[] seeds = { Environment.CurrentDirectory, AppContext.BaseDirectory };
        foreach (var seed in seeds)
        {
            var dir = new DirectoryInfo(seed);
            for (int i = 0; i < 6 && dir != null; i++)
            {
                if (File.Exists(Path.Combine(dir.FullName, "package.json")) || Directory.Exists(Path.Combine(dir.FullName, "AnimaxStudio.Native")))
                    return dir.FullName;
                dir = dir.Parent;
            }
        }
        return Environment.CurrentDirectory;
    }

    private void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        ViewportHost.SceneNodes = _sceneNodes;
        ViewportHost.NodePicked += OnViewportNodePicked;
        ViewportHost.VertexHandlePicked += _ => UpdateStatusBar();
        ViewportHost.TransformChanged += () => SyncTransformInputs();
        ViewportHost.TransformCommitted += PushUndoSnapshot;
        ViewportHost.FilesDropped += OnViewportFilesDropped;
        ViewportHost.StatsUpdated += (fps, calls) =>
        {
            HudFps.Text = $"FPS: {fps}";
            HudCalls.Text = $"Calls: {calls}";
        };
        ViewportHost.TurntableTick += deltaAngle =>
        {
            if (_heroNode != null)
            {
                var r = _heroNode.RotationDeg;
                _heroNode.RotationDeg = new Vec3(r.X, r.Y + deltaAngle * 45f, r.Z);
                if (_selectedNode == _heroNode) SyncTransformInputs();
            }
        };

        // Add Studio Pedestal
        _pedestalNode = GeometryOps.CreatePedestalNode();
        _sceneNodes.Add(_pedestalNode);

        // Load first disk GLB automatically if present, otherwise start with Humanoid Blockout
        string? firstGlb = Directory.Exists(_projectRootDir)
            ? Directory.GetFiles(_projectRootDir, "*.glb").FirstOrDefault()
            : null;
        if (!string.IsNullOrEmpty(firstGlb)) LoadHeroCharacter(Path.GetFileName(firstGlb));
        else
        {
            var fallback = GeometryOps.CreatePrefabNode("humanoid", "Starter_Humanoid.001");
            _heroNode = fallback;
            _sceneNodes.Add(fallback);
            SelectNode(fallback);
        }

        LoadTextureGallery();
        ApplyLightingPreset(LightingPreset.Studio);
        ViewportHost.ApplyCameraPreset("hero", instant: true);
        ApplyLanguage("id");
        RefreshOutliner();
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();

        if (Environment.GetEnvironmentVariable("ANIMAX_GPU_SMOKE") == "1")
        {
            ViewportHost.RenderNow();
            Console.WriteLine($"GPU-SMOKE PASS | DrawCalls={ViewportHost.LastDrawCalls} | HeroTris={_heroNode?.TotalTriangles ?? 0}");
            Application.Current.Shutdown(ViewportHost.LastDrawCalls > 0 ? 0 : 2);
        }
    }

    // ==================== SCENE & SELECTION ====================
    private void LoadHeroCharacter(string fileName)
    {
        string fullPath = Path.Combine(_projectRootDir, fileName);
        if (!File.Exists(fullPath))
        {
            ShowToast($"File not found: {fileName}");
            return;
        }

        try
        {
            if (_heroNode != null)
            {
                ViewportHost.ReleaseNodeGpu(_heroNode);
                _sceneNodes.Remove(_heroNode);
            }

            var loaded = ModelIO.ImportFile(fullPath);
            loaded.Name = Path.GetFileNameWithoutExtension(fileName);
            loaded.IsHeroCharacter = true;
            ModelIO.NormalizeHeroCharacter(loaded);

            _heroNode = loaded;
            _activeCharacterFile = fileName;
            _sceneNodes.Insert(0, loaded);

            SelectNode(loaded);
            RefreshOutliner();
            RefreshSceneTelemetry();
            ViewportHost.ApplyCameraPreset("hero", instant: true);
            ShowToast($"Loaded {loaded.Name} ({loaded.TotalTriangles:N0} tris)");
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Failed to load {fileName}:\n{ex.Message}", "Load Error", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void OnViewportNodePicked(SceneNode? node)
    {
        SelectNode(node);
    }

    private void SelectNode(SceneNode? node)
    {
        if (ViewportHost.EditMode && node != ViewportHost.EditTargetNode)
        {
            ExitEditMode();
        }
        _selectedNode = node;
        ViewportHost.SelectedNode = node;
        UpdateStatusBar();
        RefreshOutlinerSelection();
        SyncTransformInputs();
        SyncMaterialInputs();
        SyncModifierInputs();
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();
    }

    private void RefreshOutliner()
    {
        var rows = _sceneNodes.Select(n => new OutlinerRow { Node = n }).ToList();
        _suppressUiEvents = true;
        OutlinerList.ItemsSource = rows;
        TxtOutlinerCount.Text = _sceneNodes.Count.ToString();
        OutlinerList.SelectedItem = rows.FirstOrDefault(r => r.Node == _selectedNode);
        _suppressUiEvents = false;
    }

    private void RefreshOutlinerSelection()
    {
        if (OutlinerList.ItemsSource is not List<OutlinerRow> rows) return;
        _suppressUiEvents = true;
        OutlinerList.SelectedItem = rows.FirstOrDefault(r => r.Node == _selectedNode);
        _suppressUiEvents = false;
    }

    private void Outliner_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        if (OutlinerList.SelectedItem is OutlinerRow row) SelectNode(row.Node);
    }

    private void OutlinerEye_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        _selectedNode.Visible = !_selectedNode.Visible;
        if (_selectedNode == _pedestalNode) ChkPedestal.IsChecked = _selectedNode.Visible;
        RefreshOutliner();
        RefreshSceneTelemetry();
    }

    private void OutlinerRename_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        var win = new Window
        {
            Title = "Rename Object",
            Width = 300,
            Height = 135,
            Owner = this,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            ResizeMode = ResizeMode.NoResize,
            Background = (Brush)Application.Current.Resources["PanelBrush"],
            Foreground = (Brush)Application.Current.Resources["TextBrush"]
        };
        var sp = new StackPanel { Margin = new Thickness(12) };
        var tb = new TextBox { Text = _selectedNode.Name, Margin = new Thickness(0, 0, 0, 10), Padding = new Thickness(5) };
        var ok = new Button { Content = "Rename", IsDefault = true, Padding = new Thickness(8, 4, 8, 4) };
        ok.Click += (_, _) => { win.DialogResult = true; win.Close(); };
        sp.Children.Add(tb);
        sp.Children.Add(ok);
        win.Content = sp;
        tb.SelectAll();
        tb.Focus();
        if (win.ShowDialog() == true && !string.IsNullOrWhiteSpace(tb.Text))
        {
            _selectedNode.Name = tb.Text.Trim();
            RefreshOutliner();
            UpdateStatusBar();
        }
    }

    private void RefreshSceneTelemetry()
    {
        int totalVerts = 0, totalTris = 0;
        foreach (var n in _sceneNodes)
        {
            if (!n.Visible || n.IsPointLight) continue;
            totalVerts += n.TotalVertices;
            totalTris += n.TotalTriangles;
        }
        HudVerts.Text = $"Verts: {totalVerts:N0}";
        HudTris.Text = $"Tris: {totalTris:N0}";

        if (_selectedNode != null)
        {
            var (bMin, bMax) = _selectedNode.ComputeWorldBounds();
            Vec3 dims = bMax - bMin;
            HudSize.Text = $"Size: {dims.X:F2}×{dims.Y:F2}×{dims.Z:F2}m";
            DiagSelected.Text = $"Selected: {_selectedNode.Name}";
            DiagTris.Text = $"Triangles: {_selectedNode.TotalTriangles:N0}";
            DiagVerts.Text = $"Vertices: {_selectedNode.TotalVertices:N0}";
            DiagDims.Text = $"Bounds: {dims.X:F2} × {dims.Y:F2} × {dims.Z:F2} m";
            if (_selectedNode.IsPointLight)
            {
                DiagAreaVol.Text = "Area / Vol: -";
                DiagTopo.Text = "Topology: Point Light";
            }
            else
            {
                if (!_topoCache.TryGetValue(_selectedNode.Id, out var topo))
                {
                    topo = GeometryOps.ComputeTopologyMetrics(_selectedNode);
                    _topoCache[_selectedNode.Id] = topo;
                }
                DiagAreaVol.Text = $"Area/Vol: {topo.AreaM2:F2} m² / {topo.VolumeCm3:N0} cm³";
                DiagTopo.Text = topo.TopologySkipped
                    ? $"Topology: Hi-Poly ({_selectedNode.TotalTriangles:N0})"
                    : (topo.IsWatertight ? "Topology: Watertight ✓" : $"Topology: {topo.OpenEdges} open, {topo.NonManifoldEdges} non-man");
            }
            DiagParts.Text = $"Slots: {_selectedNode.Parts.Count} (MinY={bMin.Y:F2}m)";
        }
        else
        {
            HudSize.Text = "Size: 0.00x0.00x0.00m";
            DiagSelected.Text = "Selected: -";
            DiagTris.Text = "Triangles: -";
            DiagVerts.Text = "Vertices: -";
            DiagDims.Text = "Dims: -";
            DiagAreaVol.Text = "Area / Vol: -";
            DiagTopo.Text = "Topology: -";
            DiagParts.Text = "Slots: -";
        }
    }

    private void UpdateStatusBar()
    {
        TxtStatusMode.Text = ViewportHost.EditMode ? "EDIT MODE" : "OBJECT MODE";
        BadgeMode.Background = (Brush)Application.Current.Resources[ViewportHost.EditMode ? "AccentBrush" : "SurfaceBrush"];
        TxtStatusSelected.Text = _selectedNode != null ? $"Selected: {_selectedNode.Name}" : "Selected: None";
    }

    // ==================== UNDO / REDO & OBJECT OPS ====================
    private UndoSnapshot CaptureSceneSnapshot()
        => new(_sceneNodes.Select(n => n.CloneDeep(preserveId: true)).ToList(), _selectedNode?.Id);

    private void PushUndoSnapshot()
    {
        if (_sceneNodes.Count == 0) return;
        _undoStack.Push(CaptureSceneSnapshot());
        if (_undoStack.Count > MaxUndoDepth)
        {
            var trimmed = _undoStack.Take(MaxUndoDepth).Reverse().ToList();
            _undoStack.Clear();
            foreach (var item in trimmed) _undoStack.Push(item);
        }
        _redoStack.Clear();
    }

    private void RestoreSceneSnapshot(UndoSnapshot snap)
    {
        if (ViewportHost.EditMode) ExitEditMode();
        foreach (var old in _sceneNodes) ViewportHost.ReleaseNodeGpu(old);
        _sceneNodes.Clear();
        _sceneNodes.AddRange(snap.Nodes.Select(n => n.CloneDeep(preserveId: true)));
        _pedestalNode = _sceneNodes.FirstOrDefault(n => n.IsPedestal);
        _heroNode = _sceneNodes.FirstOrDefault(n => n.IsHeroCharacter);
        _topoCache.Clear();
        var nextSel = snap.SelectedId.HasValue ? _sceneNodes.FirstOrDefault(n => n.Id == snap.SelectedId.Value) : null;
        SelectNode(nextSel ?? _sceneNodes.FirstOrDefault());
        RefreshOutliner();
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();
    }

    private void Undo_Click(object sender, RoutedEventArgs e)
    {
        if (_undoStack.Count == 0) { ShowToast("Nothing to Undo"); return; }
        _redoStack.Push(CaptureSceneSnapshot());
        RestoreSceneSnapshot(_undoStack.Pop());
        ShowToast("Undo");
    }

    private void Redo_Click(object sender, RoutedEventArgs e)
    {
        if (_redoStack.Count == 0) { ShowToast("Nothing to Redo"); return; }
        _undoStack.Push(CaptureSceneSnapshot());
        RestoreSceneSnapshot(_redoStack.Pop());
        ShowToast("Redo");
    }

    private void AddPrimitive_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not MenuItem { Tag: string type }) return;
        PushUndoSnapshot();
        string label = $"{char.ToUpper(type[0])}{type[1..]}.{_objectCounter++:D3}";
        var node = GeometryOps.CreatePrimitiveNode(type, label);
        _sceneNodes.Add(node);
        SelectNode(node);
        RefreshOutliner();
        RefreshSceneTelemetry();
        ShowToast($"Added {label}");
    }

    private void AddPrefab_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not MenuItem { Tag: string type }) return;
        PushUndoSnapshot();
        string label = $"{char.ToUpper(type[0])}{type[1..]}.{_objectCounter++:D3}";
        var node = GeometryOps.CreatePrefabNode(type, label);
        if (_heroNode != null || _sceneNodes.Any(n => !n.IsPedestal)) node.Position = new Vec3(0.95f, 0f, 0f);
        _sceneNodes.Add(node);
        SelectNode(node);
        RefreshOutliner();
        RefreshSceneTelemetry();
        ShowToast($"Created {label}");
    }

    private void OpenAiDialog_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new AiGenerateDialog { Owner = this };
        ThemeManager.Apply(_themeConfig, dlg, persist: false);
        if (dlg.ShowDialog() != true || dlg.ResultGlbBytes == null) return;
        try
        {
            PushUndoSnapshot();
            string name = $"{dlg.ResultName}.{_objectCounter++:D3}";
            var node = ModelIO.ImportGlbBytes(dlg.ResultGlbBytes, name);
            GeometryOps.InitModifierBaseData(node);
            var (bMin, _) = node.ComputeWorldBounds();
            node.Position += new Vec3(0f, -bMin.Y, 0f);
            _sceneNodes.Add(node);
            SelectNode(node);
            RefreshOutliner();
            RefreshSceneTelemetry();
            ShowToast($"Loaded {name}");
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Failed to load AI .GLB:\n{ex.Message}", "Animax 3D Studio", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void Duplicate_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null || _selectedNode.IsPedestal || _selectedNode == _heroNode)
        {
            ShowToast("Select a prop/light to duplicate");
            return;
        }
        PushUndoSnapshot();
        var copy = _selectedNode.CloneDeep(preserveId: false);
        copy.Name = $"{_selectedNode.Name}_Copy";
        copy.Position += new Vec3(0.45f, 0f, 0f);
        GeometryOps.InitModifierBaseData(copy);
        _sceneNodes.Add(copy);
        SelectNode(copy);
        RefreshOutliner();
        RefreshSceneTelemetry();
        ShowToast($"Duplicated {copy.Name}");
    }

    private void Delete_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null || _selectedNode == _heroNode || _selectedNode.IsPedestal)
        {
            ShowToast("Protected object cannot be deleted");
            return;
        }
        PushUndoSnapshot();
        var target = _selectedNode;
        ViewportHost.ReleaseNodeGpu(target);
        _sceneNodes.Remove(target);
        SelectNode(_sceneNodes.FirstOrDefault());
        RefreshOutliner();
        RefreshSceneTelemetry();
        ShowToast($"Deleted {target.Name}");
    }

    // ==================== EDIT MODE ====================
    private void ToggleEditMode_Click(object sender, RoutedEventArgs e)
    {
        if (!ViewportHost.EditMode)
        {
            if (_selectedNode == null || _selectedNode.IsPointLight || _selectedNode.Parts.Count != 1)
            {
                ShowToast("Select a single primitive mesh for Edit Mode");
                return;
            }
            if (_selectedNode.TotalVertices > GeometryOps.MaxEditVertices)
            {
                ShowToast($"Edit Mode limit ≤ {GeometryOps.MaxEditVertices:N0} verts");
                return;
            }
            ViewportHost.EditMode = true;
            ViewportHost.EditTargetNode = _selectedNode;
            ViewportHost.VertexHandles.Clear();
            ViewportHost.VertexHandles.AddRange(GeometryOps.BuildVertexClusters(_selectedNode));
            ViewportHost.SelectedVertexHandle = ViewportHost.VertexHandles.FirstOrDefault();
            BtnModeToggle.Content = "EDT";
            BtnModeToggle.Style = (Style)FindResource("AccentBtn");
            ShowToast($"Edit Mode: {ViewportHost.VertexHandles.Count} vertex clusters");
        }
        else
        {
            ExitEditMode();
        }
        UpdateStatusBar();
    }

    private void ExitEditMode()
    {
        if (!ViewportHost.EditMode) return;
        if (ViewportHost.EditTargetNode != null)
        {
            GeometryOps.InitModifierBaseData(ViewportHost.EditTargetNode);
            _topoCache.Remove(ViewportHost.EditTargetNode.Id);
        }
        ViewportHost.EditMode = false;
        ViewportHost.EditTargetNode = null;
        ViewportHost.VertexHandles.Clear();
        ViewportHost.SelectedVertexHandle = null;
        BtnModeToggle.Content = "OBJ";
        BtnModeToggle.Style = (Style)FindResource("ToolRailBtn");
        BtnModeToggle.Width = 34; BtnModeToggle.Height = 32;
        UpdateStatusBar();
    }

    // ==================== TRANSFORM / MATERIAL / MODIFIERS / LOD ====================
    private void SyncTransformInputs()
    {
        _suppressUiEvents = true;
        if (_selectedNode != null)
        {
            PosX.Text = _selectedNode.Position.X.ToString("F2", CultureInfo.InvariantCulture);
            PosY.Text = _selectedNode.Position.Y.ToString("F2", CultureInfo.InvariantCulture);
            PosZ.Text = _selectedNode.Position.Z.ToString("F2", CultureInfo.InvariantCulture);
            RotX.Text = _selectedNode.RotationDeg.X.ToString("F1", CultureInfo.InvariantCulture);
            RotY.Text = _selectedNode.RotationDeg.Y.ToString("F1", CultureInfo.InvariantCulture);
            RotZ.Text = _selectedNode.RotationDeg.Z.ToString("F1", CultureInfo.InvariantCulture);
            SclX.Text = _selectedNode.Scale.X.ToString("F2", CultureInfo.InvariantCulture);
            SclY.Text = _selectedNode.Scale.Y.ToString("F2", CultureInfo.InvariantCulture);
            SclZ.Text = _selectedNode.Scale.Z.ToString("F2", CultureInfo.InvariantCulture);
        }
        _suppressUiEvents = false;
    }

    private void TransformInput_KeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter) TransformInput_Commit(sender, e);
    }

    private void TransformInput_Commit(object sender, RoutedEventArgs e)
    {
        if (_suppressUiEvents || _selectedNode == null) return;
        PushUndoSnapshot();
        _selectedNode.Position = new Vec3(ParseF(PosX.Text), ParseF(PosY.Text), ParseF(PosZ.Text));
        _selectedNode.RotationDeg = new Vec3(ParseF(RotX.Text), ParseF(RotY.Text), ParseF(RotZ.Text));
        _selectedNode.Scale = new Vec3(MathF.Max(0.01f, ParseF(SclX.Text, 1f)), MathF.Max(0.01f, ParseF(SclY.Text, 1f)), MathF.Max(0.01f, ParseF(SclZ.Text, 1f)));
        _topoCache.Remove(_selectedNode.Id);
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();
    }

    private void ResetTransform_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        PushUndoSnapshot();
        if (_selectedNode == _heroNode) ModelIO.NormalizeHeroCharacter(_selectedNode);
        else
        {
            _selectedNode.Position = _selectedNode.IsPedestal ? new Vec3(0, -0.041f, 0) : Vec3.Zero;
            _selectedNode.RotationDeg = Vec3.Zero;
            _selectedNode.Scale = Vec3.One;
        }
        SyncTransformInputs();
        RefreshSceneTelemetry();
    }

    private void SnapFloor_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        PushUndoSnapshot();
        var (bMin, _) = _selectedNode.ComputeWorldBounds();
        _selectedNode.Position += new Vec3(0f, -bMin.Y, 0f);
        SyncTransformInputs();
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();
    }

    private void SaveBookmark_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button { Tag: string s } || !int.TryParse(s, out int idx)) return;
        var (pos, target) = ViewportHost.GetCameraState();
        _bookmarks[idx] = new CameraBookmark { Position = pos, Target = target, Label = $"View {idx + 1}" };
        UpdateBookmarkLabels();
        ShowToast($"Saved Camera Bookmark {idx + 1}");
    }

    private void LoadBookmark_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button { Tag: string s } || !int.TryParse(s, out int idx)) return;
        var bm = _bookmarks[idx];
        if (bm == null) { ShowToast($"Bookmark {idx + 1} empty"); return; }
        ViewportHost.SetCameraState(bm.Position, bm.Target);
    }

    private void UpdateBookmarkLabels()
    {
        string empty = LocalizationService.T(_lang, "emptySlot");
        BtnBmLoad0.Content = _bookmarks[0] != null ? "Go Slot 1" : $"Slot 1: {empty}";
        BtnBmLoad1.Content = _bookmarks[1] != null ? "Go Slot 2" : $"Slot 2: {empty}";
        BtnBmLoad2.Content = _bookmarks[2] != null ? "Go Slot 3" : $"Slot 3: {empty}";
    }

    private void SyncMaterialInputs()
    {
        _suppressUiEvents = true;
        var mat = _selectedNode?.Parts.FirstOrDefault()?.Material;
        if (mat != null)
        {
            Color c = Color.FromRgb(
                (byte)Math.Clamp((int)MathF.Round(mat.BaseColor.X * 255f), 0, 255),
                (byte)Math.Clamp((int)MathF.Round(mat.BaseColor.Y * 255f), 0, 255),
                (byte)Math.Clamp((int)MathF.Round(mat.BaseColor.Z * 255f), 0, 255));
            TxtMatColor.Text = ThemeManager.ToHex(c);
            MatColorPreview.Background = new SolidColorBrush(c);
            SldRoughness.IsEnabled = true;
            SldMetallic.IsEnabled = true;
            SldRoughness.Value = mat.Roughness;
            SldMetallic.Value = mat.Metallic;
            SldEmissive.Value = MathF.Max(mat.Emissive.X, MathF.Max(mat.Emissive.Y, mat.Emissive.Z));
        }
        else if (_selectedNode?.IsPointLight == true)
        {
            Color c = Color.FromRgb(
                (byte)Math.Clamp((int)MathF.Round(_selectedNode.LightColor.X * 255f), 0, 255),
                (byte)Math.Clamp((int)MathF.Round(_selectedNode.LightColor.Y * 255f), 0, 255),
                (byte)Math.Clamp((int)MathF.Round(_selectedNode.LightColor.Z * 255f), 0, 255));
            TxtMatColor.Text = ThemeManager.ToHex(c);
            MatColorPreview.Background = new SolidColorBrush(c);
            SldRoughness.IsEnabled = false;
            SldMetallic.IsEnabled = false;
            SldEmissive.Value = Math.Clamp(_selectedNode.LightIntensity / 2.5f, SldEmissive.Minimum, SldEmissive.Maximum);
        }
        _suppressUiEvents = false;
    }

    private void MatColor_Changed(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents || _selectedNode == null || TxtMatColor.Text.Trim().Length != 7) return;
        Color col = ThemeManager.ParseColor(TxtMatColor.Text, "#9CA3B8");
        MatColorPreview.Background = new SolidColorBrush(col);
        var v = new Vec3(col.R / 255f, col.G / 255f, col.B / 255f);
        if (_selectedNode.IsPointLight) _selectedNode.LightColor = v;
        else foreach (var p in _selectedNode.Parts) p.Material.BaseColor = v;
    }

    private void MatSlider_Changed(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_suppressUiEvents || _selectedNode == null) return;
        if (_selectedNode.IsPointLight)
        {
            if (sender == SldEmissive) _selectedNode.LightIntensity = (float)(SldEmissive.Value * 2.5);
            return;
        }
        foreach (var p in _selectedNode.Parts)
        {
            if (sender == SldRoughness) p.Material.Roughness = (float)SldRoughness.Value;
            else if (sender == SldMetallic) p.Material.Metallic = (float)SldMetallic.Value;
            else if (sender == SldEmissive) p.Material.Emissive = p.Material.BaseColor * (float)SldEmissive.Value;
        }
    }

    private void ResetMaterial_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        foreach (var p in _selectedNode.Parts) p.Material.RestoreOriginals();
        SyncMaterialInputs();
        ShowToast("Materials restored to original");
    }

    private void PbrPreset_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null || _selectedNode.IsPointLight || sender is not Button { Tag: string key }) return;
        foreach (var p in _selectedNode.Parts)
        {
            switch (key)
            {
                case "metal":
                    p.Material.Roughness = 0.24f; p.Material.Metallic = 0.92f; p.Material.Emissive = Vec3.Zero; break;
                case "ceramic":
                    p.Material.Roughness = 0.12f; p.Material.Metallic = 0.05f; p.Material.Emissive = Vec3.Zero; break;
                case "neon":
                    p.Material.Roughness = 0.35f; p.Material.Metallic = 0f; p.Material.Emissive = p.Material.BaseColor * 1.4f; break;
                default:
                    p.Material.Roughness = 0.85f; p.Material.Metallic = 0f; p.Material.Emissive = Vec3.Zero; break;
            }
        }
        SyncMaterialInputs();
        ShowToast($"Applied {key} PBR preset");
    }

    private void MatCap_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string key } && Enum.TryParse<MatCapPreset>(key, out var preset))
        {
            ViewportHost.MatCap = preset;
            SetShadingMode(ShadingMode.MatCap);
        }
    }

    private void LoadTextureGallery()
    {
        string texDir = Path.Combine(_projectRootDir, "textures");
        if (!Directory.Exists(texDir)) return;
        TextureGallery.Children.Clear();
        foreach (var file in Directory.GetFiles(texDir, "*.png").OrderBy(f => f))
        {
            try
            {
                var bmp = new BitmapImage();
                bmp.BeginInit();
                bmp.UriSource = new Uri(file, UriKind.Absolute);
                bmp.DecodePixelWidth = 128;
                bmp.CacheOption = BitmapCacheOption.OnLoad;
                bmp.EndInit();

                var card = new Border
                {
                    Width = 86,
                    Margin = new Thickness(3),
                    Padding = new Thickness(4),
                    CornerRadius = new CornerRadius(5),
                    Background = (Brush)Application.Current.Resources["BgBrush"],
                    BorderBrush = (Brush)Application.Current.Resources["BorderBrushTheme"],
                    BorderThickness = new Thickness(1)
                };
                var sp = new StackPanel();
                sp.Children.Add(new Image { Source = bmp, Width = 76, Height = 76, Stretch = Stretch.UniformToFill });
                sp.Children.Add(new TextBlock
                {
                    Text = Path.GetFileNameWithoutExtension(file),
                    FontSize = 9.5,
                    TextTrimming = TextTrimming.CharacterEllipsis,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    Margin = new Thickness(0, 3, 0, 0)
                });
                card.Child = sp;
                TextureGallery.Children.Add(card);
            }
            catch { /* ignore unreadable texture thumbnail */ }
        }
    }

    private void SyncModifierInputs()
    {
        _suppressUiEvents = true;
        bool ok = GeometryOps.CanUseModifiers(_selectedNode);
        SldTwist.IsEnabled = SldTaper.IsEnabled = SldNoise.IsEnabled = SldSpherify.IsEnabled = ok;
        BtnModApply.IsEnabled = BtnModReset.IsEnabled = ok;
        if (ok && _selectedNode!.Modifiers != null)
        {
            SldTwist.Value = _selectedNode.Modifiers.Twist;
            SldTaper.Value = _selectedNode.Modifiers.Taper;
            SldNoise.Value = _selectedNode.Modifiers.Noise;
            SldSpherify.Value = _selectedNode.Modifiers.Spherify;
            TxtModNote.Text = $"Modifiers active for \"{_selectedNode.Name}\".";
        }
        else
        {
            SldTwist.Value = SldTaper.Value = SldNoise.Value = SldSpherify.Value = 0;
            TxtModNote.Text = "Select a primitive mesh (≤ 15,000 verts) for Twist/Taper/Noise/Spherify.";
        }
        _suppressUiEvents = false;
    }

    private void ModSlider_Changed(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_suppressUiEvents || !GeometryOps.CanUseModifiers(_selectedNode)) return;
        var m = _selectedNode!.Modifiers!;
        m.Twist = (float)SldTwist.Value;
        m.Taper = (float)SldTaper.Value;
        m.Noise = (float)SldNoise.Value;
        m.Spherify = (float)SldSpherify.Value;
        GeometryOps.ApplyModifiers(_selectedNode);
        _topoCache.Remove(_selectedNode.Id);
        RefreshSceneTelemetry();
    }

    private void ModApply_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        GeometryOps.InitModifierBaseData(_selectedNode);
        SyncModifierInputs();
        ShowToast("Modifiers baked into geometry");
    }

    private void ModReset_Click(object sender, RoutedEventArgs e)
    {
        if (!GeometryOps.CanUseModifiers(_selectedNode)) return;
        _selectedNode!.Modifiers!.Twist = _selectedNode.Modifiers.Taper = _selectedNode.Modifiers.Noise = _selectedNode.Modifiers.Spherify = 0;
        GeometryOps.ApplyModifiers(_selectedNode);
        _topoCache.Remove(_selectedNode.Id);
        SyncModifierInputs();
        RefreshSceneTelemetry();
    }

    private void LodSlider_Changed(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (TxtLodRatio != null)
            TxtLodRatio.Text = $"Target Poly Ratio: {Math.Round(SldLodRatio.Value * 100)}%";
    }

    private void Decimate_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null || _selectedNode.IsPointLight) { ShowToast("Select a mesh first"); return; }
        PushUndoSnapshot();
        int done = GeometryOps.DecimateNode(_selectedNode, (float)SldLodRatio.Value);
        if (done > 0)
        {
            _topoCache.Remove(_selectedNode.Id);
            RefreshSceneTelemetry();
            RefreshEngineAuditAndCode();
            ShowToast($"LOD applied ({Math.Round(SldLodRatio.Value * 100)}%)");
        }
    }

    private void RestoreLod_Click(object sender, RoutedEventArgs e)
    {
        if (_selectedNode == null) return;
        PushUndoSnapshot();
        int restored = GeometryOps.RestoreOriginalLod(_selectedNode);
        if (restored > 0)
        {
            _topoCache.Remove(_selectedNode.Id);
            RefreshSceneTelemetry();
            RefreshEngineAuditAndCode();
            ShowToast("Original geometry restored");
        }
        else ShowToast("Already at original resolution");
    }

    private void SoftRadius_Changed(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (!IsLoaded) return;
        float r = (float)SldSoftRadius.Value;
        ViewportHost.EditSoftRadius = r;
        TxtSoftRadius.Text = $"Edit Soft Radius: {r:F2}m";
    }

    private void RunNativeMeshEdit(Func<SceneNode, bool> op, string okMsg, string failMsg)
    {
        if (_selectedNode == null || _selectedNode.IsPointLight)
        {
            ShowToast("Select a mesh object first");
            return;
        }
        if (ViewportHost.EditMode) ExitEditMode();
        var prevSnapshot = _sceneNodes.ConvertAll(n => n.CloneDeep());
        if (!op(_selectedNode)) { ShowToast(failMsg); return; }
        _undoStack.Add(prevSnapshot);
        if (_undoStack.Count > 30) _undoStack.RemoveAt(0);
        _redoStack.Clear();
        _topoCache.Remove(_selectedNode.Id);
        SyncTransformInputs();
        SyncModifierInputs();
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();
        ShowToast(okMsg);
    }

    private void AutoBoxUv_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(n => GeometryOps.AutoBoxUvNode(n, 1.0f), "Applied Auto Box UV Projection", "Select a mesh first");

    private void ApplyPose_Click(object sender, RoutedEventArgs e)
    {
        string poseKey = (CmbHumanoidPose.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "apose";
        RunNativeMeshEdit(n => GeometryOps.ApplyHumanoidPose(n, poseKey), $"Applied {poseKey.ToUpper()} pose", "Select a Humanoid Blockout first");
    }

    private void JoinNextMesh_Click(object sender, RoutedEventArgs e) => RunKitbashNative("join");
    private void CsgUnion_Click(object sender, RoutedEventArgs e) => RunKitbashNative("union");
    private void CsgSubtract_Click(object sender, RoutedEventArgs e) => RunKitbashNative("subtract");

    private void RunKitbashNative(string kind)
    {
        var nodeA = _selectedNode;
        var nodeB = _sceneNodes.FirstOrDefault(n => n != nodeA && !n.IsPointLight && !n.IsPedestal);
        if (nodeA == null || nodeA.IsPointLight || nodeB == null)
        {
            ShowToast("Need at least two non-pedestal mesh objects in scene");
            return;
        }
        try
        {
            PushUndoSnapshot();
            string name = $"{kind.ToUpperInvariant()}_{_objectCounter++:D3}";
            SceneNode created = kind == "join"
                ? GeometryOps.JoinNodes(new[] { nodeA, nodeB }, name)
                : CsgOps.PerformBoolean(nodeA, nodeB, kind, name);
            _sceneNodes.Add(created);
            SelectNode(created);
            RefreshOutliner();
            RefreshSceneTelemetry();
            RefreshEngineAuditAndCode();
            ShowToast($"Created {created.Name}");
        }
        catch (Exception ex)
        {
            ShowToast($"Kitbash error: {ex.Message}");
        }
    }

    private void Subdivide_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(GeometryOps.SubdivideNode, "Subdivided (1→4)", "Subdivide limit ≤ 25,000 triangles");

    private void SmoothMesh_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(n => GeometryOps.LaplacianSmoothNode(n, 0.45f), "Applied Laplacian Smooth", "Smooth limit ≤ 45,000 vertices");

    private void MirrorX_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(GeometryOps.MirrorNodeX, "Mirrored geometry on X", "Cannot mirror this object");

    private void FlipNormals_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(GeometryOps.FlipNormalsNode, "Flipped triangle normals", "Cannot flip normals");

    private void CenterPivot_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(GeometryOps.CenterPivotNode, "Centered pivot to bounds", "Cannot center pivot");

    private void NormalizeScale_Click(object sender, RoutedEventArgs e)
        => RunNativeMeshEdit(n => GeometryOps.NormalizeScale(n, 1.70f), "Normalized height to 1.70m", "Cannot normalize scale");

    // ==================== SHADING, CAMERA, WORLD & ENGINE ====================
    private void Shading_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string s } && Enum.TryParse<ShadingMode>(s, out var mode))
            SetShadingMode(mode);
    }

    private void SetShadingMode(ShadingMode mode)
    {
        ViewportHost.Shading = mode;
        foreach (Button b in ShadingPanel.Children)
        {
            bool active = string.Equals(b.Tag?.ToString(), mode.ToString(), StringComparison.OrdinalIgnoreCase);
            b.Style = (Style)FindResource(active ? "AccentBtn" : "FlatBtn");
            if (!active) b.BorderThickness = new Thickness(0);
        }
    }

    private void CamPreset_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string preset }) ViewportHost.ApplyCameraPreset(preset);
    }

    private void QuadView_Click(object sender, RoutedEventArgs e)
    {
        ViewportHost.QuadView = !ViewportHost.QuadView;
        BtnQuadView.Style = (Style)FindResource(ViewportHost.QuadView ? "AccentBtn" : "FlatBtn");
        if (!ViewportHost.QuadView) BtnQuadView.BorderThickness = new Thickness(0);
    }

    private void Tool_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string t } && Enum.TryParse<TransformTool>(t, out var tool))
            SetTransformTool(tool);
    }

    private void SetTransformTool(TransformTool tool)
    {
        ViewportHost.ActiveTool = tool;
        BtnToolMove.Style = (Style)FindResource(tool == TransformTool.Translate ? "AccentBtn" : "ToolRailBtn");
        BtnToolRot.Style = (Style)FindResource(tool == TransformTool.Rotate ? "AccentBtn" : "ToolRailBtn");
        BtnToolScale.Style = (Style)FindResource(tool == TransformTool.Scale ? "AccentBtn" : "ToolRailBtn");
        BtnToolMove.Width = BtnToolRot.Width = BtnToolScale.Width = 34;
        BtnToolMove.Height = BtnToolRot.Height = BtnToolScale.Height = 32;
    }

    private void Frame_Click(object sender, RoutedEventArgs e) => ViewportHost.FrameNode(_selectedNode);

    private void Snap_Click(object sender, RoutedEventArgs e)
    {
        ViewportHost.SnapEnabled = !ViewportHost.SnapEnabled;
        BtnSnap.Style = (Style)FindResource(ViewportHost.SnapEnabled ? "AccentBtn" : "ToolRailBtn");
        BtnSnap.Width = 34; BtnSnap.Height = 32;
    }

    private void Bounds_Click(object sender, RoutedEventArgs e)
    {
        ViewportHost.ShowBounds = !ViewportHost.ShowBounds;
        BtnBounds.Style = (Style)FindResource(ViewportHost.ShowBounds ? "AccentBtn" : "ToolRailBtn");
        BtnBounds.Width = 34; BtnBounds.Height = 32;
    }

    private void Ruler_Click(object sender, RoutedEventArgs e)
    {
        ViewportHost.ShowRuler = !ViewportHost.ShowRuler;
        BtnRuler.Style = (Style)FindResource(ViewportHost.ShowRuler ? "AccentBtn" : "ToolRailBtn");
        BtnRuler.Width = 34; BtnRuler.Height = 32;
    }

    private void StageCheck_Changed(object sender, RoutedEventArgs e)
    {
        if (!IsLoaded) return;
        if (_pedestalNode != null) _pedestalNode.Visible = ChkPedestal.IsChecked == true;
        ViewportHost.ShowGrid = ChkGrid.IsChecked == true;
        ViewportHost.WireOverlay = ChkWireOverlay.IsChecked == true;
        ViewportHost.Turntable = ChkTurntable.IsChecked == true;
        RefreshOutliner();
        RefreshSceneTelemetry();
    }

    private void TurntableSpeed_Changed(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (IsLoaded) ViewportHost.TurntableSpeed = (float)SldTurntableSpeed.Value;
    }

    private void Eco_Changed(object sender, RoutedEventArgs e)
    {
        if (IsLoaded) ViewportHost.EcoMode = ChkEco.IsChecked == true;
    }

    private void ShadowCheck_Changed(object sender, RoutedEventArgs e)
    {
        if (IsLoaded) ViewportHost.ShadowsEnabled = ChkShadows.IsChecked == true;
    }

    private void LightPreset_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string p } && Enum.TryParse<LightingPreset>(p, out var preset))
            ApplyLightingPreset(preset);
    }

    private void ApplyLightingPreset(LightingPreset preset)
    {
        switch (preset)
        {
            case LightingPreset.Warm:
                ViewportHost.KeyColor = new Vec3(1f, 0.85f, 0.68f);
                ViewportHost.FillColor = new Vec3(0.95f, 0.75f, 0.55f);
                ViewportHost.BackgroundColor = new Vec3(0.14f, 0.11f, 0.09f);
                break;
            case LightingPreset.Cyber:
                ViewportHost.KeyColor = new Vec3(0.45f, 0.92f, 1.0f);
                ViewportHost.FillColor = new Vec3(0.95f, 0.32f, 0.85f);
                ViewportHost.BackgroundColor = new Vec3(0.06f, 0.08f, 0.14f);
                break;
            case LightingPreset.Contrast:
                ViewportHost.KeyColor = new Vec3(1f, 1f, 1f);
                ViewportHost.FillColor = new Vec3(0.32f, 0.42f, 0.58f);
                ViewportHost.BackgroundColor = new Vec3(0.06f, 0.06f, 0.07f);
                break;
            case LightingPreset.Sunset:
                ViewportHost.KeyColor = new Vec3(1f, 0.65f, 0.42f);
                ViewportHost.FillColor = new Vec3(0.55f, 0.48f, 0.85f);
                ViewportHost.BackgroundColor = new Vec3(0.16f, 0.10f, 0.12f);
                break;
            default:
                ViewportHost.KeyColor = new Vec3(1f, 0.96f, 0.92f);
                ViewportHost.FillColor = new Vec3(0.68f, 0.80f, 1.0f);
                ViewportHost.BackgroundColor = new Vec3(0.106f, 0.106f, 0.125f);
                break;
        }
        _suppressUiEvents = true;
        var c = Color.FromRgb((byte)(ViewportHost.BackgroundColor.X * 255), (byte)(ViewportHost.BackgroundColor.Y * 255), (byte)(ViewportHost.BackgroundColor.Z * 255));
        TxtWorldBg.Text = ThemeManager.ToHex(c);
        _suppressUiEvents = false;
    }

    private void WorldSlider_Changed(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (!IsLoaded) return;
        ViewportHost.Exposure = (float)SldExposure.Value;
        ViewportHost.EnvIntensity = (float)SldEnv.Value;
        ViewportHost.HemiIntensity = (float)SldAmbient.Value;
        ViewportHost.KeyIntensity = (float)SldSun.Value;
    }

    private void WorldBg_Changed(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents || !IsLoaded || TxtWorldBg.Text.Trim().Length != 7) return;
        Color c = ThemeManager.ParseColor(TxtWorldBg.Text, "#1B1B20");
        ViewportHost.BackgroundColor = new Vec3(c.R / 255f, c.G / 255f, c.B / 255f);
    }

    private void EngineProfile_Changed(object sender, SelectionChangedEventArgs e) => RefreshEngineAuditAndCode();
    private void CodeLang_Changed(object sender, SelectionChangedEventArgs e) => RefreshEngineAuditAndCode();

    private void RefreshEngineAuditAndCode()
    {
        if (!IsLoaded || AuditResultsPanel == null || TxtCodeBridge == null) return;
        string profKey = (CmbEngineProfile.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "unity";
        var items = CodeBridgeService.EvaluateCompatibility(_selectedNode, profKey, _lang);

        AuditResultsPanel.Children.Clear();
        foreach (var item in items)
        {
            string brushKey = item.Status == "ok" ? "OkBrush" : (item.Status == "error" ? "DangerBrush" : "AccentHoverBrush");
            AuditResultsPanel.Children.Add(new TextBlock
            {
                Text = $"• {item.Message}",
                Foreground = (Brush)Application.Current.Resources[brushKey],
                TextWrapping = TextWrapping.Wrap,
                FontSize = 11,
                Margin = new Thickness(0, 2, 0, 2)
            });
        }

        string codeKey = (CmbCodeLang.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "unity";
        TxtCodeBridge.Text = CodeBridgeService.GenerateCode(codeKey, _selectedNode, _activeCharacterFile);
    }

    private void CopyCode_Click(object sender, RoutedEventArgs e)
    {
        Clipboard.SetText(TxtCodeBridge.Text);
        ShowToast("Copied snippet to Clipboard");
    }

    // ==================== FILE I/O & DIALOGS ====================
    private void NewStarterScene_Click(object sender, RoutedEventArgs e)
    {
        foreach (var n in _sceneNodes.Where(n => !n.IsPedestal).ToList())
        {
            ViewportHost.ReleaseNodeGpu(n);
            _sceneNodes.Remove(n);
        }
        _heroNode = null;
        _activeCharacterFile = "animax_asset.glb";
        var starter = GeometryOps.CreatePrefabNode("humanoid", $"Starter_Humanoid.{_objectCounter++:D3}");
        _sceneNodes.Add(starter);
        SelectNode(starter);
        RefreshOutliner();
        RefreshSceneTelemetry();
        RefreshEngineAuditAndCode();
        ShowToast("Created starter Humanoid scene");
    }

    private void Import3D_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new OpenFileDialog { Filter = ModelIO.SupportedOpenFilter, InitialDirectory = _projectRootDir };
        if (dlg.ShowDialog(this) == true) ImportExternalFile(dlg.FileName);
    }

    private void OnViewportFilesDropped(string[] files)
    {
        Dispatcher.Invoke(() =>
        {
            foreach (var f in files)
            {
                if (f.EndsWith(".json", StringComparison.OrdinalIgnoreCase)) LoadSetupJsonPath(f);
                else ImportExternalFile(f);
            }
        });
    }

    private void ImportExternalFile(string filePath)
    {
        try
        {
            var node = ModelIO.ImportFile(filePath);
            GeometryOps.InitModifierBaseData(node);
            _sceneNodes.Add(node);
            SelectNode(node);
            RefreshOutliner();
            RefreshSceneTelemetry();
            ViewportHost.FrameNode(node);
            ShowToast($"Imported {node.Name} ({node.TotalTriangles:N0} tris)");
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Import error:\n{ex.Message}", "Import Error", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private IEnumerable<SceneNode> GetExportNodes()
        => _selectedNode != null && !_selectedNode.IsPointLight ? new[] { _selectedNode } : _sceneNodes.Where(n => n.Visible && !n.IsPedestal && !n.IsPointLight);

    private void ExportGlb_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "glTF Binary (*.glb)|*.glb", FileName = "animax_export.glb" };
        if (dlg.ShowDialog(this) == true) { ModelIO.ExportGlb(GetExportNodes(), dlg.FileName); ShowToast("Exported .GLB"); }
    }

    private void ExportObj_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "Wavefront OBJ (*.obj)|*.obj", FileName = "animax_export.obj" };
        if (dlg.ShowDialog(this) == true) { ModelIO.ExportObj(GetExportNodes(), dlg.FileName); ShowToast("Exported .OBJ"); }
    }

    private void ExportStl_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "Binary STL (*.stl)|*.stl", FileName = "animax_export.stl" };
        if (dlg.ShowDialog(this) == true) { ModelIO.ExportStlBinary(GetExportNodes(), dlg.FileName); ShowToast("Exported .STL"); }
    }

    private void ExportPly_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "Stanford PLY (*.ply)|*.ply", FileName = "animax_export.ply" };
        if (dlg.ShowDialog(this) == true) { ModelIO.ExportPly(GetExportNodes(), dlg.FileName); ShowToast("Exported .PLY"); }
    }

    private void CapturePng_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "PNG Image (*.png)|*.png", FileName = "animax_render.png" };
        if (dlg.ShowDialog(this) == true) { ViewportHost.CapturePng(dlg.FileName); ShowToast("Saved PNG Snapshot"); }
    }

    private void CaptureSheet_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "PNG Sheet (*.png)|*.png", FileName = "animax_4in1_sheet.png" };
        if (dlg.ShowDialog(this) == true) { ViewportHost.CaptureFourInOneModelSheet(dlg.FileName); ShowToast("Saved 4-in-1 Model Sheet"); }
    }

    private void SaveSetupJson_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new SaveFileDialog { Filter = "Studio Setup JSON (*.json)|*.json", FileName = "animax_studio_setup.json" };
        if (dlg.ShowDialog(this) != true) return;
        var (camPos, camTgt) = ViewportHost.GetCameraState();
        var payload = new
        {
            version = "native-1.0",
            activeCharacterFile = _activeCharacterFile,
            shading = ViewportHost.Shading.ToString(),
            exposure = ViewportHost.Exposure,
            envIntensity = ViewportHost.EnvIntensity,
            hemiIntensity = ViewportHost.HemiIntensity,
            keyIntensity = ViewportHost.KeyIntensity,
            uiTheme = _themeConfig,
            cameraPos = new[] { camPos.X, camPos.Y, camPos.Z },
            cameraTarget = new[] { camTgt.X, camTgt.Y, camTgt.Z },
        };
        File.WriteAllText(dlg.FileName, JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true }));
        ShowToast("Saved Studio Setup JSON");
    }

    private void LoadSetupJson_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new OpenFileDialog { Filter = "Studio Setup JSON (*.json)|*.json" };
        if (dlg.ShowDialog(this) == true) LoadSetupJsonPath(dlg.FileName);
    }

    private void LoadSetupJsonPath(string path)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            var root = doc.RootElement;
            if (root.TryGetProperty("shading", out var sh) && Enum.TryParse<ShadingMode>(sh.GetString(), out var mode))
                SetShadingMode(mode);
            if (root.TryGetProperty("exposure", out var ex)) SldExposure.Value = ex.GetDouble();
            if (root.TryGetProperty("envIntensity", out var env)) SldEnv.Value = env.GetDouble();
            if (root.TryGetProperty("hemiIntensity", out var hem)) SldAmbient.Value = hem.GetDouble();
            if (root.TryGetProperty("keyIntensity", out var key)) SldSun.Value = key.GetDouble();
            if (root.TryGetProperty("uiTheme", out var th))
            {
                var cfg = JsonSerializer.Deserialize<UiThemeConfig>(th.GetRawText());
                if (cfg != null)
                {
                    _themeConfig = cfg;
                    ThemeManager.Apply(_themeConfig, this);
                }
            }
            if (root.TryGetProperty("cameraPos", out var cp) && root.TryGetProperty("cameraTarget", out var ct))
            {
                ViewportHost.SetCameraState(
                    new Vec3(cp[0].GetSingle(), cp[1].GetSingle(), cp[2].GetSingle()),
                    new Vec3(ct[0].GetSingle(), ct[1].GetSingle(), ct[2].GetSingle()));
            }
            ShowToast("Loaded Studio Setup JSON");
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Invalid JSON:\n{ex.Message}", "Error", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    // ==================== THEME, I18N & KEYBOARD ====================
    private void OpenTheme_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new ThemeDialog(_themeConfig, this, _lang) { Owner = this };
        dlg.ShowDialog();
    }

    private void Lang_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (!IsLoaded) return;
        string next = (CmbLang.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "id";
        ApplyLanguage(next);
    }

    private void ApplyLanguage(string lang)
    {
        _lang = lang;
        MenuFile.Header = LocalizationService.T(lang, "menu.file");
        MenuAdd.Header = LocalizationService.T(lang, "menu.add");
        TabTransform.Header = LocalizationService.T(lang, "tab.transform");
        TabMaterial.Header = LocalizationService.T(lang, "tab.material");
        TabStage.Header = LocalizationService.T(lang, "tab.stage");
        TabWorld.Header = LocalizationService.T(lang, "tab.world");
        TabCode.Header = LocalizationService.T(lang, "tab.code");
        LblOutliner.Text = LocalizationService.T(lang, "outliner").ToUpperInvariant();
        LblLoc.Text = LocalizationService.T(lang, "location");
        LblRot.Text = LocalizationService.T(lang, "rotation");
        LblScl.Text = LocalizationService.T(lang, "scale");
        BtnResetTf.Content = LocalizationService.T(lang, "resetTransform");
        BtnSnapFloor.Content = LocalizationService.T(lang, "snapFloor");
        LblBookmarks.Text = LocalizationService.T(lang, "bookmarks").ToUpperInvariant();
        LblDiag.Text = LocalizationService.T(lang, "diagnostics").ToUpperInvariant();
        LblBaseCol.Text = LocalizationService.T(lang, "baseColor");
        LblRough.Text = LocalizationService.T(lang, "roughness");
        LblMetal.Text = LocalizationService.T(lang, "metallic");
        LblEmis.Text = LocalizationService.T(lang, "emissive");
        BtnResetMat.Content = LocalizationService.T(lang, "resetMat");
        LblTextures.Text = LocalizationService.T(lang, "textures").ToUpperInvariant();
        ChkPedestal.Content = LocalizationService.T(lang, "pedestal");
        ChkGrid.Content = LocalizationService.T(lang, "grid");
        ChkWireOverlay.Content = LocalizationService.T(lang, "wireOverlay");
        ChkTurntable.Content = LocalizationService.T(lang, "turntable");
        LblModifiers.Text = LocalizationService.T(lang, "modifiers").ToUpperInvariant();
        BtnModApply.Content = LocalizationService.T(lang, "applyMod");
        BtnModReset.Content = LocalizationService.T(lang, "resetGeo");
        LblLod.Text = LocalizationService.T(lang, "lodTitle").ToUpperInvariant();
        BtnDecimate.Content = LocalizationService.T(lang, "decimate");
        BtnRestoreLod.Content = LocalizationService.T(lang, "restoreLod");
        LblWorldLights.Text = LocalizationService.T(lang, "worldLights");
        LblExp.Text = LocalizationService.T(lang, "exposure");
        LblEnv.Text = LocalizationService.T(lang, "envInt");
        LblAmb.Text = LocalizationService.T(lang, "ambientInt");
        LblSun.Text = LocalizationService.T(lang, "sunInt");
        LblBgCol.Text = LocalizationService.T(lang, "bgCol");
        LblEngineAudit.Text = LocalizationService.T(lang, "engineCheck");
        LblExport.Text = LocalizationService.T(lang, "exportAsset");
        LblCodeBridge.Text = LocalizationService.T(lang, "codeBridge");
        BtnCopyCode.Content = LocalizationService.T(lang, "copyCode");
        UpdateBookmarkLabels();
        RefreshEngineAuditAndCode();
    }

    private void MainWindow_KeyDown(object sender, KeyEventArgs e)
    {
        if (Keyboard.FocusedElement is TextBox) return;

        bool ctrl = (Keyboard.Modifiers & ModifierKeys.Control) != 0;
        bool shift = (Keyboard.Modifiers & ModifierKeys.Shift) != 0;

        if (ctrl && e.Key == Key.Z) { Undo_Click(sender, e); e.Handled = true; return; }
        if (ctrl && e.Key == Key.Y) { Redo_Click(sender, e); e.Handled = true; return; }
        if (shift && e.Key == Key.D) { Duplicate_Click(sender, e); e.Handled = true; return; }

        switch (e.Key)
        {
            case Key.G: SetTransformTool(TransformTool.Translate); break;
            case Key.R: SetTransformTool(TransformTool.Rotate); break;
            case Key.S: SetTransformTool(TransformTool.Scale); break;
            case Key.F: Frame_Click(sender, e); break;
            case Key.Tab: ToggleEditMode_Click(sender, e); e.Handled = true; break;
            case Key.X:
            case Key.Delete: Delete_Click(sender, e); break;
            case Key.D1: case Key.NumPad1: ViewportHost.ApplyCameraPreset("front"); break;
            case Key.D3: case Key.NumPad3: ViewportHost.ApplyCameraPreset("right"); break;
            case Key.D7: case Key.NumPad7: ViewportHost.ApplyCameraPreset("top"); break;
        }
    }

    private void ShowToast(string message) => TxtToast.Text = message;

    private static float ParseF(string s, float fallback = 0f)
        => float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out float v) ? v : fallback;
}
