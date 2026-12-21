import type { LayoutMode } from '@pkgs/ui-root-client-ts/layout-props';
import type { JSX } from '@solidjs/web';
import type {
  ArcadePanel,
  TrailCrash,
  TrailFadeCell,
  TrailHeading,
  TrailPortal,
  TrailRider,
  TrailRiderIndex,
  TrailSlot,
  TrailSpeedPad,
  TrailStorm,
} from '../trail-arena/types';

export type Rider = 'white' | 'black' | 'red' | 'blue';
export type Names = Readonly<
  Record<Rider, { readonly name: string; readonly mark: string }>
>;
type Point = { readonly x: number; readonly y: number; readonly seat: Rider };
export type Race = {
  readonly seats: readonly Rider[];
  readonly width: number;
  readonly height: number;
  readonly round: number;
  readonly phase: 'countdown' | 'running' | 'round-over' | 'completed';
  readonly targetScore: number;
  readonly overtime?: boolean | undefined;
  readonly scores: readonly number[];
  readonly trails: string;
  readonly crashes: readonly Point[];
  readonly glide?: number | null | undefined;
  readonly riders: readonly (Point & {
    readonly heading: TrailHeading;
    readonly turns: readonly TrailHeading[];
    readonly alive: boolean;
  })[];
};

export type RacePreferences = {
  readonly camera: 'automatic' | 'arena' | 'follow';
  readonly riderSize: 'automatic' | 'regular' | 'large';
  readonly turnPreview: boolean;
};
export type RaceSummary = {
  readonly title: string;
  readonly detail?: string | undefined;
};
export type TrailRaceProps = {
  readonly scoring?: JSX.Element;
  readonly replay?:
    | {
        readonly max: number;
        readonly value: number;
        readonly seek: (at: number) => void;
      }
    | undefined;
  readonly state: Race;
  readonly names: Names;
  readonly barriers:
    | readonly {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }[]
    | undefined;
  readonly gates:
    | { readonly column: number; readonly row: number; readonly length: number }
    | undefined;
  readonly torus?: boolean | undefined;
  readonly portals?: readonly TrailPortal[] | undefined;
  readonly speedPads?: readonly TrailSpeedPad[] | undefined;
  readonly storm?: TrailStorm | undefined;
  readonly arcade?: ArcadePanel | undefined;
  readonly fadingCells?: readonly TrailFadeCell[] | undefined;
  readonly controls: readonly Rider[];
  readonly canSteer: (side: Rider) => boolean;
  readonly onSteer: (slot: TrailSlot, heading: TrailHeading) => void;
  readonly preferences: RacePreferences;
  readonly activity:
    | 'watching'
    | 'elsewhere'
    | 'away'
    | 'finished'
    | 'round-over'
    | 'crashed'
    | 'countdown'
    | 'riding';
  readonly report: RaceSummary | undefined;
  readonly guidance: string;
  readonly description: string;
  readonly testId: string;
};

export function racePlan(
  mode: LayoutMode,
  preference: RacePreferences['riderSize']
) {
  const desktop = mode === 'wide';
  return {
    showKeys: desktop,
    heads:
      preference === 'automatic'
        ? desktop
          ? ('regular' as const)
          : ('large' as const)
        : preference,
  };
}

export function raceCamera(
  mode: LayoutMode,
  preference: RacePreferences['camera']
): 'arena' | 'follow' {
  if (preference !== 'automatic') return preference;
  return mode === 'wide' ? 'arena' : 'follow';
}

function riderIndex(index: number): TrailRiderIndex {
  if (index === 0 || index === 1 || index === 2 || index === 3) return index;
  throw new RangeError(
    `A Light Cycles arena shows up to four riders, got index ${index}`
  );
}

export function trailRiders(
  state: Race,
  controlled: readonly Rider[],
  names: Names,
  turnPreview: boolean
): readonly TrailRider[] {
  return state.riders.map((rider, index) => ({
    index: riderIndex(index),
    x: rider.x,
    y: rider.y,
    heading: rider.heading,
    next: turnPreview ? (rider.turns[0] ?? rider.heading) : rider.heading,
    alive: rider.alive,
    mark: names[rider.seat].mark,
    controlSlot:
      rider.seat === controlled[0]
        ? 0
        : rider.seat === controlled[1]
          ? 1
          : null,
    label: names[rider.seat].name,
    drawn: drawnAt(rider, state.glide),
  }));
}

const BEHIND: Readonly<Record<TrailHeading, readonly [number, number]>> = {
  up: [0, 1],
  right: [-1, 0],
  down: [0, -1],
  left: [1, 0],
};

function drawnAt(
  rider: Race['riders'][number],
  glide: number | null | undefined
): TrailRider['drawn'] {
  if (!rider.alive || glide === null || glide === undefined || glide >= 1)
    return undefined;
  const [dx, dy] = BEHIND[rider.heading];
  return { x: rider.x + dx * (1 - glide), y: rider.y + dy * (1 - glide) };
}

export function trailCrashes(state: Race): readonly TrailCrash[] {
  return state.crashes.map((crash) => ({
    index: riderIndex(state.seats.indexOf(crash.seat)),
    x: crash.x,
    y: crash.y,
  }));
}
