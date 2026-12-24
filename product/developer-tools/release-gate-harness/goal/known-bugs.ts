// @io-wall-ok filesystem
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isObjectValue,
  isString,
} from '@platform/workspace-cli-harness/checked-shape';
import { workspace } from '@platform/workspace-cli-harness/workspace-tools';
import type { KnownBug } from './goal-manifest';
export const KNOWN_BUGS_DIR = workspace.knownBugsDir;
const REGRESSION_CASES = new Bun.Glob(
  'libs/*-scenarios-harness-ts/regressions/*.json'
);

function textField(body: unknown, key: string): string {
  if (!isObjectValue(body)) return '';
  const value = body[key];
  return isString(value) ? value : '';
}

function knownBugOf(id: string, text: string): KnownBug {
  const body: unknown = JSON.parse(text);
  return {
    id,
    summary: textField(body, 'summary'),
    regressionTest: textField(body, 'regressionTest'),
  };
}

function regressionCases(root: string): readonly KnownBug[] {
  return [...REGRESSION_CASES.scanSync(root)].sort().map((path) => {
    const body: unknown = JSON.parse(readFileSync(join(root, path), 'utf8'));
    return {
      id: textField(body, 'id'),
      summary: textField(body, 'summary'),
      regressionTest: path,
    };
  });
}

export function readKnownBugs(root: string): readonly KnownBug[] {
  const dir = join(root, KNOWN_BUGS_DIR);
  const filed = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) =>
      knownBugOf(
        name.slice(0, -'.json'.length),
        readFileSync(join(dir, name), 'utf8')
      )
    );
  return [...filed, ...regressionCases(root)];
}
