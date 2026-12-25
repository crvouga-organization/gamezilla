import type { ThreadBoard } from '@libs/numberlink-harness-ts/threads';
import { nextTo } from '@libs/numberlink-harness-ts/threads';
import { numbersBelow } from '@libs/turn-game-scenarios-harness-ts/counting';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

type Walk = {
  readonly pair: number;
  readonly tip: number;
  readonly covered: number;
};

type Search = {
  readonly pairs: readonly (readonly [number, number])[];
  readonly near: ReadonlyMap<number, readonly number[]>;
  readonly full: number;
};

const MOST_STEPS = 400_000;
const MOST_CELLS = 30;

function bit(cell: number): number {
  assert.inRange(cell, 0, MOST_CELLS, 'a searched board is small');
  return 1 << cell;
}

function extended({ pairs, near, full }: Search, walk: Walk) {
  const goal = present(pairs[walk.pair], 'the pair being joined')[1];
  const cells = near.get(walk.tip) ?? [];
  const walks = cells
    .filter((cell) => cell !== goal && (walk.covered & bit(cell)) === 0)
    .map((cell) => ({
      ...walk,
      tip: cell,
      covered: walk.covered | bit(cell),
    }));
  if (!cells.includes(goal)) return { walks, solved: false };
  const next = pairs[walk.pair + 1];
  if (next === undefined) return { walks, solved: walk.covered === full };
  const { covered } = walk;
  walks.push({ pair: walk.pair + 1, tip: next[0], covered });
  return { walks, solved: false };
}

export function solutionsOf(board: ThreadBoard, most: number): number | null {
  const cells = board.width * board.height;
  const pairs = [...board.ends.values()];
  const search: Search = {
    pairs,
    near: new Map(
      numbersBelow(cells).map((cell) => [cell, nextTo(board, cell)])
    ),
    full: bit(cells) - 1,
  };
  const tip = present(pairs[0], 'a pair to join')[0];
  const covered = pairs.flat().reduce((sum, cell) => sum | bit(cell), 0);
  const walks: Walk[] = [{ pair: 0, tip, covered }];
  let solutions = 0;
  for (let steps = 0; steps < MOST_STEPS; steps += 1) {
    const walk = walks.pop();
    if (walk === undefined || solutions >= most) return solutions;
    const next = extended(search, walk);
    walks.push(...next.walks);
    solutions += Number(next.solved);
  }
  return null;
}

export function canReach(
  board: ThreadBoard,
  taken: ReadonlySet<number>,
  from: number,
  goal: number
): boolean {
  const reached = new Set([from]);
  for (const cell of reached)
    for (const next of nextTo(board, cell)) {
      if (next === goal) return true;
      if (!taken.has(next)) reached.add(next);
    }
  return false;
}
