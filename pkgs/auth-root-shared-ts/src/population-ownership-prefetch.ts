import {
  getRequestReadScope,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { AuthServerPort } from './auth-server-port';

type SessionTx = NonNullable<
  Parameters<AuthServerPort['verifySessionToken']>[1]
>;

const POPULATION_OWNERSHIP_READ_CACHE_KEY = 'population-ownership';

function populationOwnershipSlot(accountId: string): string {
  return `ownership:${accountId}`;
}

const REQUESTED = new WeakSet<object>();
const SKIPPED = new WeakSet<object>();
const DEFER_WRITES = new WeakSet<object>();
const DEFERRED_LOCK_STARTERS = new WeakMap<object, () => void>();
const LOCKS = new WeakMap<
  object,
  Promise<readonly Record<string, unknown>[]>
>();

function scopeKey(target: object): object {
  return getRequestReadScope(target) ?? target;
}

export const deferredPopulationOwnershipLock = {
  defer(sql: object): void {
    DEFER_WRITES.add(scopeKey(sql));
  },
  stage(
    sql: object,
    start: () => Promise<readonly Record<string, unknown>[]>
  ): Promise<readonly Record<string, unknown>[]> {
    const key = scopeKey(sql);
    if (!DEFER_WRITES.has(key)) return start();
    const deferred =
      Promise.withResolvers<readonly Record<string, unknown>[]>();
    void deferred.promise.catch(() => undefined);
    DEFERRED_LOCK_STARTERS.set(key, () => {
      start().then(deferred.resolve, deferred.reject);
    });
    return deferred.promise;
  },
  flush(sql: object): void {
    const key = scopeKey(sql);
    const start = DEFERRED_LOCK_STARTERS.get(key);
    if (start === undefined) return;
    DEFERRED_LOCK_STARTERS.delete(key);
    start();
  },
  discard(sql: object): void {
    DEFERRED_LOCK_STARTERS.delete(scopeKey(sql));
  },
};

export function enableLinkedPopulationOwnershipPrefetch(sql: SessionTx): void {
  const key = scopeKey(sql);
  SKIPPED.delete(key);
  REQUESTED.add(key);
}

export function skipLinkedPopulationOwnershipPrefetch(sql: SessionTx): void {
  const key = scopeKey(sql);
  REQUESTED.delete(key);
  SKIPPED.add(key);
}

export function skipsLinkedPopulationOwnershipPrefetch(
  sql: SessionTx
): boolean {
  const key = scopeKey(sql);
  if (!SKIPPED.has(key)) return false;
  SKIPPED.delete(key);
  return true;
}

export function wantsLinkedPopulationOwnershipPrefetch(
  sql: SessionTx
): boolean {
  const key = scopeKey(sql);
  if (!REQUESTED.has(key)) return false;
  REQUESTED.delete(key);
  return true;
}

export function stashLinkedPopulationOwnershipLock(
  sql: SessionTx,
  lock: Promise<readonly Record<string, unknown>[]>
): void {
  LOCKS.set(scopeKey(sql), lock);
}

export function takeLinkedPopulationOwnershipLock(
  target: object
): Promise<readonly Record<string, unknown>[]> | undefined {
  const key = scopeKey(target);
  REQUESTED.delete(key);
  SKIPPED.delete(key);
  const lock = LOCKS.get(key);
  if (lock === undefined) return undefined;
  LOCKS.delete(key);
  return lock;
}

export function shareLockedPopulationOwnership(
  db: object,
  accountId: string,
  load: () => Promise<readonly Record<string, unknown>[]>
): Promise<readonly Record<string, unknown>[]> {
  return requestReadSharing.shareRows(
    db,
    POPULATION_OWNERSHIP_READ_CACHE_KEY,
    populationOwnershipSlot(accountId),
    load
  );
}

export function getLockedPopulationOwnership(
  db: object,
  accountId: string
): Promise<readonly Record<string, unknown>[]> | undefined {
  return requestReadSharing.getRows(
    db,
    POPULATION_OWNERSHIP_READ_CACHE_KEY,
    populationOwnershipSlot(accountId)
  );
}

export function rememberPrefetchedPopulationOwnership(
  db: object,
  identity: {
    readonly accountId: string | null;
    readonly isAnon: boolean;
    readonly synthetic?: boolean;
  },
  lock: Promise<readonly Record<string, unknown>[]> | undefined
): void {
  if (
    lock === undefined ||
    identity.isAnon ||
    identity.accountId === null ||
    identity.synthetic === false
  ) {
    return;
  }
  void shareLockedPopulationOwnership(db, identity.accountId, () => lock);
}
