import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createMemo, createSignal, flush } from 'solid-js';
import { type Commentary, Guidance } from '../src/guidance';

test('changing live commentary can resolve the next speaking preference safely', () => {
  const [message, change] = createSignal('Open the center');
  const [watching, watch] = createSignal(false);
  const hushed = createMemo(watching);
  function commentary(): Commentary {
    return { message: message(), hushed: hushed() };
  }
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider>
        <Guidance purpose="move" commentary={commentary()} />
      </ThemeProvider>
    </ClockProvider>
  ));
  for (const next of ['Develop a knight', 'Protect your king', 'Castle']) {
    watch((previous) => !previous);
    change(next);
    flush();
    expect(view.container.textContent).toContain(next);
  }
});
