import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type {
  ComboboxCustomTriggerProps,
  ComboboxProps,
  ComboboxValue,
} from '@platform/ui-shared/combobox-types';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, merge, Show } from 'solid-js';
import { ComboboxBody } from '../combobox-body/index';
import { ComboboxLabel, ComboboxTrigger } from '../combobox-trigger/index';
import { ComboboxParts, pickerItems } from '../picker-parts';
import { ResponsiveSurface } from '../responsive-surface/index';
import {
  type ComboboxResults,
  useComboboxController,
} from '../use-combobox-controller';

function resolveSurfaceTitle(
  surfaceTitle: JSX.Element | undefined,
  label: JSX.Element | undefined,
  fallback: string
): JSX.Element {
  if (surfaceTitle !== undefined) return surfaceTitle;
  if (label !== undefined) return label;
  return fallback;
}

function accessibleName(
  override: string | undefined,
  label: JSX.Element | undefined
): string | undefined {
  if (override !== undefined) return override;
  return typeof label === 'string' ? label : undefined;
}

type ComboboxSurfaceProps<T extends ComboboxValue> = {
  combobox: ComboboxProps<T>;
  controller: ReturnType<typeof useComboboxController<T>>;
  listboxId: string;
  name: string | undefined;
};

function ComboboxSurface<T extends ComboboxValue>(
  props: ComboboxSurfaceProps<T>
): JSX.Element {
  const { t } = useLingui();
  return (
    <ResponsiveSurface
      visible={props.controller.open()}
      cues={{ open: 'picker-open' }}
      onClose={props.controller.handleClose}
      title={resolveSurfaceTitle(
        props.combobox.surfaceTitle,
        props.combobox.label,
        t`Choose`
      )}
      label={props.name}
      scroll={false}
    >
      <ComboboxBody
        query={props.controller.query()}
        setQuery={props.controller.setQuery}
        searchPlaceholder={props.combobox.searchPlaceholder ?? t`Search…`}
        options={props.controller.filtered()}
        value={props.controller.singleValue()}
        values={props.controller.selectedSet()}
        highlightedIndex={props.controller.highlightedIndex()}
        onHighlight={props.controller.setHighlightedIndex}
        listboxId={props.listboxId}
        listboxLabel={props.name}
        multiple={props.controller.multiple()}
        onPick={props.controller.handlePick}
        onDone={props.controller.handleClose}
        onSearchKeyDown={props.controller.onKey}
        searchDataSet={props.combobox.searchDataSet}
        doneDataSet={props.combobox.doneDataSet}
        renderOption={props.combobox.renderOption}
        loading={props.combobox.loading === true}
        error={props.combobox.error}
        emptyMessage={props.combobox.emptyMessage}
        viewport={props.combobox.listViewport}
      />
    </ResponsiveSurface>
  );
}

function ComboboxField<T extends ComboboxValue>(props: {
  combobox: ComboboxProps<T>;
  controller: ReturnType<typeof useComboboxController<T>>;
  listboxId: string;
  name: string | undefined;
  placeholder: LocalizedString;
}): JSX.Element {
  return (
    <div
      class="box"
      {...dataAttrs({ component: 'Combobox', ...props.combobox.dataSet })}
    >
      <Show when={props.combobox.label !== undefined}>
        <ComboboxLabel label={props.combobox.label} />
      </Show>
      <ComboboxTrigger
        selected={props.controller.selectedSingle()}
        selectedOptions={props.controller.selectedMulti()}
        multiple={props.controller.multiple()}
        placeholder={props.placeholder}
        disabled={props.combobox.disabled === true}
        open={props.controller.open()}
        listboxId={props.listboxId}
        onClear={
          props.controller.multiple() ? props.controller.handleClear : undefined
        }
        onRemove={props.controller.removeMultiValue}
        aria-label={props.name}
        dataSet={props.combobox.triggerDataSet}
      />
    </div>
  );
}

function customTriggerProps<T extends ComboboxValue>(
  props: ComboboxProps<T>,
  controller: ReturnType<typeof useComboboxController<T>>,
  listboxId: string
): ComboboxCustomTriggerProps {
  return {
    onPress: controller.openSurface,
    get disabled() {
      return props.disabled === true;
    },
    get expanded() {
      return controller.open();
    },
    controls: listboxId,
  };
}

type SearchProps<T extends ComboboxValue> = Omit<
  Extract<ComboboxProps<T>, { selectionMode?: 'single' | undefined }>,
  'options' | 'value' | 'filterOption' | 'renderTrigger'
> & {
  readonly results: ComboboxResults<T>;
  readonly renderTrigger: (trigger: ComboboxCustomTriggerProps) => JSX.Element;
};

/**
 * `Combobox` -- trigger row that opens a {@link ResponsiveSurface} with a
 * searchable, filterable option list (single or multiple select).
 *
 * The surface uses `scroll={false}` so only the option list scrolls; header
 * and search stay pinned.
 */
export function Combobox<T extends ComboboxValue = string>(
  input: ComboboxProps<T> | SearchProps<T>
): JSX.Element {
  const props = merge({ options: [] }, input);
  const { t } = useLingui();
  const placeholderText = (): string => t`Select…`;
  const listboxId = `combobox-listbox-${createUniqueId()}`;
  const c = useComboboxController(props);
  const name = (): string | undefined =>
    accessibleName(props['aria-label'], props.label);
  const everOpened = createMemo<boolean>((was) => was === true || c.open());
  const items = createMemo(() =>
    pickerItems(props.options, props.loading === true)
  );
  return (
    <ComboboxParts.Root<T, boolean>
      items={items()}
      {...(c.multiple()
        ? { multiple: true as const, value: [...c.multiValues()] }
        : { multiple: false as const, value: c.singleValue() })}
      disabled={props.disabled === true}
      query={c.query()}
      onQueryChange={(_query, details) => details.cancel()}
      open={c.open()}
      onOpenChange={(next) => (next ? c.openSurface() : c.handleClose())}
      onValueChange={c.setSelection}
    >
      <Show
        when={props.renderTrigger}
        keyed
        fallback={
          <ComboboxField
            combobox={props}
            controller={c}
            listboxId={listboxId}
            name={name()}
            placeholder={props.placeholder ?? placeholderText()}
          />
        }
      >
        {(renderTrigger) =>
          renderTrigger(customTriggerProps(props, c, listboxId))
        }
      </Show>
      <Show when={everOpened()}>
        <ComboboxSurface<T>
          combobox={props}
          controller={c}
          listboxId={listboxId}
          name={name()}
        />
      </Show>
    </ComboboxParts.Root>
  );
}
