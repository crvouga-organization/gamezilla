import { decodeConnectFour } from '@libs/connect-four-shared-ts/connect-four';
import { nextPick } from '@libs/game-scenarios-harness-ts/draws';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { numbersBelow } from './counting';
import type { Referee, Verdict } from './referee';

type Side = 1 | 2;
type Columns = readonly (readonly Side[])[];
type FourBoard = {
  readonly tag: string;
  readonly rows: number;
  readonly line: number;
  readonly pops: boolean;
  readonly target: number;
  readonly columns: Columns;
  readonly turn: Side;
  readonly round: number;
  readonly moves: number;
  readonly wins: readonly [number, number];
  readonly verdict: Verdict;
};

const NAMES = { 1: 'white', 2: 'black' } as const;
const SIZES: Readonly<Record<string, readonly [number, number, number]>> = {
  7: [7, 6, 4],
  8: [8, 7, 4],
  9: [9, 7, 5],
};
const UNDECIDED: Verdict = { winner: null, reason: null };
const LINES = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

function empty(count: number): Columns {
  return numbersBelow(count).map(() => []);
}

function open(position: string): FourBoard {
  const [, version, tag = ''] = position.split(':');
  const [mode, size, wins] = version === '1' ? ['c', '7', '1'] : [...tag];
  const [columns, rows, line] = present(
    SIZES[size ?? ''],
    'a Connect Four position names its board'
  );
  return {
    tag: version === '1' ? '' : tag,
    rows,
    line,
    pops: mode === 'p',
    target: Number(wins),
    columns: empty(columns),
    turn: 1,
    round: 1,
    moves: 0,
    wins: [0, 0],
    verdict: UNDECIDED,
  };
}

function isLine(
  columns: Columns,
  side: Side,
  cells: readonly (readonly [number, number])[]
): boolean {
  return cells.every(([column, row]) => columns[column]?.[row] === side);
}

function linesFrom(column: number, row: number, length: number) {
  const steps = numbersBelow(length);
  return LINES.map(([right, up]) =>
    steps.map((step) => [column + right * step, row + up * step] as const)
  );
}

function hasLine(columns: Columns, side: Side, length: number): boolean {
  return columns.some((discs, column) =>
    discs.some((_, row) =>
      linesFrom(column, row, length).some((cells) =>
        isLine(columns, side, cells)
      )
    )
  );
}

function read(board: FourBoard, action: string) {
  const text =
    board.tag === ''
      ? action
      : action.startsWith(`${board.tag}:`)
        ? action.slice(board.tag.length + 1)
        : '';
  const [, pop, column] = /^(p?)(\d)$/.exec(text) ?? [];
  return column === undefined
    ? null
    : { pop: pop === 'p', column: Number(column) };
}

function allows(board: FourBoard, action: string): boolean {
  const wanted = read(board, action);
  if (board.verdict.winner !== null || wanted === null) return false;
  const discs = board.columns[wanted.column];
  if (discs === undefined) return false;
  return wanted.pop
    ? board.pops && discs[0] === board.turn
    : discs.length < board.rows;
}

function written(board: FourBoard, column: number, pop: boolean): string {
  const text = `${pop ? 'p' : ''}${String(column)}`;
  return board.tag === '' ? text : `${board.tag}:${text}`;
}

function legal(board: FourBoard): readonly string[] {
  return board.columns
    .flatMap((_, column) => [
      written(board, column, false),
      written(board, column, true),
    ])
    .filter((action) => allows(board, action));
}

function roundWinner(board: FourBoard, mover: Side): Side | 'draw' | null {
  const { columns, line, rows } = board;
  const other: Side = mover === 1 ? 2 : 1;
  if (hasLine(columns, mover, line)) return mover;
  if (hasLine(columns, other, line)) return other;
  const full = columns.every((discs) => discs.length === rows);
  const popped = columns.some((discs) => discs[0] === other);
  const tooLong = board.pops && board.moves >= 2 * columns.length * rows;
  return tooLong || (full && !(board.pops && popped)) ? 'draw' : null;
}

