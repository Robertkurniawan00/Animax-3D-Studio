using System;
using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using AnimaxStudio.Native.Engine;
using AnimaxStudio.Native.Services;

namespace AnimaxStudio.Native;

public partial class ThemeDialog : Window
{
    private readonly UiThemeConfig _cfg;
    private readonly Window _hostWindow;
    private bool _suppress;

    public ThemeDialog(UiThemeConfig config, Window hostWindow, string lang)
    {
        InitializeComponent();
        _cfg = config;
        _hostWindow = hostWindow;

        LblTitle.Text = LocalizationService.T(lang, "theme.title");
        LblPresets.Text = LocalizationService.T(lang, "theme.presets");
        LblAccent.Text = LocalizationService.T(lang, "theme.accent");
        LblPanel.Text = LocalizationService.T(lang, "theme.panel");
        LblBg.Text = LocalizationService.T(lang, "theme.bg");
        LblDensity.Text = LocalizationService.T(lang, "theme.density");
        BtnReset.Content = LocalizationService.T(lang, "theme.reset");
        BtnClose.Content = LocalizationService.T(lang, "theme.close");
        Title = LblTitle.Text;

        SyncFields();
        SourceInitialized += (_, _) =>
        {
            var p = ThemeManager.Presets.GetValueOrDefault(_cfg.Preset, ThemeManager.Presets["blender"]);
            Win32.SetTitleBarTheme(new WindowInteropHelper(this).Handle, !p.IsLight);
        };
    }

    private void SyncFields()
    {
        _suppress = true;
        TxtAccent.Text = _cfg.Accent;
        TxtPanel.Text = _cfg.Panel;
        TxtBg.Text = _cfg.Bg;
        foreach (ComboBoxItem item in CmbFont.Items)
        {
            if (double.TryParse(item.Tag?.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out double fs)
                && Math.Abs(fs - _cfg.FontSize) < 0.3)
            {
                CmbFont.SelectedItem = item;
                break;
            }
        }
        if (CmbFont.SelectedItem == null) CmbFont.SelectedIndex = 1;
        _suppress = false;
    }

    private void ApplyNow()
    {
        ThemeManager.Apply(_cfg, _hostWindow, persist: true);
        var p = ThemeManager.Presets.GetValueOrDefault(_cfg.Preset, ThemeManager.Presets["blender"]);
        Win32.SetTitleBarTheme(new WindowInteropHelper(this).Handle, !p.IsLight);
    }

    private void Preset_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button { Tag: string key }) return;
        if (!ThemeManager.Presets.TryGetValue(key, out var p)) return;
        _cfg.Preset = p.Key;
        _cfg.Accent = p.Accent;
        _cfg.Panel = p.Panel;
        _cfg.Bg = p.Bg;
        SyncFields();
        ApplyNow();
    }

    private void QuickAccent_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button { Tag: string hex }) return;
        _cfg.Accent = hex;
        SyncFields();
        ApplyNow();
    }

    private void HexChanged(object sender, TextChangedEventArgs e)
    {
        if (_suppress) return;
        bool changed = false;
        if (TxtAccent.Text.Trim().Length == 7) { _cfg.Accent = TxtAccent.Text.Trim(); changed = true; }
        if (TxtPanel.Text.Trim().Length == 7) { _cfg.Panel = TxtPanel.Text.Trim(); changed = true; }
        if (TxtBg.Text.Trim().Length == 7) { _cfg.Bg = TxtBg.Text.Trim(); changed = true; }
        if (changed) ApplyNow();
    }

    private void FontChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppress) return;
        if (CmbFont.SelectedItem is ComboBoxItem { Tag: string s } &&
            double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double fs))
        {
            _cfg.FontSize = fs;
            ApplyNow();
        }
    }

    private void Reset_Click(object sender, RoutedEventArgs e)
    {
        var def = ThemeManager.Presets["blender"];
        _cfg.Preset = "blender";
        _cfg.Accent = def.Accent;
        _cfg.Panel = def.Panel;
        _cfg.Bg = def.Bg;
        _cfg.FontSize = 11.5;
        SyncFields();
        ApplyNow();
    }

    private void Close_Click(object sender, RoutedEventArgs e) => Close();
}
