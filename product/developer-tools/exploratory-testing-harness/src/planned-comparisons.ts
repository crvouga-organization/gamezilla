import { inTurn } from '@product/scenario-player-harness/in-turn';
import type { RunsAtFidelities } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import { missingAt } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import type { ScenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import { scenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ExplorationCorpusEntry } from '@platform/exploratory-testing-shared/exploration-corpus';
import type { PlannedComparison } from './fidelity-comparisons';
import { COMPARED_AT } from './fidelity-comparisons';

const FINDING_LIMIT = 8;
const PLAN_LIMIT = 24;
const PER_TURN = 6;

export type KeptScenario = {
  readonly key: string;
  readonly replay: ScenarioReplay;
};

export type ComparisonChoices = {
  readonly targets: readonly RunsAtFidelities[];
  readonly findings: readonly KeptScenario[];
  readonly cases: readonly KeptScenario[];
  readonly corpus: readonly ExplorationCorpusEntry[];
  readonly turn: number;
};

function alternating<T>(left: readonly T[], right: readonly T[]): readonly T[] {
  const longer = left.length > right.length ? left : right;
  return longer.flatMap((_, at) => [
    ...left.slice(at, at + 1),
    ...right.slice(at, at + 1),
  ]);
}

function planned(
  { key, replay }: KeptScenario,
  source: PlannedComparison['source']
): PlannedComparison {
  return { key, source, target: replay.scenario.target, replay };
}

export function plannedComparisons({
  targets,
  findings,
  cases,
  corpus,
  turn,
}: ComparisonChoices): readonly PlannedComparison[] {
  const known = new Map(targets.map((target) => [target.id, target]));
  const runsThere = ({ target }: Scenario): boolean =>
    known.get(target)?.fidelities.includes(COMPARED_AT) ?? false;
  const canBePlayed = (scenario: Scenario): boolean => {
    const target = known.get(scenario.target);
    return (
      target !== undefined &&
      missingAt(target, scenario, COMPARED_AT).length === 0
    );
  };
  const open = findings
    .filter(({ replay }) => runsThere(replay.scenario))
    .slice(0, FINDING_LIMIT)
    .map((kept) => planned(kept, 'finding'));
  const fixed = cases
    .filter(({ replay }) => canBePlayed(replay.scenario))
    .map((kept) => planned(kept, 'regression case'));
  const typical = corpus
    .filter(({ scenario }) => canBePlayed(scenario))
    .map(({ id, scenario }) =>
      planned(
        { key: `corpus ${id}`, replay: scenarioReplay(scenario, null) },
        'corpus'
      )
    );
  return [
    ...open,
    ...alternating(
      inTurn(fixed, turn * PER_TURN),
      inTurn(typical, turn * PER_TURN)
    ),
  ].slice(0, PLAN_LIMIT);
}
