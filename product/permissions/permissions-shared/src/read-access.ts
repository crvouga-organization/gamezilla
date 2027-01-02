import type { PermissionPolicy } from '@platform/policy-shared/policy';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import type { ClientConfigDbRow } from '@product/app-config-shared/parse-client-config';
import { readStoredClientConfig } from '@product/app-config-shared/stored-client-config';
import type { SubscriptionRow } from './access-facts';
import {
  ACCESS_CONFIG_KEYS,
  ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
  type AccessSnapshot,
  accessConfigRowsFromAll,
  accessRulesActive,
  accessWithRules,
  activeSubscriptions,
  clientConfigRowsOf,
  parsedConfigOf,
  subscriptionRowsOf,
} from './access-snapshot';
import type { AppLimit, AppPolicyKey } from './permission-catalog';
import {
  hasCachedAccessRules,
  readRulesInForce,
} from './permission-rules-query';

export {
  ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
  type AccessSnapshot,
} from './access-snapshot';

type Row = Record<string, unknown>;

export type AccessReader = {
  readonly query: <T extends Row>(query: Sql<T>) => Promise<Row[]>;
};

export type AccessIdentity = {
  readonly actorId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
  readonly synthetic?: boolean;
};

const ACCESS_CACHE_KEY = 'access';
type ConfigCacheEntry = {
  readonly version: number;
  readonly promise: Promise<readonly ClientConfigDbRow[]>;
  accessRulesActive?: boolean;
};

type CachedSubscriptionRead = {
  readonly limit: number;
  readonly promise: Promise<readonly Row[]>;
};

type SubscriptionCacheEntry = {
  readonly version: number;
  readonly byAccount: Map<string, CachedSubscriptionRead>;
};

const configReadCaches = new WeakMap<RequestReadScope, ConfigCacheEntry>();
const subscriptionReadCaches = new WeakMap<
  RequestReadScope,
  SubscriptionCacheEntry
>();

async function queryAccessConfig(
  db: AccessReader
): Promise<readonly ClientConfigDbRow[]> {
  const shared = requestReadSharing.getRows(
    db,
    ACCESS_CACHE_KEY,
    'client_config:all'
  );
  if (shared !== undefined) {
    const rows = await shared;
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      return accessConfigRowsFromAll(rows);
    }
  }
  if (requestReadSharing.getBatchQueryNames(db)?.has('clientConfig') === true) {
    const rows = await requestReadSharing.shareRows(
      db,
      ACCESS_CACHE_KEY,
      'client_config:all',
      () => readStoredClientConfig(db)
    );
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      return accessConfigRowsFromAll(rows);
    }
  }
  return clientConfigRowsOf(
    await readStoredClientConfig(db, ACCESS_CONFIG_KEYS)
  );
}

function hasCachedAccessConfig(db: AccessReader): boolean {
  if (
    requestReadSharing.getRows(db, ACCESS_CACHE_KEY, 'client_config:all') !==
    undefined
  ) {
    return true;
  }
  const scope = getRequestReadScope(db);
  if (scope === undefined) return false;
  const cached = configReadCaches.get(scope);
  return (
    cached !== undefined &&
    cached.version === requestReadVersion(scope, ACCESS_CACHE_KEY)
  );
}

function hasCachedAccountSubscriptions(
  scope: RequestReadScope,
  accountId: string
): boolean {
  const cached = subscriptionReadCaches.get(scope);
  return (
    cached !== undefined &&
    cached.version === requestReadVersion(scope, ACCESS_CACHE_KEY) &&
    cached.byAccount.has(accountId)
  );
}

export function hasCachedAccess(
  db: AccessReader,
  identity: AccessIdentity
): boolean {
  const scope = getRequestReadScope(db);
  if (!scope) return false;
  const config = configReadCaches.get(scope);
  if (
    config?.accessRulesActive === undefined ||
    config.version !== requestReadVersion(scope, ACCESS_CACHE_KEY)
  )
    return false;
  const accountId = identity.isAnon ? null : identity.accountId;
  return (
    (!config.accessRulesActive || hasCachedAccessRules(db, accountId)) &&
    (accountId === null || hasCachedAccountSubscriptions(scope, accountId))
  );
}

export async function readAccessConfig(
  db: AccessReader
): Promise<readonly ClientConfigDbRow[]> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return queryAccessConfig(db);
  const version = requestReadVersion(scope, ACCESS_CACHE_KEY);
  const cached = configReadCaches.get(scope);
  if (cached !== undefined && cached.version === version) {
    return cached.promise;
  }
  const entry: ConfigCacheEntry = {
    version,
    promise: queryAccessConfig(db).then(
      (rows) => {
        entry.accessRulesActive = accessRulesActive(rows);
        return rows;
      },
      (error: unknown) => {
        if (configReadCaches.get(scope) === entry)
          configReadCaches.delete(scope);
        throw error;
      }
    ),
  };
  configReadCaches.set(scope, entry);
  return entry.promise;
}

function policyOf(
  rows: readonly ClientConfigDbRow[]
): PermissionPolicy<AppPolicyKey, AppLimit> {
  return parsedConfigOf(rows).policy;
}

export async function readPermissionPolicy(
  db: AccessReader
): Promise<PermissionPolicy<AppPolicyKey, AppLimit>> {
  return policyOf(await readAccessConfig(db));
}

export async function readBillingGracePeriodMs(
  db: AccessReader
): Promise<number> {
  return parsedConfigOf(await readAccessConfig(db)).config
    .billing_grace_period_ms;
}

