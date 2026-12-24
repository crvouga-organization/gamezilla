import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { compositionMigratePostgres } from '@product/test-world-harness/migrate-composition';
import { harnessPostgresSeedFingerprintSource } from '@product/test-world-harness/postgres-seed-fingerprint';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { createMessageNamespace } from '@platform/message-shared/message';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { withOutboxCausation } from '@platform/outbox-shared/causation';
import { Outbox } from '@platform/outbox-shared/outbox';
import { outboxSchema } from '@platform/outbox-shared/tables';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import {
  computeHarnessEmulatesPostgresSeedFingerprint,
  ensureHarnessEmulatesPostgresSeedBuffer,
  type HarnessEmulatesPostgresMigrateHandle,
} from '@platform/sql-client-harness/boot-harness-emulates-postgres';
import sql from '@platform/sql-shared/sql';
import { LEGACY_OUTBOX, priorFrameworkSeed } from './framework-seed-fixture';

type SeedBuffer = Awaited<
  ReturnType<typeof ensureHarnessEmulatesPostgresSeedBuffer>
>;

async function storePriorSeed(
  store: ObjectStoreImplInMemory,
  seedKey: string,
  priorSource: string
): Promise<void> {
  await store.put(seedKey, await priorFrameworkSeed(), 'application/json');
  await store.put(
    `${seedKey}.fingerprint`,
    new TextEncoder().encode(
      computeHarnessEmulatesPostgresSeedFingerprint({
        fingerprintSource: priorSource,
      })
    ),
    'text/plain'
  );
}

async function expectCausalWriteAfterRebuild(
  seedBytes: SeedBuffer['seedBytes']
): Promise<void> {
  const client = SqlClientImplEmulatesPostgres.open();
  await client.connect();
  try {
    client.importDatabaseBytes(seedBytes);
    const Ping = createMessageNamespace('seed')(
      'ready',
      (value): value is Record<string, never> =>
        typeof value === 'object' && value !== null
    );
    await new Outbox({
      tx: withOutboxCausation(client, 'accepted-write'),
      env: { now: () => new Date(0), createId: () => 'ready' },
    }).send({ id: 'ready', message: Ping({}) });
    expect(
      await client.query(
        sql<{
          causation_id: string;
        }>`SELECT causation_id FROM outbox_events WHERE id = ${'ready'}`
      )
    ).toEqual([{ causation_id: 'accepted-write' }]);
    expect(
      await client.query(
        sql<{ value: unknown }>`SELECT value FROM kv WHERE key = ${'canonical'}`
      )
    ).toEqual([{ value: '"current-canonical-value"' }]);
    const indexes = await client.query(
      sql<{
        indexdef: string;
      }>`SELECT indexdef FROM pg_indexes WHERE tablename = ${'outbox_events'}`
    );
    expect(
      indexes.some((index) => index.indexdef.includes('causation_id'))
    ).toBe(true);
  } finally {
    await client.disconnect();
  }
}

test('a warm seed with the prior outbox schema rebuilds before a causal write', async () => {
  // regression: harness-seed-omits-framework-schema
  const composition = composeHarnessSlices('framework-seed-regression', []);
  const source = await harnessPostgresSeedFingerprintSource(
    join(import.meta.dir, '../../../..'),
    composition
  );
  const priorSource = source
    .toString()
    .replace(
      JSON.stringify(outboxSchema.snapshot()),
      JSON.stringify(LEGACY_OUTBOX.snapshot())
    );
  expect(priorSource).not.toBe(source.toString());
  const store = new ObjectStoreImplInMemory();
  const seedKey = 'framework-seed-regression.pgmm.json';
  await storePriorSeed(store, seedKey, priorSource);
  let migrations = 0;
  const args = {
    store,
    seedKey,
    fingerprintSource: source,
    migrate: async (handle: HarnessEmulatesPostgresMigrateHandle) => {
      migrations += 1;
      await compositionMigratePostgres(composition)({
        ...handle,
        now: () => 0,
      });
      await handle.sqlClient.run(
        sql`INSERT INTO kv (id, key, value) VALUES (${'canonical'}, ${'canonical'}, ${'"current-canonical-value"'})`
      );
    },
  };
  const ready = await ensureHarnessEmulatesPostgresSeedBuffer(args);
  expect(ready.didMigrate).toBe(true);
  expect(migrations).toBe(1);
  await expectCausalWriteAfterRebuild(ready.seedBytes);
  expect((await ensureHarnessEmulatesPostgresSeedBuffer(args)).didMigrate).toBe(
    false
  );
  expect(migrations).toBe(1);
});
