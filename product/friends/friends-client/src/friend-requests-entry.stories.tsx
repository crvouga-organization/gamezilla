import { seedFriends } from '@product/spaces-client/example-friendships.example';
import {
  JORDAN,
  seedPeople,
} from '@product/spaces-client/example-people.example';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FriendRequestsEntry } from './friend-requests-entry';
import { friendsApp } from './friends-app-story.example';

const meta = {
  id: 'screens-app-friend-requests',
  title: 'Screens/App/Friend requests',
  component: FriendRequestsEntry,
  parameters: { liveAudio: true },
  render: () => friendsApp()(),
} satisfies Meta<typeof FriendRequestsEntry>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Searching for someone who already asked says so under their name. */
export const SearchFindsWhoAskedYou: Story = {
  render: () => friendsApp({ path: '/search' })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('searchbox', undefined, {
      timeout: 15_000,
    });
    await expect(canvas.queryByText('Friend requests')).toBeNull();
    await expect(canvas.queryByText('People you may know')).toBeNull();
    await userEvent.type(target, 'sam');
    await waitFor(
      async () => {
        const tag = canvas.getByText('Asked you');
        await expect(tag).toBeVisible();
        await expect(canvas.queryByText('Friend requests')).toBeNull();
        const list = tag.closest('[role="list"]');
        await expect(list?.scrollHeight).toBe(list?.clientHeight ?? 0);
      },
      { timeout: 15_000 }
    );
  },
};

/** A phone keeps the empty entry in place, and a desktop omits the column. */
export const NoRequests: Story = {
  render: () =>
    friendsApp({
      synced: [seedPeople, seedFriends(JORDAN)],
    })(),
};
