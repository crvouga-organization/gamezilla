import type {
  OpponentDemand,
  PolicyInputs,
} from '@libs/synthetic-population-shared-ts/decision-policy';
import type { Persona } from '@libs/synthetic-population-shared-ts/persona';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import {
  isMatchUnderway,
  observeAvailableSpaces,
} from './application-navigation';
import type { OpponentStreak } from './rematch-policy';

export type PlayingPersona = Pick<
  Persona,
  | 'thinkingTime'
  | 'skillLevel'
  | 'rematchWeight'
  | 'hostingWeight'
  | 'favoriteGames'
>;

export const DEFAULT_PERSONA: PlayingPersona = {
  thinkingTime: { minMs: 2_000, maxMs: 8_000 },
  skillLevel: 'intermediate',
  rematchWeight: 0.35,
  hostingWeight: 0.3,
  favoriteGames: [],
};

export const STRENGTH = {
  beginner: 'easy',
  casual: 'easy',
  intermediate: 'medium',
  strong: 'hard',
} as const;

export type PlayMemory = {
  readonly previousThinkingMs?: number;
  readonly streak?: OpponentStreak;
};

export type TickContext = {
  paused: boolean;
  draining: boolean;
  elapsedMs: number;
  sessionMs: number;
  waitingOpponents?: readonly OpponentDemand[];
  reservedGames?: readonly string[];
};

export async function policyInputsFor(
  driver: Driver,
  hostingWeight: number,
  context: TickContext,
  waiting: readonly OpponentDemand[]
): Promise<PolicyInputs> {
  return {
    hasQueueEntry: await driver.get('multiplayer-waiting').isVisible(),
    hasActiveMatch: await isMatchUnderway(driver),
    availableSpaces: await observeAvailableSpaces(driver),
    paused: context.paused,
    draining: context.draining,
    sessionElapsedMs: context.elapsedMs,
    sessionLimitMs: context.sessionMs,
    hostingWeight,
    waitingOpponents: waiting,
  };
}
