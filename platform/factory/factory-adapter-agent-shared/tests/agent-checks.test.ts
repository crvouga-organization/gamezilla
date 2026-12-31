import { expect, test } from 'bun:test';
import type { WorkItem } from '@platform/factory-shared/work';
import { propose } from '../src/agent';
import { rules } from './agent-fixture';

const path = 'product/play/example/tests/a.test.ts';
const issue: WorkItem = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
};
function talk(answers: readonly string[], checks: (string | undefined)[]) {
  const heard: string[] = [];
  const ran: string[] = [];
  const left = [...answers];
  const result = propose(
    issue,
    {
      files: new Set([path]),
      read: () => 'hello!',
      search: () => [],
      note: () => undefined,
      run: (changes, command) => {
        ran.push(`${command} with ${changes.map((c) => c.content).join()}`);
        return 'ran';
      },
      check: () => checks.shift(),
      tidy: (changes) =>
        changes.map((c) => ({ ...c, content: c.content.replace('  ', ' ') })),
      notes: [],
      expired: () => false,
    },
    async (messages) => {
      heard.push(messages.at(-1)?.content ?? '');
      return left.shift() ?? '{}';
    },
    rules
  );
  return { result, heard, ran };
}
const edit = (before: string, after: string) =>
  JSON.stringify({ edits: [{ path, before, after }] });

test('failing checks come back to the model, and its next edits build on the kept ones', async () => {
  const { result, heard, ran } = talk(
    [
      JSON.stringify({ read: path }),
      edit('hello', 'wide  world'),
      '{"run":"bun test"}',
      JSON.stringify({ read: path }),
      edit('wide world', 'earth'),
    ],
    ['lint: assertion', undefined]
  );
  expect(await result).toEqual([{ path, content: 'earth!' }]);
  expect(heard[2]).toContain('the checks fail');
  expect(heard[2]).toContain('lint: assertion');
  expect(ran).toEqual(['bun test with wide world!']);
  expect(heard[4]).toContain('wide world!');
});

test('checks that keep failing send the issue to a person instead of opening a pull request', async () => {
  const { result } = talk(
    [
      JSON.stringify({ read: path }),
      edit('hello', 'a'),
      edit('a', 'b'),
      edit('b', 'c'),
      edit('c', 'd'),
    ],
    ['bad', 'bad', 'bad', `${'x'.repeat(2000)} lint: assertion`]
  );
  const failure = await result.catch((error: unknown) => String(error));
  expect(failure).toContain('Checks failed 4 times. Last failure: x');
  expect(failure).toEndWith('lint: assertion');
  expect(failure.length).toBeLessThan(1100);
});

test('edits sent on the last turn still get turns to pass the checks', async () => {
  const looks = Array.from({ length: 34 }, () =>
    JSON.stringify({ read: path })
  );
  const late = talk(
    [...looks, edit('hello', 'a'), edit('a', 'b'), edit('b', 'c')],
    ['bad', 'bad', undefined]
  );
  expect(await late.result).toEqual([{ path, content: 'c!' }]);
  expect(late.heard[35]).toStartWith('3 turns left.');
  const idle = talk(
    Array.from({ length: 60 }, () => '{"find":"x"}'),
    []
  );
  await expect(idle.result).rejects.toThrow('No valid proposal in 35 turns');
});
