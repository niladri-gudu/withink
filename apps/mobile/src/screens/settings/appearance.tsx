import { Ionicons } from '@expo/vector-icons';
import {
  ACCENTS,
  FONTS,
  PALETTES,
  UI_FONTS,
  isAccentUnlocked,
  isFontUnlocked,
  isPaletteUnlocked,
  isUiFontUnlocked,
  type FontId,
  type UiFontId,
} from '@withink/tokens/native';
import { useRouter } from 'expo-router';
import * as React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import {
  Button,
  Card,
  Chip,
  Divider,
  PageHeader,
  SectionLabel,
} from '@/components/ui';
import { Radii, Spacing, fontRoles } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppearance } from '@/providers/appearance-provider';
import { useDiary } from '@/providers/diary-provider';

const SCALES = [0.9, 1, 1.1, 1.2] as const;
const HUE_STEP = 12;

/** A specimen line in the face the option would apply. */
function specimenFamily(fontId: FontId): string {
  return fontRoles(fontId as string, 'schibsted').serif;
}
function uiSpecimenFamily(uiFontId: UiFontId): string {
  return fontRoles('literata', uiFontId as string).sansSemiBold;
}

export function AppearanceSettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { plan } = useDiary();
  const {
    prefs,
    setPalette,
    setFont,
    setUiFont,
    setAccent,
    setAccentHue,
    setScale,
    reset,
  } = useAppearance();
  const [notice, setNotice] = React.useState<string | null>(null);

  function locked(kind: 'Plus' | 'Pro', name: string) {
    setNotice(
      `“${name}” unlocks on ${kind}. Existing choices are kept on any plan.`,
    );
  }

  const fallbackNote =
    prefs.font === 'spectral' || prefs.font === 'source-serif'
      ? ' Spectral and Source Serif render in the system serif on this device for now.'
      : '';

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <PageHeader onBack={() => router.back()} title="Appearance" />

        <Card style={styles.preview}>
          <View style={styles.previewHead}>
            <ThemedText type="readout" themeColor="accent">
              Preview
            </ThemedText>
            <ThemedText type="readout" themeColor="textSecondary">
              {prefs.palette} · {prefs.accent}
            </ThemedText>
          </View>
          <ThemedText type="h1">Tonight&apos;s sky</ThemedText>
          <Divider />
          <ThemedText type="journal">
            The night came in quietly and settled over the field, and the page
            was waiting.
          </ThemedText>
          <ThemedText type="body" themeColor="textSecondary">
            Interface text follows the chosen face; numbers stay tabular.
          </ThemedText>
          <ThemedText type="readout" themeColor="textSecondary">
            28 NOV 2026 / 214 WORDS
          </ThemedText>
        </Card>

        {notice ? (
          <ThemedText type="bodySmall" themeColor="accent">
            {notice}
          </ThemedText>
        ) : null}

        <SectionLabel>Sky</SectionLabel>
        <View style={styles.paletteGrid}>
          {PALETTES.map((palette) => {
            const active = prefs.palette === palette.id;
            const unlocked = isPaletteUnlocked(palette.id, plan);
            return (
              <Pressable
                key={palette.id}
                accessibilityLabel={`${palette.name}${active ? ', selected' : ''}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!unlocked) {
                    locked(palette.minPlan === 'pro' ? 'Pro' : 'Plus', palette.name);
                    return;
                  }
                  setNotice(null);
                  setPalette(palette.id);
                }}
                style={({ pressed }) => [
                  styles.paletteCard,
                  {
                    borderColor: active ? theme.accent : theme.border,
                    backgroundColor: theme.card,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <View style={styles.swatches}>
                  <View
                    style={[
                      styles.swatch,
                      { backgroundColor: palette.swatchLight },
                    ]}
                  >
                    <View
                      style={[
                        styles.swatchDot,
                        { backgroundColor: palette.accentLight },
                      ]}
                    />
                  </View>
                  <View
                    style={[
                      styles.swatch,
                      { backgroundColor: palette.swatchDark },
                    ]}
                  >
                    <View
                      style={[
                        styles.swatchDot,
                        { backgroundColor: palette.accentDark },
                      ]}
                    />
                  </View>
                </View>
                <View style={styles.paletteText}>
                  <ThemedText type="title">{palette.name}</ThemedText>
                  <ThemedText type="helper" themeColor="textSecondary">
                    {palette.desc}
                  </ThemedText>
                </View>
                {active ? (
                  <Ionicons color={theme.accent} name="checkmark" size={18} />
                ) : !unlocked ? (
                  <Lock kind={palette.minPlan === 'pro' ? 'Pro' : 'Plus'} />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <SectionLabel>Reading face</SectionLabel>
        <Card style={styles.list}>
          {FONTS.map((font, index) => {
            const active = prefs.font === font.id;
            const unlocked = isFontUnlocked(font.id, plan);
            return (
              <Pressable
                key={font.id}
                accessibilityLabel={`${font.name}${active ? ', selected' : ''}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!unlocked) {
                    locked('Pro', font.name);
                    return;
                  }
                  setNotice(null);
                  setFont(font.id);
                }}
                style={({ pressed }) => [styles.optionRow, { opacity: pressed ? 0.6 : 1 }]}
              >
                <View style={styles.flex}>
                  <ThemedText
                    style={{ fontFamily: specimenFamily(font.id), fontSize: 19 }}
                  >
                    {font.name}
                  </ThemedText>
                  <ThemedText type="helper" themeColor="textSecondary">
                    {font.desc}
                  </ThemedText>
                </View>
                {active ? (
                  <Ionicons color={theme.accent} name="checkmark" size={18} />
                ) : !unlocked ? (
                  <Lock kind="Pro" />
                ) : null}
                {index < FONTS.length - 1 ? (
                  <View
                    style={[styles.rowRule, { backgroundColor: theme.border }]}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </Card>
        {fallbackNote ? (
          <ThemedText type="helper" themeColor="textSecondary">
            {fallbackNote}
          </ThemedText>
        ) : null}

        <SectionLabel>Interface face</SectionLabel>
        <Card style={styles.list}>
          {UI_FONTS.map((font) => {
            const active = prefs.uiFont === font.id;
            const unlocked = isUiFontUnlocked(font.id, plan);
            return (
              <Pressable
                key={font.id}
                accessibilityLabel={`${font.name}${active ? ', selected' : ''}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!unlocked) {
                    locked('Pro', font.name);
                    return;
                  }
                  setNotice(null);
                  setUiFont(font.id);
                }}
                style={({ pressed }) => [styles.optionRow, { opacity: pressed ? 0.6 : 1 }]}
              >
                <View style={styles.flex}>
                  <ThemedText
                    style={{ fontFamily: uiSpecimenFamily(font.id), fontSize: 16 }}
                  >
                    {font.name}
                  </ThemedText>
                  <ThemedText type="helper" themeColor="textSecondary">
                    {font.desc}
                  </ThemedText>
                </View>
                {active ? (
                  <Ionicons color={theme.accent} name="checkmark" size={18} />
                ) : !unlocked ? (
                  <Lock kind="Pro" />
                ) : null}
              </Pressable>
            );
          })}
        </Card>

        <SectionLabel>Accent</SectionLabel>
        <View style={styles.accentWrap}>
          {ACCENTS.map((accent) => {
            const active = prefs.accent === accent.id;
            const unlocked = isAccentUnlocked(accent.id, plan);
            return (
              <Pressable
                key={accent.id}
                accessibilityLabel={`${accent.name}${active ? ', selected' : ''}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!unlocked) {
                    locked('Pro', accent.name);
                    return;
                  }
                  setNotice(null);
                  setAccent(accent.id);
                }}
                style={({ pressed }) => [
                  styles.accentOption,
                  {
                    borderColor: active ? theme.foreground : theme.border,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.accentDot,
                    {
                      backgroundColor:
                        accent.id === 'custom'
                          ? theme.accent
                          : theme.mode === 'dark'
                            ? accent.swatchDark
                            : accent.swatchLight,
                    },
                  ]}
                />
                <ThemedText type="bodySmall">{accent.name}</ThemedText>
                {!unlocked ? <Lock kind="Pro" /> : null}
                {active ? (
                  <Ionicons color={theme.foreground} name="checkmark" size={15} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
        {prefs.accent === 'custom' ? (
          <Card style={styles.hueCard}>
            <View style={styles.hueHead}>
              <ThemedText type="readout" themeColor="textSecondary">
                Hue
              </ThemedText>
              <ThemedText type="readout" style={{ fontVariant: ['tabular-nums'] }}>
                {String(prefs.accentHue).padStart(3, '0')}°
              </ThemedText>
            </View>
            <View style={styles.hueRow}>
              <Button
                compact
                icon="remove"
                label="Shift hue left"
                onPress={() => setAccentHue(prefs.accentHue - HUE_STEP)}
                variant="secondary"
              />
              {[72, 156, 240, 324].map((hue) => (
                <Pressable
                  key={hue}
                  accessibilityLabel={`Hue ${hue}`}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: Math.abs(prefs.accentHue - hue) < HUE_STEP / 2,
                  }}
                  hitSlop={4}
                  onPress={() => setAccentHue(hue)}
                  style={[
                    styles.hueSwatch,
                    {
                      backgroundColor: hueSwatchColor(hue),
                      borderColor:
                        Math.abs(prefs.accentHue - hue) < HUE_STEP / 2
                          ? theme.foreground
                          : theme.border,
                    },
                  ]}
                />
              ))}
              <Button
                compact
                icon="add"
                label="Shift hue right"
                onPress={() => setAccentHue(prefs.accentHue + HUE_STEP)}
                variant="secondary"
              />
            </View>
          </Card>
        ) : null}

        <SectionLabel>Scale</SectionLabel>
        <View style={styles.scaleRow}>
          {SCALES.map((scale) => (
            <Chip
              key={scale}
              active={prefs.scale === scale}
              label={`${Math.round(scale * 100)}%`}
              onPress={() => setScale(scale)}
            />
          ))}
        </View>

        <Button
          label="Reset to Midnight"
          onPress={() => {
            reset();
            setNotice(null);
          }}
          style={styles.reset}
          variant="secondary"
        />

        <ThemedText type="helper" themeColor="textSecondary">
          Midnight is the house sky. Aurora, Ember and Lunar are Plus skies;
          Dusk, every alternate journal and interface face, and the accent
          variants, are Pro. A selection made on a higher plan keeps working
          after a downgrade.
        </ThemedText>
        <View style={{ height: Spacing.five }} />
      </ScrollView>
    </Screen>
  );
}

function Lock({ kind }: { kind: 'Plus' | 'Pro' }) {
  const theme = useTheme();
  return (
    <View style={styles.lock}>
      <Ionicons color={theme.tick} name="lock-closed-outline" size={13} />
      <ThemedText type="readout" themeColor="textSecondary">
        {kind}
      </ThemedText>
    </View>
  );
}

/** Approximate picker previews for custom hue, near the theme.css formula. */
function hueSwatchColor(hue: number): string {
  const rad = (hue * Math.PI) / 180;
  return `hsl(${Math.round(hue)}, 55%, ${55 + Math.cos(rad) * 6}%)`;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: Spacing.three, paddingBottom: Spacing.five },
  preview: { gap: Spacing.two },
  previewHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  paletteGrid: { gap: Spacing.two },
  paletteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.lg,
    padding: Spacing.three,
  },
  swatches: { flexDirection: 'row', gap: 4 },
  swatch: {
    width: 26,
    height: 38,
    borderRadius: Radii.xs,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 5,
  },
  swatchDot: { width: 8, height: 8, borderRadius: 4 },
  paletteText: { flex: 1, gap: 2 },
  list: { paddingVertical: 0, gap: 0 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 60,
    paddingVertical: Spacing.two,
  },
  rowRule: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  accentWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  accentOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.two,
  },
  accentDot: { width: 18, height: 18, borderRadius: 9 },
  hueCard: { gap: Spacing.three },
  hueHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  hueSwatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
  },
  scaleRow: { flexDirection: 'row', gap: Spacing.two },
  reset: { marginTop: Spacing.two },
});
