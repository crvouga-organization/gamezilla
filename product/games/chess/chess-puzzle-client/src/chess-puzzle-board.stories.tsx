import { IdProvider } from '@platform/uuid-client/solid';
import { START } from '@product/chess-study-client/study-lines';
import {
  PUZZLE_PLAY_STORY_ARGS,
  PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE,
  type PuzzlePlayStoryArgs,
  renderPuzzlePlayScene,
  STORY_LINE,
  STORY_PLIES,
  StoryFeedThemes,
  StoryReview,
  withScreenFrame,
} from '@product/game-puzzle-client/puzzle-screen-story.example';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import {
  assertPuzzleBounds,
  assertStablePuzzleRectangle,
  checkPuzzleFirstRank,
} from './chess-puzzle-bounds.example';
import { chessFeedThemes } from './chess-puzzle-feed-client';
import {
  ChessPuzzleJourney,
  StoryChessPuzzleBoard,
  withChessPreferences,
  withChessPuzzleBoardContext,
} from './chess-puzzle-story.example';
import { ChessStudy } from './chess-study';
import { puzzleRectangle } from './puzzle-rectangle.example';

async function completeChessPuzzle(canvasElement: HTMLElement) {
  const initial = puzzleRectangle(canvasElement);
  await checkPuzzleFirstRank(canvasElement);
  const canvas = within(canvasElement);
  const move = async (name: RegExp, keys: string) => {
    canvas.getByRole('button', { name }).focus();
    await userEvent.keyboard(`{Enter}${keys}{Enter}`);
  };
  await move(/^f3, White knight/, '{ArrowUp}{ArrowUp}{ArrowLeft}');
  await expect(
    canvas.getByRole('button', { name: /^d1, Black bishop/ })
  ).toBeVisible();
  await move(
    /^c4, White bishop/,
    '{ArrowUp}{ArrowUp}{ArrowUp}{ArrowRight}{ArrowRight}{ArrowRight}'
  );
  await expect(
    canvas.getByRole('button', { name: /^e7, Black king/ })
  ).toBeVisible();
  await move(/^c3, White knight/, '{ArrowUp}{ArrowUp}{ArrowRight}');
  await expect(await canvas.findByText('Puzzle solved!')).toBeVisible();
  await assertStablePuzzleRectangle(canvasElement, initial, 'solved');
  await expect(canvas.getByText('Checkmate. Puzzle solved.')).toBeVisible();
  await expect(
    canvas.getByRole('button', { name: /^d5, White knight/ })
  ).toBeVisible();
}

async function recoverChessPuzzle(canvasElement: HTMLElement) {
  const initial = puzzleRectangle(canvasElement);
  await checkPuzzleFirstRank(canvasElement);
  const canvas = within(canvasElement);
  canvas.getByRole('button', { name: /^c3, White knight/ }).focus();
  await userEvent.keyboard('{Enter}{ArrowUp}{ArrowUp}{ArrowRight}{Enter}');
  await assertStablePuzzleRectangle(canvasElement, initial, 'wrong-move');
  await expect(
    canvas.getByText('Nxe5 was better. Another try is unrated.')
  ).toBeVisible();
  await expect(
    canvas.getByRole('button', { name: /^d5, White knight/ })
  ).toBeVisible();
  await userEvent.click(canvas.getByRole('button', { name: /Try again/i }));
  await assertStablePuzzleRectangle(canvasElement, initial, 'retry');
  await expect(
    canvas.getByRole('button', { name: /^c3, White knight/ })
  ).toBeVisible();
  await assertPuzzleBounds(canvasElement);
  await userEvent.click(canvas.getByRole('button', { name: /^Hint$/i }));
  await assertPuzzleBounds(canvasElement);
  await expect(
    canvas.getByRole('button', {
      name: /f3, White knight, Hint: move this piece/,
    })
  ).toBeVisible();
  await completeChessPuzzle(canvasElement);
}

function viewOverride(value: unknown): Partial<PuzzlePlayStoryArgs> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return {};
  return value;
}

const meta = {
  id: 'screens-games-chess-puzzle',
  title: 'Screens/Space/Boards/Chess/Puzzle',
  component: ChessPuzzleBoard,
  tags: ['autodocs'],
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  render: (_args, context) =>
    renderPuzzlePlayScene(
      {
        ...PUZZLE_PLAY_STORY_ARGS,
        ...viewOverride(context.parameters['view']),
      },
      context,
      StoryChessPuzzleBoard
    ),
  parameters: {
    appRouter: true,
    controls: {
      disable: true,
      exclude: [...PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE],
    },
  },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** The solver's turn after the setup move: find the best move for White. */
export const Solving: Story = {
  play: async ({ canvasElement }) => checkPuzzleFirstRank(canvasElement),
};

/** The board with coordinates, last-move marks and legal-move hints turned off in the game's settings. */
export const QuietBoard: Story = {
  decorators: [
    withChessPreferences({
      coordinates: false,
      lastMove: false,
      legalMoves: false,
    }),
  ],
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('svg text')).toHaveLength(0)
    );
    await expect(
      within(canvasElement).getByRole('button', { name: /^e1, White king/ })
    ).toBeVisible();
  },
};

