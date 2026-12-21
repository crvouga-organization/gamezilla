import { ClientConfigKey } from '@libs/app-config-shared-ts/client-config-keys';
import type { ClientConfigDbRow } from '@libs/app-config-shared-ts/parse-client-config';
import { parseClientConfigRows } from '@libs/app-config-shared-ts/parse-client-config';
import type { Facts } from '@pkgs/permissions-shared-ts/facts';
import type { PermissionPolicy } from '@pkgs/permissions-shared-ts/policy';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { DEFAULT_QUERY_LIMIT } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { SubscriptionRow } from './access-facts';
import { governingSubscription, resolveAccessFacts } from './access-facts';
import { parsePermissionPolicy } from './parse-permission-policy';
import type { AppLimit, AppPolicyKey } from './permission-catalog';

type Row = Record<string, unknown>;

export type AccessReader = {
  readonly query: <T extends Row>(query: Sql<T>) => Promise<Row[]>;
};

export type AccessIdentity = {
  readonly actorId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
};

const ACCESS_CONFIG_KEYS = [
  ClientConfigKey.permissionPolicy,
  ClientConfigKey.billingEnabled,
  ClientConfigKey.billingGracePeriodMs,
];

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function flagOrNull(value: unknown): number | boolean | null {
  return typeof value === 'number' || typeof value === 'boolean' ? value : null;
}

function clientConfigRowsOf(rows: readonly Row[]): ClientConfigDbRow[] {
  return rows.flatMap((row) => {
    const id = row['id'];
    if (typeof id !== 'string') return [];
    return [
      {
        id,
        value: row['value'],
        deleted_at: textOrNull(row['deleted_at']),
      },
    ];
  });
}

function subscriptionRowsOf(rows: readonly Row[]): SubscriptionRow[] {
  return rows.map((row) => ({
    status: textOrNull(row['status']),
    current_period_end: textOrNull(row['current_period_end']),
    cancel_at_period_end: flagOrNull(row['cancel_at_period_end']),
    confirmed_at: textOrNull(row['confirmed_at']),
  }));
}

const ACCESS_CACHE_KEY = 'access';
export const ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT = 50;

type ConfigCacheEntry = {
  readonly version: number;
  readonly promise: Promise<readonly ClientConfigDbRow[]>;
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

const ACCESS_CONFIG_KEY_SET: ReadonlySet<string> = new Set(ACCESS_CONFIG_KEYS);

function accessConfigRowsFromAll(
  rows: readonly Row[]
): readonly ClientConfigDbRow[] {
  return clientConfigRowsOf(rows).filter(
    (row) =>
      ACCESS_CONFIG_KEY_SET.has(row.id) &&
      (row.deleted_at === null || row.deleted_at === undefined)
  );
}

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
      () =>
        db.query(sql<Row>`
          SELECT id, value, deleted_at FROM client_config ORDER BY id
        `)
    );
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      return accessConfigRowsFromAll(rows);
    }
  }
  return clientConfigRowsOf(
    await db.query(sql<Row>`
    SELECT id, value, deleted_at FROM client_config
    WHERE id IN (${ACCESS_CONFIG_KEYS[0]}, ${ACCESS_CONFIG_KEYS[1]}, ${ACCESS_CONFIG_KEYS[2]})
      AND deleted_at IS NULL
  `)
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
  db: AccessReader,
  accountId: string
): boolean {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return false;
  const cached = subscriptionReadCaches.get(scope);
  if (cached === undefined) return false;
  if (cached.version !== requestReadVersion(scope, ACCESS_CACHE_KEY)) {
    return false;
  }
  return cached.byAccount.has(accountId);
}

export function hasCachedAccess(
  db: AccessReader,
  identity: AccessIdentity
): boolean {
  if (!hasCachedAccessConfig(db)) return false;
  if (identity.isAnon || identity.accountId === null) return true;
  return hasCachedAccountSubscriptions(db, identity.accountId);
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
  const promise = queryAccessConfig(db).catch((error: unknown) => {
    if (configReadCaches.get(scope)?.promise === promise) {
      configReadCaches.delete(scope);
    }
    throw error;
  });
  configReadCaches.set(scope, { version, promise });
  return promise;
}

