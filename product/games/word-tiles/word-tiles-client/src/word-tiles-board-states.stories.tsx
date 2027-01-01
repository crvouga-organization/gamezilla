import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
} from '@product/game-session-client/game-frame-table.example';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { expect, fn, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { WordTilesBoardView } from './word-tiles-board-view';
import {
  boardWith,
  CAT_AND_TOE,
  CAT_AND_TOE_MOVES,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from './word-tiles-board-view.example';
import { matchJourney } from './word-tiles-match-journey.example';
import { renderWordTilesTable } from './word-tiles-table.example';

function table(changes: Partial<WordTilesPosition> = {}): string {
  return encodePosition({ ...newPosition(2, STORY_LEXICON_KEY), ...changes });
}

const RACK = '59,17,70,80,36,53,99';

const meta = {
  id: 'screens-games-word-tiles-board-states',
  title: 'Screens/Space/Boards/Word Tiles/Board states',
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
    ...boardArgs(table(), { interactive: true, hand: RACK }),
    lexicon: STORY_LEXICON,
    onRetryLexicon: fn(),
    random: () => 0.5,
  },
} satisfies Meta<typeof WordTilesBoardView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PlayingThroughADrawOffer: Story = {
  args: { drawToAnswer: true },
  parameters: { table: { drawOfferedBy: 'black' } satisfies GameTableStory },
  render: (args, context) => renderWordTilesTable(matchJourney(args), context),
};

/**
 * The other player's last word, ALOE, lies along the top edge. On a phone the
 * enlarged board opens on that word, so the play that just happened is in
 * view without panning.
 */
export const LastPlayAtTheEdge: Story = {
  args: {
    position: table({
      board: boardWith([
        { from: 'g8', letters: 'CAT' },
        { from: 'i8', letters: 'TOE', down: true },
        { from: 'g1', letters: 'ATHLETIC', down: true },
        { from: 'g1', letters: 'ALOE' },
      ]),
      scores: [49, 16],
      bag: 72,
    }),
    lastAction: 'play:h1L.i1O.j1E',
  },
  parameters: {
    table: {
      turn: 'white',
      moves: [...CAT_AND_TOE_MOVES, 'ATHLETIC g1 39', 'ALOE g1 12'],
    } satisfies GameTableStory,
  },
  play: async ({ canvasElement }) => {
    const board = within(canvasElement);
    const played = board.getByTestId('game-session-board-cell-i1');
    await expect(played).toHaveAccessibleName(/last move/);
    const region = board.getByRole('region', { name: 'Scrollable word board' });
    if (region.getAttribute('data-enlarged') !== 'true') return;
    await waitFor(async () => {
      const clip = region.getBoundingClientRect();
      const tile = played.getBoundingClientRect();
      await expect(tile.top).toBeGreaterThanOrEqual(clip.top);
      await expect(tile.bottom).toBeLessThanOrEqual(clip.bottom);
    });
  },
};

/**
 * Late in a game both scores have three digits. The other player's card still
 * says how many tiles they hold, on a small phone and on its side too.
 */
export const LateInTheGame: Story = {
  args: {
    position: table({ board: CAT_AND_TOE, scores: [245, 238], bag: 12 }),
  },
  parameters: {
    table: { turn: 'white', moves: CAT_AND_TOE_MOVES } satisfies GameTableStory,
  },
};

/** The same with a clock, which stands beside the score on a phone. */
export const LateInATimedGame: Story = {
  ...LateInTheGame,
  parameters: {
    table: {
      turn: 'white',
      moves: CAT_AND_TOE_MOVES,
      timed: {
        minutes: 10,
        increment: 5,
        clocks: { white: '4:12', black: '3:58' },
      },
    } satisfies GameTableStory,
  },
};

/**
 * The same against a bot. On a short phone the companion leaves the two cards
 * a narrow column beside the board.
 */
export const LateAgainstABot: Story = {
  ...LateInTheGame,
  parameters: {
    table: {
      turn: 'white',
      mode: 'vs-bot',
      moves: CAT_AND_TOE_MOVES,
      companion: {
        line: { message: 'Keep a vowel for your last word.', mood: 'calm' },
        canHint: true,
        onHint: fn(),
      },
    } satisfies GameTableStory,
  },
};

/**
 * Three scoreless turns in a row: the turn line now warns how many more end
 * the game. Before that it stays quiet.
 */
export const ScorelessTurnsWarning: Story = {
  args: {
    position: table({
      board: CAT_AND_TOE,
      scores: [10, 4],
      bag: 81,
      turn: 1,
      scoreless: 4,
    }),
    interactive: false,
  },
  parameters: {
    table: {
      turn: 'black',
      moves: [...CAT_AND_TOE_MOVES, 'pass', 'pass', 'pass', 'pass'],
    } satisfies GameTableStory,
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/2 more scoreless turns end the game/)
    ).toBeVisible();
  },
};

/**
 * Six scoreless turns ended the game. Each player loses the points left on
 * their rack; the viewer's line comes first, and their unplayed tiles stay
 * on show because they are what the penalty counts.
 */
export const GameOverAfterScorelessTurns: Story = {
  args: {
    position: table({
      board: CAT_AND_TOE,
      scores: [30, 21],
      racks: [3, 4],
      bag: 79,
      scoreless: 6,
      ended: 'scoreless',
    }),
    lastAction: 'pass;end:4,6',
    hand: '59,17,70',
    interactive: false,
  },
  parameters: {
    table: {
      ending: { winner: 'white', reason: 'six scoreless turns' },
      moves: [
        ...CAT_AND_TOE_MOVES,
        'pass',
        'pass',
        'pass',
        'pass',
        'pass',
        'pass',
      ],
    } satisfies GameTableStory,
  },
};

/**
 * A game against a bot, with the companion above the players. On a short
 * phone the board shows fewer rows, so that the letters and Play word stay on
 * the same screen as the board.
 */
export const AgainstABot: Story = {
  parameters: {
    table: {
      turn: 'white',
      mode: 'vs-bot',
      companion: {
        line: {
          message:
            'Look for bonus squares and parallel hooks where one play scores two words at once.',
          mood: 'calm',
        },
        canHint: true,
        onHint: fn(),
      },
    } satisfies GameTableStory,
  },
};

/**
 * The person resigned a game against a bot. The result stands above the
 * players, and Play again stays on the screen of a short phone.
 */
export const LostToABot: Story = {
  args: { interactive: false },
  parameters: {
    table: {
      mode: 'vs-bot',
      ending: { winner: 'black', reason: 'resignation' },
    } satisfies GameTableStory,
  },
};
