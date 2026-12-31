import { useLogger } from '@platform/logger-client/solid';
import { useAuthClientPort } from './auth-client-provider';
import { useSignOutIntent } from './sign-out-intent';

export function useSignOut(): () => Promise<void> {
  const log = useLogger('auth-sign-out');
  const port = useAuthClientPort();
  const intent = useSignOutIntent();

  return async () => {
    intent.expect();
    await intent.forgetUnshared();
    await intent.becomeGuest();
    try {
      await port.signOut();
    } catch (err) {
      log.warn('Hosted sign-out failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    intent.introduceGuest();
  };
}
