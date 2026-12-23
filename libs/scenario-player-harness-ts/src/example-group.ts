// @io-wall-ok filesystem
import { join } from 'node:path';
import { packageSpecDomains } from '@libs/harness-ts/spec-sources';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';
import {
  type ScenarioGroup,
  scenarioGroup,
} from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';

export const EXAMPLES = 'application-examples';
export const ENTRY = 'tests/steps/index.ts';

export function exampleGroupOf(target: string): ScenarioGroup | null {
  if (!target.startsWith('examples/')) return null;
  const entries = new Bun.Glob(`{apps,libs}/*/${ENTRY}`).scanSync({
    cwd: REPOSITORY,
  });
  for (const entry of entries) {
    const home = slashPath(entry).slice(0, -ENTRY.length - 1);
    if (!target.startsWith(`examples/@${home}/specs/`)) continue;
    if (packageSpecDomains(join(REPOSITORY, home)).length === 0) return null;
    return {
      name: `examples-${home.replace('/', '-')}`,
      home,
      targets: EXAMPLES,
      preloads: scenarioGroup('journeys').preloads,
    };
  }
  return null;
}
