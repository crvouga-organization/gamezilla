import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import type { JSX } from '@solidjs/web';

export function renderUi(ui: () => JSX.Element) {
  const harness = createHarnessClock();
  const result = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <ThemeProvider fixedLayout={{ width: 1024, height: 768 }}>
        {ui()}
      </ThemeProvider>
    </ClockProvider>
  ));
  return { ...result, clock: harness.clock, timers: harness.timers };
}
