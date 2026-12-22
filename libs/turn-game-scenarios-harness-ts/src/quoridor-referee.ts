import {
  chosen,
  nextPick,
  pickBelow,
} from '@libs/game-scenarios-harness-ts/draws';
import { decodeQuoridor } from '@libs/quoridor-shared-ts/quoridor';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { columnOf, numbersBelow, rowOf, seatAfter } from './counting';
import type { Referee, Verdict } from './referee';

type Square = { readonly x: number; readonly y: number };
type Paths = {
  readonly mode: string;
  readonly size: number;
  readonly pawns: readonly Square[];
  readonly left: readonly number[];
  readonly walls: readonly string[];
  readonly closed: ReadonlySet<number>;
  readonly turn: number;
  readonly winner: number | null;
};

const TWO = ['white', 'black'] as const;
const FOUR = ['white', 'black', 'red', 'blue'] as const;
const WALLS: Readonly<Record<string, number>> = {
  classic: 10,
  four: 5,
  hill: 5,
};
const REASONS: Readonly<Record<string, string>> = {
  classic: 'opposite row reached',
  four: 'opposite edge reached',
  hill: 'hill reached',
};
const WAYS = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
] as const;

function named({ x, y }: Square): string {
  return `${String.fromCharCode(97 + x)}${String(y + 1)}`;
}

function squareAt(text: string): Square {
  return { x: text.charCodeAt(0) - 97, y: Number(text.slice(1, 2)) - 1 };
}

function same(first: Square, second: Square): boolean {
  return first.x === second.x && first.y === second.y;
}

function moved(from: Square, way: Square): Square {
  return { x: from.x + way.x, y: from.y + way.y };
}

function open(position: string): Paths {
  const [, version, mode = '', size, walls] = position.split(':');
  const width = version === '1' ? 9 : Number(size);
  const each =
    version === '1' ? present(WALLS[mode], 'a known mode') : Number(walls);
  const middle = (width - 1) / 2;
  const south = { x: middle, y: 0 };
  const west = { x: 0, y: middle };
  const north = { x: middle, y: width - 1 };
  const east = { x: width - 1, y: middle };
  const pawns =
    mode === 'classic' ? [south, north] : [south, west, north, east];
  return {
    mode,
    size: width,
    pawns,
    left: pawns.map(() => each),
    walls: [],
    closed: new Set(),
    turn: 0,
    winner: null,
  };
}

function onBoard({ size }: Paths, { x, y }: Square): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

const BORDERS = 100;

function border(from: Square, way: Square): number {
  const x = Math.min(from.x, from.x + way.x);
  const y = Math.min(from.y, from.y + way.y);
  return (way.x === 0 ? BORDERS : 0) + y * 10 + x;
}

function closedBy(wall: string): readonly number[] {
  const at = squareAt(wall);
  return wall.endsWith('h')
    ? [
        border(at, { x: 0, y: 1 }),
        border({ x: at.x + 1, y: at.y }, { x: 0, y: 1 }),
      ]
    : [
        border(at, { x: 1, y: 0 }),
        border({ x: at.x, y: at.y + 1 }, { x: 1, y: 0 }),
      ];
}

function isOpen(paths: Paths, from: Square, way: Square): boolean {
  return (
    onBoard(paths, moved(from, way)) && !paths.closed.has(border(from, way))
  );
}

function taken({ pawns }: Paths, square: Square): boolean {
  return pawns.some((pawn) => same(pawn, square));
}

function steps(paths: Paths): readonly Square[] {
  const from = present(paths.pawns[paths.turn], 'a pawn to move');
  return WAYS.filter((way) => isOpen(paths, from, way)).flatMap((way) => {
    const next = moved(from, way);
    if (!taken(paths, next)) return [next];
    const behind = moved(next, way);
    if (isOpen(paths, next, way) && !taken(paths, behind)) return [behind];
    return WAYS.filter((side) => side.x * way.x + side.y * way.y === 0)
      .filter((side) => isOpen(paths, next, side))
      .map((side) => moved(next, side))
      .filter((square) => !taken(paths, square));
  });
}

