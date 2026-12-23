import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type Place = { readonly x: number; readonly y: number };

export type Thread = {
  readonly pair: string;
  readonly cells: readonly number[];
};

export type ThreadBoard = {
  readonly width: number;
  readonly height: number;
  readonly ends: ReadonlyMap<string, readonly [number, number]>;
};

const OUTSIDE = -1;

export function placeOf(cell: number, { width }: ThreadBoard): Place {
  assert.positive(width, 'a board has columns');
  return { x: cell % width, y: Math.floor(cell / width) };
}

export function cellAt(
  { width, height }: ThreadBoard,
  { x, y }: Place
): number {
  const inside =
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x < width &&
    y >= 0 &&
    y < height;
  return inside ? y * width + x : OUTSIDE;
}

export function nextTo(board: ThreadBoard, cell: number): readonly number[] {
  const { x, y } = placeOf(cell, board);
  return [
    { x: x - 1, y },
    { x: x + 1, y },
    { x, y: y - 1 },
    { x, y: y + 1 },
  ]
    .map((place) => cellAt(board, place))
    .filter((near) => near !== OUTSIDE);
}

function touches(a: Place | undefined, b: Place): boolean {
  return a !== undefined && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
}

export function brokenRules(
  board: ThreadBoard,
  pair: string,
  places: readonly Place[]
): readonly string[] {
  const own = board.ends.get(pair);
  if (own === undefined) return ['unknown_pair'];
  const cells = places.map((place) => cellAt(board, place));
  const inside = cells.filter((cell) => cell !== OUTSIDE);
  const foreign = [...board.ends].flatMap(([other, ends]) =>
    other === pair ? [] : ends
  );
  const rules: readonly (readonly [string, boolean])[] = [
    ['start_at_endpoint', !own.some((end) => end === cells[0])],
    ['path_outside', inside.length < cells.length],
    ['path_collision', new Set(inside).size < inside.length],
    [
      'path_gap',
      places.some((place, at) => at > 0 && !touches(places[at - 1], place)),
    ],
    ['other_endpoint', cells.some((cell) => foreign.includes(cell))],
    ['past_endpoint', cells.slice(1, -1).some((cell) => own.includes(cell))],
  ];
  return cells.length === 0
    ? []
    : rules.filter(([, broken]) => broken).map(([rule]) => rule);
}

export function drawnThrough(
  threads: readonly Thread[],
  { pair, cells }: Thread
): readonly Thread[] {
  const others = threads.flatMap((thread) => {
    if (thread.pair === pair) return [];
    const cut = thread.cells.findIndex((cell) => cells.includes(cell));
    if (cut === -1) return [thread];
    return cut > 1 ? [{ ...thread, cells: thread.cells.slice(0, cut) }] : [];
  });
  return cells.length === 0 ? others : [...others, { pair, cells }];
}

export function isJoined(
  { ends }: ThreadBoard,
  threads: readonly Thread[],
  pair: string
): boolean {
  const cells = threads.find((thread) => thread.pair === pair)?.cells ?? [];
  const [a, b] = ends.get(pair) ?? [];
  const [first, last] = [cells[0], cells.at(-1)];
  return (
    cells.length > 1 &&
    ((first === a && last === b) || (first === b && last === a))
  );
}

export function isFinished(
  board: ThreadBoard,
  threads: readonly Thread[]
): boolean {
  const covered = new Set(threads.flatMap(({ cells }) => cells));
  return (
    covered.size === board.width * board.height &&
    [...board.ends.keys()].every((pair) => isJoined(board, threads, pair))
  );
}

export function describedThreads(
  board: ThreadBoard,
  threads: readonly Thread[]
): string {
  return threads
    .map(({ pair, cells }) => {
      const places = cells.map((cell) => {
        const { x, y } = placeOf(cell, board);
        return `${String(x)},${String(y)}`;
      });
      return `${pair}: ${places.join(' ')}`;
    })
    .sort()
    .join('; ');
}
