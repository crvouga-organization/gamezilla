import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { JSX } from '@solidjs/web';
import { createMemo, createProjection, createSignal } from 'solid-js';
import {
  PathGridBoard,
  type PathGridLine,
  type PathGridRejection,
  type PathGridTone,
  type PathGridTraceCancellation,
} from './path-grid-board';
import type {
  PathGateDir,
  PathLockMark,
  PathTerrain,
  PathWrap,
} from './path-grid-board/geometry';
import type { LiveStroke } from './path-grid-board/live-stroke';
import { specialNotes } from './path-grid-board/special-notes';
import { portalName } from './path-grid-board/terrain';

export type { LiveStroke };
export type PathInterruption = PathGridTraceCancellation;

type Cell = { readonly x: number; readonly y: number };
type CellLink = readonly [Cell, Cell];
type PathNetwork = {
  readonly width: number;
  readonly height: number;
  readonly hex?: boolean | undefined;
  readonly wrap?: PathWrap | undefined;
  readonly holes?: readonly Cell[] | undefined;
  readonly bridges?: readonly Cell[] | undefined;
  readonly walls?: readonly CellLink[] | undefined;
  readonly portals?: readonly CellLink[] | undefined;
  readonly locks?:
    | readonly { readonly cell: Cell; readonly pairId: string }[]
    | undefined;
  readonly gates?:
    | readonly { readonly cell: Cell; readonly direction: PathGateDir }[]
    | undefined;
  readonly pairs: readonly {
    readonly id: string;
    readonly label: string;
    readonly color: PathGridTone;
    readonly endpoints: CellLink;
  }[];
};
type Path = { readonly pairId: string; readonly cells: readonly Cell[] };
type Connections = { readonly paths: readonly Path[] };
type Trace = {
  disabled: boolean;
  onActivate: (index: number) => void;
  begin: (index: number) => void;
  extend: (index: number, outside?: boolean) => void;
  finish: () => void;
  interrupt: (reason: PathInterruption) => void;
};
type Solution = Trace & {
  liveStroke?: LiveStroke | undefined;
  labelState?: Connections | undefined;
  task: 'solve';
  state: Connections;
  joined: readonly string[];
  drawingPair: string | undefined;
  severed: readonly Path[] | undefined;
  rejected: PathGridRejection | undefined;
  tip: (index: number) => number;
  clear: (index: number) => void;
  cancel: () => void;
};
type Puzzle = { definition: PathNetwork } & (
  | Solution
  | (Trace & { task: 'edit'; selectedCell: number | undefined })
  | { task: 'inspect'; state: Connections; joined: readonly string[] }
);
type Drawing = {
  readonly definition: PathNetwork;
  readonly state: Connections;
  readonly drawingPair: string | undefined;
  readonly severed: readonly Path[] | undefined;
};
const empty: Connections = { paths: [] };
function pathsOf(props: Puzzle, labels = false): Drawing {
  return {
    get definition() {
      return props.definition;
    },
    get state() {
      if (labels && props.task === 'solve' && props.labelState)
        return props.labelState;
      return props.task === 'edit' ? empty : props.state;
    },
    get drawingPair() {
      return props.task === 'solve' ? props.drawingPair : undefined;
    },
    get severed() {
      return props.task === 'solve' ? props.severed : undefined;
    },
  };
}
function request(props: Puzzle, key: string, index: number): boolean {
  if (props.task !== 'solve') return false;
  switch (key) {
    case 'Escape':
      props.cancel();
      return true;
    case 'Backspace':
    case 'Delete':
      props.clear(index);
      return true;
    default:
      return false;
  }
}
function hasTerrainFeatures(board: PathNetwork): boolean {
  return (
    !!board.hex ||
    !!board.wrap ||
    [
      board.holes,
      board.bridges,
      board.walls,
      board.portals,
      board.locks,
      board.gates,
    ].some((items) => !!items?.length)
  );
}

