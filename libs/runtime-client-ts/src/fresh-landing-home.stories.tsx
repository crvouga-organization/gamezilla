import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FreshLandingHome } from './fresh-landing-home';

const meta = {
  id: 'screens-app-fresh-landing',
  title: 'Screens/App/Fresh landing',
  component: FreshLandingHome,
  parameters: { appViewport: true },
} satisfies Meta<typeof FreshLandingHome>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The home page as it is served, before any code has run. */
export const Served: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText('No spaces yet');
    await expect(shown).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Play Chess against the computer' })
    ).toBeVisible();
    await expect(canvas.getByText('Ads never interrupt a game.')).toBeVisible();
  },
};