function reasonFor(board: FourBoard, drawn: boolean): string {
  if (board.target > 1) return drawn ? 'round limit' : 'match series';
  if (drawn) return board.pops ? 'move limit' : 'full board';
  return board.line === 5 ? 'five in a row' : 'four in a row';
}

function afterRound(board: FourBoard, winner: Side | 'draw'): FourBoard {
  const wins = [
    board.wins[0] + (winner === 1 ? 1 : 0),
    board.wins[1] + (winner === 2 ? 1 : 0),
  ] as const;
  const won = winner !== 'draw' && wins[winner - 1] === board.target;
  const last = board.target === 1 || board.round >= board.target * 4;
  if (won || last)
    return {
      ...board,
      wins,
      verdict: {
        winner: won ? NAMES[winner] : 'draw',
        reason: reasonFor(board, !won),
      },
    };
  const round = board.round + 1;
  return {
    ...board,
    wins,
    round,
    moves: 0,
    columns: empty(board.columns.length),
    turn: round % 2 === 1 ? 1 : 2,
  };
}

function play(board: FourBoard, action: string): FourBoard {
  const wanted = present(read(board, action) ?? undefined, 'a legal action');
  const mover = board.turn;
  const after: FourBoard = {
    ...board,
    moves: board.moves + 1,
    turn: mover === 1 ? 2 : 1,
    columns: board.columns.map((discs, column) => {
      if (column !== wanted.column) return discs;
      return wanted.pop ? discs.slice(1) : [...discs, mover];
    }),
  };
  const winner = roundWinner(after, mover);
  return winner === null ? after : afterRound(after, winner);
}

function boardText(
  cells: readonly number[],
  round: number,
  wins: readonly number[] | null
): string {
  return `${cells.join('')} round ${String(round)} wins ${wins?.join('-') ?? 'not counted'}`;
}

function winningAction(board: FourBoard): string | null {
  const { round, turn, verdict } = board;
  return (
    legal(board).find((action) => {
      const after = play(board, action);
      return (
        after.verdict.winner === NAMES[turn] ||
        (verdict.winner === null && after.round > round)
      );
    }) ?? null
  );
}

function mirroredTokens(tokens: string, columns: number): string {
  return tokens.replace(/\d/g, (column) =>
    String(columns - 1 - Number(column))
  );
}

function columnsAt(position: string): number {
  const [, version, tag = ''] = position.split(':');
  return version === '1' ? 7 : Number(tag[1]);
}

export const CONNECT_FOUR_REFEREE: Referee<FourBoard> = {
  options: [
    'classic',
    'pop-out',
    '7x6',
    '8x7',
    '9x7-5',
    'series-1',
    'series-2',
    'series-3',
  ],
  open,
  allows,
  legal,
  play,
  nearer: winningAction,
  candidate: (board, pick) =>
    written(
      board,
      pick % (board.columns.length + 1),
      board.pops ? nextPick(pick) % 3 === 0 : nextPick(pick) % 20 === 0
    ),
  turn: ({ turn }) => NAMES[turn],
  verdict: ({ verdict }) => verdict,
  board: ({ columns, rows, round, wins, target }) =>
    boardText(
      numbersBelow(rows).flatMap((row) =>
        columns.map((discs) => discs[row] ?? 0)
      ),
      round,
      target > 1 ? wins : null
    ),
  shown: (position) => {
    const { board, round, scores, config } = decodeConnectFour(position);
    return boardText(board, round, config.targetWins > 1 ? scores : null);
  },
  mirror: {
    action: (action, position) => {
      const at = action.lastIndexOf(':') + 1;
      return (
        action.slice(0, at) +
        mirroredTokens(action.slice(at), columnsAt(position))
      );
    },
    position: (position) => {
      const at = position.lastIndexOf(':') + 1;
      return (
        position.slice(0, at) +
        mirroredTokens(position.slice(at), columnsAt(position))
      );
    },
  },
};
