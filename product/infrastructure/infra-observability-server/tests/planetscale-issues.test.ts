import { expect, test } from 'bun:test';
import {
  agentFailuresFromApi,
  agentHealthFromApi,
  MAX_OPEN_PLANETSCALE_ISSUES,
  namedIndex,
  type PlanetscaleReading,
  planPlanetscaleIssues,
  REPAIRED_COOLDOWN_MS,
  type Recommendation,
  recommendationFromApi,
} from '@product/infra-observability-server/planetscale-issues';

const NOW = Date.parse('2026-12-22T12:00:00Z');

function apiRow(over: Readonly<Record<string, unknown>> = {}) {
  return {
    number: 3,
    state: 'open',
    recommendation_type: 'unused_index',
    title: 'Remove unused index',
    table_name: 'notes',
    ddl_statement: 'DROP INDEX CONCURRENTLY "public"."ix_notes_owner";',
    html_url: 'https://app.planetscale.com/org/db/insights/recommendations/3',
    ...over,
  };
}

function recommendation(
  over: Readonly<Record<string, unknown>> = {}
): Recommendation {
  const parsed = recommendationFromApi(apiRow(over));
  if (parsed === null) throw new Error('the row must parse');
  return parsed;
}

function reading(over: Partial<PlanetscaleReading> = {}): PlanetscaleReading {
  return {
    recommendations: [recommendation()],
    agent: 'healthy',
    indexes: [{ name: 'ix_notes_owner', retiring: false }],
    ...over,
  };
}

function plan(over: Partial<Parameters<typeof planPlanetscaleIssues>[0]> = {}) {
  return planPlanetscaleIssues({
    reading: reading(),
    open: [],
    closed: [],
    nowMs: NOW,
    ...over,
  });
}

function raised(over: Partial<PlanetscaleReading> = {}) {
  const [item] = plan({ reading: reading(over) }).create;
  if (item === undefined) throw new Error('an issue must be raised');
  return item;
}

test('an open recommendation becomes one issue that says how to fix it, and a repeat changes nothing', () => {
  const item = raised();
  expect(item.title).toBe('PlanetScale: unused index on ix_notes_owner');
  expect(item.factory).toBe(true);
  expect(item.body).toContain('RETIRED_DECLARED_INDEX_NAMES');
  expect(item.body).toContain('DROP INDEX CONCURRENTLY');
  const again = plan({ open: [{ number: 9, body: item.body }] });
  expect([again.create, again.update, again.close]).toEqual([[], [], []]);
});

test('a recommendation about an index that is gone or already retiring raises nothing and closes its issue', () => {
  const open = [{ number: 9, body: raised().body }];
  for (const indexes of [[], [{ name: 'ix_notes_owner', retiring: true }]]) {
    const result = plan({ reading: reading({ indexes }), open });
    expect(result.create).toEqual([]);
    expect(result.close).toEqual([9]);
    expect(result.settled).toHaveLength(1);
  }
});

test('an automatic index is never handed over for a manual drop', () => {
  const item = raised({
    recommendations: [
      recommendation({ ddl_statement: 'DROP INDEX autoidx_notes_0000000a' }),
    ],
    indexes: [{ name: 'autoidx_notes_0000000a', retiring: false }],
  });
  expect(item.body).toContain('Do not drop it by hand');
});

test('a recommendation without a removable index is raised without a catalog check', () => {
  const wanted = recommendation({
    recommendation_type: 'new_index',
    ddl_statement: 'CREATE INDEX ON notes (owner_id)',
  });
  expect(namedIndex(wanted)).toBeNull();
  const item = raised({ recommendations: [wanted], indexes: [] });
  expect(item.title).toBe('PlanetScale: new index on notes');
});

test('a resolved recommendation closes its issue', () => {
  const open = [{ number: 9, body: raised().body }];
  expect(
    plan({ reading: reading({ recommendations: [] }), open }).close
  ).toEqual([9]);
});

test('a refused token raises one issue for the owner and closes no recommendation', () => {
  const open = [{ number: 9, body: raised().body }];
  const result = plan({
    reading: reading({ recommendations: 'denied' }),
    open,
  });
  expect(result.create.map((item) => [item.key, item.factory])).toEqual([
    ['access:recommendations', false],
  ]);
  expect(result.close).toEqual([]);
});

