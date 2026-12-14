import type {
  GameRules,
  PlayedPosition,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';

export function chessMoveInput(action: string) {
  return {
    from: action.slice(0, 2),
    to: action.slice(2, 4),
    ...(action[4] === undefined ? {} : { promotion: action[4] }),
  };
}

function recorded(move: Move): RecordedMove {
  return {
    action: move.lan,
    label: move.san,
    before: move.before,
    after: move.after,
  };
}

type StandardLine = {
  readonly board: Chess;
  readonly moves: RecordedMove[];
  readonly pgn: string;
};

const MAX_LINES = 8;
const MAX_PLIES = 512;
const recent = new Map<string, StandardLine>();

function remember(position: string, line: StandardLine): void {
  if (line.moves.length > MAX_PLIES) return;
  recent.set(position, line);
  if (recent.size > MAX_LINES) {
    const oldest = recent.keys().next();
    if (!oldest.done) recent.delete(oldest.value);
  }
}

function startsWith(line: StandardLine, actions: readonly string[]): boolean {
  if (actions.length > line.moves.length) return false;
  for (const [index, action] of actions.entries())
    if (line.moves[index]?.action !== action) return false;
  return true;
}

function standardLine(actions: readonly string[]): StandardLine {
  const board = new Chess();
  const moves: RecordedMove[] = [];
  for (const action of actions)
    moves.push(recorded(board.move(chessMoveInput(action))));
  return { board, moves, pgn: '' };
}

type OtherLine = { readonly board: Chess; readonly moves: null };

const STANDARD_HEADERS = JSON.stringify(new Chess().getHeaders());

function resumedLine(board: Chess): StandardLine | OtherLine {
  if (
    board.moveNumber() > MAX_PLIES / 2 ||
    JSON.stringify(board.getHeaders()) !== STANDARD_HEADERS ||
    board.getComments().length > 0
  )
    return { board, moves: null };
  const moves = board.history({ verbose: true }).map(recorded);
  return { board, moves, pgn: '' };
}

function lineFor(
  position: string,
  history: string,
  actions: readonly string[]
): StandardLine | OtherLine {
  const held = recent.get(position);
  if (history !== '') {
    if (held?.pgn === history) return held;
    const board = actions.length > 0 ? new Chess() : new Chess(position);
    board.loadPgn(history);
    return resumedLine(board);
  }
  if (actions.length === 0 && position !== DEFAULT_POSITION)
    return { board: new Chess(position), moves: null };
  if (held?.moves.length === actions.length && startsWith(held, actions))
    return held;
  return standardLine(actions);
}

function updatedPgn(line: StandardLine | OtherLine, move: Move): string {
  if (line.moves === null || line.pgn === '') return line.board.pgn();
  const number = move.color === 'w' ? `${line.board.moveNumber()}. ` : '';
  return `${line.pgn.slice(0, -1)}${number}${move.san} *`;
}

function result(board: Chess): Pick<PlayedPosition, 'winner' | 'reason'> {
  if (board.isCheckmate())
    return {
      winner: board.turn() === 'w' ? 'black' : 'white',
      reason: 'checkmate',
    };
  if (board.isDraw())
    return {
      winner: 'draw',
      reason: board.isStalemate()
        ? 'stalemate'
        : board.isInsufficientMaterial()
          ? 'insufficient material'
          : board.isThreefoldRepetition()
            ? 'repetition'
            : 'fifty moves',
    };
  return { winner: null, reason: null };
}

export const playChess: GameRules['play'] = (
  position,
  action,
  history,
  actions
) => {
  const line = lineFor(position, history, actions);
  const { board } = line;
  if (board.isGameOver()) return null;
  if (recent.get(position) === line) recent.delete(position);
  try {
    const move = board.move(chessMoveInput(action));
    if (move.lan !== action) return null;
    const pgn = updatedPgn(line, move);
    const played: PlayedPosition = {
      position: move.after,
      history: pgn,
      turn: board.turn() === 'w' ? 'white' : 'black',
      label: move.san,
      ...result(board),
    };
    if (line.moves !== null) {
      line.moves.push(recorded(move));
      remember(move.after, { board, moves: line.moves, pgn });
    }
    return played;
  } catch {
    return null;
  }
};

export const replayChess: GameRules['replay'] = (actions, ply) => {
  const prefix = actions.slice(0, ply);
  if (prefix.length === 0) return DEFAULT_POSITION;
  for (const line of recent.values()) {
    if (!startsWith(line, prefix)) continue;
    const move = line.moves[prefix.length - 1];
    if (move !== undefined) return move.after;
  }
  const line = standardLine(prefix);
  const position = line.board.fen();
  remember(position, line);
  return position;
};

export const chessMoves: GameRules['moves'] = (position, history, actions) => {
  const line = lineFor(position, history, actions);
  if (line.moves === null)
    return line.board.history({ verbose: true }).map(recorded);
  return line.moves.map((move) => ({ ...move }));
};
