import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import {
  executionDigest,
  firstDivergence,
} from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';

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
  readonly original?: ScenarioOutcome;
  readonly limits: ExecutionLimits | null;
}): Promise<Confirmation> {
  let reference = args.original;
  let digest = reference && executionDigest(reference);
  let reproduced = 0;
  let divergence: string | null = null;
  for (let attempt = 0; attempt < args.attempts; attempt++) {
    const outcome = await replayScenario(
      args.target,
      args.scenario,
      args.limits
    );
    if ((outcome.failure?.fingerprint ?? null) === args.fingerprint)
      reproduced++;
    if (divergence !== null) continue;
    const actual = executionDigest(outcome);
    if (reference === undefined) {
      reference = outcome;
      digest = actual;
    } else if (actual !== digest) {
      divergence = firstDivergence(reference, outcome);
    }
  }
  return {
    attempts: args.attempts,
    reproduced,
    identical: divergence === null,
    divergence,
  };
}
