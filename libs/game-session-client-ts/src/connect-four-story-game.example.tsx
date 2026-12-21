import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import {
  boardOnly,
  fixedPlayers,
  type GameOptionGroup,
  standardSeats,
  standingsFromWinner,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type {
  GameBoardProps,
  GamePresentation,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type GameBotChoices,
  type GameRules,
  type GameSide,
  type PlayedPosition,
  type RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';

const COLUMNS = 7;
const ROWS = 6;
const POSITION = /^connect-four:([3-5]):(standard|team):([0-6]*)$/;

type Table = {
  readonly target: number;
  readonly scoring: string;
  readonly moves: readonly number[];
};

function readTable(position: string): Table | null {
  const found = POSITION.exec(position);
  if (found === null) return null;
  const [, target = '4', scoring = 'standard', moves = ''] = found;
  return {
    target: Number(target),
    scoring,
    moves: [...moves].map(Number),
  };
}

function table(position: string): Table {
  const found = readTable(position);
  if (found === null) throw new Error(`Not a Connect Four table: ${position}`);
  return found;
}

function writeTable(shown: Table): string {
  return `connect-four:${shown.target}:${shown.scoring}:${shown.moves.join('')}`;
}

export const CONNECT_FOUR_START = 'connect-four:4:standard:';

export function connectFourAfter(moves: readonly number[]): string {
  return CONNECT_FOUR_START + moves.join('');
}

const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

function discs(moves: readonly number[]): ReadonlyMap<string, GameSide> {
  const heights = Array.from({ length: COLUMNS }, () => 0);
  const placed = new Map<string, GameSide>();
  moves.forEach((column, index) => {
    const row = heights[column] ?? 0;
    heights[column] = row + 1;
    placed.set(`${column},${row}`, index % 2 === 0 ? 'white' : 'black');
  });
  return placed;
}

function lineFrom(
  placed: ReadonlyMap<string, GameSide>,
  at: { readonly column: number; readonly row: number },
  target: number
): readonly number[] | undefined {
  const side = placed.get(`${at.column},${at.row}`);
  for (const [across, up] of DIRECTIONS) {
    const cells = Array.from({ length: target }, (_, step) => ({
      column: at.column + across * step,
      row: at.row + up * step,
    }));
    if (
      cells.every((cell) => placed.get(`${cell.column},${cell.row}`) === side)
    )
      return cells.map((cell) => cell.row * COLUMNS + cell.column);
  }
  return undefined;
}

function winningCells(shown: Table): readonly number[] | undefined {
  const placed = discs(shown.moves);
  for (const cell of placed.keys()) {
    const [column = 0, row = 0] = cell.split(',').map(Number);
    const line = lineFrom(placed, { column, row }, shown.target);
    if (line) return line;
  }
  return undefined;
}

/** The board alone, so games that reach it in another order compare equal. */
export function connectFourBoardKey(moves: readonly number[]): string {
  return [...discs(moves)]
    .map(([cell, side]) => cell + side)
    .sort((a, b) => (a < b ? -1 : 1))
    .join(';');
}

function columnLabel(column: number): string {
  return `Column ${column + 1}`;
}

function playColumn(position: string, action: string): PlayedPosition | null {
  const shown = readTable(position);
  if (shown === null || !legal(position).includes(action)) return null;
  const moves = [...shown.moves, Number(action)];
  const next = { ...shown, moves };
  const mover: GameSide = shown.moves.length % 2 === 0 ? 'white' : 'black';
  const won = winningCells(next) !== undefined;
  const full = moves.length === COLUMNS * ROWS;
  return {
    position: writeTable(next),
    history: moves.join(''),
    turn: mover === 'white' ? 'black' : 'white',
    label: columnLabel(Number(action)),
    winner: won ? mover : full ? 'draw' : null,
    reason: won ? 'four in a row' : full ? 'full board' : null,
  };
}

function legal(position: string): readonly string[] {
  const shown = readTable(position);
  if (shown === null || winningCells(shown)) return [];
  return Array.from({ length: COLUMNS }, (_, column) => column)
    .filter(
      (column) => shown.moves.filter((move) => move === column).length < ROWS
    )
    .map(String);
}

/** The drops as a finished game records them. */
export function connectFourMoves(
  columns: readonly number[],
  start: string = CONNECT_FOUR_START
): readonly RecordedMove[] {
  let before = start;
  return columns.map((column) => {
    const played = playColumn(before, String(column));
    if (played === null) throw new Error(`Column ${column} cannot be played`);
    const move = {
      action: String(column),
      label: played.label,
      before,
      after: played.position,
    };
    before = played.position;
    return move;
  });
}

const OPTIONS: readonly GameOptionGroup[] = [
  {
    kind: 'count',
    id: 'target',
    label: () => 'Discs in a row',
    min: 3,
    max: 5,
    default: 4,
    read: (position) => table(position).target,
    encode: (value) => `target-${value}`,
  },
  {
    kind: 'choice',
    id: 'scoring',
    label: () => 'Scoring',
    default: 'standard',
    options: [
      { value: 'standard', label: () => 'First line wins' },
      { value: 'team', label: () => 'Shared score' },
    ],
    read: (position) => table(position).scoring,
    encode: String,
  },
];

function configure(position: string, choice: string): string | null {
  const shown = readTable(position);
  if (shown === null) return null;
  const target = /^target-([3-5])$/.exec(choice)?.[1];
  if (target !== undefined)
    return writeTable({ ...shown, target: Number(target) });
  return ['standard', 'team'].includes(choice)
    ? writeTable({ ...shown, scoring: choice })
    : null;
}

export const CONNECT_FOUR_RULES: GameRules = {
  id: games.connectFour,
  initial: () => CONNECT_FOUR_START,
  recognizes: (position) => POSITION.test(position),
  cooperative: (position) => readTable(position)?.scoring === 'team',
  configuration: {
    apply: configure,
    restart: (position) => writeTable({ ...table(position), moves: [] }),
  },
  play: playColumn,
  replay: (actions, ply) => connectFourAfter(actions.slice(0, ply).map(Number)),
  legal,
  canWin: () => true,
  moves: (position) =>
    connectFourMoves(
      table(position).moves,
      writeTable({ ...table(position), moves: [] })
    ),
};

function StoryBoard(props: GameBoardProps): JSX.Element {
  return (
    <ConnectFourStoryBoard
      moves={table(props.position).moves}
      interactive={props.interactive}
      winning={winningCells(table(props.position))}
      onDrop={(column) => props.onAction(String(column))}
    />
  );
}

function sideLabel(side: GameSide): string {
  return side === 'white' ? 'Red circle' : 'Yellow diamond';
}

export const CONNECT_FOUR_PRESENTATION: GamePresentation<JSX.Element> = {
  id: games.connectFour,
  name: () => 'Connect Four',
  canFlip: true,
  Board: StoryBoard,
  sideLabel,
  endingDescription: (reason) =>
    reason === 'four in a row' ? 'Four in a row.' : undefined,
  endingLabel: String,
  historyVariant: (position) =>
    table(position).target === 4 ? '' : `${table(position).target} in a row`,
  cues: () => [],
  frame: {
    drawOffers: true,
    players: fixedPlayers(2),
    options: OPTIONS,
    seats: standardSeats(),
    createBoard: boardOnly(StoryBoard),
    turnStatus: () => null,
    result: (_position, winner) => ({
      scoreLabel: null,
      standings: standingsFromWinner(winner, ['white', 'black']),
    }),
  },
};

/** Plays the first open column nearest the middle. */
export const CONNECT_FOUR_BOTS: GameBotChoices = {
  difficulties: ['easy', 'medium', 'hard'],
  choose: (position) => {
    const open = legal(position);
    return (
      ['3', '2', '4', '1', '5', '0', '6'].find((column) =>
        open.includes(column)
      ) ?? null
    );
  },
};

export const CONNECT_FOUR_GAMES = createTurnGames([
  { rules: CONNECT_FOUR_RULES, capabilities: { 'vs-human': {} } },
]);
