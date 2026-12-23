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
    directory: 'platform/ui-harness',
    seconds: 1,
    durationSource: 'history',
    dependencies: [],
  };
}

test('the Storybook verification shard installs the planned renderer', () => {
  // regression: storybook-shard-missing-renderer
  expect(
    needsBrowser([
      task('@platform/ui-harness#storybook:coverage'),
      task('@platform/ui-harness#test'),
      task('@platform/ui-harness#ci:storybook:0'),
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
            '@platform/ui-harness#ci:storybook:0',
            '@platform/ui-harness#ci:storybook:3',
            '@platform/ui-harness#storybook:test',
            '@platform/ui-harness#storybook:partition',
            '@platform/ui-harness#storybook:mcp:test',
            '@platform/ui-testing-bun-webview-server#test'
          ),
          hit: fc.boolean(),
        })
      ),
      (checks) => {
        const tasks = checks.map(({ taskId, hit }) => task(taskId, hit));
        tasks.push(task('@platform/ui-harness#storybook:coverage'));
        tasks.push(task('@platform/ui-harness#test'));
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
    taskId: '@platform/ui-harness#ci:storybook:0',
    hash: '0123456789abcdef',
    hit: false,
    source: null,
    dependencies: [],
    command: 'playwright test',
    directory: 'platform/ui-harness',
    seconds: 1,
    durationSource: 'fallback',
  };
  expect(needsBrowser([storybook])).toBe(true);
  expect(needsBrowser([{ ...storybook, hit: true, source: 'REMOTE' }])).toBe(
    false
  );
});

// regression: auth-shard-missing-solver
test('an uncached auth solver regression provisions pinned model tools', () => {
  const auth = task('@platform/auth-harness#test');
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
  expect(needsFormal([task('@platform/ui-harness#test')])).toBe(false);
});
