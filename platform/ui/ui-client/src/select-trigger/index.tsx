import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type {
  SelectOption,
  SelectSize,
  SelectValue,
} from '@platform/ui-shared/select-types';
import type { JSX } from '@solidjs/web';
import { createUniqueId, omit, Show } from 'solid-js';
import { iconPixels } from '../create-icon/index';
import { FieldLabelRow, FieldName } from '../field-label/index';
import { ChevronDownIcon } from '../icons';
import { SelectParts } from '../picker-parts';

export type SelectTriggerProps<T extends SelectValue> = {
  selected: SelectOption<T> | undefined;
  placeholder: LocalizedString;
  disabled: boolean;
  size: SelectSize;
  open: boolean;
  listboxId: string;
  'aria-label': string | undefined;
  /** DOM `data-*` identifiers for the trigger button. */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * Trigger row for {@link Select}: preview swatch, current label (or
 * placeholder), and a disclosure chevron, painted as a field (the
 * `TextInput` host: `outline` edge, control radius, focus ring, 44px). The
 * compact (`sm`) trigger is 32px tall but keeps a 44px hit area. Renders a
 * real `<button>` with `aria-haspopup="listbox"` / `aria-expanded`.
 */
export function SelectLabel(props: {
  label: JSX.Element;
  help?: JSX.Element;
}): JSX.Element {
  return (
    <FieldLabelRow help={props.help}>
      <SelectParts.Label class="mb-1">
        <FieldName>{props.label}</FieldName>
      </SelectParts.Label>
    </FieldLabelRow>
  );
}

function triggerClass(size: SelectSize): string {
  const compact = size === 'sm';
  return [
    'input inputTrigger hitTarget',
    size === 'lg' ? 'inputTriggerLarge' : '',
    compact ? 'min-h-8 gap-2 px-3 py-1' : 'min-h-11 gap-2 px-4 py-2',
  ].join(' ');
}

/** A select field whose choices are grouped controls in a dialog. */
export function SelectDialogTrigger(props: {
  title: string;
  help?: JSX.Element | undefined;
  label: JSX.Element;
  open: boolean;
  onOpen: () => void;
  dataSet: ComponentDataSet;
}): JSX.Element {
  const titleId = createUniqueId();
  const valueId = createUniqueId();
  return (
    <div class="box gap-1 min-w-0">
      <FieldName id={titleId} help={props.help}>
        {props.title}
      </FieldName>
      <button
        type="button"
        class={triggerClass('lg')}
        {...dataAttrs({ component: 'SelectTrigger', ...props.dataSet })}
        aria-labelledby={`${titleId} ${valueId}`}
        aria-haspopup="dialog"
        aria-expanded={props.open ? 'true' : 'false'}
        onClick={() => props.onOpen()}
      >
        <span
          id={valueId}
          class="text controlLabel flex-1 min-w-0 shrink textBody text-text"
        >
          {props.label}
        </span>
        <ChevronDownIcon size={iconPixels(20)} />
      </button>
    </div>
  );
}

export function SelectTrigger<T extends SelectValue>(
  props: SelectTriggerProps<T>
): JSX.Element {
  const fieldId = createUniqueId();
  const valueId = createUniqueId();
  const compact = (): boolean => props.size === 'sm';
  const hasSelection = (): boolean => props.selected !== undefined;
  return (
    <SelectParts.Trigger
      onPointerDown={(event) => {
        if (event.button === 0 && event.pointerType === 'mouse')
          event.preventDefault();
      }}
      render={(part) => {
        const native = omit(part, 'role');
        return (
          <button
            {...native}
            {...(props['aria-label']
              ? { 'aria-labelledby': `${fieldId} ${valueId}` }
              : {})}
            aria-controls={props.open ? props.listboxId : undefined}
          />
        );
      }}
      class={triggerClass(props.size)}
      {...dataAttrs({ component: 'SelectTrigger', ...props.dataSet })}
      type="button"
      disabled={props.disabled}
      aria-haspopup="listbox"
      aria-expanded={props.open ? 'true' : 'false'}
      aria-label={props['aria-label']}
    >
      <span hidden id={fieldId}>
        {props['aria-label']}
      </span>
      <Show when={props.selected?.preview !== undefined}>
        <div class="box shrink-0">{props.selected?.preview}</div>
      </Show>
      <p
        id={valueId}
        class={[
          'text controlLabel flex-1 min-w-0 shrink',
          {
            textCaption: compact(),
            textBody: !compact(),
            'text-text': hasSelection(),
            'text-text-secondary': !hasSelection(),
          },
        ]}
      >
        {props.selected?.triggerLabel ??
          props.selected?.label ??
          props.placeholder}
      </p>
      <ChevronDownIcon size={iconPixels(compact() ? 16 : 20)} />
    </SelectParts.Trigger>
  );
}
