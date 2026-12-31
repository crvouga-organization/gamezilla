import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { isEqual } from '@platform/equal-shared/is-equal';
import { repertoireMove } from '@product/chess-companion-shared/openings';
import {
  type Level,
  type Opponent,
  practiceMove,
} from '@product/chess-match-shared/practice-opponent';
import { isDrawnPosition, legalMoves } from '@product/chess-rules-shared/moves';
import type { Variant, variantLine } from '@product/chess-rules-shared/variant';
import { createMemo, createSignal } from 'solid-js';
import { MAX_PLIES, type TrainingSide } from './study-book';
import { firstSide, START, type StudyMove } from './study-lines';
import { useStudyPosition } from './study-session';

export { levels } from '@product/chess-match-shared/practice-opponent';

export type ComputerGame = {
  position: string;
  history?: readonly StudyMove[];
  variant?: Variant | undefined;
  side: TrainingSide;
  level: Level;
  opponent: Opponent;
};

type Outcome =
  | TrainingSide
  | 'stalemate'
  | 'repetition'
  | 'draw'
  | 'limit'
  | 'w'
  | 'b';

function repetitionKey(fen: string) {
  return fen.split(' ', 4).join(' ');
}

function startingKey(fen: string) {
  const key = repetitionKey(fen);
  if (key.endsWith(' -') || legalMoves(fen).some((m) => m.isEnPassant))
    return key;
  return key.replace(/ [a-h][36]$/, ' -');
}

function result(
  root: string,
  board: ReturnType<typeof useStudyPosition>
): Outcome | null {
  const moves = board.moves();
  const variant = board.outcome();
  if (variant)
    return variant.result ?? (moves.length >= MAX_PLIES ? 'limit' : null);
  const fen = board.fen();
  const status = board.boardStatus();
  if (status?.isCheckmate)
    return firstSide(fen) === 'white' ? 'black' : 'white';
  if (status?.isStalemate) return 'stalemate';
  if (status?.isDraw) return 'draw';
  if (repeated(root, moves, repetitionKey(fen))) return 'repetition';
  return moves.length >= MAX_PLIES ? 'limit' : null;
}

function repeated(root: string, moves: readonly StudyMove[], key: string) {
  let count = Number(root === key);
  return moves.some((move) => repetitionKey(move.fen) === key && ++count === 3);
}

function chooseReply(
  fen: string,
  outcome: ReturnType<typeof variantLine>,
  bookMove?: string
) {
  const moves = legalMoves(fen);
  const mate = moves.find((move) => move.san.endsWith('#'));
  const known = mate ?? moves.find((move) => move.san === bookMove);
  if (known) return known.uci;
  if (!outcome) return undefined;
  return (
    variantReply(moves, outcome) ??
    (isDrawnPosition(fen) ? moves[0]?.uci : undefined)
  );
}

function variantReply(
  moves: ReturnType<typeof legalMoves>,
  outcome: NonNullable<ReturnType<typeof variantLine>>
) {
  if (outcome.variant === 'Three-check') {
    const check = moves.find((move) => move.san.endsWith('+'));
    if (check) return check.uci;
  }
  if (outcome.variant === 'King of the Hill') {
    const kings = moves
      .filter((move) => move.san.startsWith('K'))
      .sort((a, b) => distance(a.to) - distance(b.to));
    if (kings[0] && distance(kings[0].to) < distance(kings[0].from))
      return kings[0].uci;
  }
  if (outcome.variant === 'Chess960' && outcome.castles[0])
    return outcome.castles[0].uci;
  return undefined;
}

function distance(square: string) {
  return (
    Math.abs(square.charCodeAt(0) - 100.5) + Math.abs(Number(square[1]) - 4.5)
  );
}

function useOpening(repertoire: boolean, opponent: Opponent) {
  const [counter, setCounter] = createSignal(opponent === 'kit');
  const next = (moves: readonly StudyMove[]) =>
    repertoire
      ? repertoireMove(
          moves.map((move) => move.san),
          counter() ? 'counterplay' : 'classical'
        )
      : undefined;
  return {
    repertoire,
    counter,
    switchStyle: () => setCounter((old) => !old),
    next,
  };
}

function useReplyTimer(
  board: ReturnType<typeof useStudyPosition>,
  waiting: () => boolean,
  reply: () => StudyMove | null | undefined,
  failed: () => void
) {
  const timers = useTimers();
  const { moves, revision, setMoves } = board;
  let timer: unknown;
  const cancel = () => {
    if (timer !== undefined) timers.clearTimeout(timer);
    timer = undefined;
  };
  createSteadyEffect(
    () => (waiting() ? { line: moves(), revision: revision() } : null),
    (turn) => {
      if (!turn) return;
      const { line } = turn;
      timer = timers.setTimeout(() => {
        timer = undefined;
        if (!isEqual(moves(), line) || !waiting()) return;
        const move = reply();
        if (move) setMoves([...line, move]);
        else failed();
      }, 340);
      return cancel;
    }
  );
  return cancel;
}

export function useStudyComputer(config: ComputerGame, random: () => number) {
  const { position, side, level, opponent, history = [], variant } = config;
  const root = startingKey(position);
  const board = useStudyPosition(position, history, variant);
  const { moves, fen, replace, nextMove, setMoves } = board;
  const [failed, setFailed] = createSignal(false);
  const { next, ...opening } = useOpening(
    position === START && !variant,
    opponent
  );
  const outcome = createMemo(() => result(root, board));
  const playerTurn = () => firstSide(fen()) === side;
  const waiting = () => !outcome() && !playerTurn() && !failed();
  const interactive = () => !outcome() && playerTurn();
  function reply() {
    try {
      const book = next(moves());
      const preferred =
        variant || book ? chooseReply(fen(), board.outcome(), book) : undefined;
      const uci = preferred ?? practiceMove(fen(), level, opponent, random);
      return uci ? nextMove(uci) : null;
    } catch {
      return null;
    }
  }
  const attempt = (uci: string) => {
    if (!interactive()) return;
    const move = nextMove(uci);
    if (move) setMoves([...moves(), move]);
  };
  const cancel = useReplyTimer(board, waiting, reply, () => setFailed(true));
  const rewind = (length: number) => {
    cancel();
    setFailed(false);
    replace(moves().slice(0, length));
  };
  const decision = () => moves().length - (playerTurn() ? 2 : 1);
  const canUndo = () => decision() >= history.length;
  const undo = () => {
    if (canUndo()) rewind(decision());
  };
  return {
    fen,
    moves,
    revision: board.revision,
    boardStatus: board.boardStatus,
    variantState: board.outcome,
    historyLength: history.length,
    ...opening,
    outcome,
    waiting,
    failed,
    interactive,
    attempt,
    canUndo,
    undo,
    reset: () => rewind(history.length),
    retry: () => setFailed(false),
  };
}
