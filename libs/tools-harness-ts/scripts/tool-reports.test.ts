import { expect, test } from 'bun:test';
import { reportResult } from './tool-output';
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

test('report operations return redacted data without browser views', () => {
  for (const create of [feedback, stats, dependencies, billing]) {
    expect(create()).not.toHaveProperty('view');
  }
  const result = reportResult(
    'token=private https://user:private@example.test "password":"private"'
  );
  expect(result).not.toHaveProperty('html');
  expect(result.data).not.toContain('private');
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
  await expect(feedback().execute(data({ id: '../bad' }))).rejects.toThrow(
    'ID'
  );
  await expect(stats().execute(data({ days: '300' }))).rejects.toThrow(
    '30 days'
  );
  await expect(
    billing().execute(data({ from: '2026-05-01', until: '2026-04-01' }))
  ).rejects.toThrow('dates');
  await expect(dependencies().execute(data({ pkg: '--all' }))).rejects.toThrow(
    'package'
  );
});
