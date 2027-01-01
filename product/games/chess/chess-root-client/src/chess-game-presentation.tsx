import { t } from '@lingui/core/macro';
import {
  fixedPlayers,
  type GameOptionGroup,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  type GameSide,
  requireTwoPlayerSide,
  TWO_PLAYER_SIDES,
} from '@platform/turn-game-shared/game-rules';
import {
  FinalPosition,
  MatchPosition,
  preloadMatchPosition,
} from '@product/chess-board-client/match';
import {
  capturedPiecesText,
  chessGameShared,
  chessPositionDraw,
  chessRulesOf,
  chessSideInCheck,
  materialAdvantageLabel,
  materialBalance,
} from '@product/chess-game-shared/chess-game';
import {
  type ActionSquares,
  actionSquares,
  boardAction,
  markedSquares,
} from '@product/chess-game-shared/match-action';
import {
  CLASSROOM_LOOK,
  useChessBoardLook,
} from '@product/chess-puzzle-client/chess-board-preferences';
import {
  ChessReviewExplorer,
  ChessStudy,
} from '@product/chess-puzzle-client/chess-puzzle-feed-client';
import { historyPgn } from '@product/chess-study-client/history-pgn';
import {
  confirmableBoard,
  type GameClientPresentation,
} from '@product/game-menu-client/game-client';
import type { ComponentProps, JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ChessCompanion } from './chess-companion';
import { confirmChessMoves } from './chess-settings';

export function loadChessBoard() {
  return preloadMatchPosition();
}

function chessEnding(reason: string): string | undefined {
  const descriptions: Readonly<Record<string, string>> = {
    checkmate: t`By checkmate.`,
    stalemate: t`By stalemate.`,
    'insufficient material': t`Neither side can checkmate.`,
    repetition: t`By repetition.`,
    'fifty moves': t`By the fifty-move rule.`,
  };
  return descriptions[reason];
}

/** Play chess or review a position with the selected board and piece styles. */
export function ChessGameBoard(
  props: Pick<
    GameBoardProps,
    | 'onBrowse'
    | 'position'
    | 'finalPosition'
    | 'lastAction'
    | 'orientation'
    | 'interactive'
    | 'livePlayer'
    | 'sound'
    | 'syncKey'
    | 'onAction'
    | 'testId'
    | 'arrival'
    | 'suggested'
  > & {
    readonly classroom?: boolean;
    readonly guide?: ActionSquares | null;
    readonly onSelectionChange?: ComponentProps<
      typeof MatchPosition
    >['onSelectionChange'];
  }
): JSX.Element {
  const saved = useChessBoardLook();
  const player = () => {
    const side = props.livePlayer;
    return side === 'white' || side === 'black' ? side : undefined;
  };
  return (
    <>
      <FinalPosition value={props.finalPosition} />
      <MatchPosition
        activity={props.classroom ? 'lesson' : 'match'}
        preferences={props.classroom ? CLASSROOM_LOOK : saved}
        player={player()}
        silent={props.sound === false}
        fen={props.position}
        fenSyncKey={props.syncKey}
        lastMove={markedSquares(props.position, props.lastAction)}
        orientation={requireTwoPlayerSide(props.orientation)}
        onBrowse={props.onBrowse}
        interactive={props.interactive && !props.onBrowse}
        arrival={props.arrival}
        onSelectionChange={props.onSelectionChange}
        guide={props.guide ?? actionSquares(props.suggested)}
        onMove={(move) =>
          props.interactive && props.onAction(boardAction(props.position, move))
        }
        testId={props.testId}
      />
    </>
  );
}
function describeMove(action: string): string {
  const from = action.slice(0, 2);
  const to = action.slice(2, 4);
  const pieces: Record<string, string> = {
    q: t`queen`,
    r: t`rook`,
    b: t`bishop`,
    n: t`knight`,
  };
  const piece = pieces[action.slice(4)];
  return piece ? t`${from} to ${to}, ${piece}` : t`${from} to ${to}`;
}

function chessTurnStatus(
  position: string,
  viewer: GameSide | null,
  nameOf: (side: GameSide) => string | null
): string | null {
  const mover = chessSideInCheck(position);
  if (mover === null) return null;
  if (viewer === mover) return t`You are in check.`;
  const name = nameOf(mover) ?? (mover === 'white' ? t`White` : t`Black`);
  return t`${name} is in check.`;
}

