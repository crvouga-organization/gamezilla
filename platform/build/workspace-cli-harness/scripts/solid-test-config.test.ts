import { expect, test } from 'bun:test';
import { posix } from 'node:path';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { testScriptViolations } from './test-scripts';

const dir = 'product/play/profile-client';
const config = posix.relative(dir, 'tsconfig.json');
const preload = '--preload @platform/bun-test-solid-client/preload';

test('Solid spec preparation and runtime commands select the canonical config too', () => {
  // regression: solid-spec-launchers-implicit-tsconfig
  for (const command of ['bun run', 'bun --conditions=browser']) {
    const script = `${command} --preload=@platform/bun-test-solid-client/register ../../product/developer-tools/test-world-harness/scripts/prepare-spec.ts`;
    expect(
      testScriptViolations({
        dir,
        scripts: { 'prepare:spec': script },
        files: [],
      }).join('\n')
    ).toContain('--tsconfig-override');
    expect(
      testScriptViolations({
        dir,
        scripts: {
          'prepare:spec': script.replace(
            'bun ',
            `bun --tsconfig-override=${config} `
          ),
        },
        files: [],
      })
    ).toEqual([]);
  }
});

test('Solid test commands select the root compiler config without hiding unfiltered tests', () => {
  // regression: solid-tests-implicit-tsconfig
  const files = ['tests/profile-avatar-figure.test.tsx'];
  expect(
    testScriptViolations({
      dir,
      scripts: { test: `bun test --conditions=browser ${preload}` },
      files,
    }).join('\n')
  ).toContain(`--tsconfig-override ${config}`);
  expect(
    testScriptViolations({
      dir,
      scripts: {
        test: `bun test --tsconfig-override ${config} --conditions=browser ${preload}`,
      },
      files,
    })
  ).toEqual([]);
});

test('the config flag preserves every selected test for filtered and unfiltered Solid suites', () => {
  assertProperty(
    'Solid compiler config keeps coverage',
    fc.property(
      fc.array(fc.stringMatching(/^[a-z]{1,8}$/), {
        minLength: 1,
        maxLength: 8,
      }),
      fc.boolean(),
      (names, filtered) => {
        const files = [...new Set(names)].map(
          (name) => `tests/${name}.test.tsx`
        );
        expect(
          testScriptViolations({
            dir,
            scripts: {
              test: `bun test --tsconfig-override ${config} ${preload}${filtered ? ' tests' : ''}`,
            },
            files,
          })
        ).toEqual([]);
      }
    )
  );
});

test('the compiler override is relative to the actual workspace directory', () => {
  const scan = (override: string) =>
    testScriptViolations({
      dir: 'product/games/race/track-client',
      scripts: {
        test: 'bun test --tsconfig-override ' + override + ' ' + preload,
      },
      files: ['tests/view.test.tsx'],
    });
  expect(scan('../../../../tsconfig.json')).toEqual([]);
  expect(scan(config).join()).toContain('../../../../tsconfig.json');
});
