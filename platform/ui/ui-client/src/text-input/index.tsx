import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import {
  componentDataAttrs,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Input } from '@ui-sdk/solid/input';
import { createUniqueId, omit, Show } from 'solid-js';
import { bindElementTargets } from '../element-targets';
import { FieldName } from '../field-label/index';
import type { FocusTarget } from '../focus';
import {
  fieldDescription,
  useFormField,
  ValidationMessage,
} from '../form-field/index';
import { spaced } from '../layout-classes';
import { useValidationCue } from '../theme-context/index';

type TextInputVariant = 'default' | 'embedded';

export type TextInputProps = Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  | 'class'
  | 'style'
  | 'placeholder'
  | 'aria-label'
  | 'value'
  | 'onInput'
  | 'children'
> & {
  value: string;
  /** Fires on every keystroke with the new value. */
  onChangeText: (next: string) => void;
  /** Fires on Enter (single line) / Cmd+Enter (multiline). */
  onSubmitEditing?: (() => void) | undefined;
  /** Label shown above the input. */
  label?: JSX.Element | undefined;
  /** Error message shown below the input. */
  error?: LocalizedString | undefined;
  errorTestId?: string | undefined;
  /**
   * Error styling and `aria-invalid` without a message of its own — for a
   * field whose error is announced elsewhere (a form-level alert it points at
   * through `aria-describedby`). Implied by `error`.
   */
  invalid?: boolean | undefined;
  /** Helper text shown below the input (hidden when error is present). */
  helperText?: LocalizedString | undefined;
  placeholder?: LocalizedString | undefined;
  'aria-label'?: LocalizedString | undefined;
  /** Keep the label for assistive technology only. */
  labelHidden?: boolean | undefined;
  /** Mask the value (`type="password"`). */
  secureTextEntry?: boolean | undefined;
  /**
   * Leading glyph inside the field (e.g. a search icon). Rendered
   * non-interactive; the text inset grows to make room.
   */
  startAdornment?: JSX.Element | undefined;
  /** Default `default`. */
  variant?: TextInputVariant | undefined;
  /** Claim the leftover width of a horizontal row. */
  grow?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
  ref?: ((el: HTMLInputElement) => void) | undefined;
  /** From `createFocusTarget()`: lets the screen move focus to the field. */
  focusTarget?: FocusTarget | undefined;
};

function FieldFooter(props: {
  id: string;
  testId: string | undefined;
  error: LocalizedString | undefined;
  helperText: LocalizedString | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.error}
      fallback={
        <Show when={props.helperText}>
          {(text) => (
            <p id={props.id} class="text textCaption text-text-secondary">
              {text()}
            </p>
          )}
        </Show>
      }
    >
      {(error) => (
        <p id={props.id} data-testid={props.testId} role="alert">
          <ValidationMessage>{error()}</ValidationMessage>
        </p>
      )}
    </Show>
  );
}

const OWN_KEYS = [
  'label',
  'error',
  'errorTestId',
  'aria-describedby',
  'invalid',
  'helperText',
  'startAdornment',
  'grow',
  'dataSet',
  'value',
  'onChangeText',
  'onSubmitEditing',
  'placeholder',
  'aria-label',
  'labelHidden',
  'secureTextEntry',
  'variant',
  'ref',
  'focusTarget',
  'type',
  'onKeyDown',
] as const satisfies readonly (keyof TextInputProps)[];

function inputDescription(
  input: TextInputProps,
  footerId: string,
  fieldIds: string | undefined
): string | undefined {
  return fieldDescription(
    input.error || input.helperText ? footerId : undefined,
    input['aria-describedby'],
    fieldIds
  );
}

function fieldType(input: TextInputProps): string {
  if (input.secureTextEntry) return 'password';
  return typeof input.type === 'string' ? input.type : 'text';
}

