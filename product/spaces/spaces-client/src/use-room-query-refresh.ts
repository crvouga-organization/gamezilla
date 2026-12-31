import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import type { ClientTransport } from '@platform/room-shared/transport';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { Accessor } from 'solid-js';

export function useRoomQueryRefresh(
  transport: Accessor<ClientTransport | null>
): void {
  const engine = useSyncEngineInstance();
  const logger = useLogger('space-room');
  createSteadyEffect(transport, (current) => {
    if (current === null) return;
    return current.onHandlers({
      onClose: () => {
        void engine
          .refreshQueries('changed')
          .catch((error) =>
            logger.error('Could not refresh a closed space', { error })
          );
      },
    });
  });
}
