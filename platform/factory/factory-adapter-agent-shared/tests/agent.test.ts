import { expect, test } from 'bun:test';
import type { Message } from '@platform/factory-shared/agent-ports';
import { inReach } from '@platform/factory-shared/edit-policy';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import { plain } from '@platform/factory-shared/text';
import type { WorkItem } from '@platform/factory-shared/work';
import { edits, propose } from '../src/agent';
import { parseAnswer, recent } from '../src/dialogue';
import { rules } from './agent-fixture';

const path = 'product/play/example/tests/a.test.ts';
const issue: WorkItem = {
  id: '12',
  title: 'Fix',
  body: 'Example',
};
const edit = { path, before: 'hello', after: 'world' };

function talk(
  answers: readonly string[],
  content = 'hello!',
  failFirstCheck = false
) {
  const notes: string[] = [];
  const heard: string[] = [];
  const left = [...answers];
  const result = propose(
    issue,
    {
      files: new Set([path]),
      read: () => content,
      search: (text) => [`${path}:1:${text}`, 'platform/build/b.ts:1:no'],
      note: (message) => notes.push(message),
      run: (changes, command) => `ran ${command} on ${changes.length}`,
      tidy: (changes) => {
        if (failFirstCheck) {
          failFirstCheck = false;
          throw new InvalidProposal('test failed on line 8');
        }
        return changes;
      },
      notes: [],
      expired: () => false,
    },
    async (messages) => {
      heard.push(messages.at(-1)?.content ?? '');
      return left.shift() ?? '{}';
    },
    rules
  );
  return { result, notes, heard };
}

test('an answer inside a code fence or after reasoning still counts', () => {
  const fence = '```';
  for (const answer of [
    '{"read":"a"}',
    `${fence}json\n{"read":"a"}\n${fence}`,
    'I will look at it first.\n{"read":"a"}',
    '<think>maybe {"read":"b"}</think>{"read":"a"}',
  ])
    expect(parseAnswer(answer)).toEqual({ read: 'a' });
  expect(() => parseAnswer('no idea')).toThrow('one JSON object');
  expect(() => parseAnswer('{"edits":[{"path"')).toThrow('one JSON object');
  expect(() => parseAnswer('{"a":1}{"b":2}')).toThrow('not one valid JSON');
});

test('the model searches code, reads it and hears exactly what was wrong', async () => {
  const send = (change: object) => JSON.stringify({ edits: [change] });
  const { result, notes, heard } = talk([
    '{"search":"hello"}',
    send(edit),
    JSON.stringify({ read: path }),
    send({ ...edit, before: 'absent' }),
    send({ ...edit, path: 'platform/build/a.ts' }),
    '{"read":"nowhere.ts"}',
    send(edit),
  ]);
  expect(await result).toEqual([{ path, content: 'world!' }]);
  expect(heard[1]).toContain(`${path}:1:hello`);
  expect(heard[1]).toEndWith('platform/build/b.ts:1:no');
  expect(heard[2]).toContain(`Read ${path} before you edit it.`);
  expect(heard[3]).toContain('hello!');
  expect(heard[4]).toContain('before matches 0 places');
  expect(heard[5]).toContain('You may not edit platform/build/a.ts.');
  expect(heard[6]).toContain('nowhere.ts is not a file you may read');
  expect(notes).toContain('Turn 1: search hello');
  expect(notes.at(-1)).toBe('Turn 7: sent 1 edits');
});

test('the worker reads configuration it may not edit, and nothing outside the product', async () => {
  const policy = 'product/infrastructure/server/alerts.openslo.yaml';
  const asked: string[] = [];
  const answers = [
    '{"find":"alerts"}',
    JSON.stringify({ read: policy }),
    '{"read":".github/alerts.yml"}',
    JSON.stringify({ edits: [{ ...edit, path: policy }] }),
    '{"skip":"done"}',
  ];
  const result = propose(
    issue,
    {
      files: new Set([policy, '.github/alerts.yml', 'apps/alerts.mp3']),
      read: () => 'hello',
      search: () => [],
      note: () => undefined,
      run: () => '',
      tidy: (changes) => changes,
      notes: [],
      expired: () => false,
    },
    async (messages) => {
      asked.push(messages.at(-1)?.content ?? '');
      return answers.shift() ?? '';
    },
    rules
  );
  await expect(result).rejects.toThrow('Skipped: done');
  expect(asked[1]).toEndWith(`turns left.\n${policy}`);
  expect(asked[2]).toContain('Read-only evidence');
  expect(asked[2]).toContain('hello');
  expect(asked[3]).toContain('is not a file you may read');
  expect(asked[4]).toContain(`You may not edit ${policy}.`);
});

test('a code change without a regression test is sent back', async () => {
  const source = {
    path: 'product/play/example/src/new.ts',
    before: '',
    after: 'x',
  };
  const proof = { ...source, path: path.replace('a.test', 'new.test') };
  const { result, heard } = talk([
    JSON.stringify({ edits: [source] }),
    JSON.stringify({ edits: [proof] }),
  ]);
  expect((await result).map((change) => change.path)).toEqual([
    source.path,
    proof.path,
  ]);
  expect(heard[1]).toContain('fails without your fix');
});

