import { present } from '@platform/assert-shared/present';
import { withChessPreferences } from '@product/chess-puzzle-client/chess-puzzle-story.example';
import type { CompanionReviewStoryArgs as Args } from '@product/game-session-client/companion-review-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { withChessBoardContext } from './chess-board-story.example';
import {
  ChessPhaseStory,
  ChessResultStory,
  ChessReviewStory,
} from './chess-companion-demo.example';
import { ChessGameBoard } from './chess-game-presentation';

const meta: Meta<Args> = {
  id: 'screens-games-chess-review',
  title: 'Screens/Space/Companion/Game review',
  component: ChessGameBoard,
  render: (args) => (
    <ChessReviewStory ply={args.ply} read={args.read} report={args.report} />
  ),
  tags: ['autodocs', 'viewport-native-height'],
  decorators: [withChessBoardContext, withChessPreferences({})],
  parameters: { appRouter: true },
  args: { ply: 13, report: false },
};
export default meta;
type Story = StoryObj<Args>;

/** The review opens on the companion's report: the story of the game, where it turned, and every grade. */
export const Report: Story = { args: { report: true } };

/** The companion is still reading the game; the report fills in as it goes. */
export const Reading: Story = { args: { report: true, read: 6 } };

/** Before the first move. */
export const Start: Story = { args: { ply: 0 } };

/** A book move, named by its opening. */
export const BookMove: Story = {
  args: { ply: 4 },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText(/C41 ·/)).toBeVisible();
  },
};

/** A slip, with what was better. */
export const Slip: Story = {
  args: { ply: 10 },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(/6\. Bxf7\+ Ke7 7\. Nd5#/)
    ).toBeVisible();
  },
};

/** A brilliant move. */
export const Brilliant: Story = {
  args: { ply: 9 },
  play: async ({ canvasElement }) => {
    const speed = await within(canvasElement).findByTestId(
      'game-history-review-speed'
    );
    const controls = present(
      speed.closest('[data-game-slot="controls"]'),
      'Review commands'
    );
    await expect(controls.scrollHeight).toBeLessThanOrEqual(
      controls.clientHeight + 1
    );
  },
};

/** The last move of the game. */
export const FinalMove: Story = { args: { ply: 13 } };

/** The better move, drawn on the board before the one that was played. */
export const BetterMove: Story = {
  args: { ply: 10 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('companion-review-best'));
    await expect(
      await canvas.findByText(/Here, \S+ was stronger\./)
    ).toBeInTheDocument();
  },
};

/** The game has just ended: the companion's word on it is on the result card. */
export const Result: Story = {
  render: () => <ChessResultStory />,
};

/** A longer game: the report also breaks accuracy down by phase, with the average loss per move. */
export const Phases: Story = {
  render: () => <ChessPhaseStory />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(await canvas.findByText('Middlegame')).toBeVisible();
    await expect(
      await canvas.findByText('Avg. pawns lost per move')
    ).toBeVisible();
  },
};
