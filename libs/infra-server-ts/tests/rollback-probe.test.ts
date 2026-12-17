import { expect, test } from 'bun:test';
import { healthy } from '@libs/infra-server-ts/rollback';

test('a failing probe says what answered, and sends the headers it was given', async () => {
  const url = 'https://app.test/api/health/ready';
  const sent: (string | null)[] = [];
  const lines: string[] = [];
  await expect(
    healthy(
      url,
      5000,
      { 'x-probe': 'candidate' },
      {
        send: async (_url, init) => {
          sent.push(new Headers(init.headers).get('x-probe'));
          return new Response('{"status":"fail"}', { status: 503 });
        },
        report: (line) => lines.push(line),
      }
    )
  ).resolves.toBe(false);
  expect(sent).toEqual(['candidate']);
  expect(lines).toEqual([`Probe ${url} answered 503: {"status":"fail"}`]);
});
