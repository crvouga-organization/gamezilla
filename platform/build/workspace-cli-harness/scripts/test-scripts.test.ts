import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { PR_TASKS } from './ci-stage';
import { PR_TASK_SECONDS, tooSlowForPullRequests } from './pr-selection';
import { MAX_CONTRACT_PARTS } from './test-parts';
import { splitCommands, testScriptViolations } from './test-scripts';

const spec =
  'bun run ../../product/developer-tools/test-world-harness/scripts/test-spec.ts';

function gateScriptsFor(
  dirs: readonly string[],
  withTest: boolean
): Record<string, string> {
  const scripts: Record<string, string> = {};
  if (dirs.length > 0) {
    scripts['test'] =
      `bun test --path-ignore-patterns='tests/harness/**' ${dirs.join(' ')}`;
  }
  if (withTest) scripts['test:spec'] = spec;
  return scripts;
}

function listedViolationLines(
  scripts: Record<string, string>,
  files: string[]
): Set<string> {
  return new Set(
    testScriptViolations({ scripts, files })
      .join('\n')
      .split('\n')
      .map((line) => line.trim())
  );
}

function isReached(
  file: string,
  dirs: readonly string[],
  withTest: boolean
): boolean {
  return file.startsWith('tests/harness/')
    ? withTest
    : dirs.some((dir) => file.startsWith(`${dir}/`));
}

describe('testScriptViolations', () => {
  test('a plain `bun test` over tests/ is clean', () => {
    expect(
      testScriptViolations({
        scripts: { test: 'bun test' },
        files: ['src/a.ts', 'tests/a.test.ts'],
      })
    ).toEqual([]);
  });

  test('bans --pass-with-no-tests, --rerun-each and --retry', () => {
    const errors = testScriptViolations({
      scripts: {
        test: 'bun test --pass-with-no-tests',
        'test:contract': 'bun test --rerun-each 3 tests/a.contract.test.ts',
        'test:spec': `${spec} --retry 2`,
      },
      files: [
        'tests/a.test.ts',
        'tests/a.contract.test.ts',
        'tests/harness/x.test.ts',
      ],
    }).join('\n');
    expect(errors).toContain('"test" uses --pass-with-no-tests');
    expect(errors).toContain('"test:contract" uses --rerun-each');
    expect(errors).toContain('"test:spec" uses --retry');
  });

  // regression: harness-preload-timeout-first-file-only
});

describe('testScriptViolations: bans and gate scripts', () => {
  test('a product-harness test script passes its timeout on the command line', () => {
    const harness =
      'bun test --preload @product/test-world-harness/preload tests';
    expect(
      testScriptViolations({
        scripts: { test: harness },
        files: ['tests/a.test.ts'],
      }).join('\n')
    ).toContain(
      '"test" preloads @product/test-world-harness/preload without --timeout'
    );
    expect(
      testScriptViolations({
        scripts: { test: `${harness} --timeout 240000` },
        files: ['tests/a.test.ts'],
      })
    ).toEqual([]);
  });

  test('a gate script that matches no file is reported', () => {
    expect(
      testScriptViolations({
        scripts: { test: 'bun test tests' },
        files: ['src/a.ts'],
      }).join('\n')
    ).toContain('"test" runs no test files');
  });
});

describe('testScriptViolations: native runners and custom runners', () => {
  test('a native test runner owns every Swift file in tests/', () => {
    const swift =
      'bun run ../../platform/build/workspace-cli-harness/scripts/swift-task.ts test';
    expect(
      testScriptViolations({
        scripts: { test: swift },
        files: ['Package.swift', 'src/a.swift', 'tests/a-tests.swift'],
      })
    ).toEqual([]);
    expect(
      testScriptViolations({
        scripts: { test: swift },
        files: ['Package.swift', 'src/a.swift'],
      })
    ).toEqual([
      '"test" runs no test files — delete the script, or fix its path filter',
    ]);
    expect(
      testScriptViolations({
        scripts: {},
        files: ['src/a.swift', 'tests/a-tests.swift'],
      })
    ).toEqual([expect.stringContaining('test files no gate script runs')]);
  });

  test('a custom runner is reported, not trusted', () => {
    expect(
      testScriptViolations({
        scripts: { test: 'bun run scripts/my-runner.ts' },
        files: ['tests/a.test.ts'],
      }).join('\n')
    ).toContain('cannot be verified');
  });
});

