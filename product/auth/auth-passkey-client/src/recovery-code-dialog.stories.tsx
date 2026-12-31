import { ClipboardProvider } from '@platform/device-client/solid';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RecoveryCodeDialog } from './recovery-code-dialog';

const meta = {
  id: 'screens-account-recovery-code',
  title: 'Screens/Account/Recovery code',
  component: RecoveryCodeDialog,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  decorators: [
    (Story) => (
      <ClipboardProvider value={{ writeText: async () => undefined }}>
        <Story />
      </ClipboardProvider>
    ),
  ],
  args: { code: '7K2QD-0MZ4A-XR9TB-W3E6H-NC58V', onSaved: fn() },
} satisfies Meta<typeof RecoveryCodeDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A new passkey comes with the one code that gets the person back in without it. */
export const NewCode: Story = {};

/** Nothing but saying so puts the code away. */
export const Saved: Story = {
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.keyboard('{Escape}');
    await expect(args.onSaved).not.toHaveBeenCalled();
    await userEvent.click(
      await body.findByTestId(Handles.authRecoveryCodeSaved)
    );
    await expect(args.onSaved).toHaveBeenCalledTimes(1);
  },
};
