import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { createProjection } from 'solid-js';
import type { PathGridEndpoint, PathGridLine, PathGridTone } from './index';

type Cell = { readonly x: number; readonly y: number };
type Pair = {
  readonly id: string;
  readonly label: string;
  readonly color: PathGridTone;
  readonly endpoints: readonly [Cell, Cell];
};
type BoardLike = {
  readonly width: number;
  readonly height: number;
  readonly pairs: readonly Pair[];
};
type PathLike = { readonly pairId: string; readonly cells: readonly Cell[] };

export type LabelFormatter = {
  readonly empty: (coord: string) => string;
  readonly endpoint: (coord: string, label: string, joined: boolean) => string;
  readonly path: (coord: string, label: string, joined: boolean) => string;
};

type LabelBuffers = {
  readonly width: number;
  readonly size: number;
  readonly pairs: readonly Pair[];
  readonly coords: readonly string[];
  readonly pairIndexById: ReadonlyMap<string, number>;
  readonly endpointOwner: Int16Array;
  readonly prevOwner: Int16Array;
  readonly prevJoined: Uint8Array;
  readonly nextOwner: Int16Array;
  readonly pairJoined: Uint8Array;
};

const MAX_LABEL_CELLS = 4096;

function createLabelBuffers(board: BoardLike): LabelBuffers {
  const { width, height, pairs } = board;
  assert.positiveInteger(
    width,
    'puzzle board width must be a positive integer'
  );
  const size = width * height;
  assert.nonNegativeInteger(
    size,
    'puzzle board cell count must be a non-negative integer'
  );
  assert.inRange(
    size,
    0,
    MAX_LABEL_CELLS,
    'puzzle board cell count exceeds bound'
  );
  const coords: string[] = [];
  for (let index = 0; index < size; index++) {
    coords.push(
      `${String.fromCharCode(65 + (index % width))}${Math.floor(index / width) + 1}`
    );
  }
  const pairIndexById = new Map<string, number>();
  const endpointOwner = new Int16Array(size).fill(-1);
  for (const [index, pair] of pairs.entries()) {
    pairIndexById.set(pair.id, index);
    for (const end of pair.endpoints)
      endpointOwner[end.y * width + end.x] = index;
  }
  return {
    width,
    size,
    pairs,
    coords,
    pairIndexById,
    endpointOwner,
    prevOwner: new Int16Array(size).fill(-2),
    prevJoined: new Uint8Array(size).fill(2),
    nextOwner: new Int16Array(size),
    pairJoined: new Uint8Array(pairs.length),
  };
}

function populateOwners(
  buf: LabelBuffers,
  paths: readonly PathLike[],
  joinedSet: ReadonlySet<string>
): void {
  buf.nextOwner.set(buf.endpointOwner);
  for (const [index, pair] of buf.pairs.entries())
    buf.pairJoined[index] = joinedSet.has(pair.id) ? 1 : 0;
  for (const path of paths) {
    const idx = buf.pairIndexById.get(path.pairId);
    if (idx === undefined) continue;
    for (const cell of path.cells) {
      const pos = cell.y * buf.width + cell.x;
      if (buf.endpointOwner[pos] === -1) buf.nextOwner[pos] = idx;
    }
  }
}

function formatEntry(
  fmt: LabelFormatter,
  coord: string,
  pair: Pair | undefined,
  meta: { readonly isEndpoint: boolean; readonly joined: boolean }
): string {
  if (!pair) return fmt.empty(coord);
  return meta.isEndpoint
    ? fmt.endpoint(coord, pair.label, meta.joined)
    : fmt.path(coord, pair.label, meta.joined);
}

function writeChangedLabels(
  buf: LabelBuffers,
  draft: Record<number, string>,
  fmt: LabelFormatter,
  fmtChanged: boolean
): void {
  for (let i = 0; i < buf.size; i++) {
    const owner = buf.nextOwner[i] ?? -1;
    const joined = owner >= 0 ? (buf.pairJoined[owner] ?? 0) : 0;
    if (
      !fmtChanged &&
      buf.prevOwner[i] === owner &&
      buf.prevJoined[i] === joined
    )
      continue;
    buf.prevOwner[i] = owner;
    buf.prevJoined[i] = joined;
    draft[i] = formatEntry(
      fmt,
      buf.coords[i] ?? '',
      owner >= 0 ? buf.pairs[owner] : undefined,
      { isEndpoint: buf.endpointOwner[i] !== -1, joined: joined === 1 }
    );
  }
}

