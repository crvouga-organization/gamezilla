import type { ExplorationStrategy } from '@platform/exploratory-testing-shared/strategies';
import { EXPLORATION_STRATEGIES } from '@platform/exploratory-testing-shared/strategies';

export const PROFILES = ['quick', 'standard', 'deep'] as const;
export type ProfileName = (typeof PROFILES)[number];

export function profileNamed(name: string): ProfileName {
  const profile = PROFILES.find((known) => known === name);
  if (profile === undefined)
    throw new Error(`a profile is one of ${PROFILES.join(', ')}`);
  return profile;
}

export type ExplorationProfile = {
  readonly strategies: readonly ExplorationStrategy[];
  readonly batchMs: number;
  readonly maxRuns: number;
  readonly maxShrinks: number;
  readonly auditShare: number;
  readonly schedulesPerBase: number;
  readonly minimizeMs: number;
  readonly maxReplays: number;
  readonly confirmations: number;
  readonly stallMs: number;
};

export const EXPLORATION_PROFILES: Readonly<
  Record<ProfileName, ExplorationProfile>
> = {
  quick: {
    strategies: EXPLORATION_STRATEGIES,
    batchMs: 1_000,
    maxRuns: 500,
    maxShrinks: 100,
    auditShare: 0.1,
    schedulesPerBase: 20,
    minimizeMs: 15_000,
    maxReplays: 400,
    confirmations: 3,
    stallMs: 20_000,
  },
  standard: {
    strategies: EXPLORATION_STRATEGIES,
    batchMs: 5_000,
    maxRuns: 3_000,
    maxShrinks: 200,
    auditShare: 0.1,
    schedulesPerBase: 80,
    minimizeMs: 60_000,
    maxReplays: 1_500,
    confirmations: 3,
    stallMs: 45_000,
  },
  deep: {
    strategies: [
      'stateful',
      'faults',
      'races',
      'marathon',
      'mutation',
      'systematic',
    ],
    batchMs: 20_000,
    maxRuns: 6_000,
    maxShrinks: 400,
    auditShare: 0.2,
    schedulesPerBase: 500,
    minimizeMs: 180_000,
    maxReplays: 5_000,
    confirmations: 5,
    stallMs: 90_000,
  },
};
