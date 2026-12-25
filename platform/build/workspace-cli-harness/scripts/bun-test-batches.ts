// @io-wall-ok filesystem
import { posix } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import { parseJunit } from '@platform/test-runtime-shared/junit-cases';
import { repositoryWorkspace } from './workspace-model';

export type TestPackage = {
  readonly directory: string;
  readonly command: string;
};

const SOLID_PRELOAD = '@platform/bun-test-solid-client/preload';
const SOLID_FLAGS = '--conditions=browser --conditions=development';
const MAX_PACKAGES = 4;

export function batchWorkspace(directory: string) {
  const workspace = repositoryWorkspace().byDir.get(directory);
  if (
    workspace?.language !== 'typescript' ||
    workspace.tier === 'apps' ||
    workspace.layer === 'harness'
  )
    return undefined;
  return workspace;
}

function profile(item: TestPackage): 'plain' | 'solid' | null {
  if (!batchWorkspace(item.directory)) return null;
  if (
    ['product/feedback/feedback-server', 'platform/system/os-server'].includes(
      item.directory
    )
  )
    return null;
  if (item.command === 'bun test tests' || item.command === 'bun test tests/')
    return 'plain';
  const config = posix.relative(item.directory, 'tsconfig.json');
  const solid = `bun test --tsconfig-override ${config} ${SOLID_FLAGS} --preload ${SOLID_PRELOAD} tests`;
  return item.command === solid ? 'solid' : null;
}

export function testBatches<T extends TestPackage>(
  items: readonly T[],
  coverage = false
): T[][] {
  const groups: T[][] = [];
  const byProfile = new Map<string, T[]>();
  for (const item of items) {
    const key = profile(item);
    if (key === null || (coverage && key === 'solid')) {
      groups.push([item]);
      continue;
    }
    let group = byProfile.get(key);
    if (!group || group.length >= MAX_PACKAGES) {
      group = [];
      groups.push(group);
      byProfile.set(key, group);
    }
    group.push(item);
  }
  return groups;
}

export function batchArguments(
  batch: readonly TestPackage[],
  report: string
): string[] {
  const first = batch[0];
  if (
    !first ||
    !profile(first) ||
    batch.some((item) => profile(item) !== profile(first))
  )
    throw new Error('Incompatible Bun test packages');
  const args = [
    'test',
    '--isolate',
    '--reporter=junit',
    '--reporter-outfile=' + report,
  ];
  if (profile(first) === 'solid') {
    args.push(
      '--tsconfig-override',
      './tsconfig.json',
      '--conditions=browser',
      '--conditions=development',
      '--preload',
      './platform/testing/bun-test-solid-client/src/preload.ts'
    );
  }
  return [...args, ...batch.map((item) => './' + item.directory + '/tests/')];
}

const testFiles = new Bun.Glob(
  'tests/**/*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs,mts,cts}'
);

export function missingTestResults(
  batch: readonly TestPackage[],
  xml: string,
  root: string
): string[] {
  const passed = new Set<string>();
  for (const item of parseJunit(xml)) {
    if (item.status !== 'passed')
      throw new Error(
        'Unexpected ' + item.status + ' test ' + item.file + ' ' + item.name
      );
    passed.add(slashPath(item.file).replace(/^\.\//, ''));
  }
  const missing: string[] = [];
  for (const { directory } of batch) {
    let found = false;
    for (const file of testFiles.scanSync({ cwd: root + '/' + directory })) {
      found = true;
      const path = directory + '/' + slashPath(file);
      if (!passed.has(path)) missing.push(path);
    }
    if (!found) missing.push(directory);
  }
  return missing.sort();
}
