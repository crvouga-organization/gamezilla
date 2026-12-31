import { expect, test } from 'bun:test';
import {
  matchmakingSides,
  monitoredGames,
} from '@product/app-shell-harness/matchmaking-health';
import { flagship } from '@product/experience-harness/catalog';
import { square } from '@product/experience-harness/chess';
import {
  manifest,
  scenario,
  type Version,
} from '@product/experience-harness/contracts';
import { alignment, grid } from '@product/experience-harness/media';
import { barrier, redact } from '@product/walkthrough-harness/director';
import { plans } from '../../scripts/walkthroughs/plans';
import {
  changedFiles,
  compare,
  productPath,
} from '../../scripts/walkthroughs/repository';
import {
  coverage,
  discover,
  select,
} from '../../scripts/walkthroughs/spec-coverage';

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
    select(specs, 'changed', [], ['platform/ui/ui-client/src/reset.css'])
  ).toHaveLength(specs.length);
  expect(
    select(specs, 'changed', [], ['apps/review-console/src/styles.css'])
  ).toHaveLength(0);
  expect(
    select(
      specs,
      'changed',
      [],
      ['product/friends/friends-client/src/view.tsx']
    )
  ).toContain(flagship);
  expect(
    select(
      specs,
      'changed',
      [],
      ['product/friends/friends-client/src/view.tsx']
    ).length
  ).toBeLessThan(specs.length);
});
test('changing the Study picker selects the chess practice recording', () => {
  const picker = 'product/games/chess/chess-puzzle-client/src/study-tools.tsx';
  const changed = select(specs, 'changed', [], [picker]);
  expect(changed.map((spec) => spec.id)).toContain('chess-practice');
});
test('the opening explorer feature and its lookup select the offline study walkthrough', () => {
  const feature = 'product/games/chess/specs/opening-explorer.feature';
  const lookup = 'product/games/chess/chess-study-client/src/opening-lookup.ts';
  expect(select(specs, 'run', [feature], []).map((s) => s.id)).toEqual([
    'opening-explorer',
  ]);
  expect(select(specs, 'changed', [], [lookup]).map((s) => s.id)).toContain(
    'opening-explorer'
  );
});
test('a typo must not silently skip requested recordings', () => {
  expect(() => select(specs, 'run', ['typo'], [])).toThrow();
  expect(() => select(specs, 'run', [], [])).toThrow();
  expect(select(specs, 'full', [], [])).toEqual([flagship]);
});
test('coverage keeps product gaps independent of recorded journeys', () => {
  const rows = discover(specs);
  const source = 'product/play/specs/shared-victories.feature';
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
    rows.find(
      (r) => r.source === 'product/friends/specs/friend-request-accept.feature'
    )?.related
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
      changed: ['product/profile/profile-client/src/avatar.tsx'],
    })
  ).toEqual(['product/profile/profile-client/src/avatar.tsx']);
  expect(manifest.safeParse({ ...m, schema: 2 }).success).toBe(false);
});

test('the product fingerprint excludes recording and test-only infrastructure', () => {
  for (const path of [
    'apps/developer-console/scripts/walkthroughs/play.ts',
    'product/app-shell/app-shell-harness/src/numberlink-authoring-journey.ts',
    'product/developer-tools/experience-harness/src/catalog.ts',
    'apps/review-console/src/styles.css',
  ])
    expect(productPath(path)).toBe(false);
  for (const path of [
    'product/play/game-matchmaking-client/src/multiplayer-room-game.ts',
    'product/play/game-session-server/src/multiplayer-room-server.ts',
    'platform/outbox/outbox-shared/src/run-delivery.ts',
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
    expect(responsive?.spec.sources).toContain('app-shell/device-layouts');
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
    ['product/profile/profile-client/src/profile.tsx']
  );
  expect(affected.map((s) => s.id)).toEqual(
    expect.arrayContaining(['standings', 'void-result'])
  );
});

test('each matchmaking check has a recording with one host per seat', () => {
  const selected = select(specs, 'matchmaking', [], []);
  for (const game of monitoredGames) {
    const id = 'matchmaking-' + game.rules.id;
    const plan = selected.find((spec) => spec.id === id);
    expect(plan?.sources).toContain('journeys/' + id);
    expect(plan?.actors).toHaveLength(matchmakingSides(game).length);
  }
});
