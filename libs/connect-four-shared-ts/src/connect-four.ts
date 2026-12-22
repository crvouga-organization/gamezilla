import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  BOARD_SPECS,
  type ConnectFourConfig,
  DEFAULT_CONFIG,
  decodeConfigTag,
  encodeConfigTag,
  isDefaultConfig,
} from './connect-four-config';
import {
  type ConnectFourStep,
  encodeStepToken,
  parseStepToken,
} from './connect-four-steps';

export const CONNECT_FOUR_ID = 'connect-four';
const CONNECT_FOUR_PREFIX = 'c4:1:';
const CONNECT_FOUR_V2_PREFIX = 'c4:2:';
export const COLUMNS = 7;
export const ROWS = 6;
export type Disc = 1 | 2;
type Cell = 0 | Disc;
export type ConnectFour = {
  readonly config: ConnectFourConfig;
  readonly columns: number;
  readonly rows: number;
  readonly connect: number;
  readonly board: readonly Cell[];
  readonly moves: readonly number[];
  readonly steps: readonly ConnectFourStep[];
  readonly turn: Disc;
  readonly result: 0 | Disc | 3;
  readonly winning: readonly number[];
  readonly scores: readonly [number, number];
  readonly round: number;
  readonly roundMoves: number;
};

type GridSpec = {
  readonly columns: number;
  readonly rows: number;
  readonly connect: number;
};

const CLASSIC_SPEC: GridSpec = { columns: COLUMNS, rows: ROWS, connect: 4 };

const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

export function newConnectFour(
  config: ConnectFourConfig = DEFAULT_CONFIG
): ConnectFour {
  const spec = BOARD_SPECS[config.board];
  return {
    config,
    columns: spec.columns,
    rows: spec.rows,
    connect: spec.connect,
    board: Array<Cell>(spec.columns * spec.rows).fill(0),
    moves: [],
    steps: [],
    turn: 1,
    result: 0,
    winning: [],
    scores: [0, 0],
    round: 1,
    roundMoves: 0,
  };
}

export function landingCell(game: ConnectFour, column: number): number | null {
  if (!Number.isInteger(column) || column < 0 || column >= game.columns)
    return null;
  for (let row = 0; row < game.rows; row++) {
    const cell = row * game.columns + column;
    if (game.board[cell] === 0) return cell;
  }
  return null;
}

export function legalColumns(game: ConnectFour): readonly number[] {
  assert.inRange(
    game.columns,
    1,
    64,
    'connect-four column count must be within valid board bounds'
  );
  return game.result === 0
    ? Array.from({ length: game.columns }, (_, c) => c).filter(
        (c) => landingCell(game, c) !== null
      )
    : [];
}

function lineFrom(
  cell: number,
  dir: readonly [number, number],
  spec: GridSpec
): readonly number[] {
  assert.inRange(
    spec.connect,
    1,
    64,
    'connect-four target run length must be within board bounds'
  );
  assert.positiveInteger(
    spec.columns,
    'connect-four grid columns must be a positive integer'
  );
  const [dx, dy] = dir;
  const startX = cell % spec.columns;
  const startY = Math.floor(cell / spec.columns);
  return Array.from({ length: spec.connect }, (_, n) => {
    const x = startX + dx * n;
    const y = startY + dy * n;
    return x >= 0 && x < spec.columns && y >= 0 && y < spec.rows
      ? y * spec.columns + x
      : -1;
  });
}

function winningCells(
  board: readonly Cell[],
  player: Disc,
  spec: GridSpec = CLASSIC_SPEC
): readonly number[] {
  const found = new Set<number>();
  const total = spec.columns * spec.rows;
  for (let cell = 0; cell < total; cell++) {
    if (board[cell] !== player) continue;
    for (const dir of DIRECTIONS) {
      const line = lineFrom(cell, dir, spec);
      if (!line.every((i) => i >= 0 && board[i] === player)) continue;
      for (const i of line) found.add(i);
    }
  }
  return [...found].sort((a, b) => a - b);
}

function runLength(
  board: readonly Cell[],
  cell: number,
  player: Disc,
  step: { readonly dx: number; readonly dy: number; readonly spec: GridSpec }
): number {
  const { dx, dy, spec } = step;
  assert.positiveInteger(
    spec.columns,
    'connect-four grid columns must be a positive integer'
  );
  let length = 0;
  for (let n = 1; n < spec.connect; n++) {
    const x = (cell % spec.columns) + n * dx;
    const y = Math.floor(cell / spec.columns) + n * dy;
    if (x < 0 || x >= spec.columns || y < 0 || y >= spec.rows) break;
    if (board[y * spec.columns + x] !== player) break;
    length++;
  }
  return length;
}

