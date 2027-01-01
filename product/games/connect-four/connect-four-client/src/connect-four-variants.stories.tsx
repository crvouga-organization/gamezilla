import { present } from '@platform/assert-shared/present';
import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  decodeConnectFour,
  encodeConnectFour,
  playStep,
} from '@product/connect-four-shared/connect-four';
import { connectFourEndingReason } from '@product/connect-four-shared/connect-four-notice-text';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';
import {
  parseRulesAction,
  stepDisplayLabel,
} from '@product/connect-four-shared/connect-four-steps';
import { renderCompanionReview } from '@product/game-session-client/companion-review-story.example';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { createSignal, merge } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PARITY_SETUP } from './connect-four-challenges';
import { OnDevice } from './connect-four-device.example';
import {
  ConnectFourAnalysisBoard,
  ConnectFourGameBoard,
} from './connect-four-frame';
import { connectFourPresentation } from './connect-four-presentation';
import { ConnectFourRematch } from './connect-four-rematch';
import { connectFourCompanion } from './connect-four-review';

const variantRender: NonNullable<
  Meta<typeof ConnectFourGameBoard>['render']
> = (args, context) => {
  const [game, setGame] = createSignal(decodeConnectFour(args.position));
  const board = merge(boardArgs(''), args, {
    get position() {
      return encodeConnectFour(game());
    },
    get interactive() {
      return game().result === 0;
    },
    onAction: (action: string) => {
      const current = game();
      const step = parseRulesAction(action, current.config);
      if (!step) return;
      const next = playStep(current, step);
      if (next) setGame(next);
    },
  });
  const table = {
    get turn() {
      return game().turn === 1 ? 'white' : 'black';
    },
    get viewer() {
      const { result, turn } = game();
      const mover = result === 0 ? turn : turn === 1 ? 2 : 1;
      return mover === 1 ? 'white' : 'black';
    },
    get moves() {
      return game().steps.map(stepDisplayLabel);
    },
    get ending(): GameTableStory['ending'] {
      const current = game();
      const reason = connectFourEndingReason(current);
      if (!reason) return undefined;
      return {
        winner:
          current.result === 3
            ? 'draw'
            : current.result === 1
              ? 'white'
              : 'black',
        reason,
      };
    },
  };
  return renderGameTable(
    { gameId: 'connect-four', presentation: connectFourPresentation },
    TWO_PLAYER_SIDES,
    board,
    { parameters: { ...context.parameters, table } }
  );
};

const meta = {
  id: 'screens-games-connect-four-variants',
  title: 'Screens/Space/Boards/Connect Four/Variants',
  component: ConnectFourGameBoard,
  tags: ['autodocs'],
  render: variantRender,
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: { turn: 'white' } satisfies GameTableStory,
  },
  args: boardArgs('c4:2:p71:', { interactive: true }),
} satisfies Meta<typeof ConnectFourGameBoard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Pop Out: switch to Pop bottom and eject your own bottom disc to connect four. */
export const PopOutWin: Story = {
  args: { position: 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const popToggle = await canvas.findByTestId('game-session-board-pop');
    await userEvent.click(popToggle);
    await userEvent.click(canvas.getByTestId('game-session-board-column-4'));
    for (const cell of [7, 8, 9, 10]) {
      await expect(
        canvas.getByTestId(`game-session-board-cell-${cell}`)
      ).toHaveAttribute('data-winning', 'true');
    }
  },
};

export const ConfirmPop: Story = {
  args: { position: 'c4:2:p71:0,1,3,4' },
  render: (args, context) => (
    <OnDevice saved={{ confirmDrop: true }}>
      {variantRender(args, context)}
    </OnDevice>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-session-board-pop'));
    const column = canvas.getByTestId('game-session-board-column-4');
    await userEvent.click(column);
    await userEvent.unhover(column);
    await expect(column).toHaveAccessibleName(
      /Pop bottom disc from column 4 to confirm/
    );
    await expect(
      canvas.getByTestId('game-session-board-rack-caption')
    ).toHaveTextContent('Select 4 again to pop');
    await expect(
      canvas.getByTestId('game-session-board-cell-3')
    ).toHaveAttribute('data-disc', '1');
  },
};

async function chooseHint(
  canvasElement: HTMLElement,
  name: 'Hint' | 'Show move'
) {
  const canvas = within(canvasElement);
  if (!canvas.queryByRole('button', { name }))
    await userEvent.click(await canvas.findByRole('button', { name: 'More' }));
  await userEvent.click(await canvas.findByRole('button', { name }));
}