type ParsedConfigSnapshot = {
  readonly policy: PermissionPolicy<AppPolicyKey, AppLimit>;
  readonly config: ReturnType<typeof parseClientConfigRows>;
};

const parsedConfigSnapshots = new WeakMap<
  readonly ClientConfigDbRow[],
  ParsedConfigSnapshot
>();

function parsedConfigOf(
  rows: readonly ClientConfigDbRow[]
): ParsedConfigSnapshot {
  const cached = parsedConfigSnapshots.get(rows);
  if (cached !== undefined) return cached;
  const row = rows.find((r) => r.id === ClientConfigKey.permissionPolicy);
  const parsed: ParsedConfigSnapshot = {
    policy: parsePermissionPolicy(row === undefined ? null : row.value),
    config: parseClientConfigRows(rows),
  };
  parsedConfigSnapshots.set(rows, parsed);
  return parsed;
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

export type AccessSnapshot = {
  readonly policy: PermissionPolicy<AppPolicyKey, AppLimit>;
  readonly facts: Facts;
};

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

function updatedAtKey(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function compareSubscriptionRecency(a: Row, b: Row): number {
  const ua = updatedAtKey(a['updated_at']);
  const ub = updatedAtKey(b['updated_at']);
  if (ua !== ub) {
    if (ua === null) return 1;
    if (ub === null) return -1;
    return ua > ub ? -1 : 1;
  }
  const ia = String(a['id'] ?? '');
  const ib = String(b['id'] ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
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
  return rows
    .filter(
      (row) => row['deleted_at'] === null || row['deleted_at'] === undefined
    )
    .sort(compareSubscriptionRecency)
    .slice(0, ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT);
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

function accessSnapshotOf(args: {
  readonly configRows: readonly ClientConfigDbRow[];
  readonly identity: AccessIdentity;
  readonly subscriptions: readonly SubscriptionRow[];
  readonly nowMs: number;
  readonly confirmedAtMs?: number | null;
}): AccessSnapshot {
  const signedIn = !args.identity.isAnon && args.identity.accountId !== null;
  const { policy, config } = parsedConfigOf(args.configRows);
  return {
    policy,
    facts: resolveAccessFacts({
      signedIn,
      accountId: args.identity.accountId,
      subscription: governingSubscription(args.subscriptions),
      nowMs: args.nowMs,
      graceMs: config.billing_grace_period_ms,
      confirmedAtMs:
        args.confirmedAtMs === undefined ? args.nowMs : args.confirmedAtMs,
      billingEnabled: config.billing_enabled,
    }),
  };
}

export async function readAccess(
  db: AccessReader,
  identity: AccessIdentity,
  nowMs: number,
  confirmedAtMs: number | null = nowMs
): Promise<AccessSnapshot> {
  const [configRows, subscriptions] = await Promise.all([
    readAccessConfig(db),
    readSubscriptionRows(db, identity),
  ]);
  return accessSnapshotOf({
    configRows,
    identity,
    subscriptions,
    nowMs,
    confirmedAtMs,
  });
}

export async function readAccessForPolicy(
  db: AccessReader,
  identity: AccessIdentity,
  nowMs: number,
  needsSubscriptions: (
    policy: PermissionPolicy<AppPolicyKey, AppLimit>
  ) => boolean
): Promise<AccessSnapshot> {
  if (identity.isAnon || identity.accountId === null) {
    const configRows = await readAccessConfig(db);
    return accessSnapshotOf({
      configRows,
      identity,
      subscriptions: [],
      nowMs,
    });
  }
  if (!hasCachedAccessConfig(db)) {
    return readAccess(db, identity, nowMs);
  }
  const configRows = await readAccessConfig(db);
  const subscriptions = needsSubscriptions(policyOf(configRows))
    ? await readSubscriptionRows(db, identity)
    : [];
  return accessSnapshotOf({ configRows, identity, subscriptions, nowMs });
}
