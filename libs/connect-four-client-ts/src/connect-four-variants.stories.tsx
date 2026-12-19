import {
  decodeConnectFour,
  encodeConnectFour,
  playStep,
} from '@libs/connect-four-shared-ts/connect-four';
import {
  parseRulesAction,
  stepDisplayLabel,
} from '@libs/connect-four-shared-ts/connect-four-steps';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@libs/game-session-client-ts/game-frame-table.example';
import { GameHowToPlayView } from '@libs/how-to-play-client-ts/tour';
import { TWO_PLAYER_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import { createSignal, merge } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PARITY_SETUP } from './connect-four-challenges';
import { OnDevice } from './connect-four-device.example';
import { connectFourLesson } from './connect-four-lesson';
import {
  ConnectFourGameBoard,
  connectFourPresentation,
} from './connect-four-presentation';
import { ConnectFourRematch } from './connect-four-rematch';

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
      if (current.result === 0) return undefined;
      return {
        winner:
          current.result === 3
            ? 'draw'
            : current.result === 1
              ? 'white'
              : 'black',
        reason:
          current.result === 3
            ? current.config.mode === 'pop-out'
              ? 'move limit'
              : 'full board'
            : current.config.targetWins > 1
              ? 'match series'
              : current.connect === 5
                ? 'five in a row'
                : 'four in a row',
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

export const RetryPop: Story = {
  parameters: { liveAudio: true },
  render: () => (
    <OnDevice saved={{}}>
      <ConnectFourRematch
        position="c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6"
        onExit={() => undefined}
      />
    </OnDevice>
  ),
};

export const ParityPractice: Story = {
  parameters: { liveAudio: true },
  render: () => (
    <OnDevice saved={{}}>
      <ConnectFourRematch
        position={'c4:1:' + PARITY_SETUP}
        onExit={() => undefined}
      />
    </OnDevice>
  ),
};

export const ParityLesson: Story = {
  render: () => (
    <OnDevice saved={{}}>
      <GameHowToPlayView
        title="Connect Four"
        gameId="connect-four"
        lesson={connectFourLesson}
        activeId="odd-row"
        onOpen={() => undefined}
        onSyllabus={() => undefined}
      />
    </OnDevice>
  ),
};
