import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadySignal } from '@platform/clock-client/steady';
import {
  fixedPlayers,
  type GameFrame,
  type GameFrameAction,
  type GameOptionGroup,
  standingsByScore,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  type ConnectFour,
  decodeConnectFour,
  legalColumns,
  newConnectFour,
  playStep,
} from '@product/connect-four-shared/connect-four';
import {
  formatRulesAction,
  parseRulesAction,
} from '@product/connect-four-shared/connect-four-steps';
import { poppableColumns } from '@product/connect-four-shared/connect-four-variants';
import { TurnActions } from '@product/game-ui-client/game-command';
import { FinalPosition } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

export const DeferredConnectFourBoard = deferredComponent(
  () => import('./connect-four-board'),
  'ConnectFourBoard'
);

function readGame(position: string): ConnectFour {
  try {
    return decodeConnectFour(position);
  } catch {
    return newConnectFour();
  }
}

function suggestedStep(
  currentGame: () => ConnectFour,
  suggested: string | null | undefined,
  interactive: boolean
) {
  if (!suggested) return null;
  const game = currentGame();
  const step =
    parseRulesAction(suggested, game.config) ??
    (interactive && /^[0-8]$/.test(suggested)
      ? { kind: 'drop' as const, column: Number(suggested) }
      : null);
  return step && playStep(game, step) ? step : null;
}

type BoardProps = Pick<
  GameBoardProps,
  | 'finalPosition'
  | 'position'
  | 'suggested'
  | 'interactive'
  | 'drawToAnswer'
  | 'testId'
  | 'onAction'
> & {
  readonly syncKey?: number | undefined;
  readonly popMode?: boolean | undefined;
};

/** Connect Four board adapter supporting classic drops and variant actions. */
export function ConnectFourGameBoard(props: BoardProps): JSX.Element {
  const { Board } = createBoardView(props, false);
  return <Board popMode={props.popMode} />;
}

function createBoardView(props: BoardProps, analysis: boolean) {
  const position = createMemo(() => props.position);
  const game = createMemo(() => readGame(position()));
  const hint = createMemo(() =>
    suggestedStep(game, props.suggested, !analysis && props.interactive)
  );
  function Board(mode: { readonly popMode: boolean | undefined }) {
    const suggested = () => {
      const step = hint();
      if (
        props.interactive &&
        (step?.kind === 'pop') !== (mode.popMode === true)
      )
        return undefined;
      return step?.column.toString();
    };
    return (
      <>
        <FinalPosition value={props.finalPosition} />
        <DeferredConnectFourBoard
          position={props.position}
          suggested={suggested()}
          interactive={props.interactive}
          syncKey={props.syncKey}
          popMode={props.interactive ? mode.popMode : hint()?.kind === 'pop'}
          drawToAnswer={props.drawToAnswer === true}
          testId={props.testId}
          onDrop={(column, pop) => {
            const { config } = game();
            const kind = pop && config.mode === 'pop-out' ? 'pop' : 'drop';
            props.onAction(formatRulesAction(config, { kind, column }));
          }}
        />
      </>
    );
  }
  return { game, hint, Board };
}

const modeLabels = {
  classic: () => t`Classic`,
  'pop-out': () => t`Pop Out`,
};
const boardLabels = {
  '7x6': () => t`7×6 · Connect 4`,
  '8x7': () => t`8×7 · Connect 4`,
  '9x7-5': () => t`9×7 · Connect 5`,
};
const seriesLabels = {
  1: () => t`Single game`,
  2: () => t`Best of 3`,
  3: () => t`Best of 5`,
};

export function connectFourHistoryVariant(position: string): string {
  const { mode, board, targetWins } = readGame(position).config;
  return [
    modeLabels[mode](),
    boardLabels[board](),
    seriesLabels[targetWins](),
  ].join(' · ');
}

const CONNECT_FOUR_OPTIONS: readonly GameOptionGroup[] = [
  {
    kind: 'choice',
    id: 'mode',
    label: () => t`Rules`,
    default: 'classic',
    options: [
      { value: 'classic', label: modeLabels.classic },
      { value: 'pop-out', label: modeLabels['pop-out'] },
    ],
    read: (position) => readGame(position).config.mode,
    encode: (value) => value,
  },
  {
    kind: 'choice',
    id: 'board',
    label: () => t`Board`,
    default: '7x6',
    options: [
      { value: '7x6', label: boardLabels['7x6'] },
      { value: '8x7', label: boardLabels['8x7'] },
      { value: '9x7-5', label: boardLabels['9x7-5'] },
    ],
    read: (position) => readGame(position).config.board,
    encode: (value) => value,
  },
  {
    kind: 'choice',
    id: 'series',
    label: () => t`Match`,
    default: 'series-1',
    options: [
      { value: 'series-1', label: seriesLabels[1] },
      { value: 'series-2', label: seriesLabels[2] },
      { value: 'series-3', label: seriesLabels[3] },
    ],
    read: (position) => `series-${readGame(position).config.targetWins}`,
    encode: (value) => value,
  },
];

