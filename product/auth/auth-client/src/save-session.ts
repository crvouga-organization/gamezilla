import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import {
  type SessionCapability,
  SessionCapabilityStore,
} from '@product/auth-shared/session-capability';

export type SessionSave = 'saving' | Error | null;

type BoundSession = SessionCapability & { readonly accountId: string };

async function restoreGuest(
  store: SecureStorageStore,
  next: BoundSession,
  previousId: string | null
): Promise<void> {
  const session = new SessionCapabilityStore(store);
  const currentToken = session.readToken();
  const currentId = store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY);
  if (currentToken !== null && currentToken !== next.token) return;
  if (currentId !== null && currentId !== next.accountId) return;
  await Promise.all([
    session.clear(),
    store.write(LAST_LOCAL_ACCOUNT_ID_KEY, previousId),
  ]);
}

export async function saveSession(
  store: SecureStorageStore,
  next: BoundSession,
  report: ((state: SessionSave) => void) | undefined
): Promise<boolean> {
  const session = new SessionCapabilityStore(store);
  const guest = session.readToken() === null;
  const previousId = store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY);
  if (guest) report?.('saving');
  const writes = await Promise.allSettled([
    store.write(LAST_LOCAL_ACCOUNT_ID_KEY, next.accountId),
    session.write(next),
  ]);
  const failure = writes.find((write) => write.status === 'rejected');
  if (failure !== undefined) {
    if (!guest) throw failure.reason;
    try {
      await restoreGuest(store, next, previousId);
    } finally {
      report?.(new Error('Could not save the sign-in on this device'));
    }
    return false;
  }
  if (guest) report?.(null);
  const currentId = store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY);
  const currentToken = session.readToken();
  if (currentToken === null && currentId === next.accountId) {
    await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, null);
  }
  return currentToken === next.token && currentId === next.accountId;
}
