import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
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
import {
  createEndpointBuilder,
  createGhostBuilder,
  createLabelTable,
  type LabelFormatter,
} from './path-grid-board/puzzle-model';
import { portalName } from './path-grid-board/terrain';
import { createPathZoom, PathWorkspace } from './path-grid-board/zoom';

export type { LiveStroke };
export { PathSymbols } from './path-grid-board/symbols';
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
  extendSegment?:
    | ((indices: readonly number[], outside?: boolean) => void)
    | undefined;
  finish: () => void;
  interrupt: (reason: PathInterruption) => void;
};
type Solution = Trace & {
  tapPath?: (() => Path | null) | undefined;
  entryCell?: number | undefined;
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
type Puzzle = { definition: PathNetwork; selectedCell?: number | undefined } & (
  | Solution
  | (Trace & {
      task: 'edit';
      selectedCell: number | undefined;
      cancelPlacement?: () => boolean;
    })
  | { task: 'inspect'; state: Connections; joined: readonly string[] }
);
export type PathAttempt = Extract<Puzzle, { task: 'solve' }>;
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
function request(
  props: Puzzle,
  key: string,
  index: number,
  paused: boolean
): boolean {
  if (props.task === 'edit' && key === 'Escape')
    return props.cancelPlacement?.() ?? false;
  if (props.task !== 'solve') return false;
  switch (key) {
    case 'Escape':
      props.cancel();
      return true;
    case 'Backspace':
    case 'Delete':
      if (!paused) props.clear(index);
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

function cellCoordinate(index: number, width: number): string {
  assert.positiveInteger(width, 'path board width must be a positive integer');
  return `${String.fromCharCode(65 + (index % width))}${Math.floor(index / width) + 1}`;
}

function createLayout(
  board: () => PathNetwork,
  label: (index: number) => string
) {
  const { t } = useLingui();
  const terrain = createMemo(() => layout(board()));
  const coordinate = (index: number) => cellCoordinate(index, board().width);
  const links = (index: number, edges: PathTerrain['walls']) =>
    edges.flatMap(([a, b]) =>
      index === a ? [coordinate(b)] : index === b ? [coordinate(a)] : []
    );
  const wrapNotes = (index: number, wrap: PathWrap | undefined) => {
    if (!wrap) return [];
    const { width, height } = board();
    assert.positiveInteger(
      width,
      'path board width must be a positive integer'
    );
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
function specialNotes(index: number, shape: PathTerrain) {
  const { t } = useLingui();
  const notes: string[] = [];
  const lock = shape.locks?.get(index);
  if (lock)
    notes.push(
      lock.ordinal
        ? t`Waypoint ${lock.label}${lock.ordinal}: stop ${lock.ordinal} for pair ${lock.label}`
        : t`Waypoint for pair ${lock.label}`
    );
  const gate = shape.gates?.get(index);
  if (gate) {
    const names = {
      n: t`north`,
      e: t`east`,
      s: t`south`,
      w: t`west`,
    };
    notes.push(t`One-way gate pointing ${names[gate]}`);
  }
  return notes;
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

const MARK_COORD = '\uE000';
const MARK_LABEL = '\uE001';
const MARK_STATUS = '\uE002';

function compileTemplate(template: string) {
  const parts = template.split(/([\uE000\uE001\uE002])/);
  return (coord: string, label: string, status: string): string => {
    let out = '';
    for (const part of parts) {
      if (part === MARK_COORD) out += coord;
      else if (part === MARK_LABEL) out += label;
      else if (part === MARK_STATUS) out += status;
      else out += part;
    }
    return out;
  };
}

function createLabelFormatter(): () => LabelFormatter {
  const { t } = useLingui();
  return createMemo(() => {
    const coordinate = MARK_COORD;
    const pair = { label: MARK_LABEL };
    const status = MARK_STATUS;
    const connectedWord = t`connected`;
    const unfinishedWord = t`unfinished`;
    const empty = compileTemplate(t`${coordinate}: empty`);
    const endpoint = compileTemplate(
      t`${coordinate}: endpoint ${pair.label}, ${status}`
    );
    const path = compileTemplate(
      t`${coordinate}: path ${pair.label}, ${status}`
    );
    return {
      empty: (coord: string) => empty(coord, '', ''),
      endpoint: (coord: string, label: string, joined: boolean) =>
        endpoint(coord, label, joined ? connectedWord : unfinishedWord),
      path: (coord: string, label: string, joined: boolean) =>
        path(coord, label, joined ? connectedWord : unfinishedWord),
    };
  });
}

function createCellLabels(
  props: Drawing,
  connected: () => ReadonlySet<string>
) {
  const formatter = createLabelFormatter();
  const readPaths = () => props.state.paths;
  const readLabel = createMemo(() =>
    createLabelTable(props.definition, readPaths, connected, formatter)
  );
  return (index: number): string => readLabel()(index);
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
  const ghostBuilder = createMemo(() =>
    createGhostBuilder(props.definition.width, pairStyles())
  );
  const ghostLines = createMemo(() => ghostBuilder()(props.severed ?? []));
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

function pathLayout(input: Puzzle) {
  const props = pathsOf(input);
  const attempt = () => (input.task === 'solve' ? input : undefined);
  const trace = () => (input.task === 'inspect' ? undefined : input);

  const connected = createMemo(
    () => new Set<string>(input.task === 'edit' ? undefined : input.joined),
    {
      equals: sameMembers,
    }
  );
  const tracing = createMemo(() => props.drawingPair);
  const endpointBuilder = createMemo(() =>
    createEndpointBuilder(props.definition)
  );
  const endpoints = createMemo(() => endpointBuilder()(tracing(), connected()));
  const layers = createBoardLines(props, connected);
  const layout = createLayout(
    () => props.definition,
    createCellLabels(pathsOf(input, true), connected)
  );
  return { props, attempt, trace, endpoints, layers, layout };
}

/** Present the path constraints and accept route changes during a solve attempt. */
export function PathPuzzle(input: Puzzle): JSX.Element {
  const { t } = useLingui();
  const { props, attempt, trace, endpoints, layers, layout } =
    pathLayout(input);
  const zoom = createPathZoom(attempt);
  const hint = () => {
    if (input.task === 'edit')
      return t`Activate a tile to use the selected tool.`;
    if (zoom.paused())
      return t`Path paused. Tap a square or choose Resume path to continue. Finish path saves it. Cancel path discards it.`;
    if (zoom.enlarged())
      return t`Tap a number to start. Tap neighboring squares or use the arrow keys to trace. Swipe to pan. Choose Finish path to save or Cancel path to discard.`;
    return t`Drag to trace. Tap a number to clear its pipe. Press Enter to start or finish, arrows to trace, Escape to cancel and Delete to clear.`;
  };
  const begin = createMemo(() => (zoom.tapping() ? undefined : trace()?.begin));
  return (
    <PathWorkspace zoom={zoom}>
      <PathGridBoard
        entryCell={attempt()?.entryCell}
        liveStroke={zoom.tapping() ? undefined : attempt()?.liveStroke}
        editing={input.task === 'edit'}
        columns={props.definition.width}
        rows={props.definition.height}
        label={t`Numberlink board`}
        traceHint={hint()}
        testId="numberlink-board"
        endpoints={endpoints()}
        lines={layers.prepared()}
        onNativeBoard={
          attempt() && !zoom.tapping() ? layers.setNative : undefined
        }
        cellLabel={layout.cellLabel}
        terrain={layout.terrain()}
        traceFocus={zoom.paused() ? undefined : attempt()?.tip}
        disabled={input.task === 'inspect' || input.disabled}
        selectedCell={input.selectedCell}
        rejected={attempt()?.rejected}
        onActivate={zoom.tapping() ? zoom.activate : trace()?.onActivate}
        onNavigate={zoom.paused() ? undefined : attempt()?.extend}
        onCellKey={(key, index) => request(input, key, index, zoom.paused())}
        onTraceStart={begin()}
        onTraceMove={trace()?.extend}
        onTraceSegment={trace()?.extendSegment}
        onTraceEnd={trace()?.finish}
        onTraceCancel={trace()?.interrupt}
      />
    </PathWorkspace>
  );
}
