import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import {
  type CompanionReviewStoryArgs,
  renderCompanionReview,
} from '@product/game-session-client/companion-review-story.example';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
} from '@product/game-session-client/game-frame-table.example';
import { parseProposal } from '@product/word-tiles-shared/word-tiles-action';
import { cellName } from '@product/word-tiles-shared/word-tiles-board';
import { chooseWordTilesProposal } from '@product/word-tiles-shared/word-tiles-bot';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
  requireLexicon,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import { newPosition } from '@product/word-tiles-shared/word-tiles-position';
import { WORD_TILES_RULES } from '@product/word-tiles-shared/word-tiles-rules';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { WordTilesBoardView } from './word-tiles-board-view';
import { STORY_LEXICON } from './word-tiles-board-view.example';
import { wordTilesGameClient } from './word-tiles-game-client';
import { wordTilesCompanion } from './word-tiles-review';
import { renderWordTilesTable } from './word-tiles-table.example';

function recorded(actions: readonly string[]) {
  const rules = WORD_TILES_RULES[2];
  return rules.moves(rules.replay(actions, actions.length), '', actions);
}

const REVIEW_ACTIONS = [
  'play:g8Z.h8O.i8O',
  'play:i9N.i10E',
  'play:d10T.e10R.f10A.g10I.h10N.j10E.k10S',
] as const;

const REVIEW_MOVES = WORD_TILES_RULES[2].moves(
  WORD_TILES_RULES[2].replay(REVIEW_ACTIONS, REVIEW_ACTIONS.length),
  REVIEW_ACTIONS.join(' '),
  REVIEW_ACTIONS
);

const REVIEW_GAME = {
  outcome: null,
  presentation: {
    ...wordTilesGameClient.presentation,
    id: WORD_TILES_RULES[2].id,
  },
  companion: wordTilesCompanion,
  moves: REVIEW_MOVES,
  board: (shown: {
    readonly position: string;
    readonly lastAction: string | null;
    readonly suggested: string | null;
  }) => (
    <WordTilesBoardView
      position={shown.position}
      replay
      lastAction={shown.lastAction}
      suggested={shown.suggested}
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      onAction={() => undefined}
      testId="game-replay-board"
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      lexicon={{
        status: 'ready',
        lexicon: requireLexicon(DEFAULT_LEXICON_KEY),
      }}
      onRetryLexicon={() => undefined}
      random={() => 0.5}
    />
  ),
};

const meta = {
  component: WordTilesBoardView,
  id: 'screens-games-word-tiles-review',
  title: 'Screens/Space/Boards/Word Tiles/Review',
  parameters: { appRouter: true },
  loaders: [
    async () => {
      await loadLexicon(DEFAULT_LEXICON_KEY);
      return {};
    },
  ],
} satisfies Meta;
export default meta;

/** Post-game review report with accuracy score, move grades, and turning moments. */
export const ReviewReport: StoryObj<CompanionReviewStoryArgs> = {
  args: { ply: 3, report: true },
  render: (args) => renderCompanionReview(REVIEW_GAME, args),
};

/** Step-by-step post-game analysis highlighting a 7-tile bonus play. */
export const ReviewBingoTurn: StoryObj<CompanionReviewStoryArgs> = {
  args: { ply: 3, report: false },
  render: (args) => renderCompanionReview(REVIEW_GAME, args),
};

/** Step-by-step analysis of turn 1 showing missed bonus placement with the same tiles. */
export const ReviewMissedBonus: StoryObj<CompanionReviewStoryArgs> = {
  args: { ply: 1, report: false },
  render: (args) => renderCompanionReview(REVIEW_GAME, args),
};

const VALUE = asKeyword('ui.prefs/value');
const START_POSITION = WORD_TILES_RULES[2].initial();
const CAT_RACK = '11,0,82,98,25,77,69';

/** Live word strength meter enabled: compares the candidate against the strongest play on your rack. */
export const WordStrengthMeter: StoryObj = {
  parameters: {
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: { turn: 'white' } satisfies GameTableStory,
  },
  render: (_args, context) => {
    const kv = new KvImplInMemory();
    void kv.put(asKeyword('ui.prefs/game-word-tiles-word-strength'), {
      [VALUE]: true,
    });
    return (
      <KvProvider value={kv}>
        {renderWordTilesTable(
          {
            ...boardArgs(START_POSITION, { interactive: true, hand: CAT_RACK }),
            lexicon: STORY_LEXICON,
            onRetryLexicon: fn(),
            random: () => 0.5,
          },
          context
        )}
      </KvProvider>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const [tile, cell] of [
      ['11', 'g8'],
      ['0', 'h8'],
      ['82', 'i8'],
    ] as const) {
      await userEvent.click(
        await canvas.findByTestId(`game-session-board-rack-${tile}`)
      );
      await userEvent.click(
        await canvas.findByTestId(`game-session-board-cell-${cell}`)
      );
    }
    await expect(
      await canvas.findByTestId('game-session-board-status')
    ).toHaveTextContent(/CAT 5 × 2 = 10 points.*best found/);
  },
};

