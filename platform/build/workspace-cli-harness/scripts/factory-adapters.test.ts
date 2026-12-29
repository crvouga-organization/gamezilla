import { expect, test } from 'bun:test';
import { Unavailable } from './factory-availability';
import { commands } from './factory-command';
import { InvalidProposal } from './factory-core';
import { eligible, github } from './factory-github';
import { inference } from './factory-inference';

const issue = {
  number: 12,
  title: 'Fix',
  body: 'Example',
  state: 'open',
  labels: [{ name: 'agent-ready' }],
};
const settings = {
  protocol: 'ollama',
  endpoint: 'https://example.test/chat',
  model: 'local',
  token: undefined,
};
function offline(): never {
  throw new Error('unexpected effect');
}

test('invalid providers fail closed without a fallback', () => {
  expect(() =>
    inference({ ...settings, protocol: 'unknown' }, offline)
  ).toThrow('protocol');
  expect(() =>
    inference({ ...settings, endpoint: undefined }, offline)
  ).toThrow('Missing');
});
test('the endpoint needs HTTPS and carries no credentials', () => {
  for (const target of [
    'http://example.test/chat',
    'https://user:secret@example.test/chat',
    'https://example.test/chat?key=secret',
  ])
    expect(() => inference({ ...settings, endpoint: target }, offline)).toThrow(
      'HTTPS'
    );
});
test('an outage keeps the issue queued, a refusal sends it to triage and a strange reply fails the run', async () => {
  const ask = (reply: () => Response) =>
    inference(settings, async () => reply())([]);
  for (const status of [408, 429, 500, 503])
    await expect(
      ask(() => new Response(null, { status }))
    ).rejects.toBeInstanceOf(Unavailable);
  for (const status of [400, 413])
    await expect(
      ask(() => new Response(null, { status }))
    ).rejects.toBeInstanceOf(InvalidProposal);
  for (const content of ['', null])
    expect(await ask(() => Response.json({ message: { content } }))).toBe('');
  for (const reply of [{}, { message: null }, { message: { content: 1 } }])
    await expect(ask(() => Response.json(reply))).rejects.toThrow('shape');
  await expect(ask(() => new Response(null, { status: 401 }))).rejects.toThrow(
    'HTTP 401'
  );
});
test('GitHub outages wait for the next sweep and rejected requests fail', () => {
  const failing = (stderr: string) =>
    commands(() => ({ status: 1, stdout: '', stderr }));
  expect(() => failing('HTTP 502')('gh', ['api'])).toThrow(Unavailable);
  expect(() => failing('HTTP 403 rate limit')('gh', ['api'])).toThrow(
    Unavailable
  );
  expect(() => failing('HTTP 401')('gh', ['api'])).toThrow('credentials');
});
test('the queue takes broken CI first and leaves failing objectives for last', () => {
  const labels = (...names: string[]) =>
    ['agent-ready', ...names].map((name) => ({ name }));
  const issues = [
    { ...issue, number: 1, labels: labels('slo-failure') },
    { ...issue, number: 2, labels: labels('security-alert') },
    { ...issue, number: 3, labels: labels('bug-report') },
    { ...issue, number: 4, labels: labels('ci-failure') },
    { ...issue, number: 5, labels: labels('ci-failure') },
  ];
  const hub = github(() => JSON.stringify([issues]), 'owner/repo');
  expect(hub.queue.list()).toMatchObject(
    [4, 5, 3, 2, 1].map((number) => ({ number, ready: true }))
  );
});
test('a branch named after the issue counts as work in progress', () => {
  const on = (ref: string) => eligible(issue, [{ body: '', head: { ref } }]);
  for (const ref of [
    'fix-issue-12',
    't3/fix-issue-12-tabs',
    'factory/issue-12',
  ])
    expect(on(ref)).toBeFalse();
  expect(on('t3/fix-issue-123-tabs')).toBeTrue();
});
test('an issue without the ready label is never taken (regression: factory-dispatches-owner-only-planetscale-issues)', () => {
  const insight = { ...issue, labels: [{ name: 'planetscale-insight' }] };
  expect(eligible(insight, [])).toBeFalse();
  expect(
    eligible(
      { ...insight, labels: [...insight.labels, { name: 'agent-ready' }] },
      []
    )
  ).toBeTrue();
});
