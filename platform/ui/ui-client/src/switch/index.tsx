import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Switch as SdkSwitch, SwitchThumb } from '@ui-sdk/solid/switch';
import { Show } from 'solid-js';
import { useFormField } from '../form-field/index';
import { useUiCue } from '../theme-context/index';

export type SwitchProps = {
  /** Current on/off setting; the parent owns and updates this value. */
  value: boolean;
  /** Receives the next setting after activation. */
  onValueChange: (next: boolean) => void;
  /** Optional label displayed next to the switch. */
  label?: JSX.Element | undefined;
  /** Prevent changing an unavailable setting while keeping it visible. */
  disabled?: boolean | undefined;
  /** Link an external label and any supporting copy to the switch. */
  id?: string | undefined;
  'aria-describedby'?: string | undefined;
  /** Accessible name when no visible label is supplied. */
  'aria-label'?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * Change an on/off setting immediately. Use Checkbox for a choice that is
 * submitted with a form.
 *
 * `Switch` -- on/off toggle rendered as `<button role="switch">`.
 *
 * A 52x30 pill track pressed into the plastic like a well, with a raised
 * 24px white knob (`skin.css` `.switchTrack`): on, the track fills with the
 * violet `toggle-on` and the knob sits at the far end, so the knob position,
 * not only the color, says which; the knob holds 3:1 against both tracks.
 * The knob travels 22px on the spring curve; reduced motion snaps it.
 * The button keeps at least a 52x44 hit area around the track (and includes
 * the label when supplied), shows the focus ring on keyboard focus only, and
 * fades to the disabled opacity when disabled. `role="switch"` +
 * `aria-checked`.
 *
 * @summary Change an on/off setting immediately
 */
export function Switch(props: SwitchProps): JSX.Element {
  const cue = useUiCue();
  const field = useFormField();
  return (
    <div class="box flex-row items-center shrink-0">
      <SdkSwitch
        class={[
          'clickable flex-row items-center min-h-11 shrink-0 max-w-full',
          props.label === undefined
            ? 'justify-center rounded-full'
            : 'gap-3 rounded-sm',
          {
            'opacity-disabled cursor-not-allowed': props.disabled === true,
          },
        ]}
        {...dataAttrs({ component: 'Switch', ...props.dataSet })}
        checked={props.value}
        id={props.id ?? (field?.group ? undefined : field?.id)}
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        disabled={props.disabled === true}
        onCheckedChange={(checked) => {
          cue(checked ? 'toggle-on' : 'toggle-off');
          props.onValueChange(checked);
        }}
      >
        <span
          class={[
            'switchTrack flex flex-row items-center rounded-full shrink-0',
          ]}
          data-on={props.value ? 'true' : 'false'}
          aria-hidden="true"
        >
          <SwitchThumb
            class={['switchThumb block rounded-full shrink-0 bg-on-primary']}
          />
        </span>
        <Show when={props.label !== undefined}>
          <span class="text textBody">{props.label}</span>
        </Show>
      </SdkSwitch>
    </div>
  );
}
