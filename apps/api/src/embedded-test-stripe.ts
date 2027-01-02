import type { Logger } from '@platform/logger-shared/logger';
import {
  type CapturedStripeWebhook,
  createEmbeddedStripeHost,
  deriveEmbeddedStripeCredentials,
  EMBEDDED_STRIPE_PATH_PREFIX,
  EMBEDDED_STRIPE_PROVIDER_ID,
  type EmbeddedStripeHost,
  type EmbeddedStripeStateStore,
} from '@platform/payments-stripe-server/embedded-stripe';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';

export { EMBEDDED_STRIPE_PATH_PREFIX, EMBEDDED_STRIPE_PROVIDER_ID };

const KV_STATE_KEY = 'billing/test-stripe-state';

function extractSnapshot(raw: unknown): string | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const snapshot = Reflect.get(parsed, 'snapshot');
  return typeof snapshot === 'string' && snapshot.length > 0 ? snapshot : null;
}

function usesPostgresRowLock(db: SqlClient): boolean {
  return 'dbScope' in db && db.dbScope !== undefined;
}

async function readLockedSnapshot(
  tx: SqlTx,
  now: () => number,
  lockRow: boolean
): Promise<string | null> {
  if (lockRow) {
    const iso = new Date(now()).toISOString();
    await tx.run(sql`
      INSERT INTO kv (id, key, value, created_at, updated_at, deleted_at)
      VALUES (${KV_STATE_KEY}, ${KV_STATE_KEY}, ${JSON.stringify({ snapshot: null })}, ${iso}, ${iso}, ${null})
      ON CONFLICT (id) DO NOTHING
    `);
    await tx.run(sql`
      UPDATE kv
      SET updated_at = ${iso}
      WHERE id = ${KV_STATE_KEY} AND deleted_at IS NULL
    `);
  }
  const rows = await tx.query(sql<{ value: unknown }>`
    SELECT value FROM kv
    WHERE key = ${KV_STATE_KEY} AND deleted_at IS NULL
  `);
  return extractSnapshot(rows[0]?.value);
}

async function writeSnapshot(
  tx: SqlTx,
  now: () => number,
  serialized: string
): Promise<void> {
  const iso = new Date(now()).toISOString();
  const payload = JSON.stringify({ snapshot: serialized });
  await tx.run(sql`
    INSERT INTO kv (id, key, value, created_at, updated_at, deleted_at)
    VALUES (${KV_STATE_KEY}, ${KV_STATE_KEY}, ${payload}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE
    SET value = excluded.value, updated_at = excluded.updated_at, deleted_at = NULL
  `);
}

export function createKvEmbeddedStripeStore(args: {
  readonly openSqlClient: () => Promise<SqlClient>;
  readonly now: () => number;
}): EmbeddedStripeStateStore {
  return {
    async withLock(run) {
      const db = await args.openSqlClient();
      const lockRow = usesPostgresRowLock(db);
      try {
        return await db.transaction((tx) =>
          run({
            read: () => readLockedSnapshot(tx, args.now, lockRow),
            write: (serialized) => writeSnapshot(tx, args.now, serialized),
          })
        );
      } finally {
        await db.disconnect().catch(() => undefined);
      }
    },
  };
}

export async function createApiEmbeddedTestStripe(args: {
  readonly apiOrigin: string;
  readonly secretStore: SecretStore;
  readonly openSqlClient: () => Promise<SqlClient>;
  readonly now: () => number;
  readonly dispatchWebhook: (request: Request) => Promise<Response>;
  readonly log: Logger;
}): Promise<EmbeddedStripeHost> {
  const authSecret = (
    await args.secretStore.getRequired(ApiSecretName.authSecret)
  ).readSecretValue();
  const credentials = deriveEmbeddedStripeCredentials(authSecret);
  return createEmbeddedStripeHost({
    provider: EMBEDDED_STRIPE_PROVIDER_ID,
    apiOrigin: args.apiOrigin,
    publicPathPrefix: EMBEDDED_STRIPE_PATH_PREFIX,
    offer: SUBSCRIPTION_OFFER,
    credentials,
    store: createKvEmbeddedStripeStore({
      openSqlClient: args.openSqlClient,
      now: args.now,
    }),
    now: args.now,
    log: args.log,
    deliverWebhook: async (webhook: CapturedStripeWebhook) => {
      const response = await args.dispatchWebhook(
        new Request(webhook.url, {
          method: 'POST',
          headers: webhook.headers,
          body: webhook.rawBody,
        })
      );
      await response.body?.cancel().catch(() => undefined);
    },
  });
}
