import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show, untrack } from 'solid-js';
import styles from '../game-ui.module.css';

function CountdownLabel(props: {
  text: JSX.Element;
  room?: readonly string[] | undefined;
}): JSX.Element {
  const shown = createMemo(() => ({ text: props.text }));
  return (
    <span class={`${styles['countdownLabel']} min-w-0`}>
      <Show when={shown()} keyed>
        {(current) => (
          <span class="text textCaption col-start-1 row-start-1">
            {current.text}
          </span>
        )}
      </Show>
      <For each={props.room ?? []}>
        {(words) => (
          <span
            class="controlReserve text textCaption col-start-1 row-start-1"
            data-reserve={words}
            aria-hidden="true"
          />
        )}
      </For>
    </span>
  );
}

/** Shows an existing deadline; never schedules or delays a game command. */
export function GameCountdown(props: {
  deadline: number | null;
  label: JSX.Element;
  expiredLabel?: JSX.Element;
  /**
   * Every wording the label may take, the expired one included. They share the
   * label's cell, so the box keeps the longest width and the tallest wrapped
   * height whichever wording shows.
   */
  labelRoom?: readonly string[] | undefined;
  pausedAt?: number | null;
  onSecond?: (secondsLeft: number) => void;
  dataSet?: ComponentDataSet;
}): JSX.Element {
  const seconds = createDisplayTimedValue(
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
  createSteadyEffect(seconds, (left, before) => {
    if (before !== undefined) untrack(() => props.onSecond?.(left));
  });
  const label = createMemo(() =>
    seconds() === 0 ? (props.expiredLabel ?? props.label) : props.label
  );
  return (
    <Show when={props.deadline !== null}>
      <div
        class={`${styles['countdown']} shrink-0 max-w-full`}
        {...dataAttrs({ component: 'GameCountdown', ...props.dataSet })}
      >
        <CountdownLabel text={label()} room={props.labelRoom} />
        <span class="text textLabel textNumeral" role="timer" aria-live="off">
          {seconds() === 0 && props.expiredLabel != null ? null : seconds()}
        </span>
      </div>
    </Show>
  );
}
