import { chosen } from '@libs/game-scenarios-harness-ts/draws';
import type { Thread, ThreadBoard } from '@libs/numberlink-harness-ts/threads';
import { nextTo, placeOf } from '@libs/numberlink-harness-ts/threads';
import { PAIR_COLORS } from '@libs/numberlink-shared-ts/numberlink-types';
import { numbersBelow } from '@libs/turn-game-scenarios-harness-ts/counting';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { drawing } from './warehouse-boards';

export type MadeThreads = {
  readonly board: ThreadBoard;
  readonly solution: readonly Thread[] | null;
};

type Draw = (below: number) => number;

const TWISTS = 40;
const LONGEST = 7;
const NO_ENDS: ThreadBoard['ends'] = new Map();

function snake(width: number, height: number): readonly number[] {
  return numbersBelow(height).flatMap((row) => {
    const cells = numbersBelow(width).map((column) => row * width + column);
    return row % 2 === 0 ? cells : cells.reverse();
  });
}

function twisted(
  board: ThreadBoard,
  trail: readonly number[],
  draw: Draw
): readonly number[] {
  const own = draw(2) === 0 ? trail : [...trail].reverse();
  const tip = present(own.at(-1), 'the tip of the trail');
  const near = nextTo(board, tip).filter((cell) => cell !== own.at(-2));
  if (near.length === 0) return own;
  const at = own.indexOf(present(near[draw(near.length)], 'a cell to join'));
  return [...own.slice(0, at + 1), ...own.slice(at + 1).reverse()];
}

function cutUp(trail: readonly number[], draw: Draw): readonly Thread[] {
  const threads: Thread[] = [];
  let from = 0;
  for (let pair = 1; from < trail.length && pair <= trail.length; pair += 1) {
    const length = 2 + draw(LONGEST - 1);
    const to = trail.length - from - length < 2 ? trail.length : from + length;
    threads.push({ pair: String(pair), cells: trail.slice(from, to) });
    from = to;
  }
  return threads;
}

function endsOf(threads: readonly Thread[]): ThreadBoard['ends'] {
  return new Map(
    threads.map(({ pair, cells }) => [
      pair,
      [
        present(cells[0], 'the first cell of a thread'),
        present(cells.at(-1), 'the last cell of a thread'),
      ] as const,
    ])
  );
}

function strayed(board: ThreadBoard, draw: Draw): MadeThreads {
  const ends = [...board.ends];
  const used = ends.flatMap(([, both]) => both);
  const open = numbersBelow(board.width * board.height).filter(
    (cell) => !used.includes(cell)
  );
  const [first, ...others] = ends;
  if (open.length === 0 || first === undefined)
    return { board, solution: null };
  const [pair, [kept]] = first;
  const moved = present(open[draw(open.length)], 'an open cell');
  return {
    board: { ...board, ends: new Map([[pair, [kept, moved]], ...others]) },
    solution: null,
  };
}

export function madeThreads(
  shape: readonly number[],
  most: number
): MadeThreads {
  const draw = drawing(shape);
  const width = 2 + draw(most - 1);
  const height = 2 + draw(most - 1);
  const empty: ThreadBoard = { width, height, ends: NO_ENDS };
  const twists = draw(TWISTS);
  let trail = snake(width, height);
  for (let twist = 0; twist < twists; twist += 1)
    trail = twisted(empty, trail, draw);
  const solution = cutUp(trail, draw);
  const board = { ...empty, ends: endsOf(solution) };
  return draw(3) === 1 ? strayed(board, draw) : { board, solution };
}

export function threadDefinition(board: ThreadBoard): string {
  const { width, height, ends } = board;
  return JSON.stringify({
    format: 1,
    width,
    height,
    coverage: width % 2 === 0 ? 'all' : 'pairs',
    pairs: [...ends].map(([id, both], at) => ({
      id,
      label: id,
      color: chosen(PAIR_COLORS, at),
      endpoints: both.map((cell) => placeOf(cell, board)),
    })),
  });
}
