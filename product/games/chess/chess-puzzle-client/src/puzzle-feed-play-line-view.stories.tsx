import {
  PUZZLE_PLAY_STORY_ARGS,
  PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE,
  type PuzzlePlayStoryArgs,
  renderPuzzlePlayScene,
  STORY_LINE,
  STORY_RESULT,
  withScreenFrame,
} from '@product/game-puzzle-client/puzzle-screen-story.example';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import {
  StoryChessPuzzleBoard,
  withChessPuzzleBoardContext,
} from './chess-puzzle-story.example';
import { SolutionShown as RevealedResult } from './puzzle-feed-play-result-view.stories';

const meta = {
  id: 'screens-puzzle-feed-stage-line',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Stage line',
  component: ChessPuzzleBoard,
  tags: ['autodocs'],
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  render: (args, context) =>
    renderPuzzlePlayScene(args, context, StoryChessPuzzleBoard),
  parameters: {
    appRouter: true,
    controls: { exclude: [...PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE] },
    puzzleScene: {
      fen: STORY_LINE.afterNxe5,
      plies: 3,
      selected: 2,
      lastAction: 'f3e5',
    },
  },
  args: {
    ...PUZZLE_PLAY_STORY_ARGS,
    canGoForward: true,
    correct: true,
    companion: {
      message: 'Yes! The knight takes, and Black grabbed the queen.',
      contextKey: 'after-bxd1',
    },
  },
} satisfies Meta<PuzzlePlayStoryArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Looking back while solving: an earlier move, and the way back to the latest. */
export const WhileSolving: Story = {};

/** A solved puzzle's whole line, on its last move: the next puzzle or a retry. */
export const Solved: Story = {
  args: {
    statusKind: 'solved',
    status: 'solved',
    canGoForward: false,
    correct: false,
    elapsedMs: 41_000,
    companion: { message: "Checkmate! That's Legal's mate." },
    ratingChange: 16,
    result: STORY_RESULT,
  },
  parameters: {
    puzzleScene: {
      fen: STORY_LINE.mate,
      plies: 6,
      selected: 6,
      lastAction: 'c3d5',
    },
  },
};

/** The solution shown, stepped back to the solver's first decision. */
export const SolutionShown: Story = {
  args: {
    ...RevealedResult.args,
    correct: false,
    elapsedMs: 41_000,
    canGoForward: true,
  },
  parameters: {
    puzzleScene: {
      fen: STORY_LINE.start,
      plies: 6,
      selected: 1,
      lastAction: 'g7g6',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('puzzle-feed-summary-rating')
    ).toHaveTextContent('1491');
    await expect(
      canvas.getByTestId('puzzle-feed-summary-delta')
    ).toHaveTextContent('-9');
    await expect(canvas.queryByText(/\d+ streak/)).toBeNull();
  },
};
