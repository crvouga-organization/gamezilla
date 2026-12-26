export type TrailHeading = 'up' | 'right' | 'down' | 'left';

export type TrailRiderIndex = 0 | 1 | 2 | 3;

export type TrailSlot = 0 | 1;

export type TrailRider = {
  readonly index: TrailRiderIndex;
  readonly x: number;
  readonly y: number;
  readonly heading: TrailHeading;
  readonly next?: TrailHeading | undefined;
  readonly alive: boolean;
  readonly mark: string;
  readonly controlSlot: TrailSlot | null;
  readonly label: string;
  readonly drawn?: { readonly x: number; readonly y: number } | undefined;
};

export type TrailCrash = {
  readonly index: TrailRiderIndex;
  readonly x: number;
  readonly y: number;
};

export type TrailOverlay = {
  readonly title: string;
  readonly detail?: string | undefined;
};

export type TrailControls = {
  readonly riders: readonly TrailRider[];
  readonly enabled: boolean;
  readonly onDirection: (heading: TrailHeading, rider: TrailSlot) => void;
};

export type TrailPortal = {
  readonly id: 'A' | 'B';
  readonly a: { readonly x: number; readonly y: number };
  readonly b: { readonly x: number; readonly y: number };
};

export type TrailSpeedPad = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly heading: TrailHeading;
};

export type TrailStorm = {
  readonly inset: number;
  readonly warning: boolean;
  readonly maxInset: number;
};

export type TrailFadeCell = {
  readonly x: number;
  readonly y: number;
  readonly stage: 0 | 1 | 2;
};

export type ArcadePanel = {
  readonly pads: readonly {
    x: number;
    y: number;
    symbol: string;
    label: string;
  }[];
  readonly drivers: readonly {
    label: string;
    energy: number;
    enabled: boolean;
    activate: (action: 'boost' | 'brake') => void;
  }[];
  readonly sparks: readonly { x: number; y: number }[];
};
export type TrailArenaProps = TrailControls & {
  /** Round identity lets the follow camera cut directly to the next start. */
  readonly round?: number | undefined;
  /** Left and right touch ownership, in spatial order. Labels sit outside the trails. */
  readonly touchRegions?: readonly [string, string] | undefined;
  /** Columns of cells. */
  readonly width: number;
  /** Rows of cells. */
  readonly height: number;
  /**
   * Row-major, `width * height` characters: `.` is empty, `0`–`3` is a
   * trail cell owned by that rider index.
   */
  readonly cells: string;
  readonly barriers?:
    | readonly {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }[]
    | undefined;
  readonly gates?:
    | { readonly column: number; readonly row: number; readonly length: number }
    | undefined;
  readonly torus?: boolean | undefined;
  readonly portals?: readonly TrailPortal[] | undefined;
  readonly speedPads?: readonly TrailSpeedPad[] | undefined;
  readonly storm?: TrailStorm | undefined;
  readonly arcade?: ArcadePanel | undefined;
  readonly fadingCells?: readonly TrailFadeCell[] | undefined;
  readonly crashes: readonly TrailCrash[];
  readonly overlay?: TrailOverlay | undefined;
  /** The game is away (reconnecting): the drawing dims, so it never looks live. */
  readonly dimmed?: boolean | undefined;
  readonly label: string;
  readonly instructionsId: string;
  readonly testId: string;
  /**
   * `regular` (default): each head two cells across. `large`: 1.4 times
   * that, for a phone's small cells, so a head and its letter read at a
   * glance.
   */
  readonly heads?: 'regular' | 'large' | undefined;
  /**
   * `follow` keeps the person's own rider in view while it rides; once it
   * is out the whole arena shows, so the rest of the round can be watched.
   */
  readonly camera?: 'follow' | 'arena' | undefined;
};

export const TRAIL_RIDER_INDICES: readonly TrailRiderIndex[] = [0, 1, 2, 3];

export type TrailCourse = Pick<
  TrailArenaProps,
  | 'width'
  | 'height'
  | 'barriers'
  | 'portals'
  | 'speedPads'
  | 'storm'
  | 'gates'
  | 'torus'
>;
