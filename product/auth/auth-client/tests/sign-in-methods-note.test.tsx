import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInMethodsSection } from '@product/auth-client/sign-in-methods-section';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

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
            }}
            removing={null}
            onConnect={() => Promise.resolve()}
            onRemove={() => undefined}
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

test('the empty-provider loading row keeps a caption so provider rows do not shift Account downward', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SignInMethodsSection
          methods={{
            status: 'loading',
            syncFailed: false,
            identities: [],
            providers: [],
          }}
          removing={null}
          onConnect={() => Promise.resolve()}
          onRemove={() => undefined}
          onCancelRemove={() => undefined}
          onConfirmRemove={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const title = screen.getByText('Loading your sign-in methods…');
  const row = title.closest('[data-component="MenuRow"]');
  expect(row).not.toBeNull();
  expect(row?.textContent).toContain('Checking…');
});
