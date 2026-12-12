import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FormField } from './form-field/index';
import { SearchIcon } from './icons';
import {
  type FieldMeaning,
  fieldPlan,
  type ResponseMeaning,
  responsePlan,
} from './private-field-policy';
import { Text } from './text/index';
import { TextInput } from './text-input/index';
import { Textarea } from './textarea/index';

type FieldValue = {
  value: string;
  onEdit: (value: string) => void;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  placeholder?: LocalizedString | undefined;
  describedBy?: string | undefined;
};

type Identification =
  | { label: JSX.Element; accessibleName?: never }
  | { accessibleName: LocalizedString; label?: never };

export type FieldProps = FieldValue &
  Identification & {
    meaning: FieldMeaning;
    name?: string;
    limit?: number;
    error?: LocalizedString | undefined;
    help?: LocalizedString | undefined;
    initial?: boolean;
    onSubmit?: () => void;
    onCommit?: () => void;
    onLeave?: () => void;
    dataSet?: ComponentDataSet | undefined;
  };

function hint(meaning: FieldMeaning): JSX.Element {
  if (meaning === 'username') return <Text tone="secondary">@</Text>;
  if (meaning === 'search') return <SearchIcon size="md" tone="secondary" />;
  return undefined;
}

/** Collect one named value. Its meaning determines keyboard, spelling and completion behavior. */
export function Field(props: FieldProps): JSX.Element {
  const plan = () => fieldPlan(props.meaning);
  return (
    <TextInput
      type={plan().input}
      inputmode={plan().numeric ? 'numeric' : undefined}
      grow={plan().grouped}
      autocomplete={
        props.meaning === 'email'
          ? 'email'
          : props.meaning === 'link'
            ? 'off'
            : undefined
      }
      autocorrect={plan().exact ? 'off' : undefined}
      autocapitalize={
        plan().exact
          ? 'none'
          : props.meaning === 'proper-name'
            ? 'words'
            : undefined
      }
      startAdornment={hint(props.meaning)}
      name={props.name}
      label={props.label}
      aria-label={props.accessibleName}
      aria-describedby={props.describedBy}
      value={props.value}
      onChangeText={props.onEdit}
      onChange={() => props.onCommit?.()}
      onBlur={() => props.onLeave?.()}
      onSubmitEditing={props.onSubmit}
      disabled={props.disabled}
      invalid={props.invalid}
      error={props.error}
      helperText={props.help}
      maxlength={props.limit}
      placeholder={props.placeholder}
      autofocus={props.initial}
      dataSet={props.dataSet}
    />
  );
}

export type ResponseProps = FieldValue &
  Identification & {
    meaning: ResponseMeaning;
    limit: number;
    help?: LocalizedString;
    testId?: string;
  };

/** Collect a bounded free-form response with a linked name and any instructions. */
export function ResponseField(props: ResponseProps): JSX.Element {
  const plan = () => responsePlan[props.meaning];
  const editor = () => (
    <Textarea
      rows={plan().rows}
      autoGrow={plan().grow}
      showCount={plan().count}
      maxLength={props.limit}
      aria-label={props.accessibleName}
      aria-describedby={props.describedBy}
      value={props.value}
      onValueChange={props.onEdit}
      disabled={props.disabled}
      invalid={props.invalid}
      placeholder={props.placeholder}
      testId={props.testId}
    />
  );
  return (
    <Show when={props.label} fallback={editor()}>
      {(label) => (
        <FormField label={label()} help={props.help}>
          {editor}
        </FormField>
      )}
    </Show>
  );
}
