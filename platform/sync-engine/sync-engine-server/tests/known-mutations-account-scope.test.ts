import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  claimAppliedInTxn,
  startClaimInTxn,
} from '@platform/sync-engine-server/claim-applied-mutation';
import {
  accountScopeId,
  knownLookupRowIds,
  knownRowIds,
  MAX_KNOWN_BUCKETS_PER_MONTH,
} from '@platform/sync-engine-server/known-mutation-buckets';
import {
  forgetSettledReceipts,
  isSettledMutation,
  RECEIPT_KEPT_MS,
} from '@platform/sync-engine-server/known-mutations';
import type {
  MutationRow,
  ReplayAuth,
  ReplayMutationDeps,
} from '@platform/sync-engine-server/replay-mutation';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

const START = '2026-12-28T19:00:00.000Z';
const NOW_MS = Date.parse(START);
const KEY_LENGTH = 12;

const keyOf = (id: string): string => sha256Hex(id).slice(0, KEY_LENGTH);

function recordSql(inner: SqlClient) {
  const replyBytes: number[] = [];
  const statements: string[] = [];
  const paramCounts: number[] = [];
  const wrap = (client: SqlClient): SqlClient => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: async (q) => {
      statements.push(q.sql);
      paramCounts.push(q.values.length);
      const rows = await client.query(q);
      replyBytes.push(JSON.stringify(rows).length);
      return rows;
    },
    run: (q) => {
      statements.push(q.sql);
      paramCounts.push(q.values.length);
      return client.run(q);
    },
    transaction: (fn, mode) => client.transaction(fn, mode),
  });
  return { db: wrap(inner), statements, paramCounts, replyBytes };
}

async function openDb() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await reconcileSqliteSchema(raw, syncEngineServerSchema);
  const recorder = recordSql(raw);
  return {
    raw,
    db: recorder.db,
    replyBytes: recorder.replyBytes,
    statements: recorder.statements,
    paramCounts: recorder.paramCounts,
  };
}

async function insertKnown(db: SqlClient, id: string, keys: string) {
  await db.run(sql`
    INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
    VALUES (${id}, ${keys}, ${START}, ${START}, ${null})
  `);
}

function makeMutation(id: string, clientId = 'device-2'): MutationRow {
  return {
    id,
    name: 'save',
    args: '{}',
    clientId,
    seq: 1,
    createdAt: START,
    originTraceparent: null,
  };
}

function makeDeps(
  serverDb: SqlClient,
  auth: ReplayAuth | Promise<ReplayAuth>
): ReplayMutationDeps {
  let ids = 0;
  return {
    serverDb,
    rewind: async () => undefined,
    registry: mutationRegistry([]),
    auth,
    now: () => NOW_MS,
    createId: () => `id-${++ids}`,
  };
}

test('accountScopeId prefixes account IDs and rejects empty strings', () => {
  expect(accountScopeId('account-1')).toBe('acct:account-1');
  expect(() => accountScopeId('')).toThrow();
});

test('knownLookupRowIds adds acct:<accountId> buckets including overflow #1..#3 only when accountId is present', () => {
  const deviceOnly = knownRowIds('device-2', NOW_MS);
  expect(knownLookupRowIds('device-2', null, NOW_MS)).toEqual(deviceOnly);
  expect(knownLookupRowIds('device-2', undefined, NOW_MS)).toEqual(deviceOnly);

  const combined = knownLookupRowIds('device-2', 'account-1', NOW_MS);
  expect(combined).toEqual([
    ...deviceOnly,
    ...knownRowIds('acct:account-1', NOW_MS),
  ]);
  expect(combined).toContain('2026-12:acct:account-1');
  for (let bucket = 1; bucket < MAX_KNOWN_BUCKETS_PER_MONTH; bucket += 1) {
    expect(combined).toContain(`2026-12:acct:account-1#${bucket}`);
  }
});

