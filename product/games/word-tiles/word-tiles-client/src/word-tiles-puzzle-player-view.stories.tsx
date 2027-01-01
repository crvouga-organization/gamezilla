import { Region } from '@platform/ui-semantic-client/semantic-section';
import { DEFAULT_LEXICON_KEY } from '@product/word-tiles-shared/word-tiles-lexicon';
import { evaluatePlacement } from '@product/word-tiles-shared/word-tiles-placement';
import {
  encodePuzzle,
  placementOf,
  rackTileIds,
  type WordTilesPuzzle,
  wordTilesPuzzlePacks,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { INITIAL_RELAY } from '@product/word-tiles-shared/word-tiles-relay';
import { RULESET } from '@product/word-tiles-shared/word-tiles-ruleset';
import { wordTilesSeedPacks } from '@product/word-tiles-shared/word-tiles-seed-packs';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import type { LexiconState } from './use-word-tiles-lexicon';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import { expectBlankTargets } from './word-tiles-blank-geometry.example';
import {
  CAT_AND_TOE,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from './word-tiles-board-view.example';
import { DailyPuzzlesLink } from './word-tiles-daily-puzzles-link';
import { assertClear } from './word-tiles-geometry.example';
import {
  expectPrecisionDefault,
  scrollPuzzleTo,
} from './word-tiles-precision.example';
import { expectPuzzlePlacementContext } from './word-tiles-puzzle-geometry.example';
import { WordTilesPuzzlePlayerView } from './word-tiles-puzzle-player-view';

const PUZZLE: WordTilesPuzzle = {
  ruleset: RULESET.id,
  lexicon: STORY_LEXICON_KEY,
  board: CAT_AND_TOE,
  rack: 'AEST?RN',
  target: 20,
};

const meta = {
  id: 'screens-games-word-tiles-puzzle',
  title: 'Screens/Space/Boards/Word Tiles/Puzzle',
  component: WordTilesPuzzlePlayerView,
  decorators: [
    createJSXDecorator((Story) => (
      <Region purpose="boardEditor">
        <Story />
      </Region>
    )),
  ],
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['onAction', 'lexicon'] },
  },
  args: {
    definition: encodePuzzle(PUZZLE),
    state: JSON.stringify({ v: 1, played: null, score: null }),
    disabled: false,
    lexicon: STORY_LEXICON,
    onAction: fn(),
    onReturnToLibrary: fn(),
    onRetryLexicon: fn(),
  },
} satisfies Meta<typeof WordTilesPuzzlePlayerView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A fresh attempt: the target, the frozen board and the rack. */
export const Ready: Story = {
  play: async ({ canvasElement }) =>
    expectPrecisionDefault(canvasElement, 'word-tiles-puzzle'),
};

/** The last move fell short: its score against the target. */
export const AfterAMove: Story = {
  args: {
    state: JSON.stringify({ v: 1, played: 'play:j9=0', score: 12 }),
  },
};

/**
 * The played move reached the target: the puzzle is solved, the word stays
 * on the board, and the way back to the puzzle library is offered.
 */
export const Solved: Story = {
  args: {
    definition: encodePuzzle({ ...PUZZLE, target: 6 }),
    state: JSON.stringify({ v: 1, played: 'play:j8=2', score: 8 }),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('word-tiles-puzzle-complete')
    ).toHaveTextContent('Puzzle solved');
  },
};

/** The attempt is over: the board shows, but no tile can be placed. */
export const Disabled: Story = { args: { disabled: true } };

/** The word list did not load: retry makes placement available again. */
export const WordListUnavailable: Story = {
  render: (args) => {
    const [lexicon, setLexicon] = createSignal(args.lexicon);
    return (
      <WordTilesPuzzlePlayerView
        definition={args.definition}
        state={args.state}
        disabled={args.disabled}
        onAction={args.onAction}
        pathPreview={args.pathPreview}
        context={args.context}
        onReturnToLibrary={args.onReturnToLibrary}
        lexicon={lexicon()}
        onRetryLexicon={() => setLexicon(STORY_LEXICON)}
      />
    );
  },
  args: {
    lexicon: {
      status: 'unavailable',
      reason: 'Word list enable1.90ef7a729517 is unavailable',
    },
  },
};

/** Retry resolves the unavailable word list without replacing the player. */
export const RetryWordList: Story = {
  ...WordListUnavailable,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole('button', { name: 'Retry word list' })
    );
    await expect(
      page.queryByRole('button', { name: 'Retry word list' })
    ).not.toBeInTheDocument();
    await expect(
      canvas.getByTestId('word-tiles-puzzle-status')
    ).toHaveTextContent('Choose a tile');
    await expect(canvas.getByTestId('word-tiles-puzzle-rack-0')).toBeEnabled();
  },
};

