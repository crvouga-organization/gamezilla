import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { Handles } from '@product/test-ids-shared/handles';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AccountScreenView } from './account-screen-view';
import type { SignInMethodsView } from './sign-in-methods-section';
import type { LinkedIdentity } from './use-linked-identities';

const GOOGLE: LinkedIdentity = {
  provider: 'google',
  email: 'avery@example.com',
  emailVerified: true,
  isPrivateEmail: false,
  emailForwarding: true,
};

const APPLE_HIDDEN: LinkedIdentity = {
  provider: 'apple',
  email: 'x7k2p9q4mz@privaterelay.appleid.com',
  emailVerified: true,
  isPrivateEmail: true,
  emailForwarding: true,
};

const ONE_METHOD: SignInMethodsView = {
  status: 'ready',
  syncFailed: false,
  identities: [GOOGLE],
  providers: ['google', 'apple'],
  passkeysOffered: true,
};

function methods(patch: Partial<SignInMethodsView>): SignInMethodsView {
  return { ...ONE_METHOD, ...patch };
}

const meta = {
  id: 'screens-account',
  title: 'Screens/Account/Account',
  component: AccountScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['identity', 'methods'] },
  },
  args: {
    signedIn: true,
    canExportData: true,
    canDeleteAccount: true,
    methods: ONE_METHOD,
    removingMethod: null,
    signingOutEverywhere: false,
    onOpenDevices: fn(),
    onOpenPrivacy: fn(),
    onOpenDeletion: fn(),
    onSignIn: fn(),
    onSignOut: fn(),
    onConnectMethod: fn(async () => undefined),
    onRefreshMethods: fn(async () => undefined),
    onRemoveMethod: fn(),
    onConnectPasskey: fn(async () => undefined),
    onRenewRecoveryCode: fn(async () => undefined),
    onCancelRemoveMethod: fn(),
    onConfirmRemoveMethod: fn(async () => undefined),
    onSignOutEverywhere: fn(),
    onCancelSignOutEverywhere: fn(),
    onConfirmSignOutEverywhere: fn(async () => undefined),
  },
} satisfies Meta<typeof AccountScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

function refreshWith(
  identities: readonly LinkedIdentity[]
): NonNullable<Story['render']> {
  const checked = methods({ identities });
  return (args) => {
    const [refreshed, setRefreshed] = createSignal(false);
    return (
      <AccountScreenView
        signedIn={args.signedIn}
        identity={args.identity}
        canExportData={args.canExportData}
        canDeleteAccount={args.canDeleteAccount}
        removingMethod={args.removingMethod}
        signingOutEverywhere={args.signingOutEverywhere}
        onOpenDevices={args.onOpenDevices}
        onOpenPrivacy={args.onOpenPrivacy}
        onOpenDeletion={args.onOpenDeletion}
        onSignIn={args.onSignIn}
        onSignOut={args.onSignOut}
        onConnectMethod={args.onConnectMethod}
        onConnectPasskey={args.onConnectPasskey}
        onRenewRecoveryCode={args.onRenewRecoveryCode}
        onRemoveMethod={args.onRemoveMethod}
        onCancelRemoveMethod={args.onCancelRemoveMethod}
        onConfirmRemoveMethod={args.onConfirmRemoveMethod}
        onSignOutEverywhere={args.onSignOutEverywhere}
        onCancelSignOutEverywhere={args.onCancelSignOutEverywhere}
        onConfirmSignOutEverywhere={args.onConfirmSignOutEverywhere}
        methods={refreshed() ? checked : args.methods}
        onRefreshMethods={() =>
          args.onRefreshMethods().then(() => {
            setRefreshed(true);
          })
        }
      />
    );
  };
}

/** Signed in with one method: it cannot be removed; Apple can be connected. */
export const SignedIn: Story = {};

/** A guest: what signing in keeps, Sign in, and the devices entry that asks them to sign in. */
export const Anonymous: Story = {
  args: { signedIn: false, canExportData: false, canDeleteAccount: false },
};

/** The linked methods are still being read from this device's copy. */
export const MethodsLoading: Story = {
  args: { methods: methods({ status: 'loading', identities: [] }) },
};

/** The first sync failed: methods may be missing, and the notice says so. */
export const MethodsSyncFailed: Story = {
  render: (args, context) => refreshWith([GOOGLE])(args, context),
  args: { methods: methods({ syncFailed: true }) },
};

/** The first sync failed before any method reached this device: the card says so instead of standing empty. */
export const MethodsNotSyncedYet: Story = {
  render: (args, context) => refreshWith([GOOGLE])(args, context),
  args: {
    methods: methods({ syncFailed: true, identities: [], providers: [] }),
  },
};

/** Two methods: either can be removed; Apple shares a hidden relay address. */
export const BothProvidersLinked: Story = {
  args: { methods: methods({ identities: [GOOGLE, APPLE_HIDDEN] }) },
};

