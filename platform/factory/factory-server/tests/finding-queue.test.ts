import { expect, test } from 'bun:test';
import { assign, priority } from '../src/assign';
import { type Api, eligible, type Issue } from '../src/github';

const now = Date.parse('2026-12-01T00:00:00Z');
const source = 'source:exploratory-testing';
const replay = 'reproduction:confirmed';
const unknown = 'finding:unconfirmed';
function report(...labels: string[]): Issue {
  return {
    number: 18,
    state: 'open',
    title: 'An invariant failed',
    body: 'Recording',
    created_at: new Date(now).toISOString(),
    labels: labels.map((name) => ({ name })),
    assignees: [],
  };
}
test('a confirmed reproduction enters the queue before its cause is known', async () => {
  const finding = report(source, replay, unknown, 'priority:p0');
  const ci = { ...report('ci-failure'), number: 17 };
  const api: Api = async (path) => {
    if (path.includes('labels=finding:unconfirmed')) return [finding];
    if (path.includes('labels=ci-failure')) return [ci];
    if (path === 'issues/18') return finding;
    return [];
  };
  expect(priority(finding, now)).toBeLessThan(priority(ci, now));
  expect((await assign(api, '33', now, 1)).selected).toEqual([18]);
});
test('the queue respects ownership, classification and reproduction status', () => {
  expect(eligible(report(source, unknown))).toBeFalse();
  expect(eligible(report(replay, unknown))).toBeFalse();
  expect(
    eligible(report(source, replay, 'finding:invalid-invariant'))
  ).toBeFalse();
  for (const block of [
    'exploratory:self-test',
    'triage',
    'needs-human',
    'do-not-merge',
  ]) {
    expect(eligible(report(source, replay, unknown, block))).toBeFalse();
  }
  expect(
    eligible({
      ...report(source, replay, unknown),
      assignees: [{ login: 'owner' }],
    })
  ).toBeFalse();
});
test('a reproduction that stops failing before the lease is not claimed', async () => {
  const api: Api = async (path, body) => {
    expect(body).toBeUndefined();
    if (path.includes('labels=finding:unconfirmed'))
      return [report(source, replay, unknown)];
    if (path === 'issues/18')
      return report(source, unknown, 'reproduction:failed');
    return [];
  };
  expect((await assign(api, '33', now, 1)).selected).toEqual([]);
});
