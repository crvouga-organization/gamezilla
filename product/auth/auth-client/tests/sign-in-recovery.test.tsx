import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClipboardProvider } from '@platform/device-client/solid';
import { createRecordingClipboard } from '@platform/device-shared/clipboard';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import {
  type PasskeyAttempt,
  type PasskeyClient,
  PasskeyRefusedError,
} from '@platform/sign-in-shared/passkey-client';
import {
  NavigationSession,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import { AccountSignInAction } from '@product/auth-client/account-actions-row';
import {
  AuthClientProvider,
  useAuthClientPort,
} from '@product/auth-client/auth-client-provider';
import { useSignInModal } from '@product/auth-client/auth-modals-context';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import {
  SESSION_TOKEN_KEY,
  SIGN_IN_PENDING_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { signInReturnFixture } from './sign-in-lifecycle-fixture';

afterEach(cleanup);

function Guest() {
  const signIn = useSignInModal();
  return <AccountSignInAction onSignIn={signIn.open} />;
}

function testPasskeys(signIn: () => Promise<void>, saving?: Promise<void>) {
  const attempts: PasskeyAttempt[] = [];
  let code: string | null = null;
  const listeners = new Set<() => void>();
  const passkeys: PasskeyClient = {
    unsavedRecoveryCode: {
      getSnapshot: () => code,
      subscribe: (notify) => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
      publish: (next) => {
        code = next;
        for (const notify of listeners) notify();
      },
    },
    attempt: async (attempt) => {
      attempts.push(attempt);
      if (attempt.purpose !== 'recover')
        throw new PasskeyRefusedError('unknown_passkey');
      if (attempt.code !== 'fresh') throw new PasskeyRefusedError('wrong_code');
      await signIn();
      if (saving !== undefined) {
        passkeys.unsavedRecoveryCode.publish('example-for-test-only');
        await saving;
      }
    },
  };
  return { attempts, passkeys };
}

async function signInFromAccount(
  width: number,
  height: number,
  saving?: Promise<void>
) {
  const world = await signInReturnFixture();
  await world.store.write(SIGN_IN_PENDING_KEY, null);
  const { attempts, passkeys } = testPasskeys(
    () => world.store.write(SESSION_TOKEN_KEY, 'local-test-session'),
    saving
  );
  const mail = Promise.withResolvers<void>();
  const writeText = mock(createRecordingClipboard().writeText);
  function Account() {
    const port = {
      ...useAuthClientPort(),
      passkeys,
      requestEmailLink: () => mail.promise,
      signIn: async () => {
        throw new AuthFlowError('provider_failed');
      },
    };
    return (
      <AuthClientProvider port={port}>
        <SignInCapabilitiesProvider
          value={{ google: true, apple: false, email: true, ready: true }}
        >
          <AuthModalsProvider>
            <Guest />
          </AuthModalsProvider>
        </SignInCapabilitiesProvider>
      </AuthClientProvider>
    );
  }
  renderWithI18n(() => (
    <world.Providers>
      <LoggerProvider value={createNoopLogger()}>
        <ConfigServiceProvider value={{ getApiUrl: () => 'https://api.test' }}>
          <TaskContext scope="application" viewport={{ width, height }}>
            <ClipboardProvider value={{ writeText }}>
              <NavigationSession history="memory">
                <Account />
              </NavigationSession>
            </ClipboardProvider>
          </TaskContext>
        </ConfigServiceProvider>
      </LoggerProvider>
    </world.Providers>
  ));
  const opener = screen.getByTestId(Handles.accountSignIn);
  press(opener);
  return {
    attempts,
    mail,
    writeText,
    opener,
    store: world.store,
    unsaved: passkeys.unsavedRecoveryCode,
  };
}

function press(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
  flush();
}

function escape() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  flush();
}

function onlyDialog(title: string) {
  expect(
    document.querySelectorAll('[role="dialog"][aria-modal="true"]')
  ).toHaveLength(1);
  const dialog = screen.getByRole('dialog', { name: title });
  expect(dialog.contains(document.activeElement)).toBe(true);
}

const sizes = [
  [320, 568],
  [844, 390],
  [1440, 844],
] as const;

test.each(sizes)(
  'recovery replaces sign-in and returns to its launcher at %d×%d',
  async (width, height) => {
    const { attempts, opener } = await signInFromAccount(width, height);
    press(screen.getByTestId(Handles.authPasskeySignIn));
    const failed = await screen.findByRole('dialog', {
      name: 'Sign-in failed',
    });
    for (const leave of [
      escape,
      () => press(screen.getByRole('button', { name: 'Back' })),
    ]) {
      press(await screen.findByTestId(Handles.authRecoveryCodeUse));
      const field = screen.getByRole('textbox', { name: 'Recovery code' });
      onlyDialog('Use a recovery code');
      expect(failed).toContainElement(field);
      expect(field).toHaveFocus();
      expect(field).toHaveValue('');
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      fireEvent.input(field, { target: { value: 'draft' } });
      flush();
      leave();
      onlyDialog('Sign-in failed');
      expect(screen.getByTestId(Handles.authRecoveryCodeUse)).toHaveFocus();
      expect(screen.queryByRole('textbox')).toBeNull();
    }
    expect(attempts).toEqual([{ purpose: 'sign-in' }]);
    escape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  }
);

test.each(sizes)(
  'a refused code can be entered again without a stale value at %d×%d',
  async (width, height) => {
    const { attempts, store, opener } = await signInFromAccount(width, height);
    press(screen.getByTestId(Handles.authPasskeySignIn));
    for (const value of ['old', 'fresh']) {
      press(await screen.findByTestId(Handles.authRecoveryCodeUse));
      const field = screen.getByRole('textbox', { name: 'Recovery code' });
      expect(field).toHaveValue('');
      expect(screen.getByTestId(Handles.authRecoveryCodeSubmit)).toBeDisabled();
      fireEvent.input(field, { target: { value: ' ' + value + ' ' } });
      flush();
      press(screen.getByTestId(Handles.authRecoveryCodeSubmit));
      if (value === 'old') {
        expect(
          await screen.findByText(/That recovery code didn't work/)
        ).toBeVisible();
        expect(store.peekValue(SESSION_TOKEN_KEY)).toBeNull();
        expect(store.peekValue(SIGN_IN_PENDING_KEY)).toBeNull();
        expect(screen.queryByRole('textbox')).toBeNull();
        onlyDialog('Sign-in failed');
        expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
        expect(screen.getByTestId(Handles.authRecoveryCodeUse)).toHaveFocus();
      }
    }
    await waitFor(() =>
      expect(screen.getByTestId(Handles.authSignedInDone)).toBeVisible()
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
    expect(attempts).toEqual([
      { purpose: 'sign-in' },
      { purpose: 'recover', code: 'old' },
      { purpose: 'recover', code: 'fresh' },
    ]);
  }
);

test.each(sizes)(
  'the email step also owns one dialog at %d×%d',
  async (width, height) => {
    const { opener } = await signInFromAccount(width, height);
    press(screen.getByTestId(Handles.authMethodEmail));
    onlyDialog('Continue with email');
    expect(
      screen.getByRole('textbox', { name: 'Email address' })
    ).toHaveFocus();
    expect(screen.queryByTestId(Handles.authPasskeySignIn)).toBeNull();
    escape();
    expect(screen.getByTestId(Handles.authMethodEmail)).toHaveFocus();
    escape();
    expect(opener).toHaveFocus();
  }
);

test.each(sizes)(
  'retrying a saved passkey restores the picker and a provider failure stays separate at %d×%d',
  async (width, height) => {
    const { opener } = await signInFromAccount(width, height);
    press(screen.getByTestId(Handles.authPasskeySignIn));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(retry).toHaveFocus();
    press(retry);
    expect(screen.getByTestId(Handles.authPasskeySignIn)).toHaveFocus();
    press(screen.getByTestId(Handles.authMethodGoogle));
    const failed = await screen.findByTestId(Handles.authSignInFailed);
    expect(failed).toHaveTextContent(/The sign-in provider couldn't finish/);
    expect(failed).toHaveTextContent('Try again');
    expect(screen.queryByTestId(Handles.authRecoveryCodeUse)).toBeNull();
    escape();
    expect(opener).toHaveFocus();
  }
);

test.each(sizes)(
  'the new recovery code has exclusive focus until acknowledged at %d×%d',
  async (width, height) => {
    const saving = Promise.withResolvers<void>();
    const { unsaved, opener, writeText } = await signInFromAccount(
      width,
      height,
      saving.promise
    );
    press(screen.getByTestId(Handles.authPasskeySignIn));
    press(await screen.findByTestId(Handles.authRecoveryCodeUse));
    const field = screen.getByRole('textbox', { name: 'Recovery code' });
    fireEvent.input(field, { target: { value: 'fresh' } });
    flush();
    press(screen.getByTestId(Handles.authRecoveryCodeSubmit));
    const saved = await screen.findByTestId(Handles.authRecoveryCodeSaved);
    onlyDialog('Save your recovery code');
    saving.resolve();
    await saving.promise;
    flush();
    escape();
    onlyDialog('Save your recovery code');
    expect(screen.queryByTestId(Handles.authSignedInDone)).toBeNull();
    const copy = screen.getByRole('button', { name: /Copy to clipboard/ });
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    press(copy);
    expect(await screen.findByText(/Copy failed/)).toBeVisible();
    expect(screen.queryByText('Recovery code copied')).toBeNull();
    expect(copy).toHaveFocus();
    expect(unsaved.getSnapshot()).toBe('example-for-test-only');
    press(copy);
    expect(await screen.findByText('Recovery code copied')).toBeVisible();
    expect(screen.queryByText(/Copy failed/)).toBeNull();
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledWith('example-for-test-only');
    press(saved);
    expect(unsaved.getSnapshot()).toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  }
);

test.each(sizes)(
  'a pending email request can be left, and its reply cannot reopen the form at %d×%d',
  async (width, height) => {
    const { mail, opener } = await signInFromAccount(width, height);
    press(screen.getByTestId(Handles.authMethodEmail));
    const address = screen.getByRole('textbox', { name: 'Email address' });
    fireEvent.input(address, { target: { value: 'guest@example.test' } });
    flush();
    press(screen.getByTestId(Handles.authEmailRequestLink));
    expect(address).toBeDisabled();
    escape();
    onlyDialog('Sign in');
    const email = screen.getByTestId(Handles.authMethodEmail);
    expect(email).toHaveFocus();
    mail.resolve();
    await mail.promise;
    flush();
    onlyDialog('Sign in');
    expect(email).toHaveFocus();
    expect(screen.queryByRole('textbox')).toBeNull();
    escape();
    expect(opener).toHaveFocus();
  }
);
