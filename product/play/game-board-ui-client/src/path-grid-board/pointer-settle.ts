import type { PathTone } from '@product/game-ui-client/game-tile/board-art';
import type { PathTerrain } from './geometry';
import type { LiveStroke } from './live-stroke';

export type PathGridTone = PathTone;

export type PathGridEndpoint = {
  readonly cell: number;
  readonly tracing?: boolean | undefined;
  readonly label: string;
  readonly tone: PathGridTone;
  readonly connected: boolean;
};

export type PathGridLine = {
  readonly stitch?: number;
  readonly id: string;
  readonly cells: readonly number[];
  readonly tone: PathGridTone;
  readonly connected: boolean;
  readonly reserved?: readonly number[];
  readonly provisional?: boolean | undefined;
  readonly ghost?: boolean | undefined;
};

export type PathGridTraceCancellation =
  | 'interrupted'
  | 'stationary'
  | 'pointer-lost';

export type PathGridRejection = {
  readonly cell: number;
  readonly count: number;
};

export type PathGridBoardProps = {
  readonly entryCell?: number | undefined;
  readonly onNativeBoard?: ((active: boolean) => void) | undefined;
  readonly liveStroke?: LiveStroke | undefined;
  readonly editing?: boolean | undefined;
  readonly terrain?: PathTerrain | undefined;
  readonly traceFocus?: ((index: number) => number) | undefined;
  readonly columns: number;
  readonly rows: number;
  readonly label: string;
  readonly testId: string;
  readonly endpoints: readonly PathGridEndpoint[];
  readonly lines: readonly PathGridLine[];
  readonly cellLabel: (index: number) => string;
  /** The endpoint chosen for editing; marked independently of pair color and focus. */
  readonly selectedCell?: number | undefined;
  readonly rejected?: PathGridRejection | undefined;
  readonly disabled?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly traceHint?: string;
  readonly onActivate?: ((index: number) => void) | undefined;
  readonly onNavigate?: ((index: number) => void) | undefined;
  readonly onCellKey?: ((key: string, index: number) => boolean) | undefined;
  readonly onTraceStart?: ((index: number) => void) | undefined;
  readonly onTraceMove?:
    | ((index: number, outside?: boolean) => void)
    | undefined;
  readonly onTraceSegment?:
    | ((cells: readonly number[], outside?: boolean) => void)
    | undefined;
  readonly onTraceEnd?: (() => void) | undefined;
  readonly onTraceCancel?:
    | ((reason: PathGridTraceCancellation) => void)
    | undefined;
};

export type GridPoint = { readonly x: number; readonly y: number };
export type GridBounds = { readonly columns: number; readonly rows: number };

const SETTLE_MARGIN = 0.2;
const MAX_SETTLE_PX = 3;
export const EDGE = 1e-6;

export const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(value, high));

export function settleMargin(pitch: number): number {
  const margin = pitch < 24 ? 0.1 : SETTLE_MARGIN;
  return pitch > 0 ? Math.min(margin, MAX_SETTLE_PX / pitch) : margin;
}

export function pathGridClamp(point: GridPoint, grid: GridBounds): GridPoint {
  return {
    x: clamp(point.x, 0, grid.columns - EDGE),
    y: clamp(point.y, 0, grid.rows - EDGE),
  };
}

export function settleAxis(from: number, to: number, margin: number): number {
  const cell = Math.floor(from);
  const withinMargin = to >= cell - margin && to < cell + 1 + margin;
  return withinMargin ? clamp(to, cell, cell + 1 - EDGE) : to;
}

export function pathGridSettle(
  from: GridPoint,
  to: GridPoint,
  grid: GridBounds,
  margin = SETTLE_MARGIN
): GridPoint {
  const inside = pathGridClamp(to, grid);
  return {
    x: settleAxis(from.x, inside.x, margin),
    y: settleAxis(from.y, inside.y, margin),
  };
}

function rawGridPoint(
  event: PointerEvent,
  box: DOMRect | undefined,
  grid: GridBounds
): GridPoint | null {
  if (box === undefined || box.width <= 0 || box.height <= 0) return null;
  return {
    x: ((event.clientX - box.left) / box.width) * grid.columns,
    y: ((event.clientY - box.top) / box.height) * grid.rows,
  };
}

export function isOutsideGrid(
  rawX: number,
  rawY: number,
  grid: GridBounds
): boolean {
  return rawX < 0 || rawY < 0 || rawX >= grid.columns || rawY >= grid.rows;
}

export function gridPoint(
  event: PointerEvent,
  box: DOMRect | undefined,
  grid: GridBounds
): GridPoint | null {
  const point = rawGridPoint(event, box, grid);
  return point && !isOutsideGrid(point.x, point.y, grid) ? point : null;
}
