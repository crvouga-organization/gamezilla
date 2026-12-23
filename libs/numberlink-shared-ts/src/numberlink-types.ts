import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type Cell = { readonly x: number; readonly y: number };

export const PAIR_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
] as const;
type PairColor = (typeof PAIR_COLORS)[number];

export type EndpointPair = {
  readonly id: string;
  readonly label: string;
  readonly color: PairColor;
  readonly endpoints: readonly [Cell, Cell];
};

export type CellLink = readonly [Cell, Cell];

export const WRAP_MODES = ['x', 'y', 'xy'] as const;
export type WrapMode = (typeof WRAP_MODES)[number];

export type GateDirection = 'n' | 'e' | 's' | 'w';

export type CellLock = {
  readonly cell: Cell;
  readonly pairId: string;
};

export type DirectionalGate = {
  readonly cell: Cell;
  readonly direction: GateDirection;
};

export type NumberlinkDefinition = {
  readonly hex?: boolean | undefined;
  readonly wrap?: WrapMode | undefined;
  readonly holes?: readonly Cell[] | undefined;
  readonly bridges?: readonly Cell[] | undefined;
  readonly portals?: readonly CellLink[] | undefined;
  readonly walls?: readonly CellLink[] | undefined;
  readonly locks?: readonly CellLock[] | undefined;
  readonly gates?: readonly DirectionalGate[] | undefined;
  readonly format: 1;
  readonly width: number;
  readonly height: number;
  readonly coverage: 'all' | 'pairs';
  readonly pairs: readonly EndpointPair[];
};

export type NumberlinkPath = {
  readonly pairId: string;
  readonly cells: readonly Cell[];
};
export type NumberlinkState = {
  readonly moves?: number | undefined;
  readonly paths: readonly NumberlinkPath[];
};

export type NumberlinkAction = {
  readonly pairId: string;
  readonly cells: readonly Cell[];
};

export type NumberlinkIssue = {
  readonly code: string;
  readonly message: string;
  readonly cell?: Cell;
  readonly pairId?: string;
};

export type Validation<T> =
  | { readonly valid: true; readonly value: T }
  | { readonly valid: false; readonly issues: readonly NumberlinkIssue[] };

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

export function cellKey(cell: Cell): string {
  return `${cell.x},${cell.y}`;
}

export function inBounds(board: NumberlinkDefinition, cell: Cell): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.y) &&
    cell.x >= 0 &&
    cell.y >= 0 &&
    cell.x < board.width &&
    cell.y < board.height
  );
}

export function wrapsX(board: Pick<NumberlinkDefinition, 'wrap'>): boolean {
  return board.wrap === 'x' || board.wrap === 'xy';
}

export function wrapsY(board: Pick<NumberlinkDefinition, 'wrap'>): boolean {
  return board.wrap === 'y' || board.wrap === 'xy';
}

function wrapCoord(value: number, limit: number, wrap: boolean): number {
  if (!wrap) return value;
  assert.positiveInteger(limit, 'wrap coordinate limit must be positive');
  return ((value % limit) + limit) % limit;
}

export function neighbors(board: NumberlinkDefinition, cell: Cell): Cell[] {
  const offset = cell.y % 2 ? 1 : -1;
  const raw = [
    ...(board.hex
      ? [
          { x: cell.x + offset, y: cell.y - 1 },
          { x: cell.x + offset, y: cell.y + 1 },
        ]
      : []),
    { x: cell.x - 1, y: cell.y },
    { x: cell.x + 1, y: cell.y },
    { x: cell.x, y: cell.y - 1 },
    { x: cell.x, y: cell.y + 1 },
  ];
  const wx = wrapsX(board);
  const wy = wrapsY(board);
  const seen = new Set<string>([cellKey(cell)]);
  const result: Cell[] = [];
  for (const candidate of raw) {
    const wrapped = {
      x: wrapCoord(candidate.x, board.width, wx),
      y: wrapCoord(candidate.y, board.height, wy),
    };
    if (!inBounds(board, wrapped)) continue;
    const key = cellKey(wrapped);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(wrapped);
  }
  return result;
}

const BOARD = Object.freeze({});

const FREEZE_VISIT_LIMIT = 1_000_000;

function isUnfrozenObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Object.isFrozen(value);
}

function freezeDeep<T>(value: T): T {
  const pending: unknown[] = [value];
  for (
    let visit = 0;
    visit < FREEZE_VISIT_LIMIT && pending.length > 0;
    visit++
  ) {
    const node = pending.pop();
    if (!isUnfrozenObject(node)) continue;
    for (const child of Object.values(node)) pending.push(child);
    Object.freeze(node);
  }
  if (pending.length > 0)
    throw new RangeError('Numberlink value nests deeper than it can be frozen');
  return value;
}

export function createAcceptanceGate<T extends object>(): {
  readonly accept: (value: T, board?: object) => T;
  readonly wasAccepted: (value: unknown, board?: object) => value is T;
} {
  const store = new WeakMap<object, object>();
  return {
    accept(value, board) {
      store.set(freezeDeep(value), board ?? BOARD);
      return value;
    },
    wasAccepted(value, board): value is T {
      if (typeof value !== 'object' || value === null) return false;
      return store.get(value) === (board ?? BOARD);
    },
  };
}