const BOT_HAND = '76,90,91,92,93,69,31';

export const HardBotExchange: StoryObj = {
  parameters: { table: { turn: 'white' } satisfies GameTableStory },
  render: (_args, context) =>
    renderWordTilesTable(
      {
        ...boardArgs(START_POSITION, { interactive: true, hand: BOT_HAND }),
        lexicon: STORY_LEXICON,
        onRetryLexicon: fn(),
        random: () => 0.5,
      },
      context
    ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const decision = parseProposal(
      chooseWordTilesProposal({
        lexicon: await loadLexicon(DEFAULT_LEXICON_KEY),
        position: newPosition(2, DEFAULT_LEXICON_KEY),
        difficulty: 'hard',
        hand: BOT_HAND,
        random: () => 0.5,
      }) ?? ''
    );
    if (decision?.kind !== 'exchange') throw new Error('Expected an exchange');
    await expect(decision.tiles).toEqual([90, 91, 92, 93, 69, 31]);
    for (const id of [
      'more',
      'exchange',
      ...decision.tiles.map((tile) => `rack-${tile}`),
    ]) {
      await userEvent.click(
        await canvas.findByTestId('game-session-board-' + id)
      );
    }
    await expect(
      canvas.getByTestId('game-session-board-exchange-confirm')
    ).toBeEnabled();
  },
};

export const MissedBingo: StoryObj<CompanionReviewStoryArgs> = {
  args: { ply: 1, report: false },
  render: (args) =>
    renderCompanionReview(
      {
        ...REVIEW_GAME,
        companion: {
          ...wordTilesCompanion,
          review: (request) =>
            wordTilesCompanion.review({
              ...request,
              privateHand: '1,2|0|RETAINS',
            }),
        },
        moves: recorded(['play:g8R.h8A.i8T', 'pass']),
      },
      args
    ),
};

const PRACTICE_HAND = '11,0,82,24,65,18,77';
export const EasyOpening: StoryObj = {
  parameters: { table: { turn: 'white' } satisfies GameTableStory },
  render: (_args, context) =>
    renderWordTilesTable(
      {
        ...boardArgs(START_POSITION, {
          interactive: true,
          hand: PRACTICE_HAND,
        }),
        lexicon: {
          status: 'ready',
          lexicon: requireLexicon(DEFAULT_LEXICON_KEY),
        },
        onRetryLexicon: fn(),
        random: () => 0.5,
      },
      context
    ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const decision = parseProposal(
      chooseWordTilesProposal({
        lexicon: requireLexicon(DEFAULT_LEXICON_KEY),
        position: newPosition(2, DEFAULT_LEXICON_KEY),
        difficulty: 'easy',
        hand: PRACTICE_HAND,
        random: () => 0.5,
      }) ?? ''
    );
    if (decision?.kind !== 'place') throw new Error('Expected an opening word');
    for (const tile of decision.tiles) {
      await userEvent.click(
        await canvas.findByTestId(
          'game-session-board-rack-' + String(tile.tile)
        )
      );
      await userEvent.click(
        await canvas.findByTestId(
          'game-session-board-cell-' + cellName(tile.cell)
        )
      );
    }
    await expect(
      canvas.getByTestId('game-session-board-status')
    ).toHaveTextContent('CEASE');
  },
};

/** The missed bonus drilled: the same seven tiles to place again, with Reset drill and the way back. */
export const ReplayBonusDrill: StoryObj<CompanionReviewStoryArgs> = {
  ...MissedBingo,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('companion-review-best'));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Replay seven-tile bonus' })
    );
    const reset = await canvas.findByRole('button', { name: 'Reset drill' });
    await expect(reset).toBeVisible();
    await userEvent.click(
      await canvas.findByTestId('word-tiles-puzzle-rack-0')
    );
    const center = () => canvas.findByTestId('word-tiles-puzzle-cell-h8');
    await userEvent.click(await center());
    await expect(await center()).toHaveAttribute('data-state', 'tentative');
    await userEvent.click(reset);
    await expect(await center()).toHaveAttribute('data-state', 'empty');
    await expect(canvas.getByTestId('word-tiles-puzzle-recall')).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: 'Back to review' })
    ).toBeVisible();
  },
};

