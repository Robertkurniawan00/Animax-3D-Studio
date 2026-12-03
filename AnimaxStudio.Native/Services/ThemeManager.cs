using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using AnimaxStudio.Native.Engine;

namespace AnimaxStudio.Native.Services;

public sealed record ThemePreset(
    string Key,
    string Label,
    string Bg,
    string Panel,
    string PanelAlt,
    string Surface,
    string Border,
    string Accent,
    string Text,
    string Muted,
    string CodeBg,
    bool IsLight);

public sealed class UiThemeConfig
{
    public string Preset { get; set; } = "blender";
    public string Accent { get; set; } = "#E87D0D";
    public string Panel { get; set; } = "#252528";
    public string Bg { get; set; } = "#1B1B1D";
    public double FontSize { get; set; } = 12.0;
}

public static class ThemeManager
{
    private static readonly string ConfigPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "AnimaxStudioNative",
        "theme.json");

    public static readonly Dictionary<string, ThemePreset> Presets = new()
    {
        ["blender"] = new("blender", "Blender Dark", "#1B1B1D", "#252528", "#1F1F23", "#333338", "#3F3F46", "#E87D0D", "#E5E7EB", "#9CA3AF", "#131316", false),
        ["marmoset"] = new("marmoset", "Marmoset Slate", "#141821", "#1C2230", "#171C28", "#283044", "#343F58", "#3B82F6", "#E2E8F0", "#94A3B8", "#0F131B", false),
        ["unreal"] = new("unreal", "Unreal Graphite", "#111215", "#191B20", "#14161A", "#252830", "#323642", "#0EA5E9", "#F1F5F9", "#94A3B8", "#0B0C0E", false),
        ["emerald"] = new("emerald", "Emerald Studio", "#121916", "#1A2420", "#151E1A", "#25332D", "#31443C", "#10B981", "#E6F4EE", "#8FB3A4", "#0D1210", false),
        ["crimson"] = new("crimson", "Crimson Pro", "#1A1416", "#251D20", "#1F181A", "#34292D", "#46373D", "#F43F5E", "#F5E8EB", "#B3949C", "#120D0F", false),
        ["light"] = new("light", "Studio Light", "#DFE3EA", "#F3F4F6", "#E5E7EB", "#FFFFFF", "#CBD5E1", "#2563EB", "#111827", "#4B5563", "#1E293B", true),
    };

    public static UiThemeConfig Load()
    {
        try
        {
            if (File.Exists(ConfigPath))
            {
                var cfg = JsonSerializer.Deserialize<UiThemeConfig>(File.ReadAllText(ConfigPath));
                if (cfg != null) return cfg;
            }
        }
        catch { /* ignore corrupted theme config */ }
        return new UiThemeConfig();
    }

    public static void Apply(UiThemeConfig cfg, Window? mainWindow = null, bool persist = true)
    {
        var baseP = Presets.GetValueOrDefault(cfg.Preset, Presets["blender"]);
        Color bgCol = ParseColor(cfg.Bg, baseP.Bg);
        Color panelCol = ParseColor(cfg.Panel, baseP.Panel);
        Color accentCol = ParseColor(cfg.Accent, baseP.Accent);

        bool customPanel = !string.Equals(cfg.Panel, baseP.Panel, StringComparison.OrdinalIgnoreCase);
        Color panelAltCol = customPanel ? ShiftColor(panelCol, baseP.IsLight ? -10 : -8) : ParseColor(baseP.PanelAlt, baseP.PanelAlt);
        Color surfaceCol = customPanel ? ShiftColor(panelCol, baseP.IsLight ? -14 : 14) : ParseColor(baseP.Surface, baseP.Surface);
        Color borderCol = customPanel ? ShiftColor(panelCol, baseP.IsLight ? -30 : 26) : ParseColor(baseP.Border, baseP.Border);
        Color accentHover = ShiftColor(accentCol, baseP.IsLight ? -18 : 22);
        Color accentSoft = Color.FromArgb(56, accentCol.R, accentCol.G, accentCol.B);
        Color textCol = ParseColor(baseP.Text, baseP.Text);
        Color textStrong = baseP.IsLight ? Color.FromRgb(15, 23, 42) : Colors.White;
        Color mutedCol = ParseColor(baseP.Muted, baseP.Muted);
        Color codeBgCol = ParseColor(baseP.CodeBg, baseP.CodeBg);

        var res = Application.Current.Resources;
        res["BgBrush"] = FreezeBrush(bgCol);
        res["PanelBrush"] = FreezeBrush(panelCol);
        res["PanelAltBrush"] = FreezeBrush(panelAltCol);
        res["SurfaceBrush"] = FreezeBrush(surfaceCol);
        res["BorderBrushTheme"] = FreezeBrush(borderCol);
        res["AccentBrush"] = FreezeBrush(accentCol);
        res["AccentHoverBrush"] = FreezeBrush(accentHover);
        res["AccentSoftBrush"] = FreezeBrush(accentSoft);
        res["TextBrush"] = FreezeBrush(textCol);
        res["TextStrongBrush"] = FreezeBrush(textStrong);
        res["MutedBrush"] = FreezeBrush(mutedCol);
        res["CodeBgBrush"] = FreezeBrush(codeBgCol);

        if (mainWindow != null)
        {
            mainWindow.FontSize = Math.Clamp(cfg.FontSize, 10.5, 15.0);
            IntPtr hwnd = new WindowInteropHelper(mainWindow).Handle;
            Win32.SetTitleBarTheme(hwnd, !baseP.IsLight);
        }

        if (persist)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(ConfigPath)!);
                File.WriteAllText(ConfigPath, JsonSerializer.Serialize(cfg, new JsonSerializerOptions { WriteIndented = true }));
            }
            catch { /* ignore IO errors */ }
        }
    }

    public static string ToHex(Color c) => $"#{c.R:X2}{c.G:X2}{c.B:X2}";

    public static Color ParseColor(string? hex, string fallbackHex)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(hex))
            {
                var converted = ColorConverter.ConvertFromString(hex.Trim());
                if (converted is Color c) return c;
            }
        }
        catch { /* fallback below */ }
        return (Color)ColorConverter.ConvertFromString(fallbackHex);
    }

    private static SolidColorBrush FreezeBrush(Color c)
    {
        var b = new SolidColorBrush(c);
        b.Freeze();
        return b;
    }

    private static Color ShiftColor(Color c, int delta)
    {
        static byte Clamp(int v) => (byte)Math.Clamp(v, 0, 255);
        return Color.FromRgb(Clamp(c.R + delta), Clamp(c.G + delta), Clamp(c.B + delta));
    }
}
