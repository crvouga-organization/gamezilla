import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BrowseGames } from './browse-games';
import type { GameFound } from './game-search';
import { GamesFoundView } from './games-found-view';

const CHESS: GameFound['game'] = {
  id: games.chess,
  name: 'Chess',
  goal: 'Trap the other king in checkmate.',
  alsoCalled: '',
  kinds: ['computer', 'person', 'puzzle'],
};
const SOKOBAN: GameFound['game'] = {
  id: games.sokoban,
  name: 'Sokoban',
  goal: 'Push each crate onto a target.',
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

/** A named game offers its supported modes. */
export const GameByName: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const bot = await canvas.findByTestId('game-found-chess');
    const more = canvas.getByRole('button', {
      name: 'More ways to play Chess',
    });
    const overlay = within(canvasElement.ownerDocument.body);
    await expect(bot).toHaveTextContent('Play a bot');
    await expect(canvas.queryByText('Find match')).not.toBeInTheDocument();
    for (const action of [bot, more]) {
      const box = action.getBoundingClientRect();
      await expect(box.right).toBeLessThanOrEqual(
        canvasElement.getBoundingClientRect().right
      );
      await expect(box.height).toBeGreaterThanOrEqual(44);
      await expect(box.width).toBeGreaterThanOrEqual(44);
    }
    await userEvent.click(bot);
    await expect(args.onPlay).toHaveBeenCalledWith(games.chess, 'computer');
    await userEvent.click(more);
    await expect(args.onPlay).toHaveBeenCalledTimes(1);
    await userEvent.click(
      await overlay.findByRole('menuitem', { name: 'Find match' })
    );
    await expect(args.onPlay).toHaveBeenCalledWith(games.chess, 'person');
    await userEvent.click(more);
    await userEvent.click(
      await overlay.findByRole('menuitem', { name: 'Puzzle' })
    );
    await expect(args.onPlay).toHaveBeenCalledWith(games.chess, 'puzzle');
    await expect(args.onPlay).toHaveBeenCalledTimes(3);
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

/** Browsing by mode changes the next game without changing the search field. */
export const BrowseByMode: Story = {
  render: (args) => (
    <BrowseGames games={[CHESS, SOKOBAN]} onPlay={args.onPlay} />
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Online'));
    await expect(canvas.queryByTestId('browse-game-sokoban')).toBeNull();
    await userEvent.click(canvas.getByTestId('browse-game-chess'));
    await expect(args.onPlay).toHaveBeenCalledWith(games.chess, 'person');
    await userEvent.click(canvas.getByText('Puzzles'));
    const crate = canvas.getByTestId('browse-game-sokoban');
    await expect(crate).toHaveTextContent('Push each crate onto a target.');
    await expect(crate.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44
    );
    await userEvent.click(crate);
    await expect(args.onPlay).toHaveBeenCalledWith(games.sokoban, 'puzzle');
  },
};

const findCasual = fn();
export const CasualOrSettings: Story = {
  render: (args) => (
    <BrowseGames
      games={[
        { ...CHESS, online: { players: 2, pace: 'clock' } },
        {
          alsoCalled: '',
          goal: 'Avoid penalty cards.',
          id: games.hearts,
          name: 'Hearts',
          kinds: ['computer', 'person'],
          online: { players: 4, pace: { turnSeconds: 30 } },
        },
        {
          alsoCalled: '',
          goal: 'Avoid trails and be the last rider moving.',
          id: games.lightCyclesQuad,
          name: 'Light Cycles Quad',
          kinds: ['computer', 'person'],
          online: { players: 4, pace: 'real-time' },
        },
      ]}
      onPlay={args.onPlay}
      onFind={findCasual}
    />
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    findCasual.mockClear();
    await userEvent.click(await canvas.findByText('Online'));
    const settings = canvas.getByTestId('match-settings-hearts');
    const quick = canvas.getByTestId('browse-game-hearts');
    await expect(quick).toHaveTextContent('Casual · 4 players · 30s per turn');
    await expect(settings).toHaveAccessibleName('Match settings · Hearts');
    await userEvent.click(settings);
    await expect(findCasual).not.toHaveBeenCalled();
    await expect(args.onPlay).toHaveBeenCalledWith(games.hearts, 'person');
    await userEvent.click(quick);
    await expect(findCasual).toHaveBeenCalledTimes(1);
    await expect(findCasual).toHaveBeenCalledWith(games.hearts, {
      players: 4,
      pace: { turnSeconds: 30 },
    });
  },
};
