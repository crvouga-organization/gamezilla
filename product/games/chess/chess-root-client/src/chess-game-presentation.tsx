import { t } from '@lingui/core/macro';
import {
  boardOnly,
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
  MatchPosition,
  preloadMatchPosition,
} from '@product/chess-board-client/match';
import {
  chess960Action,
  playedSquares,
} from '@product/chess-board-core-shared/chess960-setup';
import {
  capturedPiecesText,
  chessGameShared,
  chessPositionDraw,
  chessPositionInCheck,
  materialAdvantageLabel,
  materialBalance,
} from '@product/chess-game-shared/chess-game';
import {
  CLASSROOM_LOOK,
  useChessBoardLook,
} from '@product/chess-puzzle-client/chess-board-preferences';
import { ChessStudy } from '@product/chess-puzzle-client/chess-puzzle-feed-client';
import { isChess960 } from '@product/chess-rules-shared/chess960-position';
import type { GameClientPresentation } from '@product/game-menu-client/game-client';
import type { ComponentProps, JSX } from '@solidjs/web';
import type { ChessCompanion } from './chess-companion';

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

const UCI = /^([a-h][1-8])([a-h][1-8])[qrbn]?$/;
const SQUARE = /^[a-h][1-8]$/;

type BoardMove = NonNullable<ComponentProps<typeof MatchPosition>['lastMove']>;
type BoardSquare = BoardMove['from'];

function isBoardSquare(value: string | undefined): value is BoardSquare {
  return value !== undefined && SQUARE.test(value);
}

export function chessMoveSquares(
  action: string | null | undefined
): BoardMove | null {
  const match = UCI.exec(action ?? '');
  if (match === null) return null;
  const from = match[1];
  const to = match[2];
  if (!isBoardSquare(from) || !isBoardSquare(to)) return null;
  return { from, to };
}

/** The squares to mark on the board for an action played into `position`. */
function playedMove(
  position: string,
  action: string | null | undefined
): BoardMove | null {
  const move = chessMoveSquares(action);
  return move && playedSquares(position, move.from, move.to);
}

/**
 * Chess as every game screen mounts it: the shared chess board in the
 * game's theme, a move sent as its from and to squares and any promotion,
 * drawn as the player's chess preferences say (a lesson ignores them).
 */
export function ChessGameBoard(
  props: Pick<
    GameBoardProps,
    | 'onBrowse'
    | 'position'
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
    readonly guide?: BoardMove | null;
    readonly onSelectionChange?: ComponentProps<
      typeof MatchPosition
    >['onSelectionChange'];
  }
): JSX.Element {
  const saved = useChessBoardLook();
  return (
    <MatchPosition
      activity={props.classroom ? 'lesson' : 'match'}
      preferences={props.classroom ? CLASSROOM_LOOK : saved}
      player={
        props.livePlayer === 'white' || props.livePlayer === 'black'
          ? props.livePlayer
          : undefined
      }
      silent={props.sound === false}
      fen={props.position}
      fenSyncKey={props.syncKey}
      lastMove={playedMove(props.position, props.lastAction)}
      orientation={requireTwoPlayerSide(props.orientation)}
      onBrowse={props.onBrowse}
      interactive={props.interactive && !props.onBrowse}
      arrival={props.arrival}
      onSelectionChange={props.onSelectionChange}
      guide={props.guide ?? chessMoveSquares(props.suggested)}
      onMove={(move) =>
        props.interactive &&
        props.onAction(
          chess960Action(props.position, move) ??
            move.from + move.to + (move.promotion ?? '')
        )
      }
      testId={props.testId}
    />
  );
}
function chessTurnStatus(
  position: string,
  viewer: GameSide | null,
  nameOf: (side: GameSide) => string | null
): string | null {
  if (!chessPositionInCheck(position)) return null;
  const mover = position.split(' ')[1] === 'b' ? 'black' : 'white';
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
  read: (position) => (isChess960(position) ? CHESS960 : 'standard'),
  encode: (rules) => rules,
};

function chessVariant(position: string): string | undefined {
  return isChess960(position) ? t`Chess960` : undefined;
}

export const chessPresentation: GameClientPresentation = {
  historyNumberedMoves: true,
  historyPositionKey: chessGameShared.capabilities.history.positionKey,
  historyVariant: chessVariant,
  Study: ChessStudy,
  directBoard: true,
  canFlip: true,
  cues: 'board-owned',
  name: () => t`Chess`,
  ruleReminder: (position) =>
    isChess960(position)
      ? t`Castle by moving your king onto your rook.`
      : t`In check? Move the king, block the check, or take the attacker.`,
  goal: () => t`Checkmate the other king to win.`,
  companion: async () =>
    (await import('./chess-companion')).chessCompanion satisfies ChessCompanion,
  Board: ChessGameBoard,
  sideLabel: (side) => (side === 'white' ? t`White` : t`Black`),
  frame: {
    drawOffers: true,
    playfield: 'square-grid',
    players: fixedPlayers(2),
    options: [chessRulesOption],
    variant: chessVariant,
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
    createBoard: boardOnly(ChessGameBoard),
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
