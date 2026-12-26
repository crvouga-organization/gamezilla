import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzleStatsScreenView } from './puzzle-stats-screen-view';
import {
  PUZZLE_STATS_STORY_ARGS,
  PUZZLE_STATS_STORY_CONTROLS_EXCLUDE,
  STORY_LOG,
  STORY_LONG_LOG,
  STORY_NO_STATS,
} from './puzzle-stats-story.example';

const meta = {
  id: 'screens-puzzle-feed-stats-log',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Stats log',
  component: PuzzleStatsScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: [...PUZZLE_STATS_STORY_CONTROLS_EXCLUDE] },
  },
  args: { ...PUZZLE_STATS_STORY_ARGS, place: { screen: 'log' } },
} satisfies Meta<typeof PuzzleStatsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Solved, failed and abandoned puzzles, newest first, with their changes. */
export const Populated: Story = {};

/** No puzzle played yet: the log says so, and what fills it. */
export const Empty: Story = { args: { stats: STORY_NO_STATS, gameLog: [] } };

/** A long log scrolls as one panel of rows. */
export const LongLog: Story = { args: { gameLog: STORY_LONG_LOG } };

/** Pressing a logged puzzle asks to review that puzzle. */
export const OpenEntry: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('chess-game-log-row-chess:00005')
    );
    await expect(args.onSelectEntry).toHaveBeenCalledWith(STORY_LOG[1]);
  },
};

/** Only puzzles whose latest logged attempt failed or was abandoned. */
export const Revisit: Story = { args: { place: { screen: 'revisit' } } };

/** Nothing missed yet: what will collect here. */
export const NothingToRevisit: Story = {
  args: { place: { screen: 'revisit' }, gameLog: STORY_LOG.slice(0, 1) },
};

/** Every miss is practiced for now: when the next one comes back. */
export const NextPracticeScheduled: Story = {
  args: {
    place: { screen: 'revisit' },
    gameLog: STORY_LOG.slice(0, 1),
    queue: { due: [], next: Date.UTC(2023, 10, 16, 9, 30) },
  },
};

/** No puzzle saved yet: where saving is. */
export const NothingSaved: Story = { args: { place: { screen: 'saved' } } };
