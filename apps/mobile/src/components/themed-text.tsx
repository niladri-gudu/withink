import { Text, type TextProps } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/**
 * The Meridian type ramp (mirrors `text-*` utilities in `theme.css`).
 *
 * Display/reading roles are Literata (or the chosen reading face); interface
 * roles are Schibsted Grotesk (or the chosen UI face); `readout` is the mono
 * instrument voice. Sizes scale with the UI-scale preference.
 */
export type ThemedTextType =
  | 'display'
  | 'hero'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'title'
  | 'subtitle'
  | 'body'
  | 'bodySmall'
  | 'caption'
  | 'label'
  | 'helper'
  | 'readout'
  | 'journal'
  | 'heading' // legacy alias → h3
  | 'default' // legacy alias → body
  | 'small' // legacy alias → bodySmall
  | 'smallBold' // legacy alias → title
  | 'link'
  | 'linkPrimary'
  | 'code'
  | 'serif' // legacy alias → journal reading body
  | 'hand'; // legacy alias → italic serif

export type ThemeTextColor =
  | 'text'
  | 'textSecondary'
  | 'accent'
  | 'accentForeground'
  | 'destructive'
  | 'primary'
  | 'card'
  | 'border'
  | 'data';

export type ThemedTextProps = TextProps & {
  type?: ThemedTextType;
  themeColor?: ThemeTextColor;
};

type FontFaces = {
  sans: string;
  sansMedium: string;
  sansSemiBold: string;
  sansBold: string;
  serif: string;
  serifMedium: string;
  serifSemiBold: string;
  serifBold: string;
  mono: string;
  hand: string;
};

export function typeStyles(fonts: FontFaces, scale: number) {
  const s = (value: number) => Math.round(value * scale);
  return {
    display: {
      fontFamily: fonts.serifSemiBold,
      fontSize: s(40),
      lineHeight: s(44),
      letterSpacing: -1.2,
    },
    hero: {
      fontFamily: fonts.serifSemiBold,
      fontSize: s(34),
      lineHeight: s(40),
      letterSpacing: -0.85,
    },
    h1: {
      fontFamily: fonts.serifSemiBold,
      fontSize: s(30),
      lineHeight: s(36),
      letterSpacing: -0.6,
    },
    h2: {
      fontFamily: fonts.serifSemiBold,
      fontSize: s(24),
      lineHeight: s(30),
      letterSpacing: -0.36,
    },
    h3: {
      fontFamily: fonts.serifSemiBold,
      fontSize: s(20),
      lineHeight: s(27),
      letterSpacing: -0.2,
    },
    title: {
      fontFamily: fonts.sansSemiBold,
      fontSize: s(17),
      lineHeight: s(23),
    },
    subtitle: {
      fontFamily: fonts.sans,
      fontSize: s(16),
      lineHeight: s(25),
    },
    body: {
      fontFamily: fonts.sans,
      fontSize: s(15),
      lineHeight: s(24),
    },
    bodySmall: {
      fontFamily: fonts.sans,
      fontSize: s(14),
      lineHeight: s(21),
    },
    caption: {
      fontFamily: fonts.sans,
      fontSize: s(12),
      lineHeight: s(17),
    },
    label: {
      fontFamily: fonts.sansSemiBold,
      fontSize: s(11),
      lineHeight: s(15),
      letterSpacing: 1.5,
      textTransform: 'uppercase' as const,
    },
    helper: {
      fontFamily: fonts.sans,
      fontSize: s(12),
      lineHeight: s(16),
    },
    readout: {
      fontFamily: fonts.mono,
      fontSize: s(11),
      lineHeight: s(14),
      letterSpacing: 0.9,
      textTransform: 'uppercase' as const,
      fontVariant: ['tabular-nums'] as ('tabular-nums')[],
    },
    journal: {
      fontFamily: fonts.serif,
      fontSize: s(18),
      lineHeight: s(29),
      letterSpacing: -0.05,
    },
    code: {
      fontFamily: fonts.mono,
      fontSize: s(13),
      lineHeight: s(20),
    },
    link: {
      fontFamily: fonts.sansMedium,
      fontSize: s(14),
      lineHeight: s(21),
    },
    linkPrimary: {
      fontFamily: fonts.sansSemiBold,
      fontSize: s(14),
      lineHeight: s(21),
    },
    hand: {
      fontFamily: fonts.hand,
      fontStyle: 'italic' as const,
      fontSize: s(17),
      lineHeight: s(25),
    },
  };
}

type RoleName = keyof ReturnType<typeof typeStyles>;
const ALIAS_ROLES: Partial<Record<ThemedTextType, RoleName>> = {
  heading: 'h3',
  default: 'body',
  small: 'bodySmall',
  smallBold: 'title',
  serif: 'journal',
};

/** Non-colour style for a type role, for plain RN `<Text>` inside inputs. */
export function roleStyle(fonts: FontFaces, scale: number, type: ThemedTextType) {
  const role = ALIAS_ROLES[type] ?? (type as RoleName);
  return typeStyles(fonts, scale)[role];
}

/**
 * Type ramp shared by every mobile surface.
 */
export function ThemedText({
  style,
  type = 'body',
  themeColor = 'text',
  ...rest
}: ThemedTextProps) {
  const theme = useTheme();
  const color =
    themeColor === 'text'
      ? theme.text
      : themeColor === 'textSecondary'
        ? theme.textSecondary
        : theme[themeColor];

  return (
    <Text
      style={[
        { color, fontFamily: theme.fonts.sans },
        roleStyle(theme.fonts, theme.scale, type),
        style,
      ]}
      {...rest}
    />
  );
}
