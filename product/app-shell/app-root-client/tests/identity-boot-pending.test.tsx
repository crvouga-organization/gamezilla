import { expect, test } from 'bun:test';
import {
  IDENTITY_BOOT_DEADLINE_MS,
  IdentityBootPending,
} from '@product/app-root-client/identity-boot-pending';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { createSignal, flush, Show } from 'solid-js';

function pendingIdentity() {
  const time = createHarnessClock();
  const [bound, setBound] = createSignal(false);
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <LoggerProvider value={createNoopLogger()}>
        <TaskContext scope="content">
          <Show when={bound()} fallback={<IdentityBootPending />}>
            <Observation>Account ready</Observation>
          </Show>
        </TaskContext>
      </LoggerProvider>
    </ClockProvider>
  ));
  const bind = (): void => {
    setBound(true);
    flush();
  };
  return { ...view, time, bind };
}

// regression: identity-boot-loading-forever
test('a missing account stops loading and gives a recovery action', () => {
  const view = pendingIdentity();
  expect(view.getByTestId('boot-loading')).toBeInTheDocument();
  view.time.clock.advance(IDENTITY_BOOT_DEADLINE_MS - 1);
  expect(view.queryByRole('alert')).toBeNull();
  view.time.clock.advance(1);
  expect(view.queryByTestId('boot-loading')).toBeNull();
  expect(
    view.getByRole('heading', { name: 'Couldn’t load your account' })
  ).toBeInTheDocument();
  expect(view.getByRole('alert').textContent).toContain(
    'Everything saved on this device is kept'
  );
  expect(
    view.getByRole('button', { name: 'Send feedback' })
  ).toBeInTheDocument();
  expect(view.getByRole('button', { name: 'Reload app' })).toBeInTheDocument();
  view.bind();
  expect(view.queryByRole('alert')).toBeNull();
  expect(view.getByText('Account ready')).toBeInTheDocument();
});

test('binding an account cancels its loading deadline', () => {
  const view = pendingIdentity();
  view.bind();
  view.time.clock.advance(IDENTITY_BOOT_DEADLINE_MS);
  expect(view.queryByRole('alert')).toBeNull();
  expect(view.getByText('Account ready')).toBeInTheDocument();
});

test('unmounting cancels the pending identity deadline', () => {
  const view = pendingIdentity();
  view.unmount();
  expect(view.time.clock.pendingOneShotCount()).toBe(0);
});
