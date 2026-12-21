import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AppHost } from './app-host';
import { AVERY, CASEY, JORDAN, MORGAN, ROBIN, SAM } from './app-people.example';
import {
  GAME_NIGHT,
  ROBINS_SPACE,
  seedFriends,
  seedPeople,
  seedRequest,
  seedSpace,
} from './app-seeds.example';
import { AppStory, type AppStoryProps } from './app-story.example';

const FRIENDS = [
  seedPeople,
  seedFriends(JORDAN, MORGAN, ROBIN),
  seedRequest(SAM, AVERY),
  seedRequest(AVERY, CASEY),
  seedSpace(GAME_NIGHT),
  seedSpace(ROBINS_SPACE),
];

const meta = {
  id: 'screens-app-friends',
  title: 'Screens/App/Friends',
  component: AppHost,
  render: (args) => <AppStory scene={args} />,
  parameters: { liveAudio: true },
  args: {
    path: '/profile/friends',
    withSession: true,
    data: FRIENDS,
    answers: {
      onlineSpaceHosts: { spaceIds: [GAME_NIGHT.id, ROBINS_SPACE.id] },
    },
  },
} satisfies Meta<AppStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Friends in a live room come first and can be joined from the list. */
export const SomeFriendsPlaying: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Hosting Friday game night', undefined, {
        timeout: 15_000,
      })
    ).toBeVisible();
  },
};

/** The profile names the rooms friends are in right now, each with Join. */
export const ProfileWithFriendsPlaying: Story = {
  args: { path: '/profile' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Friday game night', undefined, {
        timeout: 15_000,
      })
    ).toBeVisible();
  },
};

/** Search says under a name that the person already asked to be friends. */
export const SearchFindsWhoAskedYou: Story = {
  args: { path: '/search' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await canvas.findByRole('searchbox', undefined, { timeout: 15_000 }),
      'sam'
    );
    await expect(
      (
        await canvas.findAllByText('Asked you', undefined, { timeout: 15_000 })
      )[0]
    ).toBeVisible();
  },
};

/** Nobody is waiting on the person, but a request they sent is still out. */
export const OnlySentRequests: Story = {
  args: {
    data: [seedPeople, seedFriends(JORDAN), seedRequest(AVERY, CASEY)],
  },
};

/** No requests either way: the entry stays in place and says None. */
export const NoRequests: Story = {
  args: { path: '/search', data: [seedPeople, seedFriends(JORDAN)] },
};
