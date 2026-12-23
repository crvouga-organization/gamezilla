// @io-wall-ok filesystem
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
    return {
      name: `examples-${home.replace('/', '-')}`,
      home,
      targets: EXAMPLES,
      preloads: scenarioGroup('journeys').preloads,
    };
  }
  return null;
}
