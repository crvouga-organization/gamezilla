import { componentId } from '@platform/ui-shared/component-id';
import type { ColorTone } from '@platform/ui-shared/token-names';
import type { JSX } from '@solidjs/web';
import { Label } from '@ui-sdk/solid/label';
import { Show } from 'solid-js';
import { spaced } from '../layout-classes';
import { toneClass } from '../text-classes';

/** Keep interactive help beside the label, outside the control's accessible name. */
export function FieldLabelRow(props: {
  children: JSX.Element;
  help?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Show when={props.help} fallback={props.children}>
      {(help) => (
        <div
          data-field-label-row=""
          class="flex flex-row items-center gap-ui-xs min-w-0"
        >
          {props.children}
          {help()}
        </div>
      )}
    </Show>
  );
}

/** Shared text for native labels, SDK controls and named groups. */
export function FieldName(props: {
  id?: string | undefined;
  children: JSX.Element;
  help?: JSX.Element | undefined;
  tone?: ColorTone | undefined;
}): JSX.Element {
  return (
    <FieldLabelRow help={props.help}>
      <span
        id={props.id}
        class={spaced(['text textLabel', toneClass(props.tone)])}
        data-field-name=""
      >
        {props.children}
      </span>
    </FieldLabelRow>
  );
}

export type FieldLabelProps = {
  help?: JSX.Element | undefined;
  /** The label text. */
  children?: JSX.Element | undefined;
  /** `id` of the control this labels. */
  for?: string | undefined;
  /** Marks the field as required with an asterisk. */
  required?: boolean | undefined;
  /** Quiet trailing text, e.g. "optional". */
  hint?: JSX.Element | undefined;
  tone?: ColorTone | undefined;
  /** Lets a control point back with `aria-labelledby`. */
  id?: string | undefined;
  /** Rendered as `data-testid`. */
  testId?: string | undefined;
};

/**
 * `FieldLabel` -- the `<label>` of a form control that does not bring its
 * own (`TextInput` does; pass it `label`). `for` is the control's `id`, so
 * pressing the label focuses the control and assistive technology reads the
 * two together.
 *
 * `required` adds the asterisk; the control still needs its own required
 * state. `hint` is quiet trailing text such as "optional".
 *
 * A label names a control. A heading over a group of controls is an `H*`;
 * a caption over a list is a `P`.
 *
 * @example
 * ```tsx
 * <StackVertical gap="xs">
 *   <FieldLabel for="clock" hint={t`optional`}>{t`Clock`}</FieldLabel>
 *   <Select id="clock" … />
 * </StackVertical>
 * ```
 */
export function FieldLabel(props: FieldLabelProps): JSX.Element {
  return (
    <FieldLabelRow help={props.help}>
      <Label
        class={spaced([
          'flex flex-row flex-wrap items-baseline gap-ui-xs',
          toneClass(props.tone),
        ])}
        for={props.for}
        id={props.id}
        data-testid={props.testId}
        data-component={componentId('FieldLabel')}
      >
        <FieldName tone={props.tone}>{props.children}</FieldName>
        <Show when={props.required === true}>
          <span class="text-destructive" aria-hidden="true">
            {'*'}
          </span>
        </Show>
        <Show when={props.hint !== undefined && props.hint !== null}>
          <span class="textCaption">{props.hint}</span>
        </Show>
      </Label>
    </FieldLabelRow>
  );
}
