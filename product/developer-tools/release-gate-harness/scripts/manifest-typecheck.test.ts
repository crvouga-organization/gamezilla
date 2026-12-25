import { expect, test } from 'bun:test';
import { manifestTypecheckErrors } from './verify-pr-preflight';

test('the package typecheck command must run the compiler and preserve its exit status', () => {
  const path = 'libs/game-session-shared-ts/package.json';
  const command =
    'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';
  const check = (tc: string) =>
    manifestTypecheckErrors(
      path,
      JSON.stringify({
        scripts: { tc },
        devDependencies: { '@typescript/native': 'catalog:' },
      })
    );
  expect(check(command)).toEqual([]);
  for (const fake of [
    'echo ' + command,
    command + ' || true',
    command + ' --noCheck',
    '',
  ])
    expect(check(fake).length).toBeGreaterThan(0);
});
