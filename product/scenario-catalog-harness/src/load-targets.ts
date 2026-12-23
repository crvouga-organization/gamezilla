// @io-wall-ok dynamic
import { join } from 'node:path';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { REPOSITORY } from './catalog-files';
import type { ScenarioGroup } from './scenario-groups';

function isTarget(value: unknown): value is ScenarioTarget {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'play' in value &&
    typeof value.play === 'function'
  );
}

export async function loadTargets({
  home,
  targets,
}: ScenarioGroup): Promise<readonly ScenarioTarget[]> {
  const path = `${home}/src/targets.ts`;
  const module: object = await import(join(REPOSITORY, path));
  const listed: unknown = Object.entries(module).find(
    ([name]) => name === targets
  )?.[1];
  if (!Array.isArray(listed) || !listed.every(isTarget))
    throw new Error(`${path} exports no scenario targets named ${targets}`);
  return listed;
}