export function createLabelTable(
  board: BoardLike,
  readPaths: () => readonly PathLike[],
  connected: () => ReadonlySet<string>,
  formatter: () => LabelFormatter
): (index: number) => string {
  const buf = createLabelBuffers(board);
  let lastFmt: LabelFormatter | undefined;
  const labels = createProjection<Record<number, string>>((draft) => {
    const paths = readPaths();
    const joinedSet = connected();
    const fmt = formatter();
    const fmtChanged = fmt !== lastFmt;
    lastFmt = fmt;
    populateOwners(buf, paths, joinedSet);
    writeChangedLabels(buf, draft, fmt, fmtChanged);
  }, {});
  return (index: number): string => {
    if (index < 0 || index >= buf.size)
      throw new RangeError('Cell lies outside the board');
    return labels[index] ?? '';
  };
}

type GhostCacheEntry = {
  readonly cells: readonly Cell[];
  readonly line: PathGridLine;
};

function matchesGhost(
  hit: GhostCacheEntry | undefined,
  cells: readonly Cell[]
): hit is GhostCacheEntry {
  return (
    hit !== undefined &&
    hit.cells.length === cells.length &&
    hit.cells[0]?.x === cells[0]?.x &&
    hit.cells[0]?.y === cells[0]?.y
  );
}

export function createGhostBuilder(
  width: number,
  initialStyles: ReadonlyMap<
    string,
    { readonly tone: PathGridTone; readonly stitch: number }
  >
): (severed: readonly PathLike[]) => readonly PathGridLine[] {
  let previous = new Map<string, GhostCacheEntry>();
  return (severed: readonly PathLike[]): readonly PathGridLine[] => {
    if (severed.length === 0) {
      if (previous.size > 0) previous = new Map();
      return [];
    }
    const next = new Map<string, GhostCacheEntry>();
    const result: PathGridLine[] = [];
    for (const path of severed) {
      const hit = previous.get(path.pairId);
      if (matchesGhost(hit, path.cells)) {
        next.set(path.pairId, hit);
        result.push(hit.line);
        continue;
      }
      const style = initialStyles.get(path.pairId);
      if (!style) throw new Error('A severed path must name an endpoint pair');
      const line: PathGridLine = {
        id: `${path.pairId}-severed`,
        ...style,
        connected: false,
        ghost: true,
        cells: path.cells.map((cell) => cell.y * width + cell.x),
      };
      next.set(path.pairId, { cells: path.cells, line });
      result.push(line);
    }
    previous = next;
    return result;
  };
}

export function createEndpointBuilder(
  board: BoardLike
): (
  active: string | undefined,
  joined: ReadonlySet<string>
) => readonly PathGridEndpoint[] {
  const entries = board.pairs.map((pair) => {
    const cells = pair.endpoints.map((c) => c.y * board.width + c.x);
    return {
      pair,
      cells,
      lastTracing: false,
      lastConnected: false,
      items: cells.map(
        (cell): PathGridEndpoint => ({
          cell,
          label: pair.label,
          tracing: false,
          tone: pair.color,
          connected: false,
        })
      ),
    };
  });
  return (active: string | undefined, joined: ReadonlySet<string>) => {
    const result: PathGridEndpoint[] = [];
    for (const entry of entries) {
      const isTracing = active === entry.pair.id;
      const isConnected = joined.has(entry.pair.id);
      if (
        isTracing !== entry.lastTracing ||
        isConnected !== entry.lastConnected
      ) {
        entry.lastTracing = isTracing;
        entry.lastConnected = isConnected;
        entry.items = entry.cells.map((cell) => ({
          cell,
          label: entry.pair.label,
          tracing: isTracing,
          tone: entry.pair.color,
          connected: isConnected,
        }));
      }
      result.push(...entry.items);
    }
    return result;
  };
}