/** A definition this app cannot read offers the real library destination. */
export const Unreadable: Story = {
  args: { definition: '{}' },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'This puzzle cannot be opened.'
    );
    const recovery = canvas.getByRole('button', { name: 'Puzzle library' });
    await expect(recovery).toBeVisible();
    await userEvent.click(recovery);
    await expect(args.onReturnToLibrary).toHaveBeenCalledOnce();
  },
};

/** E and A placed under TOE spell a word the list lacks: the preview says so. */
export const PlaceAWord: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    scrollPuzzleTo(canvasElement, 'i11');
    for (const [tile, cell] of [
      ['17', 'i11'],
      ['0', 'i12'],
    ] as const) {
      await userEvent.click(
        await canvas.findByTestId(`word-tiles-puzzle-rack-${tile}`)
      );
      await userEvent.click(
        await canvas.findByTestId(`word-tiles-puzzle-cell-${cell}`)
      );
    }
    await expect(
      await canvas.findByTestId('word-tiles-puzzle-status')
    ).toHaveTextContent('Not in the word list');
    await expect(canvas.getByRole('alert')).toHaveTextContent('Recall tiles');
    await expect(canvas.getByTestId('word-tiles-puzzle-rack-17')).toBeEnabled();
  },
};

/**
 * S placed after CAT spells CATS, a listed word worth eight: the preview
 * says how many more points the twenty-point target needs.
 */
export const ShortOfTarget: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    scrollPuzzleTo(canvasElement, 'h8');
    await userEvent.click(
      canvas.getByTestId(
        `word-tiles-puzzle-rack-${rackTileIds(PUZZLE.rack)[2]}`
      )
    );
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-cell-j8'));
    await expect(
      await canvas.findByTestId('word-tiles-puzzle-shortfall')
    ).toHaveTextContent('You need 12 more points to reach 20.');
  },
};

async function expectLibraryLayout(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const next = canvas.getByRole('button', { name: 'Puzzle library' });
  await expect(next).toBeVisible();
  const left = canvas
    .getByTestId('word-tiles-puzzle-target')
    .getBoundingClientRect().left;
  await expect(next.getBoundingClientRect().left).toBe(left);
  const board = canvas.getByTestId('word-tiles-puzzle');
  const squares = canvas.getByRole('region', {
    name: 'Scrollable word board',
  });
  await assertClear(squares, false);
  const besideBoard = left >= squares.getBoundingClientRect().right;
  if (besideBoard) {
    await expect(next.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      squares.getBoundingClientRect().right
    );
  } else if (board.getAttribute('data-enlarged') === 'false') {
    const a1 = canvas.getByTestId('word-tiles-puzzle-cell-a1');
    const edge = board.getBoundingClientRect().left === 0 ? a1 : board;
    await expect(edge.getBoundingClientRect().left).toBe(left);
    const j8 = canvas.getByTestId('word-tiles-puzzle-cell-j8');
    if (!j8.lastElementChild) throw new Error('Missing tile value');
    const hidden = getComputedStyle(j8.lastElementChild).display === 'none';
    await expect(hidden).toBe(j8.getBoundingClientRect().width <= 1.55 * 16);
  }
  return next;
}

/** A real placement is scored by the domain evaluator and fed back into the player. */
export const ReachTarget: Story = {
  args: { definition: encodePuzzle({ ...PUZZLE, target: 6 }) },
  render: (args) => {
    const [state, setState] = createSignal(args.state);
    const [lexicon, setLexicon] = createSignal<LexiconState>({
      status: 'unavailable',
      reason: 'offline',
    });
    return (
      <WordTilesPuzzlePlayerView
        definition={args.definition}
        disabled={args.disabled}
        pathPreview={args.pathPreview}
        context={args.context}
        onReturnToLibrary={args.onReturnToLibrary}
        state={state()}
        lexicon={lexicon()}
        onRetryLexicon={() => setLexicon(STORY_LEXICON)}
        onAction={(action) => {
          const placed = placementOf(PUZZLE, action);
          if (placed === null) throw new Error('Invalid puzzle action');
          const result = evaluatePlacement(PUZZLE.board, placed);
          if (!result.ok) throw new Error('Invalid puzzle placement');
          setState(
            JSON.stringify({ v: 1, played: action, score: result.score.total })
          );
        }}
      />
    );
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    scrollPuzzleTo(canvasElement, 'a1');
    await assertClear(canvas.getByTestId('word-tiles-puzzle-cell-a1'));
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-rack-0'));
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-cell-a1'));
    await expect(canvas.getByTestId('word-tiles-puzzle-submit')).toBeDisabled();
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-rack-0'));
    scrollPuzzleTo(canvasElement, 'h8');
    await assertClear(canvas.getByTestId('word-tiles-puzzle-cell-j8'));
    await userEvent.click(
      canvas.getByTestId(
        `word-tiles-puzzle-rack-${rackTileIds(PUZZLE.rack)[2]}`
      )
    );
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-cell-j8'));
    await expect(canvas.getByTestId('word-tiles-puzzle-submit')).toBeDisabled();
    await userEvent.click(
      within(canvasElement.ownerDocument.body).getByRole('button', {
        name: 'Retry word list',
      })
    );
    await expect(
      canvas.getByTestId('word-tiles-puzzle-cell-j8')
    ).toHaveTextContent('S');
    await expect(canvas.getByTestId('word-tiles-puzzle-submit')).toBeEnabled();
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-submit'));
    await expect(
      canvas.getByTestId('word-tiles-puzzle-score')
    ).toHaveTextContent('8 of 6');
    await expect(
      canvas.getByTestId('word-tiles-puzzle-complete')
    ).toHaveTextContent('Puzzle solved');
    await expect(
      canvas.queryByTestId('word-tiles-puzzle-submit')
    ).not.toBeInTheDocument();
    await expect(
      canvas.getByTestId('word-tiles-puzzle-cell-j8')
    ).toHaveAccessibleName(/committed/);
    const next = await expectLibraryLayout(canvasElement);
    await userEvent.click(next);
    await expect(args.onReturnToLibrary).toHaveBeenCalledOnce();
    next.blur();
  },
};

