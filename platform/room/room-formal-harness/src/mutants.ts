// @io-wall-ok filesystem

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { capture } from '@platform/os-server/command';
import { failedTestRun } from '@platform/property-shared/mutation-runner';
import { PACKAGE_ROOT } from './formal-tools';

const REPO_ROOT = findWorkspaceRoot(PACKAGE_ROOT);
const HARNESS_ARGS = [
  '--tsconfig-override',
  '',
  '--conditions=browser',
  '--conditions=development',
  '--preload',
  '@platform/bun-test-solid-client/preload',
];

const WORKSPACES = readWorkspaces(REPO_ROOT);

export type Mutant = {
  readonly id: string;
  readonly package: string;
  readonly file: string;
  readonly search: string;
  readonly replace: string;
  readonly killedBy: {
    readonly package:
      | '@platform/room-harness'
      | '@platform/room-formal-harness';
    readonly file: string;
  };
};

export type MutantRun = { readonly killed: boolean; readonly output: string };

function testArguments(
  config: string,
  testPackage: Mutant['killedBy']['package'],
  file: string
): readonly string[] {
  if (testPackage === '@platform/room-formal-harness')
    return ['test', '--tsconfig-override', config, join('tests', file)];
  const args = [...HARNESS_ARGS];
  args[1] = config;
  return ['test', ...args, join('tests', file)];
}

export function runMutant(mutant: Mutant): MutantRun {
  const sourcePackage = workspaceByName(WORKSPACES, mutant.package).directory;
  const root = join(sourcePackage, '.cache', 'mutants', mutant.id);
  mkdirSync(root, { recursive: true });
  cpSync(join(sourcePackage, 'src'), join(root, 'src'), { recursive: true });
  const target = join(root, 'src', mutant.file);
  const original = readFileSync(target, 'utf8');
  if (
    !mutant.search ||
    mutant.search === mutant.replace ||
    original.split(mutant.search).length !== 2
  )
    throw new Error(
      `mutant ${mutant.id}: pattern must match exactly once in ${mutant.file}`
    );
  writeFileSync(
    target,
    original.replace(mutant.search, () => mutant.replace)
  );
  const config = join(root, 'tsconfig.json');
  writeFileSync(
    config,
    JSON.stringify({
      extends: join(REPO_ROOT, 'tsconfig.json'),
      compilerOptions: {
        paths: { [`${mutant.package}/*`]: [join(root, 'src', '*')] },
      },
    })
  );
  const result = capture(
    'bun',
    [...testArguments(config, mutant.killedBy.package, mutant.killedBy.file)],
    {
      cwd: workspaceByName(WORKSPACES, mutant.killedBy.package).directory,
      timeoutMs: 120_000,
    }
  );
  const output = `${result.stdout}${result.stderr}`;
  return {
    killed: failedTestRun(result.status, output),
    output,
  };
}