/** The first hint: the knight to move is marked on chess's board. */
export const Hint: Story = {
  play: async ({ canvasElement }) => checkPuzzleFirstRank(canvasElement),
  parameters: {
    view: {
      hintStage: 'highlight',
      companion: {
        message: 'Look at the knight on f3. What can it take?',
        contextKey: 'hint',
      },
    },
    puzzleScene: {
      fen: STORY_LINE.start,
      plies: 1,
      lastAction: 'g7g6',
      marks: { wrong: null, hint: 'f3', solution: null },
    },
  },
};

/** The solution shown as an arrow on chess's board, where the line is stepped through. */
export const SolutionShown: Story = {
  play: async ({ canvasElement }) => {
    await assertPuzzleBounds(canvasElement);
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('puzzle-feed-status-label')
    ).toHaveTextContent('Solution shown');
    await expect(canvas.queryByText('Failed')).toBeNull();
    await expect(
      canvas.getByRole('button', {
        name: /f3, White knight, Solution: move from f3 to e5/,
      })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', {
        name: /e5, Black pawn, Solution destination: e5/,
      })
    ).toBeVisible();
  },
  parameters: {
    view: {
      statusKind: 'failed',
      status: 'revealed',
      hintStage: 'solution',
      companion: { message: 'Knight takes e5, even with the queen pinned.' },
    },
    puzzleScene: {
      fen: STORY_LINE.start,
      plies: 1,
      lastAction: 'g7g6',
      marks: { wrong: null, hint: null, solution: { from: 'f3', to: 'e5' } },
    },
  },
};

/** Complete the recorded mating line through the real board's keyboard input. */
export const SolveJourney: Story = {
  render: () => <ChessPuzzleJourney />,
  play: async ({ canvasElement }) => completeChessPuzzle(canvasElement),
};

/** A wrong move remains visible until Retry restores the position, then solve. */
export const WrongMoveRecovery: Story = {
  render: () => <ChessPuzzleJourney />,
  play: async ({ canvasElement }) => recoverChessPuzzle(canvasElement),
};

/** Expanded help must leave every piece reachable before any board input. */
export const KeyboardHelp: Story = {
  play: async ({ canvasElement }) => {
    await assertPuzzleBounds(canvasElement);
    const canvas = within(canvasElement);
    if ((canvasElement.ownerDocument.defaultView?.innerWidth ?? 1024) < 768) {
      await expect(canvas.queryByText('Keyboard controls')).toBeNull();
      return;
    }
    const initial = puzzleRectangle(canvasElement);
    const help = await canvas.findByRole('button', {
      name: 'Keyboard controls',
    });
    await expect(help).toBeVisible();
    await userEvent.click(help);
    await assertStablePuzzleRectangle(canvasElement, initial, 'keyboard-help');
    await assertPuzzleBounds(canvasElement);
    await expect(
      canvas.getByText('Arrows to move, Enter to choose, Escape to cancel.')
    ).toBeVisible();
  },
};

export const StudyAnalysis: Story = {
  decorators: [withChessPreferences({})],
  render: () => <ChessStudy position={START} onExit={() => undefined} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByTestId('study-lines'));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show engine' })
    );
    await waitFor(async () => {
      await expect(canvas.getByText(/White’s perspective/)).toBeVisible();
      await expect(
        canvas.getByRole('img', { name: /Evaluation from White’s perspective/ })
      ).toBeVisible();
      await expect(
        canvas.getAllByRole('button', { name: /^[+−-]?\d+\.\d+ ·/ })
      ).toHaveLength(2);
    });
  },
};

export const TimedPractice: Story = {
  decorators: [withChessPreferences({})],
  render: () => <ChessStudy position={START} onExit={() => undefined} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByTestId('study-lines'));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Three-minute rush' })
    );
    const knight = await canvas.findByRole('button', {
      name: /^d5, White knight/,
    });
    knight.focus();
    await userEvent.keyboard('{Enter}{ArrowUp}{ArrowUp}{ArrowRight}{Enter}');
    await expect(await canvas.findByText(/Opponent replying/)).toBeVisible();
    canvasElement.dispatchEvent(
      new CustomEvent('advance-story-time', { detail: 180000 })
    );
    await expect(await canvas.findByText('Time’s up')).toBeVisible();
    await expect(canvas.getByText(/Solved 0 · Streak 0/)).toBeVisible();
  },
};

