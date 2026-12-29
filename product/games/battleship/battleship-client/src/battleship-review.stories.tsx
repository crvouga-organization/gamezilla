import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BattleshipBoard } from './battleship-board';
import { battleshipPresentation } from './battleship-presentation';
import {
  after,
  BLUE_FLEET,
  BLUE_VICTORY,
  recorded,
} from './battleship-setup-placement.example';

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

/** After the game, Replay shots steps shot by shot through both boards, with the odds behind the chosen shot. */
export const ReplayMoves: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('game-result-close'));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Replay shots' })
    );
    await userEvent.click(canvas.getByRole('button', { name: 'First shot' }));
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
