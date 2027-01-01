import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import { SESSION_TOKEN_KEY } from '@product/auth-shared/auth-storage-keys';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AuthClientProvider } from './auth-client-provider';
import { SignInModal } from './sign-in-modal';

const SIGNED_OUT = { session: null, isHydrated: true, error: null };

function signedOutPort(passkeys?: AuthClientPort['passkeys']): AuthClientPort {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected authentication operation in sign-in story');
  };
  return {
    provider: 'storybook',
    passkeys,
    session: {
      getSnapshot: () => SIGNED_OUT,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
    requestEmailLink: unused,
    signInWithEmailLink: unused,
    signIn: unused,
    signOut: unused,
    signOutEverywhere: unused,
    listIdentities: unused,
    prepareLink: unused,
    linkProvider: unused,
    unlinkProvider: unused,
    createSeparateAccount: unused,
    getFreshToken: unused,
  };
}

function SignInFromSignedOut(props: {
  readonly passkeys?: AuthClientPort['passkeys'];
}): JSX.Element {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const [visible, setVisible] = createSignal(true);
  const Router = createRouter({ routes: [], history: memoryHistory() });
  return (
    <Router>
      {() => (
        <SecureStorageStoreProvider value={store}>
          <AuthClientProvider port={signedOutPort(props.passkeys)}>
            <SignInModal
              visible={visible()}
              onClose={() => setVisible(false)}
              resumePending={false}
              providers={['google', 'apple']}
              signInUnavailableReason={null}
              onSignIn={() => store.write(SESSION_TOKEN_KEY, 'story-session')}
              onCreateSeparate={() => Promise.resolve()}
            />
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      )}
    </Router>
  );
}

const meta = {
  id: 'screens-account-signed-in',
  title: 'Screens/Account/Signed in',
  component: SignInModal,
  parameters: { appRouter: true },
  render: () => <SignInFromSignedOut />,
} satisfies Meta<typeof SignInModal>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** The provider signed the person in: the dialog closes and a toast says so. */
export const SignedIn: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.authMethodGoogle));
    const outcome = await body.findByTestId(Handles.authSignInOutcome);
    await waitFor(() => expect(outcome).toBeVisible());
    await expect(outcome).toHaveTextContent('Signed in');
    await waitFor(() =>
      expect(body.queryByTestId(Handles.authMethodGoogle)).toBeNull()
    );
  },
};

/** A rejected code leaves one dialog, an empty retry and a way back. */
export const RecoveryRetry: Story = {
  render: () => (
    <SignInFromSignedOut
      passkeys={{
        unsavedRecoveryCode: {
          getSnapshot: () => null,
          subscribe: () => () => undefined,
          publish: () => undefined,
        },
        attempt: async (attempt) => {
          throw new PasskeyRefusedError(
            attempt.purpose === 'recover' ? 'wrong_code' : 'unknown_passkey'
          );
        },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.authPasskeySignIn));
    await userEvent.click(await body.findByTestId(Handles.authRecoveryCodeUse));
    const field = await body.findByRole('textbox', { name: 'Recovery code' });
    await expect(body.getAllByRole('dialog')).toHaveLength(1);
    await expect(field).toHaveFocus();
    await userEvent.type(field, 'rejected');
    await userEvent.click(body.getByTestId(Handles.authRecoveryCodeSubmit));
    const retry = await body.findByRole('button', { name: 'Try again' });
    await expect(retry).toHaveFocus();
    await userEvent.click(retry);
    await expect(body.getAllByRole('dialog')).toHaveLength(1);
    await expect(await body.findByRole('textbox')).toHaveValue('');
    await userEvent.keyboard('{Escape}');
    await expect(
      await body.findByRole('button', { name: 'Try again' })
    ).toHaveFocus();
  },
};
