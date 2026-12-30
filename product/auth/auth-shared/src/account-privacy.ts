import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { userTopic } from '@product/app-module-shared/sync';

const ACCOUNT_CACHE_TTL_MS = 60_000;
const ACCOUNT_CACHE_MAX = 2_048;

type AccountCacheEntry = {
  readonly accountId: string;
  readonly externalUserId: string;
  readonly exp: number;
  readonly seq: number;
};

type AccountCache = Map<string, AccountCacheEntry>;

const accountIdCaches = new WeakMap<object, AccountCache>();
const accountInvalidationSeq = new Map<string, number>();
const externalUserInvalidationSeq = new Map<string, number>();
const cacheEpoch = { invalidationSeq: 0, clearedSeq: 0 };

function recordInvalidation(map: Map<string, number>, id: string): void {
  if (id.length === 0) return;
  cacheEpoch.invalidationSeq += 1;
  if (map.has(id)) {
    map.delete(id);
  } else if (map.size >= ACCOUNT_CACHE_MAX) {
    const oldest = map.entries().next().value;
    if (oldest !== undefined) {
      map.delete(oldest[0]);
      if (oldest[1] > cacheEpoch.clearedSeq) cacheEpoch.clearedSeq = oldest[1];
    }
  }
  map.set(id, cacheEpoch.invalidationSeq);
}

function isEntryStale(
  accountId: string,
  externalUserId: string,
  seq: number
): boolean {
  if (seq < cacheEpoch.clearedSeq) return true;
  if ((accountInvalidationSeq.get(accountId) ?? 0) > seq) return true;
  if ((externalUserInvalidationSeq.get(externalUserId) ?? 0) > seq) return true;
  return false;
}

function cacheOwnerFor(db: SqlClient): object {
  if ('dbScope' in db) {
    const scope: unknown = Reflect.get(db, 'dbScope');
    if (
      typeof scope === 'object' &&
      scope !== null &&
      'schema' in scope &&
      typeof scope.schema === 'string' &&
      scope.schema.length > 0
    ) {
      return scope;
    }
  }
  return db;
}

function currentBearerCacheSeq(): number {
  return cacheEpoch.invalidationSeq;
}

function cacheBindingFor(
  db: SqlClient,
  provider: string,
  externalUserId: string,
  email: string | null
): { readonly cache: AccountCache; readonly key: string } {
  const owner = cacheOwnerFor(db);
  let cache = accountIdCaches.get(owner);
  if (cache === undefined) {
    cache = new Map();
    accountIdCaches.set(owner, cache);
  }
  return {
    cache,
    key: `${provider}\0${externalUserId}\0${email ?? ''}`,
  };
}

function evictAccount(cache: AccountCache, accountId: string): void {
  for (const [key, entry] of cache) {
    if (entry.accountId === accountId) cache.delete(key);
  }
}

function evictExternalUser(cache: AccountCache, externalUserId: string): void {
  for (const [key, entry] of cache) {
    if (entry.externalUserId === externalUserId) cache.delete(key);
  }
}

function clearBearerAccountCache(): void {
  cacheEpoch.invalidationSeq += 1;
  cacheEpoch.clearedSeq = cacheEpoch.invalidationSeq;
  accountInvalidationSeq.clear();
  externalUserInvalidationSeq.clear();
}

function invalidateBearerAccountCache(accountId: string, db?: SqlClient): void {
  recordInvalidation(accountInvalidationSeq, accountId);
  if (db === undefined) return;
  const local = accountIdCaches.get(cacheOwnerFor(db));
  if (local !== undefined) evictAccount(local, accountId);
}

function invalidateBearerExternalUserCache(
  externalUserId: string,
  db?: SqlClient
): void {
  recordInvalidation(externalUserInvalidationSeq, externalUserId);
  if (db === undefined) return;
  const local = accountIdCaches.get(cacheOwnerFor(db));
  if (local !== undefined) evictExternalUser(local, externalUserId);
}

function readCachedAccount(
  cache: AccountCache,
  key: string,
  now: () => number
): AccountCacheEntry | null {
  const hit = cache.get(key);
  if (hit === undefined) return null;
  if (
    hit.exp <= now() ||
    isEntryStale(hit.accountId, hit.externalUserId, hit.seq)
  ) {
    cache.delete(key);
    return null;
  }
  return hit;
}

function writeCachedAccount(
  cache: AccountCache,
  key: string,
  entry: {
    readonly accountId: string;
    readonly externalUserId: string;
    readonly readSeq: number;
  },
  now: () => number
): void {
  if (isEntryStale(entry.accountId, entry.externalUserId, entry.readSeq)) {
    cache.delete(key);
    return;
  }
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= ACCOUNT_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, {
    accountId: entry.accountId,
    externalUserId: entry.externalUserId,
    exp: now() + ACCOUNT_CACHE_TTL_MS,
    seq: entry.readSeq,
  });
}

export const bearerAccountCache = {
  currentSeq: currentBearerCacheSeq,
  bindingFor: cacheBindingFor,
  clear: clearBearerAccountCache,
  invalidateAccount: invalidateBearerAccountCache,
  invalidateExternalUser: invalidateBearerExternalUserCache,
  read: readCachedAccount,
  write: writeCachedAccount,
};

export const AUTH_REVOCATION_EVENT_TYPE = 'auth.revocation' as const;

export type AuthRevocationReason =
  | 'account_withdrawn'
  | 'account_erased'
  | 'session_revoked'
  | 'signed_out'
  | 'identity_unlinked'
  | 'permissions_changed';