function lockMap(board: PathNetwork): ReadonlyMap<number, PathLockMark> {
  const map = new Map<number, PathLockMark>();
  if (!board.locks?.length) return map;
  const byId = new Map(board.pairs.map((pair) => [pair.id, pair]));
  const counts = new Map<string, number>();
  for (const lock of board.locks) {
    const ordinal = (counts.get(lock.pairId) ?? 0) + 1;
    counts.set(lock.pairId, ordinal);
    const pair = byId.get(lock.pairId);
    if (pair)
      map.set(lock.cell.y * board.width + lock.cell.x, {
        label: pair.label,
        ordinal:
          board.locks.filter((item) => item.pairId === lock.pairId).length > 1
            ? ordinal
            : undefined,
        tone: pair.color,
        pairId: pair.id,
      });
  }
  return map;
}

function gateMap(board: PathNetwork): ReadonlyMap<number, PathGateDir> {
  const map = new Map<number, PathGateDir>();
  for (const gate of board.gates ?? [])
    map.set(gate.cell.y * board.width + gate.cell.x, gate.direction);
  return map;
}

function layout(board: PathNetwork): PathTerrain | undefined {
  if (!hasTerrainFeatures(board)) return undefined;
  const index = (c: Cell) => c.y * board.width + c.x;
  const pair = ([a, b]: CellLink) => [index(a), index(b)] as const;
  return {
    hex: board.hex === true,
    wrap: board.wrap,
    holes: new Set(board.holes?.map(index)),
    bridges: new Set(board.bridges?.map(index)),
    portals: board.portals?.map(pair) ?? [],
    walls: board.walls?.map(pair) ?? [],
    locks: lockMap(board),
    gates: gateMap(board),
  };
}

function createLayout(
  board: () => PathNetwork,
  label: (index: number) => string
) {
  const { t } = useLingui();
  const terrain = createMemo(() => layout(board()));
  const coordinate = (index: number) =>
    `${String.fromCharCode(65 + (index % board().width))}${Math.floor(index / board().width) + 1}`;
  const links = (index: number, edges: PathTerrain['walls']) =>
    edges.flatMap(([a, b]) =>
      index === a ? [coordinate(b)] : index === b ? [coordinate(a)] : []
    );
  const wrapNotes = (index: number, wrap: PathWrap | undefined) => {
    if (!wrap) return [];
    const { width, height } = board();
    const col = index % width;
    const row = Math.floor(index / width);
    const notes: string[] = [];
    if (wrap === 'x' || wrap === 'xy') {
      if (col === 0)
        notes.push(t`Wraps left to ${coordinate(row * width + width - 1)}`);
      if (col === width - 1)
        notes.push(t`Wraps right to ${coordinate(row * width)}`);
    }
    if (wrap === 'y' || wrap === 'xy') {
      if (row === 0)
        notes.push(t`Wraps up to ${coordinate((height - 1) * width + col)}`);
      if (row === height - 1) notes.push(t`Wraps down to ${coordinate(col)}`);
    }
    return notes;
  };
  const cellLabel = (index: number) => {
    const shape = terrain();
    if (!shape) return label(index);
    const cell = coordinate(index);
    if (shape.holes.has(index)) return t`${cell}: cutout`;
    const features = [label(index)];
    if (shape.bridges.has(index)) features.push(t`Bridge, cross straight`);
    shape.portals.forEach((pair, number) => {
      const name = portalName(number);
      for (const target of links(index, [pair]))
        features.push(t`Portal ${name} to ${target}`);
    });
    for (const target of links(index, shape.walls))
      features.push(t`Wall toward ${target}`);
    features.push(...specialNotes(index, shape));
    features.push(...wrapNotes(index, shape.wrap));
    return features.join('. ');
  };
  return { terrain, cellLabel };
}
function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

type Pair = PathNetwork['pairs'][number];