/** Assign a blank on the board and retain its chosen letter. */
export const EnlargedBlank: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expectPuzzlePlacementContext(canvasElement);
    await userEvent.click(
      canvas.getByTestId(
        `word-tiles-puzzle-rack-${rackTileIds(PUZZLE.rack)[4]}`
      )
    );
    await assertClear(canvas.getByTestId('word-tiles-puzzle-cell-j8'));
    await userEvent.click(canvas.getByTestId('word-tiles-puzzle-cell-j8'));
    await expectBlankTargets(canvasElement, 'word-tiles-puzzle');
    await expect(canvas.getByTestId('word-tiles-puzzle-blank-A')).toHaveFocus();
    await userEvent.keyboard('s');
    await expect(canvas.getByTestId('word-tiles-puzzle-cell-j8')).toHaveFocus();
    await expect(
      canvas.getByTestId('word-tiles-puzzle-cell-j8')
    ).toHaveAccessibleName(/blank as S/);
    await expect(canvas.getByTestId('word-tiles-puzzle-submit')).toBeEnabled();
    await expect(
      canvas.getByTestId('word-tiles-puzzle-shortfall')
    ).toHaveTextContent('15 more points');
    await expect(
      canvas.getByTestId('word-tiles-puzzle-bonus')
    ).toHaveTextContent('j8: 3L triples this letter. Blank tiles score 0.');
    await expectPuzzlePlacementContext(canvasElement);
  },
};

function playablePuzzle(packId: string, initial: string): Story {
  return {
    render: (args) => {
      const [state, setState] = createSignal(initial);
      const lexicon = useWordTilesLexicon(() => DEFAULT_LEXICON_KEY);
      const definition =
        wordTilesSeedPacks.find((pack) => pack.id === packId)?.puzzles[0]
          ?.definition ?? '';
      return (
        <WordTilesPuzzlePlayerView
          disabled={args.disabled}
          pathPreview={args.pathPreview}
          context={args.context}
          onReturnToLibrary={args.onReturnToLibrary}
          definition={definition}
          state={state()}
          lexicon={lexicon.state()}
          onRetryLexicon={lexicon.retry}
          onAction={(action) => {
            const next = wordTilesPuzzlePacks.rules.apply(
              definition,
              state(),
              action
            );
            if (next.accepted) setState(next.state);
          }}
        />
      );
    },
  };
}
export const ThreeRackRelay = {
  ...playablePuzzle(wordTilesSeedPacks[0]?.id ?? '', INITIAL_RELAY),
};
export const ThroughTheMiddle = {
  ...playablePuzzle(
    'through-the-middle',
    JSON.stringify({ v: 1, played: null, score: null })
  ),
};
export const TwoLetterPowerPlays = {
  ...playablePuzzle(
    'two-letter-power-plays',
    JSON.stringify({ v: 1, played: null, score: null })
  ),
};

export const DailyPuzzle: Story = {
  render: (args) => (
    <DailyPuzzlesLink disabled={false} library={args.onReturnToLibrary}>
      <WordTilesPuzzlePlayerView
        disabled={args.disabled}
        pathPreview={args.pathPreview}
        context={args.context}
        onReturnToLibrary={args.onReturnToLibrary}
        definition={args.definition}
        state={args.state}
        lexicon={args.lexicon}
        onRetryLexicon={args.onRetryLexicon}
        onAction={args.onAction}
      />
    </DailyPuzzlesLink>
  ),
};
