import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import fc from 'fast-check';
import {
  ciStageTasks,
  deploymentTasks,
  isBlockingCiTask,
  PR_TASKS,
} from './ci-stage';
import { MAIN_VERIFY_TASKS, RELEASE_JOURNEY_TASKS } from './turbo-ci-catalog';
import { readTurboTasks } from './turbo-config';

isolateGitFixtures();

test('nightly and local verification retain the complete catalog', () => {
  for (const stage of ['nightly', undefined, ''])
    expect(ciStageTasks(MAIN_VERIFY_TASKS, stage)).toEqual(MAIN_VERIFY_TASKS);
});

// regression: nightly-storybook-runs-twice
test('the full visual matrix owns browser execution and the gate retains story coverage', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'nightly', true);
  expect(tasks).toEqual([
    ...ciStageTasks(MAIN_VERIFY_TASKS, 'release'),
    '@product/storybook-harness#storybook:coverage',
  ]);
});

// regression: storybook-planned-without-renderer
test('planning selects the renderer whenever the plan holds tasks that hash it', () => {
  const turbo = readTurboTasks();
  const hashesRenderer = (stage: string, visualMatrix: boolean) =>
    ciStageTasks(MAIN_VERIFY_TASKS, stage, visualMatrix).some((task) =>
      turbo[task]?.env?.includes('BUN_CHROME_PATH')
    );
  expect([
    hashesRenderer('release', false),
    hashesRenderer('nightly', true),
    hashesRenderer('nightly', false),
  ]).toEqual([false, false, true]);
});

test('local affected verification selects only the declared subset', () => {
  const pr = ciStageTasks(MAIN_VERIFY_TASKS, 'pr');
  expect([...pr].sort()).toEqual([...PR_TASKS].sort());
  expect(pr).toEqual([
    '//#task:deps:cycles',
    '//#task:deps:unused',
    '@platform/workspace-cli-harness#verify:root-lint',
    '@platform/workspace-cli-harness#ci:syncpack',
    '@platform/workspace-cli-harness#ci:workspace-lifecycle',
    '@platform/workspace-cli-harness#ci:cache-hygiene',
    '@platform/workspace-cli-harness#ci:package-names',
    '@platform/workspace-cli-harness#ci:technology-footprint',
    '@product/release-gate-harness#ci:conformance',
    'tc',
    'lint',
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
    '@apps/stack#verify:worker-retirement',
    '@apps/stack#verify:bundle-budget',
    '@apps/stack#verify:worker-bundle',
    '@product/app-shell-server#verify:schema-evolution',
    '@platform/workspace-cli-harness#verify:actionlint',
    '@platform/workspace-cli-harness#verify:secrets',
    '@platform/workspace-cli-harness#verify:workflow-security',
    '@platform/workspace-cli-harness#verify:holdouts',
  ]);
  for (const task of PR_TASKS) expect(MAIN_VERIFY_TASKS).toContain(task);
});

test('local release verification covers irreversible changes and security', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of [
    'tc',
    'lint',
    'test',
    '@platform/workspace-cli-harness#verify:secrets',
    '@platform/workspace-cli-harness#verify:workflow-security',
    '@platform/workspace-cli-harness#verify:holdouts',
    '@product/app-shell-server#verify:schema-evolution',
    '@apps/stack#verify:worker-bundle',
  ])
    expect(tasks).toContain(task);
  for (const task of [
    '@product/permissions-harness#test',
    '@platform/db-seed-shared#test',
    '@platform/sign-in-harness#test',
  ])
    expect(isBlockingCiTask(task, tasks)).toBe(true);
});

// regression: consistency-gates-nightly-only
test('local release verification includes catalog, spec language and chart ownership', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of [
    '@product/release-gate-harness#ci:i18n',
    '@product/release-gate-harness#ci:specs',
  ]) {
    expect(tasks).toContain(task);
    expect(isBlockingCiTask(task, tasks)).toBe(true);
  }
});

// regression: pr-gate-narrower-than-nightly
test('Release retains integration and safety checks while Nightly exercises the Storybook corpus', () => {
  const nightly = ciStageTasks(MAIN_VERIFY_TASKS, 'nightly');
  const release = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  const stories = nightly.filter((task) =>
    task.startsWith('@product/storybook-harness#ci:storybook:')
  );
  expect(stories.length).toBeGreaterThan(0);
  expect(release).toEqual(nightly.filter((task) => !stories.includes(task)));
  for (const task of [
    '@product/release-gate-harness#verify:brand-policy',
    '@product/release-gate-harness#verify:rebrand',
    '@platform/workspace-cli-harness#ci:cache-hygiene',
    '@apps/api#test',
    '@product/billing-harness#test',
    '@product/storybook-harness#test',
    '@product/app-shell-client#test',
    '@product/infra-server#test',
    '@platform/workspace-cli-harness#test',
    '@product/sokoban-harness#test:spec:0',
    '@product/light-cycles-harness#test:spec:0',
    '@product/game-plugins-harness#test:contract:0',
  ])
    expect(isBlockingCiTask(task, release)).toBe(true);
});

// regression: pr-gate-narrower-than-nightly
test('a misspelled stage cannot silently remove verification', () => {
  expect(() => ciStageTasks(MAIN_VERIFY_TASKS, 'relese')).toThrow(
    'Unknown CI stage'
  );
});

// regression: pr-omitted-release-journeys
test('the local release profile includes production journeys', () => {
  const release = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of RELEASE_JOURNEY_TASKS) {
    expect(release).toContain(task);
    expect(isBlockingCiTask(task, release)).toBe(true);
  }
  expect(new Set(release).size).toBe(release.length);
});

test('each stage keeps its selection as the catalog grows and changes order', () => {
  assertProperty(
    'ci-stage-whole-catalog',
    fc.property(
      fc.shuffledSubarray([...MAIN_VERIFY_TASKS, 'future:verification']),
      fc.constantFrom('pr', 'release', 'nightly', undefined, ''),
      (catalog, stage) => {
        const selected = ciStageTasks(catalog, stage);
        if (stage === 'release')
          return expect(selected).toEqual(
            catalog.filter(
              (task) =>
                !task.startsWith('@product/storybook-harness#ci:storybook:')
            )
          );
        if (stage !== 'pr') return expect(selected).toEqual(catalog);
        expect(selected).toEqual(
          catalog.filter((task) => PR_TASKS.includes(task))
        );
        expect(selected).not.toContain('future:verification');
      }
    )
  );
});

test('the deployment simulation verifies production bundles, billing, migrations, security and every critical journey', () => {
  const tasks = deploymentTasks(MAIN_VERIFY_TASKS);
  for (const task of [
    '@apps/stack#test:release-journeys:critical',
    '@product/billing-harness#test',
    '@product/app-shell-server#verify:schema-evolution',
    '@platform/workspace-cli-harness#ci:audit',
    '@apps/stack#verify:worker-bundle',
  ])
    expect(tasks).toContain(task);
  expect(tasks).not.toContain('test');
  expect(tasks).not.toContain('test:contract');
  expect(tasks).not.toContain('test:spec:0');
});
