using System;
using System.Runtime.InteropServices;
using System.Text;

namespace AnimaxStudio.Native.Engine;

/// <summary>
/// Minimal, zero-dependency OpenGL 3.3 Core + Win32 P/Invoke bindings for native Windows rendering.
/// </summary>
public static unsafe class GL
{
    public const uint COLOR_BUFFER_BIT = 0x00004000;
    public const uint DEPTH_BUFFER_BIT = 0x00000100;
    public const uint DEPTH_TEST = 0x0B71;
    public const uint CULL_FACE = 0x0B44;
    public const uint BLEND = 0x0BE2;
    public const uint SCISSOR_TEST = 0x0C11;
    public const uint MULTISAMPLE = 0x809D;
    public const uint POLYGON_OFFSET_LINE = 0x2A02;

    public const uint SRC_ALPHA = 0x0302;
    public const uint ONE_MINUS_SRC_ALPHA = 0x0303;
    public const uint BACK = 0x0405;
    public const uint FRONT_AND_BACK = 0x0408;
    public const uint LINE = 0x1B01;
    public const uint FILL = 0x1B02;

    public const uint TRIANGLES = 0x0004;
    public const uint LINES = 0x0001;
    public const uint UNSIGNED_INT = 0x1405;
    public const uint UNSIGNED_BYTE = 0x1401;
    public const uint FLOAT = 0x1406;

    public const uint ARRAY_BUFFER = 0x8892;
    public const uint ELEMENT_ARRAY_BUFFER = 0x8893;
    public const uint STATIC_DRAW = 0x88E4;
    public const uint DYNAMIC_DRAW = 0x88E8;

    public const uint FRAGMENT_SHADER = 0x8B30;
    public const uint VERTEX_SHADER = 0x8B31;
    public const uint COMPILE_STATUS = 0x8B81;
    public const uint LINK_STATUS = 0x8B82;

    public const uint TEXTURE_2D = 0x0DE1;
    public const uint TEXTURE0 = 0x84C0;
    public const uint TEXTURE_MIN_FILTER = 0x2801;
    public const uint TEXTURE_MAG_FILTER = 0x2800;
    public const uint TEXTURE_WRAP_S = 0x2802;
    public const uint TEXTURE_WRAP_T = 0x2803;
    public const uint TEXTURE_BORDER_COLOR = 0x1004;
    public const uint LINEAR = 0x2601;
    public const uint LINEAR_MIPMAP_LINEAR = 0x2703;
    public const uint REPEAT = 0x2901;
    public const uint CLAMP_TO_BORDER = 0x812D;
    public const uint RGBA = 0x1908;
    public const uint RGBA8 = 0x8058;
    public const uint DEPTH_COMPONENT = 0x1902;
    public const uint DEPTH_COMPONENT24 = 0x81A6;
    public const uint FRAMEBUFFER = 0x8D40;
    public const uint DEPTH_ATTACHMENT = 0x8D00;
    public const uint NONE = 0;

    public const int WGL_CONTEXT_MAJOR_VERSION_ARB = 0x2091;
    public const int WGL_CONTEXT_MINOR_VERSION_ARB = 0x2092;
    public const int WGL_CONTEXT_PROFILE_MASK_ARB = 0x9126;
    public const int WGL_CONTEXT_CORE_PROFILE_BIT_ARB = 0x00000001;

