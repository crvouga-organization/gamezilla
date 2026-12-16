import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SimulationContext } from '@pkgs/turn-game-shared-ts/simulation';
import type { LightCyclesConfig } from './light-cycles-config';
import { gateExit } from './light-cycles-course';
import {
  type LightCyclesHeading,
  legalHeadings,
  stepCell,
} from './light-cycles-heading';
import type { LightCyclesInput } from './light-cycles-input';
import {
  createSpaceSearch,
  createSpaceTactics,
  type SpaceSearch,
  type SpaceTactics,
  type VoronoiReport,
} from './light-cycles-space';
import {
  type LightCyclesRider,
  type LightCyclesState,
  plannedHeading,
} from './light-cycles-state';

export type LightCyclesDifficulty = 'easy' | 'medium' | 'hard';

type Level = {
  readonly mode: LightCyclesDifficulty;
  readonly noise: number;
  readonly avoidOneStep: boolean;
  readonly useParity: boolean;
  readonly usePinch: boolean;
};

const LEVELS: Readonly<Record<LightCyclesDifficulty, Level>> = {
  easy: {
    mode: 'easy',
    noise: 0,
    avoidOneStep: false,
    useParity: false,
    usePinch: false,
  },
  medium: {
    mode: 'medium',
    noise: 1.5,
    avoidOneStep: true,
    useParity: false,
    usePinch: true,
  },
  hard: {
    mode: 'hard',
    noise: 0,
    avoidOneStep: true,
    useParity: true,
    usePinch: true,
  },
};

function rivalPressure(report: VoronoiReport): number {
  return report.rivalCount <= 1
    ? report.rivalMax
    : 0.65 * report.rivalMax + 0.35 * (report.rivalSum / report.rivalCount);
}

function isolatedScore(report: VoronoiReport, rival: number): number {
  const exitBonus = report.exits >= 1 ? report.adjacentWalls * 1.5 : -40;
  return (
    report.chamberCapacity -
    rival +
    report.chamberCapacity * 0.35 +
    exitBonus -
    report.contested
  );
}

function scoreVoronoi(
  report: VoronoiReport,
  level: Level,
  sameHeading: boolean
): number {
  if (!report.open) return -1_000_000;
  const rival = rivalPressure(report);
  const bias = sameHeading ? 0.05 : 0;
  if (report.isolated) return isolatedScore(report, rival) + bias;
  const parity = level.useParity ? report.chamberCapacity * 0.3 : 0;
  const deadEnd = report.exits === 0 ? -180 : 0;
  const headOn = level.avoidOneStep && report.pinchThreat >= 20 ? 200 : 0;
  const pinch = level.usePinch ? report.pinchThreat * 2.5 + headOn : 0;
  return report.myTerritory - rival + parity + deadEnd - pinch + bias;
}

function easyHeading(
  state: LightCyclesState,
  rider: LightCyclesRider,
  search: SpaceSearch,
  random: () => number
): LightCyclesHeading {
  let best: LightCyclesHeading[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const heading of legalHeadings(rider.heading)) {
    const target = gateExit(state, stepCell(rider, heading));
    const reach = search(state, rider, target, { reach: 24, contest: false });
    const score = reach > 0 && heading === rider.heading ? reach + 0.5 : reach;
    if (score > bestScore) {
      best = [heading];
      bestScore = score;
    } else if (score === bestScore) {
      best.push(heading);
    }
  }
  return present(best[Math.floor(random() * best.length)], 'easy heading');
}

function bestHeading(
  state: LightCyclesState,
  rider: LightCyclesRider,
  level: Level,
  context: {
    readonly search: SpaceSearch;
    readonly tactics: SpaceTactics;
    readonly random: () => number;
  }
): LightCyclesHeading {
  if (level.mode === 'easy')
    return easyHeading(state, rider, context.search, context.random);
  let best: LightCyclesHeading[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const heading of legalHeadings(rider.heading)) {
    const target = gateExit(state, stepCell(rider, heading));
    const report = context.tactics(state, rider, target);
    const base = scoreVoronoi(report, level, heading === rider.heading);
    const score =
      level.noise > 0 && report.open
        ? base + context.random() * level.noise
        : base;
    if (score > bestScore) {
      best = [heading];
      bestScore = score;
    } else if (score === bestScore) {
      best.push(heading);
    }
  }
  return present(
    best[Math.floor(context.random() * best.length)],
    'tied heading'
  );
}

export function lightCyclesBotInput(config: LightCyclesConfig) {
  const search = createSpaceSearch();
  const tactics = createSpaceTactics();
  return (
    state: LightCyclesState,
    seat: string,
    difficulty: LightCyclesDifficulty,
    context: SimulationContext
  ): LightCyclesInput => {
    const rider = state.riders.find((item) => item.seat === seat);
    if (rider === undefined) throw new Error(`no Light Cycles rider ${seat}`);
    const keep = { round: state.round, heading: plannedHeading(rider) };
    const deciding =
      state.phase === 'running' &&
      (state.phaseTick + 1) % config.movementTicks === 0;
    if (!rider.alive || !deciding || rider.turns.length > 0) return keep;
    const level = LEVELS[difficulty];
    return {
      round: state.round,
      heading: bestHeading(state, rider, level, {
        search,
        tactics,
        random: context.random,
      }),
    };
  };
}
