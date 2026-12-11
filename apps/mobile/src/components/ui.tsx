import { Ionicons } from '@expo/vector-icons';
import * as React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewProps,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MinTouchTarget, Radii, Spacing } from '@/constants/theme';
import { useReduceMotion } from '@/hooks/use-reduce-motion';
import { useTheme } from '@/hooks/use-theme';

import { roleStyle, ThemedText } from './themed-text';

/* ─── Instrument furniture ─────────────────────────────────────────────── */

/** A 1px hairline rule. The page's structural rhythm. */
export function Divider({ inset = 0 }: { inset?: number }) {
  const theme = useTheme();
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        marginLeft: inset,
        backgroundColor: theme.border,
      }}
    />
  );
}

/**
 * Observation plate: a flat surface on a 1px hairline, `rounded-lg`, `bg-card`,
 * no shadow at rest. Never nest plates.
 */
export function Card({ style, children, ...rest }: ViewProps) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.border },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

/** Legacy signal component; now a readout label. Prefer `ReadoutLabel`. */
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <ThemedText type="readout" themeColor="textSecondary" style={styles.sectionLabel}>
      {children}
    </ThemedText>
  );
}

/** Uppercase mono label for section readouts. */
export function ReadoutLabel({
  children,
  color = 'textSecondary',
  style,
}: {
  children: React.ReactNode;
  color?: 'textSecondary' | 'accent' | 'text' | 'data';
  style?: React.ComponentProps<typeof ThemedText>['style'];
}) {
  return (
    <ThemedText type="readout" themeColor={color} style={style}>
      {children}
    </ThemedText>
  );
}

/** A large tabular number above a small readout caption. */
export function StatReadout({
  value,
  label,
  align = 'flex-start',
}: {
  value: string;
  label: string;
  align?: 'flex-start' | 'center' | 'flex-end';
}) {
  return (
    <View style={{ alignItems: align, gap: 4 }}>
      <ThemedText
        type="readout"
        themeColor="textSecondary"
        style={styles.statLabel}
      >
        {label}
      </ThemedText>
      <ThemedText type="h2" style={styles.statValue}>
        {value}
      </ThemedText>
    </View>
  );
}

/** A short rule with tick marks; the signature meridian segment. */
export function TickRule({ ticks = 5 }: { ticks?: number }) {
  const theme = useTheme();
  return (
    <View style={styles.tickRule} accessibilityElementsHidden importantForAccessibility="no">
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: theme.meridian }} />
      {Array.from({ length: ticks }, (_, index) => (
        <View
          key={index}
          style={{
            width: StyleSheet.hairlineWidth,
            height: index % 2 === 0 ? 9 : 5,
            backgroundColor: theme.tick,
          }}
        />
      ))}
    </View>
  );
}

/**
 * The authored moment: a vertical meridian that draws down on mount, with the
 * nodes settling in. Renders at rest instantly under reduced motion. Runs once
 * per page (wrap at most one block per screen).
 */
export function MeridianRule({
  height = 64,
  nodes = 3,
}: {
  height?: number;
  nodes?: number;
}) {
  const theme = useTheme();
  const reduceMotion = useReduceMotion();
  const mounted = React.useRef(false);
  const progress = useSharedValue(0);

  // One effect so every shared-value write lives next to the lifecycle guard.
  React.useEffect(() => {
    if (reduceMotion || mounted.current) {
      // At rest: land at full draw without interpolating.
      progress.value = withTiming(1, { duration: 0 });
      return;
    }
    mounted.current = true;
    progress.value = withTiming(1, {
      duration: 620,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
    return () => {
      mounted.current = false;
    };
  }, [progress, reduceMotion]);

  const lineStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: progress.value }],
    opacity: progress.value,
  }));

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[styles.meridian, { height }]}
    >
      <Animated.View
        style={[
          styles.meridianLine,
          { backgroundColor: theme.meridian },
          lineStyle,
        ]}
      />
      {Array.from({ length: nodes }, (_, index) => {
        const top = ((index + 1) / (nodes + 1)) * height;
        return (
          <Node
            key={index}
            color={index === 0 ? theme.accent : theme.tick}
            delay={240 + index * 90}
            left={index === 0 ? -2 : 0}
            reduceMotion={reduceMotion}
            size={index === 0 ? 5 : 3}
            top={top}
          />
        );
      })}
    </View>
  );
}