function winsAt(
  spec: GridSpec,
  board: readonly Cell[],
  cell: number,
  player: Disc
): boolean {
  return DIRECTIONS.some(
    ([dx, dy]) =>
      1 +
        runLength(board, cell, player, { dx, dy, spec }) +
        runLength(board, cell, player, { dx: -dx, dy: -dy, spec }) >=
      spec.connect
  );
}

export function canStillConnect(game: ConnectFour, side: Disc): boolean {
  if (game.config.mode === 'pop-out' || game.config.targetWins > 1) return true;
  const empty = game.board.filter((cell) => cell === 0).length;
  const discsLeft =
    game.turn === side ? Math.ceil(empty / 2) : Math.floor(empty / 2);
  return game.board.some((_, cell) =>
    DIRECTIONS.some((dir) => {
      const line = lineFrom(cell, dir, game).map((i) => game.board[i]);
      return (
        line.every((held) => held === 0 || held === side) &&
        line.filter((held) => held === 0).length <= discsLeft
      );
    })
  );
}

export function connectFourEndingReason(game: ConnectFour): string | null {
  if (game.result === 0) return null;
  if (game.result === 3 && game.config.targetWins > 1) return 'round limit';
  if (game.result === 3)
    return game.config.mode === 'pop-out' ? 'move limit' : 'full board';
  if (game.config.targetWins > 1) return 'match series';
  return game.connect === 5 ? 'five in a row' : 'four in a row';
}

function atRoundLimit(game: ConnectFour): boolean {
  return game.round >= game.config.targetWins * 4;
}

export function winningDrops(
  game: ConnectFour,
  side: Disc = game.turn
): number[] {
  if (
    atRoundLimit(game) &&
    game.scores[side === 1 ? 0 : 1] + 1 < game.config.targetWins
  )
    return [];
  if (game.result !== 0) return [];
  const wins: number[] = [];
  for (let column = 0; column < game.columns; column++) {
    const cell = landingCell(game, column);
    if (cell !== null && winsAt(game, game.board, cell, side))
      wins.push(column);
  }
  return wins;
}

function updatedScores(
  scores: readonly [number, number],
  winner: Disc | 3
): readonly [number, number] {
  if (winner === 1) return [scores[0] + 1, scores[1]];
  if (winner === 2) return [scores[0], scores[1] + 1];
  return scores;
}

type RoundOutcome = {
  readonly winner: 0 | Disc | 3;
  readonly winning: readonly number[];
};

function advanceSeries(
  game: ConnectFour,
  board: readonly Cell[],
  step: ConnectFourStep,
  outcome: RoundOutcome
): ConnectFour {
  const moves = [...game.moves, step.column];
  const steps = [...game.steps, step];
  const nextTurn: Disc = game.turn === 1 ? 2 : 1;
  const roundMoves = game.roundMoves + 1;
  const scores = updatedScores(
    game.scores,
    outcome.winner === 0 ? 3 : outcome.winner
  );
  const clinched =
    outcome.winner !== 3 &&
    (scores[0] >= game.config.targetWins ||
      scores[1] >= game.config.targetWins);
  if (clinched || atRoundLimit(game)) {
    return {
      ...game,
      board,
      moves,
      steps,
      turn: nextTurn,
      result: clinched ? outcome.winner : 3,
      winning: clinched ? outcome.winning : [],
      scores,
      roundMoves,
    };
  }
  const nextRound = game.round + 1;
  return {
    ...game,
    board: Array<Cell>(game.columns * game.rows).fill(0),
    moves,
    steps,
    turn: nextRound % 2 === 1 ? 1 : 2,
    result: 0,
    winning: [],
    scores,
    round: nextRound,
    roundMoves: 0,
  };
}

function finalizeStep(
  game: ConnectFour,
  board: readonly Cell[],
  step: ConnectFourStep,
  outcome: RoundOutcome
): ConnectFour {
  if (outcome.winner !== 0 && game.config.targetWins > 1)
    return advanceSeries(game, board, step, outcome);
  return {
    ...game,
    board,
    moves: [...game.moves, step.column],
    steps: [...game.steps, step],
    turn: game.turn === 1 ? 2 : 1,
    result: outcome.winner,
    winning: outcome.winning,
    roundMoves: game.roundMoves + 1,
  };
}

export function maxMovesPerRound(game: ConnectFour): number {
  const cells = game.columns * game.rows;
  return game.config.mode === 'pop-out' ? cells * 2 : cells;
}

