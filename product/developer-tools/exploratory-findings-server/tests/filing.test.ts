import { describe, expect, test } from 'bun:test';
import { filingSummary } from '../src/file-findings';
import { MAX_NEW_PER_RUN, MAX_OPEN } from '../src/filing-plan';
import { applyChanges } from '../src/issue-tracker';
import { file, findingsIn } from './filing';
import { memoryTracker } from './memory-tracker';
import type { FindingOptions } from './purse-fixture';
import { purseFinding, SHA } from './purse-fixture';

const NOW = '2026-12-01T10:30:00.000Z';
const tracker = () => memoryTracker(() => NOW);

function onTarget(at: number, options: FindingOptions = {}) {
  return purseFinding({ ...options, id: `services/purse-${String(at)}` });
}

test('one defect is one issue, however often and wherever it is found', async () => {
  const issues = tracker();
  const finding = await purseFinding();
  const first = await file(issues, [finding, finding, finding]);
  const again = await file(issues, [finding]);
  expect(first.created).toEqual([1]);
  expect(again.created).toEqual([]);
  expect(issues.all()).toHaveLength(1);
  expect(issues.get(1).body).toContain('replay --issue 1`');
});

test('different defects on one target stay different issues', async () => {
  const issues = tracker();
  await file(issues, [
    await purseFinding(),
    await purseFinding({ message: 'the purse has a hole' }),
  ]);
  expect(issues.all()).toHaveLength(2);
});

test('later sightings update the counts, at a bounded rate', async () => {
  const issues = tracker();
  const finding = await purseFinding();
  await file(issues, [finding]);
  const seen = (lastSeen: string, occurrences: number, runs: number) => ({
    sightings: {
      [finding.fingerprint]: { occurrences, runs, lastSeen, lastSha: SHA },
    },
  });
  const soon = await file(issues, [], seen('2026-12-01T11:00:00.000Z', 9, 2));
  expect(soon.changed).toEqual([]);
  const later = await file(issues, [], seen('2026-12-01T17:00:00.000Z', 90, 9));
  expect(later.changed).toEqual([1]);
  const [tracked] = await findingsIn(issues);
  expect(tracked?.record).toMatchObject({
    occurrences: 90,
    runs: 9,
    lastSeen: '2026-12-01T17:00:00.000Z',
    discovery: { at: '2026-12-01T10:00:00.000Z' },
  });
});

describe('the queue is never flooded', () => {
  test('one run files the most severe findings and keeps the rest', async () => {
    const issues = tracker();
    const found = await Promise.all(
      Array.from({ length: 9 }, (_, at) =>
        onTarget(at, { severity: at === 8 ? 'critical' : 'low' })
      )
    );
    const { created, held } = await file(issues, found);
    expect(created).toHaveLength(MAX_NEW_PER_RUN);
    expect(held).toHaveLength(9 - MAX_NEW_PER_RUN);
    expect(issues.get(1).title).toStartWith('services/purse-8 ');
  });

  test('open findings are capped', async () => {
    const issues = tracker();
    const found = await Promise.all(
      Array.from({ length: MAX_OPEN + 4 }, (_, at) => onTarget(at))
    );
    for (let round = 0; round < 6; round++) await file(issues, found);
    expect(issues.all()).toHaveLength(MAX_OPEN);
  });

  test('one target cannot take every slot', async () => {
    const issues = tracker();
    const found = await Promise.all(
      ['a hole', 'a tear', 'a leak'].map((flaw) =>
        purseFinding({ message: `the purse has ${flaw}` })
      )
    );
    const { created, held } = await file(issues, found);
    expect(created).toHaveLength(2);
    expect(held).toHaveLength(1);
  });

  test('a finding that does not reproduce waits until another run sees it', async () => {
    const issues = tracker();
    const finding = await purseFinding();
    const flaky = {
      ...finding,
      report: {
        ...finding.report,
        confirmation: { attempts: 3, reproduced: 0 },
      },
    };
    const once = await file(issues, [flaky]);
    expect(once.created).toEqual([]);
    const twice = await file(issues, [flaky], {
      sightings: {
        [finding.fingerprint]: {
          occurrences: 2,
          runs: 2,
          lastSeen: NOW,
          lastSha: SHA,
        },
      },
    });
    expect(twice.created).toEqual([1]);
  });
});

test('runs that file at the same moment leave one open issue per defect', async () => {
  const issues = tracker();
  const finding = await purseFinding();
  const other = await purseFinding({ message: 'the purse has a hole' });
  await Promise.all([
    file(issues, [finding, other]),
    file(issues, [finding]),
    file(issues, [finding]),
  ]);
  expect(issues.all().length).toBeGreaterThan(2);

  const next = await file(issues, [finding, other]);
  expect(next.created).toEqual([]);
  const states = Map.groupBy(issues.all(), ({ state }) => state);
  expect(states.get('open')).toHaveLength(2);
  for (const { labels } of states.get('closed') ?? []) {
    expect(labels).toContain('source:exploratory-testing');
    expect(labels).toContain('finding:duplicate');
    expect(labels).toContain('resolution:duplicate');
    expect(labels).not.toContain('finding:unconfirmed');
  }
  expect((await file(issues, [finding, other])).changed).toEqual([]);
});

test('a self-test and the real queue never mix', async () => {
  const issues = tracker();
  const real = await purseFinding();
  const synthetic = await purseFinding({
    message: 'the purse is a self-test',
    synthetic: true,
  });
  const run = await file(issues, [real, synthetic]);
  expect(run.created).toEqual([1]);
  expect(run.ignored.join()).toContain('1 synthetic findings');
  const selfTest = await file(issues, [real, synthetic], { selfTest: true });
  expect(selfTest.created).toEqual([2]);
  expect(issues.get(2).labels).toContain('invalid');
  expect(issues.get(2).labels).toContain('exploratory:self-test');
  expect(issues.get(1).labels).not.toContain('exploratory:self-test');
  expect(issues.get(2).title).toStartWith('Self-test: ');
  expect(issues.get(2).body).toStartWith('**This is a self-test.**');
  expect(issues.get(1).title + issues.get(1).body).not.toMatch(/self-test/i);
});

test('a run waits until GitHub lists what it created, or says that it does not', async () => {
  const issues = tracker();
  const asked: (readonly number[])[] = [];
  const slow = {
    ...issues,
    untilListed: async (numbers: readonly number[]) => {
      asked.push(numbers);
      return false;
    },
  };
  const finding = await purseFinding();
  const first = await file(slow, [finding]);
  expect(asked).toEqual([[1]]);
  expect(first.unlisted).toEqual([1]);
  expect(filingSummary(first)).toContain('GitHub does not list #1 yet');
  const second = await file(slow, [finding]);
  expect(asked).toHaveLength(1);
  expect(filingSummary(second)).not.toContain('does not list');
});

test('an issue someone else changed meanwhile is left for the next run', async () => {
  const issues = tracker();
  await file(issues, [await purseFinding()]);
  const before = await issues.list();
  issues.edit(1, { labels: [...issues.get(1).labels, 'claimed'] });
  const { changed, skipped } = await applyChanges(issues, before, [
    { number: 1, why: 'test', body: 'overwritten' },
  ]);
  expect({ changed, skipped }).toEqual({ changed: [], skipped: [1] });
  expect(issues.get(1).labels).toContain('claimed');
  expect(issues.get(1).body).not.toBe('overwritten');
});
