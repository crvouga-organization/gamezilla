import {
  type ConnectFour,
  decodeConnectFour,
  legalColumns,
  newConnectFour,
  playStep,
} from '@libs/connect-four-shared-ts/connect-four';
import {
  formatRulesAction,
  parseRulesAction,
} from '@libs/connect-four-shared-ts/connect-four-steps';
import { poppableColumns } from '@libs/connect-four-shared-ts/connect-four-variants';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import {
  fixedPlayers,
  type GameFrame,
  type GameFrameAction,
  type GameOptionGroup,
  standingsByScore,
  standingsFromWinner,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { TWO_PLAYER_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';

const ConnectFourBoard = deferredComponent(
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
  position: string,
  suggested: string | null | undefined,
  interactive: boolean
) {
  if (!suggested) return null;
  const game = readGame(position);
  const step = parseRulesAction(suggested, game.config);
  if (step) return playStep(game, step) ? step : null;
  return interactive && /^[0-8]$/.test(suggested)
    ? { kind: 'drop' as const, column: Number(suggested) }
    : null;
}

/** Connect Four board adapter supporting classic drops and variant actions. */
export function ConnectFourGameBoard(
  props: Pick<
    GameBoardProps,
    | 'position'
    | 'suggested'
    | 'interactive'
    | 'drawToAnswer'
    | 'testId'
    | 'onAction'
  > & {
    readonly syncKey?: number | undefined;
    readonly popMode?: boolean | undefined;
  }
): JSX.Element {
  const suggestion = createMemo(() =>
    suggestedStep(props.position, props.suggested, props.interactive)
  );
  return (
    <ConnectFourBoard
      position={props.position}
      suggested={suggestion()?.column.toString()}
      interactive={props.interactive}
      syncKey={props.syncKey}
      popMode={props.interactive ? props.popMode : suggestion()?.kind === 'pop'}
      drawToAnswer={props.drawToAnswer === true}
      testId={props.testId}
      onDrop={(column, pop) => {
        const game = readGame(props.position);
        const kind = pop && game.config.mode === 'pop-out' ? 'pop' : 'drop';
        props.onAction(formatRulesAction(game.config, { kind, column }));
      }}
    />
  );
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
  const game = readGame(position);
  const parts: string[] = [];
  if (game.config.mode === 'pop-out') parts.push(t`Pop Out`);
  if (game.config.board === '8x7') parts.push(t`8×7 board`);
  else if (game.config.board === '9x7-5') parts.push(t`9×7 · Connect 5`);
  if (game.config.targetWins === 2) parts.push(t`Best of 3`);
  else if (game.config.targetWins === 3) parts.push(t`Best of 5`);
  return parts.join(' · ');
}

function createMoveChoice(props: GameBoardProps, analysis: boolean) {
  const game = createMemo(() => readGame(props.position));
  const hint = createMemo(() =>
    analysis ? suggestedStep(props.position, props.suggested, false) : null
  );
  const canPop = createMemo(
    () => props.interactive && poppableColumns(game()).length > 0
  );
  const canDrop = createMemo(
    () => props.interactive && legalColumns(game()).length > 0
  );
  const syncKey = createMemo(() => props.syncKey);
  const [popChoice, setPopChoice] = createSignal(() => {
    game();
    if (analysis) syncKey();
    return canPop() && (!canDrop() || hint()?.kind === 'pop');
  });
  const popMode = () => canPop() && popChoice();
  const suggested = () => {
    if (!analysis) return props.suggested;
    const step = hint();
    if (!step || (props.interactive && (step.kind === 'pop') !== popMode()))
      return null;
    return props.suggested;
  };
  return { game, canPop, canDrop, popMode, setPopChoice, suggested };
}

function createConnectFourBoardSession(
  props: GameBoardProps,
  analysis = false
) {
  const { game, canPop, canDrop, popMode, setPopChoice, suggested } =
    createMoveChoice(props, analysis);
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
    Board: () => (
      <ConnectFourGameBoard
        position={props.position}
        suggested={suggested()}
        interactive={props.interactive}
        syncKey={props.syncKey}
        popMode={popMode()}
        drawToAnswer={props.drawToAnswer}
        testId={props.testId}
        onAction={props.onAction}
      />
    ),
    actions,
    canPop,
  };
}

export function ConnectFourAnalysisBoard(props: GameBoardProps): JSX.Element {
  const session = createConnectFourBoardSession(props, true);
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
