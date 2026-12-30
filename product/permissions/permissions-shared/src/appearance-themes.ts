export const APPEARANCE_THEMES = ['default', 'twilight', 'aurora'] as const;

export type AppearanceTheme = (typeof APPEARANCE_THEMES)[number];

export function isAppearanceTheme(value: unknown): value is AppearanceTheme {
  return APPEARANCE_THEMES.some((theme) => theme === value);
}
