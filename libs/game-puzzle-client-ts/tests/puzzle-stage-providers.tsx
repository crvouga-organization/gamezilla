import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext, TaskSession } from '@pkgs/ui-semantic-client-ts/testing';

import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';

export function StageProviders(props: {
  readonly time?: ReturnType<typeof createHarnessClock>;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly children: JSX.Element;
}): JSX.Element {
  const harness = untrack(() => props.time) ?? createHarnessClock();
  return (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskSession scope="workspace">
        <TaskContext scope="content" viewport={props.viewport}>
          {props.children}
        </TaskContext>
      </TaskSession>
    </ClockProvider>
  );
}