describe('testScriptViolations: spec split and harness runners', () => {
  test('spec split: test ignores tests/harness, the harness runner picks it up', () => {
    expect(
      testScriptViolations({
        scripts: {
          test: "bun test --path-ignore-patterns='tests/harness/**'",
          'test:spec': spec,
        },
        files: ['tests/a.test.ts', 'tests/harness/b.test.tsx'],
      })
    ).toEqual([]);
  });

  test('the harness runner with no spec file still runs the package specs', () => {
    const scripts = { 'test:spec': spec };
    expect(
      testScriptViolations({ scripts, files: [], specDomains: ['friends'] })
    ).toEqual([]);
    expect(testScriptViolations({ scripts, files: [] }).join('\n')).toContain(
      '"test:spec" runs no test files'
    );
  });

  test('a file every gate script ignores is an orphan', () => {
    expect(
      testScriptViolations({
        scripts: { test: "bun test --path-ignore-patterns='**/*.test.tsx'" },
        files: ['tests/a.test.ts', 'tests/b.test.tsx'],
      }).join('\n')
    ).toContain('tests/b.test.tsx');
  });
});

describe('testScriptViolations: env prefixes and render contracts', () => {
  test('an env prefix still reaches the contract part file', () => {
    expect(
      testScriptViolations({
        scripts: {
          'test:contract:0':
            'CONTRACT_PART=0/2 bun test tests/quint/model-checks.test.ts',
        },
        files: ['tests/quint/model-checks.test.ts'],
      })
    ).toEqual([]);
  });

  test('only the contract parts the gate schedules reach a file', () => {
    const unreached = Array.from(
      { length: MAX_CONTRACT_PARTS + 1 },
      (_, part) =>
        testScriptViolations({
          scripts: {
            [`test:contract:${String(part)}`]: 'bun test tests/a.test.ts',
          },
          files: ['tests/a.test.ts'],
        })
    ).flatMap((problems, part) => (problems.length > 0 ? [part] : []));
    expect(unreached).toEqual([MAX_CONTRACT_PARTS]);
  });

  test('an unscheduled contract script cannot claim coverage', () => {
    expect(
      testScriptViolations({
        scripts: {
          test: "bun test --path-ignore-patterns='**/*.contract.test.ts' tests",
          'test:contract': 'bun test tests/model.contract.test.ts',
          'test:contract:render': 'bun test tests/render.contract.test.ts',
        },
        files: [
          'tests/a.test.ts',
          'tests/model.contract.test.ts',
          'tests/render.contract.test.ts',
        ],
      })
    ).toContainEqual(expect.stringContaining('tests/render.contract.test.ts'));
  });
});

describe('testScriptViolations: disabled files and orphans', () => {
  test('only the workspace harness has a dedicated holdout task', () => {
    const input = {
      scripts: { 'verify:holdouts': 'bun test holdouts/*.test.ts' },
      files: ['holdouts/governance.test.ts'],
    };
    expect(
      testScriptViolations({
        ...input,
        dir: 'platform/build/workspace-cli-harness',
      })
    ).toEqual([]);
    expect(testScriptViolations(input)).toContainEqual(
      expect.stringContaining('holdouts/governance.test.ts')
    );
  });

  test('a POSIX-only file runs in the integration scope', () => {
    expect(
      testScriptViolations({
        scripts: {
          test: "bun test --path-ignore-patterns='**/*.posix.test.ts' tests",
          'test:posix': 'bun test tests/groups.posix.test.ts',
        },
        files: ['tests/a.test.ts', 'tests/groups.posix.test.ts'],
      })
    ).toEqual([]);
  });

  const segment = fc.stringMatching(/^f[a-z0-9-]{0,6}$/);
  const testFile = fc
    .tuple(
      fc.constantFrom('tests', 'src', 'tests/harness', 'scripts'),
      segment,
      fc.constantFrom('.test.ts', '.test.tsx', '.contract.test.ts')
    )
    .map(([dir, name, ext]) => `${dir}/${name}${ext}`);

  test('property: a file is an orphan iff no gate script reaches it', () => {
    assertProperty(
      'orphan iff unreached',
      fc.property(
        fc.uniqueArray(testFile, { minLength: 1, maxLength: 12 }),
        fc.subarray(['tests', 'src', 'scripts']),
        fc.boolean(),
        (files, dirs, withTest) => {
          const listed = listedViolationLines(
            gateScriptsFor(dirs, withTest),
            files
          );
          for (const file of files) {
            expect(listed.has(file)).toBe(!isReached(file, dirs, withTest));
          }
        }
      )
    );
  });
});

