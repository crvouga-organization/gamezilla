// @io-wall-ok filesystem
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import type { GroupCatalog } from './group-catalog';
import { groupCatalog, readGroupCatalog } from './group-catalog';
import type { ScenarioGroup } from './scenario-groups';
import { SCENARIO_GROUPS } from './scenario-groups';

export const REPOSITORY = join(import.meta.dir, '../../..');
export const CATALOG_HOME = 'libs/scenario-catalog-harness-ts/catalog';

export function regressionsHome(group: ScenarioGroup): string {
  return join(REPOSITORY, group.home, 'regressions');
}

export async function currentCatalog(
  group: ScenarioGroup
): Promise<GroupCatalog> {
  return groupCatalog(
    group.name,
    await group.load(),
    readRegressionCorpus(regressionsHome(group))
  );
}

export function committedCatalog({ name }: ScenarioGroup): GroupCatalog | null {
  const path = join(REPOSITORY, CATALOG_HOME, `${name}.json`);
  return existsSync(path)
    ? readGroupCatalog(JSON.parse(readFileSync(path, 'utf8')))
    : null;
}

export function committedGroupOf(targetId: string): ScenarioGroup | null {
  return (
    SCENARIO_GROUPS.find(
      (group) => committedCatalog(group)?.targets[targetId] !== undefined
    ) ?? null
  );
}

export function writeCatalog(catalog: GroupCatalog): void {
  writeFileSync(
    join(REPOSITORY, CATALOG_HOME, `${catalog.group}.json`),
    `${JSON.stringify(catalog, null, 2)}\n`
  );
}