function atGoal(paths: Paths, player: number, { x, y }: Square): boolean {
  const last = paths.size - 1;
  const middle = last / 2;
  if (paths.mode === 'hill') return x === middle && y === middle;
  if (paths.mode === 'classic') return y === (player === 0 ? last : 0);
  return present(
    [y === last, x === last, y === 0, x === 0][player],
    'a player'
  );
}

function stepsToGoal(paths: Paths, player: number, start: Square): number {
  const lengths = new Map([[start.y * 10 + start.x, 0]]);
  const waiting = [start];
  for (const square of waiting) {
    const length = lengths.get(square.y * 10 + square.x) ?? 0;
    if (atGoal(paths, player, square)) return length;
    for (const way of WAYS) {
      const next = moved(square, way);
      const key = next.y * 10 + next.x;
      if (lengths.has(key) || !isOpen(paths, square, way)) continue;
      lengths.set(key, length + 1);
      waiting.push(next);
    }
  }
  return Number.POSITIVE_INFINITY;
}

function fits(paths: Paths, wall: string): boolean {
  const at = squareAt(wall);
  const last = paths.size - 2;
  if (at.x < 0 || at.y < 0 || at.x > last || at.y > last) return false;
  const kind = wall.slice(2);
  const [dx, dy] = kind === 'h' ? [1, 0] : [0, 1];
  const clash = [
    `${named(at)}h`,
    `${named(at)}v`,
    `${named({ x: at.x + dx, y: at.y + dy })}${kind}`,
    ...(at.x - dx < 0 || at.y - dy < 0
      ? []
      : [`${named({ x: at.x - dx, y: at.y - dy })}${kind}`]),
  ];
  return !paths.walls.some((standing) => clash.includes(standing));
}

function mayWall(paths: Paths, wall: string): boolean {
  if ((paths.left[paths.turn] ?? 0) === 0 || !fits(paths, wall)) return false;
  const after = {
    ...paths,
    closed: new Set([...paths.closed, ...closedBy(wall)]),
  };
  return paths.pawns.every((pawn, player) =>
    Number.isFinite(stepsToGoal(after, player, pawn))
  );
}

function everyWall({ size }: Paths): readonly string[] {
  const across = size - 1;
  return numbersBelow(across * across)
    .map((cell) => named({ x: columnOf(cell, across), y: rowOf(cell, across) }))
    .flatMap((at) => [`${at}h`, `${at}v`]);
}

function moves(paths: Paths): readonly string[] {
  return [
    ...new Set(steps(paths).map(named)),
    ...everyWall(paths).filter((wall) => mayWall(paths, wall)),
  ];
}

function legal(paths: Paths): readonly string[] {
  if (paths.winner !== null) return [];
  const all = moves(paths);
  return all.length === 0 && paths.pawns.length > 2 ? ['pass'] : all;
}

function allows(paths: Paths, action: string): boolean {
  if (paths.winner !== null) return false;
  if (action === 'pass') return legal(paths).includes('pass');
  if (/^[a-i][1-9]$/.test(action))
    return steps(paths).some((square) => named(square) === action);
  return /^[a-i][1-9][hv]$/.test(action) && mayWall(paths, action);
}

function play(paths: Paths, action: string): Paths {
  const { turn, pawns, left, walls } = paths;
  const next = { ...paths, turn: seatAfter(turn, pawns.length) };
  if (action === 'pass') return next;
  if (action.length === 3)
    return {
      ...next,
      walls: [...walls, action],
      closed: new Set([...paths.closed, ...closedBy(action)]),
      left: left.map((count, player) => (player === turn ? count - 1 : count)),
    };
  const square = squareAt(action);
  return {
    ...next,
    pawns: pawns.map((pawn, player) => (player === turn ? square : pawn)),
    winner: atGoal(paths, turn, square) ? turn : null,
  };
}