const SETTLED_GAME = [
  'play:g8T.h8A.i8X',
  'play:i9I.i10S',
  'pass',
  'pass',
  'pass',
  'pass',
  'pass',
  'pass;end:9,9',
];

const SETTLED_WITH_BONUS = [...REVIEW_ACTIONS, ...SETTLED_GAME.slice(2)];
const ACCEPTED_PLAYS = [
  'play:h8W.i8N',
  'accept',
  'play:g8O',
  'accept',
  ...SETTLED_GAME.slice(2),
].map((action) => `r1.double~${action}`);

function settledGame(
  actions: readonly string[] = SETTLED_GAME
): NonNullable<StoryObj['render']> {
  return (_args, context) =>
    renderWordTilesTable(
      {
        ...boardArgs(WORD_TILES_RULES[2].replay(actions, actions.length)),
        playedMoves: recorded(actions),
        completedReplay: true,
        lexicon: {
          status: 'ready',
          lexicon: requireLexicon(DEFAULT_LEXICON_KEY),
        },
        onRetryLexicon: fn(),
        random: () => 0.5,
      },
      context
    );
}

const SETTLED_TABLE = {
  table: {
    ending: { winner: 'white', reason: 'six scoreless turns' },
    moves: ['TAX g8 20', 'XIS i9 11'],
  } satisfies GameTableStory,
};

async function openScoringPlays(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByTestId('game-result-close'));
  await userEvent.click(
    await page.findByTestId('game-session-board-review-scoring')
  );
  return within(await page.findByRole('dialog', { name: 'Scoring plays' }));
}

/** Scoring plays: the best play first, how its points add up, and the board without it. */
export const ScoringPlays: StoryObj = {
  parameters: SETTLED_TABLE,
  render: (args, context) => settledGame()(args, context),
  play: async ({ canvasElement }) => {
    const dialog = await openScoringPlays(canvasElement);
    await expect(dialog.getByText(/^Turn 1 · .* · 20 points/)).toBeVisible();
    await userEvent.click(
      dialog.getByRole('button', { name: 'Show board before play' })
    );
    await expect(
      dialog.getByTestId('game-session-board-review-cell-g8')
    ).toHaveAttribute('data-state', 'empty');
    await expect(dialog.getByRole('button', { name: 'Next' })).toBeEnabled();
  },
};

/** WN was allowed to stand. Its recorded score remains visible and OWN can be practised. */
export const AcceptedUnlistedPlay: StoryObj = {
  parameters: {
    table: {
      ...SETTLED_TABLE.table,
      moves: recorded(ACCEPTED_PLAYS).map((move) => move.label),
    } satisfies GameTableStory,
  },
  render: (args, context) => settledGame(ACCEPTED_PLAYS)(args, context),
  play: async ({ canvasElement }) => {
    const dialog = await openScoringPlays(canvasElement);
    await expect(
      dialog.getByText(/word list doesn't include WN/)
    ).toBeVisible();
    const practice = { name: 'Try another play' };
    await expect(dialog.queryByRole('button', practice)).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Next' }));
    await expect(dialog.getByRole('button', practice)).toBeEnabled();
    await userEvent.click(dialog.getByRole('button', { name: 'Previous' }));
  },
};

/** The best play used all seven tiles: the bonus is its own line in how the points add up. */
export const SevenTileScoringPlay: StoryObj = {
  parameters: {
    table: {
      ...SETTLED_TABLE.table,
      moves: recorded(SETTLED_WITH_BONUS).map((move) => move.label),
    } satisfies GameTableStory,
  },
  render: (args, context) => settledGame(SETTLED_WITH_BONUS)(args, context),
  play: async ({ canvasElement }) => {
    const dialog = await openScoringPlays(canvasElement);
    await expect(dialog.getByText('All seven tiles · +50')).toBeVisible();
  },
};

/** Try another play: the same tiles, moved one square, beat the score that was played. */
export const BeatTheScoringPlay: StoryObj = {
  parameters: SETTLED_TABLE,
  render: (args, context) => settledGame()(args, context),
  play: async ({ canvasElement }) => {
    const dialog = await openScoringPlays(canvasElement);
    await userEvent.click(
      dialog.getByRole('button', { name: 'Try another play' })
    );
    for (const [tile, cell] of [
      ['80', 'h8'],
      ['0', 'i8'],
      ['94', 'j8'],
    ] as const) {
      await userEvent.click(
        await dialog.findByTestId(`game-session-board-practice-rack-${tile}`)
      );
      await userEvent.click(
        dialog.getByTestId(`game-session-board-practice-cell-${cell}`)
      );
    }
    await expect(
      dialog.getByText(/You beat the original by 32 points/)
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Recall tiles' })
    ).toBeEnabled();
  },
};
