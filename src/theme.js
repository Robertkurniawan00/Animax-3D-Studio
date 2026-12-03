const STORAGE_KEY = "animax_ui_theme_v1";

export const THEME_PRESETS = {
  blender: {
    label: "Blender Dark",
    bg: "#1b1b1d",
    panel: "#252528",
    panelAlt: "#1f1f23",
    surface: "#333338",
    border: "#3f3f46",
    accent: "#e87d0d",
    text: "#e5e7eb",
    muted: "#9ca3af",
    codeBg: "#131316",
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
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((num >> 16) & 255) + delta);
  const g = clamp(((num >> 8) & 255) + delta);
  const b = clamp((num & 255) + delta);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(232, 125, 13, ${alpha})`;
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
  const density = config.density || "12";

  const root = document.documentElement;
  const panelShift = base.isLight ? -12 : 12;
  const hoverAccent = adjustHexBrightness(accent, base.isLight ? -18 : 22);

  root.style.setProperty("--bg", bg);
  root.style.setProperty("--panel", panel);
  root.style.setProperty("--panel-alt", config.panel ? adjustHexBrightness(panel, base.isLight ? -8 : -6) : base.panelAlt);
  root.style.setProperty("--surface", config.panel ? adjustHexBrightness(panel, panelShift) : base.surface);
  root.style.setProperty("--border", config.panel ? adjustHexBrightness(panel, base.isLight ? -28 : 24) : base.border);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-hover", hoverAccent);
  root.style.setProperty("--accent-soft", hexToRgba(accent, 0.22));
  root.style.setProperty("--text", base.text);
  root.style.setProperty("--text-strong", base.isLight ? "#0f172a" : "#ffffff");
  root.style.setProperty("--muted", base.muted);
  root.style.setProperty("--code-bg", base.codeBg);
  root.style.setProperty("--code-text", "#dbeafe");
  root.style.setProperty("--ui-font-size", `${density}px`);

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ preset: config.preset, accent, panel, bg, density }));
    } catch {
      // Ignore storage quota errors
    }
  }
}
