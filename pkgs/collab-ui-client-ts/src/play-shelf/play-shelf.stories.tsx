import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PlayShelf, type PlayShelfGame, type PlayShelfWay } from './index';

const VERSUS = {
  computer: 'computer',
  person: 'person',
  puzzle: null,
} as const;
const VERSUS_AND_PUZZLES = { ...VERSUS, puzzle: 'puzzle' } as const;
const ALONE = { computer: 'puzzle', person: null, puzzle: 'puzzle' } as const;

const GAMES = [
  { key: games.chess, name: 'Chess', starts: VERSUS_AND_PUZZLES },
  { key: games.connectFour, name: 'Connect Four', starts: VERSUS },
  { key: games.battleship, name: 'Battleship', starts: VERSUS },
  { key: games.hearts, name: 'Hearts', starts: VERSUS },
  { key: games.wordTiles, name: 'Word Tiles', starts: VERSUS_AND_PUZZLES },
  { key: games.quoridor, name: 'Quoridor', starts: VERSUS },
  { key: games.pong, name: 'Pong', starts: VERSUS },
  { key: games.lightCycles, name: 'Light Cycles', starts: VERSUS },
  { key: games.sokoban, name: 'Sokoban', starts: ALONE },
  { key: games.numberlink, name: 'Numberlink', starts: ALONE },
] as const;

function shelf(way: PlayShelfWay): readonly PlayShelfGame[] {
  return GAMES.map(({ key, name, starts }) => ({
    key,
    name,
    starts: starts[way],
  }));
}

const meta = {
  id: 'organisms-play-shelf',
  title: 'Organisms/PlayShelf',
  component: PlayShelf,
  tags: ['autodocs', 'viewport-responsive'],
  args: {
    games: shelf('computer'),
    way: 'computer',
    onWay: fn(),
    onPlay: fn(),
    onPrepare: fn(),
  },
} satisfies Meta<typeof PlayShelf>;
export default meta;
type Story = StoryObj<typeof meta>;

/** What a newcomer meets first: every game, one press from a board. */
export const AgainstTheComputer: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: 'Play Chess against the computer',
      })
    );
    await expect(args.onPlay).toHaveBeenCalledWith('chess');
  },
};

/** Puzzle games have nobody to find: they keep their place, dimmed. */
export const WithPeople: Story = {
  args: { games: shelf('person'), way: 'person' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const alone = await canvas.findByRole('button', { name: 'Sokoban' });
    await expect(alone).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(alone);
    await expect(args.onPlay).not.toHaveBeenCalled();
  },
};

/** Only the games with puzzles can be pressed. */
export const Puzzles: Story = {
  args: { games: shelf('puzzle'), way: 'puzzle' },
};

/** The pressed game is marked while its board opens; nothing moves. */
export const Opening: Story = {
  args: { opening: games.connectFour },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', {
        name: 'Play Connect Four against the computer',
      })
    ).toHaveAttribute('aria-busy', 'true');
  },
};
