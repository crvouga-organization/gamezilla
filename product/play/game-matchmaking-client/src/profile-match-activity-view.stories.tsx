import { Region } from '@platform/ui-semantic-client/semantic-section';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import {
  STORY_ACTIVITY_ART,
  storyActivityItem,
} from '@product/profile-client/profile-social-story.example';
import { SocialActivityFeedView } from '@product/profile-client/social-activity-feed-view';
import { fn } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import {
  EMPTY_ACTIVITY,
  OFFLINE_ACTIVITY,
  POPULATED_ACTIVITY,
} from './profile-match-activity.example';
import { ProfileMatchActivityView } from './profile-match-activity-view';

const onProfile = createJSXDecorator((Story) => (
  <Region purpose="inspection">
    <Story />
  </Region>
));

const meta = {
  id: 'profile-match-activity',
  title: 'Screens/Profile/Match activity',
  component: ProfileMatchActivityView,
  args: { state: POPULATED_ACTIVITY, onRetry: fn() },
  tags: ['autodocs', 'viewport-responsive'],
  decorators: [onProfile],
  parameters: { appRouter: true },
} satisfies Meta<typeof ProfileMatchActivityView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RecentMatches: Story = {};
export const Empty: Story = { args: { state: EMPTY_ACTIVITY } };
export const Offline: Story = { args: { state: OFFLINE_ACTIVITY } };
export const Downloading: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'downloading' } },
};
export const NotOnThisDevice: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'offline' } },
};
export const Failed: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'failed' } },
};
export const Denied: Story = { args: { state: { kind: 'denied' } } };

/** Refreshing failed: the results saved earlier, and that they could not be refreshed. */
export const RefreshFailed: Story = {
  args: {
    state:
      POPULATED_ACTIVITY.kind === 'ready'
        ? {
            ...POPULATED_ACTIVITY,
            notice: { kind: 'failed', validatedAt: '2026-11-30T07:30:00Z' },
          }
        : POPULATED_ACTIVITY,
  },
};

/** Finished matches in the profile's activity, each beside its game's picture. */
export const InTheActivityFeed: Story = {
  decorators: [withShippedModeration],
  render: () => (
    <SocialActivityFeedView
      isOwnProfile
      loading={false}
      restricted={false}
      items={[
        storyActivityItem({
          id: 'match:0f6a0000-0000-4000-8000-000000000002',
          kind: 'match',
          createdAt: '2023-11-14T19:10:00.000Z',
          gameId: games.chess,
          matchResult: 'won',
        }),
        storyActivityItem({
          id: 'match:0f6a0000-0000-4000-8000-000000000003',
          kind: 'match',
          createdAt: '2023-11-13T18:40:00.000Z',
          gameId: games.connectFour,
          matchResult: 'lost',
        }),
      ]}
      art={{
        ...STORY_ACTIVITY_ART,
        game: (gameId) => <GamePicture game={gameId} />,
      }}
    />
  ),
};
