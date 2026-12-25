import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import type { JSX } from '@solidjs/web';

export function renderBoard(ui: () => JSX.Element, width = 390) {
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="task" viewport={{ width, height: 844 }}>
        {ui()}
      </TaskContext>
    </ClockProvider>
  ));
  return Object.assign(view, { clock });
}
export function byTestId(testId: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`
  );
  if (element === null) throw new Error(`No element ${testId}`);
  return element;
}
