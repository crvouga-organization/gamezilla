import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { AuthServerPort } from './auth-server-port';

type SessionTx = NonNullable<
  Parameters<AuthServerPort['verifySessionToken']>[1]
>;

const SKIPPED = new WeakSet<object>();
const READS = new WeakMap<
  object,
  Promise<readonly Record<string, unknown>[]>
>();

function scopeKey(target: object): object {
  return getRequestReadScope(target) ?? target;
}

export const LINKED_SESSION_SUBSCRIPTION_LIMIT = 51;

export function skipLinkedSubscriptionPrefetch(sql: SessionTx): void {
  SKIPPED.add(scopeKey(sql));
}

export function skipsLinkedSubscriptionPrefetch(sql: SessionTx): boolean {
  const key = scopeKey(sql);
  if (!SKIPPED.has(key)) return false;
  SKIPPED.delete(key);
  return true;
}

export function stashLinkedSubscriptionRead(
  sql: SessionTx,
  read: Promise<readonly Record<string, unknown>[]>
): void {
  READS.set(scopeKey(sql), read);
}

export function takeLinkedSubscriptionRead(
  sql: SessionTx
): Promise<readonly Record<string, unknown>[]> | undefined {
  const key = scopeKey(sql);
  SKIPPED.delete(key);
  const read = READS.get(key);
  if (read === undefined) return undefined;
  READS.delete(key);
  return read;
}
