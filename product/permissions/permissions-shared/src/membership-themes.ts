export const MEMBERSHIP_THEMES = ['default', 'twilight', 'aurora'] as const;

export type MembershipTheme = (typeof MEMBERSHIP_THEMES)[number];

export function isMembershipTheme(value: unknown): value is MembershipTheme {
  return MEMBERSHIP_THEMES.some((theme) => theme === value);
}
