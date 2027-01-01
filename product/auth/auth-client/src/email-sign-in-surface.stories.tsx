import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { EmailLinkRefusedError } from '@platform/sign-in-client/email-link-refused-error';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { outlastLoadingDelay } from '@platform/ui-semantic-client/testing/examples';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AuthClientProvider } from './auth-client-provider';
import { EmailSignInSurface } from './email-sign-in-surface';

function emailPort(
  requestEmailLink: AuthClientPort['requestEmailLink']
): AuthClientPort {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected authentication operation in email story');
  };
  return {
    provider: 'storybook',
    session: {
      getSnapshot: () => ({ session: null, isHydrated: true, error: null }),
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
    requestEmailLink,
    signInWithEmailLink: fn(async () => undefined),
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
  if (state === 'pending') return () => new Promise<void>(() => undefined);
  if (state === 'failed') {
    return async () => {
      throw new Error('fetch failed: 503');
    };
  }
  let attempts = 0;
  return async () => {
    attempts += 1;
    if (
      state === 'request-limited' ||
      (state === 'resend-failed' && attempts > 1)
    )
      throw new EmailLinkRefusedError('throttled', 'try_later');
    if (state === 'resend-offline' && attempts > 1)
      throw new HttpNetworkError('offline');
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
    const state = context.parameters['emailRequest'];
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

/** A failed request is announced in the form and leaves the address ready to edit. */
export const SendFailed: Story = {
  parameters: { emailRequest: 'failed' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const failure = await within(canvasElement.ownerDocument.body).findByText(
      "Couldn't send the link"
    );
    await waitFor(() => expect(failure).toBeVisible());
    await expect(failure).toHaveAttribute('role', 'alert');
    await expect(
      within(canvasElement.ownerDocument.body).getByRole('textbox', {
        name: 'Email address',
      })
    ).toHaveValue('avery@example.com');
  },
};

/** A previous request hit the limit. An unused link can still be entered. */
export const RequestLimited: Story = {
  parameters: { emailRequest: 'request-limited' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole('alert')).toHaveTextContent(
      /unused link/
    );
    await expect(body.getByTestId(Handles.authEmailRequestLink)).toBeDisabled();
    await expect(
      body.getByRole('button', { name: 'I already have a link' })
    ).toBeEnabled();
  },
};

/** The link opens directly, with a paste path for another browser or device. */
export const CheckEmail: Story = {
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const link = await body.findByRole('textbox', { name: 'Sign-in link' });
    await expect(link).toBeVisible();
    await expect(link).toHaveFocus();
    await expect(link).toHaveAttribute('placeholder', 'Paste link or code');
    await expect(body.getByText(/Open the link/)).toHaveTextContent(
      /works once.*10 minutes after/
    );
    await expect(body.getByTestId(Handles.authEmailSignIn)).toBeDisabled();
  },
};

/** Returning to the form with an existing code needs no delivery request. */
export const ExistingLink: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByRole('button', { name: 'I already have a link' })
    );
    const link = await body.findByRole('textbox', { name: 'Sign-in link' });
    await expect(link).toHaveFocus();
    await expect(body.queryByTestId(Handles.authEmailResendLink)).toBeNull();
    await userEvent.paste('example-code');
    await expect(link).toHaveValue('example-code');
    await expect(body.getByTestId(Handles.authEmailSignIn)).toBeEnabled();
  },
};

/** Enter requests the link and typing can continue without another click. */
export const LinkEntered: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      await body.findByRole('textbox', { name: 'Email address' }),
      'avery@example.com{Enter}'
    );
    const link = await body.findByRole('textbox', { name: 'Sign-in link' });
    await expect(link).toHaveFocus();
    const value = 'https://example.com/sso-callback?email_link=storybook';
    await userEvent.paste(value);
    await expect(link).toHaveValue(value);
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
    const address = await body.findByRole('textbox', { name: 'Email address' });
    await expect(address).toHaveFocus();
    await expect(address).toHaveValue('avery@example.com');
  },
};

/** No email arrived: a new link can be sent to the same address without retyping it. */
export const ResendLink: Story = {
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.authEmailResendLink));
    const sent = await body.findByText('New link requested');
    await waitFor(() => expect(sent).toBeVisible());
  },
};

/** A refusal limits delivery only. The link already entered can still be checked. */
export const ResendFailed: Story = {
  parameters: { emailRequest: 'resend-failed' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const link = await body.findByRole('textbox', { name: 'Sign-in link' });
    await userEvent.type(link, 'example-code');
    const resend = body.getByTestId(Handles.authEmailResendLink);
    await userEvent.click(resend);
    const refusal = await body.findByRole('alert');
    await expect(refusal).toHaveTextContent(/unused link.*later/);
    await expect(resend).toBeDisabled();
    await expect(link).toHaveValue('example-code');
    await expect(body.getByTestId(Handles.authEmailSignIn)).toBeEnabled();
  },
};

/** A connection failure leaves the resend action available when back online. */
export const ResendOffline: Story = {
  parameters: { emailRequest: 'resend-offline' },
  play: async ({ canvasElement }) => {
    await requestLink(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const resend = await body.findByTestId(Handles.authEmailResendLink);
    await userEvent.click(resend);
    await expect(await body.findByRole('alert')).toHaveTextContent(
      /needs a connection/
    );
    await expect(resend).toBeEnabled();
  },
};