function createOwnerRows(props: Drawing) {
  const pairs = createMemo(
    () => new Map(props.definition.pairs.map((pair) => [pair.id, pair]))
  );
  const prefix = createMemo(() => props.state.paths.slice(0, -1), {
    equals: (a, b) =>
      a.length === b.length && a.every((path, index) => path === b[index]),
  });
  const base = createMemo(() => {
    const { width, height } = props.definition;
    const result = Array.from({ length: height }, () =>
      new Array<Pair | undefined>(width).fill(undefined)
    );
    for (const path of prefix()) {
      const pair = pairs().get(path.pairId);
      if (pair === undefined) continue;
      for (const cell of path.cells) {
        const row = result[cell.y];
        if (row) row[cell.x] = pair;
      }
    }
    return result;
  });
  return createMemo(() => {
    const rows = base();
    const last = props.state.paths.at(-1);
    if (!last) return rows;
    const pair = pairs().get(last.pairId);
    if (!pair) return rows;
    const result = rows.slice();
    for (const { x, y } of last.cells) {
      const row = result[y];
      if (!row) continue;
      const writable = row === rows[y] ? row.slice() : row;
      writable[x] = pair;
      result[y] = writable;
    }
    return result;
  });
}

function createOwnerLabels(props: Drawing) {
  const rows = createOwnerRows(props);
  return createMemo(() => {
    const { width, height } = props.definition;
    const previous = new Array<readonly (Pair | undefined)[]>(height);
    const owners = createProjection<Record<number, string | undefined>>(
      (draft) => {
        rows().forEach((row, y) => {
          const before = previous[y];
          if (row === before) return;
          for (const [x, pair] of row.entries()) {
            if (pair !== before?.[x]) draft[y * width + x] = pair?.id;
          }
          previous[y] = row;
        });
      },
      {}
    );
    const pairs = new Map(
      props.definition.pairs.map((pair) => [pair.id, pair])
    );
    return (index: number) => {
      const id = owners[index];
      return id === undefined ? undefined : pairs.get(id);
    };
  });
}

function createCellLabels(
  props: Drawing,
  connected: () => ReadonlySet<string>
) {
  const { t } = useLingui();
  const owners = createOwnerLabels(props);
  const endpoints = createMemo(() => {
    const result = new Map<number, Pair>();
    for (const pair of props.definition.pairs)
      for (const end of pair.endpoints)
        result.set(end.y * props.definition.width + end.x, pair);
    return result;
  });
  const labels = createMemo(() =>
    Array.from(
      { length: props.definition.width * props.definition.height },
      (_, index) => {
        const coordinate = `${String.fromCharCode(65 + (index % props.definition.width))}${Math.floor(index / props.definition.width) + 1}`;
        const endpoint = endpoints().get(index);
        const owner = createMemo(() => endpoint ?? owners()(index));
        const joined = createMemo(() => {
          const pair = owner();
          return pair !== undefined && connected().has(pair.id);
        });
        return createMemo(() => {
          const pair = owner();
          if (!pair) return t`${coordinate}: empty`;
          const status = joined() ? t`connected` : t`unfinished`;
          return endpoint
            ? t`${coordinate}: endpoint ${pair.label}, ${status}`
            : t`${coordinate}: path ${pair.label}, ${status}`;
        });
      }
    )
  );
  return (index: number): string => {
    const label = labels()[index];
    if (!label) throw new RangeError('Cell lies outside the board');
    return label();
  };
}

function createLines(props: Drawing, connected: () => ReadonlySet<string>) {
  const pairStyles = createMemo(
    () =>
      new Map(
        props.definition.pairs.map((pair, index) => [
          pair.id,
          { tone: pair.color, stitch: index % 6 },
        ])
      )
  );
  const ghostLines = createMemo(() =>
    (props.severed ?? []).map((path) => {
      const style = pairStyles().get(path.pairId);
      if (!style) throw new Error('A severed path must name an endpoint pair');
      return {
        id: `${path.pairId}-severed`,
        ...style,
        connected: false,
        ghost: true,
        cells: path.cells.map(
          (cell) => cell.y * props.definition.width + cell.x
        ),
      };
    })
  );
  const cache = createMemo(() => {
    const initialStyles = pairStyles();
    const width = props.definition.width;
    const paths = new WeakMap<Path, PathGridLine>();
    return (path: Path): PathGridLine => {
      const joined = connected().has(path.pairId);
      const active = path.pairId === props.drawingPair;
      const previous = paths.get(path);
      if (previous?.connected === joined && previous.provisional === active)
        return previous;
      const style = initialStyles.get(path.pairId);
      if (!style)
        throw new Error('A validated path must name an endpoint pair');
      const line = {
        id: path.pairId,
        ...style,
        connected: joined,
        provisional: active,
        cells:
          previous?.cells ?? path.cells.map((cell) => cell.y * width + cell.x),
      };
      paths.set(path, line);
      return line;
    };
  });
  return createMemo(() => [...ghostLines(), ...props.state.paths.map(cache())]);
}

