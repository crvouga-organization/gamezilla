import type { TableDef } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { PermissionPolicy } from '@platform/policy-shared/policy';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { bulk } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import type { CaseInput, Person } from './people';
import {
  DEVICE_ID,
  identityFor,
  paymentsOfferedOf,
  personOf,
  subscriptionRowsFor,
} from './people';
import type {
  AppLimit,
  AppPolicyKey,
  UsageLimitsByIdentity,
} from './permission-catalog';
import { PERMISSIONS_TABLES } from './tables';

export type AppPolicy = PermissionPolicy<AppPolicyKey, AppLimit>;

export function uniformTestLimit(limit: number): UsageLimitsByIdentity {
  return { guest: limit, account: limit };
}

const SEEDED_AT = '2026-01-01T00:00:00.000Z';

export function uniqueTables(tables: readonly TableDef[]): readonly TableDef[] {
  const byName = new Map<string, TableDef>();
  for (const table of [
    ...PERMISSIONS_TABLES,
    ...CLIENT_CONFIG_TABLES,
    ...tables,
  ]) {
    byName.set(table.name, table);
  }
  return [...byName.values()];
}

export async function openConformanceDb(
  tables: readonly TableDef[]
): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, registerTables(uniqueTables(tables)));
  return db;
}

async function insertConfig(
  db: SqlClient,
  row: { readonly id: string; readonly value: unknown }
): Promise<void> {
  await db.run(sql`
    INSERT INTO client_config (id, value, created_at, updated_at, deleted_at)
    VALUES (${row.id}, ${JSON.stringify(row.value)}, ${SEEDED_AT},
      ${SEEDED_AT}, ${null})
  `);
}

async function insertSubscriptions(
  db: SqlClient,
  args: { readonly person: Person; readonly nowMs: number }
): Promise<void> {
  const accountId = identityFor(args.person).accountId;
  const rows = subscriptionRowsFor(args.person, args.nowMs);
  const values = rows.map(
    (row, index) =>
      [
        `purchase-${String(index)}`,
        accountId,
        'conformance',
        `subscription-${String(index)}`,
        'subscription_monthly',
        row.status,
        row.current_period_end,
        row.cancel_at_period_end,
        SEEDED_AT,
        SEEDED_AT,
        null,
      ] as const
  );
  await runSqlChunks(values, 50, async (chunk) => {
    await db.run(sql`
      INSERT INTO billing_subscriptions (
        id, account_id, provider, provider_subscription_id, price_key,
        status, current_period_end, cancel_at_period_end,
        created_at, updated_at, deleted_at
      ) VALUES ${bulk(
        chunk.map((row) => [
          row[0],
          row[1],
          row[2],
          row[3],
          row[4],
          row[5],
          row[6],
          row[7],
          row[8],
          row[9],
          row[10],
        ])
      )}
    `);
  });
}

export async function seedAccess(
  db: SqlClient,
  args: {
    readonly input: CaseInput;
    readonly nowMs: number;
    readonly policy?: AppPolicy | undefined;
  }
): Promise<void> {
  await insertConfig(db, {
    id: ClientConfigKey.billingEnabled,
    value: paymentsOfferedOf(args.input),
  });
  if (args.policy !== undefined) {
    await insertConfig(db, {
      id: ClientConfigKey.permissionPolicy,
      value: args.policy,
    });
  }
  await insertSubscriptions(db, {
    person: personOf(args.input),
    nowMs: args.nowMs,
  });
}

function conformanceIdMinter(): () => string {
  let minted = 0;
  return () => `conformance-id-${String(++minted)}`;
}

const mintConformanceId = conformanceIdMinter();

export function mutationEnvFor(person: Person, nowMs: number): MutationEnv {
  const identity = identityFor(person);
  return {
    ...identity,
    deviceId: DEVICE_ID,
    now: () => new Date(nowMs),
    serverNow: () => new Date(nowMs),
    createId: mintConformanceId,
    contentRules: shippedModerationRules().at(nowMs),
  };
}
