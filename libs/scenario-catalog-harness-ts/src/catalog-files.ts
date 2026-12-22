// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
const PARTICIPATION_FILE = 'participation.json';

export function regressionsHome(group: ScenarioGroup): string {
  return join(REPOSITORY, group.home, 'regressions');
}

function regressionIds(group: ScenarioGroup): readonly string[] {
  const home = regressionsHome(group);
  if (!existsSync(home)) return [];
  return readdirSync(home)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length));
}

export async function currentCatalog(
  group: ScenarioGroup
): Promise<GroupCatalog> {
  return groupCatalog(group.name, await group.load(), regressionIds(group));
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
