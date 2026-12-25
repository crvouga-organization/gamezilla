import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type HintStep = {
  readonly message: string;
  readonly cells: readonly string[];
};

export type HintSquare = { readonly column: number; readonly row: number };

type Span = { readonly from: number; readonly to: number };

function spanAround(
  { from: low, to: high }: Span,
  size: number,
  length: number
): Span {
  assert.positiveInteger(size, 'a hinted board must have at least one line');
  assert.inRange(low, 0, high, 'a hinted span must start on the board');
  assert.inRange(high, low, size - 1, 'a hinted span must end on the board');
  const kept = Math.min(size, Math.max(length, high - low + 1));
  const room = size - kept;
  const from =
    [0, Math.floor(room / 2), room].find(
      (start) => start <= low && start + kept > high
    ) ?? Math.min(low, room);
  return { from, to: from + kept - 1 };
}

function between({ from, to }: Span, size: number): readonly number[] {
  const length = to - from + 1;
  assert.inRange(length, 1, size, 'a hinted span must fit on the board');
  return Array.from({ length }, (_, i) => from + i);
}

function reach(values: readonly number[]): Span {
  return { from: Math.min(...values), to: Math.max(...values) };
}

export function hintSpan(names: readonly string[]) {
  const first = present(names[0], 'first hinted square');
  const last = present(names.at(-1), 'last hinted square');
  const column = (name: string) => name.replace(/\d+$/, '');
  const row = (name: string) => name.replace(/^\D+/, '');
  return {
    left: column(first),
    right: column(last),
    low: row(first),
    high: row(last),
  };
}

export function hintArea(input: {
  readonly around: readonly HintSquare[];
  readonly columns: number;
  readonly rows: number;
  readonly across?: number;
  readonly open: (area: readonly HintSquare[]) => boolean;
}): readonly HintSquare[] {
  const { around, columns, rows, open } = input;
  const wide = input.across ?? Math.ceil(columns / 2);
  present(around[0], 'a hint must be about at least one square');
  const across = reach(around.map((square) => square.column));
  const down = reach(around.map((square) => square.row));
  const areaGrownBy = (grow: number): readonly HintSquare[] => {
    const inColumns = spanAround(across, columns, wide + grow);
    const inRows = spanAround(down, rows, Math.ceil(rows / 2) + grow);
    return between(inRows, rows).flatMap((row) =>
      between(inColumns, columns).map((column) => ({ column, row }))
    );
  };
  const longest = Math.max(columns, rows);
  for (let grow = 0; grow < longest; grow++) {
    const area = areaGrownBy(grow);
    if (open(area)) return area;
  }
  return areaGrownBy(longest);
}
