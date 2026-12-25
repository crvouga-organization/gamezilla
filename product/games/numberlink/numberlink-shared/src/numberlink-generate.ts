import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  type Cell,
  type NumberlinkDefinition,
  PAIR_COLORS,
} from './numberlink-types';

export function canGenerate(board: NumberlinkDefinition) {
  return (
    !board.pairs.length &&
    !board.hex &&
    !board.wrap &&
    ![
      board.holes,
      board.walls,
      board.portals,
      board.bridges,
      board.locks,
      board.gates,
    ].some((items) => items?.length)
  );
}

function shuffleWalk(walk: Cell[], random: () => number) {
  const options: number[] = [];
  for (let step = 0; step < walk.length * 3; step++) {
    if (random() < 0.5) walk.reverse();
    const head = present(walk[0], 'walk head');
    // Keep candidates in walk order so a seeded draw picks the same cut.
    options.length = 0;
    for (let i = 2; i < walk.length; i++) {
      const cell = present(walk[i], 'walk cell');
      if (Math.abs(cell.x - head.x) + Math.abs(cell.y - head.y) === 1)
        options.push(i);
    }
    const cut = options[Math.floor(random() * options.length)];
    if (cut === undefined) continue;
    for (let left = 0, right = cut - 1; left < right; left++, right--) {
      const first = present(walk[left], 'prefix start');
      walk[left] = present(walk[right], 'prefix end');
      walk[right] = first;
    }
  }
}

export function generateNumberlink(
  board: NumberlinkDefinition,
  random: () => number
) {
  if (!canGenerate(board)) throw new Error('Generate on an empty square grid.');
  const { width, height } = board;
  assert.positiveInteger(width, 'board width must be a positive integer');
  assert.positiveInteger(height, 'board height must be a positive integer');
  const totalCells = width * height;
  assert.inRange(
    totalCells,
    1,
    10_000,
    'generated board cell count out of bounds'
  );
  const walk = Array.from({ length: totalCells }, (_, i) => {
    assert.positiveInteger(width, 'board width must be a positive integer');
    const y = Math.floor(i / width);
    return { x: y % 2 === 0 ? i % width : width - 1 - (i % width), y };
  });
  shuffleWalk(walk, random);
  const count = Math.min(
    Math.ceil(Math.sqrt(walk.length)),
    Math.floor(walk.length / 3)
  );
  const paths = Array.from({ length: count }, (_, i) => {
    const remaining = count - i;
    assert.positiveInteger(
      remaining,
      'remaining generated pair count must be positive'
    );
    return {
      pairId: `generated-${i + 1}`,
      cells: walk.splice(0, Math.floor(walk.length / remaining)),
    };
  });
  const definition: NumberlinkDefinition = {
    ...board,
    pairs: paths.map(({ pairId, cells }, i) => {
      assert.positiveInteger(
        PAIR_COLORS.length,
        'pair colors palette must be non-empty'
      );
      return {
        id: pairId,
        label: String(i + 1),
        color: PAIR_COLORS[i % PAIR_COLORS.length] ?? 'red',
        endpoints: [present(cells[0], 'start'), present(cells.at(-1), 'end')],
      };
    }),
  };
  return { definition, solution: { paths } };
}
