import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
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
