import { useClock } from '@platform/clock-client/solid';
import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import { SIGN_IN_PENDING_KEY } from '@product/auth-shared/auth-storage-keys';
import type { SignInPending } from '@product/auth-shared/sign-in-pending-parse';
import { parseSignInPending } from '@product/auth-shared/sign-in-pending-parse';
import { type Accessor, createMemo } from 'solid-js';

export function useSignInPending(): {
  pending: Accessor<SignInPending | null>;
  isHydrated: Accessor<boolean>;
} {
  const clock = useClock();
  const item = createSecureStorageItem(SIGN_IN_PENDING_KEY);
  const pending = createMemo(() =>
    parseSignInPending(item.value(), () => clock.now())
  );
  return { pending, isHydrated: item.isHydrated };
}