function Node({
  top,
  left,
  size,
  color,
  delay,
  reduceMotion,
}: {
  top: number;
  left: number;
  size: number;
  color: string;
  delay: number;
  reduceMotion: boolean;
}) {
  const scale = useSharedValue(reduceMotion ? 1 : 0);
  React.useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
      return;
    }
    // Stagger by delaying the start, then settle transform-only.
    scale.value = withDelay(
      delay,
      withTiming(1, {
        duration: 220,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      }),
    );
  }, [delay, reduceMotion, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const half = size / 2;
  return (
    <Animated.View
      style={[
        styles.node,
        {
          top: top - half,
          left: left - half,
          width: size,
          height: size,
          borderRadius: half,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

/**
 * Instrument header: title first, then a hairline, then a readout line
 * (date / section / count). No eyebrow above the title.
 */
export function InstrumentHeader({
  title,
  readout,
  action,
}: {
  title: React.ReactNode;
  readout?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.instrument}>
      <View style={styles.instrumentTop}>
        <Text accessibilityRole="header" style={[styles.instrumentTitle, { color: theme.foreground, fontFamily: theme.fonts.serifSemiBold }, roleStyle(theme.fonts, theme.scale, 'hero')]}>
          {title}
        </Text>
        {action}
      </View>
      <Divider />
      {readout ? <View style={styles.instrumentReadout}>{readout}</View> : null}
    </View>
  );
}

/** Back chevron + title, for detail screens that sit under the tab bar. */
export function PageHeader({
  title,
  onBack,
  action,
  readout,
}: {
  title: string;
  onBack: () => void;
  action?: React.ReactNode;
  readout?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.pageHeader}>
      <View style={styles.pageHeaderTop}>
        <Pressable
          accessibilityLabel="Back"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.5 : 1 }]}
        >
          <Ionicons color={theme.foreground} name="chevron-back" size={22} />
        </Pressable>
        <ThemedText type="h2" numberOfLines={1} style={styles.flex}>
          {title}
        </ThemedText>
        {action}
      </View>
      {readout ? (
        <ThemedText type="readout" themeColor="textSecondary" style={styles.pageReadout}>
          {readout}
        </ThemedText>
      ) : null}
    </View>
  );
}

/* ─── Controls ─────────────────────────────────────────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  compact = false,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  /** Square-ish control for dense rows; still a 44pt target. */
  compact?: boolean;
  style?: ViewProps['style'];
}) {
  const theme = useTheme();
  const palette = {
    primary: {
      bg: theme.foreground,
      fg: theme.background,
      border: theme.foreground,
    },
    secondary: {
      bg: 'transparent',
      fg: theme.foreground,
      border: theme.border,
    },
    ghost: { bg: 'transparent', fg: theme.foreground, border: 'transparent' },
    destructive: {
      bg: 'transparent',
      fg: theme.destructive,
      border: theme.destructive,
    },
  }[variant];
  const inactive = disabled || loading;

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: inactive ? 0.45 : pressed ? 0.7 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} size="small" />
      ) : (
        <View style={styles.buttonContent}>
          {icon ? <Ionicons color={palette.fg} name={icon} size={17} /> : null}
          {compact ? null : (
            <ThemedText type="title" style={[styles.buttonLabel, { color: palette.fg }]}>
              {label}
            </ThemedText>
          )}
        </View>
      )}
    </Pressable>
  );
}

export const Field = React.forwardRef<
  React.ComponentRef<typeof TextInput>,
  TextInputProps & { label?: string; hint?: string; error?: string | null }
>(function Field({ label, hint, error, style, ...rest }, ref) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      {label ? (
        <ThemedText type="readout" themeColor="textSecondary">
          {label}
        </ThemedText>
      ) : null}
      <TextInput
        ref={ref}
        cursorColor={theme.accent}
        placeholderTextColor={theme.mutedForeground}
        selectionColor={theme.accent}
        style={[
          styles.input,
          { color: theme.foreground, fontFamily: theme.fonts.sans },
          {
            backgroundColor: theme.background,
            borderColor: error ? theme.destructive : theme.border,
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <ThemedText type="bodySmall" themeColor="destructive">
          {error}
        </ThemedText>
      ) : hint ? (
        <ThemedText type="helper" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
});

export function ListRow({
  label,
  detail,
  value,
  onPress,
  destructive = false,
  icon,
  last = false,
}: {
  label: string;
  detail?: string;
  value?: string;
  onPress?: () => void;
  destructive?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  last?: boolean;
}) {
  const theme = useTheme();
  const content = (
    <View
      style={[
        styles.row,
        !last && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.border,
        },
      ]}
    >
      {icon ? (
        <Ionicons
          color={destructive ? theme.destructive : theme.mutedForeground}
          name={icon}
          size={18}
        />
      ) : null}
      <View style={styles.rowText}>
        <ThemedText type="body" themeColor={destructive ? 'destructive' : 'text'}>
          {label}
        </ThemedText>
        {detail ? (
          <ThemedText type="helper" themeColor="textSecondary">
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {value ? (
        <ThemedText type="bodySmall" themeColor="textSecondary">
          {value}
        </ThemedText>
      ) : null}
      {onPress ? (
        <Ionicons color={theme.tick} name="chevron-forward" size={16} />
      ) : null}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  );
}

/** A chip: the one place pills are allowed. */
export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? theme.accent : 'transparent',
          borderColor: active ? theme.accent : theme.border,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <ThemedText
        type="bodySmall"
        style={{ color: active ? theme.accentForeground : theme.foreground }}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** Square icon control (back, more, filter). Always a 44pt target. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  color?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.5 : 1 }]}
    >
      <Ionicons color={color ?? theme.foreground} name={icon} size={22} />
    </Pressable>
  );
}

