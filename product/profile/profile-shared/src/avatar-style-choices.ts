import avatarStyleChoicesData from './avatar-style-choices.json';
import type { StyleKey } from './avatar-style-keys';

type AllowedChoicesByKey = Readonly<Record<string, readonly string[]>>;

const BACKGROUND = 'backgroundColor';
const NO_BACKGROUND = 'transparent';

export const AVATAR_STYLE_CHOICES: Readonly<
  Record<StyleKey, AllowedChoicesByKey>
> = avatarStyleChoicesData;

function isApproved(
  key: string,
  item: unknown,
  allowed: readonly string[]
): boolean {
  if (typeof item !== 'string') return false;
  return (
    allowed.includes(item) || (key === BACKGROUND && item === NO_BACKGROUND)
  );
}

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
      value.every((item) => isApproved(key, item, allowed))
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
