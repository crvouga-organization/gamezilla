// @io-wall-ok filesystem

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isSpecPath } from '@platform/conformance-shared/spec-paths';
import { readWorkspaces, workspaceTier } from '@platform/fs-server/workspaces';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import {
  type ScenarioGroup,
  scenarioGroup,
} from '@product/scenario-catalog-harness/scenario-groups';

export const EXAMPLES = 'application-examples';
export const ENTRY = 'tests/steps/index.ts';

export function exampleGroupOf(target: string): ScenarioGroup | null {
  if (!target.startsWith('examples/')) return null;
  for (const workspace of readWorkspaces(REPOSITORY)) {
    const owner = `examples/${workspace.name}/`;
    if (
      workspaceTier(workspace) === 'platform' ||
      !target.startsWith(owner) ||
      !isSpecPath(target.slice(owner.length)) ||
      !existsSync(join(workspace.directory, ENTRY))
    )
      continue;
    const home = workspace.path;
    return {
      name: `examples-${workspace.name.slice(1).replace('/', '-')}`,
      home,
      targets: EXAMPLES,
      preloads: scenarioGroup('journeys').preloads,
    };
  }
  return null;
}
