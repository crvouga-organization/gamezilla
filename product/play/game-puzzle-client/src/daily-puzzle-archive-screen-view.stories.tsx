import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { DailyPuzzleArchiveScreenView } from './daily-puzzle-archive-screen-view';

const meta = {
  id: 'screens-daily-puzzle-archive',
  title: 'Screens/Puzzle Practice/Daily Puzzles/Daily Puzzle Archive',
  component: DailyPuzzleArchiveScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true, controls: { exclude: ['days', 'game'] } },
  args: {
    game: { id: 'example-game', title: 'Example game' },
    days: [
      {
        number: 22,
        date: 'Dec 22, 2026',
        result: 'Not played yet',
        state: 'open',
      },
      {
        number: 21,
        date: 'Dec 21, 2026',
        result: '3 stars · 24 moves · 1:12',
        state: 'solved',
      },
      {
        number: 20,
        date: 'Dec 20, 2026',
        result: 'Not solved yet',
        state: 'missed',
      },
      {
        number: 19,
        date: 'Dec 19, 2026',
        result: '2 stars · 31 moves · 3:40 · Practice',
        state: 'solved',
      },
    ],
    navigate: fn(),
  },
} satisfies Meta<typeof DailyPuzzleArchiveScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every day so far, newest first, with how each one went. */
export const Days: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('nav-back')).toBeVisible();
    await userEvent.click(await canvas.findByTestId('daily-puzzle-day-21'));
    await expect(args.navigate).toHaveBeenCalledWith('/daily/example-game/21');
  },
};

/** More days than one page: the rest come on request. */
export const MoreDays: Story = { args: { onMore: fn() } };

/** A link to a game without a daily puzzle. */
export const UnknownGame: Story = {
  args: { game: null, days: [] },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', {
        name: 'See daily puzzles',
      })
    );
    await expect(args.navigate).toHaveBeenCalledWith('/daily');
  },
};
