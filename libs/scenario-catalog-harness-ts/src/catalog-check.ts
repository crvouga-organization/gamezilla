import { committedParticipation } from './catalog-decisions';
import { committedCatalog, currentCatalog } from './catalog-files';
import { targetProblems } from './catalog-problems';
import type { GroupCatalog } from './group-catalog';
import { participationProblems } from './participation';
import {
  filedRegressions,
  knownBugTest,
  unrecordedRegressions,
} from './regression-records';
import { repositoryFacts, scenarioPackages } from './repository-scan';
import { SCENARIO_GROUPS } from './scenario-groups';

export function unregisteredPackages(): readonly string[] {
  const homes = new Set(SCENARIO_GROUPS.map(({ home }) => home));
  return scenarioPackages()
    .filter((home) => !homes.has(home))
    .map((home) => `${home} has targets but is not a scenario group`);
}

export function staleCatalogs(
  current: readonly GroupCatalog[]
): readonly string[] {
  return SCENARIO_GROUPS.flatMap((group, at) =>
    JSON.stringify(committedCatalog(group)) === JSON.stringify(current[at])
      ? []
      : [
          `the recorded catalog of ${group.name} is out of date: bun run --silent scenario record`,
        ]
  );
}

export async function catalogGaps(): Promise<readonly string[]> {
  const facts = repositoryFacts();
  const targets = (
    await Promise.all(SCENARIO_GROUPS.map(({ load }) => load()))
  ).flat();
  const catalogs = await Promise.all(SCENARIO_GROUPS.map(currentCatalog));
  return [
    ...unregisteredPackages(),
    ...targetProblems({ targets, exists: facts.exists }),
    ...participationProblems(committedParticipation(), facts, catalogs),
    ...unrecordedRegressions(filedRegressions(), knownBugTest),
    ...staleCatalogs(catalogs),
  ];
}
