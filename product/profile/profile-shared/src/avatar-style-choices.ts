import avatarStyleChoicesData from './avatar-style-choices.json';
import type { StyleKey } from './avatar-style-keys';

type AllowedChoicesByKey = Readonly<Record<string, readonly string[]>>;

export const AVATAR_STYLE_CHOICES: Readonly<
  Record<StyleKey, AllowedChoicesByKey>
> = avatarStyleChoicesData;

export function filterApprovedChoices(
  allowedByKey: AllowedChoicesByKey,
  options: Record<string, unknown>
): Record<string, unknown> {
  const choices: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    if (!Array.isArray(value) || value.length > 128) continue;
    const allowed = allowedByKey[key];
    if (
      allowed !== undefined &&
      value.every((item) => typeof item === 'string' && allowed.includes(item))
    ) {
      choices[key] = value;
    }
  }
  return choices;
}

export function approvedChoicesForStyle(
  styleKey: StyleKey,
  options: Record<string, unknown>
): Record<string, unknown> {
  return filterApprovedChoices(AVATAR_STYLE_CHOICES[styleKey], options);
}
