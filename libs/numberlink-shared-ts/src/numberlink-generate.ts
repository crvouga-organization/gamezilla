import { present } from '@pkgs/assert-root-shared-ts/present';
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
  for (let step = 0; step < walk.length * 3; step++) {
    if (random() < 0.5) walk.reverse();
    const head = present(walk[0], 'walk head');
    const options = walk.flatMap((cell, i) =>
      i > 1 && Math.abs(cell.x - head.x) + Math.abs(cell.y - head.y) === 1
        ? [i]
        : []
    );
    const cut = options[Math.floor(random() * options.length)];
    if (cut !== undefined) walk.splice(0, cut, ...walk.slice(0, cut).reverse());
  }
}

export function generateNumberlink(
  board: NumberlinkDefinition,
  random: () => number
) {
  if (!canGenerate(board)) throw new Error('Generate on an empty square grid.');
  const { width, height } = board;
  const walk = Array.from({ length: width * height }, (_, i) => {
    const y = Math.floor(i / width);
    return { x: y % 2 === 0 ? i % width : width - 1 - (i % width), y };
  });
  shuffleWalk(walk, random);
  const count = Math.min(
    Math.ceil(Math.sqrt(walk.length)),
    Math.floor(walk.length / 3)
  );
  const paths = Array.from({ length: count }, (_, i) => ({
    pairId: `generated-${i + 1}`,
    cells: walk.splice(0, Math.floor(walk.length / (count - i))),
  }));
  const definition: NumberlinkDefinition = {
    ...board,
    pairs: paths.map(({ pairId, cells }, i) => ({
      id: pairId,
      label: String(i + 1),
      color: PAIR_COLORS[i % PAIR_COLORS.length] ?? 'red',
      endpoints: [present(cells[0], 'start'), present(cells.at(-1), 'end')],
    })),
  };
  return { definition, solution: { paths } };
}
