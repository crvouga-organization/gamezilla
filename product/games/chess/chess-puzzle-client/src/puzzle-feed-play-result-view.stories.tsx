import { present } from '@platform/assert-shared/present';
import {
  PUZZLE_PLAY_STORY_ARGS,
  PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE,
  type PuzzlePlayStoryArgs,
  type PuzzleScene,
  renderPuzzlePlayScene,
  STORY_LINE,
  STORY_NO_RESULT,
  STORY_RESULT,
  STORY_SOLVED,
  withScreenFrame,
} from '@product/game-puzzle-client/puzzle-screen-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import {
  StoryChessPuzzleBoard,
  withChessPuzzleBoardContext,
} from './chess-puzzle-story.example';

const WHOLE_LINE: PuzzleScene = {
  fen: STORY_LINE.mate,
  plies: 6,
  lastAction: 'c3d5',
};

const meta = {
  id: 'screens-puzzle-feed-result',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Result',
  component: ChessPuzzleBoard,
  tags: ['autodocs'],
  decorators: [withScreenFrame, withChessPuzzleBoardContext],
  render: (args, context) =>
    renderPuzzlePlayScene(args, context, StoryChessPuzzleBoard),
  parameters: {
    appRouter: true,
    controls: { exclude: [...PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE] },
    puzzleScene: WHOLE_LINE,
  },
  args: {
    ...PUZZLE_PLAY_STORY_ARGS,
    statusKind: 'solved',
    status: 'solved',
    elapsedMs: 41_000,
    companion: { message: "Checkmate! That's Legal's mate." },
    ratingChange: 16,
    result: STORY_RESULT,
  },
} satisfies Meta<PuzzlePlayStoryArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Solved: the rating it earned, the streak, and the next puzzle. */
export const Solved: Story = {};

/** Solved after a wrong move: the board is solved, the attempt failed. */
export const Failed: Story = {
  args: {
    ratingChange: -9,
    companion: {
      message: "You found Legal's mate after a slip.",
    },
    result: {
      ...STORY_RESULT,
      completion: {
        ...STORY_SOLVED,
        outcome: 'failed',
        ratingAfter: 1491,
        delta: -9,
        streak: 0,
      },
      displayRating: 1491,
    },
  },
};

/** Failed on a much harder puzzle: the rating stands still, never up. */
export const FailedSameRating: Story = {
  args: {
    ...Failed.args,
    ratingChange: 0,
    result: {
      ...STORY_RESULT,
      completion: {
        ...STORY_SOLVED,
        outcome: 'failed',
        ratingAfter: 1500,
        delta: 0,
        streak: 0,
      },
      displayRating: 1500,
    },
  },
};

/** The solution was shown: the attempt failed, the line is a row away. */
export const SolutionShown: Story = {
  args: {
    ...Failed.args,
    statusKind: 'failed',
    status: 'revealed',
    hintStage: 'solution',
    companion: { message: 'The knight had to take on e5 first.' },
  },
};

/** Skipped: no rated outcome, the puzzle's own facts, and the next puzzle. */
export const Skipped: Story = {
  args: {
    companion: { message: "Skipped. The answer was Legal's mate." },
    statusKind: 'skipped',
    status: 'skipped',
    ratingChange: null,
    result: STORY_NO_RESULT,
  },
};

/** A repeat of a puzzle already rated: played again, never re-rated. */
export const Unrated: Story = {
  args: {
    ratingChange: 'unrated',
    result: {
      ...STORY_RESULT,
      completion: {
        ...STORY_SOLVED,
        delta: 0,
        ratingAfter: 1500,
        rated: false,
      },
      displayRating: 1500,
    },
  },
};

/** A new player's rating still carries its "?" marker. */
export const Provisional: Story = {
  args: { result: { ...STORY_RESULT, provisional: true } },
};

/** A puzzle with many themes: each a chip of its own, wrapping in the panel. */
export const ManyThemes: Story = {
  args: {
    result: {
      ...STORY_RESULT,
      themes: [
        'mate',
        'opening',
        'sacrifice',
        'fork',
        'pin',
        'middlegame',
        'kingsideAttack',
        'veryLong',
      ],
    },
  },
};

/** The one filled command asks for the next puzzle. */
export const NextPuzzle: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('puzzle-feed-summary-next')
    );
    await expect(args.onNext).toHaveBeenCalled();
  },
};

/** Retry and Share are the quieter commands beside it. */
export const RetryAndShare: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('puzzle-feed-action-retry')
    );
    await expect(args.onRetry).toHaveBeenCalled();
    const page = within(canvasElement.ownerDocument.body);
    const more = canvas.queryByTestId('game-session-commands');
    if (
      more !== null &&
      canvas.queryByTestId('puzzle-feed-share-link') === null
    )
      await userEvent.click(more);
    await userEvent.click(await page.findByTestId('puzzle-feed-share-link'));
    await expect(args.share?.onShare).toHaveBeenCalled();
  },
};

/** Solved with one hint: its stars stand beside the rating it earned. */
export const SolvedWithStars: Story = {
  args: {
    result: { ...STORY_RESULT, completion: { ...STORY_SOLVED, stars: 2 } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const mate = await canvas.findByTestId('puzzle-feed-move-ply-5');
    await expect(mate).toHaveAttribute('aria-pressed', 'true');
    const strip = canvas
      .getByTestId('puzzle-feed-move-history')
      .getBoundingClientRect();
    const move = mate.getBoundingClientRect();
    await expect(move.left).toBeGreaterThanOrEqual(strip.left - 1);
    await expect(move.right).toBeLessThanOrEqual(strip.right + 1);

    const delta = canvas.getByTestId('puzzle-feed-summary-delta');
    const heading = present(
      delta.closest('[data-game-heading]'),
      'Puzzle result heading'
    ).getBoundingClientRect();
    const streak = present(
      canvas.getByText('3 streak').parentElement,
      'Puzzle streak'
    ).getBoundingClientRect();
    await expect(delta.getBoundingClientRect().right).toBeLessThanOrEqual(
      streak.left
    );
    await expect(streak.right).toBeLessThanOrEqual(heading.right + 1);
    await expect(streak.bottom).toBeLessThanOrEqual(heading.bottom + 1);

    for (const more of canvas.queryAllByRole('button', { name: 'More' })) {
      const label = canvasElement.ownerDocument.createRange();
      label.selectNodeContents(within(more).getByText('More'));
      await expect(label.getClientRects()).toHaveLength(1);
    }
  },
};
