import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import { isUuid } from '@platform/uuid-shared/uuid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import type { Accessor } from 'solid-js';

export function useAccountIdRead() {
  const item = createSecureStorageItem(LAST_LOCAL_ACCOUNT_ID_KEY);
  const value = () => {
    const value = item.value();
    return value !== null && isUuid(value) ? value : null;
  };
  return { value, isHydrated: item.isHydrated };
}

export function useCurrentAccountId(): Accessor<string | null> {
  return useAccountIdRead().value;
}
