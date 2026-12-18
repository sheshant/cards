// Player preferences, remembered on this device.

export type ThemeName = "maroon" | "indigo" | "dark-green";
export const THEMES: { id: ThemeName; name: string }[] = [
  { id: "maroon", name: "Maroon" },
  { id: "indigo", name: "Indigo" },
  { id: "dark-green", name: "Dark green" },
];

export interface Settings {
  theme: ThemeName;
  music: number;
  effects: number;
  vibration: boolean;
}

const KEY = "taash:settings";
export const DEFAULTS: Settings = { theme: "maroon", music: 0.5, effects: 0.8, vibration: true };

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const s = { ...DEFAULTS, ...saved };
    if (!THEMES.some((t) => t.id === s.theme)) s.theme = DEFAULTS.theme;
    return s;
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private browsing can refuse storage; settings then last for this visit only.
  }
}