function targetSummary(position: string): string {
  const { mode, board, targetWins } = readGame(position).config;
  const parts: string[] = [];
  if (mode === 'pop-out') parts.push(modeLabels[mode]());
  if (board === '8x7') parts.push(t`8×7 board`);
  else if (board === '9x7-5') parts.push(boardLabels[board]());
  if (targetWins > 1) parts.push(seriesLabels[targetWins]());
  return parts.join(' · ');
}

type BoardContext = 'live' | 'analysis' | 'lesson';

function createMoveChoice(props: GameBoardProps, context: BoardContext) {
  const analysis = context === 'analysis';
  const { game, hint, Board } = createBoardView(props, analysis);
  const canPop = createMemo(
    () => props.interactive && poppableColumns(game()).length > 0
  );
  const canDrop = createMemo(
    () => props.interactive && legalColumns(game()).length > 0
  );
  const [popChoice, setPopChoice] = createSteadySignal(
    () => ({
      position: props.position,
      attempt: analysis ? props.syncKey : undefined,
      hinted: context === 'lesson' ? null : hint(),
      canPop: canPop(),
      canDrop: canDrop(),
    }),
    (now) => now.canPop && (!now.canDrop || now.hinted?.kind === 'pop')
  );
  const popMode = () => canPop() && popChoice();
  return { game, canPop, canDrop, popMode, setPopChoice, Board };
}

export function createConnectFourBoardSession(
  props: GameBoardProps,
  context: BoardContext = 'live'
) {
  const { game, canPop, canDrop, popMode, setPopChoice, Board } =
    createMoveChoice(props, context);
  const actions = createMemo((): readonly GameFrameAction[] => {
    if (game().config.mode !== 'pop-out') return [];
    return [
      {
        id: 'drop',
        label: t`Drop disc`,
        intent: 'move',
        enabled: canDrop(),
        selected: !popMode(),
        run: () => setPopChoice(false),
      },
      {
        id: 'pop',
        label: t`Pop bottom`,
        intent: 'place-vertical',
        enabled: canPop(),
        selected: popMode(),
        run: () => setPopChoice(true),
      },
    ];
  });
  return {
    Board: () => <Board popMode={popMode()} />,
    actions,
    canPop,
  };
}

export function ConnectFourAnalysisBoard(props: GameBoardProps): JSX.Element {
  const session = createConnectFourBoardSession(props, 'analysis');
  return (
    <>
      <Show when={session.canPop()}>
        <TurnActions
          scope="practice"
          name={t`Choose a move`}
          operations={session.actions().map((action) => ({
            ...action,
            testId: 'companion-' + action.id,
          }))}
        />
      </Show>
      <session.Board />
    </>
  );
}

export const connectFourFrame: GameFrame<JSX.Element> = {
  drawOffers: true,
  players: fixedPlayers(2),
  presets: [
    { id: 'classic', label: () => t`Classic` },
    {
      id: 'pop-out',
      label: () => t`Pop Out`,
      option: { group: 'mode', value: 'pop-out' },
    },
    {
      id: 'series-2',
      label: () => t`Best of 3`,
      option: { group: 'series', value: 'series-2' },
    },
  ],
  options: CONNECT_FOUR_OPTIONS,
  target: targetSummary,
  seats: {
    stat: (position, side) => {
      const game = readGame(position);
      if (game.config.targetWins <= 1) return null;
      return {
        label: t`Wins`,
        value: String(side === 'white' ? game.scores[0] : game.scores[1]),
      };
    },
    facts: () => [],
    out: () => false,
  },
  createBoard: createConnectFourBoardSession,
  turnStatus: (position) => {
    const game = readGame(position);
    if (game.config.targetWins <= 1 || game.result !== 0) return null;
    const [red, yellow] = game.scores;
    return t`Round ${game.round} · Score ${red}–${yellow}`;
  },
  result: (position, winner) => {
    const game = readGame(position);
    if (game.config.targetWins <= 1) {
      return {
        scoreLabel: null,
        standings: standingsFromWinner(winner, TWO_PLAYER_SIDES),
      };
    }
    return {
      scoreLabel: t`Wins`,
      standings: standingsByScore({
        winner,
        sides: TWO_PLAYER_SIDES,
        score: (side) => (side === 'white' ? game.scores[0] : game.scores[1]),
        best: 'highest',
      }),
    };
  },
};
