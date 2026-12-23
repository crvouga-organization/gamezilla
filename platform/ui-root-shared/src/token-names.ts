export const SPACE_TOKENS = [
  'none',
  'xs',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  '3xl',
] as const;
export type SpaceToken = (typeof SPACE_TOKENS)[number];

export const RADIUS_TOKENS = [
  'none',
  'sm',
  'control',
  'card',
  'sheet',
  'bar',
  'full',
] as const;
export type RadiusToken = (typeof RADIUS_TOKENS)[number];

export const COLOR_TONES = [
  'default',
  'secondary',
  'tint',
  'destructive',
  'success',
  'warning',
  'info',
  'reward',
  'on-primary',
  'inherit',
] as const;
export type ColorTone = (typeof COLOR_TONES)[number];

export const SURFACE_TONES = [
  'background',
  'surface',
  'muted',
  'elevated',
  'overlay',
  'tint-subtle',
  'destructive',
  'success',
  'warning',
  'info',
  'transparent',
] as const;
export type SurfaceTone = (typeof SURFACE_TONES)[number];

export const TEXT_STYLES = [
  'display-xl',
  'display',
  'stat',
  'title',
  'body',
  'body-strong',
  'caption',
  'label',
] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

export const ICON_SIZE_TOKENS = [
  'xs',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  '3xl',
] as const;
export type IconSizeToken = (typeof ICON_SIZE_TOKENS)[number];

export const BREAKPOINT_TOKENS = ['sm', 'md', 'lg', 'xl'] as const;
export type BreakpointToken = (typeof BREAKPOINT_TOKENS)[number];

export const CONTROL_SIZE_TOKENS = ['sm', 'md', 'lg'] as const;
export type ControlSizeToken = (typeof CONTROL_SIZE_TOKENS)[number];

export const MAX_WIDTH_TOKENS = [
  'prose',
  'form',
  'content',
  'wide',
  'space',
  'panel',
  'full',
] as const;
export type MaxWidthToken = (typeof MAX_WIDTH_TOKENS)[number];

export const DURATION_TOKENS = [
  'instant',
  'fast',
  'normal',
  'slow',
  'wobble',
  'breathe',
  'celebrate',
] as const;
export type DurationToken = (typeof DURATION_TOKENS)[number];

export const EASING_TOKENS = ['standard', 'spring', 'exit'] as const;
export type EasingToken = (typeof EASING_TOKENS)[number];

export const LAYER_TOKENS = [
  'surface',
  'overlay',
  'tooltip',
  'harness-browser',
] as const;
export type LayerToken = (typeof LAYER_TOKENS)[number];
