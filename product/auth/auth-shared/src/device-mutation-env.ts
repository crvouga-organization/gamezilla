import type { Clock } from '@platform/clock-shared/types';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { DEVICE_ID_KEY, SESSION_TOKEN_KEY } from './auth-storage-keys';

export function deviceMutationEnv(
  ownerId: string,
  ports: {
    readonly clock: Clock;
    readonly createId: CreateId;
    readonly secureStorage: SecureStorageStore;
  }
): MutationEnv {
  const token = ports.secureStorage.getValue(SESSION_TOKEN_KEY);
  const rawDeviceId = ports.secureStorage.getValue(DEVICE_ID_KEY);
  return {
    actorId: ownerId,
    accountId: token ? ownerId : null,
    isAnon: !token,
    deviceId: typeof rawDeviceId === 'string' ? rawDeviceId : '',
    now: () => new Date(ports.clock.now()),
    createId: ports.createId,
  };
}