async function queryAccountSubscriptionRows(
  db: AccessReader,
  accountId: string
): Promise<readonly Row[]> {
  return db.query(sql<Row>`
        SELECT *
        FROM billing_subscriptions
        WHERE account_id = ${accountId}
        ORDER BY updated_at DESC NULLS LAST, id ASC
        LIMIT ${ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT + 1}
      `);
}

async function queryActiveSubscriptionRows(
  db: AccessReader,
  accountId: string
): Promise<readonly Row[]> {
  return db.query(sql<Row>`
        SELECT *
        FROM billing_subscriptions
        WHERE account_id = ${accountId}
          AND deleted_at IS NULL
        ORDER BY updated_at DESC NULLS LAST, id ASC
        LIMIT ${ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT}
      `);
}

function subscriptionBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, CachedSubscriptionRead> {
  const existing = subscriptionReadCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byAccount;
  }
  const fresh: SubscriptionCacheEntry = { version, byAccount: new Map() };
  subscriptionReadCaches.set(scope, fresh);
  return fresh.byAccount;
}

function rememberAccountSubscriptionRows(
  db: object,
  accountId: string,
  promise: Promise<readonly Row[]>
): void {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return;
  const byAccount = subscriptionBucketFor(
    scope,
    requestReadVersion(scope, ACCESS_CACHE_KEY)
  );
  if (byAccount.has(accountId)) return;
  byAccount.set(accountId, {
    limit: ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
    promise,
  });
}

export function rememberSignedInAccountSubscriptions(
  db: object,
  identity: { readonly isAnon: boolean; readonly accountId: string | null },
  promise: Promise<readonly Row[]>
): void {
  if (identity.isAnon || identity.accountId === null) return;
  rememberAccountSubscriptionRows(db, identity.accountId, promise);
}

export function shareAccountSubscriptionsRead(
  db: object,
  accountId: string,
  limit: number,
  load: () => Promise<readonly Row[]>
): Promise<readonly Row[]> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return load();
  const byAccount = subscriptionBucketFor(
    scope,
    requestReadVersion(scope, ACCESS_CACHE_KEY)
  );
  const existing = byAccount.get(accountId);
  if (existing !== undefined) return existing.promise;
  const promise = load().catch((error: unknown) => {
    if (byAccount.get(accountId)?.promise === promise) {
      byAccount.delete(accountId);
    }
    throw error;
  });
  byAccount.set(accountId, { limit, promise });
  return promise;
}

export async function readActiveAccountSubscriptions(
  db: AccessReader,
  accountId: string
): Promise<readonly Row[]> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return queryActiveSubscriptionRows(db, accountId);
  const byAccount = subscriptionBucketFor(
    scope,
    requestReadVersion(scope, ACCESS_CACHE_KEY)
  );
  let cached = byAccount.get(accountId);
  if (cached === undefined) {
    const promise = queryAccountSubscriptionRows(db, accountId).catch(
      (error: unknown) => {
        if (byAccount.get(accountId)?.promise === promise) {
          byAccount.delete(accountId);
        }
        throw error;
      }
    );
    cached = { limit: ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT, promise };
    byAccount.set(accountId, cached);
  }
  const rows = await cached.promise;
  if (rows.length > cached.limit) {
    return queryActiveSubscriptionRows(db, accountId);
  }
  return activeSubscriptions(rows);
}

async function readSubscriptionRows(
  db: AccessReader,
  identity: AccessIdentity
): Promise<SubscriptionRow[]> {
  const accountId = identity.accountId;
  if (identity.isAnon || accountId === null) return [];
  return subscriptionRowsOf(
    await readActiveAccountSubscriptions(db, accountId)
  );
}

const accountOf = ({ isAnon, accountId }: AccessIdentity): string | null =>
  isAnon ? null : accountId;

const rulesFor = (
  db: AccessReader,
  accountId: string | null,
  config: Promise<readonly ClientConfigDbRow[]>
) =>
  readRulesInForce(db, accountId, async () => accessRulesActive(await config));

export async function readAccess(
  db: AccessReader,
  identity: AccessIdentity,
  nowMs: number,
  confirmedAtMs: number | null = nowMs
): Promise<AccessSnapshot> {
  const accountId = accountOf(identity);
  const config = readAccessConfig(db);
  const [configRows, subscriptions, rules] = await Promise.all([
    config,
    readSubscriptionRows(db, identity),
    rulesFor(db, accountId, config),
  ]);
  return accessWithRules(
    {
      configRows,
      accountId,
      ...(identity.synthetic === undefined
        ? {}
        : { synthetic: identity.synthetic }),
      subscriptions,
      nowMs,
      confirmedAtMs,
    },
    rules
  );
}

export async function readAccessForPolicy(
  db: AccessReader,
  identity: AccessIdentity,
  nowMs: number,
  needsSubscriptions: (
    policy: PermissionPolicy<AppPolicyKey, AppLimit>
  ) => boolean
): Promise<AccessSnapshot> {
  const accountId = accountOf(identity);
  if (accountId !== null && !hasCachedAccessConfig(db)) {
    return readAccess(db, identity, nowMs);
  }
  const config = readAccessConfig(db);
  const readSubscriptionsIfNeeded = async (): Promise<SubscriptionRow[]> =>
    accountId !== null && needsSubscriptions(policyOf(await config))
      ? readSubscriptionRows(db, identity)
      : [];
  const [configRows, subscriptions, rules] = await Promise.all([
    config,
    readSubscriptionsIfNeeded(),
    rulesFor(db, accountId, config),
  ]);
  return accessWithRules(
    {
      configRows,
      accountId,
      ...(identity.synthetic === undefined
        ? {}
        : { synthetic: identity.synthetic }),
      subscriptions,
      nowMs,
    },
    rules
  );
}
