// @io-wall-ok filesystem
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import {
  type ScenarioGroup,
  scenarioGroup,
} from '@product/scenario-catalog-harness/scenario-groups';
import { slashPath } from '@platform/os-shared/slash-path';

export const EXAMPLES = 'application-examples';
export const ENTRY = 'tests/steps/index.ts';

export function exampleGroupOf(target: string): ScenarioGroup | null {
  if (!target.startsWith('examples/')) return null;
  const entries = new Bun.Glob(`{apps,product}/*/${ENTRY}`).scanSync({
    cwd: REPOSITORY,
  });
  for (const entry of entries) {
    const home = slashPath(entry).slice(0, -ENTRY.length - 1);
    if (!target.startsWith(`examples/@${home}/specs/`)) continue;
    return {
      name: `examples-${home.replace('/', '-')}`,
      home,
      targets: EXAMPLES,
      preloads: scenarioGroup('journeys').preloads,
    };
  }
  return null;
}
