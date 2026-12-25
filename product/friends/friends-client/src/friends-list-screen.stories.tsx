import {
  seedFriends,
  seedRequest,
} from '@libs/spaces-client-ts/example-friendships.example';
import {
  AVERY,
  CASEY,
  JORDAN,
  seedPeople,
} from '@libs/spaces-client-ts/example-people.example';
import { expect, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { friendsApp } from './friends-app-story.example';
import { FriendsListScreen } from './friends-list-screen';

const LOADED = { timeout: 15_000 };

const meta = {
  id: 'screens-app-friends',
  title: 'Screens/App/Friends',
  component: FriendsListScreen,
  parameters: { liveAudio: true },
  render: () => friendsApp()(),
} satisfies Meta<typeof FriendsListScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Friends in a live room come first and can be joined from the list. */
export const SomeFriendsPlaying: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () => expect(canvas.getByText('Hosting Friday game night')).toBeVisible(),
      LOADED
    );
  },
};

/** Nobody is waiting on the person, but a request they sent is still out. */
export const OnlySentRequests: Story = {
  render: () =>
    friendsApp({
      synced: [seedPeople, seedFriends(JORDAN), seedRequest(AVERY, CASEY)],
    })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () => expect(canvas.getByText('@jordan_plays')).toBeVisible(),
      LOADED
    );
  },
};
