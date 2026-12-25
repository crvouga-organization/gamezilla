import { expect, test } from 'bun:test';
import { renderToolDocument } from '@platform/ui-tools-server/setup';
import { reportPage } from './tool-output';
import { traceArgs } from './tool-traces';
import billing from './tools/billing';
import dependencies from './tools/dependencies';
import feedback from './tools/feedback';
import stats from './tools/stats';

function data(args: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(args)) form.set(key, value);
  return form;
}

test('reports use native forms and prevent markup and credential disclosure', () => {
  for (const create of [feedback, stats, dependencies, billing]) {
    const html = renderToolDocument({ title: '', message: create().view() });
    expect(html).toContain('<button');
    expect(html).not.toContain('<script');
  }
  const html = renderToolDocument({
    title: '',
    message: reportPage(
      '<img> token=private https://user:private@example.test "password":"private"'
    ).content,
  });
  expect(html).not.toContain('private');
  expect(html).toContain('&lt;img&gt;');
});

test('untrusted parameters cannot select programs or insert options', async () => {
  expect(() => traceArgs(data({ operation: '--help' }))).toThrow();
  expect(() =>
    traceArgs(data({ operation: 'find', identifier: '--source' }))
  ).toThrow();
  expect(
    traceArgs(
      data({ operation: 'person', identifier: 'Sam Adams', time: '1pm MST' })
    )
  ).toEqual(['person', '--name', 'Sam Adams', '--at', '1pm MST']);
  await expect(feedback().submit(data({ id: '../bad' }))).rejects.toThrow('ID');
  await expect(stats().submit(data({ days: '300' }))).rejects.toThrow(
    '30 days'
  );
  await expect(
    billing().submit(data({ from: '2026-05-01', until: '2026-04-01' }))
  ).rejects.toThrow('dates');
  await expect(dependencies().submit(data({ pkg: '--all' }))).rejects.toThrow(
    'package'
  );
});
