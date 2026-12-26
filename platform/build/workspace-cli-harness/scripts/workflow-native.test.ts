import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  specParallelism,
  testConcurrency,
} from '@platform/os-server/test-concurrency';
import { jsonField, jsonRecordField } from './json-fields';
import { CI_RUNNER } from './package-hosts';
import { readYamlFixture, valueAt } from './yaml-fixture';

const ROOT = join(import.meta.dirname, '../../../..');

// regression: github-verify-test-concurrency-oversubscription
// regression: github-spec-workers-ignore-concurrency
// regression: github-model-phase-concurrency-starvation
test('a two-core Verification runner never starts twenty concurrent test processes', () => {
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-nightly.yml')
  );
  const gateEnv = ['jobs', 'verify-nightly-gate-start', 'env'] as const;
  const env = {
    VERIFY_TEST_CONCURRENCY: String(
      valueAt(workflow, ...gateEnv, 'VERIFY_TEST_CONCURRENCY')
    ),
  };
  expect(testConcurrency(env, 20)).toBe(1);
  expect(testConcurrency(env, 2)).toBe(1);
  expect(specParallelism(env)).toBe(1);
  expect(
    readFileSync(
      join(
        ROOT,
        'product/developer-tools/test-world-harness/scripts/test-spec.ts'
      ),
      'utf8'
    )
  ).toContain('specParallelism(process.env)');
  expect(valueAt(workflow, ...gateEnv, 'MODEL_VERIFY_CONCURRENCY')).toBe(2);
  expect(valueAt(workflow, ...gateEnv, 'VERIFY_SOLVER_SLOTS')).toBe(1);
  expect(valueAt(workflow, ...gateEnv, 'JVM_GC_ARGS')).toContain('-Xmx2048m');
});

const EXPECTED_WORKFLOW_FILES = [
  'browser-contracts.yml',
  'ci-failure-issues.yml',
  'deploy.yml',
  'exploratory-testing.yml',
  'factory-scope.yml',
  'health.yml',
  'infra.yml',
  'mobile.yml',
  'monitors.yml',
  'ops.yml',
  'pr-checks.yml',
  'prod-sql.yml',
  'regression-testing.yml',
  'ui-quality.yml',
  'verify-nightly.yml',
  'verify-pr.yml',
  'walkthroughs.yml',
];

// regression: ci-provider-native-ci-runner-routing
test('only GitHub Actions owns the Verify, Release, Infra and Health triggers', () => {
  expect(readdirSync(join(ROOT, '.github/workflows')).sort()).toEqual(
    EXPECTED_WORKFLOW_FILES
  );
  const allowedReusable = new Set<string>();
  const mobileMacRunners: Record<string, string> = {
    'mobile-ios': 'macos-26',
    'mobile-testflight': 'xcode-27',
  };
  const runners: unknown[] = [];
  for (const file of readdirSync(join(ROOT, '.github/workflows')).filter(
    (entry) => /\.ya?ml$/.test(entry)
  )) {
    const workflow = readYamlFixture(join(ROOT, '.github/workflows', file));
    for (const [id, job] of Object.entries(
      jsonRecordField(workflow, 'jobs') ?? {}
    )) {
      const uses = jsonField(job, 'uses');
      if (uses !== undefined) {
        expect(allowedReusable.has(String(uses)), String(uses)).toBe(true);
        continue;
      }
      const expectedMacRunner =
        file === 'mobile.yml' ? mobileMacRunners[id] : undefined;
      if (expectedMacRunner !== undefined) {
        expect(jsonField(job, 'runs-on')).toBe(expectedMacRunner);
      } else {
        runners.push(jsonField(job, 'runs-on') ?? '');
      }
    }
  }
  // regression: public-repository-self-hosted-runner
  expect(runners.length).toBeGreaterThan(0);
  for (const runner of runners) expect(runner).toBe(CI_RUNNER);
  expect(CI_RUNNER).toBe('ubuntu-24.04');
});

// regression: ci-provider-native-ci-missing-local-action
test('every native local action reference has a committed manifest, including nested actions', () => {
  const pending = readdirSync(join(ROOT, '.github/workflows'))
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => join(ROOT, '.github/workflows', file));
  const visited = new Set<string>();
  for (const file of pending) {
    if (visited.has(file)) continue;
    visited.add(file);
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/uses: (\.\/[^\s]+)/g)) {
      const directory = present(match[1], 'match[1]');
      if (directory.startsWith('./.github/workflows/')) {
        expect(existsSync(join(ROOT, directory)), directory).toBe(true);
        continue;
      }
      expect(directory.startsWith('./.github/actions/')).toBe(true);
      const manifests = ['action.yml', 'action.yaml'].map((name) =>
        join(ROOT, directory, name)
      );
      const manifest = manifests.find((path) => existsSync(path));
      expect(manifest, directory).toBeDefined();
      if (manifest !== undefined) pending.push(manifest);
    }
  }
});

test('walkthrough recording runs journeys in parallel so a full scope fits the one-hour ceiling', () => {
  const text = readFileSync(
    join(ROOT, '.github/workflows/walkthroughs.yml'),
    'utf8'
  );
  const commands = text.match(/bun run [^\n]*--no-review[^\n]*/g) ?? [];
  expect(commands).toHaveLength(2);
  for (const command of commands) expect(command).toContain('--jobs=3');
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/walkthroughs.yml')
  );
  expect(
    valueAt(workflow, 'jobs', 'walkthroughs-record', 'timeout-minutes')
  ).toBe(60);
});

test('the iOS offline startup suite gets a second attempt when a starved simulator misses its cold launch', () => {
  const text = readFileSync(join(ROOT, '.github/workflows/mobile.yml'), 'utf8');
  const offline = text
    .split('\n')
    .find((line) =>
      /run_tests \d+ .*-skip-testing:.*GoogleSignInTests/.test(line)
    );
  expect(offline).toBeDefined();
  expect(offline).toContain('-retry-tests-on-failure -test-iterations 2');
  const suite = readFileSync(
    join(ROOT, 'apps/client/ios/App/tests/offline-startup.swift'),
    'utf8'
  );
  expect(suite).toContain('waitForExistence(timeout: 25)');
  expect(suite).toContain('XCTAssertLessThan(coldAfterLaunch, 20');
  expect(suite).toContain('XCTAssertLessThan(warmAfterLaunch, 20');
});

test('the iOS Google sign-in suite keeps waiting for the account chooser after the late iOS prompt', () => {
  const suite = readFileSync(
    join(ROOT, 'apps/client/ios/App/tests/offline-startup.swift'),
    'utf8'
  );
  expect(suite).toContain('let promptBudget: TimeInterval = 35');
  expect(suite).toContain('let chooserBudgetAfterPrompt: TimeInterval = 25');
  expect(suite).toContain('accepted = true');
  expect(suite).toContain('+ chooserBudgetAfterPrompt');
  expect(suite).toContain(
    'Google emulator chooser missing. Accepted iOS prompt:'
  );
});