/** Apple's hidden address with forwarding turned off says so instead. */
export const HiddenEmailForwardingOff: Story = {
  args: {
    methods: methods({
      identities: [GOOGLE, { ...APPLE_HIDDEN, emailForwarding: false }],
    }),
  },
};

/** Apple is not enabled on the server and not linked: it is not offered. */
export const AppleNotOffered: Story = {
  args: { methods: methods({ providers: ['google'] }) },
};

/** An account signs in by emailed link. */
export const EmailMethod: Story = {
  args: {
    methods: methods({
      identities: [
        {
          provider: 'email',
          email: 'email-link-account@example.test',
          emailVerified: true,
          isPrivateEmail: false,
          emailForwarding: true,
        },
        GOOGLE,
      ],
    }),
  },
};

/** Removing a method is confirm-first. */
export const ConfirmRemoveMethod: Story = {
  args: {
    methods: methods({ identities: [GOOGLE, APPLE_HIDDEN] }),
    removingMethod: 'apple',
  },
};

/** Signing out of every device is confirm-first. */
export const ConfirmSignOutEverywhere: Story = {
  args: { signingOutEverywhere: true },
};

/** A complete address wraps inside the text column beside the sign-in status. */
export const LongEmail: Story = {
  args: {
    methods: methods({
      identities: [
        {
          ...GOOGLE,
          email:
            'a.really.long.email.address.that.keeps.going@subdomain.example.com',
        },
      ],
    }),
  },
};

/** A provider conflict calls for checking the account before another connection. */
export const ConnectFailed: Story = {
  render: (args, context) => refreshWith([GOOGLE, APPLE_HIDDEN])(args, context),
  args: {
    onConnectMethod: fn(async () => {
      throw new AuthFlowError('provider_already_linked');
    }),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.accountLinkProvider('apple'))
    );
    await expect(args.onConnectMethod).toHaveBeenCalledWith('apple');
    const conflict = await canvas.findByRole('alert');
    const apple = canvas.getByTestId(Handles.accountSignInMethod('apple'));
    await expect(apple).toContainElement(conflict);
    await expect(conflict).toHaveTextContent(
      'Apple is already connected to this account.'
    );
    await expect(
      within(canvasElement.ownerDocument.body).getAllByText(
        /Apple is already connected/
      )
    ).toHaveLength(1);
    await expect(
      canvas.getByRole('button', { name: 'Refresh sign-in methods' })
    ).toBeVisible();
    await expect(
      canvas.queryByTestId(Handles.accountLinkProvider('apple'))
    ).toBeNull();
  },
};

/** The provider did not answer: the same connection can be tried again. */
export const ConnectUnreachable: Story = {
  args: {
    onConnectMethod: fn(async () => {
      throw new HttpNetworkError('offline');
    }),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId(
        Handles.accountLinkProvider('apple')
      )
    );
    await expect(args.onConnectMethod).toHaveBeenCalledWith('apple');
    const refusal = await within(canvasElement.ownerDocument.body).findByRole(
      'alert'
    );
    await expect(refusal).toHaveTextContent("Couldn't reach Apple");
    await expect(
      within(refusal).getByRole('button', { name: 'Try again' })
    ).toBeVisible();
  },
};

/** Removing a method failed: the dialog says what is still true and offers to try again. */
export const RemoveMethodFailed: Story = {
  args: {
    ...ConfirmRemoveMethod.args,
    onConfirmRemoveMethod: fn(async () => {
      throw new Error('fetch failed: 503');
    }),
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.accountUnlinkConfirm)
    );
    await expect(await body.findByRole('alert')).toHaveTextContent(
      'Apple still signs in to this account. Check your connection and try again.'
    );
  },
};

/** Signing out everywhere failed: the dialog says what is still true and offers a retry. */
export const SignOutEverywhereFailed: Story = {
  args: {
    signingOutEverywhere: true,
    onConfirmSignOutEverywhere: fn(async () => {
      throw new Error('fetch failed: 503');
    }),
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.accountSignOutEverywhereConfirm)
    );
    await expect(await body.findByRole('alert')).toHaveTextContent(
      'Other devices may still be signed in. Check your connection and try again.'
    );
  },
};

/** Nothing about sign-in has reached this device yet: the card says it is being read. */
export const MethodsLoadingUnknown: Story = {
  args: {
    methods: methods({ status: 'loading', identities: [], providers: [] }),
  },
  play: async ({ canvasElement }) => {
    const panel = within(
      within(canvasElement).getByTestId(Handles.accountSignInMethods)
    );
    await expect(panel.getByRole('status')).toHaveTextContent(
      'Checking sign-in methods…'
    );
    await expect(panel.getAllByText(/checking|loading/i)).toHaveLength(1);
    await expect(panel.queryByRole('button')).toBeNull();
  },
};
