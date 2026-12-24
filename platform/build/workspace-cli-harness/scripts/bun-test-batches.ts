// @io-wall-ok filesystem

import { slashPath } from '@platform/os-shared/slash-path';
import { parseJunit } from '@platform/test-runtime-shared/junit-cases';

export type TestPackage = {
  readonly directory: string;
  readonly command: string;
};

const SOLID =
  'bun test --tsconfig-override ../../../../libs/tsconfig.json --conditions=browser --conditions=development --preload @platform/bun-test-solid-client/preload tests';
const MAX_PACKAGES = 4;

function profile(item: TestPackage): 'plain' | 'solid' | null {
  if (!/^(libs|pkgs)\/[a-z0-9-]+-ts$/.test(item.directory)) return null;
  if (item.directory.endsWith('-harness-ts')) return null;
  if (
    ['product/feedback/feedback-server', 'platform/system/os-server'].includes(
      item.directory
    )
  )
    return null;
  if (item.command === 'bun test tests' || item.command === 'bun test tests/')
    return 'plain';
  return item.command === SOLID ? 'solid' : null;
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
