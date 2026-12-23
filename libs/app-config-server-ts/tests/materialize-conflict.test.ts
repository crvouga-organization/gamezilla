import { expect, test } from 'bun:test';
import type { DesiredClientConfig } from '@libs/app-config-server-ts/ensure-client-config-materialized';
import { EnsureClientConfigMaterialized } from '@libs/app-config-server-ts/ensure-client-config-materialized';
import { ClientConfigKey } from '@libs/app-config-shared-ts/client-config-keys';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

const desired: DesiredClientConfig = {
  kind: 'complete',
  google: true,
  apple: true,
  billing: true,
  tts: false,
  googleWebClientId: null,
  pubsubUrl: null,
  permissionPolicy: {},
  billingGracePeriodMs: 0,
};

function database(failure: Error) {
  let attempts = 0;
  const db: SqlClient = {
    connect: () => Promise.resolve(undefined),
    disconnect: () => Promise.resolve(undefined),
    query: () => Promise.resolve([]),
    run: () => Promise.resolve({ changes: 1, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: async (body) => {
      attempts++;
      if (attempts === 1) throw failure;
      return body(db);
    },
  };
  return { db, attempts: () => attempts };
}

test('materialization recovers a PostgreSQL-confirmed serialization abort', async () => {
  const failure = Object.assign(
    new Error('could not serialize access due to concurrent update'),
    { code: '40001' }
  );
  const fixture = database(failure);
  const service = new EnsureClientConfigMaterialized(
    fixture.db,
    createHarnessClock().clock
  );
  expect(await service.execute(desired)).toEqual({ updated: true });
  expect(fixture.attempts()).toBe(2);
});

test('materialization propagates permanent failures without repeating writes', async () => {
  const failure = Object.assign(new Error('duplicate key'), { code: '23505' });
  const fixture = database(failure);
  const service = new EnsureClientConfigMaterialized(
    fixture.db,
    createHarnessClock().clock
  );
  await expect(service.execute(desired)).rejects.toEqual(failure);
  expect(fixture.attempts()).toBe(1);
});

function isRowOf<T extends Record<string, unknown>>(
  value: unknown,
  _query: Sql<T>
): value is T {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mockConfigDb(rows: readonly Record<string, unknown>[]) {
  let reads = 0;
  const db: SqlClient = attachRequestReadScope<SqlClient>({
    connect: () => Promise.resolve(undefined),
    disconnect: () => Promise.resolve(undefined),
    query: <T extends Record<string, unknown>>(query: Sql<T>) => {
      reads += 1;
      return Promise.resolve(rows.filter((row) => isRowOf(row, query)));
    },
    run: () => Promise.resolve({ changes: 1, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: async (body) => {
      return body(db);
    },
  });
  return { db, reads: () => reads };
}

test('materialization shares matching client_config rows in RequestReadScope and invalidates after writes', async () => {
  const matchingRows = [
    { id: ClientConfigKey.permissionPolicy, value: {}, deleted_at: null },
    { id: ClientConfigKey.googleEnabled, value: true, deleted_at: null },
    { id: ClientConfigKey.appleEnabled, value: true, deleted_at: null },
    { id: ClientConfigKey.googleWebClientId, value: null, deleted_at: null },
    { id: ClientConfigKey.billingEnabled, value: true, deleted_at: null },
    { id: ClientConfigKey.ttsEnabled, value: false, deleted_at: null },
    { id: ClientConfigKey.pubsubUrl, value: null, deleted_at: null },
    { id: ClientConfigKey.billingGracePeriodMs, value: 0, deleted_at: null },
    { id: ClientConfigKey.featureFlags, value: {}, deleted_at: null },
  ];
  const matching = mockConfigDb(matchingRows);
  const clock = createHarnessClock().clock;
  expect(
    await new EnsureClientConfigMaterialized(matching.db, clock).execute(
      desired
    )
  ).toEqual({ updated: false });
  const shared = requestReadSharing.getRows(
    matching.db,
    'access',
    'client_config:all'
  );
  expect(shared).toBeDefined();
  expect(await shared).toEqual(matchingRows);
  expect(matching.reads()).toBe(1);

  const stale = mockConfigDb([]);
  expect(
    await new EnsureClientConfigMaterialized(stale.db, clock).execute(desired)
  ).toEqual({ updated: true });
  expect(
    requestReadSharing.getRows(stale.db, 'access', 'client_config:all')
  ).toBeUndefined();
});
