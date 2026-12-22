import { expect, test } from 'bun:test';
import type { ComparedFinding } from '../src/finding-record';
import { applyChanges } from '../src/issue-tracker';
import { reclassify } from '../src/reclassify';
import { file, findingsIn } from './filing';
import { memoryTracker } from './memory-tracker';
import { purseFinding, SHA } from './purse-fixture';

const tracker = () => memoryTracker(() => '2026-12-01T10:30:00.000Z');

async function trackedPurse() {
  const issues = tracker();
  const { fingerprint } = await purseFinding();
  await file(issues, [await purseFinding()]);
  const compared = (
    change: Partial<ComparedFinding> = {}
  ): ComparedFinding => ({
    fingerprint,
    at: '2026-12-02T03:00:00.000Z',
    sha: SHA,
    fidelity: 'localhost',
    verdict: 'reproduced',
    reason: 'purse.keeps-coins broke there too',
    attempts: 1,
    reproduced: 1,
    judgement: {
      finding: 'product-bug',
      reasons: ['A proven contract also breaks where nothing is simulated.'],
    },
    ...change,
  });
  return { issues, fingerprint, compared };
}

test('a proven contract that also breaks on the real stack is a product bug', async () => {
  const { issues, compared } = await trackedPurse();
  const { changed } = await file(issues, [], { comparisons: [compared()] });
  expect(changed).toEqual([1]);
  const { labels, body } = issues.get(1);
  expect(labels).toContain('finding:product-bug');
  expect(labels).toContain('bug');
  expect(labels).not.toContain('finding:unconfirmed');
  expect(labels).toContain('fidelity:in-process');
  expect(body).toContain('| Compared at localhost | `reproduced` on');
  const [tracked] = await findingsIn(issues);
  expect(tracked?.record).toMatchObject({
    comparison: { verdict: 'reproduced', fidelity: 'localhost' },
    discovery: { fidelity: 'in-process' },
    reproduction: 'confirmed',
  });
  expect(tracked?.record.attempts.at(-1)).toMatchObject({
    fidelity: 'localhost',
    attempts: 1,
    reproduced: 1,
    by: 'Exploratory Testing',
  });
});

test('the reproduction stays the one at the fidelity it was discovered at', async () => {
  const { issues, compared } = await trackedPurse();
  const before = issues
    .get(1)
    .body.split('\n')
    .find((line) => line.startsWith('| Reproduction '));
  await file(issues, [], {
    comparisons: [compared({ verdict: 'differs', attempts: 2, reproduced: 0 })],
  });
  expect(before).toContain('`in-process`');
  expect(issues.get(1).body).toContain(String(before));
});

test('a comparison that was never played is kept, but is no attempt and no evidence', async () => {
  const { issues, compared } = await trackedPurse();
  await file(issues, [], {
    comparisons: [
      compared({
        verdict: 'unsupported',
        reason: 'leave is not possible there',
        attempts: 0,
        reproduced: 0,
        judgement: null,
      }),
    ],
  });
  const [tracked] = await findingsIn(issues);
  expect(tracked?.record.comparison?.verdict).toBe('unsupported');
  expect(tracked?.record.attempts).toHaveLength(1);
  expect(tracked?.record.history).toHaveLength(1);
  expect(issues.get(1).labels).toContain('finding:unconfirmed');
});

test('a comparison never overrules what somebody has already decided', async () => {
  const { issues, compared } = await trackedPurse();
  const [before] = await findingsIn(issues);
  if (before === undefined) throw new Error('the purse finding was not filed');
  const decision = reclassify(
    before,
    {
      finding: 'simulator-bug',
      reason:
        'The simulated purse rounds coins, which the real one never does.',
      basis: null,
      intended: false,
    },
    { sha: SHA, time: '2026-12-01T20:00:00.000Z', by: 'an agent' }
  );
  await applyChanges(issues, issues.all(), [decision]);
  await file(issues, [], { comparisons: [compared()] });
  const [after] = await findingsIn(issues);
  expect(issues.get(1).labels).toContain('finding:simulator-bug');
  expect(issues.get(1).labels).not.toContain('bug');
  expect(after?.record.history.at(-1)?.by).toBe('an agent');
  expect(after?.record.comparison?.verdict).toBe('reproduced');
});

test('new counts and a comparison from one run both end up on the issue', async () => {
  const { issues, fingerprint, compared } = await trackedPurse();
  await file(issues, [], {
    comparisons: [compared()],
    sightings: {
      [fingerprint]: {
        occurrences: 90,
        runs: 9,
        lastSeen: '2026-12-02T03:00:00.000Z',
        lastSha: SHA,
      },
    },
  });
  const [tracked] = await findingsIn(issues);
  expect(tracked?.record).toMatchObject({
    occurrences: 90,
    comparison: { verdict: 'reproduced' },
  });
});

test('publishing the same comparison again, or for a closed issue, changes nothing', async () => {
  const { issues, compared } = await trackedPurse();
  await file(issues, [], { comparisons: [compared()] });
  const again = await file(issues, [], { comparisons: [compared()] });
  expect(again.changed).toEqual([]);
  issues.edit(1, { state: 'closed', closedAt: '2026-12-02T04:00:00.000Z' });
  const closed = await file(issues, [], {
    comparisons: [compared({ at: '2026-12-03T03:00:00.000Z' })],
  });
  expect(closed.changed).toEqual([]);
});
