import { expect, test } from 'bun:test';
import { propose } from '../adapters/agent/agent';
import { clip, containerArgs, sandbox } from '../adapters/docker/sandbox';
import { workspace } from '../adapters/docker/workspace';
import type { WorkItem } from '../domain/work';

const path = 'product/play/example/tests/a.test.ts';
const issue: WorkItem = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
};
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

test('commands run without network, secrets or a writable history', () => {
  const args = containerArgs(settings, 'bun test', 60);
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

test('checks see exactly the kept edits, and the first failure is returned', async () => {
  const events: string[] = [];
  const files = {
    reset: () => events.push('reset'),
    write: (file: string) => events.push(`write ${file}`),
    read: () => 'tidy',
  };
  const checked = (fail: string) =>
    workspace(files, (command) => {
      events.push(command);
      return { ok: !command.includes(fail), text: 'details' };
    });
  const changes = [{ path, content: 'x' }];
  expect(await checked('none').check(changes)).toBeUndefined();
  expect(events).toEqual([
    'reset',
    `write ${path}`,
    'bun agent check',
    `bun agent check --tests --path '${path}'`,
  ]);
  expect(await checked('--tests').check(changes)).toContain('failed:\ndetails');
  events.length = 0;
  expect(await checked('none').run(changes, 'ls')).toBe('details');
  expect(events).toEqual(['reset', `write ${path}`, 'ls']);
  expect(await checked('none').tidy(changes)).toEqual([
    { path, content: 'tidy' },
  ]);
  expect(events.at(-1)).toBe(`node_modules/.bin/biome check --write '${path}'`);
});
