import type { RoomServerConfig } from '@platform/room-shared/room-server-types';
import type {
  RoomSendOptions,
  RoomServiceReceipt,
} from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import { ROOM_SERVICE_GRANT } from '@platform/room-shared/service-identity';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import type { InjectedCommand, RoomDecisions } from './room-server-decisions';
import type { RoomLedger } from './room-server-ledger';

export type RoomServiceMessage<Identity> = InjectedCommand<Identity> &
  RoomSendOptions;

type ServiceContext<S extends RoomState, Identity> = {
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly ledger: RoomLedger<S>;
  readonly decisions: RoomDecisions<S, Identity>;
  readonly startOver: () => Promise<void>;
  readonly canDeferOpening: (payload: RoomCommandPayload) => boolean;
};

export function openService<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  { storage, topic, module, onForgotten }: RoomServerConfig<S, C, E, Identity>,
  ledger: RoomLedger<S>,
  decisions: RoomDecisions<S, Identity>,
  restore: () => Promise<void>
) {
  let retired = false;
  const startOver = async () => {
    await onForgotten?.();
    await restore();
  };
  const canDeferOpening = (payload: RoomCommandPayload) =>
    module.groupedSaves !== undefined &&
    module.isSingleUseOpening?.(payload) === true;
  const context = {
    storage,
    topic,
    ledger,
    decisions,
    startOver,
    canDeferOpening,
  };
  return async (
    message: RoomServiceMessage<Identity>
  ): Promise<RoomServiceReceipt> => {
    const stale = retired && module.isSingleUseOpening?.(message.payload);
    const receipt = await answerService(
      stale ? { ...message, mayBegin: false } : message,
      context
    );
    if (receipt.ok && message.isLast) retired = true;
    return receipt;
  };
}

function openingCommit<S extends RoomState, Identity>(
  { ledger, canDeferOpening }: ServiceContext<S, Identity>,
  mayBegin: boolean | undefined,
  payload: RoomCommandPayload
) {
  if (mayBegin === false || ledger.lastSeq !== 0 || !canDeferOpening(payload))
    return undefined;
  return (commit: Parameters<RoomLedger<S>['commit']>[0]) =>
    ledger.commit(
      commit,
      commit.effects.length === 0 ? { mayDefer: true } : undefined
    );
}

async function answerService<S extends RoomState, Identity>(
  { isLast, mayBegin, ...command }: RoomServiceMessage<Identity>,
  context: ServiceContext<S, Identity>
): Promise<RoomServiceReceipt> {
  const { storage, topic, ledger, decisions, startOver } = context;
  const grants = [ROOM_SERVICE_GRANT];
  const decided = () => structuredClone(ledger.state);
  const forget =
    isLast === true ? storage.forget?.bind(storage, topic) : undefined;
  if (ledger.lastSeq === 0 && (forget !== undefined || mayBegin === false)) {
    if (forget !== undefined) await forget();
    return { ok: true, state: decided() };
  }
  if (forget === undefined)
    return decisions.inject(
      command,
      grants,
      decided,
      openingCommit(context, mayBegin, command.payload)
    );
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
