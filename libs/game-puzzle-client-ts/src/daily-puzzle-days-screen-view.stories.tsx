import { fn } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { DailyPuzzleDaysScreenView } from './daily-puzzle-days-screen-view';

const meta = {
  id: 'screens-puzzles-daily-days',
  title: 'Screens/Puzzles/Daily puzzle days',
  component: DailyPuzzleDaysScreenView,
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
} satisfies Meta<typeof DailyPuzzleDaysScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every day so far, newest first, with how each one went. */
export const Days: Story = {};

/** More days than one page: the rest come on request. */
export const MoreDays: Story = { args: { onMore: fn() } };

/** A link to a game without a daily puzzle. */
export const UnknownGame: Story = { args: { game: null, days: [] } };
