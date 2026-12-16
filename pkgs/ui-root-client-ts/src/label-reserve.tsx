import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/** Reserve both dimensions. Plain strings stay out of textContent and accessible names. */
export function LabelReserve(props: { label: JSX.Element }): JSX.Element {
  return (
    <Show when={props.label}>
      {(label) => (
        <span
          class="controlReserve controlLabel"
          data-reserve={
            typeof label() === 'string' ? String(label()) : undefined
          }
          aria-hidden="true"
        >
          {typeof label() === 'string' ? null : label()}
        </span>
      )}
    </Show>
  );
}
