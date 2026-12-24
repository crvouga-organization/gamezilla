import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { needsBrowser, needsFormal, needsSolver } from './verify-browser-tasks';
import type { VerifyTask } from './verify-shards';

function task(taskId: string, hit = false): VerifyTask {
  return {
    taskId,
    hash: '0123456789abcdef',
    hit,
    source: hit ? 'REMOTE' : null,
    command: 'bun test',
    directory: 'product/developer-tools/storybook-harness',
    seconds: 1,
    durationSource: 'history',
    dependencies: [],
  };
}

test('the Storybook verification shard installs the planned renderer', () => {
  // regression: storybook-shard-missing-renderer
  expect(
    needsBrowser([
      task('@product/storybook-harness#storybook:coverage'),
      task('@product/storybook-harness#test'),
      task('@product/storybook-harness#ci:storybook:0'),
    ])
  ).toBe(true);
});

test('browser checks request setup exactly when an assigned check must run', () => {
  assertProperty(
    'verify-browser-task-selection',
    fc.property(
      fc.array(
        fc.record({
          taskId: fc.constantFrom(
            '@product/experience-coverage-harness#test',
            '@product/storybook-harness#ci:storybook:0',
            '@product/storybook-harness#ci:storybook:3',
            '@product/storybook-harness#storybook:test',
            '@product/storybook-harness#storybook:partition',
            '@product/storybook-harness#storybook:mcp:test',
            '@platform/ui-testing-bun-webview-server#test'
          ),
          hit: fc.boolean(),
        })
      ),
      (checks) => {
        const tasks = checks.map(({ taskId, hit }) => task(taskId, hit));
        tasks.push(task('@product/storybook-harness#storybook:coverage'));
        tasks.push(task('@product/storybook-harness#test'));
        expect(needsBrowser(tasks)).toBe(checks.some(({ hit }) => !hit));
        expect(needsBrowser(tasks.reverse())).toBe(
          checks.some(({ hit }) => !hit)
        );
      }
    )
  );
});

// regression: storybook-shard-missing-pinned-renderer
test('an uncached Storybook gate installs the renderer used to plan its task hash', () => {
  const storybook: VerifyTask = {
    taskId: '@product/storybook-harness#ci:storybook:0',
    hash: '0123456789abcdef',
    hit: false,
    source: null,
    dependencies: [],
    command: 'playwright test',
    directory: 'product/developer-tools/storybook-harness',
    seconds: 1,
    durationSource: 'fallback',
  };
  expect(needsBrowser([storybook])).toBe(true);
  expect(needsBrowser([{ ...storybook, hit: true, source: 'REMOTE' }])).toBe(
    false
  );
  const experience = task('@product/experience-coverage-harness#test');
  expect(needsBrowser([experience])).toBe(true);
  expect(needsBrowser([{ ...experience, hit: true, source: 'REMOTE' }])).toBe(
    false
  );
});

// regression: auth-shard-missing-solver
test('an uncached auth solver regression provisions pinned model tools', () => {
  const auth = task('@platform/sign-in-harness#test');
  expect(needsSolver([auth])).toBe(true);
  expect(needsSolver([{ ...auth, hit: true, source: 'REMOTE' }])).toBe(false);
  expect(needsSolver([task('@platform/quint-server#test')])).toBe(true);
  expect(needsSolver([task('@product/auth-client#test')])).toBe(false);
});

test('a shard that will execute the formal verification installs its toolchain', () => {
  expect(needsFormal([task('@platform/db-schema-harness#test')])).toBe(
    true
  );
  expect(
    needsFormal([task('@platform/db-schema-harness#test', true)])
  ).toBe(false);
  expect(needsFormal([task('@product/storybook-harness#test')])).toBe(false);
});
