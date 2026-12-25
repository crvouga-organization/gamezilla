import type { Clock } from '@platform/clock-shared/types';
import { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import { SharedObjectStore } from '@product/app-root-server/shared-object-store';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { createHarnessObjectStore } from './emulates-object-store';
import type { HarnessEmulator } from './emulators';
import { type AppleClientKeys, harnessIdpSecrets } from './idp';
import type { HarnessSql } from './sql-types';
import { sharedSqlClient } from './sql-types';

export type SharedServerServices = {
  readonly kv: ServerEnv['kv'];
  readonly blob: ServerEnv['blob'];
  readonly secrets: ServerEnv['secrets'];
  readonly auth: ServerEnv['auth'];
  readonly moderation: ServerEnv['moderation'];
  readonly sqlClient: Awaited<ReturnType<ServerEnv['openSqlClient']>>;
  readonly emulators: readonly HarnessEmulator[];
};

export function buildSharedServerServices(args: {
  readonly sharedDataStore?: ServerEnv['blob'];
  readonly secretValues?: Readonly<Record<string, string>>;
  readonly serverSql: HarnessSql;
  readonly appleKeys: AppleClientKeys;
  readonly auth: ServerEnv['auth'];
  readonly clock: Clock;
  readonly moderation: ServerEnv['moderation'];
}): SharedServerServices {
  const secrets = createRecordSecretStore({
    DATABASE_URL: 'postgresql://emulates-postgres/harness',
    API_URL: HARNESS_SERVER_URL,
    ...harnessIdpSecrets(args.appleKeys),
    ...args.secretValues,
  });
  const objects = createHarnessObjectStore(args.clock);
  return {
    kv: new KvImplPostgres(args.serverSql.sqlClient, () => args.clock.now()),
    blob:
      args.sharedDataStore === undefined
        ? objects
        : new SharedObjectStore(objects, args.sharedDataStore),
    emulators: [objects.emulator],
    secrets,
    auth: args.auth,
    moderation: args.moderation,
    sqlClient: sharedSqlClient(args.serverSql.sqlClient),
  };
}
