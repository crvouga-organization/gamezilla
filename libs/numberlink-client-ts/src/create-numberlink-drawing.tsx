import {
  drawingReachedMatch,
  extendNumberlinkDrawing,
  pathAt,
  reachedEndPlace,
  severedTails,
  startNumberlinkDrawing,
} from '@libs/numberlink-shared-ts/numberlink-drawing';
import {
  applyNumberlinkAction,
  connectedPairs,
  createNumberlinkPreview,
} from '@libs/numberlink-shared-ts/numberlink-state';
import { hasCell } from '@libs/numberlink-shared-ts/numberlink-terrain';
import type {
  Cell,
  NumberlinkAction,
  NumberlinkDefinition,
  NumberlinkPath,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { sameCell } from '@libs/numberlink-shared-ts/numberlink-types';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  LiveStroke,
  PathInterruption,
} from '@pkgs/game-board-ui-client-ts/paths';
import { useFeedback } from '@pkgs/ui-semantic-client-ts/semantic-status';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

type DrawingPorts = {
  readonly definition: Accessor<NumberlinkDefinition>;
  readonly state: Accessor<NumberlinkState>;
  readonly disabled: Accessor<boolean>;
  readonly sharing?: Accessor<boolean>;
  readonly showCutPaths?: Accessor<boolean>;
  readonly finishAtEnd: Accessor<boolean>;
  readonly onAction: (action: NumberlinkAction) => void;
  readonly onPreview?: (action: NumberlinkAction | null) => void;
};

function cellAt(index: number, width: number): Cell {
  assert.positiveInteger(width, 'board width must be a positive integer');
  return { x: index % width, y: Math.floor(index / width) };
}

function pairAt(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  cell: Cell
): string | undefined {
  return (
    definition.pairs.find((pair) =>
      pair.endpoints.some((endpoint) => sameCell(endpoint, cell))
    )?.id ?? pathAt(definition, state, cell)?.pairId
  );
}

function createRejection() {
  const [rejected, setRejected] = createSignal<{
    readonly cell: number;
    readonly count: number;
  } | null>(null);
  return {
    rejected,
    reject: (cell: number): void => {
      setRejected((previous) => ({ cell, count: (previous?.count ?? 0) + 1 }));
    },
  };
}

function planStraightStroke(
  ports: DrawingPorts,
  action: NumberlinkAction | null,
  stroke: LiveStroke,
  move: boolean
) {
  if (move || !stroke.native || action?.cells.length !== 1) return [];
  const board = ports.definition();
  if (
    board.hex ||
    board.wrap ||
    board.portals?.length ||
    board.bridges?.length ||
    board.locks?.length ||
    board.gates?.length
  )
    return [];
  return straightCells(board, ports.state(), action);
}

function straightCells(
  board: NumberlinkDefinition,
  state: NumberlinkState,
  action: NumberlinkAction
) {
  const origin = action.cells[0];
  if (!origin) return [];
  const cells = [origin.y * board.width + origin.x];
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    let drawing = action;
    for (let step = 1; step < Math.max(board.width, board.height); step++) {
      const at = { x: origin.x + dx * step, y: origin.y + dy * step };
      const next = extendNumberlinkDrawing(board, drawing, at);
      if (
        next.outcome !== 'extended' ||
        drawingReachedMatch(board, next.drawing) ||
        pathAt(board, state, at)
      )
        break;
      cells.push(at.y * board.width + at.x);
      drawing = next.drawing;
    }
  }
  return cells;
}

function openStroke(
  ports: DrawingPorts,
  liveStroke: LiveStroke,
  action: NumberlinkAction | null,
  move: boolean
) {
  liveStroke.reset?.();
  liveStroke.straightCells = planStraightStroke(
    ports,
    action,
    liveStroke,
    move
  );
  if (!action || !liveStroke.straightCells.length) return false;
  return liveStroke.openings?.get(action.pairId)?.() === true;
}

function createSnapshot(ports: DrawingPorts) {
  const previewAction = createMemo(() =>
    createNumberlinkPreview(ports.state(), ports.definition())
  );
  return (action: NumberlinkAction) => {
    const state = ports.state();
    const preview = previewAction()(action);
    return { action, preview, severed: severedTails(state, preview) };
  };
}

function needsFrame(ports: DrawingPorts, stroke: LiveStroke) {
  return !stroke.deferLabels || ports.sharing?.();
}

type GestureSnapshot = ReturnType<ReturnType<typeof createSnapshot>>;

function sameSeveredEntry(
  left: NumberlinkPath | undefined,
  right: NumberlinkPath | undefined
): boolean {
  if (!left || !right) return false;
  if (left.pairId !== right.pairId || left.cells.length !== right.cells.length)
    return false;
  const l0 = left.cells[0];
  const r0 = right.cells[0];
  return l0 !== undefined && r0 !== undefined && sameCell(l0, r0);
}

function sameSevered(
  a: readonly NumberlinkPath[],
  b: readonly NumberlinkPath[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!sameSeveredEntry(a[i], b[i])) return false;
  }
  return true;
}