function createBoardLines(
  props: Drawing,
  connected: () => ReadonlySet<string>
) {
  const lines = createLines(props, connected);
  const [native, setNative] = createSignal(false);
  const reserve = createMemo(() => {
    const board = props.definition;
    if (
      !native() ||
      board.hex ||
      board.wrap ||
      board.bridges?.length ||
      board.portals?.length ||
      board.locks?.length ||
      board.gates?.length
    )
      return [];
    return board.pairs.map((pair, index) => {
      const [first] = pair.endpoints;
      return {
        id: pair.id,
        tone: pair.color,
        stitch: index % 6,
        cells: [first.y * board.width + first.x],
        reserved:
          pair.label.length <= 2
            ? pair.endpoints.map(({ x, y }) => y * board.width + x)
            : [],
        connected: false,
      };
    });
  });
  const prepared = createMemo(() => {
    const drawn = lines();
    const slots = reserve();
    if (!slots.length) return drawn;
    const present = new Set(
      drawn.filter((line) => !line.ghost).map((line) => line.id)
    );
    return [...drawn, ...slots.filter((slot) => !present.has(slot.id))];
  });
  return { prepared, setNative };
}

/** Present the path constraints and accept route changes during a solve attempt. */
export function PathPuzzle(input: Puzzle): JSX.Element {
  const props = pathsOf(input);
  const attempt = () => (input.task === 'solve' ? input : undefined);
  const trace = () => (input.task === 'inspect' ? undefined : input);

  const { t } = useLingui();
  const connected = createMemo(
    () => new Set<string>(input.task === 'edit' ? undefined : input.joined),
    {
      equals: sameMembers,
    }
  );
  const tracing = createMemo(() => props.drawingPair);
  const endpoints = createMemo(() =>
    props.definition.pairs.flatMap((pair) =>
      pair.endpoints.map((cell) => ({
        cell: cell.y * props.definition.width + cell.x,
        label: pair.label,
        tracing: tracing() === pair.id,
        tone: pair.color,
        connected: connected().has(pair.id),
      }))
    )
  );
  const layers = createBoardLines(props, connected);
  const layout = createLayout(
    () => props.definition,
    createCellLabels(pathsOf(input, true), connected)
  );
  return (
    <PathGridBoard
      liveStroke={attempt()?.liveStroke}
      editing={input.task === 'edit'}
      columns={props.definition.width}
      rows={props.definition.height}
      label={t`Numberlink board`}
      traceHint={
        input.task === 'edit'
          ? t`Activate a tile to use the selected tool.`
          : t`Drag to trace. Tap a number to clear its pipe. Press Enter to start or finish, arrows to trace, Escape to cancel and Delete to clear.`
      }
      testId="numberlink-board"
      endpoints={endpoints()}
      lines={layers.prepared()}
      onNativeBoard={attempt() ? layers.setNative : undefined}
      cellLabel={layout.cellLabel}
      terrain={layout.terrain()}
      traceFocus={attempt()?.tip}
      disabled={input.task === 'inspect' || input.disabled}
      selectedCell={input.task === 'edit' ? input.selectedCell : undefined}
      rejected={attempt()?.rejected}
      onActivate={trace()?.onActivate}
      onNavigate={attempt()?.extend}
      onCellKey={(key, index) => request(input, key, index)}
      onTraceStart={trace()?.begin}
      onTraceMove={trace()?.extend}
      onTraceEnd={trace()?.finish}
      onTraceCancel={trace()?.interrupt}
    />
  );
}
