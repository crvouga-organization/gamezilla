import { nextPick, pickBelow } from '@libs/game-scenarios-harness-ts/draws';
import { numbersBelow } from '@libs/turn-game-scenarios-harness-ts/counting';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Warehouse, Way } from './warehouse';
import { beside, carries, WAYS } from './warehouse';

export type MadeWarehouse = {
  readonly rows: readonly string[];
  readonly solution: string | null;
};

type Draw = (below: number) => number;
type Pull = {
  readonly warehouse: Warehouse;
  readonly undone: readonly Way[];
};

const OPPOSITE: Readonly<Record<Way, Way>> = { u: 'd', d: 'u', l: 'r', r: 'l' };
const ROOMY = 12;

export function drawing(shape: readonly number[]): Draw {
  let next = 0;
  let last = 0;
  return (below) => {
    last = shape[next] ?? nextPick(last);
    next += 1;
    return pickBelow(below, last);
  };
}

function takeCell(open: readonly number[], draw: Draw): number {
  return present(open[draw(open.length)], 'an open square');
}

function takeCells(
  open: readonly number[],
  count: number,
  draw: Draw
): readonly number[] {
  return numbersBelow(count).reduce<readonly number[]>(
    (taken) => [
      ...taken,
      takeCell(
        open.filter((cell) => !taken.includes(cell)),
        draw
      ),
    ],
    []
  );
}

function walksFrom(warehouse: Warehouse): ReadonlyMap<number, readonly Way[]> {
  const walks = new Map<number, readonly Way[]>([[warehouse.worker, []]]);
  for (const [at, walk] of walks)
    for (const way of WAYS) {
      const next = beside(warehouse, at, way);
      if (!carries(warehouse, next) || walks.has(next)) continue;
      if (!warehouse.crates.includes(next)) walks.set(next, [...walk, way]);
    }
  return walks;
}

function pullsFrom(warehouse: Warehouse): readonly Pull[] {
  const { crates } = warehouse;
  const walks = walksFrom(warehouse);
  const vacant = (at: number | null): at is number =>
    carries(warehouse, at) && !crates.includes(at);
  return crates.flatMap((crate) =>
    WAYS.flatMap((way): readonly Pull[] => {
      const grip = beside(warehouse, crate, way);
      const walk = grip === null ? undefined : walks.get(grip);
      if (grip === null || walk === undefined) return [];
      const next = beside(warehouse, grip, way);
      if (!vacant(next)) return [];
      return [
        {
          warehouse: {
            ...warehouse,
            worker: next,
            crates: crates.map((at) => (at === crate ? grip : at)),
          },
          undone: [
            OPPOSITE[way],
            ...walk.map((walked) => OPPOSITE[walked]).reverse(),
          ],
        },
      ];
    })
  );
}

function emptied(cells: number, draw: Draw) {
  const all = numbersBelow(cells);
  const most = Math.floor((cells - 1) / 2);
  const wanted = 1 + draw(cells > ROOMY ? 2 : 3);
  const goals = takeCells(all, Math.min(most, wanted), draw);
  const worker = takeCell(
    all.filter((cell) => !goals.includes(cell)),
    draw
  );
  const others = all.filter((cell) => cell !== worker && !goals.includes(cell));
  const walls = takeCells(
    others,
    Math.min(others.length, draw(Math.ceil(cells / 3))),
    draw
  );
  const solid = draw(3) === 0 ? '~' : '#';
  const squares = all
    .map((cell) =>
      goals.includes(cell) ? '.' : walls.includes(cell) ? solid : ' '
    )
    .join('');
  return { goals, worker, squares };
}

function drawn({ width, squares, worker, crates }: Warehouse): string[] {
  const glyphs = [...squares].map((square, at) => {
    const goal = square === '.';
    if (at === worker) return goal ? '+' : '@';
    if (crates.includes(at)) return goal ? '*' : '$';
    return square;
  });
  return numbersBelow(squares.length)
    .filter((at) => at % Math.max(1, width) === 0)
    .map((at) => glyphs.slice(at, at + width).join(''));
}

function strayed(warehouse: Warehouse, draw: Draw): MadeWarehouse {
  const { squares, worker, crates } = warehouse;
  const open = numbersBelow(squares.length).filter(
    (at) => carries(warehouse, at) && at !== worker && !crates.includes(at)
  );
  const [, ...others] = crates;
  const moved =
    open.length === 0
      ? warehouse
      : { ...warehouse, crates: [takeCell(open, draw), ...others] };
  return { rows: drawn(moved), solution: null };
}

export function madeWarehouse(shape: readonly number[]): MadeWarehouse {
  const draw = drawing(shape);
  const width = 3 + draw(3);
  const height = 1 + draw(4);
  const { goals, worker, squares } = emptied(width * height, draw);
  let warehouse: Warehouse = { width, squares, worker, crates: goals };
  const solution: Way[] = [];
  const pulls = draw(10);
  const strays = draw(4) === 1;
  for (let pull = 0; pull < pulls; pull += 1) {
    const options = pullsFrom(warehouse);
    if (options.length === 0) break;
    const taken = present(options[draw(options.length)], 'a crate to pull');
    warehouse = taken.warehouse;
    solution.unshift(...taken.undone);
  }
  return strays
    ? strayed(warehouse, draw)
    : { rows: drawn(warehouse), solution: solution.join('') };
}