function computeConnectedSet(
  saved: ReadonlySet<string>,
  snap: GestureSnapshot,
  matched: boolean
): ReadonlySet<string> {
  const changed =
    matched !== saved.has(snap.action.pairId) ||
    snap.severed.some((path) => saved.has(path.pairId));
  if (!changed) return saved;
  const next = new Set(saved);
  for (const path of snap.severed) next.delete(path.pairId);
  if (matched) next.add(snap.action.pairId);
  else next.delete(snap.action.pairId);
  return next;
}

function createCanvasPainter(ports: DrawingPorts, liveStroke: LiveStroke) {
  const pairStyles = createMemo(() => {
    const board = ports.definition();
    return new Map(
      board.pairs.map((pair, index) => [
        pair.id,
        {
          tone: pair.color,
          stitch: index % 6,
          endpoints: pair.endpoints.map((c) => c.y * board.width + c.x),
        },
      ])
    );
  });
  const baseConnected = createMemo(
    () => new Set(connectedPairs(ports.definition(), ports.state()))
  );
  return (snap: GestureSnapshot): boolean => {
    if (!liveStroke.pointer || !liveStroke.paintFrame) return false;
    const matched = drawingReachedMatch(ports.definition(), snap.action);
    return liveStroke.paintFrame({
      pairId: snap.action.pairId,
      active: snap.action.cells,
      paths: snap.preview.paths,
      severed: snap.severed,
      connected: computeConnectedSet(baseConnected(), snap, matched),
      styles: pairStyles(),
      showSevered: ports.showCutPaths?.() ?? true,
    });
  };
}

function canDirectPaint(
  ports: DrawingPorts,
  liveStroke: LiveStroke,
  previous: GestureSnapshot | null,
  next: GestureSnapshot
): boolean {
  if (previous === null || !sameSevered(previous.severed, next.severed))
    return false;
  if (drawingReachedMatch(ports.definition(), next.action)) return false;
  return liveStroke.paint?.(next.action.pairId, next.action.cells) === true;
}

function createGestureViews(
  ports: DrawingPorts,
  frame: Accessor<GestureSnapshot | null>,
  scene: Accessor<GestureSnapshot | null>
) {
  const shown = createMemo(() => frame()?.action ?? null);
  const preview = createMemo(() => scene()?.preview ?? ports.state());
  const severed = createMemo(() => scene()?.severed ?? []);
  return {
    scenePair: () => scene()?.action.pairId,
    labelState: () => frame()?.preview ?? ports.state(),
    shown,
    preview,
    severed,
  };
}

function createGesture(ports: DrawingPorts) {
  const liveStroke: LiveStroke = {};
  const snapshot = createSnapshot(ports);
  const paintCanvas = createCanvasPainter(ports, liveStroke);
  const position = createMemo(
    () => [ports.definition(), ports.state(), ports.disabled()] as const
  );
  let startedOn: ReturnType<typeof position> | null = null;
  let current: GestureSnapshot | null = null;
  const [frame, setFrame] = createSignal<GestureSnapshot | null>(null);
  const [scene, setScene] = createSignal<GestureSnapshot | null>(null);
  liveStroke.syncLabels = () => setFrame(current);
  liveStroke.restore = () => {
    setScene(current);
    setFrame(current);
  };
  const paint = (action: NumberlinkAction | null, move: boolean): void => {
    const previous = current;
    current = action === null ? null : snapshot(action);
    if (current === null) {
      liveStroke.clearFrame?.();
      openStroke(ports, liveStroke, null, false);
      setScene(null);
      setFrame(null);
      return;
    }
    if (move && paintCanvas(current)) {
      ports.onPreview?.(action);
      return;
    }
    if (!move || !canDirectPaint(ports, liveStroke, previous, current)) {
      setScene(
        openStroke(ports, liveStroke, current.action, move) ? null : current
      );
      if (!move) paintCanvas(current);
    } else if (!needsFrame(ports, liveStroke)) return;
    setFrame(current);
  };
  const set = (action: NumberlinkAction | null, move = false): void => {
    if (!move) startedOn = action === null ? null : position();
    paint(action, move);
  };
  createEffect(position, (next) => {
    if (startedOn !== next) set(null);
  });
  return {
    current: () => current?.action ?? null,
    liveStroke,
    set,
    ...createGestureViews(ports, frame, scene),
  };
}

type Gesture = ReturnType<typeof createGesture>;
type Rejection = ReturnType<typeof createRejection>;

function commitIfChanged(ports: DrawingPorts, action: NumberlinkAction): void {
  if (ports.disabled()) return;
  const next = applyNumberlinkAction(ports.definition(), ports.state(), action);
  if (
    next.valid &&
    JSON.stringify(next.value.paths) !== JSON.stringify(ports.state().paths)
  )
    ports.onAction(action);
}

function reachedAutoMatch(
  ports: DrawingPorts,
  definition: NumberlinkDefinition,
  current: NumberlinkAction,
  next: NumberlinkAction
): boolean {
  return (
    next !== current &&
    ports.finishAtEnd() &&
    drawingReachedMatch(definition, next)
  );
}

