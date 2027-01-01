import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { STORAGE_FAULTS } from '@platform/sql-client-shared/storage-faults';
import { RPC_ERROR_TIMEOUT } from '@platform/sql-client-sqlite-web-shared/rpc';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LocalDatabaseBootErrorScreen } from '@product/app-root-client/boot-error-screen';
import { LocalDatabaseBootErrorScreenView } from '@product/app-root-client/boot-error-screen-view';

import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

function askToReset(): void {
  const lastResort = screen.getByRole('button', {
    name: 'Reloading didn’t help?',
  });
  if (lastResort.getAttribute('aria-expanded') !== 'true')
    fireEvent.click(lastResort);
  fireEvent.click(
    screen.getByRole('button', { name: 'Reset data on this device' })
  );
}

function mount(
  onReload: () => void,
  onReset: () => Promise<void>,
  failure: { kind: 'stuck' | 'otherTab' | 'failed'; message: string } = {
    kind: 'otherTab',
    message: 'E_LEADER_LOST',
  }
) {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="workspace" viewport={{ width: 390, height: 844 }}>
        <LocalDatabaseBootErrorScreenView
          kind={failure.kind}
          message={failure.message}
          onReload={onReload}
          onReset={onReset}
          onReportBug={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return time.clock;
}

// regression: boot-recovery-reset-without-confirmation
test('another-tab recovery reloads without resetting and confirms a destructive reset', async () => {
  let reloads = 0;
  let resets = 0;
  mount(
    () => {
      reloads += 1;
    },
    async () => {
      resets += 1;
    }
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reload app' }));
  expect(reloads).toBe(1);
  expect(resets).toBe(0);
  askToReset();
  expect(screen.getByText(/Changes that have not synced/)).toBeTruthy();
  expect(resets).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(resets).toBe(0);
  askToReset();
  fireEvent.click(screen.getByRole('button', { name: 'Reset and reload' }));
  await waitFor(() => expect(resets).toBe(1));
});

// regression: boot-recovery-reset-without-confirmation
test('each refused reset repeats the local loss warning and can be cancelled', async () => {
  let calls = 0;
  mount(
    () => undefined,
    async () => {
      calls += 1;
      throw new Error('Local storage is still busy');
    }
  );
  askToReset();
  fireEvent.click(screen.getByRole('button', { name: 'Reset and reload' }));
  await screen.findByText('Couldn’t reset the data on this device');
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Changes that have not synced');
  expect(dialog).toHaveTextContent('permanently lost');
  expect(dialog).toHaveTextContent(
    'Data already synced to your account stays available.'
  );
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(calls).toBe(1);
  const retry = screen.getByRole('button', { name: 'Reset and reload' });
  expect(retry).toHaveAttribute('data-intent', 'danger');
  fireEvent.click(retry);
  await waitFor(() => expect(retry).toBeEnabled());
  expect(screen.getByRole('dialog')).toHaveTextContent('permanently lost');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(calls).toBe(2);
});

test('checking a pending reset observes the same request until it is refused', async () => {
  const reset = Promise.withResolvers<void>();
  let calls = 0;
  const clock = mount(
    () => undefined,
    () => {
      calls += 1;
      return reset.promise;
    }
  );
  askToReset();
  const confirm = screen.getByRole('button', { name: 'Reset and reload' });
  fireEvent.click(confirm);
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  clock.advance(1000);
  await screen.findByText('Resetting data on this device…');
  expect(screen.queryByRole('button', { name: 'Reset and reload' })).toBeNull();
  clock.advance(14_000);
  const check = await screen.findByRole('button', { name: 'Check again' });
  expect(check).toHaveAttribute('data-intent', 'primary');
  expect(screen.getByRole('dialog')).toHaveTextContent('Not confirmed yet');
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  check.focus();
  fireEvent.click(check);
  expect(calls).toBe(1);
  reset.reject(new Error('Storage is still busy'));
  const retry = await screen.findByRole('button', { name: 'Reset and reload' });
  expect(retry).toHaveAttribute('data-intent', 'danger');
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('permanently lost');
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(retry).not.toHaveFocus();
  expect(calls).toBe(1);
});

test('a local database that failed to open says what happened in plain words and keeps the technical reason behind a disclosure', () => {
  // regression: boot-failure-shows-only-technical-message
  mount(
    () => undefined,
    () => Promise.resolve(),
    { kind: 'failed', message: 'RPC timed out for op "connect"' }
  );
  expect(
    screen.getByRole('heading', { name: 'Couldn’t open your saved data' })
  ).toBeTruthy();
  const plain = document.body.textContent ?? '';
  expect(plain).not.toContain('Could not start local database');
  expect(plain).toContain('Everything saved on this device is kept');
  expect(plain).not.toContain('RPC timed out');
  expect(screen.getByText('Reload app')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Error details' }));
  expect(
    screen.getByRole('region', { name: 'Error message' }).textContent
  ).toContain('RPC timed out for op "connect"');
});

test('the destructive reset is not offered beside Reload app', () => {
  mount(
    () => undefined,
    () => Promise.resolve(),
    { kind: 'failed', message: 'SQLITE_CORRUPT' }
  );
  expect(
    screen.queryByRole('button', { name: 'Reset data on this device' })
  ).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Reloading didn’t help?' })
  );
  expect(
    screen.getByRole('button', { name: 'Reset data on this device' })
  ).toBeTruthy();
});

test('a failed local database open allows resetting local data after confirmation', async () => {
  let resets = 0;
  mount(
    () => undefined,
    async () => {
      resets += 1;
    },
    { kind: 'failed', message: 'SQLITE_CORRUPT' }
  );
  askToReset();
  expect(screen.getByText(/Changes that have not synced/)).toBeTruthy();
  expect(resets).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: 'Reset and reload' }));
  await waitFor(() => expect(resets).toBe(1));
});

