import type { ComposedSubs } from '@product/app-module-shared/compose';
import { idpSchema } from '@platform/sign-in-inhouse-shared/tables';
import type { Schema } from '@platform/db-schema-shared/types';
import { entityStoreSchema } from '@platform/entity-store-shared/tables';
import { reconcileKvPostgres } from '@platform/kv-postgres-shared/reconcile-postgres';
import { kvSchema } from '@platform/kv-shared/tables';
import { createLogger } from '@platform/logger-shared/logger';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { outboxSchema } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

type SchemaContext = {
  readonly sqlClient: SqlClient;
  readonly dbScope: PostgresDbScope;
  readonly now: () => number;
};

type HarnessSchema = {
  readonly schema: Schema;
  readonly reconcile?: (ctx: SchemaContext) => Promise<void>;
};

export function harnessPostgresSchemas(
  app: Pick<ComposedSubs, 'schema'>
): readonly HarnessSchema[] {
  return [
    { schema: syncEngineServerSchema },
    { schema: outboxSchema },
    { schema: matchmakingSchema },
    { schema: app.schema },
    {
      schema: kvSchema,
      reconcile: ({ sqlClient, dbScope, now }) =>
        reconcileKvPostgres(
          sqlClient,
          createLogger({
            name: 'harness:reconcile-postgres',
            level: 'silent',
            now,
          }),
          { dbScope, skipAdvisoryLock: true, alreadyInTransaction: false }
        ),
    },
    { schema: entityStoreSchema },
    { schema: idpSchema },
  ];
}