    // ==================== OpenGL 1.1 Static Entrypoints (opengl32.dll) ====================
    [DllImport("opengl32.dll")] public static extern void glViewport(int x, int y, int width, int height);
    [DllImport("opengl32.dll")] public static extern void glScissor(int x, int y, int width, int height);
    [DllImport("opengl32.dll")] public static extern void glClearColor(float r, float g, float b, float a);
    [DllImport("opengl32.dll")] public static extern void glClear(uint mask);
    [DllImport("opengl32.dll")] public static extern void glEnable(uint cap);
    [DllImport("opengl32.dll")] public static extern void glDisable(uint cap);
    [DllImport("opengl32.dll")] public static extern void glBlendFunc(uint sfactor, uint dfactor);
    [DllImport("opengl32.dll")] public static extern void glCullFace(uint mode);
    [DllImport("opengl32.dll")] public static extern void glPolygonMode(uint face, uint mode);
    [DllImport("opengl32.dll")] public static extern void glPolygonOffset(float factor, float units);
    [DllImport("opengl32.dll")] public static extern void glLineWidth(float width);
    [DllImport("opengl32.dll")] public static extern void glDepthMask(bool flag);
    [DllImport("opengl32.dll")] public static extern void glDrawArrays(uint mode, int first, int count);
    [DllImport("opengl32.dll")] public static extern void glDrawElements(uint mode, int count, uint type, IntPtr indices);
    [DllImport("opengl32.dll")] public static extern void glGenTextures(int n, uint* textures);
    [DllImport("opengl32.dll")] public static extern void glDeleteTextures(int n, uint* textures);
    [DllImport("opengl32.dll")] public static extern void glBindTexture(uint target, uint texture);
    [DllImport("opengl32.dll")] public static extern void glTexParameteri(uint target, uint pname, int param);
    [DllImport("opengl32.dll")] public static extern void glTexParameterfv(uint target, uint pname, float* paramsPtr);
    [DllImport("opengl32.dll")] public static extern void glTexImage2D(uint target, int level, int internalformat, int width, int height, int border, uint format, uint type, IntPtr pixels);
    [DllImport("opengl32.dll")] public static extern void glDrawBuffer(uint mode);
    [DllImport("opengl32.dll")] public static extern void glReadBuffer(uint mode);
    [DllImport("opengl32.dll")] public static extern void glReadPixels(int x, int y, int width, int height, uint format, uint type, IntPtr pixels);
    [DllImport("opengl32.dll")] public static extern void glFlush();

    [DllImport("opengl32.dll", CharSet = CharSet.Ansi)]
    public static extern IntPtr wglGetProcAddress(string procName);

    // ==================== Loaded OpenGL 3.3 Core Function Pointers ====================
    private static delegate* unmanaged[Stdcall]<int, uint*, void> _glGenVertexArrays;
    private static delegate* unmanaged[Stdcall]<uint, void> _glBindVertexArray;
    private static delegate* unmanaged[Stdcall]<int, uint*, void> _glDeleteVertexArrays;

    private static delegate* unmanaged[Stdcall]<int, uint*, void> _glGenBuffers;
    private static delegate* unmanaged[Stdcall]<uint, uint, void> _glBindBuffer;
    private static delegate* unmanaged[Stdcall]<int, uint*, void> _glDeleteBuffers;
    private static delegate* unmanaged[Stdcall]<uint, nint, void*, uint, void> _glBufferData;

    private static delegate* unmanaged[Stdcall]<uint, int, uint, byte, int, void*, void> _glVertexAttribPointer;
    private static delegate* unmanaged[Stdcall]<uint, void> _glEnableVertexAttribArray;

    private static delegate* unmanaged[Stdcall]<uint, uint> _glCreateShader;
    private static delegate* unmanaged[Stdcall]<uint, int, byte**, int*, void> _glShaderSource;
    private static delegate* unmanaged[Stdcall]<uint, void> _glCompileShader;
    private static delegate* unmanaged[Stdcall]<uint, uint, int*, void> _glGetShaderiv;
    private static delegate* unmanaged[Stdcall]<uint, int, int*, byte*, void> _glGetShaderInfoLog;
    private static delegate* unmanaged[Stdcall]<uint, void> _glDeleteShader;

    private static delegate* unmanaged[Stdcall]<uint> _glCreateProgram;
    private static delegate* unmanaged[Stdcall]<uint, uint, void> _glAttachShader;
    private static delegate* unmanaged[Stdcall]<uint, void> _glLinkProgram;
    private static delegate* unmanaged[Stdcall]<uint, uint, int*, void> _glGetProgramiv;
    private static delegate* unmanaged[Stdcall]<uint, int, int*, byte*, void> _glGetProgramInfoLog;
    private static delegate* unmanaged[Stdcall]<uint, void> _glUseProgram;
    private static delegate* unmanaged[Stdcall]<uint, void> _glDeleteProgram;

    private static delegate* unmanaged[Stdcall]<uint, byte*, int> _glGetUniformLocation;
    private static delegate* unmanaged[Stdcall]<int, int, void> _glUniform1i;
    private static delegate* unmanaged[Stdcall]<int, float, void> _glUniform1f;
    private static delegate* unmanaged[Stdcall]<int, float, float, float, void> _glUniform3f;
    private static delegate* unmanaged[Stdcall]<int, int, byte, float*, void> _glUniformMatrix4fv;

