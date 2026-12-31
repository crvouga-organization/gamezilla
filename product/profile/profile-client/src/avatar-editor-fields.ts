import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import { approvedChoicesForStyle } from '@product/profile-shared/avatar-style-choices';
import type { SchemaField } from '@product/profile-shared/dicebear-schema';
import { getFieldsByTab } from '@product/profile-shared/dicebear-schema';
import type {
  AvatarStyle,
  StyleKey,
} from '@product/profile-shared/dicebear-styles';
import { styleKeyOrDefault } from '@product/profile-shared/dicebear-styles';

export type AvatarEnumField = Extract<SchemaField, { kind: 'enum' }>;
export type AvatarColorField = Extract<SchemaField, { kind: 'color' }>;

export function avatarStyleKey(draft: AvatarConfig): StyleKey {
  return styleKeyOrDefault(draft.style);
}

export function editableAvatar(config: AvatarConfig): AvatarConfig {
  const style = avatarStyleKey(config);
  const options = approvedChoicesForStyle(style, config.options);
  return { ...config, style, options };
}

export function avatarEditorFields(style: AvatarStyle | undefined): {
  readonly featureEnums: AvatarEnumField[];
  readonly colorFields: AvatarColorField[];
} {
  if (style === undefined) return { featureEnums: [], colorFields: [] };
  const byTab = getFieldsByTab(style);
  return {
    featureEnums: byTab.features.filter(
      (f): f is AvatarEnumField => f.kind === 'enum'
    ),
    colorFields: byTab.background.filter(
      (f): f is AvatarColorField =>
        f.kind === 'color' &&
        f.key === 'backgroundColor' &&
        f.default.length > 1
    ),
  };
}