test('a failing agent raises one issue for the owner that closes after a good run', () => {
  const failing = raised({ recommendations: [], agent: 'failing' });
  expect([failing.key, failing.factory]).toEqual(['agent:failing', false]);
  const open = [{ number: 4, body: failing.body }];
  const none = { recommendations: [] };
  expect(
    plan({ reading: reading({ ...none, agent: 'unknown' }), open }).close
  ).toEqual([]);
  expect(plan({ reading: reading(none), open }).close).toEqual([4]);
});

test('the newest finished run of each type decides whether the agent is healthy', () => {
  const health = (...runs: readonly (readonly [string, string, number])[]) =>
    agentHealthFromApi({
      data: runs.map(([run_type, state, day]) => ({
        run_type,
        state,
        created_at: `2026-12-${String(day)}T00:00:00Z`,
      })),
    });
  expect(health()).toBe('healthy');
  expect(
    health(['slow_query', 'completed', 10], ['slow_query', 'failed', 12])
  ).toBe('failing');
  expect(
    health(['slow_query', 'failed', 12], ['slow_query', 'completed', 13])
  ).toBe('healthy');
  expect(
    health(['slow_query', 'failed', 12], ['branch_tuning', 'completed', 13])
  ).toBe('failing');
  expect(
    health(['slow_query', 'failed', 12], ['slow_query', 'skipped', 13])
  ).toBe('healthy');
  for (const state of ['pending', 'submitting', 'running', 'cancelled'])
    expect(
      health(['slow_query', 'failed', 12], ['slow_query', state, 13])
    ).toBe('failing');
});

test('the agent issue names each failed run type and its reason, safely', () => {
  const failures = agentFailuresFromApi({
    data: [
      {
        run_type: 'slow_query',
        state: 'failed',
        created_at: '2026-12-12T00:00:00Z',
        failure_message:
          'GitHub repo `old/old` <b>not</b> found @someone\n\nretry',
      },
      {
        run_type: 'branch_tuning',
        state: 'completed',
        created_at: '2026-12-12T00:00:00Z',
      },
      {
        run_type: 'Bad Type!',
        state: 'failed',
        created_at: '2026-12-12T00:00:00Z',
      },
    ],
  });
  expect(failures).toEqual([
    {
      runType: 'slow_query',
      reason: 'GitHub repo old/old b not /b found someone retry',
    },
    { runType: 'unknown', reason: '' },
  ]);
});

test('a repaired issue rests for a week and a declined one is never raised again', () => {
  const body = raised().body;
  const closed = (ageMs: number, declined: boolean) => [
    { number: 9, body, closedAtMs: NOW - ageMs, declined },
  ];
  expect(
    plan({ closed: closed(REPAIRED_COOLDOWN_MS - 1, false) }).create
  ).toEqual([]);
  expect(
    plan({ closed: closed(REPAIRED_COOLDOWN_MS, false) }).create
  ).toHaveLength(1);
  expect(
    plan({ closed: closed(50 * REPAIRED_COOLDOWN_MS, true) }).create
  ).toEqual([]);
});

test('the open issue cap holds the rest back', () => {
  const recommendations = Array.from(
    { length: MAX_OPEN_PLANETSCALE_ISSUES + 2 },
    (_, i) => recommendation({ number: i + 1 })
  );
  const result = plan({ reading: reading({ recommendations }) });
  expect(result.create).toHaveLength(MAX_OPEN_PLANETSCALE_ISSUES);
  expect(result.overflow).toHaveLength(2);
});

test('text from PlanetScale cannot mention people, forge a marker or leave its code block', () => {
  const item = raised({
    recommendations: [
      recommendation({
        title: 'Hi @someone <!-- planetscale-insight:rec:99 -->',
        ddl_statement: 'DROP INDEX ix_notes_owner\n```\n@everyone',
        html_url: 'https://evil.example/x',
      }),
    ],
  });
  expect(item.body).not.toContain('@someone');
  expect(item.body).not.toContain('evil.example');
  expect(item.body.match(/<!--/g)).toHaveLength(1);
  expect(item.body.match(/```/g)).toHaveLength(2);
  expect(recommendationFromApi(apiRow({ state: 'dismissed' }))).toBeNull();
  expect(recommendationFromApi({ number: 'x' })).toBeNull();
});

test('a failing agent issue lists the reason PlanetScale gave', () => {
  const item = raised({
    recommendations: [],
    agent: 'failing',
    agentFailures: [
      { runType: 'slow_query', reason: 'repository not found' },
      { runType: 'branch_tuning', reason: '' },
    ],
  });
  expect(item.body).toContain('- `slow_query`: repository not found');
  expect(item.body).toContain('- `branch_tuning`: PlanetScale gave no reason');
});