export function dropDisc(
  game: ConnectFour,
  column: number,
  player: Disc = game.turn
): ConnectFour | null {
  if (game.result !== 0 || player !== game.turn) return null;
  const cell = landingCell(game, column);
  if (cell === null) return null;
  const board = [...game.board];
  board[cell] = player;
  const won = winsAt(game, board, cell, player);
  const winning = won ? winningCells(board, player, game) : [];
  const drawn =
    !won &&
    (noMovesLeft(game, board) || game.roundMoves + 1 >= maxMovesPerRound(game));
  return finalizeStep(
    game,
    board,
    { kind: 'drop', column },
    { winner: won ? player : drawn ? 3 : 0, winning }
  );
}

function noMovesLeft(game: ConnectFour, board: readonly Cell[]): boolean {
  if (board.includes(0)) return false;
  if (game.config.mode === 'classic') return true;
  const opponent = game.turn === 1 ? 2 : 1;
  return !board.slice(0, game.columns).includes(opponent);
}

function canPopColumn(
  game: ConnectFour,
  column: number,
  player: Disc
): boolean {
  if (game.result !== 0 || player !== game.turn) return false;
  if (game.config.mode !== 'pop-out') return false;
  if (!Number.isInteger(column) || column < 0 || column >= game.columns)
    return false;
  return game.board[column] === player;
}

function shiftColumnDown(game: ConnectFour, column: number): Cell[] {
  const board = [...game.board];
  for (let row = 0; row < game.rows - 1; row++) {
    board[row * game.columns + column] =
      board[(row + 1) * game.columns + column] ?? 0;
  }
  board[(game.rows - 1) * game.columns + column] = 0;
  return board;
}

function popOutcome(
  game: ConnectFour,
  board: readonly Cell[],
  player: Disc
): RoundOutcome {
  const ownWin = winningCells(board, player, game);
  if (ownWin.length >= game.connect) return { winner: player, winning: ownWin };
  const opponent: Disc = player === 1 ? 2 : 1;
  const oppWin = winningCells(board, opponent, game);
  if (oppWin.length >= game.connect)
    return { winner: opponent, winning: oppWin };
  const drawn = game.roundMoves + 1 >= maxMovesPerRound(game);
  return { winner: drawn ? 3 : 0, winning: [] };
}

function popColumn(
  game: ConnectFour,
  column: number,
  player: Disc
): ConnectFour | null {
  if (!canPopColumn(game, column, player)) return null;
  const board = shiftColumnDown(game, column);
  const outcome = popOutcome(game, board, player);
  return finalizeStep(game, board, { kind: 'pop', column }, outcome);
}

export function playStep(
  game: ConnectFour,
  step: ConnectFourStep
): ConnectFour | null {
  return step.kind === 'pop'
    ? popColumn(game, step.column, game.turn)
    : dropDisc(game, step.column, game.turn);
}

export function replayConnectFour(moves: readonly number[]): ConnectFour {
  if (moves.length > 42)
    throw new Error('Connect Four history exceeds board capacity');
  let game = newConnectFour();
  for (const column of moves) {
    const next = dropDisc(game, column);
    if (next === null) throw new Error('Invalid Connect Four history');
    game = next;
  }
  return game;
}

export function encodeConnectFour(game: ConnectFour): string {
  if (isDefaultConfig(game.config))
    return CONNECT_FOUR_PREFIX + game.moves.join('');
  return `${CONNECT_FOUR_V2_PREFIX}${encodeConfigTag(game.config)}:${game.steps
    .map(encodeStepToken)
    .join(',')}`;
}

function replayV2(position: string): ConnectFour {
  const rest = position.slice(CONNECT_FOUR_V2_PREFIX.length);
  if (rest.indexOf(':') !== 3)
    throw new Error('Invalid Connect Four ruleset or history');
  const config = decodeConfigTag(rest.slice(0, 3));
  if (config === null || isDefaultConfig(config))
    throw new Error('Invalid Connect Four ruleset or history');
  let game = newConnectFour(config);
  const body = rest.slice(4);
  if (body === '') return game;
  const tokens = body.split(',');
  const maxTotal = maxMovesPerRound(game) * config.targetWins * 4;
  if (tokens.length > maxTotal)
    throw new Error('Connect Four history exceeds board capacity');
  for (const token of tokens) {
    const step = parseStepToken(token, game.columns);
    if (step === null)
      throw new Error('Invalid Connect Four ruleset or history');
    const next = playStep(game, step);
    if (next === null) throw new Error('Invalid Connect Four history');
    game = next;
  }
  return game;
}

export function decodeConnectFour(position: string): ConnectFour {
  if (position.startsWith(CONNECT_FOUR_V2_PREFIX)) return replayV2(position);
  if (!/^c4:1:[0-6]{0,42}$/.test(position))
    throw new Error('Invalid Connect Four ruleset or history');
  return replayConnectFour(
    [...position.slice(CONNECT_FOUR_PREFIX.length)].map(Number)
  );
}
