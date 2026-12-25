import { afterAll, beforeAll, describe } from 'bun:test';
import { KvImplPostgres } from '@pkgs/kv-postgres-shared-ts/impl-postgres';
import { runKvContractTests } from '@pkgs/kv-root-shared-ts/kv-contract';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import { raw } from '@pkgs/sql-root-shared-ts/sql';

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
