import { AppStory } from '@product/app-root-client/app-story.example';
import { APP } from '@product/app-shell-shared/app-subs-boot';
import type { RecommendedFriend } from '@product/friends-shared/recommended-friends-query';
import { markWritten } from '@product/moderation-shared/user-written';
import { seedFriends } from '@product/spaces-client/example-friendships.example';
import {
  AVERY,
  CASEY,
  JORDAN,
  MORGAN,
  seedPeople,
} from '@product/spaces-client/example-people.example';
import {
  type ExampleSpace,
  GAME_NIGHT,
  ROBINS_SPACE,
  seedSpace,
} from '@product/spaces-client/example-spaces.example';
import type { RecommendedSpace } from '@product/spaces-shared/recommended-spaces-query';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { APP_SUB_CLIENTS } from './app-sub-clients';
import ExploreScreen from './explore-screen';

const LOADED = { timeout: 15_000 };

function space(
  from: ExampleSpace,
  reason: RecommendedSpace['reason'],
  friendsInsideCount: number
): RecommendedSpace {
  return {
    spaceId: from.id,
    title: from.title === null ? null : markWritten('spaceTitle', from.title),
    hostId: from.host.id,
    hostUsername: markWritten('username', from.host.username),
    hostAvatarConfig: null,
    participantCount: from.guests.length + 1,
    friendsInsideCount,
    hostLocationLabel: null,
    reason,
    score: 1,
  };
}

function person(
  from: typeof AVERY,
  reason: RecommendedFriend['reasons'][number]
): RecommendedFriend {
  return {
    userId: from.id,
    username: markWritten('username', from.username),
    avatarConfig: null,
    distanceKm: null,
    mutualFriendsCount: 0,
    score: 1,
    reasons: [reason],
  };
}

const PEOPLE = {
  recommendedSpaces: {
    spaces: [
      space(GAME_NIGHT, 'hosted_by_friend', 1),
      space(ROBINS_SPACE, 'active_now', 0),
    ],
  },
  recommendedFriends: {
    recommendations: [
      person(AVERY, { code: 'mutual_friends', count: 2 }),
      person(CASEY, { code: 'shared_space', count: 1 }),
    ],
  },
  onlineSpaceHosts: { spaceIds: [GAME_NIGHT.id] },
};

const meta = {
  id: 'screens-app-explore',
  title: 'Screens/App/Explore',
  component: ExploreScreen,
  parameters: { appViewport: true },
} satisfies Meta<typeof ExploreScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Spaces to join, friends, then people you may know. Nothing else. */
export const People: Story = {
  render: () => (
    <AppStory
      path="/search"
      app={APP}
      subs={APP_SUB_CLIENTS}
      synced={[seedPeople, seedFriends(JORDAN, MORGAN), seedSpace(GAME_NIGHT)]}
      answers={PEOPLE}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const people = within(
      await canvas.findByTestId('explore-people', undefined, LOADED)
    );
    await expect(
      people.getAllByRole('heading').map((each) => each.textContent)
    ).toEqual(['Spaces', 'Friends', 'People you may know']);
    await expect(
      people.getByRole('button', { name: `Add friend (${AVERY.username})` })
    ).toBeVisible();
  },
};

/** Nobody yet: one sentence on how people turn up here. */
export const Nobody: Story = {
  render: () => (
    <AppStory
      path="/search"
      app={APP}
      subs={APP_SUB_CLIENTS}
      answers={{
        recommendedSpaces: { spaces: [] },
        recommendedFriends: { recommendations: [] },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Find your friends', undefined, LOADED)
    ).toBeVisible();
  },
};
