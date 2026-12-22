import type { AppRulesAuth } from '@libs/auth-shared-ts/app-rules-auth';
import { useIsAnon } from './access-facts';
import { useMyAccountId, useMyDeviceId, useMyId } from './use-current-user';

export function useRulesAuth(): AppRulesAuth {
  const deviceId = useMyDeviceId();
  const accountId = useMyAccountId();
  const myId = useMyId();
  const isAnon = useIsAnon();
  return {
    get deviceId() {
      return deviceId();
    },
    get accountId() {
      return accountId();
    },
    get userId() {
      return myId();
    },
    get isAnon() {
      return isAnon();
    },
  };
}
