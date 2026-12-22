import { describe, expect, test } from 'bun:test';
import { createPostgresPort } from '@pkgs/db-indexes-postgres-shared-ts/create-postgres-port';
import { ownedIndexName } from '@pkgs/db-indexes-root-shared-ts/naming';
import type { Candidate, Stmt } from '@pkgs/db-indexes-root-shared-ts/types';
import { asOwnedIndexName } from '@pkgs/db-indexes-root-shared-ts/types';
import { createStubClient } from './pg-fixture';

const FIXED_CLOCK = { now: () => 1_700_000_000_000 };

const RETIRED_INDEX = asOwnedIndexName('autoidx_auth_account_devices_08f0066d');

const SAMPLE_CANDIDATE: Candidate = {
  name: asOwnedIndexName('autoidx_notes_abcd1234'),
  definition: {
    table: 'notes',
    columns: [{ name: 'user_id', order: 'asc' }],
    include: [],
    predicate: null,
  },
  sourceQuery: 'q',
  sourceStatementIndex: 0,
  weight: 1,
};

const SAMPLE_STMTS: readonly Stmt[] = [
  {
    sql: 'SELECT id FROM notes WHERE user_id = ?',
    text: "SELECT id FROM notes WHERE user_id = 'u1'",
    fingerprint: 'fp1',
  },
];

