import { FourInLine } from '@platform/game-board-ui-client/four-in-line';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

const COLUMNS = 7;
const ROWS = 6;

type Cell = 0 | 1 | 2;

function dropAll(moves: readonly number[]): {
  readonly cells: readonly Cell[];
  readonly last: number | undefined;
} {
  const cells: Cell[] = Array.from({ length: COLUMNS * ROWS }, () => 0);
  let last: number | undefined;
  moves.forEach((column, index) => {
    for (let row = 0; row < ROWS; row += 1) {
      const cell = row * COLUMNS + column;
      if (cells[cell] !== 0) continue;
      cells[cell] = index % 2 === 0 ? 1 : 2;
      last = cell;
      return;
    }
  });
  return { cells, last };
}

export function ConnectFourStoryBoard(props: {
  readonly moves: readonly number[];
  readonly interactive?: boolean | undefined;
  readonly drawOffered?: boolean;
  readonly onDrop?: ((column: number) => void) | undefined;
  readonly winning?: readonly number[] | undefined;
}): JSX.Element {
  const board = createMemo(() => dropAll(props.moves));
  const turn = (): 1 | 2 => (props.moves.length % 2 === 0 ? 1 : 2);
  return (
    <FourInLine
      testId="game-session-board"
      game={{
        board: board().cells,
        turn: turn(),
        result: props.winning === undefined ? 0 : turn() === 1 ? 2 : 1,
        winning: props.winning ?? [],
      }}
      control={
        props.interactive
          ? {
              kind: 'play',
              drawOffered: props.drawOffered === true,
              commit: (column) => props.onDrop?.(column),
            }
          : { kind: 'observe' }
      }
      preferences={{ lastDisc: true, followDrops: true }}
      revision={props.moves.join(',')}
      latest={board().last}
    />
  );
}
