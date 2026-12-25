import type { Clock } from '@platform/clock-shared/types';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type { CreateId } from '@platform/uuid-shared/create-id';
export function accountMutationEnv(
  accountId: string,
  ports: { readonly clock: Clock; readonly createId: CreateId }
): MutationEnv {
  return {
    actorId: accountId,
    accountId,
    deviceId: '',
    isAnon: false,
    now: () => new Date(ports.clock.now()),
    createId: ports.createId,
  };
}