    private static delegate* unmanaged[Stdcall]<uint, void> _glActiveTexture;
    private static delegate* unmanaged[Stdcall]<uint, void> _glGenerateMipmap;
    private static delegate* unmanaged[Stdcall]<int, uint*, void> _glGenFramebuffers;
    private static delegate* unmanaged[Stdcall]<uint, uint, void> _glBindFramebuffer;
    private static delegate* unmanaged[Stdcall]<int, uint*, void> _glDeleteFramebuffers;
    private static delegate* unmanaged[Stdcall]<uint, uint, uint, uint, int, void> _glFramebufferTexture2D;

    private static delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int*, IntPtr> _wglCreateContextAttribsARB;
    private static delegate* unmanaged[Stdcall]<int, int> _wglSwapIntervalEXT;

    private static bool _extensionsLoaded;

    private static IntPtr GetAnyProc(string name)
    {
        IntPtr p = wglGetProcAddress(name);
        if (p == IntPtr.Zero || p == new IntPtr(1) || p == new IntPtr(2) || p == new IntPtr(3) || p == new IntPtr(-1))
        {
            IntPtr mod = Win32.GetModuleHandle("opengl32.dll");
            if (mod != IntPtr.Zero) p = Win32.GetProcAddress(mod, name);
        }
        return p;
    }

    public static void LoadCoreFunctions()
    {
        if (_extensionsLoaded) return;
        _glGenVertexArrays = (delegate* unmanaged[Stdcall]<int, uint*, void>)GetAnyProc("glGenVertexArrays");
        _glBindVertexArray = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glBindVertexArray");
        _glDeleteVertexArrays = (delegate* unmanaged[Stdcall]<int, uint*, void>)GetAnyProc("glDeleteVertexArrays");

        _glGenBuffers = (delegate* unmanaged[Stdcall]<int, uint*, void>)GetAnyProc("glGenBuffers");
        _glBindBuffer = (delegate* unmanaged[Stdcall]<uint, uint, void>)GetAnyProc("glBindBuffer");
        _glDeleteBuffers = (delegate* unmanaged[Stdcall]<int, uint*, void>)GetAnyProc("glDeleteBuffers");
        _glBufferData = (delegate* unmanaged[Stdcall]<uint, nint, void*, uint, void>)GetAnyProc("glBufferData");

        _glVertexAttribPointer = (delegate* unmanaged[Stdcall]<uint, int, uint, byte, int, void*, void>)GetAnyProc("glVertexAttribPointer");
        _glEnableVertexAttribArray = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glEnableVertexAttribArray");

        _glCreateShader = (delegate* unmanaged[Stdcall]<uint, uint>)GetAnyProc("glCreateShader");
        _glShaderSource = (delegate* unmanaged[Stdcall]<uint, int, byte**, int*, void>)GetAnyProc("glShaderSource");
        _glCompileShader = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glCompileShader");
        _glGetShaderiv = (delegate* unmanaged[Stdcall]<uint, uint, int*, void>)GetAnyProc("glGetShaderiv");
        _glGetShaderInfoLog = (delegate* unmanaged[Stdcall]<uint, int, int*, byte*, void>)GetAnyProc("glGetShaderInfoLog");
        _glDeleteShader = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glDeleteShader");

        _glCreateProgram = (delegate* unmanaged[Stdcall]<uint>)GetAnyProc("glCreateProgram");
        _glAttachShader = (delegate* unmanaged[Stdcall]<uint, uint, void>)GetAnyProc("glAttachShader");
        _glLinkProgram = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glLinkProgram");
        _glGetProgramiv = (delegate* unmanaged[Stdcall]<uint, uint, int*, void>)GetAnyProc("glGetProgramiv");
        _glGetProgramInfoLog = (delegate* unmanaged[Stdcall]<uint, int, int*, byte*, void>)GetAnyProc("glGetProgramInfoLog");
        _glUseProgram = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glUseProgram");
        _glDeleteProgram = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glDeleteProgram");

        _glGetUniformLocation = (delegate* unmanaged[Stdcall]<uint, byte*, int>)GetAnyProc("glGetUniformLocation");
        _glUniform1i = (delegate* unmanaged[Stdcall]<int, int, void>)GetAnyProc("glUniform1i");
        _glUniform1f = (delegate* unmanaged[Stdcall]<int, float, void>)GetAnyProc("glUniform1f");
        _glUniform3f = (delegate* unmanaged[Stdcall]<int, float, float, float, void>)GetAnyProc("glUniform3f");
        _glUniformMatrix4fv = (delegate* unmanaged[Stdcall]<int, int, byte, float*, void>)GetAnyProc("glUniformMatrix4fv");

        _glActiveTexture = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glActiveTexture");
        _glGenerateMipmap = (delegate* unmanaged[Stdcall]<uint, void>)GetAnyProc("glGenerateMipmap");
        _glGenFramebuffers = (delegate* unmanaged[Stdcall]<int, uint*, void>)GetAnyProc("glGenFramebuffers");
        _glBindFramebuffer = (delegate* unmanaged[Stdcall]<uint, uint, void>)GetAnyProc("glBindFramebuffer");
        _glDeleteFramebuffers = (delegate* unmanaged[Stdcall]<int, uint*, void>)GetAnyProc("glDeleteFramebuffers");
        _glFramebufferTexture2D = (delegate* unmanaged[Stdcall]<uint, uint, uint, uint, int, void>)GetAnyProc("glFramebufferTexture2D");

        _wglCreateContextAttribsARB = (delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int*, IntPtr>)GetAnyProc("wglCreateContextAttribsARB");
        _wglSwapIntervalEXT = (delegate* unmanaged[Stdcall]<int, int>)GetAnyProc("wglSwapIntervalEXT");
        _extensionsLoaded = true;
    }

