import { expect, test } from 'bun:test';
import { propose } from './factory-agent';
import {
  type Factory,
  InvalidProposal,
  prepare,
  publish,
  type Task,
} from './factory-core';
import { parseOutcome } from './factory-outcome';
import { boxArgs, clip, sandbox } from './factory-sandbox';
import { workspace } from './factory-workspace';

const path = 'product/play/example/tests/a.test.ts';
const issue: Task = {
  number: 12,
  title: 'Fix',
  body: 'Example',
  ready: true,
  close: true,
};
const base = 'a'.repeat(40);
const settings = {
  image: 'box',
  root: '/repo',
  user: '1:1',
  path: '/tools/bin:/usr/bin',
  readOnly: ['/tools'],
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
    },
    async (messages) => {
      heard.push(messages.at(-1)?.content ?? '');
      return left.shift() ?? '{}';
    }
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
    ['bad', 'bad', 'bad', 'bad']
  );
  await expect(result).rejects.toThrow('Checks failed 4 times');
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

function factory(work: Factory['work'], calls: string[]): Factory {
  const forbidden = (name: string) => () => {
    calls.push(name);
    return undefined;
  };
  return {
    paused: () => false,
    key: () => 'key',
    revision: () => base,
    queue: {
      list: () => [issue],
      get: () => issue,
      done: forbidden('done'),
      triage: (_, reason) => calls.push(`triage ${reason}`),
    },
    reviews: {
      snapshot: () => () => ({ covered: false }),
      mark: forbidden('mark'),
      publish: () => {
        calls.push('publish');
        return 7;
      },
    },
    storage: {
      existing: () => undefined,
      save: () => {
        calls.push('save');
        return 'saved';
      },
    },
    select: (tasks) => tasks[0],
    work,
    validate: (changes) => {
      if (changes.some((c) => c.path.startsWith('.')))
        throw new InvalidProposal('Invalid changes');
    },
    report: () => undefined,
  };
}

test('the job that runs the model writes nothing, and the publishing job checks the result again', async () => {
  const calls: string[] = [];
  const good = factory(async () => [{ path, content: 'x' }], calls);
  const outcome = parseOutcome(JSON.stringify(await prepare(good)));
  expect(outcome.kind).toBe('proposal');
  expect(calls).toEqual([]);
  expect(await publish(good, outcome)).toBeUndefined();
  expect(calls).toEqual(['save', 'publish', 'mark', 'done']);
  calls.length = 0;
  const forged = parseOutcome(
    JSON.stringify({
      ...outcome,
      changes: [{ path: '.github/workflows/x.yml', content: 'x' }],
    })
  );
  expect(await publish(good, forged)).toBe('Invalid changes');
  expect(calls).toEqual(['triage Invalid changes', 'done']);
});

test('a monitor rewriting the issue text mid-work does not throw the result away', async () => {
  const calls: string[] = [];
  const steady = factory(async () => [{ path, content: 'x' }], calls);
  const outcome = await prepare({ ...steady, key: (task) => `${task.body}` });
  const rewritten = {
    ...steady,
    key: (task: Task) => `${task.body}`,
    queue: { ...steady.queue, get: () => ({ ...issue, body: 'New numbers' }) },
  };
  expect(await publish(rewritten, outcome)).toBeUndefined();
  expect(calls).toEqual(['save', 'publish', 'mark', 'done']);
  calls.length = 0;
  const forged = { ...outcome, job: { task: issue, base, key: 'other' } };
  expect(
    await publish(rewritten, { ...forged, kind: 'saved' })
  ).toBeUndefined();
  expect(calls).toEqual([]);
});

test('a give-up reaches the issue with its reason', async () => {
  const calls: string[] = [];
  const stuck = factory(async () => {
    throw new InvalidProposal('Checks failed 3 times');
  }, calls);
  const outcome = await prepare(stuck);
  expect(calls).toEqual([]);
  expect(await publish(stuck, outcome)).toBe('Checks failed 3 times');
  expect(calls).toEqual(['triage Checks failed 3 times', 'done']);
});

test('a worker result in an unknown shape is refused', () => {
  const job = { task: issue, base, key: 'key' };
  for (const bad of [
    {},
    { kind: 'proposal', job, changes: 'x' },
    { kind: 'proposal', job: { ...job, base: 'main' }, changes: [] },
    { kind: 'triage', job: { ...job, task: { ...issue, number: '1' } } },
    { kind: 'proposal', job, changes: [{ path: 1, content: 'x' }] },
  ])
    expect(() => parseOutcome(JSON.stringify(bad))).toThrow('unknown shape');
  expect(parseOutcome('{"kind":"idle"}')).toEqual({ kind: 'idle' });
});

test('commands run without network, secrets or a writable history', () => {
  const args = boxArgs(settings, 'bun test', 60);
  expect(args).toContain('--network=none');
  expect(args).toContain('--volume=/repo/.git:/repo/.git:ro');
  expect(args).toContain('--volume=/tools:/tools:ro');
  expect(args.filter((arg) => arg.startsWith('--env='))).toEqual([
    '--env=HOME=/tmp',
    '--env=CI=true',
    '--env=PATH=/tools/bin:/usr/bin',
  ]);
  expect(args.slice(-6)).toEqual([
    'timeout',
    '--kill-after=5',
    '60',
    'bash',
    '-c',
    'bun test',
  ]);
});

test('a slow or failing command is reported, and long output keeps its end', () => {
  const box = (status: number | null) =>
    sandbox(() => ({ status, stdout: 'out', stderr: 'err' }), settings);
  expect(box(0)('x', 5)).toEqual({ ok: true, text: 'outerr' });
  expect(box(1)('x', 5).ok).toBe(false);
  expect(box(124)('x', 5).text).toContain('Stopped after 5 s.');
  const long = clip(`${'a'.repeat(9000)}END`, 100);
  expect(long).toEndWith('END');
  expect(long.length).toBeLessThan(200);
});

test('checks see exactly the kept edits, and the first failure is returned', () => {
  const events: string[] = [];
  const files = {
    reset: () => events.push('reset'),
    write: (file: string) => events.push(`write ${file}`),
    read: () => 'tidy',
  };
  const bench = (fail: string) =>
    workspace(files, (command) => {
      events.push(command);
      return { ok: !command.includes(fail), text: 'details' };
    });
  const changes = [{ path, content: 'x' }];
  expect(bench('none').check(changes)).toBeUndefined();
  expect(events).toEqual([
    'reset',
    `write ${path}`,
    'bun agent check',
    `bun agent check --tests --path '${path}'`,
  ]);
  expect(bench('--tests').check(changes)).toContain('failed:\ndetails');
  events.length = 0;
  expect(bench('none').run(changes, 'ls')).toBe('details');
  expect(events).toEqual(['reset', `write ${path}`, 'ls']);
  expect(bench('none').tidy(changes)).toEqual([{ path, content: 'tidy' }]);
  expect(events.at(-1)).toBe(`node_modules/.bin/biome check --write '${path}'`);
});