export const PopOutDefense = {
  args: { position: 'c4:2:p71:6,2,0,0,1,1,4,3,3,3,5,2' },
  render: (args) => {
    const hint = present(
      connectFourCompanion.suggest(args.position),
      'Pop Out hint'
    );
    const [stage, setStage] = createSignal(0);
    const board = merge(boardArgs(args.position, { interactive: true }), {
      get suggested() {
        return stage() === hint.steps.length - 1 ? hint.action : null;
      },
    });
    const table: GameTableStory = {
      mode: 'vs-bot',
      turn: 'white',
      companion: {
        get line() {
          return {
            message: present(hint.steps[stage()], 'hint stage').message,
            mood: 'thinking' as const,
          };
        },
        get canHint() {
          return stage() < hint.steps.length - 1;
        },
        onHint: () =>
          setStage((step) => Math.min(step + 1, hint.steps.length - 1)),
      },
    };
    return renderGameTable(
      { gameId: 'connect-four', presentation: connectFourPresentation },
      TWO_PLAYER_SIDES,
      board,
      { parameters: { table } }
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(/They can win with a pop/)
    ).toBeVisible();
    await chooseHint(canvasElement, 'Hint');
    await expect(
      await canvas.findByText(/Would you drop or pop there/)
    ).toBeVisible();
    await chooseHint(canvasElement, 'Hint');
    await expect(
      await canvas.findByText(/If they pop column 4 now, you win the round/)
    ).toBeVisible();
    await expect(canvas.getByTestId('game-session-board-pop')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(
      canvas.getByTestId('game-session-board-column-2')
    ).toHaveAccessibleName(/Suggested move.*Pop bottom disc from column 2/);
  },
} satisfies Story;

/** Wide 8×7 board with extra tactical space across 8 columns. */
export const WideBoard8x7: Story = {
  args: { position: 'c4:2:c81:3,4,4,3,5,2,6,5' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('game-session-board-column-8')
    ).toBeVisible();
  },
};

/** Connect 5 on a 9×7 board: four discs do not win; the fifth finishes the line. */
export const ConnectFive9x7: Story = {
  args: { position: 'c4:2:c91:2,0,3,0,4,0,5,0' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('game-session-board-column-7')
    );
    for (const cell of [2, 3, 4, 5, 6]) {
      await expect(
        canvas.getByTestId(`game-session-board-cell-${cell}`)
      ).toHaveAttribute('data-winning', 'true');
    }
  },
};

/** Best of 3 match series: Red leads 1–0 entering Round 2 with Yellow moving first. */
export const BestOfThreeSeries: Story = {
  args: { position: 'c4:2:c72:0,1,0,1,0,1,0' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('game-session-board')).toBeVisible();
  },
};

/** Free play from the same positions as the interaction checks. */
export const PopOutPractice: Story = { args: { ...PopOutWin.args } };
export const FivePractice: Story = { args: { ...ConnectFive9x7.args } };
export const SeriesPractice: Story = {
  args: { position: 'c4:2:c72:0,1,0,1,0,1' },
};

async function expectPracticeText(message: HTMLElement) {
  await expect(message).toBeVisible();
  const status = present(message.closest('[role="region"]'), 'practice status');
  const edge = status.getBoundingClientRect();
  const text = message.getBoundingClientRect();
  await expect(text.top).toBeGreaterThanOrEqual(edge.top - 1);
  await expect(text.bottom).toBeLessThanOrEqual(edge.bottom + 1);
}

const POP_OUT_GAME = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6';

const renderPopPractice = (args: { position: string }) => (
  <ConnectFourRematch position={args.position} onExit={() => undefined} />
);

/** Practice opened from the game menu has no replay to return to. */
export const FreshPractice: Story = {
  render: (args) => <ConnectFourRematch onExit={() => args.onAction('exit')} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const exit = await page.findByTestId('rematch-exit');
    await expect(exit).toBeVisible();
    await expect(exit).toHaveAccessibleName('Done');
    await expect(page.queryByText(/Game unchanged/)).toBeNull();
  },
};

