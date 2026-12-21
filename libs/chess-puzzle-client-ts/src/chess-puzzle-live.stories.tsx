import { PuzzlePlayScreen } from '@libs/game-puzzle-client-ts/puzzle-play-screen';
import { PuzzleReviewScreen } from '@libs/game-puzzle-client-ts/puzzle-review-screen';
import {
  STORY_HOST_SOLVING,
  STORY_PUZZLES,
  StoryPuzzleTraining,
  trainingTables,
} from '@libs/game-puzzle-client-ts/puzzle-story-training.example';
import { PuzzleReviewAttr } from '@libs/game-puzzle-shared-ts/puzzle-review-selection';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import { withChessPuzzleBoardContext } from './chess-puzzle-story.example';
import { chessPuzzlesClient } from './chess-puzzles-client';

const [TRAP] = STORY_PUZZLES;

const meta = {
  id: 'screens-games-chess-puzzles-live',
  title: 'Screens/Space/Boards/Chess/Puzzles live',
  component: ChessPuzzleBoard,
  decorators: [withChessPuzzleBoardContext],
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** A guest watches the host solve on the chess board, with the moves suggested so far. */
export const Watching: Story = {
  render: () => (
    <StoryPuzzleTraining
      role="guest"
      state={STORY_HOST_SOLVING}
      tables={trainingTables()}
      client={chessPuzzlesClient}
    >
      {() => <PuzzlePlayScreen />}
    </StoryPuzzleTraining>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        /White to move\. Find the best move/
      )
    ).toBeInTheDocument();
  },
};

/** A finished puzzle stepped through on the chess board. */
export const Reviewing: Story = {
  render: () => (
    <StoryPuzzleTraining
      tables={trainingTables()}
      client={chessPuzzlesClient}
      state={{
        ...PuzzleReviewAttr.selectedReviewPuzzleId(TRAP.id),
        ...PuzzleReviewAttr.selectedReviewSolveIdx(3),
      }}
    >
      {() => <PuzzleReviewScreen />}
    </StoryPuzzleTraining>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Save puzzle' })
    ).toBeEnabled();
  },
};
