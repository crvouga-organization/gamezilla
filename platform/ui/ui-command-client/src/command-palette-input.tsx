import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { SearchIcon } from '@platform/ui-client/icons';
import { moveFocus } from '@platform/ui-client/move-focus';
import { TextInput } from '@platform/ui-client/text-input';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { onSettled, untrack } from 'solid-js';

export type CommandPaletteInputProps = {
  value: string;
  onChangeText: (text: string) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  editable: boolean;
  listboxId: string;
  activeDescendantId: string | undefined;
  placeholder?: LocalizedString | undefined;
  /** Focus the field on mount. Default `true`. */
  focusOnMount?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `CommandPaletteInput` -- the palette search field. Exposed as
 * `role="combobox"` controlling the result listbox; the keyboard-selected row
 * is announced through `aria-activedescendant`.
 */
export function CommandPaletteInput(
  props: CommandPaletteInputProps
): JSX.Element {
  const { t } = useLingui();
  let inputEl: HTMLInputElement | HTMLTextAreaElement | undefined;
  const focusOnMount = untrack(() => props.focusOnMount ?? true);
  onSettled(() => {
    if (focusOnMount) moveFocus(inputEl);
  });
  return (
    <TextInput
      ref={(el) => {
        inputEl = el;
      }}
      value={props.value}
      onChangeText={props.onChangeText}
      onKeyDown={props.onKeyDown}
      disabled={!props.editable}
      placeholder={props.placeholder ?? t`Type a command or search…`}
      aria-label={props.placeholder ?? t`Type a command or search…`}
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      aria-controls={props.listboxId}
      aria-activedescendant={props.activeDescendantId}
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      startAdornment={<SearchIcon size="md" tone="secondary" />}
      dataSet={{ component: 'CommandPaletteInput', ...props.dataSet }}
    />
  );
}
