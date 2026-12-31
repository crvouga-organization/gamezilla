import { expect, test } from 'bun:test';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import type { WorkItem } from '@platform/factory-shared/work';
import { worker } from '../src/worker';
import { rules } from './agent-fixture';

const path = 'product/play/example/tests/a.test.ts';
const issue: WorkItem = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
  attempt: 1,
};
const MINUTE = 60_000;

function desk(answers: readonly string[], turnMinutes: number) {
  const heard: string[] = [];
  const left = [...answers];
  const clock = { now: 0 };
  const run = worker({
    source: {
      revision: async () => 'a'.repeat(40),
      files: async () => new Set([path]),
      read: async () => 'hello!',
      search: async () => [],
    },
    model: async (messages) => {
      heard.push(messages.at(-1)?.content ?? '');
      clock.now += turnMinutes * MINUTE;
      return left.shift() ?? '{"find":"x"}';
    },
    sandbox: {
      run: async () => '',
      tidy: async (changes) => changes,
      check: async () => undefined,
    },
    rules,
    wait: async () => undefined,
    now: () => clock.now,
    budgetMs: 30 * MINUTE,
    report: () => undefined,
  });
  return { run, heard };
}

test('a new try is told why the earlier tries failed (regression: factory-retry-repeats-the-same-mistake)', async () => {
  const { run, heard } = desk(
    [
      JSON.stringify({ read: path }),
      JSON.stringify({ edits: [{ path, before: 'hello', after: 'world' }] }),
    ],
    1
  );
  const reason = 'Pull request #9 failed its checks: lint';
  expect(await run(issue, [reason])).toEqual([{ path, content: 'world!' }]);
  expect(JSON.parse(heard[0] ?? '')).toMatchObject({
    title: 'Fix',
    failedAttempts: [reason],
  });
  const first = desk(['{"skip":"no"}'], 1);
  await expect(first.run(issue, [])).rejects.toThrow('Skipped: no');
  expect(first.heard[0]).not.toContain('failedAttempts');
});

test('a worker that runs out of time gives up instead of holding the queue (regression: factory-worker-outlives-its-job)', async () => {
  const slow = desk([], 7);
  const failure = await slow.run(issue, []).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(InvalidProposal);
  expect(String(failure)).toContain('Ran out of time after 5 turns');
  expect(slow.heard).toHaveLength(5);
  const quick = desk([], 0);
  await expect(quick.run(issue, [])).rejects.toThrow(
    'No valid proposal in 35 turns'
  );
});
