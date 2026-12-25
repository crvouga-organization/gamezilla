import { expect, test } from 'bun:test';
import { createPostgresPort } from '@pkgs/db-indexes-postgres-shared-ts/create-postgres-port';
import { DEFAULT_CONFIG } from '@pkgs/db-indexes-root-shared-ts/config';
import { consolidateCandidates } from '@pkgs/db-indexes-root-shared-ts/consolidate';
import { ownedIndexName } from '@pkgs/db-indexes-root-shared-ts/naming';
import { createStubClient } from './pg-fixture';

const definition = {
  table: 'notes',
  columns: [{ name: 'user_id', order: 'desc' as const }],
  include: ['body'],
  predicate: "status = 'active'",
};
const name = ownedIndexName(definition);
const candidate = {
  definition,
  name,
  sourceQuery: 'dashboard',
  sourceStatementIndex: 1,
  weight: 2,
};
const stmts = [
  {
    queryName: 'dashboard',
    index: 0,
    fingerprint: '0',
    sql: 'SELECT count(*) FROM notes',
  },
  {
    queryName: 'dashboard',
    index: 1,
    fingerprint: '1',
    sql: 'SELECT body FROM notes WHERE user_id=3',
  },
];
const clock = { now: () => 1000 };
const valid = [{ Plan: { 'Total Cost': 300 } }];

function planner(hypothetical: unknown) {
  const explains: string[] = [];
  const { client, ran } = createStubClient({
    query: (text) => {
      if (text.includes('pg_extension')) return [{ nspname: 'extensions' }];
      if (!text.startsWith('EXPLAIN')) throw new Error(text);
      explains.push(text);
      return explains.length === 1
        ? [{ 'QUERY PLAN': valid }]
        : hypothetical === undefined
          ? []
          : [{ 'QUERY PLAN': hypothetical }];
    },
  });
  const db = createPostgresPort(client, { clock });
  return { db, ran, explains };
}

test('malformed plans cannot turn the fallback cost into a 300x measured improvement', async () => {
  for (const invalid of [
    undefined,
    [],
    [null],
    ['plan'],
    [{ Plan: {} }],
    [{ Plan: { 'Total Cost': -10 } }],
    [{ Plan: { 'Total Cost': Infinity } }],
    [{ Plan: { 'Total Cost': Number.MIN_VALUE } }],
    'invalid json',
  ]) {
    const { db, ran } = planner(invalid);
    const evaluations = await db.evaluateCandidates(stmts, [candidate]);
    expect(evaluations[0]).toMatchObject({
      lowConfidence: true,
      improvement: 1,
    });
    expect(
      consolidateCandidates({
        candidates: [candidate],
        evals: evaluations,
        tables: [{ name: 'notes', estimatedRows: 51000 }],
        config: DEFAULT_CONFIG,
        existing: [],
      }).kept
    ).toHaveLength(0);
    expect(ran.at(-1)).toContain('hypopg_reset');
  }
});

test('matched statement and quoted partial covering index compare costs without executing the workload', async () => {
  const { db, ran, explains } = planner(
    JSON.stringify([{ Plan: { 'Total Cost': 75 } }])
  );
  const evaluations = await db.evaluateCandidates(stmts, [candidate]);
  expect(evaluations[0]).toMatchObject({
    improvement: 4,
    lowConfidence: false,
  });
  expect(explains).toEqual(
    Array(2).fill(
      'EXPLAIN (FORMAT JSON) SELECT body FROM notes WHERE user_id=3'
    )
  );
  expect(ran[1]).toContain(
    `("user_id" DESC) INCLUDE ("body") WHERE status = ''active''`
  );
  expect(
    db.parseStatement('SELECT id FROM notes WHERE user_id = 42').tables
  ).toContain('notes');
});

test('an empty or already covered plan never probes or installs an extension', async () => {
  let reads = 0;
  const { client, ran } = createStubClient({
    query: () => {
      reads++;
      return [];
    },
  });
  const db = createPostgresPort(client, { clock });
  expect(await db.evaluateCandidates(stmts, [])).toEqual([]);
  expect(reads).toBe(0);
  expect(ran).toEqual([]);
  expect(
    (await db.evaluateCandidates(stmts, [candidate]))[0]?.lowConfidence
  ).toBe(true);
  expect(reads).toBe(2);
});
