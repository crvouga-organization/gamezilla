import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { stubSource } from '@platform/gherkin-shared/extract';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { readPackageManifest } from './package-manifest';
import { present } from './present-value';

const PACKAGE = join(import.meta.dir, '..');
const ROOT = findWorkspaceRoot(PACKAGE);
const PRELOAD = join(import.meta.dir, 'independence/test-only-composition.ts');
// regression: isolated-consumer-package-tsconfig-paths
const PRELOADS = [
  '--tsconfig-override',
  join(ROOT, 'tsconfig.json'),
  '--conditions=browser',
  '--conditions=development',
  '--preload',
  PRELOAD,
  '--preload',
  '@platform/bun-test-solid-client/preload',
  '--preload',
  '@product/test-world-harness/preload',
];

async function execute(args: readonly string[]) {
  const {
    HARNESS_REPORT_DIR: _reports,
    OBS_TRACE_ARTIFACT_DIR: _traces,
    ...env
  } = process.env;
  const child = Bun.spawn([process.execPath, ...args], {
    cwd: PACKAGE,
    stdout: 'pipe',
    stderr: 'pipe',
    env,
    timeout: 150_000,
    killSignal: 'SIGKILL',
  });
  try {
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { code, output: stdout + stderr };
  } finally {
    child.kill();
    await child.exited;
  }
}

function sharedFeature(directory: string, name: string): string {
  const featureUri = `product/play/specs/${name}.feature`;
  const path = join(directory, `${name}.test.ts`);
  writeFileSync(
    path,
    stubSource({
      packageName: '@product/game-plugins-harness',
      featurePath: join(ROOT, featureUri),
      featureUri,
      stepsEntry: join(import.meta.dir, 'steps/index.ts'),
      bridge: '@platform/gherkin-server/bun-test',
    })
  );
  return path;
}

function assertIndependent(
  result: Awaited<ReturnType<typeof execute>>,
  names: readonly string[]
): void {
  expect(result.code, result.output).toBe(0);
  for (const name of names) expect(result.output).toContain(name);
  assertChecked(result);
}

function assertConsumerRan(result: Awaited<ReturnType<typeof execute>>): void {
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain('filtered out');
  assertChecked(result);
}

function assertChecked(result: Awaited<ReturnType<typeof execute>>): void {
  expect(result.output).toContain('0 fail');
  const checks =
    /^\s*(\d+) pass\s*\n(?:\s*\d+ filtered out\s*\n)?\s*0 fail/m.exec(
      result.output
    );
  expect(Number(checks?.[1] ?? 0)).toBeGreaterThan(0);
  process.stdout.write(
    `framework independence: ${checks?.[1]} checks passed in the test-only composition\n`
  );
  for (const game of HARNESS_GAMES) {
    expect(result.output).not.toContain(`${game.label} ›`);
    expect(result.output).not.toContain(`[${game.label}]`);
  }
}

const SLOWEST_SUITE = 'matchmaking';
const OTHER_SUITES = readdirSync(join(import.meta.dir, 'conformance'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory() && entry.name !== SLOWEST_SUITE)
  .map((entry) => `tests/conformance/${entry.name}`);
const COMBINED_RUNS = [
  [SLOWEST_SUITE, [`tests/conformance/${SLOWEST_SUITE}`], []],
  [
    'every other',
    [
      ...OTHER_SUITES,
      'tests/game-conformance-matrix.test.ts',
      'tests/reference-game',
    ],
    [
      'setup race › rules',
      'counting race › rules',
      'solo count › rules',
      'solo count › puzzles',
    ],
  ],
] as const;

// regression: isolated-framework-combined-run-timeout
test.each(COMBINED_RUNS)(
  '%s shared client/server suites execute with only independent test consumers',
  async (_part, paths, names) => {
    const result = await execute([
      'test',
      ...PRELOADS,
      '--timeout',
      '240000',
      ...paths,
    ]);
    assertIndependent(result, names);
  },
  180_000
);

const ISOLATED_RUNS = ['game-sessions', 'game-turns'].flatMap((name) =>
  ['setup race', 'counting race', 'secret pick'].map(
    (consumer) => [name, consumer] as const
  )
);

test.each(ISOLATED_RUNS)(
  '%s executes for %s with only independent test consumers',
  async (name, consumer) => {
    const cache = join(PACKAGE, '.cache');
    mkdirSync(cache, { recursive: true });
    const directory = mkdtempSync(join(cache, 'independence-'));
    try {
      const result = await execute([
        'test',
        ...PRELOADS,
        '--timeout',
        '240000',
        '--test-name-pattern',
        `\\[${consumer}\\]`,
        sharedFeature(directory, name),
      ]);
      assertConsumerRan(result);
    } finally {
      removeTree(directory, { whenLocked: 'leave' });
    }
  },
  180_000
);

test('isolation rejects a hidden concrete-game source before loading it', async () => {
  const manifests = readWorkspaces(ROOT)
    .filter((workspace) => workspaceTier(workspace) === 'product')
    .map(({ path }) => join(path, 'package.json'))
    .sort();
  const file = manifests.find(
    (path) => readPackageManifest(join(ROOT, path)).game !== undefined
  );
  expect(file).toBeDefined();
  const source = [
    ...new Bun.Glob('src/*.ts').scanSync(
      join(ROOT, present(file, 'file'), '..')
    ),
  ].find((path) => !path.endsWith('.d.ts'));
  expect(source).toBeDefined();
  const entry = join(
    ROOT,
    present(file, 'file'),
    '..',
    present(source, 'source')
  );
  const result = await execute([
    '--preload',
    PRELOAD,
    '-e',
    `await import(${JSON.stringify(entry)})`,
  ]);
  expect(result.code).not.toBe(0);
  expect(result.output).toContain('ISOLATION_BLOCKED_GAME:');
});
