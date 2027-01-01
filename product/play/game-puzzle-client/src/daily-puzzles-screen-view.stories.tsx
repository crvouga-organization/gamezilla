import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  type DailyPuzzleGameToday,
  DailyPuzzlesEntryView,
  DailyPuzzlesScreenView,
} from './daily-puzzles-screen-view';

const waiting = (id: string, title: string): DailyPuzzleGameToday => ({
  id,
  title,
  number: 22,
  status: 'Not played yet',
  solved: false,
  run: null,
});

const meta = {
  id: 'screens-daily-puzzles',
  title: 'Screens/Puzzle Practice/Daily Puzzles/Today',
  component: DailyPuzzlesScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['games', 'streak'] },
  },
  args: {
    ready: true,
    streak: { current: 5, best: 12, today: true },
    games: [
      {
        ...waiting('example-game', 'Example game'),
        status: '3 stars · 1:12',
        solved: true,
        run: 5,
      },
      waiting('second-game', 'Second game'),
      { ...waiting('third-game', 'Third game'), run: 2 },
      waiting('fourth-game', 'Fourth game'),
    ],
    navigate: fn(),
  },
} satisfies Meta<typeof DailyPuzzlesScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One game is done today; the others wait, and each row opens its puzzle. */
export const Today: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('tab', { name: 'Today' })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      canvas.queryByTestId('daily-puzzle-archive-third-game')
    ).toBeNull();
    await userEvent.click(
      await canvas.findByTestId('daily-puzzle-today-third-game')
    );
    await expect(args.navigate).toHaveBeenCalledWith('/daily/third-game/22');
  },
};

/** Choose a game to browse its earlier puzzles. */
export const Archive: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const archive = await canvas.findByRole('tab', { name: 'Archive' });
    await userEvent.click(archive);
    await expect(archive).toHaveAttribute('aria-selected', 'true');
    await expect(
      canvas.queryByTestId('daily-puzzle-today-third-game')
    ).toBeNull();
    await userEvent.click(
      await canvas.findByTestId('daily-puzzle-archive-third-game')
    );
    await expect(args.navigate).toHaveBeenCalledWith('/daily/third-game');
  },
};

/** Nobody has played yet: no run to show, and nothing to lose. */
export const FirstDay: Story = {
  args: {
    streak: { current: 0, best: 0, today: false },
    games: [
      waiting('example-game', 'Example game'),
      waiting('third-game', 'Third game'),
    ],
  },
};

/** The results on this device are still being read; the figures keep their place. */
export const ReadingResults: Story = { args: { ready: false } };

/** The ready-made row for another screen's list. */
export const EntryRow: Story = {
  render: (args) => (
    <DailyPuzzlesEntryView streak={args.streak} navigate={args.navigate} />
  ),
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId('daily-puzzles-entry')
    );
    await expect(args.navigate).toHaveBeenCalledWith('/daily');
  },
};
