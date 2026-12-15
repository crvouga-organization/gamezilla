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
import {
  type GameCuePort,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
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

function createRejection(
  cue: ReturnType<typeof useFeedback>,
  gameCues: GameCuePort
) {
  const [rejected, setRejected] = createSignal<{
    readonly cell: number;
    readonly count: number;
  } | null>(null);
  return {
    rejected,
    reject: (cell: number): void => {
      cue('placement-refused');
      gameCues.play('refused');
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
  const cutCount = () => current?.severed.length ?? 0;
  const set = (action: NumberlinkAction | null, move = false): boolean => {
    const before = cutCount();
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
      return false;
    }
    setFrame(current);
    return cutCount() > before;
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

function strokeCue(
  definition: NumberlinkDefinition,
  action: NumberlinkAction,
  cut: boolean
) {
  if (drawingReachedMatch(definition, action)) return 'pair-connected';
  return cut ? 'path-cut' : 'path-extend';
}

function createDrawingStroke(
  ports: DrawingPorts,
  drawing: Gesture,
  rejection: Rejection,
  gameCues: GameCuePort
) {
  let overshot = false;
  let releaseBlocked = false;
  const reset = (action: NumberlinkAction | null): void => {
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
      gameCues.feel?.('pair-connected');
      reset(null);
      commitIfChanged(ports, move.drawing);
      return;
    }
    if (reachedEndPlace(definition, move.drawing, at) === 'beyond') {
      overshot = true;
      releaseBlocked = false;
    } else if (move.outcome === 'blocked') {
      releaseBlocked = true;
      rejection.reject(index);
    } else if (releaseBlocked && hasCell(move.drawing.cells, at)) {
      releaseBlocked = false;
    }
    if (move.drawing !== current) {
      const cut = drawing.set(move.drawing, true);
      gameCues.feel?.(strokeCue(definition, move.drawing, cut));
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

function createDrawingCommands(
  ports: DrawingPorts,
  drawing: Gesture,
  rejection: Rejection,
  gameCues: GameCuePort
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
    if (started !== null) gameCues.feel?.('select');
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
    if (action.cells.length < 2) gameCues.feel?.('deselect');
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
  cues: {
    readonly ui: ReturnType<typeof useFeedback>;
    readonly game: GameCuePort;
  }
) {
  const activate = (index: number): void => {
    if (drawing.current() === null) commands.begin(index);
    else {
      commands.extend(index);
      commands.finish();
    }
  };
  const cancel = (): void => {
    if (drawing.current() !== null) cues.ui('selection-cancelled');
    commands.cancel();
  };
  const clear = (index: number): void => {
    const id = pairAt(ports.definition(), ports.state(), commands.cell(index));
    commands.cancel();
    if (id !== undefined && !ports.disabled()) {
      cues.game.feel?.('deselect');
      ports.onAction({ pairId: id, cells: [] });
    }
  };
  return { activate, cancel, clear };
}

export function createNumberlinkDrawing(ports: DrawingPorts) {
  const cue = useFeedback();
  const gameCues = useGameCuePort();
  const drawing = createGesture(ports);
  const rejection = createRejection(cue, gameCues);
  const commands = createDrawingCommands(ports, drawing, rejection, gameCues);
  const input = createDrawingInput(ports, drawing, commands, {
    ui: cue,
    game: gameCues,
  });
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