test('a stuck startup offers reloading without a way to reset this device', () => {
  mount(
    () => undefined,
    () => Promise.resolve(),
    { kind: 'stuck', message: 'did not become ready in time' }
  );
  expect(screen.getByRole('heading', { name: /didn’t start$/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reload app' })).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Reloading didn’t help?' })
  ).toBeNull();
});

test('startup recovery keeps reload and the last resort in one keyboard-scrollable area', () => {
  mount(
    () => undefined,
    () => Promise.resolve(),
    { kind: 'failed', message: 'Local storage is busy' }
  );
  const reload = screen.getByRole('button', { name: 'Reload app' });
  const recovery = reload.closest('[data-component="ScrollView"]');
  expect(recovery?.getAttribute('tabindex')).toBe('0');
  fireEvent.click(
    screen.getByRole('button', { name: 'Reloading didn’t help?' })
  );
  const lastResort = screen.getByRole('button', {
    name: 'Reset data on this device',
  });
  expect(recovery?.contains(lastResort)).toBe(true);
});

function mountFailure(error: Error): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <LoggerProvider value={createNoopLogger()}>
        <TaskContext scope="workspace" viewport={{ width: 390, height: 844 }}>
          <LocalDatabaseBootErrorScreen error={error} />
        </TaskContext>
      </LoggerProvider>
    </ClockProvider>
  ));
}

test('a transaction timeout suggests closing other tabs without offering to erase progress', () => {
  mountFailure(
    Object.assign(new Error('RPC timed out for op "beginTx"'), {
      code: RPC_ERROR_TIMEOUT,
    })
  );
  expect(screen.getByText(/Close any other tabs/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reload app' })).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Reloading didn’t help?' })
  ).toBeNull();
});

test.each([
  STORAGE_FAULTS.full(),
  STORAGE_FAULTS.quota(),
  new Error('migrateLocalSchema failed', { cause: STORAGE_FAULTS.quota() }),
])(
  'a full device explains how to make room without offering to erase progress (%s)',
  (error) => {
    mountFailure(error);
    expect(
      screen.getByRole('heading', {
        name: 'Not enough space to open your saved data',
      })
    ).toBeTruthy();
    expect(screen.getByText(/Free up space/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload app' })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Reloading didn’t help?' })
    ).toBeNull();
    expect(document.body.textContent).not.toContain(error.message);
  }
);