    public static IntPtr TryCreateCoreContext(IntPtr hdc)
    {
        if (_wglCreateContextAttribsARB == null) return IntPtr.Zero;
        int* attribs = stackalloc int[]
        {
            WGL_CONTEXT_MAJOR_VERSION_ARB, 3,
            WGL_CONTEXT_MINOR_VERSION_ARB, 3,
            WGL_CONTEXT_PROFILE_MASK_ARB, WGL_CONTEXT_CORE_PROFILE_BIT_ARB,
            0
        };
        return _wglCreateContextAttribsARB(hdc, IntPtr.Zero, attribs);
    }

    public static void SetSwapInterval(int interval)
    {
        if (_wglSwapIntervalEXT != null) _wglSwapIntervalEXT(interval);
    }

    public static uint GenVertexArray()
    {
        uint id = 0;
        _glGenVertexArrays(1, &id);
        return id;
    }

    public static void BindVertexArray(uint vao) => _glBindVertexArray(vao);

    public static void DeleteVertexArray(uint vao)
    {
        if (vao != 0) _glDeleteVertexArrays(1, &vao);
    }

    public static uint GenBuffer()
    {
        uint id = 0;
        _glGenBuffers(1, &id);
        return id;
    }

    public static void BindBuffer(uint target, uint vbo) => _glBindBuffer(target, vbo);

    public static void DeleteBuffer(uint vbo)
    {
        if (vbo != 0) _glDeleteBuffers(1, &vbo);
    }

    public static void BufferDataFloat(uint target, float[] data, uint usage)
    {
        fixed (float* ptr = data)
        {
            _glBufferData(target, (nint)(data.Length * sizeof(float)), ptr, usage);
        }
    }

    public static void BufferDataUInt(uint target, uint[] data, uint usage)
    {
        fixed (uint* ptr = data)
        {
            _glBufferData(target, (nint)(data.Length * sizeof(uint)), ptr, usage);
        }
    }

    public static void VertexAttribPointer(uint index, int size, uint type, bool normalized, int strideBytes, int offsetBytes)
    {
        _glVertexAttribPointer(index, size, type, normalized ? (byte)1 : (byte)0, strideBytes, (void*)(nint)offsetBytes);
    }

    public static void EnableVertexAttribArray(uint index) => _glEnableVertexAttribArray(index);

    public static uint CompileShader(uint type, string source)
    {
        uint shader = _glCreateShader(type);
        byte[] bytes = Encoding.UTF8.GetBytes(source + "\0");
        int len = bytes.Length - 1;
        fixed (byte* ptr = bytes)
        {
            byte* p = ptr;
            _glShaderSource(shader, 1, &p, &len);
        }
        _glCompileShader(shader);
        int status = 0;
        _glGetShaderiv(shader, COMPILE_STATUS, &status);
        if (status == 0)
        {
            byte* buf = stackalloc byte[2048];
            int outLen = 0;
            _glGetShaderInfoLog(shader, 2048, &outLen, buf);
            string log = Marshal.PtrToStringUTF8((IntPtr)buf, outLen) ?? "Unknown shader compile error";
            _glDeleteShader(shader);
            throw new InvalidOperationException($"GLSL compile error ({type}): {log}");
        }
        return shader;
    }

