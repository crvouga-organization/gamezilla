import { Handles } from '@libs/test-ids-shared-ts/handles';
import { EmailLinkRefusedError } from '@pkgs/auth-root-client-ts/email-link-refused-error';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { outlastLoadingDelay } from '@pkgs/ui-semantic-client-ts/testing/examples';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AuthClientProvider } from './auth-client-provider';
import { EmailSignInSurface } from './email-sign-in-surface';

function emailPort(
  requestEmailLink: AuthClientPort['requestEmailLink']
): AuthClientPort {
  const unused = (): Promise<never> =>
    Promise.reject(
      new Error('Unexpected authentication operation in email story')
    );
  return {
    provider: 'storybook',
    session: {
      getSnapshot: () => ({ session: null, isHydrated: true, error: null }),
      subscribe: () => () => undefined,
      refresh: () => Promise.resolve(undefined),
    },
    requestEmailLink,
    signInWithEmailLink: fn(() => Promise.resolve(undefined)),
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

function emailRequestOf(state: unknown): AuthClientPort['requestEmailLink'] {
  if (state === 'pending')
    return () =>
      new Promise<void>((resolve) => {
        resolve(new Promise<void>(() => undefined));
      });
  if (state === 'failed') {
    return () => Promise.reject(new Error('fetch failed: 503'));
  }
  if (state !== 'resend-failed') return () => Promise.resolve(undefined);
  const sent = { count: 0 };
  return () => {
    sent.count += 1;
    if (sent.count > 1)
      return Promise.reject(
        new EmailLinkRefusedError('throttled', 'try_later')
      );
    return Promise.resolve(undefined);
  };
}

const meta = {
  id: 'screens-account-email-sign-in',
  title: 'Screens/Account/Email sign in',
  component: EmailSignInSurface,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    visible: true,
    onClose: fn(),
    start: fn(async (runner: () => Promise<void>) => runner()),
    pendingLink: null,
  },
  render: (args, context) => {
    const state: unknown = context.parameters['emailRequest'];
    const port = emailPort(emailRequestOf(state));
    return (
      <AuthClientProvider port={port}>
        <EmailSignInSurface
          visible={args.visible}
          onClose={args.onClose}
          start={args.start}
          pendingLink={args.pendingLink}
        />
      </AuthClientProvider>
    );
  },
} satisfies Meta<typeof EmailSignInSurface>;
export default meta;
type Story = StoryObj<typeof meta>;

async function requestLink(canvasElement: HTMLElement): Promise<void> {
  const body = within(canvasElement.ownerDocument.body);
  await userEvent.type(
    await body.findByRole('textbox', { name: 'Email address' }),
    'avery@example.com'
  );
  await userEvent.click(await body.findByTestId(Handles.authEmailRequestLink));
}

/** Enter an address before a link can be requested. */
export const Address: Story = {};

/** An incomplete address keeps the request disabled. */
export const InvalidAddress: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      await body.findByRole('textbox', { name: 'Email address' }),
      'avery'
    );
    await expect(body.getByTestId(Handles.authEmailRequestLink)).toBeDisabled();
  },
};

/** The request is waiting for the service. */
export const Sending: Story = {
  parameters: { emailRequest: 'pending' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    outlastLoadingDelay(canvasElement);
    await expect(
      await within(canvasElement.ownerDocument.body).findByRole('button', {
        name: 'Sending…',
      })
    ).toBeVisible();
  },
};

/** The request failed; the address remains available for retry. */
export const SendFailed: Story = {
  parameters: { emailRequest: 'failed' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const failure = await within(canvasElement.ownerDocument.body).findByText(
      "Couldn't send the link"
    );
    await waitFor(() => expect(failure).toBeVisible());
  },
};

/** After requesting a link: where it went, how long it lasts, where to paste it, and what to do if it never arrives. */
export const CheckEmail: Story = {
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    await expect(
      await within(canvasElement.ownerDocument.body).findByRole('textbox', {
        name: 'Sign-in link',
      })
    ).toBeVisible();
  },
};

/** A pasted link enables Sign in. */
export const LinkEntered: Story = {
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      await body.findByRole('textbox', { name: 'Sign-in link' }),
      'https://example.com/auth/verify?token=storybook'
    );
    await expect(body.getByTestId(Handles.authEmailSignIn)).toBeEnabled();
  },
};

/** Changing address returns to the first step. */
export const ChangeAddress: Story = {
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.authEmailChangeAddress)
    );
    await expect(
      await body.findByRole('textbox', { name: 'Email address' })
    ).toHaveValue('avery@example.com');
  },
};

/** No email arrived: a new link can be sent to the same address without retyping it. */
export const ResendLink: Story = {
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.authEmailResendLink));
    const sent = await body.findByText('New link sent');
    await waitFor(() => expect(sent).toBeVisible());
  },
};

/** Sending a new link failed: the step stays put and the message says why. */
export const ResendFailed: Story = {
  parameters: { emailRequest: 'resend-failed' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.authEmailResendLink));
    const refusal = await body.findByText(
      'Too many attempts. Try again later.'
    );
    await waitFor(() => expect(refusal).toBeVisible());
  },
};
