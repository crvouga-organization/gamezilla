import { expect, test } from 'bun:test';
import {
  OWN_EXTERNAL_ACCOUNTS_LIMIT,
  prefetchOwnExternalAccounts,
  readCachedOwnExternalAccounts,
} from '@libs/auth-shared-ts/own-external-accounts-query';
import { authExternalAccounts, authUsers } from '@libs/auth-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  bumpRequestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

async function openExternalAccountsDb() {
  const inner = SqlClientImplBunSqlite.open(':memory:');
  await inner.connect();
  await reconcileSqliteSchema(
    inner,
    registerTables([authUsers, authExternalAccounts])
  );
  await inner.run(sql`INSERT INTO auth_users (id) VALUES (${'actor-1'})`);
  await inner.run(sql`
    INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
    VALUES (${'ext-1'}, ${'actor-1'}, ${'stripe'}, ${'cus_123'})
  `);
  const calls: { sql: string; values: readonly unknown[] }[] = [];
  let failNext = false;
  const db: Pick<SqlClient, 'query'> = {
    query(query) {
      calls.push({ sql: query.sql, values: query.values });
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('temporary read failure'));
      }
      return inner.query(query);
    },
  };
  return {
    inner,
    db,
    calls,
    failOnce() {
      failNext = true;
    },
  };
}

test('prefetchOwnExternalAccounts returns undefined without a request read scope', async () => {
  const { inner, db, calls } = await openExternalAccountsDb();
  try {
    expect(prefetchOwnExternalAccounts(db, 'actor-1')).toBeUndefined();
    expect(readCachedOwnExternalAccounts(db, 'actor-1')).toBeUndefined();
    expect(calls).toHaveLength(0);
  } finally {
    await inner.disconnect();
  }
});

test('prefetchOwnExternalAccounts caches, deduplicates, and invalidates prefetched rows', async () => {
  const { inner, db, calls } = await openExternalAccountsDb();
  try {
    attachRequestReadScope(db);
    const first = prefetchOwnExternalAccounts(db, 'actor-1');
    const second = prefetchOwnExternalAccounts(db, 'actor-1');
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(readCachedOwnExternalAccounts(db, 'actor-1')).toBe(first);
    expect(await first).toEqual([
      {
        id: 'ext-1',
        user_id: 'actor-1',
        provider: 'stripe',
        external_id: 'cus_123',
      },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.values).toEqual([
      'actor-1',
      OWN_EXTERNAL_ACCOUNTS_LIMIT + 1,
    ]);

    bumpRequestReadVersion(db, 'auth_external_accounts');
    expect(readCachedOwnExternalAccounts(db, 'actor-1')).toBeUndefined();
  } finally {
    await inner.disconnect();
  }
});

test('prefetchOwnExternalAccounts evicts a rejected prefetch so a retry queries again', async () => {
  const { inner, db, calls, failOnce } = await openExternalAccountsDb();
  try {
    attachRequestReadScope(db);
    failOnce();
    const failed = prefetchOwnExternalAccounts(db, 'actor-1');
    await expect(failed).rejects.toThrow('temporary read failure');
    expect(readCachedOwnExternalAccounts(db, 'actor-1')).toBeUndefined();

    const retried = prefetchOwnExternalAccounts(db, 'actor-1');
    expect(await retried).toEqual([
      {
        id: 'ext-1',
        user_id: 'actor-1',
        provider: 'stripe',
        external_id: 'cus_123',
      },
    ]);
    expect(calls).toHaveLength(2);
  } finally {
    await inner.disconnect();
  }
});
