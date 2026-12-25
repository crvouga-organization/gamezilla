// @io-wall-ok filesystem

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import {
  jsonRecordField,
  jsonString,
} from '@platform/workspace-cli-harness/json-fields';
import {
  readWorkspaceModel,
  type WorkspacePackage,
} from '@platform/workspace-cli-harness/workspace-model';

export type Tier = NonNullable<WorkspacePackage['tier']>;

export type PackagePlan = {
  readonly name: string;
  readonly tier: Tier;
  readonly dir: string;
  readonly coverageRoot: string;
  readonly commands: readonly string[];
};

const BUN_TEST_SEGMENT = /(?:^|\s)bun test(?:\s|$)/;

const SOURCE_EXCLUDED = [
  /\.d\.[cm]?ts$/,
  /\.test\.[cm]?tsx?$/,
  /\.spec\.[cm]?tsx?$/,
  /\.bench\.[cm]?tsx?$/,
];

const WALK_SKIP = new Set([
  'node_modules',
  'dist',
  '.turbo',
  '.cache',
  '__snapshots__',
]);

export function splitScriptSegments(script: string): string[] {
  return script
    .split('&&')
    .map((segment) => segment.trim())
    .filter((segment) => segment !== '');
}

function directoryEntries(path: string): string[] {
  try {
    return readdirSync(path).sort();
  } catch {
    return [];
  }
}

export function listPackagePlans(repoRoot: string): PackagePlan[] {
  const plans: PackagePlan[] = [];
  for (const workspace of readWorkspaceModel(repoRoot).packages) {
    const script = jsonString(
      jsonRecordField(workspace.raw, 'scripts')?.['test']
    );
    if (script === undefined || !workspace.tier) continue;
    plans.push({
      name: workspace.name || workspace.dir,
      tier: workspace.tier,
      dir: join(repoRoot, workspace.dir),
      coverageRoot: join(
        repoRoot,
        '.cache',
        'coverage',
        workspace.dir.replaceAll('/', '__')
      ),
      commands: splitScriptSegments(script).filter((segment) =>
        BUN_TEST_SEGMENT.test(segment)
      ),
    });
  }
  return plans;
}

export function packageDirs(repoRoot: string): (name: string) => string {
  const workspaces = readWorkspaces(repoRoot);
  return (name) => workspaceByName(workspaces, name).directory;
}

const MAX_SOURCE_DIRECTORIES = 100_000;

function isListedSource(entry: string): boolean {
  return (
    /\.[cm]?tsx?$/.test(entry) &&
    !SOURCE_EXCLUDED.some((pattern) => pattern.test(entry))
  );
}

function collectDirectoryEntries(
  directory: string,
  pending: string[],
  files: string[]
): void {
  for (const entry of directoryEntries(directory)) {
    if (WALK_SKIP.has(entry)) continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) pending.push(path);
    else if (isListedSource(entry)) files.push(path);
  }
}

export function listSourceFiles(packageDir: string): string[] {
  const files: string[] = [];
  const pending = [join(packageDir, 'src')];
  for (let visited = 0; visited < MAX_SOURCE_DIRECTORIES; visited++) {
    const current = pending.pop();
    if (current === undefined) break;
    collectDirectoryEntries(current, pending, files);
  }
  if (pending.length > 0)
    throw new RangeError(
      `source tree exceeds ${MAX_SOURCE_DIRECTORIES} directories`
    );
  return files.sort();
}
