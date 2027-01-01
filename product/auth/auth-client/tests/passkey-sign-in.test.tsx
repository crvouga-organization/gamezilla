import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInMethodsSection } from '@product/auth-client/sign-in-methods-section';
import { SignInModalView } from '@product/auth-client/sign-in-modal-view';
import { RecoveryCodeSurface } from '@product/auth-passkey-client/recovery-code-dialog';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

afterEach(cleanup);

function mount(view: () => JSX.Element): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 390, height: 844 }}>
        {view()}
      </TaskContext>
    </ClockProvider>
  ));
}

function mountDialog(args: {
  readonly offered: boolean;
  readonly error?: Error;
  readonly recovering?: () => void;
}): string[] {
  const pressed: string[] = [];
  mount(() => (
    <SignInModalView
      visible
      phase={args.error === undefined ? 'idle' : 'error'}
      error={args.error ?? null}
      providers={['google']}
      signInUnavailableReason={null}
      onClose={() => undefined}
      onDismiss={() => undefined}
      onSignIn={(provider) => pressed.push(provider)}
      onRetry={() => pressed.push('retry')}
      onProveLink={() => undefined}
      onSeparate={() => undefined}
      onContinueWithEmail={() => undefined}
      passkeys={
        args.offered
          ? {
              create: () => pressed.push('create'),
              signIn: () => pressed.push('sign-in'),
            }
          : null
      }
      onUseRecoveryCode={args.recovering ?? null}
    />
  ));
  return pressed;
}

test('a passkey opens an account beside Google, with no company in between', () => {
  const pressed = mountDialog({ offered: true });
  fireEvent.click(screen.getByTestId(Handles.authPasskeyCreate));
  fireEvent.click(screen.getByTestId(Handles.authPasskeySignIn));
  fireEvent.click(screen.getByTestId(Handles.authMethodGoogle));
  expect(pressed).toEqual(['create', 'sign-in', 'google']);
  expect(screen.queryByTestId(Handles.authPasskeyElsewhere)).toBeNull();
});

test('a device without passkeys says why and what to do', () => {
  mountDialog({ offered: false });
  expect(screen.queryByTestId(Handles.authPasskeyCreate)).toBeNull();
  expect(screen.getByTestId(Handles.authPasskeyElsewhere)).toHaveTextContent(
    "Passkeys don't work here"
  );
});

test('a passkey that no longer works leads to the recovery code', () => {
  const opened: string[] = [];
  mountDialog({
    offered: true,
    error: new PasskeyRefusedError('unknown_passkey'),
    recovering: () => opened.push('recovery'),
  });
  expect(screen.getByText(/use your recovery code/)).toBeTruthy();
  fireEvent.click(screen.getByTestId(Handles.authRecoveryCodeUse));
  expect(opened).toEqual(['recovery']);
});

test('a failure with another method does not bring up recovery codes', () => {
  mountDialog({ offered: true, error: new Error('cancelled') });
  expect(screen.queryByTestId(Handles.authRecoveryCodeUse)).toBeNull();
});

test('a typed recovery code is sent once and not kept on the screen', async () => {
  const codes: string[] = [];
  mount(() => (
    <RecoveryCodeSurface
      visible
      onClose={() => undefined}
      onRecover={(code) => codes.push(code)}
    />
  ));
  const field = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Recovery code',
  });
  expect(screen.getByTestId(Handles.authRecoveryCodeSubmit)).toBeDisabled();
  fireEvent.input(field, { target: { value: ' abcde-fghjk ' } });
  flush();
  fireEvent.click(screen.getByTestId(Handles.authRecoveryCodeSubmit));
  flush();
  expect(codes).toEqual(['abcde-fghjk']);
  await waitFor(() => expect(field.value).toBe(''));
});

function mountMethods(offered: boolean, linked: boolean): string[] {
  const asked: string[] = [];
  const ask = (what: string) => () => {
    asked.push(what);
    return Promise.resolve();
  };
  mount(() => (
    <SignInMethodsSection
      methods={{
        status: 'ready',
        syncFailed: false,
        identities: (linked
          ? (['google', 'passkey'] as const)
          : (['google'] as const)
        ).map((provider) => ({
          provider,
          email: null,
          emailVerified: false,
          isPrivateEmail: false,
          emailForwarding: true,
        })),
        providers: ['google'],
        passkeysOffered: offered,
      }}
      removing={null}
      onRefresh={() => Promise.resolve()}
      onConnect={ask('google')}
      onRemove={(method) => asked.push(`remove ${method}`)}
      onConnectPasskey={ask('connect')}
      onRenewRecoveryCode={ask('renew')}
      onCancelRemove={() => undefined}
      onConfirmRemove={() => Promise.resolve()}
    />
  ));
  return asked;
}

test('an account without a passkey can add one', () => {
  const asked = mountMethods(true, false);
  expect(screen.queryByTestId(Handles.accountRecoveryCodeRenew)).toBeNull();
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('passkey')));
  expect(asked).toEqual(['connect']);
});

test('an account with a passkey can renew its code or remove it', () => {
  const asked = mountMethods(true, true);
  fireEvent.click(screen.getByTestId(Handles.accountRecoveryCodeRenew));
  fireEvent.click(screen.getByTestId(Handles.accountUnlinkProvider('passkey')));
  expect(asked).toEqual(['renew', 'remove passkey']);
});

test('a device without passkeys still shows and removes the one on the account', () => {
  mountMethods(false, true);
  expect(
    screen.getByTestId(Handles.accountUnlinkProvider('passkey'))
  ).toBeEnabled();
  expect(screen.queryByTestId(Handles.accountRecoveryCodeRenew)).toBeNull();
  cleanup();
  mountMethods(false, false);
  expect(
    screen.queryByTestId(Handles.accountSignInMethod('passkey'))
  ).toBeNull();
});
