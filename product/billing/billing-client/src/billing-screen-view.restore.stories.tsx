import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BillingScreenView } from './billing-screen-view';
import billing from './billing-screen-view.stories';
import { StoreRestoreError } from './manage-subscription';
import type { BillingActions } from './subscription-actions';

const meta = {
  id: 'screens-billing-restore',
  title: 'Screens/Account/Billing/Restore purchases',
  component: BillingScreenView,
  parameters: billing.parameters,
  args: billing.args,
} satisfies Meta<typeof BillingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

function withRestore(restore: NonNullable<BillingActions['restore']>) {
  return { actions: { ...billing.args.actions, restore: fn(restore) } };
}

function checkRestore(
  tone: 'info' | 'success' | 'error',
  message: string
): NonNullable<Story['play']> {
  return async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Restore purchases' })
    );
    const page = within(canvasElement.ownerDocument.body);
    const toast = await page.findByTestId('toast');
    await expect(toast).toHaveAttribute('data-tone', tone);
    await expect(toast).toHaveTextContent(message);
    if (tone === 'error')
      await expect(page.getByTestId('toast-retry')).toBeEnabled();
  };
}

export const NoPurchasesFound: Story = {
  args: withRestore(async () => 'empty'),
  play: checkRestore('info', 'No purchases found'),
};

export const PurchasesRestored: Story = {
  args: withRestore(async () => 'restored'),
  play: checkRestore('success', 'Purchases restored'),
};

export const RestoreFailed: Story = {
  args: withRestore(async () => {
    throw new StoreRestoreError(false);
  }),
  play: checkRestore('error', "Couldn't restore purchases"),
};

export const SomePurchasesRestored: Story = {
  args: withRestore(async () => {
    throw new StoreRestoreError(true);
  }),
  play: checkRestore('error', 'Some purchases were restored'),
};
