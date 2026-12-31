import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import type { ArcadeLaw } from './arcade-invariants';
import { arcadeLaw } from './arcade-invariants';
import type { Broken, Moment } from './arcade-match';
import type { Grid } from './light-cycles-grid';
import {
  afterOneTick,
  gridOf,
  isPlainCourse,
  isStep,
} from './light-cycles-grid';

type Ride = Omit<Moment, 'before' | 'after'> & {
  readonly before: LightCyclesState;
  readonly after: LightCyclesState;
};

function isLightCycles(value: unknown): value is LightCyclesState {
  return typeof value === 'object' && value !== null && 'riders' in value;
}

function ridersOf(value: unknown): LightCyclesState {
  if (!isLightCycles(value))
    throw new Error('a Light Cycles match keeps Light Cycles states');
  return value;
}

function rideOf(moment: Moment): Ride {
  const { before, after } = moment;
  return { ...moment, before: ridersOf(before), after: ridersOf(after) };
}

export function roundsStarted(state: unknown): number {
  return ridersOf(state).round;
}

const CLAIMS = {
  phase: 'the arena is in another phase than the rules say',
  round: 'the arena is in another round than the rules say',
  riders: 'a rider is not where the rules put it',
  trails: 'the trails are not the ones the riders left',
  scores: 'the round wins are not the ones the riders earned',
  winner: 'the match was not won by the rider with the round wins',
} as const;
const PARTS = [
  'riders',
  'trails',
  'scores',
  'phase',
  'round',
  'winner',
] as const;

function difference(expected: Grid, shown: Grid): Broken | null {
  for (const part of PARTS) {
    const wanted = JSON.stringify(expected[part]);
    const got = JSON.stringify(shown[part]);
    if (wanted !== got)
      return {
        claim: CLAIMS[part],
        evidence: `expected ${wanted}, got ${got}`,
      };
  }
  return null;
}

function followsTheRules({ before, after, inputs }: Ride): Broken | null {
  return isPlainCourse(before)
    ? difference(afterOneTick(before, inputs), gridOf(after))
    : null;
}

function ridingIn(state: LightCyclesState): readonly string[] {
  return state.riders.filter(({ alive }) => alive).map(({ seat }) => seat);
}

function crashedStay({ before, after }: Ride): Broken | null {
  if (before.round !== after.round) return null;
  for (const [index, rider] of before.riders.entries()) {
    const now = after.riders[index];
    if (rider.alive || now === undefined) continue;
    if (now.alive || now.x !== rider.x || now.y !== rider.y)
      return {
        claim: 'a crashed rider moved or rode on in the same round',
        evidence: `${JSON.stringify(rider)} became ${JSON.stringify(now)}`,
      };
  }
  return null;
}

function ridersKeepApart({ after }: Ride): Broken | null {
  const cells = new Set<string>();
  for (const { seat, x, y, alive } of after.riders) {
    if (x < 0 || y < 0 || x >= after.width || y >= after.height)
      return {
        claim: 'a rider is outside the arena',
        evidence: `${seat} at ${String(x)},${String(y)}`,
      };
    if (!alive) continue;
    const cell = `${String(x)},${String(y)}`;
    if (cells.has(cell))
      return { claim: 'two riders ride in one cell', evidence: cell };
    cells.add(cell);
  }
  return null;
}

function roundsAreWonByTheLastRider({ before, after }: Ride): Broken | null {
  const gains = after.scores.map(
    (score, index) => score - (before.scores[index] ?? 0)
  );
  const decided = before.phase === 'running' && after.phase !== 'running';
  const riding = ridingIn(after);
  const evidence = `${JSON.stringify(before.scores)} became ${JSON.stringify(after.scores)} with ${riding.join(' ') || 'nobody'} riding`;
  if (decided !== (isStep(before) && riding.length <= 1))
    return {
      claim: 'a round does not end at the first step with at most one rider',
      evidence: `${after.phase}: ${evidence}`,
    };
  const winners = after.seats.filter((_, index) => gains[index] !== 0);
  const expected = decided && riding.length === 1 ? riding : [];
  return winners.join(' ') === expected.join(' ') &&
    gains.every((gain) => gain === 0 || gain === 1)
    ? null
    : { claim: 'a round win did not go to the last rider riding', evidence };
}

function lightCyclesLaw(
  claim: {
    readonly id: string;
    readonly contract: string;
    readonly basis: string;
  },
  ...checks: readonly ((ride: Ride) => Broken | null)[]
): ArcadeLaw {
  return arcadeLaw(
    {
      ...claim,
      trust: 'proven',
      evidence: 'the tick with the arena the rules give and the one shown',
    },
    (moment) => {
      const ride = rideOf(moment);
      for (const check of checks) {
        const found = check(ride);
        if (found !== null) return found;
      }
      return null;
    }
  );
}

export const LIGHT_CYCLES_LAWS: readonly ArcadeLaw[] = [
  lightCyclesLaw(
    {
      id: 'light-cycles.riders-follow-the-rules',
      contract:
        'On a plain arena every step moves, turns, crashes and scores the riders exactly as the rules say.',
      basis: 'product/games/light-cycles/specs/light-cycles-riding.feature',
    },
    followsTheRules
  ),
  lightCyclesLaw(
    {
      id: 'light-cycles.crashed-riders-stay-crashed',
      contract:
        'In every arena a crashed rider stays where it crashed until the next round, and riders never share a cell or leave the arena.',
      basis: 'product/games/light-cycles/specs/light-cycles-crashes.feature',
    },
    crashedStay,
    ridersKeepApart
  ),
  lightCyclesLaw(
    {
      id: 'light-cycles.the-last-rider-wins-the-round',
      contract:
        'A round ends at the first step with at most one rider riding, and only that rider gets the round win.',
      basis: 'product/games/light-cycles/specs/light-cycles-rounds.feature',
    },
    roundsAreWonByTheLastRider
  ),
];
