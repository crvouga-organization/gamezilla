import { games } from '@platform/game-ui-client/testing/examples/game-ids';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { GameFound } from './game-search';
import { GamesFoundView } from './games-found-view';

const CHESS: GameFound['game'] = {
  id: games.chess,
  name: 'Chess',
  alsoCalled: '',
  kinds: ['computer', 'person', 'puzzle'],
};
const SOKOBAN: GameFound['game'] = {
  id: games.sokoban,
  name: 'Sokoban',
  alsoCalled: '',
  kinds: ['puzzle'],
};

const meta = {
  id: 'screens-search-games',
  title: 'Screens/Search/Games',
  component: GamesFoundView,
  tags: ['autodocs'],
  args: { found: [{ game: CHESS, starts: 'computer' }], onPlay: fn() },
} satisfies Meta<typeof GamesFoundView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The row plays the computer now; its button finds a person instead. */
export const GameByName: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Find a person to play Chess' })
    );
    await expect(args.onPlay).toHaveBeenCalledWith(games.chess, 'person');
  },
};

/** Asking for puzzles lists the games that have them. */
export const Puzzles: Story = {
  args: {
    found: [
      { game: CHESS, starts: 'puzzle' },
      { game: SOKOBAN, starts: 'puzzle' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Sokoban puzzle')).toBeVisible();
  },
};
