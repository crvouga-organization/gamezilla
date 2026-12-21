import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { positionPartOf } from '@pkgs/chess-rules-shared-ts/fen';
import type {
  GameRules,
  PlayedPosition,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';
import { readChessPosition } from './chess-position';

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

class Repetitions {
  private readonly visits = new Map<string, number>();
  threefold = false;

  constructor(board: Chess) {
    this.record(board.fen());
  }

  record(position: string): void {
    assert.nonEmptyString(position, 'chess position FEN must be non-empty');
    const key = positionPartOf(position);
    const count = (this.visits.get(key) ?? 0) + 1;
    this.visits.set(key, count);
    this.threefold = count >= 3;
  }
}

type StandardLine = {
  readonly board: Chess;
  readonly repetitions: Repetitions;
  readonly moves: RecordedMove[];
  readonly pgn: string;
};

type LastPlay = {
  readonly action: string;
  readonly prevPgn: string;
  readonly played: PlayedPosition;
};

const MAX_LINES = 8;
const MAX_PLIES = 512;
const recent = new Map<string, StandardLine>();
const recentPlays = new Map<string, LastPlay>();

function cachedPlay(
  position: string,
  action: string,
  history: string,
  actions: readonly string[]
): PlayedPosition | null {
  if (history === '' || actions.length > 0) return null;
  const hit = recentPlays.get(position);
  if (hit && hit.action === action && hit.prevPgn === history)
    return { ...hit.played };
  return null;
}

function recordPlay(position: string, entry: LastPlay): void {
  recentPlays.clear();
  recentPlays.set(position, entry);
}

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

function initialBoard(position: string): Chess {
  if (position === DEFAULT_POSITION) return new Chess();
  const board = readChessPosition(position);
  if (!board) throw new Error('Invalid chess setup');
  return board;
}

function standardLine(
  actions: readonly string[],
  start = DEFAULT_POSITION
): StandardLine {
  const board = initialBoard(start);
  const repetitions = new Repetitions(board);
  const moves: RecordedMove[] = [];
  for (const action of actions) {
    if (repetitions.threefold || board.isGameOver())
      throw new Error('Chess replay continues after the game ended');
    const move = board.move(chessMoveInput(action));
    if (move.lan !== action)
      throw new Error('Noncanonical chess replay action');
    repetitions.record(move.after);
    moves.push(recorded(move));
  }
  return { board, moves, repetitions, pgn: '' };
}

type OtherLine = Pick<StandardLine, 'board' | 'repetitions'> & {
  readonly moves: null;
};

const STANDARD_HEADERS = JSON.stringify(new Chess().getHeaders());

function setupBeforePgnNormalization(history: string): string | undefined {
  const tags = /\s*\[\s*([a-zA-Z]+)\s*"([^"]*)"\s*\]/gy;
  const values = new Map<string, string>();
  for (const [, name, value] of history.matchAll(tags)) {
    const key = name?.toLowerCase();
    if (key !== 'setup' && key !== 'fen') continue;
    if (values.has(key)) throw new Error('Duplicate chess setup header');
    values.set(key, value ?? '');
  }
  const start = values.get('fen');
  const setup = values.get('setup');
  if (setup !== undefined && setup !== (start ? '1' : '0'))
    throw new Error('Invalid chess setup header');
  return start;
}

function resumedLine(
  position: string,
  history: string
): StandardLine | OtherLine {
  const start = setupBeforePgnNormalization(history);
  const board = new Chess();
  board.loadPgn(history);
  const headers = board.getHeaders();
  const imported = board.history({ verbose: true });
  const verified = standardLine(
    imported.map((move) => move.lan),
    start
  );
  if (verified.board.fen() !== position || board.fen() !== position)
    throw new Error('Saved chess line does not match the position');
  if (
    start !== undefined ||
    board.moveNumber() > MAX_PLIES / 2 ||
    JSON.stringify(headers) !== STANDARD_HEADERS ||
    board.getComments().length > 0
  )
    return { board, repetitions: verified.repetitions, moves: null };
  return { ...verified, board };
}

function lineFor(
  position: string,
  history: string,
  actions: readonly string[]
): StandardLine | OtherLine {
  const held = recent.get(position);
  if (history !== '') {
    if (held?.pgn === history) return held;
    return resumedLine(position, history);
  }
  if (actions.length === 0 && position !== DEFAULT_POSITION)
    return { ...standardLine([], position), moves: null };
  if (held?.moves.length === actions.length && startsWith(held, actions))
    return held;
  return standardLine(actions);
}

function updatedPgn(line: StandardLine | OtherLine, move: Move): string {
  if (line.moves === null || line.pgn === '') return line.board.pgn();
  const number = move.color === 'w' ? `${line.board.moveNumber()}. ` : '';
  return `${line.pgn.slice(0, -1)}${number}${move.san} *`;
}

function result(
  board: Chess,
  repeated: boolean
): Pick<PlayedPosition, 'winner' | 'reason'> {
  if (board.isCheckmate())
    return {
      winner: board.turn() === 'w' ? 'black' : 'white',
      reason: 'checkmate',
    };
  if (repeated || board.isDraw())
    return {
      winner: 'draw',
      reason: board.isStalemate()
        ? 'stalemate'
        : board.isInsufficientMaterial()
          ? 'insufficient material'
          : repeated
            ? 'repetition'
            : 'fifty moves',
    };
  return { winner: null, reason: null };
}

function checkedLine(
  position: string,
  history: string,
  actions: readonly string[]
) {
  const line = lineFor(position, history, actions);
  if (history === '' && actions.length > 0 && line.board.fen() !== position)
    throw new Error('Saved chess line does not match the position');
  if (history !== '' && actions.length > 0) {
    const moves =
      line.moves ?? line.board.history({ verbose: true }).map(recorded);
    if (
      moves.length !== actions.length ||
      moves.some((move, index) => move.action !== actions[index])
    )
      throw new Error('Saved chess line does not match the actions');
  }
  return line;
}

export function boardForRecord(position: string, history: string): Chess {
  if (history === '') return initialBoard(position);
  return resumedLine(position, history).board;
}

export const playChess: GameRules['play'] = (
  position,
  action,
  history,
  actions
) => {
  const cached = cachedPlay(position, action, history, actions);
  if (cached !== null) return cached;
  try {
    const line = checkedLine(position, history, actions);
    const { board, repetitions } = line;
    if (repetitions.threefold || board.isGameOver()) return null;
    const prevPgn = line.moves === null ? '' : line.pgn;
    if (recent.get(position) === line) recent.delete(position);
    const move = board.move(chessMoveInput(action));
    if (move.lan !== action) return null;
    repetitions.record(move.after);
    const pgn = updatedPgn(line, move);
    const played: PlayedPosition = {
      position: move.after,
      history: pgn,
      turn: board.turn() === 'w' ? 'white' : 'black',
      label: move.san,
      ...result(board, repetitions.threefold),
    };
    if (line.moves !== null) {
      line.moves.push(recorded(move));
      remember(move.after, { board, moves: line.moves, repetitions, pgn });
      recordPlay(position, { action, prevPgn, played });
    }
    return played;
  } catch {
    return null;
  }
};

export const replayChess: GameRules['replay'] = (actions, ply) => {
  if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
    throw new Error('Invalid chess replay position');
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
  const line = checkedLine(position, history, actions);
  if (line.moves === null)
    return line.board.history({ verbose: true }).map(recorded);
  return line.moves.map((move) => ({ ...move }));
};
