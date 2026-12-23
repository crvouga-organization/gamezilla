import {
  type DrawingMove,
  type DrawingOutcome,
  drawingReachedMatch,
  extendNumberlinkDrawing,
  pathAt,
  type ReachedEndPlace,
  reachedEndPlace,
} from './numberlink-drawing';
import { isHardBlockedCell, matchingEndpoint } from './numberlink-drawing-grid';
import { waypointAllows } from './numberlink-special-tiles';
import { connectedPairs, previewNumberlinkAction } from './numberlink-state';
import {
  allowsStep,
  hasCell,
  slots,
  touching,
  track,
} from './numberlink-terrain';
import {
  type Cell,
  inBounds,
  type NumberlinkAction,
  type NumberlinkDefinition,
  type NumberlinkState,
  neighbors,
  sameCell,
} from './numberlink-types';

export type GridCursor = {
  readonly x: number;
  readonly y: number;
};

export type StrokeFlags = {
  overshot: boolean;
  releaseBlocked: boolean;
  retractedFromMatch: boolean;
  snappedFrom: Cell | null;
};

export type StrokeStepResult = {
  readonly drawing: NumberlinkAction;
  readonly outcome: DrawingOutcome;
  readonly blocked: boolean;
};

const MAGNETIC_PULL_THRESHOLD = 0.72;

function canStepLegally(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction,
  to: Cell
): boolean {
  const last = drawing.cells.at(-1);
  if (!last || !inBounds(definition, to) || sameCell(last, to)) return false;
  if (hasCell(drawing.cells, to) || !touching(definition, last, to))
    return false;
  if (!allowsStep(definition, drawing.cells.at(-2), last, to)) return false;
  if (!waypointAllows(definition, drawing.pairId, drawing.cells, to))
    return false;
  return !isHardBlockedCell(definition, drawing.pairId, to);
}

function isOccupiedByOther(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  pairId: string,
  step: { readonly from: Cell; readonly to: Cell }
): boolean {
  const targetTrack = track(definition, step.to, step.from);
  for (const path of state.paths) {
    if (path.pairId === pairId) continue;
    for (let i = 0; i < path.cells.length; i++) {
      const cell = path.cells[i];
      if (!cell || !sameCell(cell, step.to)) continue;
      if (track(definition, cell, path.cells[i - 1]) === targetTrack)
        return true;
    }
  }
  return false;
}

function completesBoard(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  action: NumberlinkAction
): boolean {
  const preview = previewNumberlinkAction(state, action, definition);
  if (connectedPairs(definition, preview).length !== definition.pairs.length)
    return false;
  let covered = 0;
  for (const path of preview.paths) covered += path.cells.length;
  return covered === slots(definition);
}

function terminalStep(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction
): {
  readonly head: Cell;
  readonly target: Cell;
  readonly finished: NumberlinkAction;
} | null {
  if (drawing.cells.length < 2) return null;
  const head = drawing.cells.at(-1);
  const target = matchingEndpoint(definition, drawing);
  if (!head || !target || sameCell(head, target)) return null;
  if (!canStepLegally(definition, drawing, target)) return null;
  return {
    head,
    target,
    finished: { ...drawing, cells: [...drawing.cells, target] },
  };
}

export function autoFinishForced(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  drawing: NumberlinkAction
): NumberlinkAction | null {
  const step = terminalStep(definition, drawing);
  if (!step) return null;
  const hasOtherLegalMove = neighbors(definition, step.head).some(
    (neighbor) =>
      !sameCell(neighbor, step.target) &&
      canStepLegally(definition, drawing, neighbor)
  );
  if (!hasOtherLegalMove) return step.finished;
  return completesBoard(definition, state, step.finished)
    ? step.finished
    : null;
}

function leansTowardTarget(
  definition: NumberlinkDefinition,
  head: Cell,
  target: Cell,
  pointer: GridCursor | undefined
): boolean {
  if (!pointer || definition.hex) return false;
  if (Math.floor(pointer.x) !== head.x || Math.floor(pointer.y) !== head.y)
    return false;
  const dx = target.x - head.x;
  const dy = target.y - head.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
  const lx = pointer.x - head.x;
  const ly = pointer.y - head.y;
  const progress = dx === 1 ? lx : dx === -1 ? 1 - lx : dy === 1 ? ly : 1 - ly;
  return progress >= MAGNETIC_PULL_THRESHOLD;
}