test('a file filter cannot hide a focused invocation', () => {
  for (const flag of ['--only', '--test-name-pattern=one', '-t one']) {
    expect(
      testScriptViolations({
        scripts: { test: 'bun test tests ' + flag },
        files: ['tests/a.test.ts'],
      }).join()
    ).toContain('filters individual tests');
  }
});

test('each scheduled shard runs a different part of exactly the same suite', () => {
  const scripts = {
    test: 'bun test --shard=1/3 tests',
    'test:unit:1': 'bun test --shard=2/3 tests',
    'test:unit:2': 'bun test --shard=3/3 tests',
  };
  const files = ['tests/a.test.ts', 'tests/b.test.ts'];
  expect(testScriptViolations({ scripts, files })).toEqual([]);
  for (const broken of [
    { test: scripts.test },
    { ...scripts, 'test:unit:1': scripts.test },
    { ...scripts, 'test:unit:2': scripts['test:unit:2'] + '/a.test.ts' },
  ]) {
    expect(testScriptViolations({ scripts: broken, files }).join()).toContain(
      'Unit shards'
    );
  }
});

test('unit shards run every exploratory and regression suite', () => {
  const suites = [
    'tests/exploratory.test.ts',
    'tests/exploratory-1.test.ts',
    'tests/sync-exploratory.test.ts',
    'tests/regression.test.ts',
  ];
  const night = (file: string) =>
    testScriptViolations({
      scripts: { 'test:contract:0': `bun test ${file}` },
      files: [file],
    }).join();
  for (const file of suites)
    expect(night(file)).toContain(`${file} explores or guards the product`);
  expect(night('tests/room-defects.test.ts')).toBe('');
  expect(night('tests/save-latency-regression.test.ts')).toBe('');
  const inPullRequests = PR_TASKS.filter((task) => task.startsWith('test'));
  expect(inPullRequests).toEqual([
    'test',
    'test:unit:1',
    'test:unit:2',
    'test:unit:3',
    'test:unit:4',
    'test:unit:5',
    'test:unit:6',
    'test:unit:7',
    'test:unit:8',
    'test:unit:9',
  ]);
  const shards = inPullRequests.map(
    (name, i) =>
      [
        name,
        `bun test --shard=${i + 1}/${inPullRequests.length} ${suites.join(' ')}`,
      ] as const
  );
  expect(
    testScriptViolations({ scripts: Object.fromEntries(shards), files: suites })
  ).toEqual([]);
});

test('pull-request suite matching enforces token boundaries in linear time', () => {
  const night = (file: string) =>
    testScriptViolations({
      scripts: { 'test:contract:0': `bun test ${file}` },
      files: [file],
    }).join();

  const matching = [
    'tests/exploratory.test.ts',
    'tests/exploratory-1.test.ts',
    'tests/sync-exploratory.test.ts',
    'tests/sync-exploratory-1.test.ts',
    'tests/--exploratory.test.ts',
    'tests/exploratory--.test.ts',
    'tests/a-exploratory-b-exploratory-c.test.ts',
    'tests/regression.test.ts',
    `tests/exploratory-${'--exploratory-'.repeat(5000)}.test.ts`,
    `tests/x${'-exploratoryx'.repeat(5000)}-exploratory.test.ts`,
  ];
  for (const file of matching) {
    expect(night(file)).toContain(`${file} explores or guards the product`);
  }

  const nonMatching = [
    'tests/-exploratory.test.ts',
    'tests/exploratory-.test.ts',
    'tests/myexploratory.test.ts',
    'tests/exploratory2.test.ts',
    'tests/nested/exploratory.test.ts',
    'tests/exploratory.spec.ts',
    'src/exploratory.test.ts',
    `tests/exploratory-${'--exploratory-'.repeat(5000)}.spec.ts`,
    `tests/exploratory-${'--exploratory-'.repeat(5000)}!.test.ts`,
    `tests/x${'-exploratoryx'.repeat(5000)}.test.ts`,
  ];
  for (const file of nonMatching) {
    expect(night(file)).toBe('');
  }
});

