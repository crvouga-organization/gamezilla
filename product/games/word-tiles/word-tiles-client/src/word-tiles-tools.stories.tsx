import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
} from '@libs/game-session-client-ts/game-frame-table.example';
import {
  loadLexicon,
  requireLexicon,
  SHORT_LEXICON,
} from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { rackTileIds } from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import {
  WORD_TILES_RULES,
  wordTilesHands,
} from '@libs/word-tiles-shared-ts/word-tiles-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { WordTilesBoardView } from './word-tiles-board-view';
import {
  boardWith,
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
export const QuickBoard: Story = { ...layoutStory('mini', 'e6') };
export const ModernBoard: Story = { ...layoutStory('modern', 'g8') };
export const SuperBoard: Story = { ...layoutStory('super', 'j11') };

function challengeStory(
  mode: string,
  proposal: string,
  viewer: 'white' | 'black' = 'black'
): Story {
  return {
    loaders: [
      async () => {
        await loadLexicon(STORY_LEXICON_KEY);
        return {};
      },
    ],
    render: (args, context) => {
      const rules = WORD_TILES_RULES[2];
      const start = present(
        rules.configuration?.apply(rules.initial(), mode),
        'mode'
      );
      const draws = [1 / 401, 0.25, 0.5, 0.75];
      const hidden = wordTilesHands.deal(start, () => draws.shift() ?? 0);
      const offer = wordTilesHands.resolve(start, proposal, hidden);
      if ('refusal' in offer) throw new Error(offer.refusal);
      const before = present(rules.play(start, offer.action, '', []), 'offer');
      const [state, setState] = createSignal(before);
      return renderWordTilesTable(
        {
          ...args,
          orientation: viewer,
          hand: wordTilesHands.hand(offer.hidden, viewer),
          get position() {
            return state().position;
          },
          get interactive() {
            return state().turn === viewer;
          },
          onAction(action) {
            const response = wordTilesHands.resolve(
              before.position,
              action,
              offer.hidden
            );
            if ('refusal' in response) throw new Error(response.refusal);
            setState(
              present(
                rules.play(before.position, response.action, before.history, [
                  offer.action,
                ]),
                'response'
              )
            );
          },
        },
        context
      );
    },
  };
}
const WONTS = 'play:f8=92.g8=64.h8=53.i8=83.j8=76';
export const SingleChallenge: Story = {
  ...challengeStory('single', 'play:h8=92.i8=53'),
};
export const DoubleChallenge: Story = { ...challengeStory('double', WONTS) };
export const FivePointChallenge: Story = { ...challengeStory('five', WONTS) };
/** The player who laid WONTS waits for the answer: the same line, no answers to give. */
export const ChallengeAwaitingAnswer: Story = {
  ...challengeStory('double', WONTS, 'white'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const offer = await canvas.findByTestId('game-session-board-offer');
    await expect(offer).toHaveTextContent(
      'waiting to be accepted or challenged'
    );
    await expect(offer).toHaveTextContent('the challenger loses their turn');
    await expect(canvas.queryByTestId('game-session-board-accept')).toBeNull();
  },
};
export const ShortDictionary: Story = {
  loaders: [
    async () => {
      await loadLexicon(SHORT_LEXICON.key);
      return {};
    },
  ],
  render: (args, context) =>
    renderWordTilesTable(
      {
        ...args,
        position: encodePosition({
          ...newPosition(2, SHORT_LEXICON.key, 'r1.short'),
          board: boardWith([{ from: 'i8', letters: 'S' }]),
          bag: 85,
        }),
        hand: rackTileIds('TRAINEE').join(','),
        lexicon: {
          status: 'ready',
          lexicon: requireLexicon(SHORT_LEXICON.key),
        },
      },
      context
    ),
};

function recorded(actions: readonly string[]) {
  const rules = WORD_TILES_RULES[2];
  return rules.moves(rules.replay(actions, actions.length), '', actions);
}

export const WordHistory: Story = {
  args: {
    playedMoves: recorded(['play:g8C.h8A.i8T', 'play:i9O.i10E']),
  },
  parameters: MID_GAME_TABLE,
};
