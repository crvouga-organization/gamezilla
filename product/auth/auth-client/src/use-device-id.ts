import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  createSecureStorageItem,
  useSecureStorageStore,
} from '@platform/secure-storage-client/solid';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { useCreateId } from '@platform/uuid-client/solid';
import { isUuid } from '@platform/uuid-shared/uuid';
import { DEVICE_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { type Accessor, createMemo } from 'solid-js';

const mintedIds = new WeakMap<SecureStorageStore, string>();

function mintedIdFor(store: SecureStorageStore, createId: () => string) {
  const existing = mintedIds.get(store);
  if (existing !== undefined) return existing;
  const id = createId();
  mintedIds.set(store, id);
  return id;
}

export function isDeviceNew(
  store: SecureStorageStore,
  deviceId: string
): boolean {
  return deviceId.length > 0 && mintedIds.get(store) === deviceId;
}

export function useDeviceId(): Accessor<string> {
  const store = useSecureStorageStore();
  const createId = useCreateId();
  const item = createSecureStorageItem(DEVICE_ID_KEY);
  const deviceId = createMemo(() => {
    const value = item.value();
    if (value !== null && isUuid(value)) return value;
    return item.isHydrated() ? mintedIdFor(store, createId) : '';
  });
  createSteadyEffect(
    () => deviceId(),
    (id) => {
      if (id.length === 0 || store.getValue(DEVICE_ID_KEY) === id) return;
      store.setValue(DEVICE_ID_KEY, id);
      void store.write(DEVICE_ID_KEY, id).catch(() => undefined);
    }
  );
  return deviceId;
}