export const RetryPop: Story = {
  parameters: { liveAudio: true },
  args: { position: POP_OUT_GAME },
  render: renderPopPractice,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(await page.findByTestId('rematch-exit')).toHaveAccessibleName(
      'Replay'
    );
    await expect(page.getByText('From move 13 · Game unchanged')).toBeVisible();
    await chooseHint(canvasElement, 'Hint');
    await expectPracticeText(await page.findByText(/Look across row 2/));
    await expect(
      page.queryByRole('button', { name: /Suggested move/ })
    ).toBeNull();
    await chooseHint(canvasElement, 'Show move');
    await expectPracticeText(
      await page.findByText(/Pop the bottom disc in column 4 to win/)
    );
    await expect(page.getByTestId('rematch-board')).toHaveAttribute(
      'data-pop-mode',
      'true'
    );
    await chooseHint(canvasElement, 'Hint');
    await expect(page.getByTestId('rematch-board')).not.toHaveAttribute(
      'data-pop-mode'
    );
  },
};

async function finishPop(
  canvasElement: HTMLElement,
  message: RegExp,
  winning: readonly number[]
) {
  const page = within(canvasElement);
  await userEvent.click(await page.findByTestId('rematch-pop'));
  await userEvent.click(page.getByTestId('rematch-board-column-4'));
  await expectPracticeText(await page.findByText(message));
  for (const name of ['Undo', 'Restart']) {
    const action = await page.findByRole('button', { name });
    await expect(action).toBeVisible();
    await expect(action).toBeEnabled();
  }
  for (const name of ['Pop bottom', 'Drop disc', 'Hint', 'Show move'])
    await expect(page.queryByRole('button', { name })).toBeNull();
  await userEvent.click(page.getByRole('button', { name: 'Undo' }));
  const restored = page.getByTestId('rematch-board-column-4');
  await expect(restored).toHaveFocus();
  await userEvent.click(page.getByTestId('rematch-pop'));
  await userEvent.click(restored);
  await expectPracticeText(await page.findByText(message));
  for (const cell of winning) {
    await expect(
      page.getByTestId(`rematch-board-cell-${cell}`)
    ).toHaveAttribute('data-winning', 'true');
  }
}

export const PopTieBreak: Story = {
  parameters: { liveAudio: true },
  args: { position: POP_OUT_GAME },
  render: renderPopPractice,
  play: ({ canvasElement }) =>
    finishPop(canvasElement, /You win because you popped/, [7, 8, 9, 10]),
};

export const PopSelfDefeat: Story = {
  parameters: { liveAudio: true },
  args: { position: 'c4:2:p71:3,0,4,1,6,2,4,3' },
  render: renderPopPractice,
  play: ({ canvasElement }) =>
    finishPop(canvasElement, /Your pop completed its line/, [0, 1, 2, 3]),
};

/** Five spaces remain. Only the second column keeps the draw against best play. */
export const SaveTheDraw: Story = {
  args: {
    position:
      'c4:2:c91:' +
      Array.from(
        '4387558804063727850638638287055446627372664322371052501014'
      ).join(','),
  },
  render: (args) => (
    <ConnectFourRematch position={args.position} onExit={() => undefined} />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await page.findByTestId('rematch-board');
    await chooseHint(canvasElement, 'Show move');
    await expectPracticeText(
      await page.findByText('With best play · Column 2 draws · Column 5 loses')
    );
    await expectPracticeText(
      await page.findByText(/Drop in column 2 to secure a draw/)
    );
    await expect(
      page.getByTestId('rematch-board-column-2')
    ).toHaveAccessibleName(/Suggested move/);
  },
};

export const ParityPractice: Story = {
  parameters: { liveAudio: true },
  render: () => (
    <ConnectFourRematch
      position={'c4:1:' + PARITY_SETUP}
      onExit={() => undefined}
    />
  ),
};

/** Trying other moves in a finished Pop Out game: the practice board asks whether to drop a disc or pop one. */
export const AnalyzePopOut: Story = {
  render: () =>
    renderCompanionReview(
      {
        outcome: 'won',
        presentation: { ...connectFourPresentation, id: connectFourRules.id },
        companion: connectFourCompanion,
        moves: connectFourRules.moves(POP_OUT_GAME + ',p3', '', []),
        board: (shown) => (
          <ConnectFourAnalysisBoard
            position={shown.position}
            suggested={shown.suggested}
            lastAction={shown.lastAction}
            orientation="white"
            interactive
            sound={false}
            syncKey={0}
            onAction={() => undefined}
            testId="companion-analysis-board"
            setup={null}
            hand={null}
            committed={[]}
            commitment={null}
            replay
          />
        ),
      },
      { ply: 12, report: false }
    ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const pop = await page.findByTestId('companion-pop');
    await userEvent.click(pop);
    await expect(pop).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('companion-analysis-board')).toHaveAttribute(
      'data-pop-mode',
      'true'
    );
  },
};
