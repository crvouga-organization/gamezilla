import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { liveScreenPaths } from '@apps/stack/live-screen-paths';
import { specKeyPath } from '@platform/conformance-server/spec-locations';
import { contextSpecAt } from '@platform/conformance-shared/spec-paths';
import { removeTree } from '@platform/fs-server/remove-tree';
import { slashPath } from '@platform/os-shared/slash-path';
import {
  healthTestArguments,
  healthTestEnvironment,
  laneRuns,
  lanesStatus,
} from '../../scripts/health';
import { BROWSER_FREE_FEATURES, healthLanes } from '../../scripts/health-hosts';
import { allSpecs, parseCli } from '../../scripts/health-scope';
import { writeFeatureStubs, writeSloStubs } from '../../scripts/health-stubs';
import { REPO_ROOT, readPackageJson, STANDARD } from './health-fixtures';

export function runHealthRunTests(): void {
  defineCredentialTests();
  defineStubTests();
  defineLiveEntryTests();
  defineLiveRunTests();
  defineBrowserFreeLaneTests();
}

function defineCredentialTests(): void {
  test('health uses the post-foundation database and monitor credentials', () => {
    const liveDatabase =
      'postgresql://after-foundation.example.invalid/postgres';
    const env = healthTestEnvironment({
      environment: 'prd',
      tags: '',
      vars: {
        DATABASE_URL: 'postgresql://before-foundation.example.invalid/postgres',
        SYNTHETIC_MONITOR_TOKEN: 'before-foundation',
        BUN_CHROME_PATH: '/chrome',
      },
      secrets: new Map([
        ['DATABASE_URL', liveDatabase],
        ['SYNTHETIC_MONITOR_TOKEN', 'after-foundation'],
      ]),
    });
    expect(env['DATABASE_URL']).toBe(liveDatabase);
    expect(env['SYNTHETIC_MONITOR_TOKEN']).toBe('after-foundation');
    expect(env['BUN_CHROME_PATH']).toBe('/chrome');
    expect(env['SECRETS_ENV']).toBe('prd');
  });
}

function defineStubTests(): void {
  test('health generates feature and objective stubs with resolvable declared bridges', () => {
    const stubDir = mkdtempSync(join(tmpdir(), 'health-spec-bridges-'));
    const dirs = { stubDir, reportDir: join(stubDir, 'report') };
    try {
      const featureStubs = writeFeatureStubs(
        STANDARD,
        [join(REPO_ROOT, 'product/app-shell/specs/serving-people.feature')],
        dirs
      );
      const objectiveStubs = writeSloStubs(
        [join(REPO_ROOT, 'product/app-shell/specs/availability.openslo.yaml')],
        dirs,
        'prd'
      );
      expect(
        readFileSync(
          resolve(import.meta.dir, '../..', objectiveStubs[0] ?? ''),
          'utf8'
        )
      ).toContain('environment: "prd"');
      const manifest = readPackageJson(
        join(import.meta.dir, '../../package.json')
      );
      for (const [stubs, packageName] of [
        [featureStubs, '@platform/gherkin-server'],
        [objectiveStubs, '@platform/openslo-server'],
      ] as const) {
        expect(stubs).toHaveLength(1);
        const source = readFileSync(
          resolve(import.meta.dir, '../..', stubs[0] ?? ''),
          'utf8'
        );
        expect(source).toContain(
          JSON.stringify(
            Bun.resolveSync(`${packageName}/bun-test`, import.meta.dir)
          )
        );
        expect(manifest.devDependencies[packageName]).toBe('workspace:*');
      }
    } finally {
      removeTree(stubDir, { whenLocked: 'leave' });
    }
  });
}

function defineLiveEntryTests(): void {
  test('health loads its live entry and constructs the real S3 transport', () => {
    const fixture = resolve(
      import.meta.dir,
      '../../.cache/health-loader-regression.test.ts'
    );
    mkdirSync(resolve(import.meta.dir, '../../.cache'), { recursive: true });
    writeFileSync(
      fixture,
      "import '../tests/steps/index';\nimport { createS3ObjectStore } from '@platform/object-store-s3-server/impl-s3';\nimport { expect, test } from 'bun:test';\ntest('live entry and S3 transport load', () => {\n  expect(process.env['SECRETS_ENV']).toBe('dev');\n  expect(createS3ObjectStore({ endpoint: 'http://127.0.0.1:1', bucket: 'health-loader', region: 'us-east-1', accessKeyId: 'local', secretAccessKey: 'local', rootPrefix: 'health-loader/', http: { fetch: async () => { throw new Error('constructing a transport cannot request HTTP'); } } })).toBeDefined();\n});\n"
    );
    try {
      const result = spawnSync(
        process.execPath,
        healthTestArguments(parseCli([]), [fixture]),
        {
          cwd: resolve(import.meta.dir, '../..'),
          encoding: 'utf8',
          env: healthTestEnvironment({
            environment: 'dev',
            tags: '',
            vars: { ...process.env, SECRETS_ENV: undefined },
            secrets: new Map(),
          }),
        }
      );
      expect({
        code: result.status,
        output: result.stdout + result.stderr,
      }).toMatchObject({ code: 0 });
    } finally {
      rmSync(fixture);
    }
  });
}

