import {
  ResolvedTheme,
  SemanticAccessibilityRole,
  SemanticTone,
  SpacingSizeName,
  SurfaceTokenName,
} from '@postcog/schemas';
import { AccessibilityRole, TextStyle, ViewStyle } from 'react-native';

export function resolveMinTouchTarget(theme: ResolvedTheme): number {
  return theme.density === 'compact' ? 44 : 48;
}

export function resolveSpacing(theme: ResolvedTheme, key: SpacingSizeName | undefined, fallback: number): number {
  if (!key) return fallback;
  return theme.spacing[key] ?? fallback;
}

export function resolveSurfaceColor(theme: ResolvedTheme, surface: SurfaceTokenName | undefined, fallback: string): string {
  if (!surface) return fallback;
  return theme.colors[surface] ?? fallback;
}

export function resolveToneColor(theme: ResolvedTheme, tone: SemanticTone | undefined): string {
  switch (tone) {
    case 'secondary':
      return theme.colors.textSecondary;
    case 'muted':
      return theme.colors.textMuted;
    case 'accent':
      return theme.colors.accent;
    case 'success':
      return theme.colors.success;
    case 'warning':
      return theme.colors.warning;
    case 'danger':
      return theme.colors.danger;
    default:
      return theme.colors.textPrimary;
  }
}

export function resolveAlignItems(align: 'start' | 'center' | 'end' | 'stretch' | undefined): ViewStyle['alignItems'] {
  switch (align) {
    case 'start':
      return 'flex-start';
    case 'center':
      return 'center';
    case 'end':
      return 'flex-end';
    case 'stretch':
      return 'stretch';
    default:
      return undefined;
  }
}

export function resolveJustifyContent(
  justify: 'start' | 'center' | 'end' | 'space-between' | undefined
): ViewStyle['justifyContent'] {
  switch (justify) {
    case 'start':
      return 'flex-start';
    case 'center':
      return 'center';
    case 'end':
      return 'flex-end';
    case 'space-between':
      return 'space-between';
    default:
      return undefined;
  }
}

export function mapAccessibilityRole(
  role: SemanticAccessibilityRole | undefined,
  fallback?: AccessibilityRole
): AccessibilityRole | undefined {
  if (!role) return fallback;
  return role as AccessibilityRole;
}

export function buildCardSurfaceStyle(theme: ResolvedTheme, surface?: SurfaceTokenName): ViewStyle {
  const comp = theme.components.card;
  const elev = theme.elevation[comp.elevationKey ?? 'low'];
  return {
    backgroundColor: resolveSurfaceColor(theme, surface, theme.colors.surface),
    borderColor: theme.colors.border,
    borderWidth: theme.borders.widths[comp.borderWidthKey ?? 'thin'],
    borderRadius: theme.borders.radii[comp.radiusKey ?? 'lg'],
    padding: theme.spacing[comp.paddingKey ?? 'lg'],
    shadowColor: elev.shadowColor,
    shadowOpacity: elev.shadowOpacity,
    shadowRadius: elev.shadowRadius,
    shadowOffset: { width: 0, height: elev.shadowOffsetY },
    elevation: elev.elevation,
  };
}

export function buildLabelTextStyle(theme: ResolvedTheme): TextStyle {
  return {
    color: theme.colors.textPrimary,
    fontFamily: theme.typography.fontFamilySans,
    fontSize: theme.typography.sizes.sm,
    lineHeight: theme.typography.lineHeights.sm,
    fontWeight: theme.typography.weights.semibold,
    marginBottom: theme.spacing.xs,
  };
}

export function buildHelperTextStyle(theme: ResolvedTheme, isError: boolean): TextStyle {
  return {
    color: isError ? theme.colors.danger : theme.colors.textMuted,
    fontFamily: theme.typography.fontFamilySans,
    fontSize: theme.typography.sizes.xs,
    lineHeight: theme.typography.lineHeights.xs,
    fontWeight: isError ? theme.typography.weights.medium : theme.typography.weights.regular,
    marginTop: theme.spacing.xs,
  };
}
