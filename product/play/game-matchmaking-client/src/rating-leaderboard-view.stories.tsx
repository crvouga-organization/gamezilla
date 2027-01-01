import type { QueryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import type { RatingBoard } from '@product/game-matchmaking-shared/profile-match-queries';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import {
  STORY_PROFILE_VIEW,
  StorySocialTabs,
} from '@product/profile-client/profile-social-story.example';
import type { ProfileTabKey } from '@product/profile-client/social-profile-tabs-view';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { ProfileLeaderboardsView } from './profile-leaderboards-view';
import { POPULATED_ACTIVITY } from './profile-match-activity.example';
import { ProfileMatchActivityView } from './profile-match-activity-view';
import { PopulatedMatchLeaderboard } from './profile-match-leaderboard.example';
import { RatingLeaderboardView } from './rating-leaderboard-view';

const friends: RatingBoard = {
  entries: [
    { person: 'juniper', name: 'Juniper', mine: false, rating: 1824, rank: 1 },
    { person: 'sasha', name: 'Sasha', mine: false, rating: 1775, rank: 2 },
    { person: 'mika', name: 'Mika', mine: true, rating: 1742, rank: 3 },
    { person: 'avery', name: 'Avery', mine: false, rating: 1742, rank: 3 },
    { person: 'theo', name: 'Theo', mine: false, rating: 1621, rank: 5 },
  ],
  self: { rank: 3, rating: 1742, games: 28, hidden: false },
  limited: false,
};
const everyone: RatingBoard = {
  entries: [
    { person: 'river', name: 'River', mine: false, rating: 1950, rank: 1 },
    ...friends.entries.map((row) => ({ ...row, rank: row.rank + 1 })),
  ],
  self: { ...friends.self, rank: 4 },
  limited: false,
};
const provisional: RatingBoard = {
  entries: [],
  self: { rating: null, rank: null, games: null, hidden: false },
  limited: false,
};
const meta = {
  id: 'rating-leaderboard',
  title: 'Screens/Profile/Rating leaderboard',
  component: RatingLeaderboardView,
  tags: ['autodocs', 'viewport-responsive'],
  decorators: [
    createJSXDecorator((Story) => (
      <Region purpose="inspection">
        <Story />
      </Region>
    )),
  ],
  parameters: { appRouter: true },
  args: {
    options: [
      { label: 'Chess · Blitz', value: 'blitz' },
      { label: 'Chess · Puzzles', value: 'puzzles:' },
      { label: 'Connect Four', value: 'connect-four:game' },
    ],
    read: (filter) => (): QueryRegion<RatingBoard> => ({
      kind: 'ready',
      notice: null,
      values:
        filter().pool === 'puzzles:'
          ? provisional
          : filter().audience === 'friends'
            ? friends
            : everyone,
    }),
    onPrivacy: fn(),
    onRetry: fn(),
  },
} satisfies Meta<typeof RatingLeaderboardView>;
export default meta;
type Story = StoryObj<typeof meta>;

const ownerStats: Story = {
  decorators: [withShippedModeration],
  render: (args) => {
    const [tab, choose] = createSignal<ProfileTabKey>('stats');
    return (
      <StorySocialTabs
        activeTab={tab()}
        onTabChange={choose}
        isOwnProfile
        profileView={STORY_PROFILE_VIEW}
        matchActivity={
          <ProfileMatchActivityView state={POPULATED_ACTIVITY} onRetry={fn()} />
        }
        leaderboard={
          <ProfileLeaderboardsView
            hasRatings
            wins={<PopulatedMatchLeaderboard />}
            rating={
              <RatingLeaderboardView
                options={args.options}
                read={args.read}
                onRetry={args.onRetry}
                onPrivacy={args.onPrivacy}
              />
            }
          />
        }
      />
    );
  },
};

/** The owner's Stats tab opens with wins across all games. */
export const OwnerStats: Story = {
  ...ownerStats,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('profile-leaderboard-game')
    ).toHaveTextContent('All games');
    await expect(canvas.getByTestId('profile-standing-mika')).toHaveTextContent(
      '7 wins'
    );
    await expect(canvas.queryByTestId('rating-pool')).toBeNull();
    await expect(canvas.getByRole('radio', { name: 'Rating' })).toBeVisible();
  },
};

/** Only the selected table is mounted. The audience survives both return paths. */
export const SwitchAndReturn: Story = {
  ...ownerStats,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('radio', { name: 'Rating' }));
    await expect(canvas.queryByTestId('profile-match-leaderboard')).toBeNull();
    await expect(canvas.getByTestId('rating-placement')).toHaveTextContent(
      '33 points behind Sasha'
    );
    await userEvent.click(canvas.getByTestId('rating-everyone'));
    await userEvent.click(canvas.getByRole('radio', { name: 'Match wins' }));
    await expect(canvas.queryByTestId('rating-placement')).toBeNull();
    await expect(canvas.getByTestId('profile-standing-mika')).toBeVisible();
    await userEvent.click(canvas.getByRole('radio', { name: 'Rating' }));
    await expect(canvas.getByText('River')).toBeVisible();
    await userEvent.click(canvas.getByTestId('profile-tabs-matches'));
    await expect(
      canvas.getByTestId('profile-match-activity-feed')
    ).toBeVisible();
    await userEvent.click(canvas.getByTestId('profile-tabs-stats'));
    await expect(canvas.getByText('River')).toBeVisible();
    await expect(canvas.queryByTestId('profile-standing-mika')).toBeNull();
  },
};

export const Friends: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('rating-placement')).toHaveTextContent(
      '33 points behind Sasha'
    );
  },
};
export const Everyone: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('rating-everyone'));
    await expect(canvas.getByText('River')).toBeVisible();
  },
};
export const Provisional: Story = {
  args: { options: [{ label: 'Chess · Puzzles', value: 'puzzles:' }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('rating-placement')).toHaveTextContent(
      'rated puzzles'
    );
    await expect(canvas.getByText(/No ratings from friends/)).toBeVisible();
  },
};
export const Hidden: Story = {
  args: {
    read: (filter) => () => ({
      kind: 'ready',
      notice: null,
      values:
        filter().audience === 'friends'
          ? friends
          : {
              ...provisional,
              self: { ...friends.self, rank: null, hidden: true },
            },
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('rating-everyone'));
    await expect(canvas.getByTestId('rating-placement')).toHaveTextContent(
      'Your rating is 1742 · Hidden from public rankings'
    );
    await expect(canvas.queryByRole('listitem')).toBeNull();
    await userEvent.click(canvas.getByText('Stats & leaderboards privacy'));
    await expect(args.onPrivacy).toHaveBeenCalledOnce();
  },
};
export const Loading: Story = {
  args: { read: () => () => ({ kind: 'reading' }) },
};
export const Offline: Story = {
  args: { read: () => () => ({ kind: 'not_downloaded', sync: 'offline' }) },
};
export const Failed: Story = {
  args: {
    read: () => () => ({
      kind: 'ready',
      notice: { kind: 'failed', validatedAt: '2026-11-30T07:30:00Z' },
      values: friends,
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText('Juniper')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
export const Denied: Story = {
  args: { read: () => () => ({ kind: 'denied' }) },
};
