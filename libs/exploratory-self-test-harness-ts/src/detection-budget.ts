import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { DetectionBudget } from './detection-request';

export type Place = {
  readonly group: string;
  readonly targets: readonly string[];
};

export type SearchEffort = Pick<DetectionBudget, 'seed' | 'seconds'>;

const SCENARIOS_PER_SECOND: Readonly<Record<string, number>> = {
  'turn-games': 190,
  puzzles: 60,
  services: 60,
  realtime: 40,
  arcade: 24,
  games: 17,
  'live-games': 15,
};
const OF_ANOTHER_GROUP = 20;
const SLOW_TARGETS: Readonly<Record<string, number>> = {
  'games/chess/rules': 25,
};
const PATIENCE = 15;

function scenariosPerSecond({ group, targets }: Place): number {
  const usual = SCENARIOS_PER_SECOND[group] ?? OF_ANOTHER_GROUP;
  const secondsForOneEach = targets
    .map((target) => {
      const pace = SLOW_TARGETS[target] ?? usual;
      assert.positive(pace, `${target} is played at some pace`);
      return 1 / pace;
    })
    .reduce((sum, seconds) => sum + seconds, 0);
  assert.positive(secondsForOneEach, 'a search needs at least one target');
  return targets.length / secondsForOneEach;
}

export function budgetFor(
  place: Place,
  { seed, seconds }: SearchEffort
): DetectionBudget {
  return {
    seed,
    scenarios: Math.round(seconds * scenariosPerSecond(place)),
    seconds: seconds * PATIENCE,
  };
}
