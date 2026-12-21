import { requestReadSharing } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { AuthServerPort } from './auth-server-port';

type SessionTx = NonNullable<
  Parameters<AuthServerPort['verifySessionToken']>[1]
>;

export const ACCOUNT_PRIVACY_READ_CACHE_KEY = 'account-privacy';

export function accountPrivacyDeletionSlot(ownerId: string): string {
  return `deletion_at:${ownerId}`;
}

const REQUESTED = new WeakSet<SessionTx>();
const READS = new WeakMap<
  SessionTx,
  Promise<readonly Record<string, unknown>[]>
>();

export function enableLinkedAccountPrivacyPrefetch(sql: SessionTx): void {
  REQUESTED.add(sql);
}

export function wantsLinkedAccountPrivacyPrefetch(sql: SessionTx): boolean {
  if (!REQUESTED.has(sql)) return false;
  REQUESTED.delete(sql);
  return true;
}

export function stashLinkedAccountPrivacyRead(
  sql: SessionTx,
  read: Promise<readonly Record<string, unknown>[]>
): void {
  READS.set(sql, read);
}

export function takeLinkedAccountPrivacyRead(
  sql: SessionTx
): Promise<readonly Record<string, unknown>[]> | undefined {
  REQUESTED.delete(sql);
  const read = READS.get(sql);
  if (read === undefined) return undefined;
  READS.delete(sql);
  return read;
}

export function rememberPrefetchedAccountPrivacy(
  db: object,
  identity: {
    readonly actorId: string;
    readonly accountId: string | null;
    readonly isAnon: boolean;
  },
  reads: {
    readonly linked: Promise<readonly Record<string, unknown>[]> | undefined;
    readonly guest: Promise<readonly Record<string, unknown>[]> | undefined;
  }
): void {
  const prefetched =
    !identity.isAnon && identity.accountId !== null
      ? reads.linked
      : identity.isAnon
        ? reads.guest
        : undefined;
  if (prefetched === undefined) return;
  void requestReadSharing.shareRows(
    db,
    ACCOUNT_PRIVACY_READ_CACHE_KEY,
    accountPrivacyDeletionSlot(identity.actorId),
    () => prefetched
  );
}
