import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import type { DesiredClientConfig } from '@product/app-config-server/ensure-client-config-materialized';
import { EnsureClientConfigMaterialized } from '@product/app-config-server/ensure-client-config-materialized';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';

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

function isRowOf<T extends Record<string, unknown>>(
  value: unknown
): value is T {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const RAISED: readonly unknown[] = [{ topic: 'system:client_config', n: 4 }];
const NUMBERS = new Map([['system:client_config', '4']]);

function answering(
  rows: readonly unknown[],
  onRead: () => void = () => undefined
): SqlClient['query'] {
  return async <T extends Record<string, unknown>>(query: {
    readonly sql: string;
  }) => {
    if (query.sql.includes('INSERT INTO sync_engine_topic_seq'))
      return RAISED.filter(isRowOf<T>);
    onRead();
    return rows.filter(isRowOf<T>);
  };
}

function database(failure: object) {
  let attempts = 0;
  const db: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: answering([]),
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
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
  const fixture = database({
    code: '40001',
    message: 'could not serialize access due to concurrent update',
  });
  const service = new EnsureClientConfigMaterialized(
    fixture.db,
    createHarnessClock().clock
  );
  expect(await service.execute(desired)).toEqual({
    updated: true,
    numbers: NUMBERS,
  });
  expect(fixture.attempts()).toBe(2);
});

test('materialization propagates permanent failures without repeating writes', async () => {
  const failure = { code: '23505' };
  const fixture = database(failure);
  const service = new EnsureClientConfigMaterialized(
    fixture.db,
    createHarnessClock().clock
  );
  await expect(service.execute(desired)).rejects.toEqual(failure);
  expect(fixture.attempts()).toBe(1);
});

function mockConfigDb(rows: readonly Record<string, unknown>[]) {
  let reads = 0;
  const db: SqlClient = attachRequestReadScope<SqlClient>({
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: answering(rows, () => {
      reads += 1;
    }),
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
    prepare: () => {
      throw new Error('unused');
    },
    transaction: async (body) => body(db),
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
  ).toEqual({ updated: true, numbers: NUMBERS });
  expect(
    requestReadSharing.getRows(stale.db, 'access', 'client_config:all')
  ).toBeUndefined();
});