export type AuthRevocationEvent = {
  readonly type: typeof AUTH_REVOCATION_EVENT_TYPE;
  readonly accountId: string;
  readonly reason: AuthRevocationReason;
  readonly issuedAtMs: number;
};

export type AuthRevocationPublisher = {
  readonly publish: (topic: string, data: unknown) => Promise<void> | void;
};

const VALID_REASONS = new Set<string>([
  'account_withdrawn',
  'account_erased',
  'session_revoked',
  'signed_out',
  'identity_unlinked',
  'permissions_changed',
]);

const publisherState: { current: AuthRevocationPublisher | null } = {
  current: null,
};

export function AUTH_REVOCATION_TOPIC(accountId: string): string {
  return userTopic(accountId);
}

export function isAuthRevocationEvent(
  value: unknown
): value is AuthRevocationEvent {
  if (!isPlainRecord(value)) return false;
  return (
    value['type'] === AUTH_REVOCATION_EVENT_TYPE &&
    typeof value['accountId'] === 'string' &&
    value['accountId'].length > 0 &&
    typeof value['reason'] === 'string' &&
    VALID_REASONS.has(value['reason']) &&
    typeof value['issuedAtMs'] === 'number' &&
    Number.isFinite(value['issuedAtMs'])
  );
}

export function registerAuthRevocationPublisher(
  publisher: AuthRevocationPublisher | null
): () => void {
  publisherState.current = publisher;
  return () => {
    if (publisherState.current === publisher) {
      publisherState.current = null;
    }
  };
}

export async function publishAuthRevocation(args: {
  readonly publisher?: AuthRevocationPublisher | null | undefined;
  readonly accountId: string;
  readonly reason: AuthRevocationReason;
  readonly now?: () => number;
  readonly db?: SqlClient;
}): Promise<boolean> {
  const { accountId, reason } = args;
  if (accountId.length === 0) return false;
  invalidateBearerAccountCache(accountId, args.db);
  const publisher = args.publisher ?? publisherState.current;
  if (publisher === null || publisher === undefined) return false;
  const event: AuthRevocationEvent = {
    type: AUTH_REVOCATION_EVENT_TYPE,
    accountId,
    reason,
    issuedAtMs: args.now === undefined ? 0 : args.now(),
  };
  try {
    await publisher.publish(AUTH_REVOCATION_TOPIC(accountId), event);
    return true;
  } catch {
    return false;
  }
}

export type DeletedIdentity = { readonly externalId: string };
export const deletedIdentity = createMessageNamespace('auth')(
  'deleted-identity',
  (p): p is DeletedIdentity =>
    isPlainRecord(p) && typeof p['externalId'] === 'string'
);

export const AUTH_PRIVACY: AccountPrivacyContribution = {
  name: 'account and devices',
  tables: [
    'auth_users',
    'auth_devices',
    'auth_external_accounts',
    'auth_account_devices',
    'auth_consumed_room_tickets',
    'auth_issued_room_tickets',
  ],
  snapshot: async ({ tx, env }) => ({
    identities: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT provider, metadata, created_at FROM auth_external_accounts WHERE user_id = ${env.actorId} AND deleted_at IS NULL`
    ),
    devices: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT platform, os_name, os_version, device_model_name, device_brand, device_name, app_version, app_build_number, user_agent, first_seen_at, last_seen_at FROM auth_devices WHERE user_id = ${env.actorId} AND deleted_at IS NULL`
    ),
  }),
  withdrawalStatus: 'immediate',
  withdraw: async (ctx) => {
    const now = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
    const identities = await ctx.tx.query<{ external_id: string }>(
      sql`SELECT external_id FROM auth_external_accounts WHERE user_id = ${ctx.env.actorId} AND provider = ${'idp'} AND deleted_at IS NULL`
    );
    for (const identity of identities)
      await new Outbox(ctx).send({
        id: ctx.env.createId(),
        message: deletedIdentity({ externalId: identity.external_id }),
      });
    await ctx.tx.run(
      sql`UPDATE auth_users SET deleted_at = ${now} WHERE id = ${ctx.env.actorId} AND deleted_at IS NULL`
    );
    await publishAuthRevocation({
      accountId: ctx.env.actorId,
      reason: 'account_withdrawn',
      now: () => (ctx.env.serverNow ?? ctx.env.now)().getTime(),
    });
    await ctx.tx.run(
      sql`UPDATE auth_account_devices SET deleted_at = ${now} WHERE user_id = ${ctx.env.actorId} AND deleted_at IS NULL`
    );
    await ctx.tx.run(
      sql`UPDATE auth_devices SET deleted_at = ${now} WHERE user_id = ${ctx.env.actorId} AND deleted_at IS NULL`
    );
    await ctx.tx.run(
      sql`UPDATE auth_external_accounts SET deleted_at = ${now} WHERE user_id = ${ctx.env.actorId} AND deleted_at IS NULL`
    );
  },
  erase: async ({ tx, env }) => {
    invalidateBearerAccountCache(env.actorId);
    await tx.run(
      sql`UPDATE auth_external_accounts SET external_id = ${null}, metadata = ${null} WHERE user_id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
    await tx.run(
      sql`UPDATE auth_devices SET user_id = ${null}, account_id = ${null}, user_agent = ${null}, device_name = ${null}, device_model_name = ${null}, device_brand = ${null}, os_name = ${null}, os_version = ${null}, platform = ${null}, app_version = ${null}, app_build_number = ${null} WHERE user_id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
  },
};
