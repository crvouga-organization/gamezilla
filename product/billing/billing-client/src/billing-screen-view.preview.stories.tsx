import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BillingScreenView } from './billing-screen-view';
import billing from './billing-screen-view.stories';

const meta = {
  id: 'screens-billing-preview',
  title: 'Screens/Account/Billing/Dinosaur preview',
  component: BillingScreenView,
  parameters: billing.parameters,
  args: billing.args,
} satisfies Meta<typeof BillingScreenView>;
export default meta;

/** Trying a look opens a separate preview and leaves the offer untouched. */
export const TryOn: StoryObj<typeof meta> = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByRole('button', {
      name: 'Preview dinosaur',
    });
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const preview = within(
      await page.findByRole('dialog', { name: 'Dinosaur preview' })
    );
    await expect(preview.getByText(/Preview only/)).toBeVisible();
    await userEvent.click(preview.getByTestId('pet-part-species'));
    await userEvent.click(
      await preview.findByTestId('pet-species-stegosaurus')
    );
    await expect(preview.getByTestId('pet-preview')).toHaveAttribute(
      'data-species',
      'stegosaurus'
    );
    await expect(args.actions.subscribe).not.toHaveBeenCalled();
  },
};