export function autoFinishOnRelease(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  drawing: NumberlinkAction,
  pointer?: GridCursor
): NumberlinkAction | null {
  const step = terminalStep(definition, drawing);
  if (!step) return null;
  if (leansTowardTarget(definition, step.head, step.target, pointer))
    return step.finished;

  const hasOpenAlternative = neighbors(definition, step.head).some(
    (neighbor) =>
      !sameCell(neighbor, step.target) &&
      canStepLegally(definition, drawing, neighbor) &&
      !isOccupiedByOther(definition, state, drawing.pairId, {
        from: step.head,
        to: neighbor,
      })
  );
  return hasOpenAlternative ? null : step.finished;
}

function drawingAddsCut(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  before: NumberlinkAction,
  after: NumberlinkAction
): boolean {
  for (let i = before.cells.length; i < after.cells.length; i++) {
    const cell = after.cells[i];
    const prev = after.cells[i - 1];
    if (
      cell &&
      prev &&
      isOccupiedByOther(definition, state, after.pairId, {
        from: prev,
        to: cell,
      })
    )
      return true;
  }
  return false;
}

function simulateCells(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  start: NumberlinkAction,
  cells: readonly Cell[]
): { readonly blocked: boolean; readonly cuts: boolean } {
  let current = start;
  let blocked = false;
  for (const at of cells) {
    const move = extendNumberlinkDrawing(definition, current, at, state);
    if (move.outcome === 'blocked') {
      blocked = true;
      break;
    }
    if (move.drawing !== current) current = move.drawing;
  }
  return { blocked, cuts: drawingAddsCut(definition, state, start, current) };
}

function smoothNumberlinkSegment(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  current: NumberlinkAction,
  input: { readonly cells: readonly Cell[]; readonly target: Cell }
): DrawingMove | null {
  const direct = simulateCells(definition, state, current, input.cells);
  if (!direct.blocked && !direct.cuts) return null;
  const bridged = extendNumberlinkDrawing(
    definition,
    current,
    input.target,
    state
  );
  if (
    bridged.outcome !== 'extended' ||
    !hasCell(bridged.drawing.cells, input.target)
  )
    return null;
  if (
    direct.cuts &&
    drawingAddsCut(definition, state, current, bridged.drawing)
  )
    return null;
  return bridged;
}

export function createStrokeFlags(): StrokeFlags {
  return {
    overshot: false,
    releaseBlocked: false,
    retractedFromMatch: false,
    snappedFrom: null,
  };
}

export function resetStrokeFlags(flags: StrokeFlags): void {
  flags.overshot = false;
  flags.releaseBlocked = false;
  flags.retractedFromMatch = false;
  flags.snappedFrom = null;
}

function shouldStopStroke(
  place: ReachedEndPlace,
  outside: boolean,
  overshot: boolean
): boolean {
  return (
    place === 'beyond' ||
    (outside && place !== 'open') ||
    (overshot && place === 'stroke')
  );
}

function resolveMoveWithSnap(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  flags: StrokeFlags,
  info: {
    readonly current: NumberlinkAction;
    readonly move: DrawingMove;
    readonly at: Cell;
  }
): DrawingMove {
  if (info.move.outcome === 'backtracked') {
    flags.snappedFrom = null;
    if (drawingReachedMatch(definition, info.current))
      flags.retractedFromMatch = true;
    return info.move;
  }
  if (info.move.outcome !== 'extended') return info.move;
  flags.retractedFromMatch = false;
  flags.snappedFrom = null;
  const snapped = autoFinishForced(definition, state, info.move.drawing);
  if (snapped === null) return info.move;
  flags.snappedFrom = info.at;
  return { drawing: snapped, outcome: 'extended' };
}

function finalizeStrokeMove(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  flags: StrokeFlags,
  info: {
    readonly current: NumberlinkAction;
    readonly rawMove: DrawingMove;
    readonly at: Cell;
  }
): StrokeStepResult {
  const move = resolveMoveWithSnap(definition, state, flags, {
    current: info.current,
    move: info.rawMove,
    at: info.at,
  });
  let blocked = false;
  if (reachedEndPlace(definition, move.drawing, info.at) === 'beyond') {
    flags.overshot = true;
    flags.releaseBlocked = false;
  } else if (move.outcome === 'blocked') {
    flags.releaseBlocked = true;
    blocked = true;
  } else if (flags.releaseBlocked && hasCell(move.drawing.cells, info.at)) {
    flags.releaseBlocked = false;
  }
  return { drawing: move.drawing, outcome: move.outcome, blocked };
}