test('isSettledMutation recognizes acct:<accountId> buckets including overflow #1..#3 in one statement and isolates other accounts', async () => {
  const h = await openDb();
  try {
    await insertKnown(h.raw, '2026-12:acct:account-1', keyOf('m-b0'));
    await insertKnown(h.raw, '2026-12:acct:account-1#1', keyOf('m-b1'));
    await insertKnown(h.raw, '2026-12:acct:account-1#2', keyOf('m-b2'));
    await insertKnown(h.raw, '2026-12:acct:account-1#3', keyOf('m-b3'));

    for (const id of ['m-b0', 'm-b1', 'm-b2', 'm-b3']) {
      h.statements.length = 0;
      h.paramCounts.length = 0;
      expect(
        await isSettledMutation(
          h.db,
          { id, clientId: 'device-2', accountId: 'account-1' },
          NOW_MS
        )
      ).toBe(true);
      expect(h.statements).toHaveLength(1);
      expect(h.paramCounts).toEqual([18]);

      h.statements.length = 0;
      h.paramCounts.length = 0;
      expect(
        await isSettledMutation(
          h.db,
          { id, clientId: 'device-2', accountId: 'account-2' },
          NOW_MS
        )
      ).toBe(false);
      expect(h.statements).toHaveLength(1);
      expect(h.paramCounts).toEqual([18]);

      h.paramCounts.length = 0;
      expect(
        await isSettledMutation(
          h.db,
          { id, clientId: 'device-2', accountId: null },
          NOW_MS
        )
      ).toBe(false);
      expect(h.paramCounts).toEqual([17]);
    }
  } finally {
    await h.raw.disconnect();
  }
});

const AUTH_ALICE: ReplayAuth = {
  actorId: 'alice',
  deviceId: 'device-2',
  accountId: 'account-1',
  isAnon: false,
};
const AUTH_BOB: ReplayAuth = {
  actorId: 'bob',
  deviceId: 'device-2',
  accountId: 'account-2',
  isAnon: false,
};

test('claimAppliedInTxn blocks cross-device replay in acct:<accountId> buckets (including overflow) with zero extra statements on fresh claims', async () => {
  const h = await openDb();
  try {
    await insertKnown(h.raw, '2026-12:acct:account-1', keyOf('m-cross-0'));
    await insertKnown(h.raw, '2026-12:acct:account-1#3', keyOf('m-cross-3'));
    const half = keyOf('m-collide').slice(KEY_LENGTH / 2);
    await insertKnown(
      h.raw,
      '2026-12:acct:account-1#1',
      `${half}${keyOf('m-collide')}${half}`
    );

    for (const id of ['m-cross-0', 'm-cross-3']) {
      expect(
        await claimAppliedInTxn({
          txc: h.db,
          deps: makeDeps(h.db, AUTH_ALICE),
          m: makeMutation(id),
          clientId: 'device-2',
        })
      ).toBe(false);
    }
    expect(
      await h.raw.query(
        sql<{ id: string }>`SELECT id FROM sync_engine_mutations_applied`
      )
    ).toEqual([]);

    await verifyFreshClaims(h);
    expect(
      await claimAppliedInTxn({
        txc: h.db,
        deps: makeDeps(h.db, AUTH_ALICE),
        m: makeMutation('m-collide'),
        clientId: 'device-2',
        accountId: 'account-1',
      })
    ).toBe(true);

    await forgetSettledReceipts(h.db, {
      nowMs: NOW_MS + RECEIPT_KEPT_MS + 1,
      limit: 25,
    });
    expect(
      await isSettledMutation(
        h.db,
        { id: 'm-cross-0', clientId: 'other', accountId: 'account-2' },
        NOW_MS + RECEIPT_KEPT_MS + 1
      )
    ).toBe(true);
  } finally {
    await h.raw.disconnect();
  }
});

test('startClaimInTxn recognizes acct:<accountId> on stale hints and retries and corrects the saved account', async () => {
  const h = await openDb();
  try {
    await insertKnown(h.raw, '2026-12:acct:account-1#2', keyOf('m-stale-hit'));
    await insertKnown(h.raw, '2026-12:acct:account-2', keyOf('m-stale-block'));
    const auth1 = AUTH_ALICE;
    const staleHint = AUTH_BOB;
    const settleStaleHit = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(auth1)),
      m: makeMutation('m-stale-hit'),
      hintAuth: staleHint,
    });
    expect(await settleStaleHit(auth1)).toBe(false);

    const settleStaleRetry = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(auth1)),
      m: makeMutation('m-stale-block'),
      hintAuth: staleHint,
    });
    expect(await settleStaleRetry(auth1)).toBe(true);

    h.statements.length = 0;
    const settleStaleFresh = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(auth1)),
      m: makeMutation('m-stale-fresh'),
      hintAuth: staleHint,
    });
    expect(await settleStaleFresh(auth1)).toBe(true);
    expect(
      h.statements.some((text) =>
        text.includes('UPDATE sync_engine_mutations_applied')
      )
    ).toBe(true);

    const receipts = await h.raw.query(
      sql<{
        id: string;
      }>`SELECT id FROM sync_engine_mutations_applied ORDER BY id`
    );
    expect(receipts.map((r) => r.id)).toEqual([
      'm-stale-block',
      'm-stale-fresh',
    ]);
    expect(
      await h.raw.query(
        sql<{
          account_id: string;
        }>`SELECT DISTINCT account_id FROM sync_engine_mutations_applied`
      )
    ).toEqual([{ account_id: 'account-1' }]);
  } finally {
    await h.raw.disconnect();
  }
});

