import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { AuthLinkRequiredError } from '@platform/sign-in-client/auth-link-required-error';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import { NO_SIGN_IN_METHODS_REASON } from '@product/auth-shared/auth-errors';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SignInCapabilitiesProvider } from './sign-in-capabilities-context';
import {
  SignInModalView,
  type SignInModalViewProps,
} from './sign-in-modal-view';

const LINK_REQUIRED = new AuthLinkRequiredError({
  token: 'link-7f3a9c2e',
  email: 'avery@example.com',
  providers: ['google'],
  provider: 'apple',
});

function websiteClipboard(blocked: boolean) {
  const copy = fn(async () => undefined);
  if (blocked) copy.mockRejectedValueOnce(new Error('Clipboard unavailable'));
  return copy;
}

function withMethods(email: boolean, blocked = false) {
  return (args: SignInModalViewProps) => (
    <SignInCapabilitiesProvider
      value={{
        google: args.providers.includes('google'),
        apple: args.providers.includes('apple'),
        email,
        ready: !args.methodsLoading,
        copyAccountLink: websiteClipboard(blocked),
      }}
    >
      <SignInModalView
        visible={args.visible}
        phase={args.phase}
        error={args.error}
        methodsLoading={args.methodsLoading}
        providers={args.providers}
        signInUnavailableReason={args.signInUnavailableReason}
        onClose={args.onClose}
        onDismiss={args.onDismiss}
        onSignIn={args.onSignIn}
        onRetry={args.onRetry}
        onProveLink={args.onProveLink}
        onSeparate={args.onSeparate}
        onContinueWithEmail={args.onContinueWithEmail}
        passkeys={args.passkeys}
        onUseRecoveryCode={args.onUseRecoveryCode}
      />
    </SignInCapabilitiesProvider>
  );
}

const meta = {
  id: 'screens-account-sign-in',
  title: 'Screens/Account/Sign in',
  component: SignInModalView,
  render: (args) => withMethods(false)(args),
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['error', 'providers'] },
  },
  args: {
    visible: true,
    phase: 'idle',
    error: null,
    methodsLoading: false,
    providers: ['google', 'apple'],
    signInUnavailableReason: null,
    onClose: fn(),
    onDismiss: fn(),
    onSignIn: fn(),
    onRetry: fn(),
    onProveLink: fn(),
    onSeparate: fn(),
    onContinueWithEmail: fn(),
    passkeys: { create: fn(), signIn: fn() },
    onUseRecoveryCode: null,
  },
} satisfies Meta<typeof SignInModalView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A returning player chooses their saved passkey without creating an account. */
export const ChooseMethod: Story = {
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const signIn = await body.findByTestId(Handles.authPasskeySignIn);
    await expect(signIn).toHaveAttribute('data-variant', 'solid');
    await userEvent.click(signIn);
    await expect(args.passkeys?.signIn).toHaveBeenCalledTimes(1);
    await expect(args.passkeys?.create).not.toHaveBeenCalled();
  },
};

/** Only Google is enabled on the server, so it is the one choice. */
export const GoogleOnly: Story = {
  args: { providers: ['google'], passkeys: null },
};

/** Only Apple is enabled on the server. */
export const AppleOnly: Story = {
  args: { providers: ['apple'], passkeys: null },
};

/** This device also supports signing in with an emailed link, offered above the providers so nothing moves when they load. */
export const WithEmail: Story = {
  render: (args) => withMethods(true)(args),
};

/** A device that cannot use passkeys says so and what to do instead. */
export const NoPasskeysHere: Story = {
  args: { passkeys: null },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const help = await body.findByTestId(Handles.authPasskeyElsewhere);
    await expect(help).toHaveTextContent('connect Google or Apple');
    await expect(help).toHaveTextContent('Return here');
    await expect(
      body.getByRole('button', { name: 'Copy website link' })
    ).toBeEnabled();
    await expect(body.queryByTestId(Handles.authPasskeySignIn)).toBeNull();
  },
};

/** The copy result stays inside the dialog so the next tab stop remains usable. */
export const ClipboardRetry: Story = {
  args: { passkeys: null },
  render: (args) => withMethods(false, true)(args),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(await body.findByRole('dialog'));
    const copy = await dialog.findByRole('button', {
      name: 'Copy website link',
    });
    await userEvent.click(copy);
    const retry = await dialog.findByRole('button', {
      name: 'Copy failed. Retry',
    });
    await expect(retry).toBeVisible();
    await userEvent.click(retry);
    await expect(await dialog.findByText('Link copied')).toBeVisible();
    await expect(dialog.queryByText('Copy failed. Retry')).toBeNull();
    await userEvent.tab();
    const exit = dialog.getByRole('button', { name: 'Not now' });
    await expect(exit).toHaveFocus();
    await userEvent.click(exit);
    await expect(args.onClose).toHaveBeenCalledTimes(1);
  },
};

/** Email remains available when no external provider is enabled. */
export const EmailOnly: Story = {
  ...WithEmail,
  args: { providers: [], passkeys: null },
};

/** The synced sign-in method flags have not arrived yet. */
export const MethodsLoading: Story = {
  args: { methodsLoading: true, providers: [] },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const create = await body.findByTestId(Handles.authPasskeyCreate);
    await expect(create).toHaveAttribute('data-variant', 'outline');
    await userEvent.click(create);
    await expect(args.passkeys?.create).toHaveBeenCalledTimes(1);
    await expect(args.passkeys?.signIn).not.toHaveBeenCalled();
  },
};

/** No provider, email or passkey is available. The guest can leave. */
export const NoMethods: Story = {
  args: {
    providers: [],
    passkeys: null,
    signInUnavailableReason: NO_SIGN_IN_METHODS_REASON,
  },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByText(/No sign-in methods are available here/)
    ).toBeVisible();
    for (const testId of [
      Handles.authPasskeyCreate,
      Handles.authPasskeySignIn,
      Handles.authMethodGoogle,
      Handles.authMethodApple,
      Handles.authMethodEmail,
    ]) {
      await expect(body.queryByTestId(testId)).toBeNull();
    }
    await userEvent.click(body.getByText('Close'));
    await expect(args.onClose).toHaveBeenCalledTimes(1);
  },
};

/** A method was chosen: the dialog waits while the provider signs in. */
export const SigningIn: Story = { args: { phase: 'loading' } };

/** The provider sign-in was cancelled or didn't finish; it can be retried. */
export const Failed: Story = {
  args: { phase: 'error', error: new AuthFlowError('cancelled') },
};

/** A passkey did not open the account: the saved recovery code still can. */
export const PasskeyFailed: Story = {
  args: {
    phase: 'error',
    error: new PasskeyRefusedError('unknown_passkey'),
    onUseRecoveryCode: fn(),
  },
};

/** A sign-in started before a redirect never came back in time. */
export const TimedOut: Story = {
  args: {
    phase: 'error',
    error: new AuthFlowError('expired'),
  },
};

/**
 * Signing in with Apple matched an address another account already uses:
 * prove that account to connect Apple to it, or keep a separate account.
 */
export const ConnectAccounts: Story = {
  args: { phase: 'error', error: LINK_REQUIRED },
};

/** Pressing a provider hands it to the sign-in lifecycle. */
export const PressGoogle: Story = {
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.authMethodGoogle));
    await expect(args.onSignIn).toHaveBeenCalledWith('google');
  },
};