export const Chess960: Story = {
  decorators: [withChessPreferences({})],
  render: () => <ChessStudy position={START} onExit={() => undefined} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const press = async (name: string) =>
      userEvent.click(await canvas.findByRole('button', { name }));
    await userEvent.click(await canvas.findByTestId('study-lines'));
    const pressTool = async (name: string) => {
      if (!canvas.queryByRole('button', { name })) await press('More');
      await press(name);
    };
    await press('Set up Chess960');
    await press('Start Chess960');
    await pressTool('Castle kingside');
    await expect(
      await canvas.findByRole('button', { name: /^g1, White king/ })
    ).toBeVisible();
    await pressTool('Undo move');
    await expect(
      await canvas.findByRole('button', { name: /^f1, White king/ })
    ).toBeVisible();
  },
};

export const TacticResults: Story = {
  decorators: [withChessPreferences({})],
  render: () => <ChessStudy onExit={() => undefined} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByRole('button', { name: 'Hint' }));
    await userEvent.click(await canvas.findByTestId('study-lines'));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Tactic results' })
    );
    await expect(
      await canvas.findByRole('button', { name: /Royal fork · 0\/1/ })
    ).toBeVisible();
  },
};

export const StudyBot: Story = {
  decorators: [withChessPreferences({})],
  render: () => (
    <IdProvider createId={() => 'study-bot'} random={() => 0.5}>
      <ChessStudy position={START} onExit={() => undefined} />
    </IdProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const press = async (name: string) =>
      userEvent.click(await canvas.findByRole('button', { name }));
    if (!canvas.queryByRole('button', { name: 'Play from here' })) {
      await press('More');
    }
    await press('Play from here');
    await press('Play as White');
    const pawn = await canvas.findByRole('button', { name: /^e2, White pawn/ });
    pawn.focus();
    await userEvent.keyboard('{Enter}{ArrowUp}{ArrowUp}{Enter}');
    await expect(await canvas.findByText(/Opponent replying/)).toBeVisible();
    canvasElement.dispatchEvent(
      new CustomEvent('advance-story-time', { detail: 500 })
    );
    await expect(await canvas.findByText(/Your move/)).toBeVisible();
    await expect(
      await canvas.findByRole('button', { name: /^e5, Black pawn/ })
    ).toBeVisible();
    await press('Take back');
    await press('Switch to Counterplay');
    await expect(
      await canvas.findByRole('button', { name: 'Switch to Classical' })
    ).toBeVisible();
    await expect(
      await canvas.findByRole('button', { name: /^e2, White pawn/ })
    ).toBeVisible();
  },
};

export const OpeningDrills: Story = {
  render: () => <StoryFeedThemes themes={chessFeedThemes} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Any theme'));
    const field = await canvas.findByPlaceholderText('Search themes…');
    await userEvent.type(field, 'Sicilian');
    await userEvent.click(
      await canvas.findByText('Opening · Sicilian Defense')
    );
    await userEvent.clear(field);
    await userEvent.type(field, 'fork');
    await userEvent.click(await canvas.findByText('Fork'));
    await userEvent.clear(field);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Themes' })
    );
    const summary = await canvas.findByText('2 chosen');
    await expect(summary).toBeVisible();
    await userEvent.click(summary);
    await expect(
      await canvas.findByPlaceholderText('Search themes…')
    ).toBeVisible();
  },
};

/** A theme search that matches nothing says so under the field. */
export const NoMatchingThemes: Story = {
  render: () => <StoryFeedThemes themes={chessFeedThemes} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Any theme'));
    await userEvent.type(
      await canvas.findByPlaceholderText('Search themes…'),
      'stalemate trick'
    );
    await expect(await canvas.findByText('No matching themes')).toBeVisible();
  },
};

/** A finished puzzle stepped through on the chess board: read-only, one move at a time. */
export const Reviewing: Story = {
  render: () => (
    <StoryReview
      plies={STORY_PLIES}
      selectedSolveIdx={3}
      board={() => (
        <ChessPuzzleBoard
          mode="review"
          position={STORY_LINE.afterBxd1}
          orientation="white"
          interactive={false}
          sound={false}
          syncKey={3}
          onAction={() => undefined}
          testId="puzzle-feed-review-board"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          progression="jump"
          marks={{ wrong: null, hint: null, solution: null }}
          suggestions={[]}
          lastAction="g4d1"
        />
      )}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', {
        name: /^d1, Black bishop/,
      })
    ).toBeVisible();
  },
};