test('startClaimInTxn recognizes acct:<accountId> on warm hints in 1 statement and on cold auth', async () => {
  const h = await openDb();
  try {
    await insertKnown(
      h.raw,
      '2026-12:acct:account-1',
      `${keyOf('m-warm-hit')}${keyOf('m-cold-hit')}`
    );
    const auth1: ReplayAuth = {
      actorId: 'alice',
      deviceId: 'device-2',
      accountId: 'account-1',
      isAnon: false,
    };

    h.statements.length = 0;
    const settleFresh = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(auth1)),
      m: makeMutation('m-warm-fresh'),
      hintAuth: auth1,
    });
    expect(await settleFresh(auth1)).toBe(true);
    expect(h.statements).toHaveLength(1);

    const settleWarmHit = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(auth1)),
      m: makeMutation('m-warm-hit'),
      hintAuth: auth1,
    });
    expect(await settleWarmHit(auth1)).toBe(false);

    const settleColdHit = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(auth1)),
      m: makeMutation('m-cold-hit'),
      hintAuth: undefined,
    });
    expect(await settleColdHit(auth1)).toBe(false);

    const receipts = await h.raw.query(
      sql<{
        id: string;
      }>`SELECT id FROM sync_engine_mutations_applied ORDER BY id`
    );
    expect(receipts.map((r) => r.id)).toEqual(['m-warm-fresh']);
    expect(
      await h.raw.query(
        sql<{
          account_id: string;
        }>`SELECT DISTINCT account_id FROM sync_engine_mutations_applied`
      )
    ).toEqual([{ account_id: 'account-1' }]);
  } finally {
    await h.raw.disconnect();
  }
});

async function verifyFreshClaims(h: Awaited<ReturnType<typeof openDb>>) {
  h.statements.length = 0;
  h.paramCounts.length = 0;
  expect(
    await claimAppliedInTxn({
      txc: h.db,
      deps: makeDeps(h.db, AUTH_BOB),
      m: makeMutation('m-cross-0'),
      clientId: 'device-2',
      accountId: 'account-2',
    })
  ).toBe(true);
  expect(h.statements).toHaveLength(1);
  expect(h.paramCounts).toEqual([25]);

  h.statements.length = 0;
  h.paramCounts.length = 0;
  expect(
    await claimAppliedInTxn({
      txc: h.db,
      deps: makeDeps(h.db, AUTH_ALICE),
      m: makeMutation('m-cross-3'),
      clientId: 'device-2',
      accountId: null,
    })
  ).toBe(true);
  expect(h.statements).toHaveLength(1);
  expect(h.paramCounts).toEqual([24]);
}

test('a fresh change after a year of play returns no unrelated monthly keys', async () => {
  const h = await openDb();
  try {
    const keys = keyOf('older').repeat(167);
    for (let month = 1; month <= 12; month += 1) {
      const prefix = `2026-${String(month).padStart(2, '0')}`;
      await insertKnown(h.raw, `${prefix}:device-2`, keys);
      await insertKnown(h.raw, `${prefix}:acct:account-1`, keys);
    }
    const saved = await isSettledMutation(
      h.db,
      {
        id: 'fresh',
        clientId: 'device-2',
        accountId: 'account-1',
      },
      NOW_MS
    );
    expect(saved).toBe(false);
    const settle = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(AUTH_ALICE)),
      m: makeMutation('fresh'),
      hintAuth: AUTH_BOB,
    });
    expect(await settle(AUTH_ALICE)).toBe(true);
    expect(h.replyBytes).toEqual([
      2,
      JSON.stringify([{ id: 'fresh' }]).length,
      2,
    ]);
  } finally {
    await h.raw.disconnect();
  }
});

test('cold authentication claims a fresh change once under the verified identity', async () => {
  const h = await openDb();
  try {
    const settle = startClaimInTxn({
      txc: h.db,
      deps: makeDeps(h.db, Promise.resolve(AUTH_ALICE)),
      m: { ...makeMutation('cold-change'), clientId: 'forged' },
      hintAuth: undefined,
    });
    expect(h.statements).toHaveLength(0);
    expect(await settle(AUTH_ALICE)).toBe(true);
    expect(h.statements).toHaveLength(1);
    expect(
      await h.raw.query(sql<{ client_id: string; account_id: string | null }>`
      SELECT client_id, account_id FROM sync_engine_mutations_applied
    `)
    ).toEqual([
      { client_id: AUTH_ALICE.deviceId, account_id: AUTH_ALICE.accountId },
    ]);
  } finally {
    await h.raw.disconnect();
  }
});
