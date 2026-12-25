import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createMemo, createSignal, flush } from 'solid-js';
import { type Commentary, Guidance } from '../src/guidance';

test('changing live commentary can resolve the next speaking preference safely', () => {
  const [message, change] = createSignal('Open the center');
  const [watching, watch] = createSignal(false);
  function commentary(): Commentary {
    const hushed = createMemo(watching);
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
    watch(!watching());
    change(next);
    flush();
    expect(view.container.textContent).toContain(next);
  }
});
