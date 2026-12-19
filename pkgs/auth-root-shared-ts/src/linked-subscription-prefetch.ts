import type { AuthServerPort } from './auth-server-port';

type SessionTx = NonNullable<
  Parameters<AuthServerPort['verifySessionToken']>[1]
>;

const READS = new WeakMap<
  SessionTx,
  Promise<readonly Record<string, unknown>[]>
>();

export const LINKED_SESSION_SUBSCRIPTION_LIMIT = 51;

export function stashLinkedSubscriptionRead(
  sql: SessionTx,
  read: Promise<readonly Record<string, unknown>[]>
): void {
  READS.set(sql, read);
}

export function takeLinkedSubscriptionRead(
  sql: SessionTx
): Promise<readonly Record<string, unknown>[]> | undefined {
  const read = READS.get(sql);
  if (read === undefined) return undefined;
  READS.delete(sql);
  return read;
}
