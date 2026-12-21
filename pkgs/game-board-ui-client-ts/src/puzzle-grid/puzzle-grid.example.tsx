import { ExampleRoot } from '@pkgs/ui-root-client-ts/fixtures/example-root';
import type { JSX } from '@solidjs/web';
import { PuzzleGrid, type PuzzleGridTile } from './index';

function tileState(index: number, solved: number, started: readonly number[]) {
  if (index < solved) return 'solved';
  if (index === solved) return 'current';
  return started.includes(index + 1) ? 'started' : 'open';
}

export function sequenceTiles(
  count: number,
  solved: number,
  onPress: (number: number) => void = () => undefined,
  started: readonly number[] = []
): PuzzleGridTile[] {
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const state = tileState(index, solved, started);
    return {
      key: `puzzle-${number}`,
      number,
      label: `Dock ${String(number).padStart(2, '0')}, ${
        state === 'solved'
          ? 'solved'
          : state === 'current'
            ? 'next'
            : state === 'started'
              ? 'in progress'
              : 'unplayed'
      }`,
      state,
      capstone: count >= 2 && number === count,
      onPress: () => onPress(number),
      dataSet: { testid: `example-puzzle-${number}` },
    } satisfies PuzzleGridTile;
  });
}

export default function PuzzleGridExample(): JSX.Element {
  return (
    <ExampleRoot>
      <PuzzleGrid
        label="Puzzles in Warehouse basics"
        tiles={sequenceTiles(30, 3)}
      />
    </ExampleRoot>
  );
}
