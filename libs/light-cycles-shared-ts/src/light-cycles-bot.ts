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

function bestHeading(
  state: LightCyclesState,
  rider: LightCyclesRider,
  level: Level,
  context: { readonly search: SpaceSearch; readonly random: () => number }
): LightCyclesHeading {
  let best: LightCyclesHeading[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const heading of legalHeadings(rider.heading)) {
    const target = gateExit(state, stepCell(rider, heading));
    const score = context.search(state, rider, target, level);
    if (heading === rider.heading && score === level.reach) return heading;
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
    const deciding =
      state.phase === 'running' &&
      (state.phaseTick + 1) % config.movementTicks === 0;
    if (!rider.alive || !deciding || rider.turns.length > 0) return keep;
    const level = LEVELS[difficulty];
    if (level.inattention > 0 && context.random() < level.inattention)
      return keep;
    return {
      round: state.round,
      heading: bestHeading(state, rider, level, {
        search,
        random: context.random,
      }),
    };
  };
}
