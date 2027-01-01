import { expect, test } from 'bun:test';
import { clip, containerArgs, sandbox } from '../src/container';
import { workspace } from '../src/workspace';

const path = 'product/play/example/tests/a.test.ts';
const settings = {
  image: 'box',
  root: '/repo',
  user: '1:1',
  path: '/tools/bin:/usr/bin',
  readOnly: ['/tools'],
};
const config = {
  format: (paths: readonly string[]) =>
    paths.length > 0 ? `format ${paths.join(' ')}` : undefined,
};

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

test('optional commands and formatting use the drafted changes', async () => {
  const events: string[] = [];
  const files = {
    reset: () => events.push('reset'),
    write: (file: string) => events.push(`write ${file}`),
    read: () => 'tidy',
  };
  const checked = (fail: string) =>
    workspace(
      files,
      (command) => {
        events.push(command);
        return { ok: !command.includes(fail), text: 'details' };
      },
      config
    );
  const changes = [{ path, content: 'x' }];
  events.length = 0;
  expect(await checked('none').run(changes, 'ls')).toBe('details');
  expect(events).toEqual(['reset', `write ${path}`, 'ls']);
  expect(await checked('none').tidy(changes)).toEqual([
    { path, content: 'tidy' },
  ]);
  expect(events.at(-1)).toBe(`format ${path}`);
  events.length = 0;
  expect(await checked('none').tidy([])).toEqual([]);
  expect(events).toEqual(['reset']);
});

test('a failed formatter or regression check blocks publication', async () => {
  const files = { reset() {}, write() {}, read: () => 'formatted' };
  for (const failure of ['format', 'validate']) {
    const desk = workspace(
      files,
      (command) => ({ ok: command !== failure, text: 'failed ' + command }),
      {
        format: () => 'format',
        validate: () => 'validate',
      }
    );
    await expect(desk.tidy([{ path, content: 'draft' }])).rejects.toThrow(
      'failed ' + failure
    );
  }
});
