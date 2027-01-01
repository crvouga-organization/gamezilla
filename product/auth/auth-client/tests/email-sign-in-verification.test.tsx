import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  AuthClientProvider,
  useAuthClientPort,
} from '@product/auth-client/auth-client-provider';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import { SignInModal } from '@product/auth-client/sign-in-modal';
import {
  SESSION_TOKEN_KEY,
  SIGN_IN_PENDING_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { Handles } from '@product/test-ids-shared/handles';
import { fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { signInReturnFixture } from './sign-in-lifecycle-fixture';

async function openEmailSignIn(width: number, height: number, refusal: Error) {
  const world = await signInReturnFixture();
  await world.store.write(SIGN_IN_PENDING_KEY, null);
  const [visible, setVisible] = createSignal(true);
  const attempts: string[] = [];
  const errors: Error[] = [];
  const signInWithEmailLink = async (link: string) => {
    attempts.push(link);
    if (link !== 'fresh-code') throw refusal;
    await world.store.write(SESSION_TOKEN_KEY, 'accepted-test-session');
  };
  function SignIn() {
    const port = { ...useAuthClientPort(), signInWithEmailLink };
    return (
      <AuthClientProvider port={port}>
        <SignInCapabilitiesProvider
          value={{ google: false, apple: false, email: true, ready: true }}
        >
          <SignInModal
            visible={visible()}
            onClose={() => setVisible(false)}
            resumePending={false}
            providers={[]}
            signInUnavailableReason={null}
            onSignIn={port.signIn}
            onCreateSeparate={port.createSeparateAccount}
            onError={(error) => errors.push(error)}
          />
        </SignInCapabilitiesProvider>
      </AuthClientProvider>
    );
  }
  renderWithI18n(() => (
    <world.Providers>
      <TaskContext scope="conversation" viewport={{ width, height }}>
        <SignIn />
      </TaskContext>
    </world.Providers>
  ));
  return { attempts, errors, store: world.store };
}

async function press(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
  flush();
}

async function submitExisting(value: string) {
  await press('Continue with email');
  await press('I already have a link');
  const input = await screen.findByRole('textbox', { name: 'Sign-in link' });
  expect(input).toHaveFocus();
  expect(input).toHaveValue('');
  fireEvent.input(input, { target: { value } });
  flush();
  await press('Sign in');
}

test.each([
  [320, 568, new AuthFlowError('expired')],
  [1366, 820, new HttpNetworkError('offline')],
] as const)(
  'failed email verification at %d×%d clears the attempt and permits a fresh link',
  async (width, height, refusal) => {
    const signIn = await openEmailSignIn(width, height, refusal);
    await submitExisting('old-code');
    expect(await screen.findByTestId(Handles.authSignInFailed)).toBeVisible();
    expect(screen.queryByTestId(Handles.authSignedInDone)).toBeNull();
    expect(signIn.errors).toEqual([refusal]);
    expect(signIn.attempts).toEqual(['old-code']);
    expect(signIn.store.peekValue(SESSION_TOKEN_KEY)).toBeNull();
    expect(signIn.store.peekValue(SIGN_IN_PENDING_KEY)).toBeNull();

    await press('Try again');
    await submitExisting('fresh-code');
    await waitFor(() =>
      expect(screen.getByTestId(Handles.authSignedInDone)).toBeVisible()
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(signIn.attempts).toEqual(['old-code', 'fresh-code']);
  }
);
