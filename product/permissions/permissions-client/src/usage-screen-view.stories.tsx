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

export const Unlimited: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('Unlimited')).toHaveLength(6);
    await expect(canvas.queryByText('Resets at midnight UTC')).toBeNull();
    await expect(canvas.getByTestId('usage-hosted-spaces')).toHaveTextContent(
      '2 active'
    );
  },
};

export const ConfiguredLimits: Story = {
  args: {
    matchedGames: { remaining: 9, limit: 15 },
    onlineGames: { remaining: 14, limit: 20 },
    puzzlesPlayed: { remaining: 38, limit: 50 },
    puzzleHints: { remaining: 11, limit: 15 },
    hostedSpaces: { active: 0, limit: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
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
    matchedGames: { remaining: 0, limit: 15 },
    onlineGames: { remaining: 0, limit: 20 },
    puzzlesPlayed: { remaining: 0, limit: 50 },
    ratedPuzzles: { remaining: 0, limit: 5 },
    puzzleHints: { remaining: 0, limit: 15 },
    hostedSpaces: { active: 1, limit: 1 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Resets at midnight UTC')).toBeVisible();
    await expect(canvas.queryByText(/Recharge|Plus|watch an ad/i)).toBeNull();
  },
};

/** Initial loading state before quota data is ready. */
export const Loading: Story = {
  args: {
    isLoading: true,
  },
};