function defineLiveRunTests(): void {
  test('live health runs server adapters without the local DOM harness conditions', () => {
    const stub = '.cache/spec-live/runtime-stored-files.feature.test.ts';
    const args = healthTestArguments(parseCli(['--bail']), [stub]);
    expect(args).toEqual([
      'test',
      '--timeout',
      '900000',
      '--max-concurrency',
      '1',
      '--bail',
      stub,
    ]);
    const health = readFileSync(
      join(import.meta.dir, '../../scripts/health-paths.ts'),
      'utf8'
    );
    expect(health).toContain("'tests/steps/live-index.ts'");
  });

  test('the live reopening journey lists the app screens without the local DOM harness', async () => {
    const paths = await liveScreenPaths();
    expect(paths).toContain('/');
    expect(paths.filter((path) => path.includes(':'))).toEqual([]);
  }, 120_000);
  defineMonitorTests();
}

function defineMonitorTests(): void {
  test('live feature files use one runner for the shared monitor', () => {
    const dir = mkdtempSync(join(tmpdir(), 'health-monitor-'));
    const runners = join(dir, 'runners.txt');
    const fixtures = ['host-space', 'join-from-link'].map((scenario) => {
      const file = join(dir, `${scenario}.test.ts`);
      writeFileSync(
        file,
        `
import { test } from 'bun:test';
import { appendFileSync } from 'node:fs';
test(${JSON.stringify(scenario)}, async () => {
  appendFileSync(${JSON.stringify(runners)}, String(process.pid) + '\\n');
  for (let turn = 0; turn < 500_000; turn++) await Promise.resolve();
});
`
      );
      return file;
    });
    try {
      const result = spawnSync(
        process.execPath,
        healthTestArguments(parseCli([]), fixtures),
        { encoding: 'utf8' }
      );
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.stderr).toContain('2 pass');
      const processes = readFileSync(runners, 'utf8').trim().split('\n');
      expect(processes).toHaveLength(2);
      expect(new Set(processes).size).toBe(1);
    } finally {
      removeTree(dir, { whenLocked: 'leave' });
    }
  });
}

function expectBrowserChecks(browser: readonly string[]) {
  for (const feature of [
    'auth/sign-in',
    'spaces/spaces',
    'spaces/live-updates',
    'app-shell/reaching-the-app',
  ])
    expect(browser).toContain(specKeyPath(REPO_ROOT, `${feature}.feature`));
}

function expectOneProcessForJourneys(): void {
  expect(
    laneRuns(
      { browser: ['a', 'b'], browserFree: ['c', 'd'] },
      { browser: ['A', 'B'], browserFree: ['C', 'D'] }
    )
  ).toEqual([
    { stubs: ['a', 'b'], features: ['A', 'B'], browser: true },
    { stubs: ['c'], features: ['C'], browser: false },
    { stubs: ['d'], features: ['D'], browser: false },
  ]);
  expect(
    laneRuns(
      { browser: [], browserFree: ['c'] },
      { browser: [], browserFree: ['C'] }
    )
  ).toEqual([{ stubs: ['c'], features: ['C'], browser: false }]);
}

function defineBrowserFreeLaneTests(): void {
  describe('the browser-free lane runs beside the journeys', () => {
    const uri = (path: string) => slashPath(relative(REPO_ROOT, path));

    test('every browser-free feature is a live feature outside the journeys', () => {
      const live = allSpecs().map(uri);
      for (const feature of BROWSER_FREE_FEATURES) {
        expect(live).toContain(feature);
        expect(contextSpecAt(feature)?.context === 'journeys').toBe(false);
      }
    });

    test('the trace-archive and OpenTofu waits leave the serial browser lane', () => {
      const lanes = healthLanes(
        allSpecs().filter((path) => path.endsWith('.feature'))
      );
      const browserFree = lanes.browserFree.map(uri);
      expect(browserFree).toContain(
        'product/profile/specs/finding-a-person.feature'
      );
      expect(browserFree).toContain(
        'product/app-shell/specs/declared-environment.feature'
      );
      const browser = lanes.browser.map(uri);
      expectBrowserChecks(browser);
      expect(browser).toContain(
        'product/journeys/specs/numberlink-packs.feature'
      );
      expect(browser).toContain(
        'product/games/battleship/specs/battleship-health.feature'
      );
      expect(browser.filter((path) => browserFree.includes(path))).toEqual([]);
    });

    test('only the browser-free lane forbids a browser', () => {
      const lane = (browser?: boolean) =>
        healthTestEnvironment({
          environment: 'dev',
          tags: '',
          vars: {},
          secrets: new Map(),
          ...(browser === undefined ? {} : { browser }),
        })['LIVE_BROWSER'];
      expect(lane(false)).toBe('0');
      expect(lane(true)).toBeUndefined();
      expect(lane()).toBeUndefined();
    });

    test(
      'the journeys share one process; each browser-free feature runs alone',
      expectOneProcessForJourneys
    );

    test('the run fails when either lane fails', () => {
      expect(lanesStatus([0, 0])).toBe(0);
      expect(lanesStatus([0, 2])).toBe(2);
      expect(lanesStatus([1, 0])).toBe(1);
      expect(lanesStatus([null, 0])).toBe(1);
    });
  });
}
