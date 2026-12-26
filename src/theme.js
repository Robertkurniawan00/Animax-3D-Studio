const STORAGE_KEY = "animax_ui_theme_v1";

export const THEME_PRESETS = {
  blender: {
    label: "Blender Dark",
    bg: "#141517",
    panel: "#1c1d20",
    panelAlt: "#18191c",
    surface: "#25272b",
    border: "rgba(255, 255, 255, 0.08)",
    borderStrong: "rgba(255, 255, 255, 0.14)",
    accent: "#d9771c",
    text: "#d6d8dc",
    muted: "#7f848f",
    codeBg: "#111214",
    isLight: false,
  },
  marmoset: {
    label: "Marmoset Slate",
    bg: "#141821",
    panel: "#1c2230",
    panelAlt: "#171c28",
    surface: "#283044",
    border: "#343f58",
    accent: "#3b82f6",
    text: "#e2e8f0",
    muted: "#94a3b8",
    codeBg: "#0f131b",
    isLight: false,
  },
  unreal: {
    label: "Unreal Graphite",
    bg: "#111215",
    panel: "#191b20",
    panelAlt: "#14161a",
    surface: "#252830",
    border: "#323642",
    accent: "#0ea5e9",
    text: "#f1f5f9",
    muted: "#94a3b8",
    codeBg: "#0b0c0e",
    isLight: false,
  },
  emerald: {
    label: "Emerald Studio",
    bg: "#121916",
    panel: "#1a2420",
    panelAlt: "#151e1a",
    surface: "#25332d",
    border: "#31443c",
    accent: "#10b981",
    text: "#e6f4ee",
    muted: "#8fb3a4",
    codeBg: "#0d1210",
    isLight: false,
  },
  crimson: {
    label: "Crimson Pro",
    bg: "#1a1416",
    panel: "#251d20",
    panelAlt: "#1f181a",
    surface: "#34292d",
    border: "#46373d",
    accent: "#f43f5e",
    text: "#f5e8eb",
    muted: "#b3949c",
    codeBg: "#120d0f",
    isLight: false,
  },
  light: {
    label: "Studio Light",
    bg: "#dfe3ea",
    panel: "#f3f4f6",
    panelAlt: "#e5e7eb",
    surface: "#ffffff",
    border: "#cbd5e1",
    accent: "#2563eb",
    text: "#111827",
    muted: "#4b5563",
    codeBg: "#1e293b",
    isLight: true,
  },
};

function adjustHexBrightness(hex, delta) {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hex;
  const num = parseInt(clean, 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((num >> 16) & 255) + delta);
  const g = clamp(((num >> 8) & 255) + delta);
  const b = clamp((num & 255) + delta);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(217, 119, 28, ${alpha})`;
  const num = parseInt(clean, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

export function loadSavedThemeConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        preset: parsed.preset || "blender",
        accent: parsed.accent || THEME_PRESETS.blender.accent,
        panel: parsed.panel || THEME_PRESETS.blender.panel,
        bg: parsed.bg || THEME_PRESETS.blender.bg,
        density: parsed.density || "12",
      };
    }
  } catch {
    // Ignore storage access errors
  }
  return {
    preset: "blender",
    accent: THEME_PRESETS.blender.accent,
    panel: THEME_PRESETS.blender.panel,
    bg: THEME_PRESETS.blender.bg,
    density: "12",
  };
}

export function applyUiTheme(config, persist = true) {
  const base = THEME_PRESETS[config.preset] || THEME_PRESETS.blender;
  const accent = config.accent || base.accent;
  const panel = config.panel || base.panel;
  const bg = config.bg || base.bg;
  const densityNum = Number(config.density);
  const density = Number.isFinite(densityNum) ? String(Math.max(10, Math.min(16, densityNum))) : "12";

  const root = document.documentElement;
  const panelShift = base.isLight ? -12 : 12;
  const hoverAccent = adjustHexBrightness(accent, base.isLight ? -18 : 22);

  root.style.setProperty("--bg", bg);
  root.style.setProperty("--panel", panel);
  root.style.setProperty("--panel-alt", config.panel && config.panel !== base.panel ? adjustHexBrightness(panel, base.isLight ? -8 : -5) : base.panelAlt);
  root.style.setProperty("--surface", config.panel && config.panel !== base.panel ? adjustHexBrightness(panel, panelShift) : base.surface);
  root.style.setProperty("--border", base.border || (base.isLight ? "rgba(15, 23, 42, 0.11)" : "rgba(255, 255, 255, 0.08)"));
  root.style.setProperty("--border-strong", base.borderStrong || (base.isLight ? "rgba(15, 23, 42, 0.2)" : "rgba(255, 255, 255, 0.14)"));
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-hover", hoverAccent);
  root.style.setProperty("--accent-soft", hexToRgba(accent, 0.16));
  root.style.setProperty("--text", base.text);
  root.style.setProperty("--text-strong", base.isLight ? "#0f172a" : "#f3f4f6");
  root.style.setProperty("--muted", base.muted);
  root.style.setProperty("--code-bg", base.codeBg);
  root.style.setProperty("--code-text", "#c9d5e6");
  root.style.setProperty("--ui-font-size", `${density}px`);

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ preset: config.preset, accent, panel, bg, density }));
    } catch {
      // Ignore storage quota errors
    }
  }
}
