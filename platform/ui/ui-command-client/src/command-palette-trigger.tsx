import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { IconComponent } from '@platform/ui-client/create-icon';
import { IconButton, iconButtonPixels } from '@platform/ui-client/icon-button';
import { ListChecksIcon } from '@platform/ui-client/icons';
import { useCommandPalette } from '@platform/ui-client/use-command';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { dynamicComponent } from 'solid-js';

export type CommandPaletteTriggerProps = {
  /** Icon component from the design-system registry. Defaults to ListChecksIcon. */
  icon?: IconComponent | undefined;
  /** Pixel size of the tappable area. Defaults to 40. */
  size?: number | undefined;
  'aria-label'?: LocalizedString | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `CommandPaletteTrigger` -- icon button that toggles the command palette.
 * Use alongside the keyboard shortcut (or instead of it on touch devices).
 */
export function CommandPaletteTrigger(
  props: CommandPaletteTriggerProps
): JSX.Element {
  const { t } = useLingui();
  const palette = useCommandPalette();
  const TriggerIcon = dynamicComponent(() => props.icon ?? ListChecksIcon);
  return (
    <IconButton
      size={iconButtonPixels(props.size ?? 40)}
      label={props['aria-label'] ?? t`Open command palette`}
      cue="none"
      onClick={() => palette.toggle()}
      aria-haspopup="dialog"
      aria-expanded={palette.isOpen()}
      dataSet={{ component: 'CommandPaletteTrigger', ...props.dataSet }}
    >
      <TriggerIcon size="lg" />
    </IconButton>
  );
}
