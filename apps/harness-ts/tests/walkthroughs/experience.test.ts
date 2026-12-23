import { expect, test } from 'bun:test';
import { barrier, redact } from '@libs/walkthrough-harness-ts/director';
import { flagship } from '@pkgs/experience-harness-ts/catalog';
import { square } from '@pkgs/experience-harness-ts/chess';
import { changedFiles, compare } from '@pkgs/experience-harness-ts/compare';
import {
  manifest,
  scenario,
  type Version,
} from '@pkgs/experience-harness-ts/contracts';
import { coverage, discover } from '@pkgs/experience-harness-ts/coverage';
import { alignment, grid } from '@pkgs/experience-harness-ts/media';
import { select } from '@pkgs/experience-harness-ts/select';
import { productPath } from '@pkgs/experience-harness-ts/version';
import { plans } from '../../scripts/walkthroughs/plans';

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
test('diagnostics redact serialized local session values in assertion errors', () => {
  const masked = redact(
    JSON.stringify({
      token: 'private',
      accessToken: 'also private',
      safe: 'ok',
    })
  );
  expect(redact(String.raw`{\"token\":\"private\"}`)).not.toContain('private');
  expect(JSON.parse(masked)).toEqual({
    token: '[redacted]',
    accessToken: '[redacted]',
    safe: 'ok',
  });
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
  const source = 'specs/games/shared-victories.feature';
  const incomplete = discover(specs.filter((s) => s.id !== 'shared-hearts'));
  expect(incomplete.find((r) => r.source === source)?.status).toBe('missing');
  expect(rows.find((r) => r.source === source)?.related).toContain(
    'shared-hearts'
  );
  expect(rows.filter((r) => r.status === 'missing' && r.cases?.length)).toEqual(
    []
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

test('the product fingerprint excludes recording and test-only infrastructure', () => {
  for (const path of [
    'apps/harness-ts/scripts/walkthroughs/play.ts',
    'libs/runtime-harness-ts/src/numberlink-authoring-journey.ts',
    'pkgs/experience-harness-ts/src/catalog.ts',
    'apps/review-harness-ts/src/styles.css',
  ])
    expect(productPath(path)).toBe(false);
  for (const path of [
    'libs/game-matchmaking-client-ts/src/multiplayer-room-game.ts',
    'libs/game-session-server-ts/src/multiplayer-room-server.ts',
    'pkgs/outbox-shared-ts/src/run-delivery.ts',
  ])
    expect(productPath(path)).toBe(true);
});
test('multiplayer selections retain the distinct independent, observer and device roles', () => {
  const selected = select(specs, 'multiplayer', [], []);
  for (const [id, actors] of [
    ['solo', 2],
    ['abort', 2],
    ['timeout', 2],
    ['draw', 2],
    ['rematch', 2],
    ['blocked-pool', 3],
    ['shared-pool', 3],
    ['logout-all', 3],
    ['full', 4],
    ['watchers', 4],
  ] as const) {
    const spec = selected.find((s) => s.id === id);
    expect(spec?.actors).toHaveLength(actors);
    expect(new Set(spec?.actors.map((a) => a.role)).size).toBe(actors);
  }
});
test('responsive recordings reuse device-independent journeys with distinct metadata', () => {
  for (const [id, device] of [
    ['solo', 'mobile'],
    ['live', 'mobile'],
    ['table-draw', 'tablet'],
  ] as const) {
    const base = plans.find((p) => p.spec.id === id);
    const responsive = plans.find((p) => p.spec.id === id + '-' + device);
    expect(responsive?.perform).toBe(base?.perform);
    expect(responsive?.spec.actors).toEqual(base?.spec.actors);
    expect(responsive?.spec).toMatchObject({ device, theme: 'dark' });
    expect(responsive?.spec.sources).toContain('runtime/device-layouts');
  }
});

test('recorded chess taps use the centre of the same square from either seat', () => {
  expect(square('a8', 'white')).toEqual({ xRatio: 1 / 16, yRatio: 1 / 16 });
  expect(square('a8', 'black')).toEqual({ xRatio: 15 / 16, yRatio: 15 / 16 });
  expect(square('d6', 'black')).toEqual(square('e3', 'white'));
});

test('profile changes select decisive and void matched games', () => {
  const affected = select(
    specs,
    'changed',
    [],
    ['libs/profile-client-ts/src/profile.tsx']
  );
  const ids = affected.map((s) => s.id);
  expect(ids).toContain('standings');
  expect(ids).toContain('void-result');
});
