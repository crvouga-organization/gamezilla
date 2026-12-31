import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { NOTHING_FAILS_UNSEEN } from '@platform/deterministic-scenario-shared/unseen-failures';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { ExplorationBounds } from './bounded-exploration';
import { exploreWithinBounds } from './bounded-exploration';
import type { DefectSearch } from './find-defect';
import { DEFECT_SEARCH, findDefect } from './find-defect';

export type KnownDefect = {
  readonly name: string;
  readonly breaks: string;
  readonly faulty: ScenarioTarget;
  readonly correct: ScenarioTarget;
};

const FURTHER_BATCHES = 6;

export function exploratorySuite(
  targets: readonly ScenarioTarget[],
  bounds: ExplorationBounds
): void {
  test.each(targets.map((target) => [target.id, target] as const))(
    'a bounded exploration of %s breaks no contract',
    async (_id, target) => {
      const { problems } = await exploreWithinBounds(target, {
        furtherBatches: FURTHER_BATCHES,
        ...bounds,
      });
      expect(problems).toEqual([]);
    }
  );
}

export function knownDefectSuite(
  defects: readonly KnownDefect[],
  search: DefectSearch = DEFECT_SEARCH
): void {
  test.each(defects.map((known) => [known.name, known.breaks, known] as const))(
    'exploration finds that %s breaks %s, and the correct system passes',
    async (_name, breaks, { faulty, correct }) => {
      const {
        finding: { classification, minimized },
      } = await findDefect(faulty, breaks, search);
      expect(classification.reproduction).toBe('confirmed');
      const repaired = await replayScenario(
        correct,
        { ...minimized.scenario, target: correct.id },
        null
      );
      expect(repaired.failure).toBeNull();
    }
  );
}

export type ListedScenario = Pick<Scenario, 'input' | 'steps'>;

export type BrokenRule = {
  readonly rule: string;
  readonly message: string;
  readonly scenario: Scenario;
};

export function scenariosOf(
  target: Pick<ScenarioTarget, 'id'>,
  listed: readonly ListedScenario[]
): readonly Scenario[] {
  return listed.map(({ input, steps }, at) => ({
    target: target.id,
    fidelity: 'in-process',
    seed: at + 1,
    network: null,
    decisions: null,
    input,
    steps,
  }));
}

export function inMixedOrder(
  scenarios: readonly Scenario[],
  seed: string
): readonly Scenario[] {
  const rng = createRng(seed);
  return scenarios
    .map((scenario) => ({ scenario, rank: rng.next() }))
    .toSorted((a, b) => a.rank - b.rank)
    .map(({ scenario }) => scenario);
}

function refuse({ id }: ScenarioTarget, scenario: Scenario): never {
  throw new Error(
    `${id} refused a listed command: ${JSON.stringify(scenario)}`
  );
}

export async function playListed(
  target: ScenarioTarget,
  scenario: Scenario
): Promise<BrokenRule | null> {
  if (!scenario.steps.every(target.accepts)) refuse(target, scenario);
  const { failure, commands } = await replayScenario(target, scenario, null);
  if (failure !== null) {
    const { invariant, kind, message } = failure;
    return { rule: invariant ?? kind, message, scenario };
  }
  if (commands.skipped > 0) refuse(target, scenario);
  return null;
}

export async function sweep(
  target: ScenarioTarget,
  scenarios: readonly Scenario[],
  isEnough: (broken: readonly BrokenRule[]) => boolean
): Promise<readonly BrokenRule[]> {
  const broken: BrokenRule[] = [];
  for (const scenario of scenarios) {
    const found = await playListed(target, scenario);
    if (found === null) continue;
    broken.push(found);
    if (isEnough(broken)) break;
  }
  return broken;
}

const MOST_BROKEN = 3;
const SCENARIOS_PER_TEST = 2_000;

function inParts(scenarios: readonly Scenario[]) {
  const parts = Map.groupBy(scenarios, (_scenario, at) =>
    Math.floor(at / SCENARIOS_PER_TEST)
  );
  return [...parts].map(
    ([part, among]) => [part * SCENARIOS_PER_TEST + 1, among] as const
  );
}

export function sweepSuite(
  target: ScenarioTarget,
  listed: readonly ListedScenario[]
): void {
  test.each(inParts(scenariosOf(target, listed)))(
    `${target.id} keeps every contract in the listed scenarios from number %i`,
    async (_from, part) => {
      const broken = await sweep(
        target,
        part,
        ({ length }) => length === MOST_BROKEN
      );
      expect(
        broken.map(
          ({ rule, message, scenario }) =>
            `${rule}: ${message}\nreplay: ${JSON.stringify(scenario)}`
        )
      ).toEqual([]);
    }
  );
}

export function sweptDefectSuite(
  defects: readonly KnownDefect[],
  listedFor: (target: ScenarioTarget) => readonly ListedScenario[]
): void {
  test.each(defects.map((known) => [known.name, known.breaks, known] as const))(
    'a sweep finds that %s breaks %s, and the correct system passes',
    async (name, breaks, { faulty, correct }) => {
      const broken = await sweep(
        faulty,
        inMixedOrder(scenariosOf(faulty, listedFor(correct)), name),
        (all) => all.at(-1)?.rule === breaks
      );
      const found = broken.at(-1);
      expect(found?.rule).toBe(breaks);
      const { scenario } = present(found, name);
      expect(await playListed(faulty, scenario)).toEqual(found ?? null);
      expect(
        await playListed(correct, { ...scenario, target: correct.id })
      ).toBeNull();
    }
  );
}

export function unprovenRules(
  targets: readonly Pick<ScenarioTarget, 'invariants'>[],
  defects: readonly Pick<KnownDefect, 'breaks'>[]
): readonly string[] {
  const proven = new Set(defects.map(({ breaks }) => breaks));
  proven.add(NOTHING_FAILS_UNSEEN.id);
  const rules = targets.flatMap(({ invariants }) =>
    invariants.map(({ id }) => id)
  );
  return [...new Set(rules)].filter((id) => !proven.has(id)).toSorted();
}

export function everyRuleCanFail(
  targets: readonly Pick<ScenarioTarget, 'invariants'>[],
  defects: readonly Pick<KnownDefect, 'breaks'>[]
): void {
  test('every rule has a planted defect that breaks it', () => {
    expect(unprovenRules(targets, defects)).toEqual([]);
  });
}
