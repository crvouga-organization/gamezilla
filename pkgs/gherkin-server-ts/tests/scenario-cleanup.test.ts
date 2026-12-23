import { expect, test } from 'bun:test';
import { withScenarioCleanup } from '@pkgs/gherkin-server-ts/scenario-cleanup';

function aggregateOf(value: unknown): AggregateError {
  if (value instanceof AggregateError) return value;
  throw new Error(`expected an AggregateError, got ${String(value)}`);
}

// regression: scenario-disposal-masks-original-failure
test('a failed scenario and its failed final monitor both survive cleanup', async () => {
  const step = new Error('Alice could not sign out');
  const teardown = new Error(
    'global action menu not visible for actor(s): alice'
  );
  let caught: unknown;
  try {
    await withScenarioCleanup(
      () => Promise.reject(step),
      () => Promise.reject(teardown)
    );
  } catch (error) {
    caught = error;
  }
  const aggregate = aggregateOf(caught);
  expect(aggregate.errors).toEqual([step, teardown]);
  expect(aggregate.cause).toBe(step);
  expect(aggregate.message).toContain(step.message);
  expect(aggregate.message).toContain(teardown.message);
});

test('successful cleanup preserves the original failure object', async () => {
  const step = new Error('failed step');
  await expect(
    withScenarioCleanup(
      () => Promise.reject(step),
      async () => {
        return Promise.resolve();
      }
    )
  ).rejects.toBe(step);
});

test('failed cleanup still fails an otherwise successful scenario', async () => {
  const teardown = new Error('failed final invariant');
  await expect(
    withScenarioCleanup(
      () => Promise.resolve(true),
      () => Promise.reject(teardown)
    )
  ).rejects.toBe(teardown);
});

test('successful cleanup retains the result and executes once', async () => {
  const calls: string[] = [];
  expect(
    await withScenarioCleanup(
      () => {
        calls.push('step');
        return Promise.resolve(false);
      },
      () => {
        calls.push('cleanup');
        return Promise.resolve();
      }
    )
  ).toBe(false);
  expect(calls).toEqual(['step', 'cleanup']);
});
