import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { discoverPbtTests, discoverSeededTests } from './discover';
import { owningPackagePath, testFileCommand } from './test-file-command';

test('selected Solid tests retain compiler config in both supported flag forms', () => {
  for (const flag of [
    '--tsconfig-override ../../tsconfig.json',
    '--tsconfig-override=../../tsconfig.json',
  ]) {
    expect(
      testFileCommand(
        'product/profile/profile-client/tests/profile-avatar-figure.test.tsx',
        `bun test ${flag} --preload @platform/bun-test-solid-client/preload tests`
      ).argv
    ).toEqual([
      'test',
      ...flag.split(' '),
      '--preload',
      '@platform/bun-test-solid-client/preload',
      './tests/profile-avatar-figure.test.tsx',
    ]);
  }
});

// regression: randomized-tests-missing-package-runtime
test('profile replay keeps browser resolution and DOM preload in its package', () => {
  expect(
    testFileCommand(
      'product/profile/profile-client/tests/use-synced-profiles.test.tsx',
      'bun test --conditions=browser --conditions=development --preload @platform/bun-test-solid-client/preload tests'
    )
  ).toEqual({
    packagePath: 'product/profile/profile-client',
    argv: [
      'test',
      '--conditions=browser',
      '--conditions=development',
      '--preload',
      '@platform/bun-test-solid-client/preload',
      './tests/use-synced-profiles.test.tsx',
    ],
  });
});

test('all package preloads retain their order and relative resolution', () => {
  expect(
    testFileCommand(
      'product/games/chess/chess-board-client/tests/chess-board-input.test.tsx',
      'bun test --preload=dom --preload ./src/board-style-preload.ts --parallel=1 --timeout 120000 tests'
    ).argv
  ).toEqual([
    'test',
    '--preload=dom',
    '--preload',
    './src/board-style-preload.ts',
    '--parallel=1',
    '--timeout',
    '120000',
    './tests/chess-board-input.test.tsx',
  ]);
});

// regression: randomized-tests-windows-path-separators
test('a Windows-separated selection resolves to its owning package', () => {
  const file =
    'product/profile/profile-client/tests/use-synced-profiles.test.tsx'.replaceAll(
      '/',
      '\\'
    );
  expect(owningPackagePath(file)).toBe('product/profile/profile-client');
  expect(testFileCommand(file, 'bun test --timeout 5000 tests')).toEqual({
    packagePath: 'product/profile/profile-client',
    argv: ['test', '--timeout', '5000', './tests/use-synced-profiles.test.tsx'],
  });
});

// regression: nightly-fuzz-repeats-seed-independent-tests
test('each randomized suite selects tests that consume its seed', async () => {
  const root = join(import.meta.dir, '../../..');
  const seeded = await discoverSeededTests(root);
  expect(seeded).toContain(
    'platform/room/room-harness/tests/purity-and-seed.test.ts'
  );
  expect(seeded).toContain(
    'platform/room/room-harness/tests/hash-canonicality.test.ts'
  );
  expect(seeded).not.toContain(
    'product/infrastructure/infra-server/tests/promotion.test.ts'
  );
  expect(seeded).not.toContain(
    'product/developer-tools/storybook-harness/tests/storybook-index.test.ts'
  );
  expect(await discoverPbtTests(root)).toContain(
    'product/infrastructure/infra-server/tests/plan-policy.property.test.ts'
  );
});

test('randomized PBT runs enforce at least the sample interrupt timeout without lowering larger package timeouts', () => {
  expect(
    testFileCommand(
      'product/billing/billing-server/tests/unverifiable-subscription.test.ts',
      'bun test tests',
      { minTimeoutMs: 120_000 }
    ).argv
  ).toEqual([
    'test',
    '--timeout',
    '120000',
    './tests/unverifiable-subscription.test.ts',
  ]);
  expect(
    testFileCommand(
      'product/billing/billing-server/tests/unverifiable-subscription.test.ts',
      'bun test --timeout 5000 tests',
      { minTimeoutMs: 120_000 }
    ).argv
  ).toEqual([
    'test',
    '--timeout',
    '120000',
    './tests/unverifiable-subscription.test.ts',
  ]);
  expect(
    testFileCommand(
      'product/billing/billing-server/tests/unverifiable-subscription.test.ts',
      'bun test --timeout=5000 tests',
      { minTimeoutMs: 120_000 }
    ).argv
  ).toEqual([
    'test',
    '--timeout=120000',
    './tests/unverifiable-subscription.test.ts',
  ]);
  expect(
    testFileCommand(
      'product/games/light-cycles/light-cycles-harness/tests/light-cycles-network.property.test.ts',
      'bun test --timeout 240000 tests',
      { minTimeoutMs: 120_000 }
    ).argv
  ).toEqual([
    'test',
    '--timeout',
    '240000',
    './tests/light-cycles-network.property.test.ts',
  ]);
});
