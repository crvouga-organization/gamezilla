import { afterAll, beforeAll, describe } from 'bun:test';
import { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';
import { runKvContractTests } from '@platform/kv-shared/kv-contract';
import { createLogger } from '@platform/logger-shared/logger';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { raw } from '@platform/sql-shared/sql';

describe('KvImplPostgres (emulates-postgres contract)', () => {
  let sqlClient: SqlClientImplEmulatesPostgres;
  let kv: KvImplPostgres;

  beforeAll(async () => {
    sqlClient = SqlClientImplEmulatesPostgres.open({ seed: 1 });
    await sqlClient.connect();
    const now = () => 1_700_000_000_000;
    kv = await KvImplPostgres.open({
      sqlClient,
      logger: createLogger({
        name: 'kv-postgres-contract',
        now,
        level: 'silent',
      }),
      now,
    });
  });

  afterAll(async () => {
    await sqlClient.disconnect();
  });

  runKvContractTests(async () => {
    await sqlClient.run(raw('DELETE FROM kv'));
    return kv;
  });
});
