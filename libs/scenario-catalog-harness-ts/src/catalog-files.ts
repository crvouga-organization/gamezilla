// @io-wall-ok filesystem
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import type { Retirement } from './coverage-ratchet';
import { readRetirements } from './coverage-ratchet';
import type { GroupCatalog } from './group-catalog';
import { groupCatalog, readGroupCatalog } from './group-catalog';
import type { Participation } from './participation';
import { readParticipation } from './participation';
import type { ScenarioGroup } from './scenario-groups';
import { SCENARIO_GROUPS } from './scenario-groups';

export const REPOSITORY = join(import.meta.dir, '../../..');
export const CATALOG_HOME = 'libs/scenario-catalog-harness-ts/catalog';
export const RETIREMENTS_FILE = 'retired.json';
export const PARTICIPATION_FILE = 'participation.json';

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

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(join(REPOSITORY, CATALOG_HOME, name), 'utf8'));
}

export function committedCatalog(group: ScenarioGroup): GroupCatalog | null {
  const name = `${group.name}.json`;
  return existsSync(join(REPOSITORY, CATALOG_HOME, name))
    ? readGroupCatalog(readJson(name))
    : null;
}

export function committedGroupOf(targetId: string): ScenarioGroup | null {
  return (
    SCENARIO_GROUPS.find(
      (group) => committedCatalog(group)?.targets[targetId] !== undefined
    ) ?? null
  );
}

export function committedRetirements(): readonly Retirement[] {
  return readRetirements(readJson(RETIREMENTS_FILE));
}

export function committedParticipation(): Participation {
  return readParticipation(readJson(PARTICIPATION_FILE));
}

export function writeCatalog(catalog: GroupCatalog): void {
  writeFileSync(
    join(REPOSITORY, CATALOG_HOME, `${catalog.group}.json`),
    `${JSON.stringify(catalog, null, 2)}\n`
  );
}