async function qualifiesHypopgCallsWithExtensionSchema() {
  let explainCalls = 0;
  const { client, ran } = createStubClient({
    query: (sql) => {
      if (sql.includes('FROM pg_extension')) {
        return [{ nspname: 'extensions' }];
      }
      if (sql.startsWith('EXPLAIN (FORMAT JSON)')) {
        explainCalls += 1;
        const cost = explainCalls === 1 ? 100 : 10;
        return [{ 'QUERY PLAN': [{ Plan: { 'Total Cost': cost } }] }];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  });

  const port = createPostgresPort(client, { clock: FIXED_CLOCK });
  const evals = await port.evaluateCandidates(SAMPLE_STMTS, [SAMPLE_CANDIDATE]);

  expect(evals).toEqual([
    {
      candidateName: SAMPLE_CANDIDATE.name,
      improvement: 10,
      baselineCost: 100,
      withIndexCost: 10,
      lowConfidence: false,
    },
  ]);
  expect(ran).toEqual([
    'SELECT "extensions".hypopg_reset()',
    expect.stringContaining('SELECT "extensions".hypopg_create_index('),
    'SELECT "extensions".hypopg_reset()',
  ]);
}

async function fallsBackWhenHypopgResetNotCallable() {
  const { client, ran } = createStubClient({
    query: (sql) => {
      if (sql.includes('FROM pg_extension')) {
        return [{ nspname: 'extensions' }];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    run: (sql) => {
      if (sql.includes('hypopg_reset')) {
        throw new Error('function "extensions".hypopg_reset() does not exist');
      }
    },
  });

  const port = createPostgresPort(client, { clock: FIXED_CLOCK });
  const evals = await port.evaluateCandidates(SAMPLE_STMTS, [SAMPLE_CANDIDATE]);

  expect(evals).toEqual([
    {
      candidateName: SAMPLE_CANDIDATE.name,
      improvement: 1,
      baselineCost: 1,
      withIndexCost: 1,
      lowConfidence: true,
    },
  ]);
  expect(ran).toEqual(['SELECT "extensions".hypopg_reset()']);
}

async function skipsResetWhenBaselineExplainFails() {
  const { client, ran } = createStubClient({
    query: (sql) => {
      if (sql.includes('FROM pg_extension')) {
        return [{ nspname: 'public' }];
      }
      if (sql.startsWith('EXPLAIN (FORMAT JSON)')) {
        throw new Error('syntax error at or near "?"');
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  });

  const port = createPostgresPort(client, { clock: FIXED_CLOCK });
  const evals = await port.evaluateCandidates(SAMPLE_STMTS, [SAMPLE_CANDIDATE]);

  expect(evals[0]?.lowConfidence).toBe(true);
  expect(ran).toEqual(['SELECT "public".hypopg_reset()']);
}

async function resetsHypopgWhenSecondExplainFails() {
  let explainCalls = 0;
  const { client, ran } = createStubClient({
    query: (sql) => {
      if (sql.includes('FROM pg_extension')) {
        return [{ nspname: 'public' }];
      }
      if (sql.startsWith('EXPLAIN (FORMAT JSON)')) {
        explainCalls += 1;
        if (explainCalls === 1) {
          return [{ 'QUERY PLAN': [{ Plan: { 'Total Cost': 50 } }] }];
        }
        throw new Error('planner error');
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  });

  const port = createPostgresPort(client, { clock: FIXED_CLOCK });
  const evals = await port.evaluateCandidates(SAMPLE_STMTS, [SAMPLE_CANDIDATE]);

  expect(evals[0]?.lowConfidence).toBe(true);
  expect(ran).toEqual([
    'SELECT "public".hypopg_reset()',
    expect.stringContaining('SELECT "public".hypopg_create_index('),
    'SELECT "public".hypopg_reset()',
  ]);
}

async function installsHypopgWhenAvailable() {
  let installed = false;
  let explainCalls = 0;
  const { client, ran } = createStubClient({
    query: (sql) => {
      if (sql.includes('FROM pg_extension')) {
        return installed ? [{ nspname: 'public' }] : [];
      }
      if (sql.includes('FROM pg_available_extensions')) {
        return [{ default_version: '1.4.0' }];
      }
      if (sql.startsWith('EXPLAIN (FORMAT JSON)')) {
        explainCalls += 1;
        const cost = explainCalls === 1 ? 80 : 20;
        return [{ 'QUERY PLAN': [{ Plan: { 'Total Cost': cost } }] }];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    run: (sql) => {
      if (sql === 'CREATE EXTENSION IF NOT EXISTS hypopg') {
        installed = true;
      }
    },
  });

  const port = createPostgresPort(client, { clock: FIXED_CLOCK });
  const evals = await port.evaluateCandidates(SAMPLE_STMTS, [SAMPLE_CANDIDATE]);

  expect(evals[0]?.lowConfidence).toBe(false);
  expect(evals[0]?.improvement).toBe(4);
  expect(ran).toEqual([
    'CREATE EXTENSION IF NOT EXISTS hypopg',
    'SELECT "public".hypopg_reset()',
    expect.stringContaining('SELECT "public".hypopg_create_index('),
    'SELECT "public".hypopg_reset()',
  ]);
}

describe('postgres owned index metadata', () => {
  test('ignores metadata from indexes outside the current schema', async () => {
    const { client } = createStubClient({
      query: (sql) =>
        sql.includes('n.oid = i.relnamespace') &&
        sql.includes('n.nspname = current_schema()')
          ? []
          : [{ indexname: RETIRED_INDEX, description: null }],
    });
    const db = createPostgresPort(client, { clock: FIXED_CLOCK });
    expect(await db.readOwnedMeta()).toEqual([]);
  });

  test.each([
    { payload: '{}', code: '42P01' },
    { payload: '', code: '42501' },
  ])(
    'surfaces comment errors outside missing-index cleanup (%j)',
    async ({ payload, code }) => {
      const failure = Object.assign(new Error('comment failed'), { code });
      const { client, ran } = createStubClient({
        query: () => [{ nspname: 'app"schema' }],
        run: () => {
          throw failure;
        },
      });
      const db = createPostgresPort(client, { clock: FIXED_CLOCK });
      await expect(
        db.writeOwnedMeta({
          name: RETIRED_INDEX,
          deprecatedAt: null,
          usageAtDeprecation: null,
          payload,
        })
      ).rejects.toBe(failure);
      expect(ran[0]).toStartWith(
        `COMMENT ON INDEX "app""schema"."${RETIRED_INDEX}"`
      );
    }
  );
});

describe('postgres port contract', () => {
  test('createPostgresPort is exported', () => {
    expect(typeof createPostgresPort).toBe('function');
  });
  test(
    'qualifies hypopg calls with the schema from pg_extension',
    qualifiesHypopgCallsWithExtensionSchema
  );
  test(
    'falls back to low-confidence evals when hypopg_reset is not callable',
    fallsBackWhenHypopgResetNotCallable
  );
  test(
    'skips hypopg_reset when baseline EXPLAIN fails before hypopg_create_index',
    skipsResetWhenBaselineExplainFails
  );
  test(
    'resets hypopg when second EXPLAIN fails after hypopg_create_index',
    resetsHypopgWhenSecondExplainFails
  );
  test(
    'installs hypopg when available but not yet created',
    installsHypopgWhenAvailable
  );
});

function settings(lock = '0', statement = '0') {
  return [
    { name: 'lock_timeout', setting: lock, unit: 'ms' },
    { name: 'statement_timeout', setting: statement, unit: 'ms' },
  ];
}

test('an unavailable concurrent drop fails without taking a blocking lock', async () => {
  const { client, ran } = createStubClient({
    query: () => settings(),
    run: (statement) => {
      if (statement.startsWith('DROP INDEX CONCURRENTLY')) {
        throw new Error(
          'DROP INDEX CONCURRENTLY cannot run inside a transaction block'
        );
      }
    },
  });
  const db = createPostgresPort(client, { clock: FIXED_CLOCK });
  const result = await db.execute(
    {
      kind: 'drop',
      name: RETIRED_INDEX,
      table: 'auth_account_devices',
      priority: 1,
      estimatedMs: 10,
      definition: null,
    },
    FIXED_CLOCK.now() + 1_000
  );
  expect(result.status).toBe('failed');
  expect(ran.filter((sql) => sql.startsWith('DROP INDEX'))).toEqual([
    expect.stringContaining('DROP INDEX CONCURRENTLY'),
  ]);
});

const CREATE = {
  kind: 'create',
  name: ownedIndexName(SAMPLE_CANDIDATE.definition),
  table: SAMPLE_CANDIDATE.definition.table,
  priority: 1,
  estimatedMs: 10,
  definition: SAMPLE_CANDIDATE.definition,
} as const;

test('index creation never retries as blocking DDL and restores both session timeouts on every outcome', async () => {
  for (const failure of [
    '',
    'CREATE INDEX CONCURRENTLY cannot run inside a transaction block',
    'lock_timeout',
    'duplicate key',
  ]) {
    const { client, ran } = createStubClient({
      query: () => settings(),
      run(statement) {
        if (failure && statement.startsWith('CREATE INDEX'))
          throw new Error(failure);
      },
    });
    const db = createPostgresPort(client, { clock: FIXED_CLOCK });
    const result = await db.execute(CREATE, FIXED_CLOCK.now() + 300);
    const expected =
      failure === 'lock_timeout' ? 'deferred' : failure ? 'failed' : 'ok';
    expect(result.status).toBe(expected);
    expect(ran.filter((q) => q.startsWith('CREATE INDEX'))).toEqual([
      expect.stringContaining('CREATE INDEX CONCURRENTLY'),
    ]);
    expect(ran.at(-3)).toContain(CREATE.name);
    expect(ran.slice(-2)).toEqual([
      "SET lock_timeout = '0'",
      "SET statement_timeout = '0'",
    ]);
  }
});

test('expired or invalid index budgets never start DDL or alter session settings', async () => {
  for (const deadline of [
    FIXED_CLOCK.now() - 1,
    FIXED_CLOCK.now(),
    Number.NaN,
    Infinity,
  ]) {
    const { client, ran } = createStubClient({ query: () => [] });
    const db = createPostgresPort(client, { clock: FIXED_CLOCK });
    expect((await db.execute(CREATE, deadline)).status).toBe('deferred');
    expect(ran).toEqual([]);
  }
});

test('index work that exhausts its budget during setup restores settings without starting DDL', async () => {
  let now = FIXED_CLOCK.now();
  const { client, ran } = createStubClient({
    query: () => settings(),
    run() {
      now += 25;
    },
  });
  const db = createPostgresPort(client, { clock: { now: () => now } });
  expect((await db.execute(CREATE, now + 30)).status).toBe('deferred');
  expect(ran.some((query) => query.startsWith('CREATE INDEX'))).toBe(false);
  expect(ran.slice(-2)).toEqual([
    "SET lock_timeout = '0'",
    "SET statement_timeout = '0'",
  ]);
});

test('session setup cannot spend the remaining DDL window', async () => {
  let now = 0;
  const { client, ran } = createStubClient({
    query: () => settings(),
    run: () => {
      now += 49;
    },
  });
  const db = createPostgresPort(client, { clock: { now: () => now } });
  expect((await db.execute(CREATE, 100)).status).toBe('deferred');
  expect(ran).toEqual([
    "SET lock_timeout = '100'",
    "SET statement_timeout = '39'",
    "SET lock_timeout = '0'",
    "SET statement_timeout = '0'",
  ]);
});

test('restore both stricter original settings even when setup, DDL or one reset fails', async () => {
  for (const failure of [0, 1, 2, 3, 4, 5]) {
    let calls = 0;
    const { client, ran } = createStubClient({
      query: () => settings('19', '31'),
      run: () => {
        if (++calls === failure) throw new Error('connection failed');
      },
    });
    const db = createPostgresPort(client, { clock: FIXED_CLOCK });
    const result = await db.execute(CREATE, FIXED_CLOCK.now() + 9000);
    const expected = failure >= 4 ? 'crashed' : failure ? 'failed' : 'ok';
    expect(result.status).toBe(expected);
    const limits = ["SET lock_timeout = '19'", "SET statement_timeout = '31'"];
    expect(ran.slice(-2)).toEqual(limits);
    if (failure !== 1) expect(ran.slice(0, 2)).toEqual(limits);
  }
});

test('malformed or ambiguous session settings stop index work before any writes', async () => {
  for (const rows of [
    [],
    settings('NaN'),
    settings('0', '2147483648'),
    settings('0', '-2'),
    [...settings(), ...settings()],
    settings().map((row) => ({ ...row, unit: 's' })),
  ]) {
    const { client, ran } = createStubClient({ query: () => rows });
    const result = await createPostgresPort(client, {
      clock: FIXED_CLOCK,
    }).execute(CREATE, FIXED_CLOCK.now() + 5000);
    expect(result.status).toBe('failed');
    expect(ran).toEqual([]);
  }
});

test('large deadlines remain representable and a late completion cannot report success', async () => {
  let now = 0;
  const { client, ran } = createStubClient({
    query: () => settings(),
    run(statement) {
      if (statement.startsWith('CREATE INDEX')) now = 3_000_000_000;
    },
  });
  const result = await createPostgresPort(client, {
    clock: { now: () => now },
  }).execute(CREATE, 3_000_000_000);
  expect(result.status).toBe('deferred');
  expect(ran.slice(0, 2)).toEqual([
    "SET lock_timeout = '2000'",
    "SET statement_timeout = '2147482647'",
  ]);
});

test('introspectIndexes preserves compound and bare partial predicates without calling pg_get_indexdef on plain columns', async () => {
  const { client } = createStubClient({
    query: (text) => {
      if (!text.includes('FROM pg_index ix')) throw new Error(text);
      return [
        {
          indexname: 'ix_compound_pred',
          tablename: 'notes',
          predicate: '(a = 1) AND (b = 2)',
          method: 'btree',
          key_columns: ['a', 'b'],
          include_columns: [],
          indisunique: false,
          indisprimary: false,
          indisvalid: true,
        },
        {
          indexname: 'ix_bare_pred',
          tablename: 'notes',
          predicate: 'active = true',
          method: 'btree',
          key_columns: JSON.stringify(['active']),
          include_columns: null,
          indisunique: false,
          indisprimary: false,
          indisvalid: true,
        },
      ];
    },
  });
  const indexes = await createPostgresPort(client, {
    clock: FIXED_CLOCK,
  }).introspectIndexes();
  expect(indexes).toEqual([
    expect.objectContaining({
      name: 'ix_bare_pred',
      columns: ['active'],
      include: [],
      predicate: 'active = true',
    }),
    expect.objectContaining({
      name: 'ix_compound_pred',
      columns: ['a', 'b'],
      include: [],
      predicate: '(a = 1) AND (b = 2)',
    }),
  ]);
});

test('an index that cannot serve ordered prefixes never counts as covering a btree key', async () => {
  const row = {
    indexname: 'ix_notes_tags',
    tablename: 'notes',
    predicate: null,
    method: 'gin',
    key_columns: ['user_id'],
    include_columns: [],
    indisunique: false,
    indisprimary: false,
    indisvalid: true,
  };
  const { client } = createStubClient({ query: () => [row] });
  const [gin] = await createPostgresPort(client, {
    clock: FIXED_CLOCK,
  }).introspectIndexes();
  expect(gin?.columns).toEqual(['gin:user_id']);
});
