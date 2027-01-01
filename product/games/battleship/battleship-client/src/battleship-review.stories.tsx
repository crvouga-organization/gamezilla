import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import { battleshipRules } from '@product/battleship-shared/battleship-rules';
import {
  type CompanionReviewStoryArgs,
  type CompanionReviewStoryGame,
  renderCompanionReview,
} from '@product/game-session-client/companion-review-story.example';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BattleshipBoard } from './battleship-board';
import { battleshipCompanion } from './battleship-companion';
import { battleshipPresentation } from './battleship-presentation';
import {
  after,
  BLUE_FLEET,
  BLUE_VICTORY,
  recorded,
} from './battleship-setup-placement.example';
import { assertTargetViewport } from './battleship-targeting.example';

const meta = {
  id: 'screens-games-battleship-review',
  title: 'Screens/Space/Boards/Battleship/Review',
  component: BattleshipBoard,
  render: (args, context) =>
    renderGameTable(
      { gameId: 'battleship', presentation: battleshipPresentation },
      TWO_PLAYER_SIDES,
      args,
      context
    ),
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: {
      ending: { winner: 'white', reason: 'fleet sunk' },
      moves: recorded(after(BLUE_VICTORY)),
    } satisfies GameTableStory,
  },
  args: boardArgs(after(BLUE_VICTORY), { setup: BLUE_FLEET }),
} satisfies Meta<typeof BattleshipBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** After the game, Replay moves steps shot by shot through both boards, with the odds behind the chosen shot. */
export const ReplayMoves: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('game-result-close'));
    const first = await canvas.findByRole('button', { name: 'First shot' });
    const view = canvasElement.ownerDocument.defaultView;
    if (view && view.innerWidth < 550 && view.innerHeight >= 568) {
      const analyze = canvas.getByRole('button', { name: 'Analyze shot' });
      const target = canvas.getByTestId('game-session-board-view-target');
      await assertTargetViewport(canvasElement, [
        target,
        first,
        analyze,
        canvas.getByTestId('game-session-rematch'),
        canvas.getByTestId('game-session-new'),
      ]);
      for (const button of [target, first, analyze])
        await expect(
          button.getBoundingClientRect().height
        ).toBeGreaterThanOrEqual(32);
    }
    await userEvent.click(first);
    await userEvent.click(canvas.getByRole('button', { name: 'Next sinking' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Analyze shot' }));
    await expect(canvas.getByText(/^Shot \d+ of \d+ · .*sank/)).toBeVisible();
    await expect(canvas.getByText(/Relative density/)).toBeVisible();
  },
};

/** The shot comparison dialog: hit rate, sunk ships and the last round for both fleets. */
export const ShotComparison: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('game-result-close'));
    await userEvent.click(
      await page.findByTestId('game-session-board-review-shots')
    );
    const dialog = within(
      await page.findByRole('dialog', { name: 'Shot comparison' })
    );
    await expect(dialog.getByText(/Blue fleet · \d+% hit rate/)).toBeVisible();
    await expect(dialog.getByText(/sank the Destroyer/)).toBeVisible();
  },
};

const RECORDED_GAME: CompanionReviewStoryGame = {
  outcome: 'won',
  presentation: { ...battleshipPresentation, id: battleshipRules.id },
  opponent: { person: 'admiral', plainName: 'admiral_of_the_north_sea' },
  companion: battleshipCompanion,
  moves: battleshipRules.moves(after(BLUE_VICTORY), '', []),
  scored: true,
  board: (shown) => (
    <BattleshipBoard
      testId="game-history-board"
      position={shown.position}
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      onAction={() => undefined}
      setup={BLUE_FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      replay
    />
  ),
};

/**
 * A finished game opened from the history of a space, halfway through. The
 * whole sea keeps its shape and the steps stay on the screen, on every phone.
 */
export const RecordedGame: StoryObj<CompanionReviewStoryArgs> = {
  globals: { spaceViewpoint: 'host' },
  args: { ply: 12, report: false },
  render: (args) => renderCompanionReview(RECORDED_GAME, args),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const players = within(
      await page.findByTestId('game-history-review-players')
    );
    await expect(players.getByTitle('admiral_of_the_north_sea')).toBeVisible();
    const move = within(await page.findByTestId('game-history-review-move'));
    await expect(move.getByRole('img', { name: 'Red fleet' })).toBeVisible();
  },
};
