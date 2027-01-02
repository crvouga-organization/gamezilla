import { Handles } from '@product/test-ids-shared/handles';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BillingScreenView } from './billing-screen-view';
import billing, { Active } from './billing-screen-view.stories';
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

async function startRestore(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(
    await canvas.findByRole('button', { name: 'Restore purchases' })
  );
  return canvas;
}

function checkRestore(
  tone: 'info' | 'error',
  message: string
): NonNullable<Story['play']> {
  return async ({ canvasElement }) => {
    const canvas = await startRestore(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const toast = await page.findByTestId('toast');
    await expect(toast).toHaveAttribute('data-tone', tone);
    await expect(toast).toHaveTextContent(message);
    await expect(
      canvas.getByTestId(Handles.subscriptionEntitlement)
    ).toHaveAttribute('data-entitlement', 'none');
    if (tone === 'error')
      await expect(page.getByTestId('toast-retry')).toBeEnabled();
  };
}

export const NoPurchasesFound: Story = {
  args: withRestore(async () => 'empty'),
  play: checkRestore('info', 'No purchases found'),
};

export const RestoreFailed: Story = {
  args: withRestore(async () => {
    throw new StoreRestoreError(false);
  }),
  play: checkRestore('error', "Couldn't restore purchases"),
};

export const Restoring: Story = {
  args: withRestore((wait) =>
    wait(Promise.withResolvers<'restored'>().promise)
  ),
  play: async ({ canvasElement }) => {
    const canvas = await startRestore(canvasElement);
    await expect(canvas.getByTestId(Handles.billingStatus)).toHaveTextContent(
      'Restoring'
    );
    await expect(canvas.queryByTestId(Handles.billingSubscribe)).toBeNull();
    await expect(canvas.queryByTestId(Handles.billingPricing)).toBeNull();
  },
};

function applyReceipts(partial: boolean): NonNullable<Story['render']> {
  return (args) => {
    const [verified, setVerified] = createSignal(false);
    let first = true;
    const restore: BillingActions['restore'] = async () => {
      if (first && partial) {
        first = false;
        throw new StoreRestoreError(true);
      }
      return 'restored';
    };
    return (
      <BillingScreenView
        view={verified() ? Active.args.view : args.view}
        benefits={args.benefits}
        offer={args.offer}
        locale={args.locale}
        formatDate={args.formatDate}
        actions={{
          ...args.actions,
          restore,
          checkAgain: async () => {
            setVerified(true);
            return true;
          },
        }}
      />
    );
  };
}

function verifyAccess(partial: boolean): NonNullable<Story['play']> {
  return async ({ args, canvasElement }) => {
    const canvas = await startRestore(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const verify = await canvas.findByTestId(Handles.billingCheckAgain);
    await expect(canvas.getByTestId(Handles.billingStatus)).toHaveTextContent(
      'Checking your subscription'
    );
    await expect(
      canvas.getByTestId(Handles.subscriptionEntitlement)
    ).toHaveAttribute('data-entitlement', 'none');
    await expect(page.queryByText('Purchases restored')).toBeNull();
    if (partial) {
      await expect(
        canvas.getByTestId('billing-restore-error')
      ).toHaveTextContent('Some purchases were restored');
      await expect(page.queryByTestId('toast-retry')).toBeNull();
    }
    await expect(canvas.queryByTestId(Handles.billingSubscribe)).toBeNull();
    await expect(canvas.queryByTestId(Handles.billingPricing)).toBeNull();
    await userEvent.click(verify);
    await expect(
      await canvas.findByTestId(Handles.billingManage)
    ).toBeEnabled();
    await expect(
      canvas.getByTestId(Handles.subscriptionEntitlement)
    ).toHaveAttribute('data-entitlement', 'active');
    await expect(canvas.queryByTestId(Handles.billingSubscribe)).toBeNull();
    await expect(args.actions.subscribe).not.toHaveBeenCalled();
    const toast = await page.findByTestId('toast');
    await expect(toast).toHaveAttribute(
      'data-tone',
      partial ? 'error' : 'success'
    );
    await expect(toast).toHaveTextContent(
      partial
        ? 'Some purchases were restored. Try again for the rest.'
        : 'Purchases restored'
    );
    if (partial) await expect(page.getByTestId('toast-retry')).toBeEnabled();
  };
}

export const PurchasesRestored: Story = {
  render: (args, context) => applyReceipts(false)(args, context),
  play: verifyAccess(false),
};

export const SomePurchasesRestored: Story = {
  render: (args, context) => applyReceipts(true)(args, context),
  play: verifyAccess(true),
};