/** A check reading: a tick that fills with the accent when selected. */
export function Check({ checked }: { checked: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.check,
        checked
          ? { backgroundColor: theme.accent, borderColor: theme.accent }
          : { borderColor: theme.tick },
      ]}
    >
      {checked ? (
        <Ionicons color={theme.accentForeground} name="checkmark" size={14} />
      ) : null}
    </View>
  );
}

/** A settings row that toggles a switch. */
export function SwitchRow({
  label,
  detail,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.row, styles.switchRow]}>
      <View style={styles.rowText}>
        <ThemedText type="body">{label}</ThemedText>
        {detail ? (
          <ThemedText type="helper" themeColor="textSecondary">
            {detail}
          </ThemedText>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        disabled={disabled}
        onValueChange={onValueChange}
        thumbColor={value ? theme.accentForeground : theme.card}
        trackColor={{ false: theme.muted, true: theme.accent }}
        value={value}
      />
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      {action ? action : null}
      <ThemedText type="h2" style={styles.centerText}>
        {title}
      </ThemedText>
      {body ? (
        <ThemedText type="subtitle" themeColor="textSecondary" style={styles.centerText}>
          {body}
        </ThemedText>
      ) : null}
      <View
        style={[styles.emptyRule, { backgroundColor: theme.meridian }]}
      />
    </View>
  );
}

export function Skeleton({
  height = 16,
  width = '100%',
}: {
  height?: number;
  width?: number | `${number}%`;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        height,
        width,
        borderRadius: Radii.xs,
        backgroundColor: theme.muted,
      }}
    />
  );
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.modalRoot}>
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.background,
              borderColor: theme.border,
              paddingBottom: insets.bottom + Spacing.three,
            },
          ]}
        >
          <View style={styles.sheetGrab} />
          <View style={styles.sheetHeader}>
            <ThemedText type="h2" style={styles.sheetTitle}>
              {title}
            </ThemedText>
            <IconButton icon="close" label="Close" onPress={onClose} />
          </View>
          <Divider />
          <ScrollView
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  destructive = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Sheet visible={visible} title={title} onClose={onCancel}>
      <ThemedText type="body" themeColor="textSecondary">
        {message}
      </ThemedText>
      <View style={styles.confirmActions}>
        <Button
          label="Cancel"
          onPress={onCancel}
          variant="secondary"
          style={styles.flex}
        />
        <Button
          label={confirmLabel}
          loading={busy}
          onPress={onConfirm}
          variant={destructive ? 'destructive' : 'primary'}
          style={styles.flex}
        />
      </View>
    </Sheet>
  );
}

export { roleStyle };

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.lg,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sectionLabel: { marginTop: Spacing.three },
  statLabel: {},
  statValue: { fontVariant: ['tabular-nums'] },
  tickRule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 10,
  },
  meridian: {
    width: 24,
    alignItems: 'center',
  },
  meridianLine: {
    width: StyleSheet.hairlineWidth,
    height: '100%',
    transformOrigin: 'top',
  },
  node: { position: 'absolute', left: 12 },
  instrument: {
    paddingTop: Spacing.four,
    paddingBottom: Spacing.two,
    gap: Spacing.three,
  },
  instrumentTop: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  instrumentTitle: { flex: 1 },
  instrumentReadout: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: Spacing.two,
  },
  pageHeader: {
    paddingTop: Spacing.four,
    gap: Spacing.two,
  },
  pageHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pageReadout: { paddingLeft: MinTouchTarget + Spacing.two },
  iconButton: {
    width: MinTouchTarget,
    height: MinTouchTarget,
    marginLeft: -Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    minHeight: 48,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonCompact: {
    minHeight: MinTouchTarget,
    width: MinTouchTarget,
    paddingHorizontal: 0,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  buttonLabel: { fontSize: 16, letterSpacing: 0 },
  field: { gap: Spacing.one },
  input: {
    minHeight: 48,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 52,
    paddingVertical: Spacing.two,
  },
  rowText: { flex: 1, gap: 2 },
  switchRow: { justifyContent: 'space-between' },
  chip: {
    minHeight: MinTouchTarget,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: {
    width: 20,
    height: 20,
    borderRadius: Radii.xs,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.six,
    paddingHorizontal: Spacing.four,
  },
  emptyRule: { width: 1, height: 40, marginTop: Spacing.two },
  centerText: { textAlign: 'center' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    maxHeight: '86%',
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  sheetGrab: {
    alignSelf: 'center',
    width: 32,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.two,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingBottom: Spacing.one,
  },
  sheetTitle: { flex: 1 },
  sheetContent: { gap: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.three },
  sheetFooter: { paddingTop: Spacing.two },
  confirmActions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
});
