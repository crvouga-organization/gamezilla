import {
  LoggerProvider,
  type LoggerProviderProps,
} from '@platform/logger-client/solid';
import {
  expectWaitShown,
  outlastLoadingDelay,
} from '@platform/ui-semantic-client/testing/examples';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { SignOutConfirmationModal } from './sign-out-confirmation-modal';
import { SignOutIntentContext } from './sign-out-intent';

type Logger = LoggerProviderProps['value'];

const SILENT_LOGGER: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => SILENT_LOGGER,
};

const withLogger = createJSXDecorator((Story) => (
  <LoggerProvider value={SILENT_LOGGER}>
    <Story />
  </LoggerProvider>
));

const meta = {
  id: 'screens-account-sign-out',
  title: 'Screens/Account/Sign out',
  component: SignOutConfirmationModal,
  tags: ['autodocs'],
  decorators: [withLogger],
  parameters: { appRouter: true },
  args: {
    visible: true,
    onClose: fn(),
    signOut: fn(async () => undefined),
  },
} satisfies Meta<typeof SignOutConfirmationModal>;
export default meta;
type Story = StoryObj<typeof meta>;

async function confirmSignOut(canvasElement: HTMLElement): Promise<void> {
  const body = within(canvasElement.ownerDocument.body);
  await userEvent.click(await body.findByTestId(Handles.authSignOutConfirm));
}

/** Sign out (this device only) is confirm-first and says its scope. */
export const Confirm: Story = {};

/** Changes made here are not shared yet: the question says they are dropped. */
export const UnsharedChanges: Story = {
  decorators: [
    createJSXDecorator((Story) => (
      <SignOutIntentContext
        value={{
          expect: () => undefined,
          cancel: () => undefined,
          countUnshared: async () => 2,
          forgetUnshared: async () => undefined,
          becomeGuest: async () => undefined,
          introduceGuest: () => undefined,
        }}
      >
        <Story />
      </SignOutIntentContext>
    )),
  ],
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole('alert')).toHaveTextContent(
      /removes pending changes from this device.*already sent may still reach your account/i
    );
    await expect(
      body.getByRole('button', { name: 'Review sync' })
    ).toBeVisible();
    await expect(
      body.getByTestId(Handles.authSignOutConfirm)
    ).toHaveTextContent('Discard and sign out');
  },
};

/** Confirmed: the dialog waits while this device signs out. */
export const SigningOut: Story = {
  args: { signOut: fn(() => Promise.withResolvers<void>().promise) },
  play: async ({ args, canvasElement }) => {
    await confirmSignOut(canvasElement);
    outlastLoadingDelay(canvasElement);
    await expect(args.signOut).toHaveBeenCalledOnce();
    const caption = await within(canvasElement.ownerDocument.body).findByText(
      'Signing out…'
    );
    await expectWaitShown(caption);
  },
};

/** Signed out: the outcome says only this device was signed out. */
export const SignedOut: Story = {
  play: async ({ args, canvasElement }) => {
    await confirmSignOut(canvasElement);
    await expect(args.signOut).toHaveBeenCalledOnce();
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId(
        Handles.authSignedOut
      )
    ).toBeVisible();
  },
};

/** Signing out failed: the dialog says so and offers to try again. */
export const Failed: Story = {
  args: {
    signOut: fn(async () => {
      throw new Error('fetch failed: 503');
    }),
  },
  play: async ({ canvasElement }) => {
    await confirmSignOut(canvasElement);
    await expect(
      await within(canvasElement.ownerDocument.body).findByRole('alert')
    ).toHaveTextContent('Check your connection and try again.');
  },
};
