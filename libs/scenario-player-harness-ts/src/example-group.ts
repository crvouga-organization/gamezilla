// @io-wall-ok filesystem

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';
import {
  type ScenarioGroup,
  scenarioGroup,
} from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { readWorkspaces, workspaceTier } from '@pkgs/fs-server-ts/workspaces';

export const EXAMPLES = 'application-examples';
export const ENTRY = 'tests/steps/index.ts';

export function exampleGroupOf(target: string): ScenarioGroup | null {
  if (!target.startsWith('examples/')) return null;
  for (const workspace of readWorkspaces(REPOSITORY)) {
    if (
      workspaceTier(workspace) === 'platform' ||
      !target.startsWith(`examples/${workspace.name}/specs/`) ||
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
