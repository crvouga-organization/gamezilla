import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import { SIGNED_OUT_NOTICE_KEY } from '@product/auth-shared/auth-storage-keys';
import {
  parseSignedOutNotice,
  type SignedOutNotice,
} from '@product/auth-shared/signed-out-notice';
import { type Accessor, createMemo } from 'solid-js';

export function useSignedOutNotice(): {
  readonly notice: Accessor<SignedOutNotice | null>;
  readonly dismiss: () => Promise<void>;
} {
  const item = createSecureStorageItem(SIGNED_OUT_NOTICE_KEY);
  const notice = createMemo(() => parseSignedOutNotice(item.value()));
  return { notice, dismiss: () => item.setValue(null) };
}
