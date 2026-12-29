import type {
  RoomSendOptions,
  RoomServiceReceipt,
} from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import { ROOM_SERVICE_GRANT } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import type { InjectedCommand, RoomDecisions } from './room-server-decisions';
import type { RoomLedger } from './room-server-ledger';

export type RoomServiceMessage<Identity> = InjectedCommand<Identity> &
  RoomSendOptions;

export async function answerService<S extends RoomState, Identity>(
  { isLast, mayBegin, ...command }: RoomServiceMessage<Identity>,
  {
    storage,
    topic,
    ledger,
    decisions,
    startOver,
  }: {
    readonly storage: RoomStorage;
    readonly topic: string;
    readonly ledger: RoomLedger<S>;
    readonly decisions: RoomDecisions<S, Identity>;
    readonly startOver: () => Promise<void>;
  }
): Promise<RoomServiceReceipt> {
  const grants = [ROOM_SERVICE_GRANT];
  const decided = () => structuredClone(ledger.state);
  const forget =
    isLast === true ? storage.forget?.bind(storage, topic) : undefined;
  if (ledger.lastSeq === 0 && (forget !== undefined || mayBegin === false))
    return { ok: true, state: decided() };
  if (forget === undefined) return decisions.inject(command, grants, decided);
  let isForgotten = false;
  const receipt = await decisions.inject(
    command,
    grants,
    decided,
    async (commit) => {
      await forget();
      isForgotten = true;
      await ledger.tell(commit);
    }
  );
  if (!receipt.ok) return receipt;
  if (!isForgotten) await forget();
  await startOver();
  return receipt;
}
