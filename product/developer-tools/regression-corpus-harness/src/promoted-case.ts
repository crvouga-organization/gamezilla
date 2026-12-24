import type { Replayed } from '@product/scenario-player-harness/replay-request';
import type { ScenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { regressionCase } from '@platform/regression-testing-harness/regression-case';

export type PromotableFinding = {
  readonly replay: ScenarioReplay;
  readonly invariant: string | null;
  readonly issue: number | null;
  readonly foundAt: string;
};

export type Promotion = {
  readonly id: string;
  readonly summary: string;
};

export function promotedCase(
  { replay, invariant, issue, foundAt }: PromotableFinding,
  { id, summary }: Promotion,
  { verdict, detail, outcome }: Replayed
): RegressionCase {
  if (
    outcome === null ||
    (verdict !== 'passes' && verdict !== 'fails-as-recorded')
  )
    throw new Error(
      `replaying the recording says "${verdict}" here (${detail}), so it would protect nothing. Record the failure again before promoting it`
    );
  const { failure, commands } = outcome;
  const steps =
    failure === null
      ? commands.applied
      : Math.min(failure.step, commands.applied);
  if (failure === null && steps === 0 && replay.scenario.steps.length > 0)
    throw new Error(
      'none of the recorded steps runs any more, so the case would protect nothing'
    );
  return regressionCase({
    id,
    summary,
    invariant,
    issue,
    failedAt: foundAt,
    minimumSteps: steps,
    replay,
  });
}
