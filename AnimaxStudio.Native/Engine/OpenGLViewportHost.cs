using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace AnimaxStudio.Native.Engine;

public sealed class OpenGLViewportHost : HwndHost
{
    private const string WindowClassName = "AnimaxOpenGLViewportClass";
    private static bool _classRegistered;
    private static Win32WndProc? _staticWndProcRef;

    private delegate IntPtr Win32WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left, Top, Right, Bottom;
    }

    [DllImport("user32.dll")]
    private static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

    private IntPtr _hwnd;
    private IntPtr _hdc;
    private IntPtr _hglrc;

    private const int ShadowMapSize = 2048;

    private uint _meshProgram;
    private uint _shadowProgram;
    private uint _shadowFbo;
    private uint _shadowDepthTex;
    private uint _lineProgram;
    private uint _lineVao;
    private uint _lineVbo;
    private uint _fallbackWhiteTex;
    private uint _fallbackNormalTex;
    private uint _fallbackMrTex;
    private MeshPart? _sphereProxyMesh;
    private Mat4 _lightSpaceMatrix = Mat4.Identity;

    // Cached Shader Uniform Locations (zero per-frame GL string lookups)
    private int _uShadowModel, _uShadowLightSpace;
    private int _uLineMvp;
    private int _uMeshModel, _uMeshView, _uMeshProj, _uMeshLightSpace, _uMeshCamPos;
    private int _uMeshShadingMode, _uMeshMatCap, _uMeshShadowsEnabled, _uMeshShadowMap;
    private int _uMeshExposure, _uMeshEnvInt, _uMeshHemiInt, _uMeshKeyDir, _uMeshKeyCol, _uMeshKeyInt, _uMeshFillDir, _uMeshFillCol;
    private int _uMeshLightCount, _uMeshWireTint, _uMeshBaseCol, _uMeshRough, _uMeshMetal, _uMeshEmissive;
    private int _uMeshHasDiff, _uMeshHasNorm, _uMeshHasMr, _uMeshDiffTex, _uMeshNormTex, _uMeshMrTex;
    private readonly int[] _uMeshLightPos = new int[4];
    private readonly int[] _uMeshLightCol = new int[4];
    private readonly int[] _uMeshLightInt = new int[4];

    private int _pixelWidth = 1024;
    private int _pixelHeight = 768;

    private readonly DispatcherTimer _ecoTimer;
    private bool _ecoMode;
    private bool _disposed;

    // Camera Orbit State
    private float _camYaw = 0.56f;
    private float _camPitch = 0.28f;
    private float _camDist = 2.65f;
    private Vec3 _camTarget = new(0f, 0.96f, 0f);

    // Camera Tween
    private bool _tweenActive;
    private float _tweenProgress;
    private float _twStartYaw, _twStartPitch, _twStartDist;
    private Vec3 _twStartTarget;
    private float _twEndYaw, _twEndPitch, _twEndDist;
    private Vec3 _twEndTarget;

    // Interaction State
    private enum DragMode { None, Orbit, Pan, GizmoAxis }
    private DragMode _dragMode = DragMode.None;
    private int _dragButton;
    private int _lastMouseX, _lastMouseY;
    private int _downMouseX, _downMouseY;
    private int _activeGizmoAxis = -1; // 0=X, 1=Y, 2=Z
    private Vec3 _dragStartPos, _dragStartRot, _dragStartScale;
    private Vec3 _dragStartVertexPos;

    // Frame Stats
    private int _frameCounter;
    private DateTime _lastFpsTime = DateTime.UtcNow;
    private DateTime _lastTickTime = DateTime.UtcNow;
    public int CurrentFps { get; private set; } = 60;
    public int LastDrawCalls { get; private set; }

    // Scene State Bound from MainWindow
    public IReadOnlyList<SceneNode> SceneNodes { get; set; } = Array.Empty<SceneNode>();
    public SceneNode? SelectedNode { get; set; }
    public bool EditMode { get; set; }
    public SceneNode? EditTargetNode { get; set; }
    public List<VertexClusterHandle> VertexHandles { get; } = new();
    public VertexClusterHandle? SelectedVertexHandle { get; set; }

    public ShadingMode Shading { get; set; } = ShadingMode.Pbr;
    public MatCapPreset MatCap { get; set; } = MatCapPreset.RedClay;
    public TransformTool ActiveTool { get; set; } = TransformTool.Translate;

    public bool ShowGrid { get; set; } = true;
    public bool ShowBounds { get; set; }
    public bool ShowRuler { get; set; }
    public bool WireOverlay { get; set; }
    public bool QuadView { get; set; }
    public bool SnapEnabled { get; set; }
    public bool ShadowsEnabled { get; set; } = true;
    public float EditSoftRadius { get; set; }
    public bool Turntable { get; set; }
    public float TurntableSpeed { get; set; } = 0.6f;

    public Vec3 BackgroundColor { get; set; } = new(0.106f, 0.106f, 0.125f);
    public float Exposure { get; set; } = 1.05f;
    public float EnvIntensity { get; set; } = 0.85f;
    public float HemiIntensity { get; set; } = 0.65f;
    public float KeyIntensity { get; set; } = 2.1f;
    public Vec3 KeyDirection { get; set; } = new Vec3(2.4f, 3.6f, 2.8f).Normalized();
    public Vec3 KeyColor { get; set; } = new(1.0f, 0.96f, 0.92f);
    public Vec3 FillColor { get; set; } = new(0.68f, 0.80f, 1.0f);

    public event Action<SceneNode?>? NodePicked;
    public event Action<VertexClusterHandle?>? VertexHandlePicked;
    public event Action? TransformChanged;
    public event Action? TransformCommitted;
    public event Action<string[]>? FilesDropped;
    public event Action<int, int>? StatsUpdated;
    public event Action<float>? TurntableTick;

    public OpenGLViewportHost()
    {
        _ecoTimer = new DispatcherTimer(DispatcherPriority.Render)
        {
            Interval = TimeSpan.FromMilliseconds(40)
        };
        _ecoTimer.Tick += (_, _) => RenderNow();
    }

    public bool EcoMode
    {
        get => _ecoMode;
        set
        {
            _ecoMode = value;
            UpdateLoopSubscription();
        }
    }

    private void UpdateLoopSubscription()
    {
        CompositionTarget.Rendering -= OnCompositionRendering;
        _ecoTimer.Stop();
        if (_disposed || _hglrc == IntPtr.Zero) return;
        if (_ecoMode) _ecoTimer.Start();
        else CompositionTarget.Rendering += OnCompositionRendering;
    }

    private void OnCompositionRendering(object? sender, EventArgs e) => RenderNow();

    protected override HandleRef BuildWindowCore(HandleRef hwndParent)
    {
        IntPtr hInstance = Win32.GetModuleHandle(null);

        if (!_classRegistered)
        {
            _staticWndProcRef = DefaultStaticWndProc;
            var wc = new Win32.WNDCLASSEX
            {
                cbSize = (uint)Marshal.SizeOf<Win32.WNDCLASSEX>(),
                style = Win32.CS_OWNDC,
                lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_staticWndProcRef),
                hInstance = hInstance,
                hCursor = Win32.LoadCursor(IntPtr.Zero, 32512),
                lpszClassName = WindowClassName
            };
            Win32.RegisterClassEx(ref wc);
            _classRegistered = true;
        }

        _hwnd = Win32.CreateWindowEx(
            0,
            WindowClassName,
            "AnimaxGLViewport",
            Win32.WS_CHILD | Win32.WS_VISIBLE | Win32.WS_CLIPSIBLINGS | Win32.WS_CLIPCHILDREN,
            0, 0, Math.Max(64, (int)ActualWidth), Math.Max(64, (int)ActualHeight),
            hwndParent.Handle,
            IntPtr.Zero,
            hInstance,
            IntPtr.Zero);

        _hdc = Win32.GetDC(_hwnd);
        var pfd = new Win32.PIXELFORMATDESCRIPTOR
        {
            nSize = (ushort)Marshal.SizeOf<Win32.PIXELFORMATDESCRIPTOR>(),
            nVersion = 1,
            dwFlags = Win32.PFD_DRAW_TO_WINDOW | Win32.PFD_SUPPORT_OPENGL | Win32.PFD_DOUBLEBUFFER,
            iPixelType = Win32.PFD_TYPE_RGBA,
            cColorBits = 32,
            cAlphaBits = 8,
            cDepthBits = 24,
            cStencilBits = 8,
            iLayerType = Win32.PFD_MAIN_PLANE
        };

        int pf = Win32.ChoosePixelFormat(_hdc, ref pfd);
        Win32.SetPixelFormat(_hdc, pf, ref pfd);

        IntPtr tempCtx = Win32.wglCreateContext(_hdc);
        Win32.wglMakeCurrent(_hdc, tempCtx);
        GL.LoadCoreFunctions();

        IntPtr coreCtx = GL.TryCreateCoreContext(_hdc);
        if (coreCtx != IntPtr.Zero)
        {
            Win32.wglMakeCurrent(IntPtr.Zero, IntPtr.Zero);
            Win32.wglDeleteContext(tempCtx);
            Win32.wglMakeCurrent(_hdc, coreCtx);
            _hglrc = coreCtx;
        }
        else
        {
            _hglrc = tempCtx;
        }

        GL.SetSwapInterval(1);
        InitGlResources();
        Win32.DragAcceptFiles(_hwnd, true);
        UpdatePixelSize();
        UpdateLoopSubscription();

        return new HandleRef(this, _hwnd);
    }

    private static IntPtr DefaultStaticWndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
        => Win32.DefWindowProc(hWnd, msg, wParam, lParam);

    protected override IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == Win32.WM_ERASEBKGND)
        {
            handled = true;
            return new IntPtr(1);
        }
        if (HandleMouseMessage(msg, wParam, lParam))
        {
            handled = true;
            return IntPtr.Zero;
        }
        if (msg == Win32.WM_DROPFILES)
        {
            HandleDropFiles(wParam);
            handled = true;
            return IntPtr.Zero;
        }
        return base.WndProc(hwnd, msg, wParam, lParam, ref handled);
    }

    private static int SignedLoWord(IntPtr lParam) => (short)(lParam.ToInt64() & 0xFFFF);
    private static int SignedHiWord(IntPtr lParam) => (short)((lParam.ToInt64() >> 16) & 0xFFFF);

    private bool HandleMouseMessage(int msg, IntPtr wParam, IntPtr lParam)
    {
        int x = SignedLoWord(lParam);
        int y = SignedHiWord(lParam);

        switch (msg)
        {
            case Win32.WM_LBUTTONDOWN:
            {
                Win32.SetFocus(_hwnd);
                Win32.SetCapture(_hwnd);
                _downMouseX = _lastMouseX = x;
                _downMouseY = _lastMouseY = y;
                _dragButton = 1;
                _tweenActive = false;

                if (TryBeginGizmoDrag(x, y))
                {
                    _dragMode = DragMode.GizmoAxis;
                }
                else
                {
                    _dragMode = DragMode.Orbit;
                }
                return true;
            }
            case Win32.WM_RBUTTONDOWN:
            case Win32.WM_MBUTTONDOWN:
            {
                Win32.SetFocus(_hwnd);
                Win32.SetCapture(_hwnd);
                _downMouseX = _lastMouseX = x;
                _downMouseY = _lastMouseY = y;
                _dragButton = msg == Win32.WM_RBUTTONDOWN ? 2 : 3;
                _tweenActive = false;
                _dragMode = msg == Win32.WM_RBUTTONDOWN ? DragMode.Pan : DragMode.Orbit;
                return true;
            }
            case Win32.WM_MOUSEMOVE:
            {
                if (_dragMode == DragMode.None) return false;
                int dx = x - _lastMouseX;
                int dy = y - _lastMouseY;
                _lastMouseX = x;
                _lastMouseY = y;

                if (_dragMode == DragMode.Orbit)
                {
                    _camYaw -= dx * 0.0075f;
                    _camPitch = Math.Clamp(_camPitch + dy * 0.0075f, -1.48f, 1.48f);
                }
                else if (_dragMode == DragMode.Pan)
                {
                    PanCamera(dx, dy);
                }
                else if (_dragMode == DragMode.GizmoAxis)
                {
                    ApplyGizmoDrag(x - _downMouseX, y - _downMouseY);
                }
                return true;
            }
            case Win32.WM_LBUTTONUP:
            case Win32.WM_RBUTTONUP:
            case Win32.WM_MBUTTONUP:
            {
                if (_dragMode == DragMode.None) return false;
                Win32.ReleaseCapture();
                int moved = Math.Abs(x - _downMouseX) + Math.Abs(y - _downMouseY);
                var prevMode = _dragMode;
                int btn = _dragButton;
                _dragMode = DragMode.None;
                _activeGizmoAxis = -1;

                if (prevMode == DragMode.GizmoAxis && moved > 2)
                {
                    TransformCommitted?.Invoke();
                }
                else if (btn == 1 && moved <= 4)
                {
                    PerformClickPick(x, y);
                }
                return true;
            }
            case Win32.WM_MOUSEWHEEL:
            {
                short delta = (short)((wParam.ToInt64() >> 16) & 0xFFFF);
                float zoomFactor = delta > 0 ? 0.89f : 1.12f;
                _camDist = Math.Clamp(_camDist * zoomFactor, 0.35f, 45f);
                _tweenActive = false;
                return true;
            }
        }
        return false;
    }

    private void HandleDropFiles(IntPtr hDrop)
    {
        try
        {
            uint count = Win32.DragQueryFile(hDrop, 0xFFFFFFFF, null, 0);
            var files = new List<string>((int)count);
            for (uint i = 0; i < count; i++)
            {
                uint len = Win32.DragQueryFile(hDrop, i, null, 0);
                var sb = new StringBuilder((int)len + 2);
                _ = Win32.DragQueryFile(hDrop, i, sb, len + 2);
                files.Add(sb.ToString());
            }
            if (files.Count > 0) FilesDropped?.Invoke(files.ToArray());
        }
        finally
        {
            Win32.DragFinish(hDrop);
        }
    }

    protected override void OnWindowPositionChanged(Rect rcBoundingBox)
    {
        base.OnWindowPositionChanged(rcBoundingBox);
        UpdatePixelSize();
    }

    private void UpdatePixelSize()
    {
        if (_hwnd == IntPtr.Zero) return;
        if (GetClientRect(_hwnd, out RECT rc))
        {
            _pixelWidth = Math.Max(16, rc.Right - rc.Left);
            _pixelHeight = Math.Max(16, rc.Bottom - rc.Top);
        }
    }

    private void InitGlResources()
    {
        _meshProgram = GL.LinkProgram(Shaders.MeshVertex, Shaders.MeshFragment);
        _shadowProgram = GL.LinkProgram(Shaders.ShadowVertex, Shaders.ShadowFragment);
        (_shadowFbo, _shadowDepthTex) = GL.CreateShadowMapTarget(ShadowMapSize);
        _lineProgram = GL.LinkProgram(Shaders.LineVertex, Shaders.LineFragment);
        _lineVao = GL.GenVertexArray();
        _lineVbo = GL.GenBuffer();

        _fallbackWhiteTex = GL.UploadRgbaTexture(new RawImageData { Width = 1, Height = 1, Rgba = new byte[] { 255, 255, 255, 255 } });
        _fallbackNormalTex = GL.UploadRgbaTexture(new RawImageData { Width = 1, Height = 1, Rgba = new byte[] { 128, 128, 255, 255 } });
        _fallbackMrTex = GL.UploadRgbaTexture(new RawImageData { Width = 1, Height = 1, Rgba = new byte[] { 255, 255, 255, 255 } });

        _sphereProxyMesh = GeometryOps.CreateSpherePart(0.11f, 12, 10, new Vec3(1f, 0.85f, 0.35f));

        _uShadowModel = GL.GetUniformLocation(_shadowProgram, "uModel");
        _uShadowLightSpace = GL.GetUniformLocation(_shadowProgram, "uLightSpaceMatrix");
        _uLineMvp = GL.GetUniformLocation(_lineProgram, "uMvp");

        _uMeshModel = GL.GetUniformLocation(_meshProgram, "uModel");
        _uMeshView = GL.GetUniformLocation(_meshProgram, "uView");
        _uMeshProj = GL.GetUniformLocation(_meshProgram, "uProj");
        _uMeshLightSpace = GL.GetUniformLocation(_meshProgram, "uLightSpaceMatrix");
        _uMeshCamPos = GL.GetUniformLocation(_meshProgram, "uCamPos");
        _uMeshShadingMode = GL.GetUniformLocation(_meshProgram, "uShadingMode");
        _uMeshMatCap = GL.GetUniformLocation(_meshProgram, "uMatCapPreset");
        _uMeshShadowsEnabled = GL.GetUniformLocation(_meshProgram, "uShadowsEnabled");
        _uMeshShadowMap = GL.GetUniformLocation(_meshProgram, "uShadowMap");
        _uMeshExposure = GL.GetUniformLocation(_meshProgram, "uExposure");
        _uMeshEnvInt = GL.GetUniformLocation(_meshProgram, "uEnvIntensity");
        _uMeshHemiInt = GL.GetUniformLocation(_meshProgram, "uHemiIntensity");
        _uMeshKeyDir = GL.GetUniformLocation(_meshProgram, "uKeyDir");
        _uMeshKeyCol = GL.GetUniformLocation(_meshProgram, "uKeyColor");
        _uMeshKeyInt = GL.GetUniformLocation(_meshProgram, "uKeyIntensity");
        _uMeshFillDir = GL.GetUniformLocation(_meshProgram, "uFillDir");
        _uMeshFillCol = GL.GetUniformLocation(_meshProgram, "uFillColor");
        _uMeshLightCount = GL.GetUniformLocation(_meshProgram, "uLightCount");
        _uMeshWireTint = GL.GetUniformLocation(_meshProgram, "uWireTint");
        _uMeshBaseCol = GL.GetUniformLocation(_meshProgram, "uBaseColor");
        _uMeshRough = GL.GetUniformLocation(_meshProgram, "uRoughness");
        _uMeshMetal = GL.GetUniformLocation(_meshProgram, "uMetallic");
        _uMeshEmissive = GL.GetUniformLocation(_meshProgram, "uEmissive");
        _uMeshHasDiff = GL.GetUniformLocation(_meshProgram, "uHasDiffuseTex");
        _uMeshHasNorm = GL.GetUniformLocation(_meshProgram, "uHasNormalTex");
        _uMeshHasMr = GL.GetUniformLocation(_meshProgram, "uHasMrTex");
        _uMeshDiffTex = GL.GetUniformLocation(_meshProgram, "uDiffuseTex");
        _uMeshNormTex = GL.GetUniformLocation(_meshProgram, "uNormalTex");
        _uMeshMrTex = GL.GetUniformLocation(_meshProgram, "uMrTex");
        for (int i = 0; i < 4; i++)
        {
            _uMeshLightPos[i] = GL.GetUniformLocation(_meshProgram, $"uLightPos[{i}]");
            _uMeshLightCol[i] = GL.GetUniformLocation(_meshProgram, $"uLightColor[{i}]");
            _uMeshLightInt[i] = GL.GetUniformLocation(_meshProgram, $"uLightIntensity[{i}]");
        }
    }

    private Vec3 GetCameraPosition()
    {
        float cosP = MathF.Cos(_camPitch);
        return new Vec3(
            _camTarget.X + _camDist * cosP * MathF.Sin(_camYaw),
            _camTarget.Y + _camDist * MathF.Sin(_camPitch),
            _camTarget.Z + _camDist * cosP * MathF.Cos(_camYaw)
        );
    }

    private void PanCamera(int dx, int dy)
    {
        Vec3 camPos = GetCameraPosition();
        Vec3 forward = (_camTarget - camPos).Normalized();
        Vec3 right = Vec3.Cross(forward, Vec3.UnitY).Normalized();
        Vec3 up = Vec3.Cross(right, forward).Normalized();
        float speed = _camDist * 0.0014f;
        _camTarget = _camTarget - right * (dx * speed) + up * (dy * speed);
    }

    public (Vec3 Position, Vec3 Target) GetCameraState() => (GetCameraPosition(), _camTarget);

    public void SetCameraState(Vec3 pos, Vec3 target, bool instant = false)
    {
        Vec3 diff = pos - target;
        float dist = Math.Clamp(diff.Length, 0.35f, 45f);
        float pitch = Math.Clamp(MathF.Asin(Math.Clamp(diff.Y / dist, -1f, 1f)), -1.48f, 1.48f);
        float yaw = MathF.Atan2(diff.X, diff.Z);

        if (instant)
        {
            _camTarget = target;
            _camDist = dist;
            _camPitch = pitch;
            _camYaw = yaw;
            _tweenActive = false;
        }
        else
        {
            _twStartTarget = _camTarget; _twStartDist = _camDist; _twStartPitch = _camPitch; _twStartYaw = _camYaw;
            _twEndTarget = target; _twEndDist = dist; _twEndPitch = pitch; _twEndYaw = yaw;
            _tweenProgress = 0f;
            _tweenActive = true;
        }
    }

    public void ApplyCameraPreset(string preset, bool instant = false)
    {
        float targetY = 0.96f;
        Vec3 endTarget = new(0f, targetY, 0f);
        Vec3 endPos = preset switch
        {
            "front" => new(0f, targetY + 0.05f, 2.7f),
            "back" => new(0f, targetY + 0.05f, -2.7f),
            "right" => new(2.7f, targetY + 0.05f, 0f),
            "left" => new(-2.7f, targetY + 0.05f, 0f),
            "top" => new(0f, 3.7f, 0.02f),
            "closeup" => new(0.6f, 1.48f, 1.25f),
            _ => new(1.42f, 1.38f, 2.28f), // hero 3/4
        };
        if (preset == "closeup") endTarget = new(0f, 1.42f, 0f);
        SetCameraState(endPos, endTarget, instant);
    }

    public void FrameNode(SceneNode? node)
    {
        if (node == null)
        {
            ApplyCameraPreset("hero");
            return;
        }
        var (bMin, bMax) = node.ComputeWorldBounds();
        Vec3 center = (bMin + bMax) * 0.5f;
        float radius = MathF.Max(0.35f, (bMax - bMin).Length * 0.5f);
        float aspect = (float)_pixelWidth / Math.Max(1, _pixelHeight);
        float fovY = 45f * MathF.PI / 180f;
        float fovX = 2f * MathF.Atan(MathF.Tan(fovY * 0.5f) * MathF.Max(0.4f, aspect));
        float minSin = MathF.Min(MathF.Sin(fovY * 0.5f), MathF.Sin(fovX * 0.5f));
        float dist = Math.Clamp((radius / minSin) * 1.15f, 0.85f, 35f);
        float cosP = MathF.Cos(_camPitch);
        Vec3 offset = new(dist * cosP * MathF.Sin(_camYaw), dist * MathF.Sin(_camPitch), dist * cosP * MathF.Cos(_camYaw));
        SetCameraState(center + offset, center, false);
    }

    // ==================== RAYCAST PICKING & GIZMO ====================
    private Vec3 GetGizmoOrigin()
    {
        if (EditMode && SelectedVertexHandle != null && EditTargetNode != null)
            return EditTargetNode.ComputeWorldMatrix().TransformPoint(SelectedVertexHandle.Position);
        if (SelectedNode != null)
            return SelectedNode.Position;
        return Vec3.Zero;
    }

    private (Vec3 Origin, Vec3 Dir) ScreenToRay(int px, int py)
    {
        float aspect = (float)_pixelWidth / Math.Max(1, _pixelHeight);
        Vec3 camPos = GetCameraPosition();
        Mat4 view = Mat4.CreateLookAt(camPos, _camTarget, Vec3.UnitY);
        Mat4 proj = Mat4.CreatePerspective(45f * MathF.PI / 180f, aspect, 0.05f, 150f);
        Mat4 vp = proj * view;
        vp.TryInvert(out Mat4 invVp);

        float ndcX = (2f * px / Math.Max(1, _pixelWidth)) - 1f;
        float ndcY = 1f - (2f * py / Math.Max(1, _pixelHeight));

        Vec3 nearPt = invVp.TransformPoint(new Vec3(ndcX, ndcY, -1f));
        Vec3 farPt = invVp.TransformPoint(new Vec3(ndcX, ndcY, 1f));
        return (nearPt, (farPt - nearPt).Normalized());
    }

    private bool TryBeginGizmoDrag(int px, int py)
    {
        bool canManipulate = (EditMode && SelectedVertexHandle != null && EditTargetNode != null) || (!EditMode && SelectedNode != null);
        if (!canManipulate) return false;

        Vec3 origin = GetGizmoOrigin();
        float gizmoLen = MathF.Max(0.35f, (origin - GetCameraPosition()).Length * 0.22f);
        var (rayO, rayD) = ScreenToRay(px, py);

        int bestAxis = -1;
        float bestDist = gizmoLen * 0.20f;
        Vec3[] dirs = { Vec3.UnitX, Vec3.UnitY, Vec3.UnitZ };

        for (int a = 0; a < 3; a++)
        {
            float d = DistanceRayToSegment(rayO, rayD, origin, origin + dirs[a] * gizmoLen);
            if (d < bestDist)
            {
                bestDist = d;
                bestAxis = a;
            }
        }

        if (bestAxis < 0) return false;
        _activeGizmoAxis = bestAxis;

        if (EditMode && SelectedVertexHandle != null)
        {
            _dragStartVertexPos = SelectedVertexHandle.Position;
        }
        else if (SelectedNode != null)
        {
            _dragStartPos = SelectedNode.Position;
            _dragStartRot = SelectedNode.RotationDeg;
            _dragStartScale = SelectedNode.Scale;
        }
        return true;
    }

    private void ApplyGizmoDrag(int totalDx, int totalDy)
    {
        if (_activeGizmoAxis < 0) return;
        Vec3 origin = GetGizmoOrigin();
        Vec3 camPos = GetCameraPosition();
        float dist = MathF.Max(0.5f, (origin - camPos).Length);

        float aspect = (float)_pixelWidth / Math.Max(1, _pixelHeight);
        Mat4 view = Mat4.CreateLookAt(camPos, _camTarget, Vec3.UnitY);
        Mat4 proj = Mat4.CreatePerspective(45f * MathF.PI / 180f, aspect, 0.05f, 150f);
        Mat4 vp = proj * view;

        Vec3 axisDir = _activeGizmoAxis == 0 ? Vec3.UnitX : (_activeGizmoAxis == 1 ? Vec3.UnitY : Vec3.UnitZ);
        Vec3 p0 = vp.TransformPoint(origin);
        Vec3 p1 = vp.TransformPoint(origin + axisDir * 0.5f);
        float sx = (p1.X - p0.X) * _pixelWidth * 0.5f;
        float sy = -(p1.Y - p0.Y) * _pixelHeight * 0.5f;
        float sLen = MathF.Sqrt(sx * sx + sy * sy);
        float projDelta = sLen > 1f ? (totalDx * sx + totalDy * sy) / sLen : (totalDx - totalDy);

        if (EditMode && SelectedVertexHandle != null && EditTargetNode != null)
        {
            float step = projDelta * dist * 0.0022f;
            if (SnapEnabled) step = MathF.Round(step / 0.1f) * 0.1f;
            Vec3 prev = SelectedVertexHandle.Position;
            Vec3 next = _dragStartVertexPos + axisDir * step;
            Vec3 delta = next - prev;
            SelectedVertexHandle.Position = next;
            GeometryOps.MoveVertexClusterSoft(EditTargetNode, VertexHandles, SelectedVertexHandle, delta, EditSoftRadius);
            TransformChanged?.Invoke();
            return;
        }

        if (SelectedNode == null) return;
        if (ActiveTool == TransformTool.Translate)
        {
            float step = projDelta * dist * 0.0022f;
            Vec3 delta = axisDir * step;
            Vec3 next = _dragStartPos + delta;
            if (SnapEnabled)
            {
                next = new Vec3(
                    MathF.Round(next.X / 0.25f) * 0.25f,
                    MathF.Round(next.Y / 0.25f) * 0.25f,
                    MathF.Round(next.Z / 0.25f) * 0.25f
                );
            }
            SelectedNode.Position = next;
        }
        else if (ActiveTool == TransformTool.Rotate)
        {
            float deg = (totalDx - totalDy) * 0.5f;
            if (SnapEnabled) deg = MathF.Round(deg / 15f) * 15f;
            SelectedNode.RotationDeg = new Vec3(
                _dragStartRot.X + (_activeGizmoAxis == 0 ? deg : 0f),
                _dragStartRot.Y + (_activeGizmoAxis == 1 ? deg : 0f),
                _dragStartRot.Z + (_activeGizmoAxis == 2 ? deg : 0f)
            );
        }
        else if (ActiveTool == TransformTool.Scale)
        {
            float factor = MathF.Max(0.05f, 1f + projDelta * 0.006f);
            SelectedNode.Scale = new Vec3(
                _activeGizmoAxis == 0 ? MathF.Max(0.05f, _dragStartScale.X * factor) : _dragStartScale.X,
                _activeGizmoAxis == 1 ? MathF.Max(0.05f, _dragStartScale.Y * factor) : _dragStartScale.Y,
                _activeGizmoAxis == 2 ? MathF.Max(0.05f, _dragStartScale.Z * factor) : _dragStartScale.Z
            );
        }
        TransformChanged?.Invoke();
    }

    private static float DistanceRayToSegment(Vec3 ro, Vec3 rd, Vec3 s0, Vec3 s1)
    {
        Vec3 u = rd;
        Vec3 v = s1 - s0;
        Vec3 w = ro - s0;
        float a = Vec3.Dot(u, u);
        float b = Vec3.Dot(u, v);
        float c = Vec3.Dot(v, v);
        float d = Vec3.Dot(u, w);
        float e = Vec3.Dot(v, w);
        float D = a * c - b * b;
        float sc, sN, sD = D;
        float tc, tN, tD = D;

        if (D < 1e-6f)
        {
            sN = 0f; sD = 1f; tN = e; tD = c;
        }
        else
        {
            sN = b * e - c * d;
            tN = a * e - b * d;
            if (sN < 0f) { sN = 0f; tN = e; tD = c; }
        }
        if (tN < 0f)
        {
            tN = 0f;
            if (-d < 0f) sN = 0f;
            else { sN = -d; sD = a; }
        }
        else if (tN > tD)
        {
            tN = tD;
            if (-d + b < 0f) sN = 0f;
            else { sN = -d + b; sD = a; }
        }
        sc = MathF.Abs(sN) < 1e-6f ? 0f : sN / sD;
        tc = MathF.Abs(tN) < 1e-6f ? 0f : tN / tD;
        Vec3 dP = w + sc * u - tc * v;
        return dP.Length;
    }

    private void PerformClickPick(int px, int py)
    {
        var (rayO, rayD) = ScreenToRay(px, py);

        if (EditMode && EditTargetNode != null)
        {
            Mat4 world = EditTargetNode.ComputeWorldMatrix();
            VertexClusterHandle? bestH = null;
            float bestT = float.MaxValue;
            foreach (var h in VertexHandles)
            {
                Vec3 wp = world.TransformPoint(h.Position);
                Vec3 oc = rayO - wp;
                float b = Vec3.Dot(oc, rayD);
                float c = Vec3.Dot(oc, oc) - (0.055f * 0.055f);
                float disc = b * b - c;
                if (disc >= 0f)
                {
                    float t = -b - MathF.Sqrt(disc);
                    if (t > 0f && t < bestT)
                    {
                        bestT = t;
                        bestH = h;
                    }
                }
            }
            SelectedVertexHandle = bestH;
            VertexHandlePicked?.Invoke(bestH);
            return;
        }

        SceneNode? bestNode = null;
        float bestHitDist = float.MaxValue;

        foreach (var node in SceneNodes)
        {
            if (!node.Visible) continue;
            var (bMin, bMax) = node.ComputeWorldBounds();
            if (!GeometryRay.IntersectAabb(rayO, rayD, bMin, bMax, out float boxT)) continue;
            if (boxT > bestHitDist) continue;

            if (node.IsPointLight)
            {
                if (boxT < bestHitDist)
                {
                    bestHitDist = boxT;
                    bestNode = node;
                }
                continue;
            }

            Mat4 world = node.ComputeWorldMatrix();
            if (!world.TryInvert(out Mat4 invWorld)) continue;
            Vec3 localO = invWorld.TransformPoint(rayO);
            Vec3 localD = invWorld.TransformVector(rayD).Normalized();

            foreach (var part in node.Parts)
            {
                int triCount = part.TriangleCount;
                int stride = triCount > 150_000 ? 4 : 1; // fast proxy sampling for million-tri sculpts, exact fallback via AABB
                bool hitMesh = false;
                for (int ti = 0; ti < part.Indices.Length; ti += 3 * stride)
                {
                    int i0 = (int)part.Indices[ti] * 3;
                    int i1 = (int)part.Indices[ti + 1] * 3;
                    int i2 = (int)part.Indices[ti + 2] * 3;
                    if (i0 + 2 >= part.Positions.Length || i1 + 2 >= part.Positions.Length || i2 + 2 >= part.Positions.Length) continue;
                    var v0 = new Vec3(part.Positions[i0], part.Positions[i0 + 1], part.Positions[i0 + 2]);
                    var v1 = new Vec3(part.Positions[i1], part.Positions[i1 + 1], part.Positions[i1 + 2]);
                    var v2 = new Vec3(part.Positions[i2], part.Positions[i2 + 1], part.Positions[i2 + 2]);
                    if (GeometryRay.IntersectTriangle(localO, localD, v0, v1, v2, out float tLocal))
                    {
                        Vec3 worldHit = world.TransformPoint(localO + localD * tLocal);
                        float worldDist = (worldHit - rayO).Length;
                        if (worldDist < bestHitDist)
                        {
                            bestHitDist = worldDist;
                            bestNode = node;
                            hitMesh = true;
                        }
                    }
                }
                if (!hitMesh && stride > 1 && boxT < bestHitDist)
                {
                    bestHitDist = boxT;
                    bestNode = node;
                }
            }
        }

        NodePicked?.Invoke(bestNode);
    }

    // ==================== RENDER LOOP ====================
    public void RenderNow() => RenderNow(swapBuffers: true);

    private void RenderNow(bool swapBuffers)
    {
        if (_disposed || _hwnd == IntPtr.Zero || _hglrc == IntPtr.Zero) return;

        DateTime now = DateTime.UtcNow;
        float dt = MathF.Min(0.1f, (float)(now - _lastTickTime).TotalSeconds);
        _lastTickTime = now;

        if (_tweenActive)
        {
            _tweenProgress = MathF.Min(1f, _tweenProgress + dt * 5.2f);
            float t = 1f - MathF.Pow(1f - _tweenProgress, 3f);
            _camTarget = Vec3.Lerp(_twStartTarget, _twEndTarget, t);
            _camDist = _twStartDist + (_twEndDist - _twStartDist) * t;
            _camPitch = _twStartPitch + (_twEndPitch - _twStartPitch) * t;
            _camYaw = _twStartYaw + (_twEndYaw - _twStartYaw) * t;
            if (_tweenProgress >= 1f) _tweenActive = false;
        }
        else if (Turntable && !EditMode)
        {
            TurntableTick?.Invoke(dt * TurntableSpeed);
        }

        Win32.wglMakeCurrent(_hdc, _hglrc);
        GL.glEnable(GL.DEPTH_TEST);
        GL.glEnable(GL.BLEND);
        GL.glBlendFunc(GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA);
        GL.glEnable(GL.MULTISAMPLE);

        RenderShadowPass();

        GL.glDisable(GL.SCISSOR_TEST);
        GL.glViewport(0, 0, _pixelWidth, _pixelHeight);
        GL.glClearColor(BackgroundColor.X, BackgroundColor.Y, BackgroundColor.Z, 1f);
        GL.glClear(GL.COLOR_BUFFER_BIT | GL.DEPTH_BUFFER_BIT);

        int drawCalls = 0;

        if (QuadView)
        {
            int hw = Math.Max(1, _pixelWidth / 2);
            int hh = Math.Max(1, _pixelHeight / 2);
            GL.glEnable(GL.SCISSOR_TEST);

            // Top-left: Perspective
            drawCalls += RenderView(0, hh, hw, _pixelHeight - hh, true, GetCameraPosition(), _camTarget);

            // Top-right: Front (+Z)
            float orthoHalf = MathF.Max(0.45f, _camDist * 0.45f);
            drawCalls += RenderView(hw, hh, _pixelWidth - hw, _pixelHeight - hh, false,
                _camTarget + new Vec3(0, 0, 10f), _camTarget, orthoHalf);

            // Bottom-left: Right (+X)
            drawCalls += RenderView(0, 0, hw, hh, false,
                _camTarget + new Vec3(10f, 0, 0), _camTarget, orthoHalf);

            // Bottom-right: Top (+Y)
            drawCalls += RenderView(hw, 0, _pixelWidth - hw, hh, false,
                _camTarget + new Vec3(0, 10f, 0.01f), _camTarget, orthoHalf);

            GL.glDisable(GL.SCISSOR_TEST);
        }
        else
        {
            drawCalls += RenderView(0, 0, _pixelWidth, _pixelHeight, true, GetCameraPosition(), _camTarget);
            RenderAxisCornerGizmo();
        }

        if (swapBuffers) Win32.SwapBuffers(_hdc);
        LastDrawCalls = drawCalls;

        _frameCounter++;
        double elapsed = (now - _lastFpsTime).TotalMilliseconds;
        if (elapsed >= 400.0)
        {
            CurrentFps = (int)Math.Round(_frameCounter * 1000.0 / elapsed);
            _frameCounter = 0;
            _lastFpsTime = now;
            StatsUpdated?.Invoke(CurrentFps, LastDrawCalls);
        }
    }

    private void RenderShadowPass()
    {
        if (!ShadowsEnabled || _shadowFbo == 0 || _shadowProgram == 0) return;

        Vec3 lightPos = KeyDirection.Normalized() * 7.5f + new Vec3(0f, 0.8f, 0f);
        Mat4 lightView = Mat4.CreateLookAt(lightPos, new Vec3(0f, 0.85f, 0f), Vec3.UnitY);
        Mat4 lightProj = Mat4.CreateOrthographic(3.2f, 3.2f, 0.5f, 20f);
        _lightSpaceMatrix = lightProj * lightView;

        GL.BindFramebuffer(_shadowFbo);
        GL.glViewport(0, 0, ShadowMapSize, ShadowMapSize);
        GL.glClear(GL.DEPTH_BUFFER_BIT);
        GL.glDisable(GL.CULL_FACE);

        GL.UseProgram(_shadowProgram);
        GL.UniformMatrix4(_uShadowLightSpace, _lightSpaceMatrix);

        foreach (var node in SceneNodes)
        {
            if (!node.Visible || node.IsPointLight) continue;
            GL.UniformMatrix4(_uShadowModel, node.ComputeWorldMatrix());
            foreach (var part in node.Parts)
            {
                EnsureMeshUploaded(part);
                GL.BindVertexArray(part.Vao);
                GL.glDrawElements(GL.TRIANGLES, part.Indices.Length, GL.UNSIGNED_INT, IntPtr.Zero);
                GL.BindVertexArray(0);
            }
        }

        GL.BindFramebuffer(0);
    }

    private int RenderView(int vx, int vy, int vw, int vh, bool perspective, Vec3 camPos, Vec3 target, float orthoHalf = 1.5f)
    {
        GL.glViewport(vx, vy, vw, vh);
        GL.glScissor(vx, vy, vw, vh);
        float aspect = (float)vw / Math.Max(1, vh);

        Mat4 view = Mat4.CreateLookAt(camPos, target, Vec3.UnitY);
        Mat4 proj = perspective
            ? Mat4.CreatePerspective(45f * MathF.PI / 180f, aspect, 0.05f, 150f)
            : Mat4.CreateOrthographic(orthoHalf * aspect, orthoHalf, 0.05f, 150f);

        int calls = 0;

        // Collect scene point lights
        var ptLights = new List<SceneNode>(4);
        foreach (var node in SceneNodes)
        {
            if (node.Visible && node.IsPointLight && ptLights.Count < 4) ptLights.Add(node);
        }

        GL.UseProgram(_meshProgram);
        GL.UniformMatrix4(_uMeshView, view);
        GL.UniformMatrix4(_uMeshProj, proj);
        GL.UniformMatrix4(_uMeshLightSpace, _lightSpaceMatrix);
        GL.Uniform3f(_uMeshCamPos, camPos);
        GL.Uniform1i(_uMeshShadingMode, ToShaderMode(Shading));
        GL.Uniform1i(_uMeshMatCap, (int)MatCap);
        GL.Uniform1i(_uMeshShadowsEnabled, ShadowsEnabled ? 1 : 0);
        GL.ActiveTexture(GL.TEXTURE0 + 3);
        GL.glBindTexture(GL.TEXTURE_2D, _shadowDepthTex);
        GL.Uniform1i(_uMeshShadowMap, 3);
        GL.Uniform1f(_uMeshExposure, Exposure);
        GL.Uniform1f(_uMeshEnvInt, EnvIntensity);
        GL.Uniform1f(_uMeshHemiInt, HemiIntensity);
        GL.Uniform3f(_uMeshKeyDir, KeyDirection);
        GL.Uniform3f(_uMeshKeyCol, KeyColor);
        GL.Uniform1f(_uMeshKeyInt, KeyIntensity);
        GL.Uniform3f(_uMeshFillDir, new Vec3(-2.5f, 1.4f, -2.1f).Normalized());
        GL.Uniform3f(_uMeshFillCol, FillColor);
        GL.Uniform1i(_uMeshLightCount, ptLights.Count);
        for (int i = 0; i < ptLights.Count; i++)
        {
            GL.Uniform3f(_uMeshLightPos[i], ptLights[i].Position);
            GL.Uniform3f(_uMeshLightCol[i], ptLights[i].LightColor);
            GL.Uniform1f(_uMeshLightInt[i], ptLights[i].LightIntensity);
        }

        bool isWireOnly = Shading == ShadingMode.Wire;
        GL.glPolygonMode(GL.FRONT_AND_BACK, isWireOnly ? GL.LINE : GL.FILL);

        foreach (var node in SceneNodes)
        {
            if (!node.Visible) continue;
            Mat4 model = node.ComputeWorldMatrix();

            if (node.IsPointLight && _sphereProxyMesh != null)
            {
                EnsureMeshUploaded(_sphereProxyMesh);
                GL.UniformMatrix4(_uMeshModel, Mat4.CreateTranslation(node.Position));
                GL.Uniform1i(_uMeshShadingMode, 7);
                GL.Uniform3f(_uMeshWireTint, node.LightColor);
                GL.glPolygonMode(GL.FRONT_AND_BACK, GL.LINE);
                GL.BindVertexArray(_sphereProxyMesh.Vao);
                GL.glDrawElements(GL.TRIANGLES, _sphereProxyMesh.Indices.Length, GL.UNSIGNED_INT, IntPtr.Zero);
                GL.BindVertexArray(0);
                GL.glPolygonMode(GL.FRONT_AND_BACK, isWireOnly ? GL.LINE : GL.FILL);
                GL.Uniform1i(_uMeshShadingMode, ToShaderMode(Shading));
                calls++;
                continue;
            }

            GL.UniformMatrix4(_uMeshModel, model);

            foreach (var part in node.Parts)
            {
                EnsureMeshUploaded(part);
                EnsureMaterialTexturesUploaded(part.Material);

                if (part.Material.DoubleSided || isWireOnly) GL.glDisable(GL.CULL_FACE);
                else { GL.glEnable(GL.CULL_FACE); GL.glCullFace(GL.BACK); }

                GL.Uniform3f(_uMeshBaseCol, part.Material.BaseColor);
                GL.Uniform1f(_uMeshRough, part.Material.Roughness);
                GL.Uniform1f(_uMeshMetal, part.Material.Metallic);
                GL.Uniform3f(_uMeshEmissive, part.Material.Emissive);

                bool hasDiff = part.Material.GlDiffuseTex != 0;
                bool hasNorm = part.Material.GlNormalTex != 0;
                bool hasMr = part.Material.GlMrTex != 0;

                GL.Uniform1i(_uMeshHasDiff, hasDiff ? 1 : 0);
                GL.Uniform1i(_uMeshHasNorm, hasNorm ? 1 : 0);
                GL.Uniform1i(_uMeshHasMr, hasMr ? 1 : 0);

                GL.ActiveTexture(GL.TEXTURE0);
                GL.glBindTexture(GL.TEXTURE_2D, hasDiff ? part.Material.GlDiffuseTex : _fallbackWhiteTex);
                GL.Uniform1i(_uMeshDiffTex, 0);

                GL.ActiveTexture(GL.TEXTURE0 + 1);
                GL.glBindTexture(GL.TEXTURE_2D, hasNorm ? part.Material.GlNormalTex : _fallbackNormalTex);
                GL.Uniform1i(_uMeshNormTex, 1);

                GL.ActiveTexture(GL.TEXTURE0 + 2);
                GL.glBindTexture(GL.TEXTURE_2D, hasMr ? part.Material.GlMrTex : _fallbackMrTex);
                GL.Uniform1i(_uMeshMrTex, 2);

                if (isWireOnly) GL.Uniform3f(_uMeshWireTint, new Vec3(0.32f, 0.78f, 0.96f));

                GL.BindVertexArray(part.Vao);
                GL.glDrawElements(GL.TRIANGLES, part.Indices.Length, GL.UNSIGNED_INT, IntPtr.Zero);
                calls++;

                if (WireOverlay && !isWireOnly && !node.IsPedestal && part.TriangleCount <= 220_000)
                {
                    GL.glEnable(GL.POLYGON_OFFSET_LINE);
                    GL.glPolygonOffset(-1f, -1f);
                    GL.glPolygonMode(GL.FRONT_AND_BACK, GL.LINE);
                    GL.Uniform1i(_uMeshShadingMode, 7);
                    GL.Uniform3f(_uMeshWireTint, new Vec3(0.05f, 0.08f, 0.12f));
                    GL.glDrawElements(GL.TRIANGLES, part.Indices.Length, GL.UNSIGNED_INT, IntPtr.Zero);
                    GL.glPolygonMode(GL.FRONT_AND_BACK, GL.FILL);
                    GL.glDisable(GL.POLYGON_OFFSET_LINE);
                    GL.Uniform1i(_uMeshShadingMode, ToShaderMode(Shading));
                    calls++;
                }
                GL.BindVertexArray(0);
            }
        }

        GL.glPolygonMode(GL.FRONT_AND_BACK, GL.FILL);
        GL.glDisable(GL.CULL_FACE);

        // Render Grid, Bounds, Ruler, Edit Vertex Handles, and Gizmos
        Mat4 vp = proj * view;
        calls += RenderHelpersAndGizmos(vp, camPos);
        return calls;
    }

    private int RenderHelpersAndGizmos(Mat4 vp, Vec3 camPos)
    {
        var verts = new List<float>(4096);

        void PushLine(Vec3 a, Vec3 b, Vec3 col)
        {
            verts.Add(a.X); verts.Add(a.Y); verts.Add(a.Z); verts.Add(col.X); verts.Add(col.Y); verts.Add(col.Z);
            verts.Add(b.X); verts.Add(b.Y); verts.Add(b.Z); verts.Add(col.X); verts.Add(col.Y); verts.Add(col.Z);
        }

        void PushBox(Vec3 min, Vec3 max, Vec3 col)
        {
            Vec3 p000 = new(min.X, min.Y, min.Z), p100 = new(max.X, min.Y, min.Z);
            Vec3 p010 = new(min.X, max.Y, min.Z), p110 = new(max.X, max.Y, min.Z);
            Vec3 p001 = new(min.X, min.Y, max.Z), p101 = new(max.X, min.Y, max.Z);
            Vec3 p011 = new(min.X, max.Y, max.Z), p111 = new(max.X, max.Y, max.Z);
            PushLine(p000, p100, col); PushLine(p100, p101, col); PushLine(p101, p001, col); PushLine(p001, p000, col);
            PushLine(p010, p110, col); PushLine(p110, p111, col); PushLine(p111, p011, col); PushLine(p011, p010, col);
            PushLine(p000, p010, col); PushLine(p100, p110, col); PushLine(p101, p111, col); PushLine(p001, p011, col);
        }

        if (ShowGrid)
        {
            Vec3 minor = new(0.18f, 0.20f, 0.24f);
            Vec3 major = new(0.28f, 0.30f, 0.36f);
            for (int i = -6; i <= 6; i++)
            {
                if (i == 0) continue;
                Vec3 c = i % 2 == 0 ? major : minor;
                PushLine(new Vec3(i * 0.5f, 0f, -3f), new Vec3(i * 0.5f, 0f, 3f), c);
                PushLine(new Vec3(-3f, 0f, i * 0.5f), new Vec3(3f, 0f, i * 0.5f), c);
            }
            PushLine(new Vec3(-3f, 0f, 0f), new Vec3(3f, 0f, 0f), new Vec3(0.65f, 0.24f, 0.24f));
            PushLine(new Vec3(0f, 0f, -3f), new Vec3(0f, 0f, 3f), new Vec3(0.24f, 0.45f, 0.72f));
            PushLine(new Vec3(0f, 0f, 0f), new Vec3(0f, 0.65f, 0f), new Vec3(0.22f, 0.68f, 0.35f));
        }

        if (ShowBounds && SelectedNode != null && !EditMode)
        {
            var (bMin, bMax) = SelectedNode.ComputeWorldBounds();
            PushBox(bMin, bMax, new Vec3(0.95f, 0.54f, 0.12f));
        }

        if (ShowRuler)
        {
            Vec3 rc = new(0.22f, 0.74f, 0.97f);
            PushLine(new Vec3(-1.35f, 0f, 0f), new Vec3(-1.35f, 2.2f, 0f), rc);
            for (int cm = 0; cm <= 22; cm++)
            {
                float y = cm * 0.1f;
                float tick = cm % 5 == 0 ? 0.16f : 0.08f;
                PushLine(new Vec3(-1.35f, y, 0f), new Vec3(-1.35f - tick, y, 0f), rc);
            }
        }

        if (EditMode && EditTargetNode != null)
        {
            Mat4 world = EditTargetNode.ComputeWorldMatrix();
            foreach (var h in VertexHandles)
            {
                Vec3 wp = world.TransformPoint(h.Position);
                bool sel = h == SelectedVertexHandle;
                float hs = sel ? 0.032f : 0.022f;
                Vec3 hc = sel ? new Vec3(0.15f, 1.0f, 0.65f) : new Vec3(0.95f, 0.55f, 0.12f);
                PushBox(wp - new Vec3(hs, hs, hs), wp + new Vec3(hs, hs, hs), hc);
            }
        }

        if ((SelectedNode != null && !EditMode) || (EditMode && SelectedVertexHandle != null))
        {
            Vec3 origin = GetGizmoOrigin();
            float len = MathF.Max(0.35f, (origin - camPos).Length * 0.22f);
            Vec3 colX = _activeGizmoAxis == 0 ? new Vec3(1f, 0.9f, 0.2f) : new Vec3(0.95f, 0.28f, 0.28f);
            Vec3 colY = _activeGizmoAxis == 1 ? new Vec3(1f, 0.9f, 0.2f) : new Vec3(0.24f, 0.88f, 0.45f);
            Vec3 colZ = _activeGizmoAxis == 2 ? new Vec3(1f, 0.9f, 0.2f) : new Vec3(0.26f, 0.65f, 0.98f);

            PushLine(origin, origin + Vec3.UnitX * len, colX);
            PushLine(origin, origin + Vec3.UnitY * len, colY);
            PushLine(origin, origin + Vec3.UnitZ * len, colZ);

            var effectiveTool = EditMode ? TransformTool.Translate : ActiveTool;
            if (effectiveTool == TransformTool.Scale)
            {
                float tip = len * 0.085f;
                PushBox(origin + Vec3.UnitX * len - new Vec3(tip, tip, tip), origin + Vec3.UnitX * len + new Vec3(tip, tip, tip), colX);
                PushBox(origin + Vec3.UnitY * len - new Vec3(tip, tip, tip), origin + Vec3.UnitY * len + new Vec3(tip, tip, tip), colY);
                PushBox(origin + Vec3.UnitZ * len - new Vec3(tip, tip, tip), origin + Vec3.UnitZ * len + new Vec3(tip, tip, tip), colZ);
            }
            else if (effectiveTool == TransformTool.Rotate)
            {
                const int ringSegs = 28;
                float r = len * 0.92f;
                for (int i = 0; i < ringSegs; i++)
                {
                    float a0 = i * (MathF.PI * 2f / ringSegs);
                    float a1 = (i + 1) * (MathF.PI * 2f / ringSegs);
                    float c0 = MathF.Cos(a0) * r, s0 = MathF.Sin(a0) * r;
                    float c1 = MathF.Cos(a1) * r, s1 = MathF.Sin(a1) * r;
                    PushLine(origin + new Vec3(0, c0, s0), origin + new Vec3(0, c1, s1), colX);
                    PushLine(origin + new Vec3(c0, 0, s0), origin + new Vec3(c1, 0, s1), colY);
                    PushLine(origin + new Vec3(c0, s0, 0), origin + new Vec3(c1, s1, 0), colZ);
                }
            }
            else
            {
                float head = len * 0.14f;
                float back = len * 0.86f;
                Vec3 tipX = origin + Vec3.UnitX * len;
                PushLine(tipX, origin + new Vec3(back, head * 0.55f, 0), colX);
                PushLine(tipX, origin + new Vec3(back, -head * 0.55f, 0), colX);
                PushLine(tipX, origin + new Vec3(back, 0, head * 0.55f), colX);
                PushLine(tipX, origin + new Vec3(back, 0, -head * 0.55f), colX);

                Vec3 tipY = origin + Vec3.UnitY * len;
                PushLine(tipY, origin + new Vec3(head * 0.55f, back, 0), colY);
                PushLine(tipY, origin + new Vec3(-head * 0.55f, back, 0), colY);
                PushLine(tipY, origin + new Vec3(0, back, head * 0.55f), colY);
                PushLine(tipY, origin + new Vec3(0, back, -head * 0.55f), colY);

                Vec3 tipZ = origin + Vec3.UnitZ * len;
                PushLine(tipZ, origin + new Vec3(head * 0.55f, 0, back), colZ);
                PushLine(tipZ, origin + new Vec3(-head * 0.55f, 0, back), colZ);
                PushLine(tipZ, origin + new Vec3(0, head * 0.55f, back), colZ);
                PushLine(tipZ, origin + new Vec3(0, -head * 0.55f, back), colZ);
            }
        }

        if (verts.Count == 0) return 0;

        float[] arr = verts.ToArray();
        GL.UseProgram(_lineProgram);
        GL.UniformMatrix4(_uLineMvp, vp);
        GL.BindVertexArray(_lineVao);
        GL.BindBuffer(GL.ARRAY_BUFFER, _lineVbo);
        GL.BufferDataFloat(GL.ARRAY_BUFFER, arr, GL.DYNAMIC_DRAW);
        GL.VertexAttribPointer(0, 3, GL.FLOAT, false, 6 * sizeof(float), 0);
        GL.EnableVertexAttribArray(0);
        GL.VertexAttribPointer(1, 3, GL.FLOAT, false, 6 * sizeof(float), 3 * sizeof(float));
        GL.EnableVertexAttribArray(1);
        GL.glLineWidth(1.5f);
        GL.glDrawArrays(GL.LINES, 0, arr.Length / 6);
        GL.glLineWidth(1f);
        GL.BindVertexArray(0);
        return 1;
    }

    private void RenderAxisCornerGizmo()
    {
        int size = Math.Clamp(Math.Min(_pixelWidth, _pixelHeight) / 8, 72, 104);
        int gx = _pixelWidth - size - 8;
        int gy = _pixelHeight - size - 8;
        GL.glViewport(gx, gy, size, size);
        GL.glEnable(GL.SCISSOR_TEST);
        GL.glScissor(gx, gy, size, size);
        GL.glClear(GL.DEPTH_BUFFER_BIT);
        GL.glDisable(GL.SCISSOR_TEST);

        float cosP = MathF.Cos(_camPitch);
        Vec3 dir = new(cosP * MathF.Sin(_camYaw), MathF.Sin(_camPitch), cosP * MathF.Cos(_camYaw));
        Mat4 view = Mat4.CreateLookAt(dir * 2.4f, Vec3.Zero, Vec3.UnitY);
        Mat4 proj = Mat4.CreateOrthographic(1.35f, 1.35f, 0.1f, 10f);
        Mat4 mvp = proj * view;

        float[] lines =
        {
            0,0,0, 0.95f,0.28f,0.28f,  0.85f,0,0, 0.95f,0.28f,0.28f,
            0,0,0, 0.24f,0.88f,0.45f,  0,0.85f,0, 0.24f,0.88f,0.45f,
            0,0,0, 0.26f,0.65f,0.98f,  0,0,0.85f, 0.26f,0.65f,0.98f,
        };
        GL.UseProgram(_lineProgram);
        GL.UniformMatrix4(_uLineMvp, mvp);
        GL.BindVertexArray(_lineVao);
        GL.BindBuffer(GL.ARRAY_BUFFER, _lineVbo);
        GL.BufferDataFloat(GL.ARRAY_BUFFER, lines, GL.DYNAMIC_DRAW);
        GL.VertexAttribPointer(0, 3, GL.FLOAT, false, 6 * sizeof(float), 0);
        GL.EnableVertexAttribArray(0);
        GL.VertexAttribPointer(1, 3, GL.FLOAT, false, 6 * sizeof(float), 3 * sizeof(float));
        GL.EnableVertexAttribArray(1);
        GL.glLineWidth(2.4f);
        GL.glDrawArrays(GL.LINES, 0, lines.Length / 6);
        GL.glLineWidth(1f);
        GL.BindVertexArray(0);
    }

    private static int ToShaderMode(ShadingMode s) => s switch
    {
        ShadingMode.Pbr => 0,
        ShadingMode.Clay => 1,
        ShadingMode.Sculpt => 2,
        ShadingMode.Normal => 3,
        ShadingMode.Uv => 4,
        ShadingMode.Toon => 5,
        ShadingMode.MatCap => 6,
        ShadingMode.Wire => 7,
        _ => 0
    };

    private static void EnsureMeshUploaded(MeshPart part)
    {
        if (part.Vao != 0 && !part.GpuDirty) return;

        if (part.Vao == 0)
        {
            part.Vao = GL.GenVertexArray();
            part.VboPos = GL.GenBuffer();
            part.VboNorm = GL.GenBuffer();
            part.VboUv = GL.GenBuffer();
            part.Ebo = GL.GenBuffer();
        }

        GL.BindVertexArray(part.Vao);

        GL.BindBuffer(GL.ARRAY_BUFFER, part.VboPos);
        GL.BufferDataFloat(GL.ARRAY_BUFFER, part.Positions, GL.STATIC_DRAW);
        GL.VertexAttribPointer(0, 3, GL.FLOAT, false, 3 * sizeof(float), 0);
        GL.EnableVertexAttribArray(0);

        GL.BindBuffer(GL.ARRAY_BUFFER, part.VboNorm);
        GL.BufferDataFloat(GL.ARRAY_BUFFER, part.Normals, GL.STATIC_DRAW);
        GL.VertexAttribPointer(1, 3, GL.FLOAT, false, 3 * sizeof(float), 0);
        GL.EnableVertexAttribArray(1);

        GL.BindBuffer(GL.ARRAY_BUFFER, part.VboUv);
        GL.BufferDataFloat(GL.ARRAY_BUFFER, part.Uvs, GL.STATIC_DRAW);
        GL.VertexAttribPointer(2, 2, GL.FLOAT, false, 2 * sizeof(float), 0);
        GL.EnableVertexAttribArray(2);

        GL.BindBuffer(GL.ELEMENT_ARRAY_BUFFER, part.Ebo);
        GL.BufferDataUInt(GL.ELEMENT_ARRAY_BUFFER, part.Indices, GL.STATIC_DRAW);

        GL.BindVertexArray(0);
        part.GpuDirty = false;
    }

    private static void EnsureMaterialTexturesUploaded(PbrMaterialData mat)
    {
        if (mat.TexturesUploaded) return;
        mat.TexturesUploaded = true;
        if (mat.DiffuseTexture != null && mat.DiffuseTexture.Rgba.Length > 0)
            mat.GlDiffuseTex = GL.UploadRgbaTexture(mat.DiffuseTexture);
        if (mat.NormalTexture != null && mat.NormalTexture.Rgba.Length > 0)
            mat.GlNormalTex = GL.UploadRgbaTexture(mat.NormalTexture);
        if (mat.MetallicRoughnessTexture != null && mat.MetallicRoughnessTexture.Rgba.Length > 0)
            mat.GlMrTex = GL.UploadRgbaTexture(mat.MetallicRoughnessTexture);
    }

    public void ReleaseNodeGpu(SceneNode node)
    {
        if (_hglrc == IntPtr.Zero) return;
        Win32.wglMakeCurrent(_hdc, _hglrc);
        foreach (var part in node.Parts)
        {
            if (part.Vao != 0) GL.DeleteVertexArray(part.Vao);
            if (part.VboPos != 0) GL.DeleteBuffer(part.VboPos);
            if (part.VboNorm != 0) GL.DeleteBuffer(part.VboNorm);
            if (part.VboUv != 0) GL.DeleteBuffer(part.VboUv);
            if (part.Ebo != 0) GL.DeleteBuffer(part.Ebo);
            part.Vao = part.VboPos = part.VboNorm = part.VboUv = part.Ebo = 0;

            GL.DeleteTexture(part.Material.GlDiffuseTex);
            GL.DeleteTexture(part.Material.GlNormalTex);
            GL.DeleteTexture(part.Material.GlMrTex);
            part.Material.GlDiffuseTex = part.Material.GlNormalTex = part.Material.GlMrTex = 0;
            part.Released = true;
        }
    }

    // ==================== PNG & 4-IN-1 SHEET CAPTURE ====================
    private byte[] ReadBackbufferBgraFlipped(out int w, out int h)
    {
        RenderNow(swapBuffers: false);
        Win32.wglMakeCurrent(_hdc, _hglrc);
        w = _pixelWidth;
        h = _pixelHeight;
        byte[] rgba = new byte[w * h * 4];
        unsafe
        {
            fixed (byte* ptr = rgba)
            {
                GL.glReadPixels(0, 0, w, h, GL.RGBA, GL.UNSIGNED_BYTE, (IntPtr)ptr);
            }
        }
        Win32.SwapBuffers(_hdc);
        byte[] bgra = new byte[w * h * 4];
        int stride = w * 4;
        for (int row = 0; row < h; row++)
        {
            int srcOff = (h - 1 - row) * stride;
            int dstOff = row * stride;
            for (int col = 0; col < w; col++)
            {
                int s = srcOff + col * 4;
                int d = dstOff + col * 4;
                bgra[d] = rgba[s + 2];     // B
                bgra[d + 1] = rgba[s + 1]; // G
                bgra[d + 2] = rgba[s];     // R
                bgra[d + 3] = 255;         // A
            }
        }
        return bgra;
    }

    public void CapturePng(string filePath)
    {
        byte[] bgra = ReadBackbufferBgraFlipped(out int w, out int h);
        var bmp = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, bgra, w * 4);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bmp));
        using var fs = File.Create(filePath);
        encoder.Save(fs);
    }

    public void CaptureFourInOneModelSheet(string filePath)
    {
        var saved = GetCameraState();
        bool prevQuad = QuadView;
        QuadView = false;

        string[] views = { "hero", "front", "right", "back" };
        var shots = new List<byte[]>(4);
        int w = 0, h = 0;
        foreach (var v in views)
        {
            ApplyCameraPreset(v, instant: true);
            shots.Add(ReadBackbufferBgraFlipped(out w, out h));
        }

        QuadView = prevQuad;
        SetCameraState(saved.Position, saved.Target, instant: true);
        RenderNow();

        int outW = w * 2;
        int outH = h * 2;
        byte[] sheet = new byte[outW * outH * 4];
        int srcStride = w * 4;
        int dstStride = outW * 4;

        for (int idx = 0; idx < 4; idx++)
        {
            int qx = (idx % 2) * w * 4;
            int qy = (idx / 2) * h;
            byte[] src = shots[idx];
            for (int r = 0; r < h; r++)
            {
                Buffer.BlockCopy(src, r * srcStride, sheet, (qy + r) * dstStride + qx, srcStride);
            }
        }

        var bmp = BitmapSource.Create(outW, outH, 96, 96, PixelFormats.Bgra32, null, sheet, dstStride);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bmp));
        using var fs = File.Create(filePath);
        encoder.Save(fs);
    }

    protected override void DestroyWindowCore(HandleRef hwnd)
    {
        _disposed = true;
        CompositionTarget.Rendering -= OnCompositionRendering;
        _ecoTimer.Stop();

        if (_hglrc != IntPtr.Zero)
        {
            Win32.wglMakeCurrent(_hdc, _hglrc);
            foreach (var n in SceneNodes) ReleaseNodeGpu(n);
            if (_sphereProxyMesh != null)
            {
                GL.DeleteVertexArray(_sphereProxyMesh.Vao);
                GL.DeleteBuffer(_sphereProxyMesh.VboPos);
                GL.DeleteBuffer(_sphereProxyMesh.VboNorm);
                GL.DeleteBuffer(_sphereProxyMesh.VboUv);
                GL.DeleteBuffer(_sphereProxyMesh.Ebo);
            }
            GL.DeleteVertexArray(_lineVao);
            GL.DeleteBuffer(_lineVbo);
            GL.DeleteFramebuffer(_shadowFbo);
            GL.DeleteTexture(_shadowDepthTex);
            GL.DeleteProgram(_shadowProgram);
            GL.DeleteProgram(_meshProgram);
            GL.DeleteProgram(_lineProgram);
            GL.DeleteTexture(_fallbackWhiteTex);
            GL.DeleteTexture(_fallbackNormalTex);
            GL.DeleteTexture(_fallbackMrTex);

            Win32.wglMakeCurrent(IntPtr.Zero, IntPtr.Zero);
            Win32.wglDeleteContext(_hglrc);
            _hglrc = IntPtr.Zero;
        }
        if (_hdc != IntPtr.Zero && _hwnd != IntPtr.Zero)
        {
            Win32.ReleaseDC(_hwnd, _hdc);
            _hdc = IntPtr.Zero;
        }
        if (_hwnd != IntPtr.Zero)
        {
            Win32.DestroyWindow(_hwnd);
            _hwnd = IntPtr.Zero;
        }
    }
}