test('an empty answer costs one turn, not the issue', async () => {
  const { result, heard } = talk([
    '',
    JSON.stringify({ read: path }),
    JSON.stringify({ edits: [edit] }),
  ]);
  expect(await result).toHaveLength(1);
  expect(heard[1]).toContain('Your answer was empty.');
});

test('a long file is read in sections and edited as a whole', async () => {
  const content = `${'x'.repeat(99)}\n`.repeat(400);
  const long = `${content}hello`;
  const { result, heard } = talk(
    [
      JSON.stringify({ read: path }),
      JSON.stringify({ read: path, from: 321 }),
      JSON.stringify({ edits: [edit] }),
    ],
    long
  );
  expect((await result)[0]?.content).toBe(`${content}world`);
  expect(heard[1]).toContain('lines 1 to 160 of 401');
  expect(heard[1]).toContain(`{"read":"${path}","from":161}`);
  expect(heard[2]).toContain('lines 321 to 401 of 401.\n');
});

test('a skipped issue goes to triage and the last turns ask for edits', async () => {
  const skipped = talk(['{"skip":"needs ::error:: a\\nreplay"}']);
  await expect(skipped.result).rejects.toThrow('Skipped: needs error a replay');
  const idle = talk([]);
  await expect(idle.result).rejects.toBeInstanceOf(InvalidProposal);
  expect(idle.heard).toHaveLength(35);
  expect(idle.heard.at(-1)).toContain(
    '1 turns left. Send your edits and their test now.'
  );
});

test('old file text leaves the conversation before it outgrows the model', () => {
  const say = (role: Message['role'], size: number): Message => ({
    role,
    content: 'x'.repeat(size),
  });
  const messages = [
    say('system', 10),
    say('user', 10),
    say('assistant', 300),
    say('user', 500),
    say('assistant', 20),
    say('user', 60),
  ];
  const kept = recent(messages, 150);
  expect(kept.map(({ role }) => role)).toEqual(messages.map((m) => m.role));
  expect(kept.map(({ content }) => content.length)).toEqual([
    10, 10, 200, 47, 20, 60,
  ]);
  expect(recent(messages)).toEqual(messages);
});

test('log lines cannot start a workflow command', () => {
  expect(plain('::add-mask::x\n##[group]y')).toBe(' add-mask x [group]y');
});

test('an issue about a file the worker may not edit stays queued', () => {
  const at = (file: string) => ({
    ...issue,
    title: `Code scanning js/redos at ${file}`,
  });
  expect(inReach(at('platform/build/vite/src/a.ts'), rules.allow)).toBeFalse();
  expect(inReach(at('platform/ui/src/a.ts'), rules.allow)).toBeTrue();
  expect(inReach(issue, rules.allow)).toBeTrue();
});

test('search, inspect and replace exact text', async () => {
  const answers = [{ find: 'example' }, { read: path }, { edits: [edit] }];
  const result = await propose(
    issue,
    {
      files: new Set([path]),
      read: () => 'hello!',
      search: () => [],
      note: () => undefined,
      run: () => '',
      tidy: (changes) => changes,
      notes: [],
      expired: () => false,
    },
    async () => JSON.stringify(answers.shift()),
    rules
  );
  expect(result).toEqual([{ path, content: 'world!' }]);
});

test('reject traversal, governance, unread and ambiguous edits', () => {
  const files = new Set([path]);
  for (const target of [
    'product/../secret.ts',
    '.github/workflows/a.ts',
    'platform/build/a.ts',
    path,
  ])
    expect(() =>
      edits([{ ...edit, path: target }], new Map(), files, rules)
    ).toThrow();
  expect(() =>
    edits([edit], new Map([[path, 'hello hello']]), files, rules)
  ).toThrow();
  expect(
    edits(
      [{ path: 'docs/example.md', before: '', after: 'test' }],
      new Map(),
      files,
      rules
    )
  ).toHaveLength(1);
});

test('an exhausted repair tells the next worker about rejected read-only edits', async () => {
  const { result } = talk([
    JSON.stringify({ edits: [{ ...edit, path: 'platform/build/a.ts' }] }),
  ]);
  await expect(result).rejects.toThrow(
    'Earlier edits required read-only files'
  );
});

test('a failed validation returns feedback and only the corrected draft can publish', async () => {
  const { result, heard, notes } = talk(
    [
      JSON.stringify({ read: path }),
      JSON.stringify({ edits: [edit] }),
      JSON.stringify({
        edits: [{ path, before: 'world', after: 'corrected' }],
      }),
    ],
    'hello!',
    true
  );
  expect(await result).toEqual([{ path, content: 'corrected!' }]);
  expect(heard[2]).toContain('test failed on line 8');
  expect(notes.join(' ')).not.toContain('test failed on line 8');
});
