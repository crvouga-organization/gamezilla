import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignOutConfirmationModal } from '@product/auth-client/sign-out-confirmation-modal';
import { SignOutEverywhereConfirm } from '@product/auth-client/sign-out-everywhere';
import { SignOutIntentContext } from '@product/auth-client/sign-out-intent';
import { cleanup, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

const NOT_KEPT =
  'Changes made here that have not been shared yet will not be kept.';
const ignore = () => undefined;
const ignoreAsync = () => Promise.resolve();

async function openDialog(dialog: () => JSX.Element, unshared: number) {
  const time = createHarnessClock();
  const counted = Promise.withResolvers<void>();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <LoggerProvider value={createNoopLogger()}>
        <SignOutIntentContext
          value={{
            expect: ignore,
            cancel: ignore,
            forgetUnshared: ignoreAsync,
            becomeGuest: ignoreAsync,
            introduceGuest: ignore,
            countUnshared: async () => {
              counted.resolve();
              return unshared;
            },
          }}
        >
          <TaskContext viewport={{ width: 390, height: 844 }}>
            {dialog()}
          </TaskContext>
        </SignOutIntentContext>
      </LoggerProvider>
    </ClockProvider>
  ));
  await counted.promise;
  await Promise.resolve();
}

const DIALOGS: readonly (readonly [string, () => JSX.Element])[] = [
  [
    'this device',
    () => (
      <SignOutConfirmationModal
        visible
        onClose={ignore}
        signOut={ignoreAsync}
      />
    ),
  ],
  [
    'every device',
    () => (
      <SignOutEverywhereConfirm
        confirming
        onClose={ignore}
        onConfirm={ignoreAsync}
      />
    ),
  ],
];

test.each(DIALOGS)(
  'signing out of %s says when changes made here will not be kept',
  async (_scope, dialog) => {
    await openDialog(dialog, 2);
    await waitFor(() => expect(document.body.textContent).toContain(NOT_KEPT));
  }
);

test.each(DIALOGS)(
  'signing out of %s says nothing of changes when all are shared',
  async (_scope, dialog) => {
    await openDialog(dialog, 0);
    expect(document.body.textContent).toContain('Sign out');
    expect(document.body.textContent).not.toContain(NOT_KEPT);
  }
);
