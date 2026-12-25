// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './lint-package-inputs';
import { workspace } from './workspace-tools';

export function registeredRegressionTest(id: string): string | undefined {
  const entry = join(REPO_ROOT, workspace.knownBugsDir, `${id}.json`);
  if (!existsSync(entry)) return undefined;
  const bug: unknown = JSON.parse(readFileSync(entry, 'utf8'));
  return typeof bug === 'object' &&
    bug !== null &&
    'regressionTest' in bug &&
    typeof bug.regressionTest === 'string'
    ? bug.regressionTest
    : undefined;
}
