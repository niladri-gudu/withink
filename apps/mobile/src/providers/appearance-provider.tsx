import * as React from 'react';
import { Platform, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  isAccentId,
  isFontId,
  isPaletteId,
  isUiFontId,
  resolveAppearanceTheme,
  type AccentId,
  type FontId,
  type PaletteId,
  type UiFontId,
} from '@withink/tokens/native';

import { buildAppTheme, type AppTheme } from '@/constants/theme';

const STORAGE_KEY = 'withink.appearance.v2';
const LEGACY_KEYS = [
  'withink-palette',
  'withink-font',
  'withink-accent',
  'withink-paper-scale',
  'withink.appearance.v1',
] as const;

export interface AppearancePrefs {
  /** The sky: midnight / aurora / ember / lunar / dusk. */
  palette: PaletteId;
  /** The reading face. */
  font: FontId;
  /** The interface face. */
  uiFont: UiFontId;
  accent: AccentId;
  /** Hue 0–359 for the `custom` accent. */
  accentHue: number;
  /** Web parity: 0.80–1.20, default 1. */
  scale: number;
}

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  palette: 'midnight',
  font: 'literata',
  uiFont: 'schibsted',
  accent: 'gold',
  accentHue: 78,
  scale: 1,
};

function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.2, Math.max(0.8, Math.round(value * 100) / 100));
}

function clampHue(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_APPEARANCE.accentHue;
  return ((Math.round(value) % 360) + 360) % 360;
}

type StoredPrefs = Partial<AppearancePrefs> & { paperScale?: unknown };

function normalize(stored: StoredPrefs): AppearancePrefs {
  // v1 stored a single `paperScale`; carry it across if present.
  const scale =
    typeof stored.scale === 'number'
      ? stored.scale
      : typeof stored.paperScale === 'number'
        ? stored.paperScale
        : DEFAULT_APPEARANCE.scale;
  return {
    palette: isPaletteId(stored.palette ?? '')
      ? stored.palette!
      : DEFAULT_APPEARANCE.palette,
    font: isFontId(stored.font ?? '')
      ? stored.font!
      : DEFAULT_APPEARANCE.font,
    uiFont: isUiFontId(stored.uiFont ?? '')
      ? stored.uiFont!
      : DEFAULT_APPEARANCE.uiFont,
    accent: isAccentId(stored.accent ?? '')
      ? stored.accent!
      : DEFAULT_APPEARANCE.accent,
    accentHue:
      typeof stored.accentHue === 'number'
        ? clampHue(stored.accentHue)
        : DEFAULT_APPEARANCE.accentHue,
    scale: clampScale(scale),
  };
}

async function readStoredPrefs(): Promise<StoredPrefs> {
  try {
    if (Platform.OS === 'web') {
      const raw =
        typeof localStorage === 'undefined'
          ? null
          : localStorage.getItem(STORAGE_KEY) ??
            localStorage.getItem('withink.appearance.v1');
      return raw ? (JSON.parse(raw) as StoredPrefs) : {};
    }
    const raw =
      (await SecureStore.getItemAsync(STORAGE_KEY)) ??
      (await SecureStore.getItemAsync('withink.appearance.v1'));
    return raw ? (JSON.parse(raw) as StoredPrefs) : {};
  } catch {
    return {};
  }
}

async function writeStoredPrefs(prefs: AppearancePrefs): Promise<void> {
  const raw = JSON.stringify(prefs);
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, raw);
      }
      return;
    }
    await SecureStore.setItemAsync(STORAGE_KEY, raw);
  } catch {
    // Appearance is a preference; failing to persist must never block use.
  }
}

interface AppearanceContextValue {
  prefs: AppearancePrefs;
  /** Resolved tokens + legacy aliases for the active scheme. */
  theme: AppTheme;
  mode: 'light' | 'dark';
  loaded: boolean;
  setPalette: (palette: PaletteId) => void;
  setFont: (font: FontId) => void;
  setUiFont: (uiFont: UiFontId) => void;
  setAccent: (accent: AccentId) => void;
  setAccentHue: (hue: number) => void;
  setScale: (scale: number) => void;
  reset: () => void;
}

const fallbackTheme = buildAppTheme(
  resolveAppearanceTheme('midnight', 'gold', 'light'),
  'literata',
);

const AppearanceContext = React.createContext<AppearanceContextValue>({
  prefs: DEFAULT_APPEARANCE,
  theme: fallbackTheme,
  mode: 'light',
  loaded: false,
  setPalette: () => {},
  setFont: () => {},
  setUiFont: () => {},
  setAccent: () => {},
  setAccentHue: () => {},
  setScale: () => {},
  reset: () => {},
});

export function AppearanceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const scheme = useColorScheme();
  const [prefs, setPrefs] = React.useState<AppearancePrefs>(DEFAULT_APPEARANCE);
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await readStoredPrefs();
      if (cancelled) return;
      setPrefs(normalize(stored));
      // One-time migration from the pre-appearance web key names.
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        for (const key of LEGACY_KEYS) localStorage.removeItem(key);
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const update = React.useCallback((patch: Partial<AppearancePrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      next.scale = clampScale(next.scale);
      next.accentHue = clampHue(next.accentHue);
      void writeStoredPrefs(next);
      return next;
    });
  }, []);

  const mode = scheme === 'dark' ? 'dark' : 'light';
  const theme = React.useMemo(
    () =>
      buildAppTheme(
        resolveAppearanceTheme(
          prefs.palette,
          prefs.accent,
          mode,
          prefs.accentHue,
        ),
        prefs.font,
        prefs.scale,
        prefs.uiFont,
      ),
    [
      prefs.palette,
      prefs.accent,
      prefs.accentHue,
      prefs.font,
      prefs.uiFont,
      prefs.scale,
      mode,
    ],
  );

  const value = React.useMemo<AppearanceContextValue>(
    () => ({
      prefs,
      theme,
      mode,
      loaded,
      setPalette: (palette) => update({ palette }),
      setFont: (font) => update({ font }),
      setUiFont: (uiFont) => update({ uiFont }),
      setAccent: (accent) => update({ accent }),
      setAccentHue: (accentHue) => update({ accentHue }),
      setScale: (scale) => update({ scale }),
      reset: () => update(DEFAULT_APPEARANCE),
    }),
    [prefs, theme, mode, loaded, update],
  );

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance(): AppearanceContextValue {
  return React.useContext(AppearanceContext);
}
