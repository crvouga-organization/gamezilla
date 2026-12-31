import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { Observation } from '@platform/ui-evidence-client/testing';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

afterEach(cleanup);

function tapForLateDialog() {
  const module = Promise.withResolvers<{
    readonly default: () => JSX.Element;
  }>();
  const Dialog = deferredComponent(() => module.promise, {
    fallback: () => <Signal event="opening" />,
  });
  const time = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
          <Dialog />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return {
    arrive: () =>
      module.resolve({ default: () => <Observation>Sign in</Observation> }),
    pass: (ms: number) => {
      time.clock.advance(ms);
      flush();
    },
  };
}

// regression: a-tap-on-sign-in-answered-nothing-while-it-was-downloaded
test('a tap whose dialog is still on its way is answered for as long as it takes', async () => {
  const dialog = tapForLateDialog();
  expect(screen.queryByText('Opening…')).toBeNull();
  dialog.pass(400);
  expect(screen.getByText('Opening…')).toBeTruthy();
  dialog.pass(60_000);
  expect(screen.getByText('Opening…')).toBeTruthy();
  dialog.arrive();
  await waitFor(() => expect(screen.getByText('Sign in')).toBeTruthy());
  dialog.pass(1_000);
  await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull());
});

test('a dialog that is here at once never says that it is opening', async () => {
  const dialog = tapForLateDialog();
  dialog.arrive();
  await waitFor(() => expect(screen.getByText('Sign in')).toBeTruthy());
  dialog.pass(60_000);
  expect(screen.queryByText('Opening…')).toBeNull();
});
