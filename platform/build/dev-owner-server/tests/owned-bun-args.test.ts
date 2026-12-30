import { expect, expectTypeOf, test } from 'bun:test';
import { ownedBunArgs } from '../src/dev-owner-command.cjs';
import type { ownedBunArgs as Command } from '../src/dev-owner-command.d.cts';

test('the owner hook accepts immutable arguments and preserves the caller’s list', () => {
  expectTypeOf<typeof Command>().toEqualTypeOf<
    (
      command: string,
      args: readonly string[],
      hook: string
    ) => readonly string[]
  >();
  const args = Object.freeze(['run', 'build', '--', 'test']);
  expect(ownedBunArgs('/tools/bun', args, 'owner.cjs')).toEqual([
    'run',
    '--preload',
    'owner.cjs',
    'build',
    '--',
    'test',
  ]);
  expect(args).toEqual(['run', 'build', '--', 'test']);
});

test('hook insertion skips option values and stops at a script or argument separator', () => {
  for (const [args, expected] of [
    [
      ['--env-file', 'run', 'test', 'a.ts'],
      ['--env-file', 'run', 'test', '--preload', 'owner.cjs', 'a.ts'],
    ],
    [
      ['--cwd=run', 'run', 'build'],
      ['--cwd=run', 'run', '--preload', 'owner.cjs', 'build'],
    ],
    [
      ['app.ts', 'test'],
      ['--preload', 'owner.cjs', 'app.ts', 'test'],
    ],
    [
      ['--', 'run'],
      ['--preload', 'owner.cjs', '--', 'run'],
    ],
  ] as const) {
    expect(ownedBunArgs('bun', args, 'owner.cjs')).toEqual(expected);
  }
});

test('native Bun commands and other executables keep their original arguments', () => {
  for (const [command, args] of [
    ['bun', ['install', '--frozen-lockfile']],
    ['/tools/bun', ['x', 'cli', 'run']],
    ['node', ['app.js', 'test']],
  ] as const) {
    expect(ownedBunArgs(command, args, 'owner.cjs')).toEqual(args);
  }
});
