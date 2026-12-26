import {
  PUZZLE_PLAY_STORY_ARGS,
  PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE,
  type PuzzlePlayStoryArgs,
  renderPuzzlePlayScene,
  STORY_LINE,
  withScreenFrame,
} from '@product/game-puzzle-client/puzzle-screen-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessPuzzleAnnouncement } from './chess-puzzle-announcement';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import {
  StoryChessPuzzleBoard,
  withChessPuzzleBoardContext,
} from './chess-puzzle-story.example';

const meta = {
  id: 'screens-puzzle-feed-stage',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Stage',
  component: ChessPuzzleBoard,
  tags: ['autodocs'],
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  render: (args, context) =>
    renderPuzzlePlayScene(args, context, StoryChessPuzzleBoard),
  parameters: {
    appRouter: true,
    controls: { exclude: [...PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE] },
  },
  args: { ...PUZZLE_PLAY_STORY_ARGS },
} satisfies Meta<PuzzlePlayStoryArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** The solver's turn after the setup move: find the best move for White. */
export const Solving: Story = {};

/** A correct move landed and the opponent replied; the line continues. */
export const CorrectMove: Story = {
  args: {
    companion: {
      message:
        'Yes! The knight takes, and Black grabbed the queen. Keep going.',
      contextKey: 'after-bxd1',
    },
    elapsedMs: 27_000,
    correct: true,
  },
  parameters: {
    puzzleScene: { fen: STORY_LINE.afterBxd1, plies: 3, lastAction: 'g4d1' },
  },
};

/** A wrong move: the better one is named, and an unrated retry is offered. */
export const WrongMove: Story = {
  args: {
    statusKind: 'failed',
    status: 'wrong',
    companion: {
      message:
        'Nxe5 was better. It wins the pawn on e5. Another try is unrated.',
      contextKey: 'wrong',
    },
  },
  parameters: {
    puzzleScene: {
      fen: STORY_LINE.wrong,
      plies: 1,
      lastAction: 'c3d5',
      marks: { wrong: 'd5', hint: null, solution: null },
    },
  },
};

/** The idea, before any hint: no piece is marked, and the next hint's cost is said. */
export const Idea: Story = {
  args: {
    ideaShown: true,
    companion: {
      message:
        'Something bold works here. What would you give up for more? The next hint costs rating and a star.',
      contextKey: 'idea',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Show piece' })
    ).toBeVisible();
  },
};

/** The first hint: the piece to move is marked; the solution is a step away. */
export const Hint: Story = {
  args: {
    hintStage: 'highlight',
    companion: {
      message: 'Look at the knight on f3. What can it take?',
      contextKey: 'hint',
    },
  },
  parameters: {
    puzzleScene: {
      fen: STORY_LINE.start,
      plies: 1,
      lastAction: 'g7g6',
      marks: { wrong: null, hint: 'f3', solution: null },
    },
  },
};

/** A repeat of a puzzle already rated: the status line says it is unrated. */
export const UnratedRepeat: Story = { args: { ratingChange: 'unrated' } };

/** The board is on an earlier move: the one thing to do is to return. */
export const EarlierMove: Story = {
  args: { canGoForward: true, correct: true },
  parameters: {
    puzzleScene: {
      fen: STORY_LINE.start,
      plies: 3,
      selected: 1,
      lastAction: 'g7g6',
    },
  },
};

/** Watching the host solve: the board, the status line and the allowance only. */
export const Spectating: Story = {
  args: {
    spectator: true,
    allowanceLabel: '3 rated puzzles remaining today',
  },
};

/** A long companion line wraps to two lines without moving the board. */
export const LongCompanionLine: Story = {
  args: {
    companion: {
      message:
        'The bishop on g4 pins your knight to the queen, but pins can be broken when the reward is bigger than what you give up — look for the checkmate pattern.',
    },
  },
};

/** The companion is still choosing its words: its bubble waits, the board does not. */
export const CompanionThinking: Story = { args: { companionResolving: true } };

/** The action bar's Hint asks for the first hint. */
export const AskForHint: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('puzzle-feed-action-hint'));
    await expect(args.onHint).toHaveBeenCalled();
  },
};

/** The first wrong move of a rated puzzle: what it cost shows beside the clock. */
export const WrongMoveRated: Story = {
  args: { ...WrongMove.args, ratingChange: -9 },
  parameters: WrongMove.parameters ?? {},
};

/** A miss on a much harder puzzle: the rating is said to stand still. */
export const WrongMoveSameRating: Story = {
  args: { ...WrongMove.args, ratingChange: 0 },
  parameters: WrongMove.parameters ?? {},
};

/** The same position in words, for someone who listens to the board. */
export const Announced: Story = {
  render: (args, context) =>
    renderPuzzlePlayScene(
      {
        ...args,
        overlay: (
          <ChessPuzzleAnnouncement
            status={() => 'solving'}
            moves={() => 'g7g6 f3e5 g4d1 c4f7 e8e7 c3d5'}
            solveIdx={() => 1}
            solverSide={() => 'white'}
            hintStage={() => 'none'}
            fen={() => STORY_LINE.start}
            hintSquare={() => null}
          />
        ),
      },
      context,
      StoryChessPuzzleBoard
    ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        /White to move\. Find the best move/
      )
    ).toBeInTheDocument();
  },
};