    public static uint LinkProgram(string vsSource, string fsSource)
    {
        uint vs = CompileShader(VERTEX_SHADER, vsSource);
        uint fs = CompileShader(FRAGMENT_SHADER, fsSource);
        uint prog = _glCreateProgram();
        _glAttachShader(prog, vs);
        _glAttachShader(prog, fs);
        _glLinkProgram(prog);
        _glDeleteShader(vs);
        _glDeleteShader(fs);

        int status = 0;
        _glGetProgramiv(prog, LINK_STATUS, &status);
        if (status == 0)
        {
            byte* buf = stackalloc byte[2048];
            int outLen = 0;
            _glGetProgramInfoLog(prog, 2048, &outLen, buf);
            string log = Marshal.PtrToStringUTF8((IntPtr)buf, outLen) ?? "Unknown link error";
            _glDeleteProgram(prog);
            throw new InvalidOperationException($"GLSL link error: {log}");
        }
        return prog;
    }

    public static void UseProgram(uint program) => _glUseProgram(program);
    public static void DeleteProgram(uint program)
    {
        if (program != 0) _glDeleteProgram(program);
    }

    public static int GetUniformLocation(uint program, string name)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(name + "\0");
        fixed (byte* ptr = bytes) return _glGetUniformLocation(program, ptr);
    }

    public static void Uniform1i(int loc, int v) { if (loc >= 0) _glUniform1i(loc, v); }
    public static void Uniform1f(int loc, float v) { if (loc >= 0) _glUniform1f(loc, v); }
    public static void Uniform3f(int loc, float x, float y, float z) { if (loc >= 0) _glUniform3f(loc, x, y, z); }
    public static void Uniform3f(int loc, Vec3 v) { if (loc >= 0) _glUniform3f(loc, v.X, v.Y, v.Z); }

    public static void UniformMatrix4(int loc, Mat4 mat)
    {
        if (loc < 0) return;
        fixed (float* ptr = mat.M) _glUniformMatrix4fv(loc, 1, 0, ptr);
    }

    public static void ActiveTexture(uint textureUnit) => _glActiveTexture(textureUnit);

    public static uint UploadRgbaTexture(RawImageData img)
    {
        uint id = 0;
        glGenTextures(1, &id);
        glBindTexture(TEXTURE_2D, id);
        glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_S, (int)REPEAT);
        glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_T, (int)REPEAT);
        glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, (int)LINEAR_MIPMAP_LINEAR);
        glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, (int)LINEAR);
        fixed (byte* ptr = img.Rgba)
        {
            glTexImage2D(TEXTURE_2D, 0, (int)RGBA8, img.Width, img.Height, 0, RGBA, UNSIGNED_BYTE, (IntPtr)ptr);
        }
        _glGenerateMipmap(TEXTURE_2D);
        glBindTexture(TEXTURE_2D, 0);
        return id;
    }

    public static void DeleteTexture(uint id)
    {
        if (id != 0) glDeleteTextures(1, &id);
    }

    public static (uint Fbo, uint DepthTex) CreateShadowMapTarget(int size)
    {
        uint fbo = 0, tex = 0;
        _glGenFramebuffers(1, &fbo);
        glGenTextures(1, &tex);
        glBindTexture(TEXTURE_2D, tex);
        glTexImage2D(TEXTURE_2D, 0, (int)DEPTH_COMPONENT24, size, size, 0, DEPTH_COMPONENT, FLOAT, IntPtr.Zero);
        glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, (int)LINEAR);
        glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, (int)LINEAR);
        glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_S, (int)CLAMP_TO_BORDER);
        glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_T, (int)CLAMP_TO_BORDER);
        float* border = stackalloc float[] { 1f, 1f, 1f, 1f };
        glTexParameterfv(TEXTURE_2D, TEXTURE_BORDER_COLOR, border);

        _glBindFramebuffer(FRAMEBUFFER, fbo);
        _glFramebufferTexture2D(FRAMEBUFFER, DEPTH_ATTACHMENT, TEXTURE_2D, tex, 0);
        glDrawBuffer(NONE);
        glReadBuffer(NONE);
        _glBindFramebuffer(FRAMEBUFFER, 0);
        glBindTexture(TEXTURE_2D, 0);
        return (fbo, tex);
    }

    public static void BindFramebuffer(uint fbo) => _glBindFramebuffer(FRAMEBUFFER, fbo);

    public static void DeleteFramebuffer(uint fbo)
    {
        if (fbo != 0) _glDeleteFramebuffers(1, &fbo);
    }
}

