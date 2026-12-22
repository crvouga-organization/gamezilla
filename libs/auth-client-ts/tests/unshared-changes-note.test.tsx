import { afterEach, expect, test } from 'bun:test';
import { SignOutConfirmationModal } from '@libs/auth-client-ts/sign-out-confirmation-modal';
import { SignOutEverywhereConfirm } from '@libs/auth-client-ts/sign-out-everywhere';
import { SignOutIntentContext } from '@libs/auth-client-ts/sign-out-intent';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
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
