import {
  StoryPuzzleReviewing,
  StoryPuzzleWatching,
} from '@libs/game-puzzle-client-ts/puzzle-live-story.example';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import { withChessPuzzleBoardContext } from './chess-puzzle-story.example';
import { chessPuzzlesClient } from './chess-puzzles-client';

const meta = {
  id: 'screens-games-chess-puzzles-live',
  title: 'Screens/Space/Boards/Chess/Puzzles live',
  component: ChessPuzzleBoard,
  decorators: [withChessPuzzleBoardContext],
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
    storyRoute: {
      pathname: '/chess/puzzle/story-puzzle',
      tab: false,
      spaceBody: false,
    },
  },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** A guest watches the host solve on the chess board, with the moves suggested so far. */
export const Watching: Story = {
  render: () => <StoryPuzzleWatching client={chessPuzzlesClient} />,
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
  render: () => <StoryPuzzleReviewing client={chessPuzzlesClient} />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Save puzzle' })
    ).toBeEnabled();
  },
};