function nearer(paths: Paths, pick: number): string | null {
  const options = steps(paths);
  if (options.length === 0) return null;
  const lengths = options.map((at) => stepsToGoal(paths, paths.turn, at));
  const shortest = Math.min(...lengths);
  return named(
    chosen(
      options.filter((_, index) => lengths[index] === shortest),
      pick
    )
  );
}

function candidate(paths: Paths, pick: number): string {
  const { size, pawns, turn } = paths;
  const kind = nextPick(pick);
  const across = nextPick(kind);
  const up = nextPick(across);
  if (kind % 40 === 0) return 'pass';
  if (kind % 3 === 0) {
    const pawn = present(pawns[turn], 'a pawn to move');
    return named({
      x: Math.max(0, pawn.x - 2 + (across % 5)),
      y: Math.max(0, pawn.y - 2 + (up % 5)),
    });
  }
  const at = { x: pickBelow(size, across), y: pickBelow(size, up) };
  return `${named(at)}${pick % 2 === 0 ? 'h' : 'v'}`;
}

function verdict({ mode, winner, pawns }: Paths): Verdict {
  if (winner === null) return { winner: null, reason: null };
  const names = pawns.length === 2 ? TWO : FOUR;
  return {
    winner: present(names[winner], 'a seat for the winner'),
    reason: present(REASONS[mode], 'a reason per mode'),
  };
}

function boardText(
  pawns: readonly string[],
  left: readonly number[],
  walls: readonly string[]
): string {
  return `pawns ${pawns.join(' ')} left ${left.join(' ')} walls ${[...walls].sort().join(' ')}`;
}

function mirroredAction(action: string, size: number): string {
  if (action === 'pass') return action;
  const { x, y } = squareAt(action);
  const wall = action.slice(2);
  const across = wall === '' ? size - 1 - x : size - 2 - x;
  return `${named({ x: across, y })}${wall}`;
}

function sizeAt(position: string): number {
  const [, version, , size] = position.split(':');
  return version === '1' ? 9 : Number(size);
}

function ofAnotherMode(
  { mode }: Paths,
  position: string,
  pick: number
): string {
  const [name, version, , ...rest] = position.split(':');
  const others = Object.keys(WALLS).filter((other) => other !== mode);
  const [first = ''] = (rest.at(-1) ?? '').split(',');
  return [
    name,
    version,
    chosen(others, pick),
    ...rest.slice(0, -1),
    first,
  ].join(':');
}

export const QUORIDOR_REFEREE: Referee<Paths> = {
  options: [
    'size:5',
    'size:7',
    'size:9',
    'walls:0',
    'walls:1',
    'walls:3',
    'walls:8',
  ],
  open,
  allows,
  legal,
  play,
  nearer,
  candidate,
  turn: ({ turn, pawns }) =>
    present((pawns.length === 2 ? TWO : FOUR)[turn], 'a seat for the turn'),
  verdict,
  board: ({ pawns, left, walls }) => boardText(pawns.map(named), left, walls),
  shown: (position) => {
    const { pawns, remaining, walls, size } = decodeQuoridor(position);
    return boardText(
      pawns.map((cell) =>
        named({ x: columnOf(cell, size), y: rowOf(cell, size) })
      ),
      remaining,
      walls
    );
  },
  checksHistory: true,
  strange: ofAnotherMode,
};

export const TWO_SIDED_QUORIDOR_REFEREE: Referee<Paths> = {
  ...QUORIDOR_REFEREE,
  mirror: {
    action: (action, position) => mirroredAction(action, sizeAt(position)),
    position: (position) => {
      const at = position.lastIndexOf(':') + 1;
      const actions = position.slice(at);
      return actions === ''
        ? position
        : position.slice(0, at) +
            actions
              .split(',')
              .map((action) => mirroredAction(action, sizeAt(position)))
              .join(',');
    },
  },
};
