import type { QueryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import type { RatingBoard } from '@product/game-matchmaking-shared/profile-match-queries';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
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
};
export const Hidden: Story = {
  args: {
    read: () => () => ({
      kind: 'ready',
      notice: null,
      values: {
        ...provisional,
        self: { ...provisional.self, rating: 1532, hidden: true },
      },
    }),
  },
};
export const Loading: Story = {
  args: { read: () => () => ({ kind: 'reading' }) },
};
export const Offline: Story = {
  args: { read: () => () => ({ kind: 'not_downloaded', sync: 'offline' }) },
};
export const Denied: Story = {
  args: { read: () => () => ({ kind: 'denied' }) },
};