test('a five-shard suite passes while mismatched shard totals fail', () => {
  const scripts = {
    test: 'bun test --shard=1/5 tests',
    'test:unit:1': 'bun test --shard=2/5 tests',
    'test:unit:2': 'bun test --shard=3/5 tests',
    'test:unit:3': 'bun test --shard=4/5 tests',
    'test:unit:4': 'bun test --shard=5/5 tests',
  };
  const files = ['tests/a.test.ts', 'tests/b.test.ts'];
  expect(testScriptViolations({ scripts, files })).toEqual([]);
  for (const broken of [
    {
      test: scripts.test,
      'test:unit:1': scripts['test:unit:1'],
      'test:unit:2': scripts['test:unit:2'],
      'test:unit:3': scripts['test:unit:3'],
    },
    {
      ...scripts,
      'test:unit:4': 'bun test --shard=5/6 tests',
      'test:unit:5': 'bun test --shard=6/6 tests',
    },
  ]) {
    expect(testScriptViolations({ scripts: broken, files }).join()).toContain(
      'Unit shards'
    );
  }
});

test('local PR selection retains recorded cases and explorations however long they take', () => {
  const slow = PR_TASK_SECONDS + 1;
  const isLeftToTheNight = (taskId: string): boolean =>
    tooSlowForPullRequests(taskId, slow);
  expect(isLeftToTheNight('@product/game-scenarios-harness#test')).toBe(false);
  expect(
    isLeftToTheNight('@product/journey-scenarios-harness#test:unit:2')
  ).toBe(false);
  expect(
    isLeftToTheNight('@product/game-scenarios-harness#test:contract:0')
  ).toBe(true);
  expect(isLeftToTheNight('@product/game-plugins-harness#test')).toBe(true);
});

describe('test commands with separate environments', () => {
  const files = ['tests/card.test.tsx', 'tests/node/plan.test.ts'];
  const browser = "bun test --path-ignore-patterns='tests/node/**' tests";
  const server = 'bun test tests/node';
  const check = (test: string) =>
    testScriptViolations({ scripts: { test }, files });

  test('each command applies its own file filters', () => {
    expect(check(`${browser} && ${server}`)).toEqual([]);
    expect(check(`${server} && ${browser}`)).toEqual([]);
  });

  test('a valid first command cannot mask an invalid second one', () => {
    expect(check(`${browser} && echo tests/node`).length).toBeGreaterThan(0);
    expect(check('bun test tests && bun test missing').length).toBeGreaterThan(
      0
    );
    expect(
      check('bun test tests && bun test tests/node').length
    ).toBeGreaterThan(0);
    expect(
      check('bun test tests/card.test.tsx || bun test tests/node').length
    ).toBeGreaterThan(0);
  });

  test('a timeout applies only to the command where it is declared', () => {
    const preload =
      'bun test --preload @product/test-world-harness/preload tests/node';
    expect(check(`${browser} --timeout 240000 && ${preload}`)).toContainEqual(
      expect.stringContaining('without --timeout')
    );
  });
});

function splitsLikeWhitespaceRuns(
  pieces: readonly (readonly [string, string])[]
): boolean {
  const script = pieces
    .map(([word, gap]) => word + gap)
    .join('')
    .trim();
  if (/\s&&\s+&&\s/.test(script)) return true;
  return (
    JSON.stringify(splitCommands(script)) ===
    JSON.stringify(script.split(/\s+&&\s+/))
  );
}

describe('splitting chained commands', () => {
  test('splits on && with whitespace on both sides and trims each command', () => {
    expect(splitCommands('bun test a \t&&\n bun test b')).toEqual([
      'bun test a',
      'bun test b',
    ]);
    expect(splitCommands('bun test a&&bun test b')).toEqual([
      'bun test a&&bun test b',
    ]);
    expect(splitCommands(' bun test a ')).toEqual([' bun test a ']);
  });

  test(
    'runs in linear time on long runs of whitespace without &&',
    () => {
      const script = `bun test${'\t'.repeat(400_000)}x`;
      expect(splitCommands(script)).toEqual([script]);
    },
    { timeout: 2_000 }
  );

  test('matches the whitespace-run separator on ordinary scripts', () => {
    const word = fc.constantFrom('bun', 'test', 'a', '&&', '&', 'x&&y');
    const gap = fc.constantFrom(' ', '\t', '  ', '\n');
    assertProperty(
      'same split as /\\s+&&\\s+/',
      fc.property(
        fc.array(fc.tuple(word, gap), { minLength: 1, maxLength: 12 }),
        splitsLikeWhitespaceRuns
      )
    );
  });
});
