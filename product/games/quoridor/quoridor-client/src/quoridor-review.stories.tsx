import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import {
  encodeQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import { quoridorRules } from '@product/quoridor-shared/quoridor-rules';
import { trialStart } from '@product/quoridor-shared/quoridor-training';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { QuoridorBoard } from './quoridor-board';
import { quoridorGameClient } from './quoridor-game-client';
import { quoridorCompanion } from './quoridor-review';
import { QuoridorStudy } from './quoridor-trials';

const meta = {
  id: 'screens-games-quoridor-review',
  title: 'Screens/Space/Boards/Quoridor/Review',
  component: QuoridorBoard,
  render: (args, context) =>
    renderGameTable(
      { gameId: 'quoridor', presentation: quoridorGameClient.presentation },
      TWO_PLAYER_SIDES,
      args,
      context
    ),
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
  },
  args: boardArgs(quoridorRules.initial()),
} satisfies Meta<typeof QuoridorBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

const NORTH_MISSED_THE_WALL = 'e2 d9 e3 d8 e4 d7 e5 d6 e6 d5 e7 d4 e8 d3 e9';
const BOTH_MISSED = 'e2 d9 e3 d8 e4 d7 e5 d6 e6 d5 e7 d4 e8 d3 e7 d4 e8 d5 e9';
const SOUTH_WALLED_THEN_WON =
  'd4h e6h f1 d9 g1 c9 g2 b9 g3 a9 g4 b9 g5 a9 g6 b9 g7 a9 g8 b9 g9';

function finished(actions: string): Pick<Story, 'args' | 'parameters'> {
  const position = encodeQuoridor(
    replayQuoridor('classic', actions.split(' '))
  );
  return {
    args: {
      position,
      interactive: false,
      completedReplay: true,
      playedMoves: quoridorRules.moves(position, '', []),
    },
    parameters: {
      table: {
        ending: { winner: 'white', reason: 'opposite row reached' },
        moves: actions.split(' '),
      } satisfies GameTableStory,
    },
  };
}

async function openReview(
  canvasElement: HTMLElement,
  review: { readonly testId: string; readonly name: string }
) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByTestId('game-result-close'));
  await userEvent.click(await page.findByTestId(review.testId));
  return within(await page.findByRole('dialog', { name: review.name }));
}

/** Retry missed moves after a loss: the turn that let South win, solved by the wall that stops it. */
export const RetryMissedMoves: Story = {
  ...finished(NORTH_MISSED_THE_WALL),
  play: async ({ canvasElement }) => {
    const dialog = await openReview(canvasElement, {
      testId: 'game-session-board-tactics',
      name: 'Retry missed moves',
    });
    await expect(dialog.getByText(/After the recorded move/)).toBeVisible();
    await userEvent.click(
      dialog.getByRole('button', { name: 'Show one solution' })
    );
    await expect(dialog.getByText(/No winning reply remains/)).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Try again' })
    ).toBeVisible();
  },
};

/** Three missed turns in one game: which one is open, with the previous and next beside it. */
export const StepThroughMissedMoves: Story = {
  ...finished(BOTH_MISSED),
  play: async ({ canvasElement }) => {
    const dialog = await openReview(canvasElement, {
      testId: 'game-session-board-tactics',
      name: 'Retry missed moves',
    });
    await expect(dialog.getByText('1 of 3')).toBeVisible();
    await userEvent.click(
      dialog.getByRole('button', { name: 'Next position' })
    );
    await expect(dialog.getByText('2 of 3')).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Previous position' })
    ).toBeEnabled();
  },
};

/** Walls that lengthened routes: one wall at a time, with the shortest path before and after it. */
export const WallDetours: Story = {
  ...finished(SOUTH_WALLED_THEN_WON),
  play: async ({ canvasElement }) => {
    const dialog = await openReview(canvasElement, {
      testId: 'game-session-board-review-walls',
      name: 'Walls that lengthened routes',
    });
    await expect(dialog.getByText(/After wall/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Show before' }));
    await expect(dialog.getByText(/Before wall/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Next wall' }));
    await expect(dialog.getByText(/^Move 2 · North/)).toBeVisible();
  },
};

function practiceLine(position: string, title: string) {
  const best = quoridorCompanion.suggest(position);
  if (!best) throw new Error('Missing practice move');
  return {
    position,
    actions: [best.action],
    title,
    explanation: best.steps.at(-1)?.message ?? '',
  };
}

/** A straight jump and a diagonal jump both win in two turns against the runners. */
export const RetryJump: Story = {
  render: (args) => (
    <QuoridorStudy
      exercises={[
        practiceLine(
          encodeQuoridor(trialStart('classic', 'jump')),
          'Set up a jump'
        ),
      ]}
      onExit={() => args.onAction('exit')}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(await page.findByText('Set up a jump')).toBeVisible();
    await userEvent.click(await page.findByTestId('study-board-action-e7'));
    await expect(await page.findByText(/e7 also works/)).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Show hint' })).toBeNull();
    await expect(page.queryByTestId('study-board-wall-status')).toBeNull();
  },
};

/** North can retry either missed turn without moving the replay cursor. */
export const RetrySeveralPositions: Story = {
  render: (args) => {
    const moves = NORTH_MISSED_THE_WALL.split(' ');
    const after = (ply: number) => quoridorRules.replay(moves, ply);
    return (
      <QuoridorStudy
        position={after(2)}
        exercises={[
          practiceLine(after(1), 'Advance North'),
          practiceLine(after(13), 'Block South'),
        ]}
        onExit={() => args.onAction('exit')}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Retry move 2')).toBeVisible();
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show hint' })
    );
    await expect(canvas.getByText(/Look in the marked area/)).toBeVisible();
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Next position' })
    );
    await expect(canvas.getByText('Retry move 14')).toBeVisible();
    await expect(canvas.queryByText(/Look in the marked area/)).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Show hint' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Next hint' }));
    const clue = canvas.getByText(/d8, e8, d9 and e9 meet/);
    await expect(clue).toBeVisible();
    const frame = canvas
      .getByTestId('quoridor-exercise')
      .getBoundingClientRect();
    await expect(clue.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      frame.top - 1
    );
    await expect(clue.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      frame.bottom + 1
    );
    for (const cell of ['d8', 'e8', 'd9', 'e9']) {
      await expect(
        await canvas.findByTestId(`study-board-action-${cell}`)
      ).toHaveAccessibleName(/hint area/);
    }
    await expect(
      canvas.getByRole('button', { name: 'Show move' })
    ).toBeVisible();
  },
};
