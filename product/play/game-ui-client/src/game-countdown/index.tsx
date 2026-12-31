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

function shownTime(seconds: number, unit: 'count' | 'clock'): string {
  if (unit === 'count') return String(seconds);
  const rest = String(seconds % 60).padStart(2, '0');
  return `${Math.floor(seconds / 60)}:${rest}`;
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
  /** `count` (default) shows bare seconds; `clock` reads as time: `0:42`. */
  unit?: 'count' | 'clock';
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
        class="inline-flex items-baseline gap-ui-sm shrink-0 max-w-full"
        data-unit={props.unit ?? 'count'}
        {...dataAttrs({ component: 'GameCountdown', ...props.dataSet })}
      >
        <CountdownLabel text={label()} room={props.labelRoom} />
        <span
          class={`${styles['countdownTime']} text textLabel textNumeral flex-none whitespace-nowrap text-start`}
          role="timer"
          aria-live="off"
        >
          {seconds() === 0 && props.expiredLabel != null
            ? null
            : shownTime(seconds(), props.unit ?? 'count')}
        </span>
      </div>
    </Show>
  );
}
