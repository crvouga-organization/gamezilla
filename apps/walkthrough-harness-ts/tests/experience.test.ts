import { expect, test } from 'bun:test';
import { flagship } from '@pkgs/experience-harness-ts/catalog';
import {
  manifest,
  scenario,
  type Version,
} from '@pkgs/experience-harness-ts/contracts';
import { select } from '@pkgs/experience-harness-ts/select';
import { changedFiles, compare } from '../src/compare';
import { coverage, discover } from '../src/coverage';
import { barrier, redact } from '../src/director';
import { alignment, grid } from '../src/media';
import { plans } from '../src/plans';

const mark = { first: 900, last: 5900, fallback: 200 };
const v: Version = {
  date: '2026-01-01',
  commit: 'a'.repeat(40),
  changed: [],
  revision: 'a'.repeat(12),
};
const specs = plans.map((p) => p.spec);
test('aligns independently started clips on one monotonic clock', () => {
  expect(alignment(mark, 0.4, 5.4, 1400).offset).toBeCloseTo(0.9);
  expect(alignment(mark, 0.6, 5.6, 1400).offset).toBeCloseTo(1.1);
  expect(alignment(mark, 0.4, 5.4, 1400).sync).toBe(true);
});
test('drift and missing calibration remain visible', () => {
  expect(alignment(mark, 0.4, 5.7, 1400).sync).toBe(false);
  expect(alignment(mark, null, 5.4, 1400).sync).toBe(false);
  expect(alignment(mark, 0.4, null, 1400).sync).toBe(false);
});
test('grid has space for every perspective', () => {
  expect([1, 2, 3, 4, 5, 8].map(grid)).toEqual([
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 2, rows: 2 },
    { columns: 3, rows: 2 },
    { columns: 3, rows: 3 },
  ]);
});
test('the barrier finishes the remaining perspectives after a failure', async () => {
  const completed: string[] = [];
  const slow = Promise.resolve().then(() => completed.push('B'));
  await expect(
    barrier([Promise.reject(Error('A failed')), slow])
  ).rejects.toThrow('A failed');
  expect(completed).toEqual(['B']);
});
test('diagnostics discard query strings and secret fields', () => {
  expect(redact('https://example.test/callback?code=private token=abcd')).toBe(
    'https://example.test/callback token [redacted]'
  );
});
test('each executable journey is unique, documented and well formed', () => {
  const seen = new Set<string>();
  for (const s of specs) {
    expect(scenario.parse(s)).toEqual(s);
    expect(seen.has(s.id)).toBe(false);
    seen.add(s.id);
    expect(s.outcomes.length).toBeGreaterThan(0);
    expect(new Set(s.actors.map((a) => a.id)).size).toBe(s.actors.length);
  }
});
test('change selection expands shared changes and ignores review CSS', () => {
  expect(
    select(specs, 'changed', [], ['pkgs/ui-root-client-ts/src/reset.css'])
  ).toHaveLength(specs.length);
  expect(
    select(specs, 'changed', [], ['apps/review-harness-ts/src/styles.css'])
  ).toHaveLength(0);
  expect(
    select(specs, 'changed', [], ['libs/friends-client-ts/src/view.tsx'])
  ).toContain(flagship);
  expect(
    select(specs, 'changed', [], ['libs/friends-client-ts/src/view.tsx']).length
  ).toBeLessThan(specs.length);
});
test('a typo must not silently skip requested recordings', () => {
  expect(() => select(specs, 'run', ['typo'], [])).toThrow();
  expect(() => select(specs, 'run', [], [])).toThrow();
  expect(select(specs, 'full', [], [])).toEqual([flagship]);
});
test('coverage keeps product gaps independent of recorded journeys', () => {
  const rows = discover(specs);
  expect(rows.some((r) => r.status === 'missing' && r.cases?.length)).toBe(
    true
  );
  expect(rows.find((r) => r.id === 'party-queue')?.status).toBe('unsupported');
  expect(
    rows.find((r) => r.source === 'specs/friends/friend-request-accept.feature')
      ?.related
  ).toContain('full');
  expect(coverage([flagship], [], v)[0]?.status).toBe('implemented');
});
test('version comparison joins semantic ids even with different times', () => {
  const s = {
    id: 'login',
    chapter: 'Accounts',
    action: 'Login',
    active: ['A'],
    start: 4,
    end: 6,
    expected: 'Signed in',
    checks: [],
    shots: [],
    passed: true,
  };
  const m = manifest.parse({
    schema: 1,
    run: 'run',
    started: '2026-01-01',
    version: v,
    scenario: flagship,
    status: 'failed',
    timeline: [s],
    duration: 8,
    media: [],
    diagnostics: [],
    traces: [],
  });
  const diff = compare(m, { ...m, timeline: [{ ...s, start: 3 }] });
  expect(diff.steps[0]).toMatchObject({
    id: 'login',
    before: 4,
    after: 3,
    expectedChanged: false,
  });
  expect(
    changedFiles(v, {
      ...v,
      revision: 'dirty',
      changed: ['libs/profile-client-ts/src/avatar.tsx'],
    })
  ).toEqual(['libs/profile-client-ts/src/avatar.tsx']);
  expect(manifest.safeParse({ ...m, schema: 2 }).success).toBe(false);
});
