import { assert } from '@platform/assert-shared/singleton';
import type { Drive } from './light-cycles-arcade';
import {
  type LightCyclesConfig,
  type LightCyclesSeat,
  lightCyclesSeatIndex,
  lightCyclesSeatLayout,
} from './light-cycles-config';
import type { Course } from './light-cycles-course';
import type { LightCyclesHeading } from './light-cycles-heading';
import { lightCyclesSpawn } from './light-cycles-spawns';

export type LightCyclesRider = {
  readonly seat: LightCyclesSeat;
  readonly x: number;
  readonly y: number;
  readonly heading: LightCyclesHeading;
  readonly drive?: Drive | undefined;
  readonly alive: boolean;
  readonly turns: readonly LightCyclesHeading[];
};

export type LightCyclesPhase =
  | 'countdown'
  | 'running'
  | 'round-over'
  | 'completed';
export type LightCyclesCrashCause = 'wall' | 'trail' | 'contested' | 'retired';
export type LightCyclesCrash = {
  readonly seat: LightCyclesSeat;
  readonly x: number;
  readonly y: number;
  readonly cause: LightCyclesCrashCause;
};
type LightCyclesResultReason = 'target score' | 'round limit';
export type LightCyclesResult = {
  readonly winner: LightCyclesSeat | 'draw';
  readonly reason: LightCyclesResultReason;
};

export type LightCyclesState = Course & {
  readonly seats: readonly LightCyclesSeat[];
  readonly width: number;
  readonly height: number;
  readonly phase: LightCyclesPhase;
  readonly phaseTick: number;
  readonly round: number;
  readonly trails: string;
  readonly tails?: readonly (readonly number[])[] | undefined;
  readonly riders: readonly LightCyclesRider[];
  readonly scores: readonly number[];
  readonly targetScore: number;
  readonly maxRounds: number;
  readonly roundWinner: LightCyclesSeat | 'draw' | null;
  readonly result: LightCyclesResult | null;
  readonly crashes: readonly LightCyclesCrash[];
  readonly storm?: number | undefined;
  readonly glide?: number;
};

export const EMPTY_CELL = '.';

export function trailMark(seat: LightCyclesSeat): string {
  return String(lightCyclesSeatIndex(seat));
}

export type TrailChange = { readonly at: number; readonly mark: string };

export function patchTrails(trails: string, changes: TrailChange[]): string {
  if (changes.length === 0) return trails;
  let next = '';
  let start = 0;
  for (const { at, mark } of changes.sort((a, b) => a.at - b.at)) {
    assert.inRange(
      at,
      start,
      trails.length - 1,
      'distinct trail cells within arena'
    );
    next += trails.slice(start, at) + mark;
    start = at + 1;
  }
  return next + trails.slice(start);
}

export function cellIndex(
  state: Pick<LightCyclesState, 'width'>,
  x: number,
  y: number
): number {
  return y * state.width + x;
}

export function lightCyclesRoundStart(
  seats: readonly LightCyclesSeat[],
  config: Pick<LightCyclesConfig, 'width' | 'height'>,
  round: number,
  trailLimit?: number
): Pick<LightCyclesState, 'riders' | 'trails' | 'tails'> {
  let trails = EMPTY_CELL.repeat(config.width * config.height);
  const tails: number[][] = [];
  const riders = seats.map((seat, index): LightCyclesRider => {
    const spawn = lightCyclesSpawn(config, seats.length, index, round);
    const at = cellIndex(config, spawn.x, spawn.y);
    trails = trails.slice(0, at) + trailMark(seat) + trails.slice(at + 1);
    tails.push([at]);
    return {
      seat,
      x: spawn.x,
      y: spawn.y,
      heading: spawn.heading,
      alive: true,
      turns: [],
    };
  });
  return trailLimit === undefined
    ? { riders, trails }
    : { riders, trails, tails };
}

export function initialLightCyclesState(
  config: LightCyclesConfig,
  seats: readonly LightCyclesSeat[]
): LightCyclesState {
  const layout = lightCyclesSeatLayout(seats);
  if (layout === null)
    throw new Error('Light Cycles seats must be 2, 3 or 4 riders in order');
  return {
    seats: layout,
    width: config.width,
    height: config.height,
    phase: 'countdown',
    phaseTick: 0,
    round: 1,
    ...lightCyclesRoundStart(layout, config, 1),
    scores: layout.map(() => 0),
    targetScore: config.targetScore,
    maxRounds: config.maxRounds,
    roundWinner: null,
    result: null,
    crashes: [],
  };
}

export function plannedHeading(rider: LightCyclesRider): LightCyclesHeading {
  return rider.turns.at(-1) ?? rider.heading;
}

export function lightCyclesRider(
  state: LightCyclesState,
  seat: string
): LightCyclesRider | null {
  return state.riders.find((rider) => rider.seat === seat) ?? null;
}

export function hasExtendedCourse(
  state: Course & { readonly storm?: number | undefined }
): boolean {
  return Boolean(
    state.powers ||
      state.arena ||
      state.torus ||
      state.speed ||
      state.trailLimit !== undefined ||
      (state.storm ?? 0) > 0
  );
}
