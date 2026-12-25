import { SESSION_TOKEN_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { createRouter, memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AuthClientProvider } from './auth-client-provider';
import { SignInModal } from './sign-in-modal';

const SIGNED_OUT = { session: null, isHydrated: true, error: null };

function signedOutPort(): AuthClientPort {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected authentication operation in sign-in story');
  };
  return {
    provider: 'storybook',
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

function SignInFromSignedOut(): JSX.Element {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const [visible, setVisible] = createSignal(true);
  const Router = createRouter({ routes: [], history: memoryHistory() });
  return (
    <Router>
      {() => (
        <SecureStorageStoreProvider value={store}>
          <AuthClientProvider port={signedOutPort()}>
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
