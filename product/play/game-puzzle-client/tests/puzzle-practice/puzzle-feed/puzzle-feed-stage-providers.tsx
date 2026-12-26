import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';

import type { JSX } from '@solidjs/web';

export function StageProviders(props: {
  readonly time?: ReturnType<typeof createHarnessClock>;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly children: JSX.Element;
}): JSX.Element {
  const harness = props.time ?? createHarnessClock();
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