function Field(props: {
  input: TextInputProps;
  targets: (element: HTMLElement) => void;
  hasError: boolean;
  hasAdornment: boolean;
  description: string | undefined;
  rest: Record<string, unknown>;
}): JSX.Element {
  const onKeyDown: JSX.EventHandler<HTMLInputElement, KeyboardEvent> = (
    event
  ) => {
    const handler = props.input.onKeyDown;
    if (typeof handler === 'function') handler(event);
    const submit = props.input.onSubmitEditing;
    if (
      event.key !== 'Enter' ||
      submit === undefined ||
      event.defaultPrevented ||
      event.isComposing
    )
      return;
    event.preventDefault();
    submit();
  };
  return (
    <Input
      render={(part) => (
        <input {...part} aria-describedby={props.description} />
      )}
      ref={(element) => {
        props.targets(element);
        props.input.ref?.(element);
      }}
      class={spaced([
        'input min-h-11 py-2 pr-4 text-base',
        props.hasAdornment ? 'pl-11' : 'pl-4',
        props.hasError ? 'inputError' : undefined,
        props.input.variant === 'embedded'
          ? 'inputEmbedded border-0 rounded-none bg-transparent textLabel'
          : undefined,
      ])}
      type={fieldType(props.input)}
      value={props.input.value}
      placeholder={props.input.placeholder}
      aria-label={props.input['aria-label']}
      aria-invalid={props.hasError ? 'true' : undefined}
      onValueChange={(value) => props.input.onChangeText(value)}
      onKeyDown={onKeyDown}
      {...componentDataAttrs('TextInputField', undefined)}
      {...props.rest}
    />
  );
}

function StartAdornment(props: { children: JSX.Element }): JSX.Element {
  return (
    <div
      class="box absolute inset-y-0 left-0 pl-4 items-center justify-center pointer-events-none"
      aria-hidden="true"
    >
      {props.children}
    </div>
  );
}

/**
 * `TextInput` -- styled text field with label, error, and helper text.
 *
 * A 44px field at the control radius inside the 3:1 `outline` edge (the
 * `.input` host): hover darkens the edge, keyboard focus draws the 2px
 * `focus-ring` 2px outside it, `disabled` fades it, and an error turns the
 * edge `destructive` with the message below (`role="alert"`) and
 * `aria-invalid`, so color never carries it alone. Multi-line text is
 * `Textarea`.
 *
 * - `variant="embedded"`: no border, fill or radius, emphasized text; for a
 *   field set into a composed editor (a title above the body).
 * - `grow`: claim the leftover width of a horizontal row.
 */
export function TextInput(props: TextInputProps): JSX.Element {
  const labelId = `field-label-${createUniqueId()}`;
  const footerId = `field-feedback-${createUniqueId()}`;
  const rest = omit(props, ...OWN_KEYS);
  const targets = bindElementTargets(props);
  const hasAdornment = () =>
    props.startAdornment !== undefined && props.startAdornment !== null;
  const field = useFormField();
  const label = () =>
    props.label ??
    (field || rest['aria-labelledby'] ? undefined : props['aria-label']);
  const inputId = () =>
    props.id ??
    field?.id ??
    (label() !== undefined ? `${labelId}-input` : undefined);
  const invalid = () => Boolean(props.error) || props.invalid === true;
  useValidationCue(() => field === null && invalid());
  return (
    <div
      class={spaced([
        'box',
        props.variant === 'embedded' ? undefined : 'gap-1',
        props.grow === true ? 'flex-1 min-w-0' : undefined,
      ])}
      {...dataAttrs({ component: 'TextInput', ...props.dataSet })}
    >
      <Show when={label() !== undefined}>
        <label
          id={labelId}
          for={inputId()}
          class={props.labelHidden === true ? 'sr-only' : undefined}
        >
          <FieldName>{label()}</FieldName>
        </label>
      </Show>
      <div class="box relative">
        <Field
          input={props}
          targets={targets}
          hasError={invalid() || field?.invalid === true}
          hasAdornment={hasAdornment()}
          description={inputDescription(props, footerId, field?.describedBy)}
          rest={{
            ...rest,
            id: inputId(),
            required: props.required ?? field?.required,
            'aria-labelledby':
              rest['aria-labelledby'] ??
              (label() !== undefined ? labelId : undefined),
          }}
        />
        <Show when={hasAdornment()}>
          <StartAdornment>{props.startAdornment}</StartAdornment>
        </Show>
      </div>
      <FieldFooter
        id={footerId}
        testId={props.errorTestId}
        error={props.error}
        helperText={props.helperText}
      />
    </div>
  );
}
