import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type {
  SelectOption,
  SelectRenderOption,
  SelectValue,
} from '@pkgs/ui-root-shared-ts/select-types';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Checkbox } from './checkbox/index';
import { ChipGroup } from './chip-group/index';
import { ManagedOption, type RecordDetails } from './private-managed-option';
import {
  type ChoicePurpose,
  compareTogether,
  type SelectionPurpose,
  selectionPolicy,
} from './private-selection-policy';
import { SegmentedControl } from './segmented-control/index';
import { Select } from './select/index';
import { Switch } from './switch/index';

type Named = (
  | { label: JSX.Element; accessibleName?: never }
  | { accessibleName: string; label?: never }
) & {
  disabled?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

type Value<T> = {
  value: T;
  change: (next: T) => void;
};

type FlagProps = Named &
  Value<boolean> &
  (
    | { purpose: 'setting'; partial?: never }
    | { purpose: 'membership'; partial?: boolean | undefined }
  );

/** Immediate settings and membership have different keyboard and assistive semantics. */
export function Flag(props: FlagProps): JSX.Element {
  return (
    <Show
      when={props.purpose === 'setting'}
      fallback={
        <Checkbox
          checked={props.value}
          onToggle={props.change}
          label={props.label}
          aria-label={props.accessibleName}
          disabled={props.disabled}
          dataSet={props.dataSet}
          indeterminate={props.partial}
        />
      }
    >
      <Switch
        value={props.value}
        onValueChange={props.change}
        label={props.label}
        aria-label={props.accessibleName}
        disabled={props.disabled}
        dataSet={props.dataSet}
      />
    </Show>
  );
}

export type Alternative<K extends string> = {
  key: K;
  label: string;
  testid?: string | undefined;
};

type Alternatives<K extends string> = Named & {
  options: readonly Alternative<K>[];
};

/** One of a small set of named alternatives that can be compared directly. */
export function Choice<K extends string>(
  props: Alternatives<K> & Value<K> & { purpose: ChoicePurpose }
): JSX.Element {
  const together = () =>
    props.accessibleName !== undefined &&
    compareTogether(props.purpose, props.options.length);
  return (
    <Show
      when={together()}
      fallback={
        <ChipGroup
          options={props.options}
          selected={props.value}
          onSelect={props.change}
          disabled={props.disabled}
          label={props.label}
          aria-label={props.accessibleName}
          dataSet={props.dataSet}
        />
      }
    >
      <SegmentedControl
        segments={props.options}
        selected={props.value}
        onSelect={props.change}
        disabled={props.disabled}
        aria-label={props.accessibleName}
        dataSet={props.dataSet}
      />
    </Show>
  );
}

/** Select any subset, retaining the declared order when changing membership. */
export function Subset<K extends string>(
  props: Alternatives<K> & Value<readonly K[]>
): JSX.Element {
  return (
    <ChipGroup
      selection="multiple"
      options={props.options}
      selected={props.value}
      onSelect={props.change}
      disabled={props.disabled}
      label={props.label}
      aria-label={props.accessibleName}
      dataSet={props.dataSet}
    />
  );
}

type SelectionProps<K extends SelectValue> = Named &
  Value<K> & {
    options: readonly Omit<SelectOption<K>, 'preview'>[];
    question?: JSX.Element;
    placeholder?: LocalizedString;
    lookup?: boolean;
    inputDataSet?: ComponentDataSet;
  } & (
    | { purpose: Exclude<SelectionPurpose, 'resource'>; management?: never }
    | {
        purpose: 'resource';
        management?: {
          actions: JSX.Element;
          details: (key: K) => RecordDetails | undefined;
          pending: boolean;
          error: JSX.Element;
        };
      }
  );

/** Choose a value from a catalog. Management of records is independent of which value is active. */
export function Selection<K extends SelectValue>(
  props: SelectionProps<K>
): JSX.Element {
  const plan = () =>
    selectionPolicy(props.purpose, props.options.length, props.lookup === true);
  const record: SelectRenderOption<K> = (option, selected, choose) => (
    <Show when={props.management?.details(option.value)}>
      {(details) => (
        <ManagedOption
          details={details()}
          selected={selected}
          unavailable={option.disabled === true}
          pending={props.management?.pending === true}
          choose={choose}
        />
      )}
    </Show>
  );
  return (
    <Select
      options={props.options}
      value={props.value}
      onValueChange={props.change}
      size={plan().size}
      searchable={plan().searchable}
      surfaceTitle={props.question}
      label={props.label}
      aria-label={props.accessibleName}
      placeholder={props.placeholder}
      disabled={props.disabled}
      dataSet={props.dataSet}
      triggerDataSet={props.inputDataSet}
      renderOption={props.management ? record : undefined}
      surfaceExtra={props.management?.actions}
      loading={props.management?.pending}
      error={props.management?.error}
    />
  );
}
