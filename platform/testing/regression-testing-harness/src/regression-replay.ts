import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import {
  IncompatibleReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import { scenarioId } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import type { RegressionCase } from './regression-case';

export type RegressionVerdict = {
  readonly id: string;
  readonly status:
    | 'holds'
    | 'returned'
    | 'broken-differently'
    | 'drifted'
    | 'incompatible';
  readonly detail: string;
};

export function judgeRegression(
  { id, summary, replay, minimumSteps, invariant }: RegressionCase,
  {
    failure,
    commands,
    unsupported,
  }: Pick<ScenarioOutcome, 'failure' | 'commands' | 'unsupported'>
): RegressionVerdict {
  if (failure?.kind === 'generator')
    return { id, status: 'incompatible', detail: failure.message };
  if (failure !== null)
    return {
      id,
      status:
        failure.fingerprint === replay.fingerprint
          ? 'returned'
          : 'broken-differently',
      detail: `${failure.invariant ?? failure.kind}: ${failure.message}`,
    };
  const reason = invariant === null ? undefined : unsupported?.[invariant];
  if (reason !== undefined)
    return {
      id,
      status: 'incompatible',
      detail: `${String(invariant)}: ${reason}`,
    };
  return commands.applied >= minimumSteps
    ? { id, status: 'holds', detail: summary }
    : {
        id,
        status: 'drifted',
        detail: `only ${String(commands.applied)} of the ${String(minimumSteps)} steps that must run still do, so it no longer exercises what it did`,
      };
}

export async function replayRegressionCase(
  regression: RegressionCase,
  targets: readonly ScenarioTarget[],
  limits: ExecutionLimits | null
): Promise<RegressionVerdict> {
  const { id, replay } = regression;
  const target = targets.find((known) => known.id === replay.scenario.target);
  if (target === undefined)
    return {
      id,
      status: 'incompatible',
      detail: `no target is named ${replay.scenario.target}`,
    };
  try {
    return judgeRegression(
      regression,
      await replayScenario(target, replay.scenario, limits)
    );
  } catch (error) {
    if (!(error instanceof IncompatibleReplay)) throw error;
    return { id, status: 'incompatible', detail: error.message };
  }
}

export function activeRegressions(
  corpus: readonly RegressionCase[]
): readonly RegressionCase[] {
  return corpus.filter(({ supersededBy }) => supersededBy === null);
}

function repeated<T>(
  corpus: readonly RegressionCase[],
  keyOf: (regression: RegressionCase) => T,
  what: string
): readonly string[] {
  return [...Map.groupBy(corpus, keyOf).values()].flatMap((group) =>
    group.length < 2
      ? []
      : [`${group.map(({ id }) => id).join(', ')} share one ${what}`]
  );
}

export function regressionCorpusProblems(
  corpus: readonly RegressionCase[],
  targets: readonly ScenarioTarget[]
): readonly string[] {
  const active = activeRegressions(corpus);
  const ids = new Set(corpus.map(({ id }) => id));
  const invariants = new Set(
    targets.flatMap((target) => target.invariants.map(({ id }) => id))
  );
  const runs = new Map(targets.map(({ id, fidelities }) => [id, fidelities]));
  return [
    ...repeated(corpus, ({ id }) => id, 'id'),
    ...repeated(active, ({ replay }) => replay.fingerprint, 'fingerprint'),
    ...repeated(
      active,
      ({ replay }) => scenarioId(replay.scenario),
      'scenario'
    ),
    ...corpus.flatMap(({ id, supersededBy }) =>
      supersededBy === null || ids.has(supersededBy)
        ? []
        : [`${id} is superseded by ${supersededBy}, which does not exist`]
    ),
    ...active.flatMap(({ id, invariant }) =>
      invariant === null || invariants.has(invariant)
        ? []
        : [`${id} protects ${invariant}, which no target declares`]
    ),
    ...active.flatMap(({ id, replay: { scenario } }) =>
      runs.get(scenario.target)?.includes(scenario.fidelity) === false
        ? [
            `${id} was recorded ${scenario.fidelity}, where ${scenario.target} does not run any more`,
          ]
        : []
    ),
  ];
}
