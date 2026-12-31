import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import { isValueSelected } from '@platform/ui-shared/combobox-selection';
import type {
  ComboboxOption,
  ComboboxRenderOption,
  ComboboxValue,
} from '@platform/ui-shared/combobox-types';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { cssPx } from '@platform/ui-shared/css-px';
import type { VirtualListViewport } from '@platform/ui-shared/virtual-list-types';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { SdkButton } from '../button-parts/index';
import { CheckIcon } from '../icons';
import type { ComboboxResults } from '../use-combobox-controller';
import { VirtualList } from '../virtual-list/index';

const COMBOBOX_OPTION_MIN_HEIGHT = 44;
const COMBOBOX_OPTION_ESTIMATE = 52;
const COMBOBOX_OPTION_GAP = 4;

export function comboboxOptionId(listboxId: string, index: number): string {
  return `${listboxId}-opt-${index}`;
}

export type ComboboxListProps<T extends ComboboxValue> = {
  options: ComboboxResults<T>;
  value: T | null;
  values: ReadonlySet<T> | undefined;
  highlightedIndex: number;
  onHighlight?: ((index: number) => void) | undefined;
  listboxId: string;
  multiple: boolean;
  label: string | undefined;
  onPick: (next: T) => void;
  renderOption: ComboboxRenderOption<T> | undefined;
  viewport: VirtualListViewport | undefined;
};

function DefaultOptionRow<T extends ComboboxValue>(props: {
  option: ComboboxOption<T>;
  selected: boolean;
  highlighted: boolean;
  id: string;
  onPick: () => void;
  onHover: () => void;
}): JSX.Element {
  return (
    <SdkButton
      class={[
        'clickable clickableTint w-full flex-row items-center gap-3 p-3 rounded-control text-left',
        { 'bg-tint-subtle': props.highlighted },
      ]}
      {...dataAttrs({ component: 'ComboboxOption', ...props.option.dataSet })}
      type="button"
      style={{ 'min-height': cssPx(COMBOBOX_OPTION_MIN_HEIGHT) }}
      id={props.id}
      role="option"
      aria-selected={ariaBoolean(props.selected)}
      onClick={() => props.onPick()}
      onMouseEnter={() => props.onHover()}
    >
      <Show when={props.option.preview}>
        {(preview) => <div class="box shrink-0">{preview()}</div>}
      </Show>
      <p class="text controlLabel flex-1 min-w-0">{props.option.label}</p>
      <Show when={props.selected}>
        <CheckIcon size="md" tone="tint" />
      </Show>
    </SdkButton>
  );
}

function scrollHighlightedIntoView(
  scroller: HTMLElement | undefined,
  rowId: string,
  index: number,
  count: number
): void {
  const row = document.getElementById(rowId);
  if (row !== null && typeof row.scrollIntoView === 'function') {
    row.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (scroller === undefined) return;
  const estimate = index * (COMBOBOX_OPTION_ESTIMATE + COMBOBOX_OPTION_GAP);
  scroller.scrollTop =
    index === count - 1 && scroller.scrollHeight > 0
      ? scroller.scrollHeight
      : estimate;
}

function ComboboxRow<T extends ComboboxValue>(props: {
  list: ComboboxListProps<T>;
  option: ComboboxOption<T>;
  index: number;
  onHover: (index: number) => void;
}): JSX.Element {
  const selected = (): boolean =>
    isValueSelected(props.list.value, props.list.values, props.option.value);
  const highlighted = (): boolean =>
    props.list.highlightedIndex === props.index;
  const id = (): string => comboboxOptionId(props.list.listboxId, props.index);
  const onPick = (): void => props.list.onPick(props.option.value);
  const onHover = (): void => props.onHover(props.index);
  return (
    <Show
      when={props.list.renderOption}
      fallback={
        <DefaultOptionRow
          id={id()}
          option={props.option}
          selected={selected()}
          highlighted={highlighted()}
          onPick={onPick}
          onHover={onHover}
        />
      }
    >
      {(render) => (
        <div
          class={[
            'box rounded-control overflow-hidden',
            { 'bg-tint-subtle': highlighted() },
          ]}
          {...dataAttrs({
            component: 'ComboboxOption',
            ...props.option.dataSet,
          })}
          id={id()}
          role="option"
          aria-selected={ariaBoolean(selected())}
          tabindex={-1}
          onMouseEnter={onHover}
        >
          {render()(props.option, selected(), onPick)}
        </div>
      )}
    </Show>
  );
}

const slot = Symbol('indexed result');
type ListItem<T extends ComboboxValue> = ComboboxOption<T> | typeof slot;

function listItems<T extends ComboboxValue>(props: ComboboxListProps<T>) {
  const source = createMemo(() =>
    'map' in props.options ? props.options : props.options.length
  );
  return createMemo((): readonly ListItem<T>[] => {
    const rows = source();
    if (typeof rows !== 'number') return rows;
    assert.nonNegativeInteger(rows, 'combobox count must be nonnegative');
    return new Array<typeof slot>(rows).fill(slot);
  });
}

function optionRenderer<T extends ComboboxValue>(
  props: ComboboxListProps<T>,
  onHover: (index: number) => void
) {
  return function renderRow(item: ListItem<T>, index: number): JSX.Element {
    const row = (option: ComboboxOption<T>) => (
      <ComboboxRow
        list={props}
        option={option}
        index={index}
        onHover={onHover}
      />
    );
    if (item !== slot) return row(item);
    return (
      <Show when={props.options.at(index)} keyed>
        {row}
      </Show>
    );
  };
}

/**
 * Option list for {@link Combobox}: a windowed {@link VirtualList} exposed as
 * `role="listbox"` whose rows are `role="option"` buttons with
 * `aria-selected`. The highlighted row (keyboard or pointer) is tinted and
 * kept in view.
 */
export function ComboboxList<T extends ComboboxValue>(
  props: ComboboxListProps<T>
): JSX.Element {
  let scroller: HTMLDivElement | undefined;
  let hoveredIndex: number | null = null;
  const onHover = (index: number): void => {
    hoveredIndex = index;
    props.onHighlight?.(index);
  };
  createSteadyEffect(
    () => {
      const index = props.highlightedIndex;
      return untrack(() => ({
        index,
        count: props.options.length,
        rowId: comboboxOptionId(props.listboxId, index),
      }));
    },
    (highlight) => {
      if (highlight.count === 0) return;
      if (hoveredIndex === highlight.index) {
        hoveredIndex = null;
        return;
      }
      hoveredIndex = null;
      scrollHighlightedIntoView(
        scroller,
        highlight.rowId,
        highlight.index,
        highlight.count
      );
    },
    { defer: true }
  );
  const items = listItems(props);
  return (
    <VirtualList
      ref={(el) => {
        scroller = el;
      }}
      id={props.listboxId}
      role="listbox"
      aria-label={props.label}
      aria-multiselectable={props.multiple ? true : undefined}
      items={items()}
      keyExtractor={(option, index) =>
        String(option === slot ? index : option.value)
      }
      renderItem={optionRenderer(props, onHover)}
      estimateSize={COMBOBOX_OPTION_ESTIMATE}
      gap={COMBOBOX_OPTION_GAP}
      fixedViewport={props.viewport}
      grow
      dataSet={{ component: 'ComboboxList' }}
    />
  );
}
