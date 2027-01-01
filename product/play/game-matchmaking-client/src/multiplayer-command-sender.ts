import type { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { createMultiplayerRefusals } from './multiplayer-refusals';
import type { OptimisticCommandPort } from './optimistic-commands';
import { sendFromThisDevice } from './send-from-this-device';
import { spaceArg, type useMultiplayerControlCapture } from './use-match-room';
import type { MultiplayerData } from './use-multiplayer-data';
import {
  startsOpponentSearch,
  type useSearchAdmission,
} from './use-search-admission';

type Refusals = ReturnType<typeof createMultiplayerRefusals>;

export function createControlReader(deps: {
  readonly session: ReturnType<typeof useSpaceSessionStatus>;
  readonly captureControl: ReturnType<typeof useMultiplayerControlCapture>;
  readonly data: MultiplayerData;
  readonly sync: ReturnType<typeof useSyncEngine>;
}): NonNullable<OptimisticCommandPort['control']> {
  return async () => {
    if (deps.session?.readOnly)
      throw new Error('Use this device before changing the game.');
    const id = deps.data.standalone() ? undefined : deps.data.spaceId();
    return deps.captureControl(
      spaceArg(id ?? undefined),
      deps.sync.status().online
    );
  };
}

export function createCommandSender(
  deps: {
    readonly client: ReturnType<typeof useMutationClient>;
    readonly admission: ReturnType<typeof useSearchAdmission>;
    readonly session: ReturnType<typeof useSpaceSessionStatus>;
    readonly captureControl: ReturnType<typeof useMultiplayerControlCapture>;
    readonly sync: ReturnType<typeof useSyncEngine>;
  },
  data: MultiplayerData,
  refusals: Refusals,
  origin?: string
): OptimisticCommandPort['send'] {
  return async (mutation, args, retryWhile) => {
    if (deps.session?.readOnly)
      throw new Error('Use this device before changing the game.');
    const gameId = origin ?? data.gameId();
    const controlled = await deps.captureControl(
      args,
      deps.sync.status().online
    );
    if (retryWhile?.aborted) throw new Error('Search interrupted.');
    const result = startsOpponentSearch(mutation.name)
      ? await deps.admission
          .find(controlled, retryWhile)
          .catch((cause: unknown) => {
            if (!retryWhile?.aborted && deps.session?.readOnly)
              refusals.reportReadOnly(gameId);
            throw cause;
          })
      : await sendFromThisDevice(deps.client, mutation, controlled, retryWhile);
    if (!result.ok && result.failures[0]?.code === 'RETRY_WITHDRAWN') {
      await deps.sync.refreshQueries('changed');
      throw new Error('Retry cancelled.');
    }
    if (
      !result.ok &&
      result.failures[0]?.code === 'limit_reached' &&
      startsOpponentSearch(mutation.name)
    ) {
      deps.sync
        .subscribeQuery('chessMultiplayerSession', {}, { asksAgain: true })
        .unsubscribe();
    }
    await refusals.accept(result, gameId);
  };
}
