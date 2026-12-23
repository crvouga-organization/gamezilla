import { columnOf, rowOf } from '@libs/turn-game-scenarios-harness-ts/counting';
import { present } from '@pkgs/assert-root-shared-ts/present';

export type Warehouse = {
  readonly width: number;
  readonly squares: string;
  readonly worker: number;
  readonly crates: readonly number[];
};

export type Stuck = 'blocked' | 'crate_blocked';

export type Stepped = {
  readonly warehouse: Warehouse;
  readonly pushed: boolean;
};

export type Way = 'u' | 'd' | 'l' | 'r';

export const WAYS: readonly Way[] = ['u', 'd', 'l', 'r'];

const OFFSETS: Readonly<Record<Way, readonly [number, number]>> = {
  u: [0, -1],
  d: [0, 1],
  l: [-1, 0],
  r: [1, 0],
};
const UNDERNEATH: Readonly<Record<string, string>> = {
  '@': ' ',
  $: ' ',
  '+': '.',
  '*': '.',
};

export function warehouseOf(rows: readonly string[]): Warehouse {
  const cells = [...rows.join('')];
  return {
    width: present(rows[0], 'the first row of a board').length,
    squares: cells.map((cell) => UNDERNEATH[cell] ?? cell).join(''),
    worker: cells.findIndex((cell) => cell === '@' || cell === '+'),
    crates: cells.flatMap((cell, at) =>
      cell === '$' || cell === '*' ? [at] : []
    ),
  };
}

export function beside(
  { width, squares }: Pick<Warehouse, 'width' | 'squares'>,
  at: number,
  way: Way
): number | null {
  const [right, down] = OFFSETS[way];
  const column = columnOf(at, width) + right;
  const next = at + down * width + right;
  const inside =
    column >= 0 && column < width && next >= 0 && next < squares.length;
  return inside ? next : null;
}

export function carries(
  { squares }: Pick<Warehouse, 'squares'>,
  at: number | null
): at is number {
  return (
    at !== null && (squares.charAt(at) === ' ' || squares.charAt(at) === '.')
  );
}

export function step(warehouse: Warehouse, way: Way): Stepped | Stuck {
  const { worker, crates } = warehouse;
  const next = beside(warehouse, worker, way);
  if (!carries(warehouse, next)) return 'blocked';
  if (!crates.includes(next))
    return { warehouse: { ...warehouse, worker: next }, pushed: false };
  const beyond = beside(warehouse, next, way);
  if (!carries(warehouse, beyond) || crates.includes(beyond))
    return 'crate_blocked';
  return {
    warehouse: {
      ...warehouse,
      worker: next,
      crates: crates.map((at) => (at === next ? beyond : at)),
    },
    pushed: true,
  };
}

export function isStored({ squares, crates }: Warehouse): boolean {
  return crates.every((at) => squares.charAt(at) === '.');
}

export function placeName(at: number, width: number): string {
  return `${String(columnOf(at, width))},${String(rowOf(at, width))}`;
}

export function isWay(action: string): action is Way {
  return /^[udlr]$/.test(action);
}
