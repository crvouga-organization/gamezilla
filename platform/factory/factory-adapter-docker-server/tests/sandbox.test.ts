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
  checks: (paths: readonly string[]) => [
    'check all',
    ...paths.map((file) => `check ${file}`),
  ],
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

test('checks see exactly the kept edits, and the first failure is returned', async () => {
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
  expect(await checked('none').check(changes)).toBeUndefined();
  expect(events).toEqual([
    'reset',
    `write ${path}`,
    'check all',
    `check ${path}`,
  ]);
  expect(await checked(`check ${path}`).check(changes)).toBe(
    `check ${path} failed:\ndetails`
  );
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
