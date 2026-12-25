import { useLogger } from '@platform/logger-client/solid';
import { useSecureStorageStore } from '@platform/secure-storage-client/solid';
import { writeSecureStorageItem } from '@platform/secure-storage-shared/secure-storage-store';
import { useCreateId } from '@platform/uuid-client/solid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import { useAuthClientPort } from './auth-client-provider';
import { useSignOutIntent } from './sign-out-intent';

export function useSignOut(): () => Promise<void> {
  const log = useLogger('auth-sign-out');
  const port = useAuthClientPort();
  const store = useSecureStorageStore();
  const intent = useSignOutIntent();
  const createId = useCreateId();

  return async () => {
    intent.expect();
    await intent.forgetUnshared();
    await Promise.all([
      writeSecureStorageItem(store, LAST_LOCAL_ACCOUNT_ID_KEY, createId()),
      new SessionCapabilityStore(store).clear(),
    ]);
    try {
      await port.signOut();
    } catch (err) {
      log.warn('Hosted sign-out failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };
}
