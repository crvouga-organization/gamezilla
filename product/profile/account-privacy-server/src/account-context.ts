import type { Clock } from '@platform/clock-shared/types';
import type { KeptRoomStore } from '@platform/room-server/kept-rooms';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { accountMutationEnv } from '@product/auth-shared/account-mutation-env';

export type KeptRoomStoreFactory = (
  db: SqlTx,
  clock: Pick<Clock, 'now'>,
  createId: CreateId
) => KeptRoomStore;

export type AccountPrivacyPorts = {
  readonly rooms: RoomServicePort;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly contributions: readonly AccountPrivacyContribution[];
  readonly createKeptRoomStore?: KeptRoomStoreFactory | undefined;
};

export function accountContext(
  accountId: string,
  tx: SqlTx,
  ports: Pick<AccountPrivacyPorts, 'clock' | 'createId'>
): MutationCtx {
  return { tx, env: accountMutationEnv(accountId, ports) };
}
