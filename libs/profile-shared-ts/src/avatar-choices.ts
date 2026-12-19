import { getFieldsForStyle } from './dicebear-schema';
import type { AvatarStyle } from './dicebear-styles';

// Custom portraits may select only traits offered by the installed artwork.
// Recheck on display so old configurations cannot introduce extra SVG options.
export function approvedChoices(
  style: AvatarStyle,
  options: Record<string, unknown>
) {
  const fields = getFieldsForStyle(style);
  const choices: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    if (!Array.isArray(value) || value.length > 128) continue;
    const field = fields.find((f) => f.key === key);
    const allowed =
      field?.kind === 'enum'
        ? field.values
        : field?.kind === 'color' && key === 'backgroundColor'
          ? field.default
          : null;
    if (
      allowed &&
      value.every((item) => typeof item === 'string' && allowed.includes(item))
    )
      choices[key] = value;
  }
  return choices;
}
