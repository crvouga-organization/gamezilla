import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInMethodsSection } from '@product/auth-client/sign-in-methods-section';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('a narrow account row keeps the full sign-in address beside each removal action', () => {
  const time = createHarnessClock();
  const methods = (['google', 'email'] as const).map((provider) => ({
    provider,
    email: `a.long.address.for.this.${provider}.account@subdomain.example.com`,
    emailVerified: true,
    isPrivateEmail: false,
    emailForwarding: true,
  }));
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 320, height: 568 }}>
        <SignInMethodsSection
          methods={{
            status: 'ready',
            syncFailed: false,
            identities: methods,
            providers: ['google'],
            passkeysOffered: false,
          }}
          removing={null}
          onRefresh={() => Promise.resolve()}
          onConnect={() => Promise.resolve()}
          onRemove={() => undefined}
          onConnectPasskey={() => Promise.resolve()}
          onRenewRecoveryCode={() => Promise.resolve()}
          onCancelRemove={() => undefined}
          onConfirmRemove={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  for (const method of methods) {
    const address = screen.getByText(method.email);
    expect(address).not.toHaveClass('truncate');
    expect(address).toHaveClass('wrap-anywhere');
    expect(
      screen.getByTestId(Handles.accountUnlinkProvider(method.provider))
    ).toBeEnabled();
  }
});

// regression: account-sign-in-note-outside-card
test('the only-method note is the methods card last row, on phone and desktop', () => {
  for (const width of [390, 1440]) {
    const time = createHarnessClock();
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width, height: 900 }}>
          <SignInMethodsSection
            methods={{
              status: 'ready',
              syncFailed: false,
              identities: [
                {
                  provider: 'google',
                  email: 'avery@example.com',
                  emailVerified: true,
                  isPrivateEmail: false,
                  emailForwarding: true,
                },
              ],
              providers: ['google', 'apple'],
              passkeysOffered: false,
            }}
            removing={null}
            onRefresh={() => Promise.resolve()}
            onConnect={() => Promise.resolve()}
            onRemove={() => undefined}
            onConnectPasskey={() => Promise.resolve()}
            onRenewRecoveryCode={() => Promise.resolve()}
            onCancelRemove={() => undefined}
            onConfirmRemove={() => Promise.resolve()}
          />
        </TaskContext>
      </ClockProvider>
    ));
    const note = screen.getByText(/needs at least one way to sign in/);
    const card = note.closest('[data-component="MenuList"]');
    expect(card).not.toBeNull();
    expect(
      card?.contains(screen.getByTestId(Handles.accountSignInMethod('google')))
    ).toBe(true);
    const rows = card?.querySelectorAll(':scope > .panelItem') ?? [];
    expect(rows[rows.length - 1]?.contains(note)).toBe(true);
    cleanup();
  }
});

test('Account reserves both captioned rows while the provider configuration syncs', () => {
  const [ready, setReady] = createSignal(false);
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 757 }}>
        <SignInMethodsSection
          methods={{
            status: ready() ? 'ready' : 'loading',
            syncFailed: false,
            identities: [],
            providers: ready() ? ['google', 'apple'] : [],
            passkeysOffered: false,
          }}
          removing={null}
          onRefresh={() => Promise.resolve()}
          onConnect={() => Promise.resolve()}
          onRemove={() => undefined}
          onConnectPasskey={() => Promise.resolve()}
          onRenewRecoveryCode={() => Promise.resolve()}
          onCancelRemove={() => undefined}
          onConfirmRemove={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const rows = () =>
    screen
      .getByTestId(Handles.accountSignInMethods)
      .querySelectorAll('[data-component="MenuRow"]');
  const loading = Array.from(rows());
  expect(loading).toHaveLength(2);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Checking sign-in methods…'
  );
  for (const row of loading) expect(row.textContent?.trim()).toBe('');
  setReady(true);
  flush();
  expect(screen.queryByText(/Checking sign-in methods/)).toBeNull();
  expect(
    screen.getByTestId(Handles.accountSignInMethod('google'))
  ).toBeTruthy();
  expect(screen.getByTestId(Handles.accountSignInMethod('apple'))).toBeTruthy();
  expect(rows()).toHaveLength(loading.length);
});
