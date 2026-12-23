import type { StyleKey } from '@product/profile-shared/dicebear-styles';
import {
  isStyleKey,
  STYLE_KEYS,
  styleLabel,
} from '@product/profile-shared/dicebear-styles';
import { Handles } from '@product/test-ids-shared/handles';
import {
  PortraitAttribute,
  PortraitBackground,
} from '@platform/ui-semantic-client/semantic-profile';
import type { JSX } from '@solidjs/web';
import type { AvatarColorField, AvatarEnumField } from './avatar-editor-fields';
import { avatarStyle, renderAvatarSvg } from './avatar-style';
import { buildThumbnailEnumOptions, humanizeOptionKey } from './option-helpers';

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

export function BackgroundChoice(props: {
  field: AvatarColorField;
  options: Record<string, unknown>;
  onOptionsChange: (options: Record<string, unknown>) => void;
}): JSX.Element {
  const current = (): string | null => {
    const value = props.options[props.field.key];
    return isStringList(value) && value.length === 1
      ? (value[0] ?? null)
      : null;
  };
  return (
    <PortraitBackground
      name={humanizeOptionKey(props.field.key)}
      choices={props.field.default}
      selection={current()}
      choose={(value) => {
        const next = { ...props.options };
        if (value === null) delete next[props.field.key];
        else next[props.field.key] = [value];
        props.onOptionsChange(next);
      }}
    />
  );
}
export function PortraitStyle(props: {
  styleKey: StyleKey;
  seed: string;
  onChange: (key: StyleKey) => void;
}): JSX.Element {
  return (
    <PortraitAttribute
      kind="style"
      selection={props.styleKey}
      values={STYLE_KEYS}
      describe={(id) => (isStyleKey(id) ? styleLabel(id) : id)}
      artwork={(id, pixels) =>
        isStyleKey(id)
          ? renderAvatarSvg(
              { style: id, seed: props.seed, options: {} },
              pixels
            )
          : undefined
      }
      identify={(id) => Handles.profileAvatarStyleOption(id)}
      choose={(id) => {
        if (isStyleKey(id)) props.onChange(id);
      }}
      testId={Handles.profileAvatarStyle}
      searchId={Handles.profileAvatarStyleSearch}
    />
  );
}
type TraitProps = {
  field: AvatarEnumField;
  styleKey: StyleKey;
  seed: string;
  options: Record<string, unknown>;
  selectedVariant: string | null;
  triggerTestId: string | null;
  onSelect: (variant: string | null) => void;
};

function traitThumbnailOptions(
  props: TraitProps,
  variant: string
): Record<string, unknown> {
  const style = avatarStyle(props.styleKey);
  return style === undefined
    ? props.options
    : buildThumbnailEnumOptions(style, props.field.key, variant, props.options);
}

export function PortraitFeature(props: TraitProps): JSX.Element {
  return (
    <PortraitAttribute
      kind="trait"
      name={humanizeOptionKey(props.field.key)}
      selection={props.selectedVariant}
      values={props.field.values}
      artwork={(id, pixels) =>
        renderAvatarSvg(
          {
            style: props.styleKey,
            seed: props.seed,
            options: traitThumbnailOptions(props, id),
          },
          pixels
        )
      }
      testId={props.triggerTestId}
      choose={props.onSelect}
    />
  );
}
