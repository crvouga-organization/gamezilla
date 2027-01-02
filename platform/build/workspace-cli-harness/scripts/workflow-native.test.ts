import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { jsonField, jsonRecordField } from './json-fields';
import { readYamlFixture, valueAt } from './yaml-fixture';

const ROOT = join(import.meta.dirname, '../../../..');

// regression: health-objectives-on-pull-request
// regression: public-repository-self-hosted-runner
// regression: ci-provider-native-ci-runner-routing
test('all workflow jobs run on hosted runners and no PR or merge queue triggers exist', () => {
  for (const file of readdirSync(join(ROOT, '.github/workflows')).filter((f) =>
    /\.ya?ml$/.test(f)
  )) {
    const workflow = readYamlFixture(join(ROOT, '.github/workflows', file));
    const events = Object.keys(jsonRecordField(workflow, 'on') ?? {});
    expect(events.length, file).toBeGreaterThan(0);
    for (const trigger of events)
      expect(trigger, file).not.toMatch(/^(pull_request.*|merge_group)$/);
    for (const [id, job] of Object.entries(
      jsonRecordField(workflow, 'jobs') ?? {}
    )) {
      if (jsonField(job, 'uses')) continue;
      if (file === 'verify-source.yml' && id === 'swift') {
        expect(jsonField(job, 'runs-on')).toBe('xcode-27');
        continue;
      }
      expect(['ubuntu-24.04', 'macos-26'], file).toContain(
        String(jsonField(job, 'runs-on'))
      );
    }
  }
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

test('walkthrough recording splits journeys over machines and workers so each part fits the one-hour ceiling', () => {
  const text = readFileSync(
    join(ROOT, '.github/workflows/verify-experience-walkthroughs.yml'),
    'utf8'
  );
  const commands = text.match(/bun run [^\n]*--no-review[^\n]*/g) ?? [];
  expect(commands).toHaveLength(1);
  for (const command of commands) {
    expect(command).toContain('--jobs=3');
    expect(command).toContain('--shard="$SHARD"');
  }
  const workflow = readYamlFixture(
    join(ROOT, '.github/workflows/verify-experience-walkthroughs.yml')
  );
  expect(
    valueAt(workflow, 'jobs', 'walkthroughs-record', 'timeout-minutes')
  ).toBe(60);
  expect(
    valueAt(
      workflow,
      'jobs',
      'walkthroughs-record',
      'strategy',
      'matrix',
      'shard'
    )
  ).toEqual([1, 2, 3, 4, 5, 6]);
});

test('the iOS offline startup suite gets a second attempt when a starved simulator misses its cold launch', () => {
  const text = readFileSync(
    join(ROOT, '.github/workflows/verify-mobile-tests.yml'),
    'utf8'
  );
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

// regression: github-verify-test-concurrency-oversubscription
// regression: github-spec-workers-ignore-concurrency
// regression: github-model-phase-concurrency-starvation
test('test and formal model runners limit concurrency independently', () => {
  const behavior = readYamlFixture(
    join(ROOT, '.github/workflows/verify-behavioral-tests.yml')
  );
  const source = readFileSync(join(ROOT, 'mise-tasks/verify-source'), 'utf8');
  const steps = JSON.stringify(valueAt(behavior, 'jobs', 'behavior', 'steps'));
  expect(steps).toContain('./mise-tasks/verify-source Behavior');
  for (const key of [
    'VERIFY_TEST_CONCURRENCY',
    'MODEL_VERIFY_CONCURRENCY',
    'VERIFY_SOLVER_SLOTS',
  ]) {
    expect(source).toContain(key + '=1');
  }
});
