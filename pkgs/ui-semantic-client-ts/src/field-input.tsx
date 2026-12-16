import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import { FormField } from '@pkgs/ui-root-client-ts/form-field';
import { SearchIcon } from '@pkgs/ui-root-client-ts/icons';
import { useScreenActive } from '@pkgs/ui-root-client-ts/screen-focus';
import { Text } from '@pkgs/ui-root-client-ts/text';
import { TextInput } from '@pkgs/ui-root-client-ts/text-input';
import { Textarea } from '@pkgs/ui-root-client-ts/textarea';
import type { JSX } from '@solidjs/web';
import {
  type FieldMeaning,
  fieldPlan,
  type ResponseMeaning,
  responsePlan,
} from './interaction-policy';
import type { Tracking } from './structure-policy';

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
    errorTestId?: string | undefined;
    error?: LocalizedString | undefined;
    help?: LocalizedString | undefined;
    initial?: boolean;
    onSubmit?: () => void;
    onCommit?: () => void;
    onLeave?: () => void;
    dataSet?: Tracking | undefined;
  };

function hint(meaning: FieldMeaning): JSX.Element {
  if (meaning === 'username') return <Text tone="secondary">@</Text>;
  if (meaning === 'search') return <SearchIcon size="md" tone="secondary" />;
  return undefined;
}

const FIELD_AUTOCOMPLETE: Readonly<
  Partial<Record<FieldMeaning, 'email' | 'username' | 'off'>>
> = {
  email: 'email',
  username: 'username',
  link: 'off',
};

function fieldEnterKeyHint(
  meaning: FieldMeaning,
  hasSubmit: boolean
): 'search' | 'go' | undefined {
  if (meaning === 'search') return 'search';
  return hasSubmit ? 'go' : undefined;
}

function fieldAutocapitalize(
  exact: boolean,
  meaning: FieldMeaning
): 'none' | 'words' | undefined {
  if (exact) return 'none';
  return meaning === 'proper-name' ? 'words' : undefined;
}

/** Collect one named value. Its meaning determines keyboard, spelling and completion behavior. */
export function Field(props: FieldProps): JSX.Element {
  const active = useScreenActive();
  const plan = () => fieldPlan(props.meaning);
  return (
    <TextInput
      type={plan().input}
      inputmode={plan().numeric ? 'numeric' : undefined}
      enterkeyhint={fieldEnterKeyHint(
        props.meaning,
        props.onSubmit !== undefined
      )}
      grow={plan().grouped}
      autocomplete={FIELD_AUTOCOMPLETE[props.meaning]}
      autocorrect={plan().exact ? 'off' : undefined}
      autocapitalize={fieldAutocapitalize(plan().exact, props.meaning)}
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
      errorTestId={props.errorTestId}
      error={props.error}
      helperText={props.help}
      maxlength={props.limit}
      placeholder={props.placeholder}
      autofocus={props.initial && active()}
      dataSet={props.dataSet}
    />
  );
}

export type ResponseProps = FieldValue &
  Identification & {
    meaning: ResponseMeaning;
    limit: number;
    error?: LocalizedString | undefined;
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
    <FormField
      label={props.label ?? <span class="sr-only">{props.accessibleName}</span>}
      help={props.help}
      error={props.error}
    >
      {editor}
    </FormField>
  );
}
