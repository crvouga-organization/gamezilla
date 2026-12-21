import type { PathTone } from '@pkgs/game-ui-client-ts/game-tile/board-art';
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
