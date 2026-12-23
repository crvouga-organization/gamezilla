import {
  DEVICE_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import {
  registerFeedbackContext,
  registerFeedbackCredentials,
} from '@platform/feedback-shared/context';
import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import { isUuid } from '@platform/uuid-shared/uuid';
import { onCleanup } from 'solid-js';
import { useHasAuthSession } from './access-facts';
import { useCurrentAccountId } from './use-current-account-id';

export const BUG_REPORT_ACCOUNT_CONTEXT = 'account';

export function useBugReportAccount(): void {
  const hasSession = useHasAuthSession();
  const accountId = useCurrentAccountId();
  const token = createSecureStorageItem(SESSION_TOKEN_KEY);
  const device = createSecureStorageItem(DEVICE_ID_KEY);
  onCleanup(
    registerFeedbackContext({
      name: BUG_REPORT_ACCOUNT_CONTEXT,
      collect: () => (hasSession() ? { id: accountId() } : {}),
    })
  );
  onCleanup(
    registerFeedbackCredentials(() => {
      const bearer = token.value();
      const deviceId = device.value();
      return bearer && deviceId && isUuid(deviceId)
        ? { Authorization: `Bearer ${bearer}`, [ANON_ID_HEADER]: deviceId }
        : {};
    })
  );
}