const CHESS960 = 'chess960';

const chessRulesOption: GameOptionGroup<JSX.Element> = {
  kind: 'choice',
  id: 'rules',
  label: () => t`Rules`,
  options: [
    { value: 'standard', label: () => t`Standard` },
    { value: CHESS960, label: () => t`Chess960` },
  ],
  summary: (rules) =>
    rules === CHESS960
      ? t`Shuffled back row, the same for both sides.`
      : t`The usual starting position.`,
  default: 'standard',
  read: chessRulesOf,
  encode: (rules) => rules,
};

export function chessVariant(position: string): string | undefined {
  return chessRulesOf(position) === CHESS960 ? t`Chess960` : undefined;
}

export const chessPresentation: GameClientPresentation = {
  historyPgn,
  historyNumberedMoves: true,
  historyPositionKey: chessGameShared.capabilities.history.positionKey,
  historyVariant: chessVariant,
  Study: ChessStudy,
  directBoard: true,
  canFlip: true,
  cues: 'board-owned',
  name: () => t`Chess`,
  ruleReminder: (position) =>
    chessRulesOf(position) === CHESS960
      ? t`Castle by moving your king onto your rook.`
      : t`In check? Move the king, block the check, or take the attacker.`,
  goal: () => t`Checkmate the other king to win.`,
  companion: async () =>
    (await import('./chess-companion')).chessCompanion satisfies ChessCompanion,
  Board: ChessGameBoard,
  AnalysisBoard: (props) => (
    <>
      <ChessGameBoard
        position={props.position}
        orientation={props.orientation}
        lastAction={props.lastAction}
        suggested={props.suggested}
        interactive={props.interactive}
        sound={props.sound}
        syncKey={props.syncKey}
        onAction={props.onAction}
        testId={props.testId}
      />
      <Show when={props.replay && chessRulesOf(props.position) !== CHESS960}>
        <ChessReviewExplorer
          position={props.position}
          play={props.onAction}
          disabled={!props.interactive}
        />
      </Show>
    </>
  ),
  sideLabel: (side) => (side === 'white' ? t`White` : t`Black`),
  frame: {
    drawOffers: true,
    playfield: 'square-grid',
    players: fixedPlayers(2),
    options: [chessRulesOption],
    variant: chessVariant,
    presets: [
      ...(
        [
          [1, 0],
          [3, 2],
          [5, 3],
          [10, 0],
          [15, 10],
        ] as const
      ).map(([minutes, increment]) => ({
        id: `${minutes}+${increment}`,
        label: () => `${minutes} + ${increment}`,
        clock: { minutes, increment },
      })),
      { id: 'untimed', label: () => t`Untimed` },
    ],
    seats: {
      stat: (position, side) => {
        if (side !== 'white' && side !== 'black') return null;
        const advantage = materialAdvantageLabel(
          materialBalance(position),
          side
        );
        return advantage === null
          ? null
          : { label: t`Material`, value: advantage };
      },
      facts: (position, side) => {
        if (side !== 'white' && side !== 'black') return [];
        const balance = materialBalance(position);
        const captured =
          side === 'white' ? balance.capturedByWhite : balance.capturedByBlack;
        if (captured.length === 0) return [];
        return [capturedPiecesText(captured, side)];
      },
      out: () => false,
    },
    createBoard: confirmableBoard(
      ChessGameBoard,
      confirmChessMoves.use,
      describeMove
    ),
    turnStatus: (position, viewer, _committed, nameOf) =>
      chessTurnStatus(position, viewer, nameOf),
    result: (_position, winner) => ({
      scoreLabel: null,
      standings: standingsFromWinner(winner, TWO_PLAYER_SIDES),
    }),
  },
  endingDescription: chessEnding,
  rulesDrawDescription: (position) => {
    const reason = chessPositionDraw(position);
    return reason === null ? undefined : chessEnding(reason);
  },
  timeoutDrawDescription: (side) => {
    const flagged = side === 'white' ? t`White` : t`Black`;
    return t`${flagged} ran out of time, but the other side cannot checkmate.`;
  },
  endingLabel: (reason) => (reason === 'checkmate' ? t`checkmate` : t`draw`),
};
