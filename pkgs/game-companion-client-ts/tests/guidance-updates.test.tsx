import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createMemo, createSignal, flush } from 'solid-js';
import { Guidance } from '../src/guidance';

test('changing live commentary can resolve the next speaking preference safely', () => {
  const [message, change] = createSignal('Open the center');
  const [watching, watch] = createSignal(false);
  const time = createHarnessClock();
  const view = renderWithI18n(() => {
    const hushed = createMemo(watching);
    return (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <ThemeProvider>
          <Guidance
            purpose="move"
            commentary={{ message: message(), hushed: hushed() }}
          />
        </ThemeProvider>
      </ClockProvider>
    );
  });
  for (const next of ['Develop a knight', 'Protect your king', 'Castle']) {
    watch((prev) => !prev);
    change(next);
    flush();
    expect(view.container.textContent).toContain(next);
  }
});