function shouldStopExtension(
  place: ReturnType<typeof reachedEndPlace>,
  outside: boolean,
  overshot: boolean
): boolean {
  return (
    place === 'beyond' ||
    (outside && place !== 'open') ||
    (overshot && place === 'stroke')
  );
}

function createDrawingStroke(
  ports: DrawingPorts,
  drawing: Gesture,
  rejection: Rejection
) {
  const cue = useFeedback();
  let rejectionCued = false;
  let overshot = false;
  let releaseBlocked = false;
  const reset = (action: NumberlinkAction | null): void => {
    rejectionCued = false;
    overshot = false;
    releaseBlocked = false;
    drawing.set(action);
  };
  const advanceStroke = (
    definition: NumberlinkDefinition,
    current: NumberlinkAction,
    at: Cell,
    index: number
  ): void => {
    const move = extendNumberlinkDrawing(definition, current, at);
    if (reachedAutoMatch(ports, definition, current, move.drawing)) {
      reset(null);
      commitIfChanged(ports, move.drawing);
      return;
    }
    if (reachedEndPlace(definition, move.drawing, at) === 'beyond') {
      overshot = true;
      releaseBlocked = false;
    } else if (move.outcome === 'blocked') {
      releaseBlocked = true;
      if (!rejectionCued) cue('placement-refused');
      rejectionCued = true;
      rejection.reject(index);
    } else if (releaseBlocked && hasCell(move.drawing.cells, at)) {
      releaseBlocked = false;
    }
    if (move.drawing !== current) drawing.set(move.drawing, true);
  };
  const extend = (index: number, outside = false): void => {
    const current = drawing.current();
    if (current === null || ports.disabled()) return;
    const definition = ports.definition();
    const at = cellAt(index, definition.width);
    const place = reachedEndPlace(definition, current, at);
    if (shouldStopExtension(place, outside, overshot)) {
      overshot = true;
      return;
    }
    overshot = false;
    advanceStroke(definition, current, at, index);
  };
  return { reset, extend, releaseBlocked: () => releaseBlocked };
}

function createDrawingCommands(
  ports: DrawingPorts,
  drawing: Gesture,
  rejection: Rejection
) {
  const cell = (index: number): Cell => cellAt(index, ports.definition().width);
  const stroke = createDrawingStroke(ports, drawing, rejection);
  const cancel = (): void => stroke.reset(null);
  const begin = (index: number): void => {
    if (ports.disabled()) return;
    const started = startNumberlinkDrawing(
      ports.definition(),
      ports.state(),
      cell(index)
    );
    stroke.reset(started);
  };
  const finish = (): void => {
    const action = stroke.releaseBlocked() ? null : drawing.current();
    cancel();
    if (action !== null && action.cells.length >= 2)
      commitIfChanged(ports, action);
  };
  const tap = (): void => {
    const action = drawing.current();
    cancel();
    if (action === null) return;
    commitIfChanged(
      ports,
      action.cells.length < 2 ? { pairId: action.pairId, cells: [] } : action
    );
  };
  return { cell, cancel, begin, extend: stroke.extend, finish, tap };
}

type DrawingCommands = ReturnType<typeof createDrawingCommands>;

function createDrawingInput(
  ports: DrawingPorts,
  drawing: Gesture,
  commands: DrawingCommands
) {
  const cue = useFeedback();
  const cancel = (): void => {
    if (drawing.current() !== null) cue('selection-cancelled');
    commands.cancel();
  };
  const activate = (index: number): void => {
    if (drawing.current() === null) commands.begin(index);
    else {
      commands.extend(index);
      commands.finish();
    }
  };
  const clear = (index: number): void => {
    const id = pairAt(ports.definition(), ports.state(), commands.cell(index));
    commands.cancel();
    if (id !== undefined && !ports.disabled()) {
      ports.onAction({ pairId: id, cells: [] });
    }
  };
  return { activate, cancel, clear };
}

export function createNumberlinkDrawing(ports: DrawingPorts) {
  const drawing = createGesture(ports);
  const rejection = createRejection();
  const commands = createDrawingCommands(ports, drawing, rejection);
  const input = createDrawingInput(ports, drawing, commands);
  return {
    gesture: drawing.shown,
    scenePair: drawing.scenePair,
    liveStroke: drawing.liveStroke,
    labelState: drawing.labelState,
    tip: (index: number) => {
      const head = drawing.current()?.cells.at(-1);
      return head ? head.y * ports.definition().width + head.x : index;
    },
    preview: drawing.preview,
    severed: drawing.severed,
    rejected: () => rejection.rejected() ?? undefined,
    begin: commands.begin,
    extend: commands.extend,
    finish: commands.finish,
    cancel: commands.cancel,
    release: (reason: PathInterruption): void => {
      const action = drawing.current();
      if (reason === 'stationary') commands.tap();
      else if (
        reason === 'pointer-lost' &&
        action &&
        drawingReachedMatch(ports.definition(), action)
      )
        commands.finish();
      else commands.cancel();
    },
    activate: input.activate,
    clear: input.clear,
    abandon: input.cancel,
  };
}
