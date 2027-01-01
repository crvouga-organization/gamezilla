import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { DiscardFailed } from '@product/auth-client/sign-out-changes';
import { SignOutConfirmationModal } from '@product/auth-client/sign-out-confirmation-modal';
import { SignOutEverywhereConfirm } from '@product/auth-client/sign-out-everywhere';
import {
  type SignOutIntent,
  SignOutIntentContext,
} from '@product/auth-client/sign-out-intent';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const ignore = () => undefined;
const ignoreAsync = () => Promise.resolve();
const SCOPES = ['this device', 'every device'] as const;
type Scope = (typeof SCOPES)[number];

function session(
  countUnshared: () => Promise<number>,
  prepareConfirmation?: SignOutIntent['prepareConfirmation']
) {
  return {
    expect: ignore,
    cancel: ignore,
    forgetUnshared: ignoreAsync,
    becomeGuest: ignoreAsync,
    introduceGuest: ignore,
    countUnshared,
    ...(prepareConfirmation && { prepareConfirmation }),
  };
}

function dialogRouter(push: AppRouter['push']) {
  return { push, replace: ignore, back: ignore, canGoBack: () => false };
}

function openDialog(
  scope: Scope,
  countUnshared: () => Promise<number>,
  prepareConfirmation?: SignOutIntent['prepareConfirmation']
) {
  const time = createHarnessClock();
  const intent = session(countUnshared, prepareConfirmation);
  const [visible, setVisible] = createSignal(true);
  const close = mock(() => setVisible(false));
  const signOut = mock(ignoreAsync);
  const push = mock<AppRouter['push']>(ignore);
  const router = dialogRouter(push);
  const here = scope === 'this device';
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <LoggerProvider value={createNoopLogger()}>
        <SignOutIntentContext value={intent}>
          <TaskContext
            viewport={{ width: 320, height: 568 }}
            destination={router}
          >
            {here ? (
              <SignOutConfirmationModal
                visible={visible()}
                onClose={close}
                signOut={signOut}
              />
            ) : (
              <SignOutEverywhereConfirm
                confirming={visible()}
                onClose={close}
                onConfirm={signOut}
              />
            )}
          </TaskContext>
        </SignOutIntentContext>
      </LoggerProvider>
    </ClockProvider>
  ));
  const submit = () =>
    screen.getByTestId(
      here
        ? Handles.authSignOutConfirm
        : Handles.accountSignOutEverywhereConfirm
    );
  return {
    signOut,
    submit,
    close,
    push,
    reopen: () => {
      setVisible(true);
      flush();
    },
  };
}

