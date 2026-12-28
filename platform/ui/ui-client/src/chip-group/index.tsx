import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Radio, RadioGroup } from '@ui-sdk/solid/radio';
import { createUniqueId, For, Show } from 'solid-js';
import { CHIP_CLASS, Chip, ChipFace } from '../chip/index';
import { FieldName } from '../field-label/index';
import { useFormField } from '../form-field/index';
import { useUiCue } from '../theme-context/index';

export type ChipGroupOption<K extends string = string> = {
  key: K;
  label: JSX.Element;
  icon?: JSX.Element | undefined;
  disabled?: boolean | undefined;
  testid?: string | undefined;
};

type ChipGroupCommonProps<K extends string> = {
  options: readonly ChipGroupOption<K>[];
  /** Section label above the chips; also names the group. */
  label?: JSX.Element | undefined;
  help?: JSX.Element | undefined;
  /** Names the group when there is no visible `label`. */
  'aria-label'?: string | undefined;
  /** Disable every option. */
  disabled?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

type ChipGroupSingleProps<K extends string = string> =
  ChipGroupCommonProps<K> & {
    selection?: 'single' | undefined;
    /** Share the row between the choices: two keep one row, more may fill a second, where a lone choice takes at most half. */
    inline?: boolean | undefined;
    selected: K;
    onSelect: (key: K) => void;
  };

type ChipGroupMultipleProps<K extends string = string> =
  ChipGroupCommonProps<K> & {
    selection: 'multiple';
    selected: readonly K[];
    /** The new chosen keys, in option order. */
    onSelect: (keys: readonly K[]) => void;
  };

export type ChipGroupProps<K extends string = string> =
  | ChipGroupSingleProps<K>
  | ChipGroupMultipleProps<K>;

export function toggleChipKey<K extends string>(
  options: readonly ChipGroupOption<K>[],
  selected: readonly K[],
  key: K
): readonly K[] {
  const next = new Set(selected);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return options.map((option) => option.key).filter((k) => next.has(k));
}

function optionDataSet<K extends string>(
  option: ChipGroupOption<K>
): ComponentDataSet {
  return {
    key: option.key,
    ...(option.testid === undefined ? {} : { testid: option.testid }),
  };
}

const NARROW_ROW = { width: 288, gap: 8 } as const;
const CHIP_WIDTH = { letter: 7.5, text: 26, icon: 60 } as const;

export function chipRows(
  labels: readonly JSX.Element[],
  look: 'text' | 'icon'
): number {
  let rows = 1;
  let filled = 0;
  for (const label of labels) {
    if (typeof label !== 'string') return Number.POSITIVE_INFINITY;
    const width = CHIP_WIDTH[look] + label.length * CHIP_WIDTH.letter;
    if (width > NARROW_ROW.width) return Number.POSITIVE_INFINITY;
    filled += (filled === 0 ? 0 : NARROW_ROW.gap) + width;
    if (filled > NARROW_ROW.width) {
      rows += 1;
      filled = width;
    }
  }
  return rows;
}

const CHIP_FIT = {
  natural: 'max-w-full',
  row: 'max-w-full min-w-0 flex-auto self-stretch min-h-11 px-3',
  rows: 'max-w-1/2 min-w-fit flex-auto self-stretch min-h-11 px-3',
} as const;

function SingleChips<K extends string>(props: {
  group: ChipGroupSingleProps<K>;
  labelledBy: string | undefined;
}): JSX.Element {
  const cue = useUiCue();
  const fit = (): keyof typeof CHIP_FIT => {
    if (!props.group.inline) return 'natural';
    return props.group.options.length > 2 ? 'rows' : 'row';
  };
  return (
    <RadioGroup
      class={['box flex-row gap-2', { 'flex-wrap': fit() !== 'row' }]}
      aria-label={props.group['aria-label']}
      aria-labelledby={props.labelledBy}
      value={props.group.selected}
      disabled={props.group.disabled === true}
      onValueChange={(value) => {
        const item = props.group.options.find((option) => option.key === value);
        if (
          item &&
          !item.disabled &&
          !props.group.disabled &&
          item.key !== props.group.selected
        ) {
          cue('choose');
          props.group.onSelect(item.key);
        }
      }}
    >
      <For each={props.group.options} keyed={(option) => option.key}>
        {(option) => (
          <Radio
            value={option().key}
            disabled={option().disabled === true}
            class={[CHIP_CLASS, CHIP_FIT[fit()]]}
            {...dataAttrs({ component: 'Chip', ...optionDataSet(option()) })}
            render={(part, state) => (
              <button
                {...part}
                disabled={state.disabled}
                tabindex={
                  state.disabled || part['tabindex'] === '-1' ? -1 : undefined
                }
              />
            )}
          >
            <ChipFace label={option().label} startIcon={option().icon} />
          </Radio>
        )}
      </For>
    </RadioGroup>
  );
}

function MultipleChips<K extends string>(props: {
  group: ChipGroupMultipleProps<K>;
}): JSX.Element {
  return (
    <For each={props.group.options}>
      {(option) => (
        <Chip
          label={option.label}
          startIcon={option.icon}
          selected={props.group.selected.includes(option.key)}
          disabled={props.group.disabled === true || option.disabled === true}
          onClick={() =>
            props.group.onSelect(
              toggleChipKey(
                props.group.options,
                props.group.selected,
                option.key
              )
            )
          }
          dataSet={optionDataSet(option)}
        />
      )}
    </For>
  );
}

function isMultiple<K extends string>(
  group: ChipGroupProps<K>
): group is ChipGroupMultipleProps<K> {
  return group.selection === 'multiple';
}

/**
 * `ChipGroup` -- a wrapping row of {@link Chip} choices, single or multiple.
 *
 * - `selection="single"` (default): one option is chosen. The row is a
 *   `radiogroup` of `radio` chips (`aria-checked`) with one tab stop (the
 *   chosen chip); the arrow keys move to the next or previous enabled chip,
 *   wrapping, and choose it.
 * - `selection="multiple"`: any number are chosen. The row is a `group` of
 *   toggle chips (`aria-pressed`), each its own tab stop; `onSelect`
 *   receives the new set of keys in option order.
 *
 * Either way the chosen state is announced, never carried by color alone.
 * Name the group with `label` (shown above it as the section label),
 * `aria-label`, or neither inside a `FormField` with `group` set, whose
 * label then names it.
 *
 * @example
 * ```tsx
 * <ChipGroup label={t`Clock`} options={clocks} selected={clock()} onSelect={setClock} />
 * <ChipGroup selection="multiple" label={t`Games`} options={games} selected={picked()} onSelect={setPicked} />
 * ```
 */
export function ChipGroup<K extends string = string>(
  props: ChipGroupProps<K>
): JSX.Element {
  const labelId = `chip-group-label-${createUniqueId()}`;
  const field = useFormField();
  const labelledBy = () => {
    if (props['aria-label'] !== undefined) return undefined;
    return props.label === undefined ? field?.labelId : labelId;
  };
  return (
    <div
      class="box gap-1"
      {...dataAttrs({
        component: 'ChipGroup',
        selection: props.selection ?? 'single',
        ...props.dataSet,
      })}
    >
      <Show when={props.label !== undefined}>
        <FieldName id={labelId} help={props.help}>
          {props.label}
        </FieldName>
      </Show>
      <Show when={isMultiple(props) ? props : undefined}>
        {(group) => (
          <div
            class="box flex-row flex-wrap gap-2"
            role="group"
            aria-label={props['aria-label']}
            aria-labelledby={labelledBy()}
            aria-describedby={field?.describedBy}
            aria-disabled={props.disabled === true ? 'true' : undefined}
          >
            <MultipleChips group={group()} />
          </div>
        )}
      </Show>
      <Show when={!isMultiple(props) ? props : undefined}>
        {(group) => <SingleChips group={group()} labelledBy={labelledBy()} />}
      </Show>
    </div>
  );
}
