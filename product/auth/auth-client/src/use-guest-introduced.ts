import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import { GUEST_INTRODUCTION_KEY } from '@product/auth-shared/auth-storage-keys';
import type { Accessor } from 'solid-js';

export function useGuestIntroduced(): Accessor<boolean> {
  const introduction = createSecureStorageItem(GUEST_INTRODUCTION_KEY);
  return () => introduction.isHydrated() && introduction.value() === null;
}
