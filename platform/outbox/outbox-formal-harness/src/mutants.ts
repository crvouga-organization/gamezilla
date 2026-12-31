// @io-wall-ok filesystem

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runTool } from '@platform/formal-tools-server/tool-run';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { PACKAGE_DIR } from './paths';

const REPO_ROOT = findWorkspaceRoot(PACKAGE_DIR);
const WORKSPACES = readWorkspaces(REPO_ROOT);
const TARGET_PACKAGE = '@platform/outbox-shared';
const TEST_PACKAGE = workspaceByName(
  WORKSPACES,
  '@platform/outbox-harness'
).directory;

export type Mutant = {
  readonly id: string;
  readonly file: string;
  readonly search: string;
  readonly replace: string;
  readonly model: string;
  readonly killedBy: {
    readonly file: string;
    readonly pattern: string;
  };
};

export type MutantRun = { readonly killed: boolean; readonly output: string };

function applyMutant(mutant: Mutant): string {
  const packageDir = workspaceByName(WORKSPACES, TARGET_PACKAGE).directory;
  const root = join(packageDir, '.cache', 'mutants', mutant.id);
  mkdirSync(root, { recursive: true });
  cpSync(join(packageDir, 'src'), join(root, 'src'), { recursive: true });
  const target = join(root, 'src', mutant.file);
  const original = readFileSync(target, 'utf8');
  if (original.split(mutant.search).length !== 2) {
    throw new Error(
      `mutant ${mutant.id}: pattern must match exactly once in ${mutant.file}`
    );
  }
  writeFileSync(target, original.replace(mutant.search, mutant.replace));
  const config = join(root, 'tsconfig.json');
  writeFileSync(
    config,
    JSON.stringify({
      extends: join(REPO_ROOT, 'tsconfig.json'),
      compilerOptions: {
        paths: { [`${TARGET_PACKAGE}/*`]: [join(root, 'src', '*')] },
      },
    })
  );
  return config;
}

export function runKiller(
  config: string | null,
  killer: Mutant['killedBy']
): { readonly status: number | null; readonly output: string } {
  return runTool(
    'bun',
    [
      'test',
      ...(config === null ? [] : ['--tsconfig-override', config]),
      '-t',
      killer.pattern,
      join('tests', killer.file),
    ],
    { cwd: TEST_PACKAGE }
  );
}

const LOAD_FAILURE =
  /Cannot find module|Unhandled error between tests|error: Could not resolve/;

function failedOnAssertion(output: string): boolean {
  return /\(fail\) /.test(output) && !LOAD_FAILURE.test(output);
}

export function runMutant(mutant: Mutant): MutantRun {
  const result = runKiller(applyMutant(mutant), mutant.killedBy);
  return {
    killed: result.status !== 0 && failedOnAssertion(result.output),
    output: result.output,
  };
}
