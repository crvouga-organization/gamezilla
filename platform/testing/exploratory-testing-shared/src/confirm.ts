import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import {
  executionDigest,
  firstDivergence,
} from '@pkgs/deterministic-scenario-shared-ts/outcome';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { Scenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';

export type Confirmation = {
  readonly attempts: number;
  readonly reproduced: number;
  readonly identical: boolean;
  readonly divergence: string | null;
};

export async function confirm(args: {
  readonly target: ScenarioTarget;
  readonly scenario: Scenario;
  readonly fingerprint: string | null;
  readonly attempts: number;
  readonly limits: ExecutionLimits | null;
}): Promise<Confirmation> {
  const outcomes: ScenarioOutcome[] = [];
  for (let attempt = 0; attempt < args.attempts; attempt++)
    outcomes.push(
      await replayScenario(args.target, args.scenario, args.limits)
    );
  const [first] = outcomes;
  const different = outcomes.find(
    (outcome) =>
      first !== undefined && executionDigest(outcome) !== executionDigest(first)
  );
  return {
    attempts: args.attempts,
    reproduced: outcomes.filter(
      ({ failure }) => (failure?.fingerprint ?? null) === args.fingerprint
    ).length,
    identical: different === undefined,
    divergence:
      first === undefined || different === undefined
        ? null
        : firstDivergence(first, different),
  };
}