export function stepNumberlinkStroke(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  flags: StrokeFlags,
  input: {
    readonly current: NumberlinkAction;
    readonly at: Cell;
    readonly outside: boolean;
  }
): StrokeStepResult {
  const { current, at, outside } = input;
  if (flags.snappedFrom !== null) {
    if (sameCell(flags.snappedFrom, at))
      return { drawing: current, outcome: 'unchanged', blocked: false };
    flags.snappedFrom = null;
  }
  const place = reachedEndPlace(definition, current, at);
  if (shouldStopStroke(place, outside, flags.overshot)) {
    flags.overshot = true;
    return { drawing: current, outcome: 'unchanged', blocked: false };
  }
  flags.overshot = false;
  const rawMove = extendNumberlinkDrawing(definition, current, at, state);
  return finalizeStrokeMove(definition, state, flags, { current, rawMove, at });
}

export function trySmoothStrokeSegment(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  flags: StrokeFlags,
  input: {
    readonly current: NumberlinkAction;
    readonly cells: readonly Cell[];
    readonly outside: boolean;
  }
): StrokeStepResult | null {
  const target = input.cells.at(-1);
  if (input.cells.length <= 1 || !target) return null;
  const place = reachedEndPlace(definition, input.current, target);
  if (
    place !== 'open' ||
    shouldStopStroke(place, input.outside, flags.overshot)
  )
    return null;
  const smoothed = smoothNumberlinkSegment(definition, state, input.current, {
    cells: input.cells,
    target,
  });
  if (smoothed === null) return null;
  flags.snappedFrom = null;
  flags.overshot = false;
  return finalizeStrokeMove(definition, state, flags, {
    current: input.current,
    rawMove: smoothed,
    at: target,
  });
}

function hasComplexTerrain(board: NumberlinkDefinition): boolean {
  return Boolean(
    board.hex ||
      board.wrap ||
      board.portals?.length ||
      board.bridges?.length ||
      board.locks?.length ||
      board.gates?.length
  );
}

function collectStraightRay(
  board: NumberlinkDefinition,
  state: NumberlinkState,
  origin: Cell,
  info: {
    readonly action: NumberlinkAction;
    readonly delta: readonly [number, number];
  }
): number[] {
  const [dx, dy] = info.delta;
  const cells: number[] = [];
  let drawing = info.action;
  for (let step = 1; step < Math.max(board.width, board.height); step++) {
    const at = { x: origin.x + dx * step, y: origin.y + dy * step };
    const next = extendNumberlinkDrawing(board, drawing, at);
    if (
      next.outcome !== 'extended' ||
      drawingReachedMatch(board, next.drawing) ||
      pathAt(board, state, at) ||
      autoFinishForced(board, state, next.drawing) !== null
    )
      break;
    cells.push(at.y * board.width + at.x);
    drawing = next.drawing;
  }
  return cells;
}

export function planStraightCells(
  board: NumberlinkDefinition,
  state: NumberlinkState,
  action: NumberlinkAction
): number[] {
  const origin = action.cells[0];
  if (!origin || action.cells.length !== 1 || hasComplexTerrain(board))
    return [];
  const cells = [origin.y * board.width + origin.x];
  for (const delta of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    cells.push(...collectStraightRay(board, state, origin, { action, delta }));
  }
  return cells;
}

export function finishNumberlinkStroke(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  flags: StrokeFlags,
  input: {
    readonly current: NumberlinkAction | null;
    readonly cursor?: GridCursor | undefined;
  }
): NumberlinkAction | null {
  const current = flags.releaseBlocked ? null : input.current;
  if (
    current === null ||
    flags.retractedFromMatch ||
    current.cells.length < 2 ||
    drawingReachedMatch(definition, current)
  )
    return current;
  return (
    autoFinishOnRelease(definition, state, current, input.cursor) ?? current
  );
}
