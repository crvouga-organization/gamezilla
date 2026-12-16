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
  createNumberlinkPreview,
} from '@libs/numberlink-shared-ts/numberlink-state';
import { hasCell } from '@libs/numberlink-shared-ts/numberlink-terrain';
import type {
  Cell,
  NumberlinkAction,
  NumberlinkDefinition,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { sameCell } from '@libs/numberlink-shared-ts/numberlink-types';
import type {
  LiveStroke,
  PathInterruption,
} from '@pkgs/game-board-ui-client-ts/paths';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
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
  readonly finishAtEnd: Accessor<boolean>;
  readonly onAction: (action: NumberlinkAction) => void;
};

function cellAt(index: number, width: number): Cell {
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
  if (board.hex || board.portals?.length || board.bridges?.length) return [];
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

function createGesture(ports: DrawingPorts) {
  const liveStroke: LiveStroke = {};
  const snapshot = createSnapshot(ports);
  let current: ReturnType<typeof snapshot> | null = null;
  const [frame, setFrame] = createSignal<ReturnType<typeof snapshot> | null>(
    null
  );
  const [scene, setScene] = createSignal<ReturnType<typeof snapshot> | null>(
    null
  );
  liveStroke.syncLabels = () => setFrame(current);
  liveStroke.restore = () => {
    setScene(current);
    setFrame(current);
  };
  const set = (action: NumberlinkAction | null, move = false): void => {
    const before = current?.severed.length;
    current = action === null ? null : snapshot(action);
    if (
      !move ||
      !action ||
      before ||
      current?.severed.length ||
      drawingReachedMatch(ports.definition(), action) ||
      !liveStroke.paint?.(action.pairId, action.cells)
    ) {
      setScene(openStroke(ports, liveStroke, action, move) ? null : current);
    } else if (!needsFrame(ports, liveStroke)) {
      return;
    }
    setFrame(current);
  };
  const shown = createMemo(() => frame()?.action ?? null);
  const preview = createMemo(() => scene()?.preview ?? ports.state());
  const severed = createMemo(() => scene()?.severed ?? []);
  createEffect(
    () => [ports.definition(), ports.state(), ports.disabled()] as const,
    () => {
      set(null);
    }
  );
  return {
    current: () => current?.action ?? null,
    liveStroke,
    scenePair: () => scene()?.action.pairId,
    labelState: () => frame()?.preview ?? ports.state(),
    shown,
    set,
    preview,
    severed,
  };
}

type Gesture = ReturnType<typeof createGesture>;
type Rejection = ReturnType<typeof createRejection>;

function commitIfChanged(ports: DrawingPorts, action: NumberlinkAction): void {
  if (ports.disabled()) return;
  const next = applyNumberlinkAction(ports.definition(), ports.state(), action);
  if (
    next.valid &&
    JSON.stringify(next.value) !== JSON.stringify(ports.state())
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

function playStrokeCue(
  gameCues: ReturnType<typeof useGameCuePort>,
  previousLength: number,
  nextLength: number
): void {
  if (nextLength > previousLength) {
    const segments = nextLength - 1;
    const playbackRate = Math.min(
      1.3,
      0.95 + Math.max(0, segments - 1) * 0.025
    );
    gameCues.play('path-extend', { playbackRate });
    return;
  }
  if (nextLength < previousLength) {
    gameCues.play('select', { playbackRate: 0.85 });
  }
}

function createDrawingStroke(
  ports: DrawingPorts,
  drawing: Gesture,
  rejection: Rejection,
  gameCues: ReturnType<typeof useGameCuePort>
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
    if (move.drawing !== current) {
      playStrokeCue(gameCues, current.cells.length, move.drawing.cells.length);
      drawing.set(move.drawing, true);
    }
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

function hasSavedPath(ports: DrawingPorts, pairId: string): boolean {
  return ports
    .state()
    .paths.some((path) => path.pairId === pairId && path.cells.length > 0);
}

function createDrawingCommands(
  ports: DrawingPorts,
  drawing: Gesture,
  rejection: Rejection,
  gameCues: ReturnType<typeof useGameCuePort>
) {
  const cell = (index: number): Cell => cellAt(index, ports.definition().width);
  const stroke = createDrawingStroke(ports, drawing, rejection, gameCues);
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
    if (action.cells.length < 2 && hasSavedPath(ports, action.pairId)) {
      gameCues.play('card-deal', { playbackRate: 0.9 });
    }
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
  commands: DrawingCommands,
  gameCues: ReturnType<typeof useGameCuePort>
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
      if (hasSavedPath(ports, id))
        gameCues.play('card-deal', { playbackRate: 0.9 });
      ports.onAction({ pairId: id, cells: [] });
    }
  };
  return { activate, cancel, clear };
}

export function createNumberlinkDrawing(ports: DrawingPorts) {
  const gameCues = useGameCuePort();
  const drawing = createGesture(ports);
  const rejection = createRejection();
  const commands = createDrawingCommands(ports, drawing, rejection, gameCues);
  const input = createDrawingInput(ports, drawing, commands, gameCues);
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
