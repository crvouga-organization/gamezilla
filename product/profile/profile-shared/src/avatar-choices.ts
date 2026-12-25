import { filterApprovedChoices } from './avatar-style-choices';
import { getFieldsForStyle } from './dicebear-schema';
import type { AvatarStyle } from './dicebear-styles';

export function allowedChoicesForLoadedStyle(
  style: AvatarStyle
): Record<string, readonly string[]> {
  const allowed: Record<string, readonly string[]> = {};
  for (const field of getFieldsForStyle(style)) {
    if (field.kind === 'enum') {
      allowed[field.key] = field.values;
    } else if (field.kind === 'color' && field.key === 'backgroundColor') {
      allowed[field.key] = field.default;
    }
  }
  return allowed;
}

export function approvedChoices(
  style: AvatarStyle,
  options: Record<string, unknown>
) {
  return filterApprovedChoices(allowedChoicesForLoadedStyle(style), options);
}