public static class Win32
{
    public const int WS_CHILD = 0x40000000;
    public const int WS_VISIBLE = 0x10000000;
    public const int WS_CLIPSIBLINGS = 0x04000000;
    public const int WS_CLIPCHILDREN = 0x02000000;
    public const uint CS_OWNDC = 0x0020;

    public const uint PFD_DRAW_TO_WINDOW = 0x00000004;
    public const uint PFD_SUPPORT_OPENGL = 0x00000020;
    public const uint PFD_DOUBLEBUFFER = 0x00000001;
    public const byte PFD_TYPE_RGBA = 0;
    public const byte PFD_MAIN_PLANE = 0;

    public const int WM_MOUSEMOVE = 0x0200;
    public const int WM_LBUTTONDOWN = 0x0201;
    public const int WM_LBUTTONUP = 0x0202;
    public const int WM_RBUTTONDOWN = 0x0204;
    public const int WM_RBUTTONUP = 0x0205;
    public const int WM_MBUTTONDOWN = 0x0207;
    public const int WM_MBUTTONUP = 0x0208;
    public const int WM_MOUSEWHEEL = 0x020A;
    public const int WM_DROPFILES = 0x0233;
    public const int WM_ERASEBKGND = 0x0014;

    public const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct WNDCLASSEX
    {
        public uint cbSize;
        public uint style;
        public IntPtr lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public IntPtr hInstance;
        public IntPtr hIcon;
        public IntPtr hCursor;
        public IntPtr hbrBackground;
        public string? lpszMenuName;
        public string lpszClassName;
        public IntPtr hIconSm;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PIXELFORMATDESCRIPTOR
    {
        public ushort nSize;
        public ushort nVersion;
        public uint dwFlags;
        public byte iPixelType;
        public byte cColorBits;
        public byte cRedBits;
        public byte cRedShift;
        public byte cGreenBits;
        public byte cGreenShift;
        public byte cBlueBits;
        public byte cBlueShift;
        public byte cAlphaBits;
        public byte cAlphaShift;
        public byte cAccumBits;
        public byte cAccumRedBits;
        public byte cAccumGreenBits;
        public byte cAccumBlueBits;
        public byte cAccumAlphaBits;
        public byte cDepthBits;
        public byte cStencilBits;
        public byte cAuxBuffers;
        public byte iLayerType;
        public byte bReserved;
        public uint dwLayerMask;
        public uint dwVisibleMask;
        public uint dwDamageMask;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr GetModuleHandle(string? lpModuleName);

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi)]
    public static extern IntPtr GetProcAddress(IntPtr hModule, string procName);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern ushort RegisterClassEx(ref WNDCLASSEX lpwcx);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateWindowEx(
        int dwExStyle, string lpClassName, string lpWindowName, int dwStyle,
        int x, int y, int nWidth, int nHeight,
        IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);

    [DllImport("user32.dll")]
    public static extern bool DestroyWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr DefWindowProc(IntPtr hWnd, uint uMsg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("user32.dll")]
    public static extern IntPtr SetCapture(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    public static extern IntPtr SetFocus(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr LoadCursor(IntPtr hInstance, int lpCursorName);

    [DllImport("gdi32.dll")]
    public static extern int ChoosePixelFormat(IntPtr hdc, ref PIXELFORMATDESCRIPTOR ppfd);

    [DllImport("gdi32.dll")]
    public static extern bool SetPixelFormat(IntPtr hdc, int format, ref PIXELFORMATDESCRIPTOR ppfd);

    [DllImport("gdi32.dll")]
    public static extern bool SwapBuffers(IntPtr hdc);

    [DllImport("opengl32.dll")]
    public static extern IntPtr wglCreateContext(IntPtr hdc);

    [DllImport("opengl32.dll")]
    public static extern bool wglMakeCurrent(IntPtr hdc, IntPtr hglrc);

    [DllImport("opengl32.dll")]
    public static extern bool wglDeleteContext(IntPtr hglrc);

    [DllImport("shell32.dll")]
    public static extern void DragAcceptFiles(IntPtr hWnd, bool fAccept);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern uint DragQueryFile(IntPtr hDrop, uint iFile, StringBuilder? lpszFile, uint cch);

    [DllImport("shell32.dll")]
    public static extern void DragFinish(IntPtr hDrop);

    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    public static void SetTitleBarTheme(IntPtr hwnd, bool dark)
    {
        if (hwnd == IntPtr.Zero) return;
        int val = dark ? 1 : 0;
        _ = DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref val, sizeof(int));
    }
}
