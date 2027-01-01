import { quotaWindowBounds } from '@platform/policy-shared/quota-window';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { UsageScreenView } from './usage-screen-view';

const meta = {
  id: 'screens-account-usage',
  title: 'Screens/Account/Usage',
  component: UsageScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: {
      exclude: [
        'matchedGames',
        'onlineGames',
        'puzzlesPlayed',
        'ratedPuzzles',
        'puzzleHints',
        'hostedSpaces',
      ],
    },
  },
  args: {
    isLoading: false,
    matchedGames: { remaining: null, limit: null },
    onlineGames: { remaining: null, limit: null },
    puzzlesPlayed: { remaining: null, limit: null },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: null, limit: null },
    hostedSpaces: { active: 2, limit: null },
  },
} satisfies Meta<typeof UsageScreenView>;

export default meta;
type Story = StoryObj<typeof meta>;

const STORY_NOW_MS = 1_700_000_000_000;

function dailyQuota(remaining: number, limit: number) {
  const { resetsAtMs } = quotaWindowBounds({
    grant: { limit, window: 'day', resetBoundary: 'utcMidnight' },
    nowMs: STORY_NOW_MS,
  });
  return { remaining, limit, resetsAtMs: resetsAtMs ?? undefined };
}

export const Unlimited: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('Unlimited')).toHaveLength(6);
    await expect(canvas.queryByText(/midnight UTC/)).toBeNull();
    await expect(canvas.getByTestId('usage-hosted-spaces')).toHaveTextContent(
      '2 active'
    );
  },
};

export const ConfiguredLimits: Story = {
  args: {
    matchedGames: dailyQuota(9, 15),
    onlineGames: dailyQuota(14, 20),
    puzzlesPlayed: dailyQuota(38, 50),
    puzzleHints: dailyQuota(11, 15),
    hostedSpaces: { active: 0, limit: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/local time \(midnight UTC\)/)).toBeVisible();
    await expect(canvas.getByTestId('usage-matched-games')).toHaveTextContent(
      '9 / 15'
    );
    await expect(canvas.getByTestId('usage-hosted-spaces')).toHaveTextContent(
      'Not available'
    );
  },
};

export const Exhausted: Story = {
  args: {
    matchedGames: dailyQuota(0, 15),
    onlineGames: dailyQuota(0, 20),
    puzzlesPlayed: dailyQuota(0, 50),
    ratedPuzzles: dailyQuota(0, 5),
    puzzleHints: dailyQuota(0, 15),
    hostedSpaces: { active: 1, limit: 1 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/local time \(midnight UTC\)/)).toBeVisible();
    await expect(canvas.queryByText(/Recharge|Plus|watch an ad/i)).toBeNull();
  },
};

/** Initial loading state before quota data is ready. */
export const Loading: Story = {
  args: {
    isLoading: true,
  },
};
