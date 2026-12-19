import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
} from '@libs/game-session-client-ts/game-frame-table.example';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { WordTilesBoardView } from './word-tiles-board-view';
import {
  CAT_AND_TOE,
  CAT_AND_TOE_MOVES,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from './word-tiles-board-view.example';
import { renderWordTilesTable } from './word-tiles-table.example';

function table(changes: Partial<WordTilesPosition> = {}): string {
  return encodePosition({ ...newPosition(2, STORY_LEXICON_KEY), ...changes });
}

const RACK = '11,0,82,98,25,77,69';
const MID_GAME = table({
  board: CAT_AND_TOE,
  scores: [10, 4],
  bag: 81,
});
const MID_GAME_TABLE = {
  table: { turn: 'white', moves: CAT_AND_TOE_MOVES } satisfies GameTableStory,
};

const meta = {
  id: 'screens-games-word-tiles-tools',
  title: 'Screens/Space/Boards/Word Tiles/Tools',
  component: WordTilesBoardView,
  tags: ['autodocs'],
  render: (args, context) => renderWordTilesTable(args, context),
  parameters: {
    appRouter: true,
    controls: {
      exclude: [...BOARD_CONTROLS_EXCLUDE, 'lexicon', 'random'],
    },
    table: { turn: 'white' } satisfies GameTableStory,
  },
  args: {
    ...boardArgs(MID_GAME, { interactive: true, hand: RACK }),
    lexicon: STORY_LEXICON,
    onRetryLexicon: fn(),
    random: () => 0.5,
  },
} satisfies Meta<typeof WordTilesBoardView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Unseen tile bag breakdown (in bag, opponent racks, vowels/consonants/blanks) and played board words. */
export const TileBagTracker: Story = {
  args: { lastAction: 'play:i9O.i10E' },
  parameters: MID_GAME_TABLE,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByTestId('game-session-board-more'));
    await userEvent.click(
      await canvas.findByTestId('game-session-board-tile-bag')
    );
    await expect(
      await page.findByTestId('game-session-board-tile-bag-panel')
    ).toBeVisible();
    await expect(
      page.getByTestId('game-session-board-bag-in-bag')
    ).toHaveTextContent('81');
    await expect(
      page.getByTestId('game-session-board-board-words')
    ).toHaveTextContent('CAT');
  },
};

/** Sorting the rack by point value or alphabetically keeps tiles ready without touching the board. */
export const SortRackControls: Story = {
  parameters: MID_GAME_TABLE,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-session-board-more'));
    await userEvent.click(
      await canvas.findByTestId('game-session-board-sort-points')
    );
    const rack = canvas.getByTestId('game-session-board-rack');
    const first = rack.querySelector('[data-rack-tile]');
    await expect(first).toHaveAttribute('data-rack-tile', '69');
  },
};

/** Clicking an empty square sets a directional cursor (→/↓) for direct keyboard word typing. */
export const KeyboardDirectTyping: Story = {
  args: { position: table() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const g8 = await canvas.findByTestId('game-session-board-cell-g8');
    await userEvent.click(g8);
    await expect(g8).toHaveAttribute('data-cursor', 'across');
    await userEvent.keyboard('cat');
    await expect(
      await canvas.findByTestId('game-session-board-status')
    ).toHaveTextContent('CAT 5 × 2 = 10 points');
  },
};

function layoutStory(layout: string, start: string): Story {
  return {
    args: {
      position: encodePosition(newPosition(2, STORY_LEXICON_KEY, layout)),
    },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(
        await canvas.findByTestId('game-session-board-cell-' + start)
      );
      await userEvent.keyboard('cat');
      await expect(
        await canvas.findByTestId('game-session-board-status')
      ).toHaveTextContent('CAT');
    },
  };
}
export const QuickBoard: Story = layoutStory('mini', 'e6');
export const ModernBoard: Story = layoutStory('modern', 'g8');
export const SuperBoard: Story = layoutStory('super', 'j11');
