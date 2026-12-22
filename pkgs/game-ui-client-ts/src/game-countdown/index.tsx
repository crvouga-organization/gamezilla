import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createEffect, For, Show, untrack } from 'solid-js';
import styles from '../game-ui.module.css';

/** Shows an existing deadline; never schedules or delays a game command. */
export function GameCountdown(props: {
  deadline: number | null;
  label: JSX.Element;
  expiredLabel?: JSX.Element;
  /** Every wording the label may take; the seconds stand clear of the longest. */
  labelRoom?: readonly string[] | undefined;
  pausedAt?: number | null;
  onSecond?: (secondsLeft: number) => void;
  dataSet?: ComponentDataSet;
}): JSX.Element {
  const seconds = createTimedValue(
    (now) =>
      Math.max(
        0,
        Math.ceil(((props.deadline ?? now) - (props.pausedAt ?? now)) / 1000)
      ),
    (left, now) =>
      props.deadline !== null && props.pausedAt == null && left > 0
        ? now + (props.deadline - now) - (left - 1) * 1000
        : null
  );
  createEffect(seconds, (left, before) => {
    if (before !== undefined) untrack(() => props.onSecond?.(left));
  });
  return (
    <Show when={props.deadline !== null}>
      <div
        class={`${styles['countdown']} shrink-0 max-w-full`}
        {...dataAttrs({ component: 'GameCountdown', ...props.dataSet })}
      >
        <span class={`${styles['countdownLabel']} min-w-0`}>
          <span class="text textCaption">
            {seconds() === 0
              ? (props.expiredLabel ?? props.label)
              : props.label}
          </span>
          <For each={props.labelRoom ?? []}>
            {(words) => (
              <span
                class="btnReserve text textCaption whitespace-nowrap"
                data-reserve={words}
                aria-hidden="true"
              />
            )}
          </For>
        </span>
        <span class="text textLabel textNumeral" role="timer" aria-live="off">
          {seconds() === 0 && props.expiredLabel != null ? null : seconds()}
        </span>
      </div>
    </Show>
  );
}
