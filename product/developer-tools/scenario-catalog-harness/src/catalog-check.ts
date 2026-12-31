import type { ScenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import {
  catalogConflicts,
  faultsFor,
} from '@platform/regression-testing-harness/scenario-catalog';
import { committedParticipation } from './catalog-decisions';
import { committedCatalog, committedCatalogs } from './catalog-files';
import { participationProblems } from './participation';
import type { RuleProof } from './repository-scan';
import {
  RULE_PROOF,
  repositoryFacts,
  ruleProofOf,
  scenarioPackages,
} from './repository-scan';
import type { ScenarioGroup } from './scenario-groups';
import { SCENARIO_GROUPS } from './scenario-groups';

const NAMED_FILE =
  /(?:[\w.-]+\/)*[\w.-]+\.(?:feature|qnt|dmn|ya?ml|tsx?|sql|md|json)\b/g;

export function filesNamedIn(basis: string): readonly string[] {
  const named = basis.match(NAMED_FILE) ?? [];
  const first = named[0] ?? '';
  const folder = first.slice(0, first.lastIndexOf('/') + 1);
  return named.map((path) => (path.includes('/') ? path : `${folder}${path}`));
}

function basisProblems(
  id: string,
  basis: string,
  exists: (path: string) => boolean
): readonly string[] {
  const named = filesNamedIn(basis);
  return named.length === 0
    ? [`${id} names no file that states it, only "${basis}"`]
    : named
        .filter((path) => !exists(path))
        .map((path) => `${id} rests on ${path}, which does not exist`);
}

export function brokenReferences(
  catalogs: readonly Pick<ScenarioCatalog, 'targets' | 'invariants'>[],
  exists: (path: string) => boolean
): readonly string[] {
  const missing = catalogs.flatMap(({ targets, invariants }) => [
    ...Object.entries(targets).flatMap(([id, { sources }]) =>
      sources
        .filter((source) => !exists(source))
        .map((source) => `${id} exercises ${source}, which does not exist`)
    ),
    ...Object.entries(invariants).flatMap(([id, { basis }]) =>
      basisProblems(id, basis, exists)
    ),
  ]);
  return [...new Set(missing)];
}

function ruleGaps(
  id: string,
  target: ScenarioCatalog['targets'][string],
  invariants: ScenarioCatalog['invariants'],
  injects: boolean
) {
  const problems: string[] = [];
  for (const name of target.invariants)
    if (invariants[name] === undefined)
      problems.push(`${id} has no definition for ${name}`);
  const proven = target.invariants.filter(
    (name) => invariants[name]?.trust === 'proven'
  );
  if (proven.length === 0) problems.push(`${id} has no proven invariant`);
  else if (
    injects &&
    !proven.some((name) => invariants[name]?.timing === 'settled')
  )
    problems.push(`${id} needs a proven settled invariant after faults`);
  return problems;
}

export function targetGaps({
  targets,
  faults,
  invariants,
}: ScenarioCatalog): readonly string[] {
  return Object.entries(targets).flatMap(([id, target]) => {
    const problems: string[] = [];
    const specs = faultsFor(id, target.faults, faults);
    const injects = target.faults.length > 0 || target.networks.length > 0;
    if (target.mechanisms.includes('fault-injection') !== injects)
      problems.push(
        `${id} fault-injection must match its declared faults and networks`
      );
    for (const name of target.faults) {
      if (
        !target.actions.includes(name) ||
        specs.filter(({ action }) => action === name).length !== 1
      )
        problems.push(`${id} needs one fault definition for action ${name}`);
    }
    problems.push(...ruleGaps(id, target, invariants, injects));
    return problems;
  });
}

export function proofGaps(
  { home, targets }: Pick<ScenarioGroup, 'home' | 'targets'>,
  { source, command }: RuleProof
): readonly string[] {
  if (!source?.includes(`everyRuleCanFail(${targets},`))
    return [
      `${home} must show in ${RULE_PROOF} that planted defects break every rule: everyRuleCanFail(${targets}, defects)`,
    ];
  return command.includes(RULE_PROOF)
    ? []
    : [`${home} must run ${RULE_PROOF} in its test script`];
}

function missingCatalogs(): readonly string[] {
  const homes = new Set(SCENARIO_GROUPS.map(({ home }) => home));
  return [
    ...scenarioPackages()
      .filter((home) => !homes.has(home))
      .map((home) => `${home} has targets but is not a scenario group`),
    ...SCENARIO_GROUPS.filter((group) => committedCatalog(group) === null).map(
      ({ home }) =>
        `${home} has no recorded catalog: bun run --silent scenario record`
    ),
  ];
}

export function catalogGaps(): readonly string[] {
  const facts = repositoryFacts();
  const catalogs = committedCatalogs();
  return [
    ...missingCatalogs(),
    ...SCENARIO_GROUPS.flatMap((group) =>
      proofGaps(group, ruleProofOf(group.home))
    ),
    ...catalogConflicts(catalogs),
    ...catalogs.flatMap(targetGaps),
    ...brokenReferences(catalogs, facts.exists),
    ...participationProblems(committedParticipation(), facts, catalogs),
  ];
}
