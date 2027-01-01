import { Region } from '@platform/ui-semantic-client/semantic-section';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import {
  STORY_ACTIVITY_ART,
  storyActivityItem,
} from '@product/profile-client/profile-social-story.example';
import { SocialActivityFeedView } from '@product/profile-client/social-activity-feed-view';
import { expect, fn, userEvent, within } from 'storybook/test';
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

const checkMissingResults: NonNullable<Story['play']> = async ({
  canvasElement,
}) => {
  const page = within(canvasElement);
  await expect(page.getByRole('alert')).toHaveTextContent(
    'Match stats and history'
  );
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await expect(page.queryByTestId('profile-match-activity-empty')).toBeNull();
};

export const RecentMatches: Story = {};
export const Empty: Story = { args: { state: EMPTY_ACTIVITY } };
export const Offline: Story = {
  args: { state: OFFLINE_ACTIVITY },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByTestId('profile-saved-results')).toHaveTextContent(
      'Showing results saved'
    );
    await expect(page.getByTestId('profile-matches-finished')).toBeVisible();
    await expect(page.getByTestId('profile-match-activity-feed')).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Try again' })).toBeNull();
  },
};
export const Downloading: Story = {
  args: {
    state: {
      stats: { kind: 'not_downloaded', sync: 'downloading' },
      history: { kind: 'not_downloaded', sync: 'downloading' },
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByText('Recent match activity')).toBeVisible();
    await expect(page.queryByTestId('profile-matches-finished')).toBeNull();
    await expect(page.queryByTestId('profile-match-activity-empty')).toBeNull();
    await expect(page.queryByRole('alert')).toBeNull();
  },
};
export const NotOnThisDevice: Story = {
  args: {
    state: {
      stats: { kind: 'not_downloaded', sync: 'offline' },
      history: { kind: 'not_downloaded', sync: 'offline' },
    },
  },
  play: checkMissingResults,
};
export const Failed: Story = {
  args: {
    state: {
      stats: { kind: 'not_downloaded', sync: 'failed' },
      history: { kind: 'not_downloaded', sync: 'failed' },
    },
  },
  play: checkMissingResults,
};
export const HistoryUnavailable: Story = {
  args: {
    state: {
      ...POPULATED_ACTIVITY,
      history: { kind: 'not_downloaded', sync: 'failed' },
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByRole('alert')).toHaveTextContent(
      'Match history couldn’t load'
    );
    await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(
      page.getByTestId('profile-matches-finished')
    ).toHaveTextContent('12');
  },
};
export const Denied: Story = {
  args: { state: { stats: { kind: 'denied' }, history: { kind: 'denied' } } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByText('They choose who can see this.')).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Try again' })).toBeNull();
  },
};

export const PrivateStats: Story = {
  args: { state: { ...POPULATED_ACTIVITY, stats: { kind: 'denied' } } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByText('Stats are private')).toBeVisible();
    await expect(page.queryByTestId('profile-matches-finished')).toBeNull();
    await expect(
      page.getByTestId('profile-match-activity-feed')
    ).toHaveTextContent('Battleship');
  },
};

export const PrivateHistory: Story = {
  args: { state: { ...POPULATED_ACTIVITY, history: { kind: 'denied' } } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByText('Match history is private')).toBeVisible();
    await expect(page.queryByTestId('profile-match-activity-feed')).toBeNull();
    await expect(
      page.getByTestId('profile-matches-finished')
    ).toHaveTextContent('12');
  },
};

export const RefreshFailed: Story = {
  args: {
    onRetry: fn(),
    state: {
      ...POPULATED_ACTIVITY,
      history: {
        ...POPULATED_ACTIVITY.history,
        notice: { kind: 'failed', validatedAt: '2026-11-30T07:30:00Z' },
      },
    },
  },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement);
    const feed = page.getByTestId('profile-match-activity-feed');
    await expect(page.getByTestId('profile-saved-results')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
    await expect(feed).toBeVisible();
    await expect(feed).toHaveTextContent('Battleship');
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
