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
  render: () => friendsApp({ path: '/search' })(),
} satisfies Meta<typeof FriendRequestsEntry>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Searching for someone who already asked says so under their name. */
export const SearchFindsWhoAskedYou: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('searchbox', undefined, {
      timeout: 15_000,
    });
    await userEvent.type(target, 'sam');
    await waitFor(
      async () => {
        const [asked] = canvas.getAllByText('Asked you');
        await expect(asked).toBeVisible();
      },
      { timeout: 15_000 }
    );
    await waitFor(() => {
      const [tag] = canvas.getAllByText('Asked you');
      const list = tag?.closest('[role="list"]');
      return expect(list?.scrollHeight).toBe(list?.clientHeight ?? 0);
    });
  },
};

/** No requests either way: the entry stays in place and says None. */
export const NoRequests: Story = {
  render: () =>
    friendsApp({
      path: '/search',
      synced: [seedPeople, seedFriends(JORDAN)],
    })(),
};
