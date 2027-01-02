// @io-wall-ok build

import { monotonicClock, wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { LiveUpdatePorts } from '@product/app-root-client/live-update';
import { AfterReveal } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { onCleanup, Show } from 'solid-js';

const BOOT_IDLE_MS = 5_000;

export function LiveUpdates(props: {
  readonly lifecycle: LiveUpdatePorts['lifecycle'];
}): JSX.Element {
  let stop: (() => void) | undefined;
  let closed = false;
  const start = async () => {
    const [{ keepWebAppCurrent }, { wallCreateId }] = await Promise.all([
      import('@product/app-root-client/wall-live-update'),
      import('@product/app-root-client/wall-io'),
    ]);
    if (closed) return;
    stop = keepWebAppCurrent(props.lifecycle, {
      timers: wallTimers,
      now: monotonicClock.now,
      date: wallClock.now,
      createId: wallCreateId,
    });
  };
  onCleanup(() => {
    closed = true;
    stop?.();
  });
  return (
    <Show when={import.meta.env.PROD}>
      <AfterReveal
        timers={wallTimers}
        delayMs={BOOT_IDLE_MS}
        onDue={() => void start().catch(() => undefined)}
      />
    </Show>
  );
}
