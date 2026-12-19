import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SimulationContext } from '@pkgs/turn-game-shared-ts/simulation';
import { pickups } from './light-cycles-arcade';
import {
  type LightCyclesConfig,
  movementTicksFor,
} from './light-cycles-config';
import {
  speedPadHeading,
  stepDestination,
  stormSnapshot,
} from './light-cycles-course';
import { type LightCyclesHeading, legalHeadings } from './light-cycles-heading';
import type { LightCyclesInput } from './light-cycles-input';
import {
  createSpaceSearch,
  openCellIndex,
  type SpaceRules,
  type SpaceSearch,
} from './light-cycles-space';
import {
  type LightCyclesRider,
  type LightCyclesState,
  plannedHeading,
} from './light-cycles-state';

export type LightCyclesDifficulty = 'easy' | 'medium' | 'hard';

type Level = SpaceRules & { readonly inattention: number };

const LEVELS: Readonly<Record<LightCyclesDifficulty, Level>> = {
  easy: { reach: 4, inattention: 0.2, contest: false },
  medium: { reach: 24, inattention: 0, contest: true },
  hard: { reach: 96, inattention: 0, contest: true },
};

function moveDestination(
  state: LightCyclesState,
  rider: LightCyclesRider,
  heading: LightCyclesHeading
) {
  const first = stepDestination(state, rider, heading);
  if (openCellIndex(state, first) === null) return first;
  if (
    rider.drive?.power !== 'overdrive' &&
    speedPadHeading(state, first) !== heading
  )
    return first;
  return stepDestination(state, first, heading);
}

function stormEdgePenalty(
  state: LightCyclesState,
  cell: { readonly x: number; readonly y: number }
): number {
  const storm = stormSnapshot(state);
  if (!storm.active) return 0;
  const ring = storm.inset;
  const onNextRing =
    cell.x === ring ||
    cell.y === ring ||
    cell.x === state.width - 1 - ring ||
    cell.y === state.height - 1 - ring;
  if (!onNextRing) return 0;
  return storm.warning ? 6 : 1;
}

function pickupBonus(
  state: LightCyclesState,
  target: { x: number; y: number }
) {
  if (!state.powers) return 0;
  const distance = pickups(state).map(
    (p) => Math.abs(target.x - p.x) + Math.abs(target.y - p.y)
  );
  return Math.max(0, 5 - Math.min(...distance));
}
function bestHeading(
  state: LightCyclesState,
  rider: LightCyclesRider,
  level: Level,
  context: { readonly search: SpaceSearch; readonly random: () => number }
): LightCyclesHeading {
  let best: LightCyclesHeading[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const heading of legalHeadings(rider.heading)) {
    const target = moveDestination(state, rider, heading);
    const raw = context.search(state, rider, target, level);
    const score =
      raw < 0
        ? raw
        : raw - stormEdgePenalty(state, target) + pickupBonus(state, target);
    if (
      !state.powers &&
      heading === rider.heading &&
      raw === level.reach &&
      score === raw
    )
      return heading;
    if (score > bestScore) {
      best = [heading];
      bestScore = score;
    } else if (score === bestScore) best.push(heading);
  }
  if (best.includes(rider.heading)) return rider.heading;
  return present(
    best[Math.floor(context.random() * best.length)],
    'tied heading'
  );
}

function boostToPickup(state: LightCyclesState, rider: LightCyclesRider) {
  const drive = rider.drive;
  if (
    !state.powers ||
    !drive ||
    drive.energy < 4 ||
    drive.slow ||
    drive.power === 'overdrive'
  )
    return false;
  const first = stepDestination(state, rider, rider.heading);
  if (
    openCellIndex(state, first) === null ||
    speedPadHeading(state, first) === rider.heading
  )
    return false;
  const goal = stepDestination(state, first, rider.heading);
  if (!pickups(state).some((pad) => pad.x === goal.x && pad.y === goal.y))
    return false;
  const escape = stepDestination(state, goal, rider.heading);
  return (
    openCellIndex(state, escape) !== null &&
    !state.riders.some(
      (other) =>
        other.alive &&
        other.seat !== rider.seat &&
        legalHeadings(other.heading).some((heading) => {
          const next = moveDestination(state, other, heading);
          return next.x === goal.x && next.y === goal.y;
        })
    )
  );
}

function decisionTick(state: LightCyclesState, config: LightCyclesConfig) {
  const cadence = movementTicksFor(state.speed, config.movementTicks);
  return state.phase === 'running' && (state.phaseTick + 1) % cadence === 0;
}

export function lightCyclesBotInput(config: LightCyclesConfig) {
  const search = createSpaceSearch();
  return (
    state: LightCyclesState,
    seat: string,
    difficulty: LightCyclesDifficulty,
    context: SimulationContext
  ): LightCyclesInput => {
    const rider = state.riders.find((item) => item.seat === seat);
    if (rider === undefined) throw new Error(`no Light Cycles rider ${seat}`);
    const keep = { round: state.round, heading: plannedHeading(rider) };
    if (!rider.alive || !decisionTick(state, config) || rider.turns.length > 0)
      return keep;
    const level = LEVELS[difficulty];
    if (level.inattention > 0 && context.random() < level.inattention)
      return keep;
    const heading = bestHeading(state, rider, level, {
      search,
      random: context.random,
    });
    if (
      difficulty === 'hard' &&
      heading === rider.heading &&
      boostToPickup(state, rider)
    )
      return { ...keep, drive: 'boost' };
    return { round: state.round, heading };
  };
}