function expectBefore(first: Element, second: Element) {
  expect(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
}

test.each(SCOPES)(
  'the loss warning and a way back to Sync precede signing out of %s',
  async (scope) => {
    const modal = openDialog(scope, async () => 2);
    const warning = await screen.findByRole('alert');
    expect(modal.submit()).toHaveAttribute('aria-describedby', warning.id);
    expect(warning).toHaveTextContent(
      /removes pending changes from this device.*already sent may still reach your account/i
    );
    expect(warning.closest('[data-tone="warning"]')).toBeTruthy();
    const scopeText = screen.getByText(
      scope === 'this device'
        ? /other devices stay signed in/i
        : /every device signed in/i
    );
    expectBefore(warning, scopeText);
    const review = screen.getByRole('button', { name: 'Review sync' });
    expectBefore(review, modal.submit());
    fireEvent.click(review);
    expect(modal.close).toHaveBeenCalledOnce();
    expect(modal.push).toHaveBeenCalledWith('/more/sync');
    expect(modal.signOut).not.toHaveBeenCalled();
  }
);

test.each(SCOPES)(
  'signing out of %s mentions no loss when everything has synced',
  async (scope) => {
    const modal = openDialog(scope, async () => 0);
    await waitFor(() => expect(modal.submit()).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.queryByText(/will be lost|not be kept|discard|removes pending/i)
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review sync' })).toBeNull();
    expect(modal.submit()).toHaveTextContent(
      scope === 'this device' ? /^Sign out$/ : /^Sign out everywhere$/
    );
    fireEvent.click(modal.submit());
    await waitFor(() => expect(modal.signOut).toHaveBeenCalledOnce());
  }
);

test.each(SCOPES)(
  'a pending loss check on %s allows cancellation but never grants consent on completion',
  async (scope) => {
    const count = Promise.withResolvers<number>();
    const modal = openDialog(scope, () => count.promise);
    expect(screen.queryByTestId(Handles.authSignOutConfirm)).toBeNull();
    expect(
      screen.queryByTestId(Handles.accountSignOutEverywhereConfirm)
    ).toBeNull();
    expect(screen.getByText('Checking for unsent changes…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    count.resolve(2);
    await count.promise;
    flush();
    expect(modal.close).toHaveBeenCalledOnce();
    expect(modal.signOut).not.toHaveBeenCalled();
    expect(modal.push).not.toHaveBeenCalled();
  }
);

test.each(SCOPES)(
  'only an explicit discard signs out of %s with unsent work',
  async (scope) => {
    const modal = openDialog(scope, async () => 1);
    await screen.findByRole('alert');
    expect(modal.submit()).toHaveTextContent(/discard.*sign out/i);
    expect(modal.signOut).not.toHaveBeenCalled();
    fireEvent.click(modal.submit());
    await waitFor(() => expect(modal.signOut).toHaveBeenCalledOnce());
    expect(modal.push).not.toHaveBeenCalled();
  }
);

test.each(SCOPES)(
  'a stale discard on %s names the account change and requires a fresh review',
  async (scope) => {
    let owner = 'first';
    const modal = openDialog(
      scope,
      async () => 1,
      () => {
        const reviewed = owner;
        return () => owner === reviewed;
      }
    );
    await waitFor(() => expect(modal.submit()).toHaveTextContent(/discard/i));
    owner = 'second';
    fireEvent.click(modal.submit());
    const retry = await screen.findByRole('button', { name: 'Check again' });
    expect(screen.getByRole('alert')).toHaveTextContent(/account changed/i);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/couldn't check/i);
    expect(modal.signOut).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(modal.submit()).toHaveTextContent(/discard/i));
    expect(modal.signOut).not.toHaveBeenCalled();
    fireEvent.click(modal.submit());
    await waitFor(() => expect(modal.signOut).toHaveBeenCalledOnce());
  }
);

test('a rejected count after an account switch explains the switch', async () => {
  let current = true;
  const pending = Promise.withResolvers<number>();
  const modal = openDialog(
    'every device',
    () => pending.promise,
    () => Object.assign(() => current, { current: () => current })
  );
  current = false;
  pending.reject(new Error('old database closed'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    /account changed/i
  );
  expect(screen.queryByText(/couldn't check/i)).toBeNull();
  expect(modal.signOut).not.toHaveBeenCalled();
});

test('a failed local discard explains the risk and requires an explicit retry', async () => {
  const modal = openDialog('this device', async () => 1);
  modal.signOut.mockRejectedValueOnce(new DiscardFailed('could not discard'));
  await waitFor(() => expect(modal.submit()).toHaveTextContent(/discard/i));
  fireEvent.click(modal.submit());
  const retry = await screen.findByRole('button', { name: 'Check again' });
  expect(screen.getByRole('alert')).toHaveTextContent(
    /couldn't confirm.*discarded.*still signed in/i
  );
  expect(screen.queryByTestId(Handles.authSignOutConfirm)).toBeNull();
  fireEvent.click(retry);
  await waitFor(() => expect(modal.submit()).toHaveTextContent(/discard/i));
  expect(modal.signOut).toHaveBeenCalledOnce();
  fireEvent.click(modal.submit());
  await waitFor(() => expect(modal.signOut).toHaveBeenCalledTimes(2));
});

test('a late count from a cancelled confirmation cannot enable a reopened one', async () => {
  const old = Promise.withResolvers<number>();
  const current = Promise.withResolvers<number>();
  const count = mock(() => current.promise).mockImplementationOnce(
    () => old.promise
  );
  const modal = openDialog('every device', count);
  await waitFor(() => expect(count).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  flush();
  modal.reopen();
  await waitFor(() => expect(count).toHaveBeenCalledTimes(2));
  old.resolve(0);
  await old.promise;
  flush();
  expect(screen.queryByTestId(Handles.authSignOutConfirm)).toBeNull();
  expect(
    screen.queryByTestId(Handles.accountSignOutEverywhereConfirm)
  ).toBeNull();
  expect(screen.getByText('Checking for unsent changes…')).toBeTruthy();
  current.resolve(2);
  await screen.findByRole('alert');
  expect(modal.submit()).toBeEnabled();
  expect(modal.signOut).not.toHaveBeenCalled();
});

test('changes queued after the first check require a fresh decision', async () => {
  const count = mock(async () => 1).mockResolvedValueOnce(0);
  const modal = openDialog('this device', count);
  await waitFor(() => expect(modal.submit()).toBeEnabled());
  fireEvent.click(modal.submit());
  await waitFor(() => expect(modal.submit()).toHaveTextContent(/discard/i));
  expect(screen.queryByText("Couldn't sign out")).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(
    /removes pending changes from this device/i
  );
  expect(screen.getByRole('alert')).not.toHaveTextContent(/will be lost/i);
  expect(modal.signOut).not.toHaveBeenCalled();
  fireEvent.click(modal.submit());
  await waitFor(() => expect(modal.signOut).toHaveBeenCalledOnce());
});

test('a failed final check returns to review and a retry never implies consent', async () => {
  const count = mock(async () => 1)
    .mockResolvedValueOnce(0)
    .mockRejectedValueOnce(new Error('check failed'));
  const modal = openDialog('every device', count);
  await waitFor(() => expect(modal.submit()).toBeEnabled());
  fireEvent.click(modal.submit());
  await screen.findByText(/couldn't check for unsent changes/i);
  expect(
    screen.queryByTestId(Handles.accountSignOutEverywhereConfirm)
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  await waitFor(() =>
    expect(modal.submit()).toHaveTextContent(/discard and sign out everywhere/i)
  );
  expect(modal.signOut).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(modal.close).toHaveBeenCalledOnce();
  expect(modal.signOut).not.toHaveBeenCalled();
});

test('a failed check keeps Cancel and a safe retry available without signing out', async () => {
  const count = mock(async () => 1).mockRejectedValueOnce(
    new Error('read failed')
  );
  const modal = openDialog('this device', count);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't check for unsent changes"
  );
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  expect(screen.queryByTestId(Handles.authSignOutConfirm)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  await waitFor(() =>
    expect(modal.submit()).toHaveTextContent('Discard and sign out')
  );
  expect(count).toHaveBeenCalledTimes(2);
  expect(modal.signOut).not.toHaveBeenCalled();
});
