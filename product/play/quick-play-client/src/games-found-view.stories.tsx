import { games } from '@product/game-ui-client/testing/examples/game-ids';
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

/** Players can choose a bot or find a match with another person. */
export const GameByName: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const bot = await canvas.findByRole('button', {
      name: 'Play a bot · Chess',
    });
    const match = canvas.getByRole('button', { name: 'Find match · Chess' });
    for (const action of [bot, match]) {
      await expect(
        action.getBoundingClientRect().height
      ).toBeGreaterThanOrEqual(44);
    }
    await userEvent.click(bot);
    await expect(args.onPlay).toHaveBeenCalledWith(games.chess, 'computer');
    await userEvent.click(match);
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
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Sokoban puzzle')).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: /Sokoban puzzle/ })
    );
    await expect(args.onPlay).toHaveBeenCalledWith(games.sokoban, 'puzzle');
  },
};
