import { expect, fn, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { tallyOnlineNow } from './live-labels';
import { ONLINE_NOW } from './online-now.example';
import { UserObservatoryScreenView } from './user-observatory-screen-view';

const meta = {
  id: 'screens-admin-user-observatory',
  title: 'Screens/Admin/User observatory',
  component: UserObservatoryScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['denial'] },
  },
  args: {
    online: { state: 'ready', tally: tallyOnlineNow(ONLINE_NOW) },
    onOpenOnlineNow: fn().mockName('onOpenOnlineNow'),
    canOpenSyntheticUsers: true,
    onOpenSyntheticUsers: fn().mockName('onOpenSyntheticUsers'),
  },
} satisfies Meta<typeof UserObservatoryScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An operator's User Observatory: the Online now row says who is online
 * before it is opened, and the Synthetic Population panel follows.
 */
export const Populated: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = await canvas.findByText(/^8 online now: 4 people/);
    await expect(count).toBeVisible();
  },
};

/** The count of who is online now is still on its way: the row says so. */
export const CountingOnline: Story = { args: { online: { state: 'loading' } } };

/** The count could not be read: the row says so and still opens the list. */
export const CountFailed: Story = { args: { online: { state: 'failed' } } };

/** Nobody is online now: the row says so instead of showing zeroes. */
export const NobodyOnline: Story = {
  args: { online: { state: 'ready', tally: tallyOnlineNow([]) } },
};

/** A viewer who may not open the Synthetic Population panel: Online now alone. */
export const ViewOnly: Story = { args: { canOpenSyntheticUsers: false } };

/** A person without permission: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    canOpenSyntheticUsers: false,
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: { testid: 'observatory-denied', reason: 'not_granted' },
    },
  },
};
