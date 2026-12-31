import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

type Row = Record<string, unknown>;

const EXTERNAL_ACCOUNTS_CACHE_KEY = 'auth_external_accounts';
export const OWN_EXTERNAL_ACCOUNTS_LIMIT = 20;

type ExternalAccountsCacheEntry = {
  readonly version: number;
  readonly byActor: Map<string, Promise<readonly Row[]>>;
};

const externalAccountsCaches = new WeakMap<
  RequestReadScope,
  ExternalAccountsCacheEntry
>();

function externalAccountsBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, Promise<readonly Row[]>> {
  const existing = externalAccountsCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byActor;
  }
  const fresh: ExternalAccountsCacheEntry = { version, byActor: new Map() };
  externalAccountsCaches.set(scope, fresh);
  return fresh.byActor;
}

export function readCachedOwnExternalAccounts(
  db: object,
  actorId: string
): Promise<readonly Row[]> | undefined {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return undefined;
  const entry = externalAccountsCaches.get(scope);
  if (
    entry === undefined ||
    entry.version !== requestReadVersion(scope, EXTERNAL_ACCOUNTS_CACHE_KEY)
  ) {
    return undefined;
  }
  return entry.byActor.get(actorId);
}

export function prefetchOwnExternalAccounts(
  db: Pick<SqlClient, 'query'>,
  actorId: string
): Promise<readonly Row[]> | undefined {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return undefined;
  const byActor = externalAccountsBucketFor(
    scope,
    requestReadVersion(scope, EXTERNAL_ACCOUNTS_CACHE_KEY)
  );
  const existing = byActor.get(actorId);
  if (existing !== undefined) return existing;
  const pending = db
    .query(sql<Row>`
      SELECT id, user_id, provider, external_id
      FROM auth_external_accounts
      WHERE user_id = ${actorId}
      ORDER BY id
      LIMIT ${OWN_EXTERNAL_ACCOUNTS_LIMIT + 1}
    `)
    .catch((error: unknown) => {
      if (byActor.get(actorId) === pending) byActor.delete(actorId);
      throw error;
    });
  byActor.set(actorId, pending);
  return pending;
}

export const ownExternalAccounts = defineQuery({
  hydrates: ['auth_external_accounts'],
  name: 'ownExternalAccounts',
  changesWith: 'owner',
  heldByNewOwner: true,
  limit: OWN_EXTERNAL_ACCOUNTS_LIMIT,
  async run(ctx) {
    const query = sql<Row>`
      WITH targets AS (
        SELECT ${ctx.env.actorId} AS user_id
        UNION
        SELECT d.user_id
        FROM auth_account_devices AS d
        WHERE d.device_id = ${ctx.env.deviceId}
      )
      SELECT
        a.id,
        a.user_id,
        a.provider,
        a.external_id,
        a.metadata,
        a.created_at,
        a.updated_at,
        a.deleted_at
      FROM targets
      JOIN auth_external_accounts AS a ON a.user_id = targets.user_id
      ORDER BY a.id
`;
    const scope = getRequestReadScope(ctx.db);
    let rowsPromise: Promise<readonly Row[]>;
    if (scope === undefined) {
      rowsPromise = ctx.db.query(query);
    } else {
      const byActor = externalAccountsBucketFor(
        scope,
        requestReadVersion(scope, EXTERNAL_ACCOUNTS_CACHE_KEY)
      );
      const pending = ctx.db.query(query).catch((error: unknown) => {
        if (byActor.get(ctx.env.actorId) === pending) {
          byActor.delete(ctx.env.actorId);
        }
        throw error;
      });
      byActor.set(ctx.env.actorId, pending);
      rowsPromise = pending;
    }
    const rows = await rowsPromise;
    return {
      auth_external_accounts: rows
        .filter(
          (row) =>
            row['user_id'] === ctx.env.actorId || row['deleted_at'] != null
        )
        .map((row) =>
          row['deleted_at'] == null
            ? row
            : { ...row, external_id: null, metadata: null }
        )
        .sort(
          (a, b) =>
            Number(a['deleted_at'] == null) - Number(b['deleted_at'] == null)
        ),
    };
  },
});
